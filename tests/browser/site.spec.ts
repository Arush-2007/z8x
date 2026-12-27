import { emailOf } from "./settings";
import { expect, test } from "./setup";

test("the home page tells strangers what this is, and leads to the policy", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "The work between your forms" }),
  ).toBeVisible();
  // Google wants to read there what each permission is for.
  await expect(page.getByText("Only the spreadsheets that you")).toBeVisible();
  await page.getByRole("link", { name: "Privacy policy", exact: true }).click();
  await expect(page).toHaveURL("/privacy");
  await expect(page.getByText("Limited Use requirements")).toBeVisible();
  await page.getByRole("link", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/login");
  await page.getByRole("link", { name: "Privacy policy" }).click();
  await expect(page).toHaveURL("/privacy");
});

test("whoever is signed in goes on to the workflows, and can read the policy", async ({
  signedIn,
}) => {
  const page = await signedIn("reader");
  await page.goto("/privacy");
  await expect(
    page.getByRole("heading", { name: "Privacy policy" }),
  ).toBeVisible();
  await page.goto("/");
  await expect(page).toHaveURL("/workflows");
  await expect(
    page.getByRole("button", { name: emailOf("reader") }),
  ).toBeVisible();
});

for (const path of ["/", "/privacy"]) {
  test(`${path} fits on a phone`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto(path);
    const width = await page.evaluate("document.documentElement.scrollWidth");
    expect(width).toBe(360);
  });
}
