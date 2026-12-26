import { expect, pick, test, titles, workspaceOf } from "./setup";

test("a person creates, copies and deletes workflows", async ({ signedIn }) => {
  const page = await signedIn("anna");
  await page.goto("/workflows");
  await expect(page.getByText("You haven't created any")).toBeVisible();

  await page.getByRole("button", { name: "New workflow" }).click();
  await expect(page.getByRole("button", { name: "Create" })).toBeDisabled();
  await page.getByRole("textbox", { name: "Name" }).fill("  Unpaid bills ");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page).toHaveURL(/\/workflows\/[0-9a-f-]{36}$/);
  await expect(
    page.getByRole("button", { name: "Unpaid bills" }),
  ).toBeVisible();

  await page.getByRole("link", { name: "Workflows" }).first().click();
  await expect(page.getByText("Not published")).toHaveCount(1);
  await pick(page, "Unpaid bills", "Copy");
  const notice = page.getByRole("dialog");
  await expect(notice.getByText("The copy is not published.")).toBeVisible();
  await notice.getByLabel("Don't show this again").check();
  await notice.getByRole("button", { name: "Copy workflow" }).click();
  await expect(page.getByText('Copied to "Unpaid bills.2"')).toBeVisible();
  await expect(titles(page)).toHaveCount(2);
  // Now it copies at once.
  await pick(page, "Unpaid bills.2", "Copy");
  await expect(titles(page)).toHaveCount(3);
  await expect(page.getByText("Not published")).toHaveCount(3);

  await pick(page, "Unpaid bills", "Delete");
  const question = page.getByRole("alertdialog");
  await expect(
    question.getByText("“Unpaid bills” and all its runs, settings and"),
  ).toBeVisible();
  await question.getByRole("button", { name: "Cancel" }).click();
  await expect(titles(page)).toHaveCount(3);
  await pick(page, "Unpaid bills", "Delete");
  await question.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText('"Unpaid bills" removed')).toBeVisible();
  await expect(titles(page)).toHaveCount(2);
  await expect(page).toHaveURL("/workflows");
});

test("the list has pages and a search, and the address keeps both", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("pages");
  const workspaceId = await workspaceOf(database, "pages");
  await database.workflow.createMany({
    data: Array.from({ length: 12 }, (_, at) => ({
      workspaceId,
      name: `Report ${at + 1}`,
      draft: {},
      updatedAt: new Date(Date.UTC(2027, 0, 1, 0, at)),
    })),
  });
  await page.goto("/workflows");
  await expect(page.getByText("Page 1 of 3")).toBeVisible();
  await expect(titles(page)).toHaveCount(5);
  await expect(titles(page).first()).toHaveAccessibleName(/Report 12$/);
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByText("Page 3 of 3")).toBeVisible();
  await expect(titles(page)).toHaveCount(2);

  // A search starts again at the first page.
  await page.getByPlaceholder("Search workflows").fill("report 1");
  await expect(page).toHaveURL("/workflows?search=report+1");
  await expect(titles(page)).toHaveCount(4);
  await page.reload();
  await expect(titles(page)).toHaveCount(4);
  await page.getByPlaceholder("Search workflows").fill("100%");
  await expect(page.getByText("No workflow has “100%”")).toBeVisible();
  await page.getByRole("link", { name: "Workflows" }).click();
  await expect(titles(page)).toHaveCount(5);
  await expect(page.getByPlaceholder("Search workflows")).toHaveValue("");
});

test("a person cannot reach the workflows of another workspace", async ({
  signedIn,
  database,
}) => {
  const [maya, omar] = [await signedIn("maya"), await signedIn("omar")];
  const [secret, own] = await Promise.all(
    (["maya", "omar"] as const).map(async (person) =>
      database.workflow.create({
        data: {
          workspaceId: await workspaceOf(database, person),
          name: `Plan of ${person}`,
          draft: {},
        },
      }),
    ),
  );
  if (!secret || !own) throw new Error("Both were just made");

  await omar.goto("/workflows");
  await expect(omar.getByText("Plan of omar")).toBeVisible();
  await expect(omar.getByText("Plan of maya")).toHaveCount(0);
  const answer = await omar.goto(`/workflows/${secret.id}`);
  expect(answer?.status()).toBe(404);
  await expect(omar.getByText("Page not found")).toBeVisible();
  await expect(omar.getByText("Plan of maya")).toHaveCount(0);

  // The same requests as from the page, but with the id of the other's workflow.
  let changed = 0;
  await omar.route("**/workflows", async (route) => {
    const body = route.request().postData();
    if (!body?.includes(own.id)) return route.continue();
    changed += 1;
    await route.continue({ postData: body.replaceAll(own.id, secret.id) });
  });
  const notFound = omar.getByText("This workflow was not found.");
  await omar.goto("/workflows");
  await pick(omar, "Plan of omar", "Copy");
  await omar.getByRole("button", { name: "Copy workflow" }).click();
  await expect(notFound).toHaveCount(1);
  await omar.getByRole("button", { name: "Close" }).first().click();
  await pick(omar, "Plan of omar", "Delete");
  await omar.getByRole("button", { name: "Delete" }).click();
  await expect(notFound).toHaveCount(2);
  expect(changed).toBe(2);
  expect(await database.workflow.count({ where: { id: own.id } })).toBe(1);

  await maya.goto("/workflows");
  await expect(titles(maya)).toHaveCount(1);
  await expect(maya.getByText("Plan of maya")).toBeVisible();
});

test("a change after the session has ended leads to the login page", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("john");
  const workspaceId = await workspaceOf(database, "john");
  const { id } = await database.workflow.create({
    data: { workspaceId, name: "Bills", draft: {} },
  });
  await page.goto("/workflows");
  await pick(page, "Bills", "Delete");
  await database.session.deleteMany({ where: { user: { name: "john" } } });
  await page.getByRole("button", { name: "Delete" }).click();
  await expect(page).toHaveURL("/login");
  expect(await database.workflow.count({ where: { id } })).toBe(1);
});
