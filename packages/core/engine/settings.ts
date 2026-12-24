import { limits } from "../limits";

/** How the engine paces itself. Tests make these shorter. */
export interface EngineSettings {
  runsAtOncePerWorker: number;
  runsAtOncePerWorkspace: number;
  runsAtOncePerWorkflow: number;
  /** Without a save for this long, another worker may take the run. */
  claimForMs: number;
  /** The longest time between two saves, and so between two renewals. */
  saveEveryMs: number;
  /** How often to look for due runs when nothing wakes the loop. */
  lookEveryMs: number;
  /** A retry that is further away than this frees the worker. */
  longestWaitInPlaceMs: number;
  /** The delay before the first retry. Each later one is five times longer. */
  firstRetryMs: number;
  stepsPerRun: number;
  activeMsPerRun: number;
  megabytesOfResultsPerRun: number;
  triesPerStep: number;
  crashesPerRun: number;
}

export const defaultSettings: EngineSettings = {
  runsAtOncePerWorker: limits.runsAtOncePerWorker,
  runsAtOncePerWorkspace: limits.runsAtOncePerWorkspace,
  runsAtOncePerWorkflow: limits.runsAtOncePerWorkflow,
  claimForMs: 30_000,
  saveEveryMs: 1_000,
  lookEveryMs: 1_000,
  longestWaitInPlaceMs: 10_000,
  firstRetryMs: 2_000,
  stepsPerRun: limits.stepsPerRun,
  activeMsPerRun: limits.activeMinutesPerRun * 60_000,
  megabytesOfResultsPerRun: limits.megabytesOfResultsPerRun,
  triesPerStep: limits.triesPerStep,
  crashesPerRun: limits.crashesPerRun,
};
