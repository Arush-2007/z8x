import type { Page } from "@playwright/test";
import { changeRun } from "./runs";
import { address } from "./settings";
import { expect, test } from "./setup";
import { addStopped, applying } from "./stopped";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const question = (page: Page) => page.getByRole("alertdialog");
async function pick(page: Page, name: string) {
  await button(page, "More actions").click();
  await page.getByRole("menuitem", { name }).click();
}

test("a corrected workflow lets its held runs go on from where they are", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("mira");
  const stopped = await addStopped(database, "mira", "Applications");
  const runId = await stopped.addHalfway();
  await stopped.addHalfway();

  await page.goto(`/executions/${runId}`);
  await expect(
    page.getByText("This run goes on when someone resumes it."),
  ).toBeVisible();

  // Forgetting to publish would send the mistake after all.
  await stopped.correct(applying({ followUp: "FRIENDLY_FOLLOW_UP" }));
  await page.goto(stopped.path);
  await pick(page, "Resume");
  await expect(question(page)).toContainText("Publish your changes first?");
  await button(page, "Publish and resume").click();

  await expect(question(page)).toContainText("2 runs were held");
  await expect(
    question(page).getByRole("radio", {
      name: "Continue with the version that is live now",
    }),
  ).toBeChecked();
  await expect(question(page)).toContainText(
    "2 runs: Still to do: “FRIENDLY_FOLLOW_UP”.",
  );

  // One of them has moved on since the dialog opened.
  await database.run.update({
    where: { id: runId },
    data: { status: "stopped", finishedAt: new Date() },
  });
  await question(page).getByRole("button", { name: "Resume" }).click();
  await expect(question(page)).toContainText("Something has changed");
  await expect(question(page)).toContainText("1 run was held");
  await question(page).getByRole("button", { name: "Resume" }).click();
  await expect(
    page.getByText("Workflow resumed. 1 run goes on."),
  ).toBeVisible();
  await expect(page.getByText(/failures in a row/)).toBeHidden();

  const { id } = await database.run.findFirstOrThrow({
    where: { workflowId: stopped.workflowId, status: { not: "stopped" } },
  });
  await page.goto(`/executions/${id}`);
  await expect(
    page.getByText("Started with version 1, went on with version 2"),
  ).toBeVisible();
});

test("resuming waits for a run that is busy with the old version", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("wanda");
  const stopped = await addStopped(database, "wanda");
  const runId = await stopped.addHalfway();
  const beBusy = () =>
    changeRun(database, runId, {
      status: "running",
      claimedBy: "somebody",
      claimExpiresAt: new Date(Date.now() + 60_000),
    });
  await beBusy();
  await stopped.correct(applying({ followUp: "FRIENDLY_FOLLOW_UP" }));
  await page.goto(stopped.path);
  await pick(page, "Resume");
  await button(page, "Publish and resume").click();
  await expect(question(page)).toContainText(
    "1 run is being worked on right now, with an older version",
  );
  await expect(
    question(page).getByRole("radio", { name: /^Wait until they are done/ }),
  ).toBeChecked();
  await expect(button(page, "Waiting…")).toBeDisabled();
  const isPaused = async () =>
    (
      await database.workflow.findUniqueOrThrow({
        where: { id: stopped.workflowId },
      })
    ).pausedAt !== null;
  expect(await isPaused()).toBe(true);

  // It has sent what it was sending, and waits. The dialog sees it by itself.
  await changeRun(database, runId, {
    status: "waiting",
    wakeAt: new Date(Date.now() + 3_600_000),
    claimedBy: null,
    claimExpiresAt: null,
  });
  await expect(question(page)).toContainText("1 run was held");
  await question(page).getByRole("button", { name: "Resume" }).click();
  await expect(page.getByText("1 run goes on.")).toBeVisible();
  expect(
    await database.run.findUniqueOrThrow({ where: { id: runId } }),
  ).toMatchObject({ status: "waiting", firstVersion: 1 });
});

test("runs that cannot move are listed with the reason, and are cancelled unless somebody lets them finish", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("tariq");
  const stopped = await addStopped(database, "tariq");
  const runId = await stopped.addHalfway();
  // Deleted and made again, so a moved run would send the application twice.
  await stopped.correct(applying({ apply: "again" }));
  await page.goto(stopped.path);
  await pick(page, "Resume");
  await button(page, "Publish and resume").click();
  await expect(question(page)).toContainText(
    "1 run cannot go on with the live version",
  );
  await expect(question(page)).toContainText(
    "Already past “SEND_APPLICATION”, which no longer exists.",
  );
  const choice = (name: string) =>
    question(page).getByRole("radio", { name: new RegExp(`^${name}`) });
  await expect(choice("Cancel")).toBeChecked();
  await choice("Finish with the old version").click();
  await expect(choice("Finish with the old version")).toBeChecked();
  await question(page).getByRole("button", { name: "Resume" }).click();
  await expect(page.getByText("Workflow resumed.")).toBeVisible();
  expect(
    await database.run.findUniqueOrThrow({ where: { id: runId } }),
  ).toMatchObject({ status: "waiting", firstVersion: null });

  // Pausing can cancel what waits, at once or later.
  await pick(page, "Pause");
  await expect(choice("Hold runs that are waiting")).toBeChecked();
  await question(page).getByRole("button", { name: "Pause" }).click();
  await expect(page.getByText("This workflow is paused")).toBeVisible();
  await pick(page, "Cancel waiting runs");
  await button(page, "Cancel runs").click();
  await expect(page.getByText("1 run cancelled.")).toBeVisible();
  expect(
    await database.run.findUniqueOrThrow({ where: { id: runId } }),
  ).toMatchObject({ status: "stopped" });

  // Nothing is held any more, so it asks nothing.
  await pick(page, "Resume");
  await expect(page.getByText("This workflow is paused")).toBeHidden();
  await stopped.addHalfway();
  await pick(page, "Pause");
  await choice("Cancel them").click();
  await question(page).getByRole("button", { name: "Pause" }).click();
  await expect(
    page.getByText("Workflow paused. 1 run cancelled."),
  ).toBeVisible();
});

test("events that arrived while a workflow was stopped wait for a person", async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("vera");
  const stopped = await addStopped(database, "vera", "Applications");
  const first = await stopped.addEvent("Asha");
  for (const name of ["Bela", "Chand", "Dev"]) await stopped.addEvent(name);
  const statusOf = async (id: string) =>
    (await database.run.findUniqueOrThrow({ where: { id } })).status;
  const kept = () =>
    database.run.count({
      where: { workflowId: stopped.workflowId, status: "kept" },
    });

  await page.goto("/workflows");
  await button(page, "Notifications").click();
  await page.getByRole("link", { name: /Applications: 4 events kept/ }).click();
  await expect(page).toHaveURL(/status=kept/);
  const list = page.getByRole("list", { name: "Executions" });
  await expect(list.getByRole("listitem")).toHaveCount(4);
  const banner = page.getByRole("list", { name: "Kept events" });
  await expect(banner).toContainText("4 events arrived while this workflow");
  await expect(banner.getByRole("button", { name: "Run" })).toHaveCount(0);

  // What is in one of them shows at once.
  await page.goto(`/executions/${first}`);
  await expect(
    page.getByText("ten failures in a row, so it was"),
  ).toBeVisible();
  await expect(page.getByText("Asha")).toBeVisible();
  for (const name of ["Run it", "Stop", "Re-run"]) {
    await expect(button(page, name)).toHaveCount(0);
  }

  await page.goto(stopped.path);
  await expect(page.getByText("failures in a row")).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Look at 4 kept events" }),
  ).toBeVisible();
  await pick(page, "Resume");
  await expect(
    page.getByText("4 events arrived while this workflow was stopped"),
  ).toBeVisible();
  expect(await kept()).toBe(4);

  await page.goto(`/executions/${first}`);
  await button(page, "Run it").click();
  await expect(page.getByText("1 event started.")).toBeVisible();
  await expect.poll(() => statusOf(first)).not.toBe("kept");
  await expect(button(page, "Run it")).toHaveCount(0);

  await page.goto(`/executions?workflow=${stopped.workflowId}`);
  await button(page, "Discard them").click();
  await expect(question(page)).toContainText("Discard 3 events?");
  await question(page).getByRole("button", { name: "Cancel" }).click();
  await page.goto(stopped.path);
  await button(page, "Run them").click();
  await expect(page.getByText("3 events started.")).toBeVisible();
  await expect(page.getByText("events arrived while")).toBeHidden();
  expect(await kept()).toBe(0);
});

test("nobody reaches the runs or events of another workspace", async ({
  signedIn,
  database,
}) => {
  await signedIn("arjun");
  const theirs = await addStopped(database, "arjun");
  const run = await theirs.addHalfway();
  const event = await theirs.addEvent("Asha");

  const page = await signedIn("bruno");
  const own = await addStopped(database, "bruno");
  await own.addHalfway();
  const ownEvent = await own.addEvent("Bela");
  await page.goto(`/executions/${event}`);
  await expect(page.getByText("Run it")).toHaveCount(0);

  // The same buttons, but with the ids of the others.
  await page.route(`${address}/**`, async (route) => {
    const sent = route.request().postData();
    if (route.request().method() !== "POST" || !sent) return route.fallback();
    await route.continue({
      postData: sent
        .replaceAll(own.workflowId, theirs.workflowId)
        .replaceAll(ownEvent, event),
    });
  });
  await page.goto(own.path);
  await pick(page, "Cancel waiting runs");
  await button(page, "Cancel runs").click();
  await expect(page.getByText("No run was waiting.")).toBeVisible();
  await pick(page, "Resume");
  await expect(
    page.getByText("This workflow was not found").first(),
  ).toBeVisible();
  await database.workflow.update({
    where: { id: own.workflowId },
    data: { pausedAt: null, pauseReason: null },
  });
  await page.goto(own.path);
  await button(page, "Run it").click();
  await expect(
    page.getByText("This workflow was not found").first(),
  ).toBeVisible();
  await page.goto(`/executions/${ownEvent}`);
  await button(page, "Discard it").click();
  await button(page, "Discard").click();
  await expect(page.getByText("Somebody has already run")).toBeVisible();

  const statusOf = async (id: string) =>
    (await database.run.findUniqueOrThrow({ where: { id } })).status;
  expect(await statusOf(run)).toBe("waiting");
  expect(await statusOf(event)).toBe("kept");
  expect(
    await database.workflow.findUniqueOrThrow({
      where: { id: theirs.workflowId },
    }),
  ).toMatchObject({ pauseReason: "failures" });
});
