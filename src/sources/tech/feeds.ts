import type { Env, NormalizedJob } from "../../types";
import { normalizeText, sha256Hex, stripHtml } from "../../utils/hash";
import {
  classifyTechEmploymentType,
  isEligibleTechLocation,
  isRelevantTechRole,
} from "./filters";

export type TechSourceId =
  | "tech:remoteok_ai"
  | "tech:remoteok_dev"
  | "tech:remotive"
  | "tech:arbeitnow"
  | "tech:weworkremotely"
  | "tech:hn_hiring"
  | "tech:adzuna_india";

export const DEFAULT_TECH_SOURCES: TechSourceId[] = [
  "tech:remoteok_ai",
  "tech:remoteok_dev",
  "tech:remotive",
  "tech:arbeitnow",
  "tech:weworkremotely",
  "tech:hn_hiring",
];

export async function fetchTechSourceJobs(
  sourceId: TechSourceId,
  env: Env
): Promise<NormalizedJob[]> {
  switch (sourceId) {
    case "tech:remoteok_ai":
      return fetchRemoteOk("https://remoteok.com/api?tag=ai", sourceId);
    case "tech:remoteok_dev":
      return fetchRemoteOk("https://remoteok.com/api?tag=dev", sourceId);
    case "tech:remotive":
      return fetchRemotive(sourceId);
    case "tech:arbeitnow":
      return fetchArbeitnow(sourceId);
    case "tech:weworkremotely":
      return fetchWeWorkRemotely(sourceId);
    case "tech:hn_hiring":
      return fetchHnWhoIsHiring(sourceId);
    case "tech:adzuna_india":
      return fetchAdzunaIndia(sourceId, env);
  }
}

async function fetchRemoteOk(
  url: string,
  sourceId: string
): Promise<NormalizedJob[]> {
  const res = await fetch(url, {
    headers: { "User-Agent": "JobHuntAgent/1.0" },
  });
  if (!res.ok) throw new Error(`RemoteOK failed (${res.status})`);
  const rows = (await res.json()) as Array<Record<string, unknown>>;
  const now = new Date().toISOString();
  const out: NormalizedJob[] = [];

  for (const row of rows.slice(1, 35)) {
    const title = normalizeText(String(row.position ?? ""));
    const company = normalizeText(String(row.company ?? ""));
    const jobUrl = String(row.url ?? row.apply_url ?? "");
    const location = normalizeText(String(row.location ?? "Remote"));
    const description = stripHtml(String(row.description ?? ""));
    const tags = Array.isArray(row.tags) ? row.tags.join(" ") : "";

    if (!title || !company || !jobUrl) continue;
    if (!isRelevantTechRole(title, `${tags} ${description}`)) continue;
    if (!isEligibleTechLocation(location, description)) continue;

    out.push({
      id: await sha256Hex(`swe_ai:${jobUrl}`),
      track: "swe_ai",
      source: sourceId,
      title,
      companyOrOrg: company,
      url: jobUrl,
      location: location || "Remote (Global)",
      employmentType: classifyTechEmploymentType(title, tags, description),
      gateType: "not_applicable",
      gatePapers: [],
      isUpcoming: false,
      maxAge: null,
      summaryText: `${tags ? `[${tags}] ` : ""}${description.slice(0, 700)}`,
      companyRatingScore: null,
      companyRatingNote: null,
      publishedAt: row.date ? String(row.date) : null,
      fetchedAt: now,
    });
  }
  return out;
}

async function fetchRemotive(sourceId: string): Promise<NormalizedJob[]> {
  const res = await fetch(
    "https://remotive.com/api/remote-jobs?category=software-dev&limit=35",
    { headers: { "User-Agent": "JobHuntAgent/1.0" } }
  );
  if (!res.ok) throw new Error(`Remotive failed (${res.status})`);
  const data = (await res.json()) as { jobs?: Array<Record<string, unknown>> };
  const now = new Date().toISOString();
  const out: NormalizedJob[] = [];

  for (const row of data.jobs ?? []) {
    const title = normalizeText(String(row.title ?? ""));
    const company = normalizeText(String(row.company_name ?? ""));
    const jobUrl = String(row.url ?? "");
    const location = normalizeText(
      String(row.candidate_required_location ?? "Remote")
    );
    const jobType = String(row.job_type ?? "");
    const description = stripHtml(String(row.description ?? ""));

    if (!title || !company || !jobUrl) continue;
    if (!isRelevantTechRole(title, description)) continue;
    if (!isEligibleTechLocation(location, description)) continue;

    out.push({
      id: await sha256Hex(`swe_ai:${jobUrl}`),
      track: "swe_ai",
      source: sourceId,
      title,
      companyOrOrg: company,
      url: jobUrl,
      location: location || "Remote",
      employmentType: classifyTechEmploymentType(title, jobType, description),
      gateType: "not_applicable",
      gatePapers: [],
      isUpcoming: false,
      maxAge: null,
      summaryText: description.slice(0, 700),
      companyRatingScore: null,
      companyRatingNote: null,
      publishedAt: row.publication_date ? String(row.publication_date) : null,
      fetchedAt: now,
    });
  }
  return out;
}

async function fetchArbeitnow(sourceId: string): Promise<NormalizedJob[]> {
  const res = await fetch("https://www.arbeitnow.com/api/job-board-api", {
    headers: { "User-Agent": "JobHuntAgent/1.0" },
  });
  if (!res.ok) throw new Error(`Arbeitnow failed (${res.status})`);
  const data = (await res.json()) as { data?: Array<Record<string, unknown>> };
  const now = new Date().toISOString();
  const out: NormalizedJob[] = [];

  for (const row of (data.data ?? []).slice(0, 40)) {
    const isRemote = Boolean(row.remote);
    const title = normalizeText(String(row.title ?? ""));
    const company = normalizeText(String(row.company_name ?? ""));
    const jobUrl = String(row.url ?? "");
    const location = normalizeText(
      String(row.location ?? (isRemote ? "Remote" : ""))
    );
    const description = stripHtml(String(row.description ?? ""));
    const tags = Array.isArray(row.tags) ? row.tags.join(" ") : "";

    if (!title || !company || !jobUrl) continue;
    if (!isRemote && !/\bindia\b/i.test(location)) continue;
    if (!isRelevantTechRole(title, `${tags} ${description}`)) continue;
    if (!isEligibleTechLocation(location, description)) continue;

    const jobTypes = Array.isArray(row.job_types)
      ? row.job_types.join(" ")
      : "";

    out.push({
      id: await sha256Hex(`swe_ai:${jobUrl}`),
      track: "swe_ai",
      source: sourceId,
      title,
      companyOrOrg: company,
      url: jobUrl,
      location: isRemote ? `Remote (${location || "Global"})` : location,
      employmentType: classifyTechEmploymentType(title, jobTypes, description),
      gateType: "not_applicable",
      gatePapers: [],
      isUpcoming: false,
      maxAge: null,
      summaryText: description.slice(0, 700),
      companyRatingScore: null,
      companyRatingNote: null,
      publishedAt: null,
      fetchedAt: now,
    });
  }
  return out;
}

async function fetchWeWorkRemotely(sourceId: string): Promise<NormalizedJob[]> {
  const res = await fetch(
    "https://weworkremotely.com/categories/remote-programming-jobs.rss",
    { headers: { "User-Agent": "JobHuntAgent/1.0" } }
  );
  if (!res.ok) throw new Error(`WWR RSS failed (${res.status})`);
  const xml = await res.text();
  const now = new Date().toISOString();
  const out: NormalizedJob[] = [];

  for (const match of xml.matchAll(/<item[\s\S]*?<\/item>/gi)) {
    const block = match[0];
    const rawTitle = stripHtml(
      block.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? ""
    );
    const jobUrl = normalizeText(
      block.match(/<link>([\s\S]*?)<\/link>/i)?.[1] ?? ""
    );
    const region = stripHtml(
      block.match(/<region>([\s\S]*?)<\/region>/i)?.[1] ?? "Remote"
    );
    const desc = stripHtml(
      block.match(/<description>([\s\S]*?)<\/description>/i)?.[1] ?? ""
    );
    const pubDate = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1] ?? null;

    const colonIdx = rawTitle.indexOf(":");
    const company =
      colonIdx > 0 ? normalizeText(rawTitle.slice(0, colonIdx)) : "Unknown";
    const title =
      colonIdx > 0 ? normalizeText(rawTitle.slice(colonIdx + 1)) : rawTitle;

    if (!title || !jobUrl) continue;
    if (!isRelevantTechRole(title, desc)) continue;
    if (!isEligibleTechLocation(region, desc)) continue;

    out.push({
      id: await sha256Hex(`swe_ai:${jobUrl}`),
      track: "swe_ai",
      source: sourceId,
      title,
      companyOrOrg: company,
      url: jobUrl,
      location: region || "Remote",
      employmentType: classifyTechEmploymentType(title, "", desc),
      gateType: "not_applicable",
      gatePapers: [],
      isUpcoming: false,
      maxAge: null,
      summaryText: desc.slice(0, 700),
      companyRatingScore: null,
      companyRatingNote: null,
      publishedAt: pubDate ? normalizeText(pubDate) : null,
      fetchedAt: now,
    });
    if (out.length >= 25) break;
  }
  return out;
}

async function fetchHnWhoIsHiring(sourceId: string): Promise<NormalizedJob[]> {
  const threadRes = await fetch(
    "https://hn.algolia.com/api/v1/search_by_date?query=%22Ask%20HN:%20Who%20is%20hiring%22&tags=story&hitsPerPage=1"
  );
  if (!threadRes.ok) throw new Error(`HN search failed (${threadRes.status})`);
  const threadData = (await threadRes.json()) as {
    hits?: Array<{ objectID: string }>;
  };
  const storyId = threadData.hits?.[0]?.objectID;
  if (!storyId) return [];

  const commentsRes = await fetch(
    `https://hn.algolia.com/api/v1/search_by_date?tags=comment,story_${storyId}&hitsPerPage=40`
  );
  if (!commentsRes.ok) throw new Error(`HN comments failed (${commentsRes.status})`);
  const commentsData = (await commentsRes.json()) as {
    hits?: Array<{ objectID: string; comment_text?: string; created_at?: string }>;
  };

  const now = new Date().toISOString();
  const out: NormalizedJob[] = [];

  for (const hit of commentsData.hits ?? []) {
    const text = stripHtml(hit.comment_text ?? "");
    if (!text) continue;
    const firstLine = text.split(" | ").slice(0, 4).join(" | ");
    const company = normalizeText(text.split("|")[0] ?? "HN Startup").slice(0, 80);
    const url = `https://news.ycombinator.com/item?id=${hit.objectID}`;

    if (!isRelevantTechRole(firstLine, text)) continue;
    if (!isEligibleTechLocation(firstLine, text)) continue;

    out.push({
      id: await sha256Hex(`swe_ai:${url}`),
      track: "swe_ai",
      source: sourceId,
      title: firstLine.slice(0, 180),
      companyOrOrg: company || "HN Startup",
      url,
      location: /\bindia\b/i.test(text) ? "India / Remote" : "Remote (HN)",
      employmentType: classifyTechEmploymentType(firstLine, "", text),
      gateType: "not_applicable",
      gatePapers: [],
      isUpcoming: false,
      maxAge: null,
      summaryText: text.slice(0, 700),
      companyRatingScore: null,
      companyRatingNote: null,
      publishedAt: hit.created_at ?? null,
      fetchedAt: now,
    });
  }
  return out;
}

async function fetchAdzunaIndia(
  sourceId: string,
  env: Env
): Promise<NormalizedJob[]> {
  if (!env.ADZUNA_APP_ID || !env.ADZUNA_APP_KEY) return [];
  const params = new URLSearchParams({
    app_id: env.ADZUNA_APP_ID,
    app_key: env.ADZUNA_APP_KEY,
    what: "software engineer ai machine learning",
    results_per_page: "25",
    sort_by: "date",
  });
  const res = await fetch(
    `https://api.adzuna.com/v1/api/jobs/in/search/1?${params.toString()}`
  );
  if (!res.ok) throw new Error(`Adzuna failed (${res.status})`);
  const data = (await res.json()) as {
    results?: Array<Record<string, unknown>>;
  };
  const now = new Date().toISOString();
  const out: NormalizedJob[] = [];

  for (const row of data.results ?? []) {
    const title = normalizeText(String(row.title ?? ""));
    const companyObj = row.company as { display_name?: string } | undefined;
    const locObj = row.location as { display_name?: string } | undefined;
    const company = normalizeText(companyObj?.display_name ?? "Unknown");
    const location = normalizeText(locObj?.display_name ?? "India");
    const jobUrl = String(row.redirect_url ?? "");
    const desc = stripHtml(String(row.description ?? ""));

    if (!title || !jobUrl) continue;
    if (!isRelevantTechRole(title, desc)) continue;

    out.push({
      id: await sha256Hex(`swe_ai:${jobUrl}`),
      track: "swe_ai",
      source: sourceId,
      title,
      companyOrOrg: company,
      url: jobUrl,
      location,
      employmentType: classifyTechEmploymentType(
        title,
        String(row.contract_time ?? ""),
        desc
      ),
      gateType: "not_applicable",
      gatePapers: [],
      isUpcoming: false,
      maxAge: null,
      summaryText: desc.slice(0, 700),
      companyRatingScore: null,
      companyRatingNote: null,
      publishedAt: row.created ? String(row.created) : null,
      fetchedAt: now,
    });
  }
  return out;
}
