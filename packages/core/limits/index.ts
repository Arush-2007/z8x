/**
 * Every limit on the platform. Add a limit as one entry here, and read it where
 * a webhook arrives, a run starts or an app is called. The numbers are starting
 * guesses.
 */
export const limits = {
  runsAtOncePerWorkspace: 5,
  runsAtOncePerWorker: 20,
  runsAtOncePerWorkflow: 1,
  /** The keys are the plans that `workspaces.plan` can hold. */
  runsPerMonth: { basic: 1_000, paid: 10_000 },
  /** Above this, the sender hears “try later”. */
  webhooksPerMinutePerAddress: 60,
  stepsPerRun: 5_000,
  /** Time spent working. Waiting for a date or a person does not count. */
  activeMinutesPerRun: 30,
  /** How often a step, or one item it sends, is tried when something passing goes wrong. */
  triesPerStep: 5,
  /** A run whose worker dies this many times without any progress has failed. */
  crashesPerRun: 5,
  /** After this many, the workflow pauses and its owner gets an email. */
  failuresInARowBeforePause: 10,
  /** How many times workflows may start each other before it stops. */
  roundsOfWorkflowsStartingWorkflows: 3,
} as const satisfies Limits;

export type Plan = "basic" | "paid";

interface Limits {
  runsAtOncePerWorkspace: number;
  runsAtOncePerWorker: number;
  runsAtOncePerWorkflow: number;
  runsPerMonth: Record<Plan, number>;
  webhooksPerMinutePerAddress: number;
  stepsPerRun: number;
  activeMinutesPerRun: number;
  triesPerStep: number;
  crashesPerRun: number;
  failuresInARowBeforePause: number;
  roundsOfWorkflowsStartingWorkflows: number;
}
