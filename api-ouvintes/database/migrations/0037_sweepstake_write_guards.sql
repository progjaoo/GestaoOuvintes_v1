-- New module writes declare their transaction boundary. Old images never set this flag.
CREATE FUNCTION sweepstake_is_writer() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT COALESCE(current_setting('radio88.sweepstake_writer',true),'')='1' $$;
CREATE FUNCTION guard_sweepstake_campaign_write() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF ((TG_OP='INSERT' AND NEW.type='sweepstake') OR (TG_OP='UPDATE' AND EXISTS(SELECT 1 FROM sweepstake_profile WHERE campaign_id=NEW.id)))
 AND NOT sweepstake_is_writer() THEN RAISE EXCEPTION 'Sweepstake module writer required' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_sweepstake_campaign_write BEFORE INSERT OR UPDATE ON campaign FOR EACH ROW EXECUTE FUNCTION guard_sweepstake_campaign_write();
CREATE FUNCTION guard_sweepstake_policy_write() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM sweepstake_profile WHERE campaign_id=NEW.campaign_id) AND NOT sweepstake_is_writer() THEN
  IF TG_OP='INSERT' OR (NEW.current_version,NEW.enrollment_enabled) IS DISTINCT FROM (OLD.current_version,OLD.enrollment_enabled) THEN
   RAISE EXCEPTION 'Sweepstake module writer required' USING ERRCODE='23514';
  END IF;
 END IF;RETURN NEW;
END $$;
CREATE TRIGGER guard_sweepstake_policy_write BEFORE INSERT OR UPDATE ON promotion_policy FOR EACH ROW EXECUTE FUNCTION guard_sweepstake_policy_write();
CREATE FUNCTION guard_sweepstake_entry_publication() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM 1 FROM campaign WHERE id=NEW.campaign_id FOR UPDATE;
 IF EXISTS(SELECT 1 FROM sweepstake_profile WHERE campaign_id=NEW.campaign_id) AND NOT EXISTS(
  SELECT 1 FROM sweepstake_profile s JOIN sweepstake_publication p ON p.campaign_id=s.campaign_id AND p.revision_id=s.current_revision_id
  JOIN sweepstake_page_revision r ON r.id=p.revision_id JOIN promotion_policy policy ON policy.campaign_id=s.campaign_id
  JOIN campaign c ON c.id=s.campaign_id WHERE s.campaign_id=NEW.campaign_id AND NOT s.archived AND p.active
  AND r.rule_version=NEW.rule_version AND policy.current_version=NEW.rule_version AND policy.enrollment_enabled
  AND c.status='active' AND c.archived_at IS NULL AND c.starts_at<=clock_timestamp() AND (c.ends_at IS NULL OR c.ends_at>clock_timestamp())
 ) THEN RAISE EXCEPTION 'Current published sweepstake required' USING ERRCODE='23514'; END IF;RETURN NEW;
END $$;
CREATE TRIGGER guard_sweepstake_entry_publication BEFORE INSERT ON promotion_entry FOR EACH ROW EXECUTE FUNCTION guard_sweepstake_entry_publication();
CREATE FUNCTION guard_sweepstake_revision_material() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE previous jsonb;
BEGIN
 IF EXISTS(SELECT 1 FROM promotion_entry WHERE campaign_id=NEW.campaign_id) THEN
  SELECT r.content INTO previous FROM sweepstake_profile s JOIN sweepstake_page_revision r ON r.id=s.current_revision_id WHERE s.campaign_id=NEW.campaign_id;
  IF previous IS NOT NULL AND (previous-'cover'-'gallery') IS DISTINCT FROM (NEW.content-'cover'-'gallery') THEN
   RAISE EXCEPTION 'Accepted sweepstake material is frozen' USING ERRCODE='23514';
  END IF;
 END IF;RETURN NEW;
END $$;
CREATE TRIGGER guard_sweepstake_revision_material BEFORE INSERT ON sweepstake_page_revision FOR EACH ROW EXECUTE FUNCTION guard_sweepstake_revision_material();
