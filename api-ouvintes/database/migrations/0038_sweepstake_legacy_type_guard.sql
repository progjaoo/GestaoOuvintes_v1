-- Prevent an old generic edit from manufacturing a new legacy sweepstake in two steps.
CREATE OR REPLACE FUNCTION guard_sweepstake_campaign_write() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF ((TG_OP='INSERT' AND NEW.type='sweepstake')
 OR (TG_OP='UPDATE' AND NEW.type='sweepstake' AND OLD.type<>'sweepstake')
 OR (TG_OP='UPDATE' AND EXISTS(SELECT 1 FROM sweepstake_profile WHERE campaign_id=NEW.id)))
 AND NOT sweepstake_is_writer() THEN RAISE EXCEPTION 'Sweepstake module writer required' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
