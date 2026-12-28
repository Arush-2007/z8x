import type { Adapters } from "../contracts/adapters";
import type { DeletedRun } from "../contracts/trigger-store";
import { folderOfRun } from "../engine/outputs";

const AT_ONCE = 100;

/**
 * Removes the files of runs that were deleted with their workflow. A folder that
 * cannot be removed is tried again in the next round and holds up nothing else.
 * The first such error is thrown at the end.
 */
export async function removeFilesOfDeletedRuns(
  { triggers, files }: Pick<Adapters, "triggers" | "files">,
  isStopping: () => boolean,
): Promise<void> {
  const errors: unknown[] = [];
  let after: DeletedRun | null = null;
  do {
    if (isStopping()) return;
    const found: DeletedRun[] = await triggers.deletedRuns({
      after,
      atMost: AT_ONCE,
    });
    const removed: string[] = [];
    await Promise.all(
      found.map(async ({ id, workspaceId, runId }) => {
        try {
          await files.removeFolder(workspaceId, folderOfRun(runId));
          removed.push(id);
        } catch (error) {
          errors.push(error);
        }
      }),
    );
    if (removed.length > 0) await triggers.forgetDeletedRuns(removed);
    after = found.at(-1) ?? null;
  } while (after);
  if (errors.length > 0) throw errors[0];
}
