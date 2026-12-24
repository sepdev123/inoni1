import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, BarChart3, BookOpen, CalendarDays, CheckCircle2, ChevronDown, ClipboardCheck, Clock3, Download, Eye, FileText, ListChecks, Pencil, Plus, Save, Send, Sparkles, Target, Trash2, Users, X } from 'lucide-react';
import api, { API_ORIGIN } from '../lib/api';
import TeacherPlanTestReview from '../components/TeacherPlanTestReview';
import TeacherPlanDocScoring from '../components/TeacherPlanDocScoring';
import TeacherPlanReclamations from '../components/TeacherPlanReclamations';
import TeacherPlanAppeals from '../components/TeacherPlanAppeals';
import TeacherPlanReports from '../components/TeacherPlanReports';
import TeacherPlanTeacherReports from '../components/TeacherPlanTeacherReports';
import UploadTestSidebar from '../components/UploadTestSidebar';
import OverviewMetricCard from '../components/OverviewMetricCard';

const blankSubtopic = () => ({ title: '' });
const blankTest = () => ({ title: '', startsAt: '', endsAt: '' });
const blankUnit = () => ({ title: '', startsOn: '', endsOn: '', subtopics: [blankSubtopic()], tests: [] });
const toDateTimeLocal = (value) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
};

function getTeacherScore(plan) {
  const units = plan.units || [];
  const subtopics = units.flatMap((unit) => unit.subtopics || []);
  const tests = units.flatMap((unit) => unit.tests || []);
  const completedUnits = units.filter((unit) => unit.subtopics.length && unit.subtopics.every((item) => item.completedAt)).length;
  const unitScore = units.length ? completedUnits / units.length * 10 : 0;
  const subtopicScore = subtopics.length ? subtopics.reduce((total, item) => total + Number(item.score || 0), 0) / subtopics.length : 0;
  const testScore = tests.length ? tests.filter((item) => item.testId).length / tests.length * 10 : 0;
  const onTime = subtopics.filter((item) => {
    if (!item.completedAt) return false;
    const unit = units.find((candidate) => candidate.subtopics.some((entry) => entry.id === item.id));
    return !unit?.endsOn || new Date(item.completedAt) <= new Date(`${unit.endsOn}T23:59:59`);
  }).length;
  const onTimeScore = subtopics.length ? onTime / subtopics.length * 10 : 0;
  const components = [
    { label: 'Unit completion', score: unitScore },
    { label: 'Subtopic score', score: subtopicScore },
    { label: 'Tests prepared', score: testScore },
    { label: 'On-time completion', score: onTimeScore },
  ];
  const percentage = Math.round(components.reduce((total, item) => total + item.score, 0) / 40 * 100);
  return { components, percentage };
}

function getUnitPerformance(unit) {
  const scoredSubtopics = (unit.subtopics || []).filter((item) => item.score !== null && item.score !== undefined);
  if (!scoredSubtopics.length) return null;
  return Math.round(scoredSubtopics.reduce((total, item) => total + Number(item.score), 0) / scoredSubtopics.length * 10);
}

function getReviewPlanScore(plan) {
  const unitCount = Number(plan.unitCount || 0);
  const subtopicCount = Number(plan.subtopicCount || 0);
  const testCount = Number(plan.testCount || 0);
  const components = [
    unitCount ? Number(plan.completedUnits || 0) / unitCount * 10 : 0,
    subtopicCount ? Number(plan.subtopicScoreTotal || 0) / subtopicCount : 0,
    testCount ? Number(plan.preparedTests || 0) / testCount * 10 : 0,
    subtopicCount ? Number(plan.onTimeSubtopics || 0) / subtopicCount * 10 : 0,
  ];
  return Math.round(components.reduce((total, value) => total + value, 0) / 40 * 100);
}

function getRecentPlanActivities(plan) {
  if (!plan) return [];
  const activities = [];
  const addActivity = (date, action, unit = '', status = 'Recorded') => {
    if (date && !Number.isNaN(new Date(date).getTime())) activities.push({ date, action, unit, status });
  };
  addActivity(plan.createdAt, 'Plan created');
  for (const unit of plan.units || []) {
    addActivity(unit.createdAt, 'Unit added', unit.title);
    addActivity(unit.completedAt, 'Unit completed', unit.title, 'Completed');
    for (const subtopic of unit.subtopics || []) {
      addActivity(subtopic.completedAt, 'Subtopic completed', unit.title, 'Completed');
      addActivity(subtopic.scoredAt, `Subtopic scored · ${Number(subtopic.score).toFixed(1)}/10`, unit.title, 'Graded');
    }
    for (const test of unit.tests || []) {
      addActivity(test.createdAt, 'Test added', unit.title);
    }
  }
  for (const appeal of plan.appeals || []) {
    addActivity(appeal.createdAt, 'Reclamation submitted', '', appeal.status === 'pending' ? 'Pending' : appeal.status);
  }
  return activities.sort((first, second) => new Date(second.date) - new Date(first.date)).slice(0, 5);
}

function getUpcomingPlanTests(plan) {
  const now = new Date();
  const nextWeek = new Date(now);
  nextWeek.setDate(nextWeek.getDate() + 7);
  return (plan?.units || []).flatMap((unit) => (unit.tests || []).map((test) => ({
    ...test,
    unitTitle: unit.title,
    date: new Date(test.startsAt),
  }))).filter((test) => !Number.isNaN(test.date.getTime()) && test.date >= now && test.date <= nextWeek)
    .sort((first, second) => first.date - second.date);
}

function newUnits(count) {
  return Array.from({ length: count }, blankUnit);
}

export default function TeacherPlanPage({ activePage, user, onNavigate }) {
  const isTeacher = user?.role === 'teacher';
  const isDosDashboard = ['dos', 'school_admin', 'school_director', 'super_admin'].includes(user?.role) && activePage === 'teacher-plan-dashboard';
  const isDosReports = user?.role === 'dos' && activePage === 'teacher-plan-reports';
  const isTeacherReports = isTeacher && activePage === 'teacher-plan-reports';
  const isTestReview = activePage === 'teacher-plan-test-review';
  const isDocScoring = activePage === 'teacher-plan-doc-scoring';
  const isDosReclamations = user?.role === 'dos' && activePage === 'teacher-plan-reclamations';
  const isReview = activePage === 'teacher-plan-review' || isDosDashboard;
  const [assignments, setAssignments] = useState([]);
  const [reviewPlans, setReviewPlans] = useState([]);
  const [dosDashboardRows, setDosDashboardRows] = useState([]);
  const [selectedPlanId, setSelectedPlanId] = useState('');
  const [plan, setPlan] = useState(null);
  const [dosTeacherId, setDosTeacherId] = useState('');
  const [dosPlanId, setDosPlanId] = useState('');
  const [dosPlanResult, setDosPlanResult] = useState({ planId: '', plan: null, error: '' });
  const [reviewTeacherId, setReviewTeacherId] = useState('');
  const [reviewUnitId, setReviewUnitId] = useState('');
  const [reviewSubtopicId, setReviewSubtopicId] = useState('');
  const [reviewDetailTab, setReviewDetailTab] = useState('units');
  const [dashboardSelection, setDashboardSelection] = useState('');
  const [dashboardPlanResult, setDashboardPlanResult] = useState({ planId: '', plan: null, error: '' });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [studentResults, setStudentResults] = useState({});
  const [testBuilderConfig, setTestBuilderConfig] = useState(null);
  const [testDrafts, setTestDrafts] = useState([]);
  const [wizardAssignment, setWizardAssignment] = useState('');
  const [wizardUnitsAssignment, setWizardUnitsAssignment] = useState('');
  const [unitCount, setUnitCount] = useState(1);
  const [units, setUnits] = useState([]);
  const [wizardStep, setWizardStep] = useState(0);
  const [currentUnitIndex, setCurrentUnitIndex] = useState(0);
  const [showUnitValidation, setShowUnitValidation] = useState(false);
  const [guidelinesTitle, setGuidelinesTitle] = useState('');
  const [guidelines, setGuidelines] = useState(['']);
  const [passPercentage, setPassPercentage] = useState(50);
  const [editingPlan, setEditingPlan] = useState(false);
  const [editFields, setEditFields] = useState(null);
  const [editUnits, setEditUnits] = useState([]);
  const [appealPlanId, setAppealPlanId] = useState('');
  const [openAppealCreate, setOpenAppealCreate] = useState(false);
  const [appealNotes, setAppealNotes] = useState({});
  const [appeals, setAppeals] = useState([]);
  const [scores, setScores] = useState({});

  const loadPlan = useCallback(async (id) => {
    if (!id) return;
    setSelectedPlanId(String(id));
    setError('');
    try {
      const { data } = await api.get(`/teacher/plans/${id}`);
      setPlan(data.plan);
      setAppealPlanId(String(data.plan.id));
      return data.plan;
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to load the teacher plan.');
      return null;
    }
  }, []);

  const selectReviewPlan = async (id) => {
    setSelectedPlanId(String(id || ''));
    setPlan(null);
    setReviewUnitId('');
    setReviewSubtopicId('');
    if (!id) return;
    const loaded = await loadPlan(id);
    if (!loaded) return;
    const firstUnit = loaded.units[0];
    setReviewUnitId(firstUnit ? String(firstUnit.id) : '');
    setReviewSubtopicId(firstUnit?.subtopics[0] ? String(firstUnit.subtopics[0].id) : '');
  };

  const loadPageData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      if (isTestReview || isDocScoring || isDosReclamations || isDosReports || isTeacherReports) {
        setAssignments([]);
        setAppeals([]);
      } else if (isReview) {
        const [planResponse, appealResponse] = await Promise.all([
          api.get(isDosDashboard ? '/teacher/plans/dashboard' : '/teacher/plans/review'),
          api.get('/teacher/plan-appeals'),
        ]);
        if (isDosDashboard) setDosDashboardRows(planResponse.data.plans || []);
        else setReviewPlans(planResponse.data.plans || []);
        setAssignments([]);
        setAppealNotes(Object.fromEntries((appealResponse.data.appeals || []).map((item) => [item.id, item.reviewNote || ''])));
        setAppeals(appealResponse.data.appeals || []);
      } else {
        const [{ data: planData }, { data: draftData }] = await Promise.all([
          api.get('/teacher/plans'),
          api.get('/teacher/plan-appeals'),
        ]);
        setAssignments(planData.assignments || []);
        setAppeals(draftData.appeals || []);
        if (activePage === 'teacher-plan-appeals') {
          setReviewPlans([]);
        }
        setTestDrafts((await api.get('/tests')).data.tests || []);
      }
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to load teacher plan data.');
    } finally {
      setLoading(false);
    }
  }, [activePage, isReview, isDosDashboard, isTestReview, isDocScoring, isDosReclamations, isDosReports, isTeacherReports]);

  useEffect(() => {
    void Promise.resolve().then(loadPageData);
  }, [loadPageData]);

  const selectedDashboardAssignment = useMemo(
    () => assignments.find((item) => `${item.classId}:${item.subjectId}` === dashboardSelection) || assignments[0] || null,
    [assignments, dashboardSelection],
  );
  const dosPlansForTeacher = useMemo(
    () => dosTeacherId ? dosDashboardRows.filter((item) => String(item.teacherId) === dosTeacherId) : dosDashboardRows,
    [dosDashboardRows, dosTeacherId],
  );
  const dosFilteredPlans = useMemo(
    () => dosPlanId ? dosPlansForTeacher.filter((item) => String(item.id) === dosPlanId) : dosPlansForTeacher,
    [dosPlansForTeacher, dosPlanId],
  );
  const dosTeachers = useMemo(() => {
    const uniqueTeachers = new Map();
    for (const item of dosDashboardRows) uniqueTeachers.set(String(item.teacherId), item.teacherName);
    return [...uniqueTeachers.entries()].map(([id, name]) => ({ id, name })).sort((first, second) => first.name.localeCompare(second.name));
  }, [dosDashboardRows]);
  const dosSelectedPlanId = dosPlanId && dosFilteredPlans.some((item) => String(item.planId) === dosPlanId) ? dosPlanId : '';
  useEffect(() => {
    if (!isDosDashboard || !dosSelectedPlanId) return undefined;
    let active = true;
    api.get(`/teacher/plans/${dosSelectedPlanId}`).then(({ data }) => {
      if (active) setDosPlanResult({ planId: dosSelectedPlanId, plan: data.plan, error: '' });
    }).catch((requestError) => {
      if (active) setDosPlanResult({
        planId: dosSelectedPlanId,
        plan: null,
        error: requestError.response?.data?.error || 'Unable to load the selected teacher plan.',
      });
    });
    return () => { active = false; };
  }, [dosSelectedPlanId, isDosDashboard]);
  const dosPlanMatches = Boolean(dosSelectedPlanId) && dosPlanResult.planId === dosSelectedPlanId;
  const dosDashboardPlan = dosPlanMatches ? dosPlanResult.plan : null;
  const dosDashboardPlanLoading = Boolean(dosSelectedPlanId) && !dosPlanMatches;
  const dosDashboardPlanError = dosPlanMatches ? dosPlanResult.error : '';
  const dashboardPlanId = selectedDashboardAssignment?.planId;
  useEffect(() => {
    if (activePage !== 'teacher-plan-dashboard' || !isTeacher || !dashboardPlanId) return undefined;
    let active = true;
    api.get(`/teacher/plans/${dashboardPlanId}`).then(({ data }) => {
      if (active) setDashboardPlanResult({ planId: String(dashboardPlanId), plan: data.plan, error: '' });
    }).catch((requestError) => {
      if (active) setDashboardPlanResult({
        planId: String(dashboardPlanId),
        plan: null,
        error: requestError.response?.data?.error || 'Unable to load this subject dashboard.',
      });
    });
    return () => { active = false; };
  }, [activePage, dashboardPlanId, isTeacher]);
  const dashboardPlanMatches = Boolean(dashboardPlanId) && dashboardPlanResult.planId === String(dashboardPlanId);
  const dashboardPlan = dashboardPlanMatches ? dashboardPlanResult.plan : null;
  const dashboardPlanLoading = Boolean(dashboardPlanId) && !dashboardPlanMatches;
  const dashboardPlanError = dashboardPlanMatches ? dashboardPlanResult.error : '';

  const linkedPlanTests = useMemo(
    () => plan?.units.flatMap((unit) => unit.tests || []).filter((item) => item.testId) || [],
    [plan],
  );
  useEffect(() => {
    if (!linkedPlanTests.length || !isTeacher) {
      return undefined;
    }
    let active = true;
    Promise.all(linkedPlanTests.map(async (plannedTest) => {
      try {
        const { data } = await api.get(`/teacher/plan-tests/${plannedTest.id}/results`);
        return [plannedTest.id, data];
      } catch (requestError) {
        return [plannedTest.id, { loadError: requestError.response?.data?.error || 'Unable to load test results.' }];
      }
    })).then((entries) => {
      if (active) {
        setStudentResults(Object.fromEntries(entries));
        if (entries.some(([, result]) => result?.loadError)) setError('Some linked test results could not be loaded.');
      }
    });
    return () => { active = false; };
  }, [linkedPlanTests, isTeacher]);

  const selectedAssignment = useMemo(
    () => assignments.find((item) => `${item.classId}:${item.subjectId}` === wizardAssignment),
    [assignments, wizardAssignment],
  );
  const score = useMemo(() => plan ? getTeacherScore(plan) : null, [plan]);
  const dashboardScore = useMemo(() => dashboardPlan ? getTeacherScore(dashboardPlan) : null, [dashboardPlan]);
  const dashboardActivities = useMemo(() => getRecentPlanActivities(dashboardPlan), [dashboardPlan]);
  const dashboardUnits = dashboardPlan?.units || [];
  const dashboardSubtopicCount = dashboardUnits.reduce((total, unit) => total + (unit.subtopics || []).length, 0);
  const dashboardTestCount = dashboardUnits.reduce((total, unit) => total + (unit.tests || []).length, 0);

  const setUnitField = (unitIndex, field, value) => setUnits((current) => current.map((unit, index) => index === unitIndex ? { ...unit, [field]: value } : unit));
  const uploadTeacherPlanUnitImage = async (file) => {
    const payload = new FormData();
    payload.append('image', file);
    const { data } = await api.post('/teacher/plan-units/image', payload, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return data.imageUrl;
  };
  const setSubtopic = (unitIndex, subtopicIndex, value) => setUnits((current) => current.map((unit, index) => index !== unitIndex ? unit : {
    ...unit, subtopics: unit.subtopics.map((subtopic, itemIndex) => itemIndex === subtopicIndex ? { ...subtopic, title: value } : subtopic),
  }));
  const setUnitTests = (unitIndex, count) => setUnits((current) => current.map((unit, index) => index !== unitIndex ? unit : {
    ...unit, tests: Array.from({ length: count }, (_unused, testIndex) => unit.tests[testIndex] || blankTest()),
  }));
  const setTestField = (unitIndex, testIndex, field, value) => setUnits((current) => current.map((unit, index) => index !== unitIndex ? unit : {
    ...unit, tests: unit.tests.map((test, itemIndex) => itemIndex === testIndex ? { ...test, [field]: value } : test),
  }));

  const beginPlan = () => {
    if (!selectedAssignment) return setError('Choose one of your assigned classes and subjects first.');
    setError('');
    if (wizardUnitsAssignment !== wizardAssignment || units.length !== unitCount) {
      setUnits(newUnits(unitCount));
      setWizardUnitsAssignment(wizardAssignment);
    }
    setCurrentUnitIndex(0);
    setWizardStep(1);
  };

  const isUnitComplete = (unit) => Boolean(
    unit?.title.trim()
    && unit.startsOn
    && unit.endsOn
    && unit.startsOn <= unit.endsOn
    && unit.subtopics.length
    && unit.subtopics.every((item) => item.title.trim())
    && unit.tests.every((item) => item.title.trim() && item.startsAt && item.endsAt && item.startsAt <= item.endsAt),
  );

  const getUnitChecks = (unit) => [
    { label: 'Unit topic', complete: Boolean(unit?.title.trim()) },
    { label: 'Start and end dates', complete: Boolean(unit?.startsOn && unit?.endsOn && unit.startsOn <= unit.endsOn) },
    { label: 'Subtopics', complete: Boolean(unit?.subtopics.length && unit.subtopics.every((item) => item.title.trim())) },
    { label: 'Tests', complete: unit?.tests.every((item) => item.title.trim() && item.startsAt && item.endsAt && item.startsAt <= item.endsAt) ?? false },
  ];

  const moveToNextUnit = () => {
    if (!isUnitComplete(units[currentUnitIndex])) {
      setShowUnitValidation(true);
      setError('Complete the highlighted fields before continuing.');
      return;
    }
    setError('');
    setShowUnitValidation(false);
    if (currentUnitIndex < units.length - 1) setCurrentUnitIndex((index) => index + 1);
    else setWizardStep(2);
  };

  const createPlan = async () => {
    if (!selectedAssignment || units.some((unit) => !isUnitComplete(unit))) {
      return setError('Complete each unit, subtopic, and planned test before continuing.');
    }
    setSaving(true);
    setError('');
    try {
      const { data } = await api.post('/teacher/plans', {
        classId: Number(selectedAssignment.classId),
        subjectId: Number(selectedAssignment.subjectId),
        passPercentage: Number(passPercentage),
        guidelinesTitle: guidelinesTitle.trim(),
        guidelines: guidelines.map((item) => item.trim()).filter(Boolean).join('\n'),
        units,
      });
      setNotice('Teacher plan created successfully.');
      setWizardStep(0);
      setWizardAssignment('');
      setUnits([]);
      await loadPageData();
      await loadPlan(data.id);
      onNavigate('teacher-plan-performance');
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to save the teacher plan.');
    } finally {
      setSaving(false);
    }
  };

  const openEditor = async (id) => {
    await loadPlan(id);
    try {
      const { data } = await api.get(`/teacher/plans/${id}`);
      setEditFields({
        passPercentage: data.plan.passPercentage,
        guidelinesTitle: data.plan.guidelinesTitle || '',
        guidelines: (data.plan.guidelines || '').split('\n'),
      });
      setEditUnits(data.plan.units.map((unit) => ({
        ...unit,
        tests: unit.tests.map((test) => ({
          ...test,
          startsAt: toDateTimeLocal(test.startsAt),
          endsAt: toDateTimeLocal(test.endsAt),
        })),
      })));
      setEditingPlan(true);
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to open the plan editor.');
    }
  };

  const savePlanEdit = async (event) => {
    event.preventDefault();
    if (!editFields) return;
    setSaving(true);
    try {
      await api.put(`/teacher/plans/${selectedPlanId}`, {
        passPercentage: Number(editFields.passPercentage),
        guidelinesTitle: editFields.guidelinesTitle,
        guidelines: editFields.guidelines.filter((item) => item.trim()).join('\n'),
        units: editUnits,
      });
      setEditingPlan(false);
      setNotice('Plan settings updated.');
      await loadPlan(selectedPlanId);
      await loadPageData();
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to update plan settings.');
    } finally {
      setSaving(false);
    }
  };

  const downloadPlan = async (id) => {
    try {
      const { data } = await api.get(`/teacher/plans/${id}/pdf`, { responseType: 'blob' });
      const url = URL.createObjectURL(data);
      const link = document.createElement('a');
      link.href = url;
      link.download = `teacher-plan-report-${id}.pdf`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice('Teacher plan report downloaded.');
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to download the teacher plan.');
    }
  };

  const toggleSubtopic = async (item) => {
    try {
      await api.patch(`/teacher/plan-subtopics/${item.id}/completion`, { completed: !item.completedAt });
      await loadPlan(selectedPlanId);
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to update subtopic progress.');
    }
  };

  const linkTest = async (plannedTestId, testId, deliveryMode) => {
    if (!testId) return;
    try {
      await api.post(`/teacher/plan-tests/${plannedTestId}/link`, { testId: Number(testId), ...(deliveryMode ? { deliveryMode } : {}) });
      setNotice(deliveryMode ? `Test delivery set to ${deliveryMode}.` : 'Test linked to the planned unit.');
      await loadPlan(selectedPlanId);
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to link the test.');
    }
  };

  const saveManualTestScores = async (plannedTestId, scoresToSave) => {
    try {
      await api.put(`/teacher/plan-tests/${plannedTestId}/scores`, { scores: scoresToSave });
      setNotice('Manual test scores saved and added to the Teacher Plan results.');
      await loadPlan(selectedPlanId);
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to save manual test scores.');
      throw requestError;
    }
  };

  const downloadManualTestPaper = async (plannedTestId, openForPrint = false) => {
    const printWindow = openForPrint ? window.open('about:blank', '_blank') : null;
    if (openForPrint && !printWindow) {
      setError('Allow pop-ups for this site to open the printable PDF.');
      return;
    }
    try {
      const { data } = await api.get(`/teacher/plan-tests/${plannedTestId}/paper.pdf`, { responseType: 'blob' });
      const url = URL.createObjectURL(data);
      if (printWindow) {
        printWindow.document.title = `Printable test ${plannedTestId}`;
        printWindow.location.href = url;
        window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      } else {
        const link = document.createElement('a');
        link.href = url;
        link.download = `manual-test-${plannedTestId}.pdf`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      setError('');
    } catch (requestError) {
      printWindow?.close();
      setError(requestError.response?.data?.error || 'Unable to download the manual test paper.');
    }
  };

  const submitScore = async (subtopicId) => {
    try {
      await api.patch(`/teacher/plan-subtopics/${subtopicId}/score`, {
        score: Number(scores[`value-${subtopicId}`] ?? 0),
        note: scores[`note-${subtopicId}`] || '',
      });
      setNotice('Subtopic score saved.');
      if (selectedPlanId) await loadPlan(selectedPlanId);
      await loadPageData();
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to save subtopic score.');
    }
  };

  const reviewAppeal = async (appealId, status) => {
    try {
      await api.patch(`/teacher/plan-appeals/${appealId}`, { status, reviewNote: appealNotes[appealId] || '' });
      setNotice(`Reclamation ${status}.`);
      await loadPageData();
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to update reclamation.');
    }
  };

  const teacherPlans = assignments.filter((item) => item.planId);
  const clearAppealCreate = useCallback(() => setOpenAppealCreate(false), []);

  return (
    <main className="space-y-6">
      <header className="inoni-page-heading rounded-3xl p-6 text-white shadow-xl sm:p-8">
        <p className="inoni-page-heading-eyebrow">TEACHER PLAN</p>
        <h1 className="inoni-page-heading-title mt-3 font-display">{isTeacherReports ? 'Teacher Plan Reports' : isDosReports ? 'Teacher Plan · Reports' : isDosReclamations || (isTeacher && activePage === 'teacher-plan-appeals') ? 'Teacher Plan · Reclamations' : isDocScoring ? 'Teacher Plan · Plan Marks Review' : isTestReview ? 'Teacher Plan · Test Review' : isDosDashboard ? 'Teacher Plan Overview' : isReview ? 'Teacher Plan · Subject Preview' : activePage === 'teacher-plan-dashboard' ? 'Teacher Plan Dashboard' : 'Teacher plan workspace'}</h1>
        <p className="inoni-page-heading-description max-w-2xl">{isTeacherReports ? 'View your saved plans, track the latest reclamation decisions, and download or print your reports.' : isDosReports ? 'Generate, view, edit DOS scores, and download reports from saved Teacher Plan data.' : isDosReclamations ? 'Review teacher reclamations, update an affected score when justified, and track the decision history.' : isTeacher && activePage === 'teacher-plan-appeals' ? 'Submit a request for review and track DOS feedback, scores, and the progress of your reclamation.' : isDocScoring ? 'Review the system-calculated plan score and the DOS marks, feedback, and scoring history.' : isTestReview ? 'Review planned tests, inspect questions and answers, and see student performance using saved school data.' : isDosDashboard ? 'Track each teacher’s lesson planning, prepared tests, and student pass rates in tests and exams.' : isReview ? 'Preview teachers’ plans, including units, subtopics, tests, completion, and scores.' : 'Plan units, subtopics and tests, then track completion and teaching performance.'}</p>
      </header>

      {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>}
      {notice && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}<button type="button" className="ml-3 font-bold" onClick={() => setNotice('')} aria-label="Dismiss notice">×</button></div>}
      {loading && <p className="text-sm text-slate-500">Loading teacher plan data…</p>}

      {isTestReview && <TeacherPlanTestReview />}
      {isDocScoring && <TeacherPlanDocScoring />}
      {isDosReclamations && <TeacherPlanReclamations />}
      {isDosReports && <TeacherPlanReports user={user} />}
      {isTeacherReports && <TeacherPlanTeacherReports user={user} onEditPlan={async (id) => { onNavigate('teacher-plan-planning'); await openEditor(id); }} />}

      {isReview && (
        activePage === 'teacher-plan-review' &&
        <ReviewWorkspace
          plans={reviewPlans}
          appeals={appeals}
          plan={plan}
          selectedPlanId={selectedPlanId}
          teacherId={reviewTeacherId}
          onTeacherChange={(value) => { setReviewTeacherId(value); setSelectedPlanId(''); setPlan(null); setReviewUnitId(''); setReviewSubtopicId(''); }}
          unitId={reviewUnitId}
          subtopicId={reviewSubtopicId}
          detailTab={reviewDetailTab}
          onDetailTab={setReviewDetailTab}
          onUnitChange={(value, selected) => {
            setReviewUnitId(value);
            setReviewSubtopicId(String(selected?.units.find((unit) => String(unit.id) === value)?.subtopics[0]?.id || ''));
          }}
          onSubtopicChange={setReviewSubtopicId}
          onSelectPlan={selectReviewPlan}
          scores={scores}
          onScoreChange={(id, key, value) => setScores((current) => ({ ...current, [`${key}-${id}`]: value }))}
          onSaveScore={submitScore}
          appealNotes={appealNotes}
          onAppealNote={(id, value) => setAppealNotes((current) => ({ ...current, [id]: value }))}
          onReviewAppeal={reviewAppeal}
        />
      )}

      {isDosDashboard && (
        <DosTeacherPlanDashboard
          plans={dosDashboardRows}
          teachers={dosTeachers}
          teacherId={dosTeacherId}
          onTeacherChange={(value) => { setDosTeacherId(value); setDosPlanId(''); }}
          subjectPlans={dosPlansForTeacher}
          planId={dosPlanId}
          onPlanChange={setDosPlanId}
          filteredPlans={dosFilteredPlans}
          selectedPlan={dosDashboardPlan}
          planLoading={dosDashboardPlanLoading}
          planError={dosDashboardPlanError}
          onViewPlan={(teacherId, id) => { setDosTeacherId(String(teacherId)); setDosPlanId(String(id)); }}
          onNavigate={onNavigate}
          loading={loading}
        />
      )}

      {isTeacher && activePage === 'teacher-plan-dashboard' && (
        <section className="space-y-5">
          <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-5">
            <div className="flex items-center gap-3">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#e8f5f5] text-[#176f7a]"><BookOpen size={21} /></span>
              <div><h2 className="font-display text-lg font-bold text-slate-800">Subject overview</h2><p className="text-xs text-slate-500">{assignments.length} assigned {assignments.length === 1 ? 'subject' : 'subjects'} · Select a subject to view its progress</p></div>
            </div>
            {assignments.length > 0 && <label className="relative block w-full sm:w-80">
              <span className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-slate-500">Class · subject · academic year</span>
              <select value={selectedDashboardAssignment ? `${selectedDashboardAssignment.classId}:${selectedDashboardAssignment.subjectId}` : ''} onChange={(event) => setDashboardSelection(event.target.value)} className="w-full appearance-none rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-3 pr-10 text-sm font-semibold text-slate-700 outline-none transition focus:border-[#68b7bd] focus:bg-white focus:ring-2 focus:ring-[#d8f0f0]">
                {assignments.map((item) => <option key={`${item.classId}-${item.subjectId}`} value={`${item.classId}:${item.subjectId}`}>{item.subjectName} · {item.className} · {item.academicYear}</option>)}
              </select><ChevronDown size={16} className="pointer-events-none absolute bottom-3 right-3 text-slate-500" />
            </label>}
          </div>
          {!assignments.length ? <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><EmptyState text="No class and subject assignments were found for your account." /></div> : <>
            <div className="flex flex-wrap items-center justify-between gap-2 px-1">
              <div><h3 className="font-display text-base font-bold text-slate-800">{selectedDashboardAssignment.subjectName}</h3><p className="mt-0.5 text-xs text-slate-500">{selectedDashboardAssignment.className} · Academic year {selectedDashboardAssignment.academicYear}</p></div>
              <span className={`rounded-full px-3 py-1 text-xs font-bold ${selectedDashboardAssignment.planId ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`}>{selectedDashboardAssignment.planId ? 'Plan active' : 'Plan not created'}</span>
            </div>
            {dashboardPlanError && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{dashboardPlanError}</div>}
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <Metric title="Units planned" value={dashboardPlanLoading ? '…' : dashboardUnits.length} icon={ClipboardCheck} />
              <Metric title="Subtopics" value={dashboardPlanLoading ? '…' : dashboardSubtopicCount} icon={BookOpen} />
              <Metric title="Tests planned" value={dashboardPlanLoading ? '…' : dashboardTestCount} icon={FileText} />
              <Metric title="Target %" value={`${selectedDashboardAssignment.passPercentage ?? 50}%`} icon={Target} />
            </div>
            <div className="grid gap-4 xl:grid-cols-2">
              <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
                <div className="flex items-center gap-2"><span className="grid h-8 w-8 place-items-center rounded-lg bg-violet-50 text-violet-700"><Target size={17} /></span><div><h3 className="font-display font-bold text-slate-800">Marks overview</h3><p className="text-xs text-slate-500">Teaching performance out of 100%</p></div></div>
                {dashboardPlanLoading ? <DashboardLoading /> : dashboardScore ? <DashboardScoreChart score={dashboardScore} /> : <EmptyState text="Create a teacher plan to see its marks overview." />}
              </section>
              <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
                <div className="flex items-center gap-2"><span className="grid h-8 w-8 place-items-center rounded-lg bg-blue-50 text-blue-700"><BarChart3 size={17} /></span><div><h3 className="font-display font-bold text-slate-800">Performance per unit</h3><p className="text-xs text-slate-500">Average DOS subtopic score, shown as a percentage</p></div></div>
                {dashboardPlanLoading ? <DashboardLoading /> : dashboardUnits.length ? <UnitPerformanceChart units={dashboardUnits} /> : <EmptyState text="Planned units will appear here when you create a plan." />}
              </section>
            </div>
            <div className="grid gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(280px,0.8fr)]">
              <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
                <div className="flex items-center gap-2"><span className="grid h-8 w-8 place-items-center rounded-lg bg-cyan-50 text-[#176f7a]"><Clock3 size={17} /></span><div><h3 className="font-display font-bold text-slate-800">Recent activities</h3><p className="text-xs text-slate-500">Latest changes for the selected subject</p></div></div>
                {dashboardPlanLoading ? <DashboardLoading /> : dashboardActivities.length ? <RecentActivityList activities={dashboardActivities} /> : <EmptyState text="No activities recorded for this plan yet." />}
              </section>
              <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
                <h3 className="font-display font-bold text-slate-800">Quick actions</h3><p className="mt-1 text-xs text-slate-500">Shortcuts for the selected subject</p>
                <div className="mt-4 grid gap-2">
                  <button type="button" onClick={() => { if (selectedDashboardAssignment.planId) void openEditor(selectedDashboardAssignment.planId); else { setWizardAssignment(`${selectedDashboardAssignment.classId}:${selectedDashboardAssignment.subjectId}`); onNavigate('teacher-plan-planning'); } }} className="inline-flex items-center gap-2 rounded-xl bg-[#197b86] px-4 py-3 text-left text-sm font-bold text-white transition hover:bg-[#146a74]"><Plus size={16} />{selectedDashboardAssignment.planId ? 'Edit Teacher Plan' : 'Create Teacher Plan'}</button>
                  <button type="button" disabled={!selectedDashboardAssignment.planId} onClick={async () => { if (await loadPlan(selectedDashboardAssignment.planId)) onNavigate('teacher-plan-performance'); }} className="inline-flex items-center gap-2 rounded-xl border border-[#b8dcdf] bg-[#f2fafa] px-4 py-3 text-left text-sm font-bold text-[#176f7a] transition hover:bg-[#e5f5f5] disabled:cursor-not-allowed disabled:opacity-50"><Eye size={16} />View My Units</button>
                  <button type="button" disabled={!selectedDashboardAssignment.planId} onClick={async () => { if (await loadPlan(selectedDashboardAssignment.planId)) onNavigate('upload-test'); }} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-left text-sm font-bold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"><FileText size={16} />Prepare Test</button>
                  <button type="button" disabled={!selectedDashboardAssignment.planId} onClick={async () => { if (await loadPlan(selectedDashboardAssignment.planId)) { setAppealPlanId(String(selectedDashboardAssignment.planId)); setOpenAppealCreate(true); onNavigate('teacher-plan-appeals'); } }} className="inline-flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-left text-sm font-bold text-rose-700 transition hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-50"><Send size={16} />Submit Reclamation</button>
                </div>
              </section>
            </div>
          </>}
        </section>
      )}

      {isTeacher && activePage === 'teacher-plan-planning' && (
        <section className="space-y-5">
          <ol aria-label="Plan creation progress" className="grid grid-cols-3 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            {['Setup', 'Plan units', 'Review'].map((label, index) => {
              const currentStep = wizardStep === 0 ? 0 : wizardStep === 1 ? 1 : 2;
              const complete = index < currentStep;
              const active = index === currentStep;
              return <li key={label} aria-current={active ? 'step' : undefined} className={`flex items-center gap-2 border-r border-slate-100 px-3 py-3 last:border-r-0 sm:px-5 ${active ? 'bg-cyan-50' : ''}`}>
                <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-bold ${complete ? 'bg-emerald-100 text-emerald-800' : active ? 'bg-[#197b86] text-white' : 'bg-slate-100 text-slate-500'}`}>{complete ? <CheckCircle2 size={15} /> : index + 1}</span>
                <span className={`text-xs font-bold sm:text-sm ${active ? 'text-cyan-900' : 'text-slate-500'}`}>{label}</span>
              </li>;
            })}
          </ol>
          {!wizardStep ? <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
            <h2 className="font-display text-lg font-bold text-slate-800">Start a new academic-year plan</h2>
            <p className="mt-1 text-sm text-slate-500">Choose an assigned subject and the number of units to plan.</p>
            <div className="mt-5 grid gap-4 sm:grid-cols-[1fr_180px_auto] sm:items-end">
              <label className="block text-sm font-semibold text-slate-700">Class · subject · academic year
                <select value={wizardAssignment} onChange={(event) => setWizardAssignment(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 font-normal">
                  <option value="">Choose an assignment</option>
                  {assignments.map((item) => <option key={`${item.classId}-${item.subjectId}`} value={`${item.classId}:${item.subjectId}`} disabled={Boolean(item.planId)}>{item.className} · {item.subjectName} · {item.academicYear}{item.planId ? ' (plan exists)' : ''}</option>)}
                </select>
              </label>
              <label className="block text-sm font-semibold text-slate-700">Number of units
                <input type="number" min="1" max="50" value={unitCount} onChange={(event) => { const value = Number(event.target.value); if (Number.isInteger(value)) setUnitCount(Math.max(1, Math.min(50, value))); }} className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-2.5" />
              </label>
              <button type="button" onClick={beginPlan} className="rounded-xl bg-[#197b86] px-5 py-3 text-sm font-bold text-white transition hover:bg-[#146a74]">Start planning</button>
            </div>
            {teacherPlans.length > 0 && <div className="mt-7 border-t border-slate-100 pt-5"><h3 className="text-sm font-bold text-slate-800">Existing plans</h3><div className="mt-3 flex flex-wrap gap-2">{teacherPlans.map((item) => <button key={item.planId} type="button" onClick={() => void openEditor(item.planId)} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:border-cyan-300">{item.className} · {item.subjectName} · {item.academicYear} · Edit</button>)}</div></div>}
          </div> : wizardStep === 1 ? <div className="space-y-5">
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="bg-gradient-to-r from-[#176f7a] to-[#238993] p-5 text-white sm:p-7">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div><p className="text-xs font-bold uppercase tracking-widest text-teal-200">{selectedAssignment?.className} · {selectedAssignment?.subjectName} · {selectedAssignment?.academicYear}</p><h2 className="mt-2 font-display text-xl font-bold sm:text-2xl">Build your unit plan</h2><p className="mt-1 text-sm text-cyan-100">Enter one unit at a time. Your progress is kept as you move between units.</p></div>
                  <div className="rounded-xl border border-white/20 bg-white/10 px-4 py-2 text-center"><b className="block text-xl">{currentUnitIndex + 1}<span className="text-sm font-medium text-cyan-100"> / {units.length}</span></b><span className="text-[10px] uppercase tracking-wide text-cyan-100">Current unit</span></div>
                </div>
                <div className="mt-5 h-2 overflow-hidden rounded-full bg-white/20"><div className="h-full rounded-full bg-teal-300 transition-all duration-300" style={{ width: `${((currentUnitIndex + 1) / units.length) * 100}%` }} /></div>
                <div className="mt-4 flex gap-2 overflow-x-auto pb-1">{units.map((unit, index) => <button key={index} type="button" aria-current={index === currentUnitIndex ? 'step' : undefined} onClick={() => { if (index <= currentUnitIndex || units.slice(0, index).every(isUnitComplete)) { setCurrentUnitIndex(index); setError(''); setShowUnitValidation(false); } }} className={`flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-xs font-bold transition ${index === currentUnitIndex ? 'bg-white text-[#176f7a]' : isUnitComplete(unit) ? 'bg-teal-300/20 text-teal-100' : 'bg-white/10 text-cyan-100 hover:bg-white/20'}`}><span className={`grid h-5 w-5 place-items-center rounded-full text-[10px] ${index === currentUnitIndex ? 'bg-[#197b86] text-white' : isUnitComplete(unit) ? 'bg-teal-300 text-cyan-950' : 'bg-white/20 text-white'}`}>{isUnitComplete(unit) ? <CheckCircle2 size={13} /> : index + 1}</span><span className="max-w-32 truncate">{unit.title || `Unit ${index + 1}`}</span></button>)}</div>
              </div>
              <div className="p-4 sm:p-6"><div className="mb-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">{getUnitChecks(units[currentUnitIndex]).map((check) => <div key={check.label} className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold ${check.complete ? 'border-emerald-100 bg-emerald-50 text-emerald-800' : showUnitValidation ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-slate-200 bg-slate-50 text-slate-600'}`}><CheckCircle2 size={15} />{check.label}<span className="ml-auto">{check.complete ? 'Ready' : 'Required'}</span></div>)}</div><UnitEditor key={currentUnitIndex} unit={units[currentUnitIndex]} index={currentUnitIndex} onUnitField={setUnitField} onImageUpload={uploadTeacherPlanUnitImage} onSubtopic={setSubtopic} onAddSubtopic={(index) => setUnits((current) => current.map((entry, idx) => idx === index ? { ...entry, subtopics: [...entry.subtopics, blankSubtopic()] } : entry))} onRemoveSubtopic={(index, topicIndex) => setUnits((current) => current.map((entry, idx) => idx === index ? { ...entry, subtopics: entry.subtopics.filter((_item, itemIndex) => itemIndex !== topicIndex) } : entry))} onTestCount={setUnitTests} onTestField={setTestField} showValidation={showUnitValidation} />
                <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                  <button type="button" onClick={() => { setError(''); setShowUnitValidation(false); if (currentUnitIndex > 0) setCurrentUnitIndex((index) => index - 1); else setWizardStep(0); }} className="inline-flex items-center gap-2 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-bold text-slate-600 transition hover:bg-slate-50"><ArrowLeft size={16} />{currentUnitIndex === 0 ? 'Back to setup' : 'Previous unit'}</button>
                  <span className="text-xs text-slate-500">{units.filter(isUnitComplete).length} of {units.length} units ready</span>
                  <button type="button" onClick={moveToNextUnit} className="inline-flex items-center gap-2 rounded-xl bg-[#197b86] px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-[#146a74]">{currentUnitIndex === units.length - 1 ? 'Review plan' : 'Save and next unit'}<ArrowRight size={16} /></button>
                </div>
              </div>
            </div>
          </div> : <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
            <div className="flex items-start gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-700"><CheckCircle2 size={20} /></span><div><h2 className="font-display text-lg font-bold text-slate-800">Review plan and set your strategy</h2><p className="mt-1 text-sm text-slate-500">All {units.length} units are ready. Review the summary, then set the pass mark before saving.</p></div></div>
            <div className="mt-5 grid gap-3 sm:grid-cols-2">{units.map((unit, index) => <button key={index} type="button" onClick={() => { setCurrentUnitIndex(index); setWizardStep(1); }} className="rounded-xl border border-slate-200 p-4 text-left transition hover:border-cyan-300 hover:bg-cyan-50/40"><span className="flex items-center justify-between gap-2"><b className="text-sm text-slate-800">Unit {index + 1}: {unit.title}</b><Pencil size={14} className="text-cyan-800" /></span><span className="mt-2 block text-xs text-slate-500">{unit.startsOn} → {unit.endsOn} · {unit.subtopics.length} subtopics · {unit.tests.length} tests</span></button>)}</div>
            <h3 className="mt-7 font-display text-base font-bold text-slate-800">Teaching strategy and pass percentage</h3>
            <label className="mt-5 block text-sm font-semibold text-slate-700">Strategy title<input value={guidelinesTitle} onChange={(event) => setGuidelinesTitle(event.target.value)} maxLength={180} className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-2.5 font-normal" /></label>
            <div className="mt-4 space-y-2"><p className="text-sm font-semibold text-slate-700">Teaching strategies</p>{guidelines.map((item, index) => <div key={index} className="flex gap-2"><textarea value={item} onChange={(event) => setGuidelines((current) => current.map((value, itemIndex) => itemIndex === index ? event.target.value : value))} rows="2" className="min-w-0 flex-1 rounded-xl border border-slate-300 px-3 py-2 font-normal" placeholder={`Strategy ${index + 1}`} /><button type="button" aria-label="Remove strategy" onClick={() => setGuidelines((current) => current.filter((_value, itemIndex) => itemIndex !== index))} className="self-start rounded-lg border border-slate-200 p-2 text-slate-500 hover:text-rose-600"><Trash2 size={16} /></button></div>)}<button type="button" onClick={() => setGuidelines((current) => [...current, ''])} className="inline-flex items-center gap-1 text-sm font-bold text-cyan-800"><Plus size={15} />Add another strategy</button></div>
            <label className="mt-5 block max-w-xs text-sm font-semibold text-slate-700">Student pass mark (%)
              <input type="number" min="1" max="100" value={passPercentage} onChange={(event) => setPassPercentage(Number(event.target.value))} className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-2.5" />
            </label>
            <div className="mt-6 flex flex-wrap gap-3"><button type="button" onClick={() => { setCurrentUnitIndex(units.length - 1); setWizardStep(1); }} className="inline-flex items-center gap-2 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-bold text-slate-600"><ArrowLeft size={16} />Back to units</button><button type="button" disabled={saving} onClick={() => void createPlan()} className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-bold text-white disabled:opacity-60"><Save size={16} />{saving ? 'Saving…' : 'Finish and create plan'}</button></div>
          </div>}
        </section>
      )}

      {isTeacher && activePage === 'teacher-plan-performance' && (
        <section className="space-y-5">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-end gap-4"><label className="min-w-[260px] flex-1 text-sm font-semibold text-slate-700">Select plan
              <select value={selectedPlanId} onChange={(event) => { setSelectedPlanId(event.target.value); if (event.target.value) void loadPlan(event.target.value); else setPlan(null); }} className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 font-normal">
                <option value="">Choose a plan</option>{teacherPlans.map((item) => <option key={item.planId} value={item.planId}>{item.className} · {item.subjectName} · {item.academicYear}</option>)}
              </select>
            </label>{plan && <button type="button" onClick={() => void downloadPlan(plan.id)} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50"><Download size={16} />Download PDF</button>}</div>
          </div>
          {plan && score && <PlanPerformance plan={plan} score={score} studentResults={studentResults} testDrafts={testDrafts} onToggle={toggleSubtopic} onLinkTest={linkTest} onOpenTestBuilder={(plannedTest, deliveryMode) => setTestBuilderConfig({ plannedTest, deliveryMode })} onSaveManualScores={saveManualTestScores} onDownloadManualPaper={downloadManualTestPaper} onOpenAi={() => onNavigate('ai-engine')} />}
          {!plan && !loading && <EmptyState text="Choose a plan to see its completion status, test results, and performance charts." />}
        </section>
      )}

      {isTeacher && activePage === 'teacher-plan-appeals' && (
        <TeacherPlanAppeals
          preferredPlanId={appealPlanId}
          initialPage={openAppealCreate ? 'create' : 'list'}
          onInitialPageConsumed={clearAppealCreate}
        />
      )}

      {testBuilderConfig && plan && <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/60 p-3 sm:p-6">
        <div className="max-h-[96vh] w-full max-w-4xl overflow-y-auto rounded-2xl bg-white shadow-2xl">
          <UploadTestSidebar
            fullPage
            classId={plan.classId}
            subjectId={plan.subjectId}
            planTestId={testBuilderConfig.plannedTest.id}
            initialTestId={testBuilderConfig.plannedTest.testId || null}
            deliveryMode={testBuilderConfig.deliveryMode}
            startWithNewTest={!testBuilderConfig.plannedTest.testId}
            initialTitle={testBuilderConfig.plannedTest.title}
            onClose={async () => {
              const planId = plan.id;
              setTestBuilderConfig(null);
              await loadPlan(planId);
            }}
          />
        </div>
      </div>}

      {editingPlan && editFields && <div className="fixed inset-0 z-[80] grid place-items-center bg-slate-900/50 p-4"><form onSubmit={savePlanEdit} className="flex max-h-[90vh] w-full max-w-4xl flex-col rounded-2xl bg-white p-6 shadow-2xl"><div className="flex items-center justify-between"><h2 className="font-display text-lg font-bold text-slate-800">Edit teacher plan</h2><button type="button" onClick={() => setEditingPlan(false)} aria-label="Close editor"><X size={18} /></button></div><div className="mt-4 space-y-4 overflow-y-auto pr-1"><label className="block text-sm font-semibold text-slate-700">Strategy title<input value={editFields.guidelinesTitle} onChange={(event) => setEditFields((current) => ({ ...current, guidelinesTitle: event.target.value }))} className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-2.5 font-normal" /></label><label className="block max-w-xs text-sm font-semibold text-slate-700">Pass mark (%)<input type="number" min="1" max="100" value={editFields.passPercentage} onChange={(event) => setEditFields((current) => ({ ...current, passPercentage: event.target.value }))} className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-2.5 font-normal" /></label><div className="space-y-2"><span className="text-sm font-semibold text-slate-700">Strategies</span>{editFields.guidelines.map((item, index) => <div key={index} className="flex gap-2"><textarea value={item} onChange={(event) => setEditFields((current) => ({ ...current, guidelines: current.guidelines.map((value, itemIndex) => itemIndex === index ? event.target.value : value) }))} rows="2" className="flex-1 rounded-xl border border-slate-300 px-3 py-2 font-normal" /><button type="button" onClick={() => setEditFields((current) => ({ ...current, guidelines: current.guidelines.filter((_value, itemIndex) => index !== itemIndex) }))} className="rounded-lg border border-slate-200 p-2 text-slate-500"><Trash2 size={16} /></button></div>)}<button type="button" onClick={() => setEditFields((current) => ({ ...current, guidelines: [...current.guidelines, ''] }))} className="text-sm font-bold text-cyan-800">+ Add strategy</button></div><h3 className="font-display font-bold text-slate-800">Edit units, subtopics and tests</h3>{editUnits.map((unit, index) => <UnitEditor key={unit.id || index} unit={unit} index={index} onUnitField={(unitIndex, field, value) => setEditUnits((current) => current.map((entry, itemIndex) => itemIndex === unitIndex ? { ...entry, [field]: value } : entry))} onImageUpload={uploadTeacherPlanUnitImage} onSubtopic={(unitIndex, subtopicIndex, value) => setEditUnits((current) => current.map((entry, itemIndex) => itemIndex !== unitIndex ? entry : { ...entry, subtopics: entry.subtopics.map((item, topicIndex) => topicIndex === subtopicIndex ? { ...item, title: value } : item) }))} onAddSubtopic={(unitIndex) => setEditUnits((current) => current.map((entry, itemIndex) => itemIndex === unitIndex ? { ...entry, subtopics: [...entry.subtopics, blankSubtopic()] } : entry))} onRemoveSubtopic={(unitIndex, subtopicIndex) => setEditUnits((current) => current.map((entry, itemIndex) => itemIndex === unitIndex ? { ...entry, subtopics: entry.subtopics.filter((_item, topicIndex) => topicIndex !== subtopicIndex) } : entry))} onTestCount={(unitIndex, count) => setEditUnits((current) => current.map((entry, itemIndex) => itemIndex !== unitIndex ? entry : { ...entry, tests: Array.from({ length: count }, (_item, testIndex) => entry.tests[testIndex] || blankTest()) }))} onTestField={(unitIndex, testIndex, field, value) => setEditUnits((current) => current.map((entry, itemIndex) => itemIndex !== unitIndex ? entry : { ...entry, tests: entry.tests.map((item, testIndexInUnit) => testIndexInUnit === testIndex ? { ...item, [field]: value } : item) }))} onRemoveUnit={(unitIndex) => setEditUnits((current) => current.filter((_item, itemIndex) => itemIndex !== unitIndex))} />)}<button type="button" onClick={() => setEditUnits((current) => [...current, blankUnit()])} className="inline-flex items-center gap-2 rounded-lg border border-cyan-200 px-3 py-2 text-sm font-bold text-cyan-800"><Plus size={15} />Add unit</button></div><div className="mt-5 flex justify-end gap-2 border-t border-slate-100 pt-4"><button type="button" onClick={() => setEditingPlan(false)} className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-bold text-slate-600">Cancel</button><button disabled={saving} className="inline-flex items-center gap-2 rounded-xl bg-cyan-800 px-5 py-2.5 text-sm font-bold text-white"><Save size={16} />Save changes</button></div></form></div>}
    </main>
  );
}

function UnitEditor({ unit, index, onUnitField, onImageUpload, onSubtopic, onAddSubtopic, onRemoveSubtopic, onTestCount, onTestField, onRemoveUnit, showValidation = false }) {
  const [uploadingImage, setUploadingImage] = useState(false);
  const [imageError, setImageError] = useState('');
  const handleImage = async (file) => {
    if (!file) return;
    setUploadingImage(true);
    setImageError('');
    try {
      const imageUrl = await onImageUpload(file);
      onUnitField(index, 'imageUrl', imageUrl);
    } catch (requestError) {
      setImageError(requestError.response?.data?.error || 'Unable to upload the unit image.');
    } finally {
      setUploadingImage(false);
    }
  };
  const fieldStyle = (invalid) => `mt-1.5 w-full rounded-xl border px-3 py-2.5 text-sm font-normal outline-none transition focus:border-cyan-600 focus:ring-2 focus:ring-cyan-100 ${showValidation && invalid ? 'border-rose-400 bg-rose-50/40' : 'border-slate-300'}`;
  return <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
    <div className="mb-4 flex items-center justify-between gap-3 text-cyan-800"><div className="flex items-center gap-2"><BookOpen size={18} /><h3 className="font-display text-base font-bold">Unit {index + 1}</h3></div>{onRemoveUnit && <button type="button" onClick={() => onRemoveUnit(index)} className="inline-flex items-center gap-1 text-xs font-bold text-rose-700"><Trash2 size={14} />Remove unit</button>}</div>
    <div className="grid gap-3 sm:grid-cols-3"><label className="text-xs font-bold text-slate-600 sm:col-span-3">Unit topic<input required value={unit.title} onChange={(event) => onUnitField(index, 'title', event.target.value)} aria-invalid={showValidation && !unit.title.trim()} className={fieldStyle(!unit.title.trim())} placeholder="Unit / topic name" /></label><div className="sm:col-span-3"><label className="block text-xs font-bold text-slate-600">Unit cover image <span className="font-normal text-slate-400">(optional · shown as a 16:9 card image in Our Programs)</span><input type="file" accept="image/jpeg,image/png,image/webp" disabled={uploadingImage} onChange={(event) => { void handleImage(event.target.files?.[0]); event.target.value = ''; }} className="mt-1.5 block w-full rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3 text-xs file:mr-3 file:rounded-lg file:border-0 file:bg-cyan-800 file:px-3 file:py-2 file:text-xs file:font-bold file:text-white" /></label>{uploadingImage && <p className="mt-2 text-xs font-semibold text-cyan-800">Uploading and preparing image…</p>}{imageError && <p role="alert" className="mt-2 text-xs font-semibold text-rose-700">{imageError}</p>}{unit.imageUrl && <img src={`${API_ORIGIN}${unit.imageUrl}`} alt={`${unit.title || `Unit ${index + 1}`} cover`} className="mt-3 aspect-video w-full max-w-xl rounded-xl border border-slate-200 object-cover shadow-sm" />}</div><label className="text-xs font-bold text-slate-600">Start date<input required type="date" value={unit.startsOn} onChange={(event) => onUnitField(index, 'startsOn', event.target.value)} aria-invalid={showValidation && !unit.startsOn} className={fieldStyle(!unit.startsOn)} /></label><label className="text-xs font-bold text-slate-600">End date<input required type="date" value={unit.endsOn} onChange={(event) => onUnitField(index, 'endsOn', event.target.value)} aria-invalid={showValidation && (!unit.endsOn || (unit.startsOn && unit.startsOn > unit.endsOn))} className={fieldStyle(!unit.endsOn || Boolean(unit.startsOn && unit.startsOn > unit.endsOn))} /></label><div className="grid content-end text-xs text-slate-400"><CalendarDays size={16} /> Set when this unit starts and finishes.</div></div>
    {showValidation && unit.startsOn && unit.endsOn && unit.startsOn > unit.endsOn && <p role="alert" className="mt-2 text-xs font-semibold text-rose-700">The end date must be on or after the start date.</p>}
    <div className="mt-5 border-t border-slate-100 pt-4"><div className="flex items-center justify-between"><div><h4 className="text-sm font-bold text-slate-800">Subtopics</h4><p className="mt-0.5 text-xs text-slate-500">Add at least one subtopic for this unit.</p></div><button type="button" onClick={() => onAddSubtopic(index)} className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-bold text-cyan-800 transition hover:bg-cyan-50"><Plus size={14} />Add subtopic</button></div><div className="mt-3 space-y-2">{unit.subtopics.map((item, subtopicIndex) => <div key={subtopicIndex} className="flex gap-2"><input value={item.title} onChange={(event) => onSubtopic(index, subtopicIndex, event.target.value)} aria-label={`Subtopic ${subtopicIndex + 1}`} aria-invalid={showValidation && !item.title.trim()} className={`min-w-0 flex-1 rounded-lg border px-3 py-2 text-sm outline-none transition focus:border-cyan-600 focus:ring-2 focus:ring-cyan-100 ${showValidation && !item.title.trim() ? 'border-rose-400 bg-rose-50/40' : 'border-slate-300'}`} placeholder={`Subtopic ${subtopicIndex + 1}`} /><button type="button" aria-label="Remove subtopic" disabled={unit.subtopics.length === 1} onClick={() => onRemoveSubtopic(index, subtopicIndex)} className="rounded-lg border border-slate-200 p-2 text-slate-500 transition hover:border-rose-200 hover:text-rose-600 disabled:opacity-30"><Trash2 size={15} /></button></div>)}</div></div>
    <div className="mt-5 border-t border-slate-100 pt-4"><label className="block max-w-xs text-sm font-bold text-slate-800">Number of tests on this unit<input type="number" min="0" max="20" value={unit.tests.length} onChange={(event) => onTestCount(index, Math.max(0, Math.min(20, Number(event.target.value))))} className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal outline-none focus:border-cyan-600 focus:ring-2 focus:ring-cyan-100" /></label>{unit.tests.map((test, testIndex) => {
      const invalidTestDates = Boolean(test.startsAt && test.endsAt && test.startsAt > test.endsAt);
      return <div key={testIndex} className="mt-3 grid gap-3 rounded-xl border border-slate-100 bg-slate-50 p-3 sm:grid-cols-3"><label className="text-xs font-bold text-slate-600 sm:col-span-3">Test {testIndex + 1} name<input value={test.title} onChange={(event) => onTestField(index, testIndex, 'title', event.target.value)} aria-invalid={showValidation && !test.title.trim()} className={`mt-1.5 w-full rounded-lg border bg-white px-3 py-2 text-sm font-normal outline-none transition focus:border-cyan-600 focus:ring-2 focus:ring-cyan-100 ${showValidation && !test.title.trim() ? 'border-rose-400' : 'border-slate-300'}`} placeholder="Name of test" /></label><label className="text-xs font-bold text-slate-600">Test date<input type="datetime-local" value={test.startsAt} onChange={(event) => onTestField(index, testIndex, 'startsAt', event.target.value)} aria-invalid={showValidation && !test.startsAt} className={`mt-1.5 w-full rounded-lg border bg-white px-3 py-2 text-sm font-normal outline-none transition focus:border-cyan-600 focus:ring-2 focus:ring-cyan-100 ${showValidation && !test.startsAt ? 'border-rose-400' : 'border-slate-300'}`} /></label><label className="text-xs font-bold text-slate-600">Expires at<input type="datetime-local" value={test.endsAt} onChange={(event) => onTestField(index, testIndex, 'endsAt', event.target.value)} aria-invalid={showValidation && (!test.endsAt || invalidTestDates)} className={`mt-1.5 w-full rounded-lg border bg-white px-3 py-2 text-sm font-normal outline-none transition focus:border-cyan-600 focus:ring-2 focus:ring-cyan-100 ${showValidation && (!test.endsAt || invalidTestDates) ? 'border-rose-400' : 'border-slate-300'}`} /></label><p className="self-end text-xs text-slate-500">Create and save the test from Plan performance.</p>{showValidation && invalidTestDates && <p role="alert" className="text-xs font-semibold text-rose-700 sm:col-span-3">The expiry must be on or after the test date.</p>}</div>;
    })}</div>
  </article>;
}

function PlanPerformance({ plan, score, studentResults, testDrafts, onToggle, onLinkTest, onOpenTestBuilder, onSaveManualScores, onDownloadManualPaper, onOpenAi }) {
  const [deliveryModes, setDeliveryModes] = useState({});
  return <>
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(250px,0.55fr)]">
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="font-display text-lg font-bold text-slate-800">{plan.className} · {plan.subjectName}</h2><p className="mt-1 text-sm text-slate-500">Academic year {plan.academicYear} · Pass target {plan.passPercentage}%</p>
        {plan.guidelinesTitle && <h3 className="mt-4 text-sm font-bold text-slate-800">{plan.guidelinesTitle}</h3>}
        {plan.guidelines && <ul className="mt-2 list-inside list-disc space-y-1 text-sm text-slate-600">{plan.guidelines.split('\n').filter(Boolean).map((item, index) => <li key={index}>{item}</li>)}</ul>}
        <div className="mt-5 flex flex-wrap gap-2"><button type="button" onClick={onOpenAi} className="inline-flex items-center gap-2 rounded-xl border border-violet-200 bg-violet-50 px-4 py-2.5 text-sm font-bold text-violet-800"><Sparkles size={16} />Generate questions with AI</button></div>
      </section>
      <section className="flex items-center gap-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="grid h-28 w-28 shrink-0 place-items-center rounded-full" style={{ background: `conic-gradient(#0f6a8a ${score.percentage}%, #e2e8f0 0)` }}><div className="grid h-20 w-20 place-items-center rounded-full bg-white"><span className="text-center"><b className="block text-2xl text-slate-800">{score.percentage}%</b><small className="text-[10px] text-slate-500">overall</small></span></div></div>
        <div className="min-w-0 flex-1"><h3 className="font-display font-bold text-slate-800">Teaching performance</h3><p className="mt-1 text-xs text-slate-500">Four components, each scored out of 10.</p><div className="mt-3 space-y-2">{score.components.map((item) => <div key={item.label} className="flex justify-between gap-3 text-xs"><span className="text-slate-600">{item.label}</span><b className="text-slate-800">{item.score.toFixed(1)}/10</b></div>)}</div></div>
      </section>
    </div>
    <section className="space-y-4">{plan.units.map((unit, index) => {
      const unitScore = unit.subtopics.length ? unit.subtopics.reduce((total, item) => total + Number(item.score || 0), 0) / unit.subtopics.length : 0;
      return <article key={unit.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-display text-base font-bold text-slate-800">Unit {index + 1}: {unit.title}</h3><p className="mt-1 text-xs text-slate-500">{unit.startsOn || 'Start not set'} — {unit.endsOn || 'End not set'} · Subtopic average {unitScore.toFixed(1)}/10</p></div><div className="h-2 w-36 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-cyan-700" style={{ width: `${unitScore * 10}%` }} /></div></div>
        {unit.subtopics.length > 0 && <div className="mt-4 divide-y divide-slate-100">{unit.subtopics.map((item) => {
          const subtopicScore = Number(item.score || 0);
          return <div key={item.id} className="flex flex-wrap items-center gap-3 py-3">
            <label className="flex min-w-[220px] flex-1 items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={Boolean(item.completedAt)} onChange={() => void onToggle(item)} className="h-4 w-4 accent-cyan-800" />{item.title}</label>
            <span className={`text-xs font-semibold ${item.completedAt ? 'text-emerald-700' : 'text-slate-400'}`}>{item.completedAt ? 'Completed' : 'In progress'}</span>
            <div className="flex min-w-32 items-center gap-2"><span className="min-w-20 text-right text-xs font-bold text-slate-700">{item.score === null || item.score === undefined ? 'Not graded' : `${subtopicScore.toFixed(1)}/10`}</span><div className="h-2 w-20 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-violet-600" style={{ width: `${subtopicScore * 10}%` }} /></div></div>
          </div>;
        })}</div>}
        {unit.tests.map((item) => {
          const testResult = item.testId ? studentResults[item.id] : null;
          const testDraftOptions = testDrafts.filter((draft) => Number(draft.classId) === Number(plan.classId) && Number(draft.subjectId) === Number(plan.subjectId));
          const currentMode = deliveryModes[item.id] || item.deliveryMode || 'online';
          return <div key={item.id} className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div><p className="text-sm font-semibold text-slate-800">{item.title}</p><p className="mt-1 text-xs text-slate-500">{item.startsAt ? new Date(item.startsAt).toLocaleString() : 'Date not set'} · expires {item.endsAt ? new Date(item.endsAt).toLocaleString() : 'not set'}</p></div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="text-xs font-semibold text-slate-600">Test delivery
                  <select value={currentMode} onChange={(event) => {
                    const mode = event.target.value;
                    setDeliveryModes((current) => ({ ...current, [item.id]: mode }));
                    if (item.testId) void onLinkTest(item.id, item.testId, mode);
                  }} className="ml-2 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold">
                    <option value="online">Online test</option><option value="manual">Manual test</option>
                  </select>
                </label>
                {item.testId && <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${item.isPublished && currentMode === 'online' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-700'}`}>{item.isPublished && currentMode === 'online' ? 'Published' : 'Saved draft'}</span>}
              </div>
              {currentMode === 'manual' && <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[10px] text-amber-900">Manual workflow: prepare and print the paper, give it to students, then record each student's marks below.</p>}
            </div>
            {!item.testId && <label className="mt-3 block max-w-xl text-xs font-semibold text-slate-600">Link existing test draft<select defaultValue="" onChange={(event) => { if (event.target.value) void onLinkTest(item.id, event.target.value, currentMode); }} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal"><option value="">Select a saved test</option>{testDraftOptions.map((draft) => <option key={draft.id} value={draft.id}>{draft.title}</option>)}</select></label>}
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={() => onOpenTestBuilder(item, currentMode)} className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-800 px-3 py-2 text-xs font-bold text-white"><Pencil size={13} />{item.testId ? 'Edit questions' : 'Create questions'}</button>
              {item.testId && currentMode === 'manual' && <>
                <button type="button" onClick={() => void onDownloadManualPaper(item.id, true)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700"><FileText size={13} />Print paper</button>
                <button type="button" onClick={() => void onDownloadManualPaper(item.id)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700"><Download size={13} />Download PDF</button>
              </>}
            </div>
            {item.testId && <div className="mt-4 rounded-lg border border-slate-200 bg-white p-3">
              {testResult?.loadError ? <p role="alert" className="text-xs text-rose-700">{testResult.loadError}</p> : <>
                <div className="flex flex-wrap justify-between gap-2 text-xs"><b className="text-slate-700">{currentMode === 'manual' ? 'Manual exam marking' : 'Online student results'}</b><span className="text-slate-600">Average {testResult?.statistics?.averageScore ?? 0}% · Passed {testResult?.statistics?.passed ?? 0} · Below pass {testResult?.statistics?.belowPass ?? 0}</span></div>
                {currentMode === 'manual' && testResult?.results && <ManualScorePanel key={`${item.id}-${testResult.results.map((student) => `${student.studentId}:${student.score ?? ''}`).join(',')}`} results={testResult.results} maxScore={testResult.test?.maxScore || 0} onSave={(scoresToSave) => onSaveManualScores(item.id, scoresToSave)} />}
                {currentMode === 'online' && <div className="mt-2 flex flex-wrap gap-2">{(testResult?.results || []).filter((row) => row.percentage !== null).map((row) => <span key={row.studentId} className={`rounded-lg px-2 py-1 text-xs font-semibold ${row.passed ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>{row.studentName}: {row.percentage}%</span>)}</div>}
                {!testResult?.results?.some((row) => row.percentage !== null) && <p className="mt-2 text-xs text-slate-400">No student scores have been recorded yet.</p>}
                {currentMode === 'manual' && <p className="mt-2 text-[10px] text-slate-500">Enter each student's mark, then select <b>Save aggregate scores</b>. Percentages and pass results update after saving.</p>}
              </>}
            </div>}
          </div>;
        })}
      </article>;
    })}</section>
  </>;
}

function ManualScorePanel({ results, maxScore, onSave }) {
  const [values, setValues] = useState(() => Object.fromEntries(results.map((student) => [student.studentId, student.score ?? ''])));
  const [savingScores, setSavingScores] = useState(false);
  const [error, setError] = useState('');
  const saveScores = async () => {
    const submitted = Object.entries(values)
      .filter(([, value]) => value !== '' && value !== null && value !== undefined)
      .map(([studentId, value]) => ({ studentId: Number(studentId), score: Number(value) }));
    if (!submitted.length) {
      setError('Enter at least one student score.');
      return;
    }
    setSavingScores(true);
    setError('');
    try {
      await onSave(submitted);
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to save manual scores.');
    } finally {
      setSavingScores(false);
    }
  };
  return <div className="mt-3">
    <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><p className="text-[10px] font-semibold text-slate-500">Enter marks out of {maxScore || '—'} for each student.</p><button type="button" onClick={() => void saveScores()} disabled={savingScores || !maxScore} className="rounded-lg bg-emerald-700 px-3 py-1.5 text-[10px] font-bold text-white disabled:opacity-50">{savingScores ? 'Saving…' : 'Save aggregate scores'}</button></div>
    {error && <p role="alert" className="mb-2 text-xs text-rose-700">{error}</p>}
    <div className="max-h-64 overflow-auto rounded-lg border border-slate-200"><table className="w-full text-left text-[10px]"><thead className="sticky top-0 bg-slate-50 text-slate-500"><tr><th className="px-2 py-2">Student</th><th className="px-2 py-2">Score / {maxScore}</th><th className="px-2 py-2">Percent</th><th className="px-2 py-2">Result</th></tr></thead><tbody className="divide-y divide-slate-100">{results.map((student) => <tr key={student.studentId}><td className="px-2 py-2 text-slate-700">{student.studentName}</td><td className="px-2 py-2"><input type="number" min="0" max={maxScore || undefined} step="0.25" value={values[student.studentId] ?? ''} onChange={(event) => setValues((current) => ({ ...current, [student.studentId]: event.target.value }))} aria-label={`Score for ${student.studentName}`} className="w-24 rounded-md border border-slate-300 px-2 py-1" /></td><td className="px-2 py-2 text-slate-700">{student.percentage === null ? '—' : `${student.percentage}%`}</td><td className="px-2 py-2">{student.percentage === null ? 'Pending' : student.passed ? 'Pass' : 'Below pass'}</td></tr>)}</tbody></table></div>
  </div>;
}

function ReviewWorkspace({
  plans, appeals, plan, selectedPlanId, teacherId, onTeacherChange, onSelectPlan,
  unitId, subtopicId, onUnitChange, onSubtopicChange, detailTab, onDetailTab,
  scores, onScoreChange, onSaveScore, appealNotes, onAppealNote, onReviewAppeal,
}) {
  const teachers = [...new Map(plans.map((item) => [String(item.teacherId), item.teacherName])).entries()]
    .map(([id, name]) => ({ id, name }))
    .sort((first, second) => first.name.localeCompare(second.name));
  const teacherPlans = teacherId ? plans.filter((item) => String(item.teacherId) === teacherId) : [];
  const selectedUnit = plan?.units.find((unit) => String(unit.id) === unitId) || null;
  const selectedSubtopic = selectedUnit?.subtopics.find((item) => String(item.id) === subtopicId) || null;
  const scoreValue = selectedSubtopic ? scores[`value-${selectedSubtopic.id}`] ?? selectedSubtopic.score ?? '' : '';
  const scoreNumber = Number(scoreValue);
  const scoreIsValid = scoreValue !== '' && Number.isFinite(scoreNumber) && scoreNumber >= 0 && scoreNumber <= 10;
  const scoreNote = selectedSubtopic ? scores[`note-${selectedSubtopic.id}`] ?? selectedSubtopic.scoreNote ?? '' : '';
  const detailTabs = [
    ['units', 'Units'],
    ['subtopics', 'Subtopics'],
    ['tests', 'Tests'],
    ['strategies', 'Strategies'],
    ['review', 'DOS review'],
  ];
  const planScore = plan ? getTeacherScore(plan) : null;
  const allSubtopics = plan?.units.flatMap((unit) => unit.subtopics.map((item) => ({ ...item, unitTitle: unit.title }))) || [];
  const scoredAt = selectedSubtopic?.scoredAt ? new Date(selectedSubtopic.scoredAt) : null;
  const scoredDateLabel = scoredAt && !Number.isNaN(scoredAt.getTime()) ? scoredAt.toLocaleString() : '';

  return <div className="space-y-5">
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><p className="text-xs font-bold uppercase tracking-wider text-cyan-800">Plan review</p><h2 className="mt-1 font-display text-xl font-bold text-slate-800">Select a teacher and subject</h2><p className="mt-1 text-sm text-slate-500">Choose a plan to review its units, tests, progress and DOS scores.</p></div>
        <span className="rounded-full bg-cyan-50 px-3 py-1.5 text-xs font-bold text-cyan-900">{plans.length} plans available</span>
      </div>
      <div className="mt-5 grid gap-3 md:grid-cols-2">
        <label className="text-xs font-bold text-slate-600">Teacher
          <select value={teacherId} onChange={(event) => onTeacherChange(event.target.value)} className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 text-sm font-medium text-slate-800">
            <option value="">Select a teacher</option>{teachers.map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.name}</option>)}
          </select>
        </label>
        <label className="text-xs font-bold text-slate-600">Subject and plan
          <select value={selectedPlanId} onChange={(event) => void onSelectPlan(event.target.value)} disabled={!teacherId} className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 text-sm font-medium text-slate-800 disabled:bg-slate-50 disabled:text-slate-400">
            <option value="">Select a subject / plan</option>{teacherPlans.map((item) => <option key={item.id} value={item.id}>{item.subjectName} · {item.className} · {item.academicYear}</option>)}
          </select>
        </label>
      </div>
      {teacherId && !teacherPlans.length && <p className="mt-3 text-sm text-slate-500">This teacher has no submitted plans yet.</p>}
    </section>

    {plan && <>
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><h2 className="font-display text-lg font-bold text-slate-800">{plan.teacherName} · {plan.subjectName}</h2><p className="mt-1 text-sm text-slate-500">{plan.className} · {plan.academicYear}</p></div>
          <div className="rounded-xl bg-teal-50 px-4 py-2 text-right"><span className="block text-[10px] font-bold uppercase tracking-wide text-teal-800">Teacher plan score</span><strong className="text-xl text-teal-900">{planScore.percentage}%</strong></div>
        </div>
        <nav aria-label="Plan detail sections" className="mt-5 flex gap-2 overflow-x-auto border-b border-slate-100 pb-2">
          {detailTabs.map(([key, label]) => <button key={key} type="button" onClick={() => onDetailTab(key)} aria-current={detailTab === key ? 'page' : undefined} className={`shrink-0 rounded-lg px-3 py-2 text-xs font-bold ${detailTab === key ? 'bg-[#176f7a] text-white' : 'text-slate-600 hover:bg-slate-100'}`}>{label}</button>)}
        </nav>

        {detailTab === 'units' && <div className="mt-5 space-y-4">
          <div><h3 className="font-semibold text-slate-800">Unit performance</h3><UnitPerformanceChart units={plan.units} /></div>
          <div className="grid gap-3 md:grid-cols-2">{plan.units.map((unit) => <article key={unit.id} className="rounded-xl border border-slate-200 p-4">
            <div className="flex items-start justify-between gap-2"><div><h4 className="font-bold text-slate-800">{unit.title}</h4><p className="mt-1 text-xs text-slate-500">{unit.startsOn || 'Start date not set'} – {unit.endsOn || 'End date not set'}</p></div><span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-bold text-slate-600">{unit.subtopics.filter((item) => item.completedAt).length}/{unit.subtopics.length} complete</span></div>
            <div className="mt-3 space-y-2">{unit.subtopics.map((item) => <div key={item.id} className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2 text-xs"><span className="min-w-0 truncate text-slate-600">{item.title}</span><span className={`shrink-0 font-bold ${item.score === null || item.score === undefined ? 'text-slate-400' : 'text-teal-800'}`}>{item.score === null || item.score === undefined ? 'Not scored' : `${Number(item.score).toFixed(1)}/10`}</span></div>)}</div>
          </article>)}</div>
        </div>}

        {detailTab === 'subtopics' && <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
          <section className="rounded-xl border border-slate-200 p-4">
            <h3 className="font-semibold text-slate-800">Grade a completed subtopic</h3>
            <div className="mt-4 space-y-3">
              <label className="block text-xs font-bold text-slate-600">Unit<select value={unitId} onChange={(event) => onUnitChange(event.target.value, plan)} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-medium"><option value="">Select a unit</option>{plan.units.map((unit) => <option key={unit.id} value={unit.id}>{unit.title}</option>)}</select></label>
              <label className="block text-xs font-bold text-slate-600">Subtopic<select value={subtopicId} onChange={(event) => onSubtopicChange(event.target.value)} disabled={!selectedUnit} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-medium disabled:bg-slate-50"><option value="">Select a subtopic</option>{selectedUnit?.subtopics.map((item) => <option key={item.id} value={item.id}>{item.title}{item.completedAt ? '' : ' · Not complete'}</option>)}</select></label>
              {selectedSubtopic && <>
                <p className={`rounded-lg px-3 py-2 text-xs font-semibold ${selectedSubtopic.completedAt ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800'}`}>{selectedSubtopic.completedAt ? 'Teacher marked this subtopic complete; it can be graded.' : 'This subtopic is not marked complete yet. Grading is disabled.'}</p>
                <label className="block text-xs font-bold text-slate-600">Score (0–10)<input type="number" min="0" max="10" step="0.5" value={scoreValue} onChange={(event) => onScoreChange(selectedSubtopic.id, 'value', event.target.value)} disabled={!selectedSubtopic.completedAt} className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm disabled:bg-slate-50" /></label>
                <label className="block text-xs font-bold text-slate-600">Feedback (optional)<textarea rows="3" value={scoreNote} onChange={(event) => onScoreChange(selectedSubtopic.id, 'note', event.target.value)} disabled={!selectedSubtopic.completedAt} className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm disabled:bg-slate-50" placeholder="Add feedback for the teacher" /></label>
                <button type="button" disabled={!selectedSubtopic.completedAt || !scoreIsValid} onClick={() => void onSaveScore(selectedSubtopic.id)} className="w-full rounded-lg bg-[#176f7a] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#125c65] disabled:cursor-not-allowed disabled:opacity-40">Save DOS score</button>
                {selectedSubtopic.score !== null && selectedSubtopic.score !== undefined && <div className="rounded-lg bg-teal-50 px-3 py-3 text-xs text-teal-950">
                  <p className="font-bold">Saved score: {Number(selectedSubtopic.score).toFixed(1)}/10</p>
                  {selectedSubtopic.scoreNote && <p className="mt-1 whitespace-pre-wrap">{selectedSubtopic.scoreNote}</p>}
                  {scoredDateLabel && <p className="mt-1 text-teal-800">Graded {scoredDateLabel}{selectedSubtopic.scoredByName ? ` by ${selectedSubtopic.scoredByName}` : ''}</p>}
                </div>}
              </>}
            </div>
          </section>
          <section className="rounded-xl border border-slate-200 p-4">
            <h3 className="font-semibold text-slate-800">Subtopic score overview</h3>
            <div className="mt-4 space-y-3">{allSubtopics.map((item) => {
              const percentage = item.score === null || item.score === undefined ? null : Math.max(0, Math.min(100, Number(item.score) * 10));
              return <div key={item.id} className="rounded-lg border border-slate-100 p-3"><div className="flex flex-wrap items-center justify-between gap-2"><div className="min-w-0"><p className="truncate text-sm font-semibold text-slate-700">{item.title}</p><p className="text-[11px] text-slate-500">{item.unitTitle}</p></div><span className="text-xs font-bold text-slate-700">{percentage === null ? 'Not scored' : `${percentage}%`}</span></div><div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-teal-600" style={{ width: `${percentage || 0}%` }} /></div></div>;
            })}{!allSubtopics.length && <EmptyState text="This plan has no subtopics." />}</div>
          </section>
        </div>}

        {detailTab === 'tests' && <div className="mt-5 grid gap-3 md:grid-cols-2">{plan.units.flatMap((unit) => unit.tests.map((test) => ({ ...test, unitTitle: unit.title }))).map((test) => <article key={test.id} className="rounded-xl border border-slate-200 p-4"><p className="text-xs font-bold uppercase tracking-wide text-cyan-800">{test.unitTitle}</p><h3 className="mt-1 font-semibold text-slate-800">{test.title}</h3><p className="mt-2 text-xs text-slate-500">Scheduled: {test.startsAt ? new Date(test.startsAt).toLocaleString() : 'Not set'}</p><p className="text-xs text-slate-500">Expires: {test.endsAt ? new Date(test.endsAt).toLocaleString() : 'Not set'}</p><span className={`mt-3 inline-block rounded-full px-2.5 py-1 text-[10px] font-bold ${test.testId ? test.isPublished ? 'bg-emerald-100 text-emerald-800' : 'bg-cyan-100 text-cyan-800' : 'bg-amber-100 text-amber-800'}`}>{test.testId ? test.isPublished ? 'Published' : 'Prepared' : 'Not linked'}</span></article>)}{!plan.units.some((unit) => unit.tests.length) && <EmptyState text="No tests are planned for this teacher plan." />}</div>}

        {detailTab === 'strategies' && <section className="mt-5 rounded-xl border border-slate-200 p-4"><h3 className="font-semibold text-slate-800">{plan.guidelinesTitle || 'Teaching strategies'}</h3>{plan.guidelines ? <div className="mt-3 space-y-2">{String(plan.guidelines).split(/\r?\n/).filter(Boolean).map((item, index) => <p key={`${index}-${item}`} className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">{item}</p>)}</div> : <p className="mt-2 text-sm text-slate-500">No teaching strategies were recorded.</p>}<p className="mt-4 text-xs font-semibold text-slate-600">Pass target: <span className="text-teal-800">{Number(plan.passPercentage || 0)}%</span></p></section>}

        {detailTab === 'review' && <section className="mt-5 grid gap-4 md:grid-cols-2">
          <article className="rounded-xl border border-slate-200 p-4"><h3 className="font-semibold text-slate-800">Performance summary</h3><p className="mt-2 font-display text-3xl font-bold text-teal-800">{planScore.percentage}%</p><ul className="mt-3 space-y-2">{planScore.components.map((item) => <li key={item.label} className="flex justify-between gap-2 text-xs text-slate-600"><span>{item.label}</span><b className="text-slate-800">{item.score.toFixed(1)}/10</b></li>)}</ul></article>
          <article className="rounded-xl border border-slate-200 p-4"><h3 className="font-semibold text-slate-800">Score distribution by unit</h3><UnitPerformanceChart units={plan.units} /></article>
          <article className="rounded-xl border border-slate-200 p-4 md:col-span-2"><h3 className="font-semibold text-slate-800">Recent subtopic grading</h3><div className="mt-3 divide-y divide-slate-100">{allSubtopics.filter((item) => item.scoredAt).sort((first, second) => new Date(second.scoredAt) - new Date(first.scoredAt)).map((item) => <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-xs"><span className="font-semibold text-slate-700">{item.unitTitle} · {item.title}</span><span className="text-slate-600">{Number(item.score).toFixed(1)}/10 · {new Date(item.scoredAt).toLocaleString()}{item.scoredByName ? ` · ${item.scoredByName}` : ''}</span></div>)}{!allSubtopics.some((item) => item.scoredAt) && <p className="py-3 text-sm text-slate-500">No DOS scores have been recorded yet.</p>}</div></article>
        </section>}
      </section>
    </>}

    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="font-display text-lg font-bold text-slate-800">Reclamations</h2>
      <div className="mt-4 space-y-4">{appeals.map((item) => <article key={item.id} className="rounded-xl border border-slate-100 p-4">
        <div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="font-semibold text-slate-800">{item.title}</h3><p className="mt-1 text-xs text-slate-500">{item.teacherName} · {item.className} · {item.subjectName}{item.subtopicTitle ? ` · ${item.subtopicTitle}` : ''}</p></div><StatusPill status={item.status} /></div>
        <p className="mt-3 whitespace-pre-wrap text-sm text-slate-600">{item.reason}</p>
        {item.status === 'pending' && <div className="mt-3 space-y-2"><textarea value={appealNotes[item.id] || ''} onChange={(event) => onAppealNote(item.id, event.target.value)} rows="2" placeholder="Review note for the teacher" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" /><div className="flex gap-2"><button type="button" onClick={() => void onReviewAppeal(item.id, 'approved')} className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-bold text-white">Approve</button><button type="button" onClick={() => void onReviewAppeal(item.id, 'rejected')} className="rounded-lg bg-rose-700 px-3 py-2 text-xs font-bold text-white">Reject</button></div></div>}
        {item.reviewNote && item.status !== 'pending' && <p className="mt-2 text-xs text-slate-500">Review: {item.reviewNote}</p>}
      </article>)}{!appeals.length && <EmptyState text="There are no reclamations to review." />}</div>
    </section>
  </div>;
}

function DosTeacherPlanDashboard({ plans, teachers, teacherId, onTeacherChange, subjectPlans, planId, onPlanChange, filteredPlans, selectedPlan, planLoading, planError, onViewPlan, onNavigate, loading }) {
  const plannedRows = filteredPlans.filter((item) => item.planId);
  const outcomeFor = (item) => {
    const testCount = Number(item.testResultCount || 0) + Number(item.manualTestScoreCount || 0);
    const testPassed = Number(item.testPassedCount || 0) + Number(item.manualTestPassedCount || 0);
    const examCount = Number(item.examResultCount || 0);
    const examPassed = Number(item.examPassedCount || 0);
    const testRate = testCount ? testPassed / testCount * 100 : null;
    const examRate = examCount ? examPassed / examCount * 100 : null;
    const target = Number(item.performancePassTarget || item.passPercentage || 50);
    const belowTarget = (testRate !== null && testRate < target) || (examRate !== null && examRate < target);
    return {
      testCount,
      testPassed,
      testRate,
      examCount,
      examPassed,
      examRate,
      status: belowTarget ? 'Below target' : !item.planId ? 'Plan missing' : testCount || examCount ? 'Meeting target' : 'Waiting for results',
    };
  };
  const assessmentTotals = filteredPlans.reduce((total, item) => {
    const outcome = outcomeFor(item);
    total.testCount += outcome.testCount;
    total.testPassed += outcome.testPassed;
    total.examCount += outcome.examCount;
    total.examPassed += outcome.examPassed;
    return total;
  }, { testCount: 0, testPassed: 0, examCount: 0, examPassed: 0 });
  const totals = plannedRows.reduce((current, item) => ({
    units: current.units + Number(item.unitCount || 0),
    subtopics: current.subtopics + Number(item.subtopicCount || 0),
    tests: current.tests + Number(item.testCount || 0),
    completedSubtopics: current.completedSubtopics + Number(item.completedSubtopics || 0),
    gradedSubtopics: current.gradedSubtopics + Number(item.gradedSubtopics || 0),
    pendingAppeals: current.pendingAppeals + Number(item.pendingAppeals || 0),
  }), { units: 0, subtopics: 0, tests: 0, completedSubtopics: 0, gradedSubtopics: 0, pendingAppeals: 0 });
  const teacherCount = new Set(filteredPlans.map((item) => String(item.teacherId))).size;
  const subjectCount = new Set(filteredPlans.map((item) => String(item.subjectId))).size;
  const averageScore = plannedRows.length
    ? Math.round(plannedRows.reduce((sum, item) => sum + getReviewPlanScore(item), 0) / plannedRows.length)
    : 0;
  const teacherRows = (() => {
    const grouped = new Map();
    for (const item of plannedRows) {
      const key = teacherId ? String(item.id) : String(item.teacherId);
      const existing = grouped.get(key) || { id: key, name: teacherId ? `${item.subjectName} · ${item.className}` : item.teacherName, scores: [] };
      existing.scores.push(getReviewPlanScore(item));
      grouped.set(key, existing);
    }
    return [...grouped.values()]
      .map((item) => ({ ...item, score: Math.round(item.scores.reduce((sum, value) => sum + value, 0) / item.scores.length) }))
      .sort((first, second) => second.score - first.score)
      .slice(0, 5);
  })();
  const recentPlans = [...plannedRows].sort((first, second) => new Date(second.createdAt) - new Date(first.createdAt)).slice(0, 5);
  const upcomingTests = getUpcomingPlanTests(selectedPlan);

  return <section className="space-y-5">
    <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-end sm:justify-between sm:p-5">
      <div><h2 className="font-display text-lg font-bold text-slate-800">Teacher review overview</h2><p className="mt-1 text-xs text-slate-500">Compare lesson planning, test preparation, and recorded student pass rates by teacher and subject.</p></div>
      <div className="grid w-full gap-3 sm:grid-cols-2 sm:justify-end lg:w-auto">
        <label className="block text-xs font-bold text-slate-600">Teacher
          <select value={teacherId} onChange={(event) => onTeacherChange(event.target.value)} className="mt-1.5 w-full min-w-52 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-semibold text-slate-700 outline-none focus:border-[#68b7bd] focus:ring-2 focus:ring-[#d8f0f0]">
            <option value="">All teachers</option>
            {teachers.map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.name}</option>)}
          </select>
        </label>
        <label className="block text-xs font-bold text-slate-600">Class / subject / year
          <select value={planId} onChange={(event) => onPlanChange(event.target.value)} className="mt-1.5 w-full min-w-60 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-semibold text-slate-700 outline-none focus:border-[#68b7bd] focus:ring-2 focus:ring-[#d8f0f0]">
            <option value="">All subjects</option>
            {subjectPlans.filter((item) => item.planId).map((item) => <option key={item.planId} value={item.planId}>{item.subjectName} · {item.className} · {item.academicYear}</option>)}
          </select>
        </label>
      </div>
    </div>
    {loading ? <DashboardLoading /> : !plans.length ? <div className="rounded-2xl border border-slate-200 bg-white p-5"><EmptyState text="No teacher assignments were found for this school." /></div> : <>
      {planError && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{planError}</div>}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
        <Metric title="Teachers" value={teacherCount} icon={Users} />
        <Metric title="Subjects" value={subjectCount} icon={BookOpen} />
        <Metric title="Plans submitted" value={plannedRows.length} icon={ClipboardCheck} />
        <Metric title="Units" value={totals.units} icon={BookOpen} />
        <Metric title="Subtopics" value={totals.subtopics} icon={ListChecks} />
        <Metric title="Tests" value={totals.tests} icon={FileText} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Metric title="Student test pass rate" value={assessmentTotals.testCount ? `${Math.round(assessmentTotals.testPassed / assessmentTotals.testCount * 100)}%` : '—'} detail={`${assessmentTotals.testPassed}/${assessmentTotals.testCount} results`} icon={CheckCircle2} />
        <Metric title="Student exam pass rate" value={assessmentTotals.examCount ? `${Math.round(assessmentTotals.examPassed / assessmentTotals.examCount * 100)}%` : '—'} detail={`${assessmentTotals.examPassed}/${assessmentTotals.examCount} results`} icon={BarChart3} />
      </div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_minmax(260px,0.85fr)]">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center gap-2"><span className="grid h-8 w-8 place-items-center rounded-lg bg-orange-50 text-orange-600"><Target size={17} /></span><div><h3 className="font-display font-bold text-slate-800">Teacher Plan Scores Overview</h3><p className="text-xs text-slate-500">Average score across the selected plans</p></div></div>
          {plannedRows.length ? <DosScoreOverview plans={plannedRows} averageScore={averageScore} /> : <EmptyState text="Teacher plan scores will appear after plans are submitted." />}
        </section>
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center gap-2"><span className="grid h-8 w-8 place-items-center rounded-lg bg-emerald-50 text-emerald-700"><BarChart3 size={17} /></span><div><h3 className="font-display font-bold text-slate-800">{teacherId ? 'Subject Performance' : 'Teachers Performance (Top 5)'}</h3><p className="text-xs text-slate-500">{teacherId ? 'Score by assigned subject and class' : 'Average teacher plan scores'}</p></div></div>
          <RankingChart rows={teacherRows} />
        </section>
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center gap-2"><span className="grid h-8 w-8 place-items-center rounded-lg bg-violet-50 text-violet-700"><CheckCircle2 size={17} /></span><div><h3 className="font-display font-bold text-slate-800">Plan Completion Status</h3><p className="text-xs text-slate-500">Subtopic progress for this selection</p></div></div>
          {totals.subtopics ? <CompletionOverview completed={totals.completedSubtopics} total={totals.subtopics} graded={totals.gradedSubtopics} pendingAppeals={totals.pendingAppeals} /> : <EmptyState text="Subtopic completion data will appear once plans have units." />}
        </section>
      </div>
      {planId && <div className="grid gap-4 xl:grid-cols-3">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center gap-2"><span className="grid h-8 w-8 place-items-center rounded-lg bg-blue-50 text-blue-700"><BarChart3 size={17} /></span><div><h3 className="font-display font-bold text-slate-800">Performance per Unit</h3><p className="text-xs text-slate-500">{selectedPlan ? `${selectedPlan.teacherName} · ${selectedPlan.subjectName}` : 'Selected teacher plan'}</p></div></div>
          {planLoading ? <DashboardLoading /> : selectedPlan?.units?.length ? <UnitPerformanceChart units={selectedPlan.units} /> : <EmptyState text="This teacher plan has no units to chart." />}
        </section>
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center gap-2"><span className="grid h-8 w-8 place-items-center rounded-lg bg-cyan-50 text-cyan-700"><Clock3 size={17} /></span><div><h3 className="font-display font-bold text-slate-800">Recent Activities</h3><p className="text-xs text-slate-500">Latest events in the selected plan</p></div></div>
          {planLoading ? <DashboardLoading /> : selectedPlan ? <RecentActivityList activities={getRecentPlanActivities(selectedPlan)} /> : <EmptyState text="No activity is available for this plan." />}
        </section>
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center gap-2"><span className="grid h-8 w-8 place-items-center rounded-lg bg-violet-50 text-violet-700"><CalendarDays size={17} /></span><div><h3 className="font-display font-bold text-slate-800">Upcoming Tests</h3><p className="text-xs text-slate-500">Scheduled in the next 7 days</p></div></div>
          {planLoading ? <DashboardLoading /> : upcomingTests.length ? <ol className="mt-4 divide-y divide-slate-100">{upcomingTests.map((test) => <li key={test.id} className="flex items-center justify-between gap-3 py-3 first:pt-1"><div className="min-w-0"><p className="truncate text-xs font-semibold text-slate-700">{test.title}</p><p className="mt-0.5 truncate text-[10px] text-slate-500">{test.unitTitle}</p></div><time className="shrink-0 text-right text-[10px] font-semibold text-[#176f7a]">{test.date.toLocaleDateString()}<span className="mt-0.5 block text-slate-400">{test.date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span></time></li>)}</ol> : <EmptyState text="No tests scheduled in the next 7 days." />}
        </section>
      </div>}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(280px,0.8fr)]">
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-100 p-5"><h3 className="font-display font-bold text-slate-800">Teacher Plans</h3><p className="mt-1 text-xs text-slate-500">Plan-level scores and DOS grading progress</p></div>
          {filteredPlans.length ? <div className="overflow-x-auto"><table className="w-full min-w-[1250px] text-left text-xs">
            <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">Teacher</th><th className="px-3 py-3">Subject / class</th><th className="px-3 py-3">Units</th><th className="px-3 py-3">Subtopics</th><th className="px-3 py-3">Tests</th><th className="px-3 py-3">Target</th><th className="px-3 py-3">Plan score</th><th className="px-3 py-3">Test results</th><th className="px-3 py-3">Exam results</th><th className="px-3 py-3">Performance</th><th className="px-3 py-3">Action</th></tr></thead>
            <tbody className="divide-y divide-slate-100">{filteredPlans.map((item) => {
              const score = item.planId ? getReviewPlanScore(item) : null;
              const graded = Number(item.gradedSubtopics || 0);
              const outcome = outcomeFor(item);
              const target = Number(item.performancePassTarget || item.passPercentage || 50);
              const performanceStyle = outcome.status === 'Below target' || outcome.status === 'Plan missing' ? 'bg-rose-100 text-rose-800' : outcome.status === 'Meeting target' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800';
              return <tr key={`${item.teacherId}-${item.classId}-${item.subjectId}-${item.academicYear}`} className={String(item.planId) === planId ? 'bg-cyan-50/60' : 'hover:bg-slate-50'}>
                <td className="px-4 py-3 font-semibold text-slate-800">{item.teacherName}</td><td className="px-3 py-3 text-slate-600">{item.subjectName}<span className="mt-0.5 block text-[10px] text-slate-400">{item.className} · {item.academicYear}</span></td><td className="px-3 py-3">{item.completedUnits || 0}/{item.unitCount || 0}<span className="block text-[10px] text-slate-400">completed</span></td><td className="px-3 py-3">{item.completedSubtopics || 0}/{item.subtopicCount || 0}<span className="block text-[10px] text-slate-400">{graded} graded</span></td><td className="px-3 py-3">{item.preparedTests || 0}/{item.testCount || 0}<span className="block text-[10px] text-slate-400">prepared</span></td><td className="px-3 py-3">{target}%</td><td className="px-3 py-3 font-bold text-[#176f7a]">{score === null ? '—' : `${score}%`}</td><td className="px-3 py-3">{outcome.testCount ? `${outcome.testPassed}/${outcome.testCount} · ${Math.round(outcome.testRate)}%` : '—'}</td><td className="px-3 py-3">{outcome.examCount ? `${outcome.examPassed}/${outcome.examCount} · ${Math.round(outcome.examRate)}%` : '—'}</td><td className="px-3 py-3"><span className={`rounded-full px-2 py-1 text-[10px] font-bold ${performanceStyle}`}>{outcome.status}</span></td><td className="px-3 py-3"><button type="button" disabled={!item.planId} onClick={() => onViewPlan(item.teacherId, item.planId)} className="rounded-lg border border-slate-200 p-2 text-[#176f7a] transition hover:bg-cyan-50 disabled:cursor-not-allowed disabled:opacity-40" aria-label={`View ${item.teacherName} ${item.subjectName} dashboard`}><Eye size={15} /></button></td>
              </tr>;
            })}</tbody>
          </table></div> : <div className="p-5"><EmptyState text="No plans match the selected filters." /></div>}
        </section>
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center gap-2"><span className="grid h-8 w-8 place-items-center rounded-lg bg-amber-50 text-amber-700"><Clock3 size={17} /></span><div><h3 className="font-display font-bold text-slate-800">Recent Plan Activity</h3><p className="text-xs text-slate-500">Recently submitted teacher plans</p></div></div>
          {recentPlans.length ? <RecentActivityList activities={recentPlans.map((item) => ({ date: item.createdAt, action: 'Teacher plan submitted', unit: `${item.teacherName} · ${item.subjectName}`, status: Number(item.gradedSubtopics) ? 'In progress' : 'Pending' }))} /> : <EmptyState text="No recent teacher plans." />}
          {plannedRows.some((item) => Number(item.pendingAppeals)) > 0 && <button type="button" onClick={() => onNavigate('teacher-plan-review')} className="mt-3 w-full rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-800 hover:bg-amber-100">Review pending reclamations ({totals.pendingAppeals})</button>}
        </section>
      </div>
    </>}
  </section>;
}

function DosScoreOverview({ plans, averageScore }) {
  const colors = ['#f59e0b', '#8b5cf6', '#0ea5e9', '#ef4444'];
  const labels = ['Unit planning', 'Subtopic scores', 'Tests prepared', 'On-time completion'];
  const averages = plans.length ? [
    plans.reduce((sum, item) => sum + (Number(item.unitCount) ? Number(item.completedUnits || 0) / Number(item.unitCount) * 10 : 0), 0) / plans.length,
    plans.reduce((sum, item) => sum + (Number(item.subtopicCount) ? Number(item.subtopicScoreTotal || 0) / Number(item.subtopicCount) : 0), 0) / plans.length,
    plans.reduce((sum, item) => sum + (Number(item.testCount) ? Number(item.preparedTests || 0) / Number(item.testCount) * 10 : 0), 0) / plans.length,
    plans.reduce((sum, item) => sum + (Number(item.subtopicCount) ? Number(item.onTimeSubtopics || 0) / Number(item.subtopicCount) * 10 : 0), 0) / plans.length,
  ] : [0, 0, 0, 0];
  let cursor = 0;
  const segments = averages.map((value, index) => {
    const start = cursor;
    cursor += Math.max(value, 0.1) / 40 * 100;
    return `${colors[index]} ${start}% ${cursor}%`;
  });
  if (cursor < 100) segments.push(`#e2e8f0 ${cursor}% 100%`);
  return <div className="mt-5 flex flex-col items-center gap-5 sm:flex-row sm:justify-center">
    <div className="relative grid h-36 w-36 shrink-0 place-items-center rounded-full" style={{ background: `conic-gradient(${segments.join(', ')})` }} role="img" aria-label={`Average teacher plan score ${averageScore} percent`}><div className="grid h-24 w-24 place-items-center rounded-full bg-white text-center"><div><strong className="block font-display text-xl text-slate-800">{averageScore}%</strong><span className="text-[10px] text-slate-500">Average score</span></div></div></div>
    <ul className="w-full space-y-2.5">{labels.map((label, index) => <li key={label} className="flex items-center gap-2 text-[10px]"><span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: colors[index] }} /><span className="min-w-0 flex-1 text-slate-600">{label}</span><strong className="text-slate-800">{averages[index].toFixed(1)}/10</strong></li>)}</ul>
  </div>;
}

function RankingChart({ rows }) {
  return rows.length ? <div className="mt-5 flex h-44 items-end gap-3 overflow-x-auto border-b border-slate-200 px-2">{rows.map((item, index) => <div key={item.id} className="flex h-full min-w-12 flex-1 flex-col items-center justify-end gap-2"><span className="text-[10px] font-bold text-slate-600">{item.score}%</span><div className="flex h-[76%] w-full items-end justify-center"><div className="w-7 rounded-t-md bg-[#238993] transition-all" style={{ height: `${Math.max(item.score, 4)}%`, opacity: 1 - index * 0.1 }} /></div><span title={item.name} className="w-full truncate text-center text-[9px] font-medium text-slate-500">{item.name}</span></div>)}</div> : <div className="grid min-h-48 place-items-center"><p className="text-sm text-slate-400">No plan scores available.</p></div>;
}

function CompletionOverview({ completed, total, graded, pendingAppeals }) {
  const percentage = total ? Math.round(completed / total * 100) : 0;
  return <div className="mt-5 flex flex-col items-center gap-4 sm:flex-row sm:justify-center">
    <div className="relative grid h-32 w-32 shrink-0 place-items-center rounded-full" style={{ background: `conic-gradient(#13a879 ${percentage}%, #e2e8f0 0)` }} role="img" aria-label={`${percentage} percent of subtopics completed`}><div className="grid h-20 w-20 place-items-center rounded-full bg-white text-center"><div><strong className="block text-lg text-slate-800">{percentage}%</strong><span className="text-[9px] text-slate-500">Completed</span></div></div></div>
    <ul className="w-full space-y-2 text-xs"><li className="flex justify-between gap-3 text-slate-600"><span>Completed subtopics</span><strong className="text-slate-800">{completed}/{total}</strong></li><li className="flex justify-between gap-3 text-slate-600"><span>Scored by DOS</span><strong className="text-slate-800">{graded}/{total}</strong></li><li className="flex justify-between gap-3 text-slate-600"><span>Pending reclamations</span><strong className="text-amber-700">{pendingAppeals}</strong></li></ul>
  </div>;
}

function Metric({ title, value, icon: Icon }) {
  return <OverviewMetricCard label={title} value={value} icon={Icon} tone="blue" />;
}

function DashboardScoreChart({ score }) {
  const colors = ['#ef4444', '#8b5cf6', '#0ea5e9', '#10b981'];
  const stops = score.components.flatMap((item, index) => {
    const start = index * 25;
    const end = start + 25;
    const filledEnd = start + Math.max(0, Math.min(10, item.score)) * 2.5;
    return [`${colors[index]} ${start}% ${filledEnd}%`, `#e2e8f0 ${filledEnd}% ${end}%`];
  });
  return <div className="mt-6 flex flex-col items-center gap-6 sm:flex-row sm:justify-center">
    <div className="relative grid h-40 w-40 shrink-0 place-items-center rounded-full" style={{ background: `conic-gradient(${stops.join(', ')})` }} role="img" aria-label={`Overall teaching score ${score.percentage} percent`}>
      <div className="grid h-28 w-28 place-items-center rounded-full bg-white text-center shadow-inner"><div><strong className="block font-display text-2xl text-slate-800">{score.percentage}%</strong><span className="text-[10px] font-semibold text-slate-500">Overall score</span></div></div>
    </div>
    <ul className="w-full max-w-xs space-y-3">
      {score.components.map((item, index) => <li key={item.label} className="flex items-center gap-2 text-xs"><span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: colors[index] }} /><span className="min-w-0 flex-1 text-slate-600">{item.label}</span><strong className="text-slate-800">{item.score.toFixed(1)}/10</strong></li>)}
    </ul>
  </div>;
}

function UnitPerformanceChart({ units }) {
  const colors = ['#13a879', '#138de2', '#8b5cf6', '#20b486', '#9b5de5'];
  return <div className="mt-6">
    <div className="flex h-44 items-end gap-3 overflow-x-auto border-b border-slate-200 px-2">
      {units.map((unit, index) => {
        const percentage = getUnitPerformance(unit);
        const height = percentage === null ? 8 : Math.max(8, percentage);
        return <div key={unit.id || index} className="flex h-full min-w-12 flex-1 flex-col items-center justify-end gap-2">
          <span className="text-[10px] font-bold text-slate-600">{percentage === null ? '—' : `${percentage}%`}</span>
          <div className="flex h-[76%] w-full items-end justify-center"><div className="w-7 rounded-t-md transition-all duration-500" style={{ height: `${height}%`, backgroundColor: percentage === null ? '#cbd5e1' : colors[index % colors.length] }} /></div>
        </div>;
      })}
    </div>
    <div className="mt-2 flex gap-3 overflow-x-auto px-2">{units.map((unit, index) => <span key={unit.id || index} title={unit.title} className="min-w-12 flex-1 truncate text-center text-[10px] font-medium text-slate-500">{unit.title || `Unit ${index + 1}`}</span>)}</div>
    <p className="mt-3 text-[11px] text-slate-500">Bars show the average score given to subtopics in each unit. A dash means it has not been graded yet.</p>
  </div>;
}

function RecentActivityList({ activities }) {
  return <ol className="mt-4 divide-y divide-slate-100">
    {activities.map((item, index) => <li key={`${item.action}-${item.date}-${index}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3 first:pt-1">
      <div className="flex min-w-0 items-start gap-3"><span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[#238993]" /><div className="min-w-0"><p className="truncate text-xs font-semibold text-slate-700">{item.action}</p><p className="mt-0.5 truncate text-[11px] text-slate-500">{item.unit || 'Teacher plan'}</p></div></div>
      <div className="text-right"><span className={`rounded-full px-2 py-1 text-[9px] font-bold capitalize ${item.status === 'Pending' ? 'bg-amber-50 text-amber-700' : item.status === 'Completed' || item.status === 'Graded' || item.status === 'approved' ? 'bg-emerald-50 text-emerald-700' : item.status === 'rejected' ? 'bg-rose-50 text-rose-700' : 'bg-slate-100 text-slate-600'}`}>{item.status}</span><time className="mt-1 block text-[10px] text-slate-400">{new Date(item.date).toLocaleDateString()}</time></div>
    </li>)}
  </ol>;
}

function DashboardLoading() {
  return <div className="grid min-h-52 place-items-center"><p className="text-sm font-medium text-slate-400">Loading subject data…</p></div>;
}

function StatusPill({ status }) {
  const style = status === 'approved' ? 'bg-emerald-100 text-emerald-800' : status === 'rejected' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800';
  return <span className={`rounded-full px-2.5 py-1 text-xs font-bold capitalize ${style}`}>{status}</span>;
}

function EmptyState({ text }) {
  return <div className="rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-500"><CheckCircle2 className="mx-auto mb-2 text-slate-300" size={20} />{text}</div>;
}
