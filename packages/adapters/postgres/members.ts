import type { Database } from "./client";

/** A person in a workspace. */
interface Member {
  workspaceId: string;
  userId: string;
}

/** Whether this person gets an email when a workflow has a problem. */
export async function readFailureEmails(
  database: Database,
  { workspaceId, userId }: Member,
): Promise<boolean> {
  const { failureEmails } = await database.member.findUniqueOrThrow({
    where: { workspaceId_userId: { workspaceId, userId } },
    select: { failureEmails: true },
  });
  return failureEmails;
}

export async function saveFailureEmails(
  database: Database,
  { workspaceId, userId }: Member,
  failureEmails: boolean,
): Promise<void> {
  await database.member.update({
    where: { workspaceId_userId: { workspaceId, userId } },
    data: { failureEmails },
  });
}

/** What the profile page shows about the person who opens it. */
export interface Profile {
  createdAt: Date;
  emailVerified: boolean;
  /** False for somebody who only ever signed in with Google or GitHub. */
  hasPassword: boolean;
  sessions: SignedIn[];
}

/** A device that is signed in. Without its token, which would let others in. */
export interface SignedIn {
  id: string;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: Date;
}

/** The newest session comes first. */
export async function readProfile(
  database: Database,
  userId: string,
): Promise<Profile> {
  const { accounts, ...profile } = await database.user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      createdAt: true,
      emailVerified: true,
      accounts: {
        where: { password: { not: null } },
        select: { id: true },
        take: 1,
      },
      sessions: {
        where: { expiresAt: { gt: new Date() } },
        select: { id: true, ipAddress: true, userAgent: true, createdAt: true },
        orderBy: { createdAt: "desc" },
      },
    },
  });
  return { ...profile, hasPassword: accounts.length > 0 };
}

/** Signs one device out. It does nothing when the session is somebody else's. */
export async function endSession(
  database: Database,
  { userId, sessionId }: { userId: string; sessionId: string },
): Promise<void> {
  await database.session.deleteMany({ where: { id: sessionId, userId } });
}

/** Signs out every device but the one that asks. */
export async function endOtherSessions(
  database: Database,
  { userId, keepId }: { userId: string; keepId: string },
): Promise<void> {
  await database.session.deleteMany({
    where: { userId, id: { not: keepId } },
  });
}
