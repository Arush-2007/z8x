import { postgresMemory } from "@z8x/adapters/postgres/memory";
import { createCodeRunner } from "@z8x/adapters/sandbox";
import {
  type Json,
  type WorkflowDraft,
  workflowDraft,
} from "@z8x/core/contracts";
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
import { FakeSheetFile } from "./google-setup";
import { FakeGoogle } from "./google-sheets/fake-google";
import { ownerCommand } from "./owner-command";

const t = engineTest();
beforeAll(t.findUrl);

/** What the script of the owner makes in Google, with the columns of each tab. */
const made = new FakeSheetFile();
made.run.setUp();
const TABS = made.tabs.map(({ title }) => title);
const row = (tab: string, values: Record<string, string>) =>
  made.tab(tab).row(values);
const settings = JSON.parse(made.tab("Links").rows().at(-1)?.[1] ?? "") as Omit<
  Own,
  "connectionId"
>;

const daysAgo = (days: number) =>
  new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
const dayAgo = (days: number) => daysAgo(days).slice(0, 10);

const company = (name: string, tries = "") =>
  row("Companies", {
    Company: name,
    Address: `https://boards.test/${name.toLowerCase()}`,
    "Failed tries": tries,
  });
const COMPANIES = ["Green", "Lever", "Ash", "Smart"].map((name) =>
  company(name),
);
const student = (
  name: string,
  roles: string,
  cities: string,
  others: Record<string, string> = {},
) =>
  row("Students", {
    Timestamp: daysAgo(10),
    "Email address": `${name}@example.com`,
    Alerts: "Send me internships",
    Name: name,
    Roles: roles,
    Cities: cities,
    Age: "I am 18 or older",
    Consent: "I agree",
    ...others,
  });
/** Whoever stops is asked nothing else. */
const stopped = (name: string) =>
  row("Students", {
    Timestamp: daysAgo(1),
    "Email address": `${name}@example.com`,
    Alerts: "Stop all emails",
  });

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
        first_published: daysAgo(370),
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
    [settings.spreadsheetId]: made.tabs.map((tab) => ({
      sheetId: tab.id,
      title: tab.title,
      // “Choices” is as the script filled it in. The companies are the test's own.
      rows: structuredClone([
        ...(tab.title === "Companies" ? tab.rows().slice(0, 1) : tab.rows()),
        ...(sheets[tab.title] ?? []),
      ]),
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
  const draft = build({ ...settings, connectionId });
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
    rows: (name: string) =>
      google.tab(settings.spreadsheetId, made.tab(name).id).rows,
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
      Students: students,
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

/** A list of Greenhouse with these titles, places and ages in days. */
const greenhouse = (
  ...jobs: [title: string, place: string, days: number][]
) => ({
  jobs: jobs.map(([title, name, days], index) => ({
    title,
    absolute_url: `https://green.test/${index}`,
    location: { name },
    first_published: daysAgo(days),
  })),
});

test("one that was posted long ago is sent with a warning", async () => {
  const { run } = await finder(
    [student("asha", "Any role", "Any city")],
    {},
    {
      green: greenhouse(
        ["Old Intern", "Pune, India", 200],
        ["New Intern", "Pune, India", 59],
      ),
    },
  );
  const [mail] = await run();
  const lines = mail?.body.split("\n") ?? [];
  const posted = lines.filter((line) => line.startsWith("   Posted"));
  expect(posted[0]).toMatch(/\d{4}$/);
  expect(posted[1]).toMatch(
    /\. That is long ago, so check that it is still open$/,
  );
});

test("trainees and apprentices count too, but not those who look after them", async () => {
  const { run } = await finder(
    [student("asha", "Any role", "Any city")],
    {},
    {
      green: greenhouse(
        ["Graduate Engineer Trainee", "Mysuru", 1],
        ["Apprentice - Engineer", "Gift City", 2],
        ["Software Co-op", "Trivandrum", 3],
        ["Assistant Manager, Trainee Engagement", "Pune, India", 4],
        ["Training Lead", "Pune, India", 5],
      ),
    },
  );
  const [mail] = await run();
  expect(linksIn(mail as Mail)).toEqual(
    [0, 1, 2].map((index) => `https://green.test/${index}`),
  );
});

test("each company comes once with links to people who could refer the student", async () => {
  const { run } = await finder(
    [
      student("asha", "Any role", "Any city", { College: " IIT  Delhi " }),
      student("bala", "Any role", "Any city"),
    ],
    { Companies: [[...company("Green")].with(0, "Green's (India)")] },
    {
      green: greenhouse(
        ["[Onsite] Software Engineer (CPD) - Winter Intern", "Pune, India", 1],
        ["Summer Intern 2027", "Pune, India", 2],
      ),
    },
  );
  const [asha, bala] = await run();
  const people = (mail?: Mail) =>
    mail?.body
      .split("\n")
      .filter((line) => line.startsWith("   - "))
      .map((line) => line.slice(5).split(": https://"))
      .map(([what, link]) => [
        what,
        new URL(`https://${link}`).searchParams.get("keywords"),
      ]);
  expect(people(asha)).toEqual([
    ["From your college", "Green's IIT Delhi"],
    ["In this kind of work", "Green's Software Engineer"],
    ["Recruiters", "Green's recruiter"],
  ]);
  expect(people(bala)).toEqual([
    ["In this kind of work", "Green's Software Engineer"],
    ["Recruiters", "Green's recruiter"],
  ]);
  // Gmail would end the link at the sign.
  expect(asha?.body).toContain("keywords=Green%27s%20IIT%20Delhi\n");
});

test("the last answer of a student counts, and stopping stops the emails", async () => {
  const { run } = await finder([
    student("asha", "Software", "Bengaluru"),
    student("bala", "Any role", "Any city"),
    stopped("asha"),
    student("bala", "Data and AI", "Delhi NCR"),
    student("eve", "Any role", "Any city", { Consent: "" }),
  ]);
  const mails = await run();
  expect(mails.map(({ to }) => to)).toEqual(["bala@example.com"]);
  expect(linksIn(mails[0] as Mail)).toHaveLength(2);
});

test("posts that a person added are sent once somebody has checked them", async () => {
  const post = (id: string, day: number, applyBy: string, checked: string) =>
    row("Posts", {
      Timestamp: daysAgo(day),
      Title: "Data Intern",
      Company: "Big Co",
      City: "Bengaluru",
      Link: `https://big.test/${id}`,
      "Apply by": applyBy,
      Checked: checked,
    });
  const { run } = await finder(
    [student("asha", "Data and AI", "Bengaluru")],
    {
      Posts: [
        post("checked", 1, "2099-01-05", "Yes"),
        post("unchecked", 1, "", ""),
        post("over", 9, dayAgo(1), "yes"),
        post("old", 40, "", "yes"),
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
      Companies: [company("Green", "2"), company("Gone", almost)],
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
  const report = (who: string, company: string, status: string, days: number) =>
    row("Applications", {
      Timestamp: daysAgo(days),
      "Email address": `${who}@example.com`,
      Company: company,
      Role: "Intern",
      Status: status,
    });
  const { run } = await start(applicationCheckUp, {
    Students: [
      student("asha", "Any role", "Any city"),
      student("bala", "Any role", "Any city"),
      stopped("gone"),
    ],
    Applications: [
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

test("the script makes what the workflows need, and never touches a sheet in use", () => {
  expect(TABS).toEqual([
    "Companies",
    "Choices",
    "Students",
    "Applications",
    "Posts",
    "Links",
  ]);
  expect(made.forms.every(({ isPublished }) => isPublished)).toBe(true);
  expect(made.form("Internship alerts").collectsEmail).toBe(true);
  expect(made.form("Tell us about an application").collectsEmail).toBe(true);
  expect(() => made.run.setUp()).toThrow("not empty");

  const [, ...companies] = made.tab("Companies").rows();
  const addresses = companies.map(([, address]) => address ?? "");
  expect(new Set(addresses).size).toBe(companies.length);
  for (const address of addresses) {
    expect(address).toMatch(
      /^https:\/\/(boards-api\.greenhouse\.io|api\.lever\.co|api\.ashbyhq\.com|api\.smartrecruiters\.com)\//,
    );
  }
});

test("the sign-up form offers what the tab Choices holds", () => {
  const file = new FakeSheetFile();
  file.run.setUp();
  const offered = (title: string) =>
    file
      .form("Internship alerts")
      .questions.find((question) => question.title === title)?.choices;
  expect(offered("Roles")).toContain("Data and AI");
  expect(offered("Cities")).toContain("Any city");
  file.tab("Choices").below.push(["Cities", "Kochi", "kochi, cochin"]);
  file.run.updateChoices();
  expect(offered("Cities")?.at(-1)).toBe("Kochi");
  file.tab("Choices").below.push(["Cities", "Goa, Panaji", "goa"]);
  expect(() => file.run.updateChoices()).toThrow("comma");
});

test("the owner's command adds both workflows as drafts, ready to publish", async () => {
  const workspaceId = await t.workspace();
  const pasted = made.tab("Links").rows().at(-1)?.[1] ?? "";
  const add = (...typed: string[]) =>
    ownerCommand(t.databaseUrl(), "finder-add", [workspaceId, "1", ...typed]);
  expect((await add()).said).toContain("no Google account yet");

  const { id: connectionId } = await t.database().connection.create({
    data: {
      workspaceId,
      app: "google",
      name: "Finder",
      ...(await t.adapters(async () => ({})).keys.seal(workspaceId, "{}")),
    },
  });
  const find = () =>
    t.database().workflow.findMany({
      where: { workspaceId },
      orderBy: { name: "asc" },
    });
  expect((await add("1", pasted, "no")).said).toContain("Nothing was changed.");
  expect(await find()).toEqual([]);

  // A spreadsheet can put quotes around a copied cell.
  const quoted = `"${pasted.replaceAll('"', '""')}"`;
  const { said, code } = await add("1", "{}", quoted, "yes");
  expect(said).toContain("This is not that cell");
  expect(code).toBe(0);
  const added = await find();
  expect(
    added.map(({ name, activeVersionId }) => [name, activeVersionId]),
  ).toEqual([
    ["Application check-up", null],
    ["Internship finder", null],
  ]);
  for (const { draft } of added) {
    const { steps } = prepareVersion(workflowDraft.parse(draft), nodes);
    expect(steps.some((step) => step.connectionId === connectionId)).toBe(true);
  }
}, 60_000);
