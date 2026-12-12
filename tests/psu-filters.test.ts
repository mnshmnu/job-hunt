import { describe, expect, it } from "vitest";
import {
  filterAndNormalizeLinks,
  resolveRowAwareLinkTitle,
} from "../src/sources/psu/feeds";
import {
  classifyGateRequirement,
  classifyPsuEmploymentType,
  computeCandidateAge,
  evaluatePsuHardFilters,
  extractMaxAgeLimit,
  isUpcomingPsuNotice,
} from "../src/sources/psu/filters";
import { CandidateProfileSchema, type NormalizedJob } from "../src/types";

const baseProfile = CandidateProfileSchema.parse({
  id: "husband",
  label: "Maneesh",
  dob: "1996-05-15",
  degrees: [{ level: "bachelors", field: "Computer Science" }],
  yearsOfExperience: 5,
  skills: ["Python", "TypeScript", "LLM"],
  gate: { qualified: false, papers: [] },
  psuPreferences: {
    enabled: true,
    includeGate: false,
    includeNonGate: true,
    excludeContractual: true,
    preferredLocations: ["India"],
  },
});

const basePsuJob: NormalizedJob = {
  id: "job-1",
  track: "psu",
  source: "psu:isro",
  title: "Scientist/Engineer SC (Computer Science) Recruitment",
  companyOrOrg: "ISRO",
  url: "https://www.isro.gov.in/Careers.html",
  location: "India",
  employmentType: "permanent",
  gateType: "non_gate",
  gatePapers: [],
  isUpcoming: false,
  maxAge: 28,
  summaryText: "Independent CBT written exam, upper age limit 28 years.",
  companyRatingScore: null,
  companyRatingNote: null,
  publishedAt: null,
  fetchedAt: "2026-12-12T00:00:00.000Z",
};

describe("PSU filters", () => {
  it("excludes contractual and apprentice PSU roles", () => {
    expect(
      classifyPsuEmploymentType(
        "Project Engineer on Contract Basis at C-DAC",
        "Fixed-term tenure"
      )
    ).toBe("contractual");

    const contractualJob: NormalizedJob = {
      ...basePsuJob,
      employmentType: "contractual",
    };
    const res = evaluatePsuHardFilters(
      contractualJob,
      baseProfile,
      new Date("2026-12-12T00:00:00Z")
    );
    expect(res.pass).toBe(false);
    expect(res.reason).toContain("contractual");
  });

  it("classifies GATE vs Non-GATE and filters against profile preference", () => {
    const gateRes = classifyGateRequirement(
      "NTPC Executive Trainee through GATE 2027 (CS, EE)",
      ""
    );
    expect(gateRes.gateType).toBe("gate_only");
    expect(gateRes.gatePapers).toContain("CS");

    const nonGateRes = classifyGateRequirement(
      "ISRO Scientist SC via Independent CBT Written Test",
      ""
    );
    expect(nonGateRes.gateType).toBe("non_gate");

    const gateJob: NormalizedJob = {
      ...basePsuJob,
      gateType: "gate_only",
      gatePapers: ["CS"],
    };
    const res = evaluatePsuHardFilters(
      gateJob,
      baseProfile,
      new Date("2024-01-01T00:00:00Z")
    );
    expect(res.pass).toBe(false);
    expect(res.reason).toContain("GATE");
  });

  it("enforces max age limit based on candidate DOB", () => {
    const age = computeCandidateAge(
      baseProfile,
      new Date("2026-12-12T00:00:00Z")
    );
    expect(age).toBe(30);

    expect(extractMaxAgeLimit("Upper age limit: 28 years")).toBe(28);

    const tooOld = evaluatePsuHardFilters(
      { ...basePsuJob, maxAge: 28 },
      baseProfile,
      new Date("2026-12-12T00:00:00Z")
    );
    expect(tooOld.pass).toBe(false);

    const eligible = evaluatePsuHardFilters(
      { ...basePsuJob, maxAge: 32 },
      baseProfile,
      new Date("2026-12-12T00:00:00Z")
    );
    expect(eligible.pass).toBe(true);
  });

  it("excludes non-CS branches like Mechanical/Civil and 7th/10th/ITI posts", () => {
    const mechJob: NormalizedJob = {
      ...basePsuJob,
      maxAge: null,
      title: "KRCL Deputy Chief Mechanical Engineer Vacancy - 7th Pass",
      summaryText: "Mechanical Engineering post",
    };
    const res = evaluatePsuHardFilters(
      mechJob,
      baseProfile,
      new Date("2026-12-12T00:00:00Z")
    );
    expect(res.pass).toBe(false);
    expect(res.reason).toContain("Non-CS/IT");
  });

  it("flags upcoming/advance PSU notices", () => {
    expect(
      isUpcomingPsuNotice("Advance Notice for IOCL Recruitment via GATE 2027", "")
    ).toBe(true);
  });

  it("uses surrounding table/list row text when anchor text is a generic CTA", () => {
    expect(
      resolveRowAwareLinkTitle(
        "Click Here",
        "ISRO Scientist/Engineer SC (Computer Science) Recruitment 2027 - Click Here"
      )
    ).toContain("ISRO Scientist/Engineer SC");

    const normalized = filterAndNormalizeLinks(
      [
        {
          href: "/advt/sci-sc-2027.pdf",
          linkText: "Download PDF",
          containerText:
            "Recruitment of Scientist/Engineer SC in Computer Science - Download PDF",
        },
        {
          href: "/syllabus",
          linkText: "Syllabus",
          containerText: "Syllabus",
        },
      ],
      "https://www.isro.gov.in/Careers.html"
    );
    expect(normalized).toHaveLength(1);
    expect(normalized[0].href).toBe("https://www.isro.gov.in/advt/sci-sc-2027.pdf");
    expect(normalized[0].title).toContain("Scientist/Engineer SC");
  });
});
