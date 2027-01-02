import type { HttpRequest, HttpResponse, Json } from "@z8x/core/contracts";
import { AnswerTooLargeError } from "@z8x/core/node-format";
import { refusal } from "../google-sheets/fake-google";

export const FORM = "1FoRmFoRmFoRmFoRmFoRmFoRmFoRmFoRm";
export const FORM_RESOURCE = `google-forms:${FORM}`;

/** One part of a form. Without an `id` or `rows` it is no question. */
export interface Part {
  title?: string;
  id?: string;
  /** People can tick several answers. */
  isCheckbox?: boolean;
  /** The rows of a grid: each is a question, with the id first. */
  rows?: [id: string, title: string][];
}

interface PlayedForm {
  title: string;
  parts: Part[];
  answers: Record<string, Json>[];
}

interface Call {
  what: "form" | "answers";
  request: HttpRequest;
}

const ok = (body: Json): HttpResponse => ({ status: 200, headers: {}, body });

/**
 * Stands in for the Google Forms API, as Google's documentation describes the two
 * requests that our trigger makes. Nobody has checked it against a real account.
 */
export class FakeForms {
  readonly calls: Call[] = [];
  readonly forms = new Map<string, PlayedForm>();
  /** Answers instead of Google. */
  intercept: (call: Call) => HttpResponse | undefined = () => undefined;
  /** Google sends no more than this at once, whatever is asked for. */
  mostPerPage = 5_000;
  mostBytes = 5 * 1024 * 1024;

  constructor(...parts: Part[]) {
    this.put(FORM, "Test drive", ...parts);
  }

  put(id: string, title: string, ...parts: Part[]) {
    this.forms.set(id, { title, parts, answers: [] });
  }

  get form(): PlayedForm {
    return this.found(FORM);
  }

  /**
   * Somebody fills in the form.
   *
   * @param answers by the id of the question: what they wrote, or several ticks
   */
  answer(
    responseId: string,
    answers: Record<string, string | string[]> = {},
    { at = new Date(), email }: { at?: Date; email?: string } = {},
  ) {
    this.form.answers.push({
      responseId,
      createTime: at.toISOString(),
      lastSubmittedTime: at.toISOString(),
      ...(email && { respondentEmail: email }),
      answers: Object.fromEntries(
        Object.entries(answers).map(([questionId, given]) => [
          questionId,
          {
            questionId,
            textAnswers: {
              answers: [given].flat().map((value) => ({ value })),
            },
          },
        ]),
      ),
    });
  }

  /** What was asked for since the last time. */
  taken(): string[] {
    return this.calls.splice(0).map(({ what }) => what);
  }

  readonly send = async (request: HttpRequest): Promise<HttpResponse> => {
    const [, id = "", path] =
      /^https:\/\/forms\.googleapis\.com\/v1\/forms\/([\w-]+)(\/responses)?$/.exec(
        request.url,
      ) ?? [];
    const call: Call = { what: path ? "answers" : "form", request };
    this.calls.push(call);
    const other = this.intercept(call);
    if (other) return other;
    if (request.method !== "GET") throw new Error("It must only read");
    if (!this.forms.has(id)) {
      return refusal(404, "Requested entity was not found.");
    }
    const { title, parts, answers } = this.found(id);
    if (!path) return ok({ info: { title }, items: parts.map(asGoogle) });

    const { filter = "", pageSize = "", pageToken = "0" } = request.query ?? {};
    const [, since] =
      /^timestamp >= (\d{4}-\d\d-\d\dT[\d:.]+Z)$/.exec(filter) ?? [];
    if (!since) return refusal(400, "Invalid filter");
    const wanted = answers.filter(
      ({ lastSubmittedTime }) => `${lastSubmittedTime}` >= since,
    );
    const start = Number(pageToken);
    const end = start + Math.min(Number(pageSize), this.mostPerPage);
    const body = {
      // Google leaves the list out when it is empty.
      ...(wanted.length > 0 && { responses: wanted.slice(start, end) }),
      ...(end < wanted.length && { nextPageToken: String(end) }),
    };
    if (JSON.stringify(body).length > this.mostBytes) {
      throw new AnswerTooLargeError(
        "forms.googleapis.com answered with more than 5 MB",
      );
    }
    return ok(body);
  };

  private found(id: string): PlayedForm {
    const form = this.forms.get(id);
    if (!form) throw new Error(`The test has no form ${id}`);
    return form;
  }
}

function asGoogle({ title, id, rows, isCheckbox = false }: Part): Json {
  const type = isCheckbox ? "CHECKBOX" : "RADIO";
  const part = { itemId: "0", ...(title !== undefined && { title }) };
  if (rows) {
    return {
      ...part,
      questionGroupItem: {
        questions: rows.map(([questionId, title]) => ({
          questionId,
          rowQuestion: { title },
        })),
        grid: { columns: { type, options: [] } },
      },
    };
  }
  if (!id) return { ...part, textItem: {} };
  return {
    ...part,
    questionItem: {
      question: {
        questionId: id,
        ...(isCheckbox ? { choiceQuestion: { type } } : { textQuestion: {} }),
      },
    },
  };
}
