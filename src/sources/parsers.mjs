import { inflateSync } from 'node:zlib';

const DEFAULT_MAX_BYTES = 1_048_576;

/** @param {Buffer} buffer @param {string} contentType @param {{maxBytes?: number}} [options] */
export function parseDocument(buffer, contentType, { maxBytes = DEFAULT_MAX_BYTES } = {}) {
  if (!Buffer.isBuffer(buffer)) throw new TypeError('document body must be a Buffer');
  if (buffer.byteLength > maxBytes) throw new Error('document is too large');
  const mediaType = contentType.toLowerCase().split(';')[0].trim();
  if (mediaType === 'text/html' || mediaType === 'application/xhtml+xml') return parseHtml(buffer.toString('utf8'));
  if (mediaType === 'text/csv' || mediaType === 'application/csv') return parseCsv(buffer.toString('utf8'));
  if (mediaType === 'application/pdf') return parsePdf(buffer);
  throw new Error('unsupported content type');
}

/** @param {string} html */
function parseHtml(html) {
  const title = decodeEntities(/<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '').replace(/\s+/g, ' ').trim();
  const publishedAt = findDate(html, /<meta[^>]+(?:name|property)=["'](?:date|article:published_time|dc.date)["'][^>]+content=["']([^"']+)/i);
  const dataPeriod = /(?:data period|reporting period)\s*[:\-]?\s*((?:19|20)\d{2}(?:\s*[-–]\s*(?:19|20)?\d{2})?)/i.exec(stripTags(html))?.[1] ?? null;
  const withoutNoise = html.replace(/<(script|style|template|noscript|title)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ');
  const text = decodeEntities(stripTags(withoutNoise)).replace(/[\t\r ]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
  if (!text) throw new Error('document has no extractable text');
  return { title: title || null, contentText: [title, text].filter(Boolean).join('\n'), publishedAt, dataPeriod };
}

/** @param {string} csv */
function parseCsv(csv) {
  const text = csv.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n').map((line) => line.trim()).filter(Boolean).join('\n');
  if (!text) throw new Error('document has no extractable text');
  return { title: null, contentText: text, publishedAt: null, dataPeriod: null };
}

/** @param {Buffer} buffer */
function parsePdf(buffer) {
  const raw = buffer.toString('latin1');
  if (!raw.startsWith('%PDF-')) throw new Error('invalid PDF document');
  const chunks = [];
  const streamPattern = /<<(.*?)>>\s*stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match;
  while ((match = streamPattern.exec(raw))) {
    let content = Buffer.from(match[2], 'latin1');
    if (/\/FlateDecode/.test(match[1])) {
      try { content = inflateSync(content); } catch { continue; }
    }
    const decoded = content.toString('latin1');
    for (const block of decoded.matchAll(/\bBT\b([\s\S]*?)\bET\b/g)) chunks.push(...pdfText(block[1]));
  }
  for (const block of raw.matchAll(/\bBT\b([\s\S]*?)\bET\b/g)) chunks.push(...pdfText(block[1]));
  const contentText = chunks.join(' ').replace(/\s+/g, ' ').trim();
  if (!contentText) throw new Error('PDF has no extractable text');
  return { title: null, contentText, publishedAt: null, dataPeriod: null };
}

/** @param {string} text */
function pdfText(text) {
  const output = [];
  for (const match of text.matchAll(/\(((?:\\.|[^\\)])*)\)\s*Tj|\[((?:[^\]]|\](?!\s*TJ))*)\]\s*TJ/gi)) {
    const literals = match[1] ?? match[2];
    if (match[1] !== undefined) output.push(decodePdfLiteral(match[1]));
    else for (const literal of literals.matchAll(/\(((?:\\.|[^\\)])*)\)/g)) output.push(decodePdfLiteral(literal[1]));
  }
  return output;
}

/** @param {string} literal */
function decodePdfLiteral(literal) {
  return literal.replace(/\\([nrtbf()\\])/g, /** @param {string} _whole @param {string} escape */ (_whole, escape) => ({ n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', '(': '(', ')': ')', '\\': '\\' })[escape] ?? '')
    .replace(/\\([0-7]{1,3})/g, /** @param {string} _whole @param {string} octal */ (_whole, octal) => String.fromCharCode(Number.parseInt(octal, 8)))
    .replace(/\\\r?\n/g, '');
}

/** @param {string} html */
function stripTags(html) { return html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(); }
/** @param {string} value */
function decodeEntities(value) { return value.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, /** @param {string} _whole @param {string} entity */ (_whole, entity) => {
  if (entity[0] === '#') return String.fromCodePoint(entity[1].toLowerCase() === 'x' ? Number.parseInt(entity.slice(2), 16) : Number.parseInt(entity.slice(1), 10));
  return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' })[entity.toLowerCase()] ?? '';
}); }
/** @param {string} html @param {RegExp} pattern */
function findDate(html, pattern) {
  const value = pattern.exec(html)?.[1];
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.valueOf()) ? null : parsed.toISOString().slice(0, 10);
}
