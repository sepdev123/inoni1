function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>'"]/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    "'": '&#39;',
    '"': '&quot;',
  })[character]);
}

function buildBrandedEmailHtml(content, { schoolName = 'Forever King Academy' } = {}) {
  const safeSchoolName = escapeHtml(schoolName || 'Forever King Academy');
  return `<!doctype html><html><body style="margin:0;padding:24px 12px;background:#eef5f7;font-family:Arial,sans-serif;color:#17333d">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:640px;margin:0 auto;background:#fff;border:1px solid #dbe7eb;border-radius:16px;overflow:hidden">
      <tr><td align="center" style="padding:24px 20px 20px;background:#17333d">
        <img src="cid:fkams-message-photo" width="112" height="112" alt="School representative" style="display:block;width:112px;height:112px;border:4px solid #bcebe3;border-radius:56px;object-fit:cover">
        <img src="cid:inoni-brand-logo" width="180" alt="INONI" style="display:block;width:180px;max-width:100%;height:auto;margin:16px auto 10px;padding:5px 9px;border-radius:10px;background:#fff">
        <p style="margin:0;color:#a9e7df;font-size:12px;font-weight:700;letter-spacing:1.2px">INONI EDUCATION SYSTEM</p>
        <p style="margin:6px 0 0;color:#fff;font-size:18px;font-weight:700;letter-spacing:.4px">${safeSchoolName}</p>
        <p style="margin:6px 0 0;color:#a9e7df;font-size:10px;font-weight:700;letter-spacing:2px">FKAMS · SCHOOL UPDATE</p>
      </td></tr>
      <tr><td style="padding:26px 24px;color:#17333d;font-size:15px;line-height:1.65">${content || ''}</td></tr>
      <tr><td style="padding:15px 24px;background:#f1f8f8;border-top:1px solid #dbe7eb;color:#587078;text-align:center;font-size:11px">This message was sent by INONI Education System for ${safeSchoolName}.</td></tr>
    </table>
  </body></html>`;
}

function buildWhatsAppMessage({ name, message, includeGreeting = true, schoolName = 'Forever King Academy' }) {
  const greeting = includeGreeting ? `Muraho ${name || 'there'},\n\n` : '';
  return `*INONI · FKAMS*\n\n${greeting}${message}\n\n_INONI Education System · ${schoolName || 'Forever King Academy'}_`;
}

module.exports = { buildBrandedEmailHtml, buildWhatsAppMessage, escapeHtml };
