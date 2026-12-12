const $ = (s) => document.querySelector(s);
const $$ = (s) => Array.from(document.querySelectorAll(s));
async function api(path, method, body) {
  const res = await fetch(path, { method: method || 'GET', headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return res.json();
}
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
function fmtTime(iso) { return iso ? new Date(iso).toLocaleString() : '—'; }
function bar(pct) { return '<div style="background:#e8e2d4;border-radius:6px;height:12px"><div style="background:#17324f;height:12px;border-radius:6px;width:' + pct + '%"></div></div>'; }

$$('.tabs button').forEach((btn) => {
  btn.addEventListener('click', () => {
    $$('.tabs button').forEach((b) => b.classList.remove('active'));
    $$('.tab').forEach((t) => t.classList.remove('active'));
    btn.classList.add('active');
    $('#tab-' + btn.dataset.tab).classList.add('active');
    if (btn.dataset.tab === 'dashboard') loadDashboard();
    if (btn.dataset.tab === 'polls') loadPolls();
    if (btn.dataset.tab === 'surveys') loadSurveys();
    if (btn.dataset.tab === 'public') loadPublic();
  });
});

async function loadDashboard() {
  const d = await api('/api/dashboard');
  $('#dashboard').innerHTML = `
    <div class="stats">
      <div class="stat"><strong>${d.polls.total}</strong><span>polls (${d.polls.open} open)</span></div>
      <div class="stat"><strong>${d.surveys.total}</strong><span>surveys (${d.surveys.open} open)</span></div>
      <div class="stat"><strong>${d.votes.total}</strong><span>votes recorded</span></div>
      <div class="stat"><strong>${d.responses.total}</strong><span>survey responses</span></div>
    </div>
    ${d.latestPollResults.map((r) => `<div class="card"><h3>${esc(r.question)}</h3><p>${r.totalVotes} votes · ${esc(r.status)}</p>${r.options.map((o) => `<p>${esc(o.text)} — ${o.count} (${o.percentage}%)</p>${bar(o.percentage)}`).join('')}</div>`).join('')}
    <p>${esc(d.resultsRule)}</p>`;
}
$('#btn-refresh-dash').addEventListener('click', loadDashboard);

async function loadPolls() {
  const list = await api('/api/polls');
  $('#polls').innerHTML = await Promise.all(list.map(async (p) => {
    const r = await api('/api/polls/' + p.id + '/results');
    return `<div class="card"><h3>${esc(p.question)} <span class="pill">${esc(p.status)}</span></h3>
      <p>${r.totalVotes} votes</p>
      ${r.options.map((o) => `<p>${esc(o.text)} — ${o.count} (${o.percentage}%)</p>${bar(o.percentage)}`).join('')}
      ${p.status === 'open' ? `<button data-close-poll="${p.id}">Close poll (freeze results)</button>` : `<button data-reopen-poll="${p.id}">Reopen poll</button>`}
    </div>`;
  })).then((x) => x.join(''));
  $('#vote-poll').innerHTML = list.filter((p) => p.status === 'open').map((p) => `<option value="${p.id}">${esc(p.question)}</option>`).join('');
  await refreshVoteOptions();
  $$('[data-close-poll]').forEach((b) => b.addEventListener('click', async () => { await api('/api/polls/' + b.dataset.closePoll + '/close', 'POST', {}); loadPolls(); loadDashboard(); }));
  $$('[data-reopen-poll]').forEach((b) => b.addEventListener('click', async () => { await api('/api/polls/' + b.dataset.reopenPoll + '/reopen', 'POST', {}); loadPolls(); loadDashboard(); }));
}
async function refreshVoteOptions() {
  const pid = $('#vote-poll').value;
  if (!pid) { $('#vote-option').innerHTML = ''; return; }
  const p = await api('/api/polls/' + pid);
  $('#vote-option').innerHTML = p.options.map((o) => `<option value="${o.id}">${esc(o.text)}</option>`).join('');
}
$('#vote-poll').addEventListener('change', refreshVoteOptions);
$('#form-poll').addEventListener('submit', async (e) => {
  e.preventDefault();
  const r = await api('/api/polls', 'POST', { question: $('#poll-question').value, options: $('#poll-options').value.split('\n').map((t) => t.trim()).filter(Boolean) });
  if (r.error) alert('Error: ' + r.error); else { e.target.reset(); loadPolls(); }
});
$('#form-vote').addEventListener('submit', async (e) => {
  e.preventDefault();
  const r = await api('/api/polls/' + $('#vote-poll').value + '/vote', 'POST', { visitorId: $('#vote-visitor').value, optionId: $('#vote-option').value });
  $('#vote-result').innerHTML = '<pre>' + esc(JSON.stringify(r, null, 2)) + '</pre>';
  loadPolls();
});

async function loadSurveys() {
  const list = await api('/api/surveys');
  $('#surveys').innerHTML = await Promise.all(list.map(async (s) => {
    const r = await api('/api/surveys/' + s.id + '/results');
    return `<div class="card"><h3>${esc(s.title)} <span class="pill">${esc(s.status)}</span></h3>
      <p>${esc(s.description || '')} · ${r.totalResponses} responses</p>
      ${r.questions.map((q) => {
        if (q.type === 'choice') return `<p><strong>${esc(q.text)}</strong><br>${q.options.map((o) => esc(o.text) + ': ' + o.count + ' (' + o.percentage + '%)').join(' · ')}</p>`;
        if (q.type === 'rating') return `<p><strong>${esc(q.text)}</strong><br>Average: ${q.average == null ? '—' : q.average} · answered ${q.answered}</p>`;
        return `<p><strong>${esc(q.text)}</strong><br>${q.answers.map((a) => esc(a)).join(' · ') || '—'}</p>`;
      }).join('')}
      ${s.status === 'open' ? `<button data-close-survey="${s.id}">Close survey</button>` : `<button data-reopen-survey="${s.id}">Reopen survey</button>`}
    </div>`;
  })).then((x) => x.join(''));
  $$('[data-close-survey]').forEach((b) => b.addEventListener('click', async () => { await api('/api/surveys/' + b.dataset.closeSurvey + '/close', 'POST', {}); loadSurveys(); }));
  $$('[data-reopen-survey]').forEach((b) => b.addEventListener('click', async () => { await api('/api/surveys/' + b.dataset.reopenSurvey + '/reopen', 'POST', {}); loadSurveys(); }));
}
$('#form-survey').addEventListener('submit', async (e) => {
  e.preventDefault();
  const qs = [{ text: $('#survey-q1').value, type: 'choice', required: true, options: $('#survey-q1-opts').value.split(',').map((t) => t.trim()).filter(Boolean) }];
  if ($('#survey-q2').value.trim()) qs.push({ text: $('#survey-q2').value, type: 'text', required: false });
  const r = await api('/api/surveys', 'POST', { title: $('#survey-title').value, questions: qs });
  if (r.error) alert('Error: ' + r.error); else { e.target.reset(); loadSurveys(); }
});

async function loadPublic() {
  const polls = await api('/api/polls');
  const out = [];
  for (const p of polls) {
    const r = await api('/api/public/polls/' + p.id + '/results');
    out.push(`<div class="card"><h3>${esc(r.question)} (public)</h3><p>${r.totalVotes} votes</p>${r.options.map((o) => `<p>${esc(o.text)} — ${o.count} (${o.percentage}%)</p>${bar(o.percentage)}`).join('')}</div>`);
  }
  $('#public-results').innerHTML = out.join('');
}
$('#btn-refresh-public').addEventListener('click', loadPublic);

(function init() { loadDashboard(); loadPolls(); loadSurveys(); loadPublic(); })();
