import { describe, expect, it } from "vitest";
import { buildDigestEmail } from "../src/email/templates";
import { CandidateProfileSchema, type DigestMatchRow } from "../src/types";

describe("Digest email builder", () => {
  it("renders separate sections for two profiles, upcoming notices, and joint matches", () => {
    const profiles = [
      CandidateProfileSchema.parse({ id: "husband", label: "Maneesh" }),
      CandidateProfileSchema.parse({ id: "wife", label: "Wife" }),
    ];

    const sharedPsuJob = {
      id: "psu-1",
      track: "psu" as const,
      source: "psu:isro",
      title: "ISRO Scientist SC <Upcoming> Notification",
      companyOrOrg: "ISRO",
      url: "https://www.isro.gov.in/Careers.html",
      location: "India",
      employmentType: "permanent" as const,
      gateType: "non_gate" as const,
      gatePapers: [],
      isUpcoming: true,
      maxAge: 30,
      summaryText: "Computer Science written test",
      companyRatingScore: null,
      companyRatingNote: null,
      publishedAt: null,
      fetchedAt: "2026-12-12T00:00:00Z",
    };

    const techJob = {
      id: "tech-1",
      track: "swe_ai" as const,
      source: "tech:remoteok_ai",
      title: "AI Agent Engineer (Remote Contract)",
      companyOrOrg: "Anthropic",
      url: "https://example.com/job",
      location: "Remote",
      employmentType: "contractual" as const,
      gateType: "not_applicable" as const,
      gatePapers: [],
      isUpcoming: false,
      maxAge: null,
      summaryText: "LLM engineering",
      companyRatingScore: 9.1,
      companyRatingNote: "Top AI lab",
      publishedAt: null,
      fetchedAt: "2026-12-12T00:00:00Z",
    };

    const rows: DigestMatchRow[] = [
      {
        job: sharedPsuJob,
        match: {
          jobId: "psu-1",
          profileId: "husband",
          eligible: true,
          score: 88,
          reason: "CS degree fits ISRO Scientist SC",
          requirementsNote: "Non-GATE CBT · Max age: 30",
          matchedAt: "2026-12-12T01:00:00Z",
          emailedAt: null,
        },
      },
      {
        job: sharedPsuJob,
        match: {
          jobId: "psu-1",
          profileId: "wife",
          eligible: true,
          score: 84,
          reason: "Engineering degree fits ISRO Scientist SC",
          requirementsNote: "Non-GATE CBT · Max age: 30",
          matchedAt: "2026-12-12T01:00:00Z",
          emailedAt: null,
        },
      },
      {
        job: techJob,
        match: {
          jobId: "tech-1",
          profileId: "husband",
          eligible: true,
          score: 92,
          reason: "Strong LLM & TypeScript match",
          requirementsNote: "contractual · Remote · Company Score: 9.1/10",
          matchedAt: "2026-12-12T01:00:00Z",
          emailedAt: null,
        },
      },
    ];

    const digest = buildDigestEmail(rows, profiles, 10, "2026-12-12", [
      {
        sourceId: "psu:isro",
        status: "ok",
        itemsFound: 4,
        errorMessage: null,
        checkedAt: "2026-12-12T01:00:00Z",
      },
      {
        sourceId: "psu:bhel",
        status: "error",
        itemsFound: 0,
        errorMessage: "HTTP 503",
        checkedAt: "2026-12-12T01:00:00Z",
      },
    ]);

    expect(digest.subject).toContain("2 matched openings");
    expect(digest.html).toContain("Upcoming PSU &amp; Advance Notices");
    expect(digest.html).toContain("Matches for Maneesh (2)");
    expect(digest.html).toContain("Matches for Wife (1)");
    expect(digest.html).toContain("Eligible for Both Profiles");
    expect(digest.html).toContain("AmbitionBox");
    expect(digest.html).toContain("Glassdoor");
    expect(digest.html).toContain("Pipeline Health:");
    expect(digest.html).toContain("psu:bhel");
    expect(digest.html).toContain("&lt;Upcoming&gt;");
    expect(digest.includedPairs).toHaveLength(3);
  });
});
