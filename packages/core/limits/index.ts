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
  runsPerMonth: {
    trial: 1_000,
    basic: 1_000,
    "ai-own-key": 5_000,
    "ai-included": 5_000,
  },
  /**
   * Runs of a draft, in every plan. They do not count toward the runs above, and
   * without a limit nobody would need those.
   */
  testRunsPerMonth: 500,
  /** Whether a workflow with an AI step can be published and tried out. */
  hasAiSteps: {
    trial: true,
    basic: false,
    "ai-own-key": true,
    "ai-included": true,
  },
  /**
   * AI that we pay for. Nothing reads this yet: every AI step uses the customer's
   * own key.
   */
  aiRupeesPerMonth: {
    trial: 50,
    basic: 0,
    "ai-own-key": 0,
    "ai-included": 300,
  },
  daysOfTrial: 14,
  /**
   * A plan goes on for as long after its paid month, so that one failed payment
   * does not stop a workflow at once.
   */
  daysOfGrace: 4,
  /** Events that arrive while a workflow is stopped. Later ones are not kept. */
  keptEventsPerWorkflow: 1_000,
  /** An unpaid workspace's resources are watched for as long. */
  daysEventsAreKept: 30,
  /**
   * The runs that ended in this month stay, and those of as many months before
   * it. A run stays longer while another one still needs it.
   */
  monthsRunsAreKept: 1,
  /** From this day on, the owner hears that the month before will be deleted. */
  dayOfDeletingEmail: 25,
  /** Packed. Excel itself opens hardly any that is larger. */
  spreadsheetBytes: 100_000_000,
  hoursSpreadsheetsAreKept: 24,
  /** What the dashboards show, counted from the end of each run. */
  daysHistoryIsKept: 365,
  /** Above this, the sender hears “try later”. */
  webhooksPerMinutePerAddress: 60,
  /** A larger webhook is refused. */
  webhookBodyBytes: 1_000_000,
  /** Looks at watched resources, such as spreadsheets. Apart from the runs above. */
  checksAtOncePerWorker: 5,
  checksAtOncePerConnection: 2,
  /** A longer look is given up and tried again later. */
  secondsPerCheck: 60,
  /**
   * Looks at a table for the settings panel, such as at the columns of a tab.
   * After this many seconds, the person hears that it did not work.
   */
  tablesReadAtOncePerWorker: 10,
  tablesAskedAtOncePerWorkspace: 10,
  secondsPerTable: 15,
  minutesBetweenChecks: {
    trial: 5,
    basic: 5,
    "ai-own-key": 1,
    "ai-included": 1,
  },
  /** Also how many runs one split may make. */
  stepsPerRun: 5_000,
  /** A split counts as one run of the month for each hundred items. */
  splitItemsPerRun: 100,
  /** The longest that a step may wait, for a time or for a person. */
  daysPerWait: 365,
  /** Time spent working. Waiting for a date or a person does not count. */
  activeMinutesPerRun: 30,
  /**
   * What the steps of one run may give together, as far as later steps use it.
   * The worker holds it in memory, for up to `runsAtOncePerWorker` runs.
   */
  megabytesOfResultsPerRun: 50,
  /** How often a step, or one item it sends, is tried when something passing goes wrong. */
  triesPerStep: 5,
  /** A run whose worker dies this many times without any progress has failed. */
  crashesPerRun: 5,
  /** After this many, the workflow pauses and its owner gets an email. */
  failuresInARowBeforePause: 10,
  /** How many times workflows may start each other before it stops. */
  roundsOfWorkflowsStartingWorkflows: 3,
  /** Calls to an app with one connected account. `other` is every app not listed. */
  callsPerMinutePerConnection: { google: 60, other: 300 },
  /**
   * The part of those that looks at watched resources may use, so that steps
   * always have room. An account that watches more is looked at less often.
   */
  checkCallsPerMinutePerConnection: { google: 30, other: 150 },
  /**
   * Calls to an app with every account together. An app listed here counts reads
   * and writes apart, so it allows this many of each, and so does each account.
   */
  callsPerMinutePerApp: { google: 300 },
  /** In the watched tabs together. More is refused by the first look. */
  watchedCellsPerSpreadsheet: 200_000,
  /**
   * New rows that a step adds at once below every row that matches. They may match
   * the next time, and would then double each time.
   */
  rowsAddedPerStep: 1_000,
  /** For a request that does not set its own. */
  secondsPerWebRequest: 30,
  /** The longest that a request may set. */
  mostSecondsPerWebRequest: 120,
  /** Measured after unpacking, so a small file cannot unpack into a huge one. */
  megabytesPerWebAnswer: 5,
  redirectsPerWebRequest: 5,
  /** For one item of a Code step. */
  codeTimeoutMs: 1_000,
  codeMemoryMb: 64,
  /** What the code may return, as JSON. */
  megabytesPerCodeResult: 5,
  /** What finding and replacing in Format text may make of one text. */
  charactersPerFormattedText: 5_000_000,
  /**
   * For one answer of an AI. The tokens include what it thinks before it writes,
   * and three quarters of a word are about one token.
   */
  tokensPerAiAnswer: 16_000,
  secondsPerAiAnswer: 240,
  /** What an AI is asked, such as a whole web page by mistake. The customer pays. */
  charactersPerAiQuestion: 400_000,
  /** Items of one step that an AI answers at the same time. */
  aiAnswersAtOncePerStep: 5,
  /** For one field of a saved login. A web server takes headers of about 8,000. */
  charactersPerSecret: 8_000,
  /** A larger draft is not saved. Checking it takes longer with the square of its steps. */
  draft: { steps: 300, bytes: 1_000_000 },
  /** About the same workflow, or the same watched resource. */
  minutesBetweenEmails: 60,
  /** Emails about signing in, such as a new password, to one address. */
  accountEmailsPerHour: 5,
  /**
   * Requests from one internet address that make us send such an email, whoever it
   * is to: signing up, a new password, and the link once more. Each kind counts on
   * its own. After that, the visitor waits until an hour after the last one. An
   * office or a college can share one address.
   */
  accountEmailRequestsPerHourPerVisitor: 10,
  /**
   * Passwords tried for one email address, from wherever they come. After that,
   * none is looked at until the minutes since the first try are over. A browser
   * in which the person has signed in before, or chosen a new password, has as
   * many tries of its own.
   */
  signInTries: { atMost: 10, minutes: 15 },
  /** A look may fail this often before an email says so, if it may pass by itself. */
  failedLooksBeforeEmail: 3,
  /** The runs of a month that an email warns about, in percent of the plan. */
  usageWarningPercent: 80,
  daysOfWarningBeforePlanEnds: 3,
} as const satisfies Limits;

export type Plan = "trial" | "basic" | "ai-own-key" | "ai-included";

/** What people read. */
export const planNames: Readonly<Record<Plan, string>> = {
  trial: "Free trial",
  basic: "Basic",
  "ai-own-key": "AI, own key",
  "ai-included": "AI included",
};

/**
 * What a customer can choose. `ai-included` joins them once AI steps can use our
 * key. Until then it gives no more than `ai-own-key`.
 */
export const plansToChoose: readonly Plan[] = ["basic", "ai-own-key"];

/** The limit of one app, from a list that has an entry for every other one. */
export function limitOf<App extends string>(
  list: Readonly<Record<App | "other", number>>,
  app: string,
): number {
  return Object.hasOwn(list, app) ? list[app as App] : list.other;
}

/** The plan as `workspaces.plan` stores it. An unknown one counts as the smallest. */
export function planOf(saved: string): Plan {
  return Object.hasOwn(limits.runsPerMonth, saved) ? (saved as Plan) : "basic";
}

interface Limits {
  runsAtOncePerWorkspace: number;
  runsAtOncePerWorker: number;
  runsAtOncePerWorkflow: number;
  runsPerMonth: Record<Plan, number>;
  testRunsPerMonth: number;
  hasAiSteps: Record<Plan, boolean>;
  aiRupeesPerMonth: Record<Plan, number>;
  daysOfTrial: number;
  daysOfGrace: number;
  keptEventsPerWorkflow: number;
  daysEventsAreKept: number;
  monthsRunsAreKept: number;
  dayOfDeletingEmail: number;
  spreadsheetBytes: number;
  hoursSpreadsheetsAreKept: number;
  daysHistoryIsKept: number;
  webhooksPerMinutePerAddress: number;
  webhookBodyBytes: number;
  checksAtOncePerWorker: number;
  checksAtOncePerConnection: number;
  secondsPerCheck: number;
  tablesReadAtOncePerWorker: number;
  tablesAskedAtOncePerWorkspace: number;
  secondsPerTable: number;
  minutesBetweenChecks: Record<Plan, number>;
  stepsPerRun: number;
  splitItemsPerRun: number;
  daysPerWait: number;
  activeMinutesPerRun: number;
  megabytesOfResultsPerRun: number;
  triesPerStep: number;
  crashesPerRun: number;
  failuresInARowBeforePause: number;
  roundsOfWorkflowsStartingWorkflows: number;
  callsPerMinutePerConnection: Record<"google" | "other", number>;
  checkCallsPerMinutePerConnection: Record<"google" | "other", number>;
  callsPerMinutePerApp: Record<"google", number>;
  watchedCellsPerSpreadsheet: number;
  rowsAddedPerStep: number;
  secondsPerWebRequest: number;
  mostSecondsPerWebRequest: number;
  megabytesPerWebAnswer: number;
  redirectsPerWebRequest: number;
  codeTimeoutMs: number;
  codeMemoryMb: number;
  megabytesPerCodeResult: number;
  charactersPerFormattedText: number;
  tokensPerAiAnswer: number;
  secondsPerAiAnswer: number;
  charactersPerAiQuestion: number;
  aiAnswersAtOncePerStep: number;
  charactersPerSecret: number;
  draft: { steps: number; bytes: number };
  minutesBetweenEmails: number;
  accountEmailsPerHour: number;
  accountEmailRequestsPerHourPerVisitor: number;
  signInTries: { atMost: number; minutes: number };
  failedLooksBeforeEmail: number;
  usageWarningPercent: number;
  daysOfWarningBeforePlanEnds: number;
}
