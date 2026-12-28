import { useCallback, useEffect, useState } from 'react';
import { ArrowDownToLine, ArrowLeft, BookOpen, FileText, Library, UploadCloud, X } from 'lucide-react';
import api from '../lib/api';

const emptyForm = { title: '', author: '', subject: '' };

export default function DigitalLibraryPage({ user, onBack, embedded = false }) {
  const [books, setBooks] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [file, setFile] = useState(null);
  const [fileInputKey, setFileInputKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [downloadingId, setDownloadingId] = useState(null);
  const [readingBook, setReadingBook] = useState(null);
  const [openingBookId, setOpeningBookId] = useState(null);
  const [error, setError] = useState('');

  const loadBooks = useCallback(async () => {
    try {
      const { data } = await api.get('/library/digital-books');
      setBooks(data.books || []);
      setError('');
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to load digital books.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(loadBooks);
  }, [loadBooks]);

  useEffect(() => () => {
    if (readingBook?.fileUrl) URL.revokeObjectURL(readingBook.fileUrl);
  }, [readingBook]);

  const openBook = async (book) => {
    setOpeningBookId(book.id);
    setError('');
    try {
      const { data } = await api.get(`/library/digital-books/${book.id}/file`, { responseType: 'blob' });
      const fileUrl = URL.createObjectURL(new Blob([data], { type: 'application/pdf' }));
      setReadingBook({ ...book, fileUrl });
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to open this book.');
    } finally {
      setOpeningBookId(null);
    }
  };

  const closeBook = () => setReadingBook(null);

  const submit = async (event) => {
    event.preventDefault();
    if (!file) {
      setError('Choose a PDF book to upload.');
      return;
    }

    setSaving(true);
    setError('');
    const payload = new FormData();
    payload.append('title', form.title);
    payload.append('author', form.author);
    payload.append('subject', form.subject);
    payload.append('file', file);
    try {
      await api.post('/library/digital-books', payload, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setForm(emptyForm);
      setFile(null);
      setFileInputKey((key) => key + 1);
      await loadBooks();
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to upload this book.');
    } finally {
      setSaving(false);
    }
  };

  const download = async (book) => {
    setDownloadingId(book.id);
    setError('');
    try {
      const { data } = await api.get(`/library/digital-books/${book.id}/file`, { responseType: 'blob' });
      const fileUrl = URL.createObjectURL(data);
      const link = document.createElement('a');
      link.href = fileUrl;
      const safeTitle = book.title
        .replace(/[<>:"/\\|?*]/g, '')
        .split('')
        .filter((character) => character.charCodeAt(0) >= 32)
        .join('')
        .trim() || 'digital-book';
      link.download = `${safeTitle}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(fileUrl), 1000);
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to download this book.');
    } finally {
      setDownloadingId(null);
    }
  };

  if (readingBook) {
    return <main className="digital-library-page flex min-h-[calc(100vh-8rem)] flex-col bg-[#f4f5f3] px-4 py-5 text-slate-800 sm:px-6 lg:px-8">
      <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-violet-50 text-violet-700"><BookOpen size={20} /></span>
            <div className="min-w-0"><h1 className="truncate font-display text-lg font-bold text-slate-900">{readingBook.title}</h1><p className="truncate text-xs text-slate-500">By {readingBook.author}{readingBook.subject ? ` · ${readingBook.subject}` : ''}</p></div>
          </div>
          <button type="button" onClick={closeBook} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 px-4 py-2 text-sm font-bold text-slate-700 transition hover:bg-slate-50"><X size={16} />Close book</button>
        </div>
        <iframe title={`Read ${readingBook.title}`} src={readingBook.fileUrl} className="min-h-[70vh] flex-1 rounded-2xl border border-slate-300 bg-white shadow-sm" />
      </div>
    </main>;
  }

  return <div className="digital-library-page min-h-screen bg-[#f4f5f3] px-4 py-6 text-slate-800 sm:px-6 lg:px-8">
    <div className="mx-auto max-w-6xl space-y-6">
      {!embedded && <button type="button" onClick={onBack} className="inline-flex min-h-10 items-center gap-2 rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-slate-700 shadow-sm transition hover:border-cyan-300 hover:text-cyan-800">
        <ArrowLeft size={16} />Back to programs
      </button>}

      <header className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#17333d] via-[#175365] to-[#168594] p-6 text-white shadow-xl sm:p-8">
        <div className="pointer-events-none absolute -right-12 -top-16 h-56 w-56 rounded-full border-[34px] border-white/5" />
        <div className="relative flex items-center gap-4">
          <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl border border-white/15 bg-white/10 text-teal-100"><Library size={27} /></span>
          <div><p className="text-xs font-bold uppercase tracking-[0.2em] text-teal-200">Learning resources</p><h1 className="mt-1 font-display text-3xl font-bold sm:text-4xl">Digital Library</h1><p className="mt-2 text-sm leading-6 text-slate-200">Upload and access school books in one place.</p></div>
        </div>
      </header>

      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}

      {['teacher', 'school_admin', 'school_director', 'dos', 'librarian'].includes(user?.role) && <form onSubmit={submit} className="digital-library-card digital-library-card--blue rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        <div className="mb-5 flex items-center gap-3">
          <span className="grid h-11 w-11 place-items-center rounded-xl border border-blue-100 bg-white text-blue-600"><UploadCloud size={21} /></span>
          <div><p className="text-xs font-bold uppercase tracking-[0.14em] text-blue-700">Teacher upload</p><h2 className="mt-1 font-display text-xl font-bold text-slate-800">Add a book to the library</h2></div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="text-sm font-semibold text-slate-700">Book title<input required maxLength={180} value={form.title} onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))} placeholder="Enter the book title" className="digital-library-field mt-2 w-full rounded-xl border border-slate-200 bg-white px-4 py-3 font-normal outline-none" /></label>
          <label className="text-sm font-semibold text-slate-700">Author<input required maxLength={140} value={form.author} onChange={(event) => setForm((current) => ({ ...current, author: event.target.value }))} placeholder="Enter author name" className="digital-library-field mt-2 w-full rounded-xl border border-slate-200 bg-white px-4 py-3 font-normal outline-none" /></label>
          <label className="text-sm font-semibold text-slate-700">Subject (optional)<input maxLength={100} value={form.subject} onChange={(event) => setForm((current) => ({ ...current, subject: event.target.value }))} placeholder="e.g. Mathematics" className="digital-library-field mt-2 w-full rounded-xl border border-slate-200 bg-white px-4 py-3 font-normal outline-none" /></label>
          <label className="digital-library-upload flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-blue-200 bg-white px-4 py-3 text-sm text-slate-600">
            <FileText size={20} className="shrink-0 text-blue-600" />
            <span className="min-w-0"><span className="block font-semibold">{file?.name || 'Choose a PDF book'}</span><span className="mt-1 block text-xs text-slate-500">PDF only · maximum 20 MB</span></span>
            <input key={fileInputKey} type="file" accept=".pdf,application/pdf" required onChange={(event) => setFile(event.target.files?.[0] || null)} className="sr-only" />
          </label>
        </div>
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs leading-5 text-slate-500">Uploaded books are available to signed-in users at this school.</p>
          <button type="submit" disabled={saving} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-blue-700 px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-blue-800 disabled:cursor-wait disabled:opacity-60">
            <UploadCloud size={17} />{saving ? 'Uploading book...' : 'Upload book'}
          </button>
        </div>
      </form>}

      <section className="digital-library-card digital-library-card--purple rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        <div className="mb-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3"><span className="grid h-11 w-11 place-items-center rounded-xl border border-violet-100 bg-white text-violet-600"><BookOpen size={21} /></span><div><p className="text-xs font-bold uppercase tracking-[0.14em] text-violet-700">School collection</p><h2 className="mt-1 font-display text-xl font-bold text-slate-800">Available books</h2></div></div>
          <span className="rounded-full border border-violet-100 bg-white px-3 py-2 text-xs font-bold text-violet-700">{books.length} books</span>
        </div>
        {loading ? <p className="rounded-xl bg-white/80 p-5 text-sm text-slate-500">Loading books...</p>
          : books.length ? <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {books.map((book, index) => <article key={book.id} className={`digital-library-book-card digital-library-book-card--${['blue', 'orange', 'purple'][index % 3]} rounded-2xl border p-4`}>
              <span className="grid h-10 w-10 place-items-center rounded-xl border border-current/10 bg-white/80"><BookOpen size={19} /></span>
              <button type="button" onClick={() => void openBook(book)} disabled={openingBookId === book.id} className="mt-4 block text-left font-display text-lg font-bold text-slate-800 hover:text-violet-800 disabled:opacity-60">{book.title}</button>
              <p className="mt-1 text-sm text-slate-600">By {book.author}</p>
              {book.subject && <p className="mt-2 inline-flex rounded-full border border-current/10 bg-white/70 px-2.5 py-1 text-xs font-semibold">{book.subject}</p>}
              <div className="mt-5 flex flex-wrap gap-2">
              <button type="button" onClick={() => void openBook(book)} disabled={openingBookId === book.id} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-violet-700 px-3 py-2 text-sm font-bold text-white shadow-sm transition hover:bg-violet-800 disabled:opacity-60">
                <BookOpen size={16} />{openingBookId === book.id ? 'Opening...' : 'Read book'}
              </button>
              <button type="button" onClick={() => download(book)} disabled={downloadingId === book.id} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-white px-3 py-2 text-sm font-bold shadow-sm transition hover:shadow disabled:opacity-60">
                <ArrowDownToLine size={16} />{downloadingId === book.id ? 'Downloading...' : 'Download PDF'}
              </button>
              </div>
            </article>)}
          </div>
          : <div className="rounded-2xl border border-dashed border-violet-200 bg-white/80 p-8 text-center"><BookOpen className="mx-auto text-violet-500" size={28} /><p className="mt-3 text-sm font-semibold text-slate-700">No books have been uploaded yet.</p><p className="mt-1 text-xs text-slate-500">{user?.role === 'teacher' ? 'Use the upload form above to add the first PDF book.' : 'Books added by teachers will appear here.'}</p></div>}
      </section>
    </div>
  </div>;
}
