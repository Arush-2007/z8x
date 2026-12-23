import { type Plan, planOf } from "@z8x/core/limits";
import type { Database } from "./client";
import { thisMonth } from "./month";

interface Scope {
  workspaceId: string;
}

export async function readPlan(
  database: Database,
  { workspaceId }: Scope,
): Promise<Plan> {
  const { plan } = await database.workspace.findUniqueOrThrow({
    where: { id: workspaceId },
    select: { plan: true },
  });
  return planOf(plan);
}

export interface PlanEnd {
  at: Date;
  /** The workspace's clock, on which people read it. */
  timeZone: string;
}

/**
 * When the plan of the workspace ended. Its runs are then held. Null while the
 * plan goes on, and for a plan without an end.
 */
export async function readPlanEnd(
  database: Database,
  { workspaceId }: Scope,
): Promise<PlanEnd | null> {
  const [found] = await database.$queryRaw<PlanEnd[]>`
    SELECT paid_until AS at, time_zone AS "timeZone" FROM workspaces
    WHERE id = ${workspaceId}::uuid AND paid_until <= now()`;
  return found ?? null;
}

export interface PlanUse {
  plan: Plan;
  /** When the plan ends, with the days of grace. Null if it never does. */
  paidUntil: Date | null;
  hasEnded: boolean;
  /** The end of the time that was paid for, without the days of grace. */
  paymentsEndAt: Date | null;
  timeZone: string;
  /** Of this month, which begins at midnight in UTC. */
  runs: number;
  testRuns: number;
  nextMonth: Date;
}

/** What the workspace has, and how much of this month it has used. */
export async function readPlanUse(
  database: Database,
  { workspaceId }: Scope,
): Promise<PlanUse> {
  const [found] = await database.$queryRaw<
    (Omit<PlanUse, "plan"> & { plan: string })[]
  >`
    SELECT s.plan, s.paid_until AS "paidUntil", s.time_zone AS "timeZone",
      coalesce(s.paid_until <= now(), false) AS "hasEnded",
      (SELECT max(p.ends_at) FROM payments p WHERE p.workspace_id = s.id)
        AS "paymentsEndAt",
      coalesce(u.runs, 0) AS runs, coalesce(u.test_runs, 0) AS "testRuns",
      (${thisMonth} + interval '1 month') AT TIME ZONE 'UTC' AS "nextMonth"
    FROM workspaces s
    LEFT JOIN usage u ON u.workspace_id = s.id AND u.month = ${thisMonth}
    WHERE s.id = ${workspaceId}::uuid`;
  if (!found) throw new Error(`There is no workspace ${workspaceId}`);
  return { ...found, plan: planOf(found.plan) };
}
