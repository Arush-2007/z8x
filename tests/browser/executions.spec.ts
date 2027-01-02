import { orders, post, publishReal } from "../real-workflow";
import { addRun } from "./runs";
import { expect, test, workspaceOf } from "./setup";

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);

test("the list has numbers, filters and pages, and the address keeps them", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("numbers");
  const workspaceId = await workspaceOf(database, "numbers");
  const publish = (name: string, isPrivate = false) =>
    publishReal(database, workspaceId, [post("bank")], ["order > bank"], {
      name,
      isPrivate,
    });
  const [bills, tried] = [await publish("Bills"), await publish("Tried", true)];
  for (let at = 0; at < 9; at += 1) {
    const startedAt = minutesAgo(at + 5);
    await addRun(database, bills, orders(1), {
      status: at < 3 ? "failed" : "succeeded",
      createdAt: startedAt,
      startedAt,
      finishedAt: new Date(startedAt.getTime() + 1_500),
    });
  }
  await addRun(database, tried, orders(1), {
    status: "succeeded",
    startedAt: minutesAgo(1),
    finishedAt: minutesAgo(1),
  });
  await database.workflow.update({
    where: { id: bills.workflowId },
    data: { pausedAt: new Date(), pauseReason: "failures" },
  });
  await addRun(database, bills, orders(1), { createdAt: minutesAgo(2) });

  const loadedAhead: string[] = [];
  page.on("request", (request) => {
    if (/[?&](status|page)=/.test(request.url())) {
      loadedAhead.push(request.url());
    }
  });
  await page.goto("/executions");
  await expect(page.getByText("70%")).toBeVisible();
  // The page reads itself again after three seconds.
  await page.waitForResponse(/\/executions\?_rsc=/);
  await page.waitForLoadState("networkidle");
  expect(loadedAhead).toEqual([]);
  await expect(page.getByText("7 ok · 3 failed")).toBeVisible();
  const list = page.getByRole("list", { name: "Executions" });
  const runs = list.getByRole("listitem");
  await expect(runs).toHaveCount(5);
  await expect(runs.nth(0).getByText("Test", { exact: true })).toBeVisible();
  await expect(runs.nth(1)).toContainText("Queued");
  await expect(runs.nth(1)).toContainText("paused itself after ten failures");
  await expect(runs.nth(2)).toContainText("Took 1.5s");
  await expect(page.getByText("Page 1 of 3")).toBeVisible();

  const filter = page.getByRole("navigation", { name: "Status" });
  await filter.getByRole("link", { name: "Success" }).click();
  await expect(page).toHaveURL("/executions?status=succeeded");
  await expect(page.getByText("Page 1 of 2")).toBeVisible();
  await page.getByRole("link", { name: "Next" }).click();
  await expect(page).toHaveURL("/executions?status=succeeded&page=2");
  await expect(runs).toHaveCount(2);
  await page.getByRole("combobox", { name: "Workflow" }).click();
  await page.getByRole("option", { name: "Tried" }).click();
  await expect(page.getByText("Page 1 of 1")).toBeVisible();
  await expect(runs).toHaveCount(1);
  await page.reload();
  await expect(runs).toHaveCount(1);
  await expect(page.getByRole("combobox", { name: "Workflow" })).toHaveText(
    "Tried",
  );
  await filter.getByRole("link", { name: "Failed" }).click();
  await expect(page.getByText("No executions match")).toBeVisible();
  // An address that somebody typed.
  await page.goto("/executions?status=nonsense&workflow=nonsense&page=x");
  await expect(page.getByText("No executions match")).toBeVisible();
});

test("a person cannot reach the runs of another workspace", async ({
  signedIn,
  database,
}) => {
  const [tina, nina] = [await signedIn("tina"), await signedIn("nina")];
  const runOf = async (person: "tina" | "nina") => {
    const workflow = await publishReal(
      database,
      await workspaceOf(database, person),
      [post("bank")],
      ["order > bank"],
      { name: `Plan of ${person}` },
    );
    const startedAt = minutesAgo(1);
    const id = await addRun(database, workflow, orders(1), {
      status: "paused",
      startedAt,
    });
    return { id, workflowId: workflow.workflowId };
  };
  const [secret, own] = [await runOf("tina"), await runOf("nina")];

  await nina.goto(`/executions/${secret.id}`);
  await expect(nina.getByText("Page not found")).toBeVisible();
  for (const path of ["live", "steps/bank", "steps/order"]) {
    const { request } = nina;
    const answer = await request.get(`/executions/${secret.id}/${path}`);
    expect(answer.status(), path).toBe(404);
  }
  const latest = await nina.request.get(`/workflows/${secret.workflowId}/live`);
  expect(latest.status()).toBe(404);
  await nina.goto("/executions");
  await expect(nina.getByText("Plan of nina")).toBeVisible();
  await expect(nina.getByText("Plan of tina")).toHaveCount(0);

  // The same requests as from the page, but with the id of the other's run.
  await nina.goto(`/executions/${own.id}`);
  let changed = 0;
  await nina.route(`**/executions/${own.id}`, async (route) => {
    const body = route.request().postData();
    if (!body?.includes(own.id)) return route.continue();
    changed += 1;
    await route.continue({ postData: body.replaceAll(own.id, secret.id) });
  });
  for (const [at, name] of ["Re-run", "Stop"].entries()) {
    await nina.getByRole("button", { name, exact: true }).click();
    await expect(nina.getByText("This run was not found.")).toHaveCount(at + 1);
  }
  expect(changed).toBe(2);
  expect(
    await database.run.findMany({
      where: { workflowId: secret.workflowId },
      select: { status: true },
    }),
  ).toEqual([{ status: "paused" }]);

  await tina.goto(`/executions/${secret.id}`);
  await expect(
    tina.getByRole("heading", { name: /^Plan of tina_/ }),
  ).toBeVisible();
});

test("the bell shows what is new since it was last opened", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("bell");
  const workflow = await publishReal(
    database,
    await workspaceOf(database, "bell"),
    [post("bank")],
    ["order > bank"],
  );
  await page.goto("/workflows");
  const bell = page.getByRole("button", { name: "Notifications" });
  const dot = bell.locator("span");
  await bell.click();
  await expect(page.getByText("Nothing needs your attention")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(bell).toBeFocused();

  const id = await addRun(database, workflow, orders(1), { status: "failed" });
  await page.reload();
  await expect(dot).toBeVisible();
  await bell.click();
  const news = page.getByRole("dialog").getByRole("link");
  await expect(news).toHaveCount(1);
  await expect(dot).toHaveCount(0);
  await news.click();
  await expect(page).toHaveURL(`/executions/${id}`);
  await page.reload();
  await expect(page.getByText("Failed", { exact: true }).first()).toBeVisible();
  await expect(bell).toBeVisible();
  await expect(dot).toHaveCount(0);
});

test("the bell takes no key from the field a person goes on in", async ({
  signedIn,
}) => {
  const page = await signedIn("typist");
  await page.goto("/workflows");
  await page.getByRole("button", { name: "Notifications" }).click();
  const list = page.getByRole("dialog");
  await expect(list).toBeVisible();
  // Long enough to type while the list still fades away.
  await page.addStyleTag({
    content: "[role=dialog] { animation-duration: 1s !important }",
  });
  const search = page.getByPlaceholder("Search workflows");
  await search.click({ position: { x: 8, y: 8 } });
  await page.keyboard.type("Off");
  await expect(list).toHaveCount(0);
  await page.keyboard.type("ers");
  await expect(search).toHaveValue("Offers");
});

test("a phone shows every button, and a stopped run what may have arrived", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("phone");
  await page.setViewportSize({ width: 390, height: 844 });
  const workspaceId = await workspaceOf(database, "phone");
  const workflow = await publishReal(
    database,
    workspaceId,
    [post("bank")],
    ["order > bank"],
    { name: "Reminders for everybody who has not paid yet" },
  );
  const id = await addRun(database, workflow, orders(2), {
    status: "paused",
    startedAt: minutesAgo(1),
  });
  await database.runStep.create({
    data: {
      workspaceId,
      runId: id,
      nodeId: "bank",
      itemIndex: 1,
      status: "waiting",
      error: { kind: "unknown", message: "No answer came" },
    },
  });
  await page.goto(`/executions/${id}`);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  for (const name of ["Stop", "Re-run"]) {
    await expect(button(name)).toBeInViewport({ ratio: 1 });
  }
  await expect(button("It arrived")).toBeVisible();

  await button("Stop").click();
  const step = page.getByRole("listitem", { name: "Step_bank" });
  await expect(step.getByText("One item may have arrived")).toBeVisible();
  await step.getByRole("button", { name: "Show input / output" }).click();
  await expect(step.getByText("Items that may have arrived (1)")).toBeVisible();
  await expect(step.getByText("Item 2")).toBeVisible();
  await expect(button("It arrived")).toHaveCount(0);
});

test("the link in an email shows the step that failed", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("linked");
  const workspaceId = await workspaceOf(database, "linked");
  const ids = Array.from({ length: 12 }, (_, at) => `s${at + 1}`);
  const bills = await publishReal(
    database,
    workspaceId,
    ids.map((id) => post(id)),
    ids.map((id, at) => `${ids[at - 1] ?? "order"} > ${id}`),
  );
  const runId = await addRun(database, bills, orders(1), {
    status: "failed",
    startedAt: minutesAgo(1),
    finishedAt: minutesAgo(1),
  });
  await database.runStep.createMany({
    data: ids.map((nodeId) => ({
      workspaceId,
      runId,
      nodeId,
      itemIndex: -1,
      status: nodeId === "s12" ? "failed" : "succeeded",
      error:
        nodeId === "s12"
          ? { kind: "permanent", message: "No answer from the bank" }
          : undefined,
    })),
  });
  const step = page.locator("#step-s12");
  await page.goto(`/executions/${runId}`);
  await expect(step).toContainText("No answer from the bank");
  await expect(step).not.toBeInViewport();
  await page.goto("/workflows");
  await page.goto(`/executions/${runId}#step-s12`);
  await expect(step).toBeInViewport();
  const isMarked = () => step.evaluate((shown) => shown.matches(":target"));
  await expect.poll(isMarked).toBe(true);
  await page.getByRole("link", { name: "Workflows", exact: true }).click();
  await expect(page).toHaveURL("/workflows");
  await page.goBack();
  await expect(step).toBeVisible();

  await page.goto(`/executions/${runId}#50%`);
  await expect(step).toBeVisible();
  await page.goto(`/workflows/${bills.workflowId}/dashboard#runs`);
  await expect(page.locator("#runs")).toBeInViewport();
});
