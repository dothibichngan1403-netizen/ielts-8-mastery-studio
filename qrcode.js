/* -*- coding: utf-8 -*- */
/* Pure offline ISO/IEC 18004 QR Code SVG generator (Byte mode, ECC Level M, Versions 1..10) */
(function (global) {
  "use strict";

  // Galois Field GF(256) with primitive polynomial 0x11d
  const EXP = new Uint8Array(512);
  const LOG = new Uint8Array(256);
  let val = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = val;
    LOG[val] = i;
    val <<= 1;
    if (val & 0x100) val ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return EXP[LOG[a] + LOG[b]];
  }

  function rsGeneratorPoly(deg) {
    let poly = [1];
    for (let i = 0; i < deg; i++) {
      const next = new Array(poly.length + 1).fill(0);
      const factor = EXP[i];
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], factor);
      }
      poly = next;
    }
    return poly;
  }

  function rsEncode(data, ecCount) {
    const gen = rsGeneratorPoly(ecCount);
    const res = new Uint8Array(ecCount);
    for (let i = 0; i < data.length; i++) {
      const coef = data[i] ^ res[0];
      res.copyWithin(0, 1);
      res[ecCount - 1] = 0;
      if (coef !== 0) {
        for (let j = 0; j < ecCount; j++) {
          res[j] ^= gfMul(gen[j + 1], coef);
        }
      }
    }
    return res;
  }

  // Version table for ECC Level M: [totalCodewords, ecPerBlock, g1Blocks, g1Data, g2Blocks, g2Data]
  // Covers byte payloads up to 213 bytes (more than enough for LAN and HTTPS deploy URLs)
  const VER_M = {
    1:  [26,  10, 1, 16, 0, 0],
    2:  [44,  16, 1, 28, 0, 0],
    3:  [70,  26, 1, 44, 0, 0],
    4:  [100, 18, 2, 32, 0, 0],
    5:  [134, 24, 2, 43, 0, 0],
    6:  [172, 16, 4, 27, 0, 0],
    7:  [196, 18, 4, 31, 0, 0],
    8:  [242, 22, 2, 38, 2, 39],
    9:  [292, 22, 3, 36, 2, 37],
    10: [346, 26, 4, 43, 1, 44],
  };

  const ALIGN_POS = {
    1: [],
    2: [6, 18],
    3: [6, 22],
    4: [6, 26],
    5: [6, 30],
    6: [6, 34],
    7: [6, 22, 38],
    8: [6, 24, 42],
    9: [6, 26, 46],
    10: [6, 28, 50],
  };

  function utf8Bytes(str) {
    if (typeof TextEncoder !== "undefined") {
      return Array.from(new TextEncoder().encode(str));
    }
    const out = [];
    for (let i = 0; i < str.length; i++) {
      let c = str.charCodeAt(i);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      else out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
    return out;
  }

  function pickVersion(byteLen) {
    for (let v = 1; v <= 10; v++) {
      const info = VER_M[v];
      const dataCw = info[2] * info[3] + info[4] * info[5];
      const lenBits = v <= 9 ? 8 : 16;
      const totalBits = 4 + lenBits + byteLen * 8;
      if (Math.ceil(totalBits / 8) <= dataCw) return v;
    }
    return 10;
  }

  function buildCodewords(bytes, version) {
    const info = VER_M[version];
    const ecPerBlock = info[1];
    const g1b = info[2], g1d = info[3], g2b = info[4], g2d = info[5];
    const totalDataCw = g1b * g1d + g2b * g2d;

    const bits = [];
    function pushBits(num, len) {
      for (let i = len - 1; i >= 0; i--) bits.push((num >>> i) & 1);
    }

    // Mode 0100 (Byte)
    pushBits(0b0100, 4);
    pushBits(bytes.length, version <= 9 ? 8 : 16);
    for (let i = 0; i < bytes.length; i++) pushBits(bytes[i], 8);

    const maxBits = totalDataCw * 8;
    const term = Math.min(4, maxBits - bits.length);
    pushBits(0, term);
    while (bits.length % 8 !== 0) bits.push(0);

    const data = [];
    for (let i = 0; i < bits.length; i += 8) {
      let b = 0;
      for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
      data.push(b);
    }
    const pads = [0xec, 0x11];
    let p = 0;
    while (data.length < totalDataCw) data.push(pads[p++ % 2]);

    // Split into blocks and compute RS ECC
    const blocks = [];
    const ecBlocks = [];
    let offset = 0;
    for (let i = 0; i < g1b; i++) {
      const slice = data.slice(offset, offset + g1d);
      offset += g1d;
      blocks.push(slice);
      ecBlocks.push(Array.from(rsEncode(slice, ecPerBlock)));
    }
    for (let i = 0; i < g2b; i++) {
      const slice = data.slice(offset, offset + g2d);
      offset += g2d;
      blocks.push(slice);
      ecBlocks.push(Array.from(rsEncode(slice, ecPerBlock)));
    }

    // Interleave data codewords then ECC codewords
    const finalCw = [];
    const maxDataLen = Math.max(g1d, g2d);
    for (let i = 0; i < maxDataLen; i++) {
      for (let b = 0; b < blocks.length; b++) {
        if (i < blocks[b].length) finalCw.push(blocks[b][i]);
      }
    }
    for (let i = 0; i < ecPerBlock; i++) {
      for (let b = 0; b < ecBlocks.length; b++) {
        finalCw.push(ecBlocks[b][i]);
      }
    }
    return finalCw;
  }

  function makeMatrix(size) {
    return Array.from({ length: size }, () => new Int8Array(size).fill(-1));
  }

  function placeFinder(mat, isFunc, r, c) {
    const size = mat.length;
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const rr = r + dr, cc = c + dc;
        if (rr < 0 || cc < 0 || rr >= size || cc >= size) continue;
        const dark =
          dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6 &&
          (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
        mat[rr][cc] = dark ? 1 : 0;
        isFunc[rr][cc] = 1;
      }
    }
  }

  function placeAlignment(mat, isFunc, r, c) {
    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
        mat[r + dr][c + dc] = dark ? 1 : 0;
        isFunc[r + dr][c + dc] = 1;
      }
    }
  }

  function formatBits(mask) {
    // ECC Level M = 00
    const data = (0b00 << 3) | mask;
    let rem = data << 10;
    const poly = 0x537;
    for (let i = 14; i >= 10; i--) {
      if ((rem >>> i) & 1) rem ^= poly << (i - 10);
    }
    return ((data << 10) | rem) ^ 0x5412;
  }

  function versionBits(version) {
    let rem = version << 12;
    const poly = 0x1f25;
    for (let i = 17; i >= 12; i--) {
      if ((rem >>> i) & 1) rem ^= poly << (i - 12);
    }
    return (version << 12) | rem;
  }

  function writeFormat(mat, isFunc, mask) {
    const size = mat.length;
    const bits = formatBits(mask);
    // Top-left around finder
    for (let i = 0; i <= 5; i++) {
      const b = (bits >>> i) & 1;
      mat[8][i] = b; isFunc[8][i] = 1;
    }
    mat[8][7] = (bits >>> 6) & 1; isFunc[8][7] = 1;
    mat[8][8] = (bits >>> 7) & 1; isFunc[8][8] = 1;
    mat[7][8] = (bits >>> 8) & 1; isFunc[7][8] = 1;
    for (let i = 9; i < 15; i++) {
      mat[14 - i][8] = (bits >>> i) & 1;
      isFunc[14 - i][8] = 1;
    }
    // Other two strips
    for (let i = 0; i < 8; i++) {
      mat[size - 1 - i][8] = (bits >>> i) & 1;
      isFunc[size - 1 - i][8] = 1;
    }
    for (let i = 8; i < 15; i++) {
      mat[8][size - 15 + i] = (bits >>> i) & 1;
      isFunc[8][size - 15 + i] = 1;
    }
    // Dark module
    mat[size - 8][8] = 1;
    isFunc[size - 8][8] = 1;
  }

  function writeVersion(mat, isFunc, version) {
    if (version < 7) return;
    const size = mat.length;
    const bits = versionBits(version);
    for (let i = 0; i < 18; i++) {
      const b = (bits >>> i) & 1;
      const a = Math.floor(i / 3);
      const c = (i % 3) + size - 11;
      mat[a][c] = b; isFunc[a][c] = 1;
      mat[c][a] = b; isFunc[c][a] = 1;
    }
  }

  function maskFn(mask, r, c) {
    switch (mask) {
      case 0: return (r + c) % 2 === 0;
      case 1: return r % 2 === 0;
      case 2: return c % 3 === 0;
      case 3: return (r + c) % 3 === 0;
      case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
      case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
      case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
      case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
      default: return false;
    }
  }

  function penaltyScore(mat) {
    const n = mat.length;
    let score = 0;
    // Rule 1: runs >= 5
    for (let r = 0; r < n; r++) {
      let run = 1;
      for (let c = 1; c < n; c++) {
        if (mat[r][c] === mat[r][c - 1]) {
          run++;
          if (run === 5) score += 3;
          else if (run > 5) score += 1;
        } else run = 1;
      }
    }
    for (let c = 0; c < n; c++) {
      let run = 1;
      for (let r = 1; r < n; r++) {
        if (mat[r][c] === mat[r - 1][c]) {
          run++;
          if (run === 5) score += 3;
          else if (run > 5) score += 1;
        } else run = 1;
      }
    }
    // Rule 2: 2x2 blocks
    for (let r = 0; r < n - 1; r++) {
      for (let c = 0; c < n - 1; c++) {
        const v = mat[r][c];
        if (v === mat[r][c + 1] && v === mat[r + 1][c] && v === mat[r + 1][c + 1]) score += 3;
      }
    }
    // Rule 4: dark ratio balance
    let dark = 0;
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (mat[r][c] === 1) dark++;
    const pct = (dark * 100) / (n * n);
    score += Math.floor(Math.abs(pct - 50) / 5) * 10;
    return score;
  }

  function generateMatrix(text) {
    const bytes = utf8Bytes(String(text || "https://localhost"));
    const version = pickVersion(bytes.length);
    const size = version * 4 + 17;
    const base = makeMatrix(size);
    const isFunc = makeMatrix(size);
    for (let r = 0; r < size; r++) isFunc[r].fill(0);

    placeFinder(base, isFunc, 0, 0);
    placeFinder(base, isFunc, 0, size - 7);
    placeFinder(base, isFunc, size - 7, 0);

    const pos = ALIGN_POS[version];
    for (let i = 0; i < pos.length; i++) {
      for (let j = 0; j < pos.length; j++) {
        const r = pos[i], c = pos[j];
        if (isFunc[r][c] === 1) continue;
        placeAlignment(base, isFunc, r, c);
      }
    }

    // Timing patterns
    for (let i = 8; i < size - 8; i++) {
      if (!isFunc[6][i]) { base[6][i] = i % 2 === 0 ? 1 : 0; isFunc[6][i] = 1; }
      if (!isFunc[i][6]) { base[i][6] = i % 2 === 0 ? 1 : 0; isFunc[i][6] = 1; }
    }

    // Reserve format & version cells
    writeFormat(base, isFunc, 0);
    writeVersion(base, isFunc, version);

    // Place data bits in zig-zag order
    const cw = buildCodewords(bytes, version);
    const totalBits = cw.length * 8;
    let bitIdx = 0;
    let upward = true;
    for (let c = size - 1; c > 0; c -= 2) {
      if (c === 6) c--;
      for (let step = 0; step < size; step++) {
        const r = upward ? size - 1 - step : step;
        for (let dx = 0; dx < 2; dx++) {
          const cc = c - dx;
          if (isFunc[r][cc]) continue;
          let bit = 0;
          if (bitIdx < totalBits) {
            bit = (cw[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1;
            bitIdx++;
          }
          base[r][cc] = bit;
        }
      }
      upward = !upward;
    }

    // Evaluate all 8 masks
    let bestMat = null;
    let bestScore = Infinity;
    for (let m = 0; m < 8; m++) {
      const cand = base.map((row) => new Int8Array(row));
      for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
          if (!isFunc[r][c] && maskFn(m, r, c)) cand[r][c] ^= 1;
        }
      }
      writeFormat(cand, makeMatrix(size), m);
      const s = penaltyScore(cand);
      if (s < bestScore) {
        bestScore = s;
        bestMat = cand;
      }
    }
    return bestMat;
  }

  global.renderQRCodeSVG = function (text, sizePx) {
    const px = Number(sizePx) || 220;
    const mat = generateMatrix(text);
    const n = mat.length;
    const quiet = 4;
    const vb = n + quiet * 2;
    let d = "";
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (mat[r][c] === 1) {
          d += "M" + (c + quiet) + "," + (r + quiet) + "h1v1h-1z";
        }
      }
    }
    return (
      '<svg xmlns="http://www.w3.org/2000/svg" width="' + px + '" height="' + px +
      '" viewBox="0 0 ' + vb + " " + vb + '" shape-rendering="crispEdges" role="img" aria-label="Mã QR truy cập">' +
      '<rect width="' + vb + '" height="' + vb + '" fill="#FFFFFF"/>' +
      '<path d="' + d + '" fill="#0B2239"/>' +
      "</svg>"
    );
  };
})(typeof window !== "undefined" ? window : globalThis);
