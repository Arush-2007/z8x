import type { Page } from "@playwright/test";
import type { Database } from "@z8x/adapters/postgres";
import type { WorkflowDraft } from "@z8x/core/contracts";
import { limits } from "@z8x/core/limits";
import { fingerprint } from "../../apps/web/editor/lib/fingerprint";
import { address } from "./settings";
import { addWorkflow, type DraftStep, draftOf, expect, test } from "./setup";

const MANUAL: DraftStep = ["m", "manual-trigger", "MANUAL_TRIGGER_1"];
const format = (id: string, name: string, text = "hello"): DraftStep => [
  id,
  "format-text",
  name,
  { text, change: "trim" },
];
const simple = () =>
  draftOf(
    [MANUAL, format("a", "FORMAT_TEXT_1"), format("b", "FORMAT_TEXT_2")],
    ["m > a", "a > b"],
  );

const step = (page: Page, name: string) =>
  page
    .locator(".react-flow__node")
    .filter({ has: page.getByText(name, { exact: true }) });
const box = (page: Page, name: string) =>
  step(page, name).locator('[data-slot="base-node"]');
const saveState = (page: Page) => page.locator("header").getByRole("status");

const draftIn = async (database: Database, id: string) => {
  const { draft } = await database.workflow.findUniqueOrThrow({
    where: { id },
  });
  return draft as WorkflowDraft;
};
const savedNames = async (database: Database, id: string) =>
  (await draftIn(database, id)).steps.map(({ name }) => name);

async function drag(page: Page, name: string, by: { x: number; y: number }) {
  // The canvas moves it once after the page loads. If that happens between two of
  // these lines, nothing is under the pointer, so it takes hold of it again.
  await expect(async () => {
    await box(page, name).hover();
    const area = await box(page, name).boundingBox();
    if (!area) throw new Error(`${name} is not on the canvas`);
    const from = { x: area.x + area.width / 2, y: area.y + area.height / 2 };
    await page.mouse.down();
    await page.mouse.move(from.x + by.x, from.y + by.y, { steps: 10 });
    const isHeld = await step(page, name).evaluate((node) =>
      node.classList.contains("dragging"),
    );
    await page.mouse.up();
    expect(isHeld).toBe(true);
  }).toPass();
}

/** Draws a line from the way out of one step to the way into another. */
async function connect(page: Page, from: string, to: string) {
  await step(page, from).locator(".react-flow__handle.source").hover();
  await page.mouse.down();
  await step(page, to).locator(".react-flow__handle.target").hover();
  await page.mouse.up();
}

/** Changes a step in its settings panel. */
async function changeStep(
  page: Page,
  name: string,
  change: {
    name?: string;
    /** Of the first version of Format text. */
    text?: string;
    /** For the newest one, which has a list. */
    value?: string;
  },
) {
  await box(page, name).dblclick();
  // Its name is the name of the step, which this may change.
  const panel = page.locator('[data-slot="dialog-content"]');
  if (change.name) {
    await panel.getByTitle("Click to rename").click();
    await panel.getByLabel("Node name").fill(change.name);
    await panel.getByLabel("Node name").press("Enter");
  }
  if (change.text) {
    await panel.getByLabel("Text", { exact: true }).fill(change.text);
  }
  if (change.value) {
    await panel.getByRole("button", { name: "Add value" }).click();
    await panel.getByLabel("Name", { exact: true }).fill("GREETING");
    await panel.getByLabel("Text", { exact: true }).fill(change.value);
    await panel.getByRole("button", { name: "Add value" }).click();
  }
  await panel.getByRole("button", { name: "Save" }).click();
  await expect(panel).toBeHidden();
}

test("a person builds, connects, runs and publishes a workflow", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("ben");
  const { path, workflowId } = await addWorkflow(database, "ben", draftOf([]));
  await page.goto(path);
  await expect(page.getByRole("button", { name: "Publish" })).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Execute workflow" }),
  ).toBeHidden();

  await page.getByRole("button", { name: "Add the first step" }).click();
  const picker = page.getByRole("dialog");
  await picker.getByLabel("Search nodes").fill("man");
  await picker.getByRole("button", { name: "Trigger manually" }).click();
  await expect(picker.getByRole("button", { name: "Add one" })).toBeDisabled();
  await picker.getByLabel("Search nodes").fill("format");
  await picker.getByRole("button", { name: "Format text" }).click();
  await picker.getByRole("button", { name: "Add one" }).click();
  await picker.getByRole("button", { name: "Selected for workflow" }).click();
  await expect(picker).toBeHidden();

  const canvas = page.locator(".react-flow__pane");
  const put = (name: string, x: number) =>
    page
      .getByText(name, { exact: true })
      .first()
      .dragTo(canvas, { targetPosition: { x, y: 300 } });
  await put("Trigger manually", 200);
  await put("Format text", 500);
  await expect(step(page, "FORMAT_TEXT_1")).toBeVisible();
  await put("Format text", 800);
  await expect(step(page, "FORMAT_TEXT_2")).toBeVisible();
  await connect(page, "MANUAL_TRIGGER_1", "FORMAT_TEXT_1");
  await connect(page, "FORMAT_TEXT_1", "FORMAT_TEXT_2");
  await expect(page.locator(".react-flow__edge")).toHaveCount(2);

  // It would run in circles.
  await connect(page, "FORMAT_TEXT_2", "FORMAT_TEXT_1");
  await expect(page.getByText(/loop|circle/i)).toBeVisible();
  await expect(page.locator(".react-flow__edge")).toHaveCount(2);

  // Neither text has settings yet.
  const execute = page.getByRole("button", { name: "Execute workflow" });
  await expect(execute).toBeDisabled();
  await execute.locator("..").hover();
  await expect(page.getByText("Finish configuring")).toBeVisible();
  for (const name of ["FORMAT_TEXT_1", "FORMAT_TEXT_2"]) {
    await expect(step(page, name).getByRole("img")).toBeVisible();
    await changeStep(page, name, { value: "hello" });
    await expect(step(page, name).getByRole("img")).toBeHidden();
  }

  await execute.click();
  await expect(page.getByText(/executed$/)).toBeVisible();
  expect(await database.run.count({ where: { workflowId } })).toBe(1);
  // A run that no worker takes makes the health address complain.
  await database.run.deleteMany({ where: { workflowId } });

  await page.getByRole("button", { name: "Publish" }).click();
  await expect(page.getByRole("button", { name: "Published" })).toBeDisabled();
  const { activeVersionId } = await database.workflow.findUniqueOrThrow({
    where: { id: workflowId },
  });
  expect(activeVersionId).not.toBeNull();
  // Moving a step is nothing to publish.
  await drag(page, "FORMAT_TEXT_2", { x: 40, y: 60 });
  await expect(saveState(page)).toHaveText("Saved");
  await expect(page.getByRole("button", { name: "Published" })).toBeVisible();
});

test("settings are saved at once, and can be undone and redone", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("carla");
  const draft = simple();
  const { path, workflowId } = await addWorkflow(database, "carla", draft);
  const textIn = async () => {
    const { steps } = await draftIn(database, workflowId);
    return steps[1]?.settings.text;
  };
  await page.goto(path);
  await changeStep(page, "FORMAT_TEXT_1", { text: "changed" });
  await expect.poll(textIn, { timeout: 700 }).toBe("changed");
  await page.keyboard.press("Control+z");
  await expect.poll(textIn).toBe("hello");
  await expect(page.getByRole("button", { name: "Undo" })).toBeDisabled();
  await page.keyboard.press("Control+Shift+z");
  await expect.poll(textIn).toBe("changed");

  // One undo brings back a deleted step with its lines.
  await box(page, "FORMAT_TEXT_1").click();
  await page.keyboard.press("Delete");
  await expect(page.locator(".react-flow__edge")).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator(".react-flow__edge")).toHaveCount(2);
  await expect(step(page, "FORMAT_TEXT_1")).toBeVisible();
});

test("a new name stays when the step is dragged next", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("dana");
  const { path, workflowId } = await addWorkflow(database, "dana", simple());
  await page.goto(path);
  await changeStep(page, "FORMAT_TEXT_1", { name: "CLEAN" });
  await drag(page, "CLEAN", { x: 60, y: 90 });
  await expect(saveState(page)).toHaveText("Saved");
  const { steps, layout } = await draftIn(database, workflowId);
  expect(steps.map(({ name }) => name)).toEqual([
    "MANUAL_TRIGGER_1",
    "CLEAN",
    "FORMAT_TEXT_2",
  ]);
  expect(layout?.a?.y).toBeGreaterThan(0);
  expect(layout?.b).toEqual({ x: 400, y: 0 });

  await box(page, "CLEAN").click();
  await page.keyboard.press("Control+d");
  await expect(page.locator(".react-flow__node")).toHaveCount(4);
  await page.getByRole("button", { name: "Refine layout" }).click();
  await page.getByRole("button", { name: "Refine layout" }).click();
  await expect(page.getByText("Layout is already tidy")).toBeVisible();
});

test("a second tab never overwrites the first one", async ({
  signedIn,
  database,
}) => {
  const first = await signedIn("emil");
  const { path, workflowId } = await addWorkflow(database, "emil", simple());
  const second = await first.context().newPage();
  await first.goto(path);
  await second.goto(path);
  await changeStep(first, "FORMAT_TEXT_1", { name: "FIRST" });
  await expect(saveState(first)).toHaveText("Saved");
  await changeStep(second, "FORMAT_TEXT_1", { name: "SECOND" });
  await expect(second.getByText("was changed somewhere else")).toBeVisible();
  await expect(saveState(second)).toHaveText("Not saved");
  expect(await savedNames(database, workflowId)).toContain("FIRST");
  await second.getByRole("button", { name: "Load the newer version" }).click();
  await expect(step(second, "FIRST")).toBeVisible();
});

test("the last change is saved when the page closes or is left", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("fatima");
  const { path, workflowId } = await addWorkflow(database, "fatima", simple());
  const count = async () => (await savedNames(database, workflowId)).length;
  await page.goto(path);
  await box(page, "FORMAT_TEXT_2").click();
  await page.keyboard.press("Delete");
  await page.goto("about:blank");
  await expect.poll(count).toBe(2);

  await page.goto(path);
  await box(page, "FORMAT_TEXT_1").click();
  await page.keyboard.press("Delete");
  await page.getByRole("link", { name: "Workflows" }).first().click();
  await expect(page).toHaveURL("/workflows");
  await expect.poll(count).toBe(1);
  // The browser gives back the page as it was read the first time.
  await page.goBack();
  await expect(step(page, "MANUAL_TRIGGER_1")).toBeVisible();
  await expect(page.locator(".react-flow__node")).toHaveCount(1);
  await expect(saveState(page)).toHaveText("Saved");
});

test("closing the page during a save keeps the last change, but not over another tab", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("quinn");
  // The browser sends 64 kB after a page has closed. Two of these are more.
  const draft = draftOf([
    format("a", "FORMAT_TEXT_1", "a".repeat(45_000)),
    format("b", "FORMAT_TEXT_2"),
  ]);
  const { path, workflowId } = await addWorkflow(database, "quinn", draft);
  const heightOf = async () =>
    (await draftIn(database, workflowId)).layout?.b?.y ?? 0;
  /** Moves a step twice on a slow line, and closes the page during the first save. */
  const moveAndClose = async (act?: () => Promise<void>) => {
    const tab = await page.context().newPage();
    await tab.goto(path);
    await act?.();
    const line = await tab.context().newCDPSession(tab);
    await line.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 1500,
      downloadThroughput: -1,
      uploadThroughput: -1,
    });
    const isSaving = tab.waitForRequest("**/draft");
    await drag(tab, "FORMAT_TEXT_2", { x: 0, y: 60 });
    await isSaving;
    await drag(tab, "FORMAT_TEXT_2", { x: 0, y: 60 });
    const style = await step(tab, "FORMAT_TEXT_2").getAttribute("style");
    await tab.goto("about:blank");
    return Number(style?.match(/translate\(.*?, ?(.*?)px\)/)?.[1]);
  };
  const height = await moveAndClose();
  expect(height).toBeGreaterThan(0);
  // The browser shortens the number in the style.
  await expect.poll(heightOf).toBeCloseTo(height, 3);

  const mine = await moveAndClose(async () => {
    await page.goto(path);
    await changeStep(page, "FORMAT_TEXT_1", { name: "OTHER" });
    await expect(saveState(page)).toHaveText("Saved");
  });
  expect(mine).toBeGreaterThan(height);
  // Longer than both saves take.
  await page.waitForTimeout(3500);
  expect(await heightOf()).toBeCloseTo(height, 3);
  expect(await savedNames(database, workflowId)).toContain("OTHER");
});

test("publishing with a broken reference shows where it is", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("gita");
  const draft = draftOf(
    [
      MANUAL,
      format("a", "FORMAT_TEXT_1"),
      format("b", "FORMAT_TEXT_2", "@<gone.text>@"),
    ],
    ["m > a", "a > b"],
  );
  const { path, workflowId } = await addWorkflow(database, "gita", draft);
  await page.goto(path);
  await expect(step(page, "FORMAT_TEXT_2").getByRole("img")).toBeVisible();
  await page.getByRole("button", { name: "Publish" }).click();
  const list = page.getByRole("region", { name: /cannot be published yet/ });
  await list.getByRole("listitem").getByRole("button").click();
  await expect(step(page, "FORMAT_TEXT_2")).toHaveClass(/selected/);
  const workflow = await database.workflow.findUniqueOrThrow({
    where: { id: workflowId },
  });
  expect(workflow.activeVersionId).toBeNull();
});

test("pausing says what it does, and resuming offers to publish", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("hugo");
  const { path, workflowId } = await addWorkflow(database, "hugo", simple());
  const pausedAt = async () =>
    (await database.workflow.findUniqueOrThrow({ where: { id: workflowId } }))
      .pausedAt;
  const pick = async (name: string) => {
    await page.getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name }).click();
  };
  await page.goto(path);
  await page.getByRole("button", { name: "Publish" }).click();
  await expect(page.getByRole("button", { name: "Published" })).toBeVisible();

  await pick("Pause");
  const question = page.getByRole("alertdialog");
  await expect(question).toContainText(
    "Form answers, webhooks and sheet rows that arrive while you have paused it are not kept.",
  );
  await question.getByRole("button", { name: "Pause" }).click();
  await expect(page.getByText("This workflow is paused")).toBeVisible();
  expect(await pausedAt()).not.toBeNull();

  await changeStep(page, "FORMAT_TEXT_1", { name: "CLEAN" });
  await pick("Resume");
  await question.getByRole("button", { name: "Publish and resume" }).click();
  await expect(page.getByText("This workflow is paused")).toBeHidden();
  await expect(page.getByRole("button", { name: "Published" })).toBeVisible();
  expect(await pausedAt()).toBeNull();

  // Without a trigger, neither button publishes.
  await pick("Pause");
  await question.getByRole("button", { name: "Pause" }).click();
  await expect(page.getByText("This workflow is paused")).toBeVisible();
  await box(page, "MANUAL_TRIGGER_1").click();
  await page.keyboard.press("Delete");
  await expect(
    page.getByRole("button", { name: "Publish", exact: true }),
  ).toBeDisabled();
  await pick("Resume");
  await expect(question).toContainText("Add a trigger first.");
  await expect(
    question.getByRole("button", { name: "Publish and resume" }),
  ).toBeDisabled();
  await question.getByRole("button", { name: "Cancel" }).click();

  // The engine pauses it after too many failures.
  await database.workflow.update({
    where: { id: workflowId },
    data: { pausedAt: new Date(), pauseReason: "failures" },
  });
  await page.reload();
  await expect(page.getByText("failures in a row")).toBeVisible();
  await expect(page.getByText("are kept for 30 days")).toBeVisible();
});

test("says how to try a workflow that needs a real event", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("ines");
  const draft = draftOf(
    [
      MANUAL,
      ["w", "webhook-trigger", "WEBHOOK_TRIGGER_1"],
      format("a", "FORMAT_TEXT_1", "@<w.body>@"),
    ],
    ["m > a", "w > a"],
  );
  const { path } = await addWorkflow(database, "ines", draft);
  await page.goto(path);
  await expect(
    page.getByText(/publish it and send a real event/),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Execute workflow" }),
  ).toBeHidden();
});

test("goes on trying to save while the connection is lost", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("lina");
  const { path, workflowId } = await addWorkflow(database, "lina", simple());
  await page.goto(path);
  await page.route("**/draft", (route) => route.abort());
  await changeStep(page, "FORMAT_TEXT_1", { name: "CLEAN" });
  await expect(saveState(page)).toHaveText("Not saved, trying again");
  await page.unroute("**/draft");
  await expect(saveState(page)).toHaveText("Saved");
  expect(await savedNames(database, workflowId)).toContain("CLEAN");

  await database.workflow.delete({ where: { id: workflowId } });
  await changeStep(page, "CLEAN", { name: "AGAIN" });
  await expect(page.getByText("This workflow was deleted")).toBeVisible();
});

test("the workflow is renamed in the header", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("nora");
  const { path } = await addWorkflow(database, "nora", simple());
  await page.goto(path);
  await page.getByRole("button", { name: "Unpaid bills" }).click();
  await page.getByLabel("Workflow name").fill("Paid bills");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Paid bills" })).toBeVisible();
  await drag(page, "FORMAT_TEXT_1", { x: 0, y: 80 });
  await expect(saveState(page)).toHaveText("Saved");
  await page.reload();
  await expect(page.getByRole("button", { name: "Paid bills" })).toBeVisible();
});

test("a step follows the pointer everywhere, not from point to point", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("theo");
  const { path } = await addWorkflow(database, "theo", simple());
  await page.goto(path);
  const place = async () => {
    // React draws a moment after the pointer has moved.
    await page.evaluate(
      "new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn)))",
    );
    const area = await box(page, "FORMAT_TEXT_1").boundingBox();
    if (!area) throw new Error("The step is not on the canvas");
    return area;
  };
  const { x, y } = await place();
  await page.mouse.move(x + 20, y + 20);
  await page.mouse.down();
  await page.mouse.move(x + 40, y + 40, { steps: 5 });
  const before = await place();
  await page.mouse.move(x + 43, y + 42);
  const after = await place();
  await page.mouse.up();
  expect(after.x - before.x).toBeCloseTo(3, 1);
  expect(after.y - before.y).toBeCloseTo(2, 1);
});

test("dragging one of 100 steps redraws no other step", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("ojas");
  const steps = Array.from({ length: 100 }, (_, at) =>
    format(`s${at}`, `STEP_${at}`),
  );
  const draft = draftOf(
    steps,
    steps.slice(1).map(([id], at) => `s${at} > ${id}`),
  );
  draft.layout = Object.fromEntries(
    steps.map(([id], at) => [
      id,
      { x: (at % 10) * 200, y: Math.floor(at / 10) * 200 },
    ]),
  );
  const { path } = await addWorkflow(database, "ojas", draft);
  await page.addInitScript(watchRedraws);
  await page.goto(path);
  await expect(page.locator(".react-flow__node")).toHaveCount(100);
  const drawn = () => page.evaluate(() => Object.assign({}, globalThis.drawn));
  // The server draws them first. Then React takes over in the browser.
  const count = async () => Object.keys(await drawn()).length;
  await expect.poll(count).toBe(100);
  // Selecting it is a change of its own.
  await box(page, "STEP_44").click();
  await page.evaluate(() => {
    globalThis.drawn = {};
  });
  await drag(page, "STEP_44", { x: 60, y: 40 });
  expect(Object.keys(await drawn())).toEqual(["s44"]);
});

declare global {
  /** How often React drew each step. */
  var drawn: Record<string, number>;
}

interface Fiber {
  flags: number;
  child: Fiber | null;
  sibling: Fiber | null;
  alternate: Fiber | null;
  memoizedProps: { id?: string; type?: string; data?: { settings?: object } };
  type: unknown;
}

/** Listens to React as its developer tools do. */
function watchRedraws() {
  globalThis.drawn = {};
  /** React sets it on a component that it has called. */
  const CALLED = 1;
  const visit = (fiber: Fiber, before: Fiber | null) => {
    const { id, type, data } = fiber.memoizedProps ?? {};
    const isStep =
      typeof fiber.type === "function" && type === "step" && data?.settings;
    if (isStep && id && fiber.flags & CALLED) {
      globalThis.drawn[id] = (globalThis.drawn[id] ?? 0) + 1;
    }
    // Below it, nothing was looked at.
    if (before && fiber.child === before.child) return;
    for (let child = fiber.child; child; child = child.sibling) {
      visit(child, child.alternate);
    }
  };
  Object.assign(globalThis, {
    __REACT_DEVTOOLS_GLOBAL_HOOK__: {
      supportsFiber: true,
      inject: () => 1,
      onCommitFiberUnmount() {},
      onPostCommitFiberRoot() {},
      onCommitFiberRoot: (_: number, root: { current: Fiber }) =>
        visit(root.current, root.current.alternate),
    },
  });
}

test("nobody reaches a workflow of another workspace", async ({
  signedIn,
  database,
}) => {
  await signedIn("kofi");
  const theirs = await addWorkflow(database, "kofi", simple(), "Secret");
  const page = await signedIn("farid");
  const own = await addWorkflow(database, "farid", simple());

  const answer = await page.goto(theirs.path);
  expect(answer?.status()).toBe(404);
  await expect(page.getByText("Page not found")).toBeVisible();
  const save = (id: string, data: object) =>
    page.request.put(`/api/workflows/${id}/draft`, { data });
  const draft = draftOf([]);
  expect((await save(theirs.workflowId, { draft, revision: 0 })).status()).toBe(
    404,
  );

  // The same buttons, but with the id of the other workflow.
  await page.goto(own.path);
  await page.route(`${address}${own.path}`, async (route) => {
    const sent = route.request().postData();
    await route.continue({
      postData: sent?.replaceAll(own.workflowId, theirs.workflowId),
    });
  });
  const refused = page.getByText("This workflow was not found").first();
  const press = async (act: () => Promise<void>) => {
    await act();
    await expect(refused).toBeVisible();
    await page.reload();
  };
  await press(() => page.getByRole("button", { name: "Publish" }).click());
  await press(() =>
    page.getByRole("button", { name: "Execute workflow" }).click(),
  );
  await press(async () => {
    await page.getByRole("button", { name: "Unpaid bills" }).click();
    await page.getByLabel("Workflow name").fill("Taken");
    await page.keyboard.press("Enter");
  });
  await database.workflow.update({
    where: { id: own.workflowId },
    data: { pausedAt: new Date(), pauseReason: "person" },
  });
  await page.reload();
  await press(async () => {
    await page.getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: "Resume" }).click();
  });
  const secret = await database.workflow.findUniqueOrThrow({
    where: { id: theirs.workflowId },
    include: { runs: true },
  });
  expect(secret).toMatchObject({
    name: "Secret",
    activeVersionId: null,
    pausedAt: null,
    runs: [],
  });
  expect(await savedNames(database, theirs.workflowId)).toHaveLength(3);
});

test("the save route takes only what it can check", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("paula");
  const { workflowId } = await addWorkflow(database, "paula", simple());
  const save = async (data: object) => {
    const answer = await page.request.put(
      `/api/workflows/${workflowId}/draft`,
      { data },
    );
    return { status: answer.status(), ...(await answer.json()) };
  };
  const draft = simple();
  for (const revision of [-1, 1.5, 2 ** 31, "0", null]) {
    expect(await save({ draft, revision })).toMatchObject({ status: 400 });
  }
  expect(await save({ draft: { steps: 1 }, revision: 0 })).toMatchObject({
    status: 400,
  });
  const many = Array.from({ length: limits.draft.steps + 1 }, (_, at) =>
    format(`s${at}`, `STEP_${at}`),
  );
  expect(await save({ draft: draftOf(many), revision: 0 })).toMatchObject({
    status: 400,
    message: `A workflow can have at most ${limits.draft.steps} steps. This one has ${many.length}.`,
  });
  const long = format("a", "LONG", "x".repeat(limits.draft.bytes));
  expect(await save({ draft: draftOf([long]), revision: 0 })).toMatchObject({
    status: 413,
  });
  expect(await save({ draft, revision: 0 })).toMatchObject({
    status: 200,
    result: "saved",
    revision: 1,
  });

  // A newer draft may replace only what the same tab sent.
  const newer = draftOf([format("a", "NEWER")]);
  const sent = { draft: newer, revision: 0 };
  expect(
    await save({ ...sent, unanswered: [fingerprint(newer)] }),
  ).toMatchObject({ status: 409 });
  expect(
    await save({ ...sent, unanswered: [fingerprint(draft)] }),
  ).toMatchObject({ status: 200, revision: 2 });
});
