/** What is wrong with a field, for the pop-up of `HelpLayer`. It goes into `data-problem`. */
export const problemIn = (messages: string[]): string | undefined =>
  messages.join("\n") || undefined;

/**
 * The same for screen readers, which find it by its id. Others see it only in the
 * pop-up, and never in the panel itself.
 */
export function Messages({
  id,
  messages,
}: {
  id?: string;
  messages: string[];
}) {
  if (messages.length === 0) return null;
  return (
    <div id={id} className="sr-only">
      {messages.map((message) => (
        <p key={message} data-slot="form-message">
          {message}
        </p>
      ))}
    </div>
  );
}
