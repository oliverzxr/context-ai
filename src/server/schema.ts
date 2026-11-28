export const schema = `
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA extensions;
CREATE SCHEMA IF NOT EXISTS contextai;

CREATE TABLE IF NOT EXISTS contextai.workspaces (
  id text PRIMARY KEY,
  name text NOT NULL DEFAULT 'Milo',
  instructions text NOT NULL DEFAULT 'Be concise, friendly, and specific. Reply in the visitor’s language.',
  auto_handoff boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE contextai.workspaces ADD COLUMN IF NOT EXISTS local_access text;
ALTER TABLE contextai.workspaces ADD COLUMN IF NOT EXISTS tone text NOT NULL DEFAULT 'concise';
ALTER TABLE contextai.workspaces ADD COLUMN IF NOT EXISTS reply_language text NOT NULL DEFAULT 'auto';

CREATE TABLE IF NOT EXISTS contextai.gemini_credentials (
  workspace text PRIMARY KEY REFERENCES contextai.workspaces(id) ON DELETE CASCADE,
  encrypted_key text NOT NULL,
  generation_model text NOT NULL,
  checked_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS contextai.conversations (
  workspace text NOT NULL REFERENCES contextai.workspaces(id) ON DELETE CASCADE,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  title text NOT NULL,
  visitor text NOT NULL DEFAULT 'Demo visitor',
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'waiting', 'handling', 'resolved')),
  preview text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  lease_id uuid,
  lease_until timestamptz,
  PRIMARY KEY (workspace, id)
);

DO $migration$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = 'contextai.conversations'::regclass
      AND conname = 'conversations_status_check' AND pg_get_constraintdef(oid) NOT LIKE '%handling%'
  ) THEN
    ALTER TABLE contextai.conversations DROP CONSTRAINT conversations_status_check;
    ALTER TABLE contextai.conversations ADD CONSTRAINT conversations_status_check
      CHECK (status IN ('open', 'waiting', 'handling', 'resolved'));
  END IF;
END;
$migration$;

CREATE TABLE IF NOT EXISTS contextai.conversation_events (
  workspace text NOT NULL,
  conversation uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  position bigint GENERATED ALWAYS AS IDENTITY,
  type text NOT NULL CHECK (type IN ('created', 'handoff_automatic', 'handoff_manual', 'claimed', 'returned', 'resolved', 'reopened')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace, id),
  FOREIGN KEY (workspace, conversation) REFERENCES contextai.conversations(workspace, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS contextai.messages (
  workspace text NOT NULL,
  conversation uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  position bigint GENERATED ALWAYS AS IDENTITY,
  role text NOT NULL CHECK (role IN ('visitor', 'agent', 'operator')),
  content text NOT NULL,
  citations jsonb NOT NULL DEFAULT '[]',
  outcome text CHECK (outcome IN ('grounded', 'insufficient')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace, id),
  FOREIGN KEY (workspace, conversation) REFERENCES contextai.conversations(workspace, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS contextai.documents (
  workspace text NOT NULL REFERENCES contextai.workspaces(id) ON DELETE CASCADE,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  name text NOT NULL,
  format text NOT NULL CHECK (format IN ('pdf', 'txt', 'md')),
  digest text NOT NULL,
  size integer NOT NULL,
  example boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace, id),
  UNIQUE (workspace, digest)
);

CREATE TABLE IF NOT EXISTS contextai.chunks (
  workspace text NOT NULL,
  document uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  position integer NOT NULL,
  page integer,
  content text NOT NULL,
  embedding_model text NOT NULL,
  embedding extensions.vector(768) NOT NULL,
  PRIMARY KEY (workspace, id),
  FOREIGN KEY (workspace, document) REFERENCES contextai.documents(workspace, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS contextai.rate_limits (
  bucket text NOT NULL,
  window_start timestamptz NOT NULL,
  used integer NOT NULL,
  PRIMARY KEY (bucket, window_start)
);

CREATE INDEX IF NOT EXISTS contextai_inbox ON contextai.conversations (workspace, updated_at DESC);
CREATE INDEX IF NOT EXISTS contextai_thread ON contextai.messages (workspace, conversation, position);
CREATE INDEX IF NOT EXISTS contextai_event_thread ON contextai.conversation_events (workspace, conversation, position);
CREATE INDEX IF NOT EXISTS contextai_retrieval ON contextai.chunks (workspace, embedding_model);
CREATE INDEX IF NOT EXISTS contextai_document_chunks ON contextai.chunks (workspace, document);
CREATE INDEX IF NOT EXISTS contextai_usage_window ON contextai.rate_limits (window_start);
ALTER TABLE contextai.workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE contextai.gemini_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE contextai.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE contextai.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE contextai.conversation_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE contextai.documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE contextai.chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE contextai.rate_limits ENABLE ROW LEVEL SECURITY;
`;
