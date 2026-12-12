// Plugin Harbor — Harbor Waves Audio Player (plugin #140)
// FREE freebie in the freebie corner: a simple drop-in audio player for
// posts and pages — play/pause, seek, volume, playlist. Free to use,
// no trial, no paywall, no account needed.
// Standalone core service, zero dependencies, Node >= 18.
// HONESTY: the seeded tracks are demo titles with a synthesized tone
// preview in the browser (Web Audio, generated in the page — no audio
// files are shipped and no copyrighted music is included). The server
// is the playlist + playback-state machine: it tracks which track is
// loaded, where playback is, and the volume — it does not stream music.
// Storage is in-memory only; the playlist vanishes on restart. No auth
// yet — anyone reaching the port can call the API (demo only). No
// prices, no buy buttons, no billing. Free forever.
// Plugin Harbor is kept fully separate from Zora — no Zora account,
// coin, or post is involved in this build.
const http = require('http');
const fs = require('fs');
const path = require('path');
const PORT = process.env.PORT || 8204;
const PLUGIN = 'plugin-harbor-harbor-waves-audio-player';
let seq = { track: 4 };
function nowIso() { return new Date().toISOString(); }
const tracks = [
  { id: 'trk-1', title: 'Morning Harbor', artist: 'Harbor Waves (demo)', durationSeconds: 120, toneHz: 440, addedAt: nowIso() },
  { id: 'trk-2', title: 'Gentle Tide', artist: 'Harbor Waves (demo)', durationSeconds: 95, toneHz: 523, addedAt: nowIso() },
  { id: 'trk-3', title: 'Evening Light', artist: 'Harbor Waves (demo)', durationSeconds: 150, toneHz: 392, addedAt: nowIso() },
];
const state = { currentTrackId: 'trk-1', playing: false, positionSeconds: 0, volume: 80, startedAt: null, updatedAt: nowIso() };
function findTrack(id) { return tracks.find(t => t.id === id); }
function currentTrack() { return findTrack(state.currentTrackId) || null; }
function effectivePosition() {
  if (!state.playing || !state.startedAt) return state.positionSeconds;
  const t = currentTrack(); if (!t) return state.positionSeconds;
  return Math.min(t.durationSeconds, state.positionSeconds + (Date.now() - new Date(state.startedAt).getTime()) / 1000);
}
function snapshot() {
  const t = currentTrack();
  const pos = effectivePosition();
  if (t && pos >= t.durationSeconds) { state.playing = false; state.positionSeconds = t.durationSeconds; state.startedAt = null; }
  return { currentTrackId: state.currentTrackId, track: t, playing: state.playing, positionSeconds: Math.round((t && state.playing ? effectivePosition() : state.positionSeconds) * 10) / 10, volume: state.volume, free: true, };
}
function json(res, code, obj) { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); }
function readBody(req) { return new Promise((resolve) => { let data = ''; req.on('data', ch => { data += ch; if (data.length > 1e6) req.destroy(); }); req.on('end', () => { try { resolve(data ? JSON.parse(data) : {}); } catch { resolve({ __badJson: true }); } }); }); }
const PUBLIC_DIR = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
function serveStatic(req, res) { let p = req.url.split('?')[0]; if (p === '/') p = '/index.html'; const file = path.join(PUBLIC_DIR, p); if (!file.startsWith(PUBLIC_DIR)) return json(res, 403, { error: 'forbidden' }); fs.readFile(file, (err, data) => { if (err) return json(res, 404, { error: 'not_found' }); res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' }); res.end(data); }); }
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost'); const p = url.pathname; const m = req.method;
  if (!p.startsWith('/api/')) return serveStatic(req, res);
  const body = (m === 'POST' || m === 'PATCH') ? await readBody(req) : {};
  if (body.__badJson) return json(res, 400, { error: 'bad_json' });
  if (m === 'GET' && p === '/api/health') return json(res, 200, { ok: true, plugin: PLUGIN, version: '0.1.0-demo', free: true, demoDataOnly: true });
  if (m === 'GET' && p === '/api/config') return json(res, 200, { free: true, maxVolume: 100, preview: 'synthesized tone in the browser, no audio files shipped, no copyrighted music', safety: 'Free freebie: no trial, no paywall, no billing.' });
  if (m === 'GET' && p === '/api/state') return json(res, 200, snapshot());
  if (p === '/api/tracks' && m === 'GET') return json(res, 200, tracks);
  if (p === '/api/tracks' && m === 'POST') {
    if (!body.title) return json(res, 400, { error: 'title_required' });
    if (!Number.isInteger(body.durationSeconds) || body.durationSeconds < 5 || body.durationSeconds > 3600) return json(res, 400, { error: 'duration_must_be_5_to_3600_seconds' });
    if (body.toneHz !== undefined && (!Number.isInteger(body.toneHz) || body.toneHz < 50 || body.toneHz > 2000)) return json(res, 400, { error: 'tone_must_be_50_to_2000_hz' });
    const t = { id: 'trk-' + (seq.track++), title: body.title, artist: body.artist || 'Harbor Waves (demo)', durationSeconds: body.durationSeconds, toneHz: body.toneHz || 440, addedAt: nowIso() };
    tracks.push(t); return json(res, 201, t);
  }
  const tm = p.match(/^\/api\/tracks\/(trk-[\w-]+)$/);
  if (tm && m === 'GET') { const t = findTrack(tm[1]); return t ? json(res, 200, t) : json(res, 404, { error: 'track_not_found' }); }
  if (tm && m === 'DELETE') {
    const i = tracks.findIndex(t => t.id === tm[1]); if (i < 0) return json(res, 404, { error: 'track_not_found' });
    if (tracks.length <= 1) return json(res, 409, { error: 'cannot_delete_last_track' });
    const removed = tracks.splice(i, 1)[0];
    if (state.currentTrackId === removed.id) { state.currentTrackId = tracks[0].id; state.playing = false; state.positionSeconds = 0; state.startedAt = null; }
    return json(res, 200, { deleted: removed.id, currentTrackId: state.currentTrackId });
  }
  if (p === '/api/tracks/reorder' && m === 'POST') {
    if (!Array.isArray(body.order) || body.order.length !== tracks.length || new Set(body.order).size !== tracks.length || !body.order.every(id => findTrack(id))) return json(res, 400, { error: 'order_must_list_every_track_once' });
    tracks.sort((a, b) => body.order.indexOf(a.id) - body.order.indexOf(b.id));
    return json(res, 200, tracks);
  }
  if (p === '/api/player/play' && m === 'POST') {
    if (body.trackId) { if (!findTrack(body.trackId)) return json(res, 404, { error: 'track_not_found' }); if (state.currentTrackId !== body.trackId) { state.currentTrackId = body.trackId; state.positionSeconds = 0; } }
    if (!currentTrack()) return json(res, 404, { error: 'track_not_found' });
    if (state.playing) return json(res, 409, { error: 'already_playing' });
    const t = currentTrack();
    if (state.positionSeconds >= t.durationSeconds) state.positionSeconds = 0;
    state.playing = true; state.startedAt = new Date().toISOString(); state.updatedAt = nowIso(); return json(res, 200, snapshot());
  }
  if (p === '/api/player/pause' && m === 'POST') {
    if (!state.playing) return json(res, 409, { error: 'not_playing' });
    state.positionSeconds = effectivePosition(); state.playing = false; state.startedAt = null; state.updatedAt = nowIso(); return json(res, 200, snapshot());
  }
  if (p === '/api/player/seek' && m === 'POST') {
    const t = currentTrack(); if (!t) return json(res, 404, { error: 'track_not_found' });
    if (typeof body.positionSeconds !== 'number' || body.positionSeconds < 0 || body.positionSeconds > t.durationSeconds) return json(res, 400, { error: 'position_out_of_range' });
    state.positionSeconds = body.positionSeconds; if (state.playing) state.startedAt = new Date().toISOString(); state.updatedAt = nowIso(); return json(res, 200, snapshot());
  }
  if (p === '/api/player/volume' && m === 'POST') {
    if (!Number.isInteger(body.volume) || body.volume < 0 || body.volume > 100) return json(res, 400, { error: 'volume_must_be_0_to_100' });
    state.volume = body.volume; state.updatedAt = nowIso(); return json(res, 200, snapshot());
  }
  if (p === '/api/player/next' && m === 'POST') {
    const i = tracks.findIndex(t => t.id === state.currentTrackId); const next = tracks[(i + 1) % tracks.length];
    state.currentTrackId = next.id; state.positionSeconds = 0; state.playing = false; state.startedAt = null; state.updatedAt = nowIso(); return json(res, 200, snapshot());
  }
  if (p === '/api/player/previous' && m === 'POST') {
    const i = tracks.findIndex(t => t.id === state.currentTrackId); const prev = tracks[(i - 1 + tracks.length) % tracks.length];
    state.currentTrackId = prev.id; state.positionSeconds = 0; state.playing = false; state.startedAt = null; state.updatedAt = nowIso(); return json(res, 200, snapshot());
  }
  if (p === '/api/player/stop' && m === 'POST') { state.playing = false; state.positionSeconds = 0; state.startedAt = null; state.updatedAt = nowIso(); return json(res, 200, snapshot()); }
  return json(res, 404, { error: 'not_found' });
});
server.listen(PORT, () => console.log(PLUGIN + ' listening on ' + PORT));
