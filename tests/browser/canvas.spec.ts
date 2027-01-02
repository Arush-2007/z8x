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

  // The list of all steps asks, and a trigger stands alone.
  await page.getByRole("button", { name: "Undo" }).first().click();
  await box(page, "Is_big").click();
  await page.getByRole("button", { name: "Add step", exact: true }).click();
  const list = page.getByRole("dialog", { name: "Add step" });
  await expect(list.getByRole("radio", { name: "False" })).toBeChecked();
  await list.getByRole("button", { name: "Wait" }).click();
  expect(await newest(4)).toMatchObject({ from: "if", branch: "false" });
  await page.getByRole("button", { name: "Add step", exact: true }).click();
  await list.getByRole("button", { name: "Webhook Trigger" }).click();
  await newest(5);
  await expect(lines(page)).toHaveCount(3);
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
