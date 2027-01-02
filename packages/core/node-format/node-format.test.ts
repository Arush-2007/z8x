import { expect, expectTypeOf, test } from "vitest";
import type { HttpClient } from "../contracts";
import {
  BusyError,
  type CheckResult,
  type Connection,
  defineNode,
  describeNodes,
  failureOf,
  inputItems,
  merge,
  NoAnswerError,
  type NodeTools,
  nodeList,
  PermanentError,
  SignInExpiredError,
  shown,
  TemporaryError,
  z,
} from "./index";

test("each kind of error is handled in its own way", () => {
  expect(failureOf(new BusyError("slow down", 500), "write")).toEqual({
    kind: "busy",
    retryAfterMs: 500,
  });
  expect(failureOf(new SignInExpiredError(""), "write").kind).toBe(
    "sign-in-expired",
  );
  expect(failureOf(new TemporaryError(""), "write").kind).toBe("temporary");
  expect(failureOf(new PermanentError(""), "read").kind).toBe("permanent");
  expect(failureOf(new TypeError("a bug"), "read").kind).toBe("permanent");
});

test("a timeout is temporary, except on a write, where the outcome is unknown", async () => {
  const timeout = await new Promise((resolve) => {
    const signal = AbortSignal.timeout(1);
    signal.addEventListener("abort", () => resolve(signal.reason));
  });
  for (const error of [new NoAnswerError(""), timeout]) {
    expect(failureOf(error, "read").kind).toBe("temporary");
    expect(failureOf(error, "paid").kind).toBe("temporary");
    expect(failureOf(error, "write").kind).toBe("unknown");
  }
});

test("items remember where they came from without the node's help", () => {
  const items = inputItems<{ n: number }, { n: number }>(
    [3, 1, 2].map((n) => ({ input: { n }, key: `key-${n}` })),
  );
  const result = items
    .filter((item) => item.input.n > 1)
    .sort((a, b) => a.input.n - b.input.n)
    .map((item) => item.output(item.input));

  expect(result.map(({ data, from }) => [data.n, from])).toEqual([
    [2, [2]],
    [3, [0]],
  ]);
  expect(merge(items, { n: 6 }).from).toEqual([0, 1, 2]);
});

const base = {
  type: "example",
  name: "Example",
  description: "Only for tests",
  icon: "circle",
  input: z.object({ to: z.string() }),
  output: z.object({ id: z.string() }),
};

test("the list finds every version, and refuses a wrong folder or version", () => {
  const make = (version: number) =>
    defineNode({ ...base, version, start: { kind: "manual" } });

  const list = nodeList({ example: [make(2), make(1)] });
  expect(list.find("example", 1)?.version).toBe(1);
  expect(list.find("example", 3)).toBeUndefined();

  expect(() => nodeList({ other: make(1) })).toThrow("They must be the same");
  expect(() => nodeList({ example: [make(1), make(1)] })).toThrow(
    "two nodes with version 1",
  );
  expect(() => make(0)).toThrow("version must be");
});

test("the types refuse a node that breaks the format", () => {
  const node = { ...base, version: 1 };
  const request = {
    method: "GET",
    url: "https://example.com",
    result: {},
  } as const;

  defineNode({
    ...node,
    sideEffect: "write",
    ifUnsure: "ask",
    atOnce: 1,
    request,
  });
  defineNode({
    ...node,
    connection: { app: "mail" },
    sideEffect: "write",
    ifUnsure: "resend",
    run: ({ items, connection }) => {
      expectTypeOf(connection).toEqualTypeOf<Connection>();
      expectTypeOf(items[0]?.input.to).toEqualTypeOf<string | undefined>();
      return {
        items: items.map((item) => item.output({ id: item.key })),
        changed: [{ resource: "sheet:1", place: "A1", value: 1 }],
      };
    },
  });
  defineNode({
    ...node,
    sideEffect: "none",
    run: ({ connection }) => {
      expectTypeOf(connection).toEqualTypeOf<null>();
      return { outcome: "wait", until: new Date(0), remember: ["key"] };
    },
  });

  // @ts-expect-error a node is a request, a run or a start
  defineNode({ ...node, sideEffect: "none" });
  // @ts-expect-error and not two of them
  defineNode({
    ...node,
    sideEffect: "read",
    request,
    run: () => ({ items: [] }),
  });
  // @ts-expect-error a write says what to do when it is unsure
  defineNode({ ...node, sideEffect: "write", request });
  // @ts-expect-error ifUnsure is for writes only
  defineNode({ ...node, sideEffect: "read", ifUnsure: "ask", request });
  // @ts-expect-error a paid step returns its cost
  defineNode({ ...node, sideEffect: "paid", run: () => ({ items: [] }) });
  // @ts-expect-error a trigger has no side effect
  defineNode({ ...node, sideEffect: "none", start: { kind: "manual" } });
});

test("a check reports every change of a row, so each can be compared", () => {
  type Found = CheckResult<{ id: string }>["found"][number];
  const found = { watcherId: "w", key: "row-2", items: [{ id: "2" }] };
  const cell = {
    resource: "google-sheets:1",
    place: "Sheet1!B2",
    value: "paid",
  };

  const row = {
    ...found,
    changes: [cell, { ...cell, place: "Sheet1!C2", value: 500 }],
  } satisfies Found;
  expect(row.changes).toHaveLength(2);

  // @ts-expect-error one value cannot tell a workflow's own change from another
  ({ ...found, change: cell }) satisfies Found;
});

test("the engine must say which connection a node's requests are for", () => {
  type NodeHttp = NodeTools["http"];
  expectTypeOf<HttpClient>().not.toExtend<NodeHttp>();

  const bind = (
    client: HttpClient,
    connection: Connection | null,
  ): NodeHttp => ({
    send: (request) => client.send(request, connection),
  });
  expect(bind).toBeTypeOf("function");
});

test("only a node's own settings can be left unfilled", () => {
  const node = { ...base, version: 1, sideEffect: "none" } as const;
  const run = () => ({ items: [] });

  defineNode({ ...node, run, neverFilled: ["to"] });
  // @ts-expect-error the node has no setting with this name
  defineNode({ ...node, run, neverFilled: ["code"] });
});

test("a description is plain JSON with everything a panel needs", () => {
  const node = defineNode({
    ...base,
    version: 1,
    connection: { app: "mail" },
    input: z
      .object({
        code: z
          .string()
          .meta(shown({ title: "Code", field: { kind: "code" } })),
        tries: z.coerce
          .number()
          .max(5)
          .default(3)
          .meta(
            shown({
              title: "Tries",
              description: "At most 5",
              field: { kind: "number", group: "More" },
            }),
          ),
        other: z.custom<Date>(),
      })
      .describe("The text at the top"),
    output: z.object({ id: z.string().meta(shown({ title: "Id" })) }),
    neverFilled: ["code"],
    start: { kind: "manual" },
  });

  const described = describeNodes(nodeList({ example: node }));
  expect(described).toStrictEqual([
    {
      type: "example",
      version: 1,
      name: "Example",
      description: "Only for tests",
      icon: "circle",
      iconColour: "blue",
      start: "manual",
      connection: { app: "mail" },
      neverFilled: ["code"],
      input: {
        type: "object",
        description: "The text at the top",
        properties: {
          code: { type: "string", title: "Code", field: { kind: "code" } },
          tries: {
            type: "number",
            maximum: 5,
            default: 3,
            title: "Tries",
            description: "At most 5",
            field: { kind: "number", group: "More" },
          },
          other: {},
        },
        required: ["code", "other"],
      },
      output: {
        type: "object",
        properties: { id: { type: "string", title: "Id" } },
        required: ["id"],
        additionalProperties: false,
      },
    },
  ]);
  expect(JSON.parse(JSON.stringify(described))).toStrictEqual(described);
});

test("the types refuse a setting that is described wrongly", () => {
  // @ts-expect-error the key is written wrong
  shown({ titel: "Text", field: { kind: "text" } });
  // @ts-expect-error there is no such kind
  shown({ title: "Text", field: { kind: "colour" } });
  // @ts-expect-error a choice names its options
  shown({ title: "Text", field: { kind: "choice" } });
  // @ts-expect-error only a list has items
  shown({ title: "Text", field: { kind: "text", itemName: "case" } });
  // @ts-expect-error a placeholder belongs in the field
  shown({ title: "Text", placeholder: "Asha", field: { kind: "text" } });
});
