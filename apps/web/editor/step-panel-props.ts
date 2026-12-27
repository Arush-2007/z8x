import type { WorkflowDraft, WorkflowStep } from "@z8x/core/contracts";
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
    /** What it means for the rest of the workflow. Null if it means nothing. */
    follow?: (draft: WorkflowDraft) => WorkflowDraft | null,
  ): void;
  onClose(): void;
  /**
   * Saves the draft now, before the person leaves for an app to log in there.
   * False when it could not be saved.
   */
  saveDraft(): Promise<boolean>;
  /** Set when the person has just come back from logging in at an app. */
  returned: ReturnedLogin | null;
}

export interface ReturnedLogin {
  stepId: string;
  /** The account that is connected now, or null if it did not work. */
  connectionId: string | null;
  /** Why it did not work: a `LoginAnswer`, or whatever was in the address. */
  answer: string | null;
  /** The permissions that the person left out, as the address holds them. */
  missing: string | null;
}
