import type { NormalizedJob } from "../../types";
import { normalizeText, sha256Hex, stripHtml } from "../../utils/hash";
import {
  classifyGateRequirement,
  classifyPsuEmploymentType,
  extractMaxAgeLimit,
  isContractualPsuRole,
  isUpcomingPsuNotice,
} from "./filters";

export interface PsuSourceConfig {
  id: string;
  org: string;
  url: string;
  kind: "html_links" | "rss";
  keywords?: string[];
}

export const PSU_SOURCES: PsuSourceConfig[] = [
  {
    id: "psu:freejobalert_psu",
    org: "PSU Aggregator (FreeJobAlert)",
    url: "https://www.freejobalert.com/psu-jobs/",
    kind: "html_links",
  },
  {
    id: "psu:freejobalert_eng",
    org: "Govt Engg Aggregator (FreeJobAlert)",
    url: "https://www.freejobalert.com/engineering-jobs/",
    kind: "html_links",
  },
  {
    id: "psu:isro",
    org: "ISRO",
    url: "https://www.isro.gov.in/Careers.html",
    kind: "html_links",
  },
  {
    id: "psu:drdo_rac",
    org: "DRDO-RAC",
    url: "https://rac.gov.in/",
    kind: "html_links",
  },
  {
    id: "psu:cdac",
    org: "C-DAC",
    url: "https://www.cdac.in/index.aspx?id=job",
    kind: "html_links",
  },
  {
    id: "psu:bel",
    org: "BEL",
    url: "https://bel-india.in/careers/",
    kind: "html_links",
  },
  {
    id: "psu:ntpc",
    org: "NTPC",
    url: "https://careers.ntpc.co.in/",
    kind: "html_links",
  },
  {
    id: "psu:iocl",
    org: "IOCL",
    url: "https://iocl.com/latest-job",
    kind: "html_links",
  },
  {
    id: "psu:bhel",
    org: "BHEL",
    url: "https://careers.bhel.in/",
    kind: "html_links",
  },
  {
    id: "psu:nielit",
    org: "NIELIT / NIC",
    url: "https://www.nielit.gov.in/recruitments",
    kind: "html_links",
  },
  {
    id: "psu:barc",
    org: "BARC",
    url: "https://www.barc.gov.in/careers/recruitment.html",
    kind: "html_links",
  },
  {
    id: "psu:employmentnews",
    org: "Employment News",
    url: "https://employmentnews.gov.in/NewEmp/MoreNews.aspx",
    kind: "html_links",
  },
];

const RECRUITMENT_LINK_HINT =
  /\b(recruit|advt|advertisement|career|vacancy|vacancies|scientist|engineer|officer|trainee|executive|gate|notification|nielit|nic|isro|drdo|bhel|bel|iocl|ntpc|ongc|gail|powergrid|barc|cdac|hal|hpcl)\b/i;

const NOISE_LINK_HINT =
  /^(home|about|contact|login|register|privacy|terms|syllabus|admit card|answer key|result|results|cut off|previous paper)$/i;

const GENERIC_CTA_HINT =
  /^(click\s*here|apply(\s+online|\s+now)?|download(\s+pdf|\s+advt)?|view(\s+details|\s+more|\s+notification)?|read\s+more|notification|advertisement|pdf|link|details|more)$/i;

export interface ExtractedLink {
  title: string;
  href: string;
}

export interface RawLinkCandidate {
  href: string;
  linkText: string;
  containerText?: string;
}

export function resolveRowAwareLinkTitle(
  linkText: string,
  containerText = ""
): string {
  const cleanLink = normalizeText(linkText);
  const cleanContainer = normalizeText(containerText);

  if (
    cleanContainer &&
    (GENERIC_CTA_HINT.test(cleanLink) || cleanLink.length < 18) &&
    cleanContainer.length >= cleanLink.length
  ) {
    return cleanContainer.slice(0, 220);
  }
  if (
    cleanContainer &&
    cleanContainer.length > cleanLink.length &&
    cleanContainer.length <= 220 &&
    RECRUITMENT_LINK_HINT.test(cleanContainer)
  ) {
    return cleanContainer;
  }
  return cleanLink;
}

export function filterAndNormalizeLinks(
  candidates: RawLinkCandidate[],
  baseUrl: string
): ExtractedLink[] {
  const deduped = new Map<string, ExtractedLink>();
  for (const item of candidates) {
    if (
      !item.href ||
      item.href.startsWith("#") ||
      item.href.startsWith("javascript:")
    ) {
      continue;
    }

    const title = resolveRowAwareLinkTitle(item.linkText, item.containerText);
    if (title.length < 10 || NOISE_LINK_HINT.test(title)) continue;
    if (!RECRUITMENT_LINK_HINT.test(`${title} ${item.href}`)) continue;

    let resolvedUrl: string;
    try {
      resolvedUrl = new URL(item.href, baseUrl).toString();
    } catch {
      continue;
    }

    if (!deduped.has(resolvedUrl)) {
      deduped.set(resolvedUrl, { title, href: resolvedUrl });
    }
  }
  return Array.from(deduped.values()).slice(0, 35);
}

export async function extractLinksWithHtmlRewriter(
  response: Response,
  baseUrl: string
): Promise<ExtractedLink[]> {
  const candidates: RawLinkCandidate[] = [];
  const containerStack: Array<{
    text: string;
    links: Array<{ href: string; linkText: string }>;
  }> = [];
  let currentHref = "";
  let currentLinkText = "";

  const flushLink = () => {
    if (!currentHref) return;
    const top = containerStack[containerStack.length - 1];
    if (top) {
      top.links.push({ href: currentHref, linkText: currentLinkText });
    } else {
      candidates.push({ href: currentHref, linkText: currentLinkText });
    }
    currentHref = "";
    currentLinkText = "";
  };

  const rewriter = new HTMLRewriter()
    .on("tr, li", {
      element(el) {
        const frame = { text: "", links: [] as Array<{ href: string; linkText: string }> };
        containerStack.push(frame);
        el.onEndTag(() => {
          flushLink();
          const popped = containerStack.pop();
          if (!popped) return;
          for (const link of popped.links) {
            candidates.push({
              href: link.href,
              linkText: link.linkText,
              containerText: popped.text,
            });
          }
        });
      },
      text(chunk) {
        for (const frame of containerStack) {
          frame.text += chunk.text;
        }
      },
    })
    .on("a[href]", {
      element(el) {
        flushLink();
        currentHref = el.getAttribute("href") ?? "";
        currentLinkText = "";
        el.onEndTag(() => {
          flushLink();
        });
      },
      text(chunk) {
        if (currentHref) {
          currentLinkText += chunk.text;
        }
      },
    });

  await rewriter.transform(response).text();
  flushLink();

  return filterAndNormalizeLinks(candidates, baseUrl);
}

export function extractRssItems(xml: string): ExtractedLink[] {
  const items: ExtractedLink[] = [];
  const itemRegex = /<item[\s\S]*?<\/item>/gi;
  for (const match of xml.matchAll(itemRegex)) {
    const block = match[0];
    const title = stripHtml(block.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? "");
    const link = normalizeText(
      block.match(/<link>([\s\S]*?)<\/link>/i)?.[1] ?? ""
    );
    const desc = stripHtml(
      block.match(/<description>([\s\S]*?)<\/description>/i)?.[1] ?? ""
    );
    if (title && link) {
      items.push({ title: desc ? `${title} — ${desc.slice(0, 220)}` : title, href: link });
    }
  }
  return items.slice(0, 35);
}

export async function fetchPsuSourceJobs(
  source: PsuSourceConfig,
  previousSnapshotHash: string | null
): Promise<{
  snapshotHash: string;
  unchanged: boolean;
  jobs: NormalizedJob[];
}> {
  const res = await fetch(source.url, {
    headers: {
      "User-Agent": "Mozilla/5.0 (compatible; JobHuntAgent/1.0)",
      Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    },
    cf: { cacheTtl: 3600 },
  });

  if (!res.ok) {
    throw new Error(`PSU fetch failed (${res.status}) for ${source.id}`);
  }

  const extracted =
    source.kind === "rss"
      ? extractRssItems(await res.text())
      : await extractLinksWithHtmlRewriter(res, source.url);

  const fingerprintInput = extracted
    .map((item) => `${item.href}|${item.title}`)
    .join("\n");
  const snapshotHash = await sha256Hex(fingerprintInput);

  if (previousSnapshotHash && previousSnapshotHash === snapshotHash) {
    return { snapshotHash, unchanged: true, jobs: [] };
  }

  const now = new Date().toISOString();
  const jobs: NormalizedJob[] = [];

  for (const item of extracted) {
    if (isContractualPsuRole(item.title, "")) {
      continue;
    }
    const employmentType = classifyPsuEmploymentType(item.title, "");
    const { gateType, gatePapers } = classifyGateRequirement(item.title, "");
    const maxAge = extractMaxAgeLimit(item.title);
    const isUpcoming = isUpcomingPsuNotice(item.title, "");
    const id = await sha256Hex(`psu:${item.href}`);

    jobs.push({
      id,
      track: "psu",
      source: source.id,
      title: item.title.slice(0, 220),
      companyOrOrg: source.org,
      url: item.href,
      location: "India",
      employmentType,
      gateType,
      gatePapers,
      isUpcoming,
      maxAge,
      summaryText: item.title,
      companyRatingScore: null,
      companyRatingNote: null,
      publishedAt: null,
      fetchedAt: now,
    });
  }

  return { snapshotHash, unchanged: false, jobs };
}
