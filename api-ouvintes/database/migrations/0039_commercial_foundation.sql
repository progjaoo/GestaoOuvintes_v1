-- Commercial B2B context: no relation to listener identities or legacy campaigns.
CREATE TABLE commercial_contacts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 email_normalized varchar(254) NOT NULL UNIQUE,
 name varchar(120) NOT NULL,
 advertiser_status varchar(16) NOT NULL DEFAULT 'unverified' CHECK (advertiser_status IN ('unverified','active','inactive')),
 email_verified_at timestamptz,
 validated_by uuid REFERENCES admin_user(id) ON DELETE RESTRICT,
 validated_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK (advertiser_status <> 'active' OR (validated_by IS NOT NULL AND validated_at IS NOT NULL))
);
CREATE TABLE commercial_inquiries (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 receipt varchar(100) NOT NULL UNIQUE,
 idempotency_key uuid NOT NULL UNIQUE,
 payload_hash char(64) NOT NULL,
 contact_id uuid NOT NULL REFERENCES commercial_contacts(id) ON DELETE RESTRICT,
 payload jsonb NOT NULL,
 program_snapshot jsonb,
 state varchar(24) NOT NULL DEFAULT 'received' CHECK (state IN ('received','assigned','in_progress','proposal_sent','won','lost','archived')),
 assigned_to uuid REFERENCES admin_user(id) ON DELETE RESTRICT,
 version integer NOT NULL DEFAULT 1,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX commercial_inquiry_queue_idx ON commercial_inquiries(state,created_at DESC,id);
CREATE TABLE commercial_inquiry_history (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 inquiry_id uuid NOT NULL REFERENCES commercial_inquiries(id) ON DELETE RESTRICT,
 actor_id uuid REFERENCES admin_user(id) ON DELETE RESTRICT,
 kind varchar(40) NOT NULL,
 details jsonb NOT NULL DEFAULT '{}',
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE commercial_outbox (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 aggregate_id uuid NOT NULL REFERENCES commercial_inquiries(id) ON DELETE RESTRICT,
 kind varchar(40) NOT NULL,
 state varchar(16) NOT NULL DEFAULT 'held' CHECK (state IN ('held','pending','processing','sent','failed')),
 attempts integer NOT NULL DEFAULT 0,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(aggregate_id,kind)
);
CREATE TABLE commercial_update_subscriptions (
 contact_id uuid PRIMARY KEY REFERENCES commercial_contacts(id) ON DELETE RESTRICT,
 state varchar(24) NOT NULL DEFAULT 'pending_confirmation' CHECK (state IN ('pending_confirmation','confirmed','unsubscribed','suppressed')),
 consent_version varchar(80),
 consent_at timestamptz,
 confirmed_at timestamptz,
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK (state <> 'confirmed' OR (confirmed_at IS NOT NULL AND consent_at IS NOT NULL AND consent_version IS NOT NULL))
);
CREATE TABLE commercial_consent_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 contact_id uuid NOT NULL REFERENCES commercial_contacts(id) ON DELETE RESTRICT,
 kind varchar(32) NOT NULL CHECK (kind IN ('intent','confirmed','revoked','suppressed')),
 notice_version varchar(80) NOT NULL,
 origin varchar(40) NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE commercial_suppressions (
 contact_id uuid PRIMARY KEY REFERENCES commercial_contacts(id) ON DELETE RESTRICT,
 reason varchar(24) NOT NULL CHECK (reason IN ('hard_bounce','complaint','manual')),
 created_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO permission(key,description) VALUES
 ('commercial.inquiries.read','Consultar propostas comerciais'),
 ('commercial.inquiries.manage','Gerir propostas comerciais'),
 ('commercial.contacts.manage','Validar contatos anunciantes'),
 ('commercial.updates.manage','Preparar novidades comerciais'),
 ('commercial.updates.send','Enviar novidades comerciais')
ON CONFLICT(key) DO NOTHING;
-- No role receives these permissions automatically.
