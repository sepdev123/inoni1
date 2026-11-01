const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createPrivateFilesRouter, safeHtml } = require('./privateFilesRoutes');

test('safeHtml keeps document formatting but removes active content', () => {
  const result = safeHtml('<h1 style="color:#123456">Title</h1><script>alert(1)</script><img src="x" onerror="alert(1)"><a href="javascript:alert(1)">bad link</a><table><tr><td>Cell</td></tr></table>');

  assert.match(result, /<h1/);
  assert.match(result, /<table/);
  assert.doesNotMatch(result, /<script|onerror|javascript:/i);
  assert.doesNotMatch(result, /src="x"/i);
});

test('Private Files settings initialize the owner account with the configured free quota', async (t) => {
  const statements = [];
  const testRoot = path.join(os.tmpdir(), `fkams-private-files-test-${process.pid}`);
  t.after(() => fs.rmSync(testRoot, { recursive: true, force: true }));
  const pool = {
    async query(sql) {
      statements.push(sql);
      if (sql.includes('FROM private_file_settings')) {
        return [[{ freeUploadLimit: 25, upgradePriceRwf: 500, upgradeUploadCredits: 2 }], {}];
      }
      if (sql.includes('INSERT INTO private_file_accounts')) return [{ affectedRows: 1 }, []];
      if (sql.includes('SELECT upload_allowance')) return [[{ uploadAllowance: 25 }], {}];
      return [{ affectedRows: 1 }, []];
    },
  };
  const router = createPrivateFilesRouter({
    pool,
    requireAuth: (_req, _res, next) => next(),
    runWithSchoolContext: (_context, callback) => callback(),
    uploadDirectory: path.join(testRoot, 'uploads'),
  });
  const handler = router.stack.find((layer) => layer.route?.path === '/settings').route.stack.at(-1).handle;
  const response = { json(body) { this.body = body; return body; } };

  await handler({ user: { sub: 17, schoolId: 4 } }, response);

  assert.equal(response.body.uploadsRemaining, 25);
  assert.equal(response.body.upgradePriceRwf, 500);
  assert.ok(statements.some((sql) => sql.includes("event_type, upload_credits") && sql.includes("'initial'")));
});
