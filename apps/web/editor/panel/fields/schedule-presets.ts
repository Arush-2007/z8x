/** The choices of the schedule field, and the cron text that each one makes. */
export type SchedulePreset =
  | { kind: "hourly"; minute: number }
  | { kind: "daily"; hour: number; minute: number }
  | { kind: "weekly"; weekday: number; hour: number; minute: number }
  | { kind: "custom"; cron: string };

export const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

/** Any other zone can still be saved. This is only what the list offers. */
export const COMMON_TIMEZONES = [
  "UTC",
  "America/Los_Angeles",
  "America/Denver",
  "America/Chicago",
  "America/New_York",
  "America/Sao_Paulo",
  "Europe/London",
  "Europe/Paris",
  "Europe/Berlin",
  "Europe/Moscow",
  "Asia/Dubai",
  "Asia/Kolkata",
  "Asia/Singapore",
  "Asia/Shanghai",
  "Asia/Tokyo",
  "Australia/Sydney",
  "Pacific/Auckland",
] as const;

/** The nearest number that is allowed. */
export const within = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, Math.trunc(value) || 0));

export function buildCron(preset: SchedulePreset): string {
  if (preset.kind === "custom") return preset.cron.trim();
  const minute = within(preset.minute, 0, 59);
  if (preset.kind === "hourly") return `${minute} * * * *`;
  const hour = within(preset.hour, 0, 23);
  return preset.kind === "daily"
    ? `${minute} ${hour} * * *`
    : `${minute} ${hour} * * ${within(preset.weekday, 0, 6)}`;
}

/**
 * The opposite. A cron text that no choice makes is a custom one, also when its
 * numbers are too large, so that the field shows exactly what is saved.
 */
export function cronToPreset(cron: string): SchedulePreset {
  const custom: SchedulePreset = { kind: "custom", cron: cron.trim() };
  const [, minute, hour, weekday] =
    /^(\d+) (\d+|\*) \* \* (\d+|\*)$/.exec(custom.cron) ?? [];
  const [m, h, d] = [Number(minute), Number(hour), Number(weekday)];
  const preset: SchedulePreset =
    hour === "*"
      ? { kind: "hourly", minute: m }
      : weekday === "*"
        ? { kind: "daily", hour: h, minute: m }
        : { kind: "weekly", weekday: d, hour: h, minute: m };
  return buildCron(preset) === custom.cron ? preset : custom;
}
