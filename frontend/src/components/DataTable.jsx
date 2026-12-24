import { useState } from 'react';
import { Eye, Inbox } from 'lucide-react';
import RecordDetailsModal from './RecordDetailsModal';
import TablePaginationControls from './TablePagination';
import useTablePagination from './useTablePagination';

function isActionColumn(column) {
  return ['action', 'actions'].includes(String(column.key).toLowerCase())
    || /^actions?$/i.test(String(column.label || '').trim());
}

export default function DataTable({ columns = [], rows = [], emptyLabel = 'No records to display.', largeText = false, headerGroups = [], showRowActions = true, getRowClassName }) {
  const [selectedRow, setSelectedRow] = useState(null);
  const pagination = useTablePagination(rows.length);
  const hasActionColumn = columns.some(isActionColumn);
  const displayColumns = showRowActions && !hasActionColumn
    ? [...columns, { key: '__record_actions', label: 'Actions' }]
    : columns;
  const displayGroups = showRowActions && !hasActionColumn && headerGroups.length
    ? headerGroups.map((group, index) => index === headerGroups.length - 1 ? { ...group, colSpan: group.colSpan + 1 } : group)
    : headerGroups;
  const visibleRows = rows.slice(pagination.startIndex, pagination.endIndex);

  const renderRowActions = (row) => <button
    type="button"
    title="View complete record"
    aria-label="View complete record"
    onClick={() => setSelectedRow(row)}
    className="inline-grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-500 transition hover:bg-blue-50 hover:text-[#1f527d] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1f527d]"
  ><Eye size={16} /></button>;

  return <>
    <div className="inoni-data-table overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="inoni-data-table-scroll overflow-x-auto">
        <table className={`min-w-full text-left ${largeText ? 'text-sm' : 'text-xs'}`}>
          <thead className="bg-[#1f527d] text-white">
            {displayGroups.length > 0 && <tr>{displayGroups.map((group) => <th className={`whitespace-nowrap px-4 py-3 text-center text-[10px] font-bold uppercase tracking-wide text-white ${group.className || ''}`} colSpan={group.colSpan} key={group.label} scope="colgroup">{group.label}</th>)}</tr>}
            <tr>{displayColumns.map((column) => <th className={`whitespace-nowrap px-4 py-3 text-[10px] font-bold uppercase tracking-wide text-white ${isActionColumn(column) ? 'text-center' : ''}`} key={column.key} scope="col">{column.label}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {visibleRows.length ? visibleRows.map((row, index) => <tr className={`transition-colors odd:bg-white even:bg-slate-50 hover:bg-blue-50/70 ${getRowClassName?.(row) || ''}`} key={row.id ?? row.uuid ?? pagination.startIndex + index}>
              {displayColumns.map((column) => <td className={`whitespace-nowrap px-4 py-3 text-slate-700 ${isActionColumn(column) ? 'text-center' : ''}`} key={column.key}>
                {column.key === '__record_actions'
                  ? renderRowActions(row)
                  : showRowActions && hasActionColumn && isActionColumn(column)
                    ? <div className="flex items-center justify-center gap-1.5">
                      {column.render ? column.render(row) : row[column.key] ?? '-'}
                      {renderRowActions(row)}
                    </div>
                    : column.render ? column.render(row) : row[column.key] ?? '-'}
              </td>)}
            </tr>) : <tr><td colSpan={displayColumns.length} className={`px-5 text-center text-slate-400 ${largeText ? 'py-16 text-sm' : 'py-14 text-xs'}`}><Inbox className="mx-auto mb-2 text-slate-300" size={25} /><span>{emptyLabel}</span></td></tr>}
          </tbody>
        </table>
      </div>
      <TablePaginationControls pagination={pagination} />
    </div>
    {selectedRow && <RecordDetailsModal row={selectedRow} columns={columns} onClose={() => setSelectedRow(null)} />}
  </>;
}
