CREATE INDEX IF NOT EXISTS campaign_participation_listener_history_idx
  ON campaign_participation (listener_profile_id, created_at DESC, id DESC);
