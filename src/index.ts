import {
  filterUnseenJobIds,
  getJobsByIds,
  getLastDigestSentAt,
  getSourceSnapshot,
  insertJobs,
  listPendingDigestMatches,
  listProfiles,
  listSourceRuns,
  markMatchesEmailed,
  upsertSourceRun,
  upsertSourceSnapshot,
  wasDigestSent,
} from "./db/queries";
import { sendDigestEmail } from "./email/sender";
import { buildDigestEmail } from "./email/templates";
import { matchJobsBatch } from "./matching/scorer";
import { fetchPsuSourceJobs, PSU_SOURCES } from "./sources/psu/feeds";
import {
  DEFAULT_TECH_SOURCES,
  fetchTechSourceJobs,
  type TechSourceId,
} from "./sources/tech/feeds";
import type {
  Env,
  IngestQueueMessage,
  MatchQueueMessage,
  NormalizedJob,
} from "./types";
import { sha256Hex } from "./utils/hash";

export default {
  async scheduled(
    controller: ScheduledController,
    env: Env,
    ctx: ExecutionContext
  ): Promise<void> {
    if (!(await isDueForThreeDayCycle(env.DB))) {
      return;
    }

    if (controller.cron === "45 1 * * *") {
      ctx.waitUntil(enqueuePsuSources(env));
      return;
    }
    if (controller.cron === "0 2 * * *") {
      ctx.waitUntil(enqueueTechSources(env));
      return;
    }
    if (controller.cron === "30 2 * * *") {
      ctx.waitUntil(runDigestDispatch(env));
      return;
    }
  },

  async queue(
    batch: MessageBatch<IngestQueueMessage | MatchQueueMessage>,
    env: Env
  ): Promise<void> {
    if (batch.queue === "job-hunt-ingest") {
      await handleIngestQueue(
        batch as MessageBatch<IngestQueueMessage>,
        env
      );
      return;
    }
    if (batch.queue === "job-hunt-match") {
      await handleMatchQueue(
        batch as MessageBatch<MatchQueueMessage>,
        env
      );
    }
  },

  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/health") {
      return Response.json({ ok: true, service: "job-hunt-agent" });
    }

    if (env.TRIGGER_TOKEN) {
      const auth = request.headers.get("Authorization");
      if (auth !== `Bearer ${env.TRIGGER_TOKEN}`) {
        return new Response("Unauthorized", { status: 401 });
      }
    }

    if (request.method === "POST" && url.pathname === "/trigger") {
      const mode = url.searchParams.get("mode") ?? "all";
      if (mode === "psu" || mode === "all") {
        await enqueuePsuSources(env);
      }
      if (mode === "tech" || mode === "all") {
        await enqueueTechSources(env);
      }
      if (mode === "digest") {
        const res = await runDigestDispatch(env);
        return Response.json(res);
      }
      return Response.json({ ok: true, triggered: mode });
    }

    if (request.method === "POST" && url.pathname === "/ingest") {
      const payload = (await request.json()) as { jobs?: NormalizedJob[] };
      const incoming = payload.jobs ?? [];
      if (incoming.length === 0) {
        return Response.json({ inserted: 0 });
      }
      const unseenIds = await filterUnseenJobIds(
        env.DB,
        incoming.map((j) => j.id)
      );
      const unseenJobs = incoming.filter((j) => unseenIds.has(j.id));
      await insertJobs(env.DB, unseenJobs);
      await enqueueMatchBatches(
        env,
        unseenJobs.map((j) => j.id)
      );
      return Response.json({ inserted: unseenJobs.length });
    }

    return new Response("Not Found", { status: 404 });
  },
};

async function enqueuePsuSources(env: Env): Promise<void> {
  const messages = PSU_SOURCES.map((source) => ({
    body: { track: "psu" as const, sourceId: source.id },
  }));
  await env.INGEST_QUEUE.sendBatch(messages);
}

async function enqueueTechSources(env: Env): Promise<void> {
  const sources: TechSourceId[] = [...DEFAULT_TECH_SOURCES];
  if (env.ADZUNA_APP_ID && env.ADZUNA_APP_KEY) {
    sources.push("tech:adzuna_india");
  }
  const messages = sources.map((sourceId) => ({
    body: { track: "swe_ai" as const, sourceId },
  }));
  await env.INGEST_QUEUE.sendBatch(messages);
}

async function handleIngestQueue(
  batch: MessageBatch<IngestQueueMessage>,
  env: Env
): Promise<void> {
  const newJobIds: string[] = [];

  for (const msg of batch.messages) {
    try {
      const { track, sourceId } = msg.body;
      let jobs: NormalizedJob[] = [];

      if (track === "psu") {
        const source = PSU_SOURCES.find((s) => s.id === sourceId);
        if (!source) {
          msg.ack();
          continue;
        }
        const prevHash = await getSourceSnapshot(env.DB, source.id);
        const result = await fetchPsuSourceJobs(source, prevHash);
        await upsertSourceSnapshot(env.DB, source.id, result.snapshotHash);
        if (result.unchanged) {
          await upsertSourceRun(env.DB, {
            sourceId,
            status: "unchanged",
            itemsFound: 0,
            errorMessage: null,
          });
          msg.ack();
          continue;
        }
        jobs = result.jobs;
      } else {
        jobs = await fetchTechSourceJobs(sourceId as TechSourceId, env);
      }

      if (jobs.length > 0) {
        const unseenIds = await filterUnseenJobIds(
          env.DB,
          jobs.map((j) => j.id)
        );
        const unseenJobs = jobs.filter((j) => unseenIds.has(j.id));
        if (unseenJobs.length > 0) {
          await insertJobs(env.DB, unseenJobs);
          newJobIds.push(...unseenJobs.map((j) => j.id));
        }
      }

      await upsertSourceRun(env.DB, {
        sourceId,
        status: "ok",
        itemsFound: jobs.length,
        errorMessage: null,
      });
      msg.ack();
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      console.error(`Ingest error for ${msg.body.sourceId}:`, errorMessage);
      await upsertSourceRun(env.DB, {
        sourceId: msg.body.sourceId,
        status: "error",
        itemsFound: 0,
        errorMessage: errorMessage.slice(0, 220),
      }).catch(() => {});
      msg.retry();
    }
  }

  await enqueueMatchBatches(env, newJobIds);
}

async function enqueueMatchBatches(
  env: Env,
  jobIds: string[]
): Promise<void> {
  if (jobIds.length === 0) return;
  const messages: Array<{ body: MatchQueueMessage }> = [];
  for (let i = 0; i < jobIds.length; i += 5) {
    messages.push({ body: { jobIds: jobIds.slice(i, i + 5) } });
  }
  for (let i = 0; i < messages.length; i += 100) {
    await env.MATCH_QUEUE.sendBatch(messages.slice(i, i + 100));
  }
}

async function handleMatchQueue(
  batch: MessageBatch<MatchQueueMessage>,
  env: Env
): Promise<void> {
  const profiles = await listProfiles(env.DB);
  if (profiles.length === 0) {
    for (const msg of batch.messages) msg.ack();
    return;
  }

  for (const msg of batch.messages) {
    try {
      const jobs = await getJobsByIds(env.DB, msg.body.jobIds);
      await matchJobsBatch(jobs, profiles, env);
      msg.ack();
    } catch (err) {
      console.error("Match batch error:", err);
      msg.retry();
    }
  }
}

export async function runDigestDispatch(
  env: Env
): Promise<{ sent: boolean; itemCount: number; digestId: string }> {
  const dateLabel = new Date().toISOString().slice(0, 10);
  const digestId = await sha256Hex(`digest:${dateLabel}`);

  if (await wasDigestSent(env.DB, digestId)) {
    return { sent: false, itemCount: 0, digestId };
  }

  const profiles = await listProfiles(env.DB);
  if (profiles.length === 0) {
    return { sent: false, itemCount: 0, digestId };
  }

  const [pending, sourceRuns] = await Promise.all([
    listPendingDigestMatches(env.DB, 55),
    listSourceRuns(env.DB),
  ]);
  if (pending.length === 0) {
    return { sent: false, itemCount: 0, digestId };
  }

  const topN = Number(env.DIGEST_TOP_N_PER_PROFILE ?? "10");
  const rendered = buildDigestEmail(pending, profiles, topN, dateLabel, sourceRuns);
  if (rendered.includedPairs.length === 0) {
    return { sent: false, itemCount: 0, digestId };
  }

  const recipients = (env.RECIPIENT_EMAILS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  await sendDigestEmail(env, {
    digestId,
    recipients,
    subject: rendered.subject,
    html: rendered.html,
    text: rendered.text,
  });

  await markMatchesEmailed(
    env.DB,
    rendered.includedPairs,
    digestId,
    "sent"
  );

  return {
    sent: true,
    itemCount: rendered.includedPairs.length,
    digestId,
  };
}

export async function isDueForThreeDayCycle(
  db: D1Database,
  nowMs = Date.now(),
  minHours = 70
): Promise<boolean> {
  const lastSent = await getLastDigestSentAt(db);
  if (!lastSent) return true;
  const elapsedMs = nowMs - Date.parse(lastSent);
  if (Number.isNaN(elapsedMs)) return true;
  return elapsedMs >= minHours * 3_600_000;
}
