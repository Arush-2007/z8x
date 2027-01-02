import type {
  Email,
  EmailContent,
  EmailStore,
  News,
  SavedError,
} from "@z8x/core/contracts";
import { limits, planOf } from "@z8x/core/limits";
import { approvalLink, isOpenApproval } from "./approvals";
import type { Database } from "./client";
import { Prisma } from "./generated/client";
import { isInMonth } from "./month";
import { toPostgresJson } from "./runs/json";
import { withNames } from "./step-names";
import { isListening } from "./triggers/add-runs";

const { sql } = Prisma;

/** Any number that no other lock of ours uses. */
const NEWS_LOCK = 5_120_377;

/**
 * An email may be tried for this long after its first try. The service forgets
 * after a day which ones it has delivered, and would then deliver one again.
 */
const LONGEST_TRYING = sql`interval '20 hours'`;

/** Longer than `about` of a month or a plan can come up again. The privacy policy names it. */
const KEPT = sql`interval '60 days'`;
/** An ended plan is told for this long, if nobody could be told at once. */
const TELL_PLAN_END_FOR = sql`interval '7 days'`;

/**
 * Saves an email about signing in, which the worker sends within a second or two.
 * Nobody can fill a stranger's inbox: above the limit for one address, nothing
 * is saved. Each kind, which is each subject, has a limit of its own. Otherwise
 * signing up with an address would use up its “forgot password”.
 */
export async function saveAccountEmail(
  database: Database,
  {
    to,
    subject,
    text,
    html,
    sendBefore,
  }: EmailContent & { to: string; sendBefore: Date },
): Promise<void> {
  await database.$executeRaw`
    INSERT INTO emails (to_address, subject, text, html, send_before)
    SELECT ${to}, ${subject}, ${text}, ${html}, ${sendBefore}
    WHERE ${limits.accountEmailsPerHour} > (
      SELECT count(*) FROM emails
      WHERE to_address = ${to} AND about IS NULL AND subject = ${subject}
        AND created_at > now() - interval '1 hour')`;
}

export function emailStore(database: Database): EmailStore {
  return {
    async saveNews(write) {
      // Most looks find nothing, so they cost one trip instead of a transaction.
      const [look] = await database.$queryRaw<{ isAny: boolean }[]>`
        SELECT EXISTS (SELECT 1 FROM runs r WHERE ${isUntoldRun})
          OR EXISTS (SELECT 1 FROM workflows w WHERE ${isUntoldPause})
          OR EXISTS (SELECT 1 FROM triggers t WHERE ${isUntoldLoop})
          OR EXISTS (SELECT 1 FROM checks c WHERE ${isUntoldCheck})
          OR EXISTS (SELECT 1 FROM approvals a WHERE a.told_at IS NULL)
          OR EXISTS (${untoldUsage}) OR EXISTS (${untoldPlans})
          OR EXISTS (${untoldMonths}) AS "isAny"`;
      if (!look?.isAny) return;

      await database.$transaction(async (tx) => {
        // One worker at a time. The others have nothing to add.
        const [turn] = await tx.$queryRaw<{ isMine: boolean }[]>`
          SELECT pg_try_advisory_xact_lock(${NEWS_LOCK}::bigint) AS "isMine"`;
        if (!turn?.isMine) return;
        const found = [
          ...(await workflowNews(tx)),
          ...(await checkNews(tx)),
          ...(await usageNews(tx)),
          ...(await planNews(tx)),
          ...(await monthNews(tx)),
          ...(await approvalNews(tx)),
        ];
        await saveEmails(tx, found, write);
      });
    },

    claimEmails: ({ atMost, claimForMs }) =>
      database.$queryRaw<(Email & { tries: number })[]>`
        UPDATE emails e SET tries = e.tries + 1,
          next_try_at = now() + ${claimForMs}::int * interval '1 millisecond',
          send_before = CASE WHEN e.tries = 0
            THEN least(e.send_before, now() + ${LONGEST_TRYING})
            ELSE e.send_before END
        FROM (
          SELECT id FROM emails
          WHERE next_try_at <= now()
            AND (send_before IS NULL OR send_before > now())
          -- Somebody waits in front of the screen for an email about signing in.
          ORDER BY about IS NOT NULL, next_try_at
          LIMIT ${atMost}
          FOR UPDATE SKIP LOCKED
        ) due
        WHERE e.id = due.id
        RETURNING e.id::text, e.to_address AS "to", e.subject, e.text, e.html,
          e.tries`,

    async emailSent(id) {
      await database.$executeRaw`
        UPDATE emails SET sent_at = now(), next_try_at = NULL, error = NULL,
          text = NULL, html = NULL
        WHERE id = ${id}::uuid`;
    },

    async emailFailed(id, { error, retryInMs }) {
      await (retryInMs === null
        ? database.$executeRaw`
            UPDATE emails SET error = ${error}, next_try_at = NULL,
              text = NULL, html = NULL
            WHERE id = ${id}::uuid`
        : database.$executeRaw`
            UPDATE emails SET error = ${error}, next_try_at =
              now() + ${Math.round(retryInMs)}::int * interval '1 millisecond'
            WHERE id = ${id}::uuid AND sent_at IS NULL`);
    },

    async removeOld() {
      await database.$executeRaw`
        UPDATE emails SET next_try_at = NULL, text = NULL, html = NULL,
          error = coalesce(error, 'It could not be sent in time')
        WHERE next_try_at <= now() AND send_before <= now()`;
      await database.$executeRaw`
        DELETE FROM emails WHERE created_at < now() - ${KEPT}`;
    },
  };
}

// ------------------------------------------------------- What is not told yet

type Transaction = Prisma.TransactionClient;

interface Found {
  workspaceId: string;
  about: string;
  /** Whether the switch in Settings turns this email off. */
  isAboutFailure: boolean;
  news: News;
}

/** Whether enough time has passed since the last email about the same thing. */
const isQuiet = (about: Prisma.Sql) => sql`NOT EXISTS (
  SELECT 1 FROM emails e WHERE e.about = ${about}
    AND e.created_at > now()
      - ${limits.minutesBetweenEmails}::int * interval '1 minute')`;

const aboutWorkflow = (id: Prisma.Sql) => sql`'workflow ' || ${id}::text`;

const isUntoldRun = sql`(
  r.told_at IS NULL AND r.status IN ('failed', 'done_with_errors', 'paused')
  AND ${isQuiet(aboutWorkflow(sql`r.workflow_id`))})`;

const isUntoldPause = sql`(
  w.pause_reason = 'failures' AND w.paused_at IS NOT NULL
  AND w.closed_at IS NULL
  AND w.pause_told_at IS DISTINCT FROM w.paused_at
  AND ${isQuiet(aboutWorkflow(sql`w.id`))})`;

const isUntoldLoop = sql`(
  t.loop_stopped_at IS NOT NULL
  AND t.loop_told_at IS DISTINCT FROM t.loop_stopped_at
  AND ${isQuiet(aboutWorkflow(sql`t.workflow_id`))})`;

/** The workflows that a check `c` can start now. */
const watching = sql`
  FROM triggers t
  JOIN workflows w ON w.id = t.workflow_id
  JOIN workspaces s ON s.id = t.workspace_id
  WHERE t.check_id = c.id AND ${isListening}`;

/**
 * An error without failures is a problem that did not stop the look. It is told
 * by itself, so that it never hides that the looks began to fail, or the reverse.
 * An expired sign-in or a wrong setting does not pass by itself.
 */
const isUntoldCheck = sql`(
  c.error IS NOT NULL
  AND CASE WHEN c.failures = 0 THEN c.problem_told_at IS NULL
    ELSE c.told_at IS NULL
      AND (c.failures >= ${limits.failedLooksBeforeEmail}
        OR c.error ->> 'kind' IN ('permanent', 'sign-in-expired')) END
  AND ${isQuiet(sql`'check ' || c.id::text`)}
  AND EXISTS (SELECT 1 ${watching}))`;

/**
 * What was told is marked in the row itself, and the marks are saved together
 * with the emails. A run that fails meanwhile keeps its place in the next email.
 */
async function workflowNews(tx: Transaction): Promise<Found[]> {
  // In the order in which deleting a workflow locks them.
  const loops = await tx.$queryRaw<{ workflowId: string }[]>`
    UPDATE triggers t SET loop_told_at = loop_stopped_at WHERE ${isUntoldLoop}
    RETURNING workflow_id::text AS "workflowId"`;
  const runs = await tx.$queryRaw<
    {
      workflowId: string;
      failed: number;
      doneWithErrors: number;
      waiting: number;
      latest: string;
    }[]
  >`
    WITH told AS (
      UPDATE runs r SET told_at = now()
      -- By id, as everything that changes several runs at once.
      WHERE r.id IN (
        SELECT r.id FROM runs r WHERE ${isUntoldRun} ORDER BY r.id FOR UPDATE)
      RETURNING r.id, r.workflow_id, r.workflow_version_id, r.status,
        coalesce(r.finished_at, r.started_at, r.created_at) AS at
    )
    -- Whoever tests a draft sees what happens.
    SELECT told.workflow_id::text AS "workflowId",
      count(*) FILTER (WHERE status = 'failed')::int AS failed,
      count(*) FILTER (WHERE status = 'done_with_errors')::int
        AS "doneWithErrors",
      count(*) FILTER (WHERE status = 'paused')::int AS waiting,
      (array_agg(told.id::text ORDER BY at DESC))[1] AS latest
    FROM told JOIN workflow_versions v ON v.id = told.workflow_version_id
    WHERE NOT v.is_private GROUP BY told.workflow_id`;
  const paused = await tx.$queryRaw<{ workflowId: string }[]>`
    UPDATE workflows w SET pause_told_at = paused_at WHERE ${isUntoldPause}
    RETURNING id::text AS "workflowId"`;

  const ids = [...loops, ...runs, ...paused].map(
    ({ workflowId }) => workflowId,
  );
  if (ids.length === 0) return [];
  const workflows = await tx.$queryRaw<
    { id: string; workspaceId: string; name: string }[]
  >`
    SELECT id::text, workspace_id::text AS "workspaceId", name
    FROM workflows WHERE id::text = ANY(${ids}) ORDER BY id`;
  const latest = await readLatest(
    tx,
    runs.map((run) => run.latest),
  );
  const has = (list: { workflowId: string }[], id: string) =>
    list.some(({ workflowId }) => workflowId === id);

  return workflows.map(({ id, workspaceId, name }) => {
    const run = runs.find(({ workflowId }) => workflowId === id);
    return {
      workspaceId,
      about: `workflow ${id}`,
      isAboutFailure: true,
      news: {
        kind: "workflow",
        workflowId: id,
        workflowName: name,
        isPaused: has(paused, id),
        hasStoppedLoop: has(loops, id),
        failed: run?.failed ?? 0,
        doneWithErrors: run?.doneWithErrors ?? 0,
        waiting: run?.waiting ?? 0,
        latest: (run && latest.get(run.latest)) ?? null,
      },
    };
  });
}

type Latest = NonNullable<Extract<News, { kind: "workflow" }>["latest"]>;

/** The step that went wrong in each of these runs, with names in its error. */
async function readLatest(
  tx: Transaction,
  runIds: string[],
): Promise<Map<string, Latest>> {
  const rows = await tx.$queryRaw<
    {
      runId: string;
      stepId: string | null;
      error: string | null;
      steps: { id: string; name: string }[];
    }[]
  >`
    SELECT r.id::text AS "runId", f.node_id AS "stepId",
      f.error ->> 'message' AS error,
      coalesce((SELECT jsonb_agg(jsonb_build_object(
          'id', step -> 'id', 'name', step -> 'name'))
        FROM jsonb_array_elements(v.document -> 'steps') AS step
      ), '[]') AS steps
    FROM runs r
    JOIN workflow_versions v ON v.id = r.workflow_version_id
    LEFT JOIN LATERAL (
      SELECT f.node_id, f.error FROM run_steps f
      WHERE f.run_id = r.id AND f.workspace_id = r.workspace_id
        AND f.error IS NOT NULL
        AND (f.status = 'waiting') = (r.status = 'paused')
      -- The row of a whole step says how many of its items failed.
      ORDER BY f.status = 'failed' AND f.item_index = -1 DESC,
        f.item_index = -1 DESC, f.finished_at DESC NULLS LAST, f.item_index
      LIMIT 1
    ) f ON true
    WHERE r.id::text = ANY(${runIds})`;
  return new Map(
    rows.map(({ runId, stepId, error, steps }) => [
      runId,
      {
        runId,
        step: steps.find(({ id }) => id === stepId) ?? null,
        error: error && withNames(error, { steps }),
      },
    ]),
  );
}

async function checkNews(tx: Transaction): Promise<Found[]> {
  const checks = await tx.$queryRaw<
    {
      id: string;
      workspaceId: string;
      error: SavedError;
      hasFailed: boolean;
      workflows: { id: string; name: string }[];
    }[]
  >`
    WITH told AS (
      UPDATE checks c SET
        told_at = CASE WHEN c.failures > 0 THEN now() ELSE c.told_at END,
        problem_told_at = CASE WHEN c.failures = 0 THEN now()
          ELSE c.problem_told_at END
      WHERE ${isUntoldCheck}
      RETURNING c.id, c.workspace_id, c.error, c.failures > 0 AS has_failed
    )
    SELECT c.id::text, c.workspace_id::text AS "workspaceId", c.error,
      c.has_failed AS "hasFailed",
      (SELECT jsonb_agg(DISTINCT jsonb_build_object('id', w.id, 'name', w.name))
        ${watching}) AS workflows
    FROM told c`;
  return checks.map(({ id, workspaceId, error, hasFailed, workflows }) => ({
    workspaceId,
    about: `check ${id}`,
    isAboutFailure: true,
    news: { kind: "check", workflows, hasFailed, error: error.message },
  }));
}

const perMonth = sql`coalesce(
  (${JSON.stringify(limits.runsPerMonth)}::jsonb ->> s.plan)::int,
  ${limits.runsPerMonth.basic}::int)`;

/**
 * Each share of the limit is told once a month. A larger plan has another limit,
 * and so another warning.
 */
const untoldUsage = sql`
  SELECT u.workspace_id::text AS "workspaceId", u.runs, s.plan, now.percent,
    now.about
  FROM usage u JOIN workspaces s ON s.id = u.workspace_id
  CROSS JOIN LATERAL (
    SELECT percent, concat_ws(' ', 'usage', u.workspace_id, u.month,
      ${perMonth}, percent) AS about
    FROM (SELECT CASE WHEN u.runs >= ${perMonth} THEN 100
      ELSE ${limits.usageWarningPercent}::int END AS percent) AS share
  ) AS now
  WHERE u.month = date_trunc('month', now() AT TIME ZONE 'UTC')::date
    AND u.runs * 100 >= ${perMonth} * ${limits.usageWarningPercent}::int
    AND NOT EXISTS (SELECT 1 FROM emails e WHERE e.about = now.about)`;

async function usageNews(tx: Transaction): Promise<Found[]> {
  const months = await tx.$queryRaw<
    {
      workspaceId: string;
      runs: number;
      plan: string;
      percent: number;
      about: string;
    }[]
  >`${untoldUsage}`;
  return months.map(({ workspaceId, about, plan, percent, runs }) => ({
    workspaceId,
    about,
    isAboutFailure: false,
    news: {
      kind: "usage",
      percent,
      runs,
      runsPerMonth: limits.runsPerMonth[planOf(plan)],
    },
  }));
}

/** Another day of the end is told again, such as after the next payment. */
const untoldPlans = sql`
  SELECT s.id::text AS "workspaceId", s.paid_until AS at,
    s.time_zone AS "timeZone", plan.kind, plan.about
  FROM workspaces s
  CROSS JOIN LATERAL (
    SELECT kind, concat_ws(' ', kind, s.id,
      extract(epoch FROM s.paid_until)) AS about
    FROM (SELECT CASE WHEN s.paid_until <= now() THEN 'plan-ended'
      ELSE 'plan-ends' END AS kind) AS now
  ) AS plan
  WHERE s.paid_until > now() - ${TELL_PLAN_END_FOR}
    AND s.paid_until <= now()
      + ${limits.daysOfWarningBeforePlanEnds}::int * interval '1 day'
    AND NOT EXISTS (SELECT 1 FROM emails e WHERE e.about = plan.about)`;

async function planNews(tx: Transaction): Promise<Found[]> {
  const plans = await tx.$queryRaw<
    {
      workspaceId: string;
      at: Date;
      timeZone: string;
      kind: "plan-ends" | "plan-ended";
      about: string;
    }[]
  >`${untoldPlans}`;
  return plans.map(({ workspaceId, about, ...news }) => ({
    workspaceId,
    about,
    isAboutFailure: false,
    news,
  }));
}

/**
 * From the 25th on, at nine in the morning on the clocks of the workspace. A month
 * without runs has nothing to download.
 */
const untoldMonths = sql`
  SELECT s.id AS workspace_id, s.time_zone, told.month, told.about
  FROM workspaces s
  CROSS JOIN LATERAL (
    SELECT now() AT TIME ZONE s.time_zone AS clock
  ) AS here
  CROSS JOIN LATERAL (
    SELECT month, concat_ws(' ', 'month', s.id, month) AS about FROM (
      SELECT to_char(here.clock - interval '1 month', 'YYYY-MM') AS month
    ) AS before
  ) AS told
  WHERE here.clock >= date_trunc('month', here.clock)
      + ${limits.dayOfDeletingEmail - 1}::int * interval '1 day'
      + interval '9 hours'
    AND NOT EXISTS (SELECT 1 FROM emails e WHERE e.about = told.about)
    AND EXISTS (SELECT 1 FROM run_lines l WHERE l.workspace_id = s.id
      AND ${isInMonth(sql`l.finished_at`, sql`told.month`, sql`s.time_zone`)})`;

async function monthNews(tx: Transaction): Promise<Found[]> {
  const months = await tx.$queryRaw<
    {
      workspaceId: string;
      about: string;
      month: string;
      workflows: number;
      runs: number;
    }[]
  >`
    SELECT u.workspace_id::text AS "workspaceId", u.about, u.month,
      count(DISTINCT l.workflow_id)::int AS workflows, count(*)::int AS runs
    FROM (${untoldMonths}) u JOIN run_lines l
      ON l.workspace_id = u.workspace_id
      AND ${isInMonth(sql`l.finished_at`, sql`u.month`, sql`u.time_zone`)}
    GROUP BY u.workspace_id, u.about, u.month`;
  return months.map(({ workspaceId, about, ...news }) => ({
    workspaceId,
    about,
    isAboutFailure: false,
    news: { kind: "month", ...news },
  }));
}

/**
 * Every question is told once, however many emails there were about its workflow.
 * The ones that a workflow asks at about the same time share one email. After the
 * runs, because whoever answers locks the run first and then its question.
 */
async function approvalNews(tx: Transaction): Promise<Found[]> {
  const asked = await tx.$queryRaw<
    {
      workspaceId: string;
      workflowName: string;
      timeZone: string;
      questions: { id: string; title: string }[];
      expiresAt: Date;
    }[]
  >`
    WITH told AS (
      UPDATE approvals a SET told_at = now() WHERE a.told_at IS NULL
      RETURNING a.*
    )
    -- Whoever tests a draft sees what happens.
    SELECT a.workspace_id::text AS "workspaceId", w.name AS "workflowName",
      s.time_zone AS "timeZone", min(a.expires_at) AS "expiresAt",
      jsonb_agg(jsonb_build_object(
        'id', a.id, 'title', a.content ->> 'title')
        ORDER BY a.created_at, r.split_item, a.id) AS questions
    FROM told a JOIN runs r ON r.id = a.run_id
    JOIN workflows w ON w.id = r.workflow_id
    JOIN workspaces s ON s.id = a.workspace_id
    JOIN workflow_versions v ON v.id = r.workflow_version_id
    WHERE ${isOpenApproval} AND NOT v.is_private
    GROUP BY a.workspace_id, w.id, s.id`;
  return asked.map(({ workspaceId, questions, ...news }) => ({
    workspaceId,
    about: `approval ${questions[0]?.id}`,
    isAboutFailure: false,
    news: {
      kind: "approval",
      ...news,
      questions: questions.map(({ id, title }) => ({
        title,
        path: approvalLink(id),
      })),
    },
  }));
}

/** One email for each person of the workspace, to an address that is theirs. */
async function saveEmails(
  tx: Transaction,
  found: Found[],
  write: (news: News) => EmailContent,
): Promise<void> {
  if (found.length === 0) return;
  const emails = found.map(({ news, ...about }) => ({
    ...about,
    ...write(news),
  }));
  await tx.$executeRaw`
    INSERT INTO emails (workspace_id, to_address, about, subject, text, html)
    SELECT m.workspace_id, u.email, x.about, x.subject, x.text, x.html
    FROM jsonb_to_recordset(${toPostgresJson(emails)}::jsonb) AS x(
      "workspaceId" uuid, about text, "isAboutFailure" boolean, subject text,
      text text, html text)
    JOIN members m ON m.workspace_id = x."workspaceId"
    JOIN users u ON u.id = m.user_id
    WHERE u.email_verified AND (m.failure_emails OR NOT x."isAboutFailure")`;
}
