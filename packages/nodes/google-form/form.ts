import type { HttpResponse, Json } from "@z8x/core/contracts";
import {
  AnswerTooLargeError,
  BusyError,
  type Connection,
  NoAnswerError,
  type NodeTools,
  PermanentError,
  TemporaryError,
} from "@z8x/core/node-format";
import type { GoogleItem } from "./questions";

const FORMS = "https://forms.googleapis.com/v1/forms";
const BUSY_MS = 30_000;
/** How many answers to ask for at once. Fewer if they are too long together. */
const PAGE_SIZES = [500, 50, 5, 1];
const ANSWER_FIELDS =
  "nextPageToken,responses(responseId,createTime,respondentEmail,answers)";

/** One filled-in form, as Google gives it. */
export interface Response {
  responseId: string;
  /** When it was sent the first time. It stays when the person changes it. */
  createTime: string;
  /** Only if the form collects it. */
  respondentEmail?: string;
  /** By the id of the question. One without an answer is left out. */
  answers?: Record<string, GoogleAnswer>;
}

export interface GoogleAnswer {
  textAnswers?: { answers?: { value?: string }[] };
  fileUploadAnswers?: { answers?: { fileId?: string }[] };
}

/**
 * One form at Google, reached with one account. It only reads, and works with
 * `drive.file`: only for a form that the person has chosen.
 */
export class GoogleForm {
  constructor(
    private readonly id: string,
    private readonly http: NodeTools["http"],
    private readonly connection: Connection,
  ) {}

  async about(): Promise<{ title: string; items: GoogleItem[] }> {
    const { info = {}, items = [] } = (await this.read("", {
      fields: "info(title,documentTitle),items",
    })) as {
      info?: { title?: string; documentTitle?: string };
      items?: GoogleItem[];
    };
    return { title: info.title || info.documentTitle || "", items };
  }

  /** Every answer that was sent or changed since then, in no order. */
  async answersSince(since: Date): Promise<Response[]> {
    for (const size of PAGE_SIZES) {
      try {
        return await this.answersInPages(since, size);
      } catch (error) {
        if (!(error instanceof AnswerTooLargeError)) throw error;
      }
    }
    throw new PermanentError(
      "An answer to this form is too long to be read. Delete it in the form",
    );
  }

  private async answersInPages(since: Date, size: number) {
    const found: Response[] = [];
    let pageToken: string | undefined;
    do {
      const page = (await this.read("/responses", {
        filter: `timestamp >= ${since.toISOString()}`,
        pageSize: String(size),
        fields: ANSWER_FIELDS,
        ...(pageToken && { pageToken }),
      })) as { responses?: Response[]; nextPageToken?: string };
      found.push(...(page.responses ?? []));
      pageToken = page.nextPageToken;
    } while (pageToken);
    return found;
  }

  private async read(
    path: string,
    query: Record<string, string>,
  ): Promise<Json> {
    const answer = await this.http
      .send({
        method: "GET",
        url: `${FORMS}/${this.id}${path}`,
        query: { ...query, prettyPrint: "false" },
        headers: {
          Authorization: `Bearer ${this.connection.secrets.access_token}`,
        },
        onlyReads: true,
      })
      .catch((error) => {
        // A lost read changed nothing, so it can be tried again.
        if (error instanceof NoAnswerError) {
          throw new TemporaryError(error.message);
        }
        throw error;
      });
    if (answer.status >= 200 && answer.status < 300) return answer.body || {};
    throw errorFor(answer);
  }
}

/** Google repeats what went wrong in several places, depending on the API. */
const TOO_MANY =
  /rateLimitExceeded|quotaExceeded|RATE_LIMIT_EXCEEDED|RESOURCE_EXHAUSTED/i;
const SWITCHED_OFF = /SERVICE_DISABLED|accessNotConfigured/;

function errorFor({ status, body }: HttpResponse): Error {
  const { error } = (body ?? {}) as { error?: { message?: string } };
  const details = JSON.stringify(error ?? "");
  const said = error?.message ? `: ${error.message.slice(0, 300)}` : "";

  if (status === 403 && TOO_MANY.test(details)) {
    return new BusyError("Google asked to slow down", BUSY_MS);
  }
  if (status === 403 && SWITCHED_OFF.test(details)) {
    return new PermanentError(
      "The Google Forms API is not switched on for this platform",
    );
  }
  if (status === 403 || status === 404) {
    return new PermanentError(
      "This account cannot open the form. It may be deleted, or not chosen with this account yet. Choose it again",
    );
  }
  if (status >= 500 || status === 408) {
    return new TemporaryError(
      `Google answered with the error ${status}${said}`,
    );
  }
  return new PermanentError(`Google refused this${said}`);
}
