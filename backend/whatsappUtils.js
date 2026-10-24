function resolveWhatsAppChatId(recipient, normalizedPhone) {
  const validChatId = (value) => typeof value === 'string'
    && /^\d+@(?:c\.us|s\.whatsapp\.net|lid)$/.test(value);

  if (validChatId(recipient)) return recipient;
  if (validChatId(recipient?._serialized)) return recipient._serialized;
  if (/^\d+$/.test(String(recipient?.user || ''))
    && ['c.us', 's.whatsapp.net', 'lid'].includes(recipient.server)) {
    return `${recipient.user}@${recipient.server}`;
  }

  const digits = String(normalizedPhone || '').replace(/\D/g, '');
  return digits ? `${digits}@c.us` : null;
}

module.exports = { resolveWhatsAppChatId };
