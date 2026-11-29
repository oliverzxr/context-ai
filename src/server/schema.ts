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
ALTER TABLE contextai.workspaces ADD COLUMN IF NOT EXISTS owner_user_id uuid UNIQUE;
ALTER TABLE contextai.workspaces ADD COLUMN IF NOT EXISTS workspace_name text NOT NULL DEFAULT 'My workspace';
ALTER TABLE contextai.workspaces ADD COLUMN IF NOT EXISTS workspace_mark text NOT NULL DEFAULT 'layers'
  CHECK (workspace_mark IN ('layers','message','initials'));
ALTER TABLE contextai.workspaces ADD COLUMN IF NOT EXISTS onboarding_hidden boolean NOT NULL DEFAULT false;
ALTER TABLE contextai.workspaces ADD COLUMN IF NOT EXISTS onboarding_steps text[] NOT NULL DEFAULT '{}';
ALTER TABLE contextai.workspaces ADD COLUMN IF NOT EXISTS agent_profile jsonb NOT NULL DEFAULT '{}';
ALTER TABLE contextai.workspaces ADD COLUMN IF NOT EXISTS ai_lease uuid;
ALTER TABLE contextai.workspaces ADD COLUMN IF NOT EXISTS ai_lease_expires timestamptz;
ALTER TABLE contextai.workspaces ALTER COLUMN name SET DEFAULT 'Assistente';
ALTER TABLE contextai.workspaces ALTER COLUMN instructions SET DEFAULT '';
ALTER TABLE contextai.workspaces ALTER COLUMN tone SET DEFAULT 'professional';

CREATE TABLE IF NOT EXISTS contextai.pending_account_deletions (
  user_id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS contextai.auth_recovery (
  proof_hash text PRIMARY KEY,
  owner_user_id uuid NOT NULL UNIQUE,
  sealed_session text NOT NULL,
  expires_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS contextai.auth_email_cooldowns (
  recipient_hash text PRIMARY KEY,
  available_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS contextai.gemini_credentials (
  workspace text PRIMARY KEY REFERENCES contextai.workspaces(id) ON DELETE CASCADE,
  encrypted_key text NOT NULL,
  generation_model text NOT NULL,
  checked_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE contextai.gemini_credentials ADD COLUMN IF NOT EXISTS key_hint text;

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
ALTER TABLE contextai.conversations ADD COLUMN IF NOT EXISTS archived_at timestamptz;
DO $archive$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = 'contextai.conversations'::regclass AND conname = 'conversations_archive_check'
  ) THEN
    ALTER TABLE contextai.conversations ADD CONSTRAINT conversations_archive_check CHECK (archived_at IS NULL OR status = 'resolved');
  END IF;
END;
$archive$;

CREATE TABLE IF NOT EXISTS contextai.conversation_events (
  workspace text NOT NULL,
  conversation uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  position bigint GENERATED ALWAYS AS IDENTITY,
  type text NOT NULL CHECK (type IN ('created', 'handoff_automatic', 'handoff_manual', 'claimed', 'returned', 'resolved', 'reopened', 'archived', 'restored', 'security_blocked', 'security_suspected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace, id),
  FOREIGN KEY (workspace, conversation) REFERENCES contextai.conversations(workspace, id) ON DELETE CASCADE
);
DO $archive_events$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = 'contextai.conversation_events'::regclass
      AND conname = 'conversation_events_type_check' AND pg_get_constraintdef(oid) NOT LIKE '%security_suspected%'
  ) THEN
    ALTER TABLE contextai.conversation_events DROP CONSTRAINT conversation_events_type_check;
    ALTER TABLE contextai.conversation_events ADD CONSTRAINT conversation_events_type_check
      CHECK (type IN ('created', 'handoff_automatic', 'handoff_manual', 'claimed', 'returned', 'resolved', 'reopened', 'archived', 'restored', 'security_blocked', 'security_suspected'));
  END IF;
END;
$archive_events$;

CREATE TABLE IF NOT EXISTS contextai.messages (
  workspace text NOT NULL,
  conversation uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  position bigint GENERATED ALWAYS AS IDENTITY,
  role text NOT NULL CHECK (role IN ('visitor', 'agent', 'operator')),
  content text NOT NULL,
  citations jsonb NOT NULL DEFAULT '[]',
  outcome text CHECK (outcome IN ('grounded', 'insufficient', 'offered', 'social', 'blocked')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace, id),
  FOREIGN KEY (workspace, conversation) REFERENCES contextai.conversations(workspace, id) ON DELETE CASCADE
);
DO $outcomes$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = 'contextai.messages'::regclass
      AND conname = 'messages_outcome_check' AND pg_get_constraintdef(oid) NOT LIKE '%offered%'
  ) THEN
    ALTER TABLE contextai.messages DROP CONSTRAINT messages_outcome_check;
    ALTER TABLE contextai.messages ADD CONSTRAINT messages_outcome_check
      CHECK (outcome IN ('grounded', 'insufficient', 'offered', 'social', 'blocked'));
  END IF;
END;
$outcomes$;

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
ALTER TABLE contextai.messages ADD COLUMN IF NOT EXISTS operator_name text;
ALTER TABLE contextai.messages ADD COLUMN IF NOT EXISTS client_request_id uuid;
CREATE UNIQUE INDEX IF NOT EXISTS contextai_message_identity ON contextai.messages (workspace, conversation, client_request_id)
  WHERE client_request_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS contextai_event_thread ON contextai.conversation_events (workspace, conversation, position);
CREATE INDEX IF NOT EXISTS contextai_retrieval ON contextai.chunks (workspace, embedding_model);
CREATE INDEX IF NOT EXISTS contextai_document_chunks ON contextai.chunks (workspace, document);
CREATE INDEX IF NOT EXISTS contextai_usage_window ON contextai.rate_limits (window_start);
CREATE TABLE IF NOT EXISTS contextai.web_channels (
  workspace text PRIMARY KEY REFERENCES contextai.workspaces(id) ON DELETE CASCADE,
  id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  enabled boolean NOT NULL DEFAULT false,
  origins text[] NOT NULL DEFAULT '{}',
  accent text NOT NULL DEFAULT 'blue' CHECK (accent IN ('blue','slate')),
  UNIQUE (workspace, id)
);
CREATE TABLE IF NOT EXISTS contextai.web_visitors (
  token_hash text PRIMARY KEY,
  workspace text NOT NULL,
  channel uuid NOT NULL,
  conversation uuid,
  origin text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (workspace, channel) REFERENCES contextai.web_channels(workspace, id) ON DELETE CASCADE,
  FOREIGN KEY (workspace, conversation) REFERENCES contextai.conversations(workspace, id) ON DELETE CASCADE
);
ALTER TABLE contextai.web_visitors ALTER COLUMN conversation DROP NOT NULL;
CREATE INDEX IF NOT EXISTS contextai_web_expiry ON contextai.web_visitors (channel, created_at);
ALTER TABLE contextai.web_channels ENABLE ROW LEVEL SECURITY;
ALTER TABLE contextai.web_visitors ENABLE ROW LEVEL SECURITY;
ALTER TABLE contextai.workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE contextai.pending_account_deletions ENABLE ROW LEVEL SECURITY;
ALTER TABLE contextai.auth_recovery ENABLE ROW LEVEL SECURITY;
ALTER TABLE contextai.auth_email_cooldowns ENABLE ROW LEVEL SECURITY;
ALTER TABLE contextai.gemini_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE contextai.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE contextai.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE contextai.conversation_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE contextai.documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE contextai.chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE contextai.rate_limits ENABLE ROW LEVEL SECURITY;
`;

// Private queries run under a non-owner role and a transaction-local scope.
export const accountIsolation = `
DO $setup$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'contextai_runtime') THEN
    CREATE ROLE contextai_runtime NOLOGIN NOINHERIT NOBYPASSRLS;
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_roles r WHERE r.rolname = 'contextai_runtime' AND (
      r.rolsuper OR r.rolbypassrls OR r.rolcanlogin OR
      EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member = r.oid) OR
      EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON c.relnamespace = n.oid
        WHERE c.relowner = r.oid AND n.nspname = 'contextai')
    )
  ) THEN
    RAISE EXCEPTION 'The ContextAI account runtime role must be unprivileged';
  END IF;
  IF NOT pg_has_role(current_user, 'contextai_runtime', 'SET') THEN
    EXECUTE format('GRANT contextai_runtime TO %I WITH SET TRUE, INHERIT FALSE', current_user);
  END IF;
END;
$setup$;
GRANT USAGE ON SCHEMA contextai, extensions TO contextai_runtime;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA contextai TO contextai_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON contextai.conversations, contextai.conversation_events,
  contextai.messages, contextai.documents, contextai.chunks, contextai.gemini_credentials,
  contextai.rate_limits TO contextai_runtime;
GRANT SELECT, INSERT, UPDATE ON contextai.web_channels TO contextai_runtime;
GRANT SELECT, INSERT, DELETE ON contextai.web_visitors TO contextai_runtime;
GRANT UPDATE (conversation) ON contextai.web_visitors TO contextai_runtime;
GRANT SELECT ON contextai.workspaces TO contextai_runtime;
GRANT UPDATE (name, instructions, auto_handoff, tone, reply_language, workspace_name, workspace_mark, onboarding_hidden, onboarding_steps, agent_profile,
  ai_lease, ai_lease_expires)
  ON contextai.workspaces TO contextai_runtime;
DROP POLICY IF EXISTS account_scope ON contextai.workspaces;
CREATE POLICY account_scope ON contextai.workspaces TO contextai_runtime
  USING (id = current_setting('contextai.workspace', true) AND owner_user_id IS NOT NULL)
  WITH CHECK (id = current_setting('contextai.workspace', true) AND owner_user_id IS NOT NULL);
DO $policies$
DECLARE relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY['conversations','conversation_events','messages','documents','chunks','gemini_credentials','web_channels','web_visitors']
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS account_scope ON contextai.%I', relation);
    EXECUTE format('CREATE POLICY account_scope ON contextai.%I TO contextai_runtime USING
      (workspace IN (SELECT id FROM contextai.workspaces)) WITH CHECK
      (workspace IN (SELECT id FROM contextai.workspaces))', relation);
  END LOOP;
END;
$policies$;
DROP POLICY IF EXISTS account_scope ON contextai.rate_limits;
CREATE POLICY account_scope ON contextai.rate_limits TO contextai_runtime USING
  (right(bucket, 65) = ':' || current_setting('contextai.workspace', true))
  WITH CHECK (right(bucket, 65) = ':' || current_setting('contextai.workspace', true));
`;
