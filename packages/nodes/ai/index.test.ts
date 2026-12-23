import type { HttpRequest, HttpResponse, Json } from "@z8x/core/contracts";
import { limits } from "@z8x/core/limits";
import {
  BusyError,
  inputItems,
  NoAnswerError,
  type NodeTools,
  PermanentError,
  SignInExpiredError,
  TemporaryError,
} from "@z8x/core/node-format";
import { describe, expect, onTestFinished, test, vi } from "vitest";
import ai from "./index";

type Reply = (request: HttpRequest) => Partial<HttpResponse>;

/** Asks once for each of these settings, with one way to answer them all. */
async function ask(kind: string, reply: Reply, ...settings: object[]) {
  const asked: HttpRequest[] = [];
  const send = async (request: HttpRequest) => {
    asked.push(request);
    return { status: 200, headers: {}, body: null, ...reply(request) };
  };
  const result = await ai.run?.({
    items: inputItems(
      settings.map((each, at) => ({
        input: ai.input.parse(each),
        key: `${at}`,
      })),
    ),
    connection: { id: "1", app: "ai", secrets: { kind, key: "s3cret" } },
    tools: { http: { send } } as unknown as NodeTools,
    resumed: null,
  });
  if (!result || !("items" in result)) throw new Error("It gave no items");
  const { items } = result;
  const [first] = items;
  return {
    asked,
    items,
    data: first && "data" in first ? first.data : null,
    error: first && "error" in first ? first.error : null,
  };
}

const openai = (text: string, more = {}): Json => ({
  status: "completed",
  incomplete_details: null,
  output: [
    { type: "reasoning", summary: [] },
    { type: "message", content: [{ type: "output_text", text }] },
  ],
  ...more,
});
const anthropic = (text: string, more = {}): Json => ({
  stop_reason: "end_turn",
  content: [
    { type: "thinking", thinking: "" },
    { type: "text", text },
  ],
  ...more,
});
const gemini = (text: string, finishReason = "STOP"): Json => ({
  candidates: [
    {
      finishReason,
      content: { parts: [{ text: "Hm", thought: true }, { text }] },
    },
  ],
});

const task = { prompt: "Say hi", role: "You are kind." };

describe("each company is asked in its own way", () => {
  test("OpenAI", async () => {
    const { asked, data } = await ask(
      "openai",
      () => ({ body: openai(" Hi \n") }),
      { ...task, model: "better" },
    );
    expect(asked).toMatchObject([
      {
        method: "POST",
        url: "https://api.openai.com/v1/responses",
        headers: { authorization: "Bearer s3cret" },
        body: {
          model: "gpt-6.2-sol",
          input: "Say hi",
          instructions: expect.stringMatching(/^You are kind\.\n\nYour answer/),
          store: false,
        },
        timeoutMs: limits.secondsPerAiAnswer * 1000,
      },
    ]);
    expect(data).toEqual({ text: "Hi", model: "gpt-6.2-sol" });
  });

  test("Anthropic", async () => {
    const { asked, data } = await ask(
      "anthropic",
      () => ({ body: anthropic("Hi") }),
      { prompt: "Say hi" },
    );
    expect(asked).toMatchObject([
      {
        url: "https://api.anthropic.com/v1/messages",
        headers: { "x-api-key": "s3cret", "anthropic-version": "2026-10-21" },
        body: {
          model: "claude-haiku-5-5",
          system: expect.stringMatching(/^Your answer/),
          messages: [{ role: "user", content: "Say hi" }],
          max_tokens: limits.tokensPerAiAnswer,
        },
      },
    ]);
    expect(data).toEqual({ text: "Hi", model: "claude-haiku-5-5" });
  });

  test("Gemini, without what it thought first", async () => {
    const { asked, data } = await ask(
      "gemini",
      () => ({ body: gemini("Hi") }),
      {
        ...task,
      },
    );
    expect(asked).toMatchObject([
      {
        url: "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent",
        headers: { "x-goog-api-key": "s3cret" },
        body: { contents: [{ role: "user", parts: [{ text: "Say hi" }] }] },
      },
    ]);
    expect(data).toEqual({ text: "Hi", model: "gemini-3.5-flash-lite" });
  });
});

const CUT = "longer than a step can take";
const REFUSED = "refused to answer this";
test.each<[string, Json, string]>([
  [
    "openai",
    openai("Hi", {
      status: "incomplete",
      incomplete_details: { reason: "max_output_tokens" },
    }),
    CUT,
  ],
  [
    "openai",
    openai("", { output: [{ content: [{ type: "refusal", refusal: "No" }] }] }),
    REFUSED,
  ],
  [
    "openai",
    openai("H", {
      status: "incomplete",
      incomplete_details: { reason: "content_filter" },
    }),
    REFUSED,
  ],
  ["anthropic", anthropic("Hi", { stop_reason: "max_tokens" }), CUT],
  [
    "anthropic",
    anthropic("", { stop_reason: "refusal", content: [] }),
    REFUSED,
  ],
  ["gemini", gemini("Hi", "MAX_TOKENS"), CUT],
  ["gemini", gemini("", "SAFETY"), REFUSED],
  ["gemini", { promptFeedback: { blockReason: "SAFETY" } }, REFUSED],
  ["gemini", gemini(" "), "gave an empty answer"],
  ["openai", "<html>", "not in the way this step expects"],
])("%s: %j is no answer", async (kind, body, message) => {
  const { error } = await ask(kind, () => ({ body }), task);
  expect(error).toBeInstanceOf(PermanentError);
  expect(error?.message).toContain(message);
});

describe("a failure", () => {
  const saying =
    (status: number, message: string, more = {}) =>
    () => ({
      status,
      body: { error: { message, ...more } },
    });

  test("says what the company says", async () => {
    const { error } = await ask(
      "anthropic",
      saying(400, "Your credit balance is too low"),
      task,
    );
    expect(error).toBeInstanceOf(PermanentError);
    expect(error?.message).toBe(
      "Anthropic refused this (400): Your credit balance is too low",
    );
  });

  test("that may pass is tried again", async () => {
    const { error } = await ask("anthropic", saying(529, "Overloaded"), task);
    expect(error).toBeInstanceOf(TemporaryError);
  });

  test("at OpenAI that comes with status 200 is tried again", async () => {
    const body = openai("", {
      status: "failed",
      error: { code: "server_error", message: "The model had an error" },
      output: [],
    });
    const { error } = await ask("openai", () => ({ body }), task);
    expect(error).toBeInstanceOf(TemporaryError);
    expect(error?.message).toBe(
      "OpenAI could not finish its answer: The model had an error",
    );
  });

  test("by being too slow is not paid for five times", async () => {
    vi.useFakeTimers();
    onTestFinished(() => void vi.useRealTimers());
    const silentFor = (seconds: number) => () => {
      vi.advanceTimersByTime(seconds * 1000);
      throw new NoAnswerError("api.openai.com did not answer");
    };
    const late = await ask("openai", silentFor(240), task);
    expect(late.error).toBeInstanceOf(PermanentError);
    expect(late.error?.message).toContain("longer than 240 seconds");
    const lost = await ask("openai", silentFor(5), task);
    expect(lost.error).toBeInstanceOf(NoAnswerError);
  });

  test("never shows the key, not even cut in two", async () => {
    for (const before of ["", "x".repeat(1_997)]) {
      const { error } = await ask(
        "openai",
        saying(403, `${before}Consumer 'api_key:s3cret' may not do this`),
        task,
      );
      expect(error?.message).toContain("api_key:•••'");
      expect(error?.message).not.toContain("s3c");
    }
    const { data } = await ask(
      "openai",
      () => ({ body: openai("Your key is s3cret") }),
      task,
    );
    expect(data?.text).toBe("Your key is •••");
  });

  test("tells a wrong key of Google from a wrong question", async () => {
    const wrongKey = saying(400, "API key not valid.", {
      details: [{ "@type": "ErrorInfo", reason: "API_KEY_INVALID" }, {}],
    });
    expect((await ask("gemini", wrongKey, task)).error).toBeInstanceOf(
      SignInExpiredError,
    );
    const suspended = saying(403, "Consumer 'api_key:s3cret' is suspended");
    expect((await ask("gemini", suspended, task)).error).toBeInstanceOf(
      SignInExpiredError,
    );
    const { error } = await ask("gemini", saying(400, "Too long"), task);
    expect(error).toBeInstanceOf(PermanentError);
  });

  test("for an account without credit says where to look", async () => {
    const busy = () => {
      throw new BusyError("api.openai.com asked to slow down", 5000);
    };
    const { error } = await ask("openai", busy, task);
    expect(error).toMatchObject({ retryAfterMs: 5000 });
    expect(error?.message).toContain("your account at OpenAI");
  });

  test("by our own limit does not blame the account", async () => {
    const message = "This AI account has reached its 300 calls a minute";
    const busy = () => {
      throw new BusyError(message, 5000);
    };
    const { error } = await ask("openai", busy, task);
    expect(error).toMatchObject({ message, retryAfterMs: 5000 });
  });

  test("of the saved key itself is clear", async () => {
    for (const kind of ["", "toString", "bearer"]) {
      const { error, asked } = await ask(kind, () => ({}), task);
      expect(error?.message).toContain("Connect it again");
      expect(asked).toEqual([]);
    }
  });
});

test("one failure in a group does not lose the answers that were paid for", async () => {
  const { items } = await ask(
    "anthropic",
    ({ body }) => {
      const { messages } = body as { messages: { content: string }[] };
      const prompt = messages[0]?.content;
      return prompt === "2"
        ? { status: 500 }
        : { body: anthropic(`to ${prompt}`) };
    },
    { prompt: "1" },
    { prompt: "2" },
    { prompt: "3" },
  );
  expect(items).toMatchObject([
    { data: { text: "to 1" } },
    { error: expect.any(TemporaryError) },
    { data: { text: "to 3" } },
  ]);
});

test("does not send a whole library by mistake", () => {
  const prompt = "a".repeat(limits.charactersPerAiQuestion + 1);
  expect(ai.input.safeParse({ prompt }).error?.issues).toMatchObject([
    { message: expect.stringContaining("at most 400000 characters") },
  ]);
});
