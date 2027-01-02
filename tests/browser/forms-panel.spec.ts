import type { Locator, Page } from "@playwright/test";
import { FILES, playGoogle, TEST_DRIVE } from "./google-page";
import {
  aStep,
  expectText,
  openPage,
  openPanel,
  pickerOf,
  save,
  savedStep,
  textbox,
} from "./panels";
import { expect, test } from "./setup";

const message = aStep("tell", "combine-items");
const NAME = "GOOGLE_FORM_1";

const formButton = (panel: Locator) =>
  panel.getByRole("button", { name: /^Form: / });
const pick = (page: Page, name: string) =>
  page
    .frameLocator('iframe[title="Google Picker"]')
    .getByRole("button", { name })
    .click();

test("a person chooses a form, and its questions are there before any answer", async ({
  signedIn,
}) => {
  const page = await signedIn("form-chosen");
  const google = await playGoogle(page);
  await openPage(page, {
    steps: [aStep("form", "google-form", {}, 2), message],
  });
  let panel = await openPanel(page, NAME);
  await expect(panel.getByText("Apps Script")).toHaveCount(0);
  await panel.getByRole("button", { name: "Save" }).click();
  await expect(panel.getByText("Choose a form")).toBeVisible();

  await formButton(panel).click();
  await pick(page, "Test drive");
  await expect(formButton(panel)).toHaveText("Test drive");
  await expect(panel.getByText("3 questions")).toBeVisible();
  await expect(panel.getByText("Name, Phone, Phone (2)")).toBeVisible();
  await save(panel);
  expect((await savedStep(page, "form")).settings).toEqual({
    formId: TEST_DRIVE,
    seen: {
      form: "Test drive",
      questions: [
        { id: "1a", title: "Name" },
        { id: "2b", title: "Phone" },
        { id: "3c", title: "Phone (2)" },
      ],
      connectionId: "asha",
    },
  });
  expect(google.asked.logins).toMatchObject([{ scope: FILES }]);
  expect(google.asked.pickers).toMatchObject([
    {
      title: "Choose a form",
      views: [
        "forms application/vnd.google-apps.form list",
        "forms application/vnd.google-apps.form list drives",
      ],
    },
  ]);

  panel = await openPanel(page, "COMBINE_ITEMS_1");
  const line = textbox(panel, "Line");
  await line.pressSequentially("@<google_form_1.answers.ph");
  const picker = pickerOf(page);
  const phones = picker.getByRole("button", { name: "Phone" });
  await expect(phones).toHaveCount(2);
  await expect(picker.getByRole("button", { name: "Name" })).toBeHidden();
  await phones.last().click();
  await expectText(line, `@<${NAME}.answers.3c>@`);
  await expect(line).toContainText("Phone (2)");
  await save(panel);
  expect((await savedStep(page, "tell")).settings).toMatchObject({
    line: "@<form.answers.3c>@",
  });
});

test("a renamed question keeps its place, and a deleted one is warned about", async ({
  signedIn,
}) => {
  const page = await signedIn("form-changed");
  const google = await playGoogle(page);
  const seen = {
    form: "Test drive",
    questions: [
      { id: "1a", title: "Name" },
      { id: "2b", title: "Phone" },
      { id: "9z", title: "City" },
    ],
    connectionId: "asha",
  };
  const form = {
    ...aStep("form", "google-form", { formId: TEST_DRIVE, seen }, 2),
    connectionId: "asha",
  };
  const line = "@<form.answers.1a>@ from @<form.answers.9z>@";
  await openPage(page, { steps: [form, { ...message, settings: { line } }] });
  google.forms[TEST_DRIVE] = {
    name: "Test drive",
    parts: [
      { title: "Full name", id: "1a" },
      { title: "Email", id: "4d" },
    ],
  };
  // Nobody opens the trigger. The next step asks for the questions itself.
  let panel = await openPanel(page, "COMBINE_ITEMS_1");
  const box = textbox(panel, "Line");
  await expect(box).toContainText("Full name");
  await expect(box).toHaveAttribute("aria-invalid", "true");
  await box.hover();
  await expect(
    page.getByText(`“City” no longer exists in ${NAME}.`).first(),
  ).toBeVisible();
  await box.fill("@<GOOGLE_FORM_1.answers.1a>@ ");
  await expect(box).not.toHaveAttribute("aria-invalid", "true");
  await box.press("End");
  await box.pressSequentially("@<google_form_1.answers.");
  const picker = pickerOf(page);
  await expect(picker.getByText("Email", { exact: true })).toBeVisible();
  await expect(picker.getByText("City")).toBeHidden();
  await page.keyboard.press("Escape");
  await page.reload();

  // The form is gone, or this account may no longer open it.
  google.forms = {};
  panel = await openPanel(page, NAME);
  await expect(panel.getByText("3 questions")).toBeVisible();
  await expect(
    panel.getByText("This account cannot open the form").first(),
  ).toBeAttached();
});

test("a form of another trigger is taken without Google's window", async ({
  signedIn,
}) => {
  const page = await signedIn("reuses-form");
  const google = await playGoogle(page);
  const seen = { form: "Test drive", questions: null, connectionId: "asha" };
  await openPage(page, {
    steps: [
      aStep("form", "google-form", { formId: TEST_DRIVE, seen }, 2),
      { ...aStep("second", "google-form", {}, 2), name: "SECOND_FORM" },
    ],
  });
  const panel = await openPanel(page, "SECOND_FORM");
  await formButton(panel).click();
  await page.getByRole("menuitemradio", { name: "Test drive" }).click();
  await expect(formButton(panel)).toHaveText("Test drive");
  await expect(panel.getByText("3 questions")).toBeVisible();
  await save(panel);
  expect((await savedStep(page, "second")).settings).toMatchObject({
    formId: TEST_DRIVE,
    seen: { connectionId: "asha" },
  });
  expect(google.asked).toMatchObject({ logins: [], pickers: [] });
});
