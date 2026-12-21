-- Store only event identity, ordering and a digest; never retain the provider payload.
CREATE TABLE public_account_webhook_event (
  event_id varchar(255) PRIMARY KEY,
  issuer varchar(255) NOT NULL,
  subject varchar(255),
  event_type varchar(120) NOT NULL,
  event_timestamp timestamptz NOT NULL,
  payload_sha256 varchar(64) NOT NULL CHECK(payload_sha256 ~ '^[a-f0-9]{64}$'),
  processed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX public_account_webhook_event_subject_time_idx
  ON public_account_webhook_event(issuer,subject,event_timestamp DESC) WHERE subject IS NOT NULL;

-- A deletion tombstone also covers a provider identity that has never completed onboarding.
CREATE TABLE public_account_provider_state (
  issuer varchar(255) NOT NULL,
  subject varchar(255) NOT NULL,
  state varchar(20) NOT NULL CHECK(state IN ('active','blocked','deleted')),
  event_timestamp timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(issuer,subject)
);
