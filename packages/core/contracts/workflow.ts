import { z } from "zod";

/**
 * A step's permanent id. References store it, so it never changes when the step
 * is renamed. No dots, because a dot ends the step id in `@<step.field>@`.
 * `inputs` is taken: `@<inputs.name>@` reads one of the workflow's own inputs.
 */
const stepId = z
  .string()
  .regex(/^[A-Za-z0-9_-]+$/, "A step id has only letters, digits, _ and -")
  .refine((id) => id !== "inputs", "A step cannot use the id “inputs”");

const workflowStep = z.object({
  id: stepId,
  /** What people see. Free to change. */
  name: z.string().min(1),
  /** The node's folder in `packages/nodes`, and the version it was saved with. */
  type: z.string().min(1),
  version: z.int().positive(),
  connectionId: z.string().nullable().default(null),
  settings: z.record(z.string(), z.json()),
});

const workflowLine = z.object({
  from: stepId,
  to: stepId,
  /** Which branch of `from` this line leaves by, for nodes with branches. */
  branch: z.string().nullable().default(null),
});

/** Something a workflow asks its owner for, such as a payment deadline. */
const workflowInput = z.object({
  name: z.string().regex(/^[A-Za-z0-9_-]+$/),
  label: z.string().min(1),
  kind: z.enum(["text", "number", "date", "file"]),
  value: z.json(),
});

/** Where each step is on the canvas, by step id. The engine never reads it. */
const layout = z.record(
  stepId,
  z.object({
    x: z.number(),
    y: z.number(),
    /** How far down each way out of a list is, by branch. Without it, close together. */
    rows: z.record(z.string(), z.number()).optional(),
    /** A list that is drawn as small as any other step. */
    isFolded: z.boolean().optional(),
  }),
);

/** Steps that a person has put together on the canvas. The engine never reads it. */
const box = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(60),
  colour: z.enum(["teal", "purple", "blue", "amber", "rose", "slate"]),
  /** Missing until somebody folds or opens a box of the workflow. */
  isFolded: z.boolean().optional(),
  /** A step is in one box at most. Its place is in the layout, as always. */
  steps: z.array(stepId),
});

/**
 * The value that tells the runs apart: a field of what a step gives, such as an
 * order number. Without one, or in a run that never had it, runs are numbered.
 */
const runName = z.object({
  stepId,
  /** As in a reference. */
  path: z.string().min(1),
});

/** What the editor saves as a draft. */
export const workflowDraft = z
  .object({
    inputs: z.array(workflowInput),
    steps: z.array(workflowStep),
    lines: z.array(workflowLine),
    runName: runName.optional(),
    boxes: z.array(box).optional(),
    /** Missing in older drafts, and for steps that nobody has placed yet. */
    layout: layout.optional(),
  })
  .superRefine(({ steps, lines }, context) => {
    const ids = new Set<string>();
    for (const { id } of steps) {
      if (ids.has(id)) {
        context.addIssue({
          code: "custom",
          path: ["steps"],
          message: `Two steps have the id “${id}”`,
        });
      }
      ids.add(id);
    }
    for (const { from, to } of lines) {
      if (!ids.has(from) || !ids.has(to)) {
        context.addIssue({
          code: "custom",
          path: ["lines"],
          message: `A line joins “${from}” to “${to}”, but one of them is missing`,
        });
      }
    }
  });

/** What a workflow version stores. It never changes after it is saved. */
export const publishedWorkflow = workflowDraft.safeExtend({
  /**
   * For each step whose output is used, the later steps that refer to it. The
   * engine saves these outputs in full, and only a sample of the others.
   */
  usedBy: z.record(z.string(), z.array(z.string())),
});

export type WorkflowDraft = z.infer<typeof workflowDraft>;
export type WorkflowBox = z.infer<typeof box>;
export type WorkflowStep = z.infer<typeof workflowStep>;
export type PublishedWorkflow = z.infer<typeof publishedWorkflow>;
