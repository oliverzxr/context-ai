-- Run only in isolated staging and inside the operator's transaction.
-- Set contextai.enrollment_salt and contextai.enrollment_digests transaction-locally.
LOCK TABLE auth.users IN SHARE ROW EXCLUSIVE MODE;

CREATE TABLE IF NOT EXISTS contextai.staging_enrollment (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  salt text NOT NULL CHECK (salt ~ '^[0-9a-f]{64}$'),
  digests text[] NOT NULL CHECK (cardinality(digests) = 2 AND digests[1] <> digests[2]),
  expires_at timestamptz NOT NULL
);
ALTER TABLE contextai.staging_enrollment ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON contextai.staging_enrollment FROM PUBLIC, anon, authenticated, service_role;

INSERT INTO contextai.staging_enrollment (salt, digests, expires_at)
VALUES (current_setting('contextai.enrollment_salt'),
        string_to_array(current_setting('contextai.enrollment_digests'), ','),
        now() + interval '48 hours')
ON CONFLICT (singleton) DO UPDATE
SET salt = EXCLUDED.salt, digests = EXCLUDED.digests, expires_at = EXCLUDED.expires_at;

CREATE OR REPLACE FUNCTION contextai.enforce_signup_gate()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    UPDATE contextai.signup_gate SET accounts = greatest(0, accounts - 1) WHERE singleton;
  ELSE
    UPDATE contextai.signup_gate SET accounts = accounts + 1
    WHERE singleton AND enabled AND accounts < account_limit AND EXISTS (
      SELECT 1 FROM contextai.staging_enrollment e
      WHERE e.singleton AND e.expires_at > now()
        AND encode(sha256(convert_to(e.salt || lower(btrim(NEW.email)), 'UTF8')), 'hex') = ANY(e.digests)
    );
    IF NOT FOUND THEN
      RAISE EXCEPTION 'ContextAI enrollment is unavailable';
    END IF;
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION contextai.enforce_signup_gate() FROM PUBLIC, anon, authenticated, service_role;
