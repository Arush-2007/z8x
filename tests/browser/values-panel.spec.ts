import type { Locator, Page } from "@playwright/test";
import type { JsonObject } from "@z8x/core/contracts";
import { aStep, choose, openPage, openPanel, save, savedStep } from "./panels";
import { expect, test } from "./setup";

const NAME = "FORMAT_TEXT_1";
const value = (name: string, more: JsonObject = {}): JsonObject => ({
  id: `id-of-${name}`,
  name,
  text: `@<hook.body.${name}>@`,
  letters: "as-written",
  keep: "everything",
  leaveOut: [],
  mustBe: "anything",
  ifUnfit: "keep",
  find: "",
  replaceWith: "",
  ifEmpty: "",
  ...more,
});
const VALUES = [
  value("customer", { letters: "upper", leaveOut: ["hyphens", "dots"] }),
  value("vehicle", { letters: "upper", keep: "letters-digits" }),
  value("phone", { keep: "mobile" }),
];

async function setUp(page: Page, values: JsonObject[]): Promise<Locator> {
  // What the webhook gave in the last run.
  await page.route("**/samples?*", (route) =>
    route.fulfill({
      json: {
        given: {
          hook: {
            isTooLarge: false,
            fields: [
              {
                path: "body.vehicle",
                name: "vehicle",
                example: "rj-34 ca 6760",
              },
            ],
          },
        },
      },
    }),
  );
  await openPage(page, {
    steps: [
      aStep("hook", "webhook-trigger"),
      { ...aStep("text", "format-text", { values }), version: 2 },
      {
        ...aStep("last", "format-text", {
          values: [value("copy", { text: "@<text.values.vehicle>@" })],
        }),
        name: "LAST",
        version: 2,
      },
    ],
  });
  return openPanel(page, NAME);
}
const names = (panel: Locator) =>
  panel
    .getByRole("listitem")
    .getByRole("button", { name: /^Edit / })
    .evaluateAll((buttons) =>
      buttons.map((button) => button.getAttribute("aria-label")?.slice(5)),
    );
const result = (panel: Locator) =>
  panel.getByRole("status", { name: "Example: result" });
const saved = async (page: Page, id = "text") =>
  (await savedStep(page, id)).settings.values as JsonObject[];

test("each value has one line, and its page shows what it makes", async ({
  signedIn,
}) => {
  const page = await signedIn("values-listed");
  const panel = await setUp(page, VALUES);
  await expect(
    panel.getByText("UPPER CASE · leave out hyphens, dots"),
  ).toBeVisible();
  await expect(
    panel.getByText("Only a mobile number · else keep it as written"),
  ).toBeVisible();

  await panel.getByRole("button", { name: "Edit vehicle" }).click();
  await expect(
    panel.getByRole("heading", { name: "Value 2 of 3" }),
  ).toBeVisible();
  await expect(panel.getByLabel("Name", { exact: true })).toBeFocused();
  // Beside the text, and not beside the name.
  await expect(
    panel.getByRole("button", { name: "Insert a field" }),
  ).toHaveCount(1);
  await expect(
    panel.getByText("Spaces and punctuation are already left out."),
  ).toBeVisible();
  // It begins with what the last run gave.
  const example = panel.getByLabel("Example", { exact: true });
  await expect(example).toHaveValue("rj-34 ca 6760");
  await expect(result(panel)).toHaveText("RJ34CA6760");

  await choose(panel, "Must be", "A whole number");
  await expect(
    panel.getByText("Does not fit. The original text is kept."),
  ).toBeVisible();
  await choose(panel, "If it does not fit", "Stop the run");
  await expect(result(panel)).toHaveText("Run stopped");
  await example.fill("34 / 1");
  await expect(result(panel)).toHaveText("341");

  // The steps that use the value find it by its new name.
  await panel.getByLabel("Name", { exact: true }).fill("car");
  await panel.getByRole("button", { name: "Save value" }).click();
  await expect(panel.getByRole("button", { name: "Edit car" })).toBeFocused();
  await panel.getByRole("button", { name: "Move car up" }).click();
  await expect.poll(() => names(panel)).toEqual(["car", "customer", "phone"]);
  await save(panel);
  expect(await saved(page)).toEqual([
    {
      ...VALUES[1],
      name: "car",
      mustBe: "whole-number",
      ifUnfit: "stop",
    },
    VALUES[0],
    // Nothing can be left out of a number, so this setting is not shown.
    { ...VALUES[2], leaveOut: undefined },
  ]);
  expect((await saved(page, "last"))[0]?.text).toBe("@<text.values.car>@");
});

test("a value needs a name and a text, and can be deleted", async ({
  signedIn,
}) => {
  const page = await signedIn("values-missing");
  const panel = await setUp(page, []);
  await expect(panel.getByText("No values yet")).toBeVisible();
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(panel.getByText("Add at least one value")).toBeVisible();

  await panel.getByRole("button", { name: "Add value" }).click();
  await panel.getByRole("button", { name: "Add value" }).click();
  const form = page.getByRole("form", { name: "New value" });
  await expect(form.getByText("Give this value a name")).toBeVisible();
  await expect(form.getByText("Add text or choose a field")).toBeVisible();
  await panel.getByRole("button", { name: "Cancel" }).click();
  await expect(panel.getByText("No values yet")).toBeVisible();

  for (const name of ["one", "two"]) {
    await panel.getByRole("button", { name: "Add value" }).click();
    await panel.getByLabel("Name", { exact: true }).fill(name);
    await panel.getByLabel("Text", { exact: true }).fill("a - b");
    await expect(result(panel)).toHaveText("a - b");
    await panel.getByRole("button", { name: "Hyphens" }).click();
    await expect(result(panel)).toHaveText("a b");
    await panel.getByRole("button", { name: "Add value" }).click();
  }
  await panel.getByRole("button", { name: "Edit one" }).click();
  await panel.getByRole("button", { name: "Delete value" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Delete value" })
    .click();
  await expect.poll(() => names(panel)).toEqual(["two"]);
  await save(panel);
  expect(await saved(page)).toMatchObject([
    { name: "two", leaveOut: ["hyphens"] },
  ]);
});
