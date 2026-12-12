import type {
  CandidateProfile,
  DigestMatchRow,
  JobMatch,
  NormalizedJob,
} from "../types";
import { CandidateProfileSchema } from "../types";

export async function listProfiles(db: D1Database): Promise<CandidateProfile[]> {
  const { results } = await db
    .prepare("SELECT profile_json FROM profiles ORDER BY id ASC")
    .all<{ profile_json: string }>();

  const profiles: CandidateProfile[] = [];
  for (const row of results) {
    const parsed = CandidateProfileSchema.safeParse(JSON.parse(row.profile_json));
    if (parsed.success) {
      profiles.push(parsed.data);
    }
  }
  return profiles;
}

export async function getSourceSnapshot(
  db: D1Database,
  sourceId: string
): Promise<string | null> {
  const row = await db
    .prepare("SELECT content_hash FROM source_snapshots WHERE source_id = ?")
    .bind(sourceId)
    .first<{ content_hash: string }>();
  return row?.content_hash ?? null;
}

export async function upsertSourceSnapshot(
  db: D1Database,
  sourceId: string,
  contentHash: string
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO source_snapshots (source_id, content_hash, checked_at)
       VALUES (?, ?, ?)
       ON CONFLICT(source_id) DO UPDATE SET
         content_hash = excluded.content_hash,
         checked_at = excluded.checked_at`
    )
    .bind(sourceId, contentHash, new Date().toISOString())
    .run();
}

export async function filterUnseenJobIds(
  db: D1Database,
  ids: string[]
): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const seen = new Set<string>();
  const chunkSize = 50;
  for (let i = 0; i < ids.length; i += chunkSize) {
    const chunk = ids.slice(i, i + chunkSize);
    const placeholders = chunk.map(() => "?").join(",");
    const { results } = await db
      .prepare(`SELECT id FROM jobs WHERE id IN (${placeholders})`)
      .bind(...chunk)
      .all<{ id: string }>();
    for (const row of results) {
      seen.add(row.id);
    }
  }
  return new Set(ids.filter((id) => !seen.has(id)));
}

export async function insertJobs(
  db: D1Database,
  jobs: NormalizedJob[]
): Promise<void> {
  if (jobs.length === 0) return;
  const stmt = db.prepare(
    `INSERT OR IGNORE INTO jobs (
      id, track, source, title, company_or_org, url, location,
      employment_type, gate_type, is_upcoming, max_age, summary_text,
      company_rating_score, company_rating_note, published_at, fetched_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const batch = jobs.map((j) =>
    stmt.bind(
      j.id,
      j.track,
      j.source,
      j.title,
      j.companyOrOrg,
      j.url,
      j.location,
      j.employmentType,
      j.gateType,
      j.isUpcoming ? 1 : 0,
      j.maxAge,
      j.summaryText,
      j.companyRatingScore,
      j.companyRatingNote,
      j.publishedAt,
      j.fetchedAt
    )
  );
  await db.batch(batch);
}

export async function getJobsByIds(
  db: D1Database,
  ids: string[]
): Promise<NormalizedJob[]> {
  if (ids.length === 0) return [];
  const placeholders = ids.map(() => "?").join(",");
  const { results } = await db
    .prepare(`SELECT * FROM jobs WHERE id IN (${placeholders})`)
    .bind(...ids)
    .all<Record<string, unknown>>();
  return results.map(mapDbRowToJob);
}

export async function updateJobRating(
  db: D1Database,
  jobId: string,
  score: number,
  note: string
): Promise<void> {
  await db
    .prepare(
      `UPDATE jobs SET company_rating_score = ?, company_rating_note = ? WHERE id = ?`
    )
    .bind(score, note, jobId)
    .run();
}

export async function getCachedCompanyRating(
  db: D1Database,
  companyNorm: string,
  maxAgeDays = 30
): Promise<{ score: number; source: string; summary: string } | null> {
  const row = await db
    .prepare(
      "SELECT score, source, summary, checked_at FROM company_ratings WHERE company_norm = ?"
    )
    .bind(companyNorm)
    .first<{
      score: number;
      source: string;
      summary: string;
      checked_at: string;
    }>();
  if (!row) return null;
  const ageMs = Date.now() - Date.parse(row.checked_at);
  if (Number.isNaN(ageMs) || ageMs > maxAgeDays * 86_400_000) {
    return null;
  }
  return { score: row.score, source: row.source, summary: row.summary };
}

export async function upsertCompanyRating(
  db: D1Database,
  companyNorm: string,
  score: number,
  source: string,
  summary: string
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO company_ratings (company_norm, score, source, summary, checked_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(company_norm) DO UPDATE SET
         score = excluded.score,
         source = excluded.source,
         summary = excluded.summary,
         checked_at = excluded.checked_at`
    )
    .bind(companyNorm, score, source, summary, new Date().toISOString())
    .run();
}

export async function upsertMatches(
  db: D1Database,
  matches: JobMatch[]
): Promise<void> {
  if (matches.length === 0) return;
  const stmt = db.prepare(
    `INSERT INTO job_matches (
      job_id, profile_id, eligible, score, reason, requirements_note, matched_at, emailed_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(job_id, profile_id) DO UPDATE SET
      eligible = excluded.eligible,
      score = excluded.score,
      reason = excluded.reason,
      requirements_note = excluded.requirements_note,
      matched_at = excluded.matched_at`
  );
  const batch = matches.map((m) =>
    stmt.bind(
      m.jobId,
      m.profileId,
      m.eligible ? 1 : 0,
      m.score,
      m.reason,
      m.requirementsNote,
      m.matchedAt,
      m.emailedAt
    )
  );
  await db.batch(batch);
}

export async function listPendingDigestMatches(
  db: D1Database,
  minScore = 55
): Promise<DigestMatchRow[]> {
  const { results } = await db
    .prepare(
      `SELECT
         j.*,
         m.profile_id AS m_profile_id,
         m.eligible AS m_eligible,
         m.score AS m_score,
         m.reason AS m_reason,
         m.requirements_note AS m_requirements_note,
         m.matched_at AS m_matched_at,
         m.emailed_at AS m_emailed_at
       FROM job_matches m
       JOIN jobs j ON j.id = m.job_id
       WHERE m.emailed_at IS NULL
         AND m.eligible = 1
         AND m.score >= ?
       ORDER BY j.is_upcoming DESC, m.score DESC, j.fetched_at DESC`
    )
    .bind(minScore)
    .all<Record<string, unknown>>();

  return results.map((row) => ({
    job: mapDbRowToJob(row),
    match: {
      jobId: String(row.id),
      profileId: String(row.m_profile_id),
      eligible: Number(row.m_eligible) === 1,
      score: Number(row.m_score),
      reason: String(row.m_reason),
      requirementsNote: String(row.m_requirements_note),
      matchedAt: String(row.m_matched_at),
      emailedAt: row.m_emailed_at ? String(row.m_emailed_at) : null,
    },
  }));
}

export async function markMatchesEmailed(
  db: D1Database,
  pairs: Array<{ jobId: string; profileId: string }>,
  digestId: string,
  status: string
): Promise<void> {
  const now = new Date().toISOString();
  const stmts: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT OR REPLACE INTO digest_runs (digest_id, sent_at, item_count, status)
         VALUES (?, ?, ?, ?)`
      )
      .bind(digestId, now, pairs.length, status),
  ];

  const updateStmt = db.prepare(
    `UPDATE job_matches SET emailed_at = ? WHERE job_id = ? AND profile_id = ?`
  );
  for (const p of pairs) {
    stmts.push(updateStmt.bind(now, p.jobId, p.profileId));
  }
  await db.batch(stmts);
}

export async function wasDigestSent(
  db: D1Database,
  digestId: string
): Promise<boolean> {
  const row = await db
    .prepare("SELECT status FROM digest_runs WHERE digest_id = ?")
    .bind(digestId)
    .first<{ status: string }>();
  return row?.status === "sent";
}

export async function getLastDigestSentAt(db: D1Database): Promise<string | null> {
  const row = await db
    .prepare(
      "SELECT sent_at FROM digest_runs WHERE status = 'sent' ORDER BY sent_at DESC LIMIT 1"
    )
    .first<{ sent_at: string }>();
  return row?.sent_at ?? null;
}

export interface SourceRunRecord {
  sourceId: string;
  status: "ok" | "unchanged" | "error";
  itemsFound: number;
  errorMessage: string | null;
  checkedAt: string;
}

export async function upsertSourceRun(
  db: D1Database,
  run: Omit<SourceRunRecord, "checkedAt">
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO source_runs (source_id, status, items_found, error_message, checked_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(source_id) DO UPDATE SET
         status = excluded.status,
         items_found = excluded.items_found,
         error_message = excluded.error_message,
         checked_at = excluded.checked_at`
    )
    .bind(
      run.sourceId,
      run.status,
      run.itemsFound,
      run.errorMessage,
      new Date().toISOString()
    )
    .run();
}

export async function listSourceRuns(db: D1Database): Promise<SourceRunRecord[]> {
  const { results } = await db
    .prepare(
      "SELECT source_id, status, items_found, error_message, checked_at FROM source_runs ORDER BY source_id ASC"
    )
    .all<{
      source_id: string;
      status: "ok" | "unchanged" | "error";
      items_found: number;
      error_message: string | null;
      checked_at: string;
    }>();

  return results.map((r) => ({
    sourceId: r.source_id,
    status: r.status,
    itemsFound: Number(r.items_found),
    errorMessage: r.error_message,
    checkedAt: r.checked_at,
  }));
}

function mapDbRowToJob(row: Record<string, unknown>): NormalizedJob {
  return {
    id: String(row.id),
    track: (row.track === "psu" ? "psu" : "swe_ai"),
    source: String(row.source),
    title: String(row.title),
    companyOrOrg: String(row.company_or_org),
    url: String(row.url),
    location: String(row.location),
    employmentType: String(row.employment_type) as NormalizedJob["employmentType"],
    gateType: String(row.gate_type) as NormalizedJob["gateType"],
    gatePapers: [],
    isUpcoming: Number(row.is_upcoming) === 1,
    maxAge: row.max_age === null || row.max_age === undefined ? null : Number(row.max_age),
    summaryText: String(row.summary_text),
    companyRatingScore:
      row.company_rating_score === null || row.company_rating_score === undefined
        ? null
        : Number(row.company_rating_score),
    companyRatingNote:
      row.company_rating_note === null || row.company_rating_note === undefined
        ? null
        : String(row.company_rating_note),
    publishedAt: row.published_at ? String(row.published_at) : null,
    fetchedAt: String(row.fetched_at),
  };
}
