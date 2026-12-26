/** What the list of workflows shows. */
export interface Asked {
  /** The closed ones, and not the others. */
  isClosed: boolean;
  search: string;
  page: number;
}

/** The address of the list. Of the current ones without a search it is the shortest. */
export function addressOfList({ isClosed, search, page }: Asked): string {
  const query = new URLSearchParams();
  if (isClosed) query.set("tab", "closed");
  if (search) query.set("search", search);
  if (page > 1) query.set("page", String(page));
  return query.size > 0 ? `/workflows?${query}` : "/workflows";
}

export const CLOSED_WORKFLOWS = addressOfList({
  isClosed: true,
  search: "",
  page: 1,
});
