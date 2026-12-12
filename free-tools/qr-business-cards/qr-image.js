// Plugin Harbor — QR image rendering (zero dependencies)
// SVG for the web UI, PNG (via Node's built-in zlib) for downloads and for
// independent verification that the code really scans.
'use strict';
const zlib = require('zlib');

function crc32(buf) {
  let table = crc32.table;
  if (!table) {
    table = crc32.table = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      table[n] = c;
    }
  }
  let c = 0xFFFFFFFF;
  for (const b of buf) c = table[(c ^ b) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

// modules: 2D boolean array. scale: pixels per module. quiet: quiet-zone modules.
function qrToPng(modules, scale = 8, quiet = 4) {
  const size = modules.length;
  const total = size + quiet * 2;
  const w = total * scale;
  const h = w;
  const raw = Buffer.alloc(h * (1 + w));
  for (let y = 0; y < h; y++) {
    raw[y * (1 + w)] = 0; // filter: none
    for (let x = 0; x < w; x++) {
      const mr = Math.floor(y / scale) - quiet;
      const mc = Math.floor(x / scale) - quiet;
      const dark = mr >= 0 && mr < size && mc >= 0 && mc < size && modules[mr][mc];
      raw[y * (1 + w) + 1 + x] = dark ? 0 : 255; // grayscale
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;  // bit depth
  ihdr[9] = 0;  // colour type: grayscale
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
  return png;
}

function qrToSvg(modules, color = '#1a1a2e', scale = 8, quiet = 4) {
  const size = modules.length;
  const total = size + quiet * 2;
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges">`];
  parts.push(`<rect width="${total}" height="${total}" fill="#ffffff"/>`);
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (modules[r][c]) parts.push(`<rect x="${c + quiet}" y="${r + quiet}" width="1" height="1" fill="${color}"/>`);
    }
  }
  parts.push('</svg>');
  return parts.join('');
}

module.exports = { qrToPng, qrToSvg };
