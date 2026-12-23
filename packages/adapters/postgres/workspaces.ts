import type { Database } from "./client";

/** Who is asking, and the one workspace whose data they may see. */
export interface Visitor {
  user: { id: string; name: string; email: string; image: string | null };
  workspace: { id: string; name: string };
  sessionId: string;
}

/** Until the owner renames it in Settings. */
const FIRST_NAME = "Automation Hub";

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
      sessionId: string;
    })[]
  >`
    SELECT u.id, u.name, u.email, u.image,
      w.id::text AS "workspaceId", w.name AS "workspaceName",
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

  const { workspaceId, workspaceName, sessionId, ...user } = found;
  const workspace =
    workspaceId !== null && workspaceName !== null
      ? { id: workspaceId, name: workspaceName }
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

/** Gives a person their workspace, or a new one if they have none. */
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
      select: { workspace: { select: { id: true, name: true } } },
    });
    if (member) return member.workspace;
    return tx.workspace.create({
      data: { name: FIRST_NAME, members: { create: { userId } } },
      select: { id: true, name: true },
    });
  });
}
