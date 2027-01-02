import { existsSync } from "node:fs";
import { createCodeRunner } from "@z8x/adapters/sandbox";
import { findLogin } from "@z8x/core/connections";
import type { Json, JsonObject } from "@z8x/core/contracts";
import { question } from "@z8x/core/engine";
import {
  type AnyNode,
  asSetIn,
  BusyError,
  type DescribedSchema,
  describeNodes,
  type Field,
  failureOf,
  inputItems,
  type LineWords,
  NoAnswerError,
  type NodeError,
  type NodeResult,
  type NodeTools,
  PermanentError,
  type Resumed,
  SignInExpiredError,
  TemporaryError,
  z,
} from "@z8x/core/node-format";
import { nodes } from "@z8x/nodes";
import { describe, expect, test } from "vitest";
import { placesIn } from "../apps/web/dashboard/step/line-words";

/**
 * Every node is tested here, also ones added later. Each folder in
 * `packages/nodes` has an `example.ts` that exports this by default. Settings are
 * written as the node receives them, with references already filled in as text.
 */
const answer = z.strictObject({
  status: z.number(),
  headers: z.record(z.string(), z.string()),
  body: z.json(),
});
const example = z.strictObject({
  /** Settings that work. */
  settings: z.record(z.string(), z.unknown()),
  /** Others with which the dashboards show something else of the node. */
  otherSettings: z.array(z.record(z.string(), z.json())).default([]),
  /**
   * The item they give, for an action or a webhook trigger. Leave it out only if
   * it holds the time of the test.
   */
  output: z.record(z.string(), z.unknown()).optional(),
  /** What the node asks of the engine, if it does not simply give its items. */
  outcome: z.enum(["wait", "ask", "split", "stop"]).optional(),
  /** What a step that waited is called again with. It then gives the item. */
  resumed: z
    .custom<Resumed>((value) => typeof value === "object" && value !== null)
    .optional(),
  /** Settings that are refused. Needed unless the node has no settings. */
  badSettings: z.record(z.string(), z.unknown()).optional(),
  /** What the saved login holds, for a node that reads it. */
  secrets: z.record(z.string(), z.string()).default({}),
  /**
   * What the app answers, for a node that calls one. A list, for a node that sends
   * several requests: the last one is then the one that counts.
   */
  answer: answer
    .or(z.array(answer).min(1))
    .default({ status: 200, headers: {}, body: {} }),
  /**
   * For a trigger that looks: what the app answers the first time, and once the
   * thing has happened that gives `output`.
   */
  looks: z
    .strictObject({ first: answer, later: answer.or(z.array(answer).min(1)) })
    .optional(),
  /** Settings that are accepted, and then fail with this kind of error. */
  fails: z
    .strictObject({
      settings: z.record(z.string(), z.unknown()),
      kind: z.enum([
        "busy",
        "sign-in-expired",
        "temporary",
        "permanent",
        "unknown",
      ]),
    })
    .optional(),
  /** What arrives, for a webhook trigger. */
  request: z
    .strictObject({
      method: z.string(),
      headers: z.record(z.string(), z.string()),
      query: z.record(z.string(), z.string()),
      body: z.instanceof(Uint8Array),
    })
    .optional(),
});

async function exampleOf({ type }: AnyNode) {
  const file = `packages/nodes/${type}/example.ts`;
  if (!existsSync(file)) {
    throw new Error(`Add ${file}. The one of format-text shows how.`);
  }
  const { default: written } = await import(
    `../packages/nodes/${type}/example.ts`
  );
  return example.parse(written);
}

/** Fails for a setting that a panel could not show, also inside a list. */
function checkSettings(
  { properties = {} }: DescribedSchema,
  { place, except }: { place: string; except?: string },
) {
  const all = Object.entries(properties);
  // The panel fills these in by itself.
  const hidden = all.flatMap(([, { field }]) => {
    if (field?.kind === "google-sheet" || field?.kind === "google-form") {
      return field.seenSetting;
    }
    return field?.kind === "sheet-columns" ? (field.newSetting ?? []) : [];
  });
  for (const [name, schema] of all) {
    if (name === except || hidden.includes(name)) continue;
    const setting = `${place}.${name}`;
    checkSetting(schema, setting);
    if (schema.field?.kind === "google-sheet") {
      const { tabSetting, headingSetting, seenSetting } = schema.field;
      expect(properties[tabSetting]?.field?.kind).toBe("sheet-tab");
      expect(properties[headingSetting]?.field?.kind).toBe("stepper");
      expect(properties, setting).toHaveProperty(seenSetting);
    }
    if (schema.field?.kind === "sheet-columns") {
      const { numberedSetting, newSetting } = schema.field;
      if (numberedSetting) {
        expect(properties[numberedSetting]?.field?.kind).toBe("list");
      }
      if (newSetting) {
        expect(properties[newSetting]?.type, setting).toBe("array");
        // The panel fills it in by itself.
        expect(properties[newSetting]?.field, setting).toBeUndefined();
      }
    }
    if (schema.field?.kind === "row-match" && schema.field.warnIfWritten) {
      const written = properties[schema.field.warnIfWritten.setting];
      expect(written?.field?.kind, setting).toBe("sheet-columns");
    }
    const { showWhen } = schema.field ?? {};
    if (!showWhen) continue;
    const other = properties[showWhen.setting];
    expect(other, `${setting}: no setting ${showWhen.setting}`).toBeDefined();
    if (other?.enum) {
      expect(other.enum, setting).toEqual(
        expect.arrayContaining(showWhen.values),
      );
    }
  }
}

function checkSetting(schema: DescribedSchema, setting: string) {
  const { title, field } = schema;
  expect(title, `${setting} needs a title`).toBeTruthy();
  if (!field) throw new Error(`${setting} needs a field with a kind`);
  expect(fits[field.kind](schema), `${setting} is no ${field.kind}`).toBe(true);

  if (field.kind === "choice") {
    const options = [...(schema.enum as string[])];
    expect(Object.keys(field.names).sort(), setting).toEqual(options.sort());
    const { icons, short, examples, helps } = field;
    for (const more of [icons, short, examples, helps]) {
      expect(options, setting).toEqual(
        expect.arrayContaining(Object.keys(more ?? {})),
      );
    }
  }
  if (field.kind === "list" || field.kind === "row-match") {
    const items = schema.items ?? {};
    if (!items.properties) return checkSetting(items, `${setting}[]`);
    const id = field.kind === "list" ? field.idSetting : undefined;
    if (id) expect(items.properties, setting).toHaveProperty(id);
    checkSettings(items, { place: `${setting}[]`, except: id });
  }
}

const isText = ({ type }: DescribedSchema) => type === "string";

/** Whether the value that each kind of field makes is one the schema takes. */
const fits: Record<Field["kind"], (schema: DescribedSchema) => boolean> = {
  text: isText,
  "long-text": isText,
  code: isText,
  formula: isText,
  schedule: isText,
  "time-zone": isText,
  number: ({ type }) => type === "number" || type === "integer",
  stepper: ({ type, minimum, maximum }) =>
    type === "integer" &&
    typeof minimum === "number" &&
    typeof maximum === "number",
  "first-number": isText,
  colour: isText,
  "yes-no": ({ type }) => type === "boolean",
  "text-style": ({ type }) => type === "boolean",
  choice: (schema) => Array.isArray(schema.enum),
  "name-and-value": ({ additionalProperties }) => Boolean(additionalProperties),
  "sheet-columns": ({ additionalProperties }) => Boolean(additionalProperties),
  "google-sheet": isText,
  "google-form": isText,
  "sheet-tab": isText,
  "sheet-column": isText,
  list: ({ type }) => type === "array",
  "row-match": ({ items }) =>
    items?.properties?.column?.field?.kind === "sheet-column",
  json: () => true,
};

const code = createCodeRunner();
type Send = NodeTools["http"]["send"];
type Answer = z.infer<typeof answer>;

/** Gives the answers one after the other. The last one can be something else. */
function answering(
  answers: Answer | Answer[],
  last: (answer: Answer) => Answer = (answer) => answer,
): Send {
  const left = [answers].flat();
  return async () => {
    const next = left.shift();
    if (!next) throw new Error("It sent more requests than `answer` has");
    return left.length > 0 ? next : last(next);
  };
}

async function connectionOf(node: AnyNode) {
  if (!node.connection) return null;
  const { secrets } = await exampleOf(node);
  return { id: "connection-1", app: node.connection.app, secrets };
}

/** Runs an action on one item, as the engine does. */
async function run(
  node: AnyNode,
  settings: unknown,
  send: Send,
  resumed: Resumed | null = null,
) {
  if (!node.run) throw new Error(`${node.type} has no run function`);
  const notHere = () => {
    throw new Error("This shared test has no such tool yet. Add it here.");
  };
  const result: NodeResult<unknown> = await node.run({
    items: inputItems([{ input: node.input.parse(settings), key: "key-1" }]),
    connection: await connectionOf(node),
    tools: {
      http: { send },
      code,
      files: { read: notHere, save: notHere },
      halfway: { renewLogin: notHere, wait: notHere },
      memory: { seen: async () => new Set() },
      stepId: "workflow-1:step-1",
      timeZone: "Asia/Kolkata",
    },
    resumed,
  });
  return result;
}

/** The error of a run, whether the node threw it or gave it to its item. */
async function errorOf(running: ReturnType<typeof run>): Promise<unknown> {
  const result = await running.catch((error: unknown) => ({ error }));
  if ("error" in result) return result.error;
  if (!("items" in result)) return null;
  return result.items.flatMap((item) => ("error" in item ? item.error : []))[0];
}

// A folder can hold several versions. The example is for the newest one.
const newest = nodes.all.filter(
  (node) =>
    !nodes.all.some(
      ({ type, version }) => type === node.type && version > node.version,
    ),
);

/** What a line of a step may say beside the values of its node. */
const WORDS = "items arrived left-out branch took ended worked".split(" ");

describe.each(newest.map((node) => [node.type, node] as const))(
  "%s",
  (_type, node) => {
    test("a screen has everything it needs to show it", () => {
      const [described] = describeNodes({ all: [node], find: () => node });
      if (!described) throw new Error("It has no description");
      const { name, description, icon, input, output } = described;
      expect(name, "it needs a name").toBeTruthy();
      expect(description, "it needs a description").toMatch(/^\S[^\n]*$/);
      expect(icon, "it needs an icon").toMatch(/^[a-z0-9-]+(\.svg)?$/);
      expect(input.description, "add .describe() to its input").toBeTruthy();

      checkSettings(input, { place: "input" });
      for (const [
        field,
        { title, namesFrom, titlesIn, namesWhile, offeredWhen },
      ] of Object.entries(output.properties ?? {})) {
        expect(title, `output.${field} needs a title`).toBeTruthy();
        for (const only of [namesWhile, offeredWhen]) {
          if (!only) continue;
          expect(input.properties?.[only.setting]?.enum).toEqual(
            expect.arrayContaining(only.values),
          );
        }
        for (const [, place = ""] of (namesWhile?.names ?? []).flatMap(
          (name) => [...name.matchAll(/\{([^}]*)\}/g)],
        )) {
          const [setting = "", inside] = place.split(".");
          const own = input.properties?.[setting];
          const used = inside ? own?.items?.properties?.[inside] : own;
          expect(used, `no setting ${place}`).toBeDefined();
        }
        if (titlesIn) {
          expect(output.properties?.[titlesIn]?.type).toBe("array");
        }
        if (!namesFrom) continue;
        const names = namesFrom
          .split(".")
          .reduce<DescribedSchema | undefined>(
            (schema, name) => schema?.properties?.[name],
            input,
          );
        // Or null, until the panel has seen them.
        const kinds = [
          names,
          ...((names?.anyOf ?? []) as DescribedSchema[]),
        ].map((kind) => kind?.type);
        expect(kinds, `no list at ${namesFrom}`).toContain("array");
      }
    });

    test("it has a page on the dashboards", () => {
      expect(node.dashboard, "add `dashboard`, at least `about`").toBeDefined();
    });

    test("the dashboards use only values that it has", async () => {
      const example = await exampleOf(node);
      for (const written of [example.settings, ...example.otherSettings]) {
        const inStep = asSetIn(node, written as JsonObject);
        if (!inStep.dashboard) return;
        const {
          output = {},
          settings = {},
          failedWay,
          numbers = [],
          about,
          lines = [],
          content,
          each,
          shownOnce,
        } = inStep.dashboard;
        const [described] = describeNodes({ all: [node], find: () => node });
        const types = {
          address: ["string"],
          length: ["array"],
          range: ["number", "integer"],
        };
        for (const [kept, schema] of [
          [output, described?.output],
          [settings, described?.input],
        ] as const) {
          for (const [name, as = "value"] of Object.entries(kept)) {
            const field = schema?.properties?.[name];
            expect(field, `it has no “${name}”`).toBeDefined();
            if (as === "value") continue;
            expect(types[as], `${name} as ${as}`).toContain(field?.type);
          }
        }
        const kept = { ...output, ...settings };
        const branches =
          typeof node.branches === "function"
            ? node.branches(written as JsonObject)
            : node.branches;
        const allHold = (when: LineWords["when"]) => {
          if (when && "kept" in when) expect(kept).toHaveProperty(when.kept);
          if (when && "branch" in when) {
            expect(branches).toContain(when.branch);
          }
        };
        for (const one of numbers) {
          if ("of" in one) expect(kept).toHaveProperty(one.of);
          if ("when" in one) allHold(one.when);
        }

        const { input, output: given } = described ?? {};
        const allKnown = (text: string) => {
          for (const place of placesIn(text)) {
            if (WORDS.includes(place)) continue;
            const [first = "", second = ""] = place.split(".");
            if (first === "setting") {
              expect(input?.properties, place).toHaveProperty(second);
            } else expect(kept, place).toHaveProperty(first);
          }
        };
        expect(about, "it needs `about`").toMatch(/^[A-Z][A-Za-z]*$/);
        for (const { label, text, below = "", when } of lines) {
          allKnown(`${label} ${text} ${below}`);
          allHold(when);
        }
        expect(
          (branches ?? []).length > 0 || lines.length > 0,
          "without branches it needs `lines`",
        ).toBe(true);
        if (content) {
          allKnown(content.title);
          allHold(content.when);
          expect(given?.properties).toHaveProperty(content.field);
          const marked = "marked" in content ? content.marked : undefined;
          if (marked && marked !== "all") {
            if ("field" in marked) {
              expect(given?.properties).toHaveProperty(marked.field);
            } else expect(input?.properties).toHaveProperty(marked.setting);
          }
        }
        if (each) expect(kept).toHaveProperty(each.searchBy);
        if (shownOnce) expect(output).toHaveProperty(shownOnce.kept);
        if (!failedWay) continue;
        for (const name of failedWay.reason) {
          expect(described?.output.properties).toHaveProperty(name);
        }
        expect(node.branches, "`failedWay` needs a branch").toBeDefined();
      }
    });

    test("the panel can read the table that its settings name", () => {
      const [described] = describeNodes({ all: [node], find: () => node });
      const { properties = {} } = described?.input ?? {};
      const needsIt = Object.values(properties).some(
        ({ field }) =>
          field?.kind === "google-sheet" || field?.kind === "google-form",
      );
      expect(node.readTable !== undefined, "add `readTable`").toBe(needsIt);
    });

    if (node.connection) {
      const { app, scopes = [] } = node.connection;
      test("people can log in to its app", () => {
        const login = findLogin(app);
        expect(login, `add ${app} to core/connections/logins.ts`).toBeTruthy();
        // A key has no permissions that we could ask for.
        if (login?.kind === "key") expect(scopes).toEqual([]);
      });
    }

    test("bad settings give a clear error", async () => {
      const { badSettings } = await exampleOf(node);
      if (!badSettings) {
        expect(node.input.safeParse({}).success, "add `badSettings`").toBe(
          true,
        );
        return;
      }
      const refused = node.input.safeParse(badSettings).error?.issues ?? [];
      expect(refused, "these should be refused").not.toEqual([]);
      const missing = node.input.safeParse({}).error?.issues ?? [];
      for (const { path, message } of [...refused, ...missing]) {
        // How Zod starts its own messages, which are not written for customers.
        expect(message, `write your own message for ${path}`).not.toMatch(
          /^(Invalid|Too (small|big)|Unrecognized)/,
        );
      }
    });

    if (node.sideEffect === "write") {
      test("says what to do when nobody knows whether it was sent", async () => {
        const { ifUnsure } = node;
        const { settings } = await exampleOf(node);
        expect(["resend", "ask"]).toContain(
          typeof ifUnsure === "function"
            ? ifUnsure(settings as Parameters<typeof ifUnsure>[0])
            : ifUnsure,
        );
      });
    }

    if (node.start) {
      const { start } = node;
      test("starts with an item that fits its output", async () => {
        const { settings, output, request } = await exampleOf(node);
        const input = node.input.parse(settings);
        if (start.kind === "schedule") {
          expect(start.schedule(input).cron).toMatch(/^\S+( \S+){4}$/);
        }
        if (start.kind === "check") {
          const { looks } = await exampleOf(node);
          if (!looks) throw new Error("Add `looks` to example.ts");
          const resource = start.resource(input);
          expect(resource, "begin with the app").toMatch(/^[a-z][a-z0-9-]*:./);
          const connection = await connectionOf(node);
          const look = (snapshot: Json, answer: Answer | Answer[]) =>
            start.check({
              resource,
              watchers: [{ id: "trigger-1", input }],
              snapshot,
              connection,
              tools: { http: { send: answering(answer) } },
            });
          const first = await look(null, looks.first);
          expect(first.found, "the first look starts nothing").toEqual([]);
          // Postgres must be able to keep it.
          const saved = JSON.parse(JSON.stringify(first.snapshot));
          expect(saved).toEqual(first.snapshot);

          const quiet = await look(saved, looks.first);
          expect(quiet.found, "nothing happened").toEqual([]);
          expect(quiet.snapshot, "it must not be saved again").toEqual(saved);

          const { found } = await look(saved, looks.later);
          expect(found).toMatchObject([
            { watcherId: "trigger-1", items: [output] },
          ]);
          expect(found[0]?.key).toBeTruthy();
          expect(node.output.parse(output)).toEqual(output);
          for (const change of found[0]?.changes ?? []) {
            expect(change.resource).toBe(resource);
          }
        }
        if (start.kind === "webhook") {
          if (!request) throw new Error("Add `request` to example.ts");
          const started = start.read({ request, input });
          expect(started?.key).toBeTruthy();
          expect(started?.items).toEqual([output]);
          expect(node.output.parse(output)).toEqual(output);
        }
      });
    }

    if (node.run) {
      test("the example gives the item it promises", async () => {
        const { settings, output, answer, outcome, resumed } =
          await exampleOf(node);
        let result = await run(node, settings, answering(answer));
        expect(result.outcome, "add `outcome` to example.ts").toBe(outcome);
        expect(node.splits === true).toBe(outcome === "split");
        if (result.outcome === "stop") return;
        if (result.outcome === "wait" || result.outcome === "ask") {
          const until =
            result.outcome === "wait" ? result.until : result.expiresAt;
          expect(until.getTime()).toBeGreaterThan(Date.now());
          if (result.outcome === "ask") question.parse(result.content);
          if (!resumed) throw new Error("Add `resumed` to example.ts");
          expect(resumed.after).toBe(result.outcome);
          result = await run(node, settings, answering(answer), resumed);
        }

        if (!("items" in result)) throw new Error("It gave no items");
        const [item] = result.items;
        if (!item || !("data" in item)) throw new Error("It gave no item");
        if (output || !resumed) expect(item.data).toEqual(output);
        expect(node.output.parse(item.data)).toEqual(item.data);

        const ways =
          typeof node.branches === "function"
            ? node.branches(settings as Parameters<typeof node.branches>[0])
            : node.branches;
        // The settings may leave it with one way out.
        expect(ways?.length ? ways : [null]).toContain(item.branch);
      });

      test("errors keep the kind that tells the engine what to do", async () => {
        const { settings, answer, fails } = await exampleOf(node);
        const kindOf = async (running: ReturnType<typeof run>) =>
          failureOf(await errorOf(running), node.sideEffect).kind;

        if (fails) {
          const failing = run(node, fails.settings, answering(answer));
          expect(await kindOf(failing)).toBe(fails.kind);
        }

        let calls = 0;
        const throwing = (error: NodeError) =>
          run(
            node,
            settings,
            answering(answer, () => {
              calls++;
              throw error;
            }),
          );
        const busy = await kindOf(throwing(new BusyError("busy", 1000)));
        if (calls === 0) return; // It calls no app.
        expect(busy).toBe("busy");
        for (const [error, kind] of [
          [new SignInExpiredError("expired"), "sign-in-expired"],
          [new TemporaryError("not reached"), "temporary"],
          [new PermanentError("refused"), "permanent"],
          [
            new NoAnswerError("lost"),
            node.sideEffect === "write" ? "unknown" : "temporary",
          ],
        ] as const) {
          expect(await kindOf(throwing(error))).toBe(kind);
        }
      });
    }

    if (node.branches instanceof Function) {
      const { branches } = node;
      test("names its branches even when settings are missing", () => {
        expect(branches({})).toBeInstanceOf(Array);
      });
    }

    if (node.branchNames) {
      test("has a name for each branch, and for no other", async () => {
        const { settings } = await exampleOf(node);
        for (const saved of [{}, settings as JsonObject]) {
          const ways =
            typeof node.branches === "function"
              ? node.branches(saved)
              : node.branches;
          const names = node.branchNames?.(saved) ?? {};
          expect(Object.keys(names).sort()).toEqual([...(ways ?? [])].sort());
        }
      });
    }
  },
);
