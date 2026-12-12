// Plugin Harbor — Polls & Surveys (plugin #88)
// Ranked #88 in the Plugin Harbor build list: a quick shareable vote
// on a page, with results shown honestly.
//
// Standalone core service, zero dependencies, Node >= 18.
// ALL logic lives here (report §10 safety rule: own core, thin adapters).
//
// SAFETY: demo only. Results are computed ONLY from votes and survey
// responses actually recorded through this API — counts and percentages
// are never invented, rounded, or padded. Storage is in-memory only;
// everything vanishes on restart. No auth yet — anyone reaching the
// port can call the API (demo only). No billing, no price,
// nothing listed or promoted (billing-first rule).
// Plugin Harbor is kept fully separate from Zora — no Zora account,
// coin, or post is involved in this build.

const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 8163;

// ---------------------------------------------------------------- helpers
function nowIso() { return new Date().toISOString(); }
function daysAgo(n) { const d = new Date(); d.setDate(d.getDate() - n); return d.toISOString(); }
function isNonEmptyString(v) { return typeof v === 'string' && v.trim().length > 0; }
function norm(s) { return String(s).trim().toLowerCase(); }

let seq = { poll: 3, survey: 2, vote: 1, response: 1 };

// ---------------------------------------------------------------- data
// Seeded poll 1 (open): 7 recorded votes.
//   Sprayer 3, Butter dish 2, Herb scissors 1, Mini scale 1.
const polls = [
  {
    id: 'poll-1',
    question: 'Which product should we stock next?',
    options: [
      { id: 'opt-1a', text: 'Glass Olive Oil Sprayer' },
      { id: 'opt-1b', text: 'Ceramic Butter Dish' },
      { id: 'opt-1c', text: 'Herb Scissors' },
      { id: 'opt-1d', text: 'Mini Scale' },
    ],
    status: 'open', createdAt: daysAgo(5), closedAt: null,
  },
  {
    id: 'poll-2',
    question: 'Which recipe should Cook Agent film next?',
    options: [
      { id: 'opt-2a', text: 'Lomo Saltado' },
      { id: 'opt-2b', text: 'Chicken Picatta' },
      { id: 'opt-2c', text: 'Beef Stew' },
    ],
    status: 'closed', createdAt: daysAgo(9), closedAt: daysAgo(2),
  },
];

// One vote = one visitor on one poll. visitorId is supplied by the
// caller (a cookie / local id in a real deployment); the demo UI asks
// for it so a duplicate vote can be shown honestly.
const votes = [
  { id: 'vote-1', pollId: 'poll-1', visitorId: 'visitor-ana', optionId: 'opt-1a', createdAt: daysAgo(4) },
  { id: 'vote-2', pollId: 'poll-1', visitorId: 'visitor-ben', optionId: 'opt-1a', createdAt: daysAgo(4) },
  { id: 'vote-3', pollId: 'poll-1', visitorId: 'visitor-cleo', optionId: 'opt-1b', createdAt: daysAgo(3) },
  { id: 'vote-4', pollId: 'poll-1', visitorId: 'visitor-dan', optionId: 'opt-1a', createdAt: daysAgo(3) },
  { id: 'vote-5', pollId: 'poll-1', visitorId: 'visitor-ella', optionId: 'opt-1b', createdAt: daysAgo(2) },
  { id: 'vote-6', pollId: 'poll-1', visitorId: 'visitor-finn', optionId: 'opt-1c', createdAt: daysAgo(1) },
  { id: 'vote-7', pollId: 'poll-1', visitorId: 'visitor-gia', optionId: 'opt-1d', createdAt: daysAgo(1) },
  { id: 'vote-8', pollId: 'poll-2', visitorId: 'visitor-ana', optionId: 'opt-2a', createdAt: daysAgo(8) },
  { id: 'vote-9', pollId: 'poll-2', visitorId: 'visitor-ben', optionId: 'opt-2b', createdAt: daysAgo(7) },
  { id: 'vote-10', pollId: 'poll-2', visitorId: 'visitor-cleo', optionId: 'opt-2a', createdAt: daysAgo(6) },
  { id: 'vote-11', pollId: 'poll-2', visitorId: 'visitor-dan', optionId: 'opt-2c', createdAt: daysAgo(5) },
];
seq.vote = 12;

// Seeded survey: 3 recorded responses.
const surveys = [
  {
    id: 'survey-1',
    title: 'Tell us about your shop visit',
    description: 'Three quick questions — help us make the shop better.',
    status: 'open', createdAt: daysAgo(6), closedAt: null,
    questions: [
      { id: 'sq-1a', text: 'How was your visit overall?', type: 'choice', required: true,
        options: ['Great', 'Good', 'Okay', 'Poor'] },
      { id: 'sq-1b', text: 'How likely are you to come back? (1–5)', type: 'rating', required: true, options: null },
      { id: 'sq-1c', text: 'Anything else you want to tell us?', type: 'text', required: false, options: null },
    ],
  },
];

const responses = [
  { id: 'resp-1', surveyId: 'survey-1', visitorId: 'visitor-ana',
    answers: [
      { questionId: 'sq-1a', value: 'Great' },
      { questionId: 'sq-1b', value: 5 },
      { questionId: 'sq-1c', value: 'Love the sprayer demo.' },
    ], createdAt: daysAgo(4) },
  { id: 'resp-2', surveyId: 'survey-1', visitorId: 'visitor-ben',
    answers: [
      { questionId: 'sq-1a', value: 'Good' },
      { questionId: 'sq-1b', value: 4 },
      { questionId: 'sq-1c', value: '' },
    ], createdAt: daysAgo(3) },
  { id: 'resp-3', surveyId: 'survey-1', visitorId: 'visitor-cleo',
    answers: [
      { questionId: 'sq-1a', value: 'Great' },
      { questionId: 'sq-1b', value: 5 },
      { questionId: 'sq-1c', value: 'More recipes, please.' },
    ], createdAt: daysAgo(1) },
];
seq.response = 4;

// ---------------------------------------------------------------- helpers
function findPoll(id) { return polls.find(p => p.id === id); }
function findSurvey(id) { return surveys.find(s => s.id === id); }

// Results are computed ONLY from recorded votes — never invented.
// Percentages are count / total * 100, rounded to 1 decimal place.
function pollResults(poll) {
  const pollVotes = votes.filter(v => v.pollId === poll.id);
  const total = pollVotes.length;
  const options = poll.options.map(o => {
    const count = pollVotes.filter(v => v.optionId === o.id).length;
    return { id: o.id, text: o.text, count,
      percentage: total ? +(count / total * 100).toFixed(1) : 0 };
  });
  return { pollId: poll.id, question: poll.question, status: poll.status,
    totalVotes: total, options, computedFromRecordedVotesOnly: true };
}

function surveyResults(survey) {
  const surveyResponses = responses.filter(r => r.surveyId === survey.id);
  const total = surveyResponses.length;
  const questions = survey.questions.map(q => {
    const given = surveyResponses
      .map(r => r.answers.find(a => a.questionId === q.id))
      .filter(a => a && a.value !== '' && a.value !== null && a.value !== undefined);
    if (q.type === 'choice') {
      const options = (q.options || []).map(text => {
        const count = given.filter(a => a.value === text).length;
        return { text, count, percentage: total ? +(count / total * 100).toFixed(1) : 0 };
      });
      return { id: q.id, text: q.text, type: q.type, required: q.required,
        totalResponses: total, answered: given.length, options };
    }
    if (q.type === 'rating') {
      const nums = given.map(a => Number(a.value)).filter(n => Number.isFinite(n));
      const sum = nums.reduce((a, b) => a + b, 0);
      const counts = {};
      for (let n = 1; n <= 5; n++) counts[n] = nums.filter(x => x === n).length;
      return { id: q.id, text: q.text, type: q.type, required: q.required,
        totalResponses: total, answered: given.length,
        average: nums.length ? +(sum / nums.length).toFixed(2) : null, counts };
    }
    // text: return the recorded answers verbatim, no summarising.
    return { id: q.id, text: q.text, type: q.type, required: q.required,
      totalResponses: total, answered: given.length,
      answers: given.map(a => a.value) };
  });
  return { surveyId: survey.id, title: survey.title, status: survey.status,
    totalResponses: total, questions, computedFromRecordedResponsesOnly: true };
}

function validateOptions(raw) {
  if (!Array.isArray(raw) || raw.length < 2 || raw.length > 6)
    return { error: 'options_must_be_2_to_6' };
  const texts = [];
  for (const o of raw) {
    if (!isNonEmptyString(o)) return { error: 'option_text_required' };
    if (texts.some(t => norm(t) === norm(o))) return { error: 'duplicate_option_text' };
    texts.push(o.trim());
  }
  return { texts };
}

// ---------------------------------------------------------------- routing
function json(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(obj));
}
function readBody(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', c => { data += c; if (data.length > 1e6) req.destroy(); });
    req.on('end', () => {
      try { resolve(data ? JSON.parse(data) : {}); } catch { resolve({ __badJson: true }); }
    });
  });
}
const PUBLIC_DIR = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
function serveStatic(req, res) {
  let p = req.url.split('?')[0];
  if (p === '/') p = '/index.html';
  const file = path.join(PUBLIC_DIR, p);
  if (!file.startsWith(PUBLIC_DIR)) return json(res, 403, { error: 'forbidden' });
  fs.readFile(file, (err, data) => {
    if (err) return json(res, 404, { error: 'not_found' });
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
}

async function handleApi(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const parts = url.pathname.split('/').filter(Boolean);
  const body = (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH') ? await readBody(req) : {};
  if (body && body.__badJson) return json(res, 400, { error: 'invalid_json' });

  if (req.method === 'GET' && parts.join('/') === 'api/health')
    return json(res, 200, { ok: true, plugin: 'plugin-harbor-polls-surveys', version: '0.1.0-demo' });

  if (req.method === 'GET' && parts.join('/') === 'api/config')
    return json(res, 200, {
      pollOptionsMin: 2, pollOptionsMax: 6, oneVotePerVisitor: true,
      resultsRule: 'counts and percentages are computed only from recorded votes and responses — never invented',
      surveyQuestionTypes: ['choice', 'rating', 'text'],
    });

  // ---- polls
  if (parts[0] === 'api' && parts[1] === 'polls') {
    if (req.method === 'GET' && parts.length === 2) return json(res, 200, polls);
    if (req.method === 'POST' && parts.length === 2) {
      if (!isNonEmptyString(body.question)) return json(res, 400, { error: 'question_required' });
      const v = validateOptions(body.options);
      if (v.error) return json(res, 400, { error: v.error });
      const poll = { id: 'poll-' + (seq.poll++), question: body.question.trim(),
        options: v.texts.map((t, i) => ({ id: 'opt-' + Date.now() + '-' + i, text: t })),
        status: 'open', createdAt: nowIso(), closedAt: null };
      // Option ids must be stable and unique per poll; use the poll id.
      poll.options = v.texts.map((t, i) => ({ id: poll.id + '-opt-' + (i + 1), text: t }));
      polls.push(poll);
      return json(res, 201, poll);
    }
    // NOTE: /results, /vote, /close must be matched BEFORE the generic
    // /:id route, or 'results' would be read as a poll id.
    if (req.method === 'GET' && parts.length === 4 && parts[3] === 'results') {
      const p = findPoll(parts[2]);
      return p ? json(res, 200, pollResults(p)) : json(res, 404, { error: 'poll_not_found' });
    }
    if (req.method === 'POST' && parts.length === 4 && parts[3] === 'vote') {
      const p = findPoll(parts[2]);
      if (!p) return json(res, 404, { error: 'poll_not_found' });
      if (p.status === 'closed') return json(res, 409, { error: 'poll_closed', message: 'This poll is closed — results are frozen and no more votes are accepted.' });
      if (!isNonEmptyString(body.visitorId)) return json(res, 400, { error: 'visitor_id_required' });
      if (!isNonEmptyString(body.optionId)) return json(res, 400, { error: 'option_id_required' });
      if (!p.options.some(o => o.id === body.optionId)) return json(res, 400, { error: 'unknown_option' });
      if (votes.some(v => v.pollId === p.id && v.visitorId === body.visitorId))
        return json(res, 409, { error: 'duplicate_vote', message: 'This visitor has already voted on this poll — one vote per visitor.' });
      const vote = { id: 'vote-' + (seq.vote++), pollId: p.id,
        visitorId: body.visitorId.trim(), optionId: body.optionId, createdAt: nowIso() };
      votes.push(vote);
      return json(res, 201, { vote, results: pollResults(p) });
    }
    if (req.method === 'POST' && parts.length === 4 && parts[3] === 'close') {
      const p = findPoll(parts[2]);
      if (!p) return json(res, 404, { error: 'poll_not_found' });
      if (p.status === 'closed') return json(res, 409, { error: 'poll_already_closed' });
      p.status = 'closed'; p.closedAt = nowIso();
      return json(res, 200, { poll: p, results: pollResults(p) });
    }
    if (req.method === 'POST' && parts.length === 4 && parts[3] === 'reopen') {
      const p = findPoll(parts[2]);
      if (!p) return json(res, 404, { error: 'poll_not_found' });
      if (p.status === 'open') return json(res, 409, { error: 'poll_already_open' });
      p.status = 'open'; p.closedAt = null;
      return json(res, 200, p);
    }
    if (req.method === 'GET' && parts.length === 3) {
      const p = findPoll(parts[2]);
      return p ? json(res, 200, p) : json(res, 404, { error: 'poll_not_found' });
    }
  }

  // ---- surveys
  if (parts[0] === 'api' && parts[1] === 'surveys') {
    if (req.method === 'GET' && parts.length === 2) return json(res, 200, surveys);
    if (req.method === 'POST' && parts.length === 2) {
      if (!isNonEmptyString(body.title)) return json(res, 400, { error: 'title_required' });
      if (!Array.isArray(body.questions) || body.questions.length < 1 || body.questions.length > 10)
        return json(res, 400, { error: 'questions_must_be_1_to_10' });
      const questions = [];
      for (let i = 0; i < body.questions.length; i++) {
        const q = body.questions[i];
        if (!q || !isNonEmptyString(q.text)) return json(res, 400, { error: 'question_text_required', questionIndex: i });
        if (!['choice', 'rating', 'text'].includes(q.type))
          return json(res, 400, { error: 'unknown_question_type', questionIndex: i, valid: ['choice', 'rating', 'text'] });
        if (q.type === 'choice') {
          const v = validateOptions(q.options);
          if (v.error) return json(res, 400, { error: v.error, questionIndex: i });
          questions.push({ id: 'sq-new-' + (i + 1), text: q.text.trim(), type: 'choice',
            required: !!q.required, options: v.texts });
        } else {
          questions.push({ id: 'sq-new-' + (i + 1), text: q.text.trim(), type: q.type,
            required: !!q.required, options: null });
        }
      }
      const survey = { id: 'survey-' + (seq.survey++), title: body.title.trim(),
        description: isNonEmptyString(body.description) ? body.description.trim() : '',
        status: 'open', createdAt: nowIso(), closedAt: null, questions };
      // Stable question ids per survey.
      survey.questions = survey.questions.map((q, i) => Object.assign({}, q, { id: survey.id + '-q' + (i + 1) }));
      surveys.push(survey);
      return json(res, 201, survey);
    }
    // Specific sub-routes before the generic /:id route.
    if (req.method === 'GET' && parts.length === 4 && parts[3] === 'results') {
      const s = findSurvey(parts[2]);
      return s ? json(res, 200, surveyResults(s)) : json(res, 404, { error: 'survey_not_found' });
    }
    if (req.method === 'POST' && parts.length === 4 && parts[3] === 'respond') {
      const s = findSurvey(parts[2]);
      if (!s) return json(res, 404, { error: 'survey_not_found' });
      if (s.status === 'closed') return json(res, 409, { error: 'survey_closed', message: 'This survey is closed — no more responses are accepted.' });
      if (!isNonEmptyString(body.visitorId)) return json(res, 400, { error: 'visitor_id_required' });
      if (!Array.isArray(body.answers)) return json(res, 400, { error: 'answers_required' });
      if (responses.some(r => r.surveyId === s.id && r.visitorId === body.visitorId))
        return json(res, 409, { error: 'duplicate_response', message: 'This visitor has already answered this survey — one response per visitor.' });
      const seen = new Set();
      for (const a of body.answers) {
        if (!a || !isNonEmptyString(a.questionId)) return json(res, 400, { error: 'answer_question_id_required' });
        if (seen.has(a.questionId)) return json(res, 400, { error: 'duplicate_answer_for_question', questionId: a.questionId });
        seen.add(a.questionId);
        const q = s.questions.find(x => x.id === a.questionId);
        if (!q) return json(res, 400, { error: 'unknown_question', questionId: a.questionId });
        if (q.type === 'choice' && !q.options.includes(a.value))
          return json(res, 400, { error: 'invalid_choice_value', questionId: q.id, valid: q.options });
        if (q.type === 'rating' && (!Number.isInteger(a.value) || a.value < 1 || a.value > 5))
          return json(res, 400, { error: 'rating_must_be_1_to_5', questionId: q.id });
        if (q.type === 'text' && typeof a.value !== 'string')
          return json(res, 400, { error: 'text_answer_must_be_string', questionId: q.id });
      }
      for (const q of s.questions) {
        if (!q.required) continue;
        const a = body.answers.find(x => x.questionId === q.id);
        if (!a || a.value === '' || a.value === null || a.value === undefined)
          return json(res, 400, { error: 'required_question_missing', questionId: q.id });
      }
      const resp = { id: 'resp-' + (seq.response++), surveyId: s.id,
        visitorId: body.visitorId.trim(),
        answers: body.answers.map(a => ({ questionId: a.questionId, value: a.value })),
        createdAt: nowIso() };
      responses.push(resp);
      return json(res, 201, { response: resp, results: surveyResults(s) });
    }
    if (req.method === 'POST' && parts.length === 4 && parts[3] === 'close') {
      const s = findSurvey(parts[2]);
      if (!s) return json(res, 404, { error: 'survey_not_found' });
      if (s.status === 'closed') return json(res, 409, { error: 'survey_already_closed' });
      s.status = 'closed'; s.closedAt = nowIso();
      return json(res, 200, { survey: s, results: surveyResults(s) });
    }
    if (req.method === 'POST' && parts.length === 4 && parts[3] === 'reopen') {
      const s = findSurvey(parts[2]);
      if (!s) return json(res, 404, { error: 'survey_not_found' });
      if (s.status === 'open') return json(res, 409, { error: 'survey_already_open' });
      s.status = 'open'; s.closedAt = null;
      return json(res, 200, s);
    }
    if (req.method === 'GET' && parts.length === 3) {
      const s = findSurvey(parts[2]);
      return s ? json(res, 200, s) : json(res, 404, { error: 'survey_not_found' });
    }
  }

  // ---- public results (aggregate only — no visitor ids are ever exposed)
  if (req.method === 'GET' && parts[0] === 'api' && parts[1] === 'public' && parts.length === 5 && parts[4] === 'results') {
    if (parts[2] === 'polls') {
      const p = findPoll(parts[3]);
      return p ? json(res, 200, pollResults(p)) : json(res, 404, { error: 'poll_not_found' });
    }
    if (parts[2] === 'surveys') {
      const s = findSurvey(parts[3]);
      if (!s) return json(res, 404, { error: 'survey_not_found' });
      const r = surveyResults(s);
      // Public survey results omit free-text answers (they may name people).
      r.questions = r.questions.map(q => q.type === 'text'
        ? Object.assign({}, q, { answers: undefined, answerCount: q.answered }) : q);
      return json(res, 200, r);
    }
  }

  // ---- dashboard
  if (req.method === 'GET' && parts.join('/') === 'api/dashboard') {
    return json(res, 200, {
      polls: { total: polls.length, open: polls.filter(p => p.status === 'open').length,
        closed: polls.filter(p => p.status === 'closed').length },
      surveys: { total: surveys.length, open: surveys.filter(s => s.status === 'open').length,
        closed: surveys.filter(s => s.status === 'closed').length },
      votes: { total: votes.length },
      responses: { total: responses.length },
      latestPollResults: polls.map(p => pollResults(p)),
      latestSurveyResults: surveys.map(s => ({ surveyId: s.id, title: s.title, totalResponses: responses.filter(r => r.surveyId === s.id).length })),
      resultsRule: 'every count and percentage is computed from recorded votes and responses only',
    });
  }

  return json(res, 404, { error: 'not_found' });
}

const server = http.createServer((req, res) => {
  if (req.url.startsWith('/api/')) return handleApi(req, res).catch(e => {
    console.error(e);
    json(res, 500, { error: 'internal_error' });
  });
  serveStatic(req, res);
});

server.listen(PORT, () => {
  console.log('plugin-harbor-polls-surveys listening on http://localhost:' + PORT);
  console.log('Results are computed only from recorded votes and responses — never invented.');
});
