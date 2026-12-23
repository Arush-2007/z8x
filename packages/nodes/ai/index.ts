import type { Connection, HttpResponse } from "@z8x/core/contracts";
import { limits } from "@z8x/core/limits";
import {
  BusyError,
  defineNode,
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
          description: `Fast and cheap is enough for sorting, short answers and finding details in a text (${modelNames("fast")}). Better writing can cost 20 times as much (${modelNames("better")}). Your account decides which one is used.`,
          field: {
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
            "Describe the task in plain language. Use the { } button to insert data from previous steps.",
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

/** Asks an AI with the customer's own key, once for each item. */
export default defineNode({
  type: "ai",
  version: 1,
  name: "AI",
  description: "Generate text with OpenAI, Anthropic, or Gemini",
  icon: "brain-circuit",
  connection: { app: "ai" },
  input,
  output: z.object({
    text: z.string().meta(shown({ title: "AI output" })),
    model: z.string().meta(shown({ title: "Model that answered" })),
  }),
  sideEffect: "paid",
  async run({ items, connection, tools }) {
    const results = [];
    const atOnce = limits.aiAnswersAtOncePerStep;
    for (let start = 0; start < items.length; start += atOnce) {
      const group = items.slice(start, start + atOnce).map(async (item) => {
        try {
          return item.output(await ask(item.input, connection, tools.http));
        } catch (error) {
          // The others were paid for, so one failure must not lose them.
          if (error instanceof NodeError) return item.fail(error);
          throw error;
        }
      });
      results.push(...(await Promise.all(group)));
    }
    // The customer pays the company. This counts only what we pay.
    return { items: results, costUsd: 0 };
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
  const response = await http
    .send({
      method: "POST",
      ...provider.request(question, key),
      timeoutMs: limits.secondsPerAiAnswer * 1000,
    })
    .catch((error) => {
      if (!(error instanceof BusyError)) throw error;
      // OpenAI and Google also say this to an account without credit.
      throw new BusyError(
        `${error.message}. If this goes on, look at the credit and the limits of your account at ${name}`,
        error.retryAfterMs,
      );
    });
  refuseFailure(response, provider);

  const answer = provider.read(response.body);
  if ("text" in answer && answer.text) {
    return { text: answer.text, model };
  }
  throw new PermanentError(
    problems["problem" in answer ? answer.problem : "empty"](name),
  );
}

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
) {
  if (status >= 200 && status < 300) return;
  if (status >= 500 || status === 408) {
    throw new TemporaryError(`${name} has a problem (${status})${quote(body)}`);
  }
  if (refusesKey?.(body)) {
    throw new SignInExpiredError(`${name} did not accept the key`);
  }
  throw new PermanentError(`${name} refused this (${status})${quote(body)}`);
}

const refusal = z.object({ error: z.object({ message: z.string() }) });

/** All three companies put their words in the same place. */
function quote(body: unknown): string {
  const message = refusal.safeParse(body).data?.error.message.trim();
  return message ? `: ${message.slice(0, 500)}` : "";
}
