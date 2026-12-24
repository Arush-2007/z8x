import { type Plan, planNames } from "@z8x/core/limits";
import { CreditCardIcon } from "lucide-react";
import Link from "next/link";
import { SectionCard } from "../account/section-card";
import { Button } from "../components/ui/button";
import { PLAN_PAGE } from "./plan-page";

/** In Settings, the way to the page about the plan. */
export const PlanLinkCard = ({ plan }: { plan: Plan }) => (
  <SectionCard
    icon={CreditCardIcon}
    title="Plan"
    description="What your plan has, how much of it you have used, and your payments."
  >
    <div className="flex items-center justify-between gap-4">
      <p className="text-sm font-medium">{planNames[plan]}</p>
      <Button variant="outline" asChild>
        <Link href={PLAN_PAGE}>See your plan</Link>
      </Button>
    </div>
  </SectionCard>
);
