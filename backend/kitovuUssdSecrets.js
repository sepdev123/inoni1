const crypto = require('node:crypto');

const KITOVU_USSD_AUTH_SETTING = 'kitovu_ussd_auth_secret';

function encryptionKey() {
  const jwtSecret = String(process.env.JWT_SECRET || '');
  if (!jwtSecret) {
    throw Object.assign(new Error('JWT_SECRET is required to encrypt the Kitovu USSD authorization value.'), {
      statusCode: 503,
    });
  }
  return crypto.createHmac('sha256', jwtSecret)
    .update('inoni:kitovu-ussd-auth:v1')
    .digest();
}

function encryptKitovuUssdAuthorization(value) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return {
    version: 1,
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    ciphertext: ciphertext.toString('base64'),
  };
}

function decryptKitovuUssdAuthorization(value) {
  const encrypted = typeof value === 'string' ? JSON.parse(value) : value;
  if (!encrypted || encrypted.version !== 1 || !encrypted.iv || !encrypted.tag || !encrypted.ciphertext) {
    throw new Error('Stored Kitovu USSD authorization value is invalid.');
  }
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    encryptionKey(),
    Buffer.from(encrypted.iv, 'base64'),
  );
  decipher.setAuthTag(Buffer.from(encrypted.tag, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(encrypted.ciphertext, 'base64')),
    decipher.final(),
  ]).toString('utf8');
}

async function getKitovuUssdAuthorization({ pool, runWithSchoolContext }) {
  const query = () => pool.query(`SELECT setting_value AS value
      FROM platform_settings
      WHERE setting_key = ?
      LIMIT 1`, [KITOVU_USSD_AUTH_SETTING]);
  const [rows] = runWithSchoolContext
    ? await runWithSchoolContext({ platformAdmin: true }, query)
    : await query();
  const stored = rows?.[0];
  if (stored) return decryptKitovuUssdAuthorization(stored.value);
  return String(process.env.KITOVUPAY_USSD_AUTH || '').trim() || null;
}

module.exports = {
  KITOVU_USSD_AUTH_SETTING,
  decryptKitovuUssdAuthorization,
  encryptKitovuUssdAuthorization,
  getKitovuUssdAuthorization,
};
