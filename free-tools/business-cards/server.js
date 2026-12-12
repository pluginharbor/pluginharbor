// Plugin Harbor — Business Cards (plugin #17)
// Standalone core service. Zero dependencies, Node >= 18.
// Demo only: in-memory store, no real payments, no auth, no real customer data.
// All card logic lives in this core. The WordPress and Shopify adapters are
// thin embeds that talk to the core API — no design logic in the adapters.
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 8087;
const PUBLIC = path.join(__dirname, 'public');

// ---------- templates ----------
// Five handcrafted layouts. Each template is a function of (card) -> { front, back }
// returning HTML fragments; the shared card CSS in public/styles.css + the
// export page styles them. Good typography, generous spacing, no clip-art feel.
const TEMPLATES = [
  {
    id: 'classic-serif',
    name: 'Classic Serif',
    description: 'Centered serif name, thin rule, quiet and formal. For lawyers, consultants, makers who want timeless.',
    defaultColors: { primary: '#1f2a37', accent: '#8a6d3b', background: '#fdfcf8', text: '#1f2a37' },
    fonts: { name: "Georgia, 'Times New Roman', serif", body: "Georgia, 'Times New Roman', serif" },
  },
  {
    id: 'modern-minimal',
    name: 'Modern Minimal',
    description: 'Left-aligned sans, bold name, one accent bar. Clean and confident, nothing extra.',
    defaultColors: { primary: '#111827', accent: '#0e7490', background: '#ffffff', text: '#111827' },
    fonts: { name: "'Helvetica Neue', Arial, sans-serif", body: "'Helvetica Neue', Arial, sans-serif" },
  },
  {
    id: 'harbor-line',
    name: 'Harbor Line',
    description: 'Deep navy field, gold monogram disc, white type. Our house style — steady, warm, a little grand.',
    defaultColors: { primary: '#0b2a4a', accent: '#c9a227', background: '#0b2a4a', text: '#ffffff' },
    fonts: { name: "Georgia, 'Times New Roman', serif", body: "'Helvetica Neue', Arial, sans-serif" },
  },
  {
    id: 'studio-bold',
    name: 'Studio Bold',
    description: 'Big name on a solid color block down one side. For studios, designers, anyone with a strong mark.',
    defaultColors: { primary: '#b42318', accent: '#111827', background: '#ffffff', text: '#111827' },
    fonts: { name: "'Helvetica Neue', Arial, sans-serif", body: "'Helvetica Neue', Arial, sans-serif" },
  },
  {
    id: 'warm-craft',
    name: 'Warm Craft',
    description: 'Cream paper, italic tagline, hand-set feel. For bakers, florists, coffee, small shops with a story.',
    defaultColors: { primary: '#7c4a21', accent: '#a16207', background: '#faf3e7', text: '#3f2d20' },
    fonts: { name: "Georgia, 'Times New Roman', serif", body: "Georgia, 'Times New Roman', serif" },
  },
];

const DEFAULT_CARD = {
  name: 'Mara Sol',
  title: 'Owner & Head Baker',
  company: 'Golden Crumb Bakery',
  tagline: 'Baked at dawn, gone by noon.',
  phone: '(555) 014-8890',
  email: 'hello@goldencrumb.example',
  website: 'goldencrumb.example',
  address: '12 Harbor Lane, Suite 4',
  logoText: 'GC',
  templateId: 'classic-serif',
  colors: null, // null = use template defaults
};

// ---------- store (in-memory demo only) ----------
let nextId = 1;
const cards = []; // { id, ...card fields, createdAt, updatedAt }

function colorsFor(card) {
  const tpl = TEMPLATES.find(t => t.id === card.templateId) || TEMPLATES[0];
  return { ...(card.colors || tpl.defaultColors) };
}
function templateFor(card) {
  return TEMPLATES.find(t => t.id === card.templateId) || TEMPLATES[0];
}
function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// ---------- card rendering (shared by preview + print export) ----------
// Renders one card as HTML. `cls` is the template class used by CSS.
// The markup is semantic and simple so a print shop can read it too.
function renderCard(card, side) {
  const c = colorsFor(card);
  const tpl = templateFor(card);
  const name = esc(card.name || 'Your Name');
  const title = esc(card.title || '');
  const company = esc(card.company || '');
  const tagline = esc(card.tagline || '');
  const phone = esc(card.phone || '');
  const email = esc(card.email || '');
  const website = esc(card.website || '');
  const address = esc(card.address || '');
  const logo = esc(card.logoText || (company ? company.split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase() : '•'));

  if (side === 'back') {
    return `<div class="bc-card bc-${tpl.id} bc-back" style="--bc-primary:${c.primary};--bc-accent:${c.accent};--bc-bg:${c.background};--bc-text:${c.text};--bc-name-font:${tpl.fonts.name};--bc-body-font:${tpl.fonts.body}">
      <div class="bc-back-inner">
        <div class="bc-monogram">${logo}</div>
        <div class="bc-back-company">${company}</div>
        ${tagline ? `<div class="bc-back-tagline">${tagline}</div>` : ''}
      </div>
    </div>`;
  }

  const contactLines = [phone, email, website, address].filter(Boolean);
  return `<div class="bc-card bc-${tpl.id} bc-front" style="--bc-primary:${c.primary};--bc-accent:${c.accent};--bc-bg:${c.background};--bc-text:${c.text};--bc-name-font:${tpl.fonts.name};--bc-body-font:${tpl.fonts.body}">
    <div class="bc-front-inner">
      <div class="bc-top">
        ${tpl.id === 'harbor-line' || tpl.id === 'studio-bold' ? `<div class="bc-monogram bc-monogram-front">${logo}</div>` : ''}
        <div class="bc-identity">
          <div class="bc-name">${name}</div>
          ${title ? `<div class="bc-title">${title}</div>` : ''}
          ${company ? `<div class="bc-company">${company}</div>` : ''}
        </div>
      </div>
      ${tagline && tpl.id === 'warm-craft' ? `<div class="bc-tagline">${tagline}</div>` : ''}
      <div class="bc-rule"></div>
      <div class="bc-contact">${contactLines.map(l => `<div class="bc-contact-line">${l}</div>`).join('')}</div>
    </div>
  </div>`;
}

// ---------- print-ready export page ----------
// US standard business card: 3.5in x 2in trim, 0.125in bleed (3.75in x 2.25in).
// @page is set to the bleed size so a print shop can trim to the safe area;
// a dashed safe-area guide is drawn on screen only (hidden when printing).
function exportPage(card) {
  const tpl = templateFor(card);
  const front = renderCard(card, 'front');
  const back = renderCard(card, 'back');
  // Inline the card CSS so the exported page is fully self-contained —
  // a downloaded copy keeps its styling with no server needed.
  let cardCss = '';
  try { cardCss = fs.readFileSync(path.join(PUBLIC, 'card.css'), 'utf8'); } catch (e) { cardCss = ''; }
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<title>Business card — ${esc(card.name || 'card')} — print-ready</title>
<style>
  @page { size: 3.75in 2.25in; margin: 0; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: 'Helvetica Neue', Arial, sans-serif; background: #e5e7eb; }
  .sheet { width: 3.75in; height: 2.25in; margin: 24px auto; position: relative; page-break-after: always; }
  .sheet:last-child { page-break-after: auto; }
  .sheet .bc-card { width: 3.75in; height: 2.25in; }
  .safe { position: absolute; inset: 0.125in; border: 1px dashed rgba(128,128,128,.55); pointer-events: none; z-index: 5; }
  .label { width: 3.75in; margin: 0 auto 4px; font-size: 11px; color: #374151; letter-spacing: .04em; text-transform: uppercase; }
  .note { width: 3.75in; margin: 24px auto; font-size: 12px; line-height: 1.5; color: #374151; }
  @media print {
    body { background: #fff; }
    .sheet { margin: 0; }
    .label, .note, .safe { display: none; }
  }
</style>
<style>${cardCss}</style>
</head><body>
  <p class="note"><strong>Print-ready card — ${esc(card.company || '')} (${esc(tpl.name)}).</strong>
  Trim size 3.5 × 2 in with 0.125 in bleed (sheet 3.75 × 2.25 in). Print at 100% scale, no scaling.
  The dashed line is the safe area — keep text inside it. Front first, back second.</p>
  <div class="label">Front</div>
  <div class="sheet">${front}<div class="safe"></div></div>
  <div class="label">Back</div>
  <div class="sheet">${back}<div class="safe"></div></div>
  <p class="note">Made with Plugin Harbor Business Cards — demo export. Check with your print shop before a full run.</p>
</body></html>`;
}

// ---------- HTTP helpers ----------
function sendJson(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}
function sendText(res, code, body, type) {
  res.writeHead(code, { 'Content-Type': type || 'text/html; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', chunk => { data += chunk; if (data.length > 1e6) req.destroy(); });
    req.on('end', () => {
      if (!data) return resolve({});
      try { resolve(JSON.parse(data)); } catch (e) { reject(new Error('bad json')); }
    });
    req.on('error', reject);
  });
}
function serveStatic(res, file, type) {
  const p = path.join(PUBLIC, file);
  if (!fs.existsSync(p)) { sendJson(res, 404, { error: 'not found' }); return; }
  sendText(res, 200, fs.readFileSync(p, 'utf8'), type);
}
function validateCard(body) {
  if (!body || typeof body !== 'object') return 'card must be an object';
  if (body.templateId && !TEMPLATES.some(t => t.id === body.templateId)) return 'unknown templateId';
  if (body.name !== undefined && (typeof body.name !== 'string' || body.name.length > 80)) return 'name must be a string up to 80 chars';
  if (body.colors) {
    for (const k of ['primary', 'accent', 'background', 'text']) {
      if (body.colors[k] !== undefined && !/^#[0-9a-fA-F]{6}$/.test(body.colors[k])) return `colors.${k} must be a #rrggbb hex color`;
    }
  }
  return null;
}
function normalizeCard(body) {
  const base = { ...DEFAULT_CARD, colors: null };
  const out = {};
  for (const k of ['name', 'title', 'company', 'tagline', 'phone', 'email', 'website', 'address', 'logoText', 'templateId']) {
    out[k] = typeof body[k] === 'string' ? body[k].slice(0, 200) : base[k];
  }
  out.colors = body.colors && typeof body.colors === 'object' ? { ...colorsFor({ ...base, ...body }), ...body.colors } : null;
  return out;
}

// ---------- server ----------
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const parts = url.pathname.split('/').filter(Boolean);

  try {
    if (req.method === 'GET' && url.pathname === '/') return serveStatic(res, 'index.html', 'text/html; charset=utf-8');
    if (req.method === 'GET' && url.pathname === '/app.js') return serveStatic(res, 'app.js', 'text/javascript; charset=utf-8');
    if (req.method === 'GET' && url.pathname === '/styles.css') return serveStatic(res, 'styles.css', 'text/css; charset=utf-8');
    if (req.method === 'GET' && url.pathname === '/card.css') return serveStatic(res, 'card.css', 'text/css; charset=utf-8');

    if (req.method === 'GET' && url.pathname === '/api/health') {
      return sendJson(res, 200, { ok: true, plugin: 'plugin-harbor-business-cards', version: '0.1.0-demo' });
    }
    if (req.method === 'GET' && url.pathname === '/api/templates') {
      return sendJson(res, 200, { templates: TEMPLATES });
    }
    if (req.method === 'GET' && url.pathname === '/api/cards') {
      return sendJson(res, 200, { cards: cards.map(c => ({ id: c.id, name: c.name, company: c.company, templateId: c.templateId, updatedAt: c.updatedAt })) });
    }
    if (req.method === 'POST' && url.pathname === '/api/cards') {
      const body = await readBody(req);
      const err = validateCard(body);
      if (err) return sendJson(res, 400, { error: err });
      const card = { id: nextId++, ...normalizeCard(body), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
      cards.push(card);
      return sendJson(res, 201, { card });
    }
    if (parts[0] === 'api' && parts[1] === 'cards' && parts[2]) {
      const id = Number(parts[2]);
      const card = cards.find(c => c.id === id);
      if (!card) return sendJson(res, 404, { error: 'card not found' });
      if (req.method === 'GET' && parts.length === 3) return sendJson(res, 200, { card });
      if (req.method === 'PUT' && parts.length === 3) {
        const body = await readBody(req);
        const err = validateCard(body);
        if (err) return sendJson(res, 400, { error: err });
        Object.assign(card, normalizeCard({ ...card, ...body }), { updatedAt: new Date().toISOString() });
        return sendJson(res, 200, { card });
      }
      if (req.method === 'DELETE' && parts.length === 3) {
        cards.splice(cards.indexOf(card), 1);
        return sendJson(res, 200, { ok: true, deleted: id });
      }
      if (req.method === 'GET' && parts[3] === 'export') {
        return sendText(res, 200, exportPage(card), 'text/html; charset=utf-8');
      }
      if (req.method === 'GET' && parts[3] === 'preview') {
        const side = url.searchParams.get('side') === 'back' ? 'back' : 'front';
        return sendJson(res, 200, { html: renderCard(card, side), template: templateFor(card).id });
      }
      return sendJson(res, 404, { error: 'not found' });
    }
    // Live preview without saving: POST /api/preview { ...card fields, side? }
    if (req.method === 'POST' && url.pathname === '/api/preview') {
      const body = await readBody(req);
      const err = validateCard(body);
      if (err) return sendJson(res, 400, { error: err });
      const card = normalizeCard(body);
      const side = body.side === 'back' ? 'back' : 'front';
      return sendJson(res, 200, { html: renderCard(card, side), template: templateFor(card).id });
    }
    return sendJson(res, 404, { error: 'not found' });
  } catch (e) {
    return sendJson(res, 400, { error: e.message || 'bad request' });
  }
});

server.listen(PORT, () => {
  console.log(`Plugin Harbor Business Cards core listening on http://localhost:${PORT}`);
});
