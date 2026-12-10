-- New module identities are additive; adoption is an explicit dry-run/fingerprint workflow.
CREATE TABLE sweepstake_profile (
 campaign_id uuid PRIMARY KEY REFERENCES campaign(id) ON DELETE RESTRICT,
 version integer NOT NULL DEFAULT 1 CHECK(version>0),archived boolean NOT NULL DEFAULT false,
 current_revision_id uuid,created_by uuid REFERENCES admin_user(id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE sweepstake_page_revision (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),campaign_id uuid NOT NULL REFERENCES sweepstake_profile(campaign_id) ON DELETE RESTRICT,
 version integer NOT NULL CHECK(version>0),content jsonb NOT NULL CHECK(jsonb_typeof(content)='object'),
 rule_version integer,created_by uuid NOT NULL REFERENCES admin_user(id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),UNIQUE(campaign_id,version),UNIQUE(campaign_id,id)
);
ALTER TABLE sweepstake_profile ADD CONSTRAINT sweepstake_current_revision_fk FOREIGN KEY(campaign_id,current_revision_id)
 REFERENCES sweepstake_page_revision(campaign_id,id) DEFERRABLE INITIALLY DEFERRED;
CREATE TABLE sweepstake_publication (
 campaign_id uuid PRIMARY KEY REFERENCES sweepstake_profile(campaign_id) ON DELETE RESTRICT,
 revision_id uuid NOT NULL,active boolean NOT NULL DEFAULT true,published_by uuid NOT NULL REFERENCES admin_user(id),
 published_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(campaign_id,revision_id) REFERENCES sweepstake_page_revision(campaign_id,id) ON DELETE RESTRICT
);
-- One global namespace for canonical paths AND aliases; routes are never reassigned to another campaign.
CREATE TABLE sweepstake_route_alias (
 path varchar(110) PRIMARY KEY CHECK(path ~ '^/sorteio-[a-z0-9]+(-[a-z0-9]+)*$'),
 campaign_id uuid NOT NULL REFERENCES sweepstake_profile(campaign_id) ON DELETE RESTRICT,
 canonical boolean NOT NULL DEFAULT false,created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE UNIQUE INDEX sweepstake_one_canonical ON sweepstake_route_alias(campaign_id) WHERE canonical;
CREATE TABLE sweepstake_asset (
 asset_id uuid PRIMARY KEY REFERENCES media_asset(id) ON DELETE RESTRICT,
 renditions jsonb NOT NULL CHECK(jsonb_typeof(renditions)='array'),created_by uuid NOT NULL REFERENCES admin_user(id)
);
CREATE TABLE sweepstake_revision_asset (
 revision_id uuid NOT NULL, campaign_id uuid NOT NULL,
 asset_id uuid NOT NULL REFERENCES sweepstake_asset(asset_id) ON DELETE RESTRICT,
 role text NOT NULL CHECK(role IN ('cover','gallery')),position integer NOT NULL CHECK(position BETWEEN 0 AND 6),
 PRIMARY KEY(revision_id,role,position),FOREIGN KEY(campaign_id,revision_id) REFERENCES sweepstake_page_revision(campaign_id,id) ON DELETE RESTRICT
);
CREATE TABLE sweepstake_operation (
 request_token uuid PRIMARY KEY,actor_id uuid NOT NULL REFERENCES admin_user(id),action text NOT NULL,
 payload_hash char(64) NOT NULL,result jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE sweepstake_history (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),campaign_id uuid NOT NULL REFERENCES sweepstake_profile(campaign_id),
 version integer NOT NULL,action text NOT NULL,actor_id uuid NOT NULL REFERENCES admin_user(id),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TRIGGER immutable_sweepstake_revision BEFORE UPDATE OR DELETE ON sweepstake_page_revision FOR EACH ROW EXECUTE FUNCTION immutable_promotion_draw_audit();
CREATE TRIGGER immutable_sweepstake_history BEFORE UPDATE OR DELETE ON sweepstake_history FOR EACH ROW EXECUTE FUNCTION immutable_promotion_draw_audit();
CREATE TRIGGER immutable_sweepstake_operation BEFORE UPDATE OR DELETE ON sweepstake_operation FOR EACH ROW EXECUTE FUNCTION immutable_promotion_draw_audit();
CREATE TRIGGER immutable_sweepstake_revision_asset BEFORE UPDATE OR DELETE ON sweepstake_revision_asset FOR EACH ROW EXECUTE FUNCTION immutable_promotion_draw_audit();
INSERT INTO permission(key,description) VALUES
 ('sweepstake.page.read','Consultar area editorial de sorteios'),('sweepstake.page.edit','Editar rascunhos de sorteios'),
 ('sweepstake.page.publish','Publicar ou retirar pagina de sorteio'),('sweepstake.entries.manage','Abrir pausar encerrar inscricoes'),
 ('sweepstake.archive','Arquivar sorteio'),('sweepstake.media.upload','Enviar imagens de sorteios'),
 ('sweepstake.adopt','Adotar politicas existentes apos inventario') ON CONFLICT DO NOTHING;
-- Block legacy entry at database level even before policy completion and after old-image rollback.
CREATE OR REPLACE FUNCTION guard_promotion_legacy_entry() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM 1 FROM campaign WHERE id=NEW.campaign_id FOR UPDATE;
 IF EXISTS(SELECT 1 FROM promotion_policy WHERE campaign_id=NEW.campaign_id)
 OR EXISTS(SELECT 1 FROM sweepstake_profile WHERE campaign_id=NEW.campaign_id) THEN
  IF TG_TABLE_NAME='listener_registration' THEN RAISE EXCEPTION 'Authenticated promotion required' USING ERRCODE='23514'; END IF;
  IF NOT EXISTS(SELECT 1 FROM promotion_entry e WHERE e.campaign_id=NEW.campaign_id AND e.listener_profile_id=NEW.listener_profile_id AND e.participation_id=NEW.id) THEN
   RAISE EXCEPTION 'Authenticated promotion required' USING ERRCODE='23514';
  END IF;
 END IF;RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION block_legacy_protected_draw() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM 1 FROM campaign WHERE id=NEW.campaign_id FOR UPDATE;
 IF EXISTS(SELECT 1 FROM promotion_policy WHERE campaign_id=NEW.campaign_id) OR EXISTS(SELECT 1 FROM sweepstake_profile WHERE campaign_id=NEW.campaign_id) THEN
  RAISE EXCEPTION 'Use audited promotion workflow' USING ERRCODE='23514';
 END IF;RETURN NEW;
END $$;
-- Serialize old rule writers with marker creation/adoption, and prevent marker removal through old SQL.
CREATE FUNCTION protect_sweepstake_material() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM 1 FROM campaign WHERE id=NEW.campaign_id FOR UPDATE;
 RETURN NEW;
END $$;
CREATE TRIGGER serialize_sweepstake_policy BEFORE INSERT OR UPDATE ON promotion_policy FOR EACH ROW EXECUTE FUNCTION protect_sweepstake_material();
ALTER TABLE institutional_banner ADD COLUMN sweepstake_id uuid REFERENCES sweepstake_profile(campaign_id) ON DELETE RESTRICT;
ALTER TABLE institutional_banner ADD COLUMN scroll_to_entry boolean NOT NULL DEFAULT false;
ALTER TABLE institutional_banner DROP CONSTRAINT institutional_banner_action_type_check;
ALTER TABLE institutional_banner DROP CONSTRAINT institutional_banner_action_state_check;
ALTER TABLE institutional_banner ADD CONSTRAINT institutional_banner_action_type_check CHECK(action_type IN ('none','external_url','listener_registration_modal','sweepstake_page'));
ALTER TABLE institutional_banner ADD CONSTRAINT institutional_banner_action_state_check CHECK(
 (action_type='external_url' AND destination_url IS NOT NULL AND sweepstake_id IS NULL AND NOT scroll_to_entry)
 OR (action_type IN ('none','listener_registration_modal') AND destination_url IS NULL AND NOT open_in_new_tab AND sweepstake_id IS NULL AND NOT scroll_to_entry)
 OR (action_type='sweepstake_page' AND destination_url IS NULL AND NOT open_in_new_tab AND sweepstake_id IS NOT NULL));
CREATE FUNCTION serialize_sweepstake_marker() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM 1 FROM campaign WHERE id=NEW.campaign_id FOR UPDATE;
 IF NOT EXISTS(SELECT 1 FROM promotion_policy WHERE campaign_id=NEW.campaign_id) AND (
 EXISTS(SELECT 1 FROM listener_registration WHERE campaign_id=NEW.campaign_id)
 OR EXISTS(SELECT 1 FROM campaign_participation WHERE campaign_id=NEW.campaign_id)
 OR EXISTS(SELECT 1 FROM sweepstake_draw WHERE campaign_id=NEW.campaign_id)) THEN
  RAISE EXCEPTION 'Legacy data cannot be adopted without promotion policy' USING ERRCODE='23514';
 END IF;RETURN NEW;
END $$;
CREATE TRIGGER serialize_sweepstake_marker BEFORE INSERT ON sweepstake_profile FOR EACH ROW EXECUTE FUNCTION serialize_sweepstake_marker();
CREATE FUNCTION block_marker_legacy_placement() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.campaign_id IS NOT NULL THEN
  PERFORM 1 FROM campaign WHERE id=NEW.campaign_id FOR UPDATE;
  IF EXISTS(SELECT 1 FROM sweepstake_profile WHERE campaign_id=NEW.campaign_id) THEN RAISE EXCEPTION 'Use sweepstake page destination' USING ERRCODE='23514'; END IF;
 END IF;RETURN NEW;
END $$;
CREATE TRIGGER block_marker_legacy_placement BEFORE INSERT OR UPDATE ON campaign_placement FOR EACH ROW EXECUTE FUNCTION block_marker_legacy_placement();
