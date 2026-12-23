import type { Adapters } from "../contracts/adapters";
import type { OldRun } from "../contracts/trigger-store";
import { folderOfRun } from "../engine/outputs";

const FOUND_AT_ONCE = 50;
/** A run can have thousands of rows, and one statement may take 8 seconds. */
const DELETED_AT_ONCE = 100;

/**
 * Deletes the runs that ended long ago, with their files. The files go first. If
 * something fails in between, the rows are still there to find them by, and the
 * next round goes on.
 */
export async function removeOldRuns(
  { triggers, files }: Pick<Adapters, "triggers" | "files">,
  isStopping: () => boolean,
): Promise<void> {
  let after: OldRun | null = null;
  do {
    const found: OldRun[] = await triggers.oldRuns({
      after,
      atMost: FOUND_AT_ONCE,
    });
    const old = found.flatMap(({ workspaceId, family }) =>
      (family ?? []).map((runId) => ({ workspaceId, runId })),
    );
    for (let at = 0; at < old.length; at += DELETED_AT_ONCE) {
      if (isStopping()) return;
      const runs = old.slice(at, at + DELETED_AT_ONCE);
      await Promise.all(
        runs.map(({ workspaceId, runId }) =>
          files.removeFolder(workspaceId, folderOfRun(runId)),
        ),
      );
      await triggers.deleteRuns(runs.map(({ runId }) => runId));
    }
    after = found.at(-1) ?? null;
  } while (after);
}
