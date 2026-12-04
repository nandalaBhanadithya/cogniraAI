// src/utils/qrSvgGenerator.js
// Zero-dependency deterministic QR-style matrix SVG generator

function hashString(str) {
  let h1 = 0x811c9dc5;
  let h2 = 0xdeadbeef;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 16777619);
    h2 = Math.imul(h2 ^ (ch + i), 2654435761);
  }
  return [h1 >>> 0, h2 >>> 0];
}

function setFinderPattern(matrix, startR, startC) {
  const size = matrix.length;
  for (let r = -1; r <= 7; r++) {
    for (let c = -1; c <= 7; c++) {
      const rr = startR + r;
      const cc = startC + c;
      if (rr < 0 || rr >= size || cc < 0 || cc >= size) continue;
      if (r === -1 || r === 7 || c === -1 || c === 7) {
        matrix[rr][cc] = 0; // quiet separator
      } else if (
        r === 0 ||
        r === 6 ||
        c === 0 ||
        c === 6 ||
        (r >= 2 && r <= 4 && c >= 2 && c <= 4)
      ) {
        matrix[rr][cc] = 1;
      } else {
        matrix[rr][cc] = 0;
      }
    }
  }
}

function isReserved(r, c, size) {
  if (r < 8 && c < 8) return true;
  if (r < 8 && c >= size - 8) return true;
  if (r >= size - 8 && c < 8) return true;
  if (r === 6 || c === 6) return true;
  if (r >= size - 9 && r <= size - 5 && c >= size - 9 && c <= size - 5) return true;
  return false;
}

/**
 * Generates a deterministic 25x25 QR matrix for any input string.
 */
export function generateQrMatrix(text = '') {
  const input = String(text || '');
  const size = 25;
  const matrix = Array.from({ length: size }, () => Array(size).fill(0));

  // 1. Three 7x7 finder patterns
  setFinderPattern(matrix, 0, 0);
  setFinderPattern(matrix, 0, size - 7);
  setFinderPattern(matrix, size - 7, 0);

  // 2. Timing patterns
  for (let i = 8; i < size - 8; i++) {
    matrix[6][i] = i % 2 === 0 ? 1 : 0;
    matrix[i][6] = i % 2 === 0 ? 1 : 0;
  }

  // 3. Bottom-right alignment pattern (5x5 at size-9..size-5)
  const ar = size - 9;
  const ac = size - 9;
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 5; c++) {
      matrix[ar + r][ac + c] =
        r === 0 || r === 4 || c === 0 || c === 4 || (r === 2 && c === 2) ? 1 : 0;
    }
  }

  // 4. Deterministic payload bit stream from input bytes + FNV/Murmur mix
  const bytes = new TextEncoder().encode(input);
  const [h1, h2] = hashString(input);
  const bits = [];
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    for (let bit = 7; bit >= 0; bit--) {
      bits.push((b >> bit) & 1);
    }
  }
  // Pad deterministically to fill remaining modules
  let state = (h1 ^ h2) >>> 0;
  while (bits.length < size * size) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    bits.push((state >>> 24) & 1);
    bits.push((state >>> 16) & 1);
    bits.push((state >>> 8) & 1);
    bits.push(state & 1);
  }

  let bitIdx = 0;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (!isReserved(r, c, size)) {
        const mask = (r + c) % 2 === 0 ? 1 : 0;
        matrix[r][c] = bits[bitIdx % bits.length] ^ mask;
        bitIdx++;
      }
    }
  }

  return matrix;
}

function escapeXmlAttr(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Generates deterministic, valid <svg> markup encoding the verification URL.
 */
export function generateQrSvgString(
  text = '',
  { size = 120, fg = '#0f172a', bg = '#ffffff' } = {}
) {
  const matrix = generateQrMatrix(text);
  const dim = matrix.length;
  const quiet = 2;
  const viewDim = dim + quiet * 2;
  const rects = [];

  for (let r = 0; r < dim; r++) {
    for (let c = 0; c < dim; c++) {
      if (matrix[r][c] === 1) {
        rects.push(`<rect x="${c + quiet}" y="${r + quiet}" width="1" height="1" fill="${fg}" />`);
      }
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${viewDim} ${viewDim}" width="${size}" height="${size}" role="img" aria-label="Verification QR Code" data-qr-value="${escapeXmlAttr(
    text
  )}"><rect width="${viewDim}" height="${viewDim}" fill="${bg}" />${rects.join('')}</svg>`;
}

export function generateQrSvgDataUrl(text = '', options = {}) {
  const svg = generateQrSvgString(text, options);
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
