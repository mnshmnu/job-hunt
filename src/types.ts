import { z } from "zod";

export const DegreeSchema = z.object({
  level: z.enum(["bachelors", "masters", "phd", "diploma", "other"]),
  field: z.string(),
  graduationYear: z.number().int().optional(),
  status: z.enum(["completed", "in_progress"]).optional(),
  expectedCompletion: z.string().optional(),
  score: z.string().optional(),
});

export const CandidateProfileSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  dob: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  age: z.number().int().min(16).max(75).optional(),
  category: z.string().default("General/UR"),
  degrees: z.array(DegreeSchema).default([]),
  yearsOfExperience: z.number().min(0).default(0),
  skills: z.array(z.string()).default([]),
  domains: z.array(z.string()).default([]),
  targetRoles: z.array(z.string()).default([]),
  gate: z
    .object({
      qualified: z.boolean().default(false),
      papers: z.array(z.string()).default([]),
      year: z.number().int().optional(),
      score: z.number().optional(),
    })
    .default({ qualified: false, papers: [] }),
  psuPreferences: z
    .object({
      enabled: z.boolean().default(true),
      includeGate: z.boolean().default(true),
      includeNonGate: z.boolean().default(true),
      excludeContractual: z.boolean().default(true),
      preferredLocations: z.array(z.string()).default(["India"]),
    })
    .default({
      enabled: true,
      includeGate: true,
      includeNonGate: true,
      excludeContractual: true,
      preferredLocations: ["India"],
    }),
  techPreferences: z
    .object({
      enabled: z.boolean().default(true),
      includeRemoteContract: z.boolean().default(true),
      includePartTime: z.boolean().default(true),
      includeFullTime: z.boolean().default(true),
      preferredLocations: z.array(z.string()).default(["India", "Remote"]),
    })
    .default({
      enabled: true,
      includeRemoteContract: true,
      includePartTime: true,
      includeFullTime: true,
      preferredLocations: ["India", "Remote"],
    }),
  summary: z.string().default(""),
});

export type CandidateProfile = z.infer<typeof CandidateProfileSchema>;

export type JobTrack = "psu" | "swe_ai";
export type EmploymentType =
  | "permanent"
  | "contractual"
  | "part_time"
  | "full_time"
  | "unknown";
export type GateType =
  | "gate_only"
  | "non_gate"
  | "both"
  | "not_applicable"
  | "unknown";

export interface NormalizedJob {
  id: string;
  track: JobTrack;
  source: string;
  title: string;
  companyOrOrg: string;
  url: string;
  location: string;
  employmentType: EmploymentType;
  gateType: GateType;
  gatePapers: string[];
  isUpcoming: boolean;
  maxAge: number | null;
  summaryText: string;
  companyRatingScore: number | null;
  companyRatingNote: string | null;
  publishedAt: string | null;
  fetchedAt: string;
}

export interface JobMatch {
  jobId: string;
  profileId: string;
  eligible: boolean;
  score: number;
  reason: string;
  requirementsNote: string;
  matchedAt: string;
  emailedAt: string | null;
}

export interface DigestMatchRow {
  job: NormalizedJob;
  match: JobMatch;
}

export interface IngestQueueMessage {
  track: JobTrack;
  sourceId: string;
}

export interface MatchQueueMessage {
  jobIds: string[];
}

export interface Env {
  DB: D1Database;
  AI: Ai;
  INGEST_QUEUE: Queue<IngestQueueMessage>;
  MATCH_QUEUE: Queue<MatchQueueMessage>;
  RECIPIENT_EMAILS: string;
  LLM_PROVIDER?: string;
  MIN_COMPANY_RATING?: string;
  DIGEST_TOP_N_PER_PROFILE?: string;
  APPS_SCRIPT_URL?: string;
  APPS_SCRIPT_SECRET?: string;
  TRIGGER_TOKEN?: string;
  GEMINI_API_KEY?: string;
  TAVILY_API_KEY?: string;
  ADZUNA_APP_ID?: string;
  ADZUNA_APP_KEY?: string;
  RESEND_API_KEY?: string;
  RESEND_FROM?: string;
}
