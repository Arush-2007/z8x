/**
 * The tables behind triggers: due schedules, checks, `own_changes` and new runs.
 * The trigger loop and the webhook intake reach them only through this.
 *
 * Empty until the triggers are built.
 */
// biome-ignore lint/suspicious/noEmptyInterface: the triggers session fills it in
export interface TriggerStore {}
