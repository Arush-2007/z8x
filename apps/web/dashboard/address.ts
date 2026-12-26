/** The address of the dashboard of a workflow. */
export const dashboardOf = (workflowId: string) =>
  `/workflows/${workflowId}/dashboard`;

const PERIOD = ["period", "from", "to"];

/** Another page about the same workflow, for the same days. */
export function withPeriod(address: string, now: URLSearchParams): string {
  const query = new URLSearchParams(
    [...now].filter(([name]) => PERIOD.includes(name)),
  );
  return query.size > 0 ? `${address}?${query}` : address;
}

/**
 * The same page with some parts of its address changed. An empty value takes the
 * part away. All that a person has chosen stands in the address, so the way back
 * from a run finds the page as it was.
 */
export function changed(
  now: URLSearchParams | string,
  parts: Record<string, string | string[]>,
): string {
  const query = new URLSearchParams(now);
  for (const [name, value] of Object.entries(parts)) {
    query.delete(name);
    for (const one of [value].flat()) if (one) query.append(name, one);
  }
  return `?${query}`;
}
