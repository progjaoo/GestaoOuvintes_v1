CREATE TABLE music_request_policy (
  id smallint PRIMARY KEY CHECK (id = 1),
  requests_per_window integer NOT NULL DEFAULT 1 CHECK (requests_per_window BETWEEN 1 AND 5),
  window_seconds integer NOT NULL DEFAULT 3600 CHECK (window_seconds BETWEEN 900 AND 86400),
  updated_by_admin_user_id uuid REFERENCES admin_user(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO music_request_policy (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE music_request (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt varchar(11) NOT NULL UNIQUE,
  listener_account_id uuid NOT NULL REFERENCES listener_account(id) ON DELETE RESTRICT,
  listener_profile_id uuid NOT NULL REFERENCES listener_profile(id) ON DELETE RESTRICT,
  idempotency_key uuid NOT NULL,
  payload_hash char(64) NOT NULL,
  song_title varchar(120) NOT NULL,
  artist varchar(120) NOT NULL,
  message varchar(280),
  program_name varchar(160),
  status varchar(20) NOT NULL DEFAULT 'received'
    CHECK (status IN ('received', 'reviewing', 'attended', 'not_attended')),
  status_changed_by_admin_user_id uuid REFERENCES admin_user(id) ON DELETE SET NULL,
  status_changed_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (listener_account_id, idempotency_key)
);

CREATE INDEX music_request_profile_created_idx
  ON music_request (listener_profile_id, created_at DESC, id DESC);
CREATE INDEX music_request_queue_idx
  ON music_request (status, created_at DESC, id DESC);

CREATE TABLE music_request_admin_event (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_user_id uuid NOT NULL REFERENCES admin_user(id) ON DELETE RESTRICT,
  music_request_id uuid REFERENCES music_request(id) ON DELETE RESTRICT,
  action varchar(40) NOT NULL CHECK (action IN ('status_changed', 'policy_changed', 'handoff_prepared')),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX music_request_admin_event_created_idx
  ON music_request_admin_event (created_at DESC, id DESC);

INSERT INTO permission (key, description) VALUES
  ('music_request.read', 'Consultar pedidos de musica'),
  ('music_request.manage', 'Atualizar a situacao de pedidos de musica'),
  ('music_request.policy.manage', 'Configurar limite e intervalo de pedidos de musica')
ON CONFLICT (key) DO NOTHING;

-- No role or user receives these permissions automatically.
