import { type Question, question } from "@z8x/core/engine";
import { WORK_CHANNEL } from "./channels";
import type { Database } from "./client";
import { Prisma } from "./generated/client";
import { RUN_CHANNEL } from "./runs/channel";
import { toPostgresJson } from "./runs/json";
import { idOf } from "./runs-by-hand";

const { sql } = Prisma;

/** The page that shows a question and takes the answer. Opening it changes nothing. */
export const approvalLink = (approvalId: string) => `/approvals/${approvalId}`;

export interface ApprovalScope {
  workspaceId: string;
  approvalId: string;
}

export interface Approval {
  id: string;
  /**
   * `open` also while its workflow is paused. `stopped`: the run was stopped
   * before anybody answered.
   */
  state: "open" | "approved" | "rejected" | "expired" | "stopped";
  /** What was asked. Once it is approved, the texts as they were approved. */
  question: Question;
  expiresAt: Date;
  answeredAt: Date | null;
  runId: string;
  workflowId: string;
  workflowName: string;
  stepId: string;
  stepName: string;
  isTest: boolean;
}

/** The question `a` of the run `r` can still be answered. */
export const isOpenApproval = sql`(
  a.answer IS NULL AND a.expires_at > now() AND r.status = 'waiting')`;

/** Null if the workspace has no such question. */
export async function readApproval(
  database: Database,
  { workspaceId, approvalId }: ApprovalScope,
): Promise<Approval | null> {
  const [found] = await database.$queryRaw<
    (Omit<Approval, "question"> & { content: unknown; edits: unknown })[]
  >`
    SELECT a.id::text, a.content, a.edits, a.expires_at AS "expiresAt",
      a.answered_at AS "answeredAt", r.id::text AS "runId",
      w.id::text AS "workflowId", w.name AS "workflowName",
      a.node_id AS "stepId", v.is_private AS "isTest",
      CASE WHEN a.answer IS NOT NULL THEN a.answer::text
        WHEN ${isOpenApproval} THEN 'open'
        WHEN r.status = 'stopped' THEN 'stopped'
        ELSE 'expired' END AS state,
      coalesce((
        SELECT step ->> 'name' FROM jsonb_array_elements(v.document -> 'steps')
          AS step WHERE step ->> 'id' = a.node_id
      ), a.node_id) AS "stepName"
    FROM approvals a
    JOIN runs r ON r.id = a.run_id AND r.workspace_id = a.workspace_id
    JOIN workflows w ON w.id = r.workflow_id
    JOIN workflow_versions v ON v.id = r.workflow_version_id
    WHERE a.id = ${idOf(approvalId)}::uuid
      AND a.workspace_id = ${workspaceId}::uuid`;
  if (!found) return null;
  const { content, edits, ...approval } = found;
  return { ...approval, question: question.parse(edits ?? content) };
}

export type ApprovalAnswerGiven =
  /** `texts` are all texts of the question, in its order, with any changes. */
  { answer: "approved"; texts: string[] } | { answer: "rejected" };

/**
 * Saves a person's answer and puts the run back in the queue. `too-late` if
 * somebody has answered already, the time is over or the run was stopped. Null if
 * the workspace has no such question.
 */
export async function answerApproval(
  database: Database,
  { workspaceId, approvalId }: ApprovalScope,
  given: ApprovalAnswerGiven,
): Promise<"answered" | "too-late" | null> {
  return database.$transaction(async (tx) => {
    // The run is locked first, as by a worker that takes it because the time is
    // over. Whoever comes second reads what the first one did.
    const [run] = await tx.$queryRaw<{ id: string }[]>`
      SELECT r.id::text FROM runs r
      WHERE r.workspace_id = ${workspaceId}::uuid AND r.id = (
        SELECT a.run_id FROM approvals a WHERE a.id = ${idOf(approvalId)}::uuid
          AND a.workspace_id = ${workspaceId}::uuid)
      FOR UPDATE`;
    if (!run) return null;
    const [open] = await tx.$queryRaw<{ content: unknown }[]>`
      SELECT a.content FROM approvals a JOIN runs r ON r.id = a.run_id
      WHERE a.id = ${idOf(approvalId)}::uuid
        AND a.workspace_id = ${workspaceId}::uuid AND ${isOpenApproval}`;
    if (!open) return "too-late";
    const edits =
      given.answer === "approved"
        ? withTexts(question.parse(open.content), given.texts)
        : null;
    await tx.$queryRaw`
      WITH answered AS (
        UPDATE approvals SET answer = ${given.answer}::approval_result,
          edits = ${edits && toPostgresJson(edits)}::jsonb, answered_at = now()
        WHERE id = ${idOf(approvalId)}::uuid
          AND workspace_id = ${workspaceId}::uuid
        RETURNING run_id
      ),
      resumed AS (
        UPDATE runs r SET status = 'queued', wake_at = now()
        FROM answered WHERE r.id = answered.run_id
        RETURNING r.id
      )
      SELECT pg_notify(${WORK_CHANNEL}, '')::text AS woken,
        pg_notify(${RUN_CHANNEL}, id::text)::text AS told FROM resumed`;
    return "answered";
  });
}

/** Only the texts come from the page. What they belong to stays as it was asked. */
function withTexts(asked: Question, texts: string[]): Question {
  if (texts.length !== asked.texts.length) {
    throw new Error("An answer needs every text of its question");
  }
  return {
    ...asked,
    texts: asked.texts.map((text, index) => ({
      ...text,
      text: texts[index] ?? text.text,
    })),
  };
}
