-- One-time intents bind a Clerk destination to one exact, recently authenticated legacy session.
-- Only the challenge digest is stored; this table contains no contact or CPF fields.
CREATE TABLE public_account_link_intent (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  public_account_id uuid NOT NULL REFERENCES public_account(id) ON DELETE RESTRICT,
  issuer varchar(255) NOT NULL CHECK (length(btrim(issuer)) > 0),
  subject varchar(255) NOT NULL CHECK (length(btrim(subject)) > 0),
  listener_account_id uuid NOT NULL REFERENCES listener_account(id) ON DELETE RESTRICT,
  listener_profile_id uuid NOT NULL REFERENCES listener_profile(id) ON DELETE RESTRICT,
  legacy_session_id uuid NOT NULL REFERENCES listener_account_session(id) ON DELETE RESTRICT,
  challenge_hash char(64) NOT NULL UNIQUE CHECK (challenge_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  CHECK (expires_at > created_at)
);

CREATE INDEX public_account_link_intent_target_idx
  ON public_account_link_intent (issuer, subject, created_at DESC);
CREATE INDEX public_account_link_intent_legacy_idx
  ON public_account_link_intent (listener_account_id, legacy_session_id, created_at DESC);
