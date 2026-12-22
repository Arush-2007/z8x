/** Waits, or returns early when the signal is aborted. */
export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const end = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", end);
      resolve();
    };
    const timer = setTimeout(end, ms);
    signal?.addEventListener("abort", end);
  });
}

/**
 * Settles like the promise, or rejects with the signal's reason as soon as it is
 * aborted. The work itself cannot be stopped, so its late result is ignored.
 */
export function orAborted<Value>(
  work: Promise<Value>,
  signal: AbortSignal,
): Promise<Value> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    if (signal.aborted) abort();
    signal.addEventListener("abort", abort);
    work
      .then(resolve, reject)
      .finally(() => signal.removeEventListener("abort", abort));
  });
}

const LONGEST_RETRY_MS = 5 * 60_000;
const LONGEST_BUSY_MS = 24 * 60 * 60_000;

/**
 * How long to wait before trying again: 2 seconds, 10, 50 and so on, up to 5
 * minutes. A random part keeps many runs from coming back at the same moment.
 */
export function retryDelay(
  tries: number,
  firstRetryMs: number,
  askedMs = 0,
): number {
  const growing = Math.min(firstRetryMs * 5 ** (tries - 1), LONGEST_RETRY_MS);
  const own = growing * (0.8 + Math.random() * 0.4);
  const asked = Number.isFinite(askedMs) ? askedMs : 0;
  return Math.round(Math.max(own, Math.min(asked, LONGEST_BUSY_MS)));
}
