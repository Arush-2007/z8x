/**
 * The numbered steps at the beginning of a script, such as
 * `// 1. Open the menu`. The panel shows them as a list, so that nobody has to
 * read the script to know what to do with it.
 */
export function stepsIn(text: string): string[] {
  const [comment = ""] = /^(?:(?:\/\/|#).*\n?)*/.exec(text) ?? [];
  return [...comment.matchAll(/^(?:\/\/|#) *\d+\. +(.+)$/gm)].map(
    ([, step = ""]) => step,
  );
}
