-- Track per-source ingestion status for Pipeline Health observability

CREATE TABLE IF NOT EXISTS source_runs (
  source_id TEXT PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('ok', 'unchanged', 'error')),
  items_found INTEGER NOT NULL DEFAULT 0,
  error_message TEXT,
  checked_at TEXT NOT NULL
);
