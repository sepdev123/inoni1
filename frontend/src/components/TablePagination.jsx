import { ChevronLeft, ChevronRight } from 'lucide-react';

export default function TablePaginationControls({ pagination }) {
  const { currentPage, pageCount, pageSize, totalRows, goToPage, changePageSize } = pagination;

  return <footer className="inoni-table-pagination flex min-h-[68px] flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-white px-4 py-3 text-sm text-slate-600 sm:px-5">
    <div className="flex items-center gap-4">
      <span aria-live="polite">Page {currentPage} of {pageCount} — {totalRows} total</span>
      <label className="flex items-center gap-2">
        <span className="sr-only">Rows per page</span>
        <select aria-label="Rows per page" value={pageSize} onChange={(event) => changePageSize(event.target.value)} className="h-10 min-w-[112px] rounded-lg border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 outline-none transition focus:border-[#1f527d] focus:ring-4 focus:ring-[#1f527d]/10">
          {[10, 25, 50, 100].map((size) => <option key={size} value={size}>{size} / page</option>)}
        </select>
      </label>
    </div>
    <div className="flex items-center gap-2">
      <button type="button" aria-label="Previous page" disabled={currentPage <= 1} onClick={() => goToPage(currentPage - 1)} className="grid h-10 w-10 place-items-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:border-[#1f527d]/30 hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-40"><ChevronLeft size={18} /></button>
      <button type="button" aria-label="Next page" disabled={currentPage >= pageCount} onClick={() => goToPage(currentPage + 1)} className="grid h-10 w-10 place-items-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:border-[#1f527d]/30 hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-40"><ChevronRight size={18} /></button>
    </div>
  </footer>;
}
