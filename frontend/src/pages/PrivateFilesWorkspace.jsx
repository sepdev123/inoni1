import { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, BookOpen, Check, ChevronLeft, ChevronRight, Clipboard, Download, Eye, FilePlus2, FileText, FolderOpen, HardDrive, LayoutDashboard, Link2, LoaderCircle, LockKeyhole, Plus, Printer, Save, Search, Share2, ShieldCheck, Tag, Trash2, Upload, Wallet, X } from 'lucide-react';
import RichTextEditor from '../components/RichTextEditor';
import api, { API_ORIGIN } from '../lib/api';

const navigation = [
  ['dashboard', 'Dashboard', LayoutDashboard],
  ['documents', 'My documents', FolderOpen],
  ['write', 'Write a note', FilePlus2],
  ['shared', 'Shared links', Link2],
  ['admin', 'Usage & income', Activity],
];
const buttonClass = 'inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-50';
const formatBytes = (value) => {
  const bytes = Number(value || 0);
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};
const safeDocumentName = (value) => String(value || 'note')
  .replace(/[<>:"/\\|?*]/g, '-')
  .split('')
  .filter((character) => character.charCodeAt(0) >= 32)
  .join('')
  .slice(0, 100);
const extensionOf = (item) => item.fileKind === 'note' ? 'note' : String(item.originalFilename || '').split('.').pop()?.toLowerCase() || '';
const categoryOf = (item) => {
  const extension = extensionOf(item);
  if (extension === 'note') return 'Notes';
  if (extension === 'pdf') return 'PDF';
  if (['doc', 'docx', 'rtf'].includes(extension)) return 'Word';
  if (['png', 'jpg', 'jpeg', 'webp'].includes(extension)) return 'Images';
  return 'Other files';
};
const documentSummary = (item) => item.fileKind === 'note'
  ? 'Personal note saved in Private Files'
  : item.originalFilename || 'Private uploaded file';
const escapeHtml = (value) => String(value || '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const exportableHtml = (html) => {
  const parsed = new DOMParser().parseFromString(String(html || ''), 'text/html');
  parsed.querySelectorAll('script,iframe,object,embed,form,link,meta').forEach((element) => element.remove());
  parsed.body.querySelectorAll('*').forEach((element) => {
    [...element.attributes].forEach((attribute) => {
      if (attribute.name.toLowerCase().startsWith('on')
        || (['href', 'src'].includes(attribute.name.toLowerCase()) && /^\s*javascript:/i.test(attribute.value))) {
        element.removeAttribute(attribute.name);
      }
    });
    if (element.hasAttribute('style') && /url\s*\(|expression\s*\(/i.test(element.getAttribute('style'))) {
      element.removeAttribute('style');
    }
    if (element.tagName === 'IMG' && !/^data:image\/(jpeg|png|webp);base64,/i.test(element.getAttribute('src') || '')) {
      element.remove();
    }
  });
  return parsed.body.innerHTML;
};

function MetricCard({ title, value, caption, icon: Icon, tone = 'cyan' }) {
  const tones = {
    cyan: 'bg-cyan-50 text-cyan-700 ring-cyan-100',
    violet: 'bg-violet-50 text-violet-700 ring-violet-100',
    emerald: 'bg-emerald-50 text-emerald-700 ring-emerald-100',
    amber: 'bg-amber-50 text-amber-700 ring-amber-100',
  };
  return <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
    <div className="flex items-start justify-between"><div><p className="text-xs font-bold uppercase tracking-wide text-slate-500">{title}</p><p className="mt-2 text-3xl font-black text-slate-900">{value}</p></div><span className={`rounded-xl p-3 ring-1 ${tones[tone]}`}><Icon size={20} /></span></div>
    <p className="mt-3 text-xs text-slate-500">{caption}</p>
  </article>;
}

function PrivateFilesPortal({
  user,
  documents,
  stats,
  settings,
  loading,
  error,
  setError,
  section,
  setSection,
  searchText,
  setSearchText,
  sortBy,
  setSortBy,
  fileCategory,
  setFileCategory,
  categoryTabs,
  filteredDocuments,
  visibleDocuments,
  currentPage,
  setCurrentPage,
  totalPages,
  onUpload,
  onNewNote,
  onEdit,
  onDownload,
  onView,
  onShare,
  onDetails,
  onDelete,
  selectedDocument,
  setSelectedDocument,
  detailLoading,
  showUpgrade,
  upgradeOpen,
  onCloseUpgrade,
  onStartUpgrade,
  phoneNumber,
  setPhoneNumber,
  sharingUrl,
  onCloseShare,
  paymentMessage,
  pendingPaymentId,
}) {
  const pdfCount = documents.filter((item) => categoryOf(item) === 'PDF').length;
  const wordCount = documents.filter((item) => categoryOf(item) === 'Word').length;
  const categoryCount = new Set(documents.map(categoryOf)).size;
  const start = filteredDocuments.length ? (currentPage - 1) * 12 + 1 : 0;
  const end = Math.min(currentPage * 12, filteredDocuments.length);
  const isShared = section === 'shared';
  const tabs = [
    { id: 'All', label: 'All files', count: documents.length, icon: FolderOpen },
    ...categoryTabs.filter((category) => category !== 'All').map((category) => ({
      id: category,
      label: category,
      count: documents.filter((item) => categoryOf(item) === category).length,
      icon: category === 'Notes' ? BookOpen : category === 'Images' ? Eye : FileText,
    })),
  ];

  const printList = () => window.print();
  const copyList = async () => {
    try {
      await navigator.clipboard.writeText(filteredDocuments.map((item) => item.title).join('\n'));
    } catch (copyError) {
      setError(copyError.message || 'The document list could not be copied.');
    }
  };

  return <div className="private-files-portal -mx-4 -mt-2 min-h-screen bg-[#f3f7fd] px-4 pb-0 text-[#173965] sm:-mx-6 sm:px-6">
    <header className="flex min-h-[72px] flex-wrap items-center justify-between gap-3 border-b border-blue-100 bg-white px-4 py-3 sm:px-6">
      <div className="flex items-center gap-3">
        <div className="grid h-11 w-11 place-items-center rounded-xl bg-[#0b4b99] text-white shadow-md shadow-blue-900/20"><FolderOpen size={22} /></div>
        <div><p className="text-xl font-black tracking-tight text-[#0b4b99]">INONI</p><p className="-mt-0.5 text-[9px] font-bold uppercase tracking-[0.16em] text-slate-500">Private files workspace</p></div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="hidden text-right sm:block"><span className="block text-xs font-bold text-slate-800">{user?.name || 'My workspace'}</span><span className="block text-[10px] text-slate-500">{user?.schoolName || 'Private documents'}</span></span>
        <span className="inline-flex items-center gap-2 rounded-xl border border-blue-100 bg-blue-50 px-3 py-2 text-xs font-bold text-[#124b91]"><HardDrive size={15} />{stats?.uploadsRemaining ?? 0} uploads left</span>
        <button type="button" onClick={showUpgrade} className="inline-flex items-center gap-2 rounded-xl bg-[#0a4b9b] px-4 py-2.5 text-xs font-bold text-white shadow-md shadow-blue-900/20 hover:bg-[#073d82]"><Wallet size={15} />Add storage</button>
      </div>
    </header>

    <main className="mx-auto max-w-[1500px] space-y-5 py-5 sm:py-6">
      <section className="relative overflow-hidden rounded-[22px] bg-gradient-to-r from-[#163c70] via-[#14549f] to-[#0861c2] px-5 py-9 text-center text-white shadow-[0_14px_32px_rgba(27,72,130,.18)] sm:px-10 sm:py-10">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-[0.08]" style={{ backgroundImage: 'radial-gradient(circle at 12px 12px, white 1.5px, transparent 2px)', backgroundSize: '28px 28px' }} />
        <div className="relative mx-auto max-w-3xl">
          <span className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/10 px-4 py-1.5 text-[11px] font-extrabold uppercase tracking-[0.12em] text-amber-300"><FolderOpen size={14} />Document management</span>
          <h1 className="mt-3 text-3xl font-black tracking-tight drop-shadow-sm sm:text-4xl">Private Documents Portal</h1>
          <p className="mt-2 text-sm font-medium leading-6 text-blue-50 sm:text-base">Browse, search, download and share your saved notes and uploaded files.</p>
          <p className="text-xs text-blue-100 sm:text-sm">Documents remain private to your account unless you choose to create a temporary share link.</p>
        </div>
      </section>

      <section aria-label="Document statistics" className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
        <PortalMetric title="Total documents" value={documents.length} icon={FileText} tone="navy" />
        <PortalMetric title="PDF files" value={pdfCount} icon={FileText} tone="sky" />
        <PortalMetric title="Word files" value={wordCount} icon={BookOpen} tone="amber" />
        <PortalMetric title="Categories" value={categoryCount} icon={Tag} tone="green" />
      </section>

      <section className="grid gap-3 rounded-[20px] border border-blue-50 bg-white p-4 shadow-[0_8px_24px_rgba(25,63,112,.07)] md:grid-cols-[minmax(240px,1.7fr)_minmax(150px,1fr)_minmax(145px,.7fr)_auto_auto] md:items-end md:p-5">
        <label className="block text-[10px] font-extrabold uppercase tracking-[0.08em] text-slate-500">
          Search documents
          <span className="mt-1.5 flex h-11 items-center gap-3 rounded-xl border border-[#d6e1f1] px-3 text-slate-500 focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-100">
            <Search size={17} className="shrink-0 text-blue-700" />
            <input value={searchText} onChange={(event) => { setSearchText(event.target.value); setCurrentPage(1); }} placeholder="Search by file name or type..." className="min-w-0 flex-1 bg-transparent text-sm font-medium normal-case tracking-normal text-slate-800 outline-none placeholder:text-slate-400" />
          </span>
        </label>
        <label className="block text-[10px] font-extrabold uppercase tracking-[0.08em] text-slate-500">
          Category
          <select value={fileCategory} onChange={(event) => { setFileCategory(event.target.value); setCurrentPage(1); }} className="mt-1.5 h-11 w-full rounded-xl border border-[#d6e1f1] bg-white px-3 text-sm font-medium normal-case tracking-normal text-slate-700 outline-none focus:border-blue-500">
            <option value="All">All categories</option>
            {categoryTabs.filter((category) => category !== 'All').map((category) => <option key={category} value={category}>{category}</option>)}
          </select>
        </label>
        <label className="block text-[10px] font-extrabold uppercase tracking-[0.08em] text-slate-500">
          Sort
          <select value={sortBy} onChange={(event) => { setSortBy(event.target.value); setCurrentPage(1); }} className="mt-1.5 h-11 w-full rounded-xl border border-[#d6e1f1] bg-white px-3 text-sm font-medium normal-case tracking-normal text-slate-700 outline-none focus:border-blue-500">
            <option value="latest">Latest</option><option value="oldest">Oldest</option><option value="name">Name</option><option value="size">File size</option>
          </select>
        </label>
        <button type="button" onClick={() => setCurrentPage(1)} className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-[#0b4b99] px-5 text-xs font-bold text-white shadow-md shadow-blue-900/20 hover:bg-[#073d82]"><Search size={15} />Search</button>
        <button type="button" onClick={() => { setSearchText(''); setFileCategory('All'); setSortBy('latest'); setSection('documents'); setCurrentPage(1); }} aria-label="Reset filters" className="inline-flex h-11 items-center justify-center rounded-xl border border-[#d6e1f1] px-3 text-[#164b89] hover:bg-blue-50"><X size={15} /></button>
      </section>

      <section aria-label="Document categories" className="flex flex-wrap items-center gap-2">
        {tabs.map(({ id, label, count, icon: Icon }) => <button key={id} type="button" onClick={() => { setFileCategory(id); setSection('documents'); setCurrentPage(1); }} className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-xs font-extrabold transition ${fileCategory === id && !isShared ? 'border-[#0b4b99] bg-[#0b4b99] text-white shadow-[0_5px_12px_rgba(11,75,153,.22)]' : 'border-[#d3e0f1] bg-white text-[#234d7f] hover:border-blue-300 hover:bg-blue-50'}`}><Icon size={14} />{label}<span className={`rounded-full px-2 py-0.5 text-[10px] ${fileCategory === id && !isShared ? 'bg-white/20 text-white' : 'bg-blue-100 text-blue-800'}`}>{count}</span></button>)}
        <button type="button" onClick={() => { setSection('shared'); setFileCategory('All'); setCurrentPage(1); }} className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-xs font-extrabold transition ${isShared ? 'border-[#0b4b99] bg-[#0b4b99] text-white shadow-[0_5px_12px_rgba(11,75,153,.22)]' : 'border-[#d3e0f1] bg-white text-[#234d7f] hover:border-blue-300 hover:bg-blue-50'}`}><Link2 size={14} />Shared links<span className={`rounded-full px-2 py-0.5 text-[10px] ${isShared ? 'bg-white/20 text-white' : 'bg-blue-100 text-blue-800'}`}>{documents.filter((item) => item.shareExpiresAt && new Date(item.shareExpiresAt) > new Date()).length}</span></button>
        <div className="ml-auto flex flex-wrap gap-2">
          <button type="button" onClick={onNewNote} className="inline-flex items-center gap-2 rounded-xl border border-[#cbd9ed] bg-white px-3 py-2 text-xs font-bold text-[#164b89] hover:bg-blue-50"><Plus size={14} />Write note</button>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-[#0b4b99] px-3 py-2 text-xs font-bold text-white hover:bg-[#073d82]"><Upload size={14} />Upload<input type="file" accept=".pdf,.doc,.docx,.rtf,.txt,.png,.jpg,.jpeg,.webp" className="hidden" onChange={onUpload} /></label>
        </div>
      </section>

      {error && <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"><span>{error}</span><button type="button" onClick={() => setError('')} className="font-bold">Dismiss</button></div>}
      {paymentMessage && <div role="status" className="flex items-center gap-2 rounded-xl border border-cyan-200 bg-cyan-50 px-4 py-3 text-sm text-cyan-900"><Check size={16} />{paymentMessage}{pendingPaymentId && <LoaderCircle size={16} className="ml-auto animate-spin" />}</div>}

      <section>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm font-semibold text-slate-500">Showing <strong className="text-[#164b89]">{start}–{end}</strong> of <strong className="text-[#164b89]">{filteredDocuments.length}</strong> {isShared ? 'Shared documents' : 'Documents'}</p>
          <div className="flex gap-2">
            <button type="button" onClick={() => void copyList()} className="inline-flex items-center gap-2 rounded-xl border border-[#d3e0f1] bg-white px-3 py-2 text-xs font-bold text-[#164b89] hover:bg-blue-50"><Clipboard size={14} />Copy list</button>
            <button type="button" onClick={printList} className="inline-flex items-center gap-2 rounded-xl border border-[#d3e0f1] bg-white px-3 py-2 text-xs font-bold text-[#164b89] hover:bg-blue-50"><Printer size={14} />Print</button>
          </div>
        </div>
        {loading ? <div className="grid min-h-48 place-items-center rounded-2xl bg-white"><LoaderCircle className="animate-spin text-blue-700" /></div>
          : visibleDocuments.length ? <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
            {visibleDocuments.map((item) => <PortalDocumentCard key={item.id} item={item} onDownload={() => void onDownload(item).catch((requestError) => setError(requestError.response?.data?.error || 'The document could not be downloaded.'))} onShare={() => void onShare(item.id)} onDetails={() => void onDetails(item)} />)}
          </div>
            : <div className="rounded-2xl border border-dashed border-blue-200 bg-white px-4 py-14 text-center"><FileText size={34} className="mx-auto text-slate-300" /><h2 className="mt-3 font-bold text-slate-700">No documents found</h2><p className="mt-1 text-sm text-slate-500">{searchText ? 'Try another search or clear the filters.' : 'Write a note or upload your first file to see it here.'}</p></div>}
      </section>

      {totalPages > 1 && <nav aria-label="Document pages" className="flex items-center justify-center gap-1.5 pb-3">
        <button type="button" disabled={currentPage === 1} onClick={() => setCurrentPage((page) => page - 1)} className="grid h-10 w-10 place-items-center rounded-xl border border-[#d3e0f1] bg-white text-[#164b89] disabled:opacity-40"><ChevronLeft size={17} /></button>
        {Array.from({ length: totalPages }, (_, index) => index + 1).map((page) => <button key={page} type="button" aria-current={page === currentPage ? 'page' : undefined} onClick={() => setCurrentPage(page)} className={`h-10 min-w-10 rounded-xl border px-3 text-sm font-bold ${page === currentPage ? 'border-[#0b4b99] bg-[#0b4b99] text-white shadow-md shadow-blue-900/20' : 'border-[#d3e0f1] bg-white text-[#164b89] hover:bg-blue-50'}`}>{page}</button>)}
        <button type="button" disabled={currentPage === totalPages} onClick={() => setCurrentPage((page) => page + 1)} className="grid h-10 w-10 place-items-center rounded-xl border border-[#d3e0f1] bg-white text-[#164b89] disabled:opacity-40"><ChevronRight size={17} /></button>
      </nav>}

      {!stats?.uploadsRemaining && <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4"><div><p className="font-bold text-amber-950">Your upload allowance is used</p><p className="mt-1 text-sm text-amber-800">Pay {Number(settings?.upgradePriceRwf || 500).toLocaleString()} RWF for {settings?.upgradeUploadCredits || 2} more uploads.</p></div><button type="button" onClick={showUpgrade} className="rounded-xl bg-amber-700 px-4 py-2.5 text-xs font-bold text-white hover:bg-amber-800">Add uploads</button></div>}
    </main>

    <footer className="relative -mx-4 mt-4 border-t-[5px] border-[#0784da] bg-white px-4 py-6 text-center text-xs text-slate-500 before:absolute before:left-1/3 before:top-[-5px] before:h-[5px] before:w-1/3 before:bg-amber-400 after:absolute after:right-0 after:top-[-5px] after:h-[5px] after:w-1/3 after:bg-emerald-700 sm:-mx-6">
      © {new Date().getFullYear()} <strong className="text-[#173965]">{user?.schoolName || 'INONI Private Files'}</strong>
    </footer>

    {selectedDocument && <Modal title="Document details" onClose={() => setSelectedDocument(null)}>
      {detailLoading ? <div className="grid min-h-40 place-items-center"><LoaderCircle className="animate-spin text-blue-700" /></div> : <div className="space-y-4">
        <div className="rounded-xl bg-blue-50 p-4"><p className="text-lg font-black text-[#173965]">{selectedDocument.title}</p><p className="mt-1 text-xs text-slate-600">{categoryOf(selectedDocument)} · {selectedDocument.originalFilename || 'Private note'} · {formatBytes(selectedDocument.fileSize)}</p></div>
        {selectedDocument.fileKind === 'note' && selectedDocument.contentHtml && <div className="prose prose-sm max-h-[50vh] max-w-none overflow-auto rounded-xl border border-slate-200 bg-white p-5" dangerouslySetInnerHTML={{ __html: selectedDocument.contentHtml }} />}
        <div className="flex flex-wrap justify-end gap-2">
          {selectedDocument.fileKind === 'note' && <button type="button" onClick={() => { setSelectedDocument(null); onEdit(selectedDocument.id); }} className="rounded-xl border border-blue-200 px-4 py-2 text-xs font-bold text-blue-800">Edit note</button>}
          {selectedDocument.fileKind === 'upload' && <button type="button" onClick={() => onView(selectedDocument)} className="rounded-xl border border-blue-200 px-4 py-2 text-xs font-bold text-blue-800"><Eye size={14} className="mr-1 inline" />View</button>}
          <button type="button" onClick={() => { setSelectedDocument(null); void onDelete(selectedDocument); }} className="rounded-xl border border-rose-200 px-4 py-2 text-xs font-bold text-rose-700 hover:bg-rose-50"><Trash2 size={14} className="mr-1 inline" />Delete</button>
          <button type="button" onClick={() => { void onDownload(selectedDocument); }} className="rounded-xl bg-[#0b4b99] px-4 py-2 text-xs font-bold text-white"><Download size={14} className="mr-1 inline" />Download</button>
        </div>
      </div>}
    </Modal>}

    {upgradeOpen && <Modal title="Add upload credits" onClose={onCloseUpgrade}>
      <div className="mb-4 rounded-xl bg-blue-50 p-4"><p className="text-sm font-bold text-blue-950">{Number(settings?.upgradePriceRwf || 500).toLocaleString()} RWF</p><p className="mt-1 text-xs text-blue-800">Adds {settings?.upgradeUploadCredits || 2} file uploads.</p></div>
      <form onSubmit={onStartUpgrade} className="space-y-3">
        <label className="block text-xs font-bold text-slate-600">Rwanda mobile-money number<input value={phoneNumber} onChange={(event) => setPhoneNumber(event.target.value)} placeholder="2507XXXXXXXX" required className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-normal" /></label>
        <p className="text-xs leading-relaxed text-slate-500">Payment approval is sent to your phone by Africa’s Talking. Never enter your PIN in this app. Bank payments are not enabled in the current provider integration.</p>
        {paymentMessage && <p role="status" className="rounded-lg bg-slate-50 p-3 text-xs text-slate-700">{paymentMessage}</p>}
        <button type="submit" disabled={Boolean(pendingPaymentId)} className="w-full rounded-xl bg-[#0b4b99] px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50"><Wallet size={15} className="mr-1 inline" />Request mobile-money payment</button>
      </form>
    </Modal>}
    {sharingUrl && <Modal title="Private share link" onClose={onCloseShare}><p className="mb-3 text-sm text-slate-600">Anyone with this link can view or download the selected file until it expires in seven days.</p><div className="break-all rounded-xl bg-slate-50 p-3 text-xs text-slate-700">{sharingUrl}</div><div className="mt-4 flex justify-end"><button type="button" onClick={() => { void navigator.clipboard?.writeText(sharingUrl); }} className="rounded-xl bg-[#0b4b99] px-4 py-2 text-xs font-bold text-white"><Link2 size={14} className="mr-1 inline" />Copy link</button></div></Modal>}
  </div>;
}

function PortalMetric({ title, value, icon: Icon, tone }) {
  const tones = {
    navy: 'bg-[#0b4b99] text-white',
    sky: 'bg-[#19a2e8] text-white',
    amber: 'bg-[#ffb900] text-[#173965]',
    green: 'bg-[#32933a] text-white',
  };
  return <article className="flex min-h-[72px] items-center gap-3 rounded-2xl border border-blue-50 bg-white px-4 py-3 shadow-[0_4px_14px_rgba(25,63,112,.06)] sm:px-5">
    <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${tones[tone]}`}><Icon size={20} /></span>
    <div><p className="text-2xl font-black leading-none text-[#173965]">{value}</p><p className="mt-1 text-[10px] font-extrabold uppercase tracking-[0.08em] text-slate-500">{title}</p></div>
  </article>;
}

function PortalDocumentCard({ item, onDownload, onShare, onDetails }) {
  const extension = extensionOf(item);
  const isPdf = extension === 'pdf';
  const isWord = ['doc', 'docx', 'rtf'].includes(extension);
  return <article className="overflow-hidden rounded-[20px] border border-blue-50 bg-white shadow-[0_6px_18px_rgba(27,65,112,.07)] transition hover:-translate-y-0.5 hover:shadow-[0_10px_24px_rgba(27,65,112,.12)]">
    <div className="flex min-h-[100px] items-start gap-3 border-b border-slate-100 p-4">
      <div className={`relative grid h-14 w-14 shrink-0 place-items-center rounded-2xl border ${isPdf ? 'border-blue-200 bg-blue-50 text-blue-700' : isWord ? 'border-amber-200 bg-amber-50 text-amber-700' : item.fileKind === 'note' ? 'border-violet-200 bg-violet-50 text-violet-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700'}`}>
        {item.fileKind === 'note' ? <BookOpen size={23} /> : <FileText size={25} />}
        <span className={`absolute -bottom-1 -right-1 rounded px-1.5 py-0.5 text-[8px] font-black uppercase text-white ${isPdf ? 'bg-red-500' : isWord ? 'bg-amber-600' : 'bg-[#0b4b99]'}`}>{item.fileKind === 'note' ? 'NOTE' : extension || 'FILE'}</span>
      </div>
      <div className="min-w-0 flex-1">
        <h2 className="line-clamp-2 text-sm font-black uppercase leading-5 text-[#173965]" title={item.title}>{item.title}</h2>
        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[10px] font-bold text-slate-500"><span className={`rounded-md px-2 py-1 text-white ${isPdf ? 'bg-red-600' : isWord ? 'bg-amber-600' : 'bg-[#0b4b99]'}`}>{categoryOf(item)}</span><span className="inline-flex items-center gap-1"><Tag size={10} />{categoryOf(item)}</span></div>
      </div>
    </div>
    <div className="px-4 py-3">
      <p className="truncate text-xs text-slate-500" title={documentSummary(item)}>{documentSummary(item)}</p>
      <div className="mt-3 flex items-center justify-between gap-2 text-[10px] font-bold text-slate-500"><span className="inline-flex items-center gap-1"><HardDrive size={11} />{item.fileKind === 'note' ? 'Note' : formatBytes(item.fileSize)}</span><span className="inline-flex items-center gap-1"><span aria-hidden="true">▦</span>{new Date(item.updatedAt || item.createdAt).toLocaleDateString()}</span></div>
    </div>
    <div className="grid grid-cols-3 gap-2 border-t border-slate-100 bg-[#fbfdff] p-3">
      <button type="button" onClick={onDownload} className="inline-flex items-center justify-center gap-1 rounded-xl bg-[#0b4b99] px-2 py-2.5 text-[11px] font-extrabold text-white shadow-sm hover:bg-[#073d82]"><Download size={13} />Download</button>
      <button type="button" onClick={onShare} className="inline-flex items-center justify-center gap-1 rounded-xl border border-[#cedcf0] bg-white px-2 py-2.5 text-[11px] font-extrabold text-[#164b89] hover:bg-blue-50"><Link2 size={13} />Copy</button>
      <button type="button" onClick={onDetails} className="inline-flex items-center justify-center gap-1 rounded-xl border border-[#cedcf0] bg-white px-2 py-2.5 text-[11px] font-extrabold text-[#164b89] hover:bg-blue-50"><Eye size={13} />Details</button>
    </div>
  </article>;
}

export default function PrivateFilesWorkspace({ user, superAdmin = false }) {
  const [section, setSection] = useState('dashboard');
  const [stats, setStats] = useState(null);
  const [settings, setSettings] = useState(null);
  const [documents, setDocuments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editorId, setEditorId] = useState(null);
  const [title, setTitle] = useState('');
  const [contentHtml, setContentHtml] = useState('<p><br></p>');
  const [pageSettings, setPageSettings] = useState({ margin: 'normal', background: '#ffffff' });
  const [saving, setSaving] = useState(false);
  const [showSaveAs, setShowSaveAs] = useState(false);
  const [showUpgrade, setShowUpgrade] = useState(false);
  const [phoneNumber, setPhoneNumber] = useState('');
  const [paymentMessage, setPaymentMessage] = useState('');
  const [pendingPaymentId, setPendingPaymentId] = useState('');
  const [sharingUrl, setSharingUrl] = useState('');
  const [adminOverview, setAdminOverview] = useState(null);
  const [adminSettings, setAdminSettings] = useState(null);
  const [searchText, setSearchText] = useState('');
  const [fileCategory, setFileCategory] = useState('All');
  const [sortBy, setSortBy] = useState('latest');
  const [currentPage, setCurrentPage] = useState(1);
  const [selectedDocument, setSelectedDocument] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const loadWorkspace = useCallback(async () => {
    setError('');
    const requests = [
      api.get('/private-files/stats'),
      api.get('/private-files/documents'),
      api.get('/private-files/settings'),
      ...(superAdmin ? [api.get('/private-files/admin/overview')] : []),
    ];
    const responses = await Promise.all(requests);
    const [statsResponse, documentsResponse, settingsResponse, adminResponse] = responses;
    setStats(statsResponse.data);
    setDocuments(documentsResponse.data.documents || []);
    setSettings(settingsResponse.data);
    if (adminResponse) {
      setAdminOverview(adminResponse.data);
      setAdminSettings(adminResponse.data.settings);
    }
  }, [superAdmin]);

  useEffect(() => {
    let active = true;
    const requests = [
      api.get('/private-files/stats'),
      api.get('/private-files/documents'),
      api.get('/private-files/settings'),
      ...(superAdmin ? [api.get('/private-files/admin/overview')] : []),
    ];
    Promise.all(requests).then(([statsResponse, documentsResponse, settingsResponse, adminResponse]) => {
      if (!active) return;
      setStats(statsResponse.data);
      setDocuments(documentsResponse.data.documents || []);
      setSettings(settingsResponse.data);
      if (adminResponse) {
        setAdminOverview(adminResponse.data);
        setAdminSettings(adminResponse.data.settings);
      }
    }).catch((requestError) => {
      if (active) setError(requestError.response?.data?.error || requestError.message || 'Private Files could not be loaded.');
    }).finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [superAdmin]);

  useEffect(() => {
    if (!pendingPaymentId) return undefined;
    let active = true;
    const check = async () => {
      try {
        const { data } = await api.get(`/private-files/upgrade/transactions/${pendingPaymentId}`);
        if (!active) return;
        if (data.transaction.status === 'successful') {
          setPaymentMessage('Payment confirmed. Your upload credits have been added.');
          setPendingPaymentId('');
          setShowUpgrade(false);
          await loadWorkspace();
        } else if (['failed', 'review_required'].includes(data.transaction.status)) {
          setPaymentMessage(data.transaction.description || `Payment status: ${data.transaction.status}. Credits have not been added.`);
          setPendingPaymentId('');
          await loadWorkspace();
        }
      } catch (requestError) {
        if (active) {
          setPaymentMessage(requestError.response?.data?.error || 'Payment status could not be checked.');
          setPendingPaymentId('');
        }
      }
    };
    void check();
    const timer = window.setInterval(() => void check(), 4000);
    return () => { active = false; window.clearInterval(timer); };
  }, [loadWorkspace, pendingPaymentId]);

  const filteredDocuments = useMemo(() => {
    let rows = documents.filter((document) => {
      if (section === 'shared' && !(document.shareExpiresAt && new Date(document.shareExpiresAt) > new Date())) return false;
      if (fileCategory !== 'All' && categoryOf(document) !== fileCategory) return false;
      const query = searchText.trim().toLocaleLowerCase();
      return !query || `${document.title} ${document.originalFilename || ''} ${categoryOf(document)}`.toLocaleLowerCase().includes(query);
    });
    rows = [...rows];
    if (sortBy === 'oldest') rows.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    else if (sortBy === 'name') rows.sort((a, b) => a.title.localeCompare(b.title));
    else if (sortBy === 'size') rows.sort((a, b) => Number(b.fileSize || 0) - Number(a.fileSize || 0));
    else rows.sort((a, b) => new Date(b.updatedAt || b.createdAt) - new Date(a.updatedAt || a.createdAt));
    return rows;
  }, [documents, fileCategory, searchText, section, sortBy]);

  const categoryTabs = useMemo(() => {
    const categories = ['All', ...new Set(documents.map(categoryOf))];
    return categories;
  }, [documents]);

  const totalPages = Math.max(1, Math.ceil(filteredDocuments.length / 12));
  const visibleDocuments = filteredDocuments.slice((currentPage - 1) * 12, currentPage * 12);

  const startNewNote = () => {
    setEditorId(null);
    setTitle('');
    setContentHtml('<p><br></p>');
    setPageSettings({ margin: 'normal', background: '#ffffff' });
    setSection('write');
  };

  const editNote = async (id) => {
    try {
      const { data } = await api.get(`/private-files/documents/${id}`);
      if (data.document.fileKind !== 'note') return;
      setEditorId(id);
      setTitle(data.document.title);
      setContentHtml(data.document.contentHtml || '<p><br></p>');
      setPageSettings(data.document.pageSettings || { margin: 'normal', background: '#ffffff' });
      setSection('write');
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'The note could not be opened.');
    }
  };

  const openDocumentDetails = async (document) => {
    setDetailLoading(true);
    setSelectedDocument({ ...document, contentHtml: null });
    if (document.fileKind === 'note') {
      try {
        const { data } = await api.get(`/private-files/documents/${document.id}`);
        setSelectedDocument(data.document);
      } catch (requestError) {
        setError(requestError.response?.data?.error || 'The document details could not be opened.');
        setSelectedDocument(null);
      } finally {
        setDetailLoading(false);
      }
      return;
    }
    setDetailLoading(false);
  };

  const saveNote = async () => {
    const body = { title, contentHtml, pageSettings };
    if (new Blob([JSON.stringify(body)]).size > 950_000 || new Blob([contentHtml]).size > 800_000) {
      setError('Note content is over the 800 KB limit. Reduce embedded images or split it into multiple notes.');
      return false;
    }
    setSaving(true);
    try {
      if (editorId) await api.put(`/private-files/notes/${editorId}`, body);
      else {
        const { data } = await api.post('/private-files/notes', body);
        setEditorId(data.id);
      }
      await loadWorkspace();
      setPaymentMessage('Note saved to your Private Files dashboard.');
      return true;
    } catch (requestError) {
      setError(requestError.response?.data?.error || requestError.message || 'The note could not be saved.');
      return false;
    } finally {
      setSaving(false);
    }
  };

  const downloadBlob = async (id, inline = false) => {
    const { data, headers } = await api.get(`/private-files/documents/${id}/file${inline ? '?inline=true' : ''}`, { responseType: 'blob' });
    const url = URL.createObjectURL(data);
    const fileName = headers['content-disposition']?.match(/filename="?([^";]+)"?/i)?.[1] || 'private-file';
    if (inline) {
      window.open(url, '_blank', 'noopener,noreferrer');
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      return;
    }
    const link = document.createElement('a');
    link.href = url;
    link.download = decodeURIComponent(fileName);
    link.click();
    URL.revokeObjectURL(url);
  };

  const uploadFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!stats?.uploadsRemaining) {
      setShowUpgrade(true);
      return;
    }
    const formData = new FormData();
    formData.append('title', file.name.replace(/\.[^.]+$/, '').slice(0, 180));
    formData.append('file', file);
    try {
      await api.post('/private-files/upload', formData, { headers: { 'Content-Type': 'multipart/form-data' } });
      await loadWorkspace();
    } catch (requestError) {
      if (requestError.response?.status === 402) setShowUpgrade(true);
      setError(requestError.response?.data?.error || requestError.message || 'The file could not be uploaded.');
    }
  };

  const shareDocument = async (id) => {
    try {
      const { data } = await api.post(`/private-files/documents/${id}/share`);
      const shareUrl = `${API_ORIGIN}${data.url}`;
      setSharingUrl(shareUrl);
      try {
        await navigator.clipboard.writeText(shareUrl);
        setPaymentMessage('Private share link copied. It expires in seven days.');
      } catch {
        setPaymentMessage('Share link created. Copy it from the dialog; it expires in seven days.');
      }
      await loadWorkspace();
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'The share link could not be created.');
    }
  };

  const revokeShare = async (id) => {
    try {
      await api.delete(`/private-files/documents/${id}/share`);
      await loadWorkspace();
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'The share link could not be revoked.');
    }
  };

  const deleteDocument = async (document) => {
    if (!window.confirm(`Delete "${document.title}" from your private workspace?`)) return;
    try {
      await api.delete(`/private-files/documents/${document.id}`);
      await loadWorkspace();
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'The document could not be deleted.');
    }
  };

  const startUpgrade = async (event) => {
    event.preventDefault();
    setPaymentMessage('');
    try {
      const { data } = await api.post('/private-files/upgrade/checkout', { phoneNumber });
      if (data.status === 'successful') {
        await loadWorkspace();
        setShowUpgrade(false);
        setPaymentMessage('Payment confirmed. Your upload credits have been added.');
      } else if (data.transactionId) {
        setPendingPaymentId(data.transactionId);
        setPaymentMessage('Approve the payment in your mobile-money provider prompt. Do not share your PIN in this app.');
      } else {
        setPaymentMessage(data.error || 'The payment request could not be started.');
      }
    } catch (requestError) {
      const existingTransaction = requestError.response?.data;
      if (existingTransaction?.transactionId) {
        setPendingPaymentId(existingTransaction.transactionId);
        setPaymentMessage(existingTransaction.status === 'review_required'
          ? 'The payment result is not yet confirmed. Check the provider prompt and wait for confirmation; credits are not added without a verified callback.'
          : 'A payment is already in progress. Approve the mobile-money prompt; do not start another payment.');
        return;
      }
      setPaymentMessage(requestError.response?.data?.error || 'Mobile-money checkout could not be started.');
    }
  };

  const exportWord = async () => {
    if (!editorId) await saveNote();
    const saved = await saveNote();
    if (!saved) return;
    const printable = `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>body{font-family:Arial,sans-serif;max-width:800px;margin:40px auto;line-height:1.55}table{border-collapse:collapse;width:100%}td,th{border:1px solid #94a3b8;padding:8px}img{max-width:100%}</style></head><body>${exportableHtml(contentHtml)}</body></html>`;
    const blob = new Blob([printable], { type: 'application/msword;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${safeDocumentName(title)}.doc`;
    link.click();
    URL.revokeObjectURL(url);
    setShowSaveAs(false);
  };

  const exportHtml = async () => {
    const printable = `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title></head><body>${exportableHtml(contentHtml)}</body></html>`;
    const url = URL.createObjectURL(new Blob([printable], { type: 'text/html;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${safeDocumentName(title)}.html`;
    link.click();
    URL.revokeObjectURL(url);
    setShowSaveAs(false);
  };

  const downloadDocument = async (item) => {
    if (item.fileKind !== 'note') return downloadBlob(item.id);
    const { data } = await api.get(`/private-files/documents/${item.id}`);
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(item.title)}</title></head><body>${exportableHtml(data.document.contentHtml)}</body></html>`;
    const url = URL.createObjectURL(new Blob([html], { type: 'application/msword;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${safeDocumentName(item.title)}.doc`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const printNote = async () => {
    const saved = await saveNote();
    if (!saved) return;
    const printable = `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>@page{size:A4;margin:20mm}body{font-family:Arial,sans-serif;line-height:1.55}table{border-collapse:collapse;width:100%}td,th{border:1px solid #94a3b8;padding:8px}img{max-width:100%}</style></head><body>${exportableHtml(contentHtml)}</body></html>`;
    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      setError('Allow pop-ups to print or save this note as PDF.');
      return;
    }
    printWindow.document.write(printable);
    printWindow.document.close();
    window.setTimeout(() => { printWindow.focus(); printWindow.print(); }, 300);
    setShowSaveAs(false);
  };

  const saveAdminSettings = async (event) => {
    event.preventDefault();
    try {
      const { data } = await api.patch('/private-files/admin/settings', adminSettings);
      setPaymentMessage(data.message);
      await loadWorkspace();
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Private Files settings could not be saved.');
    }
  };

  const writeEditor = section === 'write';

  if ((!superAdmin || section === 'documents' || section === 'shared') && section !== 'admin' && !writeEditor) {
    return <PrivateFilesPortal
      user={user}
      documents={documents}
      stats={stats}
      settings={settings}
      loading={loading}
      error={error}
      setError={setError}
      section={section}
      setSection={setSection}
      searchText={searchText}
      setSearchText={setSearchText}
      sortBy={sortBy}
      setSortBy={setSortBy}
      fileCategory={fileCategory}
      setFileCategory={setFileCategory}
      categoryTabs={categoryTabs}
      filteredDocuments={filteredDocuments}
      visibleDocuments={visibleDocuments}
      currentPage={currentPage}
      setCurrentPage={setCurrentPage}
      totalPages={totalPages}
      onUpload={uploadFile}
      onNewNote={startNewNote}
      onEdit={editNote}
      onDownload={downloadDocument}
      onView={(item) => downloadBlob(item.id, true)}
      onShare={shareDocument}
      onDetails={openDocumentDetails}
      onDelete={deleteDocument}
      selectedDocument={selectedDocument}
      setSelectedDocument={setSelectedDocument}
      detailLoading={detailLoading}
      showUpgrade={() => setShowUpgrade(true)}
      upgradeOpen={showUpgrade}
      onCloseUpgrade={() => setShowUpgrade(false)}
      onStartUpgrade={startUpgrade}
      phoneNumber={phoneNumber}
      setPhoneNumber={setPhoneNumber}
      sharingUrl={sharingUrl}
      onCloseShare={() => setSharingUrl('')}
      paymentMessage={paymentMessage}
      pendingPaymentId={pendingPaymentId}
    />;
  }

  return <div className={`private-files-workspace ${superAdmin ? 'min-h-screen' : ''} grid gap-5 xl:grid-cols-[220px_minmax(0,1fr)]`}>
    <aside className="h-fit rounded-2xl border border-slate-200 bg-white p-3 shadow-sm xl:sticky xl:top-24">
      <div className="mb-4 rounded-xl bg-gradient-to-br from-cyan-800 to-blue-900 p-4 text-white">
        <div className="flex items-center gap-2"><LockKeyhole size={18} /><span className="text-xs font-black uppercase tracking-wide">Private Files</span></div>
        <p className="mt-2 text-[11px] leading-relaxed text-cyan-50">Your documents are private to your account.</p>
      </div>
      <nav className="grid gap-1">
        {navigation.filter(([id]) => id !== 'admin' || superAdmin).map(([id, label, Icon]) => <button key={id} type="button" onClick={() => setSection(id)} className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-semibold ${section === id ? 'bg-cyan-50 text-cyan-900' : 'text-slate-600 hover:bg-slate-50'}`}>
          <Icon size={17} />{label}
        </button>)}
      </nav>
      <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-3">
        <div className="flex items-center gap-2 text-xs font-bold text-slate-700"><HardDrive size={15} /> Upload allowance</div>
        <p className="mt-2 text-2xl font-black text-slate-900">{stats?.uploadsRemaining ?? '—'}</p>
        <p className="text-[11px] text-slate-500">uploads available</p>
        <button type="button" onClick={() => setShowUpgrade(true)} className="mt-3 w-full rounded-lg bg-white px-3 py-2 text-xs font-bold text-cyan-800 ring-1 ring-cyan-200 hover:bg-cyan-50">Get more uploads</button>
      </div>
      <p className="mt-4 flex items-start gap-2 px-1 text-[10px] leading-relaxed text-slate-400"><ShieldCheck size={14} className="shrink-0" />Uploads are stored privately and accessed through your authenticated account.</p>
    </aside>

    <main className="min-w-0 space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div><p className="text-xs font-bold uppercase tracking-[0.16em] text-cyan-700">Document workspace</p><h1 className="mt-1 text-2xl font-black text-slate-900">{section === 'admin' ? 'Private Files overview' : writeEditor ? (editorId ? 'Edit note' : 'Write a note') : section === 'shared' ? 'Shared links' : section === 'documents' ? 'My documents' : 'Private Files dashboard'}</h1><p className="mt-1 text-sm text-slate-500">Welcome{user?.name ? `, ${user.name}` : ''}. Create, organize, and securely share your files.</p></div>
        {section !== 'admin' && <div className="flex flex-wrap gap-2">
          <label className={`${buttonClass} cursor-pointer bg-cyan-700 text-white hover:bg-cyan-800`}><Upload size={16} />Upload file<input type="file" accept=".pdf,.doc,.docx,.rtf,.txt,.png,.jpg,.jpeg,.webp" className="hidden" onChange={uploadFile} /></label>
          <button type="button" onClick={startNewNote} className={`${buttonClass} border border-slate-200 bg-white text-slate-700 hover:bg-slate-50`}><Plus size={16} />New note</button>
        </div>}
      </header>

      {error && <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"><span>{error}</span><button type="button" onClick={() => setError('')} className="font-bold">Dismiss</button></div>}
      {paymentMessage && <div role="status" className="flex items-center gap-2 rounded-xl border border-cyan-200 bg-cyan-50 px-4 py-3 text-sm text-cyan-900"><Check size={16} />{paymentMessage}{pendingPaymentId && <LoaderCircle size={16} className="ml-auto animate-spin" />}</div>}

      {loading ? <div className="grid min-h-64 place-items-center rounded-2xl border border-slate-200 bg-white"><LoaderCircle className="animate-spin text-cyan-700" /></div>
        : section === 'admin' && superAdmin ? <section className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-4">
            <MetricCard title="Income" value={`${Number(adminOverview?.summary?.income || 0).toLocaleString()} RWF`} caption="Confirmed private-file upgrades only" icon={Wallet} tone="emerald" />
            <MetricCard title="Workspace users" value={adminOverview?.summary?.activeUsers ?? 0} caption="Accounts initialized" icon={HardDrive} />
            <MetricCard title="Uploaded files" value={adminOverview?.summary?.uploadCount ?? 0} caption="Total private uploads" icon={Upload} tone="violet" />
            <MetricCard title="Documents" value={adminOverview?.summary?.documentCount ?? 0} caption="Notes plus uploaded files" icon={FileText} tone="amber" />
          </div>
          <form onSubmit={saveAdminSettings} className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm md:grid-cols-4">
            <label className="text-xs font-bold text-slate-600">Free uploads per account<input type="number" min="0" max="10000" value={adminSettings?.freeUploadLimit ?? 25} onChange={(event) => setAdminSettings((current) => ({ ...current, freeUploadLimit: Number(event.target.value) }))} className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" /></label>
            <label className="text-xs font-bold text-slate-600">Upgrade price (RWF)<input type="number" min="1" max="10000000" value={adminSettings?.upgradePriceRwf ?? 500} onChange={(event) => setAdminSettings((current) => ({ ...current, upgradePriceRwf: Number(event.target.value) }))} className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" /></label>
            <label className="text-xs font-bold text-slate-600">Uploads per purchase<input type="number" min="1" max="10000" value={adminSettings?.upgradeUploadCredits ?? 2} onChange={(event) => setAdminSettings((current) => ({ ...current, upgradeUploadCredits: Number(event.target.value) }))} className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" /></label>
            <button type="submit" className={`${buttonClass} self-end bg-cyan-700 text-white`}><Save size={16} />Save settings</button>
            <p className="text-[11px] text-slate-500 md:col-span-4">Changing the free limit adjusts existing accounts based on uploads already used while preserving purchased credits.</p>
          </form>
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-lg font-black text-slate-900">Confirmed income by month</h2>
            <div className="mt-4 grid h-48 grid-cols-6 items-end gap-3 sm:grid-cols-12">
              {(() => {
                const months = adminOverview?.incomeByMonth || [];
                const maxIncome = Math.max(1, ...months.map((month) => Number(month.income || 0)));
                return months.map((month) => <div key={month.month} className="flex h-full flex-col items-center justify-end gap-2" title={`${month.month}: ${Number(month.income || 0).toLocaleString()} RWF`}>
                  <div className="flex h-36 w-full items-end rounded-t-lg bg-slate-50"><div className="w-full rounded-t-lg bg-cyan-600" style={{ height: `${Math.max(3, (Number(month.income || 0) / maxIncome) * 100)}%` }} /></div>
                  <span className="text-center text-[9px] text-slate-500">{month.month}</span>
                </div>);
              })()}
            </div>
          </section>
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="mb-3 text-lg font-black text-slate-900">Schools ranked by confirmed income</h2>
            <div className="overflow-x-auto"><table className="w-full min-w-[560px] text-left text-sm"><thead><tr className="border-b text-xs uppercase text-slate-500"><th className="p-3">School</th><th className="p-3">Paid users</th><th className="p-3">Documents</th><th className="p-3">Confirmed income</th></tr></thead><tbody>{(adminOverview?.schools || []).map((school, index) => <tr key={school.schoolId} className="border-b last:border-0"><td className="p-3 font-semibold">{index + 1}. {school.schoolName}</td><td className="p-3">{school.payingUsers}</td><td className="p-3">{school.documentCount}</td><td className="p-3 font-bold">{Number(school.income || 0).toLocaleString()} RWF</td></tr>)}</tbody></table></div>
          </section>
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="mb-3 text-lg font-black text-slate-900">Top paying users</h2>
            <div className="overflow-x-auto"><table className="w-full min-w-[560px] text-left text-sm"><thead><tr className="border-b text-xs uppercase text-slate-500"><th className="p-3">User</th><th className="p-3">School</th><th className="p-3">Purchases</th><th className="p-3">Income</th></tr></thead><tbody>{(adminOverview?.buyers || []).map((buyer) => <tr key={buyer.userId} className="border-b last:border-0"><td className="p-3 font-semibold">{buyer.userName}</td><td className="p-3">{buyer.schoolName || 'Platform'}</td><td className="p-3">{buyer.purchaseCount}</td><td className="p-3 font-bold">{Number(buyer.income || 0).toLocaleString()} RWF</td></tr>)}</tbody></table></div>
          </section>
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="mb-3 text-lg font-black text-slate-900">Recent payments and results</h2>
            <div className="overflow-x-auto"><table className="w-full min-w-[560px] text-left text-sm"><thead><tr className="border-b text-xs uppercase text-slate-500"><th className="p-3">User</th><th className="p-3">School</th><th className="p-3">Amount</th><th className="p-3">Status</th><th className="p-3">Completed</th></tr></thead><tbody>{(adminOverview?.recent || []).map((payment) => <tr key={payment.id} className="border-b last:border-0"><td className="p-3">{payment.userName || '—'}</td><td className="p-3">{payment.schoolName || 'Platform'}</td><td className="p-3 font-semibold">{Number(payment.amount || 0).toLocaleString()} RWF</td><td className="p-3 capitalize">{String(payment.status).replaceAll('_', ' ')}</td><td className="p-3">{payment.completedAt ? new Date(payment.completedAt).toLocaleString() : '—'}</td></tr>)}</tbody></table></div>
          </section>
        </section> : writeEditor ? <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm md:p-6">
          <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_auto_auto]">
            <label className="text-xs font-bold text-slate-600">Document title<input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={180} placeholder="Untitled document" className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-normal text-slate-800 outline-none focus:border-cyan-500" /></label>
            <label className="text-xs font-bold text-slate-600">Margins<select value={pageSettings.margin} onChange={(event) => setPageSettings((current) => ({ ...current, margin: event.target.value }))} className="mt-1.5 block rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-normal text-slate-800"><option value="narrow">Narrow</option><option value="normal">Normal</option><option value="wide">Wide</option></select></label>
            <label className="text-xs font-bold text-slate-600">Page color<input type="color" value={pageSettings.background} onChange={(event) => setPageSettings((current) => ({ ...current, background: event.target.value }))} className="mt-1.5 block h-10 w-full cursor-pointer rounded-xl border border-slate-200 bg-white p-1" /></label>
          </div>
          <RichTextEditor value={contentHtml} onChange={setContentHtml} label="Private note editor" minHeight={680} pageBackground={pageSettings.background} pageMargin={pageSettings.margin} />
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => setShowSaveAs(true)} disabled={saving} className={`${buttonClass} bg-cyan-700 text-white hover:bg-cyan-800`}><Save size={16} />Save as…</button>
          </div>
        </section>         : section === 'dashboard' ? <section className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-4">
            <MetricCard title="All documents" value={stats?.documentCount ?? 0} caption="Notes and uploaded files" icon={FileText} />
            <MetricCard title="Uploaded files" value={stats?.uploadCount ?? 0} caption="Private file uploads used" icon={Upload} tone="violet" />
            <MetricCard title="Written notes" value={stats?.noteCount ?? 0} caption="Saved in your workspace" icon={BookOpen} tone="emerald" />
            <MetricCard title="Uploads remaining" value={stats?.uploadsRemaining ?? 0} caption={`${settings?.freeUploadLimit ?? 25} free uploads are configured`} icon={Wallet} tone="amber" />
          </div>
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="mb-4 flex items-center justify-between gap-3"><div><h2 className="text-lg font-black text-slate-900">Recent documents</h2><p className="mt-1 text-xs text-slate-500">View, download, share, or continue editing.</p></div><button type="button" onClick={() => setSection('documents')} className="text-xs font-bold text-cyan-800">View all</button></div>
            <DocumentList documents={documents.slice(0, 6)} onEdit={editNote} onDownload={downloadBlob} onShare={shareDocument} onRevoke={revokeShare} onDelete={deleteDocument} setError={setError} />
          </section>
          {!stats?.uploadsRemaining && <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-5"><div><h3 className="font-bold text-amber-950">Your upload allowance is used</h3><p className="mt-1 text-sm text-amber-800">Pay {Number(settings?.upgradePriceRwf || 500).toLocaleString()} RWF for {settings?.upgradeUploadCredits || 2} more uploads.</p></div><button type="button" onClick={() => setShowUpgrade(true)} className={`${buttonClass} bg-amber-700 text-white hover:bg-amber-800`}><Wallet size={16} />Upgrade uploads</button></div>}
        </section>
        : <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center justify-between"><div><h2 className="text-lg font-black text-slate-900">{section === 'shared' ? 'Links that are active' : 'Your documents'}</h2><p className="mt-1 text-xs text-slate-500">{section === 'shared' ? 'Share links expire after seven days and can be revoked.' : 'Only your account can access these files unless you create a temporary share link.'}</p></div>{section === 'documents' && <button type="button" onClick={startNewNote} className={`${buttonClass} bg-cyan-700 text-white`}><Plus size={15} />New note</button>}</div>
          <DocumentList documents={filteredDocuments} onEdit={editNote} onDownload={downloadBlob} onShare={shareDocument} onRevoke={revokeShare} onDelete={deleteDocument} setError={setError} />
        </section>}
    </main>

    {showSaveAs && <Modal title="Save or export note" onClose={() => setShowSaveAs(false)}>
      <p className="mb-4 text-sm text-slate-600">Save your work in the dashboard or export a copy. PDF export opens your browser's print dialog; choose “Save as PDF”. Word export is a Word-compatible .doc file.</p>
      <div className="grid gap-2 sm:grid-cols-2">
        <button type="button" onClick={async () => { if (await saveNote()) setShowSaveAs(false); }} disabled={saving} className={`${buttonClass} bg-cyan-700 text-white`}><Save size={16} />Save in Private Files</button>
        <button type="button" onClick={exportWord} className={`${buttonClass} border border-slate-200 text-slate-700`}><Download size={16} />Word (.doc)</button>
        <button type="button" onClick={printNote} disabled={saving} className={`${buttonClass} border border-slate-200 text-slate-700`}><Printer size={16} />PDF / Print</button>
        <button type="button" onClick={exportHtml} className={`${buttonClass} border border-slate-200 text-slate-700`}><Download size={16} />HTML</button>
      </div>
    </Modal>}

    {showUpgrade && <Modal title="Add upload credits" onClose={() => setShowUpgrade(false)}>
      <div className="mb-4 rounded-xl bg-cyan-50 p-4"><p className="text-sm font-bold text-cyan-950">{Number(settings?.upgradePriceRwf || 500).toLocaleString()} RWF</p><p className="mt-1 text-xs text-cyan-800">Adds {settings?.upgradeUploadCredits || 2} file uploads to your workspace.</p></div>
      <form onSubmit={startUpgrade} className="space-y-3">
        <label className="block text-xs font-bold text-slate-600">Rwanda mobile-money number<input value={phoneNumber} onChange={(event) => setPhoneNumber(event.target.value)} placeholder="2507XXXXXXXX" required className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-normal" /></label>
        <p className="text-xs leading-relaxed text-slate-500">Africa’s Talking mobile checkout sends a payment approval prompt to your phone. Enter your PIN only in the provider prompt, never in this app. Bank payments are not enabled in the current provider integration.</p>
        {paymentMessage && <p role="status" className="rounded-lg bg-slate-50 p-3 text-xs text-slate-700">{paymentMessage}</p>}
        <button type="submit" disabled={Boolean(pendingPaymentId)} className={`${buttonClass} w-full bg-cyan-700 text-white`}><Wallet size={16} />Request mobile-money payment</button>
      </form>
    </Modal>}

    {sharingUrl && <Modal title="Private share link" onClose={() => setSharingUrl('')}><p className="mb-3 text-sm text-slate-600">Anyone with this link can view or download the selected file until it expires in seven days.</p><div className="break-all rounded-xl bg-slate-50 p-3 text-xs text-slate-700">{sharingUrl}</div><div className="mt-4 flex justify-end"><button type="button" onClick={() => { void navigator.clipboard?.writeText(sharingUrl); }} className={`${buttonClass} bg-cyan-700 text-white`}><Link2 size={15} />Copy link</button></div></Modal>}
  </div>;
}

function DocumentList({ documents, onEdit, onDownload, onShare, onRevoke, onDelete, setError }) {
  if (!documents.length) return <div className="rounded-xl border border-dashed border-slate-300 p-10 text-center"><FileText className="mx-auto text-slate-300" size={32} /><p className="mt-3 text-sm font-semibold text-slate-700">No documents yet</p><p className="mt-1 text-xs text-slate-500">Create a note or upload your first file to get started.</p></div>;
  return <div className="divide-y divide-slate-100">{documents.map((item) => <article key={item.id} className="flex flex-wrap items-center gap-3 py-4 first:pt-0 last:pb-0">
    <span className={`rounded-xl p-3 ${item.fileKind === 'note' ? 'bg-violet-50 text-violet-700' : 'bg-cyan-50 text-cyan-700'}`}>{item.fileKind === 'note' ? <BookOpen size={19} /> : <FileText size={19} />}</span>
    <div className="min-w-0 flex-1"><p className="truncate text-sm font-bold text-slate-800">{item.title}</p><p className="mt-1 text-[11px] text-slate-500">{item.fileKind === 'note' ? 'Written note' : `${item.originalFilename || 'Uploaded file'} · ${formatBytes(item.fileSize)}`} · {new Date(item.updatedAt || item.createdAt).toLocaleDateString()}{item.shareExpiresAt ? ' · Shared' : ''}</p></div>
    <div className="flex flex-wrap gap-1.5">
      {item.fileKind === 'note' ? <button type="button" onClick={() => onEdit(item.id)} className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50" title="View or edit"><Eye size={16} /></button>
        : <button type="button" onClick={() => void onDownload(item.id, ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'].includes(item.mimeType)).catch((requestError) => setError(requestError.response?.data?.error || 'The file could not be opened.'))} className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50" title="View or download"><Eye size={16} /></button>}
      {item.fileKind === 'upload' && <button type="button" onClick={() => void onDownload(item.id).catch((requestError) => setError(requestError.response?.data?.error || 'The file could not be downloaded.'))} className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50" title="Download"><Download size={16} /></button>}
      <button type="button" onClick={() => void onShare(item.id)} className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50" title="Create share link"><Share2 size={16} /></button>
      {item.shareExpiresAt && new Date(item.shareExpiresAt) > new Date() && <button type="button" onClick={() => void onRevoke(item.id)} className="rounded-lg border border-slate-200 p-2 text-amber-700 hover:bg-amber-50" title="Revoke share link"><Link2 size={16} /></button>}
      <button type="button" onClick={() => void onDelete(item)} className="rounded-lg border border-slate-200 p-2 text-rose-600 hover:bg-rose-50" title="Delete"><Trash2 size={16} /></button>
    </div>
  </article>)}</div>;
}

function Modal({ title, onClose, children }) {
  return <div className="fixed inset-0 z-[100] grid place-items-center bg-slate-950/50 p-4" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
    <section role="dialog" aria-modal="true" aria-label={title} className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl">
      <div className="mb-4 flex items-center justify-between"><h2 className="text-lg font-black text-slate-900">{title}</h2><button type="button" onClick={onClose} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="Close"><ChevronLeft size={17} /></button></div>
      {children}
    </section>
  </div>;
}
