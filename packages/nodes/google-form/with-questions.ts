import {
  defineNode,
  PermanentError,
  type SeenForm,
  shown,
  z,
} from "@z8x/core/node-format";
import { GoogleForm, type Response } from "./form";
import { answersTo, questionsIn } from "./questions";

/** Google's ids are 44 characters today. */
const ID = /^[\w-]{20,}$/;
const MINUTE = 60_000;
/**
 * Each look goes back a little before the last one. Google may show an answer
 * some time after it was sent, and its clock is not ours.
 */
const LOOK_BACK_MS = 10 * MINUTE;

/** What is kept between two looks. No answer itself. */
type Snapshot = {
  /** When the newest answer was sent that was there, or else the first look. */
  until: string;
  /** The answers from a little before that on, which were there already. */
  seen: string[];
};

const question = z.object({
  id: z.string(),
  title: z.string(),
  isGone: z.literal(true).optional(),
});

/** Starts a workflow for the answers to a Google Form, without a script in it. */
export default defineNode({
  type: "google-form",
  version: 2,
  name: "Google Forms Trigger",
  description: "Runs the flow when somebody answers a Google Form",
  icon: "googleform.svg",
  /** It reaches only forms that a person has chosen. */
  connection: {
    app: "google",
    scopes: ["https://www.googleapis.com/auth/drive.file"],
  },
  input: z
    .object({
      formId: z
        .string("Choose a form")
        .trim()
        .regex(ID, "Choose a form")
        .meta(
          shown({
            title: "Form",
            field: { kind: "google-form", seenSetting: "seen" },
          }),
        ),
      /** Only for the panel. A look always reads the questions as they are now. */
      seen: z
        .object({
          form: z.string(),
          questions: z.array(question).nullable(),
          connectionId: z.string(),
        } satisfies Record<keyof SeenForm, z.ZodType>)
        .optional(),
    })
    .describe(
      "Looks for new answers every few minutes, and starts with every answer that was sent since. Answers that are there now do not start the workflow, and neither does one that somebody changes later.",
    ),
  output: z.object({
    formId: z.string().meta(shown({ title: "Form ID" })),
    formTitle: z.string().meta(shown({ title: "Form title" })),
    responseId: z.string().meta(shown({ title: "Response ID" })),
    timestamp: z.string().meta(shown({ title: "Submitted at" })),
    /** Empty unless the form collects email addresses. */
    respondentEmail: z
      .string()
      .meta(shown({ title: "Respondent email (if collected)" })),
    /** By the id of the question, which stays when somebody renames it. */
    answers: z.record(z.string(), z.json()).meta(
      shown({
        title: "All answers",
        namesFrom: "seen.questions",
        titlesIn: "questions",
      }),
    ),
    /** As they were when the answer was read, in the order of the form. */
    questions: z
      .array(z.object({ id: z.string(), title: z.string() }))
      .meta(shown({ title: "Questions" })),
  }),
  dashboard: {
    about: "Form",
    lines: [
      {
        label: "Received",
        text: "Answer from {respondentEmail}",
        when: { items: 1 },
      },
      { label: "Received", text: "Answer received", when: { items: 1 } },
      { label: "Received", text: "{items|answer|answers} received" },
    ],
    content: {
      kind: "fields",
      field: "answers",
      one: "answers",
      many: "answers",
      title: "Form response",
    },
    shownOnce: { kept: "formTitle", title: "Form" },
    output: { respondentEmail: "value", formTitle: "value" },
    numbers: [
      { count: "items", one: "answer received", many: "answers received" },
    ],
  },
  async readTable({ file, connection, tools }) {
    // It comes from a browser, and stands in the address that is asked.
    if (!ID.test(file)) {
      throw new PermanentError("Choose the form again.");
    }
    const form = new GoogleForm(file, tools.http, connection);
    const { title, items } = await form.about();
    return {
      name: title,
      questions: questionsIn(items).map(({ id, title }) => ({ id, title })),
    };
  },
  items: "many",
  start: {
    kind: "check",
    resource: ({ formId }) => `google-forms:${formId}`,
    async check({ watchers, snapshot, connection, tools }) {
      const [first] = watchers;
      if (!first) return { snapshot, found: [] };
      const { formId } = first.input;
      const form = new GoogleForm(formId, tools.http, connection);

      const last = snapshot as Snapshot | null;
      const until = last ? Date.parse(last.until) : Date.now();
      const since = new Date(until - LOOK_BACK_MS);
      const recent = (await form.answersSince(since))
        // Google also gives one that was sent before and changed since.
        .filter((answer) => sentAt(answer) >= since.getTime())
        .sort((a, b) => sentAt(a) - sentAt(b));
      const seen = new Set(last?.seen);
      const fresh = recent.filter(({ responseId }) => !seen.has(responseId));
      // The same snapshot is not saved again.
      if (last && fresh.length === 0) return { snapshot, found: [] };

      const newest = Math.max(until, ...fresh.slice(-1).map(sentAt));
      const next: Snapshot = {
        until: new Date(newest).toISOString(),
        seen: recent
          .filter((answer) => sentAt(answer) >= newest - LOOK_BACK_MS)
          .map(({ responseId }) => responseId),
      };
      if (!last) return { snapshot: next, found: [] };

      const { title, items } = await form.about();
      const questions = questionsIn(items);
      const outputs = fresh.map((response) => ({
        formId,
        formTitle: title,
        responseId: response.responseId,
        timestamp: new Date(sentAt(response)).toISOString(),
        respondentEmail: response.respondentEmail ?? "",
        ...answersTo(questions, response.answers ?? {}),
      }));
      return {
        snapshot: next,
        found: watchers.flatMap(({ id }) =>
          outputs.map((output) => ({
            watcherId: id,
            key: output.responseId,
            items: [output],
            // No step of a workflow can answer a form.
            changes: [],
          })),
        ),
      };
    },
  },
});

const sentAt = ({ createTime }: Response) => Date.parse(createTime);
