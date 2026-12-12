# System Design — Cloudflare Dual-Profile Job Hunt Agent

Architecture documentation for the deployed system in `/Users/mnsh/dev/job-hunt` (`https://job-hunt-agent.maneeshmanumaps.workers.dev`).

---

## 1. High-Level System Architecture

```mermaid
flowchart TD
    subgraph Local["Local Workspace (CLI Sync)"]
        Resumes["resumes/ PDFs + profiles.meta.json"] -->|"SHA-256 Hash Check + unpdf"| SyncCLI["scripts/sync-resumes.ts"]
        SyncCLI -->|"wrangler d1 execute --remote"| D1[("Cloudflare D1: job-hunt-db")]
    end

    subgraph Sources["External Job & PSU Feeds"]
        PSU["PSU / Govt Portals (ISRO, BARC, CDAC, NIELIT, FreeJobAlert)"]
        Tech["SWE / AI APIs & RSS (RemoteOK, Remotive, Arbeitnow, WWR, HN Algolia)"]
    end

    subgraph CF["Cloudflare Edge (job-hunt-agent Worker)"]
        Cron["Daily Cron Triggers (01:45, 02:00, 02:30 UTC)"] -->|"isDueForThreeDayCycle >= 70h"| Dispatch["Worker Scheduled Handler"]
        Dispatch -->|"Enqueue source tasks"| QIngest["Queue: job-hunt-ingest (batch=4)"]
        QIngest -->|"Streaming HTMLRewriter / JSON fetch + Snapshot Hash"| IngestWorker["Queue Consumer: handleIngestQueue"]
        PSU --> IngestWorker
        Tech --> IngestWorker
        IngestWorker -->|"source_runs, source_snapshots, unseen jobs"| D1
        IngestWorker -->|"Chunked batches of 5 jobIds"| QMatch["Queue: job-hunt-match (batch=2)"]

        QMatch --> MatchWorker["Queue Consumer: handleMatchQueue"]
        D1 -->|"Load profiles & 30d company_ratings cache"| MatchWorker
        MatchWorker -->|"1. 0-Neuron Hard Filters (Age, GATE, Branch, Contract)"| Funnel["Deterministic Pre-Filter"]
        Funnel -->|"2. Company Legitimacy (Llama 3.1 8B)"| WorkersAI["Cloudflare Workers AI"]
        Funnel -->|"3. Batched Fit Scoring (Llama 3.3 70B)"| WorkersAI
        WorkersAI -->|"Structured JSON (Fallback: Keyword + Location)"| MatchWorker
        MatchWorker -->|"Upsert job_matches"| D1

        Dispatch -->|"02:30 UTC Digest Run"| Digest["runDigestDispatch + buildDigestEmail"]
        D1 -->|"Pending matches + source_runs health"| Digest
    end

    subgraph Delivery["Email Relay & Inboxes"]
        Digest -->|"HTTPS POST + APPS_SCRIPT_SECRET + digestId"| GAS["Google Apps Script Web App (GmailApp)"]
        GAS -->|"SPF/DKIM/DMARC Native Gmail"| Inbox1["maneeshmanumaps@gmail.com"]
        GAS -->|"SPF/DKIM/DMARC Native Gmail"| Inbox2["ss.shilpasivadas@gmail.com"]
    end
```

---

## 2. 72-Hour Execution & AI Funnel Sequence

```mermaid
sequenceDiagram
    autonumber
    participant Cron as Cloudflare Cron
    participant Worker as job-hunt-agent Worker
    participant D1 as Cloudflare D1
    participant QI as job-hunt-ingest Queue
    participant QM as job-hunt-match Queue
    participant AI as Workers AI (Llama 3.1 / 3.3)
    participant GAS as Google Apps Script

    Cron->>Worker: 01:45 UTC & 02:00 UTC triggers
    Worker->>D1: Check digest_runs last sent_at
    alt Less than 70 hours since last digest
        Worker-->>Cron: Early exit (0 AI neurons, 0 fetches)
    else Due for 3-day run (or first run)
        Worker->>QI: sendBatch PSU (7 sources) & Tech (6 sources)
        loop Batch of 4 sources per invocation
            QI->>D1: Read source_snapshots hash
            QI->>QI: Fetch HTML/RSS/JSON + HTMLRewriter
            QI->>D1: Write source_runs + unseen jobs
            QI->>QM: Enqueue unseen jobIds (5 per message)
        end
        loop Batch of 2 messages (max 10 jobs) per invocation
            QM->>D1: Read profiles + 30d company_ratings cache
            QM->>QM: Run 0-Neuron hard filters (Age, Non-GATE, Non-Contract PSU, Branch)
            QM->>AI: Company legitimacy check (Llama 3.1 8B, JSON schema)
            QM->>AI: Batched job fit evaluation (Llama 3.3 70B, JSON schema)
            QM->>D1: Upsert job_matches
        end
    end

    Cron->>Worker: 02:30 UTC (08:00 AM IST) Digest trigger
    Worker->>D1: Check digestId idempotency + query pending matches & source_runs
    Worker->>GAS: POST HTML digest (Upcoming, Maneesh, Shilpa, Joint, Pipeline Health)
    GAS->>GAS: Verify RELAY_SECRET & SENT_digestId
    GAS-->>Worker: 200 {"ok": true}
    Worker->>D1: Mark job_matches emailed_at + record digest_runs
```

---

## 3. Cloudflare D1 Relational Data Model

```mermaid
erDiagram
    profiles {
        TEXT id PK
        TEXT label
        TEXT file_name
        TEXT file_hash
        TEXT profile_json
        TEXT updated_at
    }

    jobs {
        TEXT id PK
        TEXT track
        TEXT source
        TEXT title
        TEXT company_or_org
        TEXT url
        TEXT location
        TEXT employment_type
        TEXT gate_type
        INTEGER is_upcoming
        INTEGER max_age
        TEXT summary_text
        REAL company_rating_score
        TEXT company_rating_note
        TEXT published_at
        TEXT fetched_at
    }

    job_matches {
        TEXT job_id PK, FK
        TEXT profile_id PK, FK
        INTEGER eligible
        INTEGER score
        TEXT reason
        TEXT requirements_note
        TEXT matched_at
        TEXT emailed_at
    }

    company_ratings {
        TEXT company_norm PK
        REAL score
        TEXT source
        TEXT summary
        TEXT checked_at
    }

    source_snapshots {
        TEXT source_id PK
        TEXT content_hash
        TEXT checked_at
    }

    source_runs {
        TEXT source_id PK
        TEXT status
        INTEGER items_found
        TEXT error_message
        TEXT checked_at
    }

    digest_runs {
        TEXT digest_id PK
        TEXT sent_at
        INTEGER item_count
        TEXT status
    }

    jobs ||--o{ job_matches : "evaluated in"
    profiles ||--o{ job_matches : "matched for"
```

---

## 4. Free-Tier Constraints & Architectural Mitigations

| Constraint | Free Tier Limit | Mitigation Implemented |
| :--- | :--- | :--- |
| **Worker Subrequests** | `50` / invocation | `INGEST_QUEUE` (`batch=4`) and `MATCH_QUEUE` (`batch=2`, max `10` jobs) isolate subrequest budgets per batch. |
| **Worker Active CPU** | `10 ms` / invocation | Resume PDFs parsed locally (`sync-resumes.ts`); Worker uses streaming C++ `HTMLRewriter` and `source_snapshots` hash skipping. |
| **Workers AI Neurons** | `10,000` / day | `70h` 3-day cadence, `0`-Neuron deterministic branch/age/contract pre-filters, `30`-day `company_ratings` D1 cache, and `5`-job batched prompts. |
| **KV Daily Writes** | `1,000` / day | All state stored in **D1** (`5M` reads/day, `100k` writes/day free). |
| **No Custom Domain** | SMTP blocked; Resend/Brevo DMARC limits | HTTPS `POST` to Google Apps Script Web App calling `GmailApp.sendEmail()` to both Gmail recipients. |

---

## 5. Cloudflare AI Assignment Coverage Summary

* **LLM (`Llama 3.3` on Workers AI):** `@cf/meta/llama-3.3-70b-instruct-fp8-fast` + `@cf/meta/llama-3.1-8b-instruct-fast` via `env.AI.run` (`src/utils/ai.ts`).
* **Coordination:** Cloudflare Workers + Cron Triggers + Cloudflare Queues (`job-hunt-ingest`, `job-hunt-match`).
* **Memory / State:** Persistent relational state in Cloudflare D1 (`job-hunt-db`).
* **Chat / Voice Input (Not Yet Added):** Adding a `/` Chat UI backed by a **Durable Object** + **Llama 3.3** over D1 would complete all 4 assignment items.
