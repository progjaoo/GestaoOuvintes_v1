-- Account 88 identity links verified external identities to the existing listener account/profile.
-- CPF and promotion/poll data remain on their existing listener-domain tables.
CREATE TABLE public_account (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  state varchar(20) NOT NULL DEFAULT 'onboarding'
    CHECK (state IN ('onboarding', 'active', 'blocked', 'closed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public_account_credential (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  public_account_id uuid NOT NULL REFERENCES public_account(id) ON DELETE RESTRICT,
  issuer varchar(255) NOT NULL CHECK (length(btrim(issuer)) > 0),
  subject varchar(255) NOT NULL CHECK (length(btrim(subject)) > 0),
  status varchar(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (issuer, subject)
);

CREATE INDEX public_account_credential_account_status_idx
  ON public_account_credential (public_account_id, status);

ALTER TABLE listener_account
  ADD COLUMN public_account_id uuid REFERENCES public_account(id) ON DELETE RESTRICT,
  ADD COLUMN auth_mode varchar(20) NOT NULL DEFAULT 'legacy'
    CHECK (auth_mode IN ('legacy', 'clerk'));

ALTER TABLE listener_account
  ADD CONSTRAINT listener_account_public_account_id_unique UNIQUE (public_account_id);

ALTER TABLE listener_account
  ALTER COLUMN password_hash DROP NOT NULL;

ALTER TABLE listener_account
  ADD CONSTRAINT listener_account_auth_credential_check
  CHECK (
    (auth_mode = 'legacy' AND password_hash IS NOT NULL)
    OR
    (auth_mode = 'clerk' AND public_account_id IS NOT NULL AND password_hash IS NULL)
  );
