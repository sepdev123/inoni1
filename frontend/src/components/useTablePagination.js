import { useState } from 'react';

export default function useTablePagination(totalRows) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const pageCount = Math.max(1, Math.ceil(totalRows / pageSize));
  const currentPage = Math.min(page, pageCount);

  return {
    currentPage,
    pageCount,
    pageSize,
    startIndex: (currentPage - 1) * pageSize,
    endIndex: currentPage * pageSize,
    totalRows,
    goToPage: (nextPage) => setPage(Math.max(1, Math.min(nextPage, pageCount))),
    changePageSize: (nextPageSize) => {
      setPageSize(Number(nextPageSize));
      setPage(1);
    },
  };
}
