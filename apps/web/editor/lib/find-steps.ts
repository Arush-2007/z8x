/**
 * The steps whose name or kind has all the words that somebody typed. Those that
 * have them in their name come first, and otherwise the order stays.
 */
export function findSteps<Step extends { name: string; kind: string }>(
  steps: Step[],
  search: string,
): Step[] {
  // People may also type the name as references have it.
  const words = search
    .toLowerCase()
    .split(/[\s_]+/)
    .filter(Boolean);
  const hasAll = (text: string) =>
    words.every((word) => text.toLowerCase().includes(word));
  const byName = steps.filter(({ name }) => hasAll(name));
  const others = steps.filter(
    (step) => !byName.includes(step) && hasAll(`${step.name} ${step.kind}`),
  );
  return [...byName, ...others];
}
