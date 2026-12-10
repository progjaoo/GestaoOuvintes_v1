-- Opt-in only. No existing campaign is migrated or activated.
CREATE TABLE promotion_policy (
 campaign_id uuid PRIMARY KEY REFERENCES campaign(id) ON DELETE RESTRICT,
 current_version integer NOT NULL CHECK(current_version > 0),
 enrollment_enabled boolean NOT NULL DEFAULT false,
 next_number bigint NOT NULL DEFAULT 1 CHECK(next_number > 0)
);
CREATE TABLE promotion_rule (
 campaign_id uuid NOT NULL REFERENCES promotion_policy(campaign_id) ON DELETE RESTRICT,
 version integer NOT NULL CHECK(version > 0),
 regulation text NOT NULL CHECK(length(regulation) BETWEEN 20 AND 12000),
 external_requirements text NOT NULL CHECK(length(external_requirements) <= 2000),
 created_by uuid NOT NULL REFERENCES admin_user(id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(campaign_id,version)
);
ALTER TABLE promotion_policy ADD CONSTRAINT promotion_policy_current_rule_fk FOREIGN KEY(campaign_id,current_version) REFERENCES promotion_rule(campaign_id,version) DEFERRABLE INITIALLY DEFERRED;
CREATE TABLE promotion_entry (
 receipt uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 campaign_id uuid NOT NULL,
 listener_profile_id uuid NOT NULL REFERENCES listener_profile(id) ON DELETE RESTRICT,
 participation_id uuid NOT NULL UNIQUE REFERENCES campaign_participation(id) ON DELETE RESTRICT,
 rule_version integer NOT NULL,
 registration_number bigint NOT NULL CHECK(registration_number > 0),
 accepted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(campaign_id,listener_profile_id),
 UNIQUE(campaign_id,registration_number),
 FOREIGN KEY(campaign_id,rule_version) REFERENCES promotion_rule(campaign_id,version) ON DELETE RESTRICT
);
-- The campaign row is the shared serialization point for configuration and ALL entry paths.
CREATE FUNCTION guard_promotion_legacy_entry() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM 1 FROM campaign WHERE id=NEW.campaign_id FOR UPDATE;
 IF EXISTS(SELECT 1 FROM promotion_policy WHERE campaign_id=NEW.campaign_id) THEN
  IF TG_TABLE_NAME='listener_registration' THEN
   RAISE EXCEPTION 'Authenticated promotion entry required' USING ERRCODE='23514';
  END IF;
  IF NOT EXISTS(
   SELECT 1 FROM promotion_entry e WHERE e.campaign_id=NEW.campaign_id
    AND e.listener_profile_id=NEW.listener_profile_id AND e.participation_id=NEW.id
  ) THEN RAISE EXCEPTION 'Authenticated promotion entry required' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
-- Deferred participation guard permits the authenticated transaction to insert its receipt.
CREATE CONSTRAINT TRIGGER promotion_participation_guard AFTER INSERT OR UPDATE ON campaign_participation DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION guard_promotion_legacy_entry();
CREATE TRIGGER promotion_registration_guard BEFORE INSERT OR UPDATE ON listener_registration FOR EACH ROW EXECUTE FUNCTION guard_promotion_legacy_entry();
CREATE FUNCTION immutable_promotion_rule() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Promotion rules are immutable' USING ERRCODE='23514'; END $$;
CREATE TRIGGER immutable_promotion_rule BEFORE UPDATE OR DELETE ON promotion_rule FOR EACH ROW EXECUTE FUNCTION immutable_promotion_rule();
CREATE FUNCTION freeze_promotion_campaign() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM promotion_entry WHERE campaign_id=OLD.id) AND
 (NEW.slug,NEW.type,NEW.starts_at,NEW.ends_at,NEW.privacy_notice_version,NEW.privacy_notice_url,NEW.terms_url,NEW.description)
 IS DISTINCT FROM (OLD.slug,OLD.type,OLD.starts_at,OLD.ends_at,OLD.privacy_notice_version,OLD.privacy_notice_url,OLD.terms_url,OLD.description)
 THEN RAISE EXCEPTION 'Promotion rules are frozen' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER freeze_promotion_campaign BEFORE UPDATE ON campaign FOR EACH ROW EXECUTE FUNCTION freeze_promotion_campaign();
