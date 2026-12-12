CREATE TABLE IF NOT EXISTS sync_migrations (
  uid TEXT PRIMARY KEY,
  firestore_imported_at INTEGER NOT NULL DEFAULT 0,
  last_attempt_at INTEGER NOT NULL DEFAULT 0
);
