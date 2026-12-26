import type { Loop, LoopContext } from "../contracts/loop";
import type { ClaimedSpreadsheet } from "../contracts/spreadsheet-store";
import { messageOf } from "../triggers/message";
import { repeat } from "../triggers/repeat";
import { CannotBeMade, CLAIM_MS, makeSpreadsheet, NotWanted } from "./make";

const SECOND = 1_000;
const EVERY = { make: SECOND, removeOld: 3_600 * SECOND };
const MOST_TRIES = 3;
const RETRY_MS = 5 * SECOND;

/**
 * Makes the spreadsheets that people ask for, one at a time. Several workers may
 * do this at once.
 */
export function startSpreadsheetLoop({
  adapters,
  nodes,
  every = EVERY,
}: Pick<LoopContext, "nodes"> & {
  adapters: Pick<LoopContext["adapters"], "spreadsheets" | "files">;
  every?: typeof EVERY;
}): Loop {
  const { spreadsheets } = adapters;
  let going = true;
  const isStopping = () => !going;

  const makeAll = async () => {
    while (going) {
      const asked = await spreadsheets.claim({ claimForMs: CLAIM_MS });
      if (!asked) return;
      try {
        await makeSpreadsheet({ ...adapters, asked, nodes, isStopping });
        await spreadsheets.finish(asked);
      } catch (error) {
        await failed(asked, error);
      }
    }
  };

  const failed = async (asked: ClaimedSpreadsheet, error: unknown) => {
    if (error instanceof CannotBeMade) {
      return spreadsheets.giveUp(asked, error.message);
    }
    if (error instanceof NotWanted) {
      return spreadsheets.handBack(asked, { afterMs: 0 });
    }
    console.error(`Spreadsheet ${asked.id} was not made:`, messageOf(error));
    return asked.tries < MOST_TRIES
      ? spreadsheets.handBack(asked, { afterMs: RETRY_MS })
      : spreadsheets.giveUp(asked, "It could not be made. Try again later.");
  };

  const jobs = [
    repeat(every.make, "make spreadsheets", makeAll),
    repeat(every.removeOld, "remove old spreadsheets", () =>
      spreadsheets.removeOld(),
    ),
  ];
  return {
    finished: Promise.all(jobs.map((job) => job.finished)).then(() => {}),
    stop() {
      going = false;
      for (const job of jobs) job.stop();
    },
  };
}
