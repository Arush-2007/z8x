import { address, emailOf } from "./settings";
import {
  addWorkflow,
  draftOf,
  expect,
  linkTo,
  password,
  signIn,
  test,
  workspaceOf,
} from "./setup";

test("the workspace gets another name and time zone", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("amit");
  const draft = draftOf([
    ["a", "schedule-trigger", "SCHEDULE_1", { cron: "0 9 * * *" }],
  ]);
  const { path } = await addWorkflow(database, "amit", draft);
  await page.goto(path);
  await page.getByRole("button", { name: "Publish" }).click();
  const nextTime = async () => {
    const trigger = await database.trigger.findFirst({
      where: { workspaceId: await workspaceOf(database, "amit") },
    });
    return trigger?.nextRunAt?.toISOString().slice(11, 16);
  };
  await expect.poll(nextTime).toBe("03:30");

  await page.goto("/settings");
  await expect(page.getByLabel("Time zone")).toHaveValue("Asia/Kolkata");
  await page.getByRole("textbox", { name: "Name" }).fill("Amit's bakery");
  await page.getByLabel("Time zone").selectOption("Asia/Tokyo");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Settings saved")).toBeVisible();
  // The side bar shows it at once.
  await expect(page.getByText("Amit's bakery")).toBeVisible();
  expect(await nextTime()).toBe("00:00");
  await page.reload();
  await expect(page.getByRole("textbox", { name: "Name" })).toHaveValue(
    "Amit's bakery",
  );
  await expect(page.getByLabel("Time zone")).toHaveValue("Asia/Tokyo");

  await page.getByRole("textbox", { name: "Name" }).fill("   ");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Give the workspace a name.")).toBeVisible();
});

test("the emails about failures can be turned off and on", async ({
  signedIn,
}) => {
  const page = await signedIn("switch");
  await page.goto("/settings");
  const toggle = page.getByRole("switch", {
    name: "Email me when a workflow fails",
  });
  await expect(toggle).toBeChecked();
  await toggle.click();
  await expect(page.getByText("Notification settings saved")).toBeVisible();
  await expect(toggle).not.toBeChecked();
  await page.reload();
  await expect(toggle).not.toBeChecked();
  await toggle.click();
  await expect(toggle).toBeChecked();
});

test("a person changes their name and their password", async ({
  signedIn,
  browser,
}) => {
  const page = await signedIn("chitra");
  const other = await browser.newContext({ baseURL: address });
  await signIn(other, "chitra");
  await page.goto("/profile");
  await expect(page.getByText("Verified")).toBeVisible();
  await page.getByRole("button", { name: "Edit name" }).click();
  await page.getByLabel("Your name").fill("Chitra Rao");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Name updated")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Chitra Rao" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Chitra Rao/ })).toBeVisible();

  await page.getByRole("button", { name: "Change password" }).click();
  const dialog = page.getByRole("dialog");
  const change = async (current: string, next: string) => {
    await dialog.getByLabel("Current password").fill(current);
    await dialog.getByLabel("New password", { exact: true }).fill(next);
    await dialog.getByLabel("Confirm new password").fill(next);
    await dialog.getByRole("button", { name: "Change password" }).click();
  };
  await change("a wrong password", "another long password");
  await expect(dialog.getByText("not your current password")).toBeVisible();
  await change(password, "another long password");
  await expect(page.getByText(/^Password changed/)).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("This device")).toHaveCount(1);
  await expect(page.getByText(/^Signed in|· Signed in/)).toHaveCount(1);

  const theirs = await other.newPage();
  await theirs.goto("/workflows");
  await expect(theirs).toHaveURL("/login");
  await other.close();
});

test("another device can be signed out", async ({ signedIn, browser }) => {
  const page = await signedIn("second");
  const devices = await Promise.all(
    ["Firefox/133.0", "Edg/131.0"].map(async (userAgent) => {
      const context = await browser.newContext({
        baseURL: address,
        userAgent: `Mozilla/5.0 (Windows NT 10.0) ${userAgent}`,
      });
      await signIn(context, "second");
      return context;
    }),
  );
  await page.goto("/profile");
  await expect(page.getByText("Firefox on Windows")).toBeVisible();
  await expect(page.getByText("Edge on Windows")).toBeVisible();
  await page
    .getByRole("button", { name: "Sign out", exact: true })
    .first()
    .click();
  await expect(page.getByText("Device signed out")).toBeVisible();
  await expect(page.getByText(/on Windows/)).toHaveCount(1);
  await page.getByRole("button", { name: "Sign out everywhere else" }).click();
  await expect(page.getByText("Signed out everywhere else")).toBeVisible();
  await expect(page.getByText(/on Windows/)).toHaveCount(0);
  await expect(page.getByText("This device")).toBeVisible();
  for (const context of devices) {
    const answer = await context.request.get("/profile", { maxRedirects: 0 });
    expect(answer.status()).toBe(307);
    await context.close();
  }
});

test("a new address counts once both links were opened", async ({
  signedIn,
  database,
}) => {
  const newEmail = "moved-on@example.com";
  await database.user.deleteMany({ where: { email: newEmail } });
  await database.email.deleteMany({ where: { toAddress: newEmail } });
  const page = await signedIn("moved");
  // Without the side bar, which shows the address as well.
  const content = page.getByRole("main").last();
  await page.goto("/profile");
  await page.getByRole("button", { name: "Change email address" }).click();
  await page.getByLabel("New email address").fill(emailOf("moved"));
  await page.keyboard.press("Enter");
  await expect(page.getByText("already your email address")).toBeVisible();
  await page.getByLabel("New email address").fill(newEmail);
  await page.keyboard.press("Enter");
  await expect(page.getByText("Confirmation link sent to")).toBeVisible();

  await page.goto(await linkTo(database, emailOf("moved")));
  await expect(page.getByText("Now open the link")).toBeVisible();
  await expect(content).toContainText(emailOf("moved"));
  await page.goto(await linkTo(database, newEmail));
  await expect(page.getByText("Your email address is changed")).toBeVisible();
  await expect(content).toContainText(newEmail);
  await expect(content).not.toContainText(emailOf("moved"));

  await page.goto("/profile?newEmail=x&error=TOKEN_EXPIRED");
  await expect(page.getByText("does not work any more")).toBeVisible();
});
