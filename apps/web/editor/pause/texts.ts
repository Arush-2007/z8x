import { limits } from "@z8x/core/limits";
import type { Pause } from "../session";

const FAILURES = limits.failuresInARowBeforePause;

/** Everything the editor says about pausing. */
export const PAUSE_TEXTS = {
  /** What Pause does, before the person confirms it. */
  effects: [
    "Runs that wait in the queue are held. They start at once when you resume.",
    "A run that has already begun goes on to its end.",
    "Form answers and sheet rows that arrive while you have paused it are not kept.",
  ],
  changesNotPublished:
    "This workflow has changes that are not published. If you resume it now, it goes on with the version that was published before.",
  notPublished: "Only a published workflow can be paused.",
};

/** Why nothing starts this workflow, or null if it goes on. */
export function pauseNotice({
  pausedAt,
  pauseReason,
  planEnd,
}: Pause): { title: string; text: string } | null {
  if (pausedAt && pauseReason === "failures") {
    return {
      title: `Paused after ${FAILURES} failures in a row`,
      text: "Form answers and sheet rows that arrive in the meantime are not kept. When you resume it, one more failure pauses it again, until a run succeeds.",
    };
  }
  if (pausedAt && pauseReason === "person") {
    return {
      title: "This workflow is paused",
      text: `Somebody in your workspace paused it. ${PAUSE_TEXTS.effects[2]}`,
    };
  }
  if (planEnd) {
    return {
      title: `Your plan ended on ${dayOf(planEnd)}`,
      text: "Published workflows do not run until it is renewed. Form answers and sheet rows that arrive in the meantime are not kept.",
    };
  }
  if (pausedAt) {
    return {
      title: "This workflow is paused",
      text: "Form answers and sheet rows that arrive in the meantime are not kept.",
    };
  }
  return null;
}

/** Written the same way on the server and in every browser. */
const dayOf = (date: Date) =>
  date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
