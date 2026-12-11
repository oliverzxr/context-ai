-- Apply in the dedicated Supabase Auth project using the SQL editor.
-- This counts every Auth user, including accounts awaiting email confirmation.
BEGIN;
LOCK TABLE auth.users IN SHARE ROW EXCLUSIVE MODE;
CREATE SCHEMA IF NOT EXISTS contextai;
-- The application schema must already exist in this same project.
-- A request authorized before account deletion cannot recreate an orphan workspace.
DO $workspace_owner$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = 'contextai.workspaces'::regclass
      AND conname = 'workspaces_auth_owner'
  ) THEN
    ALTER TABLE contextai.workspaces ADD CONSTRAINT workspaces_auth_owner
      FOREIGN KEY (owner_user_id) REFERENCES auth.users (id) ON DELETE CASCADE;
  END IF;
END;
$workspace_owner$;

CREATE TABLE IF NOT EXISTS contextai.signup_gate (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  enabled boolean NOT NULL DEFAULT false,
  account_limit integer NOT NULL DEFAULT 10 CHECK (account_limit BETWEEN 1 AND 1000),
  accounts integer NOT NULL CHECK (accounts >= 0)
);
ALTER TABLE contextai.signup_gate ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON contextai.signup_gate FROM PUBLIC;

INSERT INTO contextai.signup_gate (singleton, accounts)
SELECT true, count(*)::int FROM auth.users
ON CONFLICT (singleton) DO UPDATE SET accounts = EXCLUDED.accounts;

CREATE OR REPLACE FUNCTION contextai.enforce_signup_gate()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    UPDATE contextai.signup_gate SET accounts = greatest(0, accounts - 1) WHERE singleton;
  ELSE
    UPDATE contextai.signup_gate SET accounts = accounts + 1
    WHERE singleton AND enabled AND accounts < account_limit;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'ContextAI enrollment is unavailable';
    END IF;
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION contextai.enforce_signup_gate() FROM PUBLIC;
REVOKE ALL ON FUNCTION contextai.enforce_signup_gate() FROM anon, authenticated, service_role;
REVOKE ALL ON contextai.signup_gate FROM anon, authenticated, service_role;

DROP TRIGGER IF EXISTS contextai_signup_insert ON auth.users;
CREATE TRIGGER contextai_signup_insert AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION contextai.enforce_signup_gate();
DROP TRIGGER IF EXISTS contextai_signup_delete ON auth.users;
CREATE TRIGGER contextai_signup_delete AFTER DELETE ON auth.users
FOR EACH ROW EXECUTE FUNCTION contextai.enforce_signup_gate();
COMMIT;
