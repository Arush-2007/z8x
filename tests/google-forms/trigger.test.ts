import type { HttpResponse, JsonObject } from "@z8x/core/contracts";
import {
  BusyError,
  NoAnswerError,
  PermanentError,
  TemporaryError,
} from "@z8x/core/node-format";
import { nodes } from "@z8x/nodes";
import { beforeEach, describe, expect, test } from "vitest";
import { refusal } from "../google-sheets/fake-google";
import { connection } from "../google-sheets/setup";
import { FakeForms, FORM, FORM_RESOURCE } from "./fake-forms";

const MINUTE = 60_000;
const ago = (minutes: number) => new Date(Date.now() - minutes * MINUTE);

let google: FakeForms;
beforeEach(() => {
  google = new FakeForms(
    { title: "Name", id: "1a" },
    { title: "City", id: "2b" },
  );
});

const node = nodes.find("google-form", 2);
if (node?.start?.kind !== "check") throw new Error("It does not look");
const { check } = node.start;

/** Looks once, with a trigger for each of these ids. */
async function look(snapshot: unknown = null, watchers = ["one"]) {
  const result = await check({
    resource: FORM_RESOURCE,
    watchers: watchers.map((id) => ({ id, input: { formId: FORM } })),
    snapshot: snapshot as never,
    connection,
    tools: { http: google },
  });
  return {
    // As Postgres gives it back.
    snapshot: JSON.parse(JSON.stringify(result.snapshot)) as JsonObject,
    found: result.found.map(({ watcherId, key }) => `${watcherId} ${key}`),
    items: result.found.flatMap(({ items }) => items) as JsonObject[],
  };
}
/** Looks, lets people answer, and looks again. */
async function between(change: () => void) {
  const { snapshot } = await look();
  change();
  return look(snapshot);
}

test("the first look starts nothing, and a quiet form gives the same snapshot", async () => {
  google.answer("old", { "1a": "Asha" }, { at: ago(60) });
  google.answer("just now", { "1a": "Ravi" }, { at: ago(1) });
  const first = await look();
  expect(first.found).toEqual([]);
  google.taken();
  const second = await look(first.snapshot);
  expect(second).toMatchObject({ found: [], snapshot: first.snapshot });
  // Without a new answer, the questions are not read.
  expect(google.taken()).toEqual(["answers"]);
  expect(JSON.stringify(first.snapshot)).not.toContain("Asha");
});

test("a new answer has every question by its id, with the titles of now", async () => {
  const { found, items } = await between(() => {
    google.answer(
      "r1",
      { "1a": "Asha" },
      { at: new Date("2100-01-01T09:00:00Z"), email: "asha@example.com" },
    );
  });
  expect(found).toEqual(["one r1"]);
  expect(items).toEqual([
    {
      formId: FORM,
      formTitle: "Test drive",
      responseId: "r1",
      timestamp: "2100-01-01T09:00:00.000Z",
      respondentEmail: "asha@example.com",
      answers: { "1a": "Asha", "2b": "" },
      questions: [
        { id: "1a", title: "Name" },
        { id: "2b", title: "City" },
      ],
    },
  ]);
});

test("each answer starts a workflow once, in the order they were sent", async () => {
  let { snapshot } = await look();
  google.answer("second", {}, { at: ago(1) });
  google.answer("first", {}, { at: ago(2) });
  const both = await look(snapshot);
  expect(both.found).toEqual(["one first", "one second"]);
  snapshot = both.snapshot;
  expect((await look(snapshot)).found).toEqual([]);
  // Google shows one a little later than a newer one.
  google.answer("late", {}, { at: ago(4) });
  const late = await look(snapshot);
  expect(late.found).toEqual(["one late"]);
  expect((await look(late.snapshot)).found).toEqual([]);
});

test("nothing is missed when nobody looked for a day", async () => {
  const { snapshot } = await look();
  const yesterday = { ...snapshot, until: ago(24 * 60).toISOString() };
  google.answer("night", {}, { at: ago(12 * 60) });
  google.answer("morning", {}, { at: ago(3) });
  const { found, snapshot: next } = await look(yesterday);
  expect(found).toEqual(["one night", "one morning"]);
  // Only what the next look can meet again is kept.
  expect(next.seen).toEqual(["morning"]);
});

test("an answer that somebody changes later does not start it again", async () => {
  google.answer("r1", { "1a": "Asha" }, { at: ago(60) });
  const { found } = await between(() => {
    Object.assign(google.form.answers[0] ?? {}, {
      lastSubmittedTime: new Date().toISOString(),
    });
  });
  expect(found).toEqual([]);
});

test("every trigger of a form gets the answer, from one read", async () => {
  const { snapshot } = await look();
  google.answer("r1");
  google.taken();
  const { found } = await look(snapshot, ["one", "two"]);
  expect(found).toEqual(["one r1", "two r1"]);
  expect(google.taken()).toEqual(["answers", "form"]);
});

test("many answers are read page by page, and long ones in smaller pages", async () => {
  const { snapshot } = await look();
  const ids = Array.from({ length: 12 }, (_, n) => `r${n}`);
  for (const [n, id] of ids.entries()) {
    google.answer(
      id,
      { "1a": "x".repeat(200) },
      { at: new Date(Date.now() + n) },
    );
  }
  const keys = ids.map((id) => `one ${id}`);
  google.mostPerPage = 5;
  google.taken();
  expect((await look(snapshot)).found).toEqual(keys);
  expect(google.taken()).toEqual(["answers", "answers", "answers", "form"]);

  google.mostPerPage = 5_000;
  google.mostBytes = 2_500;
  expect((await look(snapshot)).found).toEqual(keys);
  google.mostBytes = 100;
  await expect(look(snapshot)).rejects.toThrow("too long to be read");
});

describe("the questions", () => {
  const read = () =>
    node.readTable?.({
      file: FORM,
      tab: null,
      headingRow: 1,
      connection,
      tools: { http: google },
    });

  test("have the order of the form, without headings and pictures", async () => {
    google.form.parts = [
      { title: "About you" },
      { title: "  Your\nname ", id: "1a" },
      {},
      {
        title: "Rate us",
        rows: [
          ["3c", "Price"],
          ["4d", "Service"],
        ],
      },
      { id: "5e" },
    ];
    expect(await read()).toEqual({
      name: "Test drive",
      questions: [
        { id: "1a", title: "Your name" },
        { id: "3c", title: "Rate us: Price" },
        { id: "4d", title: "Rate us: Service" },
        { id: "5e", title: "Untitled question" },
      ],
    });
  });

  test("with the same title are both kept", async () => {
    google.form.parts = [
      { title: "Phone", id: "1a" },
      { title: "Phone (2)", id: "2b" },
      { title: "Phone", id: "3c" },
    ];
    const { items } = await between(() =>
      google.answer("r1", { "1a": "98", "3c": "97" }),
    );
    expect(items[0]).toMatchObject({
      answers: { "1a": "98", "2b": "", "3c": "97" },
      questions: [
        { title: "Phone" },
        { title: "Phone (2)" },
        { title: "Phone (3)" },
      ],
    });
  });

  test("keep their id when somebody renames them", async () => {
    const { items } = await between(() => {
      google.form.parts[0] = { title: "Full name", id: "1a" };
      google.answer("r1", { "1a": "Asha" });
    });
    expect(items[0]).toMatchObject({
      answers: { "1a": "Asha" },
      questions: [{ id: "1a", title: "Full name" }, {}],
    });
  });

  test("that were deleted after an answer still give it", async () => {
    const { items } = await between(() => {
      google.answer("r1", { "1a": "Asha", "2b": "Pune" });
      google.form.parts.pop();
    });
    expect(items[0]).toMatchObject({
      answers: { "1a": "Asha", "2b": "Pune" },
      questions: [{}, { id: "2b", title: "Deleted question" }],
    });
  });

  test("with several ticks give a list, and a file gives its address", async () => {
    google.form.parts = [
      { title: "Cars", id: "1a", isCheckbox: true },
      { title: "Days", isCheckbox: true, rows: [["2b", "Morning"]] },
      { title: "Licence", id: "3c" },
      { title: "More", id: "4d", isCheckbox: true },
    ];
    const { items } = await between(() => {
      google.answer("r1", { "1a": ["Swift"], "2b": ["Mon", "Tue"] });
      Object.assign(google.form.answers[0]?.answers ?? {}, {
        "3c": {
          fileUploadAnswers: { answers: [{ fileId: "f1" }, { fileId: "f2" }] },
        },
      });
    });
    expect(items[0]?.answers).toEqual({
      "1a": ["Swift"],
      "2b": ["Mon", "Tue"],
      "3c": "https://drive.google.com/open?id=f1, https://drive.google.com/open?id=f2",
      "4d": "",
    });
  });
});

describe("when Google refuses", () => {
  const withReason = (reason: string): HttpResponse => ({
    status: 403,
    headers: {},
    body: { error: { message: "No", details: [{ reason }] } },
  });

  test.each([
    [refusal(403, "No"), PermanentError, /cannot open the form/],
    [refusal(404, "No"), PermanentError, /Choose it again/],
    [withReason("SERVICE_DISABLED"), PermanentError, /not switched on/],
    [withReason("RATE_LIMIT_EXCEEDED"), BusyError, /slow down/],
    [refusal(503, "Oops"), TemporaryError, /error 503: Oops/],
    [refusal(400, "Bad"), PermanentError, /refused this: Bad/],
  ])("it says why, %#", async (answer, error, message) => {
    google.intercept = () => answer;
    await expect(look()).rejects.toSatisfy(
      (thrown: Error) =>
        thrown instanceof error && message.test(thrown.message),
    );
  });

  test("no answer at all is tried again", async () => {
    google.intercept = () => {
      throw new NoAnswerError("Too slow");
    };
    await expect(look()).rejects.toBeInstanceOf(TemporaryError);
  });

  test("an id from a browser that is no id is never asked for", async () => {
    const asked = node.readTable?.({
      file: "../../drive/v3/files",
      tab: null,
      headingRow: 1,
      connection,
      tools: { http: google },
    });
    await expect(asked).rejects.toThrow("Choose the form again.");
    expect(google.calls).toEqual([]);
  });
});
