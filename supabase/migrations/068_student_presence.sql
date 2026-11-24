-- Live presence tracking for portal users.
-- The student portal sends a heartbeat every 60 seconds which updates
-- profiles.last_seen_at. Admins treat users seen within the last few
-- minutes as "online".
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS profiles_last_seen_at_idx
  ON profiles (last_seen_at DESC)
  WHERE last_seen_at IS NOT NULL;
