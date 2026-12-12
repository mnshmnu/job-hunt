import type { SourceRunRecord } from "../db/queries";
import { buildCompanyLookupLinks } from "../sources/tech/company-rating";
import type { CandidateProfile, DigestMatchRow } from "../types";

export interface RenderedDigest {
  subject: string;
  html: string;
  text: string;
  includedPairs: Array<{ jobId: string; profileId: string }>;
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function buildDigestEmail(
  rows: DigestMatchRow[],
  profiles: CandidateProfile[],
  topNPerProfile = 10,
  dateLabel = new Date().toISOString().slice(0, 10),
  sourceRuns: SourceRunRecord[] = []
): RenderedDigest {
  const upcomingMap = new Map<string, DigestMatchRow>();
  const byProfile = new Map<string, DigestMatchRow[]>();
  for (const p of profiles) byProfile.set(p.id, []);

  // Track jobs eligible for more than one profile.
  const profilesPerJob = new Map<string, Set<string>>();
  for (const r of rows) {
    if (!profilesPerJob.has(r.job.id)) {
      profilesPerJob.set(r.job.id, new Set());
    }
    profilesPerJob.get(r.job.id)!.add(r.match.profileId);

    if (r.job.isUpcoming && !upcomingMap.has(r.job.id)) {
      upcomingMap.set(r.job.id, r);
    }
  }

  const jointRows: DigestMatchRow[] = [];
  const jointJobIds = new Set<string>();
  if (profiles.length >= 2) {
    for (const r of rows) {
      const matchedSet = profilesPerJob.get(r.job.id);
      if (matchedSet && matchedSet.size >= 2 && !jointJobIds.has(r.job.id)) {
        jointJobIds.add(r.job.id);
        jointRows.push(r);
      }
    }
  }

  const includedPairs: Array<{ jobId: string; profileId: string }> = [];
  for (const r of rows) {
    const list = byProfile.get(r.match.profileId);
    if (list && list.length < topNPerProfile) {
      list.push(r);
      includedPairs.push({ jobId: r.job.id, profileId: r.match.profileId });
    }
  }

  const upcomingRows = Array.from(upcomingMap.values()).slice(0, 8);
  const totalUnique = new Set(includedPairs.map((p) => p.jobId)).size;

  const subject = `Job Hunt Digest (${dateLabel}): ${totalUnique} matched opening${
    totalUnique === 1 ? "" : "s"
  }${upcomingRows.length ? ` + ${upcomingRows.length} upcoming` : ""}`;

  const sectionsHtml: string[] = [];

  if (upcomingRows.length > 0) {
    sectionsHtml.push(
      renderSection(
        "Upcoming PSU & Advance Notices",
        "Advance/upcoming notifications flagged for early preparation.",
        upcomingRows
      )
    );
  }

  for (const profile of profiles) {
    const items = byProfile.get(profile.id) ?? [];
    const psuItems = items.filter((r) => r.job.track === "psu");
    const techItems = items.filter((r) => r.job.track === "swe_ai");

    if (items.length === 0) {
      sectionsHtml.push(`
        <section style="margin-bottom:24px;">
          <h2 style="margin:0 0 6px;color:#0f172a;font-size:18px;border-bottom:2px solid #e2e8f0;padding-bottom:6px;">
            Matches for ${escapeHtml(profile.label)}
          </h2>
          <p style="color:#64748b;font-size:14px;">No new matching openings in this 3-day window.</p>
        </section>`);
      continue;
    }

    let inner = "";
    if (psuItems.length > 0) {
      inner += renderSubGroup("Govt / PSU Openings (Non-Contractual)", psuItems);
    }
    if (techItems.length > 0) {
      inner += renderSubGroup("Software Engineering & AI Roles", techItems);
    }

    sectionsHtml.push(`
      <section style="margin-bottom:28px;">
        <h2 style="margin:0 0 12px;color:#0f172a;font-size:18px;border-bottom:2px solid #2563eb;padding-bottom:6px;">
          Matches for ${escapeHtml(profile.label)} (${items.length})
        </h2>
        ${inner}
      </section>`);
  }

  if (jointRows.length > 0) {
    sectionsHtml.push(
      renderSection(
        "Eligible for Both Profiles",
        "Roles that passed filters and matched both candidates.",
        jointRows.slice(0, 8)
      )
    );
  }

  const html = `<!DOCTYPE html>
<html>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#f8fafc;color:#1e293b;margin:0;padding:20px;">
  <div style="max-width:720px;margin:0 auto;background:#ffffff;border-radius:10px;padding:24px;border:1px solid #e2e8f0;">
    <h1 style="margin:0 0 6px;font-size:22px;color:#0f172a;">3-Day Job Hunt Digest</h1>
    <p style="margin:0 0 20px;font-size:13px;color:#64748b;">
      Generated ${escapeHtml(dateLabel)} · PSU/Govt (Non-contractual) + SWE/AI (incl. remote contract &amp; part-time)
    </p>
    ${sectionsHtml.join("\n")}
    ${renderPipelineHealthHtml(sourceRuns)}
    <hr style="border:none;border-top:1px solid #e2e8f0;margin:20px 0;" />
    <p style="font-size:12px;color:#94a3b8;margin:0;">
      Sent automatically by your Cloudflare Job Hunt Agent every 3 days at 8:00 AM IST.
    </p>
  </div>
</body>
</html>`;

  const textLines = [
    `3-Day Job Hunt Digest (${dateLabel})`,
    `Total unique matches: ${totalUnique}`,
    "",
  ];
  for (const profile of profiles) {
    textLines.push(`=== ${profile.label} ===`);
    for (const r of byProfile.get(profile.id) ?? []) {
      textLines.push(
        `- [${r.job.track.toUpperCase()} | ${r.match.score}/100] ${r.job.title} @ ${r.job.companyOrOrg} (${r.job.location})`
      );
      textLines.push(`  ${r.match.requirementsNote}`);
      textLines.push(`  Fit: ${r.match.reason}`);
      textLines.push(`  Link: ${r.job.url}`);
    }
    textLines.push("");
  }

  return {
    subject,
    html,
    text: textLines.join("\n"),
    includedPairs,
  };
}

function renderSection(
  heading: string,
  subtitle: string,
  rows: DigestMatchRow[]
): string {
  return `
    <section style="margin-bottom:28px;">
      <h2 style="margin:0 0 4px;color:#0f172a;font-size:18px;border-bottom:2px solid #0ea5e9;padding-bottom:6px;">
        ${escapeHtml(heading)} (${rows.length})
      </h2>
      <p style="margin:0 0 12px;color:#64748b;font-size:13px;">${escapeHtml(subtitle)}</p>
      ${rows.map(renderJobCard).join("\n")}
    </section>`;
}

function renderSubGroup(title: string, rows: DigestMatchRow[]): string {
  return `
    <div style="margin-bottom:16px;">
      <h3 style="margin:0 0 10px;font-size:14px;text-transform:uppercase;letter-spacing:0.04em;color:#475569;">
        ${escapeHtml(title)}
      </h3>
      ${rows.map(renderJobCard).join("\n")}
    </div>`;
}

function renderJobCard(row: DigestMatchRow): string {
  const { job, match } = row;
  const trackBadge =
    job.track === "psu"
      ? `<span style="background:#dbeafe;color:#1d4ed8;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:600;">PSU / GOVT</span>`
      : `<span style="background:#dcfce7;color:#15803d;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:600;">SWE / AI</span>`;

  const upcomingBadge = job.isUpcoming
    ? ` <span style="background:#fef3c7;color:#b45309;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:600;">UPCOMING</span>`
    : "";

  let ratingHtml = "";
  if (job.track === "swe_ai") {
    const links = buildCompanyLookupLinks(job.companyOrOrg);
    const ratingScoreText =
      job.companyRatingScore !== null
        ? `${job.companyRatingScore.toFixed(1)}/10`
        : "N/A";
    ratingHtml = `
      <div style="margin-top:6px;font-size:12px;color:#475569;">
        <strong>Company Quality / Legitimacy (${escapeHtml(ratingScoreText)}):</strong> ${escapeHtml(
          job.companyRatingNote ?? "Check reviews"
        )}
        · <a href="${escapeHtml(links.ambitionBoxUrl)}" style="color:#2563eb;">AmbitionBox</a>
        · <a href="${escapeHtml(links.glassdoorUrl)}" style="color:#2563eb;">Glassdoor</a>
      </div>`;
  }

  return `
    <div style="border:1px solid #e2e8f0;border-radius:8px;padding:12px 14px;margin-bottom:10px;background:#fcfdff;">
      <div style="margin-bottom:6px;">
        ${trackBadge}${upcomingBadge}
        <span style="float:right;font-size:12px;font-weight:700;color:#0f172a;">Fit: ${match.score}/100</span>
      </div>
      <div style="font-size:15px;font-weight:600;margin-bottom:4px;">
        <a href="${escapeHtml(job.url)}" style="color:#0f172a;text-decoration:none;">${escapeHtml(
          job.title
        )}</a>
      </div>
      <div style="font-size:13px;color:#334155;margin-bottom:6px;">
        <strong>${escapeHtml(job.companyOrOrg)}</strong> · ${escapeHtml(job.location)}
      </div>
      <div style="font-size:12px;color:#475569;margin-bottom:4px;">
        ${escapeHtml(match.requirementsNote)}
      </div>
      <div style="font-size:13px;color:#1e293b;">
        ${escapeHtml(match.reason)}
      </div>
      ${ratingHtml}
    </div>`;
}

function renderPipelineHealthHtml(runs: SourceRunRecord[]): string {
  if (runs.length === 0) return "";
  const okCount = runs.filter((r) => r.status === "ok").length;
  const unchangedCount = runs.filter((r) => r.status === "unchanged").length;
  const errors = runs.filter((r) => r.status === "error");

  const errorList =
    errors.length > 0
      ? `<ul style="margin:6px 0 0;padding-left:18px;color:#b91c1c;">${errors
          .map(
            (e) =>
              `<li><code>${escapeHtml(e.sourceId)}</code>: ${escapeHtml(
                e.errorMessage ?? "Unknown error"
              )}</li>`
          )
          .join("")}</ul>`
      : "";

  return `
    <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:10px 12px;margin-top:16px;font-size:12px;color:#475569;">
      <strong>Pipeline Health:</strong> ${okCount} updated · ${unchangedCount} unchanged · ${errors.length} error(s)
      ${errorList}
    </div>`;
}
