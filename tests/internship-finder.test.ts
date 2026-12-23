import { postgresMemory } from "@z8x/adapters/postgres/memory";
import { createCodeRunner } from "@z8x/adapters/sandbox";
import type { Json, WorkflowDraft } from "@z8x/core/contracts";
import { prepareVersion } from "@z8x/core/references";
import { nodes } from "@z8x/nodes";
import { beforeAll, expect, onTestFinished, test } from "vitest";
import {
  applicationCheckUp,
  internshipFinder,
  type Own,
  TRIES_BEFORE_SKIPPING,
} from "../scripts/internship-finder/workflows";
import { engineTest } from "./engine/setup";
import { FakeGoogle } from "./google-sheets/fake-google";
import { SHEET } from "./google-sheets/setup";

const t = engineTest();
beforeAll(t.findUrl);

const TABS = ["Companies", "Posts", "Choices", "Students", "Applications"];
const daysAgo = (days: number) =>
  new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
const dayAgo = (days: number) => daysAgo(days).slice(0, 10);

const COMPANIES = [
  ["Company", "Address", "Failed tries"],
  ["Green", "https://boards.test/green", ""],
  ["Lever", "https://boards.test/lever", ""],
  ["Ash", "https://boards.test/ash", ""],
  ["Smart", "https://boards.test/smart", ""],
];
const POSTS = [
  ["Title", "Company", "City", "Link", "Day", "Last day", "Checked"],
];
const CHOICES = [
  ["Question", "Choice", "Words"],
  ["Roles", "Software", "software, developer, backend"],
  ["Roles", "Data and AI", "data, machine learning, ai"],
  ["Roles", "Any role", ""],
  ["Cities", "Bengaluru", "bengaluru, bangalore"],
  ["Cities", "Delhi NCR", "delhi, gurugram, noida"],
  ["Cities", "Any city", ""],
];
const STUDENTS = [
  ["Email Address", "Alerts", "Name", "Roles", "Cities", "Age", "Consent"],
];
const student = (
  name: string,
  roles: string,
  cities: string,
  alerts = "Send me internships",
) => [`${name}@example.com`, alerts, name, roles, cities, "Yes", "I agree"];

/** Each list as its service writes it, with only the fields that are read. */
const lists = (): Record<string, Json> => ({
  green: {
    jobs: [
      {
        title: "Backend Intern ",
        absolute_url: "https://green.test/1",
        location: { name: "Bengaluru, Karnataka, India" },
        first_published: daysAgo(2),
        application_deadline: null,
      },
      {
        title: "International Sales Lead",
        absolute_url: "https://green.test/2",
        location: { name: "Bengaluru, India" },
        first_published: daysAgo(1),
      },
      {
        title: "Backend Intern",
        absolute_url: "https://green.test/3",
        location: { name: "Bengaluru, India" },
        first_published: daysAgo(45),
      },
      {
        title: "Backend Intern",
        absolute_url: "https://green.test/4",
        location: { name: "Indianapolis" },
        first_published: daysAgo(1),
      },
    ],
  },
  lever: [
    {
      text: "Machine Learning Intern",
      hostedUrl: "https://lever.test/1",
      categories: { location: "Noida", allLocations: ["Noida", "Mumbai"] },
      createdAt: Date.parse(daysAgo(3)),
    },
  ],
  ash: {
    jobs: [
      {
        title: "Summer Intern 2027",
        jobUrl: "https://ash.test/1",
        location: "Remote - India",
        secondaryLocations: [],
        publishedAt: daysAgo(4),
      },
    ],
  },
  smart: {
    content: [
      {
        id: "77",
        name: "Software Developer Intern",
        company: { identifier: "SMART" },
        location: { city: "Pune", country: "in" },
        releasedDate: daysAgo(5),
      },
      {
        id: "78",
        name: "Senior Executive",
        company: { identifier: "SMART" },
        location: { city: "Pune", country: "in" },
        typeOfEmployment: { label: "Intern" },
        releasedDate: daysAgo(5),
      },
    ],
  },
});

interface Mail {
  to: string;
  subject: string;
  body: string;
}

/** The workflow at work, with stand-ins for Google and the hiring services. */
async function start(
  build: (own: Own) => WorkflowDraft,
  sheets: Record<string, string[][]>,
  pages: Record<string, Json> = {},
) {
  const google = new FakeGoogle({
    [SHEET]: TABS.map((title, sheetId) => ({
      sheetId,
      title,
      rows: structuredClone(sheets[title] ?? []),
    })),
  });
  const mails: Mail[] = [];
  const asked: string[] = [];
  const adapters = {
    ...t.adapters(async (request) => {
      const { hostname, pathname } = new URL(request.url);
      if (hostname === "sheets.googleapis.com") return google.send(request);
      if (hostname === "gmail.googleapis.com") {
        mails.push(readMail((request.body as { raw: string }).raw));
        return { body: { id: `${mails.length}` } };
      }
      const page = pathname.slice(1);
      asked.push(page);
      return page in pages ? { body: pages[page] ?? null } : { status: 404 };
    }),
    memory: postgresMemory(t.database()),
    code: createCodeRunner(),
  };
  const workspaceId = await t.workspace();
  const { id: connectionId } = await t.database().connection.create({
    data: {
      workspaceId,
      app: "google",
      name: "Asha",
      ...(await adapters.keys.seal(
        workspaceId,
        JSON.stringify({ access_token: "token" }),
      )),
    },
  });
  const draft = build({
    connectionId,
    spreadsheetId: SHEET,
    tabs: Object.fromEntries(
      TABS.map((name, id) => [name, String(id)]),
    ) as Own["tabs"],
    ownerEmail: "owner@example.com",
    forms: { signUp: "https://forms.test/a", report: "https://forms.test/b" },
  });
  const { id: workflowId } = await t.database().workflow.create({
    data: { workspaceId, name: "Finder", draft },
  });
  const { id: workflowVersionId } = await t.database().workflowVersion.create({
    data: {
      workspaceId,
      workflowId,
      number: 1,
      document: prepareVersion(draft, nodes),
    },
  });
  const worker = t.worker({ adapters, nodes });
  onTestFinished(async () => {
    worker.stop();
    await worker.finished;
  });
  return {
    mails,
    asked,
    pages,
    rows: (name: string) => google.tab(SHEET, TABS.indexOf(name)).rows,
    async run() {
      const { id } = await t.database().run.create({
        data: {
          workspaceId,
          workflowId,
          workflowVersionId,
          startNode: draft.steps[0]?.id ?? "",
          triggerData: [{ time: new Date().toISOString() }],
        },
      });
      await t.settled([id]);
      const errors = (await t.steps(id)).flatMap(({ error }) => error ?? []);
      expect(errors).toEqual([]);
      expect((await t.run(id)).status).toBe("succeeded");
      return mails.splice(0).sort((a, b) => a.to.localeCompare(b.to));
    },
  };
}

function readMail(raw: string): Mail {
  const [head = "", ...rest] = Buffer.from(raw, "base64url")
    .toString()
    .split("\r\n\r\n");
  const field = (name: string) =>
    new RegExp(`^${name}: (.*)$`, "m").exec(head)?.[1]?.trim() ?? "";
  const body = rest.join("\r\n\r\n");
  const text = /base64/i.test(head)
    ? Buffer.from(body, "base64").toString()
    : body;
  return {
    to: field("To"),
    subject: field("Subject"),
    body: text.replaceAll("\r\n", "\n"),
  };
}

const linksIn = ({ body }: Mail) =>
  [...body.matchAll(/^ {3}(https:\S+)/gm)].map(([, link]) => link);

const finder = (
  students: string[][],
  sheets: Record<string, string[][]> = {},
  pages = lists(),
) =>
  start(
    internshipFinder,
    {
      Companies: COMPANIES,
      Posts: POSTS,
      Choices: CHOICES,
      Students: [...STUDENTS, ...students],
      ...sheets,
    },
    pages,
  );

test("each student gets one email with what fits, and never the same again", async () => {
  const { run, pages, rows } = await finder([
    student("asha", "Software", "Bengaluru"),
    student("bala", "Data and AI, Software", "Delhi NCR"),
    student("chen", "Any role", "Any city"),
  ]);
  const [asha, bala, chen, ...others] = await run();
  expect(others).toEqual([]);
  // The one in Pune is too far away. “Summer Intern” may be for anybody.
  expect(linksIn(asha as Mail)).toEqual([
    "https://green.test/1",
    "https://ash.test/1",
  ]);
  expect(asha).toMatchObject({
    to: "asha@example.com",
    subject: "2 new internships for you",
  });
  expect(asha?.body).toContain("Hi asha,");
  expect(asha?.body).toContain(
    "1. Backend Intern\n   Green, Bengaluru, Karnataka, India\n   Posted ",
  );
  expect(linksIn(bala as Mail)).toEqual([
    "https://lever.test/1",
    "https://ash.test/1",
  ]);
  expect(linksIn(chen as Mail)).toEqual([
    "https://green.test/1",
    "https://lever.test/1",
    "https://ash.test/1",
    "https://jobs.smartrecruiters.com/SMART/77",
  ]);

  expect(await run()).toEqual([]);

  // Somebody who joins later still hears of what is open.
  rows("Students").push(student("dev", "Software", "Any city"));
  pages.lever = [];
  const [dev, ...none] = await run();
  expect(none).toEqual([]);
  expect(dev?.to).toBe("dev@example.com");
  expect(linksIn(dev as Mail)).toHaveLength(3);
});

test("the last answer of a student counts, and stopping stops the emails", async () => {
  const { run } = await finder([
    student("asha", "Software", "Bengaluru"),
    student("bala", "Any role", "Any city"),
    student("asha", "", "", "Stop all emails"),
    student("bala", "Data and AI", "Delhi NCR"),
    ["eve@example.com", "Send me internships", "eve", "Any role", "", "", ""],
  ]);
  const mails = await run();
  expect(mails.map(({ to }) => to)).toEqual(["bala@example.com"]);
  expect(linksIn(mails[0] as Mail)).toHaveLength(2);
});

test("posts that a person added are sent once somebody has checked them", async () => {
  const post = (id: string, ...rest: string[]) => [
    "Data Intern",
    "Big Co",
    "Bengaluru",
    `https://big.test/${id}`,
    ...rest,
  ];
  const { run } = await finder(
    [student("asha", "Data and AI", "Bengaluru")],
    {
      Posts: [
        ...POSTS,
        post("checked", dayAgo(1), "2099-01-05", "Yes"),
        post("unchecked", dayAgo(1), "", ""),
        post("over", dayAgo(9), dayAgo(1), "yes"),
        post("old", dayAgo(40), "", "yes"),
      ],
    },
    { green: { jobs: [] } },
  );
  const [mail, ...others] = await run();
  expect(others).toEqual([]);
  expect(mail?.subject).toBe("New internship: Data Intern at Big Co");
  expect(linksIn(mail as Mail)).toEqual(["https://big.test/checked"]);
  expect(mail?.body).toContain("Apply by 5 Jan 2099");
});

test("a company whose page is gone is left out after three days, and the others go on", async () => {
  const almost = String(TRIES_BEFORE_SKIPPING - 1);
  const { run, asked, rows } = await finder(
    [student("asha", "Any role", "Any city")],
    {
      Companies: [
        ["Company", "Address", "Failed tries"],
        ["Green", "https://boards.test/green", "2"],
        ["Gone", "https://boards.test/gone", almost],
      ],
    },
  );
  const mails = await run();
  expect(mails.map(({ to }) => to)).toEqual([
    "asha@example.com",
    "owner@example.com",
  ]);
  expect(mails[1]?.subject).toContain("Gone");
  expect(rows("Companies").map((row) => row[2])).toEqual([
    "Failed tries",
    "0",
    String(TRIES_BEFORE_SKIPPING),
  ]);
  asked.length = 0;
  expect(await run()).toEqual([]);
  expect(asked).toEqual(["green"]);
});

test("the check-up reminds each student only of their own applications without an answer", async () => {
  const report = (
    who: string,
    company: string,
    status: string,
    days: number,
  ) => [`${who}@example.com`, company, "Intern", status, dayAgo(days)];
  const { run } = await start(applicationCheckUp, {
    Students: [
      ...STUDENTS,
      student("asha", "Any role", "Any city"),
      student("bala", "Any role", "Any city"),
      student("gone", "", "", "Stop all emails"),
    ],
    Applications: [
      ["Email Address", "Company", "Role", "Status", "Day"],
      report("asha", "Acme", "Applied", 12),
      report("asha", "Fresh", "Applied", 2),
      report("asha", "Ancient", "Applied", 60),
      report("asha", "Beta", "Applied", 20),
      report("asha", "beta ", "Rejected", 1),
      report("asha", "Delta", "Applied", 30),
      report("bala", "Acme", "Interview", 12),
      report("gone", "Acme", "Applied", 12),
    ],
  });
  const [mail, ...others] = await run();
  expect(others).toEqual([]);
  expect(mail).toMatchObject({
    to: "asha@example.com",
    subject: "No answer yet from 2 companies",
  });
  expect(mail?.body).toMatch(
    /1\. Delta, Intern\n {3}Applied .*, 30 days ago\n\n2\. Acme, Intern\n {3}Applied .*, 12 days ago/,
  );
  expect(mail?.body).not.toMatch(/Fresh|Ancient|Beta/i);
});
