/** More would not fit beside the button. */
const MOST_LISTED = 6;

/** How to try a workflow that “Test workflow” cannot start. */
export const NeedsEvent = ({
  step,
  trigger,
}: {
  step: string;
  trigger: string;
}) => (
  <p className="floating-bar test-hint">
    “{step}” uses data from “{trigger}”, which a manual trigger does not have.
    To try this workflow, take away the manual trigger, publish it and send a
    real event, or run an earlier run again in Executions.
  </p>
);

/** Why “Test workflow” does not do anything yet. */
export function ToFinish({ problems }: { problems: string[] }) {
  const messages = [...new Set(problems)];
  return (
    <>
      <p className="font-medium">Finish configuring before running:</p>
      <ul className="mt-1 list-disc pl-4 text-left">
        {messages.slice(0, MOST_LISTED).map((message) => (
          <li key={message}>{message}</li>
        ))}
        {messages.length > MOST_LISTED && (
          <li>{messages.length - MOST_LISTED} more</li>
        )}
      </ul>
    </>
  );
}
