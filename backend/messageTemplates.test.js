const assert = require('node:assert/strict');
const test = require('node:test');
const { buildBrandedEmailHtml, buildWhatsAppMessage } = require('./messageTemplates');

test('branded email template places the supplied photo above message content', () => {
  const html = buildBrandedEmailHtml('<p>Permission approved.</p>');
  assert.match(html, /src="cid:fkams-message-photo"/);
  assert.match(html, /src="cid:inoni-brand-logo"/);
  assert.match(html, /INONI EDUCATION SYSTEM/);
  assert.match(html, /Forever King Academy/);
  assert.doesNotMatch(html, /FOREVER KING ACADEMY<\/p>/);
  assert.ok(html.indexOf('fkams-message-photo') < html.indexOf('Permission approved.'));
  assert.match(html, /#17333d/);
  assert.match(html, /#a9e7df/);
});

test('branded email escapes a school name supplied for its header', () => {
  const html = buildBrandedEmailHtml('<p>Attendance update.</p>', { schoolName: '<Academy & Friends>' });
  assert.match(html, /&lt;Academy &amp; Friends&gt;/);
  assert.doesNotMatch(html, /<Academy & Friends>/);
  assert.ok(html.indexOf('INONI EDUCATION SYSTEM') < html.indexOf('&lt;Academy &amp; Friends&gt;'));
});

test('WhatsApp message includes the FKAMS brand and preserves message content', () => {
  const message = buildWhatsAppMessage({ name: 'Parent', message: 'Permission approved.' });
  assert.match(message, /^\*INONI · FKAMS\*/);
  assert.match(message, /Muraho Parent,/);
  assert.match(message, /Permission approved\./);
  assert.match(message, /_INONI Education System · Forever King Academy_$/);
});
