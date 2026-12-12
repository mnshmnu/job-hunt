import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { extractText, getDocumentProxy } from "unpdf";
import { z } from "zod";
import {
  CandidateProfileSchema,
  DegreeSchema,
  type CandidateProfile,
} from "../src/types";

const MetaProfileSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  resumeFile: z.string().min(1),
  dob: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  age: z.number().int().optional(),
  category: z.string().optional(),
  degreesOverride: z.array(DegreeSchema).optional(),
  notes: z.string().optional(),
  gate: z
    .object({
      qualified: z.boolean().default(false),
      papers: z.array(z.string()).default([]),
      year: z.number().int().optional(),
      score: z.number().optional(),
    })
    .optional(),
  psuPreferences: CandidateProfileSchema.shape.psuPreferences.optional(),
  techPreferences: CandidateProfileSchema.shape.techPreferences.optional(),
});

export type MetaProfile = z.infer<typeof MetaProfileSchema>;

const SKILL_VOCAB = [
  "Go", "Golang", "Python", "TypeScript", "JavaScript", "Java", "C++", "Rust", "SQL",
  "React", "React.js", "React Native", "Next.js", "Node.js", "Echo", "Gin",
  "FastAPI", "Django", "Spring Boot", "gRPC", "Protobuf", "REST APIs",
  "Docker", "Kubernetes", "AWS", "GCP", "Azure", "Cloudflare Workers",
  "SQS", "EventBridge", "StepFunctions", "S3", "EC2", "CloudFront", "Terraform",
  "ArgoCD", "GitHub Actions", "CI/CD", "Datadog", "ELK", "Linux",
  "PyTorch", "TensorFlow", "LangChain", "LLM", "Generative AI", "RAG", "Data Science",
  "Machine Learning", "Deep Learning", "NLP", "Computer Vision", "MLOps",
  "PostgreSQL", "MySQL", "DynamoDB", "Redis", "Kafka", "Spark",
  "Data Engineering", "Microservices", "Distributed Systems", "PCI-DSS", "OIDC",
];

const ROLE_VOCAB = [
  "Software Engineer", "Senior Software Engineer", "Backend Engineer",
  "Full Stack Engineer", "AI Engineer", "Machine Learning Engineer",
  "LLM Engineer", "Data Engineer", "Scientist", "Officer", "Engineer",
];

export function computeProfileHash(resumeBytes: Buffer, meta: MetaProfile): string {
  const hash = createHash("sha256");
  hash.update(resumeBytes);
  hash.update("\n--META--\n");
  hash.update(JSON.stringify(meta));
  return hash.digest("hex");
}

export async function extractResumeText(filePath: string): Promise<string> {
  const buf = readFileSync(filePath);
  if (filePath.toLowerCase().endsWith(".pdf")) {
    const pdf = await getDocumentProxy(new Uint8Array(buf));
    const { text } = await extractText(pdf, { mergePages: true });
    return text;
  }
  return buf.toString("utf8");
}

export function parseResumeHeuristic(
  rawText: string,
  meta: MetaProfile
): CandidateProfile {
  const lower = rawText.toLowerCase();

  const degrees: CandidateProfile["degrees"] = [];
  const phdMatch = rawText.match(/.{0,40}\b(ph\.?d|doctorate)\b.{0,120}/i);
  if (phdMatch) {
    degrees.push({ level: "phd", field: extractDegreeField(phdMatch[0]) });
  }
  const mastersMatch = rawText.match(/.{0,20}\b(m\.?tech|m\.?e\.?|m\.?s\.?c?|mca|mba|master(?:\s+of\s+\w+)?)\b.{0,120}/i);
  if (mastersMatch) {
    degrees.push({ level: "masters", field: extractDegreeField(mastersMatch[0]) });
  }
  const bachelorsMatch = rawText.match(/.{0,20}\b(b\.?tech|b\.?e\.?|b\.?s\.?c?|bca|bachelor(?:\s+of\s+\w+)?)\b.{0,120}/i);
  if (bachelorsMatch) {
    degrees.push({ level: "bachelors", field: extractDegreeField(bachelorsMatch[0]) });
  }

  const expMatch = rawText.match(
    /(\d+(?:\.\d+)?)\+?\s*(?:years|yrs)(?:\s+of)?(?:\s+experience|\s+building|\s+designing|\s+in)?/i
  );
  const yearsOfExperience = expMatch ? Number(expMatch[1]) : 0;

  const skills = SKILL_VOCAB.filter((s) =>
    new RegExp(`\\b${s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(rawText)
  );
  const targetRoles = ROLE_VOCAB.filter((r) => lower.includes(r.toLowerCase()));

  const domains: string[] = [];
  if (/\b(ai|llm|machine learning|deep learning|genai|rag|data science)\b/i.test(rawText)) {
    domains.push("AI / Data Science");
  }
  if (/\b(fintech|payment|tokenization|pci-dss|reconciliation|kyb)\b/i.test(rawText)) {
    domains.push("FinTech & Payments");
  }
  if (/\b(backend|distributed|microservices|cloud|kubernetes|grpc|kafka|api)\b/i.test(rawText)) {
    domains.push("Backend & Distributed Systems");
  }
  if (/\b(frontend|react|next\.js|react native|ui)\b/i.test(rawText)) {
    domains.push("Frontend / Full Stack / Mobile");
  }

  const finalDegrees = meta.degreesOverride?.length
    ? meta.degreesOverride
    : degrees;

  const compactSummary = [
    `${meta.label}: ${yearsOfExperience}+ yrs exp`,
    meta.category ? `Category: ${meta.category}` : "",
    finalDegrees.length
      ? `Degrees: ${finalDegrees
          .map(
            (d) =>
              `${d.level} (${d.field}${d.expectedCompletion ? `, completing ${d.expectedCompletion}` : ""})`
          )
          .join(", ")}`
      : "",
    meta.notes ? `Notes: ${meta.notes}` : "",
    skills.length ? `Skills: ${skills.join(", ")}` : "",
    rawText
      .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "")
      .replace(/\+?\d[\d\s-]{8,}\d/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 800),
  ]
    .filter(Boolean)
    .join(" | ");

  return CandidateProfileSchema.parse({
    id: meta.id,
    label: meta.label,
    dob: meta.dob,
    age: meta.age,
    category: meta.category ?? "General/UR",
    degrees: finalDegrees,
    yearsOfExperience,
    skills,
    domains,
    targetRoles: targetRoles.length > 0 ? targetRoles : ["Software Engineer", "AI Engineer"],
    gate: meta.gate ?? { qualified: false, papers: [] },
    psuPreferences: meta.psuPreferences,
    techPreferences: meta.techPreferences,
    summary: compactSummary.slice(0, 1200),
  });
}

function extractDegreeField(text: string): string {
  const fields = [
    "Data Science",
    "Artificial Intelligence",
    "Computer Science",
    "Information Technology",
    "Electronics and Communication",
    "Electrical Engineering",
    "Mechanical Engineering",
    "Civil Engineering",
  ];
  for (const field of fields) {
    if (text.toLowerCase().includes(field.toLowerCase())) {
      return field;
    }
  }
  if (/\b(cs|cse|it)\b/i.test(text)) return "Computer Science & Engineering";
  return "Engineering / Technology";
}

async function parseResumeWithOptionalLlm(
  rawText: string,
  meta: MetaProfile
): Promise<CandidateProfile> {
  const base = parseResumeHeuristic(rawText, meta);
  const geminiKey = process.env.GEMINI_API_KEY;
  if (!geminiKey) return base;

  try {
    const prompt = `Extract structured candidate details from this resume text as JSON.
Return STRICT JSON:
{"degrees":[{"level":"bachelors|masters|phd|diploma|other","field":"...","graduationYear":2020}],"yearsOfExperience":0,"skills":["..."],"domains":["..."],"targetRoles":["..."],"summary":"concise 3-sentence summary"}

Resume:
${rawText.slice(0, 8000)}`;

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(
        geminiKey
      )}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.1, maxOutputTokens: 800 },
        }),
      }
    );
    if (!res.ok) return base;
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const raw = data.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    if (start === -1 || end <= start) return base;
    const parsed = JSON.parse(raw.slice(start, end + 1)) as Partial<CandidateProfile>;

    return CandidateProfileSchema.parse({
      ...base,
      degrees: parsed.degrees?.length ? parsed.degrees : base.degrees,
      yearsOfExperience: parsed.yearsOfExperience ?? base.yearsOfExperience,
      skills: parsed.skills?.length ? parsed.skills : base.skills,
      domains: parsed.domains?.length ? parsed.domains : base.domains,
      targetRoles: parsed.targetRoles?.length ? parsed.targetRoles : base.targetRoles,
      summary: parsed.summary || base.summary,
    });
  } catch {
    return base;
  }
}

export function detectChangedProfiles(
  metas: MetaProfile[],
  resumesDir: string,
  previousHashes: Record<string, string>
): Array<{ meta: MetaProfile; resumePath: string; hash: string }> {
  const changed: Array<{ meta: MetaProfile; resumePath: string; hash: string }> = [];
  for (const meta of metas) {
    const resumePath = path.join(resumesDir, meta.resumeFile);
    if (!existsSync(resumePath)) {
      throw new Error(`Resume file not found: ${resumePath}`);
    }
    const bytes = readFileSync(resumePath);
    const hash = computeProfileHash(bytes, meta);
    if (previousHashes[meta.id] !== hash) {
      changed.push({ meta, resumePath, hash });
    }
  }
  return changed;
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const force = args.has("--force");
  const localDb = args.has("--local");
  const dryRun = args.has("--dry-run");

  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const resumesDir = path.join(rootDir, "resumes");
  const metaPath = path.join(resumesDir, "profiles.meta.json");
  const statePath = path.join(rootDir, ".resume-sync-state.json");

  if (!existsSync(metaPath)) {
    console.error(
      `Missing ${metaPath}. Copy resumes/profiles.meta.example.json to resumes/profiles.meta.json first.`
    );
    process.exit(1);
  }

  const metas = z
    .array(MetaProfileSchema)
    .parse(JSON.parse(readFileSync(metaPath, "utf8")));

  const previousHashes: Record<string, string> =
    !force && existsSync(statePath)
      ? JSON.parse(readFileSync(statePath, "utf8"))
      : {};

  const changed = detectChangedProfiles(metas, resumesDir, previousHashes);
  if (changed.length === 0) {
    console.log("All resumes are unchanged. Nothing to sync.");
    return;
  }

  mkdirSync(resumesDir, { recursive: true });
  const sqlStatements: string[] = [];

  for (const item of changed) {
    console.log(`Parsing changed resume for "${item.meta.id}" (${item.meta.resumeFile})...`);
    const text = await extractResumeText(item.resumePath);
    const profile = await parseResumeWithOptionalLlm(text, item.meta);

    const parsedOutPath = path.join(resumesDir, `parsed.${item.meta.id}.json`);
    writeFileSync(parsedOutPath, JSON.stringify(profile, null, 2));

    const escapedJson = JSON.stringify(profile).replace(/'/g, "''");
    const escapedLabel = profile.label.replace(/'/g, "''");
    const escapedFile = item.meta.resumeFile.replace(/'/g, "''");
    const now = new Date().toISOString();

    sqlStatements.push(
      `INSERT INTO profiles (id, label, file_name, file_hash, profile_json, updated_at)
       VALUES ('${profile.id}', '${escapedLabel}', '${escapedFile}', '${item.hash}', '${escapedJson}', '${now}')
       ON CONFLICT(id) DO UPDATE SET
         label = excluded.label,
         file_name = excluded.file_name,
         file_hash = excluded.file_hash,
         profile_json = excluded.profile_json,
         updated_at = excluded.updated_at;`
    );
    previousHashes[item.meta.id] = item.hash;
  }

  if (!dryRun) {
    const tmpSql = path.join(rootDir, ".tmp-sync-profiles.sql");
    writeFileSync(tmpSql, sqlStatements.join("\n"));
    try {
      const targetFlag = localDb ? "--local" : "--remote";
      execFileSync(
        "npx",
        ["wrangler", "d1", "execute", "job-hunt-db", targetFlag, "--yes", "--file", tmpSql],
        { cwd: rootDir, stdio: "inherit" }
      );
    } finally {
      if (existsSync(tmpSql)) unlinkSync(tmpSql);
    }
    writeFileSync(statePath, JSON.stringify(previousHashes, null, 2));
    console.log(`Synced ${changed.length} profile(s) to D1 successfully.`);
  } else {
    console.log(`Dry-run complete: generated JSON for ${changed.length} profile(s); skipped D1 & state update.`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
