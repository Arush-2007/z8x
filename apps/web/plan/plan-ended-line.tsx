"use client";

import type { Plan } from "@z8x/core/limits";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { PLAN_PAGE } from "./plan-page";

/**
 * Stands above every page once the plan has ended. The layout around it is not
 * read again when somebody goes to another page, so it looks at the time itself.
 * Once it is shown, it reads the page again whenever the person comes back to it,
 * because they may have paid in the meantime.
 */
export function PlanEndedLine({
  plan,
  paidUntil,
}: {
  plan: Plan;
  paidUntil: Date | null;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const hasEnded = paidUntil !== null && paidUntil.getTime() <= Date.now();
  useEffect(() => {
    if (!hasEnded) return;
    const readAgain = () => router.refresh();
    window.addEventListener("focus", readAgain);
    return () => window.removeEventListener("focus", readAgain);
  }, [hasEnded, router]);
  if (!hasEnded) return null;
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
