import test from 'node:test';
import assert from 'node:assert/strict';
import { renderCitation, renderMessages, validateQuestion } from '../../web/ui.mjs';

test('question form validation rejects blank and oversized text and trims valid text', () => {
  assert.deepEqual(validateQuestion('   '), { ok: false, message: 'Enter a question.' });
  assert.deepEqual(validateQuestion('x'.repeat(4001)), { ok: false, message: 'Questions can be up to 4,000 characters.' });
  assert.deepEqual(validateQuestion('  Is this rule current?  '), { ok: true, value: 'Is this rule current?' });
});

test('citations render safe external links with publisher and source dates', () => {
  const html = renderCitation({
    id: '10000000-0000-4000-8000-000000000001', title: 'Official notice', publisher: 'MoRTH',
    url: 'https://morth.gov.in/notice/1', publishedAt: '2025-04-02', dataPeriod: '2024', retrievedAt: '2026-12-21T00:00:00.000Z',
  });
  assert.match(html, /target="_blank"/);
  assert.match(html, /rel="noopener noreferrer"/);
  assert.match(html, /MoRTH/);
  assert.match(html, /Published: 2025-04-02/);
  assert.match(html, /Data period: 2024/);
  assert.match(html, /Retrieved: 2026-12-21/);
});

test('citation renderer escapes markup and refuses non-HTTPS URLs', () => {
  const html = renderCitation({ id: 'x', title: '<script>alert(1)</script>', publisher: 'Example', url: 'javascript:alert(1)', publishedAt: null, dataPeriod: null, retrievedAt: '2026-12-21T00:00:00.000Z' });
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /href="javascript:/);
});

test('message rendering shows user and assistant messages with citation details', () => {
  const html = renderMessages([{ id: 'm1', role: 'assistant', content: 'See the official notice.', createdAt: '2026-12-21T00:00:00.000Z', citations: [{ id: 's1', title: 'Notice', publisher: 'MoRTH', url: 'https://morth.gov.in/n', publishedAt: null, dataPeriod: null, retrievedAt: '2026-12-21T00:00:00.000Z' }] }]);
  assert.match(html, /assistant/);
  assert.match(html, /See the official notice\./);
  assert.match(html, /Notice/);
});
