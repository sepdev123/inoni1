import { useEffect, useState } from 'react';
import { ArrowLeft, CheckCircle2, CircleDollarSign, CreditCard, Download, LoaderCircle, ShieldCheck, Smartphone, XCircle } from 'lucide-react';
import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import { QRCodeSVG } from 'qrcode.react';
import api, { API_ORIGIN } from '../lib/api';

const PAYMENT_OPTIONS = [
  { number: '1', category: 'school-fees', label: 'School Fees' },
  { number: '2', category: 'school-feeding', label: 'School Feeding' },
  { number: '3', category: 'transport', label: 'Transport' },
  { number: '4', category: 'school-uniform', label: 'School Uniform' },
  { number: '5', category: 'school-material', label: 'School Material' },
  { number: '6', category: 'pocket-money', label: 'Student Pocket Money' },
];
const money = (amount) => `${Number(amount || 0).toLocaleString()} RWF`;

export default function ParentPaymentPage({ publicAccess = false, schoolCode: initialSchoolCode = '', publicSchool = null, onExit }) {
  const [step, setStep] = useState('menu');
  const [schoolCode, setSchoolCode] = useState(initialSchoolCode);
  const [selectedSchool, setSelectedSchool] = useState(publicSchool);
  const [category, setCategory] = useState('');
  const [studentNumber, setStudentNumber] = useState('');
  const [student, setStudent] = useState(null);
  const [balances, setBalances] = useState([]);
  const [phoneNumber, setPhoneNumber] = useState('');
  const [schoolAmount, setSchoolAmount] = useState('');
  const [pocketAmount, setPocketAmount] = useState('');
  const [pocketBalance, setPocketBalance] = useState(null);
  const [transaction, setTransaction] = useState(null);
  const [receipts, setReceipts] = useState([]);
  const [receiptPhone, setReceiptPhone] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const lookupBalances = async (studentIdentifier, productCategory = '') => {
    setLoading(true);
    setError('');
    try {
      if (productCategory === 'pocket-money') {
        const { data } = await api.post(`/mobile-payments/${publicAccess ? 'public/' : ''}pocket-money/balance`, publicAccess
          ? { ...(schoolCode ? { schoolCode } : {}), studentNumber: studentIdentifier }
          : { studentNumber: studentIdentifier });
        if (publicAccess && data.school) {
          setSchoolCode(data.school.schoolCode);
          setSelectedSchool(data.school);
        }
        setStudent(data.student);
        setPocketBalance(publicAccess ? null : data.balance);
        setStep('pocket-details');
        return;
      }
      const { data } = await api.post(`/mobile-payments/${publicAccess ? 'public/' : ''}balance`, publicAccess
        ? { ...(schoolCode ? { schoolCode } : {}), studentNumber: studentIdentifier, ...(productCategory ? { category: productCategory } : {}) }
        : { studentNumber: studentIdentifier, ...(productCategory ? { category: productCategory } : {}) });
      if (publicAccess && data.school) {
        setSchoolCode(data.school.schoolCode);
        setSelectedSchool(data.school);
      }
      setStudent(data.student);
      setBalances(data.balances || []);
      setStep(productCategory ? 'decision' : 'balances');
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Could not check this student’s unpaid balance.');
    } finally {
      setLoading(false);
    }
  };

  const chooseOption = (option) => {
    setCategory(option?.category || '');
    setStep('student');
    setError('');
  };

  const submitStudentNumber = (event) => {
    event.preventDefault();
    if (!studentNumber.trim()) {
      setError('Enter the student number or admission number.');
      return;
    }
    void lookupBalances(studentNumber.trim(), category);
  };

  const submitReceiptLookup = async (event) => {
    event.preventDefault();
    if (!studentNumber.trim() || !receiptPhone.trim()) {
      setError('Enter the student admission number and the phone number used for payment.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const { data } = await api.post('/mobile-payments/public/receipts', {
        schoolCode,
        studentNumber: studentNumber.trim(),
        phoneNumber: receiptPhone.trim(),
      });
      if (data.school) {
        setSchoolCode(data.school.schoolCode || schoolCode);
        setSelectedSchool(data.school);
      }
      setStudent(data.student);
      setReceipts(data.receipts || []);
      setStep('receipts');
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Could not find payment receipts.');
    } finally {
      setLoading(false);
    }
  };

  const startPayment = async (productCategory = category) => {
    setCategory(productCategory);
    const balance = balances.find((item) => item.category === productCategory);
    setSchoolAmount(balance?.unpaid > 0 ? String(balance.unpaid) : '');
    setPhoneNumber('');
    setError('');
    setStep('phone');
  };

  const submitPaymentDetails = (event) => {
    event.preventDefault();
    const amount = Number(schoolAmount);
    if (!Number.isSafeInteger(amount) || amount < 1 || amount > 100_000_000) {
      setError('Enter a whole payment amount from 1 to 100,000,000 RWF.');
      return;
    }
    setError('');
    setStep('school-confirm');
  };

  const confirmPayment = async () => {
    setLoading(true);
    setError('');
    try {
      const { data } = await api.post(`/mobile-payments/${publicAccess ? 'public/' : ''}checkout`, publicAccess
        ? { schoolCode, studentNumber: student.admissionNumber, category, phoneNumber, amount: Number(schoolAmount) }
        : { studentId: student.id, category, phoneNumber, amount: Number(schoolAmount) });
      setTransaction(data);
      setStep('transaction');
    } catch (requestError) {
      const response = requestError.response?.data;
      if (response?.transactionId) {
        setTransaction(response);
        setStep('transaction');
      } else {
        setError(response?.error || 'Could not start the mobile payment.');
      }
    } finally {
      setLoading(false);
    }
  };

  const submitPocketDetails = (event) => {
    event.preventDefault();
    const amount = Number(pocketAmount);
    if (!Number.isSafeInteger(amount) || amount < 1 || amount > 100_000_000) {
      setError('Enter a whole amount from 1 to 100,000,000 RWF.');
      return;
    }
    setError('');
    setStep('pocket-confirm');
  };

  const confirmPocketPayment = async () => {
    setLoading(true);
    setError('');
    try {
      const { data } = await api.post(`/mobile-payments/${publicAccess ? 'public/' : ''}pocket-money/checkout`, publicAccess
        ? { schoolCode, studentNumber: student.admissionNumber, phoneNumber, amount: Number(pocketAmount) }
        : { studentId: student.id, phoneNumber, amount: Number(pocketAmount) });
      setTransaction(data);
      setStep('transaction');
    } catch (requestError) {
      const response = requestError.response?.data;
      if (response?.transactionId) {
        setTransaction(response);
        setStep('transaction');
      } else {
        setError(response?.error || 'Could not start the pocket money payment.');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (step !== 'transaction' || !transaction?.transactionId || transaction.status !== 'pending') return undefined;
    let active = true;
    let checking = false;
    const refreshStatus = async () => {
      if (checking) return;
      checking = true;
      try {
        const { data } = publicAccess
          ? await api.post(`/mobile-payments/public/transactions/${transaction.transactionId}/status`, {
            schoolCode,
            statusToken: transaction.statusToken,
          })
          : await api.get(`/mobile-payments/transactions/${transaction.transactionId}`);
        if (active) {
          const normalized = data.transaction;
          const providerStatus = String(normalized.providerStatus || '').toUpperCase();
          if (['CANCELLED', 'CANCELED', 'REJECTED', 'DECLINED', 'FAILED', 'FAILURE'].includes(providerStatus)) {
            normalized.status = 'failed';
          }
          setTransaction((current) => ({
            ...normalized,
            statusToken: current?.statusToken,
          }));
          if (data.transaction.status === 'successful') {
            if (category === 'pocket-money' && !publicAccess) {
              const balanceResult = await api.post('/mobile-payments/pocket-money/balance', { studentId: student.id });
              if (active) setPocketBalance(balanceResult.data.balance);
            } else if (category !== 'pocket-money') {
              const balanceResult = await api.post(`/mobile-payments/${publicAccess ? 'public/' : ''}balance`, publicAccess
                ? { schoolCode, studentNumber: student.admissionNumber, category }
                : { studentId: student.id, category });
              if (active) setBalances(balanceResult.data.balances || []);
            }
          }
        }
      } catch (requestError) {
        if (active) setError(requestError.response?.data?.error || 'Could not refresh the payment status.');
      } finally {
        checking = false;
      }
    };
    const timer = window.setInterval(() => { void refreshStatus(); }, 4000);
    void refreshStatus();
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [step, transaction?.transactionId, transaction?.status, transaction?.statusToken, student?.id, student?.admissionNumber, category, publicAccess, schoolCode]);

  const reset = () => {
    setStep('menu');
    setCategory('');
    setStudentNumber('');
    setStudent(null);
    setBalances([]);
    setPhoneNumber('');
    setTransaction(null);
    setPocketAmount('');
    setPocketBalance(null);
    setError('');
  };

  const selectedBalance = balances.find((balance) => balance.category === category);
  const openReceipt = (download = false, receiptOverride = null) => {
    const receiptTransaction = receiptOverride || transaction;
    if (receiptTransaction?.status !== 'successful') return;
    const receiptWindow = window.open('', '_blank', 'width=720,height=900');
    if (!receiptWindow) {
      setError('Allow pop-ups to open the payment receipt.');
      return;
    }
    const receiptNumber = String(receiptTransaction.paymentReference || receiptTransaction.reference || receiptTransaction.transactionId || '').toUpperCase();
    const completedAt = receiptTransaction.completedAt ? new Date(receiptTransaction.completedAt).toLocaleString() : new Date().toLocaleString();
    const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
    const assetUrl = (value) => {
      const source = String(value || '').trim();
      if (!source) return '';
      return /^https?:\/\//i.test(source) ? source : `${API_ORIGIN}/${source.replace(/^\/+/, '')}`;
    };
    const qrNode = document.querySelector('[data-payment-receipt-qr] svg');
    const qrSvg = qrNode ? new XMLSerializer().serializeToString(qrNode) : '';
    const logoUrl = assetUrl(selectedSchool?.logoUrl);
    const logoMarkup = logoUrl
      ? `<img src="${escapeHtml(logoUrl)}" alt="School logo" style="width:72px;height:72px;object-fit:contain;border-radius:12px;background:white;padding:5px;border:1px solid #dbe4ea">`
      : '<div style="width:72px;height:72px;border-radius:12px;background:#17333d;color:#fff;display:grid;place-items:center;font-weight:bold;text-align:center;font-size:13px;padding:6px">INONI</div>';
    receiptWindow.document.write(`<!doctype html><html><head><title>Payment receipt ${escapeHtml(receiptNumber)}</title><style>
      *{box-sizing:border-box}body{margin:0;background:#eef3f6;font-family:Arial,sans-serif;color:#17333d;padding:24px}.sheet{max-width:980px;margin:auto;background:#fff;padding:28px 34px}.top{display:flex;justify-content:space-between;gap:24px;border-bottom:3px solid #5fbe23;padding-bottom:18px}.school{display:flex;gap:14px;align-items:center}.school h1{margin:0;color:#123e85;font-size:24px}.school p{margin:5px 0 0;font-size:11px;color:#64748b}.report-title{text-align:right}.report-title .box{background:#173a78;color:#fff;border-radius:10px;padding:13px 18px;font-size:14px;font-weight:bold}.report-title p{margin:8px 0 0;font-size:11px}.section-title{margin:18px 0 8px;background:#d9eff4;color:#123e85;padding:9px 12px;font-size:13px;font-weight:bold}.student-box{border:1px solid #d7e1e8;border-radius:8px;padding:14px;display:grid;grid-template-columns:110px 1fr 1fr}.avatar{width:84px;height:84px;border-radius:8px;background:#eef3f7;display:grid;place-items:center;color:#173a78;font-size:28px;font-weight:bold}.info{display:grid;grid-template-columns:1fr 1fr;gap:8px 22px;font-size:12px}.info b{color:#123e85}.table{width:100%;border-collapse:collapse;font-size:12px}.table th{background:#e9f1f5;color:#173a78;padding:9px;border:1px solid #d5e0e6}.table td{padding:13px 9px;border:1px solid #d5e0e6;text-align:center}.success-row{color:#08785a;font-weight:bold}.total{text-align:right;background:#edf5f7;border:1px solid #d5e0e6;padding:11px;margin-top:-1px;font-weight:bold;color:#173a78}.summary{margin-top:16px}.footer{display:flex;justify-content:space-between;align-items:center;border-top:1px solid #d5e0e6;margin-top:24px;padding-top:12px;font-size:11px;color:#64748b}.qr{text-align:center}.qr svg{width:78px;height:78px}.no-print{margin-top:18px;text-align:center}.no-print button{border:0;border-radius:10px;background:#147c8f;color:#fff;padding:12px 18px;font-weight:bold}@media print{body{background:#fff;padding:0}.sheet{max-width:none;padding:18px}.no-print{display:none}}
    </style></head><body><main class="sheet"><div class="top"><div class="school">${logoMarkup}<div><h1>${escapeHtml(selectedSchool?.schoolName || 'School')}</h1><p>${escapeHtml(selectedSchool?.address || '')}<br>${escapeHtml(selectedSchool?.phone || '')} · ${escapeHtml(selectedSchool?.email || '')}</p></div></div><div class="report-title"><div class="box">OFFICIAL PAYMENT RECEIPT</div><p>Receipt No: ${escapeHtml(receiptNumber || '—')}<br>Generated: ${escapeHtml(completedAt)}</p></div></div><div class="section-title">STUDENT / PAYER INFORMATION</div><div class="student-box"><div class="avatar">${escapeHtml((student?.fullName || 'S').split(' ').map((part) => part[0]).join('').slice(0,2).toUpperCase())}</div><div class="info"><div><span>Student Name:</span><br><b>${escapeHtml(student?.fullName || '—')}</b></div><div><span>Admission No:</span><br><b>${escapeHtml(student?.admissionNumber || '—')}</b></div><div><span>Class:</span><br><b>${escapeHtml(student?.className || '—')}</b></div><div><span>Payment Phone:</span><br><b>${escapeHtml(receiptTransaction.phoneNumber || '—')}</b></div></div><div></div></div><div class="section-title">PAYMENT RECORD</div><table class="table"><thead><tr><th>DATE & TIME</th><th>CATEGORY</th><th>AMOUNT (RWF)</th><th>PAYER / REFERENCE</th><th>STATUS</th></tr></thead><tbody><tr class="success-row"><td>${escapeHtml(completedAt)}</td><td>${escapeHtml(PAYMENT_OPTIONS.find((option) => option.category === receiptTransaction.category)?.label || receiptTransaction.category || '—')}</td><td>${escapeHtml(money(receiptTransaction.amount))}</td><td>${escapeHtml(receiptNumber || '—')}</td><td>SUCCESSFUL</td></tr></tbody></table><div class="total">TOTAL PAID: ${escapeHtml(money(receiptTransaction.amount))}</div><div class="footer"><div><b>REQUEST INFORMATION</b><br>Payment transaction: ${escapeHtml(String(receiptTransaction.transactionId || receiptTransaction.id || '—'))}<br>Generated from INONI school payment system<br>Receipt: ${escapeHtml(receiptNumber || '—')}</div><div class="qr">${qrSvg || ''}<div>SCAN TO VERIFY</div></div></div><div class="no-print"><button type="button" id="download-receipt">Download receipt</button></div></main></body></html>`);
    receiptWindow.document.close();
    const studentPhotoUrl = assetUrl(student?.photoKey || student?.photoUrl);
    const schoolLogo = receiptWindow.document.querySelector('.school img');
    const studentAvatar = receiptWindow.document.querySelector('.avatar');
    const studentBox = receiptWindow.document.querySelector('.student-box');
    if (studentBox) {
      studentBox.style.gridTemplateColumns = '126px minmax(0, 1fr)';
      studentBox.style.gap = '20px';
    }
    if (schoolLogo) {
      schoolLogo.addEventListener('error', () => {
        const fallback = receiptWindow.document.createElement('div');
        fallback.textContent = 'INONI';
        fallback.style.cssText = 'width:96px;height:96px;border-radius:14px;background:#17333d;color:#fff;display:grid;place-items:center;font-weight:bold;text-align:center;font-size:13px;padding:6px';
        schoolLogo.replaceWith(fallback);
      }, { once: true });
    }
    if (studentAvatar && studentPhotoUrl) {
      const initials = (student?.fullName || 'S').split(' ').map((part) => part[0]).join('').slice(0, 2).toUpperCase();
      const image = receiptWindow.document.createElement('img');
      image.alt = 'Student photo';
      image.style.cssText = 'width:100%;height:100%;object-fit:cover';
      image.addEventListener('error', () => {
        studentAvatar.textContent = initials;
      }, { once: true });
      studentAvatar.replaceChildren(image);
      studentAvatar.style.overflow = 'hidden';
      image.src = studentPhotoUrl;
    }
    const logoElement = receiptWindow.document.querySelector('.school img, .school > div:first-child');
    if (logoElement) {
      logoElement.style.width = '96px';
      logoElement.style.height = '96px';
      logoElement.style.borderRadius = '14px';
    }
    const reportTitle = receiptWindow.document.querySelector('.report-title .box');
    if (reportTitle) {
      const heading = receiptWindow.document.createElement('span');
      heading.textContent = 'PAYMENT HISTORY REPORT';
      const subtitle = receiptWindow.document.createElement('small');
      subtitle.textContent = 'OFFICIAL STUDENT PAYMENT RECORD';
      reportTitle.replaceChildren(heading, subtitle);
    }
    const studentHeading = receiptWindow.document.querySelector('.section-title');
    if (studentHeading) studentHeading.textContent = 'STUDENT INFORMATION';
    if (studentAvatar) {
      studentAvatar.style.width = '126px';
      studentAvatar.style.height = '140px';
      studentAvatar.style.borderRadius = '10px';
      studentAvatar.style.fontSize = '32px';
    }
    const studentInfo = receiptWindow.document.querySelector('.student-box .info');
    if (studentInfo) {
      Array.from(studentInfo.children).forEach((field) => {
        const label = field.querySelector('span');
        label?.nextElementSibling?.remove();
        field.style.display = 'grid';
        field.style.gridTemplateColumns = '105px minmax(0, 1fr)';
        field.style.alignItems = 'baseline';
        if (label) label.style.color = '#52657e';
      });
    }
    const receiptFooter = receiptWindow.document.querySelector('.footer');
    const requestInformation = receiptFooter?.querySelector(':scope > div:not(.qr)');
    const qrSection = receiptFooter?.querySelector('.qr');
    if (receiptFooter && requestInformation && qrSection) {
      const footerStyle = receiptWindow.document.createElement('style');
      footerStyle.textContent = `
        .sheet{border-top:8px solid #16823b;padding-top:24px}
        .top{align-items:flex-start;flex-wrap:wrap;border-bottom:0;margin-bottom:18px;padding-bottom:0}
        .school{flex:1 1 280px;gap:18px;min-width:0}
        .school h1{text-transform:uppercase;line-height:1.2}
        .report-title{flex:1 1 280px}
        .report-title .box{display:grid;gap:7px;text-align:center}
        .report-title .box small{font-size:11px}
        .section-title{border-radius:7px;background:#c5e3f8}
        .student-box{grid-template-columns:126px minmax(0,1fr);gap:20px;border:2px solid #d1e2ef;border-radius:9px}
        .info{align-content:center;gap:10px 24px}
        .info>div{font-size:12px}
        .info b{color:#263d5b}
        .footer{align-items:flex-start;gap:24px;padding:16px 0 20px;line-height:1.6}
        .footer>div:first-child{min-width:0}
        .footer .qr{min-width:160px;text-align:center}
        .footer .qr svg{display:block;margin:0 auto 4px}
        .receipt-bottom-bar{display:flex;justify-content:space-between;gap:16px;border-top:5px solid #16823b;background:#173f78;color:#fff;padding:12px 34px;margin:36px -34px -28px;font-size:11px;font-weight:bold}
        @media(max-width:640px){.info{grid-template-columns:1fr}.footer{flex-direction:column}.footer .qr{align-self:flex-end}.receipt-bottom-bar{flex-direction:column;gap:5px}}
        @media print{body{-webkit-print-color-adjust:exact;print-color-adjust:exact}.receipt-bottom-bar{margin:36px -18px -18px;padding:12px 18px}}
      `;
      receiptWindow.document.head.appendChild(footerStyle);

      const requestHeading = receiptWindow.document.createElement('b');
      requestHeading.textContent = 'REQUEST INFORMATION';
      requestInformation.replaceChildren(requestHeading);
      [
        `Payment transaction: ${String(receiptTransaction.transactionId || receiptTransaction.id || '—')}`,
        `Payment phone: ${String(receiptTransaction.phoneNumber || '—')}`,
        `Generated from INONI school payment system · ${completedAt}`,
        `Receipt: ${receiptNumber || '—'}`,
      ].forEach((value) => {
        const line = receiptWindow.document.createElement('div');
        line.textContent = value;
        requestInformation.appendChild(line);
      });

      const receiptCode = receiptWindow.document.createElement('div');
      receiptCode.textContent = `Code: ${receiptNumber || '—'}`;
      qrSection.appendChild(receiptCode);

      const bottomBar = receiptWindow.document.createElement('footer');
      bottomBar.className = 'receipt-bottom-bar';
      const schoolLabel = receiptWindow.document.createElement('span');
      schoolLabel.textContent = selectedSchool?.schoolName || 'School';
      const systemLabel = receiptWindow.document.createElement('span');
      systemLabel.textContent = 'Computer-generated payment history · © FKAMS';
      bottomBar.append(schoolLabel, systemLabel);
      receiptFooter.after(bottomBar);
    }
    const downloadButton = receiptWindow.document.querySelector('#download-receipt');
    const downloadReceiptPdf = async () => {
      if (!downloadButton) return;
      const sheet = receiptWindow.document.querySelector('.sheet');
      if (!sheet) {
        downloadButton.textContent = 'Receipt unavailable';
        downloadButton.disabled = true;
        return;
      }
      downloadButton.disabled = true;
      downloadButton.textContent = 'Preparing receipt…';
      try {
        const imagesLoaded = Array.from(receiptWindow.document.images).map((image) => image.complete
          ? Promise.resolve()
          : new Promise((resolve) => {
            image.addEventListener('load', resolve, { once: true });
            image.addEventListener('error', resolve, { once: true });
          }));
        await Promise.all(imagesLoaded);
        const canvas = await html2canvas(sheet, {
          backgroundColor: '#ffffff',
          imageTimeout: 15000,
          logging: false,
          scale: 2,
          useCORS: true,
          windowHeight: receiptWindow.document.documentElement.clientHeight,
          windowWidth: receiptWindow.document.documentElement.clientWidth,
          onclone: (clonedDocument) => {
            clonedDocument.querySelectorAll('.no-print').forEach((element) => {
              element.style.display = 'none';
            });
          },
        });
        const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
        const margin = 8;
        const pageWidth = pdf.internal.pageSize.getWidth();
        const pageHeight = pdf.internal.pageSize.getHeight();
        const imageScale = Math.min(
          (pageWidth - margin * 2) / canvas.width,
          (pageHeight - margin * 2) / canvas.height,
        );
        const imageWidth = canvas.width * imageScale;
        const imageHeight = canvas.height * imageScale;
        const imageX = (pageWidth - imageWidth) / 2;
        const imageY = (pageHeight - imageHeight) / 2;
        pdf.addImage(canvas.toDataURL('image/png'), 'PNG', imageX, imageY, imageWidth, imageHeight);
        const safeReceiptNumber = receiptNumber.replace(/[^A-Z0-9-]/g, '-') || 'receipt';
        pdf.save(`payment-receipt-${safeReceiptNumber}.pdf`);
        downloadButton.textContent = 'Receipt downloaded';
        receiptWindow.setTimeout(() => {
          downloadButton.disabled = false;
          downloadButton.textContent = 'Download receipt';
        }, 3000);
      } catch (downloadError) {
        console.error('[Payment receipt] Unable to create PDF:', downloadError);
        downloadButton.disabled = false;
        downloadButton.textContent = 'Download failed — try again';
      }
    };
    downloadButton?.addEventListener('click', () => { void downloadReceiptPdf(); });
    receiptWindow.focus();
    if (download && downloadButton) void downloadReceiptPdf();
  };
  const activeOption = PAYMENT_OPTIONS.find((option) => option.category === category);

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6 p-5 sm:p-8">
      <div data-payment-receipt-qr className="fixed left-[-9999px] top-0" aria-hidden="true">
        <QRCodeSVG value={`${window.location.origin}/school-payment`} size={78} level="M" bgColor="#ffffff" fgColor="#17333d" />
      </div>
      <button type="button" disabled={step === 'transaction' && transaction?.status === 'pending'} onClick={() => {
        if (step === 'transaction' && transaction?.status === 'pending') return;
        setError('');
        if (step === 'menu') {
          if (onExit) onExit();
          return;
        }
        setStep(step === 'student' ? 'menu'
          : step === 'receipt-search' ? 'menu'
          : step === 'receipts' ? 'receipt-search'
          : step === 'pocket-details' ? 'student'
            : step === 'pocket-confirm' ? 'pocket-details'
              : step === 'school-confirm' ? 'phone'
                : step === 'phone' ? 'decision'
                  : step === 'decision' || step === 'balances' ? 'student' : 'decision');
      }} className="inline-flex items-center gap-2 text-xs font-bold text-cyan-800 hover:text-cyan-950 disabled:cursor-not-allowed disabled:opacity-40">
        <ArrowLeft size={15} />Back
      </button>

      <section className="rounded-3xl bg-gradient-to-r from-[#09619F] via-[#0966A9] to-[#096BAF] p-6 text-white shadow-xl sm:p-8">
        <div className="flex items-center gap-4">
          <div className="grid h-14 w-14 place-items-center rounded-2xl bg-white/10 text-cyan-100"><CreditCard size={27} /></div>
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-teal-200">{selectedSchool?.schoolName || 'School payments'}</p>
            <h1 className="mt-2 font-display text-2xl font-bold sm:text-3xl">{publicAccess ? 'Pay our school' : 'Parent Payments'}</h1>
            <p className="mt-2 text-sm text-slate-300">Check an unpaid balance and pay securely using Mobile Money.</p>
          </div>
        </div>
      </section>

      {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>}

      {step === 'menu' && <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        <h2 className="font-display text-lg font-bold text-slate-800">Choose the number related to the payment you want</h2>
        <div className="mt-4 space-y-2">
          {PAYMENT_OPTIONS.map((option) => <button key={option.category} type="button" onClick={() => chooseOption(option)} className="flex w-full items-center gap-4 rounded-xl border border-slate-200 px-4 py-3 text-left text-sm font-semibold text-slate-700 hover:border-cyan-300 hover:bg-cyan-50">
            <span className="grid h-8 w-8 place-items-center rounded-full bg-cyan-100 text-xs font-bold text-cyan-900">{option.number}</span>{option.label}
          </button>)}
          <button type="button" onClick={() => chooseOption(null)} className="flex w-full items-center gap-4 rounded-xl border border-slate-200 px-4 py-3 text-left text-sm font-semibold text-slate-700 hover:border-cyan-300 hover:bg-cyan-50">
            <span className="grid h-8 w-8 place-items-center rounded-full bg-amber-100 text-xs font-bold text-amber-900">0</span>Check unpaid balances
          </button>
          <button type="button" onClick={() => { setCategory(''); setStudentNumber(''); setReceiptPhone(''); setReceipts([]); setError(''); setStep('receipt-search'); }} className="flex w-full items-center gap-4 rounded-xl border border-cyan-200 bg-cyan-50/50 px-4 py-3 text-left text-sm font-semibold text-cyan-900 hover:border-cyan-400">
            <span className="grid h-8 w-8 place-items-center rounded-full bg-cyan-200 text-xs font-bold text-cyan-900">7</span>View payment receipts
          </button>
        </div>
      </section>}

      {step === 'receipt-search' && <form onSubmit={submitReceiptLookup} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        <h2 className="font-display text-lg font-bold text-slate-800">Find payment receipts</h2>
        <p className="mt-2 text-sm text-slate-500">Enter the student admission number and the mobile-money phone number used for payment.</p>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <label className="grid gap-2 text-xs font-bold text-slate-600">Student admission number<input required value={studentNumber} onChange={(event) => setStudentNumber(event.target.value)} placeholder="Student admission number" className="rounded-xl border border-slate-200 px-4 py-3 text-sm font-normal" /></label>
          <label className="grid gap-2 text-xs font-bold text-slate-600">Payment phone number<input required value={receiptPhone} onChange={(event) => setReceiptPhone(event.target.value)} placeholder="07XXXXXXXX or +2507XXXXXXXX" className="rounded-xl border border-slate-200 px-4 py-3 text-sm font-normal" /></label>
        </div>
        <button disabled={loading} className="mt-5 rounded-xl bg-[#147c8f] px-5 py-3 text-sm font-bold text-white disabled:opacity-50">{loading ? 'Searching...' : 'Find receipts'}</button>
      </form>}

      {step === 'receipts' && <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        <h2 className="font-display text-lg font-bold text-slate-800">Payment receipts</h2>
        <p className="mt-1 text-sm text-slate-500">{student?.fullName} · {student?.admissionNumber}</p>
        {!receipts.length && <p className="mt-5 rounded-xl bg-slate-50 p-4 text-sm text-slate-600">No successful payments matched those details.</p>}
        <div className="mt-5 space-y-3">
          {receipts.map((receipt) => <div key={receipt.id} className="flex flex-col gap-3 rounded-xl border border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div><p className="font-bold text-slate-800">{receipt.categoryLabel} · {money(receipt.amount)}</p><p className="mt-1 text-xs text-slate-500">{receipt.reference || receipt.id} · {receipt.completedAt ? new Date(receipt.completedAt).toLocaleString() : 'Date unavailable'}</p></div>
            <button type="button" onClick={() => openReceipt(false, { ...receipt, status: 'successful', transactionId: receipt.id })} className="inline-flex items-center justify-center gap-2 rounded-xl border border-cyan-200 bg-cyan-50 px-4 py-2.5 text-xs font-bold text-cyan-800"><Download size={15} />View receipt</button>
          </div>)}
        </div>
      </section>}

      {step === 'student' && <form onSubmit={submitStudentNumber} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        <h2 className="font-display text-lg font-bold text-slate-800">{category === 'pocket-money' ? 'Student pocket money' : category ? `Check ${activeOption?.label} balance` : 'Check unpaid balances'}</h2>
        <p className="mt-2 text-sm text-slate-500">{publicAccess ? 'Enter the student’s admission number.' : 'Enter the student number or admission number of a child linked to your account.'}</p>
        <div className="mt-5 flex flex-col gap-3 sm:flex-row">
          <input autoFocus required maxLength={120} value={studentNumber} onChange={(event) => setStudentNumber(event.target.value)} placeholder={publicAccess ? 'Student admission number' : 'Student number or admission number'} className="min-w-0 flex-1 rounded-xl border border-slate-200 px-4 py-3 text-sm" />
          <button type="submit" disabled={loading} className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#147c8f] px-5 py-3 text-sm font-bold text-white disabled:opacity-50">{loading ? <LoaderCircle size={16} className="animate-spin" /> : <CircleDollarSign size={16} />}{category === 'pocket-money' ? 'Continue' : 'Check balance'}</button>
        </div>
      </form>}

      {step === 'pocket-details' && student && <form onSubmit={submitPocketDetails} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-800">Add student pocket money</h2>
          <p className="mt-1 text-sm text-slate-500">Enter the Mobile Money number and amount to send.</p>
        </div>
        <label className="block text-xs font-bold text-slate-600">Phone number to pay from
          <span className="mt-2 flex items-center gap-2 rounded-xl border border-slate-200 px-3"><Smartphone size={17} className="shrink-0 text-cyan-700" /><input autoFocus required maxLength={20} inputMode="tel" value={phoneNumber} onChange={(event) => setPhoneNumber(event.target.value)} placeholder="07XXXXXXXX or +2507XXXXXXXX" className="min-w-0 flex-1 py-3 text-sm font-normal outline-none" /></span>
        </label>
        <label className="block text-xs font-bold text-slate-600">Amount (RWF)
          <input required min="1" max="100000000" step="1" type="number" inputMode="numeric" value={pocketAmount} onChange={(event) => setPocketAmount(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-200 px-4 py-3 text-sm font-normal" />
        </label>
        <p className="flex items-start gap-2 text-xs leading-5 text-slate-500"><ShieldCheck size={15} className="mt-0.5 shrink-0 text-emerald-700" />A secure Mobile Money PIN prompt will appear on your phone. The school never receives or stores your PIN.</p>
        <button type="submit" className="rounded-xl bg-[#147c8f] px-5 py-3 text-sm font-bold text-white">Review payment</button>
      </form>}

      {step === 'pocket-confirm' && student && <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wide text-cyan-700">{selectedSchool?.schoolName || student.className || 'Student'}</p>
          <h2 className="mt-1 font-display text-lg font-bold text-slate-800">{student.fullName}</h2>
          <p className="mt-1 text-xs text-slate-500">Admission number: {student.admissionNumber}</p>
        </div>
        <div className="rounded-xl bg-cyan-50 p-4 text-sm text-slate-700">
          <p>Top-up amount: <strong>{money(pocketAmount)}</strong></p>
          <p className="mt-1">Paying from: <strong>{phoneNumber}</strong></p>
          {!publicAccess && <p className="mt-1">Current pocket money: <strong>{money(pocketBalance)}</strong></p>}
        </div>
        <button type="button" disabled={loading} onClick={() => void confirmPocketPayment()} className="inline-flex items-center gap-2 rounded-xl bg-[#147c8f] px-5 py-3 text-sm font-bold text-white disabled:opacity-50">
          {loading ? <LoaderCircle size={16} className="animate-spin" /> : <CheckCircle2 size={16} />}Confirm and send PIN prompt
        </button>
      </section>}

      {(step === 'decision' || step === 'balances') && student && <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wide text-cyan-700">{student.className || 'Student'}</p>
          <h2 className="mt-1 font-display text-lg font-bold text-slate-800">{student.fullName}</h2>
          <p className="mt-1 text-xs text-slate-500">Admission number: {student.admissionNumber || '—'}</p>
        </div>
        {step === 'decision' && selectedBalance && <div className="rounded-xl bg-cyan-50 p-4">
          <p className="text-sm font-semibold text-slate-700">Dear parent, your student’s unpaid {activeOption?.label} is <strong>{money(selectedBalance.unpaid)}</strong>.</p>
          {selectedBalance.carriedUnpaid > 0 && <p className="mt-2 text-sm font-semibold text-amber-800">The previous academic year is closed. {money(selectedBalance.carriedUnpaid)} unpaid from that year has been added to the {selectedBalance.academicYear} balance.</p>}
          {selectedBalance.credit > 0 && <p className="mt-2 text-sm font-semibold text-emerald-700">Available credit for future use: {money(selectedBalance.credit)}</p>}
          {selectedBalance.futureUseFromPriorYear > 0 && <p className="mt-2 text-sm font-semibold text-emerald-700">Future-use credit of {money(selectedBalance.futureUseFromPriorYear)} from the previous year has been applied.</p>}
          <p className="mt-2 text-xs text-slate-500">Choose Pay to enter the amount you want to pay. Any extra will be kept as credit for future school charges.</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" onClick={() => void startPayment()} className="rounded-xl bg-[#147c8f] px-5 py-3 text-xs font-bold text-white">Pay</button>
            <button type="button" onClick={reset} className="rounded-xl border border-slate-200 bg-white px-5 py-3 text-xs font-bold text-slate-700">2. No</button>
          </div>
          {selectedBalance.unpaid <= 0 && <p className="mt-3 text-xs font-semibold text-emerald-700">There is no unpaid balance. You can pay in advance for future school charges.</p>}
        </div>}
        {step === 'balances' && <div className="space-y-2">
          <h3 className="font-semibold text-slate-700">Unpaid balances</h3>
          {balances.map((balance) => <div key={balance.category} className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 p-4 sm:flex-row sm:items-center">
            <div><p className="text-sm font-bold text-slate-800">{balance.label}</p><p className="mt-1 text-xs text-slate-500">Unpaid: {money(balance.unpaid)} · Paid: {money(balance.paid)} · Future credit: {money(balance.credit)}</p>{balance.carriedUnpaid > 0 && <p className="mt-1 text-xs font-semibold text-amber-800">Closed-year unpaid carried forward: {money(balance.carriedUnpaid)}</p>}{balance.futureUseFromPriorYear > 0 && <p className="mt-1 text-xs font-semibold text-emerald-700">Prior-year future use applied: {money(balance.futureUseFromPriorYear)}</p>}</div>
            <button type="button" onClick={() => { setCategory(balance.category); void startPayment(balance.category); }} className="rounded-lg bg-[#147c8f] px-4 py-2.5 text-xs font-bold text-white">Pay an amount</button>
          </div>)}
        </div>}
      </section>}

      {step === 'phone' && student && selectedBalance && <form onSubmit={submitPaymentDetails} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        <h2 className="font-display text-lg font-bold text-slate-800">Enter payment details</h2>
        <p className="text-sm text-slate-600">{activeOption?.label} for {student.fullName}: unpaid <strong>{money(selectedBalance.unpaid)}</strong></p>
        {selectedBalance.credit > 0 && <p className="text-sm font-semibold text-emerald-700">Available credit for future use: {money(selectedBalance.credit)}</p>}
        <label className="block text-xs font-bold text-slate-600">Amount to pay (RWF)
          <input autoFocus required min="1" max="100000000" step="1" type="number" inputMode="numeric" value={schoolAmount} onChange={(event) => setSchoolAmount(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-200 px-4 py-3 text-sm font-normal" />
        </label>
        <label className="block text-xs font-bold text-slate-600">Enter the phone number to pay from
          <span className="mt-2 flex items-center gap-2 rounded-xl border border-slate-200 px-3"><Smartphone size={17} className="shrink-0 text-cyan-700" /><input required maxLength={20} inputMode="tel" value={phoneNumber} onChange={(event) => setPhoneNumber(event.target.value)} placeholder="07XXXXXXXX or +2507XXXXXXXX" className="min-w-0 flex-1 py-3 text-sm font-normal outline-none" /></span>
        </label>
        <p className="flex items-start gap-2 text-xs leading-5 text-slate-500"><ShieldCheck size={15} className="mt-0.5 shrink-0 text-emerald-700" />After confirmation, Africa’s Talking will send a secure Mobile Money PIN prompt to this phone. The school never receives or stores your PIN.</p>
        <button type="submit" disabled={loading} className="inline-flex items-center gap-2 rounded-xl bg-[#147c8f] px-5 py-3 text-sm font-bold text-white disabled:opacity-50">Review payment</button>
      </form>}

      {step === 'school-confirm' && student && selectedBalance && <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wide text-cyan-700">{selectedSchool?.schoolName || student.className || 'Student'}</p>
          <h2 className="mt-1 font-display text-lg font-bold text-slate-800">{student.fullName}</h2>
          <p className="mt-1 text-xs text-slate-500">Admission number: {student.admissionNumber}</p>
        </div>
        <div className="rounded-xl bg-cyan-50 p-4 text-sm text-slate-700">
          <p>{activeOption?.label} payment: <strong>{money(schoolAmount)}</strong></p>
          <p className="mt-1">Current unpaid amount: <strong>{money(selectedBalance.unpaid)}</strong></p>
          <p className="mt-1">Paying from: <strong>{phoneNumber}</strong></p>
          {Number(schoolAmount) > selectedBalance.unpaid && <p className="mt-2 text-xs font-semibold text-emerald-700">The amount above the current unpaid balance will remain as credit for future school charges.</p>}
        </div>
        <button type="button" disabled={loading} onClick={() => void confirmPayment()} className="inline-flex items-center gap-2 rounded-xl bg-[#147c8f] px-5 py-3 text-sm font-bold text-white disabled:opacity-50">
          {loading ? <LoaderCircle size={16} className="animate-spin" /> : <CheckCircle2 size={16} />}Confirm and send PIN prompt
        </button>
      </section>}

      {step === 'transaction' && transaction && <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        <div className="flex items-start gap-3">
          {transaction.status === 'successful' ? <CheckCircle2 size={24} className="mt-0.5 text-emerald-600" /> : transaction.status === 'failed' || transaction.status === 'review_required' ? <XCircle size={24} className="mt-0.5 text-rose-600" /> : <LoaderCircle size={24} className="mt-0.5 animate-spin text-cyan-700" />}
          <div>
            {(() => {
              const providerStatus = String(transaction.providerStatus || '').toUpperCase();
              const cancelled = ['CANCELLED', 'CANCELED', 'REJECTED', 'DECLINED'].includes(providerStatus);
              const title = transaction.status === 'successful' ? 'Payment successful' : cancelled ? 'Payment cancelled' : transaction.status === 'failed' ? 'Payment not completed' : transaction.status === 'review_required' ? 'Payment needs review' : 'Payment request pending';
              const message = transaction.status === 'successful'
                ? `${money(transaction.amount)} ${category === 'pocket-money' ? `has been added to ${student?.fullName}’s pocket money.` : `has been recorded for ${student?.fullName}.`}`
                : cancelled
                  ? 'The payment request was cancelled or rejected. No money should be recorded and no receipt is available.'
                  : transaction.status === 'failed'
                    ? (transaction.description || 'The payment was not completed. No receipt is available.')
                    : transaction.status === 'review_required'
                      ? (transaction.description || 'This payment needs verification by the school. Please contact the school before retrying.')
                      : (transaction.description || 'Your payment request is pending. Approve or enter the PIN prompt on your phone. This page will update automatically.');
              return <><h2 className={`font-display text-lg font-bold ${cancelled ? 'text-rose-700' : 'text-slate-800'}`}>{title}</h2><p className="mt-2 text-sm text-slate-600">{message}</p></>;
            })()}
            {transaction.status === 'successful' && category === 'pocket-money' && <p className="mt-2 text-xs font-semibold text-emerald-700">New balance: {money(pocketBalance)}</p>}
            {transaction.status === 'successful' && category !== 'pocket-money' && selectedBalance && <p className="mt-2 text-xs text-slate-600">Remaining unpaid: {money(selectedBalance.unpaid)}</p>}
            {transaction.status === 'successful' && category !== 'pocket-money' && selectedBalance?.credit > 0 && <p className="mt-2 text-xs font-semibold text-emerald-700">Available credit for future school charges: {money(selectedBalance.credit)}</p>}
            {transaction.status === 'review_required' && <p className="mt-2 text-xs text-slate-500">Payment reference: {String(transaction.transactionId || transaction.id || '').slice(-8).toUpperCase()}</p>}
            {transaction.status === 'pending' && <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">Pending: check the Mobile Money PIN prompt on your phone. Please do not submit another payment yet.</p>}
          </div>
        </div>
        {transaction.status === 'successful' && <div className="mt-5 flex flex-wrap gap-3">
          <button type="button" onClick={() => openReceipt(false)} className="inline-flex items-center gap-2 rounded-xl border border-cyan-200 bg-cyan-50 px-4 py-2.5 text-xs font-bold text-cyan-800"><Download size={15} />View receipt</button>
          <button type="button" onClick={() => openReceipt(true)} className="inline-flex items-center gap-2 rounded-xl bg-[#147c8f] px-4 py-2.5 text-xs font-bold text-white"><Download size={15} />Download receipt</button>
        </div>}
        {transaction.status !== 'pending' && <button type="button" onClick={reset} className="mt-5 rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-bold text-slate-700">Back to payments</button>}
      </section>}

      {loading && step !== 'student' && <p className="text-center text-xs text-slate-500">Loading…</p>}
    </div>
  );
}
