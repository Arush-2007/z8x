import { orders, post, publishReal } from "../real-workflow";
import { addRun, startWorker } from "./runs";
import { expect, test, workspaceOf } from "./setup";

// One after another, because they share a worker.
test.describe.configure({ mode: "default" });

let stopWorker = async () => {};
const sent: unknown[] = [];
test.beforeAll(({ database }) => {
  stopWorker = startWorker(database, {
    async offer({ body }) {
      sent.push(body);
      return {};
    },
  });
});
test.afterAll(() => stopWorker());

test("a person finds a question in the bell, changes the text and approves it", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("asked");
  const workflow = await publishReal(
    database,
    await workspaceOf(database, "asked"),
    [
      [
        "check",
        "approval",
        {
          question: "Send offer @<order.body.number>@?",
          text: "Offer @<order.body.number>@",
        },
      ],
      [
        "offer",
        "http-request",
        {
          method: "POST",
          url: "https://offer.test",
          body: { text: "@<check.text>@" },
        },
      ],
    ],
    ["order > check", "check:approved > offer"],
    { name: "Offers" },
  );
  const runId = await addRun(database, workflow, orders(2));
  await page.goto(`/executions/${runId}`);
  await expect(page.getByText("The run waits for your answer.")).toBeVisible();

  await page.getByRole("button", { name: "Notifications" }).click();
  await page.getByRole("link", { name: /Offers asks you/ }).click();
  await expect(
    page.getByRole("heading", { name: /^2 questions with one answer/ }),
  ).toBeVisible();
  await expect(page.getByLabel("Send offer 2?")).toHaveValue("Offer 2");
  // Another tab, or a mail scanner, only looks.
  const other = await page.context().newPage();
  await other.goto(page.url());
  expect(await database.approval.findFirst({ where: { runId } })).toMatchObject(
    { answer: null },
  );

  const first = page.getByLabel("Send offer 1?");
  await expect(first).toHaveValue("Offer 1");
  await first.fill("");
  await expect(page.getByRole("button", { name: "Approve" })).toBeDisabled();
  await first.fill("Offer 1, cheaper");
  await page.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByText(/^This was approved/)).toBeVisible();
  await expect(page.getByText("Offer 1, cheaper")).toBeVisible();
  await expect
    .poll(() => sent)
    .toEqual([{ text: "Offer 1, cheaper" }, { text: "Offer 2" }]);

  await other.getByRole("button", { name: "Reject" }).click();
  await expect(other.getByText(/^Too late:/)).toBeVisible();
  await expect(other.getByText(/^This was approved/)).toBeVisible();

  await page.getByRole("link", { name: "A run" }).click();
  await expect(
    page.getByText("Success", { exact: true }).first(),
  ).toBeVisible();
});

test("a question of another workspace is not found", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("stranger");
  const { id } = await database.approval.findFirstOrThrow({
    where: { run: { workflow: { name: "Offers" } } },
  });
  await page.goto(`/approvals/${id}`);
  await expect(page.getByText("Page not found")).toBeVisible();
});

test("a run that was split shows its runs, and stops all of them", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("splitter");
  const workflow = await publishReal(
    database,
    await workspaceOf(database, "splitter"),
    [
      ["split", "split-into-runs"],
      post("ship"),
      ["sleep", "wait", { amount: 5 }],
    ],
    ["order > split", "split > ship", "ship > sleep"],
    { name: "Shipping" },
  );
  const runId = await addRun(database, workflow, orders(3));
  await page.goto(`/executions/${runId}`);
  await expect(page.getByText(/3 still go on/)).toBeVisible();
  await page.getByRole("link", { name: "3 runs" }).click();

  const list = page.getByRole("list", { name: "Executions" });
  await expect(list.getByRole("listitem")).toHaveCount(3);
  await expect(page.getByRole("link", { name: /splits too/ })).toBeVisible();
  await list.getByRole("link", { name: /Item 2 of a split/ }).click();
  await expect(page.getByText(/goes on with item 2/)).toBeVisible();
  await expect(
    page.getByText(/This run waits, and goes on in 5 days/),
  ).toBeVisible();
  await page.getByRole("link", { name: "the run that was split" }).click();

  // The run itself has ended, but what came of it has not.
  await expect(
    page.getByText("Success", { exact: true }).first(),
  ).toBeVisible();
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(page.getByText("All have ended.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Stop" })).toBeHidden();
  expect(
    await database.run.count({
      where: { parentRunId: runId, status: "stopped" },
    }),
  ).toBe(3);
});
