import type { Connection, HttpResponse } from "@z8x/core/contracts";
import { limits } from "@z8x/core/limits";
import {
  BusyError,
  defineNode,
  NoAnswerError,
  NodeError,
  type NodeTools,
  PermanentError,
  SignInExpiredError,
  shown,
  TemporaryError,
  z,
} from "@z8x/core/node-format";
import {
  type Provider,
  providers,
  type Question,
  type Size,
} from "./providers";

const longest = limits.charactersPerAiQuestion;

const modelNames = (size: Size) =>
  Object.values(providers)
    .map(({ models }) => models[size].name)
    .join(", ");

/** The answer goes into the next step, so nobody wants to read a greeting. */
const ALWAYS =
  "Your answer is used by the next step of an automated workflow, and nobody can reply to you. Give only what the task asks for, without an introduction, remarks or offers of more help.";

const input = z
  .object({
    model: z
      .enum(["fast", "better"], "Choose a model from the list")
      .default("fast")
      .meta(
        shown({
          title: "Model",
          description: "Your account decides which model is used.",
          field: {
            helps: {
              fast: `For sorting, short answers and finding details in a text (${modelNames("fast")}).`,
              better: `Better writing can cost 20 times as much (${modelNames("better")}).`,
            },
            kind: "choice",
            names: { fast: "Fast and cheap", better: "Better writing" },
          },
        }),
      ),
    role: z
      .string("Write how the AI should behave")
      .max(longest, `The role can have at most ${longest} characters`)
      .default("")
      .meta(
        shown({
          title: "AI role (optional)",
          description: "Sets the AI's behavior and tone",
          field: {
            kind: "long-text",
            placeholder:
              "You are a precise classifier. Answer with a single word.",
          },
        }),
      ),
    prompt: z
      .string("Write what the AI should do")
      .max(longest, `The operation can have at most ${longest} characters`)
      .refine((text) => text.trim() !== "", "Write what the AI should do")
      .meta(
        shown({
          title: "Operation — what should the AI do?",
          description:
            "Describe the task in plain language. Use the button “+ Field” to insert data from previous steps.",
          field: {
            kind: "long-text",
            placeholder:
              "If @<GOOGLE_FORM_1.responses.Message>@ is a complaint, reply with exactly: Yes. Otherwise reply: No",
          },
        }),
      ),
  })
  .describe(
    "Describe what the AI should do with data from previous steps. It answers once for each item, and the company of your account bills you for each answer. The result is available downstream as text.",
  );
type Input = z.infer<typeof input>;

/**
 * Asks an AI with the customer's own key, once for each item.
 *
 * A `write`, although it changes nothing: only the items of a `write` are saved
 * a few at a time. A `paid` node gets the whole list in one call, so whoever
 * stops in the middle of it pays for every answer again. It could tell its cost,
 * but the customer pays the company, and we count only what we pay.
 */
export default defineNode({
  type: "ai",
  version: 1,
  name: "AI",
  description: "Generate text with OpenAI, Anthropic, or Gemini",
  icon: "brain-circuit",
  iconColour: "purple",
  connection: { app: "ai" },
  usesAi: true,
  input,
  output: z.object({
    text: z.string().meta(shown({ title: "AI output" })),
    model: z.string().meta(shown({ title: "Model that answered" })),
  }),
  dashboard: {
    about: "AI",
    lines: [
      { label: "Written", text: "Answer written by the {model} model" },
      { label: "Written", text: "Answer written" },
    ],
    content: {
      kind: "text",
      field: "text",
      one: "answer",
      many: "answers",
      title: "AI answer",
    },
    settings: { model: "value" },
    numbers: [
      {
        count: "done",
        one: "answer written",
        many: "answers written",
        isMain: true,
      },
    ],
  },
  sideEffect: "write",
  ifUnsure: "resend",
  atOnce: limits.aiAnswersAtOncePerStep,
  async run({ items, connection, tools }) {
    const answers = items.map(async (item) => {
      try {
        return item.output(await ask(item.input, connection, tools.http));
      } catch (error) {
        // The others were paid for, so one failure must not lose them.
        if (error instanceof NodeError) return item.fail(error);
        throw error;
      }
    });
    return { items: await Promise.all(answers) };
  },
});

async function ask(
  { model: size, role, prompt }: Input,
  { secrets: { kind = "", key = "" } }: Connection,
  http: NodeTools["http"],
) {
  const provider = Object.hasOwn(providers, kind) ? providers[kind] : undefined;
  if (!provider) {
    throw new PermanentError("This connection is damaged. Connect it again.");
  }
  const { name, models } = provider;
  const model = models[size].id;
  const question: Question = {
    model,
    effort: size === "fast" ? "low" : "medium",
    role: role.trim() ? `${role.trim()}\n\n${ALWAYS}` : ALWAYS,
    prompt,
  };
  const request = provider.request(question, key);
  const timeoutMs = limits.secondsPerAiAnswer * 1000;
  const startedAt = performance.now();
  const response = await http
    .send({ method: "POST", ...request, timeoutMs })
    .catch((error) => {
      const { host } = new URL(request.url);
      // Our own limit of calls a minute does not name the host.
      if (error instanceof BusyError && error.message.includes(host)) {
        // OpenAI and Google also say this to an account without credit.
        throw new BusyError(
          `${error.message}. If this goes on, look at the credit and the limits of your account at ${name}`,
          error.retryAfterMs,
        );
      }
      const isLate = performance.now() - startedAt >= timeoutMs - 1000;
      if (error instanceof NoAnswerError && isLate) {
        // It would be too slow again, and the customer may pay each time.
        throw new PermanentError(
          `${name} took longer than ${limits.secondsPerAiAnswer} seconds. Ask for a shorter answer, or give it less to read`,
        );
      }
      throw error;
    });
  const said = withoutKey(quote(response.body), key);
  refuseFailure(response, provider, said);

  const answer = provider.read(response.body);
  if ("text" in answer && answer.text) {
    return { text: withoutKey(answer.text, key), model };
  }
  const problem = "problem" in answer ? answer.problem : "empty";
  if (problem === "failed") {
    throw new TemporaryError(`${name} could not finish its answer${said}`);
  }
  throw new PermanentError(problems[problem](name));
}

/** Shorter than any real key, and perhaps part of a word. */
const TOO_SHORT_FOR_A_KEY = 6;

/**
 * Google repeats a key that it has suspended. What a step gives and says is saved
 * and shown to people, so the key is taken out of it.
 */
const withoutKey = (text: string, key: string) =>
  key.length < TOO_SHORT_FOR_A_KEY ? text : text.replaceAll(key, "•••");

const problems = {
  "cut off": (name: string) =>
    `The answer of ${name} was longer than a step can take. Ask for a shorter one`,
  refused: (name: string) => `${name} refused to answer this`,
  unreadable: (name: string) =>
    `${name} answered, but not in the way this step expects`,
  empty: (name: string) => `${name} gave an empty answer`,
};

/** The client has already turned 401, 429 and silence into errors. */
function refuseFailure(
  { status, body }: HttpResponse,
  { name, refusesKey }: Provider,
  said: string,
) {
  if (status >= 200 && status < 300) return;
  if (status >= 500 || status === 408) {
    throw new TemporaryError(`${name} has a problem (${status})${said}`);
  }
  if (refusesKey?.(status, body)) {
    throw new SignInExpiredError(`${name} did not accept the key`);
  }
  throw new PermanentError(`${name} refused this (${status})${said}`);
}

const refusal = z.object({ error: z.object({ message: z.string() }) });

/** All three companies put their words in the same place. */
function quote(body: unknown): string {
  const message = refusal.safeParse(body).data?.error.message.trim();
  return message ? `: ${message}` : "";
}
