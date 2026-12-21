import { createHash } from 'node:crypto';

export class ConversationRepository {
  /** @param {import('pg').Pool} pool */
  constructor(pool) { this.pool = pool; }

  /** @param {string} userId @param {number} limit @param {{updatedAt: string, id: string} | undefined} cursor */
  async list(userId, limit, cursor) {
    const result = await this.pool.query(
      `SELECT id, user_id, title, created_at, updated_at FROM conversations
       WHERE user_id = $1 AND ($2::timestamptz IS NULL OR (updated_at, id) < ($2::timestamptz, $3::uuid))
       ORDER BY updated_at DESC, id DESC LIMIT $4`,
      [userId, cursor?.updatedAt ?? null, cursor?.id ?? null, limit + 1],
    );
    return result.rows;
  }

  /** @param {string} userId @param {string} title @param {string} key */
  async createIdempotent(userId, title, key) {
    const body = { conversation: null };
    const requestHash = createHash('sha256').update(JSON.stringify({ title })).digest('hex');
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("DELETE FROM idempotency_records WHERE user_id = $1 AND operation = 'conversation.create' AND expires_at <= now()", [userId]);
      const reserve = await client.query(
        `INSERT INTO idempotency_records (user_id, operation, key, request_hash)
         VALUES ($1, 'conversation.create', $2, $3) ON CONFLICT DO NOTHING RETURNING key`,
        [userId, key, requestHash],
      );
      if (!reserve.rowCount) {
        const existing = await client.query(
          `SELECT request_hash, response_status, response_body FROM idempotency_records
           WHERE user_id = $1 AND operation = 'conversation.create' AND key = $2 FOR UPDATE`,
          [userId, key],
        );
        const record = existing.rows[0];
        if (record.request_hash !== requestHash) { await client.query('ROLLBACK'); return { conflict: true }; }
        await client.query('COMMIT');
        return { replay: true, status: record.response_status, body: record.response_body };
      }
      const inserted = await client.query(
        'INSERT INTO conversations (user_id, title) VALUES ($1, $2) RETURNING id, user_id, title, created_at, updated_at',
        [userId, title],
      );
      body.conversation = inserted.rows[0];
      await client.query(
        `UPDATE idempotency_records SET response_status = 201, response_body = $4::jsonb
         WHERE user_id = $1 AND operation = 'conversation.create' AND key = $2 AND request_hash = $3`,
        [userId, key, requestHash, JSON.stringify(body)],
      );
      await client.query('COMMIT');
      return { replay: false, status: 201, body };
    } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
  }

  /** @param {string} userId @param {string} conversationId */
  async owns(userId, conversationId) {
    const result = await this.pool.query('SELECT id FROM conversations WHERE id = $1 AND user_id = $2', [conversationId, userId]);
    return Boolean(result.rowCount);
  }

  /** @param {string} userId @param {string} conversationId @param {number} limit @param {number | undefined} cursor */
  async messages(userId, conversationId, limit, cursor) {
    const result = await this.pool.query(
      `SELECT m.id, m.sequence_no, m.role, m.content, m.created_at,
       COALESCE(json_agg(json_build_object('id', sr.id, 'title', sr.title, 'publisher', s.publisher,
         'url', sr.canonical_url, 'publishedAt', sr.published_at, 'dataPeriod', sr.data_period, 'retrievedAt', sr.retrieved_at))
         FILTER (WHERE sr.id IS NOT NULL), '[]'::json) AS citations
       FROM messages m JOIN conversations c ON c.id = m.conversation_id
       LEFT JOIN message_citations mc ON mc.message_id = m.id
       LEFT JOIN source_records sr ON sr.id = mc.source_record_id
       LEFT JOIN sources s ON s.id = sr.source_id
       WHERE c.id = $1 AND c.user_id = $2 AND ($3::integer IS NULL OR m.sequence_no > $3)
       GROUP BY m.id ORDER BY m.sequence_no ASC LIMIT $4`,
      [conversationId, userId, cursor ?? null, limit + 1],
    );
    return result.rows;
  }

  /** @param {string} userId @param {string} conversationId @param {string} question @param {string} key @param {() => Promise<{text: string, claims: Array<{text: string, sourceIds: string[]}>}>} answer */
  async submitQuestion(userId, conversationId, question, key, answer) {
    const requestHash = createHash('sha256').update(JSON.stringify({ conversationId, question })).digest('hex');
    const client = await this.pool.connect();
    let userMessage;
    try {
      await client.query('BEGIN');
      const owns = await client.query('SELECT id FROM conversations WHERE id = $1 AND user_id = $2 FOR UPDATE', [conversationId, userId]);
      if (!owns.rowCount) { await client.query('ROLLBACK'); return { notFound: true }; }
      await client.query("DELETE FROM idempotency_records WHERE user_id = $1 AND operation = 'message.create' AND expires_at <= now()", [userId]);
      const reserve = await client.query(
        `INSERT INTO idempotency_records (user_id, operation, key, request_hash)
         VALUES ($1, 'message.create', $2, $3) ON CONFLICT DO NOTHING RETURNING key`,
        [userId, key, requestHash],
      );
      if (!reserve.rowCount) {
        const existing = await client.query(
          `SELECT request_hash, response_status, response_body FROM idempotency_records
           WHERE user_id = $1 AND operation = 'message.create' AND key = $2 FOR UPDATE`, [userId, key],
        );
        const record = existing.rows[0];
        if (record.request_hash !== requestHash) { await client.query('ROLLBACK'); return { conflict: true }; }
        await client.query('COMMIT');
        return record.response_body ? { replay: true, status: record.response_status, body: record.response_body } : { processing: true };
      }
      const seq = await client.query('SELECT COALESCE(max(sequence_no), 0) AS last FROM messages WHERE conversation_id = $1', [conversationId]);
      const inserted = await client.query(
        `INSERT INTO messages (conversation_id, sequence_no, role, content, status)
         VALUES ($1, $2, 'user', $3, 'complete') RETURNING id, role, content, created_at`,
        [conversationId, Number(seq.rows[0].last) + 1, question],
      );
      userMessage = inserted.rows[0];
      await client.query('UPDATE conversations SET updated_at = now() WHERE id = $1', [conversationId]);
      await client.query('COMMIT');
    } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }

    let generated;
    try { generated = await answer(); } catch { generated = { text: 'I could not complete a reliable answer because the answer provider was unavailable.', claims: [] }; }
    const finalClient = await this.pool.connect();
    try {
      await finalClient.query('BEGIN');
      await finalClient.query('SELECT id FROM conversations WHERE id = $1 AND user_id = $2 FOR UPDATE', [conversationId, userId]);
      const seq = await finalClient.query('SELECT COALESCE(max(sequence_no), 0) AS last FROM messages WHERE conversation_id = $1', [conversationId]);
      const assistant = await finalClient.query(
        `INSERT INTO messages (conversation_id, sequence_no, role, content, status)
         VALUES ($1, $2, 'assistant', $3, 'complete') RETURNING id, role, content, created_at`,
        [conversationId, Number(seq.rows[0].last) + 1, generated.text],
      );
      let order = 0;
      for (const claim of generated.claims) {
        for (const sourceId of claim.sourceIds) {
          await finalClient.query(
            'INSERT INTO message_citations (message_id, source_record_id, claim_ref, display_order) VALUES ($1, $2, $3, $4)',
            [assistant.rows[0].id, sourceId, claim.text, order++],
          );
        }
      }
      const citationRows = await finalClient.query(
        `SELECT sr.id, sr.title, s.publisher, sr.canonical_url AS url, sr.published_at AS "publishedAt",
           sr.data_period AS "dataPeriod", sr.retrieved_at AS "retrievedAt"
         FROM message_citations mc JOIN source_records sr ON sr.id = mc.source_record_id
         JOIN sources s ON s.id = sr.source_id WHERE mc.message_id = $1 ORDER BY mc.display_order`,
        [assistant.rows[0].id],
      );
      const body = { messages: [publicMessage(userMessage), publicMessage({ ...assistant.rows[0], citations: citationRows.rows })] };
      await finalClient.query(
        `UPDATE idempotency_records SET response_status = 201, response_body = $4::jsonb
         WHERE user_id = $1 AND operation = 'message.create' AND key = $2 AND request_hash = $3`,
        [userId, key, requestHash, JSON.stringify(body)],
      );
      await finalClient.query('UPDATE conversations SET updated_at = now() WHERE id = $1', [conversationId]);
      await finalClient.query('COMMIT');
      return { replay: false, status: 201, body };
    } catch (error) { await finalClient.query('ROLLBACK'); throw error; } finally { finalClient.release(); }
  }
}

/** @param {import('pg').QueryResultRow} row */
function publicMessage(row) {
  return { id: row.id, role: row.role, content: row.content, createdAt: row.created_at, citations: row.citations ?? [] };
}
