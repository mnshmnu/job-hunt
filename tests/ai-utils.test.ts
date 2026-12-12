import { describe, expect, it } from "vitest";
import { extractJsonValue } from "../src/utils/ai";

describe("AI structured JSON extraction", () => {
  it("handles already-parsed objects from response_format mode", () => {
    const out = extractJsonValue<{ score: number }>({ score: 8.5 });
    expect(out?.score).toBe(8.5);
  });

  it("strips markdown code fences and extracts embedded JSON", () => {
    const fenced = "```json\n{\"evaluations\":[{\"jobId\":\"1\",\"eligible\":true,\"score\":88,\"reason\":\"Good fit\"}]}\n```";
    const parsed = extractJsonValue<{ evaluations: Array<{ jobId: string }> }>(fenced);
    expect(parsed?.evaluations[0].jobId).toBe("1");

    const withProse = "Here is the result:\n[{\"jobId\":\"2\",\"score\":72}]";
    const arr = extractJsonValue<Array<{ jobId: string; score: number }>>(withProse);
    expect(arr?.[0].score).toBe(72);
  });

  it("returns null on invalid non-JSON output", () => {
    expect(extractJsonValue("not valid json")).toBeNull();
  });
});
