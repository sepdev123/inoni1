import { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, AlertTriangle, ArrowLeft, CalendarClock, ClipboardPlus, FileText, HeartPulse, Plus, Printer, Save, Search, ShieldAlert, Stethoscope, Trash2, Users } from 'lucide-react';
import api from '../../lib/api';
import { notifyToast } from '../../lib/toastEvents';

const navConfig = {
  'students-health': ['Health Dashboard', 'dashboard'],
  'health-dashboard': ['Health Dashboard', 'dashboard'],
  'health-records': ['Student Health Records', 'students'],
  'health-incidents': ['Health Incidents', 'incidents'],
  'health-visits': ['Medical Visits', 'visits'],
  'health-medications': ['Medication Records', 'medications'],
  'health-inventory': ['Medicine Inventory', 'inventory'],
  'health-referrals': ['Medical Referrals', 'referrals'],
  'health-followups': ['Health Follow-ups', 'followups'],
  'health-notifications': ['Parent Notifications', 'notifications'],
  'health-reports': ['Health Reports', 'reports'],
  'health-settings': ['Health Settings', 'settings'],
};

const downloadAttachment = async (file) => {
  try {
    const { data } = await api.get(`/students-health/attachments/${file.id}`, { responseType: 'blob' });
    const url = URL.createObjectURL(data);
    const link = document.createElement('a');
    link.href = url;
    link.download = file.originalName;
    link.click();
    URL.revokeObjectURL(url);
  } catch {
    // API interceptor shows the request error to the user.
  }
};

const listConfig = {
  incidents: { endpoint: '/incidents', key: 'incidents', columns: [['studentName', 'Student'], ['incidentAt', 'Incident time'], ['category', 'Category'], ['medicines', 'Medicines given'], ['severity', 'Severity'], ['status', 'Status'], ['createdAt', 'Created at']] },
  visits: { endpoint: '/visits', key: 'visits', columns: [['studentName', 'Student'], ['visitAt', 'Visit time'], ['reason', 'Reason'], ['status', 'Status'], ['createdAt', 'Created at']] },
  medications: { endpoint: '/medications', key: 'medications', columns: [['studentName', 'Student'], ['medicationName', 'Medicine'], ['authorizedDosage', 'Authorized dosage'], ['dosageUnit', 'Unit'], ['frequency', 'Frequency'], ['authorizedByName', 'Authorized by'], ['administeredAt', 'Given at'], ['status', 'Status'], ['createdAt', 'Created at']] },
  inventory: { endpoint: '/inventory', key: 'items', columns: [['name', 'Medicine'], ['batchNumber', 'Batch'], ['quantity', 'Stock'], ['expiresOn', 'Expiry'], ['status', 'Stock status'], ['createdAt', 'Created at']] },
  referrals: { endpoint: '/referrals', key: 'referrals', columns: [['studentName', 'Student'], ['referralDate', 'Date'], ['referredFacility', 'Facility'], ['urgency', 'Urgency'], ['status', 'Status'], ['createdAt', 'Created at']] },
  followups: { endpoint: '/followups', key: 'followups', columns: [['studentName', 'Student'], ['followUpDate', 'Due'], ['reason', 'Reason'], ['status', 'Status'], ['createdAt', 'Created at']] },
  notifications: { endpoint: '/notifications', key: 'notifications', columns: [['studentName', 'Student'], ['parentName', 'Parent'], ['message', 'Message'], ['deliveryStatus', 'System'], ['emailStatus', 'Email'], ['whatsappStatus', 'WhatsApp'], ['createdAt', 'Created at']] },
};

const forms = {
  incidents: [
    ['studentId', 'Student', 'student'], ['incidentAt', 'Incident date & time', 'datetime-local', true],
    ['category', 'Category', 'select', true, ['Fever', 'Headache', 'Stomach discomfort', 'Minor injury', 'Allergic reaction', 'Respiratory symptoms', 'General discomfort', 'Other']], ['severity', 'Severity', 'select', true, ['low', 'moderate', 'high', 'emergency']],
    ['location', 'Location', 'text'], ['observations', 'Symptoms / observations (not a diagnosis)', 'textarea', true],
    ['actionTaken', 'Initial action taken', 'textarea'], ['parentNotificationRequired', 'Parent notification required', 'checkbox'],
    ['referralRequired', 'Referral required', 'checkbox'],
  ],
  visits: [
    ['studentId', 'Student', 'student'], ['visitAt', 'Visit date & time', 'datetime-local', true],
    ['reason', 'Reason for visit', 'textarea', true], ['observations', 'School observations', 'textarea'],
    ['vitalSigns', 'Measured vital signs (optional JSON)', 'textarea'],
    ['professionalAssessment', 'Assessment documented by qualified professional', 'textarea'],
    ['careProvided', 'Care provided', 'textarea'], ['recommendations', 'Recommendations', 'textarea'],
    ['referredFacility', 'Referring facility / professional', 'text'], ['followUpDate', 'Follow-up date', 'date'],
    ['status', 'Visit status', 'select', true, ['in_progress', 'completed', 'follow_up_required']],
  ],
  medications: [
    ['studentId', 'Student', 'student'],
    ['authorizedDosage', 'Prescribed / authorized dosage', 'text', true],
    ['dosageUnit', 'Dosage unit', 'select', true, ['mg', 'mcg', 'g', 'mL', 'L', 'tablet', 'capsule', 'drop', 'puff', 'unit', 'other']],
    ['frequency', 'Frequency (exactly as prescribed)', 'text', true],
    ['authorizedBy', 'Authorized by healthcare professional', 'health-professional', true],
    ['route', 'Route', 'text'], ['scheduledAt', 'Scheduled time', 'datetime-local'], ['administeredAt', 'Actual time', 'datetime-local', true],
    ['authorizationReference', 'Authorization / prescription reference', 'text', true],
    ['status', 'Administration status', 'select', true, ['given', 'missed', 'declined', 'held']], ['notes', 'Notes', 'textarea'],
  ],
  inventory: [
    ['name', 'Medicine name', 'text', true], ['itemCode', 'Internal item code', 'text'], ['category', 'Category', 'text'],
    ['formStrength', 'Form / strength', 'text'], ['batchNumber', 'Batch number', 'text', true],
    ['quantity', 'Quantity received', 'number', true], ['expiresOn', 'Expiration date', 'date', true],
    ['supplier', 'Supplier', 'text'], ['receivedOn', 'Date received', 'date'], ['storageLocation', 'Storage location', 'text'],
    ['minimumQuantity', 'Minimum stock threshold', 'number'],
  ],
  referrals: [
    ['studentId', 'Student', 'student'], ['referralDate', 'Referral date', 'date', true],
    ['reason', 'Referral reason', 'textarea', true], ['referredFacility', 'Referred facility', 'text'],
    ['healthcareProfessional', 'Healthcare professional', 'text'], ['urgency', 'Urgency', 'select', true, ['routine', 'urgent', 'emergency']],
    ['parentNotified', 'Parent notified', 'checkbox'], ['status', 'Status', 'select', true, ['draft', 'pending', 'referred', 'follow_up_required', 'completed', 'cancelled']],
    ['appointmentDate', 'Appointment date', 'date'], ['followUpDate', 'Follow-up date', 'date'], ['outcomeNotes', 'Outcome notes', 'textarea'],
  ],
  followups: [
    ['studentId', 'Student', 'student'], ['followUpDate', 'Follow-up date', 'date', true],
    ['reason', 'Reason', 'textarea', true], ['incidentId', 'Related incident ID', 'number'],
    ['visitId', 'Related visit ID', 'number'], ['notes', 'Notes', 'textarea'],
  ],
  notifications: [
    ['studentId', 'Student', 'student'], ['parentId', 'Linked parent / guardian', 'parent', true],
    ['incidentId', 'Related incident ID', 'number'], ['referralId', 'Related referral ID', 'number'],
    ['message', 'Message to parent', 'textarea', true],
  ],
};

const safeLabel = (value) => String(value ?? '—').replaceAll('_', ' ');
const formatDateTime = (value) => value && !Number.isNaN(new Date(value).getTime()) ? new Date(value).toLocaleString() : '—';

function exportCsv(records, columns, filename) {
  const escapeCsv = (value) => {
    let text = Array.isArray(value)
      ? value.map((item) => [item.medicationName, item.quantity, item.dosageUnit].filter(Boolean).join(' ')).join('; ')
      : value && typeof value === 'object'
        ? JSON.stringify(value)
        : String(value ?? '');
    if (/^\s*[=+\-@]/.test(text)) text = `'${text}`;
    return `"${text.replaceAll('"', '""')}"`;
  };
  const csv = [
    columns.map(([, label]) => escapeCsv(label)).join(','),
    ...records.map((record) => columns.map(([key]) => escapeCsv(record[key])).join(',')),
  ].join('\r\n');
  const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function statusTone(value) {
  const status = String(value || '').toLowerCase();
  if (['emergency', 'high', 'urgent', 'expired', 'failed', 'open', 'reopened'].includes(status)) return 'bg-rose-50 text-rose-700 ring-rose-200';
  if (['moderate', 'near_expiry', 'low_stock', 'pending', 'monitoring', 'in_progress', 'follow_up_required', 'held'].includes(status)) return 'bg-amber-50 text-amber-700 ring-amber-200';
  if (['completed', 'resolved', 'given', 'available', 'sent', 'low', 'routine'].includes(status)) return 'bg-emerald-50 text-emerald-700 ring-emerald-200';
  return 'bg-slate-100 text-slate-600 ring-slate-200';
}

function StatusBadge({ value }) {
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-bold capitalize ring-1 ring-inset ${statusTone(value)}`}>{safeLabel(value)}</span>;
}

function currentDateTime() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export default function StudentsHealthPage({ activePage, onNavigate }) {
  const [dashboard, setDashboard] = useState(null);
  const [students, setStudents] = useState([]);
  const [inventoryItems, setInventoryItems] = useState([]);
  const [healthProfessionals, setHealthProfessionals] = useState([]);
  const [rows, setRows] = useState([]);
  const [settings, setSettings] = useState(null);
  const [healthSettings, setHealthSettings] = useState(null);
  const [selectedStudent, setSelectedStudent] = useState(null);
  const [search, setSearch] = useState('');
  const [studentSearch, setStudentSearch] = useState('');
  const [studentPage, setStudentPage] = useState(1);
  const [totalStudents, setTotalStudents] = useState(0);
  const [formOpen, setFormOpen] = useState(false);
  const [medicationLines, setMedicationLines] = useState([{ medicineItemId: '', quantityUsed: '' }]);
  const [medicationStatus, setMedicationStatus] = useState('given');
  const [incidentMedicineGiven, setIncidentMedicineGiven] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [loadedSection, setLoadedSection] = useState(null);
  const [saving, setSaving] = useState(false);
  const [exportingStudents, setExportingStudents] = useState(false);
  const [error, setError] = useState('');
  const [parentLinkState, setParentLinkState] = useState({ studentId: '', parents: [] });
  const [selectedFormStudent, setSelectedFormStudent] = useState('');
  const notificationIdempotencyKey = useRef(null);
  const config = navConfig[activePage] || navConfig['health-dashboard'];
  const section = config[1];
  const title = config[0];
  const loading = detailLoading || loadedSection !== section;
  const parentLinks = parentLinkState.studentId === selectedFormStudent ? parentLinkState.parents : [];
  const loadStudents = useCallback(async (nextPage = studentPage, nextSearch = search) => {
    const { data } = await api.get('/students-health/students', { params: { page: nextPage, pageSize: 25, search: nextSearch } });
    setStudents(data.students || []);
    setTotalStudents(data.total || 0);
    setStudentPage(data.page || nextPage);
  }, [search, studentPage]);

  const load = useCallback(async () => {
    try {
      if (section === 'dashboard') {
        const { data } = await api.get('/students-health/dashboard');
        setDashboard(data);
      } else if (section === 'students') {
        await loadStudents(1, search);
      } else if (section === 'settings') {
        const { data } = await api.get('/students-health/settings');
        setSettings(data.settings);
      } else if (listConfig[section]) {
        const { data } = await api.get(`/students-health${listConfig[section].endpoint}`);
        setRows(data[listConfig[section].key] || []);
        if (forms[section]?.some(([name]) => name === 'studentId')) {
          const studentResult = await api.get('/students-health/students', { params: { page: 1, pageSize: 100 } });
          setStudents(studentResult.data.students || []);
        }
        if (section === 'medications' || section === 'incidents') {
          const inventoryResult = await api.get('/students-health/inventory');
          setInventoryItems(inventoryResult.data.items || []);
          const professionalsResult = await api.get('/students-health/healthcare-professionals');
          setHealthProfessionals(professionalsResult.data.professionals || []);
        }
        if (section === 'incidents') {
          const settingsResult = await api.get('/students-health/settings');
          setHealthSettings(settingsResult.data.settings);
        }
      } else if (section === 'reports') {
        const { data } = await api.get('/students-health/reports');
        setRows(data);
        const studentResult = await api.get('/students-health/students', { params: { page: 1, pageSize: 100 } });
        setStudents(studentResult.data.students || []);
      }
      setError('');
    } catch (requestError) {
      setError(requestError.response?.data?.error || requestError.message || 'Unable to load health management data.');
    } finally {
      setLoadedSection(section);
    }
  }, [loadStudents, search, section]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (!formOpen || !forms[section]?.some(([name]) => name === 'studentId')) return undefined;
    let active = true;
    const timer = window.setTimeout(() => {
      api.get('/students-health/students', { params: { page: 1, pageSize: 100, search: studentSearch } })
        .then(({ data }) => { if (active) setStudents(data.students || []); })
        .catch((requestError) => {
          if (active) setError(requestError.response?.data?.error || requestError.message || 'Unable to load students.');
        });
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [studentSearch, formOpen, section]);

  useEffect(() => {
    let active = true;
    if (!selectedFormStudent || section !== 'notifications') return () => { active = false; };
    api.get(`/students-health/students/${selectedFormStudent}/parents`)
      .then(({ data }) => { if (active) setParentLinkState({ studentId: selectedFormStudent, parents: data.parents || [] }); })
      .catch((requestError) => {
        if (active) {
          setParentLinkState({ studentId: selectedFormStudent, parents: [] });
          setError(requestError.response?.data?.error || requestError.message || 'Unable to load linked parents.');
        }
      });
    return () => { active = false; };
  }, [selectedFormStudent, section]);

  const submitForm = async (event) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const form = event.currentTarget;
    const payload = Object.fromEntries(formData.entries());
    for (const field of forms[section] || []) {
      if (field[2] === 'checkbox') payload[field[0]] = formData.has(field[0]);
      if (field[2] === 'number' && payload[field[0]] !== '') payload[field[0]] = Number(payload[field[0]]);
      if (field[2] === 'student' && payload[field[0]]) payload[field[0]] = Number(payload[field[0]]);
      if (field[2] === 'parent' && payload[field[0]]) payload[field[0]] = Number(payload[field[0]]);
      if (field[0].endsWith('Id') && payload[field[0]] && field[2] !== 'student' && field[2] !== 'parent') payload[field[0]] = Number(payload[field[0]]);
    }
    if (section === 'incidents' && payload.incidentAt) payload.incidentAt = new Date(payload.incidentAt).toISOString();
    if (section === 'visits' && payload.visitAt) payload.visitAt = new Date(payload.visitAt).toISOString();
    if (section === 'medications') {
      if (payload.scheduledAt) payload.scheduledAt = new Date(payload.scheduledAt).toISOString();
      if (payload.administeredAt) payload.administeredAt = new Date(payload.administeredAt).toISOString();
      payload.medicines = medicationLines.map(({ medicineItemId, quantityUsed }) => ({
        medicineItemId: Number(medicineItemId),
        quantityUsed: quantityUsed === '' ? null : Number(quantityUsed),
      }));
    }
    if (section === 'incidents') {
      payload.medicineGiven = incidentMedicineGiven;
      if (incidentMedicineGiven) {
        payload.authorizedBy = Number(payload.authorizedBy);
        payload.medicines = medicationLines.map(({ medicineItemId, quantityUsed }) => ({
          medicineItemId: Number(medicineItemId),
          quantityUsed: Number(quantityUsed),
        }));
      }
    }
    if (section === 'visits' && payload.vitalSigns?.trim()) {
      try {
        payload.vitalSigns = JSON.parse(payload.vitalSigns);
      } catch {
        notifyToast('Vital signs must be valid JSON or left blank.', 'error');
        return;
      }
    } else if (section === 'visits') {
      payload.vitalSigns = {};
    }
    setSaving(true);
    try {
      const requestConfig = section === 'notifications'
        ? { headers: { 'Idempotency-Key': notificationIdempotencyKey.current || (notificationIdempotencyKey.current = window.crypto.randomUUID()) } }
        : undefined;
      const { data: saved } = await api.post(`/students-health/${listConfig[section].endpoint.slice(1)}`, payload, requestConfig);
      if (section === 'notifications') {
        const deliveries = saved.deliveries || {};
        const formatDelivery = (status) => status === 'sent' ? 'sent' : status === 'not_configured' ? 'not configured' : status || 'unknown';
        const summary = `System: ${formatDelivery(deliveries.inApp)} · Email: ${formatDelivery(deliveries.email)} · WhatsApp: ${formatDelivery(deliveries.whatsapp)}`;
        const hasDeliveryIssue = ['failed', 'not_configured'].some((status) => [deliveries.email, deliveries.whatsapp].includes(status));
        notifyToast(`Parent notification recorded. ${summary}`, hasDeliveryIssue ? 'error' : 'success');
      }
      form.reset();
      setMedicationLines([{ medicineItemId: '', quantityUsed: '' }]);
      setMedicationStatus('given');
      setIncidentMedicineGiven(false);
      setSelectedFormStudent('');
      setStudentSearch('');
      if (section === 'notifications') notificationIdempotencyKey.current = null;
      setFormOpen(false);
      await load();
    } catch {
      // API interceptor shows the request error to the user.
    } finally {
      setSaving(false);
    }
  };

  const openStudent = async (studentId) => {
    setDetailLoading(true);
    try {
      const { data } = await api.get(`/students-health/students/${studentId}`);
      setSelectedStudent(data);
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to open this student health record.');
    } finally {
      setDetailLoading(false);
    }
  };

  const saveProfile = async (event) => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget).entries());
    try {
      await api.put(`/students-health/students/${selectedStudent.student.id}/profile`, data);
      await openStudent(selectedStudent.student.id);
    } catch {
      // API interceptor shows the request error to the user.
    }
  };

  const updateStatus = async (kind, id, status) => {
    const path = kind === 'incidents' ? `incidents/${id}` : `${kind}/${id}`;
    const note = window.prompt('Add a brief outcome / resolution note (optional):');
    if (note === null) return;
    if (['completed', 'resolved'].includes(status) && !note.trim()) {
      notifyToast('Add the outcome before marking this record complete.', 'error');
      return;
    }
    const payload = kind === 'incidents' ? { status, resolutionNotes: note } : kind === 'followups' ? { status, outcome: note } : { status, outcomeNotes: note };
    try {
      if (kind === 'incidents') await api.put(`/students-health/${path}`, payload);
      else await api.patch(`/students-health/${path}`, payload);
      await load();
    } catch {
      // API interceptor shows the request error to the user.
    }
  };

  const uploadAttachment = async (event) => {
    event.preventDefault();
    const file = event.currentTarget.elements.file.files[0];
    if (!file) return;
    const data = new FormData();
    data.append('file', file);
    try {
      await api.post(`/students-health/students/${selectedStudent.student.id}/attachments`, data, { headers: { 'Content-Type': 'multipart/form-data' } });
      await openStudent(selectedStudent.student.id);
      event.currentTarget.reset();
    } catch {
      // API interceptor shows the request error to the user.
    }
  };

  const exportReport = () => {
    const headings = ['Group', 'Category', 'Count'];
    const rowsForCsv = [
      ...(rows.incidentsByCategory || []).map((row) => ['Category', row.category, row.total]),
      ...(rows.incidentsBySeverity || []).map((row) => ['Severity', row.severity, row.total]),
      ...(rows.incidentsByClass || []).map((row) => ['Class', row.className, row.total]),
    ];
    const csv = [headings, ...rowsForCsv].map((row) => row.map((cell) => `"${String(cell ?? '').replaceAll('"', '""')}"`).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'students-health-report.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  const exportStudentRecords = async () => {
    setExportingStudents(true);
    try {
      const pageSize = 100;
      const firstPage = await api.get('/students-health/students', { params: { page: 1, pageSize } });
      const records = [...(firstPage.data.students || [])];
      const total = Number(firstPage.data.total || records.length);
      for (let page = 2; page <= Math.ceil(total / pageSize); page += 1) {
        const { data } = await api.get('/students-health/students', { params: { page, pageSize } });
        records.push(...(data.students || []));
      }
      exportCsv(records, [
        ['admissionNumber', 'Admission no.'], ['fullName', 'Student'], ['className', 'Class'],
        ['status', 'Status'], ['hasHealthRecord', 'Health record'], ['lastVisit', 'Last visit'],
        ['pendingFollowups', 'Pending follow-ups'], ['createdAt', 'Created at'],
      ], 'student-health-records.csv');
    } catch (requestError) {
      notifyToast(requestError.response?.data?.error || requestError.message || 'Unable to export student health records.', 'error');
    } finally {
      setExportingStudents(false);
    }
  };

  const renderFormField = ([name, label, type, required, options]) => {
    const common = { name, required: Boolean(required), className: 'w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none focus:border-cyan-600 focus:ring-2 focus:ring-cyan-100' };
    if (type === 'student') return <label key={name} className="grid gap-1 text-xs font-semibold text-slate-600">{label}<input value={studentSearch} onChange={(event) => { setStudentSearch(event.target.value); setSelectedFormStudent(''); }} placeholder="Search by student name or admission number" className={common.className} /><select {...common} required value={selectedFormStudent} onChange={(event) => { setSelectedFormStudent(event.target.value); }}><option value="">Choose student</option>{students.map((student) => <option key={student.id} value={student.id}>{student.fullName} · {student.admissionNumber} · {student.className}</option>)}</select></label>;
    if (type === 'parent') return <label key={name} className="grid gap-1 text-xs font-semibold text-slate-600">{label}<select {...common} required={Boolean(required)}><option value="">Choose linked parent</option>{parentLinks.map((parent) => <option key={parent.id} value={parent.id}>{parent.fullName}</option>)}</select></label>;
    if (type === 'health-professional') return <label key={name} className="grid gap-1 text-xs font-semibold text-slate-600">{label}<select {...common} required={Boolean(required)}><option value="">Select authorized healthcare professional</option>{healthProfessionals.map((professional) => <option key={professional.id} value={professional.id}>{professional.fullName}</option>)}</select></label>;
    if (type === 'medicine') {
      const usableItems = inventoryItems.filter((item) => item.status !== 'expired' && Number(item.quantity) > 0);
      return <label key={name} className="grid gap-1 text-xs font-semibold text-slate-600">{label}<select {...common} required={Boolean(required)}><option value="">Select medicine from inventory</option>{usableItems.map((item) => <option key={item.id} value={item.id}>{item.name}{item.formStrength ? ` · ${item.formStrength}` : ''} · Batch {item.batchNumber} · {item.quantity} available · expires {item.expiresOn}</option>)}</select>{usableItems.length === 0 && <span className="text-[11px] font-normal text-amber-700">Add in-stock, unexpired medicine to inventory before recording medication.</span>}</label>;
    }
    if (type === 'select') {
      const values = name === 'category' && healthSettings?.categories?.length ? healthSettings.categories : options;
      return <label key={name} className="grid gap-1 text-xs font-semibold text-slate-600">{label}<select {...common} onChange={name === 'status' && section === 'medications' ? (event) => setMedicationStatus(event.target.value) : undefined}>{values.map((option) => <option key={option} value={option}>{safeLabel(option)}</option>)}</select></label>;
    }
    if (type === 'checkbox') return <label key={name} className="flex items-center gap-2 self-end rounded-xl border border-slate-200 px-3 py-3 text-xs font-semibold text-slate-700"><input name={name} type="checkbox" className="size-4 accent-cyan-700" />{label}</label>;
    if (type === 'textarea') return <label key={name} className="grid gap-1 text-xs font-semibold text-slate-600 sm:col-span-2">{label}<textarea {...common} rows={3} /></label>;
    return <label key={name} className="grid gap-1 text-xs font-semibold text-slate-600">{label}<input {...common} type={type} step={type === 'number' ? 'any' : undefined} min={type === 'number' ? '0.001' : undefined} placeholder={name === 'authorizedDosage' ? 'Enter dosage exactly as authorized' : name === 'frequency' ? 'As documented by the prescriber' : undefined} defaultValue={name === 'incidentAt' || name === 'visitAt' ? currentDateTime() : undefined} /></label>;
  };

  const statusActions = (kind, row) => {
    if (kind === 'incidents' && row.status !== 'resolved') return <button type="button" onClick={() => updateStatus(kind, row.id, 'resolved')} className="rounded-lg border border-emerald-200 px-2 py-1 text-[11px] font-bold text-emerald-700">Resolve</button>;
    if (kind === 'followups' && row.status === 'pending') return <button type="button" onClick={() => updateStatus(kind, row.id, 'completed')} className="rounded-lg border border-emerald-200 px-2 py-1 text-[11px] font-bold text-emerald-700">Complete</button>;
    if (kind === 'referrals' && !['completed', 'cancelled'].includes(row.status)) return <button type="button" onClick={() => updateStatus(kind, row.id, 'completed')} className="rounded-lg border border-emerald-200 px-2 py-1 text-[11px] font-bold text-emerald-700">Complete</button>;
    return null;
  };

  const renderRows = (kind, data = rows) => {
    const definition = listConfig[kind];
    if (!definition) return null;
    return <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm shadow-slate-900/[0.03]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
        <div><h2 className="font-display text-base font-bold text-slate-800">{title}</h2><p className="mt-0.5 text-xs text-slate-500">School health records · created date included</p></div>
        <div className="flex items-center gap-2"><span className="rounded-full bg-cyan-50 px-3 py-1 text-xs font-semibold text-cyan-800">{data.length} records</span><button type="button" disabled={!data.length} onClick={() => exportCsv(data, definition.columns, `${kind}-health-records.csv`)} className="inline-flex items-center gap-2 rounded-xl border border-cyan-200 bg-white px-3 py-2 text-xs font-bold text-cyan-800 transition hover:bg-cyan-50 disabled:cursor-not-allowed disabled:opacity-50"><FileText size={14} /> Export CSV</button></div>
      </div>
      <table className="w-full min-w-[720px] border-collapse text-left text-sm">
        <thead className="bg-slate-50/80 text-[10px] uppercase tracking-[0.12em] text-slate-500"><tr>{definition.columns.map(([, label]) => <th key={label} className="px-5 py-3 font-bold">{label}</th>)}<th className="px-5 py-3">Action</th></tr></thead>
        <tbody>{data.length ? data.map((row) => <tr key={row.id} className="border-t border-slate-100 transition-colors hover:bg-cyan-50/40">{definition.columns.map(([key]) => <td key={key} className="max-w-64 px-5 py-3.5 text-slate-700">{['status', 'severity', 'deliveryStatus'].includes(key) ? <StatusBadge value={row[key]} /> : key === 'medicines' ? <div className="space-y-1">{row.medicines?.length ? row.medicines.map((medicine, index) => <span key={`${medicine.medicationName}-${index}`} className="block text-xs">{medicine.medicationName} · {medicine.quantity} {medicine.dosageUnit}</span>) : <span className="text-xs text-slate-400">None recorded</span>}</div> : <span className="block truncate">{key === 'createdAt' ? formatDateTime(row[key]) : safeLabel(row[key])}</span>}</td>)}<td className="px-5 py-3.5">{statusActions(kind, row) || <span className="text-xs text-slate-400">—</span>}</td></tr>) : <tr><td colSpan={definition.columns.length + 1} className="px-4 py-14 text-center text-sm text-slate-500"><span className="mx-auto mb-3 grid size-11 place-items-center rounded-2xl bg-slate-100 text-slate-400"><Activity size={20} /></span>No records to display yet.</td></tr>}</tbody>
      </table>
    </div>;
  };

  if (selectedStudent) return <StudentHealthDetail detail={selectedStudent} onBack={() => setSelectedStudent(null)} onSave={saveProfile} onUpload={uploadAttachment} onDownload={downloadAttachment} />;

  const countCards = dashboard ? [
    ['Students with records', dashboard.stats.studentsWithRecords, Users],
    ['Incidents today', dashboard.stats.incidentsToday, AlertTriangle],
    ['Follow-ups due', dashboard.stats.pendingFollowups, CalendarClock],
    ['Visits this month', dashboard.stats.visitsThisMonth, Stethoscope],
    ['Active referrals', dashboard.stats.activeReferrals, FileText],
    ['Pending parent notifications', dashboard.stats.pendingParentNotifications, ShieldAlert],
    ['Available medicines', dashboard.stats.availableMedicineItems, Activity],
    ['Near expiry', dashboard.stats.nearExpirationItems, CalendarClock],
  ] : [];

  return <main className="space-y-6">
    <header className="relative isolate overflow-hidden rounded-3xl bg-gradient-to-br from-[#17333d] via-[#174957] to-[#117c7e] p-6 text-white shadow-xl shadow-cyan-950/10 sm:p-8">
      <div aria-hidden="true" className="absolute -right-10 -top-24 -z-10 size-72 rounded-full border-[38px] border-white/[0.06]" />
      <div aria-hidden="true" className="absolute bottom-[-5rem] right-40 -z-10 size-44 rounded-full bg-teal-300/10 blur-2xl" />
      <div className="flex flex-wrap items-start justify-between gap-5">
        <div className="max-w-2xl">
          <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-teal-100"><ShieldAlert size={13} /> Private · authorized health staff</span>
          <h1 className="mt-4 font-display text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
          <p className="mt-2 text-sm leading-6 text-cyan-50/80">Record school health observations and care securely. This system does not provide automatic diagnoses or treatment recommendations.</p>
        </div>
        <div className="flex items-center gap-3">
          <span className="hidden size-12 items-center justify-center rounded-2xl border border-white/15 bg-white/10 text-teal-200 sm:flex"><HeartPulse size={25} /></span>
          {listConfig[section] && forms[section] && <button type="button" onClick={() => { setFormOpen((open) => !open); setMedicationLines([{ medicineItemId: '', quantityUsed: '' }]); setMedicationStatus('given'); setIncidentMedicineGiven(false); }} className="inline-flex items-center gap-2 rounded-xl bg-teal-300 px-4 py-3 text-sm font-bold text-[#17333d] shadow-sm transition hover:-translate-y-0.5 hover:bg-teal-200"><Plus size={17} /> {formOpen ? 'Close form' : 'Add record'}</button>}
          {section === 'reports' && <button type="button" onClick={exportReport} className="inline-flex items-center gap-2 rounded-xl bg-teal-300 px-4 py-3 text-sm font-bold text-[#17333d] shadow-sm transition hover:-translate-y-0.5 hover:bg-teal-200"><FileText size={17} /> Export CSV</button>}
        </div>
      </div>
    </header>

    {section === 'incidents' && <div role="alert" className="flex gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"><AlertTriangle className="shrink-0" size={19} /><p><b>Urgent situation?</b> {healthSettings?.emergencyInstructions || 'Follow the school’s emergency response instructions and seek appropriate medical assistance immediately.'} Do not delay emergency action to complete this form.</p></div>}
    {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{error}</div>}

    {section === 'dashboard' && <Dashboard dashboard={dashboard} loading={loading} cards={countCards} onNavigate={onNavigate} />}
    {section === 'students' && <section className="space-y-4">
      <div className="flex flex-wrap items-end gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm shadow-slate-900/[0.03]">
        <label className="min-w-60 flex-1 text-xs font-bold text-slate-600">Find a student<div className="relative mt-1.5"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input value={search} onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => event.key === 'Enter' && loadStudents(1, search)} placeholder="Name or admission number" className="w-full rounded-xl border border-slate-200 bg-slate-50 py-3 pl-10 pr-3 text-sm font-normal outline-none transition focus:border-cyan-600 focus:bg-white focus:ring-4 focus:ring-cyan-100/70" /></div></label>
        <button type="button" onClick={() => loadStudents(1, search)} className="rounded-xl bg-[#176b70] px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-[#12565d]"><Search size={15} className="mr-2 inline" />Search</button>
        <span className="rounded-xl bg-slate-50 px-3 py-2.5 text-xs font-semibold text-slate-600"><b className="text-slate-900">{totalStudents}</b> students</span>
      <button type="button" disabled={exportingStudents} onClick={exportStudentRecords} className="inline-flex items-center gap-2 rounded-xl border border-cyan-200 bg-white px-4 py-3 text-xs font-bold text-cyan-800 transition hover:bg-cyan-50 disabled:cursor-wait disabled:opacity-60"><FileText size={15} />{exportingStudents ? 'Preparing CSV…' : 'Export CSV'}</button>
      </div>
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm shadow-slate-900/[0.03]"><div className="border-b border-slate-100 px-5 py-4"><h2 className="font-display font-bold text-slate-800">School student directory</h2><p className="mt-0.5 text-xs text-slate-500">Health access is read and managed privately by the assigned health team.</p></div><div className="overflow-x-auto"><table className="w-full min-w-[900px] text-left text-sm"><thead className="bg-slate-50/80 text-[10px] uppercase tracking-[0.12em] text-slate-500"><tr>{['Admission no.', 'Student', 'Class', 'Health record', 'Last visit', 'Follow-ups', 'Created at', ''].map((label) => <th key={label} className="px-5 py-3 font-bold">{label}</th>)}</tr></thead>
      <tbody>{students.map((student) => <tr key={student.id} className="border-t border-slate-100 transition-colors hover:bg-cyan-50/40"><td className="px-5 py-3.5 font-mono text-xs text-slate-500">{student.admissionNumber}</td><td className="px-5 py-3.5"><span className="flex items-center gap-3 font-semibold text-slate-800"><span className="grid size-9 place-items-center rounded-xl bg-cyan-50 text-xs font-bold text-cyan-800">{student.fullName?.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase()}</span>{student.fullName}</span></td><td className="px-5 py-3.5 text-slate-600">{student.className}</td><td className="px-5 py-3.5"><span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold ${student.hasHealthRecord ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}><span className={`size-1.5 rounded-full ${student.hasHealthRecord ? 'bg-emerald-500' : 'bg-slate-400'}`} />{student.hasHealthRecord ? 'On file' : 'Not started'}</span></td><td className="px-5 py-3.5 text-slate-600">{student.lastVisit ? new Date(student.lastVisit).toLocaleDateString() : '—'}</td><td className="px-5 py-3.5"><span className={`font-semibold ${student.pendingFollowups ? 'text-amber-700' : 'text-slate-500'}`}>{student.pendingFollowups}</span></td><td className="px-5 py-3.5 whitespace-nowrap text-xs text-slate-500">{formatDateTime(student.createdAt)}</td><td className="px-5 py-3.5"><button type="button" onClick={() => openStudent(student.id)} className="rounded-lg border border-cyan-200 px-3 py-1.5 text-xs font-bold text-cyan-800 transition hover:border-cyan-400 hover:bg-cyan-50">Open record</button></td></tr>)}</tbody>
      </table>{!students.length && !loading && <p className="p-10 text-center text-sm text-slate-500">No students found.</p>}</div></div>
      <div className="flex items-center justify-end gap-2"><button disabled={studentPage <= 1} type="button" onClick={() => loadStudents(studentPage - 1)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 disabled:opacity-40">Previous</button><span className="px-3 py-2 text-xs font-medium text-slate-500">Page {studentPage}</span><button disabled={studentPage * 25 >= totalStudents} type="button" onClick={() => loadStudents(studentPage + 1)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 disabled:opacity-40">Next</button></div>
    </section>}

    {listConfig[section] && <>
      {formOpen && forms[section] && <form onSubmit={submitForm} className="grid gap-4 rounded-2xl border border-cyan-100 bg-cyan-50/50 p-5 sm:grid-cols-2 lg:grid-cols-3">
        <div className="sm:col-span-2 lg:col-span-3"><h2 className="font-display text-lg font-bold text-slate-800">New {title.toLowerCase()} entry</h2>{(section === 'medications' || section === 'incidents') && <p className="mt-1 text-xs text-slate-600">Record care and medicine administration only as observed and against valid authorization. No medication or dosage recommendations are provided.</p>}{section === 'notifications' && <p className="mt-1 max-w-3xl text-xs leading-5 text-slate-600">The message is sent to the parent’s FKAMS inbox, email and WhatsApp when contact details and services are available. Avoid including diagnoses or highly sensitive medical details in external messages.</p>}</div>
        {section === 'medications' && <div className="sm:col-span-2 lg:col-span-3"><MedicationLines items={inventoryItems} status={medicationStatus} lines={medicationLines} onChange={setMedicationLines} /></div>}
        {forms[section].map(renderFormField)}
        {section === 'incidents' && <div className="space-y-4 sm:col-span-2 lg:col-span-3">
          <label className="flex items-start gap-3 rounded-xl border border-cyan-100 bg-white p-4 text-sm font-semibold text-slate-700"><input type="checkbox" checked={incidentMedicineGiven} onChange={(event) => { setIncidentMedicineGiven(event.target.checked); setMedicationLines([{ medicineItemId: '', quantityUsed: '' }]); }} className="mt-0.5 size-4 accent-cyan-700" /><span>Medicine was given during this incident <span className="mt-1 block text-xs font-normal text-slate-500">When selected, medicine details and stock deduction are saved with the incident.</span></span></label>
          {incidentMedicineGiven && <div className="space-y-4 rounded-2xl border border-cyan-100 bg-white p-4">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{[['authorizedDosage', 'Authorized dosage', 'text', true], ['dosageUnit', 'Dosage unit', 'select', true, ['mg', 'mcg', 'g', 'mL', 'L', 'tablet', 'capsule', 'drop', 'puff', 'unit', 'other']], ['frequency', 'Frequency (as prescribed)', 'text', true], ['authorizedBy', 'Authorized by healthcare professional', 'health-professional', true], ['authorizationReference', 'Authorization / prescription reference', 'text', true]].map(renderFormField)}</div>
            <MedicationLines items={inventoryItems} status="given" lines={medicationLines} onChange={setMedicationLines} />
          </div>}
        </div>}
        <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-3"><button disabled={saving} className="rounded-xl bg-cyan-800 px-5 py-2.5 text-sm font-bold text-white disabled:opacity-60"><Save size={15} className="mr-2 inline" />{saving ? 'Saving…' : 'Save record'}</button><button type="button" onClick={() => setFormOpen(false)} className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold">Cancel</button></div>
      </form>}
      {section === 'inventory' && rows.length > 0 && <InventoryMovement items={rows} onSaved={load} />}
      {loading ? <div className="rounded-2xl bg-white p-12 text-center text-sm text-slate-500">Loading health data…</div> : renderRows(section)}
    </>}

    {section === 'reports' && <Reports rows={rows} loading={loading} classes={[...new Set(students.map((student) => student.className).filter(Boolean))]} onFilter={async (filters) => { const { data } = await api.get('/students-health/reports', { params: filters }); setRows(data); }} />}
    {section === 'settings' && <SettingsForm key={JSON.stringify(settings)} settings={settings} loading={loading} onSaved={async (next) => { await api.put('/students-health/settings', { settings: next }); setSettings(next); }} />}
  </main>;
}

function Dashboard({ dashboard, loading, cards, onNavigate }) {
  if (loading) return <div className="rounded-2xl bg-white p-12 text-center text-sm text-slate-500">Loading health dashboard…</div>;
  if (!dashboard) return <div className="rounded-2xl bg-white p-12 text-center text-sm text-slate-500">Health dashboard data is unavailable.</div>;
  const shortcuts = [
    ['Register incident', 'health-incidents', ClipboardPlus],
    ['Add medical visit', 'health-visits', Stethoscope],
    ['Open student records', 'health-records', Users],
    ['Record medication', 'health-medications', HeartPulse],
    ['Create referral', 'health-referrals', FileText],
    ['Generate report', 'health-reports', Printer],
  ];
  return <div className="space-y-7">
    <section aria-label="Health overview">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3"><div><p className="text-[10px] font-bold uppercase tracking-[0.16em] text-cyan-700">School health overview</p><h2 className="mt-1 font-display text-lg font-bold text-slate-800">Today at a glance</h2><p className="mt-1 text-xs text-slate-500">Key activity and items that need your attention.</p></div><span className="inline-flex items-center gap-2 rounded-full border border-emerald-100 bg-emerald-50 px-3 py-1.5 text-[10px] font-bold text-emerald-800"><i className="inline-block size-1.5 rounded-full bg-emerald-500 ring-4 ring-emerald-100" />Live school health data</span></div>
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{cards.map(([label, value, Icon], index) => {
      const palettes = [
        ['border-cyan-100 bg-gradient-to-br from-white to-cyan-50/80', 'bg-cyan-100 text-cyan-800'],
        ['border-rose-100 bg-gradient-to-br from-white to-rose-50/80', 'bg-rose-100 text-rose-700'],
        ['border-amber-100 bg-gradient-to-br from-white to-amber-50/80', 'bg-amber-100 text-amber-800'],
        ['border-teal-100 bg-gradient-to-br from-white to-teal-50/80', 'bg-teal-100 text-teal-800'],
      ];
      const [cardColor, iconColor] = palettes[index % palettes.length];
      return <article key={label} className={`group relative isolate min-h-[156px] overflow-hidden rounded-2xl border p-5 shadow-[0_2px_10px_rgba(15,23,42,0.04)] transition duration-200 hover:-translate-y-1 hover:border-slate-300 hover:shadow-[0_12px_28px_rgba(15,23,42,0.10)] ${cardColor}`}>
        <span aria-hidden="true" className={`absolute inset-x-0 top-0 h-1 ${['bg-cyan-500', 'bg-rose-500', 'bg-amber-500', 'bg-teal-500'][index % 4]}`} />
        <div className="flex items-start justify-between gap-3"><div><span className={`grid size-11 place-items-center rounded-2xl ${iconColor}`}><Icon size={20} strokeWidth={2.1} /></span><p className="mt-5 text-[11px] font-semibold leading-5 text-slate-500">{label}</p><p className="mt-1 text-3xl font-extrabold tracking-tight text-slate-800">{Number(value || 0).toLocaleString()}</p></div><span className="rounded-lg border border-slate-100 bg-white/70 px-2 py-1 text-[9px] font-bold tabular-nums text-slate-400">{String(index + 1).padStart(2, '0')}</span></div>
      </article>;
    })}</div>
    </section>
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_2px_10px_rgba(15,23,42,0.04)]"><div className="flex items-center justify-between border-b border-slate-100 px-5 py-4"><div><p className="text-[10px] font-bold uppercase tracking-[0.14em] text-cyan-700">Shortcuts</p><h2 className="mt-1 font-display text-base font-bold text-slate-800">Quick actions</h2><p className="mt-0.5 text-xs text-slate-500">Common tasks for the school health team</p></div><span className="grid size-10 place-items-center rounded-xl bg-teal-50 text-teal-800"><Activity size={18} /></span></div><div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">{shortcuts.map(([label, page, Icon]) => <button key={page} type="button" onClick={() => onNavigate(page)} className="group flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 text-left text-sm font-semibold text-slate-700 transition hover:-translate-y-0.5 hover:border-teal-300 hover:bg-teal-50/60 hover:shadow-sm"><span className="grid size-10 place-items-center rounded-xl bg-slate-100 text-slate-600 transition group-hover:bg-teal-100 group-hover:text-teal-800"><Icon size={19} /></span><span className="flex-1">{label}</span><span className="text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-teal-700">→</span></button>)}</div></section>
    <div className="grid gap-5 xl:grid-cols-2">
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm shadow-slate-900/[0.03]"><div className="flex items-center justify-between border-b border-slate-100 px-5 py-4"><div><h2 className="font-display font-bold text-slate-800">Recent incidents</h2><p className="mt-0.5 text-xs text-slate-500">Latest student health reports</p></div><span className="grid size-9 place-items-center rounded-xl bg-rose-50 text-rose-700"><AlertTriangle size={17} /></span></div>{dashboard.recentIncidents.length ? <ul className="divide-y divide-slate-100 px-5">{dashboard.recentIncidents.map((item) => <li key={item.id} className="flex items-center justify-between gap-3 py-3.5 text-sm"><div className="min-w-0"><p className="truncate font-semibold text-slate-800">{item.studentName} <span className="font-normal text-slate-400">· {item.className}</span></p><p className="mt-1 truncate text-xs text-slate-500">{item.category} · {new Date(item.incidentAt).toLocaleString()}</p></div><StatusBadge value={item.severity} /></li>)}</ul> : <p className="px-5 py-8 text-sm text-slate-500">No incidents recorded.</p>}</section>
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm shadow-slate-900/[0.03]"><div className="flex items-center justify-between border-b border-slate-100 px-5 py-4"><div><h2 className="font-display font-bold text-slate-800">Recent medical visits</h2><p className="mt-0.5 text-xs text-slate-500">Recent visits logged by health personnel</p></div><span className="grid size-9 place-items-center rounded-xl bg-teal-50 text-teal-800"><Stethoscope size={17} /></span></div>{dashboard.recentVisits.length ? <ul className="divide-y divide-slate-100 px-5">{dashboard.recentVisits.map((item) => <li key={item.id} className="py-3.5 text-sm"><p className="font-semibold text-slate-800">{item.studentName}</p><p className="mt-1 text-xs text-slate-500">{item.reason} · {new Date(item.visitAt).toLocaleString()}</p></li>)}</ul> : <p className="px-5 py-8 text-sm text-slate-500">No medical visits recorded.</p>}</section>
      {[['Upcoming follow-ups', dashboard.upcomingFollowups, 'followUpDate', 'reason'], ['Pending referrals', dashboard.pendingReferrals, 'referralDate', 'referredFacility'], ['Recent parent notifications', dashboard.recentNotifications, 'createdAt', 'deliveryStatus'], ['Frequent incident categories', dashboard.commonCategories, 'category', 'total']].map(([heading, items, dateKey, detailKey]) => <section key={heading} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm shadow-slate-900/[0.03]"><div className="border-b border-slate-100 px-5 py-4"><h2 className="font-display font-bold text-slate-800">{heading}</h2></div>{items.length ? <ul className="divide-y divide-slate-100 px-5">{items.map((item) => <li key={item.id || item.category} className="flex items-center justify-between gap-3 py-3 text-sm"><div className="min-w-0"><p className="truncate font-semibold text-slate-800">{item.studentName || item.category}</p><p className="mt-1 truncate text-xs text-slate-500">{item[detailKey] || item[dateKey]}</p></div><span className="shrink-0 text-xs text-slate-500">{item[dateKey] ? new Date(item[dateKey]).toLocaleDateString() : ''}</span></li>)}</ul> : <p className="px-5 py-7 text-sm text-slate-500">No records.</p>}</section>)}</div>
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm shadow-slate-900/[0.03]"><div className="flex items-center justify-between"><div><h2 className="font-display font-bold text-slate-800">Incident activity</h2><p className="mt-0.5 text-xs text-slate-500">Daily incidents · last 14 days</p></div><span className="rounded-full bg-cyan-50 px-3 py-1 text-xs font-semibold text-cyan-800">14 days</span></div><div className="mt-5 flex h-36 items-end gap-2 overflow-x-auto border-b border-slate-100 pb-1">{dashboard.dailyTrend.map((item) => <div key={item.date} className="group flex min-w-7 flex-1 flex-col items-center justify-end gap-1"><span className="text-[10px] font-semibold text-slate-500">{item.total}</span><div className="w-full rounded-t-md bg-gradient-to-t from-teal-700 to-teal-400 transition-colors group-hover:from-cyan-800 group-hover:to-cyan-500" style={{ height: `${Math.max(5, Math.min(100, item.total * 22))}%` }} /><span className="text-[9px] text-slate-400">{new Date(item.date).getDate()}</span></div>)}</div></section>
  </div>;
}

function StudentHealthDetail({ detail, onBack, onSave, onUpload, onDownload }) {
  const student = detail.student;
  return <div className="space-y-5"><button type="button" onClick={onBack} className="inline-flex items-center gap-2 rounded-lg py-1 text-sm font-bold text-cyan-800 transition hover:text-cyan-950"><ArrowLeft size={17} /> Student health records</button>
    <header className="relative isolate overflow-hidden rounded-3xl bg-gradient-to-br from-[#17333d] via-[#174957] to-[#117c7e] p-6 text-white shadow-xl shadow-cyan-950/10 sm:p-8"><div aria-hidden="true" className="absolute -right-10 -top-24 -z-10 size-64 rounded-full border-[34px] border-white/[0.06]" /><div className="flex flex-wrap items-center gap-4"><span className="grid size-16 place-items-center rounded-2xl border border-white/15 bg-white/10 text-xl font-bold text-teal-100">{student.fullName?.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase()}</span><div><span className="inline-flex rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.14em] text-teal-100">Private health record</span><h1 className="mt-2 font-display text-2xl font-bold">{student.fullName}</h1><p className="mt-1 text-sm text-cyan-50/80">{student.admissionNumber} <span className="px-1.5 text-white/40">·</span> {student.className || 'Class not listed'}</p></div></div></header>
    <section className="grid items-start gap-5 xl:grid-cols-2"><form onSubmit={onSave} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm shadow-slate-900/[0.03] sm:p-6"><div className="flex items-center gap-3 border-b border-slate-100 pb-4"><span className="grid size-10 place-items-center rounded-xl bg-rose-50 text-rose-700"><HeartPulse size={19} /></span><div><h2 className="font-display font-bold text-slate-800">Medical information</h2><p className="mt-0.5 text-xs text-slate-500">Sensitive health details · keep current</p></div></div>{[['allergies', 'Known allergies'], ['medicalConditions', 'Disclosed medical conditions'], ['healthWarnings', 'Important health warnings'], ['emergencyContactName', 'Emergency contact name'], ['emergencyContactPhone', 'Emergency contact phone'], ['instructions', 'Relevant instructions']].map(([name, label]) => <label key={name} className="grid gap-1.5 text-xs font-bold text-slate-600">{label}{name === 'emergencyContactName' || name === 'emergencyContactPhone' ? <input name={name} defaultValue={student[name] || ''} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-normal outline-none transition focus:border-cyan-600 focus:bg-white focus:ring-4 focus:ring-cyan-100/70" /> : <textarea name={name} defaultValue={student[name] || ''} rows={2} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-normal outline-none transition focus:border-cyan-600 focus:bg-white focus:ring-4 focus:ring-cyan-100/70" />}</label>)}<button className="rounded-xl bg-[#176b70] px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-[#12565d]"><Save size={15} className="mr-2 inline" />Save health profile</button></form>
      <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm shadow-slate-900/[0.03] sm:p-6"><div className="flex items-center gap-3 border-b border-slate-100 pb-4"><span className="grid size-10 place-items-center rounded-xl bg-cyan-50 text-cyan-800"><FileText size={19} /></span><div><h2 className="font-display font-bold text-slate-800">Private attachments</h2><p className="mt-0.5 text-xs text-slate-500">Health documents linked to this student</p></div></div><form onSubmit={onUpload} className="space-y-3 rounded-xl border border-dashed border-cyan-200 bg-cyan-50/50 p-4"><input name="file" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" required className="max-w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-white file:px-3 file:py-2 file:text-xs file:font-bold file:text-cyan-900" /><button className="rounded-xl border border-cyan-200 bg-white px-4 py-2.5 text-sm font-bold text-cyan-800 transition hover:bg-cyan-100">Upload private file</button></form><p className="text-xs leading-5 text-slate-500">PDF/JPG/PNG only, up to 5 MB. Files are private and only accessible to authorized health personnel.</p><div className="max-h-64 space-y-2 overflow-y-auto">{detail.attachments?.map((file) => <button key={file.id} type="button" onClick={() => onDownload(file)} className="flex w-full items-center gap-3 rounded-xl border border-slate-100 p-3 text-left text-sm font-semibold text-cyan-800 transition hover:border-cyan-200 hover:bg-cyan-50"><span className="grid size-9 place-items-center rounded-lg bg-slate-100"><FileText size={16} /></span><span className="min-w-0 flex-1 truncate">{file.originalName}</span><span className="text-xs text-slate-400">Open</span></button>)}</div>
        <HistoryGroup title="Health history" sections={detail.history} /></section></section>
  </div>;
}

function HistoryGroup({ title, sections }) {
  return <div className="space-y-3"><h3 className="font-display font-bold">{title}</h3>{Object.entries(sections || {}).map(([kind, items]) => <details key={kind} className="rounded-xl border border-slate-100 p-3"><summary className="cursor-pointer text-sm font-semibold capitalize">{safeLabel(kind)} ({items.length})</summary><ul className="mt-2 space-y-2">{items.map((item) => <li key={item.id} className="border-t border-slate-100 pt-2 text-xs text-slate-600">{Object.entries(item).filter(([key]) => key !== 'id').map(([key, value]) => <span key={key} className="mr-3"><b>{safeLabel(key)}:</b> {safeLabel(value)}</span>)}</li>)}</ul></details>)}</div>;
}

function MedicationLines({ items, status, lines, onChange }) {
  const availableItems = items.filter((item) => item.status !== 'expired' && Number(item.quantity) > 0);
  const updateLine = (index, field, value) => {
    onChange((current) => current.map((line, lineIndex) => lineIndex === index ? { ...line, [field]: value } : line));
  };
  const removeLine = (index) => {
    onChange((current) => current.filter((_, lineIndex) => lineIndex !== index));
  };
  return <section className="space-y-3 rounded-2xl border border-cyan-100 bg-cyan-50/40 p-4 sm:p-5">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h3 className="font-display text-sm font-bold text-slate-800">Medicines and stock used</h3><p className="mt-1 text-xs leading-5 text-slate-500">Add each medicine separately. Quantity Used is deducted from that inventory batch when the dose is given.</p></div>
      <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-cyan-800 ring-1 ring-cyan-100">{lines.length} {lines.length === 1 ? 'medicine' : 'medicines'}</span>
    </div>
    <div className="space-y-3">
      {lines.map((line, index) => {
        const usedIds = new Set(lines.filter((_, lineIndex) => lineIndex !== index).map((entry) => String(entry.medicineItemId)));
        const lineItems = availableItems.filter((item) => !usedIds.has(String(item.id)));
        const selectedItem = items.find((item) => String(item.id) === String(line.medicineItemId));
        return <div key={index} className="grid gap-3 rounded-xl border border-slate-200 bg-white p-3 sm:grid-cols-[minmax(0,1fr)_minmax(150px,0.38fr)_auto] sm:items-end">
          <label className="grid gap-1.5 text-xs font-bold text-slate-600">Medicine name<select required name={`medicine-${index}`} value={line.medicineItemId} onChange={(event) => updateLine(index, 'medicineItemId', event.target.value)} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-normal outline-none transition focus:border-cyan-600 focus:bg-white focus:ring-4 focus:ring-cyan-100/70"><option value="">Select medicine from inventory</option>{lineItems.map((item) => <option key={item.id} value={item.id}>{item.name}{item.formStrength ? ` · ${item.formStrength}` : ''} · Batch {item.batchNumber} · {item.quantity} available · expires {item.expiresOn}</option>)}</select><span className="text-[11px] font-normal text-slate-400">{selectedItem ? `${selectedItem.quantity} available in selected batch` : 'Choose a current batch with stock'}</span></label>
          <label className="grid gap-1.5 text-xs font-bold text-slate-600">Quantity Used<input required={status === 'given'} disabled={status !== 'given'} name={`quantity-${index}`} type="number" min="0.001" max={selectedItem?.quantity} step="any" value={line.quantityUsed} onChange={(event) => updateLine(index, 'quantityUsed', event.target.value)} placeholder={status === 'given' ? 'Enter amount' : 'Not deducted'} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-normal outline-none transition focus:border-cyan-600 focus:bg-white focus:ring-4 focus:ring-cyan-100/70 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400" /></label>
          <button type="button" disabled={lines.length === 1} onClick={() => removeLine(index)} aria-label="Remove medicine" className="grid size-10 place-items-center rounded-xl border border-slate-200 text-slate-400 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 disabled:cursor-not-allowed disabled:opacity-40"><Trash2 size={16} /></button>
        </div>;
      })}
    </div>
    {availableItems.length === 0 && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">No unexpired inventory with available stock. Add medicine in Medicine Inventory first.</p>}
    <button type="button" disabled={lines.length >= Math.min(20, availableItems.length)} onClick={() => onChange((current) => [...current, { medicineItemId: '', quantityUsed: '' }])} className="inline-flex items-center gap-2 rounded-xl border border-cyan-200 bg-white px-3 py-2 text-xs font-bold text-cyan-800 transition hover:bg-cyan-50 disabled:cursor-not-allowed disabled:opacity-50"><Plus size={15} /> Add another medicine</button>
    {status !== 'given' && <p className="text-[11px] text-amber-700">Stock is only deducted when the administration status is “given”.</p>}
  </section>;
}

function InventoryMovement({ items, onSaved }) {
  const [selected, setSelected] = useState('');
  const submit = async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form).entries());
    try {
      await api.post(`/students-health/inventory/${data.medicineId}/movements`, { type: data.type, quantity: Number(data.quantity), note: data.note });
      form.reset();
      setSelected('');
      onSaved();
    } catch {
      // API interceptor shows the request error to the user.
    }
  };
  return <form onSubmit={submit} className="grid gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 sm:grid-cols-5"><h2 className="font-bold sm:col-span-5">Stock adjustment / receipt</h2><select name="medicineId" required value={selected} onChange={(event) => setSelected(event.target.value)} className="rounded-lg border bg-white px-3 py-2 text-sm"><option value="">Select batch</option>{items.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.batchNumber}</option>)}</select><select name="type" className="rounded-lg border bg-white px-3 py-2 text-sm"><option value="received">Received</option><option value="adjustment_in">Adjustment in</option><option value="adjustment_out">Adjustment out</option></select><input name="quantity" type="number" min="0.001" step="any" required placeholder="Quantity" className="rounded-lg border px-3 py-2 text-sm" /><input name="note" required placeholder="Reason / note" className="rounded-lg border px-3 py-2 text-sm" /><button className="rounded-lg bg-amber-800 px-3 py-2 text-sm font-bold text-white">Record movement</button></form>;
}

function Reports({ rows, loading, classes, onFilter }) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [className, setClassName] = useState('');
  if (loading) return <div className="rounded-2xl bg-white p-10 text-center text-sm text-slate-500">Loading reports…</div>;
  const categories = rows.incidentsByCategory || [];
  const severity = rows.incidentsBySeverity || [];
  const classesData = rows.incidentsByClass || [];
  const totalIncidents = categories.reduce((total, item) => total + Number(item.total || 0), 0);
  const seriousIncidents = severity
    .filter((item) => ['high', 'emergency'].includes(String(item.severity).toLowerCase()))
    .reduce((total, item) => total + Number(item.total || 0), 0);
  const maxCategory = Math.max(...categories.map((item) => Number(item.total || 0)), 1);
  const maxClass = Math.max(...classesData.map((item) => Number(item.total || 0)), 1);
  const severityTotal = severity.reduce((total, item) => total + Number(item.total || 0), 0);
  const severityColors = { low: '#14b8a6', moderate: '#f59e0b', high: '#f97316', emergency: '#e11d48' };
  const circumference = 2 * Math.PI * 43;
  let severityOffset = 0;
  const referralStatuses = rows.referralsByStatus || [];
  const maxReferralStatus = Math.max(...referralStatuses.map((item) => Number(item.total || 0)), 1);
  const hasFilters = Boolean(from || to || className);
  const clearFilters = () => {
    setFrom('');
    setTo('');
    setClassName('');
    onFilter({ from: '', to: '', className: '' });
  };
  const chartCard = 'overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm shadow-slate-900/[0.03]';
  const chartHeader = 'border-b border-slate-100 px-5 py-4 sm:px-6';
  const chartBody = 'p-5 sm:p-6';
  return <div className="space-y-5">
    <form onSubmit={(event) => { event.preventDefault(); onFilter({ from, to, className }); }} className="flex flex-wrap items-end gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm shadow-slate-900/[0.02] sm:p-5">
      <div className="mr-auto min-w-48"><h3 className="text-sm font-bold text-slate-800">Filter report</h3><p className="mt-0.5 text-xs text-slate-500">Narrow incident charts by date and class.</p><p className="mt-1 text-[11px] font-semibold text-cyan-800">{from || to ? `${from || 'Start'} – ${to || 'Today'}` : 'All available records'}{className ? ` · ${className}` : ''}</p></div>
      <label className="grid gap-1.5 text-xs font-semibold text-slate-600">From<input type="date" value={from} onChange={(event) => setFrom(event.target.value)} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-700 outline-none transition focus:border-cyan-600 focus:bg-white focus:ring-4 focus:ring-cyan-100/70" /></label>
      <label className="grid gap-1.5 text-xs font-semibold text-slate-600">To<input type="date" value={to} onChange={(event) => setTo(event.target.value)} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-700 outline-none transition focus:border-cyan-600 focus:bg-white focus:ring-4 focus:ring-cyan-100/70" /></label>
      <label className="grid gap-1.5 text-xs font-semibold text-slate-600">Class<select value={className} onChange={(event) => setClassName(event.target.value)} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-700 outline-none transition focus:border-cyan-600 focus:bg-white focus:ring-4 focus:ring-cyan-100/70"><option value="">All classes</option>{classes.map((name) => <option key={name}>{name}</option>)}</select></label>
      <button className="rounded-xl bg-cyan-800 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-cyan-900">Apply filters</button>
      {hasFilters && <button type="button" onClick={clearFilters} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600 transition hover:bg-slate-50">Clear</button>}
    </form>

    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {[
        ['Incidents in report', totalIncidents, 'Recorded health incidents', Activity, { accent: 'bg-cyan-500', icon: 'bg-cyan-50 text-cyan-800 ring-cyan-100', glow: 'bg-cyan-100/70' }],
        ['High priority', seriousIncidents, 'High and emergency cases', AlertTriangle, { accent: 'bg-rose-500', icon: 'bg-rose-50 text-rose-700 ring-rose-100', glow: 'bg-rose-100/70' }],
        ['Medical visits', rows.visitsInPeriod || 0, 'Visits in selected period', Stethoscope, { accent: 'bg-teal-500', icon: 'bg-teal-50 text-teal-800 ring-teal-100', glow: 'bg-teal-100/70' }],
        ['Follow-ups due', rows.pendingFollowups || 0, 'Awaiting health team action', CalendarClock, { accent: 'bg-amber-500', icon: 'bg-amber-50 text-amber-700 ring-amber-100', glow: 'bg-amber-100/70' }],
      ].map(([label, value, helper, Icon, tone], index) => <article key={label} className="group relative isolate min-h-[156px] overflow-hidden rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_2px_10px_rgba(15,23,42,0.04)] transition duration-200 hover:-translate-y-1 hover:border-slate-300 hover:shadow-[0_12px_28px_rgba(15,23,42,0.10)]">
        <span aria-hidden="true" className={`absolute inset-x-0 top-0 h-1 ${tone.accent}`} />
        <span aria-hidden="true" className={`absolute -right-8 -top-10 -z-10 h-28 w-28 rounded-full ${tone.glow} opacity-60 blur-2xl transition group-hover:scale-125`} />
        <div className="flex items-center justify-between gap-3"><span className={`grid h-11 w-11 place-items-center rounded-2xl ring-1 ${tone.icon}`}><Icon size={20} strokeWidth={2.1} /></span><span className="rounded-full border border-slate-100 bg-slate-50 px-2.5 py-1 text-[9px] font-bold uppercase tracking-[0.12em] text-slate-400">{String(index + 1).padStart(2, '0')}</span></div>
        <p className="mt-5 text-[11px] font-semibold text-slate-500">{label}</p>
        <strong className="mt-1 block truncate font-display text-3xl font-extrabold tracking-tight text-slate-800">{Number(value || 0).toLocaleString()}</strong>
        <span className="mt-2 flex items-center gap-1.5 text-[10px] font-medium text-slate-500"><i aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${tone.accent}`} />{helper}</span>
      </article>)}
    </div>

    <div className="grid gap-5 xl:grid-cols-2">
      <section className={chartCard}>
        <div className={chartHeader}><div className="flex items-center justify-between gap-3"><div><h3 className="font-display font-bold text-slate-800">Incidents by severity</h3><p className="mt-1 text-xs text-slate-500">Share of incidents by reported priority</p></div><span className="rounded-full bg-rose-50 px-3 py-1 text-xs font-bold text-rose-700">{seriousIncidents} high priority</span></div></div>
        <div className={`${chartBody} flex flex-wrap items-center justify-center gap-6 sm:justify-start`}>
          <div className="relative size-44 shrink-0" role="img" aria-label={`Severity chart: ${severity.map((item) => `${safeLabel(item.severity)} ${item.total}`).join(', ') || 'no incidents'}`}>
            <svg viewBox="0 0 100 100" className="size-full -rotate-90" aria-hidden="true"><circle cx="50" cy="50" r="43" fill="none" stroke="#e2e8f0" strokeWidth="11" />{severityTotal > 0 && severity.map((item) => {
              const count = Number(item.total || 0);
              const length = count / severityTotal * circumference;
              const offset = severityOffset;
              severityOffset += length;
              return <circle key={item.severity} cx="50" cy="50" r="43" fill="none" stroke={severityColors[String(item.severity).toLowerCase()] || '#64748b'} strokeWidth="11" strokeDasharray={`${length} ${circumference - length}`} strokeDashoffset={-offset} />;
            })}</svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center"><span className="text-3xl font-black tracking-tight text-slate-800">{severityTotal}</span><span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">incidents</span></div>
          </div>
          <div className="min-w-44 flex-1 space-y-3">{severity.length ? severity.map((item) => {
            const key = String(item.severity).toLowerCase();
            const count = Number(item.total || 0);
            return <div key={item.severity} className="flex items-center justify-between gap-4 text-sm"><span className="flex items-center gap-2.5 text-slate-600"><span className="size-2.5 rounded-full" style={{ backgroundColor: severityColors[key] || '#64748b' }} />{safeLabel(item.severity)}</span><span className="font-bold tabular-nums text-slate-800">{count}<span className="ml-2 text-xs font-normal text-slate-400">{severityTotal ? `${Math.round(count / severityTotal * 100)}%` : '0%'}</span></span></div>;
          }) : <p className="text-sm text-slate-500">No incident severity data for this selection.</p>}</div>
        </div>
      </section>

      <section className={chartCard}>
        <div className={chartHeader}><h3 className="font-display font-bold text-slate-800">Incidents by category</h3><p className="mt-1 text-xs text-slate-500">Most reported health concerns in this report</p></div>
        <div className={`${chartBody} space-y-4`}>{categories.length ? categories.slice(0, 7).map((item, index) => {
          const count = Number(item.total || 0);
          const colors = ['bg-cyan-600', 'bg-teal-500', 'bg-sky-500', 'bg-emerald-500', 'bg-indigo-500', 'bg-amber-500', 'bg-rose-500'];
          return <div key={item.category}><div className="mb-1.5 flex items-center justify-between gap-3 text-sm"><span className="truncate font-medium text-slate-600">{safeLabel(item.category)}</span><span className="font-bold tabular-nums text-slate-800">{count}</span></div><div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className={`h-full rounded-full ${colors[index % colors.length]} transition-all`} style={{ width: `${Math.max(count > 0 ? 4 : 0, count / maxCategory * 100)}%` }} /></div></div>;
        }) : <p className="py-8 text-center text-sm text-slate-500">No incident category data for this selection.</p>}</div>
      </section>

      <section className={chartCard}>
        <div className={chartHeader}><h3 className="font-display font-bold text-slate-800">Incidents by class</h3><p className="mt-1 text-xs text-slate-500">Compare reported incidents across classes</p></div>
        <div className={`${chartBody} flex min-h-56 items-end gap-3 overflow-x-auto`}>{classesData.length ? classesData.slice(0, 12).map((item) => {
          const count = Number(item.total || 0);
          const height = `${Math.max(count > 0 ? 8 : 0, count / maxClass * 100)}%`;
          return <div key={item.className} className="flex h-48 min-w-12 flex-1 flex-col items-center justify-end gap-2" title={`${safeLabel(item.className)}: ${count}`}><span className="text-xs font-bold tabular-nums text-slate-700">{count}</span><div className="flex h-full w-full items-end"><div className="w-full rounded-t-lg bg-gradient-to-t from-cyan-700 to-teal-400 transition-all" style={{ height }} /></div><span className="max-w-16 truncate text-[10px] font-semibold text-slate-500">{safeLabel(item.className)}</span></div>;
        }) : <p className="w-full self-center py-8 text-center text-sm text-slate-500">No class data for this selection.</p>}</div>
      </section>

      <section className={chartCard}>
        <div className={chartHeader}><div className="flex items-center gap-2"><span className="grid size-9 place-items-center rounded-xl bg-amber-50 text-amber-800"><ShieldAlert size={17} /></span><div><h3 className="font-display font-bold text-slate-800">Open health actions</h3><p className="mt-1 text-xs text-slate-500">Items that may need attention</p></div></div></div>
        <div className={`${chartBody} space-y-4`}>
          {[['Unresolved incidents', rows.openIncidents || 0, AlertTriangle, 'text-rose-600', 'bg-rose-50'], ['Pending referrals', rows.pendingReferrals || 0, FileText, 'text-violet-700', 'bg-violet-50'], ['Pending follow-ups', rows.pendingFollowups || 0, CalendarClock, 'text-amber-700', 'bg-amber-50']].map(([label, value, Icon, color, background]) => <div key={label} className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 px-3 py-3"><span className="flex items-center gap-3 text-sm font-medium text-slate-600"><span className={`grid size-9 place-items-center rounded-lg ${background} ${color}`}><Icon size={16} /></span>{label}</span><span className="text-xl font-black tabular-nums text-slate-800">{value}</span></div>)}
          <div className="border-t border-slate-100 pt-3"><p className="mb-3 text-xs font-bold text-slate-500">Referral status</p>{referralStatuses.length ? <div className="space-y-3">{referralStatuses.map((item) => {
            const count = Number(item.total || 0);
            return <div key={item.status}><div className="mb-1 flex justify-between text-xs"><span className="capitalize text-slate-600">{safeLabel(item.status)}</span><b className="text-slate-800">{count}</b></div><div className="h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-violet-500" style={{ width: `${Math.max(count > 0 ? 4 : 0, count / maxReferralStatus * 100)}%` }} /></div></div>;
          })}</div> : <p className="text-xs text-slate-400">No referrals recorded.</p>}</div>
        </div>
      </section>

      <section className={`${chartCard} xl:col-span-2`}>
        <div className={chartHeader}><div className="flex items-center justify-between gap-3"><div><h3 className="font-display font-bold text-slate-800">Medicine stock alerts</h3><p className="mt-1 text-xs text-slate-500">Batches that are low in stock or approaching expiry</p></div><span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-bold text-amber-800">{rows.inventoryAlerts?.length || 0} alerts</span></div></div>
        {rows.inventoryAlerts?.length ? <div className="divide-y divide-slate-100">{rows.inventoryAlerts.map((item) => <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 sm:px-6"><div className="min-w-0"><p className="truncate text-sm font-semibold text-slate-800">{item.name}</p><p className="mt-0.5 text-xs text-slate-500">Batch {item.batchNumber} · {item.quantity} remaining</p></div><span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800">Expires {item.expiresOn}</span></div>)}</div> : <p className="px-5 py-8 text-center text-sm text-slate-500">No low-stock or near-expiry medicine batches.</p>}
      </section>
    </div>
  </div>;
}

function SettingsForm({ settings, loading, onSaved }) {
  const [instructions, setInstructions] = useState(settings?.emergencyInstructions || '');
  const [categories, setCategories] = useState((settings?.categories || []).join('\n'));
  const [days, setDays] = useState(settings?.nearExpiryDays || 30);
  if (loading || !settings) return <div className="rounded-2xl bg-white p-10 text-center text-sm text-slate-500">Loading settings…</div>;
  const submit = async (event) => {
    event.preventDefault();
    await onSaved({ emergencyInstructions: instructions, categories: categories.split('\n').map((item) => item.trim()).filter(Boolean), nearExpiryDays: Number(days) });
  };
  return <form onSubmit={submit} className="max-w-3xl space-y-4 rounded-2xl border border-slate-200 bg-white p-6"><label className="grid gap-1 text-sm font-semibold">Emergency response instructions<textarea value={instructions} onChange={(event) => setInstructions(event.target.value)} rows={4} className="rounded-xl border border-slate-200 p-3 font-normal" /></label><label className="grid gap-1 text-sm font-semibold">Incident categories (one per line)<textarea value={categories} onChange={(event) => setCategories(event.target.value)} rows={7} className="rounded-xl border border-slate-200 p-3 font-normal" /></label><label className="grid gap-1 text-sm font-semibold">Near-expiry warning window (days)<input type="number" min="1" max="180" value={days} onChange={(event) => setDays(event.target.value)} className="max-w-40 rounded-xl border border-slate-200 p-3 font-normal" /></label><button className="rounded-xl bg-cyan-800 px-5 py-3 text-sm font-bold text-white"><Save size={16} className="mr-2 inline" />Save settings</button></form>;
}
