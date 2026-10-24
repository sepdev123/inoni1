import { useEffect, useState } from 'react';
import { ArrowLeft, BookOpen, Bus, CalendarDays, Check, CircleDollarSign, Download, Eye, FileText, GraduationCap, Image as ImageIcon, Library, Newspaper, Package, PlayCircle, Plus, Search, UserCheck, Users, Video, X } from 'lucide-react';
import DataTable from '../components/DataTable';
import api from '../lib/api';
import AdmissionsReviewModule from '../components/AdmissionsReviewModule';
import StudentListModule from '../components/StudentListModule';

const config = {
  students: { icon: GraduationCap, title: 'Students', description: 'Manage student profiles, classes and digital IDs.', endpoint: '/students', key: 'students', columns: [{ key: 'admissionNumber', label: 'Admission no.' }, { key: 'fullName', label: 'Full name' }, { key: 'className', label: 'Class' }, { key: 'parentPhone', label: 'Parent phone' }, { key: 'status', label: 'Status' }] },
  admissions: { icon: UserCheck, title: 'Admissions', description: 'Review new applications and respond to families.', endpoint: '/applications', key: 'applications', columns: [{ key: 'applicant_name', label: 'Applicant' }, { key: 'desired_class', label: 'Class' }, { key: 'parent_phone', label: 'Parent phone' }, { key: 'status', label: 'Status' }, { key: 'created_at', label: 'Received' }] },
  academics: { icon: BookOpen, title: 'Curriculum management', description: 'Add Year 1, Year 2, Year 3 and other learning resources.', endpoint: '/curriculum', key: 'curriculum', columns: [{ key: 'yearName', label: 'Year' }, { key: 'title', label: 'Title' }, { key: 'subjectName', label: 'Subject' }, { key: 'createdAt', label: 'Published' }] },
  attendance: { icon: CalendarDays, title: 'Attendance', description: 'Keep a clear daily record of student presence.', key: 'attendance', columns: [{ key: 'date', label: 'Date' }, { key: 'status', label: 'Status' }] },
  finance: { icon: CircleDollarSign, title: 'Finance workspace', description: 'Invoices, payments, balances and financial activity.', endpoint: '/finance/payments', key: 'payments', columns: [{ key: 'studentName', label: 'Student' }, { key: 'amount', label: 'Amount' }, { key: 'reference', label: 'Reference' }, { key: 'paidAt', label: 'Paid at' }] },
  library: { icon: Library, title: 'Library', description: 'Catalogue books and track active student loans.', endpoint: '/library/books', key: 'books', columns: [{ key: 'title', label: 'Book' }, { key: 'author', label: 'Author' }, { key: 'subject', label: 'Subject' }, { key: 'availableQuantity', label: 'Available' }, { key: 'shelf', label: 'Shelf' }] },
  transport: { icon: Bus, title: 'Transport', description: 'Routes, buses, drivers and student assignments.', endpoint: '/transport/routes', key: 'routes', columns: [{ key: 'name', label: 'Route' }, { key: 'busNumber', label: 'Bus' }, { key: 'driverName', label: 'Driver' }, { key: 'driverPhone', label: 'Phone' }, { key: 'capacity', label: 'Capacity' }] },
  inventory: { icon: Package, title: 'Inventory & assets', description: 'Track school stock, equipment and reorder levels.', endpoint: '/inventory', key: 'items', columns: [{ key: 'name', label: 'Item' }, { key: 'category', label: 'Category' }, { key: 'quantity', label: 'Quantity' }, { key: 'reorderLevel', label: 'Reorder level' }, { key: 'location', label: 'Location' }] },
  news: { icon: Newspaper, title: 'News & events', description: 'Publish school news, campus events and important stories.', endpoint: '/news', key: 'news', columns: [{ key: 'title', label: 'Title' }, { key: 'category', label: 'Category' }, { key: 'eventDate', label: 'Event date' }, { key: 'media', label: 'Media', render: (row) => <span className="inline-flex items-center gap-3 text-sm font-semibold text-slate-600">{row.photoUrl && <span className="inline-flex items-center gap-1"><ImageIcon size={15} className="text-cyan-700" />Photo</span>}{row.videoUrl && <span className="inline-flex items-center gap-1"><Video size={15} className="text-cyan-700" />Video</span>}{!row.photoUrl && !row.videoUrl && '—'}</span> }, { key: 'createdAt', label: 'Published' }] },
  notices: { icon: FileText, title: 'School notices', description: 'Keep your school community informed.', endpoint: '/notices', key: 'notices', columns: [{ key: 'title', label: 'Title' }, { key: 'audience', label: 'Audience' }, { key: 'publishedAt', label: 'Published' }] },
  documents: { icon: FileText, title: 'Document management', description: 'Reports, resources, policies and official letters.', endpoint: '/documents', key: 'documents', columns: [{ key: 'title', label: 'Title' }, { key: 'category', label: 'Category' }, { key: 'documentType', label: 'Type' }, { key: 'visibility', label: 'Visibility', render: (row) => <span className={`rounded-full px-3 py-1.5 text-xs font-bold capitalize ${row.visibility === 'public' ? 'bg-cyan-100 text-cyan-900' : 'bg-slate-100 text-slate-700'}`}>{row.visibility}</span> }, { key: 'fileSize', label: 'File size', render: (row) => formatFileSize(row.fileSize) }, { key: 'createdAt', label: 'Created' }, { key: 'download', label: 'File', render: (row) => <a href={row.storageKey} target="_blank" rel="noreferrer" download className="inline-flex items-center gap-2 font-bold text-cyan-800 hover:text-cyan-950"><Download size={16} />Open</a> }] },
};

export default function ModulePage({ page, user, t, onBack }) {
  const item = config[page] || config.students; const Icon = item.icon; const [rows, setRows] = useState([]); const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [showForm, setShowForm] = useState(false); const [saving, setSaving] = useState(false); const [formError, setFormError] = useState('');
  useEffect(() => { let active = true; setLoading(true); setError(''); const load = async () => { let endpoint = item.endpoint; if (page === 'attendance') { const studentId = await resolveStudentId(user); if (!studentId) throw new Error('No student record is available for attendance.'); endpoint = `/attendance?studentId=${studentId}`; } const { data } = await api.get(endpoint); if (active) setRows(data[item.key] || []); }; load().catch((requestError) => active && setError(requestError.response?.data?.error || requestError.message || 'Connect the backend or add records to view this module.')).finally(() => active && setLoading(false)); return () => { active = false; }; }, [item.endpoint, item.key, page, user]);
  const addRecord = async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    setSaving(true);
    setFormError('');
    const formData = new FormData(form);
    const data = Object.fromEntries(formData);
    const file = formData.get('file');
    const photo = formData.get('photo');
    const video = formData.get('video');
    if (page === 'documents' && !file?.size && !data.storageKey?.trim()) {
      setFormError('Choose a file from your device or paste a public file URL.');
      setSaving(false);
      return;
    }
    if (page === 'news' && !photo?.size && !video?.size && !data.photoUrl?.trim() && !data.videoUrl?.trim()) {
      setFormError('Choose a photo or video from your device, or add a media URL.');
      setSaving(false);
      return;
    }
    try {
      const isUpload = Boolean(page === 'documents' ? file?.size : page === 'news' && (photo?.size || video?.size));
      const endpoint = page === 'academics' ? '/curriculum'
        : page === 'notices' ? '/notices'
          : page === 'news' ? (isUpload ? '/news/upload' : '/news')
            : (isUpload ? '/documents/upload' : '/documents');
      const newsPayload = {
        title: data.title,
        category: data.category,
        description: data.description,
        eventDate: data.eventDate,
        photoUrl: data.photoUrl,
        videoUrl: data.videoUrl,
      };
      const payload = isUpload ? formData
        : page === 'academics' || page === 'notices' ? data
          : page === 'documents' ? { ...data, fileSize: Number(data.fileSize || 0) }
            : page === 'news' ? newsPayload : data;
      await api.post(endpoint, payload, isUpload ? { headers: { 'Content-Type': 'multipart/form-data' } } : undefined);
      form.reset();
      setShowForm(false);
      const response = await api.get(item.endpoint);
      setRows(response.data[item.key] || []);
    } catch (requestError) {
      setFormError(requestError.response?.data?.error || 'Unable to save this record.');
    } finally {
      setSaving(false);
    }
  };
  const canAdd = ['admin', 'dos'].includes(user?.role) && ['academics', 'notices', 'documents', 'news'].includes(page);
  if (page === 'students') return <StudentListModule rows={rows} loading={loading} error={error} t={t} onBack={onBack} />;
  if (page === 'admissions') return <AdmissionsReviewModule rows={rows} loading={loading} error={error} t={t} onBack={onBack} />;
  const isNewsOrDocuments = page === 'news' || page === 'documents';
  return <div className={`${page === 'news' ? 'news-admin-page' : ''} ${page === 'documents' ? 'document-admin-page' : ''} space-y-6`}>
    <button onClick={onBack} className="inline-flex min-h-11 items-center gap-2 text-sm font-bold text-cyan-800 transition hover:text-cyan-950"><ArrowLeft size={17} />{t.overview}</button>
    <section className={isNewsOrDocuments ? 'publication-admin-hero relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#17333d] via-[#175365] to-[#168594] p-6 text-white shadow-xl sm:p-8' : 'flex flex-col justify-between gap-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:flex-row sm:items-center'}>
      {isNewsOrDocuments && <div className="pointer-events-none absolute -right-12 -top-16 h-60 w-60 rounded-full border-[36px] border-white/5" />}
      <div className={`flex items-center gap-4 ${isNewsOrDocuments ? 'relative' : ''}`}><div className={`grid h-16 w-16 shrink-0 place-items-center rounded-2xl ${isNewsOrDocuments ? 'border border-white/15 bg-white/10 text-teal-100' : 'bg-cyan-50 text-cyan-700'}`}><Icon size={28} /></div><div>{isNewsOrDocuments && <p className="text-xs font-bold uppercase tracking-[0.2em] text-teal-200">{page === 'news' ? 'School community' : 'Resources & publications'}</p>}<h1 className={`font-display text-3xl font-bold ${isNewsOrDocuments ? 'mt-2 text-white sm:text-4xl' : 'text-slate-800'}`}>{item.title}</h1><p className={`mt-2 text-sm ${isNewsOrDocuments ? 'max-w-2xl leading-6 text-slate-200' : 'text-slate-500'}`}>{item.description}</p></div></div>
      {canAdd && <button onClick={() => { setFormError(''); setShowForm(true); }} className={`relative flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-bold transition ${isNewsOrDocuments ? 'bg-white text-[#155466] shadow-sm hover:bg-teal-50' : 'bg-[#1d7b91] text-white hover:bg-[#155f70]'}`}><Plus size={17} /> {page === 'academics' ? 'Add curriculum' : page === 'notices' ? 'Publish notice' : page === 'news' ? 'Publish news' : 'Add document'}</button>}
    </section>
    {showForm && <PublicationForm page={page} saving={saving} error={formError} onClose={() => setShowForm(false)} onSubmit={addRecord} />}
    {error && <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">{error}</div>}
    {loading ? <div className="rounded-2xl border border-cyan-100 bg-white p-14 text-center text-sm text-slate-500">{t.loading}</div> : <DataTable largeText={page === 'news' || page === 'documents'} columns={item.columns} rows={rows} emptyLabel={t.noData} />}
  </div>;
}

function AdmissionsModule({ rows, loading, error, t, onBack }) {
  const [localRows, setLocalRows] = useState(rows); const [filter, setFilter] = useState('all'); const [search, setSearch] = useState(''); const [selected, setSelected] = useState(null); const [comment, setComment] = useState(''); const [processing, setProcessing] = useState(false); const [actionError, setActionError] = useState('');
  useEffect(() => setLocalRows(rows), [rows]);
  const visible = localRows.filter((application) => (filter === 'all' || application.status === filter) && (!search.trim() || [application.applicant_name, application.parent_email, application.parent_phone, application.desired_class].some((value) => String(value || '').toLowerCase().includes(search.toLowerCase()))));
  const review = async (status) => { if (!selected) return; setProcessing(true); setActionError(''); try { await api.patch(`/applications/${selected.id}/status`, { status, comment }); setLocalRows((current) => current.map((application) => application.id === selected.id ? { ...application, status, reviewer_comment: comment } : application)); setSelected(null); setComment(''); } catch (requestError) { setActionError(requestError.response?.data?.error || 'Unable to update this application.'); } finally { setProcessing(false); } };
  const badge = { pending: 'bg-amber-100 text-amber-700', approved: 'bg-emerald-100 text-emerald-700', rejected: 'bg-rose-100 text-rose-700' };
  return <div className="space-y-6"><button onClick={onBack} className="flex items-center gap-2 text-xs font-bold text-cyan-700 hover:text-cyan-900"><ArrowLeft size={16} />{t.overview}</button><section className="rounded-3xl bg-[#17333d] p-6 text-white shadow-xl sm:p-8"><div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-center"><div><p className="text-[10px] font-bold uppercase tracking-[0.18em] text-teal-200">Admissions</p><h1 className="mt-2 font-display text-2xl font-bold">Review applications</h1><p className="mt-2 text-sm text-slate-300">Admin and DOS can review, approve, or reject new student applications.</p></div><div className="flex gap-3 text-xs"><span className="rounded-xl bg-white/10 px-4 py-3">All <b>{rows.length}</b></span><span className="rounded-xl bg-white/10 px-4 py-3">Pending <b className="text-amber-300">{rows.filter((item) => item.status === 'pending').length}</b></span></div></div></section><section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row"><label className="relative flex-1"><Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={17} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search applicant, phone or class" className="w-full rounded-xl border border-slate-200 py-3 pl-10 pr-3 text-xs outline-none focus:border-cyan-600" /></label><div className="flex gap-2">{['all', 'pending', 'approved', 'rejected'].map((value) => <button key={value} onClick={() => setFilter(value)} className={`rounded-xl px-3 py-2 text-xs font-bold capitalize ${filter === value ? 'bg-cyan-700 text-white' : 'bg-slate-100 text-slate-600'}`}>{value}</button>)}</div></section>{error && <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">{error}</div>}{loading ? <div className="rounded-2xl border border-slate-200 bg-white p-14 text-center text-xs text-slate-400">{t.loading}</div> : <DataTable columns={[{ key: 'applicant_name', label: 'Applicant' }, { key: 'desired_class', label: 'Class' }, { key: 'parent_phone', label: 'Parent phone' }, { key: 'status', label: 'Status', render: (row) => <span className={`rounded-full px-3 py-1 text-[10px] font-bold capitalize ${badge[row.status] || badge.pending}`}>{row.status}</span> }, { key: 'action', label: 'Action', render: (row) => <button onClick={() => { setSelected(row); setComment(row.reviewer_comment || ''); setActionError(''); }} className="flex items-center gap-1 font-bold text-cyan-700 hover:text-cyan-900"><Eye size={15} /> Review</button> }]} rows={visible} emptyLabel={t.noData} />}{selected && <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/50 p-4"><div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white shadow-2xl"><div className="flex items-start justify-between border-b border-slate-100 p-6"><div><h2 className="font-display text-xl font-bold text-slate-800">{selected.applicant_name}</h2><p className="mt-1 text-xs text-slate-500">Application for {selected.desired_class}</p></div><button onClick={() => setSelected(null)} aria-label="Close review" className="text-slate-400 hover:text-slate-700"><X size={19} /></button></div><div className="grid gap-3 p-6 text-sm text-slate-600 sm:grid-cols-2"><Detail label="Parent phone" value={selected.parent_phone} /><Detail label="Gender" value={selected.gender} /><Detail label="Birthday" value={selected.birthday} /><Detail label="Academic year" value={selected.academic_year} /><Detail label="Province" value={selected.province} /><Detail label="Previous school" value={selected.previous_school} /></div><div className="px-6 pb-6"><label className="block text-xs font-bold text-slate-600">Review comment<textarea value={comment} onChange={(event) => setComment(event.target.value)} rows="4" placeholder="Write a note for this application" className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-3 text-xs outline-none focus:border-cyan-600" /></label>{actionError && <p className="mt-3 text-xs text-rose-600">{actionError}</p>}<div className="mt-5 flex gap-3">{selected.status === 'pending' && <><button disabled={processing} onClick={() => review('rejected')} className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-3 text-xs font-bold text-white disabled:opacity-50"><X size={16} /> Reject</button><button disabled={processing} onClick={() => review('approved')} className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-xs font-bold text-white disabled:opacity-50"><Check size={16} /> Approve</button></>}</div></div></div></div>}</div>;
}

function Detail({ label, value }) { return <div><span className="block text-[10px] font-bold uppercase tracking-wide text-slate-400">{label}</span><span className="mt-1 block">{value || '-'}</span></div>; }

function formatFileSize(value) {
  const bytes = Number(value || 0);
  if (!bytes) return '—';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

async function resolveStudentId(user) {
  if (user?.role === 'student') { const { data } = await api.get('/student/profile'); return data.profile?.id; }
  if (user?.role === 'parent') { const { data } = await api.get('/parent/summary'); return data.children?.[0]?.id; }
  const { data } = await api.get('/students'); return data.students?.[0]?.id;
}

function PublicationForm({ page, saving, error, onClose, onSubmit }) {
  const notice = page === 'notices';
  const curriculum = page === 'academics';
  const news = page === 'news';
  const [photoName, setPhotoName] = useState('');
  const [videoName, setVideoName] = useState('');
  const [documentFileName, setDocumentFileName] = useState('');
  return <form onSubmit={onSubmit} className={`${news ? 'news-publication-form' : ''} rounded-2xl border border-cyan-100 bg-cyan-50/40 p-5 shadow-sm sm:p-6`}>
    <div className="flex items-start justify-between gap-4">
      <div>
        <h2 className="font-display text-xl font-bold text-[#17333d]">{curriculum ? 'Add curriculum resource' : notice ? 'Publish school notice' : news ? 'Publish news or event' : 'Add public document'}</h2>
        <p className="mt-1 text-sm text-slate-600">{curriculum ? 'Add a year, subject, description and optional resource link.' : notice ? 'Share an announcement with families and the school community.' : news ? 'Add the story details and select a photo or video from your device.' : 'Choose a file from your computer or paste a public file URL.'}</p>
      </div>
      <button type="button" onClick={onClose} className="rounded-lg px-3 py-2 text-sm font-bold text-slate-500 transition hover:bg-white">Cancel</button>
    </div>
    <div className="mt-5 grid gap-4 sm:grid-cols-2">
      {curriculum ? <>
        <input name="yearName" required maxLength="80" placeholder="Year e.g. Year 1" className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm" />
        <input name="title" required maxLength="180" placeholder="Curriculum title" className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm" />
        <input name="subjectName" placeholder="Subject" className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm" />
        <input name="fileUrl" placeholder="Resource link (optional)" className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm" />
        <textarea name="description" required maxLength="10000" placeholder="Describe this curriculum resource..." className="min-h-32 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm sm:col-span-2" />
      </> : notice ? <>
        <input name="title" required maxLength="220" placeholder="Title" className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm" />
        <input name="category" required defaultValue="announcement" placeholder="Category" className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm" />
        <select name="audience" defaultValue="all" className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm"><option value="all">Everyone</option><option value="parents">Parents</option><option value="teachers">Teachers</option><option value="students">Students</option></select>
        <textarea name="body" required maxLength="5000" placeholder="Write the announcement..." className="min-h-28 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm sm:col-span-2" />
      </> : news ? <>
        <input name="title" required maxLength="220" placeholder="Title" className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm" />
        <input name="category" required defaultValue="news" placeholder="Category" className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm" />
        <input name="eventDate" type="date" className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm" />
        <div className="grid gap-4 sm:col-span-2 sm:grid-cols-2">
          <div className="news-media-picker">
            <label className="block"><span className="flex items-center gap-2 text-sm font-bold text-[#17333d]"><ImageIcon size={18} className="text-cyan-800" />Photo from your device</span>
              <input name="photo" type="file" accept="image/*" onChange={(event) => setPhotoName(event.target.files?.[0]?.name || '')} className="mt-3 block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-cyan-100 file:px-4 file:py-2.5 file:text-sm file:font-bold file:text-cyan-900 hover:file:bg-cyan-200" />
            </label>
            <span className="mt-2 block truncate text-xs text-slate-500">{photoName || 'Choose an image (maximum 10 MB)'}</span>
            <label className="mt-3 block text-xs font-semibold text-slate-600">Photo URL (optional)
              <input name="photoUrl" type="url" placeholder="Paste a public photo URL" className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm" />
            </label>
          </div>
          <div className="news-media-picker">
            <label className="block"><span className="flex items-center gap-2 text-sm font-bold text-[#17333d]"><PlayCircle size={18} className="text-cyan-800" />Video from your device</span>
              <input name="video" type="file" accept="video/*" onChange={(event) => setVideoName(event.target.files?.[0]?.name || '')} className="mt-3 block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-cyan-100 file:px-4 file:py-2.5 file:text-sm file:font-bold file:text-cyan-900 hover:file:bg-cyan-200" />
            </label>
            <span className="mt-2 block truncate text-xs text-slate-500">{videoName || 'Choose a video file (maximum 10 MB)'}</span>
            <label className="mt-3 block text-xs font-semibold text-slate-600">Video URL (optional)
              <input name="videoUrl" type="url" placeholder="Paste a public video URL" className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm" />
            </label>
          </div>
        </div>
        <textarea name="description" required maxLength="10000" placeholder="Describe the news or event..." className="min-h-32 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm sm:col-span-2" />
      </> : <>
        <input name="title" required maxLength="180" placeholder="Document title" className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm" />
        <input name="category" required defaultValue="general" placeholder="Category" className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm" />
        <select name="documentType" defaultValue="other" className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm">
          <option value="other">Document type</option><option value="report">Report</option><option value="policy">Policy</option><option value="letter">Letter</option><option value="certificate">Certificate</option><option value="contract">Contract</option>
        </select>
        <select name="visibility" defaultValue="public" className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm">
          <option value="public">Publish on client Publications</option><option value="parent">Parents</option><option value="student">Students</option><option value="staff">Staff</option><option value="admin">Administrators only</option><option value="dos">DOS only</option>
        </select>
        <div className="document-file-picker sm:col-span-2">
          <label className="block text-sm font-bold text-[#17333d]"><span className="flex items-center gap-2"><FileText size={18} className="text-cyan-800" />Choose a document from your device</span>
            <input name="file" type="file" onChange={(event) => setDocumentFileName(event.target.files?.[0]?.name || '')} className="mt-3 block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-cyan-100 file:px-4 file:py-2.5 file:text-sm file:font-bold file:text-cyan-900 hover:file:bg-cyan-200" />
          </label>
          <span className="mt-2 block truncate text-xs text-slate-500">{documentFileName || 'Select a PDF, Word document, or other file (maximum 10 MB).'}</span>
          <label className="mt-4 block text-xs font-semibold text-slate-600">Or use an existing public file URL
            <input name="storageKey" type="url" placeholder="https://..." className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm" />
          </label>
        </div>
      </>}
    </div>
    {error && <p role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>}
    <button disabled={saving} className="mt-5 rounded-xl bg-[#1d7b91] px-5 py-3 text-sm font-bold text-white transition hover:bg-[#155f70] disabled:opacity-50">{saving ? 'Saving...' : curriculum ? 'Save curriculum' : notice ? 'Publish now' : news ? 'Publish news' : 'Save document'}</button>
  </form>;
}
