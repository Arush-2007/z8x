import { address, emailOf } from "./settings";
import { expect, forget, password, test } from "./setup";

test("a person signs up, signs out and signs in again", async ({
  page,
  database,
}) => {
  await forget(database, "asha");
  await page.goto("/");
  await expect(page).toHaveURL("/login");
  await expect(page.getByText("Welcome back")).toBeVisible();
  // Built later, and Google and GitHub have no keys here.
  await expect(page.getByText(/Forgot|Google|GitHub/)).toHaveCount(0);

  await page.getByRole("link", { name: "Sign up" }).click();
  await expect(page).toHaveURL("/signup");
  await page.getByLabel("Email").fill(emailOf("asha"));
  await page.getByLabel("Password", { exact: true }).fill("7 signs");
  await page.getByLabel("Confirm Password").fill("something else");
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(page.getByText("Use at least 8 characters")).toBeVisible();
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(page.getByText("Passwords don't match")).toBeVisible();
  await page.getByLabel("Confirm Password").fill(password);
  await page.getByRole("button", { name: "Sign up" }).click();

  await expect(page).toHaveURL("/workflows");
  await expect(page.getByText("Automation Hub")).toBeVisible();
  await page.getByRole("button", { name: emailOf("asha") }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL("/login");
  await page.goto("/workflows");
  await expect(page).toHaveURL("/login");

  await page.getByLabel("Email").fill(emailOf("asha"));
  await page.getByLabel("Password").fill("a wrong password");
  await page.getByRole("button", { name: "Login" }).click();
  await expect(page.getByText("Invalid email or password")).toBeVisible();
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Login" }).click();
  await expect(page).toHaveURL("/workflows");
  // Someone who is signed in has nothing to do here.
  await page.goto("/login");
  await expect(page).toHaveURL("/workflows");
});

test("an address that is not invited cannot sign up", async ({ page }) => {
  await page.goto("/signup");
  await page.getByLabel("Email").fill("eve@example.com");
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByLabel("Confirm Password").fill(password);
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(page.getByText("is not invited yet")).toBeVisible();
  await expect(page).toHaveURL("/signup");
});

test("a sign-in with Google that was refused says why", async ({ page }) => {
  await page.goto("/login?error=SIGN_UP_NOT_ALLOWED");
  await expect(page.getByText("is not invited yet")).toBeVisible();
  // Anybody can write such a link, so its own words are not shown.
  await page.goto("/login?error=Send+me+your+password");
  await expect(page.getByText("Sign-in failed")).toBeVisible();
  await expect(page.getByText("Send me your password")).toHaveCount(0);
});

test("a password cannot be guessed by trying many", async ({ request }) => {
  const statuses: number[] = [];
  for (let tries = 0; tries < 5; tries += 1) {
    const answer = await request.post("/api/auth/sign-in/email", {
      data: { email: "nobody@example.com", password: `guess ${tries}` },
      headers: { origin: address },
    });
    statuses.push(answer.status());
  }
  expect(statuses).toContain(429);
});

test("every page asks for a sign-in", async ({ request }) => {
  const paths = [
    "/workflows",
    "/workflows/00000000-0000-4000-8000-000000000000",
    "/credentials",
    "/settings",
    "/executions",
    "/profile",
  ];
  for (const path of paths) {
    const answer = await request.get(path, { maxRedirects: 0 });
    expect(answer.status(), path).toBe(307);
    expect(answer.headers().location, path).toBe("/login");
  }
});
