import { limits, type Plan, planOf } from "@z8x/core/limits";
import { WORK_CHANNEL } from "./channels";
import type { Database } from "./client";
import { Prisma } from "./generated/client";

export interface Payment {
  /** `by-hand` is one that the owner entered. */
  source: "by-hand" | "razorpay";
  plan: Plan;
  amountPaise: number;
  paidAt: Date;
  /** The time that it covers, without the days of grace. */
  startsAt: Date;
  endsAt: Date;
}

/** The time after its paid month in which a plan goes on. */
export const GRACE = Prisma.sql`(${limits.daysOfGrace}::int * interval '1 day')`;

/**
 * Saves a payment. The same statement gives the workspace the plan, moves the end
 * of the plan and wakes the worker, because runs that were held go on by
 * themselves. An end that is later already stays, and so does a plan without one.
 *
 * Returns false if a payment with this `sourceId` is saved already. Then nothing
 * changes.
 */
export async function savePayment(
  database: Database,
  payment: Payment & {
    workspaceId: string;
    /** The payment's id where it came from. */
    sourceId: string;
    note?: string;
  },
): Promise<boolean> {
  const [answer] = await database.$queryRaw<{ saved: number }[]>`
    WITH saved AS (
      INSERT INTO payments (workspace_id, source, source_id, plan, amount_paise,
        paid_at, starts_at, ends_at, note)
      VALUES (${payment.workspaceId}::uuid, ${payment.source}::payment_source,
        ${payment.sourceId}, ${payment.plan}, ${payment.amountPaise},
        ${payment.paidAt}, ${payment.startsAt}, ${payment.endsAt},
        ${payment.note ?? null})
      ON CONFLICT (source, source_id) DO NOTHING
      RETURNING workspace_id, plan, ends_at
    ),
    changed AS (
      UPDATE workspaces s SET plan = saved.plan,
        -- greatest() alone would give a plan without an end one.
        paid_until = CASE WHEN s.paid_until IS NOT NULL
          THEN greatest(s.paid_until, saved.ends_at + ${GRACE}) END
      FROM saved WHERE s.id = saved.workspace_id
      RETURNING s.id
    ),
    woken AS (SELECT pg_notify(${WORK_CHANNEL}, '') FROM changed)
    SELECT count(*)::int AS saved FROM woken`;
  return (answer?.saved ?? 0) > 0;
}

/** The newest first. The owner's notes are left out. */
export async function listPayments(
  database: Database,
  { workspaceId, atMost }: { workspaceId: string; atMost: number },
): Promise<(Payment & { id: string })[]> {
  const payments = await database.payment.findMany({
    where: { workspaceId },
    orderBy: [{ paidAt: "desc" }, { id: "asc" }],
    take: atMost,
    omit: { workspaceId: true, sourceId: true, note: true, createdAt: true },
  });
  return payments.map(({ source, plan, ...payment }) => ({
    ...payment,
    source: source === "byHand" ? "by-hand" : source,
    plan: planOf(plan),
  }));
}
