import type { KeptEvents } from "@z8x/adapters/postgres";
import { limits } from "@z8x/core/limits";

/** Such as “1 event” and “12 events”. */
export const events = (count: number) =>
  `${count.toLocaleString("en")} ${count === 1 ? "event" : "events"}`;

type Known = Pick<KeptEvents, "count" | "lost" | "isFull" | "stopped">;

/** What to know about events that were kept, before deciding about them. */
export function eventsNotice({ count, lost, isFull, stopped }: Known): {
  title: string;
  text: string;
} {
  const one = count === 1;
  return {
    title: `${events(count)} arrived while this workflow was stopped`,
    text: [
      ...(stopped
        ? [
            `You can run ${one ? "it" : "them"} when the workflow goes on again.`,
          ]
        : lost < count
          ? [
              `${one ? "It does" : "They do"} not run by ${one ? "itself" : "themselves"}. ${one ? "It" : "Each one"} counts as a run of this month.`,
            ]
          : []),
      ...(lost > 0
        ? [
            `${lost === count ? (one ? "It" : "They") : lost} can only be discarded, because the step that ${lost === 1 ? "it" : "they"} would start no longer exists.`,
          ]
        : []),
      ...(isFull
        ? [
            `No more than ${limits.keptEventsPerWorkflow.toLocaleString("en")} are kept, so later ones can be lost until you run or discard some. A Google Form tries again for 7 days.`,
          ]
        : []),
    ].join(" "),
  };
}
