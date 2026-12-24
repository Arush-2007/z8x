import type { listPayments, PlanUse } from "@z8x/adapters/postgres";
import { type Plan, planNames, plansToChoose } from "@z8x/core/limits";
import { CreditCardIcon, LayersIcon, ReceiptTextIcon } from "lucide-react";
import { SectionCard } from "../account/section-card";
import { Badge } from "../components/ui/badge";
import { cn } from "../lib/utils";
import {
  EVERY_PLAN,
  paymentTexts,
  planEndText,
  planFeatures,
  useTexts,
} from "./texts";

/** The plan of a workspace, the plans there are, and what was paid. */
export function PlanView({
  use,
  payments,
  howToPay,
}: {
  use: PlanUse;
  payments: Awaited<ReturnType<typeof listPayments>>;
  howToPay: string;
}) {
  const used = useTexts(use);
  const shown: Plan[] = plansToChoose.includes(use.plan)
    ? [...plansToChoose]
    : [use.plan, ...plansToChoose];
  return (
    <>
      <SectionCard
        icon={CreditCardIcon}
        title={planNames[use.plan]}
        description={planEndText(use)}
        className="space-y-3 text-sm"
      >
        <dl className="grid grid-cols-2 gap-4">
          <Amount name="Runs this month" value={used.runs} />
          <Amount name="Test runs this month" value={used.testRuns} />
        </dl>
        <p className="text-muted-foreground">{used.nextMonth}</p>
      </SectionCard>

      <SectionCard
        icon={LayersIcon}
        title="Plans"
        description={EVERY_PLAN}
        className="space-y-5 text-sm"
      >
        <ul
          className={cn(
            "grid gap-4",
            shown.length === 3 ? "md:grid-cols-3" : "md:grid-cols-2",
          )}
        >
          {shown.map((plan) => (
            <li
              key={plan}
              className={cn(
                "space-y-3 rounded-2xl border p-4",
                plan === use.plan && "border-primary",
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold">{planNames[plan]}</h3>
                {plan === use.plan && <Badge>Your plan</Badge>}
              </div>
              <ul className="space-y-1.5 text-muted-foreground">
                {planFeatures(plan).map((feature) => (
                  <li key={feature}>{feature}</li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
        <div className="space-y-1">
          <h3 className="font-medium">How to pay</h3>
          <p className="whitespace-pre-line text-muted-foreground">
            {howToPay}
          </p>
        </div>
      </SectionCard>

      <SectionCard
        icon={ReceiptTextIcon}
        title="Payments"
        description="What was paid for this workspace, the newest first."
        className="text-sm"
      >
        {payments.length === 0 ? (
          <p className="text-muted-foreground">Nothing was paid yet.</p>
        ) : (
          <ul className="divide-y">
            {payments.map((payment) => {
              const texts = paymentTexts(payment, use.timeZone);
              return (
                <li
                  key={payment.id}
                  className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0"
                >
                  <div>
                    <p className="font-medium">{texts.title}</p>
                    <p className="text-muted-foreground">{texts.paid}</p>
                  </div>
                  <p className="font-medium">{texts.amount}</p>
                </li>
              );
            })}
          </ul>
        )}
      </SectionCard>
    </>
  );
}

const Amount = ({ name, value }: { name: string; value: string }) => (
  <div>
    <dt className="text-muted-foreground">{name}</dt>
    <dd className="text-lg font-semibold">{value}</dd>
  </div>
);
