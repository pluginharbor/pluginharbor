// Plugin Harbor — Link-in-Bio (#28) dashboard.
// Zero dependencies. Talks to the core API in server.js.
const $ = (s) => document.querySelector(s);
let tools = null;
let currentSlug = null;
let currentProfile = null;

async function api(path, method, body) {
  const r = await fetch(path, {
    method: method || 'GET',
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status));
  return j;
}

async function loadTools() {
  tools = await api('/api/tools');
  const themeSel = $('#theme-select');
  const settings = await api('/api/settings');
  themeSel.innerHTML = Object.entries(settings.themes)
    .map(([k, t]) => `<option value="${k}">${t.name}</option>`).join('');
  updateTargetSelect();
}

function updateTargetSelect() {
  const type = $('#link-type').value;
  const targetLabel = $('#target-label');
  const urlLabel = $('#url-label');
  const sel = $('#target-select');
  if (type === 'booking' || type === 'membership' || type === 'product') {
    targetLabel.hidden = false;
    urlLabel.hidden = true;
    sel.innerHTML = tools.tools[type].targets
      .map((t) => `<option value="${t.id}">${t.name} </option>`).join('');
  } else {
    targetLabel.hidden = true;
    urlLabel.hidden = false;
  }
}

async function loadProfiles() {
  const list = await api('/api/profiles');
  $('#profile-list').innerHTML = list.length ? list.map((p) => `
    <div class="profile-row">
      <strong>${esc(p.name)}</strong> <code>/${p.slug}</code> — ${p.links.length} link(s)
      <button data-edit="${p.slug}">Edit</button>
      <a href="/p/${p.slug}" target="_blank" rel="noopener">Public page ↗</a>
      <button data-del="${p.slug}" class="danger">Delete</button>
    </div>`).join('') : '<p class="muted">No profiles yet — create one above.</p>';
  document.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => selectProfile(b.dataset.edit)));
  document.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm('Delete profile /' + b.dataset.del + '?')) return;
    await api('/api/profiles/' + b.dataset.del, 'DELETE');
    if (currentSlug === b.dataset.del) { currentSlug = null; $('#editor').hidden = true; }
    loadProfiles();
  }));
}

async function selectProfile(slug) {
  currentSlug = slug;
  currentProfile = await api('/api/profiles/' + slug);
  $('#editor').hidden = false;
  $('#editor-name').textContent = currentProfile.name + ' (/' + slug + ')';
  $('#public-link').href = '/p/' + slug;
  renderLinks();
  renderAnalytics();
  renderWaitlist();
  renderBookings();
}

function renderLinks() {
  const links = currentProfile.links;
  $('#link-list').innerHTML = links.length ? links.map((l, i) => `
    <div class="link-row">
      <span class="order">${i + 1}</span>
      <span class="icon">${esc(l.icon || '🔗')}</span>
      <span class="link-main"><strong>${esc(l.title)}</strong>
        <span class="muted">${l.type}${l.targetId ? ' → ' + esc(l.targetId) : ''}${l.url ? ' — ' + esc(l.url) : ''}</span>
        <span class="muted">clicks: ${l.clicks || 0}${l.showFrom || l.showUntil ? ` · ${l.showFrom || '…'} → ${l.showUntil || '…'}` : ''}</span></span>
      <button data-up="${l.id}" ${i === 0 ? 'disabled' : ''}>↑</button>
      <button data-down="${l.id}" ${i === links.length - 1 ? 'disabled' : ''}>↓</button>
      <button data-toggle="${l.id}">${l.active ? 'Deactivate' : 'Activate'}</button>
      <button data-dellink="${l.id}" class="danger">Delete</button>
    </div>`).join('') : '<p class="muted">No links yet.</p>';
  document.querySelectorAll('[data-up]').forEach((b) => b.addEventListener('click', () => moveLink(b.dataset.up, -1)));
  document.querySelectorAll('[data-down]').forEach((b) => b.addEventListener('click', () => moveLink(b.dataset.down, 1)));
  document.querySelectorAll('[data-toggle]').forEach((b) => b.addEventListener('click', async () => {
    const link = currentProfile.links.find((l) => String(l.id) === b.dataset.toggle);
    currentProfile = await api('/api/profiles/' + currentSlug + '/links/' + link.id, 'PUT', { active: !link.active });
    renderLinks();
  }));
  document.querySelectorAll('[data-dellink]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm('Delete this link?')) return;
    await api('/api/profiles/' + currentSlug + '/links/' + b.dataset.dellink, 'DELETE');
    currentProfile = await api('/api/profiles/' + currentSlug);
    renderLinks();
  }));
}

async function moveLink(id, dir) {
  const ids = currentProfile.links.map((l) => l.id);
  const i = ids.indexOf(Number(id));
  const j = i + dir;
  if (j < 0 || j >= ids.length) return;
  [ids[i], ids[j]] = [ids[j], ids[i]];
  const updated = await api('/api/profiles/' + currentSlug + '/links/order', 'PUT', { ids });
  currentProfile.links = updated;
  renderLinks();
}

async function renderAnalytics() {
  const a = await api('/api/profiles/' + currentSlug + '/analytics');
  $('#analytics').innerHTML = `
    <p><strong>Total clicks:</strong> ${a.totalClicks}</p>
    <p><strong>Top link:</strong> ${a.topLink ? esc(a.topLink.title) + ' (' + a.topLink.clicks + ' clicks)' : '—'}</p>
    <h4>Clicks by day</h4>
    <ul>${Object.entries(a.clicksByDay).map(([d, c]) => `<li>${d}: ${c}</li>`).join('') || '<li>No clicks yet.</li>'}</ul>
    <h4>Per link</h4>
    <ul>${a.links.map((l) => `<li>${esc(l.title)} (${l.type}) — ${l.clicks} clicks ${l.active ? '' : '(inactive)'}</li>`).join('')}</ul>`;
}

async function renderWaitlist() {
  const rows = [];
  for (const l of currentProfile.links.filter((x) => x.type === 'waitlist')) {
    const entries = await api('/api/profiles/' + currentSlug + '/links/' + l.id + '/waitlist');
    rows.push(`<h4>${esc(l.title)}</h4>` + (entries.length
      ? '<ul>' + entries.map((e) => `<li>${esc(e.name)} &lt;${esc(e.email)}&gt; — ${e.at.slice(0, 10)}</li>`).join('') + '</ul>'
      : '<p class="muted">No signups yet.</p>'));
  }
  $('#waitlist').innerHTML = rows.length ? rows.join('') : '<p class="muted">No waitlist links on this profile.</p>';
}

async function renderBookings() {
  const rows = [];
  for (const l of currentProfile.links.filter((x) => x.type === 'booking')) {
    const bookings = await api('/api/profiles/' + currentSlug + '/links/' + l.id + '/bookings');
    rows.push(`<h4>${esc(l.title)}</h4>` + (bookings.length
      ? '<ul>' + bookings.map((b) => `<li>${esc(b.slotLabel)} — ${esc(b.name)} &lt;${esc(b.email)}&gt; (test only)</li>`).join('') + '</ul>'
      : '<p class="muted">No test bookings yet.</p>'));
  }
  $('#bookings').innerHTML = rows.length ? rows.join('') : '<p class="muted">No booking links on this profile.</p>';
}

function esc(s) {
  return String(s ?? '').replace(/[&<>\"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('.tabs button').forEach((x) => x.classList.remove('active'));
  b.classList.add('active');
  document.querySelectorAll('.tab').forEach((t) => { t.hidden = true; });
  $('#tab-' + b.dataset.tab).hidden = false;
  if (b.dataset.tab === 'analytics') renderAnalytics();
  if (b.dataset.tab === 'waitlist') renderWaitlist();
  if (b.dataset.tab === 'bookings') renderBookings();
}));

$('#link-type').addEventListener('change', updateTargetSelect);

$('#profile-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  try {
    const p = await api('/api/profiles', 'POST', Object.fromEntries(fd));
    $('#profile-msg').textContent = 'Created /' + p.slug + '.';
    e.target.reset();
    loadProfiles();
    selectProfile(p.slug);
  } catch (err) { $('#profile-msg').textContent = 'Error: ' + err.message; }
});

$('#link-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const body = Object.fromEntries(fd);
  if (!body.url) delete body.url;
  if (!body.targetId) delete body.targetId;
  if (!body.showFrom) delete body.showFrom;
  if (!body.showUntil) delete body.showUntil;
  try {
    await api('/api/profiles/' + currentSlug + '/links', 'POST', body);
    $('#link-msg').textContent = 'Link added.';
    e.target.reset();
    updateTargetSelect();
    currentProfile = await api('/api/profiles/' + currentSlug);
    renderLinks();
  } catch (err) { $('#link-msg').textContent = 'Error: ' + err.message; }
});

loadTools().then(loadProfiles);
