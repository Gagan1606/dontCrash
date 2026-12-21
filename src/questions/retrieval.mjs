/** @param {string} question @param {Array<{topic_key: string, title: string, body: string, source_records: Array<{id?: string, title: string, publisher?: string, canonical_url: string, content_text?: string}>}>} records */
export function selectKnowledge(question, records) {
  if (typeof question !== 'string' || !question.trim()) throw new TypeError('question must be a non-empty string');
  if (!Array.isArray(records)) throw new TypeError('records must be an array');
  const stopWords = new Set(['what', 'are', 'the', 'and', 'for', 'from', 'does', 'how', 'can', 'why', 'with', 'about', 'tell', 'please']);
  const terms = new Set((question.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).filter((term) => !stopWords.has(term)));
  if (!terms.size) return [];
  return records.filter((record) => {
    if (!record.source_records?.some((source) => source.title && /^https:\/\//.test(source.canonical_url))) return false;
    const text = `${record.topic_key} ${record.title} ${record.body}`.toLowerCase();
    return [...terms].some((term) => text.includes(term));
  });
}

/** @param {import('pg').Pool} pool @param {string} question */
export async function retrieveKnowledge(pool, question) {
  if (typeof question !== 'string' || !question.trim()) throw new TypeError('question must be a non-empty string');
  const stopWords = new Set(['what', 'are', 'the', 'and', 'for', 'from', 'does', 'how', 'can', 'why', 'with', 'about', 'tell', 'please']);
  const queryTerms = [...new Set((question.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []).filter((term) => !stopWords.has(term)))]
    .map((term) => `${term}:*`).join(' | ');
  if (!queryTerms) return [];
  const result = await pool.query(
    `SELECT k.id, k.topic_key, k.title, k.body,
       COALESCE(json_agg(json_build_object(
         'id', sr.id, 'title', sr.title, 'publisher', s.publisher,
         'canonical_url', sr.canonical_url, 'published_at', sr.published_at,
         'data_period', sr.data_period, 'retrieved_at', sr.retrieved_at,
         'content_text', sr.content_text
       )) FILTER (WHERE sr.id IS NOT NULL), '[]'::json) AS source_records
     FROM knowledge_items k
     JOIN knowledge_versions kv ON kv.id = k.active_version_id AND kv.superseded_at IS NULL
     JOIN knowledge_sources ks ON ks.knowledge_version_id = kv.id
     JOIN source_records sr ON sr.id = ks.source_record_id
     JOIN sources s ON s.id = sr.source_id AND s.active = true
     WHERE to_tsvector('english', k.title || ' ' || k.body || ' ' || k.topic_key)
       @@ to_tsquery('english', $1)
     GROUP BY k.id
     ORDER BY ts_rank(to_tsvector('english', k.title || ' ' || k.body || ' ' || k.topic_key), to_tsquery('english', $1)) DESC
     LIMIT 10`,
    [queryTerms],
  );
  return /** @type {Array<{id: string, topic_key: string, title: string, body: string, source_records: Array<{id: string, title: string, publisher: string, canonical_url: string, content_text: string}>}>} */ (selectKnowledge(question, result.rows));
}
