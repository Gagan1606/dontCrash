import { retrieveKnowledge } from './retrieval.mjs';

/** @param {import('pg').Pool} pool @param {import('../model-port/model-provider.mjs').ModelProvider} modelProvider */
export function createQuestionService(pool, modelProvider) {
  return {
    /** @param {string} question */
    async answer(question) {
      const knowledge = await retrieveKnowledge(pool, question);
      if (!knowledge.length) {
        return { text: 'I could not verify an answer from the available database knowledge. No approved live source provider is configured yet.', claims: [] };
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
