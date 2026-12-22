/** Postgres keeps revisions as `integer`, and throws at any other number. */
export const isRevision = (value: unknown): value is number =>
  Number.isInteger(value) && Number(value) >= 0 && Number(value) <= 2147483647;
