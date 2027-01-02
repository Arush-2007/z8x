import type { Locator, Page } from "@playwright/test";
import { listLogins } from "@z8x/adapters/postgres";
import { shownName } from "../../apps/web/editor/lib/shown-name";
import { expectText } from "./panels";
import {
  addWorkflow,
  draftOf,
  expect,
  pick,
  test,
  titles,
  workspaceOf,
} from "./setup";

const KEY = "s3cret-key-1";

async function fillNew(page: Page, name: string, key: string) {
  await page.getByRole("link", { name: "New credential" }).first().click();
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Token", { exact: true }).fill(key);
  await page.getByRole("button", { name: "Create" }).click();
}

test("a person saves a key, renames it, replaces it and deletes it", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("keys");
  await page.goto("/credentials");
  await expect(page.getByText("No API keys yet")).toBeVisible();
  await fillNew(page, "  Orders API ", KEY);
  await expect(page).toHaveURL("/credentials");
  await expect(titles(page)).toHaveCount(1);
  await expect(
    page.getByText(/^Web login • Updated .* • Created/),
  ).toBeVisible();

  const workspaceId = await workspaceOf(database, "keys");
  const [login] = await listLogins(database, { workspaceId });
  const read = () =>
    database.connection.findFirstOrThrow({ where: { workspaceId } });
  const before = await read();
  expect(login?.name).toBe("Orders API");
  expect(before.masterKeyVersion).toMatch(/^arn:aws:kms:/);
  expect(Buffer.from(before.encryptedData).toString("latin1")).not.toContain(
    KEY,
  );

  // The app refused it last night.
  await database.connection.updateMany({
    where: { workspaceId },
    data: { refusedAt: new Date(Date.now() - 3_600_000) },
  });
  await page.reload();
  await expect(page.getByText("Not accepted")).toBeVisible();
  await expect(page.getByText(/Refused about 1 hour ago/)).toBeVisible();

  await page.getByRole("link", { name: /Orders API/ }).click();
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue(
    "Orders API",
  );
  // The old key has never come back to the browser.
  expect(await page.content()).not.toContain(KEY);
  await page.getByLabel("Name", { exact: true }).fill(" ");
  for (const _ of ["the first time", "and again"]) {
    await page.getByRole("button", { name: "Update" }).click();
    await expect(problemBox(page)).toHaveText("Name is required");
  }
  await page.getByLabel("Name", { exact: true }).fill("Orders");
  await expect(problemBox(page)).toBeHidden();
  await page.getByRole("button", { name: "Replace the key" }).click();
  await page.getByRole("button", { name: "Update" }).click();
  await expect(problemBox(page)).toHaveText("Token is required");
  await page.getByLabel("Token", { exact: true }).fill("s3cret-key-2");
  await page.getByRole("button", { name: "Update" }).click();
  await expect(page).toHaveURL("/credentials");
  await expect(page.getByRole("link", { name: /Orders/ })).toBeVisible();
  await expect(page.getByText("Not accepted")).toBeHidden();
  const after = await read();
  expect(after).toMatchObject({ id: before.id, name: "Orders" });
  expect(after.encryptedData).not.toEqual(before.encryptedData);

  // Two workflows would miss it. One of them only in its draft.
  const draft = draftOf([
    ["a", "http-request", "CALL", { method: "GET", url: "https://a.b" }],
  ]);
  for (const step of draft.steps) step.connectionId = before.id;
  await addWorkflow(database, "keys", draft, "Send orders");
  await pick(page, "Orders", "Delete");
  const question = page.getByRole("alertdialog");
  await expect(question.getByText("These workflows use it.")).toBeVisible();
  await expect(question.getByRole("listitem")).toHaveText(["Send orders"]);
  await question.getByRole("button", { name: "Cancel" }).click();
  await expect(titles(page)).toHaveCount(1);
  await pick(page, "Orders", "Delete");
  await question.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("No API keys yet")).toBeVisible();
  expect(await database.connection.count({ where: { workspaceId } })).toBe(0);
});

const problemBox = (page: Page) => page.locator('[data-slot="problem-box"]');

test("each kind of key has its own fields, and says what is wrong", async ({
  signedIn,
}) => {
  const page = await signedIn("divya");
  await page.goto("/credentials/new");
  const popUp = problemBox(page);
  for (const _ of ["the first time", "and again"]) {
    await page.getByRole("button", { name: "Create" }).click();
    await expect(popUp).toHaveText("Name is required");
  }
  await page.getByLabel("Token", { exact: true }).click();
  await expect(popUp).toHaveText("Token is required");
  await page
    .getByLabel("Token", { exact: true })
    .fill("a key that stays nowhere");

  await page.getByRole("combobox", { name: "Type" }).click();
  await page.getByRole("option", { name: "Name and password" }).click();
  await page.getByLabel("User name", { exact: true }).fill("asha:1");
  await page.getByLabel("Password", { exact: true }).fill("secret");
  await page.getByLabel("Name", { exact: true }).fill("Shop");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(popUp).toContainText("A user name cannot have a colon");
  await expect(page.getByLabel("Password", { exact: true })).toHaveAttribute(
    "type",
    "password",
  );

  await page.getByRole("combobox", { name: "Type" }).click();
  await page.getByRole("option", { name: "Bearer token" }).click();
  await expect(page.getByLabel("Token", { exact: true })).toHaveValue("");
  await page.getByRole("combobox", { name: "Type" }).click();
  await page
    .getByRole("option", { name: "Header with a secret value" })
    .click();
  await page.getByLabel("Header", { exact: true }).fill("X-API-Key");
  await page.getByLabel("Value", { exact: true }).fill("secret-value");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page).toHaveURL("/credentials");

  await page.getByPlaceholder("Search credentials").fill("shop");
  await expect(titles(page)).toHaveCount(1);
  await page.getByPlaceholder("Search credentials").fill("bank");
  await expect(page.getByText("No credential has “bank”")).toBeVisible();
});

test("a key for an AI says where it is made", async ({ signedIn }) => {
  const page = await signedIn("esha");
  await page.goto("/credentials/new");
  await page.getByRole("combobox", { name: "Type" }).click();
  await page.getByRole("option", { name: "Anthropic (Claude)" }).click();
  await expect(page.getByText("add credit under Billing")).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Get your key at Anthropic (Claude)" }),
  ).toHaveAttribute("href", /^https:\/\/platform\.claude\.com\//);
  await page.getByRole("combobox", { name: "Type" }).click();
  await page.getByRole("option", { name: "OpenAI" }).click();
  await expect(
    page.getByRole("link", { name: "Get your key at OpenAI" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Create" }).click();
  await expect(problemBox(page)).toHaveText("Name is required");
  await page.getByLabel("API key", { exact: true }).click();
  await expect(problemBox(page)).toHaveText("API key is required");
});

test("a person cannot reach the logins of another workspace", async ({
  signedIn,
  database,
}) => {
  const theirs = await signedIn("vault");
  await theirs.goto("/credentials");
  await fillNew(theirs, "Theirs", KEY);
  await expect(titles(theirs)).toHaveCount(1);
  const { id } = await database.connection.findFirstOrThrow({
    where: { workspaceId: await workspaceOf(database, "vault") },
  });

  const page = await signedIn("sunil");
  expect((await page.goto(`/credentials/${id}`))?.status()).toBe(404);
  const list = await page.request.get("/api/connections?app=web-login");
  expect(await list.json()).toMatchObject({ saved: [] });
  const replaced = await page.request.post("/api/connections", {
    data: {
      app: "web-login",
      way: "bearer",
      typed: { token: "mine" },
      connectionId: id,
    },
  });
  expect(await replaced.json()).toEqual({
    problem: "This login was not found. Someone may have deleted it.",
  });
});

test("nobody who is signed out gets to a login", async ({ page }) => {
  for (const path of [
    "/credentials",
    "/credentials/new",
    "/connections/start?app=made-up",
    "/connections/callback?code=a&state=b",
  ]) {
    await page.goto(path);
    await expect(page).toHaveURL("/login");
  }
  const answer = await page.request.post("/api/connections", {
    data: {},
    maxRedirects: 0,
  });
  expect(answer.status()).toBe(307);
});

test("what came of a login is said once", async ({ signedIn }) => {
  const page = await signedIn("rahul");
  // No app in the list needs a login page yet.
  await page.goto("/connections/start?app=google");
  await expect(page.getByText("This app is not available yet.")).toBeVisible();
  await expect(page).toHaveURL("/credentials");
  await page.goto("/connections/callback?state=x&code=y");
  await expect(page.getByText("This login took too long")).toBeVisible();
  await expect(page).toHaveURL("/credentials");
});

const CALL = { method: "GET", url: "https://example.com" };

async function openStep(page: Page, name: string): Promise<Locator> {
  await page
    .locator(".react-flow__node")
    .filter({ has: page.getByText(shownName(name), { exact: true }) })
    .locator('[data-slot="base-node"]')
    .dblclick();
  const panel = page.getByRole("dialog", { name, exact: true });
  await expect(panel).toBeVisible();
  return panel;
}

test("a login is made and chosen in a step, and the workflow says when it is gone", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("kavya");
  const draft = draftOf(
    [
      ["a", "manual-trigger", "START"],
      ["b", "http-request", "CALL", CALL],
    ],
    ["a > b"],
  );
  const { path, workflowId, workspaceId } = await addWorkflow(
    database,
    "kavya",
    draft,
  );
  await page.goto(path);
  const panel = await openStep(page, "CALL");
  // It works without a login, so the settings are there at once.
  await expectText(panel.getByLabel("URL"), CALL.url);
  const choice = panel.getByRole("combobox", { name: "Login" });
  await expect(choice).toHaveText("No login");
  await choice.click();
  await page.getByRole("option", { name: "New login…" }).click();
  const form = panel.getByRole("group", { name: "New login" });
  await expect(
    form.getByRole("button", { name: "Save login" }),
  ).toBeInViewport();
  await form.getByRole("button", { name: "Save login" }).click();
  await expect(problemBox(page)).toHaveText("Name is required");
  await form.getByLabel("Name", { exact: true }).fill("Shop key");
  await form.getByLabel("Token", { exact: true }).fill(KEY);
  // Enter saves the login, and not the whole panel.
  await form.getByLabel("Token", { exact: true }).press("Enter");
  await expect(choice).toHaveText("Shop key");
  await expect(form).toBeHidden();
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(panel).toBeHidden();

  const { id } = await database.connection.findFirstOrThrow({
    where: { workspaceId },
  });
  const savedStep = async () => {
    const { draft } = await database.workflow.findUniqueOrThrow({
      where: { id: workflowId },
    });
    return JSON.stringify(draft);
  };
  await expect.poll(savedStep).toContain(id);
  expect(await savedStep()).not.toContain(KEY);

  await database.connection.delete({ where: { id } });
  await page.reload();
  await page.getByRole("button", { name: "Publish" }).click();
  await expect(
    page.getByText("“CALL” uses a login that no longer exists.").first(),
  ).toBeVisible();
});

test("the way back from an app opens the same step, with the new account", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("irina");
  const { path, workspaceId } = await addWorkflow(
    database,
    "irina",
    draftOf([["b", "http-request", "CALL", CALL]]),
  );
  const { id } = await database.connection.create({
    data: {
      workspaceId,
      app: "web-login",
      name: "Fresh",
      encryptedData: new Uint8Array([1]),
      lockedKey: new Uint8Array([1]),
      masterKeyVersion: "test",
    },
  });
  await page.goto(`${path}?step=b&connection=${id}`);
  const panel = page.getByRole("dialog", { name: "CALL", exact: true });
  const choice = panel.getByRole("combobox", { name: "Login" });
  await expect(choice).toHaveText("Fresh");
  await expect(page).toHaveURL(path);
  // It counts as a change, like any other choice.
  await panel.getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: "Close without saving" }).click();
  await openStep(page, "CALL");
  await expect(choice).toHaveText("No login");

  await page.goto(`${path}?step=b&login=refused`);
  await expect(panel.getByRole("alert")).toContainText("did not allow it");
  await expect(choice).toHaveText("No login");
});

test("connecting an account with less than we asked for names what is missing", async ({
  signedIn,
}) => {
  const page = await signedIn("jaya");
  const mail = "https://www.googleapis.com/auth/gmail.send";
  await page.goto(`/credentials?connection=x&missing=${mail}+made-up`);
  await expect(
    page.getByText(
      "Connected, but you did not allow: Send emails from your Gmail account. Workflows",
    ),
  ).toBeVisible();
  await expect(page).toHaveURL("/credentials");
});
