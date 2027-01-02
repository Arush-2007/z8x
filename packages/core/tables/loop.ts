import { nameOfApp } from "../connections";
import type { Adapters } from "../contracts/adapters";
import type { Loop, LoopContext } from "../contracts/loop";
import type {
  AskedTable,
  FoundForm,
  FoundTable,
  TableAnswer,
} from "../contracts/table-store";
import { RunConnections } from "../engine/connections";
import { limits } from "../limits";
import {
  failureOf,
  PermanentError,
  SignInExpiredError,
} from "../node-format/errors";
import type { NodeList } from "../node-format/node-list";
import { messageOf } from "../triggers/message";
import { repeat } from "../triggers/repeat";
import { within } from "../triggers/timeout";

/** Somebody waits in front of the panel, so it looks more often than others. */
const EVERY_MS = 250;

type Tools = Pick<Adapters, "tables" | "connections" | "keys" | "http">;

/**
 * Tells the settings panel what tables are like now, with the saved login of the
 * step. So nobody has to log in at the app again to see the columns of a sheet.
 */
export function startTableLoop({
  adapters,
  nodes,
}: Pick<LoopContext, "nodes"> & { adapters: Tools }): Loop {
  const { tables } = adapters;
  const active = new Set<Promise<void>>();

  const answer = async (asked: AskedTable) => {
    await tables.answer(asked, await answerTo(asked, adapters, nodes));
  };
  const job = repeat(EVERY_MS, "read tables for the panel", async () => {
    const atMost = limits.tablesReadAtOncePerWorker - active.size;
    if (atMost === 0) return;
    for (const asked of await tables.take(atMost)) {
      const work: Promise<void> = answer(asked)
        .catch((error) => {
          // The person hears that it took too long, and can ask again.
          console.error("A table was not answered:", messageOf(error));
        })
        .finally(() => active.delete(work));
      active.add(work);
    }
  });
  return {
    finished: job.finished.then(async () => {
      await Promise.all(active);
    }),
    stop: job.stop,
  };
}

async function answerTo(
  asked: AskedTable,
  adapters: Tools,
  nodes: NodeList,
): Promise<TableAnswer> {
  const node = nodes.find(asked.type, asked.version);
  const app = nameOfApp(node?.connection?.app ?? "");
  try {
    return await within(
      limits.secondsPerTable * 1_000,
      read(asked, adapters, nodes),
    );
  } catch (error) {
    const { kind } = failureOf(error, "read");
    if (kind === "busy") {
      return { problem: `${app} is busy. Try again in a minute.` };
    }
    if (kind === "temporary") {
      return { problem: `${app} could not be reached. Try again.` };
    }
    if (
      error instanceof PermanentError ||
      error instanceof SignInExpiredError
    ) {
      return { problem: error.message };
    }
    console.error("Could not read a table:", messageOf(error));
    return { problem: "That did not work. Try again." };
  }
}

async function read(
  {
    workspaceId,
    connectionId,
    type,
    version,
    file,
    tab,
    headingRow,
  }: AskedTable,
  adapters: Tools,
  nodes: NodeList,
): Promise<FoundTable | FoundForm> {
  const node = nodes.find(type, version);
  if (!node?.readTable) {
    throw new PermanentError("This kind of step has no table");
  }
  const { readTable } = node;
  // Nobody waits any longer, so neither does a request.
  const end = Date.now() + limits.secondsPerTable * 1_000;
  const logins = new RunConnections(adapters, workspaceId);
  await logins.read([connectionId]);
  const ask = async () => {
    const connection = await logins.open(node, connectionId);
    const http = {
      send: (request: Parameters<Adapters["http"]["send"]>[0]) =>
        adapters.http.send(
          { ...request, timeoutMs: Math.max(0, end - Date.now()) },
          connection,
        ),
    };
    return readTable({ file, tab, headingRow, connection, tools: { http } });
  };
  try {
    return await ask();
  } catch (error) {
    // Google's tokens last an hour. The saved login gets a new one by itself.
    if (!(error instanceof SignInExpiredError)) throw error;
    await logins.renew(connectionId);
    return ask();
  }
}
