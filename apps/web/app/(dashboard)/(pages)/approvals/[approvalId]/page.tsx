import { readApproval } from "@z8x/adapters/postgres";
import { notFound } from "next/navigation";
import { ApprovalView } from "../../../../../approvals/approval-view";
import { requireWorkspace } from "../../../../../auth/workspace";
import { database } from "../../../../../database";

/** Only shows the question. A mail scanner that opens the link changes nothing. */
export default async function Page({
  params,
}: PageProps<"/approvals/[approvalId]">) {
  const { workspace } = await requireWorkspace();
  const { approvalId } = await params;
  const approval = await readApproval(database(), {
    workspaceId: workspace.id,
    approvalId,
  });
  if (!approval) notFound();
  return (
    <div className="mx-auto w-full max-w-3xl">
      <ApprovalView key={approval.id} approval={approval} />
    </div>
  );
}
