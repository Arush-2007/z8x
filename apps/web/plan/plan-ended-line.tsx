"use client";

import type { Plan } from "@z8x/core/limits";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { PLAN_PAGE } from "./plan-page";

/**
 * Stands above every page once the plan has ended. The layout around it is not
 * read again when somebody goes to another page, so it looks at the time itself.
 */
export function PlanEndedLine({
  plan,
  paidUntil,
}: {
  plan: Plan;
  paidUntil: Date | null;
}) {
  const pathname = usePathname();
  if (!paidUntil || paidUntil.getTime() > Date.now()) return null;
  return (
    <div
      role="status"
      className="shrink-0 border-b border-amber-500/40 bg-amber-500/15 px-4 py-2 text-center text-sm"
    >
      {plan === "trial" ? "Your free trial has ended." : "Your plan has ended."}{" "}
      Your workflows do not start and cannot be tried out, and runs that wait
      are held.{" "}
      {pathname !== PLAN_PAGE && (
        <Link href={PLAN_PAGE} className="font-medium underline">
          {plan === "trial" ? "Choose a plan" : "See your plan"}
        </Link>
      )}
    </div>
  );
}
