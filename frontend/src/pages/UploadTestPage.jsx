import UploadTestSidebar from '../components/UploadTestSidebar';
import { ArrowLeft, ClipboardCheck, Sparkles } from 'lucide-react';

export default function UploadTestPage({ t, onBack }) {
    return (
        <main className="mx-auto w-full max-w-[1500px] space-y-5 px-3 py-4 sm:space-y-6 sm:px-6 sm:py-6 lg:px-8">
            <button type="button" onClick={onBack} className="inline-flex min-h-10 items-center gap-2 rounded-xl px-3 text-sm font-bold text-slate-600 transition hover:bg-white hover:text-cyan-800">
                <ArrowLeft size={17} /> Back to dashboard
            </button>
            <header className="relative isolate overflow-hidden rounded-3xl bg-gradient-to-br from-[#17333d] via-[#175365] to-[#168594] p-5 text-white shadow-xl shadow-cyan-950/10 sm:p-8">
                <div className="pointer-events-none absolute -right-12 -top-16 -z-10 h-56 w-56 rounded-full border-[30px] border-white/5 sm:h-72 sm:w-72" />
                <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
                    <div className="max-w-3xl">
                        <p className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.18em] text-teal-100">
                            <Sparkles size={13} /> Teacher assessments
                        </p>
                        <h1 className="mt-3 font-display text-2xl font-bold tracking-tight sm:text-3xl lg:text-4xl">Upload test</h1>
                        <p className="mt-2 max-w-2xl text-sm leading-6 text-cyan-50/85 sm:text-base">
                            Create a test, add questions, review the paper, and prepare it for your class.
                        </p>
                    </div>
                    <div className="hidden rounded-2xl border border-white/15 bg-white/10 p-4 sm:block">
                        <ClipboardCheck size={27} className="text-teal-100" />
                    </div>
                </div>
            </header>
            <UploadTestSidebar t={t} onClose={onBack} fullPage />
        </main>
    );
}
