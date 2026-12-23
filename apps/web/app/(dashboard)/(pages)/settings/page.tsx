import {
  readFailureEmails,
  readWorkspaceSettings,
} from "@z8x/adapters/postgres";
import { NotificationsCard } from "../../../../account/notifications-card";
import { timeZones } from "../../../../account/time-zones";
import { WorkspaceCard } from "../../../../account/workspace-card";
import { requireWorkspace } from "../../../../auth/workspace";
import { database } from "../../../../database";

export default async function SettingsPage() {
  const { user, workspace } = await requireWorkspace();
  const [settings, failureEmails] = await Promise.all([
    readWorkspaceSettings(database(), workspace.id),
    readFailureEmails(database(), {
      workspaceId: workspace.id,
      userId: user.id,
    }),
  ]);
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <h1 className="sr-only">Settings</h1>
      <WorkspaceCard {...settings} timeZones={timeZones(settings.timeZone)} />
      <NotificationsCard isOn={failureEmails} />
    </div>
  );
}
