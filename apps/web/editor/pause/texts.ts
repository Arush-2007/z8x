import type { HeldRuns, ResumePlan } from "@z8x/adapters/postgres";
import { limits } from "@z8x/core/limits";
import type { Pause } from "../session";
import type { Cancelled } from "./actions";

const FAILURES = limits.failuresInARowBeforePause;
const KEPT = `Form answers, webhooks and sheet rows that arrive in the meantime are kept for ${limits.daysEventsAreKept} days, up to ${limits.keptEventsPerWorkflow.toLocaleString("en")} of them.`;

/** Such as “1 run” and “12 runs”. */
export const runs = (count: number) =>
  `${count.toLocaleString("en")} ${count === 1 ? "run" : "runs"}`;

/** Everything the editor says about pausing. */
export const PAUSE_TEXTS = {
  /** What Pause does, before the person confirms it. */
  effects: [
    "No new run starts. A run that is being worked on right now goes on, also with its next steps, until it ends or has to wait.",
    "Form answers, webhooks and sheet rows that arrive while you have paused it are not kept.",
  ],
  cancelling:
    "Every run of this workflow that has not ended is stopped. One that is being worked on stops after the step it is doing. This cannot be undone.",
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
      text: `Correct what is wrong, publish it, and resume. Runs that wait are held until then. ${KEPT}`,
    };
  }
  if (pausedAt && pauseReason === "person") {
    return {
      title: "This workflow is paused",
      text: `Somebody in your workspace paused it. ${PAUSE_TEXTS.effects[1]}`,
    };
  }
  if (planEnd) {
    return {
      title: `Your plan ended on ${dayOf(planEnd)}`,
      text: `Published workflows do not run until it is renewed. Runs that wait go on then. ${KEPT}`,
    };
  }
  if (pausedAt) {
    return {
      title: "This workflow is paused",
      text: "Runs that wait are held until somebody resumes it.",
    };
  }
  return null;
}

/** What came of cancelling, for a message. */
export function cancelledText({ stopped, stopping }: Cancelled): string {
  const parts = [
    ...(stopped > 0 ? [`${runs(stopped)} cancelled.`] : []),
    ...(stopping > 0
      ? [
          `${runs(stopping)} ${stopping === 1 ? "stops" : "stop"} after the step being worked on.`,
        ]
      : []),
  ];
  return parts.join(" ") || "No run was waiting.";
}

/** How many runs are held, and what happens to them on their own. */
export function heldText({ held, overdue, needAnswer }: ResumePlan): string {
  if (held === 0) return "No run is held.";
  return [
    `${runs(held)} ${held === 1 ? "was" : "were"} held while this workflow was paused.`,
    ...(overdue > 0
      ? [
          `${overdue === held ? (held === 1 ? "It is" : "All of them are") : `${overdue} of them ${overdue === 1 ? "is" : "are"}`} due already, and would go on at once.`,
        ]
      : []),
    ...(needAnswer > 0
      ? [
          `${needAnswer} ${needAnswer === 1 ? "waits" : "wait"} for an answer from you, also after you resume.`,
        ]
      : []),
  ].join(" ");
}

/** What holds up a person who wants every run to get the correction. */
export const busyText = (busy: number) =>
  `${runs(busy)} ${busy === 1 ? "is" : "are"} being worked on right now, with an older version`;

const NAMES_SHOWN = 4;

/** Such as “A”, “B” and 3 more. */
function listed(names: string[]): string {
  const quoted = names.slice(0, NAMES_SHOWN).map((name) => `“${name}”`);
  const more = names.length - quoted.length;
  if (more > 0) return `${quoted.join(", ")} and ${more} more`;
  const last = quoted.pop() ?? "";
  return quoted.length > 0 ? `${quoted.join(", ")} and ${last}` : last;
}

/** What the runs of one group do after they moved to the live version. */
export function movedText(group: HeldRuns & { canMove: true }): string {
  const { runs, toCome, tooLate } = group;
  const one = runs === 1;
  return [
    toCome.length > 0
      ? `Still to do: ${listed(toCome.map(({ name }) => name))}.`
      : "Nothing is left to do.",
    ...(tooLate.length > 0
      ? [
          `${one ? "This run" : "These runs"} had already done ${listed(tooLate)}. Your change there does not reach ${one ? "it" : "them"}.`,
        ]
      : []),
  ].join(" ");
}

/** Written the same way on the server and in every browser. */
const dayOf = (date: Date) =>
  date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
