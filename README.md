# Cloudflare Dual-Profile Job Hunt Agent

Automated, $0/free-tier Cloudflare Workers + Queues + D1 + Workers AI pipeline that discovers Indian Govt/PSU openings and global/India SWE & AI roles, matches them against two local resumes, and emails a combined digest every 3 days at **8:00 AM IST (`02:30 UTC`)**.

See [docs/system-design.md](docs/system-design.md) for the full architecture, sequence, and D1 database diagrams.

## How It Works

1. **Your Resumes (Local → Database):** Keep both resumes in `resumes/`. Running `npm run sync-resumes` checks SHA-256 hashes, extracts PDF text locally, and updates your structured profiles (skills, degrees, DOBs, and location/GATE preferences) in Cloudflare D1 only when files change.
2. **Job Hunting Every 3 Days:**
   - **Collect:** Scheduled triggers enqueue fetches across Indian Govt/PSU portals and global/India SWE & AI job feeds via Cloudflare Queues.
   - **Filter & AI Score:** Deterministic rules filter out already-seen URLs, contractual PSU roles, GATE-only roles (when disabled), age-limit mismatches, non-CS/IT branches, and spam/low-quality companies. **Workers AI (Llama 3.3 / 3.1)** then scores the remaining openings for each profile (preferring Kerala, Bangalore, Coimbatore, and Remote).
3. **One Combined Email at 8:00 AM IST:** Renders a single HTML digest (Upcoming PSU Notices, Maneesh, Shilpa, Matches for Both, and Pipeline Health) and dispatches it via a Google Apps Script `GmailApp` relay to both recipients. Matched `(job_id, profile_id)` pairs are stamped with `emailed_at` in D1 so previously sent items are never repeated.

## Tech Stack & Components

### Core Language & Tooling
- **TypeScript (`typescript`, `tsx`)** — strict typed code for the Cloudflare Worker and local resume-sync CLI.
- **Zod (`zod`)** — runtime schema validation for candidate profiles and metadata (`src/types.ts`).
- **Vitest (`vitest`)** — unit test suite (`tests/`).
- **`unpdf`** — local PDF text extraction (`scripts/sync-resumes.ts`).
- **Wrangler v4 (`wrangler`)** — D1 migrations, secrets, and Worker deployment (`wrangler.jsonc`).

### Cloudflare Platform ($0 Free Tier)
- **Cloudflare Workers (`job-hunt-agent`)** — hosts Cron handlers, Queue consumers, and HTTP endpoints (`/health`, `/trigger`, `/ingest`) in `src/index.ts`.
- **Cloudflare Cron Triggers** — runs daily (`45 1 * * *`, `0 2 * * *`, `30 2 * * *`) gated by a D1 `>= 70h` check so full ingestion and email delivery run once every 3 days at 8:00 AM IST.
- **Cloudflare Queues** — `job-hunt-ingest` (`batch=4`) and `job-hunt-match` (`batch=2`) to stay within Free-plan subrequest (50) and CPU (10 ms) limits.
- **Cloudflare D1 (`job-hunt-db`, SQLite)** — stores `profiles`, `jobs`, `job_matches`, `company_ratings`, `source_snapshots`, `source_runs`, and `digest_runs` (`migrations/`).
- **Cloudflare Workers AI (`env.AI`)** — `@cf/meta/llama-3.3-70b-instruct-fp8-fast` for candidate fit scoring and `@cf/meta/llama-3.1-8b-instruct-fast` for SWE/AI company legitimacy checks.
- **Cloudflare `HTMLRewriter`** — streaming C++ HTML parser with row/list context extraction (`src/sources/psu/feeds.ts`).
- **Web Crypto (`SHA-256`)** — hashes resume files, job URLs, PSU page snapshots, and daily digest IDs (`src/utils/hash.ts`).

### External Services & Data Feeds
- **Email Delivery:** Google Apps Script (`GmailApp`) HTTPS relay (`scripts/apps-script-relay.gs`) — zero custom domain needed.
- **PSU / Govt Feeds:** ISRO, BARC, C-DAC, NIELIT, FreeJobAlert PSU & Engineering portals.
- **SWE / AI Feeds:** RemoteOK API, Remotive API, Arbeitnow API, WeWorkRemotely RSS, Hacker News Algolia API ("Who is Hiring?").

## Setup

1. **Login & Create Cloudflare Resources**
   ```bash
   npx wrangler login
   npx wrangler d1 create job-hunt-db
   npx wrangler queues create job-hunt-ingest
   npx wrangler queues create job-hunt-match
   ```
   Copy the `database_id` from `d1 create` into `wrangler.jsonc`, then apply migrations:
   ```bash
   npm run db:migrate:remote
   ```

2. **Configure Google Apps Script Email Relay (No Custom Domain Needed)**
   Follow instructions at the top of `scripts/apps-script-relay.gs`, then store the secrets:
   ```bash
   npx wrangler secret put APPS_SCRIPT_URL
   npx wrangler secret put APPS_SCRIPT_SECRET
   npx wrangler secret put TRIGGER_TOKEN
   ```

3. **Add Resumes & Sync Profiles**
   - Place resume files in `resumes/`
   - Copy `resumes/profiles.meta.example.json` to `resumes/profiles.meta.json` and update DOB, GATE status, and filenames
   - Run:
     ```bash
     npm run sync-resumes
     ```

4. **Deploy**
   ```bash
   npm run deploy
   ```

## Optional Enhancements (Zero-Cost Secrets)
- `GEMINI_API_KEY` (Google AI Studio free tier): set `LLM_PROVIDER` to `"gemini"` in `wrangler.jsonc` if you want Gemini Flash scoring.
- `TAVILY_API_KEY`: enriches company rating checks with Glassdoor/AmbitionBox search snippets.
- `ADZUNA_APP_ID` + `ADZUNA_APP_KEY`: adds Adzuna India SWE/AI job search.
