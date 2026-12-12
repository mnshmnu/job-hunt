import type { CandidateProfile, EmploymentType, NormalizedJob } from "../../types";

const TECH_ROLE_KEYWORDS = [
  /\bsoftware\s*(dev|developer|engineer|engineering)\b/i,
  /\bswe\b/i,
  /\bsde\b/i,
  /\b(ai|artificial\s+intelligence|machine\s+learning|ml|deep\s+learning|llm|genai|generative\s+ai|nlp|computer\s+vision|mlops|agentic)\b/i,
  /\b(backend|frontend|full[\s-]?stack|platform|distributed\s+systems|cloud|devops|data\s+engineer|research\s+engineer|applied\s+scientist)\b/i,
  /\b(python|typescript|golang|rust|react|node\.js|kubernetes)\b/i,
];

const EXCLUDED_NON_TECH_ROLES = [
  /\b(sales\s+representative|account\s+executive|business\s+development|customer\s+support|technical\s+support|support\s+engineer|recruiter|hr\s+manager|copywriter|graphic\s+designer|seo\s+specialist)\b/i,
];

const INDIA_OR_GLOBAL_REMOTE_LOCATION = [
  /\bindia\b/i,
  /\b(bengaluru|bangalore|hyderabad|pune|gurugram|gurgaon|noida|delhi|ncr|chennai|mumbai)\b/i,
  /\b(worldwide|anywhere|global|apac|asia|remote\s*-\s*global|fully\s+remote|work\s+from\s+anywhere)\b/i,
];

const REGION_LOCKED_EXCLUSIONS = [
  /\b(us\s+only|usa\s+only|united\s+states\s+only|north\s+america\s+only|eu\s+only|europe\s+only|uk\s+only|canada\s+only|must\s+be\s+based\s+in\s+(the\s+)?(us|usa|uk|eu|canada|germany)|us\s+work\s+authorization\s+required|clearance\s+required)\b/i,
];

export function isRelevantTechRole(title: string, summary: string): boolean {
  if (EXCLUDED_NON_TECH_ROLES.some((re) => re.test(title))) {
    return false;
  }
  const combined = `${title} ${summary.slice(0, 600)}`;
  return TECH_ROLE_KEYWORDS.some((re) => re.test(combined));
}

export function isEligibleTechLocation(location: string, summary: string): boolean {
  const combined = `${location} ${summary.slice(0, 500)}`;
  if (REGION_LOCKED_EXCLUSIONS.some((re) => re.test(combined))) {
    return false;
  }
  if (!location.trim() || /^remote$/i.test(location.trim())) {
    return true;
  }
  return INDIA_OR_GLOBAL_REMOTE_LOCATION.some((re) => re.test(combined));
}

export function classifyTechEmploymentType(
  title: string,
  rawType: string,
  summary: string
): EmploymentType {
  const combined = `${title} ${rawType} ${summary.slice(0, 400)}`;
  if (/\bpart[\s-]?time\b/i.test(combined)) return "part_time";
  if (/\b(contract|contractor|freelance|consultant|hourly)\b/i.test(combined)) {
    return "contractual";
  }
  if (/\b(full[\s-]?time|permanent)\b/i.test(combined)) return "full_time";
  return "full_time";
}

export function evaluateTechHardFilters(
  job: NormalizedJob,
  profile: CandidateProfile,
  minCompanyRating: number
): { pass: boolean; reason: string; requirementsNote: string } {
  if (!profile.techPreferences.enabled) {
    return { pass: false, reason: "SWE/AI track disabled in profile", requirementsNote: "" };
  }

  if (
    job.employmentType === "contractual" &&
    !profile.techPreferences.includeRemoteContract
  ) {
    return {
      pass: false,
      reason: "Remote contractual roles disabled in profile",
      requirementsNote: "Contractual",
    };
  }

  if (
    job.employmentType === "part_time" &&
    !profile.techPreferences.includePartTime
  ) {
    return {
      pass: false,
      reason: "Part-time roles disabled in profile",
      requirementsNote: "Part-time",
    };
  }

  if (
    job.companyRatingScore !== null &&
    job.companyRatingScore < minCompanyRating
  ) {
    return {
      pass: false,
      reason: `Company rating (${job.companyRatingScore}) below threshold (${minCompanyRating})`,
      requirementsNote: `Rating ${job.companyRatingScore}/10`,
    };
  }

  const parts = [
    job.employmentType.replace("_", "-"),
    job.location || "Remote",
    job.companyRatingScore !== null
      ? `Company Score: ${job.companyRatingScore.toFixed(1)}/10`
      : "Company Score: Pending",
  ];
  return {
    pass: true,
    reason: "Passed SWE/AI pre-filters",
    requirementsNote: parts.join(" · "),
  };
}
