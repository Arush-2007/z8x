/**
 * A duration as people read it: `340ms`, `1.2s`, `1m 5s`, `2h 5m`, `3d 4h`. A dash for one
 * that is not known.
 */
export function formatDuration(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms) || ms < 0) return "—";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  // Rounded first, so that 59.96 seconds become `1m` and not `60s`.
  const seconds = Number((ms / 1000).toFixed(1));
  if (seconds < 60) return `${seconds}s`;
  const whole = Math.round(ms / 1000);
  if (whole < 3600) return twoParts(whole, 60, "m", "s");
  if (whole < 48 * 3600) return twoParts(Math.round(whole / 60), 60, "h", "m");
  return twoParts(Math.round(whole / 3600), 24, "d", "h");
}

function twoParts(value: number, size: number, large: string, small: string) {
  const rest = value % size;
  const first = `${Math.floor(value / size)}${large}`;
  return rest === 0 ? first : `${first} ${rest}${small}`;
}
