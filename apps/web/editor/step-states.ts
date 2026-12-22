/** How a step is drawn while and after its workflow runs. */
export type StepState =
  "initial" | "loading" | "success" | "error" | "skipped" | "waiting";

/** By step id. A step that is missing is `initial`. */
export type StepStates = Readonly<Record<string, StepState>>;
