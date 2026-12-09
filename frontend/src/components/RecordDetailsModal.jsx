import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Share2, X } from 'lucide-react';
import { jsPDF } from 'jspdf';
import { QRCodeSVG } from 'qrcode.react';
import BrandLogo from './BrandLogo';

const privateField = /(password|token|secret|credential|private.?key|salt|hash)/i;
const prettyLabel = (key) => key
  .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
  .replaceAll('_', ' ')
  .replace(/\b\w/g, (letter) => letter.toUpperCase());

function valueText(value) {
  if (value == null || value === '') return '—';
  if (value instanceof Date) return value.toLocaleString();
  if (Array.isArray(value)) return value.map(valueText).join(', ');
  if (typeof value === 'object') {
    return Object.entries(value)
      .filter(([key]) => !privateField.test(key))
      .map(([key, item]) => `${prettyLabel(key)}: ${valueText(item)}`)
      .join(' · ');
  }
  return String(value);
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Could not prepare the INONI logo for the PDF.'));
    reader.readAsDataURL(blob);
  });
}

function svgToPngDataUrl(svg) {
  return new Promise((resolve, reject) => {
    const source = new XMLSerializer().serializeToString(svg);
    const objectUrl = URL.createObjectURL(new Blob([source], { type: 'image/svg+xml;charset=utf-8' }));
    const image = new Image();
    image.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 256;
        canvas.height = 256;
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Could not prepare the QR code for the PDF.');
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/png'));
      } catch {
        reject(new Error('Could not prepare the QR code for the PDF.'));
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    };
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not prepare the QR code for the PDF.'));
    };
    image.src = objectUrl;
  });
}

function downloadFile(file) {
  const objectUrl = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = file.name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

function makePdf({ details, title, reference, logoData, qrData }) {
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 15;
  const footerTop = pageHeight - 31;

  const drawHeader = () => {
    pdf.setFillColor(23, 51, 61);
    pdf.rect(0, 0, pageWidth, 38, 'F');
    pdf.addImage(logoData, 'PNG', margin, 7, 23, 23);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(16);
    pdf.setTextColor(255, 255, 255);
    pdf.text('INONI', 43, 16);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(125, 234, 201);
    pdf.text('EDUCATION SYSTEM', 43, 22);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8);
    pdf.setTextColor(255, 255, 255);
    pdf.text('RECORD DETAILS', pageWidth - margin, 17, { align: 'right' });
  };

  const drawFooter = (pageNumber) => {
    pdf.setDrawColor(220, 229, 236);
    pdf.line(margin, footerTop, pageWidth - margin, footerTop);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7);
    pdf.setTextColor(86, 103, 119);
    pdf.text('INONI Education System · Official record copy', margin, footerTop + 6);
    pdf.text(`Reference: ${reference}`, margin, footerTop + 11);
    pdf.text(`Page ${pageNumber}`, margin, footerTop + 16);
    pdf.addImage(qrData, 'PNG', pageWidth - margin - 20, footerTop + 2, 20, 20);
  };

  drawHeader();
  let y = 49;
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(14);
  pdf.setTextColor(23, 51, 61);
  const titleLines = pdf.splitTextToSize(title, pageWidth - margin * 2);
  pdf.text(titleLines, margin, y);
  y += titleLines.length * 6 + 8;

  const startNewPage = () => {
    pdf.addPage();
    drawHeader();
    y = 49;
  };

  details.forEach((detail, index) => {
    const labelLines = pdf.splitTextToSize(detail.label, 47);
    const remainingLines = pdf.splitTextToSize(detail.value, pageWidth - margin * 2 - 58);
    let firstSegment = true;
    while (remainingLines.length) {
      const availableLines = Math.floor((footerTop - 3 - y - 5) / 4.5);
      if (availableLines < 1) {
        startNewPage();
        continue;
      }
      const valueLines = remainingLines.splice(0, availableLines);
      const rowLabelLines = firstSegment ? labelLines : ['(continued)'];
      const rowHeight = Math.max(11, Math.max(rowLabelLines.length, valueLines.length) * 4.5 + 5);
      if (y + rowHeight > footerTop - 3) {
        startNewPage();
        continue;
      }
      if (index % 2 === 0) {
        pdf.setFillColor(242, 246, 249);
        pdf.roundedRect(margin, y - 4, pageWidth - margin * 2, rowHeight, 2, 2, 'F');
      }
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(8);
      pdf.setTextColor(48, 69, 87);
      pdf.text(rowLabelLines, margin + 3, y + 1);
      pdf.setFont('helvetica', 'normal');
      pdf.setTextColor(36, 49, 63);
      pdf.text(valueLines, margin + 61, y + 1);
      y += rowHeight;
      firstSegment = false;
    }
  });

  for (let page = 1; page <= pdf.getNumberOfPages(); page += 1) {
    pdf.setPage(page);
    drawFooter(page);
  }

  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'record';
  return new File([pdf.output('blob')], `inoni-${slug}.pdf`, { type: 'application/pdf' });
}

export default function RecordDetailsModal({ row, columns, onClose }) {
  const [busy, setBusy] = useState('');
  const [feedback, setFeedback] = useState('');
  const [pdfFile, setPdfFile] = useState(null);
  const [pdfError, setPdfError] = useState('');
  const [preparing, setPreparing] = useState(true);
  const qrRef = useRef(null);
  const details = useMemo(() => Object.entries(row || {})
    .filter(([key, value]) => !privateField.test(key) && !key.startsWith('__') && typeof value !== 'function')
    .map(([key, value]) => ({
      label: columns.find((column) => column.key === key)?.label || prettyLabel(key),
      value: valueText(value),
    })), [columns, row]);
  const title = useMemo(() => {
    const preferred = ['fullName', 'name', 'applicant_name', 'studentName', 'teacherName', 'title', 'id'];
    const entry = preferred.map((key) => row?.[key]).find((value) => value != null && value !== '');
    return entry == null ? 'Record details' : valueText(entry);
  }, [row]);
  const reference = valueText(row?.id ?? row?.reference ?? row?.admissionNumber ?? '—');
  const qrValue = `${window.location.origin}${window.location.pathname}`;

  const createPdf = useCallback(async () => {
    const [logoResponse, qrSvg] = await Promise.all([
      fetch('/ishema-mark.png'),
      Promise.resolve(qrRef.current?.querySelector('svg')),
    ]);
    if (!logoResponse.ok) throw new Error('Could not load the INONI logo for the PDF.');
    if (!qrSvg) throw new Error('Could not find the record QR code for the PDF.');
    const [logoData, qrData] = await Promise.all([
      blobToDataUrl(await logoResponse.blob()),
      svgToPngDataUrl(qrSvg),
    ]);
    return makePdf({ details, title, reference, logoData, qrData });
  }, [details, reference, title]);

  useEffect(() => {
    let active = true;
    createPdf()
      .then((file) => {
        if (active) setPdfFile(file);
      })
      .catch((error) => {
        if (active) setPdfError(error.message || 'Could not create the PDF. Please try again.');
      })
      .finally(() => {
        if (active) setPreparing(false);
      });
    return () => { active = false; };
  }, [createPdf]);

  const downloadPdf = () => {
    if (!pdfFile) return;
    setBusy('download');
    setFeedback('');
    try {
      downloadFile(pdfFile);
      setFeedback('PDF downloaded.');
    } catch (error) {
      setFeedback(error.message || 'Could not download the PDF. Please try again.');
    } finally {
      setBusy('');
    }
  };

  const sharePdf = () => {
    if (!pdfFile) return;
    setBusy('share');
    setFeedback('');
    const canShareFile = typeof navigator.share === 'function'
      && (typeof navigator.canShare !== 'function' || navigator.canShare({ files: [pdfFile] }));
    if (!canShareFile) {
      try {
        downloadFile(pdfFile);
        setFeedback('PDF downloaded. This browser cannot share PDF files directly; share the downloaded file from your device.');
      } catch (error) {
        setFeedback(error.message || 'Could not download the PDF. Please try again.');
      } finally {
        setBusy('');
      }
      return;
    }
    navigator.share({ files: [pdfFile], title: `${title} · INONI`, text: 'INONI Education System record' })
      .then(() => setFeedback('PDF shared.'))
      .catch((error) => {
        if (error.name !== 'AbortError') setFeedback(error.message || 'Could not share the PDF. Please try downloading it.');
      })
      .finally(() => {
      setBusy('');
      });
  };

  return <div className="fixed inset-0 z-[70] grid place-items-center bg-slate-950/60 p-3 backdrop-blur-sm sm:p-6" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
    <section className="flex max-h-[94vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-slate-100 shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="record-details-title">
      <header className="flex items-center justify-between gap-4 bg-[#1f527d] px-5 py-4 text-white sm:px-7">
        <BrandLogo tone="dark" className="scale-90 origin-left sm:scale-100" />
        <button type="button" onClick={onClose} disabled={Boolean(busy)} aria-label="Close record details" className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-white/80 transition hover:bg-white/10 hover:text-white disabled:opacity-50"><X size={20} /></button>
      </header>
      <div className="overflow-y-auto p-4 sm:p-7">
        <div className="mb-5">
          <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-cyan-800">Complete record</p>
          <h2 id="record-details-title" className="mt-1 break-words font-display text-xl font-bold text-slate-900 sm:text-2xl">{title}</h2>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          {details.map((detail) => <article key={detail.label} className="min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-2.5">
            <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">{detail.label}</p>
            <p className="mt-1 break-words text-xs leading-5 text-slate-800">{detail.value}</p>
          </article>)}
        </div>
        <footer className="mt-5 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4">
          <div>
            <p className="text-xs font-bold text-slate-800">Scan to open INONI</p>
            <p className="mt-1 max-w-xs break-all text-[10px] text-slate-500">{qrValue}</p>
          </div>
          <div ref={qrRef} className="rounded-lg border border-slate-100 p-2"><QRCodeSVG value={qrValue} size={88} level="M" bgColor="#ffffff" fgColor="#17333d" /></div>
        </footer>
        {(pdfError || feedback || preparing) && <p role="status" className={`mt-4 rounded-lg px-3 py-2 text-xs ${(pdfError || feedback && !feedback.startsWith('PDF downloaded') && !feedback.startsWith('PDF shared')) ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-800'}`}>{pdfError || feedback || 'Preparing PDF…'}</p>}
      </div>
      <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 bg-white px-4 py-3 sm:px-7">
        <button type="button" onClick={downloadPdf} disabled={Boolean(busy) || !pdfFile} className="inline-flex items-center gap-2 rounded-lg bg-[#1f527d] px-4 py-2.5 text-xs font-bold text-white transition hover:bg-[#174466] disabled:opacity-50"><Download size={15} />{busy === 'download' || preparing ? 'Preparing PDF…' : 'Download PDF'}</button>
        <button type="button" onClick={sharePdf} disabled={Boolean(busy) || !pdfFile} className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-emerald-800 disabled:opacity-50"><Share2 size={15} />{busy === 'share' || preparing ? 'Preparing share…' : 'Share PDF'}</button>
      </div>
    </section>
  </div>;
}
