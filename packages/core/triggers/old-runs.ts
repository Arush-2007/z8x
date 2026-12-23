import type { Adapters } from "../contracts/adapters";
import type { OldRun } from "../contracts/trigger-store";
import { folderOfRun } from "../engine/outputs";

const FOUND_AT_ONCE = 50;
/** A run can have thousands of rows, and one statement may take 8 seconds. */
const DELETED_AT_ONCE = 100;

type Stores = Pick<Adapters, "triggers" | "files">;

/**
 * Deletes the runs that ended long ago, with their files. What cannot be deleted
 * stays until the next round and holds up nothing else. The first such error is
 * thrown at the end.
 */
export async function removeOldRuns(
  stores: Stores,
  isStopping: () => boolean,
): Promise<void> {
  const errors: unknown[] = [];
  let after: OldRun | null = null;
  do {
    const found: OldRun[] = await stores.triggers.oldRuns({
      after,
      atMost: FOUND_AT_ONCE,
    });
    for (const run of found) {
      if (isStopping()) return;
      try {
        await removeFamily(run, stores, isStopping);
      } catch (error) {
        errors.push(error);
      }
    }
    after = found.at(-1) ?? null;
  } while (after);
  if (errors.length > 0) throw errors[0];
}

/**
 * The files go first. If something fails in between, the rows are still there to
 * find them by, and the next round goes on.
 */
async function removeFamily(
  { workspaceId, family }: OldRun,
  { triggers, files }: Stores,
  isStopping: () => boolean,
): Promise<void> {
  if (!family) return;
  for (let at = 0; at < family.length; at += DELETED_AT_ONCE) {
    if (isStopping()) return;
    const runIds = family.slice(at, at + DELETED_AT_ONCE);
    await Promise.all(
      runIds.map((runId) =>
        files.removeFolder(workspaceId, folderOfRun(runId)),
      ),
    );
    await triggers.deleteRuns(runIds);
  }
}
