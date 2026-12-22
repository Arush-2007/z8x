/** What is wrong with a field, below it. */
export function Messages({
  id,
  messages,
}: {
  id?: string;
  messages: string[];
}) {
  if (messages.length === 0) return null;
  return (
    <div id={id} className="space-y-1">
      {messages.map((message) => (
        <p
          key={message}
          data-slot="form-message"
          className="text-destructive text-sm"
        >
          {message}
        </p>
      ))}
    </div>
  );
}
