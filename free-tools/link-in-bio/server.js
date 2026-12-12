// Plugin Harbor — Link-in-Bio + Social Landing (#28)
// Core service (own core, portable). Zero dependencies, Node >= 18.
// In-memory demo store. NOT production: no auth, no real payments,
// no persistent database. Billing plugs in later (see README.md).
//
// What it does: one landing page per profile (avatar, name, bio, theme,
// custom slug) for Instagram/TikTok bios and other high-traffic places.
// Link blocks of five types — plain link, product, booking, waitlist
// signup, social profile — with click counts, scheduling, a public
// preview page, and basic analytics. All bookings/products are TEST
// MODE ONLY: no checkout, no real payment, nothing listed or promoted.
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT ? Number(process.env.PORT) : 8096;
const PUBLIC_DIR = path.join(__dirname, 'public');

// ---- Settings ---------------------------------------------------------------
let settings = {
  siteName: 'Plugin Harbor',
  baseUrl: 'http://localhost:8096',
};

// ---- Themes -----------------------------------------------------------------
const THEMES = {
  ocean:    { name: 'Ocean',    bg: '#0f2a43', card: '#16405f', text: '#eaf4fb', accent: '#4fc3f7', button: '#1976d2' },
  sunset:   { name: 'Sunset',   bg: '#3b1d2e', card: '#5c2a3e', text: '#fff3e8', accent: '#ffb74d', button: '#e65100' },
  forest:   { name: 'Forest',   bg: '#12291c', card: '#1e4028', text: '#e8f5e9', accent: '#81c784', button: '#2e7d32' },
  midnight: { name: 'Midnight', bg: '#101014', card: '#1e1e28', text: '#f2f2f7', accent: '#b39ddb', button: '#5e35b1' },
  rose:     { name: 'Rose',     bg: '#33141f', card: '#4d2233', text: '#fce4ec', accent: '#f48fb1', button: '#c2185b' },
  sand:     { name: 'Sand',     bg: '#f5efe4', card: '#ffffff', text: '#3e2723', accent: '#8d6e63', button: '#6d4c41' },
};
const LINK_TYPES = ['link', 'product', 'booking', 'waitlist', 'social', 'membership'];

// ---- Demo tool catalog ------------------------------------------------------
// The Harbor tools a link can open. These are IN-MEMORY TEST FLOWS from the
// sibling plugins — no real payments, no live bookings, no live checkout.
// A link whose tool/target is not in this catalog is rejected at creation.
// Demo targets below (free demo, no prices).
const TOOL_CATALOG = {
  booking: { plugin: 1, name: 'Booking + Payments + Deposits', targets: [
    { id: 'standard-service', name: 'Standard Service', price: 0, deposit: 0 },
    { id: 'consultation', name: 'Consultation', price: 0, deposit: 0 },
    { id: 'deep-clean', name: 'Deep Clean', price: 0, deposit: 0 },
  ] },
  membership: { plugin: 2, name: 'Subscriptions + Membership', targets: [
    { id: 'starter', name: 'Starter', price: 0, perks: 'Community access, monthly newsletter' },
    { id: 'pro', name: 'Pro', price: 0, perks: 'Everything in Starter + workshops + early access' },
    { id: 'team', name: 'Team', price: 0, perks: 'Everything in Pro + 5 seats + shared workspace' },
  ] },
  product: { plugin: 22, name: 'Shop / Checkout', targets: [
    { id: 'olive-oil-sprayer', name: 'Glass Olive Oil Sprayer', price: 0 },
    { id: 'thermometer', name: 'Kitchen Thermometer', price: 0 },
    { id: 'chopper', name: 'Veggie Chopper', price: 0 },
  ] },
};
function catalogTarget(tool, targetId) {
  const entry = TOOL_CATALOG[tool];
  if (!entry) return null;
  return entry.targets.find((t) => t.id === targetId) || null;
}
// What tool a link type opens. 'external' = plain URL, no Harbor tool.
function toolForType(type) {
  return { booking: 'booking', membership: 'membership', product: 'product', waitlist: 'waitlist', link: 'external', social: 'external' }[type];
}

// ---- In-memory store --------------------------------------------------------
// profile: { slug, name, bio, avatar (initials or URL), theme, createdAt,
//            links: [ { id, type, title, url, icon, active, order,
//                       showFrom, showUntil, productName, price,
//                       slots: [ { id, label, taken } ] } ],
//            waitlist: [ { id, linkId, name, email, at } ],
//            bookings: [ { id, linkId, slotId, slotLabel, name, email, at } ] }
let profiles = [];
let clickLog = []; // { slug, linkId, at, via } — newest first, capped at 500
let nextLinkId = 1;
let nextEntryId = 1;

// ---- Helpers ----------------------------------------------------------------
function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(body);
}
function sendHtml(res, status, html) {
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(html);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => {
      try { resolve(data ? JSON.parse(data) : {}); }
      catch (e) { reject(e); }
    });
  });
}
function esc(s) {
  return String(s ?? '').replace(/[&<>\"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}
function findProfile(slug) {
  return profiles.find((p) => p.slug === slug);
}
function findLink(profile, linkId) {
  return profile.links.find((l) => String(l.id) === String(linkId));
}
function isValidUrl(u) {
  try {
    const parsed = new URL(u);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch (e) { return false; }
}
function isValidEmail(e) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(e || '').trim());
}
function isValidSlug(s) {
  return /^[a-z0-9][a-z0-9-]{2,31}$/.test(s);
}
function todayISO() { return new Date().toISOString().slice(0, 10); }
function isVisible(link, now) {
  if (!link.active) return false;
  if (link.showFrom && now < link.showFrom) return false;
  if (link.showUntil && now > link.showUntil) return false;
  return true;
}
function recordClick(profile, link, via) {
  link.clicks = (link.clicks || 0) + 1;
  clickLog.unshift({ slug: profile.slug, linkId: link.id, title: link.title, at: new Date().toISOString(), via });
  if (clickLog.length > 500) clickLog.length = 500;
}
function seedSlots() {
  // Demo slots: the next 3 days, 3 times a day. Test mode only.
  const slots = [];
  const times = ['10:00', '14:00', '17:00'];
  for (let d = 1; d <= 3; d++) {
    const date = new Date(Date.now() + d * 86400000).toISOString().slice(0, 10);
    for (const t of times) slots.push({ id: `s${d}-${t.replace(':', '')}`, label: `${date} ${t}`, taken: false });
  }
  return slots;
}
function publicLink(link) {
  const { slots, ...rest } = link;
  return { ...rest, slots: link.type === 'booking' ? (slots || []).map((s) => ({ id: s.id, label: s.label, taken: s.taken })) : undefined };
}
function publicProfile(profile) {
  return {
    slug: profile.slug, name: profile.name, bio: profile.bio,
    avatar: profile.avatar, theme: profile.theme, createdAt: profile.createdAt,
    url: settings.baseUrl.replace(/\/$/, '') + '/p/' + profile.slug,
    links: [...profile.links].sort((a, b) => a.order - b.order).map(publicLink),
  };
}

// ---- Public landing page ----------------------------------------------------
function landingPage(profile) {
  const theme = THEMES[profile.theme] || THEMES.ocean;
  const now = todayISO();
  const visible = [...profile.links].sort((a, b) => a.order - b.order).filter((l) => isVisible(l, now));
  const avatarHtml = profile.avatar && /^https?:\/\//.test(profile.avatar)
    ? `<img class="avatar" src="${esc(profile.avatar)}" alt="${esc(profile.name)}">`
    : `<div class="avatar initials">${esc((profile.name || '?').trim().charAt(0).toUpperCase())}</div>`;
  const linkHtml = visible.map((l) => {
    const go = `/go/${esc(profile.slug)}/${l.id}`;
    if (l.type === 'product') {
      return `<a class="link-block product" href="${go}"><span class="icon">${esc(l.icon || '🛍️')}</span><span class="link-text"><span class="link-title">${esc(l.title)}</span><span class="link-sub">${esc(l.productName || '')}${l.price != null ? ' — $' + Number(l.price).toFixed(2) + ' (test price)' : ''}</span></span><span class="arrow">›</span></a>`;
    }
    if (l.type === 'membership') {
      const tier = catalogTarget('membership', l.targetId);
      return `<a class="link-block membership" href="${go}"><span class="icon">${esc(l.icon || '⭐')}</span><span class="link-text"><span class="link-title">${esc(l.title)}</span><span class="link-sub">${tier ? esc(tier.name) + ' tier — $' + Number(tier.price).toFixed(2) + '/mo (test mode)' : 'Membership tier'}</span></span><span class="arrow">›</span></a>`;
    }
    if (l.type === 'booking') {
      const open = (l.slots || []).filter((s) => !s.taken);
      return `<div class="link-block booking"><span class="icon">${esc(l.icon || '📅')}</span><span class="link-text"><span class="link-title">${esc(l.title)}</span><span class="link-sub">${open.length} test slots open — book below (no payment)</span></span><a class="book-btn" href="${go}">Book</a></div>`;
    }
    if (l.type === 'waitlist') {
      return `<div class="link-block waitlist"><span class="icon">${esc(l.icon || '✉️')}</span><span class="link-text"><span class="link-title">${esc(l.title)}</span><span class="link-sub">Join the waitlist</span></span><form class="waitlist-form" data-link="${l.id}" method="post" action="/api/profiles/${esc(profile.slug)}/links/${l.id}/waitlist"><input name="name" placeholder="Your name" required><input name="email" type="email" placeholder="you@example.com" required><button type="submit">Join</button></form></div>`;
    }
    return `<a class="link-block" href="${go}"><span class="icon">${esc(l.icon || '🔗')}</span><span class="link-text"><span class="link-title">${esc(l.title)}</span>${l.type === 'social' ? '<span class="link-sub">Social profile</span>' : ''}</span><span class="arrow">›</span></a>`;
  }).join('\n');
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(profile.name)} — links</title>
<style>
body{margin:0;font-family:system-ui,-apple-system,sans-serif;background:${theme.bg};color:${theme.text};min-height:100vh}
.wrap{max-width:480px;margin:0 auto;padding:32px 16px 48px;text-align:center}
.avatar{width:96px;height:96px;border-radius:50%;object-fit:cover;border:3px solid ${theme.accent}}
.avatar.initials{display:flex;align-items:center;justify-content:center;font-size:44px;font-weight:700;background:${theme.card};margin:0 auto}
h1{margin:16px 0 4px;font-size:26px}
.bio{opacity:.85;margin:0 0 24px;white-space:pre-wrap}
.link-block{display:flex;align-items:center;gap:12px;background:${theme.card};border:1px solid ${theme.accent}55;border-radius:14px;padding:14px 16px;margin:10px 0;color:${theme.text};text-decoration:none;text-align:left}
a.link-block:hover{border-color:${theme.accent}}
.icon{font-size:22px}
.link-text{flex:1;display:flex;flex-direction:column}
.link-title{font-weight:600}
.link-sub{font-size:13px;opacity:.75}
.arrow{font-size:22px;opacity:.6}
.book-btn{background:${theme.button};color:#fff;border-radius:10px;padding:8px 14px;text-decoration:none;font-weight:600}
.waitlist-form{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
.waitlist-form input{flex:1;min-width:110px;padding:8px;border-radius:8px;border:1px solid ${theme.accent}88;background:transparent;color:${theme.text}}
.waitlist-form button{background:${theme.button};color:#fff;border:none;border-radius:8px;padding:8px 14px;font-weight:600;cursor:pointer}
footer{margin-top:28px;font-size:12px;opacity:.55}
</style></head><body><div class="wrap">
${avatarHtml}
<h1>${esc(profile.name)}</h1>
<p class="bio">${esc(profile.bio || '')}</p>
${linkHtml || '<p>No links yet.</p>'}
<footer>Powered by Plugin Harbor — Link-in-Bio (test mode)</footer>
</div>
<script>
document.querySelectorAll('.waitlist-form').forEach((f) => {
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(f);
    const r = await fetch(f.action, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: fd.get('name'), email: fd.get('email') }) });
    const j = await r.json();
    alert(r.ok ? 'You are on the waitlist.' : 'Error: ' + (j.error || r.status));
  });
});
</script>
</body></html>`;
}

// ---- Tool resolution page -------------------------------------------------
// What a visitor sees when they tap a link that opens one of our own Harbor
// tools: the tool, the target, and the next step — all test mode, no payment.
function resolvePage(profile, link) {
  const theme = THEMES[profile.theme] || THEMES.ocean;
  const tool = link.tool;
  let title = esc(link.title);
  let body = '';
  if (tool === 'booking') {
    const target = catalogTarget('booking', link.targetId);
    const open = (link.slots || []).filter((s) => !s.taken);
    body = `<p><strong>Tool:</strong> Booking + Payments (#1) — ${target ? esc(target.name) : 'unknown service'}</p>
<p>Deposit $${target ? Number(target.deposit).toFixed(2) : '?'} due now (test mode — no real payment), balance on the day.</p>
<form id="book-form"><label>Your name <input name="name" required></label><label>Email <input name="email" type="email" required></label>
<label>Slot <select name="slotId">${open.map((s) => `<option value="${esc(s.id)}">${esc(s.label)}</option>`).join('')}</select></label>
<button type="submit">Book (test only)</button></form><p id="book-result"></p>
<script>
document.getElementById('book-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  const r = await fetch('/api/profiles/${esc(profile.slug)}/links/${link.id}/book', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: f.get('name'), email: f.get('email'), slotId: f.get('slotId') }) });
  const j = await r.json();
  document.getElementById('book-result').textContent = r.ok ? 'Test booking recorded: ' + j.slotLabel + ' (no payment taken).' : 'Error: ' + (j.error || r.status);
});
</script>`;
  } else if (tool === 'membership') {
    const tier = catalogTarget('membership', link.targetId);
    body = `<p><strong>Tool:</strong> Subscriptions + Membership (#2)</p>
<p><strong>Tier:</strong> ${tier ? esc(tier.name) + ' — $' + Number(tier.price).toFixed(2) + '/mo (test mode)' : 'unknown tier'}</p>
<p>${tier ? esc(tier.perks || '') : ''}</p>
<p>Test signup only — no real subscription, no payment taken. Billing plugs in later, per the billing-first rule.</p>`;
  } else if (tool === 'product') {
    const target = catalogTarget('product', link.targetId);
    body = `<p><strong>Tool:</strong> Shop / Checkout (#22)</p>
<p><strong>Product:</strong> ${target ? esc(target.name) : esc(link.productName || '')} — $${target ? Number(target.price).toFixed(2) : Number(link.price || 0).toFixed(2)} (test price)</p>
<form id="checkout-form"><button type="submit">Test checkout (no charge)</button></form><p id="checkout-result"></p>
<script>
document.getElementById('checkout-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const r = await fetch('/api/profiles/${esc(profile.slug)}/links/${link.id}/checkout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  const j = await r.json();
  document.getElementById('checkout-result').textContent = r.ok ? 'Test order ' + j.orderId + ' recorded — $' + Number(j.total).toFixed(2) + ', test mode — nothing charged.' : 'Error: ' + (j.error || r.status);
});
</script>`;
  } else if (tool === 'waitlist') {
    body = `<p><strong>Tool:</strong> Waitlist signup (built into Link-in-Bio)</p>
<form id="waitlist-form"><label>Your name <input name="name" required></label><label>Email <input name="email" type="email" required></label>
<button type="submit">Join the waitlist</button></form><p id="waitlist-result"></p>
<script>
document.getElementById('waitlist-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  const r = await fetch('/api/profiles/${esc(profile.slug)}/links/${link.id}/waitlist', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: f.get('name'), email: f.get('email') }) });
  const j = await r.json();
  document.getElementById('waitlist-result').textContent = r.ok ? 'You are on the waitlist.' : 'Error: ' + (j.error || r.status);
});
</script>`;
  }
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} — ${esc(profile.name)}</title>
<style>body{margin:0;font-family:system-ui,-apple-system,sans-serif;background:${theme.bg};color:${theme.text};min-height:100vh}
.wrap{max-width:480px;margin:0 auto;padding:32px 16px;text-align:center}
h1{font-size:24px} p{opacity:.9} a{color:${theme.accent}}
form{display:flex;flex-direction:column;gap:10px;margin-top:16px;text-align:left}
label{display:flex;flex-direction:column;gap:4px;font-size:14px}
input,select{padding:10px;border-radius:8px;border:1px solid ${theme.accent}88;background:transparent;color:${theme.text}}
button{background:${theme.button};color:#fff;border:none;border-radius:10px;padding:12px;font-weight:600;cursor:pointer}
.note{margin-top:20px;font-size:12px;opacity:.6}</style></head><body><div class="wrap">
<h1>${title}</h1>${body}
<p class="note">Test mode — no real payment, no live booking. <a href="/p/${esc(profile.slug)}">Back to ${esc(profile.name)}'s links</a></p>
</div></body></html>`;
}

// ---- Static files -----------------------------------------------------------
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
function serveStatic(req, res, urlPath) {
  const file = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const full = path.join(PUBLIC_DIR, file);
  if (!full.startsWith(PUBLIC_DIR) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) return false;
  res.writeHead(200, { 'Content-Type': MIME[path.extname(full)] || 'application/octet-stream' });
  fs.createReadStream(full).pipe(res);
  return true;
}

// ---- Router -----------------------------------------------------------------
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const parts = url.pathname.split('/').filter(Boolean);
    const method = req.method;

    // Health
    if (method === 'GET' && url.pathname === '/api/health') {
      return sendJson(res, 200, { ok: true, plugin: 'link-in-bio', number: 28, version: '0.1.0', profiles: profiles.length, themes: Object.keys(THEMES), linkTypes: LINK_TYPES, mode: 'test' });
    }

    // Demo tool catalog — the Harbor tools a link can open (test flows only)
    if (method === 'GET' && url.pathname === '/api/tools') {
      return sendJson(res, 200, { tools: TOOL_CATALOG, note: 'in-memory demo/test flows — no real payments, no live bookings' });
    }

    // Settings
    if (url.pathname === '/api/settings') {
      if (method === 'GET') return sendJson(res, 200, { ...settings, themes: THEMES });
      if (method === 'PUT' || method === 'POST') {
        const body = await readBody(req);
        if (body.siteName !== undefined) settings.siteName = String(body.siteName);
        if (body.baseUrl !== undefined) settings.baseUrl = String(body.baseUrl).replace(/\/$/, '');
        return sendJson(res, 200, settings);
      }
    }

    // Public landing page + click-through (before /api routing)
    if (method === 'GET' && parts[0] === 'p' && parts.length === 2) {
      const profile = findProfile(parts[1]);
      if (!profile) return sendHtml(res, 404, '<h1>Profile not found</h1>');
      return sendHtml(res, 200, landingPage(profile));
    }
    if (method === 'GET' && parts[0] === 'go' && parts.length === 3) {
      const profile = findProfile(parts[1]);
      if (!profile) return sendJson(res, 404, { error: 'profile not found' });
      const link = findLink(profile, parts[2]);
      if (!link) return sendJson(res, 404, { error: 'link not found' });
      if (!isVisible(link, todayISO())) return sendJson(res, 410, { error: 'link is not currently available' });
      recordClick(profile, link, 'go');
      // Resolve the link to the Harbor tool it opens (or the external URL).
      const tool = link.tool || toolForType(link.type);
      let target = null;
      let nextStep = '';
      if (tool === 'external') {
        target = { url: link.url };
        nextStep = 'redirect to ' + link.url;
      } else if (tool === 'waitlist') {
        target = { linkId: link.id };
        nextStep = 'open waitlist signup for "' + link.title + '"';
      } else {
        target = catalogTarget(tool, link.targetId);
        const toolName = TOOL_CATALOG[tool] ? TOOL_CATALOG[tool].name + ' (#' + TOOL_CATALOG[tool].plugin + ')' : tool;
        nextStep = tool === 'booking' ? 'open booking flow for "' + (target ? target.name : link.targetId) + '" — pick a test slot (no payment)'
          : tool === 'membership' ? 'open membership tier "' + (target ? target.name : link.targetId) + '" — test signup only'
          : 'open test checkout for "' + (target ? target.name : link.targetId) + '" — no charge';
        if (!target) return sendJson(res, 410, { error: 'linked tool target no longer exists', tool, targetId: link.targetId });
      }
      const resolution = { ok: true, tool, target, nextStep, clicks: link.clicks, testMode: true };
      // Machine-readable resolution for API callers and tests.
      if (url.searchParams.get('json') === '1' || (req.headers.accept || '').includes('application/json')) {
        return sendJson(res, 200, resolution);
      }
      // Browsers: external links redirect; Harbor-tool links open the
      // in-plugin test flow page for that tool.
      if (tool === 'external') {
        res.writeHead(302, { Location: link.url });
        return res.end();
      }
      return sendHtml(res, 200, resolvePage(profile, link));
    }

    // ---- Profiles -----------------------------------------------------------
    if (parts[0] === 'api' && parts[1] === 'profiles') {
      const slug = parts[2];

      // List / create profiles
      if (parts.length === 2) {
        if (method === 'GET') return sendJson(res, 200, profiles.map(publicProfile));
        if (method === 'POST') {
          const body = await readBody(req);
          const pSlug = String(body.slug || '').trim().toLowerCase();
          if (!pSlug) return sendJson(res, 400, { error: 'slug is required' });
          if (!isValidSlug(pSlug)) return sendJson(res, 400, { error: 'slug must be 3-32 lowercase letters, numbers or hyphens, starting with a letter or number' });
          if (findProfile(pSlug)) return sendJson(res, 409, { error: 'slug already taken' });
          if (!String(body.name || '').trim()) return sendJson(res, 400, { error: 'name is required' });
          if (body.theme && !THEMES[body.theme]) return sendJson(res, 400, { error: 'unknown theme' });
          const profile = {
            slug: pSlug, name: String(body.name).trim(),
            bio: String(body.bio || '').trim(),
            avatar: String(body.avatar || '').trim(),
            theme: body.theme || 'ocean',
            createdAt: new Date().toISOString(), links: [], waitlist: [], bookings: [],
          };
          profiles.push(profile);
          return sendJson(res, 201, publicProfile(profile));
        }
      }

      const profile = findProfile(slug);
      if (!profile) return sendJson(res, 404, { error: 'profile not found' });

      // Single profile read / update / delete
      if (parts.length === 3) {
        if (method === 'GET') return sendJson(res, 200, publicProfile(profile));
        if (method === 'PUT') {
          const body = await readBody(req);
          if (body.name !== undefined) {
            if (!String(body.name).trim()) return sendJson(res, 400, { error: 'name cannot be empty' });
            profile.name = String(body.name).trim();
          }
          if (body.bio !== undefined) profile.bio = String(body.bio).trim();
          if (body.avatar !== undefined) profile.avatar = String(body.avatar).trim();
          if (body.theme !== undefined) {
            if (!THEMES[body.theme]) return sendJson(res, 400, { error: 'unknown theme' });
            profile.theme = body.theme;
          }
          return sendJson(res, 200, publicProfile(profile));
        }
        if (method === 'DELETE') {
          profiles = profiles.filter((p) => p !== profile);
          return sendJson(res, 200, { ok: true, deleted: slug });
        }
      }

      // Analytics
      if (parts.length === 4 && parts[3] === 'analytics' && method === 'GET') {
        const logs = clickLog.filter((c) => c.slug === slug);
        const totalClicks = logs.length;
        const byLink = {};
        const byDay = {};
        for (const c of logs) {
          byLink[c.linkId] = (byLink[c.linkId] || 0) + 1;
          const day = c.at.slice(0, 10);
          byDay[day] = (byDay[day] || 0) + 1;
        }
        const topId = Object.entries(byLink).sort((a, b) => b[1] - a[1])[0];
        const topLink = topId ? findLink(profile, topId[0]) : null;
        return sendJson(res, 200, {
          slug, totalClicks,
          topLink: topLink ? { id: topLink.id, title: topLink.title, clicks: topId[1] } : null,
          clicksByDay: byDay,
          links: [...profile.links].sort((a, b) => a.order - b.order).map((l) => ({ id: l.id, title: l.title, type: l.type, clicks: l.clicks || 0, active: l.active })),
        });
      }

      // ---- Links ------------------------------------------------------------
      if (parts[3] === 'links') {
        const linkId = parts[4];

        // Add a link
        if (parts.length === 4 && method === 'POST') {
          const body = await readBody(req);
          if (!String(body.title || '').trim()) return sendJson(res, 400, { error: 'title is required' });
          if (!LINK_TYPES.includes(body.type)) return sendJson(res, 400, { error: 'unknown link type' });
          const tool = toolForType(body.type);
          // External links need a real URL; Harbor-tool links need a target
          // that exists in the demo catalog — a missing tool/target is
          // rejected here, at creation, not at click time.
          let target = null;
          let productName;
          let price;
          if (tool === 'external') {
            if (!body.url || !isValidUrl(body.url)) return sendJson(res, 400, { error: 'a valid http(s) URL is required' });
          } else if (tool === 'waitlist') {
            if (body.url && !isValidUrl(body.url)) return sendJson(res, 400, { error: 'a valid http(s) URL is required' });
          } else {
            if (!body.targetId) return sendJson(res, 400, { error: 'targetId is required for ' + tool + ' links' });
            target = catalogTarget(tool, body.targetId);
            if (!target) return sendJson(res, 400, { error: 'unknown ' + tool + ' target: ' + body.targetId });
            if (tool === 'product') { productName = target.name; price = target.price; }
          }
          if (body.showFrom && body.showUntil && body.showFrom > body.showUntil) return sendJson(res, 400, { error: 'showFrom must be before showUntil' });
          const link = {
            id: nextLinkId++, type: body.type, tool,
            targetId: tool === 'external' || tool === 'waitlist' ? null : body.targetId,
            title: String(body.title).trim(),
            url: body.url ? String(body.url).trim() : null, icon: String(body.icon || '').trim(),
            active: body.active !== false,
            order: profile.links.length,
            showFrom: body.showFrom || null, showUntil: body.showUntil || null,
            productName, price,
            slots: body.type === 'booking' ? seedSlots() : undefined,
            clicks: 0, createdAt: new Date().toISOString(),
          };
          profile.links.push(link);
          return sendJson(res, 201, publicLink(link));
        }

        // Reorder links
        if (parts.length === 5 && linkId === 'order' && method === 'PUT') {
          const body = await readBody(req);
          const ids = body.ids;
          if (!Array.isArray(ids) || ids.length !== profile.links.length) return sendJson(res, 400, { error: 'ids must list every link id exactly once' });
          const seen = new Set(ids.map(String));
          if (seen.size !== ids.length || !profile.links.every((l) => seen.has(String(l.id)))) return sendJson(res, 400, { error: 'ids must list every link id exactly once' });
          ids.forEach((id, i) => { findLink(profile, id).order = i; });
          return sendJson(res, 200, [...profile.links].sort((a, b) => a.order - b.order).map(publicLink));
        }

        const link = findLink(profile, linkId);
        if (!link) return sendJson(res, 404, { error: 'link not found' });

        // Single link read / update / delete
        if (parts.length === 5) {
          if (method === 'GET') return sendJson(res, 200, publicLink(link));
          if (method === 'PUT') {
            const body = await readBody(req);
            if (body.title !== undefined) {
              if (!String(body.title).trim()) return sendJson(res, 400, { error: 'title cannot be empty' });
              link.title = String(body.title).trim();
            }
            if (body.url !== undefined) {
              if (!isValidUrl(body.url)) return sendJson(res, 400, { error: 'a valid http(s) URL is required' });
              link.url = String(body.url).trim();
            }
            if (body.icon !== undefined) link.icon = String(body.icon).trim();
            if (body.active !== undefined) link.active = !!body.active;
            if (body.showFrom !== undefined) link.showFrom = body.showFrom || null;
            if (body.showUntil !== undefined) link.showUntil = body.showUntil || null;
            if (body.showFrom && body.showUntil && body.showFrom > body.showUntil) return sendJson(res, 400, { error: 'showFrom must be before showUntil' });
            if (body.productName !== undefined) link.productName = String(body.productName).trim();
            if (body.price !== undefined) {
              if (isNaN(Number(body.price)) || Number(body.price) < 0) return sendJson(res, 400, { error: 'a valid test price is required' });
              link.price = Number(body.price);
            }
            if (body.targetId !== undefined) {
              const t = link.tool || toolForType(link.type);
              if (t === 'external' || t === 'waitlist') return sendJson(res, 400, { error: 'this link type has no tool target' });
              if (!catalogTarget(t, body.targetId)) return sendJson(res, 400, { error: 'unknown ' + t + ' target: ' + body.targetId });
              link.targetId = body.targetId;
              if (t === 'product') { const tgt = catalogTarget(t, body.targetId); link.productName = tgt.name; link.price = tgt.price; }
            }
            return sendJson(res, 200, publicLink(link));
          }
          if (method === 'DELETE') {
            profile.links = profile.links.filter((l) => l !== link);
            profile.links.forEach((l, i) => { l.order = i; });
            return sendJson(res, 200, { ok: true, deleted: link.id });
          }
        }

        // Waitlist signup + list
        if (parts.length === 6 && parts[5] === 'waitlist') {
          if (link.type !== 'waitlist') return sendJson(res, 400, { error: 'link is not a waitlist link' });
          if (method === 'GET') return sendJson(res, 200, profile.waitlist.filter((w) => w.linkId === link.id));
          if (method === 'POST') {
            const body = await readBody(req);
            const name = String(body.name || '').trim();
            const email = String(body.email || '').trim().toLowerCase();
            if (!name) return sendJson(res, 400, { error: 'name is required' });
            if (!isValidEmail(email)) return sendJson(res, 400, { error: 'a valid email is required' });
            if (profile.waitlist.some((w) => w.linkId === link.id && w.email === email)) return sendJson(res, 409, { error: 'email already on the waitlist' });
            const entry = { id: nextEntryId++, linkId: link.id, name, email, at: new Date().toISOString() };
            profile.waitlist.push(entry);
            return sendJson(res, 201, entry);
          }
        }

        // Booking: list slots / make a test booking
        if (parts.length === 6 && parts[5] === 'book') {
          if (link.type !== 'booking') return sendJson(res, 400, { error: 'link is not a booking link' });
          if (method === 'GET') return sendJson(res, 200, link.slots);
          if (method === 'POST') {
            const body = await readBody(req);
            const name = String(body.name || '').trim();
            const email = String(body.email || '').trim().toLowerCase();
            if (!name) return sendJson(res, 400, { error: 'name is required' });
            if (!isValidEmail(email)) return sendJson(res, 400, { error: 'a valid email is required' });
            const slot = (link.slots || []).find((s) => s.id === body.slotId);
            if (!slot) return sendJson(res, 400, { error: 'unknown slot' });
            if (slot.taken) return sendJson(res, 409, { error: 'slot already booked' });
            slot.taken = true;
            const booking = { id: nextEntryId++, linkId: link.id, slotId: slot.id, slotLabel: slot.label, name, email, at: new Date().toISOString(), testMode: true };
            profile.bookings.push(booking);
            return sendJson(res, 201, booking);
          }
        }
        if (parts.length === 6 && parts[5] === 'bookings' && method === 'GET') {
          if (link.type !== 'booking') return sendJson(res, 400, { error: 'link is not a booking link' });
          return sendJson(res, 200, profile.bookings.filter((b) => b.linkId === link.id));
        }

        // Test checkout for a product link (#22 flow, test mode only:
        // records a test order, never a real charge).
        if (parts.length === 6 && parts[5] === 'checkout' && method === 'POST') {
          if (link.type !== 'product') return sendJson(res, 400, { error: 'link is not a product link' });
          const target = catalogTarget('product', link.targetId);
          if (!target) return sendJson(res, 410, { error: 'linked product no longer exists' });
          const order = {
            orderId: 'TEST-' + String(nextEntryId++).padStart(4, '0'),
            linkId: link.id, productId: target.id, productName: target.name,
            total: target.price, charged: 0, currency: 'USD',
            status: 'test-only', at: new Date().toISOString(),
          };
          profile.orders = profile.orders || [];
          profile.orders.push(order);
          return sendJson(res, 201, order);
        }
      }
    }

    // Static UI
    if (method === 'GET' && serveStatic(req, res, url.pathname)) return;

    return sendJson(res, 404, { error: 'not found' });
  } catch (e) {
    if (e instanceof SyntaxError) return sendJson(res, 400, { error: 'invalid JSON body' });
    console.error(e);
    return sendJson(res, 500, { error: 'server error' });
  }
});

server.listen(PORT, () => {
  console.log(`Plugin Harbor Link-in-Bio (#28) on http://localhost:${PORT}`);
});
