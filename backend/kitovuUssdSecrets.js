const crypto = require('node:crypto');

const KITOVU_USSD_AUTH_SETTING = 'kitovu_ussd_auth_secret';
const KITOVU_MERCHANT_ID_SETTING = 'kitovu_merchant_id';

function encryptionKey(purpose) {
  const jwtSecret = String(process.env.JWT_SECRET || '');
  if (!jwtSecret) {
    throw Object.assign(new Error('JWT_SECRET is required to encrypt Kitovu integration settings.'), {
      statusCode: 503,
    });
  }
  return crypto.createHmac('sha256', jwtSecret)
    .update(`inoni:${purpose}:v1`)
    .digest();
}

function encryptKitovuSetting(value, purpose) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(purpose), iv);
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return {
    version: 1,
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    ciphertext: ciphertext.toString('base64'),
  };
}

function decryptKitovuSetting(value, purpose) {
  const encrypted = typeof value === 'string' ? JSON.parse(value) : value;
  if (!encrypted || encrypted.version !== 1 || !encrypted.iv || !encrypted.tag || !encrypted.ciphertext) {
    throw new Error('Stored Kitovu integration setting is invalid.');
  }
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    encryptionKey(purpose),
    Buffer.from(encrypted.iv, 'base64'),
  );
  decipher.setAuthTag(Buffer.from(encrypted.tag, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(encrypted.ciphertext, 'base64')),
    decipher.final(),
  ]).toString('utf8');
}

function encryptKitovuUssdAuthorization(value) {
  return encryptKitovuSetting(value, 'kitovu-ussd-auth');
}

function decryptKitovuUssdAuthorization(value) {
  return decryptKitovuSetting(value, 'kitovu-ussd-auth');
}

function encryptKitovuMerchantId(value) {
  return encryptKitovuSetting(value, 'kitovu-merchant-id');
}

function decryptKitovuMerchantId(value) {
  return decryptKitovuSetting(value, 'kitovu-merchant-id');
}

async function getKitovuSetting({ pool, runWithSchoolContext }, settingKey) {
  const query = () => pool.query(`SELECT setting_value AS value
      FROM platform_settings
      WHERE setting_key = ?
      LIMIT 1`, [settingKey]);
  const [rows] = runWithSchoolContext
    ? await runWithSchoolContext({ platformAdmin: true }, query)
    : await query();
  return rows?.[0] || null;
}

async function getKitovuUssdAuthorization({ pool, runWithSchoolContext }) {
  const stored = await getKitovuSetting({ pool, runWithSchoolContext }, KITOVU_USSD_AUTH_SETTING);
  if (stored) return decryptKitovuUssdAuthorization(stored.value);
  return String(process.env.KITOVUPAY_USSD_AUTH || '').trim() || null;
}

async function getKitovuMerchantId({ pool, runWithSchoolContext }) {
  const stored = await getKitovuSetting({ pool, runWithSchoolContext }, KITOVU_MERCHANT_ID_SETTING);
  return stored ? decryptKitovuMerchantId(stored.value).trim() : null;
}

module.exports = {
  KITOVU_MERCHANT_ID_SETTING,
  KITOVU_USSD_AUTH_SETTING,
  decryptKitovuMerchantId,
  decryptKitovuUssdAuthorization,
  encryptKitovuMerchantId,
  encryptKitovuUssdAuthorization,
  getKitovuMerchantId,
  getKitovuUssdAuthorization,
};
