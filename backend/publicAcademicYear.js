const { runWithSchoolContext } = require('./schoolContext');

async function getPublicCurrentAcademicYear(pool, schoolId) {
  return runWithSchoolContext({ schoolId, allowAuthLookup: true }, async () => {
    const [[year]] = await pool.query(
      `SELECT id, name FROM academic_years
       WHERE school_id = ? AND status = 'active' AND is_current = TRUE
       ORDER BY start_date DESC LIMIT 1`,
      [schoolId],
    );
    return year || null;
  });
}

module.exports = { getPublicCurrentAcademicYear };
