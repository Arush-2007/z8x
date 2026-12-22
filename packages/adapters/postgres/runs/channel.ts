import pg from "pg";
import { WORK_CHANNEL } from "../channels";

/**
 * The `NOTIFY` channel that says a run has saved something. Its message is the
 * run's id. A screen that shows the run listens here and then reads `run_steps`.
 */
export const RUN_CHANNEL = "z8x_run";

const TRY_AGAIN_MS = 1_000;

/**
 * Listens for new work on a connection of its own, because a pool gives its
 * connections to whoever asks next. Connects again by itself, and calls back
 * then too, in case something was missed.
 */
export function listenForWork(
  url: string,
  callback: () => void,
): { close(): Promise<void> } {
  let client: pg.Client | null = null;
  let timer: NodeJS.Timeout | undefined;
  let isClosed = false;

  const connect = () => {
    const mine = new pg.Client({ connectionString: url, keepAlive: true });
    client = mine;
    let isOver = false;
    const again = () => {
      if (isOver) return;
      isOver = true;
      mine.end().catch(() => {});
      if (!isClosed) timer = setTimeout(connect, TRY_AGAIN_MS);
    };
    mine.on("error", again);
    mine.on("end", again);
    mine.on("notification", callback);
    mine
      .connect()
      .then(() => mine.query(`LISTEN ${WORK_CHANNEL}`))
      .then(callback, again);
  };
  connect();

  return {
    async close() {
      isClosed = true;
      clearTimeout(timer);
      await client?.end().catch(() => {});
    },
  };
}
