const assert = require('node:assert/strict');
const test = require('node:test');
const express = require('express');
const { createSchoolAIAnalyticsRouter } = require('./schoolAIAnalyticsRoutes');

test('subject performance returns school-wide results for every active subject', async (t) => {
  const queries = [];
  const pool = {
    async query(sql, params) {
      queries.push({ sql, params });
      if (sql.includes('pass_mark_threshold')) return [[{ passMarkThreshold: 60 }]];
      return [[
        {
          subjectId: 3,
          subject: 'English',
          assessedStudents: '10',
          assessmentCount: '24',
          passedStudents: '7',
          needsSupportStudents: '3',
          averagePercent: '66.7',
        },
        {
          subjectId: 4,
          subject: 'Science',
          assessedStudents: '0',
          assessmentCount: '0',
          passedStudents: '0',
          needsSupportStudents: '0',
          averagePercent: null,
        },
      ]];
    },
  };
  const app = express();
  app.use('/api/ai-insights', createSchoolAIAnalyticsRouter({
    pool,
    requireAuth: (req, res, next) => {
      req.user = { role: 'school_admin', schoolId: 12, sub: 5 };
      next();
    },
    authorize: () => (req, res, next) => next(),
    teacherCanAccessStudent: async () => false,
  }));
  const server = app.listen(0);
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  await new Promise((resolve) => server.once('listening', resolve));

  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/ai-insights/subject-performance`);
  const data = await response.json();

  assert.equal(response.status, 200);
  assert.equal(data.passMarkThreshold, 60);
  assert.equal(data.subjects.length, 2);
  assert.equal(data.subjects[0].passRate, 70);
  assert.equal(data.subjects[0].averagePercent, 66.7);
  assert.equal(data.subjects[1].averagePercent, null);
  assert.equal(data.subjects[1].passRate, null);
  assert.equal(queries[1].params.length, 6);
  assert.match(queries[1].sql, /FROM grades/);
  assert.match(queries[1].sql, /FROM student_marks/);
  assert.match(queries[1].sql, /FROM test_attempts/);
});
