-- Historical identities stay historical; anonymous submissions are never linked.
ALTER TABLE radio_poll_submission ADD COLUMN identity_source varchar(20);
UPDATE radio_poll_submission SET identity_source=CASE WHEN identified THEN 'legacy_profile' ELSE 'device' END;
ALTER TABLE radio_poll_submission ALTER COLUMN identity_source SET NOT NULL;
ALTER TABLE radio_poll_submission ADD CONSTRAINT radio_poll_submission_identity_source CHECK (
 (identity_source='device' AND NOT identified) OR
 (identity_source IN ('legacy_profile','account88') AND identified AND listener_profile_id IS NOT NULL)
);
CREATE UNIQUE INDEX radio_poll_submission_account88_profile_unique
 ON radio_poll_submission(radio_key,poll_id,listener_profile_id) WHERE identity_source='account88';
