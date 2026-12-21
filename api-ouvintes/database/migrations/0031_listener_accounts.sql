-- Additive listener identity. Existing profiles, registrations and draws are unchanged.
CREATE TABLE listener_account (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 listener_profile_id uuid UNIQUE REFERENCES listener_profile(id) ON DELETE RESTRICT,
 email_normalized varchar(254) NOT NULL UNIQUE,
 password_hash text NOT NULL,
 email_verified_at timestamptz,
 privacy_notice_version varchar(80) NOT NULL DEFAULT 'listener-account-v1-2026-11-20',
 privacy_accepted_at timestamptz NOT NULL DEFAULT now(),
 pending_profile text,
 pending_expires_at timestamptz,
 cpf_ciphertext text,
 cpf_lookup varchar(64) UNIQUE,
 cpf_last_two char(2),
 origin varchar(20) NOT NULL CHECK (origin IN ('web','expo_ios','expo_android')),
 status varchar(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','disabled')),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK (status <> 'active' OR (email_verified_at IS NOT NULL AND listener_profile_id IS NOT NULL AND cpf_lookup IS NOT NULL))
);
CREATE TABLE listener_account_token (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 account_id uuid NOT NULL REFERENCES listener_account(id) ON DELETE CASCADE,
 token_hash char(64) NOT NULL UNIQUE,
 kind varchar(10) NOT NULL CHECK (kind IN ('verify','reset')),
 expires_at timestamptz NOT NULL,
 used_at timestamptz,
 delivery_status varchar(20) NOT NULL DEFAULT 'pending',
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX listener_account_token_account_idx ON listener_account_token(account_id);
CREATE TABLE listener_account_session (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 account_id uuid NOT NULL REFERENCES listener_account(id) ON DELETE CASCADE,
 token_hash char(64) NOT NULL UNIQUE,
 transport varchar(10) NOT NULL CHECK (transport IN ('web','native')),
 expires_at timestamptz NOT NULL,
 revoked_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX listener_account_session_account_idx ON listener_account_session(account_id);
CREATE TABLE listener_account_rate (
 key_hash char(64) PRIMARY KEY,
 started_at timestamptz NOT NULL DEFAULT now(),
 attempts integer NOT NULL DEFAULT 1
);
CREATE TABLE listener_account_event (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 account_id uuid NOT NULL REFERENCES listener_account(id) ON DELETE RESTRICT,
 kind varchar(40) NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX listener_account_event_account_idx ON listener_account_event(account_id,created_at);
CREATE TABLE listener_account_email_job (
 token_id uuid PRIMARY KEY REFERENCES listener_account_token(id) ON DELETE CASCADE,
 payload_ciphertext text,
 attempts integer NOT NULL DEFAULT 0,
 next_attempt_at timestamptz NOT NULL DEFAULT now(),
 completed_at timestamptz
);
CREATE INDEX listener_account_email_job_due_idx ON listener_account_email_job(next_attempt_at) WHERE completed_at IS NULL;
