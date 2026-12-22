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
  /** A larger webhook is refused. */
  webhookBodyBytes: 1_000_000,
  /** Looks at watched resources, such as spreadsheets. Apart from the runs above. */
  checksAtOncePerWorker: 5,
  checksAtOncePerConnection: 2,
  /** A longer look is given up and tried again later. */
  secondsPerCheck: 60,
  minutesBetweenChecks: { basic: 5, paid: 1 },
  stepsPerRun: 5_000,
  /** Time spent working. Waiting for a date or a person does not count. */
  activeMinutesPerRun: 30,
  /** After this many, the workflow pauses and its owner gets an email. */
  failuresInARowBeforePause: 10,
  /** How many times workflows may start each other before it stops. */
  roundsOfWorkflowsStartingWorkflows: 3,
} as const satisfies Limits;

export type Plan = "basic" | "paid";

/** The plan as `workspaces.plan` stores it. An unknown one counts as the smallest. */
export function planOf(saved: string): Plan {
  return Object.hasOwn(limits.runsPerMonth, saved) ? (saved as Plan) : "basic";
}

interface Limits {
  runsAtOncePerWorkspace: number;
  runsAtOncePerWorker: number;
  runsAtOncePerWorkflow: number;
  runsPerMonth: Record<Plan, number>;
  webhooksPerMinutePerAddress: number;
  webhookBodyBytes: number;
  checksAtOncePerWorker: number;
  checksAtOncePerConnection: number;
  secondsPerCheck: number;
  minutesBetweenChecks: Record<Plan, number>;
  stepsPerRun: number;
  activeMinutesPerRun: number;
  failuresInARowBeforePause: number;
  roundsOfWorkflowsStartingWorkflows: number;
}
