import { retrieveKnowledge } from '../retrieval.mjs';
import { findMaterialConflict, isCurrentStatusQuestion, isUsableEvidence, validateGeneratedAnswer } from '../evidence-validation/validator.mjs';

const LIMITATION = 'I could not verify an answer from the available database knowledge or relevant approved sources.';

/** @typedef {import('../evidence-validation/validator.mjs').EvidenceRecord} EvidenceRecord */

/** @param {{pool: import('pg').Pool, modelProvider: import('../../model-port/model-provider.mjs').ModelProvider, sourceProvider: import('../contracts/source-provider.mjs').SourceProvider & {topicsForQuestion?: (question: string) => Promise<string[]>}}} options */
export function createAnswerOrchestrator({ pool, modelProvider, sourceProvider }) {
  return {
    /** @param {string} question */
    async answer(question) {
      const databaseRows = await retrieveKnowledge(pool, question);
      const databaseEvidence = databaseRows.flatMap((item) => item.source_records.map((record) => databaseRecord(record)).filter(isUsableEvidence));
      const currentStatus = isCurrentStatusQuestion(question);
      const databaseConflict = findMaterialConflict(question, databaseEvidence);
      if (databaseConflict) return conflictAnswer(databaseConflict.records, databaseConflict.statements);

      /** @type {import('../../model-port/model-provider.mjs').ModelResponse | undefined} */
      let databaseAnswer;
      if (!currentStatus && databaseEvidence.length) {
        databaseAnswer = await modelProvider.generate({ question, evidence: modelEvidence(databaseEvidence) });
        const validation = validateGeneratedAnswer(databaseAnswer, databaseEvidence);
        if (validation.ok) return validation.value;
      }

      let liveEvidence = /** @type {EvidenceRecord[]} */ ([]);
      let liveCheckUnavailable = false;
      if (currentStatus || !databaseEvidence.length || databaseAnswer) {
        try {
          const topics = sourceProvider.topicsForQuestion ? await sourceProvider.topicsForQuestion(question) : [];
          if (!topics.length) {
            liveCheckUnavailable = currentStatus;
          } else {
            const result = await sourceProvider.retrieve({ question, topics, currentStatus });
            liveEvidence = result.records.map((record) => sourceRecord(record)).filter(isUsableEvidence);
            if (!liveEvidence.length) liveCheckUnavailable = currentStatus;
          }
        } catch (error) {
          liveCheckUnavailable = isSourceProviderError(error);
        }
      }

      const combinedEvidence = uniqueEvidence([...databaseEvidence, ...liveEvidence]);
      const conflict = findMaterialConflict(question, combinedEvidence);
      if (conflict) return conflictAnswer(conflict.records, conflict.statements);

      if (liveEvidence.length) {
        const generated = await modelProvider.generate({ question, evidence: modelEvidence(combinedEvidence) });
        const validation = validateGeneratedAnswer(generated, combinedEvidence);
        if (validation.ok) return validation.value;
      } else if (databaseEvidence.length && (currentStatus || databaseAnswer === undefined)) {
        const generated = databaseAnswer ?? await modelProvider.generate({ question, evidence: modelEvidence(databaseEvidence) });
        const validation = validateGeneratedAnswer(generated, databaseEvidence);
        if (validation.ok) {
          return liveCheckUnavailable
            ? { ...validation.value, text: `${validation.value.text} The live approved-source check was unavailable.` }
            : validation.value;
        }
      }

      return {
        text: liveCheckUnavailable
          ? `${LIMITATION} The live approved-source check was unavailable.`
          : LIMITATION,
        claims: [],
      };
    },
  };
}

/** @param {unknown} error */
function isSourceProviderError(error) {
  return error !== null && typeof error === 'object' && 'code' in error
    && ['NOT_ALLOWED', 'TIMEOUT', 'UPSTREAM_FAILURE', 'INVALID_DOCUMENT'].includes(String(error.code));
}

/** @param {{id: string, title: string, publisher: string, canonical_url: string, published_at?: string | null, data_period?: string | null, retrieved_at?: string, content_text: string}} record @returns {EvidenceRecord} */
function databaseRecord(record) {
  return {
    id: record.id,
    title: record.title,
    publisher: record.publisher,
    url: record.canonical_url,
    content: record.content_text,
    publishedAt: record.published_at,
    dataPeriod: record.data_period,
    retrievedAt: record.retrieved_at,
  };
}

/** @param {import('../contracts/source-provider.mjs').SourceProviderRecord & {id?: string}} record @returns {EvidenceRecord} */
function sourceRecord(record) {
  return {
    id: record.id ?? '',
    title: record.title,
    publisher: record.publisher,
    url: record.canonicalUrl,
    content: record.contentText,
    publishedAt: record.publishedAt,
    dataPeriod: record.dataPeriod,
    retrievedAt: record.retrievedAt,
  };
}

/** @param {EvidenceRecord[]} evidence */
function modelEvidence(evidence) {
  return evidence.map((record) => ({ id: record.id, title: record.title, publisher: record.publisher, url: record.url, content: record.content }));
}

/** @param {EvidenceRecord[]} evidence */
function uniqueEvidence(evidence) {
  const records = new Map();
  for (const record of evidence) if (!records.has(record.id)) records.set(record.id, record);
  return [...records.values()];
}

/** @param {EvidenceRecord[]} records @param {string[]} statements */
function conflictAnswer(records, statements) {
  const [first, second] = records;
  const [firstStatement, secondStatement] = statements;
  const text = `Approved sources disagree. ${first?.publisher ?? 'One source'} reports “${excerpt(firstStatement ?? '')}”; ${second?.publisher ?? 'another source'} reports “${excerpt(secondStatement ?? '')}”. No controlling or superseding source is established by the available records.`;
  return { text, claims: [{ text, sourceIds: records.map((record) => record.id) }] };
}

/** @param {string} value */
function excerpt(value) {
  const normalized = value.replace(/\s+/g, ' ').trim();
  return normalized.length <= 240 ? normalized : `${normalized.slice(0, 237)}...`;
}
