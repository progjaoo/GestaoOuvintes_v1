-- Persist operational health separately from the OAuth credential row and staged content.
ALTER TABLE radio_calendar_source
  ADD COLUMN last_attempt_at timestamptz,
  ADD COLUMN last_successful_read_at timestamptz,
  ADD COLUMN last_applied_at timestamptz,
  ADD COLUMN last_error_code varchar(80),
  ADD COLUMN sync_health_state varchar(24) NOT NULL DEFAULT 'never'
    CHECK (sync_health_state IN ('never','running','completed','partial','failed','resync_required'));

ALTER TABLE radio_calendar_sync_run
  DROP CONSTRAINT radio_calendar_sync_run_state_check,
  ADD CONSTRAINT radio_calendar_sync_run_state_check
    CHECK (state IN ('running','completed','partial','failed','resync_required','superseded'));
