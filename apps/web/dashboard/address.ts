/** The address of the dashboard of a workflow. */
export const dashboardOf = (workflowId: string) =>
  `/workflows/${workflowId}/dashboard`;

/** What the address of the page says besides the period. */
export type PageState = "show" | "page" | "open" | "way";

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
