import { listPayments, readPlanUse } from "@z8x/adapters/postgres";
import { requireWorkspace } from "../../../../../auth/workspace";
import { database } from "../../../../../database";
import { PlanView } from "../../../../../plan/plan-view";
import { HOW_TO_PAY } from "../../../../../plan/texts";

const PAYMENTS_SHOWN = 24;

export default async function PlanPage() {
  const { workspace } = await requireWorkspace();
  const workspaceId = workspace.id;
  const [use, payments] = await Promise.all([
    readPlanUse(database(), { workspaceId }),
    listPayments(database(), { workspaceId, atMost: PAYMENTS_SHOWN }),
  ]);
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <h1 className="sr-only">Plan</h1>
      <PlanView
        use={use}
        payments={payments}
        // The owner's own words, which may hold an address or an account.
        howToPay={process.env.HOW_TO_PAY || HOW_TO_PAY}
      />
    </div>
  );
}
