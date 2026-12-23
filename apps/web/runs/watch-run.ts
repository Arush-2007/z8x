import type { RunView } from "./run-view";

/** How long to wait after an answer that ends the browser's own tries. */
const TRY_AGAIN_MS = 5_000;

/**
 * Calls back with the run that the stream at `address` tells of, now and after
 * every change. The stream of one run ends with it, and
 * with all that a split made of it. The one of a workflow goes on
 * with its next run, and gives null before the first. Returns a function that
 * ends it.
 *
 * The browser connects again by itself. A hidden tab lets go of its stream,
 * because a browser opens only a few at once.
 */
export function watchRun(
  address: string,
  callback: (run: RunView | null) => void,
): () => void {
  let stream: EventSource | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let isFinished = false;
  const isOneRun = address.startsWith("/executions/");

  const letGo = () => {
    clearTimeout(timer);
    stream?.close();
    stream = undefined;
  };
  const update = () => {
    if (document.hidden || isFinished) return letGo();
    if (stream) return;
    stream = new EventSource(address);
    stream.onmessage = ({ data }) => {
      const run: RunView | null = JSON.parse(data);
      isFinished = isOneRun && (run === null || run.isAllOver);
      // Otherwise the browser would connect again to a run that has ended.
      if (isFinished) letGo();
      callback(run);
    };
    stream.onerror = () => {
      // After a lost connection the browser comes back by itself, but not after
      // an error page, which is what it gets while a new version starts.
      if (stream?.readyState !== EventSource.CLOSED) return;
      letGo();
      timer = setTimeout(update, TRY_AGAIN_MS);
    };
  };
  update();
  document.addEventListener("visibilitychange", update);
  return () => {
    letGo();
    document.removeEventListener("visibilitychange", update);
  };
}
