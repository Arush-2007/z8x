import {
  glanceAtRuns,
  listenForRuns,
  type RunGlance,
  type RunPlace,
} from "@z8x/adapters/postgres";
import { database, databaseAddress } from "../database";
import { type LiveRun, LiveRuns } from "./live-runs";
import { readRunView } from "./run-view";

const live = new LiveRuns({
  listen: (callback) => listenForRuns(databaseAddress(), callback),
  async read(place, before) {
    const read = await readRunView(place, before?.versionId);
    return (
      read && {
        runId: read.view.id,
        versionId: read.versionId,
        isOver: read.view.isFinal,
        glance: textOf(read.glance),
        json: JSON.stringify(read.view),
      }
    );
  },
  glance: async (places) =>
    (await glanceAtRuns(database(), places)).map((found) =>
      found ? textOf(found) : "",
    ),
});

const textOf = (run: RunGlance) =>
  [
    run.id,
    run.status,
    run.held,
    run.stopRequested,
    run.openParts,
    run.isNameComing,
    run.ownName,
  ].join(" ");

const SIGN_OF_LIFE_MS = 25_000;
/** The browser connects again by itself, and its session is checked again. */
const LONGEST_MS = 5 * 60_000;

/** Nobody reads this answer. */
const LEFT = () => new Response(null, { status: 499 });

/**
 * Sends a run to the browser, and then every change, as server-sent events. Each
 * message holds everything, so one that got lost does not matter.
 *
 * The stream of a run ends with the run. The one of a workflow goes on, because
 * its next run may start at any time, and says null while there is none.
 */
export async function liveResponse(
  place: RunPlace,
  signal: AbortSignal,
  runs = live,
): Promise<Response> {
  // Whoever left while the session was checked. No event tells of it any more.
  if (signal.aborted) return LEFT();
  let send: (run: LiveRun | null) => void = () => {};
  let latest: LiveRun | null = null;
  const stop = await new Promise<() => void>((resolve) => {
    const unwatch = runs.watch(place, (run) => {
      latest = run;
      send(run);
      // Not before `watch` has returned.
      queueMicrotask(() => resolve(unwatch));
    });
    // Nobody waits any more.
    signal.addEventListener("abort", () => resolve(unwatch), { once: true });
  });
  if (signal.aborted) {
    stop();
    return LEFT();
  }
  const endsWithRun = place.runId !== undefined;
  if (endsWithRun && latest === null) {
    stop();
    return new Response("Not found", { status: 404 });
  }

  const timers: NodeJS.Timeout[] = [];
  let end = () => {};
  const letGo = () => {
    stop();
    signal.removeEventListener("abort", end);
    for (const timer of timers) clearTimeout(timer);
    send = () => {};
  };
  const stream = new ReadableStream<string>({
    start(controller) {
      end = () => {
        letGo();
        controller.close();
      };
      signal.addEventListener("abort", end, { once: true });
      send = (run) => {
        controller.enqueue(`data: ${run?.json ?? "null"}\n\n`);
        if (endsWithRun && (run === null || run.isOver)) end();
      };
      timers.push(
        setInterval(() => controller.enqueue(": alive\n\n"), SIGN_OF_LIFE_MS),
        setTimeout(end, LONGEST_MS),
      );
      controller.enqueue("retry: 2000\n\n");
      send(latest);
    },
    cancel: letGo,
  });
  return new Response(stream.pipeThrough(new TextEncoderStream()), {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      // Compressing or collecting the answer would hold the messages back.
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
