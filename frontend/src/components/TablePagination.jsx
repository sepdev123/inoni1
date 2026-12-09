import { ChevronLeft, ChevronRight } from 'lucide-react';

export default function TablePaginationControls({ pagination }) {
  const { currentPage, pageCount, pageSize, totalRows, goToPage, changePageSize } = pagination;

  return <footer className="inoni-table-pagination flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-500 sm:px-4">
    <div className="flex items-center gap-3">
      <span aria-live="polite">Page {currentPage} of {pageCount} — {totalRows} total</span>
      <label className="flex items-center gap-2">
        <span className="sr-only">Rows per page</span>
        <select aria-label="Rows per page" value={pageSize} onChange={(event) => changePageSize(event.target.value)} className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 outline-none focus:border-[#1f527d]">
          {[10, 25, 50, 100].map((size) => <option key={size} value={size}>{size} / page</option>)}
        </select>
      </label>
    </div>
    <div className="flex items-center gap-1">
      <button type="button" aria-label="Previous page" disabled={currentPage <= 1} onClick={() => goToPage(currentPage - 1)} className="grid h-8 w-8 place-items-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-40"><ChevronLeft size={16} /></button>
      <button type="button" aria-label="Next page" disabled={currentPage >= pageCount} onClick={() => goToPage(currentPage + 1)} className="grid h-8 w-8 place-items-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-40"><ChevronRight size={16} /></button>
    </div>
  </footer>;
}
