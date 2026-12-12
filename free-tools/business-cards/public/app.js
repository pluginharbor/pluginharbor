// Plugin Harbor Business Cards — demo UI logic
const $ = id => document.getElementById(id);
const FIELDS = ['name', 'title', 'company', 'tagline', 'phone', 'email', 'website', 'address', 'logoText'];
const FIELD_IDS = { name: 'f-name', title: 'f-title', company: 'f-company', tagline: 'f-tagline', phone: 'f-phone', email: 'f-email', website: 'f-website', address: 'f-address', logoText: 'f-logo' };
const COLOR_IDS = { primary: 'c-primary', accent: 'c-accent', background: 'c-background', text: 'c-text' };

let templates = [];
let selectedTemplate = 'classic-serif';
let colorsTouched = false;
let currentCardId = null;
let previewTimer = null;

function readForm() {
  const card = { templateId: selectedTemplate };
  for (const f of FIELDS) card[f] = $(FIELD_IDS[f]).value.trim();
  if (colorsTouched) {
    card.colors = {};
    for (const k of Object.keys(COLOR_IDS)) card.colors[k] = $(COLOR_IDS[k]).value;
  }
  return card;
}

async function refreshPreview() {
  const card = readForm();
  try {
    const [front, back] = await Promise.all([
      fetch('/api/preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...card, side: 'front' }) }).then(r => r.json()),
      fetch('/api/preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...card, side: 'back' }) }).then(r => r.json()),
    ]);
    $('preview-front').innerHTML = front.html || '';
    $('preview-back').innerHTML = back.html || '';
  } catch (e) { /* preview is best-effort; status line reports errors on save */ }
}
function schedulePreview() {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(refreshPreview, 120);
}

function applyTemplateDefaults(tpl) {
  for (const k of Object.keys(COLOR_IDS)) $(COLOR_IDS[k]).value = tpl.defaultColors[k];
  colorsTouched = false;
}

async function loadTemplates() {
  const res = await fetch('/api/templates');
  const data = await res.json();
  templates = data.templates;
  const wrap = $('templates');
  wrap.innerHTML = '';
  for (const tpl of templates) {
    const b = document.createElement('button');
    b.className = 'tpl' + (tpl.id === selectedTemplate ? ' selected' : '');
    b.innerHTML = `<b></b><span></span>`;
    b.querySelector('b').textContent = tpl.name;
    b.querySelector('span').textContent = tpl.description;
    b.addEventListener('click', () => {
      selectedTemplate = tpl.id;
      applyTemplateDefaults(tpl);
      document.querySelectorAll('.tpl').forEach(el => el.classList.remove('selected'));
      b.classList.add('selected');
      refreshPreview();
    });
    wrap.appendChild(b);
  }
  const tpl = templates.find(t => t.id === selectedTemplate) || templates[0];
  applyTemplateDefaults(tpl);
}

async function loadSaved() {
  const res = await fetch('/api/cards');
  const data = await res.json();
  const list = $('saved-list');
  if (!data.cards.length) {
    list.innerHTML = '<p class="note">No saved designs yet — build one and save it.</p>';
    return;
  }
  list.innerHTML = '';
  for (const c of data.cards) {
    const row = document.createElement('div');
    row.className = 'saved-item';
    const label = document.createElement('span');
    label.textContent = `${c.name} — ${c.company} (${c.templateId})`;
    const actions = document.createElement('div');
    actions.className = 'actions';
    const load = document.createElement('button');
    load.className = 'btn-ghost';
    load.textContent = 'Load';
    load.addEventListener('click', () => loadCard(c.id));
    const exp = document.createElement('button');
    exp.className = 'btn-gold';
    exp.textContent = 'Export';
    exp.addEventListener('click', () => window.open(`/api/cards/${c.id}/export`, '_blank'));
    const del = document.createElement('button');
    del.className = 'btn-ghost';
    del.textContent = 'Delete';
    del.addEventListener('click', async () => {
      await fetch(`/api/cards/${c.id}`, { method: 'DELETE' });
      $('status').textContent = 'Design deleted.';
      loadSaved();
    });
    actions.append(load, exp, del);
    row.append(label, actions);
    list.appendChild(row);
  }
}

async function loadCard(id) {
  const res = await fetch(`/api/cards/${id}`);
  const data = await res.json();
  const c = data.card;
  if (!c) return;
  currentCardId = c.id;
  selectedTemplate = c.templateId;
  for (const f of FIELDS) $(FIELD_IDS[f]).value = c[f] || '';
  if (c.colors) {
    colorsTouched = true;
    for (const k of Object.keys(COLOR_IDS)) $(COLOR_IDS[k]).value = c.colors[k];
  } else {
    const tpl = templates.find(t => t.id === c.templateId);
    if (tpl) applyTemplateDefaults(tpl);
  }
  document.querySelectorAll('.tpl').forEach(el => el.classList.toggle('selected',
    el.querySelector('b').textContent === (templates.find(t => t.id === c.templateId) || {}).name));
  $('status').textContent = `Loaded “${c.name} — ${c.company}”.`;
  refreshPreview();
}

$('btn-save').addEventListener('click', async () => {
  const card = readForm();
  const method = currentCardId ? 'PUT' : 'POST';
  const url = currentCardId ? `/api/cards/${currentCardId}` : '/api/cards';
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(card) });
  const data = await res.json();
  if (!res.ok) { $('status').textContent = 'Could not save: ' + (data.error || res.status); return; }
  currentCardId = data.card.id;
  $('status').textContent = `Saved — design #${data.card.id}.`;
  loadSaved();
});

$('btn-export').addEventListener('click', async () => {
  // Export the card on screen: save first if needed, then open the print page.
  const card = readForm();
  const method = currentCardId ? 'PUT' : 'POST';
  const url = currentCardId ? `/api/cards/${currentCardId}` : '/api/cards';
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(card) });
  const data = await res.json();
  if (!res.ok) { $('status').textContent = 'Could not export: ' + (data.error || res.status); return; }
  currentCardId = data.card.id;
  $('status').textContent = 'Print-ready export opened — print at 100%, no scaling.';
  loadSaved();
  window.open(`/api/cards/${data.card.id}/export`, '_blank');
});

$('btn-new').addEventListener('click', () => {
  currentCardId = null;
  for (const f of FIELDS) $(FIELD_IDS[f]).value = '';
  $('f-name').value = 'Your Name';
  $('f-company').value = 'Your Business';
  const tpl = templates.find(t => t.id === selectedTemplate) || templates[0];
  applyTemplateDefaults(tpl);
  $('status').textContent = 'Fresh card — make it yours.';
  refreshPreview();
});

for (const f of FIELDS) $(FIELD_IDS[f]).addEventListener('input', schedulePreview);
for (const k of Object.keys(COLOR_IDS)) $(COLOR_IDS[k]).addEventListener('input', () => { colorsTouched = true; schedulePreview(); });

loadTemplates().then(() => { refreshPreview(); loadSaved(); });
