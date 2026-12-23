import { expect, test } from "vitest";
import type { News } from "../contracts";
import { emailContent } from "./content";
import { newsEmail } from "./news";

const write = (news: News) => newsEmail(news, "https://app.example.com");

const failed: News = {
  kind: "workflow",
  workflowId: "w1",
  workflowName: "Unpaid bills",
  isPaused: false,
  hasStoppedLoop: false,
  failed: 1,
  doneWithErrors: 0,
  waiting: 0,
  latest: {
    runId: "r1",
    step: { id: "s 1", name: "Send reminder" },
    error: "The sheet was not found",
  },
};

test("one failed run is named, with a link to its step", () => {
  const { subject, text, html } = write(failed);
  expect(subject).toBe("“Unpaid bills”: 1 run failed");
  expect(text).toContain(
    "At the step “Send reminder”: The sheet was not found",
  );
  const link = "https://app.example.com/executions/r1#step-s%201";
  expect(text).toContain(link);
  expect(html).toContain(`href="${link}"`);
});

test("several runs are counted, and the latest is told", () => {
  const { subject, text } = write({
    ...failed,
    failed: 1_200,
    doneWithErrors: 2,
    waiting: 1,
  });
  expect(subject).toBe(
    "“Unpaid bills”: 1,200 runs failed, 2 runs finished with errors, 1 run waits for you",
  );
  expect(text).toContain(
    "The latest problem, at the step “Send reminder”: The",
  );
});

test("a paused workflow says why and what to do", () => {
  const { subject, text } = write({ ...failed, failed: 10, isPaused: true });
  expect(subject).toBe("“Unpaid bills” is paused");
  expect(text).toContain("10 runs in a row failed");
});

test("workflows that started each other lead to the workflow", () => {
  const { subject, text } = write({
    ...failed,
    failed: 0,
    latest: null,
    hasStoppedLoop: true,
  });
  expect(subject).toBe("“Unpaid bills” was stopped from starting itself");
  expect(text).toContain("https://app.example.com/workflows/w1");
});

test("the end of a plan is told in the workspace's time zone", () => {
  const at = new Date("2027-01-04T20:00:00Z");
  const { text } = write({ kind: "plan-ends", at, timeZone: "Asia/Kolkata" });
  expect(text).toContain("5 January 2027");
  expect(text).toContain("01:30");
});

test("nobody is told that events are lost while a workflow is stopped", () => {
  const kept = "are kept for 30 days, up to 1,000 for each workflow";
  const at = new Date("2027-01-04T20:00:00Z");
  const usage = { kind: "usage", runs: 1_600, runsPerMonth: 2_000 } as const;
  const stopped: News[] = [
    { ...failed, isPaused: true },
    { ...usage, percent: 80 },
    { ...usage, percent: 100 },
    { kind: "plan-ends", at, timeZone: "UTC" },
    { kind: "plan-ended", at, timeZone: "UTC" },
  ];
  for (const { text } of stopped.map(write)) {
    expect(text).toContain(kept);
    expect(text).not.toContain("lost");
  }
  expect(write(failed).text).not.toContain(kept);
});

test("a problem that stopped no look does not say that the workflows have stopped", () => {
  const news: Extract<News, { kind: "check" }> = {
    kind: "check",
    workflows: [
      { id: "w1", name: "Bills" },
      { id: "w2", name: "Leads" },
    ],
    hasFailed: false,
    error: "The tab “Bills” no longer exists.",
  };
  const problem = write(news);
  expect(problem.subject).toBe(
    "Something that “Bills”, “Leads” watch needs correcting",
  );
  expect(problem.text).toContain(news.error);
  expect(problem.text).toContain("The others start as usual.");
  expect(problem.text).not.toMatch(/cannot|not start|lost/);

  const failure = write({ ...news, hasFailed: true });
  expect(failure.subject).toBe("“Bills”, “Leads” cannot see new changes");
  expect(failure.text).toContain("so they do not start");
});

test("a name that looks like HTML is only text, and a subject is one line", () => {
  const { subject, html } = write({
    ...failed,
    workflowName: `<img src=x>\nBcc: "a"`,
  });
  expect(subject).not.toContain("\n");
  expect(html).not.toContain("<img");
  expect(html).toContain("&lt;img src=x&gt;");
  const long = emailContent({
    subject: "a".repeat(500),
    heading: "",
    lines: [],
    button: { label: "", url: "" },
    footer: "",
  });
  expect(long.subject).toHaveLength(150);
});

test("a question leads to its page, and says when it is too late", () => {
  const question = (title: string) => ({ title, path: `/approvals/${title}` });
  const asked: News = {
    kind: "approval",
    workflowName: "Offers",
    questions: [question("a")],
    expiresAt: new Date("2027-01-31T04:00:00Z"),
    timeZone: "Asia/Kolkata",
  };
  const one = write(asked);
  expect(one.subject).toBe("“Offers” asks: a");
  expect(one.text).toContain("https://app.example.com/approvals/a");
  expect(one.text).toContain("by 31 January 2027 at 09:30, it goes on");

  const questions = Array.from({ length: 12 }, (_, n) => question(`q${n}`));
  const many = write({ ...asked, questions });
  expect(many.subject).toBe("“Offers” asks you 12 questions");
  expect(many.text).toContain("And 2 more.");
  expect(many.text).toContain(
    "https://app.example.com/executions?status=waiting",
  );
});
