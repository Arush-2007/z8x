import { randomInt } from "node:crypto";
import {
  type BrowserContext,
  test as base,
  expect,
  type Page,
} from "@playwright/test";
import { connectDatabase, type Database } from "@z8x/adapters/postgres";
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
      return context.newPage();
    });
    for (const context of contexts) await context.close();
  },
});

/** So that a test can run again on the same database. */
export async function forget(database: Database, person: Person) {
  const email = emailOf(person);
  await database.workspace.deleteMany({
    where: { members: { some: { user: { email } } } },
  });
  await database.user.deleteMany({ where: { email } });
}

const someAddress = () =>
  `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`;

export async function workspaceOf(database: Database, person: Person) {
  const member = await database.member.findFirstOrThrow({
    where: { user: { email: emailOf(person) } },
  });
  return member.workspaceId;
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
