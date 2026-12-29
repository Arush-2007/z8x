import type { JsonObject } from "@z8x/core/contracts";
import {
  defineNode,
  merge,
  NodeError,
  type NodeTools,
  nodeList,
  PermanentError,
  z,
} from "@z8x/core/node-format";

export interface NodeOptions {
  /** Stands for a deploy that changed the code: cheap nodes turn their items around. */
  turnedAround?: boolean;
  /** What the node `slow` waits for before it sends. */
  beforeSlowSends?: () => Promise<void>;
  /** What `two-parts` and `two-parts-open` do between their two requests. */
  halfway?: (tools: NodeTools) => Promise<void>;
}

/** What only a screen needs. */
const picture = { description: "Only for tests", icon: "circle" };

const number = z.object({ n: z.coerce.number() });

/** Small nodes for the engine's tests. Everything they send goes to `http`. */
export function testNodes({
  turnedAround = false,
  beforeSlowSends = async () => {},
  halfway = async () => {},
}: NodeOptions = {}) {
  const ordered = <Item>(items: Item[]) =>
    turnedAround ? items.toReversed() : items;

  type IfUnsure = "ask" | "resend";
  const send = (
    type: string,
    ifUnsure: IfUnsure | ((settings: JsonObject) => IfUnsure),
    atOnce?: number,
  ) =>
    defineNode({
      type,
      version: 1,
      name: type,
      ...picture,
      input: number,
      output: z.object({ n: z.number(), sent: z.boolean() }),
      sideEffect: "write",
      ifUnsure,
      atOnce,
      run: async ({ items, tools }) => ({
        items: await Promise.all(
          items.map(async (item) => {
            try {
              await tools.http.send({
                method: "POST",
                url: `https://outside.test/${type}`,
                body: { key: item.key, n: item.input.n },
              });
              return item.output({ n: item.input.n, sent: true });
            } catch (error) {
              return item.fail(error as never);
            }
          }),
        ),
      }),
    });

  /** Asks for each item. With ways out, one that is refused leaves by `shut`. */
  const door = (
    type: string,
    kind:
      | { sideEffect: "read" }
      | {
          sideEffect: "write";
          ifUnsure: "resend";
        },
  ) =>
    defineNode({
      type,
      version: 1,
      name: type,
      ...picture,
      input: number.extend({ isDivided: z.boolean() }),
      output: number,
      branches: ({ isDivided }) => (isDivided ? ["open", "shut"] : []),
      ...kind,
      run: async ({ items, tools }) => ({
        items: await Promise.all(
          items.map(async (item) => {
            const { n, isDivided } = item.input;
            const by = (branch: string) => (isDivided ? { branch } : {});
            try {
              await tools.http.send({
                method: "POST",
                url: `https://outside.test/${type}`,
                body: { n },
              });
              return item.output({ n }, by("open"));
            } catch (error) {
              return isDivided && error instanceof PermanentError
                ? item.output({ n }, by("shut"))
                : item.fail(error as never);
            }
          }),
        ),
      }),
    });

  /** Sends two requests, and nobody may send the first one again. */
  const inTwoParts = (type: string, connection?: { app: string }) =>
    defineNode({
      type,
      version: 1,
      name: type,
      ...picture,
      connection,
      input: number,
      output: number,
      sideEffect: "write",
      ifUnsure: "ask",
      run: async ({ items, tools }) => {
        const post = (part: string) =>
          tools.http.send({
            method: "POST",
            url: `https://outside.test/${part}`,
          });
        try {
          await post("first");
          await halfway(tools);
          await post("second");
          return { items: items.map((item) => item.output(item.input)) };
        } catch (error) {
          if (!(error instanceof NodeError)) throw error;
          return { items: items.map((item) => item.fail(error)) };
        }
      },
    });

  return nodeList({
    who: defineNode({
      type: "who",
      version: 1,
      name: "Who",
      ...picture,
      input: z.object({}),
      output: z.object({ id: z.string() }),
      sideEffect: "none",
      run: async ({ items, tools }) => ({
        items: items.map((item) => item.output({ id: tools.stepId })),
      }),
    }),
    "door-read": door("door-read", { sideEffect: "read" }),
    "door-write": door("door-write", {
      sideEffect: "write",
      ifUnsure: "resend",
    }),
    "two-parts": inTwoParts("two-parts", { app: "example" }),
    "two-parts-open": inTwoParts("two-parts-open"),
    begin: defineNode({
      type: "begin",
      version: 1,
      name: "Begin",
      ...picture,
      input: z.object({}),
      output: number,
      items: "many",
      start: { kind: "manual" },
    }),
    pass: defineNode({
      type: "pass",
      version: 1,
      name: "Pass",
      ...picture,
      input: number,
      output: number,
      sideEffect: "none",
      run: ({ items }) => ({
        items: ordered(items).map((item) => item.output(item.input)),
      }),
    }),
    sort: defineNode({
      type: "sort",
      version: 1,
      name: "Even or odd",
      ...picture,
      input: number,
      output: number,
      branches: ["even", "odd"],
      sideEffect: "none",
      run: ({ items }) => ({
        items: ordered(items).map((item) =>
          item.output(item.input, {
            // Changed code also sends every item the other way.
            branch: (item.input.n % 2 === 0) !== turnedAround ? "even" : "odd",
          }),
        ),
      }),
    }),
    gate: defineNode({
      type: "gate",
      version: 1,
      name: "One way out, or two",
      ...picture,
      input: number.extend({ isDivided: z.boolean() }),
      output: number,
      branches: ({ isDivided }) => (isDivided ? ["open", "shut"] : []),
      sideEffect: "none",
      run: ({ items }) => ({
        items: ordered(items).map((item) =>
          item.output(
            { n: item.input.n },
            item.input.isDivided ? { branch: "open" } : {},
          ),
        ),
      }),
    }),
    sum: defineNode({
      type: "sum",
      version: 1,
      name: "Sum",
      ...picture,
      input: number,
      output: number,
      items: "merged",
      sideEffect: "none",
      run: ({ items }) => ({
        items: [
          merge(items, {
            n: items.reduce((all, { input }) => all + input.n, 0),
          }),
        ],
      }),
    }),
    /** Gives this many rows, each with some text to make it heavier. */
    rows: defineNode({
      type: "rows",
      version: 1,
      name: "Rows",
      ...picture,
      input: z.object({ count: z.coerce.number(), size: z.coerce.number() }),
      output: z.object({ n: z.number(), text: z.string() }),
      items: "many",
      sideEffect: "read",
      run: async ({ items, tools }) => {
        await tools.http.send({
          method: "GET",
          url: "https://outside.test/rows",
        });
        return {
          items: items.flatMap((item) =>
            ordered(
              Array.from({ length: item.input.count }, (_, n) =>
                item.output({ n, text: "x".repeat(item.input.size) }),
              ),
            ),
          ),
        };
      },
    }),
    think: defineNode({
      type: "think",
      version: 1,
      name: "Think",
      ...picture,
      input: number,
      output: number,
      sideEffect: "paid",
      run: async ({ items, tools }) => {
        await tools.http.send({
          method: "POST",
          url: "https://outside.test/think",
        });
        return {
          items: items.map((item) => item.output(item.input)),
          costUsd: 0.25,
        };
      },
    }),
    /** Remembers what it sent, and says what it changed. */
    write: defineNode({
      type: "write",
      version: 1,
      name: "Write",
      ...picture,
      input: number,
      output: number,
      sideEffect: "write",
      ifUnsure: "ask",
      run: ({ items }) => ({
        items: items.map((item) => item.output(item.input)),
        remember: items.map(({ input }) => `seen ${input.n}`),
        changed: items.map(({ input }) => ({
          resource: "sheet:1",
          place: `A${input.n}`,
          value: input.n === 0 ? null : input.n,
        })),
      }),
    }),
    halt: defineNode({
      type: "halt",
      version: 1,
      name: "Halt",
      ...picture,
      input: z.object({ outcome: z.string() }),
      output: number,
      sideEffect: "none",
      run: ({ items }) => {
        switch (items[0]?.input.outcome) {
          case "wait":
            return { outcome: "wait", until: new Date("soon") };
          case "ask":
            return { outcome: "ask", content: "?", expiresAt: new Date() };
          case "split":
            return { outcome: "split", items: [] };
          case "break":
            throw new TypeError("a mistake in the node");
          default:
            return { outcome: "stop" };
        }
      },
    }),
    split: defineNode({
      type: "split",
      version: 1,
      name: "Split",
      ...picture,
      input: number,
      output: number,
      sideEffect: "none",
      splits: true,
      run: ({ items }) => ({
        outcome: "split",
        items: ordered(items).map((item) => item.output(item.input)),
      }),
    }),
    signed: defineNode({
      type: "signed",
      version: 1,
      name: "Signed",
      ...picture,
      connection: { app: "example" },
      input: number,
      output: z.object({ token: z.string() }),
      sideEffect: "read",
      run: async ({ items, connection, tools }) => {
        await tools.http.send({
          method: "GET",
          url: "https://outside.test/me",
        });
        return {
          items: items.map((item) =>
            item.output({ token: connection.secrets.token ?? "" }),
          ),
        };
      },
    }),
    /** Gives the token of its login, if one was chosen. */
    "maybe-signed": defineNode({
      type: "maybe-signed",
      version: 1,
      name: "Maybe signed",
      ...picture,
      connection: { app: "example", optional: true },
      input: number,
      output: z.object({ token: z.string() }),
      sideEffect: "read",
      run: async ({ items, connection }) => ({
        items: items.map((item) =>
          item.output({ token: connection?.secrets.token ?? "none" }),
        ),
      }),
    }),
    request: defineNode({
      type: "request",
      version: 1,
      name: "Request",
      ...picture,
      connection: { app: "example" },
      input: z.object({ to: z.string(), n: z.coerce.number() }),
      output: z.object({ id: z.number(), text: z.string() }),
      sideEffect: "write",
      ifUnsure: "ask",
      request: {
        method: "POST",
        url: "https://outside.test/bot@<connection.token>@/to/@<input.to>@",
        headers: { "Idempotency-Key": "@<item.key>@" },
        body: { n: "@<input.n>@", text: "Number @<input.n>@" },
        result: {
          id: "@<response.body.id>@",
          text: "Sent as @<response.body.id>@",
        },
      },
    }),
    /** Pays for each item, and says which ones failed. */
    "think-each": defineNode({
      type: "think-each",
      version: 1,
      name: "Think about each",
      ...picture,
      input: number,
      output: number,
      sideEffect: "paid",
      run: async ({ items, tools }) => {
        let costUsd = 0;
        const results = await Promise.all(
          items.map(async (item) => {
            try {
              await tools.http.send({
                method: "POST",
                url: "https://outside.test/think",
                body: item.input,
              });
              costUsd += 0.01;
              return item.output(item.input);
            } catch (error) {
              return item.fail(error as never);
            }
          }),
        );
        return { items: results, costUsd };
      },
    }),
    /** The most natural way to write a node: no `catch` for each item. */
    careless: defineNode({
      type: "careless",
      version: 1,
      name: "Careless",
      ...picture,
      input: number,
      output: number,
      sideEffect: "write",
      ifUnsure: "ask",
      run: async ({ items, tools }) => ({
        items: await Promise.all(
          items.map(async (item) => {
            const { body } = await tools.http.send({
              method: "POST",
              url: "https://outside.test/careless",
              body: item.input,
            });
            if (body) throw new TypeError("a mistake in the node");
            return item.output(item.input);
          }),
        ),
      }),
    }),
    /** Throws, and only then sends. */
    late: defineNode({
      type: "late",
      version: 1,
      name: "Late",
      ...picture,
      input: number,
      output: number,
      sideEffect: "write",
      ifUnsure: "ask",
      run: async ({ tools }) => {
        setTimeout(() => {
          tools.http
            .send({ method: "POST", url: "https://outside.test/late" })
            .catch(() => {});
        }, 20);
        throw new TypeError("a mistake in the node");
      },
    }),
    /** Takes its time before it sends. */
    slow: defineNode({
      type: "slow",
      version: 1,
      name: "Slow",
      ...picture,
      input: number,
      output: number,
      sideEffect: "write",
      ifUnsure: "ask",
      run: async ({ items, tools }) => {
        await beforeSlowSends();
        for (const { input } of items) {
          await tools.http.send({
            method: "POST",
            url: "https://outside.test/slow",
            body: input,
          });
        }
        return { items: items.map((item) => item.output(item.input)) };
      },
    }),
    ask: send("ask", "ask"),
    safe: send("safe", "resend"),
    /** Its settings say whether sending twice is harmless. */
    either: send("either", ({ reads }) => (reads === "yes" ? "resend" : "ask")),
    "one-by-one": send("one-by-one", "ask", 1),
  });
}
