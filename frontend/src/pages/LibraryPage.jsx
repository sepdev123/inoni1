import { useCallback, useEffect, useState } from 'react';
import { BookOpen, Boxes, ChartNoAxesCombined, CircleDollarSign, Library, Plus, RefreshCw } from 'lucide-react';
import api from '../lib/api';
import DigitalLibraryPage from './DigitalLibraryPage';

const managers = ['admin', 'super_admin', 'school_admin', 'school_director', 'dos', 'librarian'];
const managementSections = [
  ['library', 'Dashboard'], ['library-books', 'Book catalog'], ['library-categories', 'Categories'],
  ['library-copies', 'Copies & inventory'], ['library-members', 'Members'], ['library-loans', 'Loans & returns'],
  ['library-returns', 'Returns history'], ['library-reservations', 'Reservations'], ['library-overdue', 'Overdue loans'],
  ['library-lost-damaged', 'Lost / damaged'], ['library-authors', 'Authors'], ['library-publishers', 'Publishers'],
  ['library-fines', 'Fines & payments'], ['library-digital', 'Digital library'], ['library-reports', 'Reports'], ['library-settings', 'Settings'],
];
const basicSections = [
  ['library', 'Dashboard'], ['library-books', 'Book catalog'], ['library-loans', 'My loans'],
  ['library-reservations', 'Reservations'], ['library-digital', 'Digital library'],
];
const fieldClass = 'mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-100';

function Metric({ label, value, icon: Icon, color }) {
  return <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
    <span className={`grid h-10 w-10 place-items-center rounded-xl ${color}`}><Icon size={19} /></span>
    <p className="mt-4 text-sm font-medium text-slate-500">{label}</p>
    <p className="mt-1 text-2xl font-bold text-slate-800">{Number(value || 0).toLocaleString()}</p>
  </div>;
}

function Table({ columns, rows, empty = 'No records found.' }) {
  return <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
    <table className="w-full min-w-[640px] border-collapse text-left text-sm">
      <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500"><tr>{columns.map((column) => <th key={column} className="px-4 py-3 font-bold">{column}</th>)}</tr></thead>
      <tbody className="divide-y divide-slate-100">{rows.length ? rows.map((row) => <tr key={row.key} className="hover:bg-slate-50/70">{row.cells.map((cell, index) => <td key={index} className="px-4 py-3.5 text-slate-700">{cell}</td>)}</tr>) : <tr><td colSpan={columns.length} className="px-4 py-10 text-center text-slate-400">{empty}</td></tr>}</tbody>
    </table>
  </div>;
}

export default function LibraryPage({ user, initialSection = 'library' }) {
  const isManager = managers.includes(user?.role);
  const sections = isManager ? managementSections : user?.role === 'accountant'
    ? [['library', 'Dashboard'], ['library-fines', 'Fines & payments'], ['library-reports', 'Reports']]
    : basicSections;
  const [section, setSection] = useState(initialSection);
  const [data, setData] = useState({});
  const [search, setSearch] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      if (section === 'library') {
        const { data: result } = await api.get('/library/dashboard');
        setData(result);
      } else if (section === 'library-books' || section === 'library-authors' || section === 'library-publishers') {
        const requests = [api.get('/library/books', { params: { search } })];
        if (section === 'library-books') requests.push(api.get('/library/categories'));
        const results = await Promise.all(requests);
        setData({ ...results[0].data, categories: results[1]?.data.categories || [] });
      } else if (section === 'library-categories') {
        const { data: result } = await api.get('/library/categories');
        setData(result);
      } else if (section === 'library-copies') {
        const [{ data: copies }, { data: books }] = await Promise.all([api.get('/library/copies'), api.get('/library/books')]);
        setData({ ...copies, books: books.books || [] });
      } else if (section === 'library-members') {
        const { data: result } = await api.get('/library/members', { params: { search } });
        setData(result);
      } else if (['library-loans', 'library-overdue', 'library-returns', 'library-lost-damaged'].includes(section)) {
        const requests = [api.get('/library/loans', { params: { search } })];
        if (isManager) requests.push(api.get('/library/members'), api.get('/library/copies'));
        const results = await Promise.all(requests);
        setData({ ...results[0].data, members: results[1]?.data.members || [], copies: results[2]?.data.copies || [] });
      } else if (section === 'library-reservations') {
        const requests = [api.get('/library/reservations')];
        if (isManager) requests.push(api.get('/library/books'), api.get('/library/members'));
        const results = await Promise.all(requests);
        setData({ ...results[0].data, books: results[1]?.data.books || [], members: results[2]?.data.members || [] });
      } else if (section === 'library-fines') {
        const { data: result } = await api.get('/library/fines');
        setData(result);
      } else if (section === 'library-settings') {
        const { data: result } = await api.get('/library/settings');
        setData(result);
      } else if (section === 'library-reports') {
        const { data: result } = await api.get('/library/reports');
        setData(result);
      }
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to load library information.');
    }
  }, [isManager, search, section]);

  useEffect(() => { void load(); }, [load, refreshKey]);

  const submit = async (event, endpoint, method = 'post', transform = (form) => Object.fromEntries(form.entries())) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const values = transform(form);
    try {
      await api[method](endpoint, values);
      formElement.reset();
      setRefreshKey((value) => value + 1);
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to save the library record.');
    } finally {
      setSaving(false);
    }
  };

  const payFine = async (event, fineId) => {
    const handler = (form) => ({
      amount: Number(form.get('amount')),
      method: form.get('method'),
      referenceNumber: form.get('referenceNumber'),
    });
    await submit(event, `/library/fines/${fineId}/payments`, 'post', handler);
  };

  const returnLoan = async (id) => {
    const condition = window.prompt('Return condition: good, damaged, or lost', 'good');
    if (!['good', 'damaged', 'lost'].includes(condition)) {
      if (condition !== null) setError('Choose good, damaged, or lost as the return condition.');
      return;
    }
    const damageNote = condition === 'good' ? '' : window.prompt('Add a note about the damage or loss', '') || '';
    try {
      await api.post(`/library/loans/${id}/return`, { condition, damageNote });
      setRefreshKey((value) => value + 1);
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to return this book.');
    }
  };

  const tabLabel = sections.find(([id]) => id === section)?.[1] || 'Library';
  const books = data.books || [];
  const loans = section === 'library-overdue'
    ? (data.loans || []).filter((loan) => loan.isOverdue || loan.isoverdue)
    : section === 'library-returns'
      ? (data.loans || []).filter((loan) => loan.returnedAt || loan.returnedat)
      : section === 'library-lost-damaged'
        ? (data.loans || []).filter((loan) => ['lost', 'damaged'].includes(loan.returnCondition || loan.return_condition))
        : data.loans || [];
  const input = (name, label, options = {}) => {
    const snakeName = name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
    const settingValue = data.settings?.[name] ?? data.settings?.[snakeName];
    return <label key={name} className="block text-xs font-semibold text-slate-600">{label}<input name={name} required={options.required} type={options.type || 'text'} min={options.min} maxLength={options.maxLength} defaultValue={settingValue ?? ''} placeholder={options.placeholder || ''} className={fieldClass} /></label>;
  };
  const select = (name, label, options, required = true) => <label key={name} className="block text-xs font-semibold text-slate-600">{label}<select name={name} required={required} className={fieldClass}><option value="">Choose {label.toLowerCase()}</option>{options.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}</select></label>;
  const formButton = (label) => <button disabled={saving} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-cyan-800 px-4 py-2 text-sm font-bold text-white transition hover:bg-cyan-900 disabled:opacity-60"><Plus size={16} />{saving ? 'Saving...' : label}</button>;

  return <main className="min-h-full bg-[#f5f8fb] px-4 py-6 sm:px-6 lg:px-8">
    <div className="mx-auto max-w-7xl space-y-6">
      <header className="overflow-hidden rounded-3xl bg-gradient-to-br from-[#143644] via-[#14576a] to-[#138394] p-6 text-white shadow-lg sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4"><span className="grid h-14 w-14 place-items-center rounded-2xl bg-white/10 text-cyan-100"><Library size={28} /></span><div><p className="text-xs font-bold uppercase tracking-[0.2em] text-cyan-200">School resources</p><h1 className="mt-1 text-3xl font-bold">Library</h1><p className="mt-1 text-sm text-cyan-50/80">Books, borrowing, digital resources and library operations.</p></div></div>
          <button type="button" onClick={() => setRefreshKey((value) => value + 1)} className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-2.5 text-sm font-bold hover:bg-white/20"><RefreshCw size={15} />Refresh</button>
        </div>
      </header>

      <nav aria-label="Library sections" className="flex gap-2 overflow-x-auto rounded-2xl border border-slate-200 bg-white p-2 shadow-sm">
        {sections.map(([id, label]) => <button key={id} type="button" onClick={() => { setSection(id); setSearch(''); }} className={`shrink-0 rounded-xl px-4 py-2.5 text-xs font-bold transition ${section === id ? 'bg-cyan-800 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'}`}>{label}</button>)}
      </nav>

      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}
      {section === 'library-digital' ? <DigitalLibraryPage user={user} embedded /> : <>
        {['library-books', 'library-authors', 'library-publishers', 'library-members', 'library-loans', 'library-overdue', 'library-returns', 'library-lost-damaged'].includes(section) && <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={`Search ${tabLabel.toLowerCase()}...`} className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm outline-none focus:border-cyan-500 sm:max-w-md" />}

        {section === 'library' && <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Metric label="Book titles" value={data.stats?.totalbooks ?? data.stats?.totalBooks} icon={BookOpen} color="bg-blue-50 text-blue-700" />
            <Metric label="Available copies" value={data.stats?.availablecopies ?? data.stats?.availableCopies} icon={Boxes} color="bg-emerald-50 text-emerald-700" />
            <Metric label="Overdue loans" value={data.stats?.overdueloans ?? data.stats?.overdueLoans} icon={ChartNoAxesCombined} color="bg-amber-50 text-amber-700" />
            <Metric label="Outstanding fines" value={data.stats?.outstandingfines ?? data.stats?.outstandingFines} icon={CircleDollarSign} color="bg-violet-50 text-violet-700" />
          </div>
          <div className="grid gap-5 lg:grid-cols-2">
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h2 className="font-bold text-slate-800">Most borrowed books</h2><div className="mt-4 space-y-3">{(data.topBooks || []).map((book) => <div key={book.id} className="flex justify-between gap-4 rounded-xl bg-slate-50 px-4 py-3 text-sm"><span className="font-semibold text-slate-700">{book.title}</span><span className="text-slate-500">{book.borrowcount ?? book.borrowCount} loans</span></div>)}{!data.topBooks?.length && <p className="py-5 text-sm text-slate-400">No borrowing activity yet.</p>}</div></section>
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h2 className="font-bold text-slate-800">Recent loans</h2><div className="mt-4 space-y-3">{(data.recentLoans || []).map((loan) => <div key={loan.id} className="flex justify-between gap-4 rounded-xl bg-slate-50 px-4 py-3 text-sm"><span className="font-semibold text-slate-700">{loan.title} <small className="block font-normal text-slate-500">{loan.memberName}</small></span><span className="text-slate-500">Due {String(loan.dueAt || '').slice(0, 10)}</span></div>)}{!data.recentLoans?.length && <p className="py-5 text-sm text-slate-400">No loans recorded yet.</p>}</div></section>
          </div>
        </>}

        {section === 'library-books' && <>
          {isManager && <form onSubmit={(event) => submit(event, '/library/books')} className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:grid-cols-2 lg:grid-cols-4">
            {input('title', 'Book title', { required: true, maxLength: 180 })}{input('author', 'Author', { required: true, maxLength: 140 })}{input('isbn', 'ISBN')}{input('publisher', 'Publisher')}
            {input('subject', 'Subject')}{select('categoryId', 'Category', (data.categories || []).map((category) => ({ id: category.id, label: category.name })), false)}{input('quantity', 'Copies to add', { type: 'number', min: 0 })}{input('shelf', 'Shelf')}
            <div className="sm:col-span-2 lg:col-span-4">{formButton('Add book')}</div>
          </form>}
          <Table columns={['Title', 'Author', 'Category / subject', 'Available', 'Total copies', 'Shelf', ...(isManager ? ['Actions'] : [])]} rows={books.map((book) => ({ key: book.id, cells: [<b key="title">{book.title}</b>, book.author, book.category || book.subject || '—', book.availablequantity ?? book.availableQuantity, book.quantity, book.shelf || '—', ...(isManager ? [<div key="actions" className="flex gap-2"><button type="button" onClick={async () => { const title = window.prompt('Edit book title', book.title); if (!title?.trim()) return; try { await api.patch(`/library/books/${book.id}`, { isbn: book.isbn, title: title.trim(), subtitle: book.subtitle, author: book.author, publisher: book.publisher, publicationYear: book.publicationYear, edition: book.edition, subject: book.subject, categoryId: book.categoryId, language: book.language, description: book.description, shelf: book.shelf, rackNumber: book.rackNumber, location: book.location, purchasedOn: book.purchasedOn, purchasePrice: book.purchasePrice, condition: book.condition }); setRefreshKey((value) => value + 1); } catch (requestError) { setError(requestError.response?.data?.error || 'Unable to update the book.'); } }} className="rounded-lg bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-700">Edit title</button><button type="button" onClick={async () => { if (!window.confirm(`Archive ${book.title}?`)) return; try { await api.delete(`/library/books/${book.id}`); setRefreshKey((value) => value + 1); } catch (requestError) { setError(requestError.response?.data?.error || 'Unable to archive the book.'); } }} className="rounded-lg bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700">Archive</button></div>] : [])] }))} />
        </>}

        {(section === 'library-authors' || section === 'library-publishers') && <Table columns={[section === 'library-authors' ? 'Author' : 'Publisher', 'Books in catalog']} rows={Array.from(new Map(books.filter((book) => section === 'library-authors' ? book.author : book.publisher).map((book) => { const name = section === 'library-authors' ? book.author : book.publisher; return [name, (books.filter((item) => (section === 'library-authors' ? item.author : item.publisher) === name).length)]; }))).map(([name, count]) => ({ key: name, cells: [<b key="name">{name}</b>, count] }))} />}

        {section === 'library-categories' && <div className="space-y-4">
          <form onSubmit={(event) => submit(event, '/library/categories')} className="flex flex-wrap items-end gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            {input('name', 'Category name', { required: true, maxLength: 120 })}{input('description', 'Description')}
            {formButton('Add category')}
          </form>
          <Table columns={['Category', 'Description', 'Books', ...(isManager ? ['Actions'] : [])]} rows={(data.categories || []).map((item) => ({ key: item.id, cells: [<b key="name">{item.name}</b>, item.description || '—', item.bookcount ?? item.bookCount ?? 0, ...(isManager ? [<div key="actions" className="flex gap-2"><button type="button" onClick={async () => { const name = window.prompt('Edit category name', item.name); if (!name?.trim()) return; try { await api.patch(`/library/categories/${item.id}`, { name: name.trim(), description: item.description || '' }); setRefreshKey((value) => value + 1); } catch (requestError) { setError(requestError.response?.data?.error || 'Unable to update category.'); } }} className="rounded-lg bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-700">Edit</button><button type="button" onClick={async () => { if (!window.confirm(`Delete ${item.name}?`)) return; try { await api.delete(`/library/categories/${item.id}`); setRefreshKey((value) => value + 1); } catch (requestError) { setError(requestError.response?.data?.error || 'Unable to delete category.'); } }} className="rounded-lg bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700">Delete</button></div>] : [])] }))} />
        </div>}

        {section === 'library-copies' && <div className="space-y-4">
          <form onSubmit={(event) => submit(event, '/library/copies')} className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:grid-cols-2 lg:grid-cols-4">
            {select('bookId', 'Book', (data.books || []).map((book) => ({ id: book.id, label: book.title })))}
            {input('copyCode', 'Copy code')}{input('barcode', 'Barcode')}{input('shelf', 'Shelf')}
            <div className="sm:col-span-2 lg:col-span-4">{formButton('Add copy')}</div>
          </form>
          <Table columns={['Copy code', 'Book', 'Barcode', 'Condition', 'Status', 'Shelf']} rows={(data.copies || []).map((copy) => ({ key: copy.id, cells: [copy.copyCode, copy.title, copy.barcode || '—', copy.condition, copy.status, copy.shelf || '—'] }))} />
        </div>}

        {section === 'library-members' && <Table columns={['Member', 'Type', 'Membership #', 'Class', 'Active loans', 'Overdue', ...(isManager ? ['Borrowing', 'Actions'] : [])]} rows={(data.members || []).map((member) => ({ key: member.id, cells: [<b key="name">{member.fullName}</b>, member.memberType, member.membershipNumber, member.className || '—', member.activeLoans, member.overdueLoans, ...(isManager ? [member.borrowingEnabled ? 'Enabled' : 'Disabled', <div key="actions" className="flex gap-2"><button type="button" onClick={async () => { const borrowingLimit = window.prompt('Borrowing limit', member.borrowingLimit); if (borrowingLimit === null) return; try { await api.patch(`/library/members/${member.id}`, { borrowingLimit: Number(borrowingLimit), borrowingEnabled: !member.borrowingEnabled }); setRefreshKey((value) => value + 1); } catch (requestError) { setError(requestError.response?.data?.error || 'Unable to update member.'); } }} className="rounded-lg bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-700">{member.borrowingEnabled ? 'Disable' : 'Enable'} / Limit</button></div>] : [])] }))} />}

        {['library-loans', 'library-overdue', 'library-returns', 'library-lost-damaged'].includes(section) && <div className="space-y-4">
          {isManager && <form onSubmit={(event) => submit(event, '/library/loans')} className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:grid-cols-2 lg:grid-cols-4">
            {select('memberId', 'Member', (data.members || []).map((member) => ({ id: member.id, label: `${member.fullName} · ${member.membershipNumber}` })))}
            {select('copyId', 'Available copy', (data.copies || []).filter((copy) => copy.status === 'available').map((copy) => ({ id: copy.id, label: `${copy.title} · ${copy.copyCode}` })))}
            {input('dueAt', 'Due date', { type: 'date' })}{input('notes', 'Notes')}
            <div className="sm:col-span-2 lg:col-span-4">{formButton('Check out book')}</div>
          </form>}
          <Table columns={['Loan', 'Book', 'Borrower', 'Issued', 'Due date', 'Status', 'Action']} rows={loans.map((loan) => ({ key: loan.id, cells: [loan.loanCode, <b key="book">{loan.title}</b>, loan.memberName || '—', String(loan.issuedAt || '').slice(0, 10), String(loan.dueAt || '').slice(0, 10), loan.isOverdue || loan.isoverdue ? 'Overdue' : loan.status, isManager && !(loan.returnedAt || loan.returnedat) ? <button key="return" onClick={() => void returnLoan(loan.id)} className="rounded-lg bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700 hover:bg-emerald-100">Return</button> : '—'] }))} />
        </div>}

        {section === 'library-reservations' && <div className="space-y-4">
          {isManager && <form onSubmit={(event) => submit(event, '/library/reservations')} className="flex flex-wrap items-end gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            {select('bookId', 'Book', (data.books || []).map((book) => ({ id: book.id, label: `${book.title} (${book.availableQuantity} available)` })))}
            {select('memberId', 'Member', (data.members || []).map((member) => ({ id: member.id, label: `${member.fullName} · ${member.membershipNumber}` })))}
            {formButton('Create reservation')}
          </form>}
          <Table columns={['Book', 'Member', 'Reserved', 'Expires', 'Status', 'Action']} rows={(data.reservations || []).map((reservation) => ({ key: reservation.id, cells: [<b key="book">{reservation.title}</b>, reservation.memberName || 'You', String(reservation.reservedAt || '').slice(0, 10), String(reservation.expiresAt || '').slice(0, 10), reservation.status, ['pending', 'ready'].includes(reservation.status) ? <button key="cancel" type="button" onClick={async () => { try { await api.patch(`/library/reservations/${reservation.id}/cancel`); setRefreshKey((value) => value + 1); } catch (requestError) { setError(requestError.response?.data?.error || 'Unable to cancel reservation.'); } }} className="rounded-lg bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700">Cancel</button> : '—'] }))} />
        </div>}

        {section === 'library-fines' && <Table columns={['Borrower', 'Book', 'Reason', 'Fine', 'Paid', 'Balance', 'Record payment']} rows={(data.fines || []).map((fine) => ({ key: fine.id, cells: [fine.memberName, fine.title, fine.reason, fine.amount, fine.paidAmount, fine.balance, <form key="pay" onSubmit={(event) => void payFine(event, fine.id)} className="flex min-w-[290px] gap-2"><input name="amount" type="number" min="0.01" max={fine.balance} step="0.01" required placeholder="Amount" className="w-24 rounded-lg border border-slate-200 px-2 py-1.5" /><select name="method" required className="rounded-lg border border-slate-200 px-2 py-1.5"><option value="">Method</option><option>Cash</option><option>Mobile money</option><option>Bank</option></select><input name="referenceNumber" placeholder="Reference" className="w-24 rounded-lg border border-slate-200 px-2 py-1.5" /><button className="rounded-lg bg-cyan-800 px-3 py-1.5 text-xs font-bold text-white">Pay</button></form>] }))} />}

        {section === 'library-reports' && <div className="space-y-5">
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h2 className="mb-4 font-bold text-slate-800">Loan history</h2><Table columns={['Loan', 'Book', 'Member', 'Issued', 'Due', 'Status']} rows={(data.loans || []).map((loan) => ({ key: loan.id, cells: [loan.loanCode, loan.title, loan.memberName || '—', String(loan.issuedAt || '').slice(0, 10), String(loan.dueAt || '').slice(0, 10), loan.status] }))} /></section>
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h2 className="mb-4 font-bold text-slate-800">Recent activity</h2><Table columns={['Action', 'Record', 'User', 'Date']} rows={(data.activity || []).map((item) => ({ key: item.id, cells: [item.action.replaceAll('_', ' '), `${item.entityType} ${item.entityId || ''}`, item.actor || '—', String(item.createdAt || '').slice(0, 16)] }))} /></section>
        </div>}

        {section === 'library-settings' && data.settings && <form onSubmit={(event) => submit(event, '/library/settings', 'put', (form) => Object.fromEntries([...form.entries()].map(([key, value]) => [key, ['libraryName', 'openingHours'].includes(key) ? value : Number(value)])))} className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:grid-cols-2 lg:grid-cols-3">
          {input('libraryName', 'Library name', { required: true, maxLength: 160 })}{input('openingHours', 'Opening hours', { required: true, maxLength: 180 })}
          {input('loanDays', 'Loan period (days)', { type: 'number', min: 0 })}{input('studentBorrowingLimit', 'Student borrowing limit', { type: 'number', min: 0 })}
          {input('teacherBorrowingLimit', 'Teacher borrowing limit', { type: 'number', min: 0 })}{input('maxRenewals', 'Maximum renewals', { type: 'number', min: 0 })}
          {input('finePerDay', 'Fine per day', { type: 'number', min: 0 })}{input('gracePeriodDays', 'Grace period (days)', { type: 'number', min: 0 })}
          {input('maximumFine', 'Maximum fine', { type: 'number', min: 0 })}{input('lostDamageCharge', 'Lost / damage charge', { type: 'number', min: 0 })}
          {input('reservationDays', 'Reservation period (days)', { type: 'number', min: 0 })}
          <div className="sm:col-span-2 lg:col-span-3">{formButton('Save settings')}</div>
        </form>}
      </>}
    </div>
  </main>;
}
