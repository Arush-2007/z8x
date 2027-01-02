import { brand } from "../../apps/web/brand";
import { expect, test } from "./setup";

for (const theme of ["light", "dark"] as const) {
  test(`the layout works in the ${theme} theme`, async ({ signedIn }) => {
    const page = await signedIn(theme);
    const problems: string[] = [];
    page.on("pageerror", (error) => problems.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") problems.push(message.text());
    });

    await page.goto("/workflows");
    await page.getByRole("button", { name: "Toggle theme" }).click();
    await page
      .getByRole("menuitem", { name: theme === "dark" ? "Dark" : "Light" })
      .click();
    const html = page.locator("html");
    await expect(html).toHaveClass(new RegExp(`(^| )${theme}( |$)`));
    await expect(page.locator("body")).toHaveCSS("font-family", /Inter/);
    await page.reload();
    await expect(html).toHaveClass(new RegExp(`(^| )${theme}( |$)`));

    for (const title of ["Credentials", "Settings", "Executions"]) {
      await page.getByRole("link", { name: title }).click();
      await expect(page).toHaveURL(`/${title.toLowerCase()}`);
      await expect(page.getByRole("heading", { name: title })).toBeVisible();
    }
    const space = page.getByText("Automation Hub");
    await expect(space).toBeVisible();
    await page.getByRole("button", { name: "Toggle Sidebar" }).first().click();
    await expect(space).toBeHidden();
    await page.getByRole("link", { name: "Workflows" }).click();
    await expect(page).toHaveURL("/workflows");
    expect(problems).toEqual([]);
  });
}

test("a click shows at once, also when the server takes its time", async ({
  signedIn,
}) => {
  const page = await signedIn("waits");
  await page.goto("/workflows", { waitUntil: "networkidle" });
  let answer = () => {};
  let answered = Promise.resolve();
  const holdAnswers = () => {
    answered = new Promise((resolve) => {
      answer = resolve;
    });
  };
  await page.route(/_rsc=/, async (route) => {
    // What is loaded ahead is there before anybody clicks.
    if (!route.request().headers()["next-router-prefetch"]) await answered;
    await route.continue();
  });
  const loading = page.getByRole("status", { name: "Loading" });
  for (const title of ["Credentials", "Settings", "Executions"]) {
    const heading = page.getByRole("heading", { name: title, level: 1 });
    holdAnswers();
    await page.getByRole("link", { name: title }).click();
    await expect(loading).toBeVisible();
    await expect(heading).toHaveCount(0);
    answer();
    await expect(heading).toBeVisible();
    await expect(loading).toHaveCount(0);
  }

  // A filter keeps the list, so only the filter itself shows the click.
  const failed = page.getByRole("link", { name: "Failed", exact: true });
  const colour = failed.locator("span");
  await expect(colour).toHaveCount(0);
  holdAnswers();
  await failed.click();
  await expect(colour).toBeVisible();
  await expect(loading).toHaveCount(0);
  answer();
  await expect(page).toHaveURL("/executions?status=failed");
  await expect(colour).toHaveCount(0);
});

test("a page that does not exist says so", async ({ page }) => {
  const answer = await page.goto("/nothing-here");
  expect(answer?.status()).toBe(404);
  await expect(page.getByText("Page not found")).toBeVisible();
});

test("the files of the logo and the tab icons are there", async ({
  page,
  request,
}) => {
  await page.goto("/login");
  const icons = await page
    .locator('link[rel="icon"], link[rel="apple-touch-icon"]')
    .evaluateAll((links) => links.map((link) => link.getAttribute("href")));
  expect(icons).toHaveLength(3);
  for (const path of [brand.logo.src, brand.mark.src, ...icons]) {
    const answer = await request.get(path ?? "");
    expect(answer.headers()["content-type"], `${path}`).toContain("image/");
  }
  const logo = await request.get(brand.logo.src);
  expect(logo.headers()["cache-control"]).toBe("public, max-age=86400");
});

test("the logo shows once, also on a phone", async ({ signedIn }) => {
  const page = await signedIn("logo");
  await page.goto("/workflows");
  const logo = page.getByRole("link", { name: brand.name, exact: true });
  for (const width of [390, 767, 768, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(logo).toHaveCount(1);
    await expect(logo).toBeVisible();
  }
});
