import assert from 'node:assert/strict';
import test from 'node:test';
import { shouldClearAuthSession } from './authTokenGuard.js';

test('clears only the token used by a rejected request', () => {
  const error = {
    config: { _fkamsAccessToken: 'expired-token', url: '/platform-admin/schools' },
    response: { status: 401, data: { error: 'A valid access token is required.' } },
  };

  assert.equal(shouldClearAuthSession(error, 'expired-token'), true);
  assert.equal(shouldClearAuthSession(error, 'fresh-token'), false);
});

test('preserves auth for requests without an app token or failed OTP challenges', () => {
  assert.equal(shouldClearAuthSession({
    config: { url: '/platform-admin/schools' },
    response: { status: 401 },
  }, 'fresh-token'), false);
  assert.equal(shouldClearAuthSession({
    config: { _fkamsAccessToken: 'fresh-token', url: '/platform-admin/schools/1/deletion/verify-otp' },
    response: { status: 401, data: { error: 'This OTP is invalid or expired. Request a new code.' } },
  }, 'fresh-token'), false);
});
