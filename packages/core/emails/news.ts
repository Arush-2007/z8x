import type { EmailContent } from "../contracts/email-sender";
import type { News } from "../contracts/email-store";
import { limits } from "../limits";
import { emailContent } from "./content";

type NewsOf<Kind extends News["kind"]> = Extract<News, { kind: Kind }>;

const SWITCH_FOOTER = `There is at most one such email an hour about the same workflow. You can turn these emails off in Settings.`;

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
  { workflows, error }: NewsOf<"check">,
  link: Link,
): EmailContent {
  const names = workflows.map(({ name }) => `“${name}”`).join(", ");
  const [first] = workflows;
  const isOne = workflows.length === 1;
  const subject = `${names} cannot see new changes`;
  return emailContent({
    subject,
    heading: subject,
    lines: [
      `What ${isOne ? "this workflow watches" : "these workflows watch"} cannot be read, so ${isOne ? "it does" : "they do"} not start: ${error}`,
      "We keep trying. Nothing is lost: what changes meanwhile is found once it can be read again.",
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
          "What arrives until then is lost.",
        ]
      : [
          `Your workflows ran ${number(used)} times this month. Your plan has ${all} runs a month.`,
          "When all are used, your workflows stop starting until next month, and what arrives until then is lost.",
        ],
    button: { label: "See your runs", url: link("/executions") },
    footer: "You get this email because this workspace is yours.",
  });
}

function planEmail(
  { kind, at, timeZone }: NewsOf<"plan-ends" | "plan-ended">,
  link: Link,
): EmailContent {
  const day = at.toLocaleString("en-GB", {
    timeZone,
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  const isOver = kind === "plan-ended";
  const subject = isOver
    ? "Your plan has ended, and your workflows have stopped"
    : "Your plan ends soon";
  // Not true any more once events are kept while a workflow is stopped.
  const meanwhile =
    "What arrives while they are stopped is lost, such as forms and webhooks, and scheduled times are skipped. Runs that already wait in the queue start by themselves once you have paid.";
  return emailContent({
    subject,
    heading: subject,
    lines: isOver
      ? [
          `Your plan ended on ${day}. None of your workflows start now.`,
          meanwhile,
        ]
      : [
          `Your plan ends on ${day}. If it is not paid by then, none of your workflows start any more.`,
          meanwhile,
        ],
    button: { label: "Open your workflows", url: link("/workflows") },
    footer: "You get this email because this workspace is yours.",
  });
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const number = (count: number) => count.toLocaleString("en-US");
const runs = (count: number) =>
  count === 1 ? "1 run" : `${number(count)} runs`;
