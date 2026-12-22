import { CronExpressionParser } from "cron-parser";

/**
 * The first time after `after` that a schedule is due. Throws when the text is
 * not a five-field cron expression, when it never comes, such as 31 February, or
 * when the time zone does not exist. It is read in the workspace's time zone,
 * unless it names its own.
 *
 * Publishing, the trigger loop and later the editor's preview all use this, so
 * they cannot disagree about a time zone or a change of clocks.
 */
export function nextTime(
  { cron, timeZone: own }: { cron: string; timeZone?: string },
  workspaceTimeZone: string,
  after: Date,
): Date {
  const timeZone = own ?? workspaceTimeZone;
  // The parser also takes a sixth field for seconds, and fills in missing ones.
  if (cron.trim().split(/\s+/).length !== 5) {
    throw new Error("A schedule has five parts, such as “0 9 * * *”");
  }
  if (!isTimeZone(timeZone)) {
    throw new Error(`There is no time zone “${timeZone}”`);
  }
  return CronExpressionParser.parse(cron, { currentDate: after, tz: timeZone })
    .next()
    .toDate();
}

export function isTimeZone(name: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: name });
    return name !== "";
  } catch {
    return false;
  }
}
