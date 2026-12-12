// Plugin Harbor — QR Code Digital Business Cards (#18)
// Core service (own core, portable). Zero dependencies, Node >= 18.
// In-memory demo store. NOT production: no auth, no real payments,
// no persistent database. 
//
// What it does: make a digital business card, give it a unique code and a
// real scannable QR code (encoded in-house by qrcode.js — no paid service),
// and a public share page the QR opens. The QR never changes: edit the card
// behind it any time and the printed code still works. Every visit to the
// share page counts as a scan.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { encodeQR } = require('./qrcode');
const { qrToPng, qrToSvg } = require('./qr-image');

const PORT = process.env.PORT || 8089;
const PUBLIC_DIR = path.join(__dirname, 'public');

// ---- Settings ---------------------------------------------------------------
let settings = {
  siteName: 'Plugin Harbor',
  baseUrl: 'http://localhost:8089', // what the QR codes point at
  defaultColor: '#7c4a2d',          // warm harbor brown
};

// ---- In-memory store --------------------------------------------------------
let cards = [];       // { code, name, title, company, tagline, phone, email,
                      //   website, socials:{instagram,linkedin,x}, color,
                      //   createdAt, scans, lastScannedAt }
let scanLog = [];     // { code, at, via } — newest first, capped at 100
const qrCache = new Map(); // code -> { url, modules } (cleared when baseUrl changes)

// ---- Helpers ----------------------------------------------------------------
function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(body);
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
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I/l
function makeCode() {
  let code;
  do {
    code = Array.from({ length: 8 }, () =>
      CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)]).join('');
  } while (cards.some((c) => c.code === code));
  return code;
}
function shareUrl(card) {
  return settings.baseUrl.replace(/\/$/, '') + '/c/' + card.code;
}
function qrFor(card) {
  const url = shareUrl(card);
  const cached = qrCache.get(card.code);
  if (cached && cached.url === url) return cached;
  const encoded = encodeQR(url);
  const entry = { url, ...encoded };
  qrCache.set(card.code, entry);
  return entry;
}
function recordScan(card, via) {
  card.scans += 1;
  card.lastScannedAt = new Date().toISOString();
  scanLog.unshift({ code: card.code, name: card.name, at: card.lastScannedAt, via });
  if (scanLog.length > 100) scanLog.length = 100;
}
function cleanCardInput(body) {
  const s = (v) => (typeof v === 'string' ? v.trim() : '');
  const socials = body.socials || {};
  return {
    name: s(body.name),
    title: s(body.title),
    company: s(body.company),
    tagline: s(body.tagline),
    phone: s(body.phone),
    email: s(body.email),
    website: s(body.website),
    socials: {
      instagram: s(socials.instagram),
      linkedin: s(socials.linkedin),
      x: s(socials.x),
    },
    color: /^#[0-9a-fA-F]{6}$/.test(s(body.color)) ? s(body.color) : settings.defaultColor,
  };
}
function publicCard(card) {
  return { ...card, shareUrl: shareUrl(card) };
}
function vcardFor(card) {
  const parts = card.name.split(/\s+/);
  const first = parts.shift() || '';
  const last = parts.join(' ');
  const lines = [
    'BEGIN:VCARD',
    'VERSION:3.0',
    `N:${last};${first};;;`,
    `FN:${card.name}`,
    card.company ? `ORG:${card.company}` : '',
    card.title ? `TITLE:${card.title}` : '',
    card.phone ? `TEL;TYPE=CELL:${card.phone}` : '',
    card.email ? `EMAIL:${card.email}` : '',
    card.website ? `URL:${card.website}` : '',
    card.tagline ? `NOTE:${card.tagline}` : '',
    'END:VCARD',
  ];
  return lines.filter((l) => l !== '').join('\r\n') + '\r\n';
}
function initials(name) {
  return name.split(/\s+/).map((w) => w[0] || '').join('').slice(0, 2).toUpperCase() || '?';
}

// ---- Public share page (the scan destination) -------------------------------
// Warm and human: the scan should feel like meeting the person, not a link.
function sharePage(card) {
  const color = card.color || settings.defaultColor;
  const ini = initials(card.name);
  const row = (label, href, text) =>
    href ? `<a class="action" href="${esc(href)}"><span>${label}</span><strong>${esc(text)}</strong></a>` : '';
  const socials = [];
  if (card.socials.instagram) socials.push(`<a href="https://instagram.com/${esc(card.socials.instagram.replace(/^@/, ''))}">Instagram · @${esc(card.socials.instagram.replace(/^@/, ''))}</a>`);
  if (card.socials.linkedin) socials.push(`<a href="https://linkedin.com/in/${esc(card.socials.linkedin.replace(/^@/, ''))}">LinkedIn</a>`);
  if (card.socials.x) socials.push(`<a href="https://x.com/${esc(card.socials.x.replace(/^@/, ''))}">X · @${esc(card.socials.x.replace(/^@/, ''))}</a>`);
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(card.name)} — ${esc(settings.siteName)}</title>
<style>
  *{box-sizing:border-box} body{margin:0;font-family:Georgia,'Times New Roman',serif;background:#faf6ef;color:#2b2118;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px}
  .card{background:#fffdf8;border:1px solid #e8dcc8;border-radius:20px;max-width:420px;width:100%;overflow:hidden;box-shadow:0 12px 40px rgba(60,40,20,.12)}
  .band{background:${esc(color)};color:#fff;padding:28px 24px 20px;text-align:center}
  .avatar{width:84px;height:84px;border-radius:50%;background:rgba(255,255,255,.22);border:3px solid rgba(255,255,255,.85);margin:0 auto 12px;display:flex;align-items:center;justify-content:center;font-size:32px;font-weight:bold;letter-spacing:1px}
  h1{margin:0;font-size:28px} .role{margin:6px 0 0;font-size:15px;opacity:.92}
  .company{margin:2px 0 0;font-size:14px;opacity:.8}
  .body{padding:22px 24px 26px;text-align:center}
  .hello{font-style:italic;color:#7c6a55;margin:0 0 18px;font-size:16px}
  .action{display:flex;justify-content:space-between;gap:12px;text-decoration:none;color:#2b2118;background:#f6efe2;border:1px solid #e8dcc8;border-radius:12px;padding:12px 14px;margin:0 0 10px;font-size:15px}
  .action span{color:#8a7a63} .action strong{font-weight:600}
  .save{display:block;background:${esc(color)};color:#fff;text-decoration:none;font-weight:bold;border-radius:12px;padding:14px;margin:16px 0 6px;font-size:16px}
  .socials{margin:14px 0 0;font-size:14px} .socials a{color:${esc(color)};margin:0 8px}
  .foot{margin:18px 0 0;font-size:12px;color:#a08b6f}
</style></head><body>
<main class="card">
  <div class="band"><div class="avatar">${esc(ini)}</div>
    <h1>${esc(card.name)}</h1>
    ${card.title ? `<p class="role">${esc(card.title)}</p>` : ''}
    ${card.company ? `<p class="company">${esc(card.company)}</p>` : ''}
  </div>
  <div class="body">
    <p class="hello">${card.tagline ? esc(card.tagline) : 'Lovely to meet you — here is my card.'}</p>
    ${row('Call', card.phone ? 'tel:' + card.phone.replace(/[^+0-9]/g, '') : '', card.phone)}
    ${row('Email', card.email ? 'mailto:' + card.email : '', card.email)}
    ${row('Visit', card.website || '', card.website)}
    <a class="save" href="/api/cards/${esc(card.code)}/vcard" download>Save contact to my phone</a>
    ${socials.length ? `<p class="socials">${socials.join('')}</p>` : ''}
    <p class="foot">Scanned ${card.scans} time${card.scans === 1 ? '' : 's'} · This card updates — the code stays the same.<br>Made with ${esc(settings.siteName)}</p>
  </div>
</main></body></html>`;
}

// ---- Static files ------------------------------------------------------------
function serveStatic(req, res) {
  let rel = decodeURIComponent(req.url.split('?')[0]);
  if (rel === '/') rel = '/index.html';
  const file = path.join(PUBLIC_DIR, rel);
  if (!file.startsWith(PUBLIC_DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    sendJson(res, 404, { error: 'Not found' });
    return;
  }
  const type = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' }[path.extname(file)] || 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': type });
  fs.createReadStream(file).pipe(res);
}

// ---- Routes ------------------------------------------------------------------
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const parts = url.pathname.split('/').filter(Boolean);

    // Public share page — counts as a scan.
    if (parts[0] === 'c' && parts[1] && req.method === 'GET') {
      const card = cards.find((c) => c.code === parts[1].toUpperCase());
      if (!card) { res.writeHead(404, { 'Content-Type': 'text/html' }); res.end('<h1>Card not found</h1><p>This code does not match a card yet.</p>'); return; }
      recordScan(card, 'share-page');
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(sharePage(card));
      return;
    }

    if (parts[0] === 'api') {
      // Health
      if (parts[1] === 'health' && req.method === 'GET') {
        return sendJson(res, 200, { ok: true, plugin: 'plugin-harbor-qr-cards', version: '0.1.0-demo', cards: cards.length });
      }
      // Settings
      if (parts[1] === 'settings' && req.method === 'GET') return sendJson(res, 200, settings);
      if (parts[1] === 'settings' && req.method === 'PUT') {
        const body = await readBody(req);
        if (typeof body.baseUrl === 'string' && body.baseUrl.trim()) {
          if (body.baseUrl.trim() !== settings.baseUrl) qrCache.clear(); // QRs re-encode to the new base
          settings.baseUrl = body.baseUrl.trim().replace(/\/$/, '');
        }
        if (typeof body.siteName === 'string' && body.siteName.trim()) settings.siteName = body.siteName.trim();
        if (typeof body.defaultColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(body.defaultColor)) settings.defaultColor = body.defaultColor;
        return sendJson(res, 200, settings);
      }
      // Analytics
      if (parts[1] === 'analytics' && req.method === 'GET') {
        const totalScans = cards.reduce((n, c) => n + c.scans, 0);
        const today = new Date().toISOString().slice(0, 10);
        return sendJson(res, 200, {
          totalCards: cards.length,
          totalScans,
          scansToday: scanLog.filter((s) => s.at.slice(0, 10) === today).length,
          topCards: [...cards].sort((a, b) => b.scans - a.scans).slice(0, 10).map(publicCard),
          recentScans: scanLog.slice(0, 20),
        });
      }
      // Cards
      if (parts[1] === 'cards') {
        const code = parts[2] ? parts[2].toUpperCase() : null;
        if (!code && req.method === 'GET') return sendJson(res, 200, cards.map(publicCard));
        if (!code && req.method === 'POST') {
          const body = await readBody(req);
          const data = cleanCardInput(body);
          if (!data.name) return sendJson(res, 400, { error: 'name is required' });
          const card = { ...data, code: makeCode(), createdAt: new Date().toISOString(), scans: 0, lastScannedAt: null };
          cards.push(card);
          return sendJson(res, 201, publicCard(card));
        }
        const card = cards.find((c) => c.code === code);
        if (!card) return sendJson(res, 404, { error: 'Card not found' });
        if (parts[3] === 'qr.svg' && req.method === 'GET') {
          const q = qrFor(card);
          res.writeHead(200, { 'Content-Type': 'image/svg+xml' });
          return res.end(qrToSvg(q.modules, card.color || settings.defaultColor));
        }
        if (parts[3] === 'qr.png' && req.method === 'GET') {
          const q = qrFor(card);
          res.writeHead(200, { 'Content-Type': 'image/png' });
          return res.end(qrToPng(q.modules, 8, 4));
        }
        if (parts[3] === 'vcard' && req.method === 'GET') {
          res.writeHead(200, {
            'Content-Type': 'text/vcard; charset=utf-8',
            'Content-Disposition': `attachment; filename="${card.name.replace(/\s+/g, '-').toLowerCase()}.vcf"`,
          });
          return res.end(vcardFor(card));
        }
        if (parts[3] === 'scan' && req.method === 'POST') {
          recordScan(card, 'api');
          return sendJson(res, 200, { code: card.code, scans: card.scans });
        }
        if (req.method === 'GET') return sendJson(res, 200, publicCard(card));
        if (req.method === 'PUT') {
          const body = await readBody(req);
          const data = cleanCardInput(body);
          if (!data.name) return sendJson(res, 400, { error: 'name is required' });
          Object.assign(card, data); // code, share URL and QR stay the same
          return sendJson(res, 200, publicCard(card));
        }
        if (req.method === 'DELETE') {
          cards = cards.filter((c) => c.code !== code);
          qrCache.delete(code);
          return sendJson(res, 200, { deleted: code });
        }
        return sendJson(res, 405, { error: 'Method not allowed' });
      }
      return sendJson(res, 404, { error: 'Unknown API route' });
    }

    if (req.method === 'GET') return serveStatic(req, res);
    return sendJson(res, 404, { error: 'Not found' });
  } catch (e) {
    console.error(e);
    sendJson(res, 500, { error: e.message });
  }
});

server.listen(PORT, () => console.log(`plugin-harbor-qr-cards on http://localhost:${PORT}`));
