import { limits, type Plan, planOf } from "@z8x/core/limits";
import type { Database } from "./client";

/** Who is asking, and the one workspace whose data they may see. */
export interface Visitor {
  user: { id: string; name: string; email: string; image: string | null };
  workspace: {
    id: string;
    name: string;
    plan: Plan;
    /** Null for a plan that never ends. */
    paidUntil: Date | null;
  };
  sessionId: string;
}

/** Until the owner renames it in Settings. */
const FIRST_NAME = "Automation Hub";
const DAY_MS = 24 * 60 * 60 * 1000;

const shown = { id: true, name: true, plan: true, paidUntil: true } as const;

/**
 * Finds the person behind a session, and their workspace, in one query. Returns
 * null when the session has ended, or began before addresses had to be confirmed.
 */
export async function readVisitor(
  database: Database,
  sessionToken: string,
): Promise<Visitor | null> {
  const [found] = await database.$queryRaw<
    (Visitor["user"] & {
      workspaceId: string | null;
      workspaceName: string | null;
      plan: string | null;
      paidUntil: Date | null;
      sessionId: string;
    })[]
  >`
    SELECT u.id, u.name, u.email, u.image,
      w.id::text AS "workspaceId", w.name AS "workspaceName",
      w.plan, w.paid_until AS "paidUntil",
      s.id AS "sessionId"
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    LEFT JOIN members m ON m.user_id = u.id
    LEFT JOIN workspaces w ON w.id = m.workspace_id
    WHERE s.token = ${sessionToken} AND s.expires_at > now()
      AND u.email_verified
    ORDER BY m.created_at, m.workspace_id
    LIMIT 1`;
  if (!found) return null;

  const { workspaceId, workspaceName, plan, paidUntil, sessionId, ...user } =
    found;
  const workspace =
    workspaceId !== null && workspaceName !== null && plan !== null
      ? { id: workspaceId, name: workspaceName, plan: planOf(plan), paidUntil }
      : // Making it failed when they signed up.
        await ensureWorkspace(database, user.id);
  return { user, workspace, sessionId };
}

/** After somebody opened a link that only this address received. */
export async function markEmailVerified(
  database: Database,
  userId: string,
): Promise<void> {
  await database.user.updateMany({
    where: { id: userId, emailVerified: false },
    data: { emailVerified: true },
  });
}

/** The links for a new password that this person was sent stop working. */
export async function endPasswordLinks(
  database: Database,
  userId: string,
): Promise<void> {
  // Better Auth saves them like this.
  await database.verification.deleteMany({
    where: { value: userId, identifier: { startsWith: "reset-password:" } },
  });
}

/**
 * Gives a person their workspace, or a new one if they have none. This is the
 * only place that makes one, so every customer begins with the trial.
 */
export async function ensureWorkspace(
  database: Database,
  userId: string,
): Promise<Visitor["workspace"]> {
  return database.$transaction(async (tx) => {
    // Two pages that open together must not make two workspaces.
    await tx.$queryRaw`SELECT 1 FROM users WHERE id = ${userId} FOR UPDATE`;
    const member = await tx.member.findFirst({
      where: { userId },
      orderBy: [{ createdAt: "asc" }, { workspaceId: "asc" }],
      select: { workspace: { select: shown } },
    });
    if (member) {
      const { plan, ...workspace } = member.workspace;
      return { ...workspace, plan: planOf(plan) };
    }
    const plan: Plan = "trial";
    const workspace = await tx.workspace.create({
      data: {
        name: FIRST_NAME,
        plan,
        paidUntil: new Date(Date.now() + limits.daysOfTrial * DAY_MS),
        members: { create: { userId } },
      },
      select: shown,
    });
    return { ...workspace, plan };
  });
}
