import type { Page } from "@playwright/test";
import type { Database } from "@z8x/adapters/postgres";
import type { WorkflowDraft } from "@z8x/core/contracts";
import { shownName } from "../../apps/web/editor/lib/shown-name";
import { addWorkflow, type DraftStep, draftOf, expect, test } from "./setup";

const MANUAL: DraftStep = ["m", "manual-trigger", "Start"];
const IS_BIG = { value: "5", operator: "greater_than", compareTo: "1" };
const format = (id: string, name: string): DraftStep => [
  id,
  "format-text",
  name,
  { text: "hello", change: "trim" },
];
const placed = (
  draft: WorkflowDraft,
  places: Record<string, [number, number]>,
): WorkflowDraft => ({
  ...draft,
  layout: Object.fromEntries(
    Object.entries(places).map(([id, [x, y]]) => [id, { x, y }]),
  ),
});

const step = (page: Page, name: string) =>
  page
    .locator(".react-flow__node")
    .filter({ has: page.getByText(shownName(name), { exact: true }) });
const box = (page: Page, name: string) =>
  step(page, name).locator('[data-slot="base-node"]');
const lines = (page: Page) => page.locator(".react-flow__edge");
const draftIn = async (database: Database, id: string) => {
  const { draft } = await database.workflow.findUniqueOrThrow({
    where: { id },
  });
  return draft as WorkflowDraft;
};

/** What the browser tells of a line. */
interface DrawnPath {
  getTotalLength(): number;
  getPointAtLength(at: number): { x: number; y: number };
  getScreenCTM(): { a: number; d: number; e: number; f: number };
}

/** Points at the middle of the longest level part of a line. */
async function pointAt(page: Page, from: string, to: string) {
  const line = lines(page).and(page.locator(`[data-id^='["${from}","${to}"']`));
  const point = await line
    .locator(".line-target")
    .evaluate((path: DrawnPath) => {
      const { x, y } = path.getPointAtLength(path.getTotalLength() * 0.6);
      const { a, d, e, f } = path.getScreenCTM();
      return { x: x * a + e, y: y * d + f };
    });
  await page.mouse.move(point.x, point.y);
}

test("a step goes into a line, moves only what follows, and is taken back at once", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("inserts");
  const before = placed(
    draftOf(
      [
        MANUAL,
        ["if", "condition", "Is_big", IS_BIG],
        format("a", "Yes"),
        format("b", "After_yes"),
        format("c", "No"),
      ],
      ["m > if", "if:true > a", "a > b", "if:false > c"],
    ),
    { m: [0, 0], if: [160, 0], a: [340, 0], b: [500, 0], c: [340, 180] },
  );
  const { path, workflowId } = await addWorkflow(database, "inserts", before);
  await page.goto(path);

  await pointAt(page, "if", "a");
  await page.getByRole("button", { name: "Insert", exact: true }).click();
  const menu = page.getByRole("dialog", { name: "Insert step" });
  // The actions of a node are found by their own names.
  await menu.getByLabel("Search steps").fill("find r");
  await menu.getByRole("button", { name: "Find Rows" }).click();
  await expect(menu).toBeHidden();
  await expect(lines(page)).toHaveCount(5);
  await expect(step(page, "GOOGLE_SHEETS_1")).toContainText("Find Rows");

  const linesOf = ({ lines }: WorkflowDraft) =>
    lines.map(({ from, to, branch }) => [from, branch ?? null, to]);
  await expect
    .poll(async () => (await draftIn(database, workflowId)).steps.length)
    .toBe(6);
  const after = await draftIn(database, workflowId);
  const id = after.steps.at(-1)?.id ?? "";
  // The order of the lines stays. The new step goes on by its first way.
  expect(linesOf(after)).toEqual([
    ["m", null, "if"],
    ["if", "true", id],
    [id, "found", "a"],
    ["a", null, "b"],
    ["if", "false", "c"],
  ]);
  const moved = (after.layout?.a?.x ?? 0) - 340;
  expect(moved).toBeGreaterThan(0);
  expect(after.layout).toMatchObject({
    m: { x: 0, y: 0 },
    if: { x: 160, y: 0 },
    b: { x: 500 + moved, y: 0 },
    c: { x: 340, y: 180 },
  });

  await page.keyboard.press("Control+z");
  await expect(lines(page)).toHaveCount(4);
  await expect
    .poll(async () => (await draftIn(database, workflowId)).layout)
    .toEqual(before.layout);
  expect(linesOf(await draftIn(database, workflowId))).toEqual(linesOf(before));
});

test("a step is added behind the way out that the person means", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("forks");
  const draft = placed(
    draftOf(
      [MANUAL, ["if", "condition", "Is_big", IS_BIG], format("a", "Yes")],
      ["m > if", "if:true > a"],
    ),
    { m: [0, 0], if: [200, 0], a: [480, 0] },
  );
  const { path, workflowId } = await addWorkflow(database, "forks", draft);
  const newest = async (steps: number) => {
    await expect
      .poll(async () => (await draftIn(database, workflowId)).steps.length)
      .toBe(steps);
    return (await draftIn(database, workflowId)).lines.at(-1);
  };
  await page.goto(path);

  // Only the way that leads nowhere has a “+”.
  const plus = page.getByRole("button", { name: /^Add a step after Is big/ });
  await expect(plus).toHaveCount(1);
  await plus.click();
  const menu = page.getByRole("dialog", { name: "Insert step" });
  await menu.getByRole("button", { name: "Google Sheets" }).click();
  await menu.getByRole("button", { name: "Add Row" }).click();
  expect(await newest(4)).toMatchObject({ from: "if", branch: "false" });
  await expect(plus).toHaveCount(0);

  // The list of all steps joins nothing by itself, also with a step selected.
  await page.getByRole("button", { name: "Undo" }).first().click();
  await box(page, "Is_big").click();
  await page.getByRole("button", { name: "Add step", exact: true }).click();
  const list = page.getByRole("dialog", { name: "Add step" });
  await list.getByRole("button", { name: "Wait" }).click();
  await newest(4);
  await expect(lines(page)).toHaveCount(2);
});

test("two loose steps are joined by hand, from either of them", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("by-hand");
  const draft = placed(
    draftOf(
      [MANUAL, ["if", "condition", "Is_big", IS_BIG], format("a", "Next")],
      [],
    ),
    { m: [0, 0], if: [300, 40], a: [620, 0] },
  );
  const { path, workflowId } = await addWorkflow(database, "by-hand", draft);
  const saved = async () =>
    (await draftIn(database, workflowId)).lines.map(
      ({ from, branch, to }) => `${from}${branch ? `:${branch}` : ""} > ${to}`,
    );
  await page.goto(path);

  // From the “+” behind a step, to anywhere on the next one.
  await page.getByRole("button", { name: /^Add a step after Start/ }).hover();
  await page.mouse.down();
  await box(page, "Is_big").hover();
  await expect(page.getByText("Release to connect")).toBeVisible();
  await page.mouse.up();
  await expect.poll(saved).toEqual(["m > if"]);

  // Back from a step to the lower half of the one before it, which is “False”.
  await page
    .locator('.react-flow__node[data-id="a"] .react-flow__handle.target')
    .hover();
  await page.mouse.down();
  await box(page, "Is_big").hover({ position: { x: 34, y: 52 } });
  await page.mouse.up();
  await expect.poll(saved).toEqual(["m > if", "if:false > a"]);

  // A click on a “+” still opens the list.
  await page.getByRole("button", { name: /^Add a step after Is big/ }).click();
  await expect(page.getByRole("dialog", { name: "Insert step" })).toBeVisible();
});

test("a line is deleted with its button, and only where it is alone", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("lines");
  const draft = placed(
    draftOf(
      [MANUAL, format("a", "First"), format("b", "Second")],
      ["m > a", "m > b"],
    ),
    { m: [0, 0], a: [500, 0], b: [500, 200] },
  );
  const { path, workflowId } = await addWorkflow(database, "lines", draft);
  await page.goto(path);
  const remove = page.getByRole("button", { name: "Delete connection" });

  // Where both lines are one, nobody could say which of them is meant.
  const way = await step(page, "Start")
    .locator(".react-flow__handle.source")
    .boundingBox();
  if (!way) throw new Error("The step has no way out");
  await page.mouse.move(way.x + way.width + 16, way.y + way.height / 2);
  await page.waitForTimeout(200);
  await expect(remove).toHaveCount(0);

  await pointAt(page, "m", "b");
  await remove.click();
  await expect(lines(page)).toHaveCount(1);
  await expect
    .poll(async () =>
      (await draftIn(database, workflowId)).lines.map(({ to }) => to),
    )
    .toEqual(["a"]);
  await expect(page.locator(".react-flow__node")).toHaveCount(3);
});

test("several steps are copied with the lines between them, and deleted", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("several");
  const { path } = await addWorkflow(
    database,
    "several",
    placed(
      draftOf(
        [MANUAL, format("a", "First"), format("b", "Second")],
        ["m > a", "a > b"],
      ),
      { m: [0, 0], a: [240, 0], b: [480, 0] },
    ),
  );
  await page.goto(path);
  await box(page, "First").click();
  await box(page, "Second").click({ modifiers: ["Shift"] });
  await expect(page.getByText("2 selected")).toBeVisible();
  await page.getByRole("button", { name: "Copy", exact: true }).click();
  await expect(page.locator(".react-flow__node")).toHaveCount(5);
  await expect(lines(page)).toHaveCount(3);

  // The copies are selected now.
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.locator(".react-flow__node")).toHaveCount(3);
  await expect(lines(page)).toHaveCount(2);
  await expect(step(page, "First")).toBeVisible();
});

test("a Switch gets as high as its steps, so that its lines are straight", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("stretched");
  const cities = ["Mumbai", "Delhi", "Pune", "Chennai"];
  const draft = placed(
    draftOf(
      [
        MANUAL,
        [
          "s",
          "switch",
          "City",
          {
            cases: cities.map((name) => ({
              id: name,
              name,
              value: "a",
              operator: "equals",
              compareTo: name,
            })),
          },
        ],
        ...cities.map((name) => format(name, `${name}_team`)),
      ],
      ["m > s", ...cities.map((name) => `s:${name} > ${name}`)],
    ),
    {
      m: [0, 0],
      s: [200, 0],
      Mumbai: [600, -200],
      Delhi: [600, -40],
      Pune: [600, 120],
      Chennai: [600, 280],
    },
  );
  const { path, workflowId } = await addWorkflow(database, "stretched", draft);
  await page.goto(path);

  /** By how much each line goes up or down. */
  const bends = () =>
    lines(page)
      .locator(".line-target")
      .evaluateAll((paths: DrawnPath[]) =>
        paths.map((path) =>
          Math.round(
            path.getPointAtLength(path.getTotalLength()).y -
              path.getPointAtLength(0).y,
          ),
        ),
      );
  const layout = async () => (await draftIn(database, workflowId)).layout;
  /** Without the zoom. */
  const height = () =>
    box(page, "City").evaluate((list: { offsetHeight: number }) => {
      return list.offsetHeight;
    });

  // It opens as it was saved.
  await expect(box(page, "City")).toBeVisible();
  const before = await height();
  expect((await bends()).filter((bend) => bend !== 0)).toHaveLength(4);

  await page.getByRole("button", { name: "Tidy workflow" }).click();
  await expect.poll(bends).toEqual([0, 0, 0, 0, 0]);
  const stretched = await height();
  expect(stretched).toBeGreaterThan(before + 250);
  await expect.poll(async () => (await layout())?.s?.rows).toBeDefined();

  // A step that is moved by hand bends only its own line.
  await page.reload();
  await expect.poll(bends).toEqual([0, 0, 0, 0, 0]);
  await box(page, "Chennai_team").hover();
  const area = await box(page, "Chennai_team").boundingBox();
  if (!area) throw new Error("The step is not on the canvas");
  await page.mouse.down();
  await page.mouse.move(area.x + 60, area.y + 90, { steps: 10 });
  await page.mouse.up();
  await expect
    .poll(async () => (await bends()).filter((bend) => bend !== 0))
    .toHaveLength(1);
  expect(await height()).toBe(stretched);

  await page.getByRole("button", { name: "Tidy workflow" }).click();
  await expect.poll(bends).toEqual([0, 0, 0, 0, 0]);
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  await expect.poll(bends).toEqual([0, 0, 0, 0, 0]);
  expect(await height()).toBe(stretched);
});

const names = (page: Page) =>
  page.locator(".react-flow__node .step-name").allTextContents();
/** Where each step is, in the units of the canvas. */
const places = (page: Page) =>
  page
    .locator(".react-flow__node")
    .evaluateAll((steps: { style: { transform: string } }[]) =>
      steps.map(({ style }) =>
        (style.transform.match(/-?[\d.]+/g) ?? []).map(Number),
      ),
    );

test("Ctrl+F finds a step, and the keyboard goes on from there", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("finds");
  const draft = placed(
    draftOf(
      [
        MANUAL,
        ["if", "condition", "Is_big", IS_BIG],
        format("a", "Write_total"),
        format("b", "New_total"),
      ],
      ["m > if", "if:true > a", "if:false > b"],
    ),
    { m: [0, 0], if: [200, 0], a: [400, 0], b: [3000, 900] },
  );
  const { path } = await addWorkflow(database, "finds", draft);
  await page.goto(path);
  await expect(step(page, "Start")).toBeVisible();

  await page.keyboard.press("Control+f");
  const field = page.getByRole("combobox", { name: "Find a step" });
  await expect(field).toBeFocused();
  const found = page.getByRole("option");
  await expect(found).toHaveCount(4);
  await field.fill("invoice");
  await page.getByRole("button", { name: "Clear search" }).click();
  await expect(field).toBeFocused();
  await field.fill("total");
  await expect(found).toHaveCount(2);
  // What a step does is searched too.
  await field.fill("condition");
  await expect(found).toHaveText([/Is big/]);
  await field.fill("total");
  await field.press("ArrowDown");
  await field.press("Enter");
  await expect(field).toHaveCount(0);

  const last = step(page, "New_total");
  await expect(last).toHaveClass(/selected/);
  await expect(last).toBeFocused();
  await expect(last).toBeInViewport();
  // It moves by 1, and by 10 with Shift. However often, it is taken back at once.
  const [, , , from = []] = await places(page);
  const [x = 0, y = 0] = from;
  await page.keyboard.press("ArrowRight");
  await page.keyboard.down("Shift");
  await page.keyboard.down("ArrowDown");
  await page.keyboard.down("ArrowDown");
  await page.keyboard.up("ArrowDown");
  await page.keyboard.up("Shift");
  await expect
    .poll(async () => (await places(page))[3])
    .toEqual([x + 1, y + 20]);
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await places(page))[3]).toEqual([x + 1, y]);

  await page.keyboard.press("Enter");
  const panel = page.getByRole("dialog");
  await expect(panel).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);

  // Escape closes the search first, and only then takes the selection away.
  await page.getByRole("button", { name: "Find a step" }).click();
  await expect(field).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(field).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Find a step" })).toBeFocused();
  await expect(last).toHaveClass(/selected/);
  await last.focus();
  await page.keyboard.press("Escape");
  await expect(last).not.toHaveClass(/selected/);

  await page.keyboard.press("1");
  await expect(page.getByText("100%")).toBeVisible();
  await page.keyboard.press("0");
  await expect(page.getByText("100%")).toHaveCount(0);
  await expect(step(page, "Start")).toBeInViewport();
});

test("steps are copied with the keyboard, also into another workflow", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("copies");
  const draft = placed(
    draftOf(
      [
        MANUAL,
        ["if", "condition", "Is_big", IS_BIG],
        format("a", "Yes"),
        format("b", "No"),
      ],
      ["m > if", "if:true > a", "if:false > b"],
    ),
    { m: [0, 0], if: [200, 0], a: [400, 0], b: [400, 200] },
  );
  const first = await addWorkflow(database, "copies", draft);
  const second = await addWorkflow(
    database,
    "copies",
    placed(draftOf([MANUAL], []), { m: [0, 0] }),
    "Another",
  );
  await page.goto(first.path);
  await expect(step(page, "Start")).toBeVisible();
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Control+c");
  await page.keyboard.press("Control+v");
  // There is only one manual trigger.
  await expect(page.locator(".react-flow__node")).toHaveCount(7);
  await expect(lines(page)).toHaveCount(5);
  await page.keyboard.press("Control+z");
  await expect(page.locator(".react-flow__node")).toHaveCount(4);

  await page.goto(second.path);
  // The server draws the step too, but only the browser shows it and has the keys.
  await expect(step(page, "Start")).toBeVisible();
  await expect(page.locator(".react-flow__node")).toHaveCount(1);
  await page.keyboard.press("Control+v");
  await expect(page.locator(".react-flow__node")).toHaveCount(4);
  expect(new Set(await names(page)).size).toBe(4);
  await expect
    .poll(async () => {
      const { steps, lines } = await draftIn(database, second.workflowId);
      return [steps.length, lines.map(({ branch }) => branch).toSorted()];
    })
    .toEqual([4, ["false", "true"]]);
});

test("the canvas tells how a run is doing until the person closes it", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("told");
  const draft = placed(
    draftOf(
      [MANUAL, format("a", "First"), format("b", "Second"), format("c", "End")],
      ["m > a", "a > b", "b > c"],
    ),
    { m: [0, 0], a: [200, 0], b: [400, 0], c: [600, 0] },
  );
  const { path } = await addWorkflow(database, "told", draft);
  const run = (status: string, state: string, error: string | null = null) => ({
    id: "run",
    name: "Orders_12",
    status,
    isOver: error !== null,
    states: { m: "success", a: "success", b: state },
    steps: [
      { id: "a", name: "First", state: "success", error: null },
      { id: "b", name: "Second", state, error },
    ],
  });
  let sent = [run("running", "loading")];
  await page.route("**/live", (route) =>
    route.fulfill({
      contentType: "text/event-stream",
      body: sent.map((view) => `data: ${JSON.stringify(view)}\n\n`).join(""),
    }),
  );
  await page.goto(path);
  const message = page.getByRole("status").filter({ hasText: "Orders_12" });
  await expect(message).toContainText("Orders_12 is running");
  await expect(message).toContainText("Now at “Second”");
  await expect(step(page, "Second")).toContainText("Running");
  await expect(step(page, "End").getByText("Not reached")).toBeVisible();
  await expect(page.locator(".step-line[data-taken]")).toHaveCount(2);

  sent = [...sent, run("failed", "error", "No such column")];
  await page.reload();
  await expect(message).toContainText("Orders_12 stopped at “Second”");
  await expect(message).toContainText("No such column");
  await expect(message.getByRole("link", { name: "Open run" })).toHaveAttribute(
    "href",
    "/executions/run",
  );
  await message.getByRole("button", { name: "View step" }).click();
  await expect(step(page, "Second")).toHaveClass(/selected/);

  await message.getByRole("button", { name: "Close" }).click();
  await expect(message).toHaveCount(0);
  await expect(step(page, "End").getByText("Not reached")).toBeHidden();
  await expect(step(page, "End").getByText("Format Text")).toBeVisible();
  await expect(page.locator(".step-line[data-taken]")).toHaveCount(0);
});
