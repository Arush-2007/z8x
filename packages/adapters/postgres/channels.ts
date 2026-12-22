/**
 * The `NOTIFY` channel that wakes the run loop. Whatever adds a run, or makes a
 * waiting one due, sends on it in the same transaction. `RunStore.onWork` listens.
 */
export const WORK_CHANNEL = "z8x_work";
