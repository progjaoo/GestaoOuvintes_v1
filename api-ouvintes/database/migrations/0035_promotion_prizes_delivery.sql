-- Capabilities only: deliberately NO grants or existing campaign activation.
INSERT INTO permission(key,description) VALUES
 ('promotion.prize.read','Consultar premios e contemplados de promocoes'),
 ('promotion.prize.manage','Configurar catalogo de premios'),
 ('promotion.award.allocate','Alocar premios a contemplados'),
 ('promotion.award.verify','Conferir manualmente condicoes e documento'),
 ('promotion.award.contact','Registrar tentativa manual de contato'),
 ('promotion.award.deliver','Confirmar retirada e consultar identidade de retirante')
 ON CONFLICT(key) DO NOTHING;
CREATE TABLE promotion_prize (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 campaign_id uuid NOT NULL REFERENCES promotion_policy(campaign_id) ON DELETE RESTRICT,
 title varchar(160) NOT NULL,description varchar(1000) NOT NULL,
 quantity integer NOT NULL CHECK(quantity BETWEEN 1 AND 100),
 pickup_location varchar(160) NOT NULL,pickup_address varchar(500) NOT NULL,pickup_instructions varchar(500) NOT NULL,
 pickup_deadline timestamptz NOT NULL,allow_third_party boolean NOT NULL DEFAULT false,
 version integer NOT NULL DEFAULT 1 CHECK(version>0),
 created_by uuid NOT NULL REFERENCES admin_user(id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(id,campaign_id)
);
CREATE TABLE promotion_award (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),campaign_id uuid NOT NULL,
 prize_id uuid NOT NULL,draw_id uuid NOT NULL REFERENCES promotion_draw(id) ON DELETE RESTRICT,
 receipt uuid NOT NULL REFERENCES promotion_entry(receipt) ON DELETE RESTRICT,
 lifecycle varchar(20) NOT NULL DEFAULT 'active' CHECK(lifecycle IN ('active','cancelled')),
 external_status varchar(20) NOT NULL DEFAULT 'pending' CHECK(external_status IN ('pending','approved','impeded')),
 document_status varchar(20) NOT NULL DEFAULT 'pending' CHECK(document_status IN ('pending','approved','impeded')),
 version integer NOT NULL DEFAULT 1 CHECK(version>0),
 allocated_by uuid NOT NULL REFERENCES admin_user(id) ON DELETE RESTRICT,
 allocated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(campaign_id,receipt),UNIQUE(id,campaign_id),
 FOREIGN KEY(prize_id,campaign_id) REFERENCES promotion_prize(id,campaign_id) ON DELETE RESTRICT
);
CREATE TABLE promotion_award_verification (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),award_id uuid NOT NULL REFERENCES promotion_award(id) ON DELETE RESTRICT,
 external_status varchar(20) NOT NULL CHECK(external_status IN ('pending','approved','impeded')),
 document_status varchar(20) NOT NULL CHECK(document_status IN ('pending','approved','impeded')),
 reason varchar(1000) NOT NULL CHECK(length(trim(reason)) BETWEEN 10 AND 1000),
 version integer NOT NULL CHECK(version>1),performed_by uuid NOT NULL REFERENCES admin_user(id) ON DELETE RESTRICT,
 performed_at timestamptz NOT NULL DEFAULT clock_timestamp(),UNIQUE(award_id,version)
);
CREATE TABLE promotion_award_contact (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),award_id uuid NOT NULL REFERENCES promotion_award(id) ON DELETE RESTRICT,
 channel varchar(20) NOT NULL CHECK(channel IN ('phone','whatsapp','email')),
 outcome varchar(20) NOT NULL CHECK(outcome IN ('reached','no_answer','invalid_contact')),
 note varchar(1000) NOT NULL,version integer NOT NULL CHECK(version>1),
 performed_by uuid NOT NULL REFERENCES admin_user(id) ON DELETE RESTRICT,performed_at timestamptz NOT NULL DEFAULT clock_timestamp(),UNIQUE(award_id,version)
);
CREATE TABLE promotion_award_delivery (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),award_id uuid NOT NULL UNIQUE REFERENCES promotion_award(id) ON DELETE RESTRICT,
 recipient_kind varchar(20) NOT NULL CHECK(recipient_kind IN ('self','third_party')),
 reference uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
 delivered_by uuid NOT NULL REFERENCES admin_user(id) ON DELETE RESTRICT,delivered_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
-- Store references, never response copies/PII. Payload hash binds each retry to actor/input.
CREATE TABLE promotion_award_operation (
 request_token uuid PRIMARY KEY,campaign_id uuid NOT NULL REFERENCES promotion_policy(campaign_id) ON DELETE RESTRICT,
 action varchar(30) NOT NULL,actor_id uuid NOT NULL REFERENCES admin_user(id) ON DELETE RESTRICT,
 payload_hash char(64) NOT NULL,result_id uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX promotion_award_campaign_idx ON promotion_award(campaign_id,allocated_at DESC,id DESC);
CREATE FUNCTION guard_promotion_prize() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP<>'INSERT' AND EXISTS(SELECT 1 FROM promotion_award WHERE prize_id=OLD.id) THEN
  RAISE EXCEPTION 'Allocated prize is frozen' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_promotion_prize BEFORE UPDATE OR DELETE ON promotion_prize FOR EACH ROW EXECUTE FUNCTION guard_promotion_prize();
CREATE TRIGGER immutable_award_verification BEFORE UPDATE OR DELETE ON promotion_award_verification FOR EACH ROW EXECUTE FUNCTION immutable_promotion_draw_audit();
CREATE TRIGGER immutable_award_contact BEFORE UPDATE OR DELETE ON promotion_award_contact FOR EACH ROW EXECUTE FUNCTION immutable_promotion_draw_audit();
CREATE TRIGGER immutable_award_delivery BEFORE UPDATE OR DELETE ON promotion_award_delivery FOR EACH ROW EXECUTE FUNCTION immutable_promotion_draw_audit();
CREATE TRIGGER immutable_award_operation BEFORE UPDATE OR DELETE ON promotion_award_operation FOR EACH ROW EXECUTE FUNCTION immutable_promotion_draw_audit();
CREATE FUNCTION guard_award_draw_liability() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM 1 FROM campaign WHERE id=NEW.campaign_id FOR UPDATE;
 IF EXISTS(SELECT 1 FROM promotion_award a WHERE a.campaign_id=NEW.campaign_id AND (a.lifecycle='active' OR EXISTS(SELECT 1 FROM promotion_award_delivery d WHERE d.award_id=a.id))) THEN
  RAISE EXCEPTION 'Allocated awards prevent redraw' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_award_draw_liability BEFORE INSERT ON promotion_draw FOR EACH ROW EXECUTE FUNCTION guard_award_draw_liability();
CREATE TRIGGER guard_award_redraw_liability BEFORE INSERT ON promotion_redraw_request FOR EACH ROW EXECUTE FUNCTION guard_award_draw_liability();
CREATE TABLE promotion_award_replacement (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),previous_award_id uuid NOT NULL UNIQUE REFERENCES promotion_award(id) ON DELETE RESTRICT,
 new_award_id uuid NOT NULL UNIQUE REFERENCES promotion_award(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
 reason varchar(1000) NOT NULL CHECK(length(trim(reason)) BETWEEN 10 AND 1000),
 performed_by uuid NOT NULL REFERENCES admin_user(id) ON DELETE RESTRICT,performed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TRIGGER immutable_award_replacement BEFORE UPDATE OR DELETE ON promotion_award_replacement FOR EACH ROW EXECUTE FUNCTION immutable_promotion_draw_audit();
CREATE FUNCTION guard_promotion_award_allocation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE d promotion_draw; cap integer;
BEGIN
 PERFORM 1 FROM campaign WHERE id=NEW.campaign_id FOR UPDATE;
 SELECT * INTO d FROM promotion_draw WHERE campaign_id=NEW.campaign_id ORDER BY sequence DESC LIMIT 1;
 IF d.id IS DISTINCT FROM NEW.draw_id OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(d.selections) s WHERE s->>'receipt'=NEW.receipt::text AND (s->>'kind'='winner' OR (s->>'kind'='alternate' AND EXISTS(SELECT 1 FROM promotion_award_replacement x WHERE x.new_award_id=NEW.id))))
 OR NOT EXISTS(SELECT 1 FROM promotion_entry WHERE receipt=NEW.receipt AND campaign_id=NEW.campaign_id) THEN
  RAISE EXCEPTION 'Current winner required' USING ERRCODE='23514';
 END IF;
 SELECT quantity INTO cap FROM promotion_prize WHERE id=NEW.prize_id AND campaign_id=NEW.campaign_id;
 IF (SELECT count(*) FROM promotion_award WHERE prize_id=NEW.prize_id AND lifecycle='active')>=cap THEN
  RAISE EXCEPTION 'Prize inventory exhausted' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_promotion_award_allocation BEFORE INSERT ON promotion_award FOR EACH ROW EXECUTE FUNCTION guard_promotion_award_allocation();
CREATE FUNCTION guard_promotion_delivery() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE a promotion_award; p promotion_prize;
BEGIN
 SELECT * INTO a FROM promotion_award WHERE id=NEW.award_id FOR UPDATE;
 SELECT * INTO p FROM promotion_prize WHERE id=a.prize_id;
 IF a.lifecycle<>'active' OR a.external_status<>'approved' OR a.document_status<>'approved' OR p.pickup_deadline<=clock_timestamp()
 OR (NEW.recipient_kind='third_party' AND NOT p.allow_third_party) THEN
  RAISE EXCEPTION 'Approved nonexpired pickup required' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_promotion_delivery BEFORE INSERT ON promotion_award_delivery FOR EACH ROW EXECUTE FUNCTION guard_promotion_delivery();
