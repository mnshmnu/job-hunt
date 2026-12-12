import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  computeProfileHash,
  detectChangedProfiles,
  parseResumeHeuristic,
  type MetaProfile,
} from "../scripts/sync-resumes";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("Resume sync & hash tracking", () => {
  it("skips unchanged resumes and detects file content changes", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "resumes-test-"));
    tempDirs.push(dir);

    const resumeFile = "husband.md";
    const resumePath = path.join(dir, resumeFile);
    writeFileSync(
      resumePath,
      "B.Tech in Computer Science\n6 years of experience in Python, TypeScript, LLM, RAG."
    );

    const meta: MetaProfile = {
      id: "husband",
      label: "Maneesh",
      resumeFile,
      dob: "1996-05-15",
    };

    const initialChanged = detectChangedProfiles([meta], dir, {});
    expect(initialChanged).toHaveLength(1);

    const savedHashes = { husband: initialChanged[0].hash };
    const secondCheck = detectChangedProfiles([meta], dir, savedHashes);
    expect(secondCheck).toHaveLength(0);

    writeFileSync(
      resumePath,
      "B.Tech in Computer Science\n7 years of experience in Python, TypeScript, LLM, RAG, Kubernetes."
    );
    const afterEdit = detectChangedProfiles([meta], dir, savedHashes);
    expect(afterEdit).toHaveLength(1);
    expect(afterEdit[0].hash).not.toBe(
      computeProfileHash(Buffer.from("old"), meta)
    );
  });

  it("extracts degrees, experience, and skills heuristically", () => {
    const profile = parseResumeHeuristic(
      "M.Tech in Computer Science. 5 years of experience with Python, TypeScript, PyTorch, and LLM.",
      {
        id: "wife",
        label: "Wife",
        resumeFile: "wife.pdf",
        dob: "1997-08-20",
      }
    );
    expect(profile.degrees[0].level).toBe("masters");
    expect(profile.yearsOfExperience).toBe(5);
    expect(profile.skills).toContain("Python");
    expect(profile.skills).toContain("LLM");
  });
});
