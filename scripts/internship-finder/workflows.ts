import type { JsonObject, WorkflowDraft } from "@z8x/core/contracts";
import { z } from "@z8x/core/node-format";
import { CHECK_UP, EMAILS, INTERNSHIPS, MATCHES } from "./code";

const tabNumber = z.string().regex(/^\d+$/);

/** The owner's sheet and forms, as `google-setup.js` writes them into the tab Links. */
export const ownSettings = z.object({
  spreadsheetId: z.string().min(1),
  /** Google's number of each tab. */
  tabs: z.object({
    Companies: tabNumber,
    Posts: tabNumber,
    Choices: tabNumber,
    Students: tabNumber,
    Applications: tabNumber,
  }),
  ownerEmail: z.email(),
  /** The links to the two forms for students. */
  forms: z.object({ signUp: z.url(), report: z.url() }),
});

export interface Own extends z.infer<typeof ownSettings> {
  /** The Google login that reads the sheet and sends the emails. */
  connectionId: string;
}

/** Three days, with 15 looks a day. Then only this company is left out. */
export const TRIES_BEFORE_SKIPPING = 45;

type Step = [name: string, type: string, settings?: JsonObject];

/** `"A > B"`, or `"A:failed > B"` for a line that leaves by a way with a name. */
type Line = string;

/**
 * Looks for new internships every hour in the daytime, and sends each student one
 * email with what is new for them. Each company is read once for all students.
 */
export function internshipFinder(own: Own): WorkflowDraft {
  const tries = "@<Companies.row.Failed tries>@";
  const setTries = (value: string): JsonObject => ({
    ...tab(own, "Companies"),
    rowNumber: "@<Companies.rowNumber>@",
    conditions: [
      {
        column: "Company",
        operator: "equals",
        compareTo: "@<Companies.row.Company>@",
      },
    ],
    values: { "Failed tries": value },
  });
  return draft(
    own,
    [
      [
        "Every_hour",
        "schedule-trigger",
        { cron: "0 8-22 * * *", timeZone: "Asia/Kolkata" },
      ],
      ["Try_it", "manual-trigger"],
      ["Companies", "google-sheets-read", tab(own, "Companies")],
      [
        "Given_up",
        "condition",
        {
          value: tries,
          operator: "greater_than",
          compareTo: String(TRIES_BEFORE_SKIPPING - 1),
        },
      ],
      [
        "Openings",
        "http-request",
        {
          method: "GET",
          url: "@<Companies.row.Address>@",
          goOnIfFailed: true,
        },
      ],
      [
        "Internships",
        "code",
        {
          code: INTERNSHIPS,
          values: {
            body: "@<Openings.body>@",
            company: "@<Companies.row.Company>@",
          },
        },
      ],
      ["All_lists", "combine-items", { line: "@<Internships.result>@" }],
      [
        "Posts",
        "google-sheets-find",
        {
          ...tab(own, "Posts"),
          conditions: [
            {
              column: "Checked",
              operator: "equals",
              compareTo: "yes",
              ignoreCase: true,
            },
            { column: "Day", operator: "after", compareTo: "30 days ago" },
          ],
        },
      ],
      ["All_posts", "combine-items", { line: "@<Posts.row>@" }],
      ["Choices", "google-sheets-read", tab(own, "Choices")],
      ["All_choices", "combine-items", { line: "@<Choices.row>@" }],
      ["Students", "google-sheets-read", tab(own, "Students")],
      ["All_students", "combine-items", { line: "@<Students.row>@" }],
      [
        "Matches",
        "code",
        {
          code: MATCHES,
          values: {
            lists: "@<All_lists.text>@",
            posts: "@<All_posts.text>@",
            choices: "@<All_choices.text>@",
            students: "@<All_students.text>@",
          },
        },
      ],
      ["Each_match", "separate-items", { list: "@<Matches.result.matches>@" }],
      ["Not_sent_yet", "remember", { key: "@<Each_match.item>@" }],
      ["All_new", "combine-items", { line: "@<Each_match.item>@" }],
      [
        "Emails",
        "code",
        {
          code: EMAILS,
          values: {
            matches: "@<All_new.text>@",
            jobs: "@<Matches.result.jobs>@",
            students: "@<Matches.result.students>@",
          },
        },
      ],
      ["Each_email", "separate-items", { list: "@<Emails.result>@" }],
      [
        "Tell_student",
        "gmail-send",
        {
          to: ["@<Each_email.item.email>@"],
          subject: "@<Each_email.item.subject>@",
          body: `Hi @<Each_email.item.name>@,

New for the roles and cities you chose:

@<Each_email.item.text>@

A referral helps most before you apply. Write to two or three people: which role, why you fit it, and that you would be glad of a referral.

Applied to one? Tell us, and we remind you when no answer comes: ${own.forms.report}

Other roles or cities, or no more emails: ${own.forms.signUp}`,
        },
      ],
      // What follows counts how often the page of a company failed.
      [
        "Had_failed",
        "condition",
        { value: tries, operator: "greater_than", compareTo: "0" },
      ],
      ["Start_from_zero", "google-sheets-update", setTries("0")],
      ["Count", "calculator", { formula: "tries + 1", values: { tries } }],
      ["Save_count", "google-sheets-update", setTries("@<Count.result>@")],
      [
        "Last_try",
        "condition",
        {
          value: "@<Count.result>@",
          operator: "equals",
          compareTo: String(TRIES_BEFORE_SKIPPING),
        },
      ],
      [
        "Tell_owner",
        "gmail-send",
        {
          to: [own.ownerEmail],
          subject:
            "The internship finder now leaves out @<Companies.row.Company>@",
          body: `Its list could not be read ${TRIES_BEFORE_SKIPPING} times in a row:
@<Companies.row.Address>@

The other companies go on. When the address is right again, empty the cell “Failed tries” of this company, and the finder reads it again.`,
        },
      ],
    ],
    [
      "Every_hour > Companies",
      "Try_it > Companies",
      "Companies > Given_up",
      "Given_up:false > Openings",
      "Openings:answered > Internships",
      "Internships > All_lists",
      "All_lists > Posts",
      "Posts:found > All_posts",
      "Posts:not-found > All_posts",
      "All_posts > Choices",
      "Choices > All_choices",
      "All_choices > Students",
      "Students > All_students",
      "All_students > Matches",
      "Matches > Each_match",
      "Each_match > Not_sent_yet",
      "Not_sent_yet > All_new",
      "All_new > Emails",
      "Emails > Each_email",
      "Each_email > Tell_student",
      "Openings:answered > Had_failed",
      "Had_failed:true > Start_from_zero",
      "Openings:failed > Count",
      "Count > Save_count",
      "Save_count:updated > Last_try",
      "Last_try:true > Tell_owner",
    ],
  );
}

/** Reminds each student once a week of the applications that nobody has answered. */
export function applicationCheckUp(own: Own): WorkflowDraft {
  return draft(
    own,
    [
      [
        "Every_Monday",
        "schedule-trigger",
        { cron: "0 9 * * 1", timeZone: "Asia/Kolkata" },
      ],
      ["Try_it", "manual-trigger"],
      ["Applications", "google-sheets-read", tab(own, "Applications")],
      ["All_applications", "combine-items", { line: "@<Applications.row>@" }],
      ["Students", "google-sheets-read", tab(own, "Students")],
      ["All_students", "combine-items", { line: "@<Students.row>@" }],
      [
        "Without_answer",
        "code",
        {
          code: CHECK_UP,
          values: {
            applications: "@<All_applications.text>@",
            students: "@<All_students.text>@",
          },
        },
      ],
      ["Each_email", "separate-items", { list: "@<Without_answer.result>@" }],
      [
        "Remind_student",
        "gmail-send",
        {
          to: ["@<Each_email.item.email>@"],
          subject: "@<Each_email.item.subject>@",
          body: `Hi @<Each_email.item.name>@,

You applied here and have not told us of an answer:

@<Each_email.item.text>@

A short, polite email to the recruiter can help: name the role and the day you applied, and ask whether they need anything else from you.

Got an answer? Tell us, and we stop asking about that one: ${own.forms.report}

No more emails: ${own.forms.signUp}`,
        },
      ],
    ],
    [
      "Every_Monday > Applications",
      "Try_it > Applications",
      "Applications > All_applications",
      "All_applications > Students",
      "Students > All_students",
      "All_students > Without_answer",
      "Without_answer > Each_email",
      "Each_email > Remind_student",
    ],
  );
}

const tab = (
  { spreadsheetId, tabs }: Own,
  name: keyof Own["tabs"],
): JsonObject => ({
  spreadsheetId,
  sheetId: tabs[name],
});

function draft(own: Own, steps: Step[], lines: Line[]): WorkflowDraft {
  return {
    inputs: [],
    steps: steps.map(([name, type, settings = {}]) => ({
      id: name,
      name,
      type,
      version: 1,
      settings,
      connectionId: /^(google-sheets|gmail)-/.test(type)
        ? own.connectionId
        : null,
    })),
    lines: lines.map((line) => {
      const [from = "", to = ""] = line.split(" > ");
      const [id = "", branch = null] = from.split(":");
      return { from: id, to, branch };
    }),
  };
}
