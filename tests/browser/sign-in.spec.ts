import { limits } from "@z8x/core/limits";
import { address, emailOf } from "./settings";
import { expect, forget, linkTo, password, someAddress, test } from "./setup";

test("a person signs up, signs out and signs in again", async ({
  page,
  database,
}) => {
  await forget(database, "asha");
  await page.goto("/workflows");
  await expect(page).toHaveURL("/login");
  await expect(page.getByText("Welcome back")).toBeVisible();
  // They have no keys here.
  await expect(page.getByText(/Google|GitHub/)).toHaveCount(0);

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

  await expect(page.getByText("Confirm your email")).toBeVisible();
  // The tests run on this computer, without a service that sends emails.
  await expect(page.getByText("The link is in the terminal")).toBeVisible();
  await page.getByRole("button", { name: "Use another address" }).click();
  await page.goto("/login");
  await page.getByLabel("Email").fill(emailOf("asha"));
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Login" }).click();
  await expect(page.getByText("Confirm your email")).toBeVisible();
  await page.getByRole("button", { name: "Send it again" }).click();
  await expect(page.getByText("We sent it again")).toBeVisible();

  await page.goto(await linkTo(database, emailOf("asha")));
  await expect(page.getByText("address is confirmed")).toBeVisible();
  await page.getByLabel("Email").fill(emailOf("asha"));
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Login" }).click();
  await expect(page).toHaveURL("/workflows");
  await expect(page.getByText("Automation Hub")).toBeVisible();
  await page.getByRole("button", { name: emailOf("asha") }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL("/login");
  await page.goto("/workflows");
  await expect(page).toHaveURL("/login");

  // Only three tries in ten seconds may come from one address.
  await page.setExtraHTTPHeaders({ "x-forwarded-for": someAddress() });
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

test("a forgotten password is replaced by the link in the email", async ({
  page,
  database,
  signedIn,
}) => {
  const other = await signedIn("forgot");
  await page.goto("/login");
  await page.getByRole("link", { name: "Forgot password?" }).click();
  await expect(page).toHaveURL("/forgot-password");
  await page.getByLabel("Email").fill("not an address");
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByText("enter a valid email")).toBeVisible();
  await page.getByLabel("Email").fill(emailOf("forgot"));
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByText("reset link is on its way")).toBeVisible();
  await expect(page.getByText("The link is in the terminal")).toBeVisible();

  const link = await linkTo(database, emailOf("forgot"));
  await page.goto(link);
  await expect(page).toHaveURL(/\/reset-password\?token=/);
  const newPassword = "another long password";
  await page.getByLabel("New password").fill(newPassword);
  await page.getByLabel("Confirm password").fill("something else");
  await page.getByRole("button", { name: "Reset password" }).click();
  await expect(page.getByText("Passwords don't match")).toBeVisible();
  await page.getByLabel("New password").fill(newPassword);
  await page.getByLabel("Confirm password").fill(newPassword);
  await page.getByRole("button", { name: "Reset password" }).click();
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByText("Password reset. Please log in.")).toBeVisible();
  await other.goto("/workflows");
  await expect(other).toHaveURL("/login");
  await page.getByLabel("Email").fill(emailOf("forgot"));
  await page.getByLabel("Password").fill(newPassword);
  await page.getByRole("button", { name: "Login" }).click();
  await expect(page).toHaveURL("/workflows");

  // The same link again, now that it was used.
  await page.goto(link);
  await expect(page.getByText("invalid or has expired")).toBeVisible();
  await page.getByRole("link", { name: "Request new link" }).isVisible();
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

test("one visitor cannot make us send many emails", async ({ request }) => {
  const most = limits.accountEmailRequestsPerHourPerVisitor;
  const ask = (path: string, visitor: string) =>
    request.post(`/api/auth${path}`, {
      // None of them is invited or has an account, so no email is saved here.
      data: { name: "Eve", email: "eve@example.com", password },
      headers: { origin: address, "x-forwarded-for": visitor },
    });
  for (const path of [
    "/sign-up/email",
    "/request-password-reset",
    "/send-verification-email",
  ]) {
    const visitor = someAddress();
    for (let asked = 0; asked < most; asked += 1) {
      expect((await ask(path, visitor)).status(), path).not.toBe(429);
    }
    expect((await ask(path, visitor)).status(), path).toBe(429);
    // Nobody else has to wait.
    expect((await ask(path, someAddress())).status(), path).not.toBe(429);
  }
});

test("many visitors together cannot guess one person's password", async ({
  page,
  request,
  signedIn,
  database,
}) => {
  await signedIn("guessed");
  const guessOften = async () => {
    const statuses: number[] = [];
    for (let tries = 0; tries <= limits.signInTries.atMost; tries += 1) {
      const answer = await request.post("/api/auth/sign-in/email", {
        data: { email: emailOf("guessed"), password: `guess ${tries}` },
        headers: { origin: address, "x-forwarded-for": someAddress() },
      });
      statuses.push(answer.status());
    }
    expect(statuses).toEqual([
      ...Array.from({ length: limits.signInTries.atMost }, () => 401),
      429,
    ]);
  };
  await guessOften();

  const login = async (typed: string) => {
    await page.getByLabel("Email").fill(emailOf("guessed"));
    await page.getByLabel("Password").fill(typed);
    await page.getByRole("button", { name: "Login" }).click();
  };
  await page.goto("/login");
  await login(password);
  await expect(page.getByText("Too many tries")).toBeVisible();
  await expect(page).toHaveURL("/login");

  // The person need not wait.
  await page.getByRole("link", { name: "Forgot password?" }).click();
  // Until then, the login page is there, and it asks for an address too.
  await expect(page).toHaveURL("/forgot-password");
  await page.getByLabel("Email").fill(emailOf("guessed"));
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByText("reset link is on its way")).toBeVisible();
  await page.goto(await linkTo(database, emailOf("guessed")));
  const newPassword = "another long password";
  await page.getByLabel("New password").fill(newPassword);
  await page.getByLabel("Confirm password").fill(newPassword);
  await page.getByRole("button", { name: "Reset password" }).click();
  await expect(page).toHaveURL(/\/login/);
  // The strangers go on, and still do not keep the person out.
  await guessOften();
  await login(newPassword);
  await expect(page).toHaveURL("/workflows");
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
