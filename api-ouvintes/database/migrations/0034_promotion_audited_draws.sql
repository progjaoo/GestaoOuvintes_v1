-- Additive: no new grants, no opt-in of existing campaigns.
ALTER TABLE promotion_rule ADD COLUMN winner_count integer NOT NULL DEFAULT 1 CHECK(winner_count BETWEEN 1 AND 100);
ALTER TABLE promotion_rule ADD COLUMN alternate_count integer NOT NULL DEFAULT 0 CHECK(alternate_count BETWEEN 0 AND 100);

CREATE TABLE promotion_draw (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 campaign_id uuid NOT NULL REFERENCES promotion_policy(campaign_id) ON DELETE RESTRICT,
 sequence integer NOT NULL CHECK(sequence>0),
 rule_version integer NOT NULL,
 winner_count integer NOT NULL CHECK(winner_count BETWEEN 1 AND 100),
 alternate_count integer NOT NULL CHECK(alternate_count BETWEEN 0 AND 100),
 candidate_count integer NOT NULL CHECK(candidate_count>=winner_count+alternate_count),
 candidate_hash char(64) NOT NULL CHECK(candidate_hash ~ '^[0-9a-f]{64}$'),
 algorithm text NOT NULL CHECK(algorithm='node_crypto_partial_fisher_yates_v1'),
 candidates jsonb NOT NULL CHECK(jsonb_typeof(candidates)='array' AND jsonb_array_length(candidates)=candidate_count),
 selections jsonb NOT NULL CHECK(jsonb_typeof(selections)='array' AND jsonb_array_length(selections)=winner_count+alternate_count),
 executed_by uuid NOT NULL REFERENCES admin_user(id) ON DELETE RESTRICT,
 previous_draw_id uuid REFERENCES promotion_draw(id) ON DELETE RESTRICT,
 request_token uuid NOT NULL UNIQUE,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(campaign_id,sequence),
 FOREIGN KEY(campaign_id,rule_version) REFERENCES promotion_rule(campaign_id,version) ON DELETE RESTRICT
);
CREATE TABLE promotion_redraw_request (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 campaign_id uuid NOT NULL REFERENCES promotion_policy(campaign_id) ON DELETE RESTRICT,
 previous_draw_id uuid NOT NULL UNIQUE REFERENCES promotion_draw(id) ON DELETE RESTRICT,
 reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 10 AND 1000),
 requested_by uuid NOT NULL REFERENCES admin_user(id) ON DELETE RESTRICT,
 requester_session_id uuid NOT NULL REFERENCES admin_session(id) ON DELETE RESTRICT,
 requester_authz_version integer NOT NULL CHECK(requester_authz_version>0),
 request_token uuid NOT NULL UNIQUE,
 requested_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE promotion_redraw_approval (
 request_id uuid PRIMARY KEY REFERENCES promotion_redraw_request(id) ON DELETE RESTRICT,
 approved_by uuid NOT NULL REFERENCES admin_user(id) ON DELETE RESTRICT,
 draw_id uuid NOT NULL UNIQUE REFERENCES promotion_draw(id) ON DELETE RESTRICT,
 request_token uuid NOT NULL UNIQUE,
 approved_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE FUNCTION immutable_promotion_draw_audit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Promotion draw audit is immutable' USING ERRCODE='23514'; END $$;
CREATE TRIGGER immutable_promotion_draw BEFORE UPDATE OR DELETE ON promotion_draw FOR EACH ROW EXECUTE FUNCTION immutable_promotion_draw_audit();
CREATE TRIGGER immutable_promotion_redraw_request BEFORE UPDATE OR DELETE ON promotion_redraw_request FOR EACH ROW EXECUTE FUNCTION immutable_promotion_draw_audit();
CREATE TRIGGER immutable_promotion_redraw_approval BEFORE UPDATE OR DELETE ON promotion_redraw_approval FOR EACH ROW EXECUTE FUNCTION immutable_promotion_draw_audit();

-- Defense in depth against direct use of legacy code, independent of runtime flags.
CREATE FUNCTION block_legacy_protected_draw() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM 1 FROM campaign WHERE id=NEW.campaign_id FOR UPDATE;
 IF EXISTS(SELECT 1 FROM promotion_policy WHERE campaign_id=NEW.campaign_id) THEN
  RAISE EXCEPTION 'Use audited promotion draw workflow' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER block_legacy_protected_draw BEFORE INSERT ON sweepstake_draw FOR EACH ROW EXECUTE FUNCTION block_legacy_protected_draw();
CREATE FUNCTION validate_promotion_draw_links() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r promotion_redraw_request;
BEGIN
 IF TG_TABLE_NAME='promotion_redraw_request' THEN
  IF NOT EXISTS(SELECT 1 FROM promotion_draw WHERE id=NEW.previous_draw_id AND campaign_id=NEW.campaign_id) THEN
   RAISE EXCEPTION 'Invalid redraw campaign' USING ERRCODE='23514';
  END IF;
 ELSE
  SELECT * INTO r FROM promotion_redraw_request WHERE id=NEW.request_id;
  IF NEW.approved_by=r.requested_by OR NOT EXISTS(SELECT 1 FROM promotion_draw WHERE id=NEW.draw_id AND campaign_id=r.campaign_id AND previous_draw_id=r.previous_draw_id) THEN
   RAISE EXCEPTION 'Independent redraw approval required' USING ERRCODE='23514';
  END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER validate_promotion_redraw_request BEFORE INSERT ON promotion_redraw_request FOR EACH ROW EXECUTE FUNCTION validate_promotion_draw_links();
CREATE TRIGGER validate_promotion_redraw_approval BEFORE INSERT ON promotion_redraw_approval FOR EACH ROW EXECUTE FUNCTION validate_promotion_draw_links();
