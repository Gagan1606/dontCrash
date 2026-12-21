import { retrieveKnowledge } from './retrieval.mjs';
// @ts-expect-error Node 26 supports type-stripped TypeScript imports; config is frozen during M4.
import { createSourceWiring } from '../app/source-wiring.ts';

/** @param {import('pg').Pool} pool @param {import('../model-port/model-provider.mjs').ModelProvider} modelProvider @param {import('../questions/contracts/source-provider.mjs').SourceProvider} [sourceProvider] */
export function createQuestionService(pool, modelProvider, sourceProvider = createSourceWiring(pool)) {
  return {
    /** @param {string} question */
    async answer(question) {
      let knowledge = /** @type {Array<{id: string, topic_key: string, title: string, body: string, source_records: Array<{id: string, title: string, publisher: string, canonical_url: string, published_at?: string | null, data_period?: string | null, retrieved_at?: string, content_text: string}>}>} */ (await retrieveKnowledge(pool, question));
      if (!knowledge.length) {
        const topics = typeof /** @type {typeof sourceProvider & {topicsForQuestion?: (question: string) => Promise<string[]>}} */ (sourceProvider).topicsForQuestion === 'function'
          ? await /** @type {typeof sourceProvider & {topicsForQuestion: (question: string) => Promise<string[]>}} */ (sourceProvider).topicsForQuestion(question) : [];
        if (!topics.length) return { text: 'I could not verify an answer from the available database knowledge or relevant approved sources.', claims: [] };
        let retrieved;
        try {
          retrieved = await sourceProvider.retrieve({ question, topics, currentStatus: /\b(latest|current|recent|today|now)\b/i.test(question) });
        } catch {
          return { text: 'I could not verify an answer from the available database knowledge or relevant approved sources.', claims: [] };
        }
        const records = /** @type {Array<{id: string, title: string, publisher: string, canonicalUrl: string, publishedAt: string | null, dataPeriod: string | null, retrievedAt: string, contentText: string}>} */ (/** @type {unknown} */ (retrieved.records));
        knowledge = records.length ? [{ id: 'live-source-result', topic_key: topics.join(' '), title: 'Approved source records', body: '', source_records: records.map((record) => ({
          id: record.id, title: record.title, publisher: record.publisher, canonical_url: record.canonicalUrl,
          published_at: record.publishedAt, data_period: record.dataPeriod, retrieved_at: record.retrievedAt, content_text: record.contentText,
        })) }] : [];
        if (!knowledge.length) return { text: 'I could not verify an answer from the available database knowledge or relevant approved sources.', claims: [] };
      }
      const sourceMap = new Map();
      for (const item of knowledge) for (const source of item.source_records) {
        if (source.id && source.publisher && source.content_text) sourceMap.set(source.id, source);
      }
      const generated = await modelProvider.generate({
        question,
        evidence: knowledge.flatMap((item) => item.source_records.filter((source) => source.id && source.publisher && source.content_text).map((source) => ({
          id: source.id, title: source.title, publisher: source.publisher,
          url: source.canonical_url, content: source.content_text,
        }))),
      });
      if (typeof generated.text !== 'string' || !Array.isArray(generated.claims)) {
        throw new Error('Model returned an invalid response');
      }
      for (const claim of generated.claims) {
        if (!claim.text?.trim() || !Array.isArray(claim.sourceIds) || !claim.sourceIds.length || claim.sourceIds.some((id) => !sourceMap.has(id))) {
          return { text: 'I could not verify the generated answer against the available original sources.', claims: [] };
        }
      }
      return generated;
    },
  };
}
