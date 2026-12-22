import { useEffect, useMemo, useState } from 'react';
import { Bell, Check, Eye, FileText, Megaphone, RefreshCw, Search, Users, X } from 'lucide-react';
import api from '../lib/api';
import roleDisplayName from '../lib/roleDisplayName';

const initialForm = {
  title: '',
  messageType: 'announcement',
  audienceRole: 'parent',
  audienceScope: 'all',
  className: '',
  selectedUserId: '',
  startsAt: '',
  endsAt: '',
  body: '',
};

export default function SchoolCommunicationsPageFixed({ user, onBack }) {
  const manager = ['school_admin', 'school_director', 'dos', 'doc'].includes(user?.role);
  const canClose = ['school_admin', 'school_director', 'dos'].includes(user?.role);
  const [form, setForm] = useState(initialForm);
  const [file, setFile] = useState(null);
  const [classes, setClasses] = useState([]);
  const [allUsers, setAllUsers] = useState([]);
  const [messages, setMessages] = useState([]);
  const [selected, setSelected] = useState(null);
  const [recipients, setRecipients] = useState([]);
  const [notes, setNotes] = useState('');
  const [noteFile, setNoteFile] = useState(null);
  const [recipientQuery, setRecipientQuery] = useState('');
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);

  const roleOptions = ['parent', 'teacher', 'doc', 'librarian', 'student', 'accountant', 'all'].filter(
    (role) => user?.role !== 'doc' || ['parent', 'teacher', 'student'].includes(role),
  );

  const classOptions = useMemo(
    () => [...new Map(classes.map((item) => [item.name, item])).values()].sort((a, b) => a.name.localeCompare(b.name)),
    [classes],
  );

  const audienceUsers = useMemo(() => {
    const role = form.audienceRole;
    return allUsers.filter((person) => {
      if (role === 'all') {
        return ['parent', 'teacher', 'student', 'doc', 'librarian', 'accountant'].includes(person.role);
      }
      return person.role === role;
    });
  }, [allUsers, form.audienceRole]);

  useEffect(() => {
    if (form.audienceScope === 'selected' && !form.selectedUserId && audienceUsers[0]) {
      setForm((current) => ({ ...current, selectedUserId: String(audienceUsers[0].id) }));
    }
  }, [form.audienceScope, form.selectedUserId, audienceUsers]);

  const load = async () => {
    try {
      const { data } = await api.get('/school-messages');
      setMessages(data.messages || []);
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to load school communications.');
    }
  };

  const loadClasses = async () => {
    try {
      const { data } = await api.get('/classes');
      setClasses(data.classes || []);
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to load classes.');
    }
  };

  const loadUsers = async () => {
    try {
      const { data } = await api.get('/users');
      setAllUsers(data.users || []);
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to load users.');
    }
  };

  useEffect(() => {
    load();
    loadClasses();
    if (manager) loadUsers();
  }, []);

  const visible = useMemo(
    () => messages.filter((item) => `${item.title} ${item.body} ${item.messageType}`.toLowerCase().includes(query.toLowerCase())),
    [messages, query],
  );

  const visibleRecipients = useMemo(
    () => recipients.filter((item) => `${item.fullName} ${item.email} ${roleDisplayName(item.role)}`.toLowerCase().includes(recipientQuery.toLowerCase())),
    [recipients, recipientQuery],
  );

  const update = (field) => (event) => {
    setForm((current) => ({ ...current, [field]: event.target.value }));
  };

  const submit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');

    try {
      const data = new FormData();
      Object.entries(form).forEach(([key, value]) => {
        if (value === null || value === undefined || value === '') return;
        if (key === 'className' && form.audienceScope !== 'class') return;
        if (key === 'selectedUserId' && form.audienceScope !== 'selected') return;
        data.append(key, value);
      });

      if (file) data.append('file', file);

      const response = await api.post('/school-messages', data, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });

      setNotice(response.data.message);
      setForm(initialForm);
      setFile(null);
      await load();
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to publish communication.');
    } finally {
      setSaving(false);
    }
  };

  const view = async (item) => {
    try {
      await api.patch(`/school-messages/${item.id}/view`);
      setMessages((current) =>
        current.map((row) => (row.id === item.id ? { ...row, viewedAt: new Date().toISOString() } : row)),
      );
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to mark message as viewed.');
    }
  };

  const present = async (item) => {
    try {
      await api.patch(`/school-messages/${item.id}/present`);
      setNotice('Meeting attendance recorded.');
      setMessages((current) =>
        current.map((row) =>
          row.id === item.id
            ? { ...row, presentAt: new Date().toISOString(), viewedAt: row.viewedAt || new Date().toISOString() }
            : row,
        ),
      );

      if (selected && selected.id === item.id) {
        setRecipients((current) =>
          current.map((recipient) =>
            recipient.userId === user?.id
              ? { ...recipient, presentAt: new Date().toISOString(), viewedAt: recipient.viewedAt || new Date().toISOString() }
              : recipient,
          ),
        );
      }
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to record attendance.');
    }
  };

  const openDetail = async (item) => {
    setSelected(item);
    setNotes('');
    setNoteFile(null);
    setRecipientQuery('');

    if (!manager) return;

    try {
      const { data } = await api.get(`/school-messages/${item.id}/recipients`);
      setRecipients(data.recipients || []);
      setNotes(data.message?.notesHtml || '');
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to load recipient details.');
    }
  };

  const markRecipientPresent = async (recipient) => {
    try {
      await api.patch(`/school-messages/${selected.id}/recipients/${recipient.userId}/present`);
      setRecipients((current) =>
        current.map((item) =>
          item.userId === recipient.userId
            ? { ...item, presentAt: new Date().toISOString(), viewedAt: item.viewedAt || new Date().toISOString() }
            : item,
        ),
      );
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to mark presence.');
    }
  };

  const saveNotes = async () => {
    if (!selected) return;

    try {
      const data = new FormData();
      data.append('notesHtml', notes || '');
      if (noteFile) data.append('file', noteFile);

      const response = await api.patch(`/school-messages/${selected.id}/notes`, data, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });

      setNotice(response.data.message);
      setNoteFile(null);
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to save meeting notes.');
    }
  };

  const closeMeeting = async (item) => {
    if (!window.confirm('Close this meeting and notify invited people who did not attend?')) return;

    try {
      await api.patch(`/school-messages/${item.id}/end`);
      setNotice('Meeting closed.');
      await load();
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to close meeting.');
    }
  };

  const resend = async (item) => {
    if (!window.confirm('Resend this communication to everyone who has not viewed it?')) return;

    try {
      const { data } = await api.post(`/school-messages/${item.id}/resend-unviewed`);
      setNotice(data.message);
      await load();
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to resend communication.');
    }
  };

  return (
    <div className="school-communications-page mx-auto max-w-7xl space-y-6 px-4 pb-8 sm:px-6 lg:px-8">
      <button onClick={onBack} className="inline-flex min-h-11 items-center gap-2 text-sm font-bold text-cyan-800 transition hover:text-cyan-950">
        <span aria-hidden="true">←</span> Back to overview
      </button>

      <header className="communications-hero inoni-page-heading relative overflow-hidden rounded-3xl p-6 text-white shadow-xl sm:p-8">
        <div className="pointer-events-none absolute -right-12 -top-16 h-60 w-60 rounded-full border-[36px] border-white/5" />
        <div className="relative flex items-start gap-4">
          <div className="inoni-page-heading-icon grid h-16 w-16 shrink-0 place-items-center rounded-2xl">
            <Megaphone size={29} />
          </div>
          <div>
        <p className="inoni-page-heading-eyebrow">School communications</p>
        <h1 className="inoni-page-heading-title font-display">Announcements and meetings</h1>
        <p className="inoni-page-heading-description max-w-2xl">
          Publish targeted updates, track views, and confirm meeting attendance.
        </p>
          </div>
        </div>
      </header>

      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}
      {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}

      {manager && (
        <Composer
          form={form}
          setForm={setForm}
          update={update}
          file={file}
          setFile={setFile}
          submit={submit}
          saving={saving}
          roleOptions={roleOptions}
          classOptions={classOptions}
          audienceUsers={audienceUsers}
        />
      )}

      <section className="communications-list rounded-2xl border border-cyan-100 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-cyan-800">Updates &amp; calendar</p>
          <h2 className="mt-1 font-display text-xl font-bold text-[#17333d]">
            {manager ? 'Published communications' : 'My school communications'}
          </h2>
          </div>
          <label className="flex min-h-12 w-full items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 transition focus-within:border-cyan-600 focus-within:bg-white sm:max-w-sm">
            <Search size={18} className="shrink-0 text-cyan-800" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search announcements or meetings"
              className="w-full bg-transparent text-sm outline-none"
            />
          </label>
        </div>

        <div className="mt-6 grid gap-5 lg:grid-cols-2">
          {visible.map((item) => (
            <MessageCard
              key={item.id}
              item={item}
              manager={manager}
              canClose={canClose}
              onOpen={openDetail}
              onView={view}
              onPresent={present}
              onClose={closeMeeting}
              onResend={resend}
            />
          ))}
          {!visible.length && <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-5 py-10 text-center text-sm text-slate-500 lg:col-span-2">No communications found.</div>}
        </div>
      </section>

      {selected && (
        <DetailPanel
          item={selected}
          manager={manager}
          recipients={visibleRecipients}
          notes={notes}
          setNotes={setNotes}
          recipientQuery={recipientQuery}
          setRecipientQuery={setRecipientQuery}
          onClose={() => setSelected(null)}
          onPresent={present}
          onSaveNotes={saveNotes}
          onCloseMeeting={closeMeeting}
          noteFile={noteFile}
          setNoteFile={setNoteFile}
          onMarkRecipientPresent={markRecipientPresent}
        />
      )}
    </div>
  );
}

function Composer({ form, setForm, update, file, setFile, submit, saving, roleOptions, classOptions, audienceUsers }) {
  return (
    <form onSubmit={submit} className="communications-composer rounded-2xl border border-cyan-100 bg-white p-5 shadow-sm sm:p-6">
      <div className="mb-5 flex items-start gap-3 border-b border-cyan-100 pb-5">
        <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-cyan-50 text-cyan-800"><Megaphone size={21} /></span>
        <div><p className="text-xs font-bold uppercase tracking-[0.14em] text-cyan-800">Create communication</p><h2 className="mt-1 font-display text-xl font-bold text-[#17333d]">Share an update or schedule a meeting</h2><p className="mt-1 text-sm text-slate-600">Choose who should receive this message and add the details below.</p></div>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Title">
          <input
            required
            value={form.title}
            onChange={update('title')}
            placeholder="Enter a clear title"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700 outline-none transition focus:border-cyan-500 focus:bg-white"
          />
        </Field>

        <Field label="Type">
          <select
            value={form.messageType}
            onChange={update('messageType')}
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-700 outline-none transition focus:border-cyan-500 focus:bg-white"
          >
            <option value="announcement">Announcement</option>
            <option value="meeting">Meeting</option>
          </select>
        </Field>

        <Field label="Audience role">
          <select
            value={form.audienceRole}
            onChange={(event) => {
              const nextRole = event.target.value;
              setForm((current) => ({
                ...current,
                audienceRole: nextRole,
                audienceScope: 'all',
                className: '',
                selectedUserId: '',
              }));
            }}
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-700 outline-none transition focus:border-cyan-500 focus:bg-white"
          >
            {roleOptions.map((role) => (
              <option key={role} value={role}>
                {role === 'all' ? 'All people' : role}
              </option>
            ))}
          </select>
        </Field>

        <Field label="Audience scope">
          <select
            value={form.audienceScope}
            onChange={(event) => {
              const nextScope = event.target.value;
              setForm((current) => ({
                ...current,
                audienceScope: nextScope,
                className: '',
                selectedUserId: '',
              }));
            }}
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-700 outline-none transition focus:border-cyan-500 focus:bg-white"
          >
            <option value="all">All selected people</option>
            <option value="class">Class</option>
            <option value="selected">Selected by name</option>
          </select>
        </Field>

        {form.audienceScope === 'class' && (
          <Field label="Class name">
            <select
              required
              value={form.className}
              onChange={update('className')}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-700 outline-none transition focus:border-cyan-500 focus:bg-white"
            >
              <option value="">Select class</option>
              {classOptions.map((item) => (
                <option key={item.name} value={item.name}>
                  {item.name}
                </option>
              ))}
            </select>
          </Field>
        )}

        {form.audienceScope === 'selected' && (
          <Field label="Select recipient">
            <select
              required
              value={form.selectedUserId}
              onChange={update('selectedUserId')}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-700 outline-none transition focus:border-cyan-500 focus:bg-white"
            >
              <option value="">Select a person</option>
              {audienceUsers.map((person) => (
                <option key={person.id} value={String(person.id)}>
                  {person.fullName || `${person.firstName || ''} ${person.lastName || ''}`.trim()}
                </option>
              ))}
            </select>
          </Field>
        )}

        {form.messageType === 'meeting' && (
          <Field label="Meeting start">
            <input
              type="datetime-local"
              value={form.startsAt}
              onChange={update('startsAt')}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-700 outline-none transition focus:border-cyan-500 focus:bg-white"
            />
          </Field>
        )}

        {form.messageType === 'meeting' && (
          <Field label="Meeting end">
            <input
              type="datetime-local"
              value={form.endsAt}
              onChange={update('endsAt')}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-700 outline-none transition focus:border-cyan-500 focus:bg-white"
            />
          </Field>
        )}

        <Field label="Attach a file (optional)">
          <input
            type="file"
            onChange={(event) => setFile(event.target.files?.[0] || null)}
            className="block w-full rounded-xl border border-dashed border-cyan-300 bg-cyan-50/50 p-3 text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-cyan-100 file:px-4 file:py-2 file:text-sm file:font-bold file:text-cyan-900"
          />
          {file && <small className="mt-2 block truncate text-sm font-medium text-slate-600">{file.name}</small>}
        </Field>
      </div>

      <label className="mt-4 block">
        <span className="mb-2 block text-sm font-bold text-slate-700">Message details</span>
        <textarea
          required
          rows="5"
          value={form.body}
          onChange={update('body')}
          placeholder="Write the announcement or meeting details..."
          className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm leading-6 text-slate-700 outline-none transition focus:border-cyan-500 focus:bg-white"
        />
      </label>

      <button
        type="submit"
        disabled={saving}
        className="mt-5 inline-flex min-h-12 items-center gap-2 rounded-xl bg-[#147c8f] px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-[#106c7d] disabled:opacity-60"
      >
        {form.messageType === 'meeting' ? <Users size={15} /> : <Megaphone size={15} />}
        {saving ? 'Publishing...' : 'Add notification'}
      </button>
    </form>
  );
}

function MessageCard({ item, manager, canClose, onOpen, onView, onPresent, onClose, onResend }) {
  const isMeeting = item.messageType === 'meeting';

  return (
    <article className={`communications-card overflow-hidden rounded-2xl border border-cyan-100 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md ${isMeeting ? 'communications-meeting' : ''}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className={`grid h-12 w-12 place-items-center rounded-xl ${isMeeting ? 'bg-amber-50 text-amber-700' : 'bg-cyan-50 text-cyan-800'}`}>
            {isMeeting ? <Users size={17} /> : <Bell size={17} />}
          </span>
          <div>
            <p className="text-base font-bold text-[#17333d]">{item.title}</p>
            <p className="mt-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
              {item.messageType} · {item.audienceRole} · {item.audienceScope}
            </p>
          </div>
        </div>

        {item.fileUrl && (
          <a href={item.fileUrl} target="_blank" rel="noreferrer" className="text-cyan-700">
            <FileText size={17} />
          </a>
        )}
      </div>

      <p className="mt-4 whitespace-pre-wrap text-sm leading-7 text-slate-600">{item.body}</p>

      {manager ? (
        <>
          <div className="mt-4 grid grid-cols-3 gap-2 text-center text-xs">
            <Stat icon={<Users size={14} />} label="Invited" value={item.recipientCount || 0} />
            <Stat icon={<Eye size={14} />} label="Viewed" value={item.viewedCount || 0} />
            <Stat icon={<Check size={14} />} label="Present" value={item.presentCount || 0} />
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            <button
              onClick={() => onOpen(item)}
              className="inline-flex items-center gap-1 rounded-lg bg-cyan-700 px-3 py-2 text-[11px] font-bold text-white"
            >
              <Eye size={13} />
              View more
            </button>
            <button
              onClick={() => onResend(item)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 text-[11px] font-bold text-slate-700"
            >
              <RefreshCw size={13} />
              Resend unviewed
            </button>
            {isMeeting && canClose && !item.endedAt && (
              <button
                onClick={() => onClose(item)}
                className="rounded-lg bg-slate-800 px-3 py-2 text-[11px] font-bold text-white"
              >
                Close meeting
              </button>
            )}
          </div>
        </>
      ) : (
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            onClick={() => {
              onView(item);
              onOpen(item);
            }}
            className="inline-flex items-center gap-1 rounded-lg bg-cyan-700 px-3 py-2 text-[11px] font-bold text-white"
          >
            <Eye size={13} />
            View
          </button>
          {isMeeting && !item.presentAt && (
            <button
              onClick={() => onPresent(item)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 text-[11px] font-bold text-slate-700"
            >
              <Check size={13} />
              Mark present
            </button>
          )}
        </div>
      )}
    </article>
  );
}

function DetailPanel({
  item,
  manager,
  recipients,
  notes,
  setNotes,
  recipientQuery,
  setRecipientQuery,
  onClose,
  onPresent,
  onSaveNotes,
  onCloseMeeting,
  noteFile,
  setNoteFile,
  onMarkRecipientPresent,
}) {
  const isMeeting = item.messageType === 'meeting';

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/50 p-5">
      <section className="communications-detail mx-auto mt-8 max-w-4xl rounded-3xl border border-cyan-100 bg-white p-6 shadow-2xl sm:p-8">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wide text-cyan-700">{item.messageType} detail</p>
            <h2 className="mt-1 font-display text-2xl font-bold">{item.title}</h2>
          </div>
          <button onClick={onClose} className="text-slate-500" aria-label="Close detail">
            <X size={18} />
          </button>
        </div>

        <p className="mt-4 whitespace-pre-wrap text-sm leading-6 text-slate-600">{item.body}</p>

        {manager && (
          <>
            <div className="mt-6 grid gap-3 sm:grid-cols-3">
              <Stat label="Invited" value={recipients.length} icon={<Users size={14} />} />
              <Stat label="Viewed" value={recipients.filter((row) => row.viewedAt).length} icon={<Eye size={14} />} />
              <Stat label="Present" value={recipients.filter((row) => row.presentAt).length} icon={<Check size={14} />} />
            </div>

            <div className="mt-6 flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2">
              <Search size={15} className="text-slate-400" />
              <input
                value={recipientQuery}
                onChange={(event) => setRecipientQuery(event.target.value)}
                placeholder="Search invited people"
                className="w-full text-xs outline-none"
              />
            </div>

            <div className="mt-3 max-h-64 overflow-y-auto rounded-xl border border-slate-200">
              {recipients.map((recipient) => (
                <div key={recipient.userId} className="flex items-center justify-between border-b border-slate-100 px-3 py-3 text-xs">
                  <span>
                    <b>{recipient.fullName}</b>
                    <small className="ml-2 text-slate-400">
                      {roleDisplayName(recipient.role)} · {recipient.viewedAt ? 'viewed' : 'not viewed'}
                    </small>
                  </span>
                  {isMeeting && (
                    <button
                      onClick={() => onMarkRecipientPresent(recipient)}
                      disabled={Boolean(recipient.presentAt)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 font-bold disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Check size={13} />
                      {recipient.presentAt ? 'Present' : 'Tick present'}
                    </button>
                  )}
                </div>
              ))}
              {!recipients.length && <p className="p-4 text-xs text-slate-500">No invited people found.</p>}
            </div>
          </>
        )}

        {isMeeting && (
          <div className="mt-6 rounded-2xl border border-slate-200 bg-slate-50 p-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-bold text-slate-800">Meeting follow-up</h3>
              {!manager && !item.presentAt && (
                <button
                  onClick={() => onPresent(item)}
                  className="inline-flex items-center gap-1 rounded-lg bg-cyan-700 px-3 py-2 text-[11px] font-bold text-white"
                >
                  <Check size={13} />
                  Mark present
                </button>
              )}
            </div>

            {manager && (
              <>
                <label className="mt-4 block">
                  <span className="mb-2 block text-xs font-semibold text-slate-600">Notes</span>
                  <textarea
                    rows="5"
                    value={notes}
                    onChange={(event) => setNotes(event.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-700 outline-none transition focus:border-cyan-500"
                  />
                </label>

                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <input
                    type="file"
                    onChange={(event) => setNoteFile(event.target.files?.[0] || null)}
                    className="block text-xs text-slate-600"
                  />
                  {noteFile && <small className="text-slate-500">{noteFile.name}</small>}
                </div>

                <div className="mt-4 flex flex-wrap gap-2">
                  <button
                    onClick={onSaveNotes}
                    className="rounded-lg bg-cyan-700 px-3 py-2 text-[11px] font-bold text-white"
                  >
                    Save notes
                  </button>
                  {!item.endedAt && (
                    <button
                      onClick={() => onCloseMeeting(item)}
                      className="rounded-lg bg-slate-800 px-3 py-2 text-[11px] font-bold text-white"
                    >
                      Close meeting
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

function Field({ label, children }) {
  return (
    <label className="block">
      <span className="mb-2 block text-xs font-semibold text-slate-600">{label}</span>
      {children}
    </label>
  );
}

function Stat({ icon, label, value }) {
  return (
    <div className="rounded-xl bg-slate-50 p-2 text-center">
      <div className="flex justify-center gap-1 text-cyan-700">
        {icon}
        <span>{label}</span>
      </div>
      <strong className="mt-1 block text-lg text-slate-800">{value}</strong>
    </div>
  );
}
