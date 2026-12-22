import { existsSync, readFileSync } from "node:fs";
import { createCodeRunner } from "@z8x/adapters/sandbox";
import {
  type AnyNode,
  BusyError,
  failureOf,
  inputItems,
  NoAnswerError,
  type NodeError,
  type NodeResult,
  type NodeTools,
  PermanentError,
  SignInExpiredError,
  TemporaryError,
  z,
} from "@z8x/core/node-format";
import { nodes } from "@z8x/nodes";
import { describe, expect, test } from "vitest";

/**
 * Every node is tested here, also ones added later. Each folder in
 * `packages/nodes` has an `example.ts` that exports this by default. Settings are
 * written as the node receives them, with references already filled in as text.
 */
const example = z.strictObject({
  /** Settings that work. */
  settings: z.record(z.string(), z.unknown()),
  /** The item they give, for an action or a webhook trigger. */
  output: z.record(z.string(), z.unknown()).optional(),
  /** Settings that are refused. Needed unless the node has no settings. */
  badSettings: z.record(z.string(), z.unknown()).optional(),
  /** What the app answers, for a node that calls one. */
  answer: z
    .strictObject({
      status: z.number(),
      headers: z.record(z.string(), z.string()),
      body: z.json(),
    })
    .default({ status: 200, headers: {}, body: {} }),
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

const code = createCodeRunner();
type Send = NodeTools["http"]["send"];

/** Runs an action on one item, as the engine does. */
async function run(node: AnyNode, settings: unknown, send: Send) {
  if (!node.run) throw new Error(`${node.type} has no run function`);
  const notHere = () => {
    throw new Error("This shared test has no such tool yet. Add it here.");
  };
  const result: NodeResult<unknown> = await node.run({
    items: inputItems([{ input: node.input.parse(settings), key: "key-1" }]),
    connection: node.connection
      ? { id: "connection-1", app: node.connection.app, secrets: {} }
      : null,
    tools: {
      http: { send },
      code,
      files: { read: notHere, save: notHere },
      memory: { seen: async () => new Set() },
    },
    resumed: null,
  });
  return result;
}

/** The error of a run, whether the node threw it or gave it to its item. */
async function errorOf(running: ReturnType<typeof run>): Promise<unknown> {
  const result = await running.catch((error: unknown) => ({ error }));
  if ("error" in result) return result.error;
  if (result.outcome) return null;
  return result.items.flatMap((item) => ("error" in item ? item.error : []))[0];
}

// A folder can hold several versions. The example is for the newest one.
const newest = nodes.all.filter(
  (node) =>
    !nodes.all.some(
      ({ type, version }) => type === node.type && version > node.version,
    ),
);

describe.each(newest.map((node) => [node.type, node] as const))(
  "%s",
  (_type, node) => {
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
      test("says what to do when nobody knows whether it was sent", () => {
        expect(["resend", "ask"]).toContain(node.ifUnsure);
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
        const { settings, output, answer } = await exampleOf(node);
        const result = await run(node, settings, async () => answer);
        if (result.outcome) return;

        const [item] = result.items;
        if (!item || !("data" in item)) throw new Error("It gave no item");
        expect(item.data).toEqual(output);
        expect(node.output.parse(item.data)).toEqual(item.data);

        const ways =
          typeof node.branches === "function"
            ? node.branches(settings as Parameters<typeof node.branches>[0])
            : node.branches;
        expect(ways ?? [null]).toContain(item.branch);
      });

      test("errors keep the kind that tells the engine what to do", async () => {
        const { settings, answer, fails } = await exampleOf(node);
        const kindOf = async (running: ReturnType<typeof run>) =>
          failureOf(await errorOf(running), node.sideEffect).kind;

        if (fails) {
          const failing = run(node, fails.settings, async () => answer);
          expect(await kindOf(failing)).toBe(fails.kind);
        }

        let calls = 0;
        const throwing = (error: NodeError) =>
          run(node, settings, async () => {
            calls++;
            throw error;
          });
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
  },
);

test("Condition and Switch compare in the same way", () => {
  const copyIn = (type: string) =>
    readFileSync(`packages/nodes/${type}/compare.ts`, "utf8");
  expect(copyIn("switch")).toBe(copyIn("condition"));
});
