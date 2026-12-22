import type pg from "pg";
import { connectionOptions, ImpatientClient } from "./client";
import { RUN_CHANNEL } from "./runs/channel";

const TRY_AGAIN_MS = 1_000;
/** Doing it twice changes nothing, so it also asks if the connection is alive. */
const LISTEN = `LISTEN ${RUN_CHANNEL}`;
/** A listener only waits, so it must ask to notice that its connection is dead. */
const ASK_EVERY_MS = 30_000;

/**
 * Calls back with the id of each run that has saved something, on one connection
 * of its own. Connects again by itself, and calls back with null then, because
 * anything may have been missed.
 */
export function listenForRuns(
  url: string,
  callback: (runId: string | null) => void,
): { close(): void } {
  let client: pg.Client | null = null;
  let timer: NodeJS.Timeout | undefined;
  let isClosed = false;

  const connect = () => {
    const mine: pg.Client = new ImpatientClient(connectionOptions(url));
    client = mine;
    let isOver = false;
    const asking = setInterval(
      () => mine.query(LISTEN).catch(() => {}),
      ASK_EVERY_MS,
    );
    const again = () => {
      if (isOver) return;
      isOver = true;
      clearInterval(asking);
      mine.end().catch(() => {});
      if (!isClosed) timer = setTimeout(connect, TRY_AGAIN_MS);
    };
    mine.on("error", again);
    mine.on("end", again);
    mine.on("notification", ({ payload }) => callback(payload ?? null));
    mine
      .connect()
      .then(() => mine.query(LISTEN))
      .then(() => callback(null), again);
  };
  connect();

  return {
    close() {
      isClosed = true;
      clearTimeout(timer);
      // Does not wait for an answer that a dead connection never gives.
      client?.end().catch(() => {});
    },
  };
}
