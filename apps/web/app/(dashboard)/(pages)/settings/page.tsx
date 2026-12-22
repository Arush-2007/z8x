import { requireWorkspace } from "../../../../auth/workspace";
import { PageTitle } from "../../../../components/page-title";

export default async function SettingsPage() {
  await requireWorkspace();
  return <PageTitle>Settings</PageTitle>;
}
