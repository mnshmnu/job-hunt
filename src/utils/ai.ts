import type { Env } from "../types";

export interface StructuredChatRequest {
  env: Env;
  systemPrompt: string;
  userPayload: string;
  jsonSchema: Record<string, unknown>;
  model?: string;
  fallbackModel?: string;
  maxTokens?: number;
}

export async function runStructuredJsonChat<T>(
  req: StructuredChatRequest
): Promise<T | null> {
  const {
    env,
    systemPrompt,
    userPayload,
    jsonSchema,
    model = "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    fallbackModel = "@cf/meta/llama-3.1-8b-instruct-fast",
    maxTokens = 700,
  } = req;

  if (env.LLM_PROVIDER === "gemini" && env.GEMINI_API_KEY) {
    const geminiParsed = await tryGeminiJson<T>(
      env.GEMINI_API_KEY,
      systemPrompt,
      userPayload,
      maxTokens
    );
    if (geminiParsed !== null) return geminiParsed;
  }

  const messages: RoleScopedChatInput[] = [
    { role: "system", content: systemPrompt },
    { role: "user", content: userPayload },
  ];

  // Try primary model with JSON schema mode first, then fallback without schema or smaller model.
  const attempts: Array<{ modelId: string; useSchema: boolean }> = [
    { modelId: model, useSchema: true },
    { modelId: model, useSchema: false },
    ...(fallbackModel && fallbackModel !== model
      ? [{ modelId: fallbackModel, useSchema: false }]
      : []),
  ];

  for (const attempt of attempts) {
    try {
      const input: AiTextGenerationInput = {
        messages,
        temperature: 0.1,
        max_tokens: maxTokens,
        ...(attempt.useSchema
          ? {
              response_format: {
                type: "json_schema",
                json_schema: jsonSchema,
              },
            }
          : {}),
      };

      const out = (await env.AI.run(
        attempt.modelId as keyof AiModels,
        input
      )) as { response?: unknown };

      const parsed = extractJsonValue<T>(out?.response);
      if (parsed !== null) return parsed;
    } catch {
      // Continue to next fallback attempt.
    }
  }

  return null;
}

async function tryGeminiJson<T>(
  apiKey: string,
  systemPrompt: string,
  userPayload: string,
  maxTokens: number
): Promise<T | null> {
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(
        apiKey
      )}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: "user", parts: [{ text: userPayload }] }],
          generationConfig: {
            temperature: 0.1,
            maxOutputTokens: maxTokens,
            responseMimeType: "application/json",
          },
        }),
      }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const raw = data.candidates?.[0]?.content?.parts?.[0]?.text;
    return extractJsonValue<T>(raw);
  } catch {
    return null;
  }
}

export function extractJsonValue<T>(raw: unknown): T | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "object") return raw as T;
  if (typeof raw !== "string") return null;

  const trimmed = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");

  try {
    return JSON.parse(trimmed) as T;
  } catch {
    // Attempt substring extraction for object or array when model adds prose.
    const objStart = trimmed.indexOf("{");
    const arrStart = trimmed.indexOf("[");
    const start =
      objStart === -1
        ? arrStart
        : arrStart === -1
        ? objStart
        : Math.min(objStart, arrStart);
    if (start === -1) return null;

    const endChar = trimmed[start] === "[" ? "]" : "}";
    const end = trimmed.lastIndexOf(endChar);
    if (end <= start) return null;

    try {
      return JSON.parse(trimmed.slice(start, end + 1)) as T;
    } catch {
      return null;
    }
  }
}
