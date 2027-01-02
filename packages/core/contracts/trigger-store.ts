import type { SavedError } from "./items";
import type { Json, JsonObject } from "./json";

/** One trigger as saved when its workflow was published. */
export interface SavedTrigger {
  id: string;
  workspaceId: string;
  workflowId: string;
  /** The node's type and version. */
  type: string;
  version: number;
  /** With the workflow's own inputs filled in. */
  settings: JsonObject;
}

/** A run that a trigger asks for. The store takes the rest from the trigger. */
export interface WantedRun {
  triggerId: string;
  items: JsonObject[];
  /** Begins with the trigger's id. A second run with the same key is not added. */
  duplicateKey: string;
  /** How many rounds of workflows starting workflows led here. */
  depth: number;
}

export interface WebhookTrigger extends SavedTrigger {
  /**
   * False while a person has paused the workflow, so what arrives is ignored. One
   * that is stopped for another reason keeps its events.
   */
  active: boolean;
}

export type WebhookAnswer =
  | "started"
  /** Saved until a person starts or discards it, because the workflow is stopped. */
  | "kept"
  /** The same event started a run before. */
  | "duplicate"
  /** More than the address may receive in a minute. Nothing was saved. */
  | "too-many"
  /** The workflow is stopped, and too many events are kept already. */
  | "full"
  /** Paused by a person. */
  | "ignored";

export interface DueSchedule extends SavedTrigger {
  dueAt: Date;
  /** The workspace's own. */
  timeZone: string;
}

/** Proof that a worker holds a check. A later claim has another `expiresAt`. */
export interface CheckClaim {
  workspaceId: string;
  checkId: string;
  workerId: string;
  expiresAt: Date;
  /** When this look began, by the database's clock. */
  claimedAt: Date;
}

export interface ClaimedCheck extends CheckClaim {
  connectionId: string;
  app: string;
  resource: string;
  /** What was last seen, or null before the first look. */
  snapshot: Json;
  /** When the last successful look began. Null before the first one. */
  lookedAt: Date | null;
  /** How many looks have failed in a row. */
  failures: number;
  /** The plan of the workspace, which decides how often to look. */
  plan: string;
  /** Calls it takes to look once at everything the connection watches. */
  callsPerRound: number;
  /** Every trigger watching the resource whose events are started or kept. */
  watchers: SavedTrigger[];
}

/** What a workflow wrote to a resource that triggers may watch. */
export interface OwnChange {
  workflowId: string;
  place: string;
  value: Json;
  depth: number;
}

/** A run that ended long ago. */
export interface OldRun {
  workspaceId: string;
  runId: string;
  finishedAt: Date;
  /**
   * The run and all that was made from it, by splits or because a person repeated
   * it. They need each other, so they are deleted together, in this order. Null
   * while one of them has not ended long enough ago.
   */
  family: string[] | null;
}

/** A run that was deleted with its workflow, and may have left files. */
export interface DeletedRun {
  id: string;
  workspaceId: string;
  runId: string;
}

export interface Health {
  /** Null when no worker has ever run. */
  secondsSinceWorkerWasAlive: number | null;
  /** Runs that waited too long although no limit held them back. */
  runsLeftWaiting: number;
}

/**
 * The tables behind triggers: due schedules, checks, `own_changes` and new runs.
 * The trigger loop, the webhook intake and the health address reach them only
 * through this.
 *
 * Every method that adds runs counts them in `usage` and wakes the run loop, all
 * in one statement. A workflow may be stopped: a person or ten failures paused it,
 * its workspace has expired, or the plan's runs of this month are used up. A
 * webhook or a change of a resource is then kept, unless a person paused the
 * workflow. A schedule is no event, so its missed time is skipped.
 */
export interface TriggerStore {
  /** Finds a trigger by the last part of its address. */
  findWebhook(token: string): Promise<WebhookTrigger | null>;

  /** Counts the request for the limit per address, and adds or keeps its run. */
  startFromWebhook(
    trigger: { workspaceId: string; id: string },
    run: WantedRun,
  ): Promise<WebhookAnswer>;

  /**
   * Schedules whose time has come, the oldest first. It includes paused ones, so
   * that their next time moves on and they do not start late when resumed.
   */
  dueSchedules(atMost: number): Promise<DueSchedule[]>;

  /**
   * Moves each schedule to its next time and adds its run, or no run when `run`
   * is null or the workflow is stopped. Skips one that another worker has moved,
   * or is moving, and one whose workspace has another time zone by now.
   */
  startSchedules(
    schedules: {
      triggerId: string;
      dueAt: Date;
      /** The one that `nextRunAt` was worked out in. */
      timeZone: string;
      nextRunAt: Date;
      run: WantedRun | null;
    }[],
  ): Promise<void>;

  /**
   * Takes the next checks that are due. One whose workflows were all paused by a
   * person, or whose workspace expired too long ago, is not taken. It forgets what
   * it saw, so changes made meanwhile start nothing.
   */
  claimChecks(request: {
    workerId: string;
    atMost: number;
    atMostPerConnection: number;
    claimForMs: number;
  }): Promise<ClaimedCheck[]>;

  /** Changes that workflows made to these places since then. */
  ownChanges(query: {
    workspaceId: string;
    resource: string;
    places: string[];
    since: Date;
  }): Promise<OwnChange[]>;

  /**
   * The writes that runs of the workspace are sending right now to the app of
   * this connection. A text names each of them, and stays the same until its
   * outcome is saved. What it changed is in `ownChanges` from then on.
   */
  sendsUnderWay(query: {
    workspaceId: string;
    connectionId: string;
  }): Promise<string[]>;

  /**
   * Ends a check: saves what was seen and adds or keeps the runs in one statement.
   * Returns false when another worker holds the check now. Nothing was saved then.
   *
   * When a workflow was published during the look, the next one follows at once
   * and not after `nextCheckInMs`, because this one did not know its triggers.
   * The same holds for `failCheck`.
   */
  saveCheck(
    claim: CheckClaim,
    result: {
      /** Undefined when nothing changed, so a large snapshot is not written again. */
      snapshot: Json | undefined;
      /** What a person should know although the look worked, or null. */
      problem: SavedError | null;
      /** How many calls to the app this look took. */
      calls: number;
      nextCheckInMs: number;
      runs: WantedRun[];
      /** Triggers that did not start, because workflows kept starting each other. */
      stoppedLoops: string[];
    },
  ): Promise<boolean>;

  /** Ends a check that failed. What was last seen stays. */
  failCheck(
    claim: CheckClaim,
    failure: { error: SavedError; nextCheckInMs: number },
  ): Promise<void>;

  /** Hands checks back unfinished, so another worker can take them at once. */
  releaseChecks(claims: CheckClaim[]): Promise<void>;

  /** Notes that this worker is alive. */
  workerAlive(workerId: string): Promise<void>;

  /**
   * Deletes old workers, old `own_changes`, old tries to sign in, events that
   * were kept too long, and checks that nothing watches.
   */
  removeOld(): Promise<void>;

  /**
   * Runs from the months that are not kept any more, the oldest first. The ones
   * that were made from another run are in its `family`.
   *
   * @param after the last one of the look before
   */
  oldRuns(look: { after: OldRun | null; atMost: number }): Promise<OldRun[]>;

  /** Deletes runs with their steps. */
  deleteRuns(runIds: string[]): Promise<void>;

  /**
   * Runs that were deleted with their workflow, once no worker can save files for
   * them any more.
   *
   * @param after the last one of the look before
   */
  deletedRuns(look: {
    after: DeletedRun | null;
    atMost: number;
  }): Promise<DeletedRun[]>;

  /** Forgets runs whose files are removed. */
  forgetDeletedRuns(ids: string[]): Promise<void>;

  health(options: { waitingTooLongMs: number }): Promise<Health>;
}
