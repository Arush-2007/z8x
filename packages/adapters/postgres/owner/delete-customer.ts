import { setTimeout } from "node:timers/promises";
import type { FileStore } from "@z8x/core/contracts";
import { RUN_FILES } from "@z8x/core/engine";
import type { Database } from "../client";
import { Prisma } from "../generated/client";
import { isOpen, stopAll } from "../runs-by-hand";
import { hasWorker } from "../stopped";

const { sql } = Prisma;

/** One statement may take 8 seconds, and a run can have thousands of rows. */
const RUNS_AT_ONCE = 100;
const ROWS_AT_ONCE = 1_000;
/** Longer than any step works, such as one that waits for the answer of an AI. */
const LONGEST_WAIT_MS = 10 * 60_000;
const LOOK_EVERY_MS = 1_000;

/** What will be gone, to show before the owner says yes. */
export interface CustomerData {
  workflows: number;
  runs: number;
  connections: number;
  /** The people whose sign-in goes too, because they are in no other workspace. */
  people: string[];
  /** The newest first, with the number of each payment and the owner's note. */
  payments: {
    paidAt: Date;
    amountPaise: number;
    plan: string;
    reference: string;
    note: string | null;
  }[];
}

export async function readCustomerData(
  database: Database,
  { workspaceId }: { workspaceId: string },
): Promise<CustomerData> {
  const where = { workspaceId };
  const [workflows, runs, connections, people, payments] = await Promise.all([
    database.workflow.count({ where }),
    database.runLine.count({ where }),
    database.connection.count({ where }),
    peopleOnlyHere(database, workspaceId),
    database.payment.findMany({
      where,
      orderBy: [{ paidAt: "desc" }, { id: "asc" }],
      select: {
        paidAt: true,
        amountPaise: true,
        plan: true,
        sourceId: true,
        note: true,
      },
    }),
  ]);
  return {
    workflows,
    runs,
    connections,
    people: people.map(({ email }) => email),
    payments: payments.map(({ sourceId, ...payment }) => ({
      ...payment,
      reference: sourceId,
    })),
  };
}

/**
 * Deletes a workspace with everything in it, its files, and the sign-ins of its
 * people. The row of the workspace goes last, so if something fails on the way,
 * the owner still finds it, and doing the same again finishes the rest.
 *
 * @param settings.longestWaitMs how long a step that is working now may take
 */
export async function deleteCustomer(
  database: Database,
  files: FileStore,
  { workspaceId }: { workspaceId: string },
  { longestWaitMs = LONGEST_WAIT_MS } = {},
): Promise<void> {
  const isTheirs = sql`workspace_id = ${workspaceId}::uuid`;
  // First nobody can come in, and nothing starts any more.
  await deletePeople(database, workspaceId);
  await database.trigger.deleteMany({ where: { workspaceId } });
  // A worker could still save a file for a run that is gone, and nobody would
  // ever find that file again. So the runs end before they are deleted.
  await endRuns(database, workspaceId, longestWaitMs);

  await inParts(
    () => database.$executeRaw`
      DELETE FROM runs WHERE id IN (
        SELECT r.id FROM runs r WHERE r.${isTheirs}
          -- The runs that a split made go before the one that it split.
          AND NOT EXISTS (SELECT 1 FROM runs p WHERE p.parent_run_id = r.id)
        ORDER BY r.id LIMIT ${RUNS_AT_ONCE} FOR UPDATE)`,
  );
  await inParts(
    () => database.$executeRaw`
      DELETE FROM run_lines WHERE run_id IN (
        SELECT run_id FROM run_lines WHERE ${isTheirs} LIMIT ${ROWS_AT_ONCE})`,
  );
  await inParts(
    () => database.$executeRaw`
      DELETE FROM remembered_items WHERE ctid = ANY(ARRAY(
        SELECT ctid FROM remembered_items
        WHERE ${isTheirs} LIMIT ${ROWS_AT_ONCE}))`,
  );
  await files.removeFolder(workspaceId, RUN_FILES);
  // The rest are few rows, and they go with the workspace.
  await database.workspace.deleteMany({ where: { id: workspaceId } });
}

/** A person can be in several workspaces, and then keeps their sign-in. */
const peopleOnlyHere = (
  database: Pick<Database, "user">,
  workspaceId: string,
) =>
  database.user.findMany({
    where: {
      members: { some: { workspaceId }, every: { workspaceId } },
    },
    orderBy: { email: "asc" },
    select: { id: true, email: true },
  });

async function deletePeople(database: Database, workspaceId: string) {
  await database.$transaction(async (tx) => {
    const people = await peopleOnlyHere(tx, workspaceId);
    const ids = people.map(({ id }) => id);
    await tx.member.deleteMany({ where: { workspaceId } });
    // Emails about signing in and links for a new password name no workspace.
    await tx.email.deleteMany({
      where: {
        workspaceId: null,
        toAddress: { in: people.map(({ email }) => email) },
      },
    });
    await tx.verification.deleteMany({ where: { value: { in: ids } } });
    await tx.user.deleteMany({ where: { id: { in: ids } } });
  });
}

/** Stops what is open, and waits until no worker is busy with any of it. */
async function endRuns(
  database: Database,
  workspaceId: string,
  longestWaitMs: number,
) {
  const end = Date.now() + longestWaitMs;
  for (;;) {
    // Each time, because a run could still start or split a moment ago.
    await stopAll(
      database,
      sql`SELECT r.id FROM runs r
        WHERE r.workspace_id = ${workspaceId}::uuid AND ${isOpen}`,
    );
    const [busy] = await database.$queryRaw<{ runs: number }[]>`
      SELECT count(*)::int AS runs FROM runs r
      WHERE r.workspace_id = ${workspaceId}::uuid AND ${hasWorker}`;
    if (!busy?.runs) return;
    if (Date.now() > end) {
      throw new Error(
        "A run of this customer is still working. Nobody can sign in there any more, and nothing new starts. Run the same command again in a few minutes",
      );
    }
    await setTimeout(LOOK_EVERY_MS);
  }
}

async function inParts(deleteSome: () => Promise<number>) {
  while ((await deleteSome()) > 0);
}
