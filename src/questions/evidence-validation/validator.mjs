const STOP_WORDS = new Set([
  'about', 'after', 'also', 'and', 'are', 'been', 'before', 'being', 'but', 'can', 'could', 'does',
  'from', 'have', 'into', 'just', 'more', 'most', 'only', 'other', 'our', 'should', 'some', 'such',
  'than', 'that', 'their', 'there', 'these', 'they', 'this', 'those', 'through', 'under', 'was',
  'were', 'what', 'when', 'where', 'which', 'while', 'with', 'would', 'your', 'the', 'for', 'not',
  'has', 'its', 'will', 'shall', 'may', 'might', 'must', 'all', 'any', 'each', 'who', 'why', 'how',
  'you', 'his', 'her', 'them', 'then', 'here', 'there', 'over', 'between', 'within', 'without',
]);

/** @typedef {{id: string, title: string, publisher: string, url: string, content: string, publishedAt?: string | null, dataPeriod?: string | null, retrievedAt?: string}} EvidenceRecord */
/** @typedef {{text: string, claims: Array<{text: string, sourceIds: string[]}>}} Answer */

/** @param {string} question */
export function isCurrentStatusQuestion(question) {
  return /\b(latest|current|currently|recent|today|now|up[- ]to[- ]date|as of today)\b/i.test(question);
}

/** @param {Answer} answer @param {EvidenceRecord[]} evidence @returns {{ok: true, value: Answer} | {ok: false, reason: string}} */
export function validateGeneratedAnswer(answer, evidence) {
  if (!answer || typeof answer.text !== 'string' || !answer.text.trim() || !Array.isArray(answer.claims) || answer.claims.length === 0) {
    return { ok: false, reason: 'no_supported_claims' };
  }
  const evidenceById = new Map(evidence.filter(isUsableEvidence).map((record) => [record.id, record]));
  if (!evidenceById.size) return { ok: false, reason: 'no_provenance' };

  for (const claim of answer.claims) {
    if (!claim || typeof claim.text !== 'string' || !claim.text.trim() || !Array.isArray(claim.sourceIds) || claim.sourceIds.length === 0) {
      return { ok: false, reason: 'claim_missing_citation' };
    }
    const cited = claim.sourceIds.map((id) => evidenceById.get(id));
    if (cited.some((record) => !record)) return { ok: false, reason: 'unknown_source' };
    const citedEvidence = /** @type {EvidenceRecord[]} */ (cited);
    if (!claimHasTextSupport(claim.text, citedEvidence) || !claimHasNumberSupport(claim.text, citedEvidence)) {
      return { ok: false, reason: 'claim_not_supported_by_cited_text' };
    }
  }
  return { ok: true, value: answer };
}

/** @param {EvidenceRecord} record */
export function isUsableEvidence(record) {
  if (!record || typeof record.id !== 'string' || !record.id || typeof record.title !== 'string' || !record.title.trim()
    || typeof record.publisher !== 'string' || !record.publisher.trim() || typeof record.content !== 'string' || !record.content.trim()) return false;
  try {
    const url = new URL(record.url);
    const localTestUrl = process.env.NODE_TEST_CONTEXT !== undefined && url.protocol === 'http:'
      && ['127.0.0.1', '::1', 'localhost'].includes(url.hostname.toLowerCase());
    return url.protocol === 'https:' || localTestUrl;
  } catch { return false; }
}

/** @param {string} question @param {EvidenceRecord[]} evidence */
export function findMaterialConflict(question, evidence) {
  const questionTerms = new Set(terms(question));
  if (!questionTerms.size) return null;
  for (let leftIndex = 0; leftIndex < evidence.length; leftIndex += 1) {
    const left = evidence[leftIndex];
    if (!left) continue;
    for (let rightIndex = leftIndex + 1; rightIndex < evidence.length; rightIndex += 1) {
      const right = evidence[rightIndex];
      if (!right || left.id === right.id) continue;
      for (const leftSentence of relevantSentences(left.content, questionTerms)) {
        for (const rightSentence of relevantSentences(right.content, questionTerms)) {
          const leftNumbers = numbers(leftSentence);
          const rightNumbers = numbers(rightSentence);
          if (!leftNumbers.length || !rightNumbers.length || sameValues(leftNumbers, rightNumbers)) continue;
          const overlap = [...terms(leftSentence)].filter((term) => terms(rightSentence).has(term));
          if (overlap.length < 2) continue;
          return { records: [left, right], statements: [leftSentence, rightSentence] };
        }
      }
    }
  }
  return null;
}

/** @param {string} claim @param {EvidenceRecord[]} evidence */
function claimHasTextSupport(claim, evidence) {
  const substantive = [...terms(claim)].filter((term) => term.length >= 4);
  if (!substantive.length) return false;
  return evidence.some((record) => {
    const sourceTerms = terms(`${record.title} ${record.content}`);
    return substantive.some((term) => sourceTerms.has(term));
  });
}

/** @param {string} claim @param {EvidenceRecord[]} evidence */
function claimHasNumberSupport(claim, evidence) {
  const claimNumbers = numbers(claim);
  if (!claimNumbers.length) return true;
  const sourceNumbers = new Set(evidence.flatMap((record) => numbers(`${record.title} ${record.content}`)));
  return claimNumbers.every((value) => sourceNumbers.has(value));
}

/** @param {string} value */
function terms(value) {
  return new Set((value.toLowerCase().match(/[\p{L}]{3,}/gu) ?? []).filter((term) => !STOP_WORDS.has(term)));
}

/** @param {string} value */
function numbers(value) { return value.match(/\b\d+(?:[,.]\d+)*(?:\s?%|\s?(?:kg|km|crore|lakh))?\b/gi) ?? []; }

/** @param {string} content @param {Set<string>} questionTerms */
function relevantSentences(content, questionTerms) {
  return content.split(/[\n!?;]+|(?<!\d)\.(?!\d)/).map((sentence) => sentence.replace(/\s+/g, ' ').trim()).filter((sentence) => {
    const sentenceTerms = terms(sentence);
    return numbers(sentence).length > 0 && [...questionTerms].filter((term) => sentenceTerms.has(term)).length >= 1;
  });
}

/** @param {string[]} left @param {string[]} right */
function sameValues(left, right) {
  const leftSet = new Set(left.map((value) => value.toLowerCase().replace(/\s+/g, '')));
  const rightSet = new Set(right.map((value) => value.toLowerCase().replace(/\s+/g, '')));
  return leftSet.size === rightSet.size && [...leftSet].every((value) => rightSet.has(value));
}
