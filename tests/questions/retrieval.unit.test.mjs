import test from 'node:test';
import assert from 'node:assert/strict';
import { selectKnowledge } from '../../src/questions/retrieval.mjs';

test('database retrieval returns matching provenance-backed knowledge first', () => {
  const rows = [
    { topic_key: 'recalls', title: 'Recall notices', body: 'Official recall notices are published by MoRTH.', source_records: [{ title: 'MoRTH recall notice', canonical_url: 'https://morth.gov.in/recall/1' }] },
    { topic_key: 'insurance', title: 'Insurance rules', body: 'Motor third party cover is required.', source_records: [{ title: 'IRDAI guide', canonical_url: 'https://irdai.gov.in/guide' }] },
  ];
  assert.deepEqual(selectKnowledge('What are the insurance rules?', rows), [rows[1]]);
});

test('database retrieval rejects unsupported and unprovenanced records', () => {
  const rows = [
    { topic_key: 'claims', title: 'Unverified claim', body: 'An unsupported factual assertion.', source_records: [] },
    { topic_key: 'recalls', title: 'Recall notices', body: 'Official recall notices.', source_records: [{ title: '', canonical_url: '' }] },
  ];
  assert.deepEqual(selectKnowledge('What happened in recalls?', rows), []);
});

test('retrieval requires a non-empty question and a record array', () => {
  assert.throws(() => selectKnowledge('', []), /question/);
  // @ts-expect-error invalid runtime input is covered by this assertion
  assert.throws(() => selectKnowledge('recall?', null), /records/);
});
