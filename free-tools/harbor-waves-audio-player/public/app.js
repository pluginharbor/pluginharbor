let ctx = null, osc = null, gainNode = null;
async function api(path, opts) { const r = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...(opts || {}) }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {} return { status: r.status, body: j }; }
function esc(s) { return String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
function fmt(s) { s = Math.round(s); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
function startTone(hz, vol) { try { if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)(); if (ctx.state === 'suspended') ctx.resume(); stopTone(); osc = ctx.createOscillator(); gainNode = ctx.createGain(); osc.type = 'sine'; osc.frequency.value = hz; gainNode.gain.value = (vol / 100) * 0.08; osc.connect(gainNode); gainNode.connect(ctx.destination); osc.start(); } catch {} }
function stopTone() { try { if (osc) osc.stop(); } catch {} osc = null; }
async function load() {
  const s = await api('/api/state');
  const st = s.body || {};
  document.getElementById('now-playing').textContent = st.track ? st.track.title + ' — ' + st.track.artist : '—';
  document.getElementById('player-state').textContent = (st.playing ? 'Playing' : 'Paused') + ' · ' + fmt(st.positionSeconds || 0) + (st.track ? ' / ' + fmt(st.track.durationSeconds) : '');
  document.getElementById('seek').max = st.track ? st.track.durationSeconds : 120;
  document.getElementById('seek').value = st.positionSeconds || 0;
  document.getElementById('volume').value = st.volume ?? 80;
  const t = await api('/api/tracks');
  document.getElementById('tracks').innerHTML = (t.body || []).map(x => `<div class="card"><strong>${esc(x.title)}</strong> — ${esc(x.artist)} · ${fmt(x.durationSeconds)}${st.currentTrackId === x.id ? ' · <strong>now loaded</strong>' : ''}<br><span class="muted">${esc(x.id)} · tone ${x.toneHz} Hz</span></div>`).join('');
}
document.getElementById('btn-play').addEventListener('click', async () => { const r = await api('/api/player/play', { method: 'POST', body: JSON.stringify({}) }); if (r.body && r.body.track) startTone(r.body.track.toneHz, r.body.volume); load(); });
document.getElementById('btn-pause').addEventListener('click', async () => { await api('/api/player/pause', { method: 'POST', body: JSON.stringify({}) }); stopTone(); load(); });
document.getElementById('btn-stop').addEventListener('click', async () => { await api('/api/player/stop', { method: 'POST', body: JSON.stringify({}) }); stopTone(); load(); });
document.getElementById('btn-next').addEventListener('click', async () => { await api('/api/player/next', { method: 'POST', body: JSON.stringify({}) }); stopTone(); load(); });
document.getElementById('btn-prev').addEventListener('click', async () => { await api('/api/player/previous', { method: 'POST', body: JSON.stringify({}) }); stopTone(); load(); });
document.getElementById('seek').addEventListener('change', async e => { await api('/api/player/seek', { method: 'POST', body: JSON.stringify({ positionSeconds: Number(e.target.value) }) }); load(); });
document.getElementById('volume').addEventListener('change', async e => { await api('/api/player/volume', { method: 'POST', body: JSON.stringify({ volume: Number(e.target.value) }) }); load(); });
document.getElementById('form-track').addEventListener('submit', async e => { e.preventDefault(); await api('/api/tracks', { method: 'POST', body: JSON.stringify({ title: document.getElementById('trk-title').value, artist: document.getElementById('trk-artist').value, durationSeconds: Number(document.getElementById('trk-duration').value), toneHz: Number(document.getElementById('trk-tone').value) }) }); load(); });
setInterval(load, 5000);
load();
