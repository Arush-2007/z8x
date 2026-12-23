import type { HttpRequest } from "@z8x/core/contracts";
import { limits } from "@z8x/core/limits";
import { z } from "@z8x/core/node-format";

/** What a step asks for. Which model that is, each company's entry says. */
export type Size = "fast" | "better";

export interface Question {
  /** The company's id of the model. */
  model: string;
  /** How much to think first. More costs more and takes longer. */
  effort: "low" | "medium";
  /** How the AI should behave. */
  role: string;
  prompt: string;
}

/** What came back. An answer that was cut off or refused is not one. */
export type Answer =
  | { text: string }
  | { problem: "cut off" | "refused" | "unreadable" }
  /** Something broke at the company, so asking again may work. */
  | { problem: "failed" };

export interface Provider {
  name: string;
  /**
   * When a company retires a model, put the next one here. Published workflows
   * then use it too, because they save only the size.
   */
  models: Record<Size, { id: string; name: string }>;
  request(
    question: Question,
    key: string,
  ): Pick<HttpRequest, "url" | "headers" | "body">;
  read(body: unknown): Answer;
  /** Whether a refusal is about the key, for a company that does not say 401. */
  refusesKey?(status: number, body: unknown): boolean;
}

const most = limits.tokensPerAiAnswer;

/** The names are those of the keys in `core/connections/logins.ts`. */
export const providers: Record<string, Provider> = {
  // https://developers.openai.com/api/docs/guides/text
  openai: {
    name: "OpenAI",
    models: {
      fast: { id: "gpt-6-luna", name: "GPT-6 Luna" },
      better: { id: "gpt-6.2-sol", name: "GPT-6.2 Sol" },
    },
    request: ({ model, effort, role, prompt }, key) => ({
      url: "https://api.openai.com/v1/responses",
      headers: { authorization: `Bearer ${key}` },
      body: {
        model,
        instructions: role,
        input: prompt,
        reasoning: { effort },
        max_output_tokens: most,
        // Otherwise OpenAI keeps what the customer's workflow asked.
        store: false,
      },
    }),
    read(body) {
      const { data } = openAiAnswer.safeParse(body);
      if (!data) return { problem: "unreadable" };
      const parts = data.output.flatMap(({ content }) => content ?? []);
      const isRefused =
        parts.some(({ type }) => type === "refusal") ||
        data.incomplete_details?.reason === "content_filter";
      if (isRefused) return { problem: "refused" };
      if (data.status === "failed") return { problem: "failed" };
      if (data.status === "incomplete") return { problem: "cut off" };
      if (data.status !== "completed") return { problem: "unreadable" };
      return {
        text: textOf(parts.filter(({ type }) => type === "output_text")),
      };
    },
  },
  // https://platform.claude.com/docs/en/api/messages
  anthropic: {
    name: "Anthropic",
    models: {
      fast: { id: "claude-haiku-5-5", name: "Claude Haiku 5.5" },
      better: { id: "claude-sonnet-5-6", name: "Claude Sonnet 5.6" },
    },
    request: ({ model, effort, role, prompt }, key) => ({
      url: "https://api.anthropic.com/v1/messages",
      headers: { "x-api-key": key, "anthropic-version": "2026-10-21" },
      body: {
        model,
        system: role,
        messages: [{ role: "user", content: prompt }],
        output_config: { effort },
        max_tokens: most,
      },
    }),
    read(body) {
      const { data } = anthropicAnswer.safeParse(body);
      if (!data) return { problem: "unreadable" };
      if (data.stop_reason === "refusal") return { problem: "refused" };
      if (data.stop_reason !== "end_turn") return { problem: "cut off" };
      return {
        text: textOf(data.content.filter(({ type }) => type === "text")),
      };
    },
  },
  // https://ai.google.dev/api/generate-content
  gemini: {
    name: "Google Gemini",
    models: {
      fast: { id: "gemini-3.5-flash-lite", name: "Gemini 3.5 Flash-Lite" },
      better: { id: "gemini-3.8-flash", name: "Gemini 3.8 Flash" },
    },
    request: ({ model, effort, role, prompt }, key) => ({
      url: `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      headers: { "x-goog-api-key": key },
      body: {
        systemInstruction: { parts: [{ text: role }] },
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: {
          maxOutputTokens: most,
          thinkingConfig: { thinkingLevel: effort },
        },
        store: false,
      },
    }),
    read(body) {
      const { data } = geminiAnswer.safeParse(body);
      if (!data) return { problem: "unreadable" };
      const [first] = data.candidates;
      // Without a candidate, Google has refused the question itself.
      if (!first) return { problem: "refused" };
      if (first.finishReason === "MAX_TOKENS") return { problem: "cut off" };
      if (first.finishReason !== "STOP") return { problem: "refused" };
      const parts = first.content?.parts ?? [];
      return { text: textOf(parts.filter(({ thought }) => !thought)) };
    },
    /**
     * Google answers 403 to a key or project that it has suspended, and 400 to a
     * wrong key, as it does to a wrong question.
     */
    refusesKey: (status, body) =>
      status === 403 ||
      (googleRefusal
        .safeParse(body)
        .data?.error.details.some(
          ({ reason }) => reason === "API_KEY_INVALID",
        ) ??
        false),
  },
};

const textOf = (parts: { text?: string }[]) =>
  parts
    .map(({ text = "" }) => text)
    .join("")
    .trim();

const part = z.object({
  type: z.string().optional(),
  text: z.string().optional(),
  /** What Gemini thought before it answered. */
  thought: z.boolean().optional(),
});

const openAiAnswer = z.object({
  status: z.string(),
  incomplete_details: z.object({ reason: z.string().optional() }).nullish(),
  output: z.array(z.object({ content: z.array(part).nullish() })),
});

const anthropicAnswer = z.object({
  stop_reason: z.string(),
  content: z.array(part),
});

const geminiAnswer = z.object({
  candidates: z
    .array(
      z.object({
        finishReason: z.string().optional(),
        content: z.object({ parts: z.array(part).optional() }).optional(),
      }),
    )
    .default([]),
});

const googleRefusal = z.object({
  error: z.object({
    details: z.array(z.object({ reason: z.string().optional() })),
  }),
});
