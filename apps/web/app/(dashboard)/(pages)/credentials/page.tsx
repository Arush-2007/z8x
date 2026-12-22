import { requireWorkspace } from "../../../../auth/workspace";
import { PageTitle } from "../../../../components/page-title";

export default async function CredentialsPage() {
  await requireWorkspace();
  return <PageTitle>Credentials</PageTitle>;
}
