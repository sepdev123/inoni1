import { useEffect, useRef, useState } from 'react';
import { Download, Printer, X } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import api, { API_ORIGIN } from '../lib/api';

const escapeXml = (value) => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;');
const assetUrl = (value) => {
  if (!value) return '';
  try {
    const url = new URL(value, API_ORIGIN);
    if (url.pathname.startsWith('/uploads/')) {
      return `${API_ORIGIN}${url.pathname}${url.search}${url.hash}`;
    }
    return url.href;
  } catch {
    return '';
  }
};
const embedImage = async (value) => {
  if (!value) return '';
  if (/^data:image\//i.test(value)) return value;
  const url = assetUrl(value);
  if (!url) throw new Error('A permission slip image has an invalid URL.');
  const response = await fetch(url, { mode: 'cors' });
  if (!response.ok) throw new Error(`Could not load a permission slip image (HTTP ${response.status}).`);
  const blob = await response.blob();
  if (!blob.type.startsWith('image/')) throw new Error('A permission slip image has an unsupported file type.');
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not prepare a permission slip image for download.'));
    reader.readAsDataURL(blob);
  });
};
const blobDataUrl = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(new Error('Could not prepare the permission slip for printing.'));
  reader.readAsDataURL(blob);
});
const prettyDate = (value) => value ? new Date(value).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '—';
const roleName = (role) => role === 'dos' ? 'Director of Studies (DOS)' : role === 'admin' ? 'Administrator' : 'Authorized school administrator';

function svgLines(value, x, y, maxLength, maxLines, className) {
  const words = String(value || '').split(/\s+/);
  const lines = [];
  let line = '';
  words.forEach((word) => {
    const next = line ? `${line} ${word}` : word;
    if (next.length > maxLength && line) {
      lines.push(line);
      line = word;
    } else line = next;
  });
  if (line) lines.push(line);
  return lines.slice(0, maxLines).map((text, index) => `<text x="${x}" y="${y + index * 24}" class="${className}">${escapeXml(text)}${index === maxLines - 1 && lines.length > maxLines ? '…' : ''}</text>`).join('');
}

function createSlipSvg(permission, qrMarkup, logo, photo) {
  const schoolName = permission.schoolName || 'Forever King Academy';
  const qrData = `data:image/svg+xml,${encodeURIComponent(qrMarkup)}`;
  const initials = String(permission.studentName || 'Student').split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="105mm" height="148.5mm" viewBox="0 0 420 594">
    <defs><linearGradient id="wash" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#effcfa"/><stop offset="1" stop-color="#f8fafc"/></linearGradient><clipPath id="photoClip"><rect x="28" y="183" width="82" height="92" rx="12"/></clipPath></defs>
    <rect width="420" height="594" rx="22" fill="url(#wash)"/><rect x="10" y="10" width="400" height="574" rx="18" fill="#fff" stroke="#cbdde2" stroke-width="2"/>
    <path d="M28 95H392" stroke="#dbe7eb" stroke-width="2"/>
    ${logo ? `<image href="${escapeXml(logo)}" x="28" y="26" width="54" height="54" preserveAspectRatio="xMidYMid meet"/>` : '<rect x="28" y="26" width="54" height="54" rx="12" fill="#e6f7f5"/><text x="55" y="60" text-anchor="middle" font-size="20" font-weight="700" fill="#0f766e">FK</text>'}
    <text x="94" y="48" font-family="Arial,sans-serif" font-size="17" font-weight="700" fill="#17333d">${escapeXml(schoolName)}</text>
    <text x="94" y="70" font-family="Arial,sans-serif" font-size="10" font-weight="700" letter-spacing="1.5" fill="#0f766e">OFFICIAL STUDENT PERMISSION</text>
    <rect x="28" y="111" width="364" height="27" rx="13" fill="#e8f7f4"/><text x="210" y="129" text-anchor="middle" font-family="Arial,sans-serif" font-size="11" font-weight="700" letter-spacing="1.4" fill="#0f766e">APPROVED PERMISSION</text>
    ${svgLines(permission.reason || permission.title || 'Permission granted', 28, 166, 42, 2, 'reason')}
    <rect x="28" y="183" width="82" height="92" rx="12" fill="#dff3f0"/>
    ${photo ? `<image href="${escapeXml(photo)}" x="28" y="183" width="82" height="92" preserveAspectRatio="xMidYMid slice" clip-path="url(#photoClip)"/>` : `<text x="69" y="235" text-anchor="middle" font-family="Arial,sans-serif" font-size="24" font-weight="700" fill="#0f766e">${escapeXml(initials)}</text>`}
    <text x="126" y="207" font-family="Arial,sans-serif" font-size="10" font-weight="700" letter-spacing="1" fill="#64748b">STUDENT</text>
    ${svgLines(permission.studentName || 'Student', 126, 232, 29, 2, 'student')}
    <text x="126" y="269" font-family="Arial,sans-serif" font-size="10" font-weight="700" letter-spacing="1" fill="#64748b">ADMISSION CODE</text>
    <text x="126" y="290" font-family="Arial,sans-serif" font-size="15" font-weight="700" fill="#17333d">${escapeXml(permission.admissionNumber || '—')}</text>
    <path d="M28 307H392" stroke="#e2e8f0" stroke-width="2"/>
    <text x="28" y="331" font-family="Arial,sans-serif" font-size="10" font-weight="700" letter-spacing="1.2" fill="#0f766e">PERMISSION DETAILS</text>
    ${svgLines(permission.title || permission.reason || 'Approved permission', 28, 357, 52, 2, 'detail')}
    <text x="28" y="407" font-family="Arial,sans-serif" font-size="10" font-weight="700" letter-spacing="1" fill="#64748b">AUTHORIZED PERIOD</text>
    <text x="28" y="431" font-family="Arial,sans-serif" font-size="12" font-weight="700" fill="#17333d">From  ${escapeXml(prettyDate(permission.permissionStart))}</text>
    <text x="28" y="453" font-family="Arial,sans-serif" font-size="12" font-weight="700" fill="#17333d">Until  ${escapeXml(prettyDate(permission.permissionEnd))}</text>
    <text x="28" y="482" font-family="Arial,sans-serif" font-size="9" fill="#64748b">Approved by ${escapeXml(permission.approvedByName || 'School administration')}</text>
    <text x="28" y="498" font-family="Arial,sans-serif" font-size="9" font-weight="700" fill="#17333d">${escapeXml(roleName(permission.approvedByRole))}</text>
    <rect x="28" y="516" width="232" height="36" rx="8" fill="#f1f8f8"/><text x="40" y="532" font-family="Arial,sans-serif" font-size="8.5" fill="#475569">Please respect the authorized period and</text><text x="40" y="545" font-family="Arial,sans-serif" font-size="8.5" fill="#475569">follow school instructions during this permission.</text>
    <image href="${qrData}" x="312" y="477" width="78" height="78"/><text x="351" y="568" text-anchor="middle" font-family="Arial,sans-serif" font-size="8" font-weight="700" fill="#64748b">SCAN TO VERIFY</text>
    <path d="M28 565H260" stroke="#dbe7eb" stroke-width="1"/><text x="28" y="577" font-family="Arial,sans-serif" font-size="8" font-weight="700" fill="#17333d">${escapeXml(schoolName)}</text>
    <style>.reason{font-family:Arial,sans-serif;font-size:18px;font-weight:700;fill:#17333d}.student{font-family:Arial,sans-serif;font-size:16px;font-weight:700;fill:#17333d}.detail{font-family:Arial,sans-serif;font-size:12px;font-weight:600;fill:#334155}</style>
  </svg>`;
}

async function createSlipPng(permission, qrMarkup) {
  const schoolLogo = permission.schoolLogo
    || (permission.schoolCode === 'DEFAULT' ? `${window.location.origin}/forever.jpg` : '');
  const [logo, photo] = await Promise.all([
    embedImage(schoolLogo),
    embedImage(permission.studentPhoto),
  ]);
  if (!photo) throw new Error('The student photo is missing from this record, so the slip cannot be exported with a photo.');
  const svg = createSlipSvg(permission, qrMarkup, logo, photo);
  const svgUrl = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const image = new Image();
    image.src = svgUrl;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = 1240;
    canvas.height = 1754;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not prepare the permission slip image.');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Could not create the permission slip image.'));
      }, 'image/png');
    });
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}

export function PermissionSlip({ permission, onClose }) {
  const cardRef = useRef(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const token = permission.qrToken;
  const verifyUrl = token ? `${window.location.origin}/permission-slip/${encodeURIComponent(token)}` : '';
  const schoolLogo = permission.schoolLogo
    || (permission.schoolCode === 'DEFAULT' ? '/forever.jpg' : '');
  const createExport = async () => {
    const qrNode = cardRef.current?.querySelector('[data-permission-qr]');
    if (!qrNode) throw new Error('The verification QR code is not ready. Please try again.');
    const qrMarkup = new XMLSerializer().serializeToString(qrNode);
    return createSlipPng(permission, qrMarkup);
  };
  const download = async () => {
    setExporting(true);
    setExportError('');
    try {
        const image = await createExport();
        const url = URL.createObjectURL(image);
        const link = document.createElement('a');
        link.href = url;
        link.download = `permission-${permission.admissionNumber || permission.id}.png`;
        link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      setExportError(error.message || 'Unable to download the permission slip.');
    } finally {
      setExporting(false);
    }
  };
  const print = async () => {
    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      window.alert('Allow pop-ups for this site to print or save the permission slip as a PDF.');
      return;
    }
    setExporting(true);
    setExportError('');
    try {
      const image = await createExport();
      const imageData = await blobDataUrl(image);
      printWindow.document.write(`<!doctype html><html><head><title>Student permission</title><style>@page{size:A6 portrait;margin:0}html,body{width:105mm;height:148.5mm;margin:0}img{display:block;width:105mm;height:148.5mm}</style></head><body><img src="${imageData}" alt="Student permission slip"><script>window.addEventListener('load',()=>{window.print();window.close()})</script></body></html>`);
      printWindow.document.close();
    } catch (error) {
      printWindow.close();
      setExportError(error.message || 'Unable to prepare the permission slip for printing.');
    } finally {
      setExporting(false);
    }
  };

  return <div className={onClose ? 'fixed inset-0 z-[100] grid place-items-center overflow-y-auto bg-slate-950/60 p-4' : 'min-h-screen bg-gradient-to-br from-slate-100 via-white to-teal-50 px-4 py-8'}>
    <section className={onClose ? 'my-auto w-full max-w-lg rounded-3xl bg-white p-4 shadow-2xl sm:p-6' : 'mx-auto w-full max-w-lg rounded-3xl bg-white p-4 shadow-xl sm:p-6'}>
      <div className="mb-4 flex items-start justify-between gap-3">
        <div><p className="text-[10px] font-bold uppercase tracking-[0.16em] text-teal-700">Approved permission</p><h1 className="mt-1 font-display text-lg font-bold text-slate-800">Student permission slip</h1><p className="mt-1 text-xs text-slate-500">Download the A6 slip or print / save it as PDF.</p></div>
        {onClose && <button type="button" onClick={onClose} aria-label="Close permission slip" className="rounded-xl p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"><X size={18} /></button>}
      </div>
      <article ref={cardRef} className="mx-auto aspect-[105/148.5] w-full max-w-[320px] overflow-hidden rounded-2xl border border-slate-200 bg-gradient-to-br from-teal-50 to-white p-3 shadow-sm">
        <div className="flex h-full flex-col rounded-xl border border-slate-200 bg-white p-3">
          <header className="flex items-center gap-2 border-b border-slate-100 pb-2">
            {schoolLogo
              ? <img src={schoolLogo === '/forever.jpg' ? schoolLogo : assetUrl(schoolLogo)} alt="" className="size-10 rounded-lg object-contain" />
              : <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-slate-100 text-cyan-800"><span className="text-xs font-bold">S</span></span>}
            <div className="min-w-0"><p className="truncate text-[11px] font-bold text-slate-800">{permission.schoolName || 'Forever King Academy'}</p><p className="text-[8px] font-bold uppercase tracking-wider text-teal-700">Official student permission</p></div>
          </header>
          <div className="mt-2 rounded-full bg-teal-50 py-1 text-center text-[8px] font-bold uppercase tracking-[0.15em] text-teal-800">Approved permission</div>
          <h2 className="mt-2 line-clamp-2 min-h-8 text-center text-xs font-extrabold text-slate-800">{permission.reason || permission.title}</h2>
          <div className="mt-2 flex items-center gap-2 rounded-lg bg-slate-50 p-2">
            {permission.studentPhoto ? <img src={assetUrl(permission.studentPhoto)} alt="" className="size-14 shrink-0 rounded-lg object-cover" /> : <span className="grid size-14 shrink-0 place-items-center rounded-lg bg-teal-100 text-sm font-black text-teal-800">{String(permission.studentName || 'S').split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase()}</span>}
            <div className="min-w-0"><p className="text-[8px] font-bold uppercase tracking-wider text-slate-400">Student</p><p className="truncate text-[11px] font-bold text-slate-800">{permission.studentName}</p><p className="mt-1 text-[8px] font-bold uppercase tracking-wider text-slate-400">Admission code</p><p className="text-[10px] font-bold text-slate-700">{permission.admissionNumber || '—'}</p></div>
          </div>
          <div className="mt-2 space-y-1 rounded-lg border border-slate-100 px-2 py-1.5">
            <p className="text-[8px] font-bold uppercase tracking-wider text-teal-700">Permission details</p><p className="line-clamp-2 text-[9px] font-semibold text-slate-700">{permission.title || permission.reason}</p>
            <p className="pt-1 text-[8px] font-bold uppercase tracking-wider text-slate-400">Authorized period</p>
            <div className="flex justify-between gap-2 text-[9px]"><span className="text-slate-500">Starts</span><b className="text-slate-800">{prettyDate(permission.permissionStart)}</b></div>
            <div className="flex justify-between gap-2 text-[9px]"><span className="text-slate-500">Ends</span><b className="text-slate-800">{prettyDate(permission.permissionEnd)}</b></div>
          </div>
          <div className="mt-2 flex min-h-0 flex-1 items-center justify-between gap-2">
            <div className="min-w-0"><p className="text-[8px] text-slate-500">Approved by</p><p className="truncate text-[9px] font-bold text-slate-800">{permission.approvedByName || 'School administration'}</p><p className="text-[8px] font-semibold text-teal-800">{roleName(permission.approvedByRole)}</p></div>
            {verifyUrl && <div className="shrink-0 text-center"><QRCodeSVG data-permission-qr value={verifyUrl} size={62} level="M" bgColor="#ffffff" fgColor="#17333d" /><p className="text-[7px] font-bold text-slate-500">SCAN TO VERIFY</p></div>}
          </div>
          <footer className="border-t border-slate-100 pt-1 text-center text-[8px] font-semibold text-slate-500">{permission.schoolName || 'Forever King Academy'} · Please respect the authorized period.</footer>
        </div>
      </article>
      <div className="mt-4 flex flex-wrap justify-center gap-2">
        <button type="button" onClick={download} disabled={exporting} className="inline-flex items-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-teal-800 disabled:cursor-wait disabled:opacity-60"><Download size={15} /> {exporting ? 'Preparing...' : 'Download slip'}</button>
        <button type="button" onClick={print} disabled={exporting} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:cursor-wait disabled:opacity-60"><Printer size={15} /> Print / Save PDF</button>
      </div>
      {exportError && <p role="alert" className="mt-3 text-center text-xs font-semibold text-rose-700">{exportError}</p>}
    </section>
  </div>;
}

export default function PublicPermissionSlipPage({ token }) {
  const [permission, setPermission] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    api.get(`/public/permission-slips/${encodeURIComponent(token)}`)
      .then(({ data }) => { if (active) setPermission({ ...data.permission, qrToken: token }); })
      .catch((requestError) => {
        if (active) setError(requestError.response?.data?.error || 'Unable to verify this permission slip.');
      });
    return () => { active = false; };
  }, [token]);
  if (permission) return <PermissionSlip permission={permission} />;
  return <main className="grid min-h-screen place-items-center bg-slate-50 px-4"><section className="max-w-md rounded-2xl border border-slate-200 bg-white p-7 text-center shadow-sm"><div className={`mx-auto grid size-12 place-items-center rounded-2xl ${error ? 'bg-rose-50 text-rose-700' : 'bg-teal-50 text-teal-700'}`}><Printer size={20} /></div><h1 className="mt-4 font-display text-lg font-bold text-slate-800">{error ? 'Permission slip unavailable' : 'Verifying permission slip…'}</h1>{error && <p className="mt-2 text-sm text-slate-600">{error}</p>}</section></main>;
}
