import { describe, expect, it } from "vitest";
import { computeDeterministicFallbackScore } from "../src/matching/scorer";
import {
  classifyTechEmploymentType,
  evaluateTechHardFilters,
  isEligibleTechLocation,
  isRelevantTechRole,
} from "../src/sources/tech/filters";
import { CandidateProfileSchema, type NormalizedJob } from "../src/types";

const profile = CandidateProfileSchema.parse({
  id: "husband",
  label: "Maneesh",
  techPreferences: {
    enabled: true,
    includeRemoteContract: true,
    includePartTime: true,
    includeFullTime: true,
    preferredLocations: ["India", "Remote"],
  },
});

const baseTechJob: NormalizedJob = {
  id: "tech-1",
  track: "swe_ai",
  source: "tech:remoteok_ai",
  title: "Senior AI Engineer (Contract, Remote)",
  companyOrOrg: "Acme AI Labs",
  url: "https://remoteok.com/remote-jobs/123",
  location: "Worldwide",
  employmentType: "contractual",
  gateType: "not_applicable",
  gatePapers: [],
  isUpcoming: false,
  maxAge: null,
  summaryText: "Build LLM agents in Python and TypeScript, part-time or contract.",
  companyRatingScore: 7.8,
  companyRatingNote: "Strong engineering team",
  publishedAt: null,
  fetchedAt: "2026-12-12T00:00:00.000Z",
};

describe("SWE/AI filters", () => {
  it("recognizes SWE/AI roles and rejects unrelated non-tech roles", () => {
    expect(isRelevantTechRole("LLM Software Engineer", "Python TypeScript")).toBe(true);
    expect(isRelevantTechRole("Account Executive", "B2B SaaS quota")).toBe(false);
  });

  it("accepts India and global remote roles while rejecting US/EU-only locks", () => {
    expect(isEligibleTechLocation("Bengaluru, India", "")).toBe(true);
    expect(isEligibleTechLocation("Worldwide", "")).toBe(true);
    expect(isEligibleTechLocation("Remote (US Only)", "US work authorization required")).toBe(
      false
    );
  });

  it("includes contractual remote and part-time roles from non-Indian companies", () => {
    expect(
      classifyTechEmploymentType("Part-Time AI Engineer", "contract", "")
    ).toBe("part_time");
    expect(
      classifyTechEmploymentType("AI Engineer", "contractor", "")
    ).toBe("contractual");

    const res = evaluateTechHardFilters(baseTechJob, profile, 6.5);
    expect(res.pass).toBe(true);
  });

  it("rejects companies below minimum rating threshold", () => {
    const lowRated: NormalizedJob = {
      ...baseTechJob,
      companyRatingScore: 4.5,
    };
    const res = evaluateTechHardFilters(lowRated, profile, 6.5);
    expect(res.pass).toBe(false);
    expect(res.reason).toContain("below threshold");
  });

  it("boosts score for preferred locations like Kerala (Kochi) / Bangalore / Coimbatore", () => {
    const prefProfile = CandidateProfileSchema.parse({
      id: "maneesh",
      label: "Maneesh",
      skills: ["Go"],
      techPreferences: {
        enabled: true,
        includeRemoteContract: true,
        includePartTime: true,
        includeFullTime: true,
        preferredLocations: ["Kerala", "Bangalore", "Coimbatore", "Remote"],
      },
    });
    const kochiJob: NormalizedJob = {
      ...baseTechJob,
      title: "Backend Go Engineer",
      location: "Kochi, Kerala",
      summaryText: "Go microservices",
    };
    const otherCityJob: NormalizedJob = {
      ...baseTechJob,
      title: "Backend Go Engineer",
      location: "Noida, India",
      summaryText: "Go microservices",
    };
    expect(computeDeterministicFallbackScore(kochiJob, prefProfile)).toBeGreaterThan(
      computeDeterministicFallbackScore(otherCityJob, prefProfile)
    );
  });
});
