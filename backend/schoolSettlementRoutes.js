const crypto = require('node:crypto');
const express = require('express');
const { kitovuPost, kitovuCallbackUrl, kitovuTransactionStatus } = require('./kitovuProvider');

const FREQUENCIES = new Set(['daily', 'weekly', 'biweekly', 'monthly']);
const SETTLEMENT_STATUSES = new Set(['pending', 'submitting', 'succeeded', 'failed']);

function encryptAccountReference(value) {
  const configuredKey = process.env.SETTLEMENT_ACCOUNT_ENCRYPTION_KEY;
  if (!configuredKey || configuredKey.length < 32) {
    throw Object.assign(new Error('SETTLEMENT_ACCOUNT_ENCRYPTION_KEY must be configured with at least 32 characters.'), {
      code: 'SETTLEMENT_ENCRYPTION_KEY_MISSING',
    });
  }
  const key = crypto.createHash('sha256').update(configuredKey).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return `${iv.toString('hex')}:${cipher.getAuthTag().toString('hex')}:${encrypted.toString('hex')}`;
}

function decryptAccountReference(value) {
  const configuredKey = process.env.SETTLEMENT_ACCOUNT_ENCRYPTION_KEY;
  if (!configuredKey || configuredKey.length < 32) throw new Error('Settlement account encryption is not configured.');
  const [ivHex, tagHex, encryptedHex] = String(value || '').split(':');
  if (!ivHex || !tagHex || !encryptedHex) throw new Error('Encrypted settlement account reference is invalid.');
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    crypto.createHash('sha256').update(configuredKey).digest(),
    Buffer.from(ivHex, 'hex'),
  );
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  return Buffer.concat([decipher.update(Buffer.from(encryptedHex, 'hex')), decipher.final()]).toString('utf8');
}

function decimalToCents(value) {
  const [whole = '0', fraction = ''] = String(value || 0).split('.');
  return (BigInt(whole) * 100n) + BigInt(fraction.padEnd(2, '0').slice(0, 2));
}

function validDate(value) {
  const date = String(value || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(`${date}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

function createSchoolSettlementRouter(pool, sendNotificationToUser) {
  const router = express.Router();

  router.get('/dashboard', async (_req, res) => {
    try {
      const [[totals], [schools], [history]] = await Promise.all([
        pool.query(`SELECT
          COALESCE(SUM(CASE WHEN status = 'pending' THEN net_amount ELSE 0 END), 0) AS "pendingAmount",
          COALESCE(SUM(CASE WHEN status = 'succeeded' THEN net_amount ELSE 0 END), 0) AS "paidAmount",
          COUNT(*) FILTER (WHERE status = 'pending') AS "pendingCount",
          COUNT(*) FILTER (WHERE status = 'failed') AS "failedCount",
          COUNT(*) FILTER (WHERE status = 'succeeded') AS "paidCount"
          FROM school_settlements`),
        pool.query(`SELECT school.id AS "schoolId", school.school_name AS "schoolName",
          COALESCE(setting.frequency, 'weekly') AS frequency,
          setting.platform_fee_bps AS "platformFeeBps",
          setting.provider_fee_bps AS "providerFeeBps",
          account.id AS "accountId", account.provider_name AS "providerName",
          account.masked_account AS "maskedAccount", account.status AS "accountStatus",
          GREATEST(COALESCE(collections.gross, 0) - COALESCE(allocations.allocated, 0), 0) AS "collectionBalance",
          COALESCE(settlement_totals.pending_amount, 0) AS "pendingAmount",
          COALESCE(settlement_totals.paid_amount, 0) AS "paidAmount",
          COALESCE(allocations.allocated, 0) AS "allocatedAmount"
          FROM schools school
          LEFT JOIN school_settlement_settings setting ON setting.school_id = school.id
          LEFT JOIN LATERAL (
            SELECT id, provider_name, masked_account, status
            FROM school_settlement_accounts WHERE school_id = school.id
            ORDER BY (status = 'active') DESC, created_at DESC LIMIT 1
          ) account ON TRUE
          LEFT JOIN LATERAL (
            SELECT SUM(fee.amount) AS gross FROM fees fee
            JOIN students student ON student.id = fee.student_id
            WHERE COALESCE(fee.school_id, student.school_id) = school.id
          ) collections ON TRUE
          LEFT JOIN LATERAL (
            SELECT SUM(payment.amount) AS allocated
            FROM school_settlement_payments payment
            JOIN school_settlements settlement ON settlement.id = payment.settlement_id
            WHERE settlement.school_id = school.id AND settlement.status IN ('pending', 'succeeded')
          ) allocations ON TRUE
          LEFT JOIN LATERAL (
            SELECT SUM(CASE WHEN status = 'pending' THEN net_amount ELSE 0 END) AS pending_amount,
              SUM(CASE WHEN status = 'succeeded' THEN net_amount ELSE 0 END) AS paid_amount
            FROM school_settlements WHERE school_id = school.id
          ) settlement_totals ON TRUE
          -- Pending and completed values are net transfers; allocated is gross collection value.
          WHERE school.status = 'active'
          ORDER BY (COALESCE(collections.gross, 0) - COALESCE(allocations.allocated, 0)) DESC, school.school_name`),
        pool.query(`SELECT date_trunc('month', created_at)::DATE AS date,
          COALESCE(SUM(net_amount) FILTER (WHERE status = 'succeeded'), 0) AS amount,
          COUNT(*) FILTER (WHERE status = 'succeeded') AS count
          FROM school_settlements
          WHERE created_at >= CURRENT_DATE - INTERVAL '11 months'
          GROUP BY date ORDER BY date`),
      ]);
      const withBalances = schools.map(({ allocatedAmount, ...school }) => school);
      return res.json({
        totals: {
          ...totals,
          schoolCount: withBalances.length,
          collectionBalance: Number(withBalances.reduce((sum, school) => sum + decimalToCents(school.collectionBalance), 0n)) / 100,
        },
        schools: withBalances,
        history,
      });
    } catch (error) {
      console.error('GET /api/platform-admin/settlements/dashboard failed:', error);
      return res.status(503).json({ error: 'Unable to load settlement dashboard.' });
    }
  });

  router.get('/accounts', async (_req, res) => {
    try {
      const [accounts] = await pool.query(`SELECT account.id, account.school_id AS "schoolId",
        school.school_name AS "schoolName", account.provider_name AS "providerName",
        account.account_holder_name AS "accountHolderName", account.masked_account AS "maskedAccount",
        account.status, account.created_at AS "createdAt", account.verified_at AS "verifiedAt"
        FROM school_settlement_accounts account
        JOIN schools school ON school.id = account.school_id
        ORDER BY CASE account.status WHEN 'pending' THEN 0 ELSE 1 END, account.created_at DESC`);
      return res.json({ accounts });
    } catch (error) {
      console.error('GET /api/platform-admin/settlements/accounts failed:', error);
      return res.status(503).json({ error: 'Unable to load settlement accounts.' });
    }
  });

  router.get('/history', async (req, res) => {
    const schoolId = req.query.schoolId ? Number(req.query.schoolId) : null;
    const status = String(req.query.status || '').trim();
    if (schoolId !== null && (!Number.isSafeInteger(schoolId) || schoolId < 1)) {
      return res.status(400).json({ error: 'Choose a valid school.' });
    }
    if (status && !SETTLEMENT_STATUSES.has(status)) return res.status(400).json({ error: 'Choose a valid settlement status.' });
    const conditions = [];
    const values = [];
    if (schoolId !== null) { conditions.push('settlement.school_id = ?'); values.push(schoolId); }
    if (status) { conditions.push('settlement.status = ?'); values.push(status); }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    try {
      const [settlements] = await pool.query(`SELECT settlement.id,
        settlement.school_id AS "schoolId", school.school_name AS "schoolName",
        settlement.period_start AS "periodStart", settlement.period_end AS "periodEnd",
        settlement.gross_amount AS "grossAmount", settlement.refunds_amount AS "refundsAmount",
        settlement.provider_fee_amount AS "providerFeeAmount",
        settlement.platform_fee_amount AS "platformFeeAmount", settlement.net_amount AS "netAmount",
        settlement.status, settlement.payout_reference AS "payoutReference",
        settlement.failure_reason AS "failureReason", settlement.created_at AS "createdAt",
        settlement.completed_at AS "completedAt", account.provider_name AS "providerName",
        account.masked_account AS "maskedAccount"
        FROM school_settlements settlement
        JOIN schools school ON school.id = settlement.school_id
        JOIN school_settlement_accounts account ON account.id = settlement.account_id
        ${where} ORDER BY settlement.created_at DESC LIMIT 500`, values);
      return res.json({ settlements });
    } catch (error) {
      console.error('GET /api/platform-admin/settlements/history failed:', error);
      return res.status(503).json({ error: 'Unable to load settlement history.' });
    }
  });

  router.put('/schools/:schoolId/settings', async (req, res) => {
    const schoolId = Number(req.params.schoolId);
    const { frequency } = req.body || {};
    const platformFeeBps = Number(req.body?.platformFeeBps);
    const providerFeeBps = Number(req.body?.providerFeeBps);
    if (!Number.isSafeInteger(schoolId) || schoolId < 1) return res.status(400).json({ error: 'Choose a valid school.' });
    if (!FREQUENCIES.has(frequency)) return res.status(400).json({ error: 'Choose daily, weekly, biweekly or monthly settlement.' });
    if (!Number.isInteger(platformFeeBps) || platformFeeBps < 0 || platformFeeBps > 10000
      || !Number.isInteger(providerFeeBps) || providerFeeBps < 0 || providerFeeBps > 10000
      || platformFeeBps + providerFeeBps > 10000) {
      return res.status(400).json({ error: 'Fees must be whole basis points and must not exceed 100% combined.' });
    }
    try {
      const [result, rows] = await pool.query(`INSERT INTO school_settlement_settings
        (school_id, frequency, platform_fee_bps, provider_fee_bps, updated_by, updated_at)
        VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT (school_id) DO UPDATE SET frequency = EXCLUDED.frequency,
          platform_fee_bps = EXCLUDED.platform_fee_bps, provider_fee_bps = EXCLUDED.provider_fee_bps,
          updated_by = EXCLUDED.updated_by, updated_at = CURRENT_TIMESTAMP
        RETURNING school_id AS "schoolId", frequency, platform_fee_bps AS "platformFeeBps",
          provider_fee_bps AS "providerFeeBps"`, [
        schoolId, frequency, platformFeeBps, providerFeeBps, req.user.sub,
      ]);
      if (!result.affectedRows) return res.status(404).json({ error: 'School not found.' });
      await audit(pool, req, 'school_settlement_settings_updated', 'school', schoolId, {
        frequency, platformFeeBps, providerFeeBps,
      });
      return res.json({ settings: rows[0] });
    } catch (error) {
      console.error(`PUT /api/platform-admin/settlements/schools/${schoolId}/settings failed:`, error);
      return res.status(503).json({ error: 'Unable to save settlement settings.' });
    }
  });

  router.post('/schools/:schoolId/accounts', async (req, res) => {
    const schoolId = Number(req.params.schoolId);
    const providerName = String(req.body?.providerName || '').trim();
    const accountHolderName = String(req.body?.accountHolderName || '').trim();
    const providerAccountReference = String(req.body?.providerAccountReference || '').trim();
    const payoutRail = String(req.body?.payoutRail || '').trim().toLowerCase();
    const payoutAccountIdentifier = String(req.body?.payoutAccountIdentifier || '').trim();
    const maskedAccount = String(req.body?.maskedAccount || '').trim();
    if (!Number.isSafeInteger(schoolId) || schoolId < 1
      || !providerName || providerName.length > 100
      || !accountHolderName || accountHolderName.length > 180
      || !providerAccountReference || providerAccountReference.length > 240
      || !['mtn', 'airtel', 'bk'].includes(payoutRail)
      || !payoutAccountIdentifier || payoutAccountIdentifier.length > 240
      || !maskedAccount || maskedAccount.length > 80) {
      return res.status(400).json({ error: 'Provide a valid school, provider, account holder, payout rail, account identifier and masked account.' });
    }
    const visibleDigits = (maskedAccount.match(/\d/g) || []).length;
    if (!/[*•xX#]{2,}/.test(maskedAccount) || visibleDigits > 4) {
      return res.status(400).json({ error: 'Mask the account number and show no more than its last four digits.' });
    }
    let encryptedReference;
    let encryptedPayoutIdentifier;
    try {
      encryptedReference = encryptAccountReference(providerAccountReference);
      encryptedPayoutIdentifier = encryptAccountReference(payoutAccountIdentifier);
    } catch (error) {
      if (error.code === 'SETTLEMENT_ENCRYPTION_KEY_MISSING') {
        return res.status(503).json({ error: 'Configure SETTLEMENT_ACCOUNT_ENCRYPTION_KEY before saving payout account references.' });
      }
      throw error;
    }
    try {
      const [result, rows] = await pool.query(`INSERT INTO school_settlement_accounts
        (school_id, provider_name, account_holder_name, provider_account_reference,
          payout_rail, payout_account_identifier, masked_account, created_by)
        SELECT id, ?, ?, ?, ?, ?, ?, ? FROM schools WHERE id = ?
        RETURNING id, school_id AS "schoolId", provider_name AS "providerName",
          account_holder_name AS "accountHolderName", masked_account AS "maskedAccount", status`, [
        providerName, accountHolderName, encryptedReference, payoutRail, encryptedPayoutIdentifier,
        maskedAccount, req.user.sub, schoolId,
      ]);
      if (!result.affectedRows) return res.status(404).json({ error: 'School not found.' });
      const account = rows[0];
      await audit(pool, req, 'school_settlement_account_submitted', 'settlement_account', account.id, { status: 'pending' }, schoolId);
      return res.status(201).json({ account });
    } catch (error) {
      console.error(`POST /api/platform-admin/settlements/schools/${schoolId}/accounts failed:`, error);
      return res.status(503).json({ error: 'Unable to add settlement account.' });
    }
  });

  router.patch('/accounts/:accountId/status', async (req, res) => {
    const accountId = Number(req.params.accountId);
    const status = String(req.body?.status || '');
    if (!Number.isSafeInteger(accountId) || accountId < 1) return res.status(400).json({ error: 'Choose a valid account.' });
    if (!['active', 'rejected', 'inactive'].includes(status)) return res.status(400).json({ error: 'Choose active, rejected or inactive.' });
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [result, rows] = await connection.query(`UPDATE school_settlement_accounts
        SET status = ?, verified_by = ?, verified_at = CASE WHEN ? = 'active' THEN CURRENT_TIMESTAMP ELSE NULL END,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND (status = 'pending' OR ? = 'inactive')
        RETURNING id, school_id AS "schoolId", status`, [status, req.user.sub, status, accountId, status]);
      if (!result.affectedRows) {
        await connection.rollback();
        return res.status(409).json({ error: 'Account was not found or is no longer awaiting review.' });
      }
      const account = rows[0];
      if (status === 'active') {
        await connection.query(`UPDATE school_settlement_accounts SET status = 'inactive', updated_at = CURRENT_TIMESTAMP
          WHERE school_id = ? AND id <> ? AND status = 'active'`, [account.schoolId, accountId]);
      }
      await audit(connection, req, `school_settlement_account_${status}`, 'settlement_account', accountId, { status }, account.schoolId);
      await connection.commit();
      return res.json({ account });
    } catch (error) {
      try { await connection.rollback(); } catch (rollbackError) {
        console.error('Unable to roll back settlement account status change:', rollbackError);
      }
      console.error(`PATCH /api/platform-admin/settlements/accounts/${accountId}/status failed:`, error);
      return res.status(503).json({ error: 'Unable to update settlement account status.' });
    } finally {
      connection.release();
    }
  });

  router.post('/schools/:schoolId/settlements', async (req, res) => {
    const schoolId = Number(req.params.schoolId);
    const periodStart = String(req.body?.periodStart || '');
    const periodEnd = String(req.body?.periodEnd || '');
    if (!Number.isSafeInteger(schoolId) || schoolId < 1 || !validDate(periodStart) || !validDate(periodEnd) || periodEnd < periodStart) {
      return res.status(400).json({ error: 'Provide a valid school and settlement period.' });
    }
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [settings] = await connection.query(`SELECT setting.frequency, setting.platform_fee_bps AS "platformFeeBps",
        setting.provider_fee_bps AS "providerFeeBps", account.id AS "accountId"
        FROM school_settlement_settings setting
        JOIN school_settlement_accounts account ON account.school_id = setting.school_id AND account.status = 'active'
        WHERE setting.school_id = ? ORDER BY account.verified_at DESC LIMIT 1 FOR UPDATE OF setting`, [schoolId]);
      if (!settings.length) {
        await connection.rollback();
        return res.status(409).json({ error: 'Configure settlement settings and approve a payout account before preparing a settlement.' });
      }
      const [payments] = await connection.query(`SELECT fee.id, fee.amount
        FROM fees fee JOIN students student ON student.id = fee.student_id
        WHERE COALESCE(fee.school_id, student.school_id) = ?
          AND fee.paid_at >= ?::DATE AND fee.paid_at < (?::DATE + INTERVAL '1 day')
          AND NOT EXISTS (SELECT 1 FROM school_settlement_payments allocated WHERE allocated.payment_id = fee.id)
        ORDER BY fee.id FOR UPDATE OF fee`, [schoolId, periodStart, periodEnd]);
      if (!payments.length) {
        await connection.rollback();
        return res.status(409).json({ error: 'No unallocated, recorded school-fee payments exist in this period.' });
      }
      const idempotencyKey = crypto.randomUUID();
      const paymentIds = payments.map((payment) => Number(payment.id));
      const [inserted, settlementRows] = await connection.query(`INSERT INTO school_settlements
        (school_id, account_id, period_start, period_end, gross_amount, refunds_amount,
          provider_fee_amount, platform_fee_amount, net_amount, idempotency_key, created_by)
        SELECT ?, ?, ?::DATE, ?::DATE, totals.gross, 0,
          ROUND(totals.gross * ? / 10000, 2),
          ROUND(totals.gross * ? / 10000, 2),
          totals.gross - ROUND(totals.gross * ? / 10000, 2) - ROUND(totals.gross * ? / 10000, 2),
          ?::UUID, ?
        FROM (SELECT COALESCE(SUM(amount), 0) AS gross FROM fees WHERE id = ANY(?)) totals
        WHERE totals.gross > 0
        RETURNING id, school_id AS "schoolId", gross_amount AS "grossAmount",
          provider_fee_amount AS "providerFeeAmount", platform_fee_amount AS "platformFeeAmount",
          net_amount AS "netAmount", status, idempotency_key AS "idempotencyKey"`, [
        schoolId, settings[0].accountId, periodStart, periodEnd,
        settings[0].providerFeeBps, settings[0].platformFeeBps,
        settings[0].providerFeeBps, settings[0].platformFeeBps,
        idempotencyKey, req.user.sub, paymentIds,
      ]);
      if (!inserted.affectedRows || !settlementRows[0]) throw new Error('Settlement amount could not be calculated.');
      await connection.query(`INSERT INTO school_settlement_payments (payment_id, settlement_id, amount)
        SELECT fee.id, ?, fee.amount FROM fees fee WHERE fee.id = ANY(?)`, [settlementRows[0].id, paymentIds]);
      await audit(connection, req, 'school_settlement_prepared', 'settlement', settlementRows[0].id, {
        grossAmount: settlementRows[0].grossAmount, netAmount: settlementRows[0].netAmount,
      }, schoolId);
      await connection.commit();
      return res.status(201).json({ settlement: settlementRows[0], message: 'Settlement prepared. No transfer has been sent to the provider.' });
    } catch (error) {
      try { await connection.rollback(); } catch (rollbackError) {
        console.error('Unable to roll back settlement preparation:', rollbackError);
      }
      if (error.code === '23505') return res.status(409).json({ error: 'One or more payments have already been included in another settlement.' });
      console.error(`POST /api/platform-admin/settlements/schools/${schoolId}/settlements failed:`, error);
      return res.status(503).json({ error: 'Unable to prepare settlement.' });
    } finally {
      connection.release();
    }
  });

  router.post('/:settlementId/pay', async (req, res) => {
    const settlementId = Number(req.params.settlementId);
    if (!Number.isSafeInteger(settlementId) || settlementId < 1) {
      return res.status(400).json({ error: 'Choose a valid settlement.' });
    }
    try {
      const [[settlement]] = await pool.query(`SELECT settlement.id, settlement.status,
        settlement.net_amount AS "netAmount", settlement.account_id AS "accountId",
        settlement.provider_external_id AS "providerExternalId",
        account.payout_rail AS "payoutRail", account.payout_account_identifier AS "payoutIdentifier",
        account.account_holder_name AS "accountHolderName"
        FROM school_settlements settlement
        JOIN school_settlement_accounts account ON account.id = settlement.account_id
        WHERE settlement.id = ?`, [settlementId]);
      if (!settlement) return res.status(404).json({ error: 'Settlement not found.' });
      if (settlement.status === 'submitting' && settlement.providerExternalId) {
        return res.status(409).json({ error: 'This settlement is already being submitted. Reconcile or retry status before submitting again.', providerExternalId: settlement.providerExternalId });
      }
      if (settlement.status !== 'pending') return res.status(409).json({ error: 'Only a pending settlement can be paid.' });
      if (!['mtn', 'airtel', 'bk'].includes(settlement.payoutRail) || !settlement.payoutIdentifier) {
        return res.status(409).json({ error: 'Configure the settlement payout rail and account identifier.' });
      }
      const identifier = decryptAccountReference(settlement.payoutIdentifier);
      const externalId = String(crypto.randomInt(1000000, 10000000));
      const callbackUrl = kitovuCallbackUrl();
      const [reserved] = await pool.query(`UPDATE school_settlements
        SET status = 'submitting', provider_external_id = ?, submitted_at = CURRENT_TIMESTAMP
        WHERE id = ? AND status = 'pending'
        RETURNING id`, [externalId, settlementId]);
      if (!reserved.length) {
        return res.status(409).json({ error: 'Settlement submission is already in progress or was completed.' });
      }
      const isMobile = ['mtn', 'airtel'].includes(settlement.payoutRail);
      const body = isMobile
        ? {
          amount: Number(settlement.netAmount),
          payment_rail: settlement.payoutRail,
          recipient_account_issuer: settlement.payoutRail,
          recipient_account_name: settlement.accountHolderName,
          recipient_account_number: identifier,
          description: 'Inoni school settlement',
          callbackUrl,
          externalId,
        }
        : {
          amount: Number(settlement.netAmount),
          payment_rail: 'bk',
          recipient_account_issuer: 'BANK OF KIGALI',
          recipient_account_name: settlement.accountHolderName,
          recipient_account_number: identifier,
          description: 'Inoni school settlement',
          callbackUrl,
          externalId,
        };
      const path = '/merchant-transaction/merchant/disbursement/mobile_money';
      const providerResult = await kitovuPost(path, body);
      if (!providerResult.ok) {
        if (providerResult.status >= 400 && providerResult.status < 500) {
          await pool.query(`UPDATE school_settlements
            SET status = 'pending', provider_external_id = NULL, submitted_at = NULL
            WHERE id = ? AND status = 'submitting'`, [settlementId]);
        }
        return res.status(502).json({
          error: 'KitovuPay rejected the disbursement.',
          provider: providerResult.data || providerResult.text,
        });
      }
      const providerTransactionId = providerResult.data?.transactionId
        || providerResult.data?.data?.transactionId;
      await pool.query(`UPDATE school_settlements
        SET provider_transaction_id = ?, payout_reference = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?`, [providerTransactionId || null, providerTransactionId || externalId, settlementId]);
      return res.status(202).json({
        settlementId,
        status: 'submitting',
        providerTransactionId: providerTransactionId || null,
        externalId,
        message: 'KitovuPay disbursement initiated.',
      });
    } catch (error) {
      if (error.code === '23505') return res.status(409).json({ error: 'This settlement has already been submitted.' });
      console.error(`POST /api/platform-admin/settlements/${settlementId}/pay failed:`, error);
      return res.status(503).json({ error: 'Unable to initiate KitovuPay disbursement.' });
    }
  });

  router.patch('/:settlementId/confirm', async (req, res) => {
    const settlementId = Number(req.params.settlementId);
    const status = String(req.body?.status || '');
    const payoutReference = String(req.body?.payoutReference || '').trim();
    const failureReason = String(req.body?.failureReason || '').trim();
    if (!Number.isSafeInteger(settlementId) || settlementId < 1 || !['succeeded', 'failed'].includes(status)) {
      return res.status(400).json({ error: 'Choose a valid settlement and final status.' });
    }
    if (status === 'succeeded' && (!payoutReference || payoutReference.length > 180)) {
      return res.status(400).json({ error: 'A provider confirmation/reference is required before marking a settlement as paid.' });
    }
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [rows] = await connection.query(`SELECT id, school_id AS "schoolId", net_amount AS "netAmount",
        status, provider_external_id AS "providerExternalId",
        provider_transaction_id AS "providerTransactionId",
        payout_reference AS "payoutReference"
        FROM school_settlements WHERE id = ? FOR UPDATE`, [settlementId]);
      if (!rows.length) {
        await connection.rollback();
        return res.status(404).json({ error: 'Settlement not found.' });
      }
      if (!['pending', 'submitting'].includes(rows[0].status)) {
        await connection.rollback();
        return res.status(409).json({ error: 'Only a pending or submitting settlement can be confirmed.' });
      }
      if (status === 'succeeded') {
        if (!rows[0].providerExternalId) {
          await connection.rollback();
          return res.status(409).json({ error: 'This settlement has no reconciled KitovuPay submission.' });
        }
        let providerStatus;
        try {
          providerStatus = await kitovuTransactionStatus(rows[0].providerExternalId);
        } catch (error) {
          await connection.rollback();
          return res.status(502).json({ error: 'Unable to reconcile KitovuPay settlement status.' });
        }
        if (!providerStatus.ok || !['APPROVED', 'SUCCESS', 'SUCCESSFUL', 'COMPLETED']
          .includes(String(providerStatus.data?.status || '').toUpperCase())) {
          await connection.rollback();
          return res.status(409).json({ error: 'KitovuPay settlement is not confirmed successful.' });
        }
        if (rows[0].providerTransactionId
          && providerStatus.data?.reference_id
          && String(providerStatus.data.reference_id) !== String(rows[0].providerTransactionId)) {
          await connection.rollback();
          return res.status(409).json({ error: 'KitovuPay transaction reference mismatch.' });
        }
      }
      await connection.query(`UPDATE school_settlements SET status = ?, payout_reference = ?,
        failure_reason = ?, completed_by = ?, completed_at = CURRENT_TIMESTAMP WHERE id = ?`, [
        status, status === 'succeeded' ? payoutReference : null,
        status === 'failed' ? failureReason.slice(0, 500) : null, req.user.sub, settlementId,
      ]);
      if (status === 'failed') {
        await connection.query('DELETE FROM school_settlement_payments WHERE settlement_id = ?', [settlementId]);
      }
      await audit(connection, req, `school_settlement_${status}`, 'settlement', settlementId, {
        status, payoutReference: status === 'succeeded' ? payoutReference : null,
      }, rows[0].schoolId);
      await connection.commit();
      if (status === 'succeeded' && typeof sendNotificationToUser === 'function') {
        try {
          const [recipients] = await pool.query(`SELECT id, full_name AS "fullName", email, phone
            FROM users WHERE is_active = TRUE
              AND ((school_id = ? AND role IN ('school_director', 'school_admin', 'accountant'))
                OR role = 'super_admin')`, [rows[0].schoolId]);
          const [[school]] = await pool.query('SELECT school_name AS "schoolName" FROM schools WHERE id = ?', [rows[0].schoolId]);
          const message = `${school?.schoolName || 'School'} settlement of ${Number(rows[0].netAmount).toLocaleString()} RWF was confirmed as received. Reference: ${payoutReference}.`;
          const inAppDeliveries = await Promise.allSettled(recipients.map((user) => pool.query(
            "INSERT INTO notifications (recipient_id, channel, title, message, sent_at) VALUES (?, 'in_app', ?, ?, CURRENT_TIMESTAMP)",
            [user.id, 'School settlement confirmed', message],
          )));
          inAppDeliveries.forEach((delivery, index) => {
            if (delivery.status === 'rejected') {
              console.error(`Settlement ${settlementId} in-app notification failed for user ${recipients[index].id}:`, delivery.reason);
            }
          });
          const externalDeliveries = await Promise.allSettled(recipients.map((user) => sendNotificationToUser({
            recipientId: user.id, user, title: 'School settlement confirmed', message,
            context: 'FKAMS school settlement confirmation',
          })));
          externalDeliveries.forEach((delivery, index) => {
            if (delivery.status === 'rejected') {
              console.error(`Settlement ${settlementId} email/WhatsApp notification failed for user ${recipients[index].id}:`, delivery.reason);
            }
          });
        } catch (notificationError) {
          console.error(`Settlement ${settlementId} succeeded but notifications could not be sent:`, notificationError);
        }
      }
      return res.json({ settlementId, status, payoutReference: status === 'succeeded' ? payoutReference : null });
    } catch (error) {
      try { await connection.rollback(); } catch (rollbackError) {
        console.error('Unable to roll back settlement confirmation:', rollbackError);
      }
      console.error(`PATCH /api/platform-admin/settlements/${settlementId}/confirm failed:`, error);
      return res.status(503).json({ error: 'Unable to confirm settlement status.' });
    } finally {
      connection.release();
    }
  });

  return router;
}

function createSchoolSettlementAccountRouter(pool, requireAuth) {
  const router = express.Router();
  router.use(requireAuth, (req, res, next) => {
    const schoolId = Number(req.user.schoolId ?? req.user.school_id);
    if (!['school_director', 'school_admin', 'accountant'].includes(req.user.role)
      || !Number.isSafeInteger(schoolId) || schoolId < 1) {
      return res.status(403).json({ error: 'School settlement account access is not available for this role.' });
    }
    req.settlementSchoolId = schoolId;
    return next();
  });

  router.get('/account', async (req, res) => {
    try {
      const [accounts] = await pool.query(`SELECT id, provider_name AS "providerName",
        account_holder_name AS "accountHolderName", masked_account AS "maskedAccount",
        status, created_at AS "createdAt", verified_at AS "verifiedAt"
        FROM school_settlement_accounts WHERE school_id = ?
        ORDER BY (status = 'active') DESC, created_at DESC`, [req.settlementSchoolId]);
      return res.json({ accounts });
    } catch (error) {
      console.error(`GET /api/school-settlements/account failed for school ${req.settlementSchoolId}:`, error);
      return res.status(503).json({ error: 'Unable to load settlement account details.' });
    }
  });

  router.get('/reports', async (req, res) => {
    try {
      const [[settings]] = await pool.query(`SELECT frequency,
        platform_fee_bps AS "platformFeeBps", provider_fee_bps AS "providerFeeBps"
        FROM school_settlement_settings WHERE school_id = ?`, [req.settlementSchoolId]);
      const [[totals]] = await pool.query(`SELECT
        COALESCE(SUM(CASE WHEN status = 'pending' THEN net_amount ELSE 0 END), 0) AS "pendingAmount",
        COALESCE(SUM(CASE WHEN status = 'succeeded' THEN net_amount ELSE 0 END), 0) AS "paidAmount",
        COUNT(*) FILTER (WHERE status = 'failed') AS "failedCount"
        FROM school_settlements WHERE school_id = ?`, [req.settlementSchoolId]);
      const [settlements] = await pool.query(`SELECT id, period_start AS "periodStart",
        period_end AS "periodEnd", gross_amount AS "grossAmount",
        provider_fee_amount AS "providerFeeAmount", platform_fee_amount AS "platformFeeAmount",
        net_amount AS "netAmount", status, payout_reference AS "payoutReference",
        failure_reason AS "failureReason", created_at AS "createdAt",
        completed_at AS "completedAt"
        FROM school_settlements WHERE school_id = ? ORDER BY created_at DESC LIMIT 300`, [req.settlementSchoolId]);
      return res.json({ settings: settings || null, totals, settlements });
    } catch (error) {
      console.error(`GET /api/school-settlements/reports failed for school ${req.settlementSchoolId}:`, error);
      return res.status(503).json({ error: 'Unable to load school settlement reports.' });
    }
  });

  router.post('/account', async (req, res) => {
    if (!['school_director', 'school_admin'].includes(req.user.role)) {
      return res.status(403).json({ error: 'Only the school director or Headteacher can submit a payout account.' });
    }
    const providerName = String(req.body?.providerName || '').trim();
    const accountHolderName = String(req.body?.accountHolderName || '').trim();
    const providerAccountReference = String(req.body?.providerAccountReference || '').trim();
    const payoutRail = String(req.body?.payoutRail || '').trim().toLowerCase();
    const payoutAccountIdentifier = String(req.body?.payoutAccountIdentifier || '').trim();
    const maskedAccount = String(req.body?.maskedAccount || '').trim();
    const visibleDigits = (maskedAccount.match(/\d/g) || []).length;
    if (!providerName || providerName.length > 100
      || !accountHolderName || accountHolderName.length > 180
      || !providerAccountReference || providerAccountReference.length > 240
      || !['mtn', 'airtel', 'bk'].includes(payoutRail)
      || !payoutAccountIdentifier || payoutAccountIdentifier.length > 240
      || !/[*•xX#]{2,}/.test(maskedAccount) || visibleDigits > 4) {
      return res.status(400).json({ error: 'Provide the provider, account holder, payout rail, account identifier and a masked account.' });
    }
    let encryptedReference;
    let encryptedPayoutIdentifier;
    try {
      encryptedReference = encryptAccountReference(providerAccountReference);
      encryptedPayoutIdentifier = encryptAccountReference(payoutAccountIdentifier);
    } catch (error) {
      if (error.code === 'SETTLEMENT_ENCRYPTION_KEY_MISSING') {
        return res.status(503).json({ error: 'Configure SETTLEMENT_ACCOUNT_ENCRYPTION_KEY before submitting payout account references.' });
      }
      throw error;
    }
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [inserted, rows] = await connection.query(`INSERT INTO school_settlement_accounts
        (school_id, provider_name, account_holder_name, provider_account_reference,
          payout_rail, payout_account_identifier, masked_account, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        RETURNING id, provider_name AS "providerName", account_holder_name AS "accountHolderName",
          masked_account AS "maskedAccount", status, created_at AS "createdAt"`, [
        req.settlementSchoolId, providerName, accountHolderName, encryptedReference,
        payoutRail, encryptedPayoutIdentifier, maskedAccount, req.user.sub,
      ]);
      if (!inserted.affectedRows || !rows[0]) throw new Error('Settlement account request could not be saved.');
      await connection.query(`INSERT INTO school_settlement_account_events
        (school_id, account_id, actor_id, action, metadata)
        VALUES (?, ?, ?, 'submitted', ?::jsonb)`, [
        req.settlementSchoolId, rows[0].id, req.user.sub,
        JSON.stringify({ status: 'pending', providerName, maskedAccount }),
      ]);
      await connection.commit();
      return res.status(201).json({ account: rows[0], message: 'Settlement account submitted for Super Admin verification.' });
    } catch (error) {
      try { await connection.rollback(); } catch (rollbackError) {
        console.error('Unable to roll back settlement account request:', rollbackError);
      }
      console.error(`POST /api/school-settlements/account failed for school ${req.settlementSchoolId}:`, error);
      return res.status(503).json({ error: 'Unable to submit settlement account for review.' });
    } finally {
      connection.release();
    }
  });

  return router;
}

async function audit(database, req, action, resourceType, resourceId, metadata, schoolId = null) {
  await database.query(`INSERT INTO platform_admin_audit_logs
    (actor_id, actor_role, action, resource_type, resource_id, school_id, ip_address, metadata)
    VALUES (?, 'super_admin', ?, ?, ?, ?, ?, ?::jsonb)`, [
    req.user.sub, action, resourceType, String(resourceId), schoolId,
    String(req.socket?.remoteAddress || '').slice(0, 80), JSON.stringify(metadata),
  ]);
}

module.exports = { createSchoolSettlementRouter, createSchoolSettlementAccountRouter, validDate };
