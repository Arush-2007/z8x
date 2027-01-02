import type { Page } from "@playwright/test";
import type { Database } from "@z8x/adapters/postgres";
import type { WorkflowBox, WorkflowDraft } from "@z8x/core/contracts";
import { shownName } from "../../apps/web/editor/lib/shown-name";
import { addWorkflow, type DraftStep, draftOf, expect, test } from "./setup";

const format = (id: string, name: string): DraftStep => [
  id,
  "format-text",
  name,
  { text: "hello", change: "trim" },
];
const JOBS = { id: "box", name: "Jobs", colour: "teal" as const };

/** Start, and then as many steps in a row as there are names. */
const row = (
  names: string[],
  boxes?: WorkflowBox[],
  apart = 180,
): WorkflowDraft => {
  const ids = names.map((name) => name.toLowerCase());
  const draft = draftOf(
    [
      ["m", "manual-trigger", "Start"],
      ...names.map((name, index) => format(ids[index] ?? "", name)),
    ],
    ids.map((id, index) => `${ids[index - 1] ?? "m"} > ${id}`),
  );
  const layout = Object.fromEntries(
    ["m", ...ids].map((id, index) => [id, { x: index * apart, y: 0 }]),
  );
  return { ...draft, layout, ...(boxes && { boxes }) };
};

const step = (page: Page, name: string) =>
  page
    .locator(".react-flow__node")
    .filter({ has: page.getByText(shownName(name), { exact: true }) });
const box = (page: Page, name: string) =>
  page.getByRole("region", { name: new RegExp(`^${name}, \\d+ steps?$`) });
const draftIn = async (database: Database, id: string) => {
  const { draft } = await database.workflow.findUniqueOrThrow({
    where: { id },
  });
  return draft as WorkflowDraft;
};
const placeOf = async (page: Page, name: string) => {
  const place = await step(page, name).boundingBox();
  return [Math.round(place?.x ?? 0), Math.round(place?.y ?? 0)];
};

test("steps are put in a box, which is named, coloured, moved and taken apart", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("groups");
  const { path, workflowId } = await addWorkflow(
    database,
    "groups",
    row(["One", "Two", "Three"]),
  );
  const saved = async () => (await draftIn(database, workflowId)).boxes;
  await page.goto(path);

  await step(page, "One").click();
  await step(page, "Two").click({ modifiers: ["Shift"] });
  await page.getByRole("button", { name: "Group", exact: true }).click();
  // It is named at once.
  const name = page.getByLabel("Name of the box");
  await expect(name).toBeFocused();
  await page.keyboard.type("Prepare");
  await page.keyboard.press("Enter");
  await expect(box(page, "Prepare")).toContainText("2 steps");

  await page.getByRole("button", { name: "More for Prepare" }).click();
  await page.getByRole("menuitemradio", { name: "Rose" }).click();
  // The menu stays, so that more colours can be tried.
  await page.keyboard.press("Escape");
  await expect(box(page, "Prepare")).toHaveAttribute("data-colour", "rose");
  await expect.poll(saved).toEqual([
    {
      id: expect.any(String),
      name: "Prepare",
      colour: "rose",
      isFolded: false,
      steps: ["one", "two"],
    },
  ]);

  // Its head moves all its steps, and nothing else.
  const before = await Promise.all(
    ["One", "Two", "Three"].map((name) => placeOf(page, name)),
  );
  const title = page.getByRole("heading", { name: "Prepare" });
  const grip = await title.boundingBox();
  if (!grip) throw new Error("The box has no title");
  await page.mouse.move(grip.x + 10, grip.y + 10);
  await page.mouse.down();
  await page.mouse.move(grip.x + 40, grip.y + 60, { steps: 4 });
  await page.mouse.move(grip.x + 50, grip.y + 90, { steps: 4 });
  await page.mouse.up();
  await expect
    .poll(() =>
      Promise.all(["One", "Two", "Three"].map((name) => placeOf(page, name))),
    )
    .toEqual(
      before.map(([x = 0, y = 0], index) =>
        index < 2 ? [x + 40, y + 80] : [x, y],
      ),
    );
  // It is one change.
  await page.keyboard.press("Control+z");
  await expect.poll(() => placeOf(page, "One")).toEqual(before[0]);

  await title.dblclick();
  await name.fill("Ready");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "More for Ready" }).click();
  await page.getByRole("menuitem", { name: "Ungroup" }).click();
  await expect(box(page, "Ready")).toBeHidden();
  await expect(page.locator(".react-flow__node")).toHaveCount(4);
  await expect.poll(saved).toBeUndefined();

  // The keys do the same as the button.
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Control+g");
  await page.keyboard.press("Enter");
  await expect(box(page, "Box 1")).toContainText("4 steps");

  // A step that continues a box belongs to it, and both are taken back at once.
  await page.getByRole("button", { name: "Add a step after Three" }).click();
  const menu = page.getByRole("dialog", { name: "Insert step" });
  await menu.getByLabel("Search steps").fill("wait");
  await menu.getByRole("button", { name: "Wait" }).first().click();
  await expect(box(page, "Box 1")).toContainText("5 steps");
  await page.keyboard.press("Control+z");
  await expect(box(page, "Box 1")).toContainText("4 steps");
  await expect(page.locator(".react-flow__node")).toHaveCount(4);
});

test("a folded box stands for its steps until somebody opens it", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("folds");
  const { path, workflowId } = await addWorkflow(
    database,
    "folds",
    row(
      ["One", "Two", "Three"],
      [{ ...JOBS, isFolded: false, steps: ["two", "three"] }],
    ),
  );
  const saved = () => draftIn(database, workflowId);
  await page.goto(path);

  await page.getByRole("button", { name: "Fold Jobs" }).click();
  await expect(step(page, "Two")).toBeHidden();
  await expect(box(page, "Jobs")).toContainText("2 steps");
  await expect
    .poll(async () => (await saved()).boxes?.[0]?.isFolded)
    .toBe(true);
  // It is still folded for the next person, and the line ends at the box.
  await page.reload();
  await expect(box(page, "Jobs")).toBeVisible();
  await expect(step(page, "Two")).toBeHidden();
  await expect(page.locator(".react-flow__edge").nth(1)).toHaveCSS(
    "visibility",
    "visible",
  );
  await expect(page.locator(".react-flow__edge").nth(2)).toHaveCSS(
    "visibility",
    "hidden",
  );

  // The “+” goes on from its last step, outside of the box.
  await page.getByRole("button", { name: "Add a step after Jobs" }).click();
  const menu = page.getByRole("dialog", { name: "Insert step" });
  await menu.getByLabel("Search steps").fill("wait");
  await menu.getByRole("button", { name: "Wait" }).first().click();
  await expect(step(page, "WAIT_1")).toBeVisible();
  await expect.poll(async () => (await saved()).steps.length).toBe(5);
  const added = await saved();
  expect(added.boxes?.[0]?.steps).toEqual(["two", "three"]);
  expect(added.lines.at(-1)).toMatchObject({
    from: "three",
    to: added.steps.at(-1)?.id,
  });

  // Finding a step opens its box. No step has moved.
  await page.keyboard.press("Control+f");
  await page.getByRole("combobox", { name: "Find a step" }).fill("two");
  await expect(page.getByRole("option")).toContainText("Jobs");
  await page.keyboard.press("Enter");
  await expect(step(page, "Two")).toBeVisible();
  await expect(step(page, "Two")).toHaveClass(/selected/);
  expect((await saved()).layout).toMatchObject({
    two: { x: 360, y: 0 },
    three: { x: 540, y: 0 },
  });

  // Nobody deletes steps by accident that are not seen.
  await page.getByRole("button", { name: "Fold Jobs" }).click();
  await box(page, "Jobs").getByText("Jobs", { exact: true }).click();
  await page.keyboard.press("Delete");
  const question = page.getByRole("alertdialog");
  await expect(question).toContainText("Delete “Jobs” with its 2 steps?");
  await question.getByRole("button", { name: "Cancel" }).click();
  await expect(box(page, "Jobs")).toBeVisible();
  await box(page, "Jobs").hover();
  await page.getByRole("button", { name: "More for Jobs" }).click();
  await page.getByRole("menuitem", { name: "Delete with its steps" }).click();
  await question.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.locator(".react-flow__node")).toHaveCount(3);
  await page.getByRole("button", { name: "Undo" }).last().click();
  await expect(page.locator(".react-flow__node")).toHaveCount(5);
  await expect(box(page, "Jobs")).toBeVisible();
});

test("a workflow that is too large for the screen opens with its boxes folded", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("overviews");
  const names = Array.from({ length: 9 }, (_, index) => `S${index + 1}`);
  const steps = names.slice(1, 8).map((name) => name.toLowerCase());
  const add = (more: Partial<WorkflowBox>) =>
    addWorkflow(
      database,
      "overviews",
      row(names, [{ ...JOBS, steps, ...more }], 220),
    );
  const { path, workflowId } = await add({});
  await page.goto(path);
  await expect(page.getByRole("button", { name: "Open Jobs" })).toBeVisible();
  await expect(step(page, "S3")).toBeHidden();
  await expect(step(page, "S1")).toBeInViewport();
  // Only looking at it saves nothing.
  const { draftRevision } = await database.workflow.findUniqueOrThrow({
    where: { id: workflowId },
  });
  expect(draftRevision).toBe(0);

  // What somebody has chosen stays.
  await page.getByRole("button", { name: "Open Jobs" }).click();
  await expect(step(page, "S3")).toBeVisible();
  await expect
    .poll(
      async () => (await draftIn(database, workflowId)).boxes?.[0]?.isFolded,
    )
    .toBe(false);
  await page.reload();
  await expect(step(page, "S3")).toBeVisible();

  // A rectangle that touches a folded box takes all of it, and otherwise nothing.
  const folded = await add({ isFolded: true });
  await page.goto(folded.path);
  const place = await box(page, "Jobs").boundingBox();
  if (!place) throw new Error("There is no box");
  const drag = async (toX: number, toY: number) => {
    await page.mouse.move(place.x + 20, place.y - 90);
    await page.mouse.down();
    await page.mouse.move(toX, toY, { steps: 5 });
    await page.mouse.up();
  };
  const selected = page.locator(".react-flow__node.selected");
  await drag(place.x + 60, place.y + 20);
  await expect(selected).toHaveCount(7);
  await expect(box(page, "Jobs")).toHaveAttribute("data-selected", "true");
  await page.keyboard.press("Escape");
  await expect(selected).toHaveCount(0);
});

test("a Switch folds to the size of a step, and opens as it was", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("switches");
  const cases = ["Red", "Green", "Blue"].map((name, index) => ({
    id: `c${index}`,
    name,
    value: "a",
    operator: "equals",
    compareTo: name,
  }));
  const draft = draftOf(
    [
      ["m", "manual-trigger", "Start"],
      ["s", "switch", "Colour", { cases }],
      format("a", "First"),
      format("b", "Second"),
    ],
    ["m > s", "s:c0 > a", "s:c1 > b"],
  );
  const { path, workflowId } = await addWorkflow(database, "switches", {
    ...draft,
    layout: {
      m: { x: 0, y: 0 },
      s: { x: 220, y: 0 },
      a: { x: 560, y: 0 },
      b: { x: 560, y: 160 },
    },
  });
  await page.goto(path);
  const open = await step(page, "Colour").boundingBox();

  await page.getByRole("button", { name: "Fold Colour" }).click();
  await expect(step(page, "Colour")).toContainText("Switch · 4 paths");
  await expect(step(page, "Colour")).not.toContainText("Green");
  await expect
    .poll(async () => (await step(page, "Colour").boundingBox())?.height)
    .toBe((await step(page, "First").boundingBox())?.height);
  // Both lines begin at its one way out now.
  const starts = () =>
    page
      .locator(".react-flow__edge-path")
      .evaluateAll((paths: { getAttribute(name: string): string | null }[]) =>
        paths.map(
          (path) => path.getAttribute("d")?.match(/^M[-\d.]+ [-\d.]+/)?.[0],
        ),
      );
  await expect
    .poll(async () => new Set((await starts()).slice(1)).size)
    .toBe(1);
  await expect
    .poll(async () => (await draftIn(database, workflowId)).layout?.s)
    .toEqual({ x: 220, y: 0, isFolded: true });

  await page.reload();
  await page.getByRole("button", { name: "Open Colour" }).click();
  await expect(step(page, "Colour")).toContainText("Green");
  expect((await step(page, "Colour").boundingBox())?.height).toBe(open?.height);
});
