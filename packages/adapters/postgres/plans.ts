import type { Database } from "./client";

/**
 * The day until which the workspace has paid, if that day is over. Its runs are
 * then held. Null while the plan goes on, and for a plan without an end.
 */
export async function readPlanEnd(
  database: Database,
  { workspaceId }: { workspaceId: string },
): Promise<Date | null> {
  const [found] = await database.$queryRaw<{ paidUntil: Date }[]>`
    SELECT paid_until AS "paidUntil" FROM workspaces
    WHERE id = ${workspaceId}::uuid AND paid_until <= now()`;
  return found?.paidUntil ?? null;
}
