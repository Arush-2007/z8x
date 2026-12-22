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
import { panelPage } from "./settings";
import { expect } from "./setup";

export const aStep = (
  id: string,
  type: string,
  settings: JsonObject = {},
): WorkflowStep => ({
  id,
  name: `${type.toUpperCase().replaceAll("-", "_")}_1`,
  type,
  version: 1,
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
  const folded = panel.locator('[data-slot="collapsible-trigger"]');
  for (const group of await folded.all()) {
    if ((await group.getAttribute("aria-expanded")) === "false") {
      await group.click();
    }
  }
  const controls = panel.locator(
    // Radix adds hidden inputs, which hold the same.
    "input:not([aria-hidden]), textarea, [role=combobox], [role=radio], [role=switch]",
  );
  return Promise.all(
    (await controls.all()).map(async (control) => {
      const role = await control.getAttribute("role");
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
  await panel.getByRole("combobox", { name: setting }).click();
  await panel.page().getByRole("option", { name: option, exact: true }).click();
  // The panel is out of reach until the list has gone.
  await expect(panel).toBeVisible();
}

/** The list of fields beside the panel. */
export const pickerOf = (page: Page): Locator =>
  page.getByRole("dialog", { name: "Insert a field" });

/** A workflow in the database, published, with these steps and no lines. */
export async function addWorkflow(
  database: Database,
  workspaceId: string,
  steps: WorkflowStep[],
): Promise<{ workspaceId: string; workflowId: string; versionId: string }> {
  const draft = workflowDraft.parse({ inputs: [], lines: [], steps });
  const { id: workflowId } = await database.workflow.create({
    data: { workspaceId, name: "Test", draft },
  });
  const version = await saveWorkflowVersion(database, {
    workspaceId,
    workflowId,
    document: prepareVersion(draft, nodes),
    isPrivate: false,
    nodes,
  });
  if (!version) throw new Error("The workflow was not found");
  return { workspaceId, workflowId, versionId: version.id };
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
