import { requireWorkspace } from "../../../../auth/workspace";
import { PageTitle } from "../../../../components/page-title";

export default async function ExecutionsPage() {
  await requireWorkspace();
  return <PageTitle>Executions</PageTitle>;
}
