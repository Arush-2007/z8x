import type { WorkflowStep } from "@z8x/core/contracts";
import type { NodeDescription } from "@z8x/core/node-format";
import type { DraftProblem } from "@z8x/core/references";

/** What the editor gives the settings panel of a step. */
export interface StepPanelProps {
  step: WorkflowStep;
  node: NodeDescription;
  /** Every step that runs before this one, in the order they run. */
  earlierSteps: { step: WorkflowStep; node: NodeDescription }[];
  /** Names that a rename may not take. */
  usedNames: string[];
  problems: DraftProblem[];
  workflowId: string;
  /** Changes the canvas and saves at once. Undo takes it back. */
  onSave(
    change: Pick<WorkflowStep, "name" | "settings" | "connectionId">,
  ): void;
  onClose(): void;
}
