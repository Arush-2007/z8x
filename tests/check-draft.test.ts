import { type JsonObject, workflowDraft } from "@z8x/core/contracts";
import type { Plan } from "@z8x/core/limits";
import { defineNode, nodeList, z } from "@z8x/core/node-format";
import {
  checkDraft,
  checkSettings,
  type KnownConnections,
  prepareVersion,
} from "@z8x/core/references";
import { nodes } from "@z8x/nodes";
import { build } from "esbuild";
import { expect, test } from "vitest";

/** What is wrong with these settings, as `place: message`. */
function wrong(type: string, settings: JsonObject): string[] {
  const node = nodes.find(type, 1);
  if (!node) throw new Error(`There is no ${type}`);
  return checkSettings(node, settings).map(
    ({ setting, message }) => `${setting}: ${message}`,
  );
}

const ADDRESS = "The web address must start with https:// or http://";
const REFERENCE = "@<HTTP_REQUEST_1.body.link>@";

test("a value that holds a reference is not called wrong, an empty one is", () => {
  const get = (url: string) => wrong("http-request", { method: "GET", url });
  expect(get(REFERENCE)).toEqual([]);
  expect(get(`${REFERENCE}/orders`)).toEqual([]);
  expect(get("")).toEqual([`url: ${ADDRESS}`]);
  expect(get("example.com")).toEqual([`url: ${ADDRESS}`]);
  // Not a reference, only close to one.
  expect(get("@<HTTP_REQUEST_1.body.link>")).toEqual([`url: ${ADDRESS}`]);

  expect(wrong("http-request", {})).toEqual([
    "method: Choose a method, such as GET or POST",
    "url: Write the web address to call",
  ]);
  const timeout = (timeoutSeconds: string) =>
    wrong("http-request", {
      method: "GET",
      url: "https://a.b",
      timeoutSeconds,
    });
  expect(timeout(REFERENCE)).toEqual([]);
  expect(timeout("500")).toEqual([
    "timeoutSeconds: The time limit can be at most 120 seconds",
  ]);
});

test("a reference beside a wrong value does not hide it", () => {
  const paid = { id: "a", name: "Paid", value: REFERENCE, operator: "equals" };
  expect(wrong("switch", { cases: [paid] })).toEqual([]);
  expect(
    wrong("switch", { cases: [paid, { ...paid, id: "b", operator: "is" }] }),
  ).toEqual(["cases.1.operator: Choose how to compare"]);
  expect(wrong("switch", { cases: [] })).toEqual([
    "cases: Add at least one case",
  ]);
});

test("a wrong name in a record is reported, whatever its value", () => {
  const settings = { formula: "1", values: { "unit price": REFERENCE } };
  expect(wrong("calculator", settings)).toEqual([
    expect.stringMatching(
      /^values.unit price: A value's name has only letters/,
    ),
  ]);
});

const step = (id: string, type: string, name: string, settings = {}) => ({
  id,
  type,
  name,
  settings,
  version: 1,
});

test("a new workflow is full of problems, but it can be checked and saved", () => {
  const draft = workflowDraft.parse({
    inputs: [],
    steps: [
      step("1", "manual-trigger", "MANUAL_TRIGGER_1"),
      step("2", "http-request", "HTTP_REQUEST_1"),
      step("3", "switch", "SWITCH_1"),
      step("4", "condition", "CONDITION_1"),
    ],
    lines: [{ from: "1", to: "2" }],
  });
  const { problems, branches } = checkDraft(draft, nodes);
  expect(
    problems.map(({ stepId, setting, kind }) => [stepId, setting, kind]),
  ).toEqual([
    ["2", "method", "setting"],
    ["2", "url", "setting"],
    ["3", "cases", "setting"],
    ["4", "value", "setting"],
    ["4", "operator", "setting"],
    ["3", null, "never-runs"],
    ["4", null, "never-runs"],
  ]);
  expect(branches).toEqual({
    1: [],
    2: [],
    3: [{ id: "otherwise", name: "Otherwise" }],
    4: [
      { id: "true", name: "True" },
      { id: "false", name: "False" },
    ],
  });
  expect(() => prepareVersion(draft, nodes)).toThrow(
    `“HTTP_REQUEST_1” has a wrong setting “url”: Write the web address to call`,
  );
});

test("a draft of 200 steps is checked fast enough for every save", () => {
  const steps = Array.from({ length: 200 }, (_, n) =>
    n === 0
      ? step("s0", "webhook-trigger", "WEBHOOK_TRIGGER_1")
      : step(`s${n}`, "http-request", `HTTP_REQUEST_${n}`, {
          method: "POST",
          url: "https://example.com",
          body: { first: "@<s0.body>@", last: `@<s${n - 1}.body>@` },
        }),
  );
  const lines = steps.slice(1).map(({ id }, n) => ({ from: `s${n}`, to: id }));
  const draft = workflowDraft.parse({ inputs: [], steps, lines });
  const start = performance.now();
  expect(checkDraft(draft, nodes).problems).toEqual([]);
  // It takes about 30 ms. The rest is room for a busy computer.
  expect(performance.now() - start).toBeLessThan(1_000);
});

test("400 steps in one loop do not hold up the web app", () => {
  const steps = Array.from({ length: 400 }, (_, n) =>
    step(`s${n}`, "format-text", `FORMAT_TEXT_${n}`, { text: "Hello" }),
  );
  const lines = steps.map(({ id }, n) => ({
    from: id,
    to: `s${(n + 1) % steps.length}`,
  }));
  const draft = workflowDraft.parse({ inputs: [], steps, lines });
  const start = performance.now();
  const { problems } = checkDraft(draft, nodes);
  // It took 4 seconds when every step looked for the whole loop.
  expect(performance.now() - start).toBeLessThan(1_000);
  expect(problems.filter(({ kind }) => kind === "line")).toEqual([
    {
      stepId: "s0",
      setting: null,
      kind: "line",
      message: expect.stringMatching(
        /^“FORMAT_TEXT_0”, .*“FORMAT_TEXT_399” make a loop, so they would never end\.$/,
      ),
    },
  ]);
});

test("the browser can use the names and references without loading zod", async () => {
  const { metafile } = await build({
    stdin: {
      contents: 'export * from "@z8x/core/references"',
      resolveDir: process.cwd(),
    },
    bundle: true,
    write: false,
    metafile: true,
    platform: "browser",
    format: "esm",
  });
  const files = Object.keys(metafile.inputs);
  expect(files).toContain("packages/core/references/step-names.ts");
  expect(files.filter((file) => file.includes("node_modules"))).toEqual([]);
});

test("a login must exist, and be for the right app", () => {
  const withLogin = (connectionId: string | null) =>
    workflowDraft.parse({
      inputs: [],
      steps: [
        step("1", "manual-trigger", "START"),
        {
          ...step("2", "http-request", "CALL", {
            method: "GET",
            url: "https://example.com",
          }),
          connectionId,
        },
      ],
      lines: [{ from: "1", to: "2", branch: null }],
    });
  const wrongWith = (id: string | null, saved?: KnownConnections) =>
    checkDraft(withLogin(id), nodes, saved).problems;

  const saved = new Map([
    ["ours", { app: "web-login", scopes: [] }],
    ["bot", { app: "telegram", scopes: [] }],
  ]);
  // The login of this node is optional.
  expect(wrongWith(null, saved)).toEqual([]);
  expect(wrongWith("ours", saved)).toEqual([]);
  const problem = { stepId: "2", setting: null, kind: "connection" };
  expect(wrongWith("bot", saved)).toEqual([
    {
      ...problem,
      message:
        "The login of “CALL” is for telegram, not for Web login. Choose another one.",
    },
  ]);
  expect(wrongWith("gone", saved)).toEqual([
    {
      ...problem,
      message: "“CALL” uses a login that no longer exists. Choose another one.",
    },
  ]);
  // Without the list it cannot know.
  expect(wrongWith("gone")).toEqual([]);
});

test("a plan without AI refuses every step that asks an AI", () => {
  const shared = {
    version: 1,
    name: "Made up",
    description: "Only for this test",
    icon: "circle",
    input: z.object({}),
    output: z.object({}),
  };
  const thinking = defineNode({
    ...shared,
    type: "thinking",
    sideEffect: "none",
    usesAi: true,
    run: () => ({ items: [] }),
  });
  const known = nodeList({
    thinking,
    // It costs money too, but asks no AI, so it belongs to every plan.
    converting: defineNode({
      ...shared,
      type: "converting",
      sideEffect: "paid",
      run: () => ({ items: [], costUsd: 0 }),
    }),
    begin: defineNode({
      ...shared,
      type: "begin",
      start: { kind: "manual" },
    }),
  });
  const draft = workflowDraft.parse({
    inputs: [],
    steps: [
      step("1", "begin", "BEGIN_1"),
      step("2", "converting", "CONVERTING_1"),
      step("3", "thinking", "THINKING_1"),
    ],
    lines: [
      { from: "1", to: "2" },
      { from: "2", to: "3" },
    ],
  });
  const wrongOn = (plan: Plan) =>
    checkDraft(draft, known, undefined, plan).problems;
  expect(wrongOn("basic")).toEqual([
    {
      stepId: "3",
      setting: null,
      kind: "plan",
      message:
        "“THINKING_1” uses AI, which is not in your plan “Basic”. It is in “AI, own key”. You find the plans in Settings.",
    },
  ]);
  for (const plan of ["trial", "ai-own-key", "ai-included"] as const) {
    expect(wrongOn(plan)).toEqual([]);
  }
  expect(checkDraft(draft, known).problems).toEqual([]);

  // The real one. Every AI node that comes later must say so too.
  const usingAi = nodes.all.filter(({ usesAi }) => usesAi);
  expect(usingAi.map(({ type }) => type)).toEqual(["ai"]);
});

test("the account of a step must allow what the step does", () => {
  const wrongWith = (...scopes: string[]) =>
    checkDraft(
      workflowDraft.parse({
        inputs: [],
        steps: [
          step("1", "manual-trigger", "START"),
          {
            ...step("2", "gmail-send", "MAIL", {
              to: ["asha@example.com"],
              subject: "a",
              body: "b",
            }),
            connectionId: "asha",
          },
        ],
        lines: [{ from: "1", to: "2", branch: null }],
      }),
      nodes,
      new Map([["asha", { app: "google", scopes }]]),
    ).problems.map(({ message }) => message);
  const files = "https://www.googleapis.com/auth/drive.file";
  expect(wrongWith(files)).toEqual([
    "The Google account of “MAIL” has not allowed all that this step does. Open the step and press “Allow”.",
  ]);
  expect(
    wrongWith(files, "https://www.googleapis.com/auth/gmail.send"),
  ).toEqual([]);
});
