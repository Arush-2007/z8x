import type { Email, EmailContent } from "./email-sender";

/** Something the owner should know and was not told yet. */
export type News =
  /** Everything about one workflow since its last email. */
  | {
      kind: "workflow";
      workflowId: string;
      workflowName: string;
      /** It was paused, because too many runs in a row had failed. */
      isPaused: boolean;
      /** It did not start, because workflows kept starting each other. */
      hasStoppedLoop: boolean;
      failed: number;
      doneWithErrors: number;
      /** Runs that wait for a person. */
      waiting: number;
      /** The newest of those runs. Null when there is none. */
      latest: {
        runId: string;
        /** The step that went wrong. Null if none was saved. */
        step: { id: string; name: string } | null;
        error: string | null;
      } | null;
    }
  /** Something is wrong with a resource that these workflows watch. */
  | {
      kind: "check";
      workflows: { id: string; name: string }[];
      /**
       * It cannot be read, so none of them starts. If false, it was read, and
       * only a part of it has a problem.
       */
      hasFailed: boolean;
      error: string;
    }
  /** Steps of one workflow ask a person. There is at least one question. */
  | {
      kind: "approval";
      workflowName: string;
      /** `path` leads to the page that shows the question and takes the answer. */
      questions: { title: string; path: string }[];
      /** When the first of them expires. */
      expiresAt: Date;
      timeZone: string;
    }
  /** The runs of this month passed this share of the plan's limit. */
  | { kind: "usage"; percent: number; runs: number; runsPerMonth: number }
  | { kind: "plan-ends" | "plan-ended"; at: Date; timeZone: string }
  /**
   * What the runs of this month worked with, such as `2026-11`, is deleted soon.
   * It was the month before when this was saved.
   */
  | { kind: "month"; month: string; workflows: number; runs: number };

/** The table of emails. The email loop reaches it only through this. */
export interface EmailStore {
  /**
   * Finds what nobody was told yet, and saves the emails that `write` makes of
   * it. Both happen in one transaction, so a crash neither loses nor repeats
   * any. There is at most one email an hour about what went wrong with the same
   * workflow. A question to a person never waits for that.
   */
  saveNews(write: (news: News) => EmailContent): Promise<void>;

  /** Takes emails that are due. Another worker may take them after `claimForMs`. */
  claimEmails(options: {
    atMost: number;
    claimForMs: number;
  }): Promise<(Email & { tries: number })[]>;

  /** Also forgets the text, because its links may open an account. */
  emailSent(id: string): Promise<void>;

  /** Tries again after `retryInMs`, or never if that is null. */
  emailFailed(
    id: string,
    failure: { error: string; retryInMs: number | null },
  ): Promise<void>;

  /** Gives up emails that are too late, and deletes the ones from long ago. */
  removeOld(): Promise<void>;
}
