// src/utils/spreadsheetParser.js
// Zero-dependency browser-native CSV & XLSX parser for bulk onboarding
// Extracts columns: name, email, role, courseCode

const VALID_ROLES = new Set(['student', 'teacher', 'co_admin']);

function normalizeHeader(h) {
  return String(h || '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '');
}

function splitCsvLine(line) {
  const result = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export function normalizeOnboardingRows(rawRows) {
  if (!Array.isArray(rawRows) || rawRows.length === 0) return [];
  const headerMap = {};
  const headers = rawRows[0].map(normalizeHeader);
  headers.forEach((h, idx) => {
    if (h === 'name' || h === 'fullname') headerMap.name = idx;
    else if (h === 'email' || h === 'emailaddress') headerMap.email = idx;
    else if (h === 'role') headerMap.role = idx;
    else if (h === 'coursecode' || h === 'course' || h === 'courseid') headerMap.courseCode = idx;
  });

  if (headerMap.email === undefined && headerMap.name === undefined) {
    return [];
  }

  const rows = [];
  for (let r = 1; r < rawRows.length; r++) {
    const cols = rawRows[r] || [];
    const name = String(cols[headerMap.name] ?? '').trim();
    const email = String(cols[headerMap.email] ?? '').trim().toLowerCase();
    const rawRole = String(cols[headerMap.role] ?? 'student')
      .trim()
      .toLowerCase()
      .replace(/[\s-]+/g, '_');
    const role = VALID_ROLES.has(rawRole) ? rawRole : 'student';
    const courseCode = String(cols[headerMap.courseCode] ?? '').trim();

    if (!name && !email) continue;

    const errors = [];
    if (!name) errors.push('Missing name');
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      errors.push('Invalid email');
    }

    rows.push({
      rowNumber: r + 1,
      name,
      email,
      role,
      courseCode,
      valid: errors.length === 0,
      error: errors.join(', '),
    });
  }
  return rows;
}

export function parseCsvText(csvText) {
  const lines = String(csvText || '')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((l) => l.trim().length > 0);
  const rawRows = lines.map(splitCsvLine);
  return normalizeOnboardingRows(rawRows);
}

async function inflateRawBytes(compressedBytes) {
  if (typeof DecompressionStream !== 'undefined') {
    try {
      const ds = new DecompressionStream('deflate-raw');
      const writer = ds.writable.getWriter();
      writer.write(compressedBytes);
      writer.close();
      const buf = await new Response(ds.readable).arrayBuffer();
      return new Uint8Array(buf);
    } catch {
      // Fallback if environment lacks deflate-raw support
    }
  }
  throw new Error('Browser DecompressionStream("deflate-raw") unavailable for compressed XLSX.');
}

/**
 * Reads ZIP entries (supports stored method 0 and deflated method 8)
 */
async function extractZipEntries(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);
  const view = new DataView(arrayBuffer);
  const decoder = new TextDecoder('utf-8');
  const entries = {};

  // Locate End of Central Directory (0x06054b50)
  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }

  if (eocdOffset !== -1) {
    const cdSize = view.getUint32(eocdOffset + 12, true);
    const cdOffset = view.getUint32(eocdOffset + 16, true);
    let ptr = cdOffset;
    while (ptr < cdOffset + cdSize && ptr + 46 <= bytes.length) {
      if (view.getUint32(ptr, true) !== 0x02014b50) break;
      const compressionMethod = view.getUint16(ptr + 10, true);
      const compressedSize = view.getUint32(ptr + 20, true);
      const fileNameLen = view.getUint16(ptr + 28, true);
      const extraLen = view.getUint16(ptr + 30, true);
      const commentLen = view.getUint16(ptr + 32, true);
      const localHeaderOffset = view.getUint32(ptr + 42, true);
      const fileName = decoder.decode(bytes.slice(ptr + 46, ptr + 46 + fileNameLen));

      if (view.getUint32(localHeaderOffset, true) === 0x04034b50) {
        const lhNameLen = view.getUint16(localHeaderOffset + 26, true);
        const lhExtraLen = view.getUint16(localHeaderOffset + 28, true);
        const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
        const rawSlice = bytes.slice(dataStart, dataStart + compressedSize);
        if (compressionMethod === 0) {
          entries[fileName] = decoder.decode(rawSlice);
        } else if (compressionMethod === 8) {
          const inflated = await inflateRawBytes(rawSlice);
          entries[fileName] = decoder.decode(inflated);
        }
      }
      ptr += 46 + fileNameLen + extraLen + commentLen;
    }
  }
  return entries;
}

function colLettersToIndex(ref) {
  const match = String(ref || '').match(/^([A-Z]+)/i);
  if (!match) return 0;
  const letters = match[1].toUpperCase();
  let idx = 0;
  for (let i = 0; i < letters.length; i++) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return idx - 1;
}

function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function parseSharedStringsXml(xml) {
  if (!xml) return [];
  const strings = [];
  const siRegex = /<si\b[^>]*>([\s\S]*?)<\/si>/gi;
  let siMatch;
  while ((siMatch = siRegex.exec(xml)) !== null) {
    const tRegex = /<t\b[^>]*>([\s\S]*?)<\/t>/gi;
    let combined = '';
    let tMatch;
    while ((tMatch = tRegex.exec(siMatch[1])) !== null) {
      combined += decodeXmlEntities(tMatch[1]);
    }
    strings.push(combined);
  }
  return strings;
}

function parseWorksheetXml(sheetXml, sharedStrings = []) {
  if (!sheetXml) return [];
  const rows = [];
  const rowRegex = /<row\b[^>]*>([\s\S]*?)<\/row>/gi;
  let rowMatch;
  while ((rowMatch = rowRegex.exec(sheetXml)) !== null) {
    const rowArr = [];
    const cellRegex = /<c\b([^>]*)>([\s\S]*?)<\/c>/gi;
    let cellMatch;
    while ((cellMatch = cellRegex.exec(rowMatch[1])) !== null) {
      const attrs = cellMatch[1];
      const inner = cellMatch[2];
      const refMatch = attrs.match(/\br="([^"]+)"/i);
      const typeMatch = attrs.match(/\bt="([^"]+)"/i);
      const colIdx = refMatch ? colLettersToIndex(refMatch[1]) : rowArr.length;
      const cellType = typeMatch ? typeMatch[1] : '';

      let value = '';
      if (cellType === 'inlineStr') {
        const tMatch = inner.match(/<t\b[^>]*>([\s\S]*?)<\/t>/i);
        value = tMatch ? decodeXmlEntities(tMatch[1]) : '';
      } else {
        const vMatch = inner.match(/<v\b[^>]*>([\s\S]*?)<\/v>/i);
        const rawVal = vMatch ? decodeXmlEntities(vMatch[1]) : '';
        if (cellType === 's') {
          const ssIdx = Number(rawVal);
          value = sharedStrings[ssIdx] ?? '';
        } else {
          value = rawVal;
        }
      }
      rowArr[colIdx] = value;
    }
    if (rowArr.length > 0) rows.push(rowArr);
  }
  return rows;
}

export async function parseXlsxBuffer(arrayBuffer) {
  const entries = await extractZipEntries(arrayBuffer);
  const sharedStringsXml = entries['xl/sharedStrings.xml'] || '';
  const sheetXml =
    entries['xl/worksheets/sheet1.xml'] ||
    entries[Object.keys(entries).find((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))] ||
    '';

  if (!sheetXml) {
    throw new Error('Could not locate worksheet XML inside .xlsx archive.');
  }

  const sharedStrings = parseSharedStringsXml(sharedStringsXml);
  const rawRows = parseWorksheetXml(sheetXml, sharedStrings);
  return normalizeOnboardingRows(rawRows);
}

export async function parseSpreadsheetFile(file) {
  const fileName = String(file?.name || '').toLowerCase();
  if (fileName.endsWith('.csv')) {
    const text =
      typeof file.text === 'function'
        ? await file.text()
        : new TextDecoder('utf-8').decode(await file.arrayBuffer());
    return parseCsvText(text);
  }
  if (fileName.endsWith('.xlsx')) {
    const buf = await file.arrayBuffer();
    return parseXlsxBuffer(buf);
  }
  throw new Error('Unsupported file format. Please upload a .csv or .xlsx file.');
}
