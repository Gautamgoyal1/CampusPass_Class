-- Safe to re-run. This adds an index without changing event or user data.
-- Existing UNIQUE (user_id, event_id) supports per-user reads, not event counts.
CREATE INDEX IF NOT EXISTS rsvps_event_id_idx ON rsvps (event_id);
