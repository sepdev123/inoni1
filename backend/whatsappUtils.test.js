const assert = require('node:assert/strict');
const test = require('node:test');
const { resolveWhatsAppChatId } = require('./whatsappUtils');

test('resolves WhatsApp JIDs from strings and serialized IDs', () => {
  assert.equal(resolveWhatsAppChatId('250781234567@c.us', '+250781234567'), '250781234567@c.us');
  assert.equal(resolveWhatsAppChatId({ _serialized: '250781234567@c.us' }, '+250781234567'), '250781234567@c.us');
});

test('reconstructs WhatsApp JIDs from Wid fields or the verified phone number', () => {
  assert.equal(resolveWhatsAppChatId({ user: '250781234567', server: 'c.us' }, '+250781234567'), '250781234567@c.us');
  assert.equal(resolveWhatsAppChatId({}, '+250781234567'), '250781234567@c.us');
  assert.equal(resolveWhatsAppChatId(undefined, null), null);
});
