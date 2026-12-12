# Cloudflare Dual-Profile Job Hunt Agent

Automated, $0/free-tier Cloudflare Workers + Queues + D1 + Workers AI pipeline that discovers Indian Govt/PSU openings and global/India SWE & AI roles, matches them against two local resumes, and emails a combined digest every 3 days at **8:00 AM IST (`02:30 UTC`)**.

See [docs/system-design.md](docs/system-design.md) for the full architecture, sequence, and D1 database diagrams.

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
