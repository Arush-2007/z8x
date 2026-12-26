import type { EmailContent } from "../contracts/email-sender";
import type { News } from "../contracts/email-store";
import { monthDeletedFrom, monthName } from "../dates";
import { limits } from "../limits";
import { emailContent } from "./content";

type NewsOf<Kind extends News["kind"]> = Extract<News, { kind: Kind }>;

const SWITCH_FOOTER = `There is at most one such email an hour about the same workflow. You can turn these emails off in Settings.`;

/** What happens to the events that arrive `when` the workflows are stopped. */
const kept = (when: string) =>
  `Form answers, webhooks and sheet rows that arrive ${when} are kept for ${limits.daysEventsAreKept} days, up to ${number(limits.keptEventsPerWorkflow)} for each workflow. You then choose whether to run them.`;

/** Writes the email about something the owner should know. */
export function newsEmail(news: News, appUrl: string): EmailContent {
  const link = (path: string) => new URL(path, appUrl).href;
  switch (news.kind) {
    case "workflow":
      return workflowEmail(news, link);
    case "check":
      return checkEmail(news, link);
    case "usage":
      return usageEmail(news, link);
    case "approval":
      return approvalEmail(news, link);
    case "month":
      return monthEmail(news, link);
    default:
      return planEmail(news, link);
  }
}

type Link = (path: string) => string;

function workflowEmail(
  { workflowId, workflowName: name, latest, ...news }: NewsOf<"workflow">,
  link: Link,
): EmailContent {
  const { failed, doneWithErrors, waiting, isPaused, hasStoppedLoop } = news;
  const problems = [
    failed > 0 && `${runs(failed)} failed`,
    doneWithErrors > 0 && `${runs(doneWithErrors)} finished with errors`,
    waiting > 0 &&
      `${runs(waiting)} ${waiting === 1 ? "waits" : "wait"} for you`,
  ].filter((text) => text !== false);
  const summary = problems.join(", ");

  const lines: string[] = [];
  if (summary) lines.push(`${summary}.`);
  if (latest?.error) {
    const isOne = failed + doneWithErrors + waiting === 1;
    const where = latest.step ? `at the step “${latest.step.name}”` : "";
    const start = isOne ? where : `the latest problem, ${where}`;
    lines.push(
      `${capital(start.replace(/, $/, "") || "why")}: ${latest.error}`,
    );
  }
  if (isPaused) {
    lines.push(
      `The workflow is paused now, because ${limits.failuresInARowBeforePause} runs in a row failed. Correct it and then resume it, or it will not start again.`,
      kept("in the meantime"),
    );
  }
  if (hasStoppedLoop) {
    lines.push(
      `It was not started again, because workflows had started each other ${limits.roundsOfWorkflowsStartingWorkflows} times. Look for a workflow that changes what this one watches.`,
    );
  }

  const subject = isPaused
    ? `“${name}” is paused`
    : summary
      ? `“${name}”: ${summary}`
      : `“${name}” was stopped from starting itself`;
  const step = latest?.step
    ? `#step-${encodeURIComponent(latest.step.id)}`
    : "";
  return emailContent({
    subject,
    heading: subject,
    lines,
    button: latest
      ? {
          label: "Open the run",
          url: link(`/executions/${latest.runId}${step}`),
        }
      : { label: "Open the workflow", url: link(`/workflows/${workflowId}`) },
    footer: SWITCH_FOOTER,
  });
}

function checkEmail(
  { workflows, hasFailed, error }: NewsOf<"check">,
  link: Link,
): EmailContent {
  const names = workflows.map(({ name }) => `“${name}”`).join(", ");
  const [first] = workflows;
  const isOne = workflows.length === 1;
  const subject = hasFailed
    ? `${names} cannot see new changes`
    : `Something that ${names} ${isOne ? "watches" : "watch"} needs correcting`;
  return emailContent({
    subject,
    heading: subject,
    lines: hasFailed
      ? [
          `What ${isOne ? "this workflow watches" : "these workflows watch"} cannot be read, so ${isOne ? "it does" : "they do"} not start: ${error}`,
          "We keep trying. Nothing is lost: what changes meanwhile is found once it can be read again.",
        ]
      : [
          error,
          isOne
            ? "The workflow still runs, but it may not see every change until this is corrected."
            : "A workflow that needs this may not see every change until it is corrected. The others start as usual.",
        ],
    button: {
      label: "Open the workflow",
      url: link(first ? `/workflows/${first.id}` : "/workflows"),
    },
    footer: SWITCH_FOOTER,
  });
}

function usageEmail(
  { percent, runs: used, runsPerMonth }: NewsOf<"usage">,
  link: Link,
): EmailContent {
  const all = number(runsPerMonth);
  const isOver = percent === 100;
  const subject = isOver
    ? `All ${all} runs of this month are used`
    : `${percent}% of this month's runs are used`;
  return emailContent({
    subject,
    heading: subject,
    lines: isOver
      ? [
          `Your plan has ${all} runs a month. Your workflows do not start again before next month, or before you change your plan.`,
          kept("until then"),
        ]
      : [
          `Your workflows ran ${number(used)} times this month. Your plan has ${all} runs a month.`,
          "When all are used, your workflows do not start again before next month.",
          kept("until then"),
        ],
    button: { label: "See your runs", url: link("/executions") },
    footer: "You get this email because this workspace is yours.",
  });
}

const QUESTIONS_SHOWN = 10;

function approvalEmail(
  { workflowName: name, questions, expiresAt, timeZone }: NewsOf<"approval">,
  link: Link,
): EmailContent {
  const [first] = questions;
  const isOne = questions.length === 1;
  const subject = isOne
    ? `“${name}” asks: ${first?.title}`
    : `“${name}” asks you ${questions.length} questions`;
  const more = questions.length - QUESTIONS_SHOWN;
  return emailContent({
    subject,
    heading: subject,
    lines: [
      ...(isOne
        ? []
        : questions.slice(0, QUESTIONS_SHOWN).map(({ title }) => title)),
      ...(more > 0 ? [`And ${more} more.`] : []),
      `${isOne ? "The run waits" : "Each run waits"} until you say yes or no, and you can change the text first. Without an answer by ${dayAndTime(expiresAt, timeZone)}, ${isOne ? "it" : "the first one"} goes on as if you had said no.`,
    ],
    button:
      isOne && first
        ? { label: "Read and answer", url: link(first.path) }
        : {
            label: "See the runs that wait",
            url: link("/executions?status=waiting"),
          },
    footer: "Opening this link does not approve anything.",
  });
}

function monthEmail(
  { month, workflows, ...news }: NewsOf<"month">,
  link: Link,
): EmailContent {
  const name = monthName(month);
  const day = monthDeletedFrom(month);
  const subject = `Your spreadsheets of ${name}, before it is deleted`;
  const who = workflows === 1 ? "One workflow" : `${workflows} workflows`;
  return emailContent({
    subject,
    heading: `Your spreadsheets of ${name}`,
    lines: [
      `${who} had ${runs(news.runs)} in ${name}. There is a spreadsheet for each workflow, with what its runs worked with.`,
      `On ${day}, we delete what these runs worked with. Download the spreadsheets before then if you want to keep it. The numbers on your dashboards stay.`,
    ],
    button: {
      label: "Download the spreadsheets",
      url: link(`/workflows/spreadsheets?month=${month}`),
    },
    footer: "You get this email once a month, because this workspace is yours.",
  });
}

function planEmail(
  { kind, at, timeZone }: NewsOf<"plan-ends" | "plan-ended">,
  link: Link,
): EmailContent {
  const day = dayAndTime(at, timeZone);
  const isOver = kind === "plan-ended";
  const subject = isOver
    ? "Your plan has ended, and your workflows have stopped"
    : "Your plan ends soon";
  const meanwhile = [
    kept("while they are stopped"),
    "Scheduled times are skipped. Runs that wait go on by themselves once you have paid.",
  ];
  return emailContent({
    subject,
    heading: subject,
    lines: isOver
      ? [
          `Your plan ended on ${day}. None of your workflows start now.`,
          ...meanwhile,
        ]
      : [
          `Your plan ends on ${day}. If it is not paid by then, none of your workflows start any more.`,
          ...meanwhile,
        ],
    button: { label: "Open your workflows", url: link("/workflows") },
    footer: "You get this email because this workspace is yours.",
  });
}

const dayAndTime = (at: Date, timeZone: string) =>
  at.toLocaleString("en-GB", {
    timeZone,
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const number = (count: number) => count.toLocaleString("en-US");
const runs = (count: number) =>
  count === 1 ? "1 run" : `${number(count)} runs`;
