import { Download, FileText, Megaphone, Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import ClientNavbar from './ClientNavbar';
import ClientFooter from './ClientFooter';
import api from '../../lib/api';
import { useSchoolProfile } from './useSchoolProfile';

const fallback = [
	{ id: 'welcome', title: 'Stories and resources from our school community', body: 'School updates, learning resources and community highlights will appear here as the academy publishes them.', category: 'general', kind: 'notice', publishedAt: null },
];

export default function PublicationsPage({ language, onLanguageChange, onLogin, onNavigate, schoolCode = '', t }) {
	const { school } = useSchoolProfile();
	const [items, setItems] = useState([]); const [query, setQuery] = useState(''); const [category, setCategory] = useState('all'); const [error, setError] = useState('');
	useEffect(() => { let active = true; api.get('/publications', { params: schoolCode ? { schoolCode } : undefined }).then(({ data }) => active && setItems(data.publications || [])).catch(() => active && setError('Publications are temporarily unavailable.')); return () => { active = false; }; }, [schoolCode, school?.id]);
	const visible = useMemo(() => { const source = items.length ? items : fallback; return source.filter((item) => (category === 'all' || item.category === category) && `${item.title} ${item.body || ''} ${item.category}`.toLowerCase().includes(query.toLowerCase())); }, [items, category, query]);
	const categories = ['all', ...new Set((items.length ? items : fallback).map((item) => item.category).filter(Boolean))];
	return <div className="publications-page min-h-screen bg-[#f7faf9] text-slate-800">
		<ClientNavbar language={language} onLanguageChange={onLanguageChange} onLogin={onLogin} onNavigate={onNavigate} t={t} />
		<main className="pt-[72px]">
			<section className="relative overflow-hidden bg-gradient-to-br from-[#0d4f98] via-[#0b478a] to-[#0d4f98] px-5 py-20 text-white sm:px-8 lg:py-28">
				<div className="pointer-events-none absolute -right-12 -top-16 h-64 w-64 rounded-full border-[40px] border-white/5" />
				<div className="relative mx-auto max-w-6xl">
					<p className="text-xs font-bold uppercase tracking-[0.22em] text-teal-200">{school?.schoolName || 'Forever King Academy'}</p>
					<h1 className="mt-4 max-w-3xl font-display text-4xl font-bold leading-tight sm:text-6xl">Publications</h1>
					<p className="mt-5 max-w-2xl text-base leading-7 text-slate-200">Announcements, reports, school resources and community stories in one clear place.</p>
				</div>
			</section>
			<section className="mx-auto max-w-6xl px-5 py-10 sm:px-8 lg:py-16">
				<div className="rounded-2xl border border-cyan-100 bg-white p-4 shadow-sm sm:p-5">
					<div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
						<div className="flex flex-wrap gap-2">
							{categories.map((item) => <button key={item} onClick={() => setCategory(item)} className={`min-h-10 rounded-full px-4 py-2 text-sm font-bold capitalize transition ${category === item ? 'bg-[#17333d] text-white' : 'bg-slate-50 text-slate-600 ring-1 ring-slate-200 hover:bg-cyan-50 hover:text-cyan-900'}`}>{item}</button>)}
						</div>
						<label className="flex min-h-12 items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 text-slate-500 transition focus-within:border-cyan-600 focus-within:bg-white">
							<Search size={18} className="text-cyan-800" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search publications" className="w-full bg-transparent text-sm text-slate-700 outline-none sm:w-56" />
						</label>
					</div>
				</div>
				{error && <p role="alert" className="mt-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">{error}</p>}
				<div className="mt-8 space-y-4">
					{visible.map((item) => item.kind === 'document'
						? <DocumentPublication key={`${item.kind}-${item.id}`} item={item} />
						: <article key={`${item.kind}-${item.id}`} className="rounded-2xl border border-cyan-100 bg-white p-6 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
							<div className="flex items-start justify-between gap-4"><span className="grid h-12 w-12 place-items-center rounded-xl bg-cyan-50 text-cyan-800"><Megaphone size={22} /></span><span className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-bold capitalize text-slate-600">{item.category}</span></div>
							<h2 className="mt-5 font-display text-xl font-bold text-[#17333d]">{item.title}</h2>
							{item.body && <p className="mt-3 whitespace-pre-line text-sm leading-7 text-slate-600">{item.body}</p>}
							<time className="mt-5 block border-t border-slate-100 pt-4 text-xs text-slate-500">{formatDate(item.publishedAt)}</time>
						</article>)}
				</div>
				{!visible.length && <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-20 text-center text-sm text-slate-500">No publications match your search.</div>}
			</section>
		</main>
		<ClientFooter onLogin={onLogin} onNavigate={onNavigate} />
	</div>;
}

function DocumentPublication({ item }) {
	return <article className="document-publication flex flex-col gap-4 rounded-2xl border-2 border-slate-200 bg-white p-4 shadow-sm transition hover:border-cyan-200 hover:shadow-md sm:flex-row sm:items-center sm:gap-5 sm:px-6 sm:py-4">
		<div className="grid h-16 w-16 shrink-0 place-items-center rounded-full bg-[#064b91] text-white"><FileText size={34} strokeWidth={1.8} /></div>
		<div className="min-w-0 flex-1">
			<div className="flex flex-wrap items-center gap-x-3 gap-y-2">
				<h2 className="break-words text-base font-bold leading-6 text-[#064b91] sm:text-lg">{item.title}</h2>
				<a href={item.storageKey} target="_blank" rel="noreferrer" aria-label={`Download ${item.title}`} title={`Download ${item.title}`} className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-[#064b91] transition hover:bg-cyan-50" download><Download size={21} /></a>
			</div>
			<div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold text-slate-500">
				<span className="capitalize">{item.documentType || item.category || 'Document'}</span>
				{item.mimeType && <span>{item.mimeType}</span>}
			</div>
		</div>
		<div className="flex shrink-0 items-center justify-between gap-4 border-t border-slate-100 pt-3 text-right text-sm text-[#064b91] sm:min-w-40 sm:flex-col sm:items-end sm:justify-center sm:border-0 sm:pt-0">
			<span className="font-semibold">Size: {formatFileSize(item.fileSize)}</span>
			<time>{formatDate(item.publishedAt)}</time>
		</div>
	</article>;
}

function formatFileSize(value) {
	const bytes = Number(value || 0);
	if (!bytes) return 'Size unavailable';
	if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
	return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(value) {
	if (!value) return 'Date unavailable';
	const date = new Date(value);
	return Number.isNaN(date.getTime()) ? 'Date unavailable' : date.toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' });
}
