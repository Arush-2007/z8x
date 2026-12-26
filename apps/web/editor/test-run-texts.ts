import type { startTestRun } from "@z8x/adapters/postgres";
import { limits } from "@z8x/core/limits";

/** Every answer of `startTestRun` that starts nothing and has no list of its own. */
type NotStarted = Exclude<
  NonNullable<Awaited<ReturnType<typeof startTestRun>>>["result"],
  "started" | "outdated" | "refused"
>;

/** What the editor says when “Execute workflow” started nothing. */
export const TEST_RUN_TEXTS: Record<NotStarted, string> = {
  "limit-reached":
    "This workspace has used up its runs of this month, so the workflow was not started.",
  "test-limit-reached": `This workspace has used up its ${limits.testRunsPerMonth} test runs of this month, so the workflow was not started. If you publish it, it runs as usual.`,
  "plan-ended":
    "Your plan has ended, so the workflow was not started. You find the plans in Settings.",
  "not-in-plan":
    "This workflow uses AI, which is not in your plan, so it was not started. You find the plans in Settings.",
  closed: "This workflow was closed, so it cannot run any more.",
  "no-manual-trigger":
    "Only a workflow with a manual trigger can be started here. Add one from the list of nodes.",
};
