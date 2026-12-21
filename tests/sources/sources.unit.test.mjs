import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveRegisteredUrl } from '../../src/sources/registry.mjs';
import { parseDocument } from '../../src/sources/parsers.mjs';

const entry = { publisher: 'Test publisher', domain: 'example.gov.in', allowedPathPrefix: '/reports/', topic: 'safety', sourceType: 'html', urls: ['https://example.gov.in/reports/latest'] };

test('registered URL matching enforces HTTPS, exact host, path boundaries, and registered URL', () => {
  assert.equal(resolveRegisteredUrl('https://example.gov.in/reports/latest', [entry]), entry);
  for (const url of [
    'http://example.gov.in/reports/latest',
    'https://sub.example.gov.in/reports/latest',
    'https://example.gov.in.evil.test/reports/latest',
    'https://example.gov.in/reports-evil/latest',
    'https://example.gov.in/reports/other',
    'https://example.gov.in/reports/latest?next=https://evil.test',
  ]) assert.equal(resolveRegisteredUrl(url, [entry]), null, url);
});

test('HTML and CSV parser returns normalized text and safe dates', () => {
  const html = Buffer.from('<html><title>Road data</title><script>ignore()</script><p>India crash report.</p></html>');
  assert.deepEqual(parseDocument(html, 'text/html'), { title: 'Road data', contentText: 'Road data\nIndia crash report.', publishedAt: null, dataPeriod: null });
  const csv = Buffer.from('year,count\n2022,10\n2023,12');
  const parsed = parseDocument(csv, 'text/csv');
  assert.match(parsed.contentText, /2023,12/);
  assert.equal(parsed.publishedAt, null);
});

test('PDF parser extracts basic literal text and rejects invalid or empty documents', () => {
  const pdf = Buffer.from('%PDF-1.4\nBT (Official report 2024) Tj ET\n%%EOF');
  assert.match(parseDocument(pdf, 'application/pdf').contentText, /Official report 2024/);
  assert.throws(() => parseDocument(Buffer.from('not a pdf'), 'application/pdf'), /invalid PDF/);
  assert.throws(() => parseDocument(Buffer.from('%PDF-1.4\n%%EOF'), 'application/pdf'), /no extractable/);
});

test('parser rejects unsupported content types and oversize bodies', () => {
  assert.throws(() => parseDocument(Buffer.from('x'), 'application/json'), /unsupported content type/);
  assert.throws(() => parseDocument(Buffer.alloc(16), 'text/plain', { maxBytes: 8 }), /too large/);
});
