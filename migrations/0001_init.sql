-- Initial D1 schema for job-hunt-agent

CREATE TABLE IF NOT EXISTS profiles (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  file_name TEXT NOT NULL,
  file_hash TEXT NOT NULL,
  profile_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS source_snapshots (
  source_id TEXT PRIMARY KEY,
  content_hash TEXT NOT NULL,
  checked_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  track TEXT NOT NULL CHECK (track IN ('psu', 'swe_ai')),
  source TEXT NOT NULL,
  title TEXT NOT NULL,
  company_or_org TEXT NOT NULL,
  url TEXT NOT NULL,
  location TEXT NOT NULL,
  employment_type TEXT NOT NULL,
  gate_type TEXT NOT NULL DEFAULT 'unknown',
  is_upcoming INTEGER NOT NULL DEFAULT 0,
  max_age INTEGER,
  summary_text TEXT NOT NULL,
  company_rating_score REAL,
  company_rating_note TEXT,
  published_at TEXT,
  fetched_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_jobs_track_fetched ON jobs(track, fetched_at);

CREATE TABLE IF NOT EXISTS job_matches (
  job_id TEXT NOT NULL,
  profile_id TEXT NOT NULL,
  eligible INTEGER NOT NULL,
  score INTEGER NOT NULL,
  reason TEXT NOT NULL,
  requirements_note TEXT NOT NULL,
  matched_at TEXT NOT NULL,
  emailed_at TEXT,
  PRIMARY KEY (job_id, profile_id)
);

CREATE INDEX IF NOT EXISTS idx_matches_pending ON job_matches(emailed_at, eligible, score);

CREATE TABLE IF NOT EXISTS company_ratings (
  company_norm TEXT PRIMARY KEY,
  score REAL NOT NULL,
  source TEXT NOT NULL,
  summary TEXT NOT NULL,
  checked_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS digest_runs (
  digest_id TEXT PRIMARY KEY,
  sent_at TEXT NOT NULL,
  item_count INTEGER NOT NULL,
  status TEXT NOT NULL
);
