import { chooseFileStore } from "@z8x/adapters";
import { deleteCustomer, readCustomerData } from "@z8x/adapters/postgres/owner";
import { planNames, planOf } from "@z8x/core/limits";
import {
  askWorkspace,
  confirm,
  runCommand,
  showTime,
  stateOf,
} from "./command";

/** `npm run customer:delete`: deletes a customer who asks for it, for good. */
await runCommand(async (terminal, database) => {
  const { say } = terminal;
  // Before anything else, so that wrong settings are not found out half-way.
  const files = chooseFileStore(process.env);
  const workspace = await askWorkspace(terminal, database);
  const { id: workspaceId, name, people, timeZone } = workspace;
  const data = await readCustomerData(database, { workspaceId });
  const count = (number: number, one: string) =>
    `${number.toLocaleString("en")} ${one}${number === 1 ? "" : "s"}`;

  say(`
${name} (${people.join(", ") || "nobody"})
  Plan:     ${stateOf(workspace, workspace)}
  Deletes:  ${[count(data.workflows, "workflow"), count(data.runs, "run"), count(data.connections, "connected account")].join(", ")}, and every file
  Sign-ins: ${data.people.join(", ") || "none"}`);
  const others = people.filter((person) => !data.people.includes(person));
  if (others.length > 0) {
    say(
      `  Note: ${others.join(", ")} can still sign in, because of another workspace.`,
    );
  }
  if (data.payments.length > 0) {
    say("  Payments, which go too. Copy them into your own books first:");
    for (const {
      paidAt,
      amountPaise,
      plan,
      reference,
      note,
    } of data.payments) {
      say(
        `    ${showTime(paidAt, timeZone)}: ₹${(amountPaise / 100).toLocaleString("en-IN")} for ${planNames[planOf(plan)]}, ${reference}${note ? `, ${note}` : ""}`,
      );
    }
  }
  const word = people[0] ?? name;
  say("\nNobody can undo this.");
  await confirm(terminal, `To delete it all, type ${word}`, word);

  say("Deleting. If a step is working now, this waits until it has ended.");
  await deleteCustomer(database, files, { workspaceId });
  say(
    `Deleted. Older backups still hold it, until they are deleted as well. If you ever put one of them back, delete it again. Its id was ${workspaceId}.`,
  );
});
