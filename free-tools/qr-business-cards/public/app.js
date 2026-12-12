const api = (p, opts) => fetch(p, opts).then(async (r) => {
  const t = await r.text();
  let j = null; try { j = JSON.parse(t); } catch (e) { /* non-JSON body */ }
  if (!r.ok) throw new Error((j && j.error) || ('HTTP ' + r.status));
  return j !== null ? j : t;
});

let editingCode = null;

document.querySelectorAll('nav button').forEach((b) => {
  b.onclick = () => {
    document.querySelectorAll('nav button').forEach((x) => x.classList.remove('active'));
    b.classList.add('active');
    document.querySelectorAll('main > section').forEach((s) => (s.hidden = true));
    document.getElementById('tab-' + b.dataset.tab).hidden = false;
    if (b.dataset.tab === 'analytics') loadAnalytics();
    if (b.dataset.tab === 'settings') loadSettings();
  };
});

function cardHtml(c) {
  return `<article class="card" style="--brand:${c.color}">
    <div class="qr"><img src="/api/cards/${c.code}/qr.svg" alt="QR code for ${c.name}" width="180" height="180"></div>
    <div class="info">
      <h3>${c.name}</h3>
      <p>${[c.title, c.company].filter(Boolean).join(' · ') || '&nbsp;'}</p>
      <p class="code">Code <strong>${c.code}</strong> · <span>${c.scans} scan${c.scans === 1 ? '' : 's'}</span>${c.lastScannedAt ? ' · last ' + new Date(c.lastScannedAt).toLocaleString() : ''}</p>
      <p class="link"><a href="${c.shareUrl}" target="_blank">${c.shareUrl}</a></p>
      <div class="row">
        <button onclick="copyLink('${c.shareUrl}')">Copy link</button>
        <a class="btn" href="/api/cards/${c.code}/qr.png" download="${c.code}-qr.png">Download QR (PNG)</a>
        <a class="btn" href="/c/${c.code}" target="_blank">Open card</a>
        <button onclick="editCard('${c.code}')">Edit</button>
        <button class="danger" onclick="deleteCard('${c.code}')">Delete</button>
      </div>
      ${editingCode === c.code ? editFormHtml(c) : ''}
    </div>
  </article>`;
}

function editFormHtml(c) {
  return `<form class="edit-form" onsubmit="saveEdit(event,'${c.code}')">
    <input name="name" value="${c.name}" required>
    <input name="title" value="${c.title || ''}" placeholder="Title">
    <input name="company" value="${c.company || ''}" placeholder="Company">
    <input name="tagline" value="${c.tagline || ''}" placeholder="Something warm to say">
    <input name="phone" value="${c.phone || ''}" placeholder="Phone">
    <input name="email" value="${c.email || ''}" placeholder="Email">
    <input name="website" value="${c.website || ''}" placeholder="Website">
    <input name="instagram" value="${c.socials.instagram || ''}" placeholder="Instagram">
    <input name="linkedin" value="${c.socials.linkedin || ''}" placeholder="LinkedIn">
    <input name="x" value="${c.socials.x || ''}" placeholder="X">
    <input name="color" type="color" value="${c.color}">
    <button type="submit">Save — QR stays the same</button>
    <button type="button" onclick="cancelEdit()">Cancel</button>
  </form>`;
}

async function loadCards() {
  const cards = await api('/api/cards');
  document.getElementById('card-list').innerHTML = cards.length
    ? cards.map(cardHtml).join('')
    : '<p class="muted">No cards yet — make your first one above.</p>';
}

async function loadAnalytics() {
  const a = await api('/api/analytics');
  document.getElementById('stats').innerHTML =
    `<div class="stat"><strong>${a.totalCards}</strong><span>cards</span></div>` +
    `<div class="stat"><strong>${a.totalScans}</strong><span>total scans</span></div>` +
    `<div class="stat"><strong>${a.scansToday}</strong><span>scans today</span></div>`;
  document.getElementById('top-cards').innerHTML = a.topCards.length
    ? '<ol>' + a.topCards.map((c) => `<li>${c.name} — <strong>${c.scans}</strong> scans</li>`).join('') + '</ol>'
    : '<p class="muted">No scans yet.</p>';
  document.getElementById('recent-scans').innerHTML = a.recentScans.length
    ? '<ul>' + a.recentScans.map((s) => `<li>${s.name} (${s.code}) — ${new Date(s.at).toLocaleString()} via ${s.via}</li>`).join('') + '</ul>'
    : '<p class="muted">No scans yet.</p>';
}

async function loadSettings() {
  const s = await api('/api/settings');
  const f = document.getElementById('settings-form');
  f.siteName.value = s.siteName;
  f.baseUrl.value = s.baseUrl;
  f.defaultColor.value = s.defaultColor;
}

async function copyLink(url) {
  await navigator.clipboard.writeText(url);
  alert('Link copied: ' + url);
}

async function editCard(code) {
  editingCode = code;
  await loadCards();
}

async function cancelEdit() {
  editingCode = null;
  await loadCards();
}

async function saveEdit(ev, code) {
  ev.preventDefault();
  const f = ev.target;
  const body = {
    name: f.name.value, title: f.title.value, company: f.company.value,
    tagline: f.tagline.value, phone: f.phone.value, email: f.email.value,
    website: f.website.value, color: f.color.value,
    socials: { instagram: f.instagram.value, linkedin: f.linkedin.value, x: f.x.value },
  };
  await api('/api/cards/' + code, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  editingCode = null;
  await loadCards();
}

async function deleteCard(code) {
  if (!confirm('Delete this card? Its QR code will stop working.')) return;
  await api('/api/cards/' + code, { method: 'DELETE' });
  await loadCards();
}

document.getElementById('card-form').onsubmit = async (ev) => {
  ev.preventDefault();
  const f = ev.target;
  const msg = document.getElementById('form-msg');
  const body = {
    name: f.name.value, title: f.title.value, company: f.company.value,
    tagline: f.tagline.value, phone: f.phone.value, email: f.email.value,
    website: f.website.value, color: f.color.value,
    socials: { instagram: f.instagram.value, linkedin: f.linkedin.value, x: f.x.value },
  };
  try {
    const card = await api('/api/cards', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    msg.textContent = 'Card created — code ' + card.code + '. Its QR points at ' + card.shareUrl;
    f.reset();
    f.color.value = '#7c4a2d';
    await loadCards();
  } catch (e) { msg.textContent = 'Error: ' + e.message; }
};

document.getElementById('settings-form').onsubmit = async (ev) => {
  ev.preventDefault();
  const f = ev.target;
  const msg = document.getElementById('settings-msg');
  try {
    await api('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ siteName: f.siteName.value, baseUrl: f.baseUrl.value, defaultColor: f.defaultColor.value }) });
    msg.textContent = 'Settings saved.';
  } catch (e) { msg.textContent = 'Error: ' + e.message; }
};

loadCards();
