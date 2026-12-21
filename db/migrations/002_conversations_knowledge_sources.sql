CREATE TABLE sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  publisher text NOT NULL,
  domain text NOT NULL,
  allowed_path_prefix text NOT NULL,
  topic text NOT NULL,
  source_type text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  reviewed_at timestamptz NOT NULL
);

CREATE INDEX sources_active_topic_idx ON sources (active, topic);

CREATE TABLE source_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id uuid NOT NULL REFERENCES sources(id),
  canonical_url text NOT NULL,
  external_record_id text,
  title text NOT NULL,
  published_at date,
  data_period text,
  retrieved_at timestamptz NOT NULL,
  content_hash text NOT NULL,
  content_text text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE (source_id, canonical_url, content_hash)
);

CREATE INDEX source_records_recent_idx ON source_records (source_id, retrieved_at DESC);

CREATE TABLE knowledge_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  topic_key text NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  active_version_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX knowledge_items_search_idx ON knowledge_items USING gin (to_tsvector('english', title || ' ' || body || ' ' || topic_key));

CREATE TABLE knowledge_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  knowledge_item_id uuid NOT NULL REFERENCES knowledge_items(id),
  version_no integer NOT NULL CHECK (version_no > 0),
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  superseded_at timestamptz,
  UNIQUE (knowledge_item_id, version_no)
);

ALTER TABLE knowledge_items ADD CONSTRAINT knowledge_items_active_version_fk
  FOREIGN KEY (active_version_id) REFERENCES knowledge_versions(id) DEFERRABLE INITIALLY DEFERRED;

CREATE INDEX knowledge_versions_active_idx ON knowledge_versions (knowledge_item_id, superseded_at);

CREATE TABLE knowledge_sources (
  knowledge_version_id uuid NOT NULL REFERENCES knowledge_versions(id),
  source_record_id uuid NOT NULL REFERENCES source_records(id),
  PRIMARY KEY (knowledge_version_id, source_record_id)
);

CREATE INDEX knowledge_sources_record_idx ON knowledge_sources (source_record_id);

CREATE TABLE conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title text NOT NULL DEFAULT 'New conversation',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX conversations_user_updated_idx ON conversations (user_id, updated_at DESC, id DESC);

CREATE TABLE messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sequence_no integer NOT NULL CHECK (sequence_no > 0),
  role text NOT NULL CHECK (role IN ('user', 'assistant')),
  content text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'complete' CHECK (status IN ('in_progress', 'complete', 'failed')),
  UNIQUE (conversation_id, sequence_no)
);

CREATE INDEX messages_conversation_cursor_idx ON messages (conversation_id, sequence_no);

CREATE TABLE message_citations (
  message_id uuid NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  source_record_id uuid NOT NULL REFERENCES source_records(id),
  claim_ref text NOT NULL,
  display_order integer NOT NULL CHECK (display_order >= 0),
  PRIMARY KEY (message_id, source_record_id, display_order)
);

CREATE INDEX message_citations_source_idx ON message_citations (source_record_id);

CREATE TABLE idempotency_records (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  operation text NOT NULL,
  key text NOT NULL,
  request_hash text NOT NULL,
  response_status integer,
  response_body jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '24 hours'),
  PRIMARY KEY (user_id, operation, key)
);

CREATE INDEX idempotency_records_expiry_idx ON idempotency_records (expires_at);

INSERT INTO sources (id, publisher, domain, allowed_path_prefix, topic, source_type, reviewed_at)
VALUES ('20000000-0000-4000-8000-000000000001', 'Insurance Regulatory and Development Authority of India', 'irdai.gov.in', '/', 'insurance', 'official_guidance', now());

INSERT INTO source_records (id, source_id, canonical_url, title, published_at, data_period, retrieved_at, content_hash, content_text)
VALUES ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'https://irdai.gov.in/consumer-education', 'IRDAI consumer education', DATE '2024-01-01', NULL, now(), 'seed-irdai-consumer-education-v1', 'IRDAI provides official consumer education about insurance. Motor vehicle owners should maintain the legally required third-party insurance cover.');

INSERT INTO knowledge_items (id, topic_key, title, body)
VALUES ('30000000-0000-4000-8000-000000000001', 'motor insurance third party cover', 'Motor third-party insurance', 'Motor vehicle owners must maintain legally required third-party insurance cover. This summary is based on IRDAI consumer education and should not be read as individualized insurance advice.');

INSERT INTO knowledge_versions (id, knowledge_item_id, version_no, body)
VALUES ('40000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001', 1, 'Motor vehicle owners must maintain legally required third-party insurance cover. This summary is based on IRDAI consumer education and should not be read as individualized insurance advice.');

UPDATE knowledge_items SET active_version_id = '40000000-0000-4000-8000-000000000001'
WHERE id = '30000000-0000-4000-8000-000000000001';

INSERT INTO knowledge_sources (knowledge_version_id, source_record_id)
VALUES ('40000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001');
