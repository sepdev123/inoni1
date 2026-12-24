const express = require('express');

const managementRoles = ['school_admin', 'school_director', 'dos', 'doc'];
const attendanceRoles = [...managementRoles, 'teacher', 'parent'];
const mathRoles = [...attendanceRoles, 'student'];
const predictiveRoles = ['school_admin', 'school_director', 'dos'];
const learningRoles = [...mathRoles, 'accountant', 'librarian', 'security_guard'];
const knowledgeReviewRoles = [...managementRoles, 'teacher'];
const AI_ENGINE_URL = (process.env.AI_ENGINE_URL || 'http://localhost:8001').replace(/\/+$/, '');
const AI_ENGINE_TIMEOUT_MS = Number(process.env.AI_ENGINE_TIMEOUT_MS || 240000);
const KNOWLEDGE_GAP_STOP_WORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'can', 'do', 'for', 'from', 'how',
  'i', 'in', 'is', 'it', 'me', 'of', 'on', 'or', 'the', 'this', 'to', 'what', 'when',
  'where', 'which', 'who', 'why', 'with', 'you', 'your', 'ni', 'iki', 'iki?', 'uko',
]);

function isSafeKnowledgeGap(question, answer) {
  const text = `${question}\n${answer}`;
  const personalOrSensitive = /\b(my name|my school|my class|my grade|my location|about me|for me|my profile|my child|my son|my daughter|my student|my marks|my grades|my attendance|my fees|student(?:'s|s)? (?:name|marks|grades|attendance|fees)|attendance record|school record|password|diagnos(?:e|is|ed)|medical record)\b/i;
  const email = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i;
  const phone = /(?:\+?\d[\d ().-]{8,}\d)/;
  return !personalOrSensitive.test(text) && !email.test(text) && !phone.test(text);
}

function userIdFor(req, res) {
  const userId = Number(req.user.sub);
  if (!Number.isSafeInteger(userId) || userId < 1) {
    res.status(403).json({ error: 'A valid signed-in account is required for private AI memory.' });
    return null;
  }
  return userId;
}

function preferredNameFrom(prompt) {
  const match = prompt.match(/\bmy name is\s+(.+?)(?=,|[.!?;\n]|\s+my\s+(?:school|grade|class|location)\s+is\b|\s+(?:and|but|i|please|can|could|what)\b|$)/i)
    || prompt.match(/\bnitwa\s+(.+?)(?:[,!?.;\n]|$)/i);
  const name = match?.[1]?.trim().replace(/\s+/g, ' ');
  return name && name.length <= 80 ? name : null;
}

function profileFactsFrom(prompt) {
  const facts = [];
  const patterns = [
    ['school_name', /\bmy school is\s+(.+?)(?=,|[.!?;\n]|\s+my\s+(?:grade|class|location|name)\s+is\b|\s+(?:store|save|give|create|generate|ask)\b|$)/i],
    ['grade', /\bmy grade is\s+(.+?)(?=,|[.!?;\n]|\s+my\s+(?:school|class|location|name)\s+is\b|\s+(?:store|save|give|create|generate|ask)\b|$)/i],
    ['class', /\bmy class is\s+(.+?)(?=,|[.!?;\n]|\s+my\s+(?:school|grade|location|name)\s+is\b|\s+(?:store|save|give|create|generate|ask)\b|$)/i],
    ['location', /\bmy location is\s+(.+?)(?=,|[.!?;\n]|\s+my\s+(?:school|grade|class|name)\s+is\b|\s+(?:store|save|give|create|generate|ask)\b|$)/i],
  ];
  for (const [key, pattern] of patterns) {
    const value = prompt.match(pattern)?.[1]?.trim().replace(/\s+/g, ' ');
    if (value && value.length <= 100) facts.push({ key, value });
  }
  return facts;
}

function findSubject(prompt) {
  const subjects = [
    ['Social Studies', /\b(?:social studies|sst|social science|amasomo mbonezamubano)\b/i],
    ['Mathematics', /\b(?:mathematics|maths?|numeracy|imibare)\b/i],
    ['English', /\benglish\b/i],
    ['Kinyarwanda', /\b(?:kinyarwanda|ikinyarwanda)\b/i],
    ['French', /\b(?:french|igifaransa)\b/i],
    ['Science', /\b(?:science|sciences|siyansi)\b/i],
    ['Religious Education', /\b(?:religious education|religion)\b/i],
    ['Computer Studies', /\b(?:computer studies|ict|computing)\b/i],
  ];
  return subjects.find(([, pattern]) => pattern.test(prompt))?.[0] || null;
}

function learningRequest(prompt) {
  return /\b(?:teach me|help me learn|i want to learn|let(?:'s| us) learn|start learning|quiz me|help me study|questions? related (?:to|with) me|questions about me|based on my (?:profile|class|grade))\b|\b(?:give|make|create|prepare|generate|ask)\s+(?:(?:me|some|\d+|[a-z]+)\s+){0,3}questions?\b|(?:nyigisha|nshaka kwiga|duhere ku isomo|mpa ibibazo)/i.test(prompt);
}

function continuationType(prompt) {
  if (/\b(?:go deeper|explain(?: it)? (?:more|in depth|deeply)|more detail|in more detail|deeper explanation|bisobanurire cyane|nsobanurira (?:byimbitse|neza)|byimbitse)\b/i.test(prompt)) return 'deeper';
  if (/\b(?:more questions?|another quiz|give me (?:some )?more questions?|another set of questions|ibindi bibazo|ibindi bibazo byinshi)\b/i.test(prompt)) return 'more_questions';
  if (/^\s*(?:next|go ahead|continue|keep going|another|yes|yego|komeza|dukomeze|komereza imbere|next please|let'?s continue|continue please|teach me more)\s*[.!?]*\s*$/i.test(prompt)) return 'continue';
  return null;
}

function explicitActivity(prompt) {
  if (/\b(?:quiz|questions?|test me|practice questions|ibibazo|mpa ibibazo)\b/i.test(prompt)) return 'questions';
  if (/\b(?:explain|teach|lesson|understand|bisobanur|nyigisha)\b/i.test(prompt)) return 'lesson';
  return null;
}

function extractRequestedTopic(prompt) {
  const match = prompt.match(/\b(?:about|on|topic is|regarding)\s+(.+?)(?:[,!?;\n]|$)/i)
    || prompt.match(/\b(?:teach me|explain|study)\s+(.+?)(?:\s+in\s+(?:english|mathematics|maths?|science|kinyarwanda|french|social studies)\b|[,!?;\n]|$)/i);
  const topic = match?.[1]?.trim().replace(/\s+/g, ' ');
  return topic && topic.length <= 120 ? topic : null;
}

function isPersonalizedLearningRequest(prompt) {
  return learningRequest(prompt) || /\b(?:about me|for me|my profile|my class|my grade|my school|my location)\b/i.test(prompt);
}

function isNameMemoryQuestion(prompt) {
  return /\b(?:what(?:'s| is) my name|do you remember my name|who am i|what name did i give you|izina ryanjye ni irihe|nitwa nde|witwa nde)\b|^\s*(?:my name|izina ryanjye)\s*[?.!]*\s*$/i.test(prompt);
}

function isSubjectQuestion(prompt) {
  return /\b(?:which subject|what subject|hangi ders|hangi isomo|what shall we start|where should we start)\b/i.test(prompt);
}

function isTopicQuestion(prompt) {
  return /\b(?:which topic|what topic|subtopics?|what can i learn|what should i learn next|which one should i choose)\b/i.test(prompt);
}

async function saveAccountInteraction(pool, schoolId, userId, prompt, answer) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    try {
      await connection.query(
        `INSERT INTO ai_conversation_history (school_id, user_id, question, answer)
         VALUES (?, ?, ?, ?)`,
        [schoolId, userId, prompt.slice(0, 2000), answer.slice(0, 200000)],
      );
      const preferredName = preferredNameFrom(prompt);
      const accountFacts = [
        ...(preferredName ? [{ key: 'preferred_name', value: preferredName }] : []),
        ...profileFactsFrom(prompt),
      ];
      for (const fact of accountFacts) {
        await connection.query(
          `INSERT INTO ai_account_facts (school_id, user_id, fact_key, fact_value, updated_at)
           VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
           ON CONFLICT (school_id, user_id, fact_key)
           DO UPDATE SET fact_value = EXCLUDED.fact_value, updated_at = CURRENT_TIMESTAMP`,
          [schoolId, userId, fact.key, fact.value],
        );
      }
      await connection.query(
        `DELETE FROM ai_conversation_history
         WHERE school_id = ? AND user_id = ?
           AND id NOT IN (
             SELECT id FROM ai_conversation_history
             WHERE school_id = ? AND user_id = ?
             ORDER BY created_at DESC, id DESC
             LIMIT 500
           )`,
        [schoolId, userId, schoolId, userId],
      );
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    }
  } finally {
    connection.release();
  }
}

function makeAccountMemory(history, facts, prompt, tutoringActive = false) {
  const terms = [...new Set((prompt.toLowerCase().match(/[a-z0-9]+/g) || []).filter((term) => term.length > 2))];
  const askingName = isNameMemoryQuestion(prompt);
  const personalize = tutoringActive || isPersonalizedLearningRequest(prompt);
  const relevantHistory = history.filter((item) => askingName || !isNameMemoryQuestion(item.question));
  const recent = relevantHistory.slice(0, 3);
  const related = relevantHistory.slice(3).map((item) => {
    const text = `${item.question} ${item.answer}`.toLowerCase();
    return { item, score: terms.reduce((score, term) => score + (text.includes(term) ? 1 : 0), 0) };
  }).filter(({ score }) => score > 0)
    .sort((left, right) => right.score - left.score)
    .slice(0, 3)
    .map(({ item }) => item);
  return {
    facts: facts
      .filter((fact) => (askingName && fact.fact_key === 'preferred_name')
        || (personalize && ['preferred_name', 'school_name', 'grade', 'class', 'location'].includes(fact.fact_key)))
      .map((fact) => ({ key: fact.fact_key, value: fact.fact_value })),
    recent_interactions: [...recent, ...related].map((item) => ({
      question: item.question.slice(0, 2000),
      answer: item.answer.slice(0, 1800),
    })),
  };
}

function subjectPrompt(prompt) {
  return /\b(?:hangi ders|hangi isomo|which subject|what subject|where should we start|what shall we start|duhere ku rihe somo)\b/i.test(prompt)
    || /\b(?:mpa ibibazo|nshaka kwiga|nyigisha|duhere)\b/i.test(prompt)
    ? 'Ni irihe somo wifuza ko duheraho? Andika English, Mathematics, Science, Social Studies, Kinyarwanda cyangwa irindi somo.'
    : 'Which subject would you like to start with? You can choose English, Mathematics, Science, Social Studies, Kinyarwanda, or another subject.';
}

async function saveTutoringSession(pool, schoolId, userId, session) {
  await pool.query(
    `INSERT INTO ai_tutoring_sessions
      (school_id, user_id, subject, topic, stage, activity, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT (school_id, user_id)
     DO UPDATE SET subject = EXCLUDED.subject, topic = EXCLUDED.topic,
       stage = EXCLUDED.stage, activity = EXCLUDED.activity, updated_at = CURRENT_TIMESTAMP`,
    [schoolId, userId, session.subject, session.topic, session.stage, session.activity],
  );
}

function rankApprovedKnowledge(rows, prompt, subject, topic) {
  const terms = [...new Set((prompt.toLowerCase().match(/[a-z0-9]+/g) || [])
    .filter((term) => term.length > 2 && !KNOWLEDGE_GAP_STOP_WORDS.has(term)))];
  return rows.map((row) => {
    const text = `${row.question} ${row.approved_answer} ${row.subject || ''} ${row.topic || ''}`.toLowerCase();
    const score = terms.reduce((total, term) => total + (text.includes(term) ? 1 : 0), 0)
      + (subject && row.subject?.toLowerCase() === subject.toLowerCase() ? 2 : 0)
      + (topic && row.topic?.toLowerCase() === topic.toLowerCase() ? 2 : 0);
    return { row, score };
  }).filter(({ score }) => score >= 2)
    .sort((left, right) => right.score - left.score)
    .slice(0, 3)
    .map(({ row }) => ({
      title: `Teacher-approved: ${row.subject || 'School knowledge'}${row.topic ? ` - ${row.topic}` : ''}`,
      subject: row.subject || '',
      topic: row.topic || '',
      text: `Question: ${row.question}\nApproved answer: ${row.approved_answer}`,
    }));
}

function rankLearnedKnowledge(rows, prompt, subject, topic) {
    const normalizedPrompt = prompt.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const terms = [...new Set((normalizedPrompt.match(/[a-z0-9]+/g) || [])
      .filter((term) => term.length > 2 && !KNOWLEDGE_GAP_STOP_WORDS.has(term)))];
    return rows.map((row) => {
      const normalizedQuestion = String(row.question || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      const text = `${normalizedQuestion} ${row.draft_answer || ''} ${row.subject || ''} ${row.topic || ''}`.toLowerCase();
      const score = terms.reduce((total, term) => total + (text.includes(term) ? 1 : 0), 0)
        + (normalizedQuestion === normalizedPrompt ? 5 : 0)
        + (subject && row.subject?.toLowerCase() === subject.toLowerCase() ? 2 : 0)
        + (topic && row.topic?.toLowerCase() === topic.toLowerCase() ? 2 : 0);
      return { row, score };
    }).filter(({ score }) => score >= 1)
      .sort((left, right) => right.score - left.score)
      .slice(0, 3)
      .map(({ row }) => ({
        title: `Previously generated AI answer (not curriculum-verified)${row.subject ? ` - ${row.subject}` : ''}${row.topic ? ` - ${row.topic}` : ''}`,
        subject: row.subject || '',
        topic: row.topic || '',
        text: `Earlier question: ${row.question}\nUnverified AI answer: ${row.draft_answer}`,
      }));
}

async function saveLearnedKnowledge(pool, { schoolId, question, answer, subject, topic, role }) {
    const [saved] = await pool.query(
      `INSERT INTO ai_knowledge_gaps
        (school_id, question, draft_answer, subject, topic, requester_role, status)
       VALUES (?, ?, ?, ?, ?, ?, 'learned')
       ON CONFLICT (school_id, LOWER(question)) WHERE status = 'learned'
       DO UPDATE SET draft_answer = EXCLUDED.draft_answer,
         subject = COALESCE(EXCLUDED.subject, ai_knowledge_gaps.subject),
         topic = COALESCE(EXCLUDED.topic, ai_knowledge_gaps.topic),
         requester_role = EXCLUDED.requester_role,
         created_at = CURRENT_TIMESTAMP
       RETURNING id`,
      [schoolId, question, answer.slice(0, 6000), subject || null, topic || null, role],
    );
    await pool.query(
      `DELETE FROM ai_knowledge_gaps
       WHERE school_id = ? AND status = 'learned' AND id IN (
         SELECT id FROM ai_knowledge_gaps
         WHERE school_id = ? AND status = 'learned'
         ORDER BY created_at DESC, id DESC OFFSET 500
       )`,
      [schoolId, schoolId],
    );
    return saved.affectedRows > 0;
}

async function requestAI(path, payload) {
  if (!Number.isSafeInteger(AI_ENGINE_TIMEOUT_MS) || AI_ENGINE_TIMEOUT_MS < 1000) {
    throw new Error('AI_ENGINE_TIMEOUT_MS must be an integer of at least 1000 milliseconds.');
  }
  let response;
  try {
    response = await fetch(`${AI_ENGINE_URL}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(AI_ENGINE_TIMEOUT_MS),
    });
  } catch (error) {
    throw new Error(`AI Engine is unavailable: ${error.message}`);
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.detail || body.error || `AI Engine returned HTTP ${response.status}`);
  return body;
}

function normalizeSubjectPerformance(rows, passMarkThreshold) {
  return rows.map((row) => {
    const assessedStudents = Number(row.assessedStudents) || 0;
    const passedStudents = Number(row.passedStudents) || 0;
    const needsSupportStudents = Number(row.needsSupportStudents) || 0;
    const average = row.averagePercent === null || row.averagePercent === undefined
      ? null
      : Number(row.averagePercent);
    return {
      subjectId: Number(row.subjectId),
      subject: row.subject,
      assessedStudents,
      assessmentCount: Number(row.assessmentCount) || 0,
      passedStudents,
      needsSupportStudents,
      averagePercent: Number.isFinite(average) ? average : null,
      passRate: assessedStudents ? Number((passedStudents / assessedStudents * 100).toFixed(1)) : null,
      passMarkThreshold,
    };
  });
}

function createSchoolAIAnalyticsRouter({ pool, requireAuth, authorize, teacherCanAccessStudent, sendNotificationToUser }) {
  const router = express.Router();
  router.use(requireAuth);

  function schoolIdFor(req, res) {
    const schoolId = Number(req.user.schoolId || req.user.school_id);
    if (!Number.isSafeInteger(schoolId) || schoolId < 1) {
      res.status(403).json({ error: 'A school account is required for these insights.' });
      return null;
    }
    return schoolId;
  }

  async function canReadStudent(req, studentId) {
    if (req.user.role === 'teacher') return teacherCanAccessStudent(req.user.sub, studentId);
    if (req.user.role === 'parent') {
      const [rows] = await pool.query(
        'SELECT 1 FROM parent_students WHERE parent_id = ? AND student_id = ? LIMIT 1',
        [req.user.sub, studentId],
      );
      return rows.length > 0;
    }
    if (req.user.role === 'student') {
      const [rows] = await pool.query(
        'SELECT 1 FROM students WHERE user_id = ? AND id = ? LIMIT 1',
        [req.user.sub, studentId],
      );
      return rows.length > 0;
    }
    return managementRoles.includes(req.user.role);
  }

  router.post('/learning/answer', authorize(...learningRoles), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const userId = userIdFor(req, res);
    if (!userId) return;
    const { prompt, subject, topic } = req.body || {};
    if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 2000) {
      return res.status(400).json({ error: 'prompt must be a non-empty string of at most 2,000 characters.' });
    }
    if ([subject, topic].some((value) => value !== undefined && value !== null && (typeof value !== 'string' || value.length > 150))) {
      return res.status(400).json({ error: 'subject and topic must be strings of at most 150 characters.' });
    }

    try {
      const [historyResult, factsResult, sessionResult] = await Promise.all([
        pool.query(
          `SELECT question, answer FROM ai_conversation_history
           WHERE school_id = ? AND user_id = ?
           ORDER BY created_at DESC, id DESC LIMIT 100`,
          [schoolId, userId],
        ),
        pool.query(
          `SELECT fact_key, fact_value FROM ai_account_facts
           WHERE school_id = ? AND user_id = ?
           ORDER BY updated_at DESC LIMIT 50`,
          [schoolId, userId],
        ),
        pool.query(
          `SELECT subject, topic, stage, activity FROM ai_tutoring_sessions
           WHERE school_id = ? AND user_id = ? LIMIT 1`,
          [schoolId, userId],
        ),
      ]);
      const history = historyResult[0] || [];
      const storedFacts = factsResult[0] || [];
      const sessionRows = sessionResult[0] || [];
      const facts = [...storedFacts];
      for (const fact of [
        ...(preferredNameFrom(prompt.trim()) ? [{ key: 'preferred_name', value: preferredNameFrom(prompt.trim()) }] : []),
        ...profileFactsFrom(prompt.trim()),
      ]) {
        const existing = facts.find((stored) => stored.fact_key === fact.key);
        if (existing) existing.fact_value = fact.value;
        else facts.push({ fact_key: fact.key, fact_value: fact.value });
      }
      const accountMemory = makeAccountMemory(history, facts, prompt.trim(), Boolean(sessionRows[0] && sessionRows[0].stage !== 'idle'));
      const preferredName = facts.find((fact) => fact.fact_key === 'preferred_name')?.fact_value;
      const session = sessionRows[0] || { subject: null, topic: null, stage: 'idle', activity: 'lesson' };
      const promptSubject = findSubject(prompt.trim());
      const activeSubject = promptSubject || session.subject;
      const activity = explicitActivity(prompt.trim()) || session.activity || 'lesson';
      const continuation = continuationType(prompt.trim());
      const isOnboarding = learningRequest(prompt.trim());
      if (isNameMemoryQuestion(prompt.trim()) && preferredName) {
        const answer = /\b(?:izina ryanjye|witwa nde|nitwa nde)\b/i.test(prompt.trim())
          ? `Wambwiye ko witwa ${preferredName}.`
          : `You told me your name is ${preferredName}.`;
        await saveAccountInteraction(pool, schoolId, userId, prompt.trim(), answer);
        return res.json({
          provider: 'account_memory',
          audience: req.user.role,
          answer,
          sources: [],
          source_grounded: false,
          verified: false,
          confidence: 'account_memory',
          knowledge_gap_saved: false,
        });
      }

      if (!activeSubject && (isOnboarding || session.stage === 'awaiting_subject' || isSubjectQuestion(prompt.trim()))) {
        const name = preferredNameFrom(prompt.trim()) || preferredName;
        const answer = `${name ? `Thanks, ${name}. ` : ''}${subjectPrompt(prompt.trim())}`;
        await saveTutoringSession(pool, schoolId, userId, { subject: null, topic: null, stage: 'awaiting_subject', activity });
        await saveAccountInteraction(pool, schoolId, userId, prompt.trim(), answer);
        return res.json({
          provider: 'tutoring_flow',
          audience: req.user.role,
          answer,
          sources: [],
          source_grounded: false,
          verified: false,
          confidence: 'needs_subject',
          knowledge_gap_saved: false,
        });
      }

      let tutoringStage = 'general';
      let nextStage = session.stage;
      let tutoringActivity = activity;
      const switchingSubject = Boolean(session.subject && promptSubject && promptSubject !== session.subject);
      let requestedTopic = extractRequestedTopic(prompt.trim());
      if (requestedTopic && findSubject(prompt.trim()) && requestedTopic.split(/\s+/).length <= 2
          && findSubject(requestedTopic) === findSubject(prompt.trim())) {
        requestedTopic = null;
      }
      if (activeSubject && (switchingSubject || session.stage === 'awaiting_subject' || isOnboarding || isTopicQuestion(prompt.trim()))) {
        if (requestedTopic && !isTopicQuestion(prompt.trim())) {
          session.topic = requestedTopic;
          tutoringStage = 'teach_requested_topic';
          nextStage = 'offer_continue';
        } else {
          tutoringStage = 'suggest_topics';
          nextStage = 'awaiting_topic';
        }
      } else if (continuation === 'continue' && activeSubject) {
        tutoringStage = session.stage === 'awaiting_topic' ? 'suggest_topics' : 'suggest_related';
        nextStage = 'awaiting_topic';
      } else if (continuation === 'more_questions') {
        tutoringStage = 'more_questions';
        tutoringActivity = 'questions';
        nextStage = 'offer_continue';
      } else if (continuation === 'deeper') {
        tutoringStage = 'deeper_explanation';
        tutoringActivity = 'lesson';
        nextStage = 'offer_continue';
      } else if (session.stage === 'awaiting_topic' && !isTopicQuestion(prompt.trim())) {
        tutoringStage = 'selected_topic';
        session.topic = prompt.trim().slice(0, 150);
        nextStage = 'offer_continue';
      } else if (activeSubject && requestedTopic && activity) {
        session.topic = requestedTopic;
        tutoringStage = activity === 'questions' ? 'answer_question_request' : 'teach_requested_topic';
        nextStage = 'offer_continue';
      } else if (activeSubject && activity === 'questions' && /\b(?:question|quiz|test|ibibazo)\b/i.test(prompt.trim())) {
        tutoringStage = 'answer_question_request';
        nextStage = 'offer_continue';
      } else if (session.stage === 'offer_continue' && session.activity === 'questions') {
        tutoringStage = 'check_quiz_answer';
        nextStage = 'offer_continue';
      }

      if (promptSubject || (session.stage === 'awaiting_subject' && activeSubject)) {
        session.subject = activeSubject;
        if (!requestedTopic) session.topic = null;
      }
      session.stage = nextStage;
      session.activity = tutoringActivity;
      const [[approvedRows], [learnedRows]] = await Promise.all([
        pool.query(
          `SELECT question, approved_answer, subject, topic
         FROM ai_knowledge_gaps
         WHERE school_id = ? AND status = 'approved'
         ORDER BY reviewed_at DESC NULLS LAST
         LIMIT 200`,
          [schoolId],
        ),
        pool.query(
          `SELECT question, draft_answer, subject, topic
         FROM ai_knowledge_gaps
         WHERE school_id = ? AND status = 'learned'
         ORDER BY created_at DESC
         LIMIT 500`,
          [schoolId],
        ),
      ]);
      const approvedContext = rankApprovedKnowledge(
        approvedRows,
        prompt.trim(),
        activeSubject,
        requestedTopic || session.topic,
      );
      const learnedContext = approvedContext.length
        ? []
        : rankLearnedKnowledge(
          learnedRows,
          prompt.trim(),
          activeSubject,
          requestedTopic || session.topic,
        );
      const result = await requestAI('/api/ai/reference', {
          provider: req.body.provider === 'local' ? 'local' : 'huggingface',
          prompt: prompt.trim(),
          subject: activeSubject || null,
          topic: requestedTopic || session.topic || null,
          audience: req.user.role,
          limit: 5,
          approved_context: approvedContext,
          learned_context: learnedContext,
          account_memory: accountMemory,
          tutoring_session: {
            stage: tutoringStage,
            subject: activeSubject,
            topic: requestedTopic || session.topic || null,
            activity: tutoringActivity,
            learner_profile: isPersonalizedLearningRequest(prompt.trim()) || session.stage !== 'idle'
              ? accountMemory.facts
              : [],
          },
        });
      let learnedKnowledgeSaved = false;
      const answer = typeof result.answer === 'string' ? result.answer.trim() : '';
      if (answer) await saveAccountInteraction(pool, schoolId, userId, prompt.trim(), answer);
      if (!result.source_grounded && result.confidence !== 'low' && answer
          && result.confidence !== 'account_memory' && isSafeKnowledgeGap(prompt.trim(), answer)) {
        learnedKnowledgeSaved = await saveLearnedKnowledge(pool, {
          schoolId,
          question: prompt.trim(),
          answer,
          subject: activeSubject,
          topic: requestedTopic || session.topic,
          role: req.user.role,
        });
      }
      if (answer && tutoringStage !== 'general') await saveTutoringSession(pool, schoolId, userId, session);
      return res.json({ ...result, learned_knowledge_saved: learnedKnowledgeSaved });
    } catch (error) {
      console.error('POST /api/ai-insights/learning/answer failed:', error);
      return res.status(503).json({ error: error.message || 'Unable to answer this learning question.' });
    }
  });

  router.post('/learning/history', authorize(...learningRoles), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const userId = userIdFor(req, res);
    if (!userId) return;
    const { question, answer } = req.body || {};
    if (typeof question !== 'string' || !question.trim() || question.length > 2000
        || typeof answer !== 'string' || !answer.trim() || answer.length > 200000) {
      return res.status(400).json({ error: 'A question and answer within the supported length are required.' });
    }
    try {
      await saveAccountInteraction(pool, schoolId, userId, question.trim(), answer.trim());
      return res.status(201).json({ saved: true });
    } catch (error) {
      console.error('POST /api/ai-insights/learning/history failed:', error);
      return res.status(503).json({ error: error.message || 'Unable to save this conversation to your private AI memory.' });
    }
  });

  router.delete('/learning/memory', authorize(...learningRoles), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const userId = userIdFor(req, res);
    if (!userId) return;
    try {
      const connection = await pool.getConnection();
      try {
        await connection.beginTransaction();
        try {
          await connection.query('DELETE FROM ai_conversation_history WHERE school_id = ? AND user_id = ?', [schoolId, userId]);
          await connection.query('DELETE FROM ai_account_facts WHERE school_id = ? AND user_id = ?', [schoolId, userId]);
          await connection.query('DELETE FROM ai_tutoring_sessions WHERE school_id = ? AND user_id = ?', [schoolId, userId]);
          await connection.commit();
        } catch (error) {
          await connection.rollback();
          throw error;
        }
      } finally {
        connection.release();
      }
      return res.json({ deleted: true });
    } catch (error) {
      console.error('DELETE /api/ai-insights/learning/memory failed:', error);
      return res.status(503).json({ error: error.message || 'Unable to clear your private AI memory.' });
    }
  });

  router.post('/learning/gaps', authorize(...learningRoles), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const { question, draft_answer: draftAnswer, subject, topic } = req.body || {};
    if (typeof question !== 'string' || !question.trim() || question.length > 2000
        || typeof draftAnswer !== 'string' || !draftAnswer.trim() || draftAnswer.length > 6000) {
      return res.status(400).json({ error: 'A question and draft answer within the supported length are required.' });
    }
    if ([subject, topic].some((value) => value !== undefined && value !== null && (typeof value !== 'string' || value.length > 150))) {
      return res.status(400).json({ error: 'subject and topic must be strings of at most 150 characters.' });
    }
    if (!isSafeKnowledgeGap(question.trim(), draftAnswer.trim())) {
      return res.json({ saved: false, reason: 'This may contain personal or sensitive information and was not saved.' });
    }
    try {
      const saved = await saveLearnedKnowledge(pool, {
        schoolId,
        question: question.trim(),
        answer: draftAnswer.trim(),
        subject,
        topic,
        role: req.user.role,
      });
      return res.status(saved ? 201 : 200).json({ saved, status: 'learned' });
    } catch (error) {
      console.error('POST /api/ai-insights/learning/gaps failed:', error);
      return res.status(503).json({ error: error.message || 'Unable to save this answer for teacher review.' });
    }
  });

  router.get('/learning/gaps', authorize(...knowledgeReviewRoles), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    try {
      const [rows] = await pool.query(
        `SELECT id, question, draft_answer, approved_answer, subject, topic, requester_role, status, created_at
         FROM ai_knowledge_gaps
         WHERE school_id = ? AND status = 'pending'
         ORDER BY created_at ASC
         LIMIT 100`,
        [schoolId],
      );
      return res.json({ gaps: rows });
    } catch (error) {
      console.error('GET /api/ai-insights/learning/gaps failed:', error);
      return res.status(503).json({ error: error.message || 'Unable to load learning answers for review.' });
    }
  });

  router.patch('/learning/gaps/:gapId', authorize(...knowledgeReviewRoles), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const gapId = Number(req.params.gapId);
    const { action, answer } = req.body || {};
    if (!Number.isSafeInteger(gapId) || gapId < 1 || !['approve', 'reject'].includes(action)) {
      return res.status(400).json({ error: 'Choose a valid review action.' });
    }
    if (action === 'approve' && (typeof answer !== 'string' || !answer.trim() || answer.length > 6000)) {
      return res.status(400).json({ error: 'An edited or confirmed answer of at most 6,000 characters is required to approve.' });
    }
    try {
      const [, updated] = await pool.query(
        `UPDATE ai_knowledge_gaps
         SET status = ?, approved_answer = ?, reviewed_at = CURRENT_TIMESTAMP, reviewed_by = ?
         WHERE id = ? AND school_id = ? AND status = 'pending'
         RETURNING id, status`,
        [action === 'approve' ? 'approved' : 'rejected', action === 'approve' ? answer.trim() : null, req.user.sub, gapId, schoolId],
      );
      if (!updated.length) return res.status(404).json({ error: 'This review item was not found or has already been reviewed.' });
      return res.json({ id: gapId, status: action === 'approve' ? 'approved' : 'rejected' });
    } catch (error) {
      console.error('PATCH /api/ai-insights/learning/gaps/:gapId failed:', error);
      return res.status(503).json({ error: error.message || 'Unable to save the teacher review.' });
    }
  });

  async function sendAttendanceAlerts(schoolId, risks, studentsById) {
    if (!risks.length) return 0;
    const connection = await pool.getConnection();
    let alertsSent = 0;
    try {
      for (const risk of risks) {
        const student = studentsById.get(Number(risk.student_id));
        if (!student) continue;
        const [parentRows] = await connection.query(
          `SELECT DISTINCT u.id
           FROM parent_students ps JOIN users u ON u.id = ps.parent_id
           WHERE ps.student_id = ? AND u.school_id = ? AND u.is_active = TRUE`,
          [student.id, schoolId],
        );
        const [schoolLeads] = await connection.query(
          `SELECT id FROM users
           WHERE school_id = ? AND is_active = TRUE
             AND role IN ('school_admin', 'school_director', 'dos', 'doc')`,
          [schoolId],
        );
        const [teacherRows] = await connection.query(
          `SELECT DISTINCT u.id
           FROM student_classes sc
           JOIN teacher_assignments ta ON ta.class_id = sc.class_id
           JOIN users u ON u.id = ta.teacher_id
           WHERE sc.student_id = ? AND u.school_id = ? AND u.is_active = TRUE`,
          [student.id, schoolId],
        );
        const recipients = new Map();
        for (const row of parentRows) recipients.set(Number(row.id), 'parent');
        for (const row of schoolLeads) recipients.set(Number(row.id), 'staff');
        for (const row of teacherRows) recipients.set(Number(row.id), recipients.get(Number(row.id)) || 'staff');
        if (!recipients.size) continue;

        for (const [recipientId, audience] of recipients) {
          await connection.beginTransaction();
          let notification;
          try {
            const [alertMetadata] = await connection.query(
              `INSERT INTO attendance_risk_alerts
                (school_id, student_id, recipient_id, alert_month, risk_level)
               VALUES (?, ?, ?, date_trunc('month', CURRENT_DATE)::date, ?)
               ON CONFLICT (school_id, student_id, recipient_id, alert_month) DO NOTHING
               RETURNING id`,
              [schoolId, student.id, recipientId, risk.risk_level],
            );
            if (alertMetadata.affectedRows) {
              notification = {
                title: audience === 'parent' ? 'Ubutumwa bufasha umwana wanyu' : 'AI: isuzuma ryo gufasha umunyeshuri',
                message: audience === 'parent' ? risk.parent_message_rw : risk.staff_message_rw,
              };
              await connection.query(
                `INSERT INTO notifications
                  (recipient_id, channel, title, message, sent_at, source, school_id)
                 VALUES (?, 'in_app', ?, ?, NOW(), 'attendance_risk', ?)`,
                  [
                    recipientId,
                    notification.title,
                    notification.message,
                    schoolId,
                  ],
              );
              alertsSent += 1;
            }
            await connection.commit();
          } catch (error) {
            await connection.rollback();
            throw error;
          }
          if (notification && sendNotificationToUser) {
            await sendNotificationToUser({
              recipientId,
              title: notification.title,
              message: notification.message,
              context: 'FKAMS AI attendance-risk notification',
            });
          }
        }
      }
      return alertsSent;
    } finally {
      connection.release();
    }
  }

  router.get('/attendance-risk', authorize(...attendanceRoles), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const params = [schoolId];
    let accessFilter = '';
    if (req.user.role === 'teacher') {
      accessFilter = `AND EXISTS (
        SELECT 1 FROM student_classes sc
        JOIN teacher_assignments ta ON ta.class_id = sc.class_id
        WHERE sc.student_id = s.id AND ta.teacher_id = ?
      )`;
      params.push(req.user.sub);
    } else if (req.user.role === 'parent') {
      accessFilter = 'AND EXISTS (SELECT 1 FROM parent_students ps WHERE ps.student_id = s.id AND ps.parent_id = ?)';
      params.push(req.user.sub);
    } else if (req.user.role === 'student') {
      accessFilter = 'AND s.user_id = ?';
      params.push(req.user.sub);
    }

    try {
      const [students] = await pool.query(
        `SELECT s.id, s.full_name AS "fullName",
          COUNT(a.id) FILTER (WHERE a.attendance_date >= CURRENT_DATE - INTERVAL '29 days' AND a.attendance_date <= CURRENT_DATE) AS "observedDays",
          COUNT(a.id) FILTER (
            WHERE a.attendance_date >= CURRENT_DATE - INTERVAL '29 days'
              AND a.attendance_date <= CURRENT_DATE
              AND a.status::text = 'absent'
          ) AS "absentDays"
         FROM students s
         LEFT JOIN attendance a ON a.student_id = s.id
           AND a.attendance_date >= CURRENT_DATE - INTERVAL '29 days'
           AND a.attendance_date <= CURRENT_DATE
         WHERE s.school_id = ? ${accessFilter}
         GROUP BY s.id, s.full_name
         HAVING COUNT(a.id) FILTER (WHERE a.attendance_date >= CURRENT_DATE - INTERVAL '29 days' AND a.attendance_date <= CURRENT_DATE) > 0
         ORDER BY s.full_name
         LIMIT 10000`,
        params,
      );
      const studentsById = new Map(students.map((student) => [Number(student.id), student]));
      const riskResults = [];
      for (let offset = 0; offset < students.length; offset += 25) {
        const batch = students.slice(offset, offset + 25);
        const references = new Map(batch.map((student, index) => [`student_${index + 1}`, student]));
        const result = await requestAI('/api/analytics/attendance-risk', {
          students: batch.map((student, index) => ({
            student_ref: `student_${index + 1}`,
            observed_days: Number(student.observedDays),
            absent_days: Number(student.absentDays),
          })),
        });
        if (!Array.isArray(result.risks)) throw new Error('Local AI model returned an invalid attendance analysis.');
        for (const risk of result.risks) {
          const student = references.get(risk.student_ref);
          if (!student) throw new Error('Local AI model returned an unknown student reference.');
          riskResults.push({ ...risk, student_id: Number(student.id), student_name: student.fullName });
        }
      }
      const alertsSent = await sendAttendanceAlerts(schoolId, riskResults, studentsById);
      return res.json({ periodDays: 30, risks: riskResults, alertsSent, advisoryOnly: true, analysisProvider: 'local_rules' });
    } catch (error) {
      console.error('GET /api/ai-insights/attendance-risk failed:', error);
      return res.status(503).json({ error: error.message || 'Unable to analyze attendance.' });
    }
  });

  router.get('/cashflow-forecast', authorize(...predictiveRoles), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    try {
      const [months] = await pool.query(
        `SELECT to_char(m.month_start, 'YYYY-MM') AS month,
          COALESCE(f.income, 0) AS income,
         COALESCE(e.expenses, 0) AS expenses,
         COALESCE(f.receipt_count, 0) + COALESCE(e.expense_count, 0) > 0 AS has_data
         FROM generate_series(
           date_trunc('month', CURRENT_DATE) - INTERVAL '12 months',
           date_trunc('month', CURRENT_DATE) - INTERVAL '1 month',
           INTERVAL '1 month'
         ) AS m(month_start)
         LEFT JOIN LATERAL (
           SELECT SUM(amount) AS income, COUNT(*) AS receipt_count FROM fees
           WHERE school_id = ? AND paid_at >= m.month_start
             AND paid_at < m.month_start + INTERVAL '1 month'
         ) f ON TRUE
         LEFT JOIN LATERAL (
           SELECT SUM(amount) AS expenses, COUNT(*) AS expense_count FROM expenses
           WHERE school_id = ? AND spent_at >= m.month_start
             AND spent_at < m.month_start + INTERVAL '1 month'
         ) e ON TRUE
         ORDER BY m.month_start`,
        [schoolId, schoolId],
      );
      const forecast = await requestAI('/api/analytics/cashflow-forecast', { months, periods: 3 });
      return res.json({ ...forecast, currency: 'RWF', analysisProvider: 'local_rules' });
    } catch (error) {
      console.error('GET /api/ai-insights/cashflow-forecast failed:', error);
      return res.status(503).json({ error: error.message || 'Unable to forecast cashflow.' });
    }
  });

  router.get('/subject-performance', authorize(...predictiveRoles), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    try {
      const [[school]] = await pool.query(
        'SELECT pass_mark_threshold AS passMarkThreshold FROM schools WHERE id = ?',
        [schoolId],
      );
      if (!school) return res.status(404).json({ error: 'School not found.' });
      const passMarkThreshold = Number(school.passMarkThreshold);
      if (!Number.isFinite(passMarkThreshold) || passMarkThreshold < 0 || passMarkThreshold > 100) {
        throw new Error('The school pass mark threshold is invalid.');
      }
      const [rows] = await pool.query(
        `WITH raw_scores AS (
           SELECT g.subject_id, g.student_id,
             LEAST(100, GREATEST(0, g.score * 100 / NULLIF(g.max_score, 0))) AS score_percent
           FROM grades g
           JOIN students st ON st.id = g.student_id AND st.school_id = ?
           WHERE g.max_score > 0
           UNION ALL
           SELECT a.subject_id, mark.student_id,
             LEAST(100, GREATEST(0, mark.marks_obtained * 100 / NULLIF(a.max_marks, 0))) AS score_percent
           FROM student_marks mark
           JOIN students st ON st.id = mark.student_id AND st.school_id = ?
           JOIN assessments a ON a.id = mark.assessment_id AND a.school_id = mark.school_id
           WHERE a.max_marks > 0
           UNION ALL
           SELECT t.subject_id, attempt.student_id,
             LEAST(100, GREATEST(0, attempt.score * 100 / NULLIF(question_totals.max_points, 0))) AS score_percent
           FROM test_attempts attempt
           JOIN students st ON st.id = attempt.student_id AND st.school_id = ?
           JOIN tests t ON t.id = attempt.test_id AND (t.school_id = st.school_id OR t.school_id IS NULL)
           JOIN LATERAL (
             SELECT SUM(q.points) AS max_points
             FROM test_questions q WHERE q.test_id = t.id
           ) question_totals ON question_totals.max_points > 0
           WHERE attempt.submitted_at IS NOT NULL AND attempt.score IS NOT NULL
         ),
         student_subject_scores AS (
           SELECT subject_id, student_id, COUNT(*) AS assessment_count, AVG(score_percent) AS average_percent
           FROM raw_scores
           GROUP BY subject_id, student_id
         )
         SELECT sub.id AS "subjectId", sub.name AS subject,
           COUNT(scores.student_id) AS "assessedStudents",
           COALESCE(SUM(scores.assessment_count), 0) AS "assessmentCount",
           COUNT(scores.student_id) FILTER (WHERE scores.average_percent >= ?) AS "passedStudents",
           COUNT(scores.student_id) FILTER (WHERE scores.average_percent < ?) AS "needsSupportStudents",
           ROUND(AVG(scores.average_percent)::NUMERIC, 1) AS "averagePercent"
         FROM subjects sub
         LEFT JOIN student_subject_scores scores ON scores.subject_id = sub.id
         WHERE sub.school_id = ? AND sub.is_active IS TRUE
         GROUP BY sub.id, sub.name
         ORDER BY sub.name`,
        [schoolId, schoolId, schoolId, passMarkThreshold, passMarkThreshold, schoolId],
      );
      return res.json({
        passMarkThreshold,
        source: 'recorded_grades_exams_and_submitted_tests',
        advisoryOnly: true,
        subjects: normalizeSubjectPerformance(rows, passMarkThreshold),
      });
    } catch (error) {
      console.error('GET /api/ai-insights/subject-performance failed:', error);
      return res.status(503).json({ error: error.message || 'Unable to summarize results by subject.' });
    }
  });

  router.get('/math-attempts', authorize(...predictiveRoles), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const params = [schoolId];
    let accessFilter = '';
    if (req.user.role === 'teacher') {
      accessFilter = `AND EXISTS (
        SELECT 1 FROM student_classes sc
        JOIN teacher_assignments ta ON ta.class_id = sc.class_id
        WHERE sc.student_id = st.id AND ta.teacher_id = ?
      )`;
      params.push(req.user.sub, req.user.sub);
    } else if (req.user.role === 'parent') {
      accessFilter = 'AND EXISTS (SELECT 1 FROM parent_students ps WHERE ps.student_id = st.id AND ps.parent_id = ?)';
      params.push(req.user.sub);
    } else if (req.user.role === 'student') {
      accessFilter = 'AND st.user_id = ?';
      params.push(req.user.sub);
    }
    try {
      const [attempts] = await pool.query(
        `SELECT a.id AS "attemptId", a.student_id AS "studentId",
          st.full_name AS "studentName", t.title, sub.name AS subject,
          a.score AS "earnedPoints", qscore.total_points AS "totalPoints",
          ROUND(a.score::numeric / qscore.total_points * 100, 1) AS "scorePercent",
          a.submitted_at AS "submittedAt"
         FROM test_attempts a
         JOIN tests t ON t.id = a.test_id
         JOIN subjects sub ON sub.id = t.subject_id
         JOIN students st ON st.id = a.student_id
         JOIN LATERAL (
           SELECT COALESCE(SUM(q.points), 0) AS total_points
           FROM test_questions q WHERE q.test_id = a.test_id
         ) qscore ON qscore.total_points > 0
         WHERE st.school_id = ? AND a.submitted_at IS NOT NULL
           AND LOWER(sub.name) LIKE '%math%'
           ${accessFilter}
           ${req.user.role === 'teacher' ? 'AND t.teacher_id = ?' : ''}
         ORDER BY a.submitted_at DESC, a.id DESC
         LIMIT 30`,
        params,
      );
      return res.json({ attempts });
    } catch (error) {
      console.error('GET /api/ai-insights/math-attempts failed:', error);
      return res.status(503).json({ error: 'Unable to load recent mathematics attempts.' });
    }
  });

  router.get('/math-attempts/:attemptId/questions', authorize(...predictiveRoles), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const attemptId = Number(req.params.attemptId);
    if (!Number.isSafeInteger(attemptId) || attemptId < 1) return res.status(400).json({ error: 'A valid attempt is required.' });
    try {
      const [attempts] = await pool.query(
        `SELECT a.student_id AS "studentId", a.test_id AS "testId",
          a.answers_json AS "answersJson", t.teacher_id AS "teacherId"
         FROM test_attempts a JOIN tests t ON t.id = a.test_id
         JOIN students s ON s.id = a.student_id
         JOIN subjects sub ON sub.id = t.subject_id
         WHERE a.id = ? AND s.school_id = ? AND LOWER(sub.name) LIKE '%math%' LIMIT 1`,
        [attemptId, schoolId],
      );
      const attempt = attempts[0];
      if (!attempt) return res.status(404).json({ error: 'Attempt not found.' });
      if (!(await canReadStudent(req, Number(attempt.studentId)))
        || (req.user.role === 'teacher' && Number(attempt.teacherId) !== Number(req.user.sub))) {
        return res.status(403).json({ error: 'You cannot access this student attempt.' });
      }
      let answers = attempt.answersJson;
      if (typeof answers === 'string') {
        try { answers = JSON.parse(answers); } catch { return res.status(503).json({ error: 'Stored student answers are invalid.' }); }
      }
      const [questions] = await pool.query(
        `SELECT id, prompt, answer_json AS expected
         FROM test_questions WHERE test_id = ? ORDER BY question_order`,
        [attempt.testId],
      );
      const answered = questions.flatMap((question) => {
        let expected = question.expected;
        if (typeof expected === 'string') {
          try { expected = JSON.parse(expected); } catch { /* answer is plain text */ }
        }
        if (expected === null || expected === undefined || expected === '') return [];
        const actual = answers?.[String(question.id)];
        if (actual === undefined || actual === null) return [];
        return [{ id: Number(question.id), prompt: question.prompt, expected, actual }];
      });
      return res.json({ questions: answered });
    } catch (error) {
      console.error('GET /api/ai-insights/math-attempts/:attemptId/questions failed:', error);
      return res.status(503).json({ error: 'Unable to load saved mathematics answers.' });
    }
  });

  router.post('/math-attempts/:attemptId/explain', authorize(...predictiveRoles), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const attemptId = Number(req.params.attemptId);
    const questionId = Number(req.body?.questionId);
    if (!Number.isSafeInteger(attemptId) || attemptId < 1 || !Number.isSafeInteger(questionId) || questionId < 1) {
      return res.status(400).json({ error: 'A valid attempt and question are required.' });
    }
    try {
      const [attempts] = await pool.query(
        `SELECT a.id, a.student_id AS "studentId", a.test_id AS "testId",
          a.answers_json AS "answersJson", s.full_name AS "studentName",
          t.subject_id AS "subjectId", t.teacher_id AS "teacherId", sub.name AS subject
         FROM test_attempts a
         JOIN students s ON s.id = a.student_id
         JOIN tests t ON t.id = a.test_id
         JOIN subjects sub ON sub.id = t.subject_id
         WHERE a.id = ? AND s.school_id = ? AND LOWER(sub.name) LIKE '%math%'
         LIMIT 1`,
        [attemptId, schoolId],
      );
      const attempt = attempts[0];
      if (!attempt) return res.status(404).json({ error: 'Mathematics attempt not found.' });
      if (!(await canReadStudent(req, Number(attempt.studentId)))
        || (req.user.role === 'teacher' && Number(attempt.teacherId) !== Number(req.user.sub))) {
        return res.status(403).json({ error: 'You cannot access this student attempt.' });
      }
      const [questions] = await pool.query(
        `SELECT id, prompt, answer_json AS answer
         FROM test_questions WHERE test_id = ? ORDER BY question_order`,
        [attempt.testId],
      );
      const selectedQuestion = questions.find((item) => Number(item.id) === questionId);
      if (!selectedQuestion) return res.status(404).json({ error: 'Question not found in this attempt.' });
      let answerMap = attempt.answersJson;
      if (typeof answerMap === 'string') {
        try { answerMap = JSON.parse(answerMap); } catch { return res.status(503).json({ error: 'Stored student answers are invalid.' }); }
      }
      let selectedCorrectAnswer = selectedQuestion.answer;
      if (typeof selectedCorrectAnswer === 'string') {
        try { selectedCorrectAnswer = JSON.parse(selectedCorrectAnswer); } catch { /* plain-text answer */ }
      }
      if (selectedCorrectAnswer === null || selectedCorrectAnswer === undefined || selectedCorrectAnswer === '') {
        return res.status(409).json({ error: 'This question has no answer key for an explanation.' });
      }
      if (answerMap?.[String(questionId)] === undefined || answerMap?.[String(questionId)] === null) {
        return res.status(404).json({ error: 'No saved answer exists for this question.' });
      }
      const answeredQuestions = questions.flatMap((question, index) => {
        const response = answerMap?.[String(question.id)];
        if (response === undefined || response === null) return [];
        let expected = question.answer;
        if (typeof expected === 'string') {
          try { expected = JSON.parse(expected); } catch { /* plain-text answer */ }
        }
        if (expected === undefined || expected === null || expected === '') return [];
        const structuredResponse = response && typeof response === 'object' && !Array.isArray(response) ? response : null;
        const studentAnswer = structuredResponse && Object.prototype.hasOwnProperty.call(structuredResponse, 'answer')
          ? structuredResponse.answer
          : response;
        if (studentAnswer === undefined || studentAnswer === null) return [];
        const studentWork = structuredResponse?.student_work ?? structuredResponse?.working ?? structuredResponse?.steps ?? '';
        return [{
          question_ref: `question_${index + 1}`,
          question: question.prompt,
          student_answer: typeof studentAnswer === 'string' ? studentAnswer : JSON.stringify(studentAnswer),
          correct_answer: typeof expected === 'string' ? expected : JSON.stringify(expected),
          student_work: typeof studentWork === 'string' ? studentWork : JSON.stringify(studentWork),
        }];
      });
      if (answeredQuestions.length > 50) {
        return res.status(413).json({ error: 'This attempt has more than 50 answered questions; analyze a smaller attempt.' });
      }
      const selectedRef = `question_${questions.findIndex((item) => Number(item.id) === questionId) + 1}`;
      if (!answeredQuestions.some((item) => item.question_ref === selectedRef)) {
        return res.status(409).json({ error: 'This question could not be prepared for local AI analysis.' });
      }
      const result = await requestAI('/api/analytics/math-explanation', {
        questions: answeredQuestions,
      });
      const explanation = result.questions?.find((item) => item.question_ref === selectedRef);
      if (!explanation) throw new Error('Local AI model did not return an explanation for the selected question.');
      return res.json({ attemptId, questionId, studentName: attempt.studentName, ...explanation, analysisProvider: 'local' });
    } catch (error) {
      console.error('POST /api/ai-insights/math-attempts/:attemptId/explain failed:', error);
      return res.status(503).json({ error: error.message || 'Unable to explain this mathematics answer.' });
    }
  });

  return router;
}

module.exports = { createSchoolAIAnalyticsRouter, normalizeSubjectPerformance };
