ALTER TABLE music_request_admin_event
  DROP CONSTRAINT IF EXISTS music_request_admin_event_music_request_id_fkey;

ALTER TABLE music_request_admin_event
  ADD CONSTRAINT music_request_admin_event_music_request_id_fkey
  FOREIGN KEY (music_request_id) REFERENCES music_request(id) ON DELETE SET NULL;

CREATE INDEX music_request_retention_idx ON music_request (created_at);
