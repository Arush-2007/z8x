/** The engine names steps by their ids in its messages, and people know only names. */
export const withNames = (
  message: string,
  { steps }: { steps: { id: string; name: string }[] },
) =>
  steps.reduce(
    (text, { id, name }) => text.replaceAll(`“${id}”`, `“${name}”`),
    message,
  );
