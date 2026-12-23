/** The base of every failure the engine knows how to handle. */
export abstract class NodeError extends Error {
  override get name() {
    return this.constructor.name;
  }
}

/** The app asked us to slow down. The engine tries again after the delay. */
export class BusyError extends NodeError {
  constructor(
    message: string,
    readonly retryAfterMs: number,
  ) {
    super(message);
  }
}

/**
 * The app no longer accepts the sign-in, and has done nothing. The engine renews
 * the connection once and tries again. If that fails too, the run pauses and the
 * owner is told.
 */
export class SignInExpiredError extends NodeError {}

/**
 * Something passing went wrong, so trying again may work. A `write` may throw
 * this only when it is certain that nothing was sent or changed.
 */
export class TemporaryError extends NodeError {}

/** Trying again cannot help, such as a wrong setting. The step fails at once. */
export class PermanentError extends NodeError {}

/**
 * The answer is larger than we take in. Asking for less at a time may help. After
 * a `write` it says nothing about whether the app did what it was asked.
 */
export class AnswerTooLargeError extends PermanentError {}

/** The request may have arrived, but no answer came back, such as a timeout. */
export class NoAnswerError extends NodeError {}

export type Failure =
  | { kind: "busy"; retryAfterMs: number }
  | { kind: "sign-in-expired" }
  | { kind: "temporary" }
  | { kind: "permanent" }
  /** Only for a `write`: it may or may not have happened. See `ifUnsure`. */
  | { kind: "unknown" };

/** Decides how the engine handles an error. The same rules hold for every node. */
export function failureOf(
  error: unknown,
  sideEffect: "none" | "read" | "paid" | "write",
): Failure {
  if (error instanceof BusyError) {
    return { kind: "busy", retryAfterMs: error.retryAfterMs };
  }
  if (error instanceof SignInExpiredError) return { kind: "sign-in-expired" };
  if (error instanceof TemporaryError) return { kind: "temporary" };
  if (error instanceof NoAnswerError || isTimeout(error)) {
    return { kind: sideEffect === "write" ? "unknown" : "temporary" };
  }
  if (error instanceof AnswerTooLargeError && sideEffect === "write") {
    return { kind: "unknown" };
  }
  return { kind: "permanent" };
}

/** `AbortSignal.timeout` throws a plain error with this name. */
function isTimeout(error: unknown): boolean {
  return error instanceof Error && error.name === "TimeoutError";
}
