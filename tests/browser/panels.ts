import type { Locator, Page } from "@playwright/test";
import { type Database, saveWorkflowVersion } from "@z8x/adapters/postgres";
import {
  type JsonObject,
  type WorkflowStep,
  workflowDraft,
} from "@z8x/core/contracts";
import type { NodeDescription } from "@z8x/core/node-format";
import { type DraftProblem, prepareVersion } from "@z8x/core/references";
import { nodes } from "@z8x/nodes";
import type { ReturnedLogin } from "../../apps/web/editor/step-panel-props";
import { type Person, panelPage } from "./settings";
import { addWorkflow, expect } from "./setup";

export const aStep = (
  id: string,
  type: string,
  settings: JsonObject = {},
  version = 1,
): WorkflowStep => ({
  id,
  name: `${type.toUpperCase().replaceAll("-", "_")}_1`,
  type,
  version,
  connectionId: null,
  settings,
});

/** Opens the page that has only the panels, with these steps in a row. */
export async function openPage(
  page: Page,
  test: {
    steps: WorkflowStep[];
    workflowId?: string;
    nodes?: NodeDescription[];
    problems?: DraftProblem[];
    returned?: ReturnedLogin;
  },
): Promise<void> {
  await page.addInitScript({
    content: `window.panelTest = ${JSON.stringify(test)}`,
  });
  await page.goto(panelPage);
}

export async function openPanel(page: Page, name: string): Promise<Locator> {
  await page.getByRole("button", { name: `Open ${name}`, exact: true }).click();
  const panel = page.getByRole("dialog", { name, exact: true });
  await expect(panel).toBeVisible();
  return panel;
}

/** Saves, and waits until the panel has closed. */
export async function save(panel: Locator): Promise<void> {
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(panel).toBeHidden();
}

/** A step as the page has it now. */
export async function savedStep(page: Page, id: string): Promise<WorkflowStep> {
  const steps: WorkflowStep[] = JSON.parse(
    (await page.getByTestId("steps").textContent()) ?? "[]",
  );
  const step = steps.find((step) => step.id === id);
  if (!step) throw new Error(`There is no step ${id}`);
  return step;
}

/** Everything that a person sees filled in, with the folded settings opened. */
export async function filledIn(panel: Locator): Promise<string[]> {
  const options = panel.getByRole("button", { name: "Options", exact: true });
  if (
    (await options.count()) &&
    (await options.getAttribute("aria-pressed")) === "false"
  )
    await options.click();
  for (const toggle of await panel
    .getByRole("button", { name: "Comparison options" })
    .all()) {
    if ((await toggle.getAttribute("aria-expanded")) === "false")
      await toggle.click();
  }
  const controls = panel.locator(
    // Radix adds hidden inputs, which hold the same.
    "[contenteditable=true],input:not([aria-hidden]), textarea, [role=combobox], [role=radio], [role=switch]",
  );
  return Promise.all(
    (await controls.all()).map(async (control) => {
      const role = await control.getAttribute("role");
      if (role === "textbox") return editorText(control);
      if (role === null) return control.inputValue();
      return role === "combobox"
        ? control.innerText()
        : `${await control.getAttribute("aria-checked")}`;
    }),
  );
}

export async function choose(
  panel: Locator,
  setting: string,
  option: string,
): Promise<void> {
  await panel.getByRole("combobox", { name: setting, exact: true }).click();
  await panel.page().getByRole("option", { name: option, exact: true }).click();
  // The panel is out of reach until the list has gone.
  await expect(panel).toBeVisible();
}

export const textbox = (panel: Locator, name: string): Locator =>
  panel.getByRole("textbox", { name, exact: true });

/** A card beside the panel, such as “Options”. */
export const side = (panel: Locator, name: string): Locator =>
  panel.getByRole("dialog", { name, exact: true });

export const openOptions = (panel: Locator): Promise<void> =>
  panel.getByRole("button", { name: "Options", exact: true }).click();

/** The list of fields beside the panel. */
export const pickerOf = (page: Page): Locator =>
  page.getByRole("dialog", { name: "Select field" });

/** Publishes a workflow as it is in the database. */
export async function publish(
  database: Database,
  workflow: { workspaceId: string; workflowId: string },
): Promise<{ versionId: string }> {
  const { draft } = await database.workflow.findUniqueOrThrow({
    where: { id: workflow.workflowId },
  });
  const version = await saveWorkflowVersion(database, {
    ...workflow,
    document: prepareVersion(workflowDraft.parse(draft), nodes),
    isPrivate: false,
    nodes,
  });
  if (!version) throw new Error("The workflow was not found");
  return { versionId: version.id };
}

/** A published workflow with these steps and no lines. */
export async function addPublished(
  database: Database,
  person: Person,
  steps: WorkflowStep[],
): Promise<{ workspaceId: string; workflowId: string; versionId: string }> {
  const draft = workflowDraft.parse({ inputs: [], lines: [], steps });
  const { workspaceId, workflowId } = await addWorkflow(
    database,
    person,
    draft,
  );
  const version = await publish(database, { workspaceId, workflowId });
  return { workspaceId, workflowId, ...version };
}

/** A finished run of a workflow, with what each step gave. */
export async function addRun(
  database: Database,
  {
    workspaceId,
    workflowId,
    versionId,
  }: { workspaceId: string; workflowId: string; versionId: string },
  startNode: string,
  triggerData: JsonObject[],
  outputs: Record<string, JsonObject> = {},
): Promise<void> {
  const { id: runId } = await database.run.create({
    data: {
      workspaceId,
      workflowId,
      workflowVersionId: versionId,
      startNode,
      triggerData,
      status: "succeeded",
      finishedAt: new Date(),
    },
  });
  await database.runStep.createMany({
    data: Object.entries(outputs).map(([nodeId, output]) => ({
      workspaceId,
      runId,
      nodeId,
      itemIndex: -1,
      status: "succeeded" as const,
      output,
    })),
  });
}

/** Read both plain text and each chip's full underlying reference. */
export function editorText(control: Locator) {
  return control.evaluate(
    (el: {
      childNodes: ArrayLike<{
        dataset?: { reference?: string };
        textContent: string | null;
      }>;
    }) =>
      Array.from(
        el.childNodes,
        (node) => node.dataset?.reference ?? node.textContent,
      ).join(""),
  );
}
export async function expectText(control: Locator, value: string | RegExp) {
  const actual = expect.poll(() => editorText(control));
  if (typeof value === "string") await actual.toBe(value);
  else await actual.toMatch(value);
}
