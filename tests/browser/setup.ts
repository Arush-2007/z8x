import { randomInt } from "node:crypto";
import {
  type BrowserContext,
  test as base,
  expect,
  type Page,
} from "@playwright/test";
import { connectDatabase, type Database } from "@z8x/adapters/postgres";
import { type WorkflowDraft, workflowDraft } from "@z8x/core/contracts";
import { prepareVersion } from "@z8x/core/references";
import { nodes } from "@z8x/nodes";
import { address, databaseUrl, emailOf, type Person } from "./settings";

export { expect } from "@playwright/test";

export const password = "a long password";

export const test = base.extend<
  {
    /** A new person with an empty workspace, signed in, in their own window. */
    signedIn: (person: Person) => Promise<Page>;
  },
  { database: Database }
>({
  database: [
    // biome-ignore lint/correctness/noEmptyPattern: Playwright reads the names from here
    async ({}, use) => {
      const database = connectDatabase(databaseUrl());
      await use(database);
      await database.$disconnect();
    },
    { scope: "worker" },
  ],
  // Better Auth counts the tries of each address on the internet, and every test
  // comes from the same one.
  extraHTTPHeaders: async ({ extraHTTPHeaders }, use) =>
    use({ ...extraHTTPHeaders, "x-forwarded-for": someAddress() }),

  signedIn: async ({ browser, database, contextOptions }, use) => {
    const contexts: BrowserContext[] = [];
    await use(async (person) => {
      await forget(database, person);
      const context = await browser.newContext({
        ...contextOptions,
        extraHTTPHeaders: { "x-forwarded-for": someAddress() },
      });
      contexts.push(context);
      const email = emailOf(person);
      const answer = await context.request.post("/api/auth/sign-up/email", {
        data: { name: person, email, password },
        headers: { origin: address },
      });
      expect(answer.status()).toBe(200);
      await database.user.update({
        where: { email },
        data: { emailVerified: true },
      });
      await signIn(context, person);
      return context.newPage();
    });
    for (const context of contexts) await context.close();
  },
});

/** On one more device, when it is called again with another context. */
export async function signIn(context: BrowserContext, person: Person) {
  const answer = await context.request.post("/api/auth/sign-in/email", {
    data: { email: emailOf(person), password },
    headers: { origin: address },
  });
  expect(answer.status()).toBe(200);
}

/** The link in the newest email to this address. The worker would send it. */
export async function linkTo(database: Database, email: string) {
  const saved = await database.email.findFirstOrThrow({
    where: { toAddress: email },
    orderBy: { createdAt: "desc" },
  });
  return saved.text?.match(/http:\S+/)?.[0] ?? "";
}

/** So that a test can run again on the same database. */
export async function forget(database: Database, person: Person) {
  const email = emailOf(person);
  await database.workspace.deleteMany({
    where: { members: { some: { user: { email } } } },
  });
  await database.user.deleteMany({ where: { email } });
  await database.email.deleteMany({ where: { toAddress: email } });
}

/** On the internet, made up. */
export const someAddress = () =>
  `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`;

export async function workspaceOf(database: Database, person: Person) {
  const member = await database.member.findFirstOrThrow({
    where: { user: { email: emailOf(person) } },
  });
  return member.workspaceId;
}

/** `[id, type, name, settings]`. They stand in a row, 200 apart. */
export type DraftStep = [id: string, type: string, name: string, object?];

/** A draft from short texts, such as `a > b` or `a:true > b` for a branch. */
export const draftOf = (
  steps: DraftStep[],
  lines: string[] = [],
): WorkflowDraft =>
  workflowDraft.parse({
    inputs: [],
    steps: steps.map(([id, type, name, settings = {}]) => ({
      id,
      type,
      name,
      settings,
      version: 1,
    })),
    lines: lines.map((line) => {
      const [start = "", to] = line.split(" > ");
      const [from, branch = null] = start.split(":");
      return { from, to, branch };
    }),
    layout: Object.fromEntries(
      steps.map(([id], index) => [id, { x: index * 200, y: 0 }]),
    ),
  });

/** Adds a workflow to the workspace of a person who is signed in. */
export async function addWorkflow(
  database: Database,
  person: Person,
  draft: WorkflowDraft,
  name = "Unpaid bills",
) {
  const workspaceId = await workspaceOf(database, person);
  const { id: workflowId } = await database.workflow.create({
    data: { workspaceId, name, draft },
  });
  return { workspaceId, workflowId, path: `/workflows/${workflowId}` };
}

/** Publishes the workflow, also with logins that nobody has made. */
export async function addPublished(
  database: Database,
  person: Person,
  drafts: WorkflowDraft[],
  name: string,
) {
  const [last] = drafts.slice(-1);
  if (!last) throw new Error("There is nothing to publish");
  const added = await addWorkflow(database, person, last, name);
  const { workspaceId, workflowId } = added;
  for (const [index, draft] of drafts.entries()) {
    for (const step of draft.steps) {
      if (nodes.find(step.type, step.version)?.connection) {
        step.connectionId = "a-login";
      }
    }
    const document = prepareVersion(draft, nodes);
    const { id: activeVersionId } = await database.workflowVersion.create({
      data: { workspaceId, workflowId, number: index + 1, document },
    });
    await database.workflow.update({
      where: { id: workflowId },
      data: { activeVersionId },
    });
  }
  return { ...added, dashboard: `${added.path}/dashboard` };
}

/** Opens the menu of a workflow in the list and picks something. */
export async function pick(page: Page, workflow: string, item: string) {
  await page
    .getByRole("button", { name: `Actions for ${workflow}`, exact: true })
    .click();
  await page.getByRole("menuitem", { name: item }).click();
}

export const titles = (page: Page) =>
  page.getByRole("button", { name: /^Actions for / });
