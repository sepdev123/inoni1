const crypto = require('node:crypto');

function kitovuConfig() {
  const apiKey = process.env.KITOVUPAY_API_KEY;
  const apiSecret = process.env.KITOVUPAY_API_SECRET;
  const baseUrl = process.env.KITOVUPAY_GATEWAY_BASE_URL;
  if (!apiKey || !apiSecret || !baseUrl) {
    throw Object.assign(new Error('KitovuPay is not configured.'), { code: 'KITOVUPAY_NOT_CONFIGURED' });
  }
  return { apiKey, apiSecret, baseUrl: baseUrl.replace(/\/$/, '') };
}

function compactJson(value) {
  return JSON.stringify(value, (_key, item) => item, 0).replace(/[\u2028\u2029]/g, '');
}

function kitovuRequest(method, path, body) {
  const { apiKey, apiSecret, baseUrl } = kitovuConfig();
  const timestamp = Date.now().toString();
  const signingPayload = compactJson({ method: method.toUpperCase(), path, body });
  const signature = crypto.createHmac('sha256', apiSecret)
    .update(signingPayload, 'utf8')
    .digest('hex');
  return {
    url: `${baseUrl}${path}`,
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'x-api-signature': signature,
      'x-api-timestamp': timestamp,
    },
  };
}

async function kitovuPost(path, body) {
  const request = kitovuRequest('POST', path, body);
  const response = await fetch(request.url, {
    method: 'POST',
    headers: request.headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  });
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text ? { message: text } : null; }
  return { ok: response.ok, status: response.status, data, text };
}

function kitovuCallbackUrl() {
  const callbackSecret = process.env.KITOVUPAY_CALLBACK_SECRET;
  const callbackUrl = process.env.KITOVUPAY_CALLBACK_URL;
  if (!callbackSecret || callbackSecret.length < 32 || !callbackUrl) {
    throw Object.assign(new Error('Configure KITOVUPAY_CALLBACK_SECRET and KITOVUPAY_CALLBACK_URL.'), {
      code: 'KITOVUPAY_CALLBACK_NOT_CONFIGURED',
    });
  }
  const url = new URL(callbackUrl);
  url.searchParams.set('token', callbackSecret);
  return url.toString();
}

async function kitovuTransactionStatus(externalId) {
  const { apiKey, baseUrl } = kitovuConfig();
  const response = await fetch(`${baseUrl}/merchant-transaction/payment/${encodeURIComponent(externalId)}`, {
    method: 'GET',
    headers: { Accept: 'application/json', 'x-api-key': apiKey },
    signal: AbortSignal.timeout(30000),
  });
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text ? { message: text } : null; }
  return { ok: response.ok, status: response.status, data };
}

module.exports = { kitovuPost, kitovuRequest, kitovuCallbackUrl, kitovuTransactionStatus };
