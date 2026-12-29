const assert = require('node:assert/strict');
const test = require('node:test');
const { getSchoolContext } = require('./schoolContext');
const { getPublicCurrentAcademicYear } = require('./publicAcademicYear');

test('loads the current academic year inside the requested school context', async () => {
  const pool = {
    async query(sql, params) {
      assert.equal(getSchoolContext().schoolId, 12);
      assert.equal(getSchoolContext().allowAuthLookup, true);
      assert.match(sql, /WHERE school_id = \?/);
      assert.deepEqual(params, [12]);
      return [[{ id: 4, name: '2026-2027' }]];
    },
  };

  assert.deepEqual(await getPublicCurrentAcademicYear(pool, 12), { id: 4, name: '2026-2027' });
});

test('returns null when the requested school has no current active academic year', async () => {
  const pool = { async query() { return [[]]; } };

  assert.equal(await getPublicCurrentAcademicYear(pool, 12), null);
});
