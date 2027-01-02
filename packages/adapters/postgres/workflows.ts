import type { WorkflowDraft } from "@z8x/core/contracts";
import type { Database } from "./client";
import { Prisma } from "./generated/client";
import { type StoppedBecause, stoppedBecause } from "./stopped";

const { sql } = Prisma;

/**
 * Whether publishing the draft of a workflow `w` would change anything. Moving steps
 * on the canvas and putting them in boxes does not. True while nothing is published.
 */
export const hasChanges = sql`NOT EXISTS (
  SELECT 1 FROM workflow_versions v
  WHERE v.id = w.active_version_id AND v.workspace_id = w.workspace_id
    AND v.document - 'usedBy' - 'layout' - 'boxes' = w.draft - 'layout' - 'boxes')`;

/** When the latest run of a workflow `w` began, also one that is deleted by now. */
export const lastRunAt = sql`(SELECT max(l.created_at) FROM run_lines l
  WHERE l.workflow_id = w.id AND l.workspace_id = w.workspace_id)`;

export interface WorkflowSummary {
  id: string;
  name: string;
  /** Triggers start only a workflow that is published. */
  isPublished: boolean;
  /** Null as long as nobody has closed it for good. */
  closedAt: Date | null;
}

/** One workflow, as its own workspace names it. */
export interface WorkflowPlace {
  workspaceId: string;
  workflowId: string;
}

/** A workflow as the list shows it. */
export interface ListedWorkflow {
  id: string;
  name: string;
  isPublished: boolean;
  /** The draft has changes that are not published. */
  hasChanges: boolean;
  /** Why it starts nothing now. */
  stopped: StoppedBecause | null;
  /** A person or failures in a row paused it. Somebody can resume it. */
  isPaused: boolean;
  /** Null before the first run. */
  lastRunAt: Date | null;
  closedAt: Date | null;
  /** That of the workspace. */
  timeZone: string;
}

export interface WorkflowList {
  workflows: ListedWorkflow[];
  page: number;
  pages: number;
  /** How many the workspace has, whatever was searched for. */
  current: number;
  closed: number;
}

const summary = {
  id: true,
  name: true,
  activeVersionId: true,
  closedAt: true,
} as const;

const EMPTY_DRAFT: WorkflowDraft = { inputs: [], steps: [], lines: [] };

/**
 * Either the workflows that were closed or the others. Those changed or closed last
 * come first. A page after the last gives the last.
 */
export async function listWorkflows(
  database: Database,
  {
    workspaceId,
    isClosed,
    search,
    page,
    pageSize,
  }: {
    workspaceId: string;
    isClosed: boolean;
    search: string;
    page: number;
    pageSize: number;
  },
): Promise<WorkflowList> {
  const isFound = sql`(w.workspace_id = ${workspaceId}::uuid
    AND (w.closed_at IS NOT NULL) = ${isClosed}
    AND w.name ILIKE ${`%${asTyped(search)}%`})`;
  const [counted] = await database.$queryRaw<
    { found: number; current: number; closed: number }[]
  >`
    SELECT count(*) FILTER (WHERE ${isFound})::int AS found,
      count(*) FILTER (WHERE w.closed_at IS NULL)::int AS current,
      count(w.closed_at)::int AS closed
    FROM workflows w WHERE w.workspace_id = ${workspaceId}::uuid`;
  const { found = 0, current = 0, closed = 0 } = counted ?? {};
  const pages = Math.max(1, Math.ceil(found / pageSize));
  const shown = Math.min(Math.max(1, page), pages);
  const newestFirst = sql`coalesce(w.closed_at, w.updated_at) DESC, w.id`;
  // Picks the page first, so that only its workflows are looked at.
  const workflows = await database.$queryRaw<ListedWorkflow[]>`
    SELECT w.id::text, w.name, w.active_version_id IS NOT NULL AS "isPublished",
      ${hasChanges} AS "hasChanges", ${stoppedBecause} AS stopped,
      w.paused_at IS NOT NULL AS "isPaused", w.closed_at AS "closedAt",
      s.time_zone AS "timeZone", ${lastRunAt} AS "lastRunAt"
    FROM (
      SELECT * FROM workflows w WHERE ${isFound} ORDER BY ${newestFirst}
      LIMIT ${pageSize} OFFSET ${(shown - 1) * pageSize}
    ) w JOIN workspaces s ON s.id = w.workspace_id
    ORDER BY ${newestFirst}`;
  return { workflows, page: shown, pages, current, closed };
}

/** Returns null if the workspace has no such workflow. */
export async function readWorkflow(
  database: Database,
  { workspaceId, workflowId }: WorkflowPlace,
): Promise<WorkflowSummary | null> {
  if (!isUuid(workflowId)) return null;
  const row = await database.workflow.findFirst({
    where: { id: workflowId, workspaceId },
    select: summary,
  });
  return row && asSummary(row);
}

export async function createWorkflow(
  database: Database,
  { workspaceId, name }: { workspaceId: string; name: string },
): Promise<{ id: string }> {
  return database.workflow.create({
    data: { workspaceId, name, draft: EMPTY_DRAFT },
    select: { id: true },
  });
}

/** Returns false if the workspace has no such workflow, or if it was closed. */
export async function renameWorkflow(
  database: Database,
  { workspaceId, workflowId, name }: WorkflowPlace & { name: string },
): Promise<boolean> {
  if (!isUuid(workflowId)) return false;
  const { count } = await database.workflow.updateMany({
    where: { id: workflowId, workspaceId, closedAt: null },
    data: { name },
  });
  return count > 0;
}

/**
 * Copies the draft under a new name. The copy is not published, so nothing
 * starts it. Returns null if the workspace has no such workflow.
 */
export async function copyWorkflow(
  database: Database,
  { workspaceId, workflowId }: WorkflowPlace,
): Promise<{ id: string; name: string } | null> {
  const source = await readWorkflow(database, { workspaceId, workflowId });
  if (!source) return null;
  const alike = await database.workflow.findMany({
    where: {
      workspaceId,
      name: { startsWith: asTyped(`${copyBaseName(source.name)}.`) },
    },
    select: { name: true },
  });
  const name = nextCopyName(
    source.name,
    alike.map((workflow) => workflow.name),
  );
  const [copy] = await database.$queryRaw<{ id: string; name: string }[]>`
    INSERT INTO workflows (workspace_id, name, draft, runs_at_once)
    SELECT workspace_id, ${name}, draft, runs_at_once FROM workflows
    WHERE id = ${workflowId}::uuid AND workspace_id = ${workspaceId}::uuid
    RETURNING id::text, name`;
  return copy ?? null;
}

/**
 * Deletes a workflow with its versions, triggers and run history. A worker that
 * is running it finds its run gone and lets go. The files of the runs are only
 * noted here, and a worker removes them: the web app has no key for them. Returns
 * false if the workspace has no such workflow.
 */
export async function deleteWorkflow(
  database: Database,
  { workspaceId, workflowId }: WorkflowPlace,
): Promise<boolean> {
  if (!isUuid(workflowId)) return false;
  // Triggers and workers lock their own row before the workflow's. Deleting in
  // the same order means that neither ever waits for the other.
  const deleteAll = () =>
    database.$transaction([
      database.trigger.deleteMany({ where: { workflowId, workspaceId } }),
      // An hour, because a step that is working now may still save a file.
      database.$executeRaw`
        WITH gone AS (
          DELETE FROM runs WHERE workflow_id = ${workflowId}::uuid
            AND workspace_id = ${workspaceId}::uuid
          RETURNING id, workspace_id)
        INSERT INTO files
          (workspace_id, owner, owner_id, name, content_type, s3_key, delete_at)
        SELECT workspace_id, 'run', id::text, 'results', 'application/json',
          'runs/' || id::text, now() + interval '1 hour'
        FROM gone`,
      database.workflow.deleteMany({ where: { id: workflowId, workspaceId } }),
    ]);
  const [, , { count }] = await deleteAll().catch((error) => {
    // Publishing locks them the other way round. Postgres then stops one of the
    // two, and the other is done by now. Or a run was split meanwhile, and the
    // runs that it made were not among those to delete.
    if (isDeadlock(error) || isStillUsed(error)) return deleteAll();
    throw error;
  });
  return count > 0;
}

/**
 * The name that copies are numbered from: `Bills.2` is a copy of `Bills`. `.0`
 * and `.1` are never given to a copy, so they belong to the name.
 */
export function copyBaseName(name: string): string {
  const [, base, number] = name.match(/^(.+)\.(\d{1,9})$/s) ?? [];
  return base && Number(number) >= 2 ? base : name;
}

/**
 * `Bills`, `Bills.2`, `Bills.3` and so on. The number of a deleted copy is not
 * given again while a later one exists.
 */
export function nextCopyName(name: string, existing: Iterable<string>): string {
  const base = copyBaseName(name);
  let highest = 1;
  for (const other of existing) {
    if (copyBaseName(other) !== base || other === base) continue;
    highest = Math.max(highest, Number(other.slice(base.length + 1)));
  }
  return `${base}.${highest + 1}`;
}

const asSummary = ({
  activeVersionId,
  ...workflow
}: Omit<WorkflowSummary, "isPublished"> & {
  activeVersionId: string | null;
}): WorkflowSummary => ({
  ...workflow,
  isPublished: activeVersionId !== null,
});

/**
 * Prisma leaves the wildcards of `LIKE` in place, so `_` would match anything.
 * Postgres refuses text with a zero character, which an address can hold.
 */
const asTyped = (search: string) =>
  search.replaceAll("\0", "").replace(/[\\%_]/g, "\\$&");

/** Ids come from addresses, and Postgres refuses to compare any other text. */
const isUuid = (id: string) =>
  /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);

const hasCode = (error: unknown, code: string) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === code;
/** The same for SQL that we wrote. Its codes are those of Postgres. */
const hasCodeInSql = (error: unknown, code: string) =>
  hasCode(error, "P2010") && String((error as Error).message).includes(code);
/** Postgres stopped one of two that waited for each other. */
export const isDeadlock = (error: unknown) =>
  hasCode(error, "P2034") || hasCodeInSql(error, "40P01");
const isStillUsed = (error: unknown) =>
  hasCode(error, "P2003") || hasCodeInSql(error, "23503");
