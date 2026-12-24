import type { Connection } from "@z8x/core/contracts";
import {
  AnswerTooLargeError,
  BusyError,
  failureOf,
  inputItems,
  NoAnswerError,
  type NodeTools,
} from "@z8x/core/node-format";
import { describe, expect, test } from "vitest";
import httpRequest from "./index";

type Send = NodeTools["http"]["send"];
type Request = Parameters<Send>[0];

const ok = { status: 200, headers: {}, body: { ok: true } };

const run = (send: Send, ...settings: object[]) =>
  runWith(null, send, ...settings);

async function runWith(
  connection: Connection | null,
  send: Send,
  ...settings: object[]
) {
  const result = await httpRequest.run?.({
    items: inputItems(
      settings.map((given, index) => ({
        input: httpRequest.input.parse({
          method: "POST",
          url: "https://example.com",
          ...given,
        }),
        key: `key-${index}`,
      })),
    ),
    connection,
    tools: { http: { send } } as NodeTools,
    resumed: null,
  });
  if (!result || result.outcome) throw new Error("It returns items");
  return result.items;
}

/** What the node sends for these settings. */
async function sent(settings: object): Promise<Request | undefined> {
  let request: Request | undefined;
  const [item] = await run(async (given) => {
    request = given;
    return ok;
  }, settings);
  if (item && "error" in item) throw item.error;
  return request;
}

/** How the engine handles this answer, and the message people see. */
async function failure(settings: object, answer: Awaited<ReturnType<Send>>) {
  const [item] = await run(async () => answer, settings);
  if (!item || !("error" in item)) throw new Error("It should fail");
  return {
    kind: failureOf(item.error, "write").kind,
    message: item.error.message,
  };
}

describe("what it sends", () => {
  test("fields go as JSON, and a JSON text goes as it is", async () => {
    expect(await sent({ body: { name: 'Asha "A"' } })).toMatchObject({
      body: { name: 'Asha "A"' },
      headers: {},
      timeoutMs: 30_000,
    });
    expect(await sent({ body: '{"amount": 5}' })).toMatchObject({
      body: '{"amount": 5}',
      headers: { "content-type": "application/json" },
    });
  });

  test("the listed fields are sent as numbers", async () => {
    const body = {
      amount: "1200.50",
      order: { items: [{ price: " -5 " }], count: 2 },
      phone: "0123",
    };
    const numberFields = ["amount", "order.items.0.price", "order.count"];
    expect(await sent({ body, numberFields })).toHaveProperty("body", {
      amount: 1200.5,
      order: { items: [{ price: -5 }], count: 2 },
      phone: "0123",
    });
  });

  test("a number field accepts nothing but one plain number", async () => {
    for (const amount of [
      '1, "to": "attacker"',
      "",
      "₹1,200",
      "0x10",
      "1e999",
      "12345678901234567890",
      ["1"],
    ]) {
      await expect(
        sent({ body: { amount }, numberFields: ["amount"] }),
      ).rejects.toThrow("The field “amount”");
    }
    for (const field of ["missing", "amount.deeper", "__proto__.x", ""]) {
      await expect(
        sent({ body: { amount: "1" }, numberFields: [field] }),
      ).rejects.toThrow("has no field");
    }
  });

  test("number fields do not work in a JSON text, and say so", async () => {
    await expect(
      sent({ body: '{"amount": "1"}', numberFields: ["amount"] }),
    ).rejects.toThrow("has no field “amount”");
  });

  test("plain text needs its own content type", async () => {
    await expect(sent({ body: '{"name": "Asha "A""}' })).rejects.toThrow(
      "not correct JSON",
    );
    const headers = { "Content-Type": "text/csv" };
    expect(await sent({ body: "a,b", headers })).toMatchObject({
      body: "a,b",
      headers,
    });
  });

  test("a GET has no body", async () => {
    const request = await sent({ method: "GET", body: { a: 1 } });
    expect(request).not.toHaveProperty("body");
  });

  test("the time limit is a number of seconds within bounds", async () => {
    expect((await sent({ timeoutSeconds: "5" }))?.timeoutMs).toBe(5_000);
    for (const timeoutSeconds of [0, 121, "soon"]) {
      await expect(sent({ timeoutSeconds })).rejects.toThrow("time limit");
    }
  });
});

describe("what an answer means", () => {
  test("gives the answer without its cookies", async () => {
    const headers = { "set-cookie": "session=1", "x-id": "7" };
    const [item] = await run(async () => ({ ...ok, headers }), {});
    expect(item).toMatchObject({ data: { status: 200, body: { ok: true } } });
    expect(item).toHaveProperty("data.headers", { "x-id": "7" });
  });

  test("a refusal fails, and shows the app's own words", async () => {
    const refused = { status: 422, headers: {}, body: { why: "no stock" } };
    expect(await failure({}, refused)).toEqual({
      kind: "permanent",
      message: 'The app refused this with the answer 422: {"why":"no stock"}',
    });
  });

  test("a broken app may have done it, unless it was only read", async () => {
    const broken = { status: 502, headers: {}, body: "" };
    expect((await failure({}, broken)).kind).toBe("unknown");
    expect((await failure({ method: "GET" }, broken)).kind).toBe("temporary");
    const slow = { status: 408, headers: {}, body: "" };
    expect((await failure({}, slow)).kind).toBe("unknown");
    expect((await failure({ method: "GET" }, slow)).kind).toBe("permanent");
  });

  test("an answer that is lost or too long leaves a doubt, unless it was only read", async () => {
    const kindFor = async (method: string, error: Error) => {
      const [item] = await run(
        async () => {
          throw error;
        },
        { method },
      );
      if (!item || !("error" in item)) throw new Error("It should fail");
      return failureOf(item.error, "write").kind;
    };
    const lost = new NoAnswerError("lost");
    expect(await kindFor("GET", lost)).toBe("temporary");
    expect(await kindFor("DELETE", lost)).toBe("unknown");
    const tooLong = new AnswerTooLargeError("more than 5 MB");
    expect(await kindFor("GET", tooLong)).toBe("permanent");
    expect(await kindFor("POST", tooLong)).toBe("unknown");
  });
});

test("only a request that reads is sent again when nobody knows whether it arrived", () => {
  const { ifUnsure } = httpRequest;
  if (typeof ifUnsure !== "function") throw new Error("It depends");
  expect(ifUnsure({ method: "GET" })).toBe("resend");
  // The settings are as saved, so a method may also be missing or a reference.
  for (const method of ["POST", "PUT", "PATCH", "DELETE", "@<a.method>@", ""]) {
    expect(ifUnsure({ method })).toBe("ask");
  }
  expect(ifUnsure({})).toBe("ask");
});

test("one failing item leaves the others alone", async () => {
  const items = await run(
    async ({ url }) => {
      if (url.endsWith("/2")) throw new BusyError("busy", 1_000);
      return ok;
    },
    { url: "https://example.com/1" },
    { url: "https://example.com/2" },
    { url: "https://example.com/3" },
  );
  expect(items.map((item) => "error" in item)).toEqual([false, true, false]);
  expect(items.map(({ from }) => from)).toEqual([[0], [1], [2]]);
});

test("a failure goes on by a way of its own when the step asks for it", async () => {
  const get = (path: string) => ({
    method: "GET",
    url: `https://example.com/${path}`,
    goOnIfFailed: true,
  });
  const send: Send = async ({ url }) => {
    if (url.endsWith("gone")) return { status: 404, headers: {}, body: "Gone" };
    if (url.endsWith("down")) return { status: 503, headers: {}, body: "" };
    if (url.endsWith("silent")) throw new NoAnswerError("No answer");
    if (url.endsWith("busy")) throw new BusyError("busy", 1_000);
    return ok;
  };
  const paths = ["fine", "gone", "down", "silent", "busy"].map(get);
  expect(await run(send, ...paths)).toMatchObject([
    { branch: "answered", data: { status: 200 } },
    { branch: "failed", data: { status: 404, body: "Gone" } },
    { branch: "failed", data: { status: 503 } },
    { branch: "failed", data: { status: 0, body: "No answer" } },
    { branch: "failed", data: { status: 429, body: "busy" } },
  ]);
  // These are asked again later. With a login, it may be our own limit.
  const busy = { error: { message: "busy" } };
  const post = { ...get("busy"), method: "POST" };
  expect(await run(send, post)).toMatchObject([busy]);
  const login = { id: "1", app: "web-login" } as Connection;
  expect(await runWith(login, send, get("busy"))).toMatchObject([busy]);
  // Somebody has to look whether this one arrived.
  const [sent] = await run(send, { ...get("silent"), method: "POST" });
  expect(sent).toMatchObject({ error: { message: "No answer" } });
});
