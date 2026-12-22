import { readProfile } from "@z8x/adapters/postgres";
import { format, formatDistanceToNow } from "date-fns";
import { AccountCard } from "../../../../account/account-card";
import { deviceName } from "../../../../account/device";
import { NewEmailMessage } from "../../../../account/new-email-message";
import { ProfileHeader } from "../../../../account/profile-header";
import { SessionsCard } from "../../../../account/sessions-card";
import { requireWorkspace } from "../../../../auth/workspace";
import { database } from "../../../../database";

export default async function ProfilePage({
  searchParams,
}: PageProps<"/profile">) {
  const { user, sessionId } = await requireWorkspace();
  const [profile, { newEmail, error }] = await Promise.all([
    readProfile(database(), user.id),
    searchParams,
  ]);
  const sessions = profile.sessions.map((session) => ({
    id: session.id,
    device: deviceName(session.userAgent),
    ipAddress: session.ipAddress,
    signedIn: formatDistanceToNow(session.createdAt, { addSuffix: true }),
    isThisDevice: session.id === sessionId,
  }));
  sessions.sort((a, b) => Number(b.isThisDevice) - Number(a.isThisDevice));
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      {newEmail !== undefined && (
        <NewEmailMessage
          result={
            error ? "failed" : newEmail === user.email ? "changed" : "approved"
          }
        />
      )}
      <ProfileHeader
        person={user}
        isConfirmed={profile.emailVerified}
        memberSince={format(profile.createdAt, "d MMMM yyyy")}
      />
      <AccountCard
        id={user.id}
        email={user.email}
        hasPassword={profile.hasPassword}
      />
      <SessionsCard sessions={sessions} />
    </div>
  );
}
