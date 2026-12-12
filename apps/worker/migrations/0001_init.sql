CREATE TABLE IF NOT EXISTS ai_usage (
  uid TEXT PRIMARY KEY,
  free_used INTEGER NOT NULL DEFAULT 0,
  paid_used INTEGER NOT NULL DEFAULT 0,
  month TEXT NOT NULL DEFAULT '',
  pending_id TEXT,
  pending_until INTEGER,
  updated_at INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS collection_entries (
  uid TEXT NOT NULL,
  entry_key TEXT NOT NULL,
  kind TEXT NOT NULL,
  id TEXT NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0,
  data_json TEXT,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (uid, entry_key)
);

CREATE INDEX IF NOT EXISTS idx_collection_entries_uid_updated
  ON collection_entries (uid, updated_at);
