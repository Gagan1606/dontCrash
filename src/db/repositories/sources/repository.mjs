import { createHash } from 'node:crypto';

export class SourceRepository {
  /** @param {import('pg').Pool} pool */
  constructor(pool) { this.pool = pool; }

  async listRegistry() {
    const result = await this.pool.query(
      `SELECT s.id AS "sourceId", s.publisher, s.domain, s.allowed_path_prefix AS "allowedPathPrefix",
         s.topic, s.source_type AS "sourceType", array_agg(DISTINCT sr.canonical_url) AS urls
       FROM sources s JOIN source_records sr ON sr.source_id = s.id
       WHERE s.active = true GROUP BY s.id ORDER BY s.topic, s.publisher`,
    );
    return result.rows;
  }

  /** @param {string} canonicalUrl @param {number} maxAgeMs */
  async getFresh(canonicalUrl, maxAgeMs) {
    const result = await this.pool.query(
      `SELECT sr.id, sr.source_id AS "sourceId", s.publisher, sr.canonical_url AS "canonicalUrl", sr.title,
         sr.published_at AS "publishedAt", sr.data_period AS "dataPeriod", sr.retrieved_at AS "retrievedAt",
         sr.content_hash AS "contentHash", sr.content_text AS "contentText"
       FROM source_records sr JOIN sources s ON s.id = sr.source_id
       WHERE sr.canonical_url = $1 AND s.active = true AND sr.retrieved_at >= now() - ($2::bigint * interval '1 millisecond')
       ORDER BY sr.retrieved_at DESC LIMIT 1`,
      [canonicalUrl, maxAgeMs],
    );
    return result.rows[0] ?? null;
  }

  /** @param {Array<{sourceId: string, publisher: string, canonicalUrl: string, title: string | null, publishedAt: string | null, dataPeriod: string | null, retrievedAt: string, contentText: string}>} records */
  async saveMany(records) {
    if (!records.length) return [];
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const stored = [];
      for (const record of records) {
        const contentHash = createHash('sha256').update(record.contentText, 'utf8').digest('hex');
        const result = await client.query(
          `INSERT INTO source_records (source_id, canonical_url, title, published_at, data_period, retrieved_at, content_hash, content_text)
           SELECT s.id, $2, COALESCE($3, $2), $4, $5, $6, $7, $8 FROM sources s
           WHERE s.id = $1 AND s.active = true
           ON CONFLICT (source_id, canonical_url, content_hash) DO UPDATE SET retrieved_at = EXCLUDED.retrieved_at
           RETURNING id, source_id AS "sourceId", canonical_url AS "canonicalUrl", title, published_at AS "publishedAt",
             data_period AS "dataPeriod", retrieved_at AS "retrievedAt", content_hash AS "contentHash", content_text AS "contentText"`,
          [record.sourceId, record.canonicalUrl, record.title, record.publishedAt, record.dataPeriod, record.retrievedAt, contentHash, record.contentText],
        );
        if (!result.rowCount) throw new Error('registered source is inactive or missing');
        stored.push({ ...result.rows[0], publisher: record.publisher });
      }
      await client.query('COMMIT');
      return stored;
    } catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
  }

  /** @param {Parameters<SourceRepository['saveMany']>[0][number]} record */
  async save(record) { return (await this.saveMany([record]))[0]; }
}
