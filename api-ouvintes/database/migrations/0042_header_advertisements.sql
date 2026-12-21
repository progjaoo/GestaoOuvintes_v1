CREATE TABLE institutional_header_advertisement_draft (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title varchar(160) NOT NULL,
  content_type varchar(8) NOT NULL,
  publication_state varchar(16) NOT NULL DEFAULT 'draft',
  display_order integer NOT NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz,
  content jsonb NOT NULL,
  created_by_admin_user_id uuid REFERENCES admin_user(id) ON DELETE SET NULL,
  updated_by_admin_user_id uuid REFERENCES admin_user(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT institutional_header_advertisement_content_type_check
    CHECK (content_type IN ('image', 'text')),
  CONSTRAINT institutional_header_advertisement_state_check
    CHECK (publication_state IN ('draft', 'active', 'paused', 'archived')),
  CONSTRAINT institutional_header_advertisement_order_check
    CHECK (display_order > 0),
  CONSTRAINT institutional_header_advertisement_window_check
    CHECK (ends_at IS NULL OR ends_at > starts_at),
  CONSTRAINT institutional_header_advertisement_content_check
    CHECK (jsonb_typeof(content) = 'object')
);

CREATE INDEX institutional_header_advertisement_state_order_idx
  ON institutional_header_advertisement_draft (publication_state, display_order);

CREATE TABLE institutional_header_advertisement_release (
  revision serial PRIMARY KEY,
  draft_revision integer NOT NULL,
  items jsonb NOT NULL,
  created_by_admin_user_id uuid REFERENCES admin_user(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT institutional_header_advertisement_release_draft_revision_check
    CHECK (draft_revision >= 0),
  CONSTRAINT institutional_header_advertisement_release_items_check
    CHECK (jsonb_typeof(items) = 'array')
);

CREATE TABLE institutional_header_advertisement_state (
  id integer PRIMARY KEY DEFAULT 1,
  draft_revision integer NOT NULL DEFAULT 0,
  published_revision integer REFERENCES institutional_header_advertisement_release(revision) ON DELETE RESTRICT,
  pending_revision integer REFERENCES institutional_header_advertisement_release(revision) ON DELETE RESTRICT,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT institutional_header_advertisement_state_singleton_check CHECK (id = 1),
  CONSTRAINT institutional_header_advertisement_state_draft_revision_check CHECK (draft_revision >= 0)
);

INSERT INTO institutional_header_advertisement_state (id) VALUES (1);

INSERT INTO permission (key, description) VALUES
  ('header_advertisement.read', 'Consultar anuncios da faixa superior institucional'),
  ('header_advertisement.edit', 'Criar, editar e ordenar rascunhos da faixa superior'),
  ('header_advertisement.upload', 'Enviar artes para anuncios da faixa superior'),
  ('header_advertisement.publish', 'Publicar revisoes da faixa superior institucional')
ON CONFLICT (key) DO NOTHING;

-- Catalog entries only; roles and users receive no permissions automatically.

CREATE FUNCTION reject_header_advertisement_release_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Published header advertisement releases are immutable.'
    USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER institutional_header_advertisement_release_immutable
BEFORE UPDATE OR DELETE ON institutional_header_advertisement_release
FOR EACH ROW EXECUTE FUNCTION reject_header_advertisement_release_mutation();
