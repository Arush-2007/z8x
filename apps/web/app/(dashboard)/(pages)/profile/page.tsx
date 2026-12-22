import { requireWorkspace } from "../../../../auth/workspace";
import { PageTitle } from "../../../../components/page-title";

export default async function ProfilePage() {
  await requireWorkspace();
  return <PageTitle>Profile</PageTitle>;
}
