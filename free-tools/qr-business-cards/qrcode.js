// Plugin Harbor — QR Code encoder (written in-house, zero dependencies)
// Byte-mode QR Code, error correction level M, versions 1–10, auto-sized.
// Implements ISO/IEC 18004: Reed–Solomon ECC over GF(256), BCH format and
// version information, all 8 masks with penalty scoring. No paid service,
// no external library — the code in this file IS the encoder.
// Verified against an independent decoder (jsQR) — see TEST-LOG.md.
'use strict';

// ---- Static tables (ISO/IEC 18004) -----------------------------------------
const TOTAL_CODEWORDS = [0, 26, 44, 70, 100, 134, 172, 196, 242, 292, 346];
// Error-correction codewords per block, level M:
const ECC_PER_BLOCK_M = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26];
// Number of error-correction blocks, level M:
const NUM_BLOCKS_M = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5];
// Alignment pattern centre coordinates (versions 1–10):
const ALIGNMENT_POS = [
  [],
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
];

// ---- GF(256) arithmetic (primitive polynomial 0x11D) ------------------------
const EXP = new Array(512);
const LOG = new Array(256);
(function initGf() {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11D;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
})();
function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return EXP[LOG[a] + LOG[b]];
}

// Reed–Solomon generator polynomial of given degree (coefficients, highest first).
function reedSolomonGenerator(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];                    // multiply by x
      next[j + 1] ^= gfMul(poly[j], EXP[i]); // multiply by alpha^i
    }
    poly = next;
  }
  return poly;
}

// ECC bytes for one block of data bytes.
function reedSolomonComputeDivisor(data, degree) {
  const gen = reedSolomonGenerator(degree);
  const result = new Array(degree).fill(0);
  for (const b of data) {
    const factor = b ^ result.shift();
    result.push(0);
    // gen[0] is the leading 1 (implicit); use gen[1..degree].
    for (let i = 0; i < degree; i++) result[i] ^= gfMul(gen[i + 1], factor);
  }
  return result;
}

// ---- Bit buffer --------------------------------------------------------------
class BitBuffer {
  constructor() { this.bits = []; }
  put(value, length) {
    for (let i = length - 1; i >= 0; i--) this.bits.push((value >>> i) & 1);
  }
  get length() { return this.bits.length; }
  toBytes() {
    const out = [];
    for (let i = 0; i < this.bits.length; i += 8) {
      let b = 0;
      for (let j = 0; j < 8; j++) b = (b << 1) | (this.bits[i + j] || 0);
      out.push(b);
    }
    return out;
  }
}

// ---- Version selection -------------------------------------------------------
function dataCodewords(version) {
  return TOTAL_CODEWORDS[version] - ECC_PER_BLOCK_M[version] * NUM_BLOCKS_M[version];
}
function pickVersion(byteLen) {
  for (let v = 1; v <= 10; v++) {
    const ccBits = v <= 9 ? 8 : 16;
    const capacity = Math.floor((dataCodewords(v) * 8 - 4 - ccBits) / 8);
    if (byteLen <= capacity) return v;
  }
  throw new Error('Text too long for a version 10-M QR code (' + byteLen + ' bytes)');
}

// ---- Format / version information (computed, not tabled) ---------------------
function formatInfoBits(mask) {
  // EC level M indicator = 00, then 3 mask bits.
  let data = mask; // 5 bits: 00 + mask
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >> 9) * 0x537);
  return ((data << 10) | rem) ^ 0x5412; // 15 bits
}
function versionInfoBits(version) {
  let rem = version;
  for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >> 11) * 0x1F25);
  return (version << 12) | rem; // 18 bits
}

// ---- Mask patterns -----------------------------------------------------------
function maskBit(mask, r, c) {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2 + (r * c) % 3) === 0;
    case 6: return (((r * c) % 2 + (r * c) % 3) % 2) === 0;
    case 7: return (((r + c) % 2 + (r * c) % 3) % 2) === 0;
    default: throw new Error('bad mask ' + mask);
  }
}

// ---- Main encoder ------------------------------------------------------------
function encodeQR(text) {
  const data = Buffer.from(text, 'utf8');
  const version = pickVersion(data.length);
  const size = version * 4 + 17;
  const eccLen = ECC_PER_BLOCK_M[version];
  const numBlocks = NUM_BLOCKS_M[version];
  const totalDataCw = dataCodewords(version);

  // 1. Build the data bit stream (byte mode: 0100).
  const bb = new BitBuffer();
  bb.put(0b0100, 4);
  bb.put(data.length, version <= 9 ? 8 : 16);
  for (const b of data) bb.put(b, 8);
  // Terminator (up to 4 zero bits), pad to a byte, then 0xEC/0x11 pads.
  const capacityBits = totalDataCw * 8;
  bb.put(0, Math.min(4, capacityBits - bb.length));
  while (bb.length % 8 !== 0) bb.put(0, 1);
  const dataBytes = bb.toBytes();
  // Pad bytes always start with 0xEC, then alternate 0x11 / 0xEC.
  let pad = 0;
  for (let i = dataBytes.length; i < totalDataCw; i++) {
    dataBytes.push(pad++ % 2 === 0 ? 0xEC : 0x11);
  }

  // 2. Split into blocks, compute ECC, interleave.
  const shortLen = Math.floor(totalDataCw / numBlocks);
  const shortBlocks = numBlocks - (totalDataCw % numBlocks); // blocks with shortLen
  const blocks = [];
  let offset = 0;
  for (let i = 0; i < numBlocks; i++) {
    const len = i < shortBlocks ? shortLen : shortLen + 1;
    const blockData = dataBytes.slice(offset, offset + len);
    offset += len;
    blocks.push({ data: blockData, ecc: reedSolomonComputeDivisor(blockData, eccLen) });
  }
  const interleaved = [];
  for (let i = 0; i < shortLen + 1; i++) {
    for (const blk of blocks) if (i < blk.data.length) interleaved.push(blk.data[i]);
  }
  for (let i = 0; i < eccLen; i++) {
    for (const blk of blocks) interleaved.push(blk.ecc[i]);
  }
  const bits = [];
  for (const b of interleaved) for (let i = 7; i >= 0; i--) bits.push((b >>> i) & 1);
  // Remainder bits (versions 2–6 need 7).
  const remainderBits = [0, 0, 7, 7, 7, 7, 7, 0, 0, 0, 0][version];
  for (let i = 0; i < remainderBits; i++) bits.push(0);

  // 3. Function patterns.
  const modules = Array.from({ length: size }, () => new Array(size).fill(false));
  const isFunction = Array.from({ length: size }, () => new Array(size).fill(false));
  function setFunc(r, c, dark) {
    modules[r][c] = dark;
    isFunction[r][c] = true;
  }
  function drawFinder(cx, cy) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const r = cy + dy, c = cx + dx;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const dist = Math.max(Math.abs(dx), Math.abs(dy));
        setFunc(r, c, dist !== 2 && dist !== 4);
      }
    }
  }
  function drawAlignment(cx, cy) {
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        setFunc(cy + dy, cx + dx, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      }
    }
  }
  // Timing patterns FIRST: the finder patterns drawn next overwrite the
  // overlapping cells (row/col 6 inside the 7x7 finders are finder border,
  // not timing). Drawing timing after the finders would corrupt them.
  for (let i = 0; i < size; i++) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }
  drawFinder(3, 3);
  drawFinder(size - 4, 3);
  drawFinder(3, size - 4);
  // Alignment patterns.
  const align = ALIGNMENT_POS[version];
  for (const a of align) {
    for (const b of align) {
      if ((a === 6 && b === 6) || (a === 6 && b === size - 7) || (a === size - 7 && b === 6)) continue;
      drawAlignment(a, b);
    }
  }
  // Reserve format-info areas as function modules — exactly the positions
  // writeFormat() writes (row 8 / column 8, skipping the timing line at
  // row/col 6, which is NOT format info).
  for (let i = 0; i <= 5; i++) {
    setFunc(8, i, false);
    setFunc(i, 8, false);
  }
  setFunc(8, 7, false);
  setFunc(7, 8, false);
  setFunc(8, 8, false);
  for (let i = 0; i < 8; i++) {
    setFunc(8, size - 1 - i, false);
    setFunc(size - 1 - i, 8, false);
  }
  setFunc(size - 8, 8, true); // dark module
  if (version >= 7) {
    for (let i = 0; i < 6; i++) {
      for (let j = 0; j < 3; j++) {
        setFunc(size - 11 + j, i, false);
        setFunc(i, size - 11 + j, false);
      }
    }
  }

  // 4. Place data bits (zigzag, bottom-right, skipping column 6).
  let bitIndex = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const c = right - j;
        const upward = ((right + 1) & 2) === 0;
        const r = upward ? size - 1 - vert : vert;
        if (!isFunction[r][c] && bitIndex < bits.length) {
          modules[r][c] = bits[bitIndex] === 1;
          bitIndex++;
        }
      }
    }
  }

  // 5. Try all 8 masks, keep the lowest penalty.
  function penalty(mods) {
    let score = 0;
    // Rule 1: runs of 5+ same colour in rows and columns.
    for (let r = 0; r < size; r++) {
      let runColor = mods[r][0], runLen = 1;
      for (let c = 1; c <= size; c++) {
        const col = c < size ? mods[r][c] : !runColor;
        if (col === runColor) runLen++;
        else {
          if (runLen >= 5) score += runLen - 2;
          runColor = col; runLen = 1;
        }
      }
    }
    for (let c = 0; c < size; c++) {
      let runColor = mods[0][c], runLen = 1;
      for (let r = 1; r <= size; r++) {
        const row = r < size ? mods[r][c] : !runColor;
        if (row === runColor) runLen++;
        else {
          if (runLen >= 5) score += runLen - 2;
          runColor = row; runLen = 1;
        }
      }
    }
    // Rule 2: 2x2 blocks of one colour.
    for (let r = 0; r < size - 1; r++) {
      for (let c = 0; c < size - 1; c++) {
        const v = mods[r][c];
        if (v === mods[r][c + 1] && v === mods[r + 1][c] && v === mods[r + 1][c + 1]) score += 3;
      }
    }
    // Rule 3: finder-like pattern 1011101 with 4 light modules on either side.
    function finderLike(line) {
      let s = 0;
      for (let i = 0; i + 11 <= line.length; i++) {
        const seg = line.slice(i, i + 11).map((v) => (v ? '1' : '0')).join('');
        if (seg === '00001011101' || seg === '10111010000') s += 40;
      }
      return s;
    }
    for (let r = 0; r < size; r++) score += finderLike(mods[r]);
    for (let c = 0; c < size; c++) score += finderLike(mods.map((row) => row[c]));
    // Rule 4: dark-module proportion.
    let dark = 0;
    for (const row of mods) for (const v of row) if (v) dark++;
    const percent = (dark * 100) / (size * size);
    score += Math.floor(Math.abs(percent - 50) / 5) * 10;
    return score;
  }

  function writeFormat(mods, mask) {
    const bits15 = formatInfoBits(mask);
    const bit = (i) => ((bits15 >>> i) & 1) === 1;
    // First copy (spec order, MSB at (8,0)): (0..5, 8) = bits 0..5,
    // (7,8) = bit 6, (8,8) = bit 7, (8,7) = bit 8, (8, 5..0) = bits 9..14.
    for (let i = 0; i <= 5; i++) mods[i][8] = bit(i);
    mods[7][8] = bit(6);
    mods[8][8] = bit(7);
    mods[8][7] = bit(8);
    for (let i = 9; i < 15; i++) mods[8][14 - i] = bit(i);
    // Second copy: row 8, cols size-1..size-8 = bits 0..7;
    // col 8, rows size-7..size-1 = bits 8..14.
    for (let i = 0; i < 8; i++) mods[8][size - i - 1] = bit(i);
    for (let i = 8; i < 15; i++) mods[size - 15 + i][8] = bit(i);
  }

  function writeVersion(mods) {
    if (version < 7) return;
    const bits18 = versionInfoBits(version);
    for (let i = 0; i < 18; i++) {
      const bit = ((bits18 >>> i) & 1) === 1;
      const a = size - 11 + (i % 3); // row for bottom-left, column for top-right
      const b = Math.floor(i / 3);   // column for bottom-left, row for top-right
      mods[a][b] = bit;              // bottom-left block
      mods[b][a] = bit;              // top-right block
    }
  }

  let bestMask = 0, bestScore = Infinity, bestModules = null;
  for (let mask = 0; mask < 8; mask++) {
    const trial = modules.map((row) => row.slice());
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (!isFunction[r][c] && maskBit(mask, r, c)) trial[r][c] = !trial[r][c];
      }
    }
    writeFormat(trial, mask);
    writeVersion(trial);
    const score = penalty(trial);
    if (score < bestScore) { bestScore = score; bestMask = mask; bestModules = trial; }
  }

  return { version, size, mask: bestMask, modules: bestModules };
}

module.exports = { encodeQR };
