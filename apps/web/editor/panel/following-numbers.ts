/** What comes after a first number, such as `0002` and `0003` after `0001`. */
export function followingNumbers(first: string, count = 2): string[] {
  const text = first.trim();
  if (!/^\d{1,15}$/.test(text)) return [];
  return Array.from({ length: count }, (_, index) =>
    String(Number(text) + index + 1).padStart(text.length, "0"),
  );
}
