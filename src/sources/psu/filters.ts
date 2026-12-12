import type {
  CandidateProfile,
  EmploymentType,
  GateType,
  NormalizedJob,
} from "../../types";

const CONTRACTUAL_PATTERNS = [
  /\bcontract(ual)?\b/i,
  /\bon\s+contract\b/i,
  /\bfixed[\s-]term\b/i,
  /\btenure\s+basis\b/i,
  /\bapprentice(ship)?\b/i,
  /\bconsultant\b/i,
  /\bvisiting\s+faculty\b/i,
  /\boutsourced\b/i,
  /\btemporary\s+basis\b/i,
  /\bshort[\s-]term\s+engagement\b/i,
];

const UPCOMING_PATTERNS = [
  /\badvance\s+notice\b/i,
  /\bshort\s+notice\b/i,
  /\bupcoming\b/i,
  /\bgate[\s-]*202[678]\b.*\b(through|based|executive\s+trainee|et)\b/i,
  /\bindicative\s+notification\b/i,
  /\bexpected\s+soon\b/i,
];

const GATE_PAPERS = ["CS", "DA", "EC", "EE", "ME", "CE", "IN", "CH", "PI", "AE"];

const RELEVANT_CS_IT_PSU_HINT =
  /\b(computer\s+science|cse|cs\s*\/\s*it|\bit\b|information\s+technology|software|data\s+science|artificial\s+intelligence|\bai\b|\bml\b|cyber|informatics|scientific\s+officer|scientist\s*['’]?(?:sc|b)|engineering\s+graduates|executive\s+trainee|management\s+trainee|graduate\s+engineer)\b/i;

const NON_CS_BRANCH_OR_LOW_QUAL_HINT =
  /\b(mechanical|civil|electrical|instrumentation|chemical|metallurgy|mining|petroleum|textile|marine|biotech|medical|doctor|mbbs|nurse|nursing|pharmacist|pharmacy|law\s+officer|chartered\s+accountant|\bca\b|company\s+secretary|clerk|peon|driver|stenographer|7th|8th|10th|12th|\biti\b|diploma\s+only|tradesman|technician\s+b)\b/i;

export function isNonRelevantPsuBranchOrQual(
  title: string,
  text: string
): boolean {
  const combined = `${title} ${text}`;
  if (RELEVANT_CS_IT_PSU_HINT.test(combined)) {
    return false;
  }
  return NON_CS_BRANCH_OR_LOW_QUAL_HINT.test(combined);
}

export function isContractualPsuRole(title: string, text: string): boolean {
  const combined = `${title} ${text}`;
  return CONTRACTUAL_PATTERNS.some((re) => re.test(combined));
}

export function classifyPsuEmploymentType(
  title: string,
  text: string
): EmploymentType {
  if (isContractualPsuRole(title, text)) return "contractual";
  if (/\b(permanent|regular|executive\s+trainee|scientist|officer|engineer\s+trainee|management\s+trainee)\b/i.test(`${title} ${text}`)) {
    return "permanent";
  }
  return "unknown";
}

export function classifyGateRequirement(
  title: string,
  text: string
): { gateType: GateType; gatePapers: string[] } {
  const combined = `${title} ${text}`;
  const hasNonGate =
    /\b(without\s+gate|non[\s-]*gate|written\s+test|cbt|computer\s+based\s+test|icrb|direct\s+recruitment|independent\s+exam)\b/i.test(
      combined
    );
  const hasGate = /\bgate[\s-]*(20\d{2})?\b/i.test(combined);

  const foundPapers = GATE_PAPERS.filter((paper) =>
    new RegExp(`\\b${paper}\\b`).test(combined)
  );

  if (hasGate && hasNonGate) {
    return { gateType: "both", gatePapers: foundPapers };
  }
  if (hasGate) {
    return { gateType: "gate_only", gatePapers: foundPapers };
  }
  if (hasNonGate) {
    return { gateType: "non_gate", gatePapers: [] };
  }
  return { gateType: "unknown", gatePapers: foundPapers };
}

export function extractMaxAgeLimit(text: string): number | null {
  const patterns = [
    /(?:upper\s+age\s+limit|max(?:imum)?\s+age|age\s+limit|not\s+exceeding|below)\s*[:\-–]?\s*(\d{2})\s*(?:years|yrs)/i,
    /(\d{2})\s*(?:years|yrs)\s*(?:upper\s+age|max(?:imum)?\s+age|limit)/i,
    /\bage\s*(?:upto|up\s+to|<=|<)\s*(\d{2})\b/i,
  ];
  for (const re of patterns) {
    const match = text.match(re);
    if (match) {
      const age = Number(match[1]);
      if (age >= 21 && age <= 65) return age;
    }
  }
  return null;
}

export function isUpcomingPsuNotice(title: string, text: string): boolean {
  const combined = `${title} ${text}`;
  return UPCOMING_PATTERNS.some((re) => re.test(combined));
}

export function computeCandidateAge(
  profile: CandidateProfile,
  referenceDate = new Date()
): number | null {
  if (profile.dob) {
    const [y, m, d] = profile.dob.split("-").map(Number);
    let age = referenceDate.getUTCFullYear() - y;
    const monthDiff = referenceDate.getUTCMonth() + 1 - m;
    if (monthDiff < 0 || (monthDiff === 0 && referenceDate.getUTCDate() < d)) {
      age -= 1;
    }
    return age;
  }
  return profile.age ?? null;
}

export function evaluatePsuHardFilters(
  job: NormalizedJob,
  profile: CandidateProfile,
  referenceDate = new Date()
): { pass: boolean; reason: string; requirementsNote: string } {
  if (!profile.psuPreferences.enabled) {
    return { pass: false, reason: "PSU track disabled in profile", requirementsNote: "" };
  }

  if (
    profile.psuPreferences.excludeContractual &&
    job.employmentType === "contractual"
  ) {
    return {
      pass: false,
      reason: "Excluded contractual/apprentice role",
      requirementsNote: "Contractual",
    };
  }

  if (job.gateType === "gate_only" && !profile.psuPreferences.includeGate) {
    return {
      pass: false,
      reason: "Requires GATE score (excluded by profile)",
      requirementsNote: "GATE only",
    };
  }
  if (job.gateType === "non_gate" && !profile.psuPreferences.includeNonGate) {
    return {
      pass: false,
      reason: "Non-GATE exam (excluded by profile)",
      requirementsNote: "Non-GATE",
    };
  }

  const candidateAge = computeCandidateAge(profile, referenceDate);
  if (job.maxAge !== null && candidateAge !== null && candidateAge > job.maxAge) {
    return {
      pass: false,
      reason: `Candidate age (${candidateAge}) exceeds max age (${job.maxAge})`,
      requirementsNote: `Max age ${job.maxAge}`,
    };
  }

  const profileHasCsIt = profile.degrees.some((d) =>
    /\b(computer|cs|it|information\s+technology|data\s+science|ai|software)\b/i.test(
      d.field
    )
  );
  if (profileHasCsIt && isNonRelevantPsuBranchOrQual(job.title, job.summaryText)) {
    return {
      pass: false,
      reason: "Non-CS/IT branch or non-engineering qualification",
      requirementsNote: "Branch/Qual mismatch",
    };
  }

  const notes: string[] = [];
  notes.push(
    job.gateType === "gate_only"
      ? `GATE${job.gatePapers.length ? ` (${job.gatePapers.join("/")})` : ""}`
      : job.gateType === "non_gate"
      ? "Non-GATE CBT/Direct"
      : job.gateType === "both"
      ? "GATE or Non-GATE"
      : "Verify GATE/Exam in PDF"
  );
  notes.push(
    job.maxAge !== null
      ? `Max age: ${job.maxAge}${candidateAge !== null ? ` (You: ${candidateAge})` : ""}`
      : "Age limit: Verify PDF"
  );
  if (job.isUpcoming) notes.push("Upcoming / Advance Notice");

  return {
    pass: true,
    reason: "Passed PSU eligibility pre-filters",
    requirementsNote: notes.join(" · "),
  };
}
