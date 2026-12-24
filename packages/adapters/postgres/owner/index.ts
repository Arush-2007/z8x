import type { WorkflowDraft } from "@z8x/core/contracts";
import { limits, type Plan, planOf } from "@z8x/core/limits";
import { WORK_CHANNEL } from "../channels";
import type { Database } from "../client";
import { Prisma } from "../generated/client";
import { hasStepOf } from "../has-step";
import { GRACE } from "../payments";

/**
 * What the owner's commands in `scripts` read and change. These queries see every
 * workspace, so no program that customers reach may use them.
 */

export interface FoundWorkspace {
  id: string;
  name: string;
  /** The email addresses of its people. */
  people: string[];
  plan: Plan;
  /** Null for a plan that never ends. */
  paidUntil: Date | null;
  timeZone: string;
}

/** Workspaces with this text in their name, id or an address, the newest first. */
export async function findWorkspaces(
  database: Database,
  { search, atMost }: { search: string; atMost: number },
): Promise<FoundWorkspace[]> {
  const found = await database.$queryRaw<
    (Omit<FoundWorkspace, "plan"> & { plan: string })[]
  >`
    SELECT s.id::text, s.name, s.plan, s.paid_until AS "paidUntil",
      s.time_zone AS "timeZone", p.people
    FROM workspaces s CROSS JOIN LATERAL (
      SELECT coalesce(array_agg(u.email ORDER BY u.email), '{}') AS people
      FROM members m JOIN users u ON u.id = m.user_id
      WHERE m.workspace_id = s.id
    ) p
    WHERE strpos(lower(concat_ws(' ', s.id, s.name,
      array_to_string(p.people, ' '))), lower(${search})) > 0
    ORDER BY s.created_at DESC, s.id LIMIT ${atMost}`;
  return found.map((one) => ({ ...one, plan: planOf(one.plan) }));
}

/**
 * The time that the next payment by hand covers, and when the plan would end
 * after it. It follows the time that the plan still has, whether that was paid for
 * or given by hand, so correcting a wrong payment with `setPlan` corrects the next
 * one too. In the trial, and after the plan has ended, it begins now. The months
 * are those of the workspace's clock.
 */
export async function nextPeriod(
  database: Database,
  { workspaceId, months }: { workspaceId: string; months: number },
): Promise<{ startsAt: Date; endsAt: Date; paidUntil: Date | null }> {
  const [period] = await database.$queryRaw<
    { startsAt: Date; endsAt: Date; paidUntil: Date | null }[]
  >`
    WITH period AS (
      SELECT s.paid_until, s.time_zone,
        CASE WHEN s.plan <> 'trial' AND s.paid_until > now()
          THEN s.paid_until - ${GRACE} ELSE now() END AS starts_at
      FROM workspaces s WHERE s.id = ${workspaceId}::uuid
    ), covered AS (
      SELECT *, (starts_at AT TIME ZONE time_zone
        + ${months}::int * interval '1 month') AT TIME ZONE time_zone AS ends_at
      FROM period
    )
    SELECT starts_at AS "startsAt", ends_at AS "endsAt",
      CASE WHEN paid_until IS NOT NULL
        THEN greatest(paid_until, ends_at + ${GRACE}) END AS "paidUntil"
    FROM covered`;
  if (!period) throw new Error(`There is no workspace ${workspaceId}`);
  return period;
}

/** When a plan ends that goes on until the end of this day, on the workspace's clock. */
export async function endOfDay(
  database: Database,
  { workspaceId, day }: { workspaceId: string; day: string },
): Promise<Date> {
  const [found] = await database.$queryRaw<{ end: Date }[]>`
    SELECT (${day}::date + 1)::timestamp AT TIME ZONE time_zone AS end
    FROM workspaces WHERE id = ${workspaceId}::uuid`;
  if (!found) throw new Error(`There is no workspace ${workspaceId}`);
  return found.end;
}

/**
 * Sets the plan and its end without a payment, also to an earlier time. A
 * `paidUntil` of null means that it never ends. What is left out stays as it is in
 * the database, where a payment may have changed it a moment ago.
 */
export async function setPlan(
  database: Database,
  {
    workspaceId,
    plan,
    paidUntil,
  }: { workspaceId: string; plan?: Plan; paidUntil?: Date | null },
): Promise<void> {
  await database.$queryRaw`
    WITH changed AS (
      UPDATE workspaces SET plan = coalesce(${plan ?? null}, plan),
        paid_until = ${paidUntil === undefined ? Prisma.sql`paid_until` : paidUntil}
      WHERE id = ${workspaceId}::uuid RETURNING id
    )
    SELECT pg_notify(${WORK_CHANNEL}, '')::text FROM changed`;
}

/**
 * The names of published workflows with a step that this plan does not have. They
 * go on running after a change of the plan, until somebody publishes them again.
 */
export async function workflowsBeyondPlan(
  database: Database,
  {
    workspaceId,
    plan,
    aiNodes,
  }: { workspaceId: string; plan: Plan; aiNodes: string[] },
): Promise<string[]> {
  if (limits.hasAiSteps[plan]) return [];
  const found = await database.$queryRaw<{ name: string }[]>`
    SELECT w.name FROM workflows w
    JOIN workflow_versions v ON v.id = w.active_version_id
    WHERE w.workspace_id = ${workspaceId}::uuid AND ${hasStepOf(aiNodes)}
    ORDER BY w.name`;
  return found.map(({ name }) => name);
}

/** Adds drafts to a workspace, all or none. Somebody publishes them in the editor. */
export async function addDrafts(
  database: Database,
  {
    workspaceId,
    drafts,
  }: { workspaceId: string; drafts: { name: string; draft: WorkflowDraft }[] },
): Promise<void> {
  await database.workflow.createMany({
    data: drafts.map(({ name, draft }) => ({ workspaceId, name, draft })),
  });
}
