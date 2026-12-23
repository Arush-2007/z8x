import {
  createServer,
  type IncomingHttpHeaders,
  type RequestListener,
} from "node:http";
import type { AddressInfo } from "node:net";
import { gzipSync } from "node:zlib";
import type { HttpRequest } from "@z8x/core/contracts";
import {
  BusyError,
  NoAnswerError,
  PermanentError,
  SignInExpiredError,
  TemporaryError,
} from "@z8x/core/node-format";
import { describe, expect, onTestFinished, test } from "vitest";
import { isPublicAddress } from "./addresses";
import { callLimit } from "./call-limit";
import { createHttpClient } from "./index";
import { redirectRules } from "./redirect";

const connection = {
  id: "connection-1",
  app: "telegram",
  secrets: { token: "s3cret-token" },
};

/** Starts a server on this machine and returns its address. */
async function serve(listener: RequestListener): Promise<string> {
  const server = createServer(listener);
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  onTestFinished(() => {
    server.closeAllConnections();
    server.close();
  });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

const quiet = { log: () => {} };
const client = createHttpClient({ allowedAddresses: ["127.0.0.1"], ...quiet });
const send = (
  request: Partial<HttpRequest> & { url: string },
  account: typeof connection | null = null,
) => client.send({ method: "GET", ...request }, account);

/** A server that answers with what it received. */
const echo: RequestListener = async (request, response) => {
  let body = "";
  for await (const chunk of request) body += chunk;
  response.setHeader("content-type", "application/json; charset=utf-8");
  response.end(
    JSON.stringify({
      method: request.method,
      url: request.url,
      headers: request.headers,
      body,
    }),
  );
};

describe("sending and reading", () => {
  test("sends JSON, text and bytes, and adds the query", async () => {
    const url = await serve(echo);
    const post = async (body: HttpRequest["body"]) =>
      (await send({ method: "POST", url: `${url}/a?b=1`, body })).body;

    expect(await post({ n: 1 })).toMatchObject({
      method: "POST",
      body: '{"n":1}',
      headers: { "content-type": "application/json" },
    });
    expect(await post("hello")).toMatchObject({
      body: "hello",
      headers: { "content-type": "text/plain;charset=UTF-8" },
    });
    expect(await post(new TextEncoder().encode("raw"))).toMatchObject({
      body: "raw",
    });
    expect(
      (await send({ url: `${url}/a?b=1`, query: { c: "x & y" } })).body,
    ).toMatchObject({ method: "GET", url: "/a?b=1&c=x+%26+y", body: "" });
  });

  test("returns the answers whose meaning only the node knows", async () => {
    const url = await serve((request, response) => {
      response.statusCode = Number(request.url?.slice(1));
      response.end("why");
    });
    for (const status of [201, 400, 401, 403, 404, 500, 503]) {
      expect(await send({ url: `${url}/${status}` })).toMatchObject({
        status,
        body: "why",
      });
    }
  });

  test("keeps the text of an answer that says it is JSON but is not", async () => {
    const url = await serve((_request, response) => {
      response.setHeader("content-type", "application/json");
      response.end("<html>");
    });
    expect((await send({ url })).body).toBe("<html>");
  });

  test("refuses an address or a header that cannot be sent", async () => {
    for (const url of [
      "",
      "example.com",
      "file:///etc/passwd",
      "https://a:b@example.com",
    ]) {
      await expect(send({ url })).rejects.toThrow(PermanentError);
    }
    const headers = { authorization: "Bearer s3cret\ntoken" };
    const error = await send({ url: "https://example.com", headers }).catch(
      (thrown) => thrown,
    );
    expect(error).toBeInstanceOf(PermanentError);
    expect(error.message).not.toContain("s3cret");
  });
});

describe("answers that mean the same for every app", () => {
  test("429 is busy, with the delay the app asked for", async () => {
    let header: string | undefined;
    const url = await serve((_request, response) => {
      if (header) response.setHeader("retry-after", header);
      response.writeHead(429).end();
    });
    const delay = async (value?: string) => {
      header = value;
      const error = await send({ url }).catch((thrown) => thrown);
      expect(error).toBeInstanceOf(BusyError);
      return error.retryAfterMs;
    };
    expect(await delay("7")).toBe(7_000);
    expect(await delay()).toBe(30_000);
    expect(await delay("nonsense")).toBe(30_000);
    expect(await delay("99999999")).toBe(3_600_000);
    const inAMinute = await delay(new Date(Date.now() + 60_000).toUTCString());
    expect(inAMinute).toBeGreaterThan(55_000);
    expect(inAMinute).toBeLessThanOrEqual(60_000);
  });

  test("401 is an expired sign-in only when there is a sign-in", async () => {
    const url = await serve((_request, response) => {
      response.writeHead(401).end();
    });
    await expect(send({ url }, connection)).rejects.toThrow(SignInExpiredError);
    expect((await send({ url })).status).toBe(401);
  });
});

describe("when no answer arrives", () => {
  test("a slow or broken answer may have been received", async () => {
    const slow = await serve(() => {});
    await expect(send({ url: slow, timeoutMs: 50 })).rejects.toThrow(
      "did not answer in time",
    );
    const broken = await serve((request) => request.socket.destroy());
    await expect(send({ url: broken })).rejects.toThrow(NoAnswerError);
  });

  test("the time limit also covers the body", async () => {
    const url = await serve((_request, response) => {
      response.write("start");
    });
    await expect(send({ url, timeoutMs: 100 })).rejects.toThrow(NoAnswerError);
  });

  test("a server that cannot be reached has certainly received nothing", async () => {
    const taken = createServer();
    await new Promise<void>((done) => taken.listen(0, "127.0.0.1", done));
    const { port } = taken.address() as AddressInfo;
    await new Promise((done) => taken.close(done));
    await expect(
      send({ method: "POST", url: `http://127.0.0.1:${port}` }),
    ).rejects.toThrow(TemporaryError);
  });
});

describe("the size limit", () => {
  const sixMegabytes = Buffer.alloc(6 * 1024 * 1024, "a");

  test("counts the bytes after unpacking", async () => {
    const url = await serve((request, response) => {
      if (request.url === "/packed") {
        response.setHeader("content-encoding", "gzip");
        response.end(gzipSync(sixMegabytes));
      } else {
        response.end(sixMegabytes);
      }
    });
    await expect(send({ url })).rejects.toThrow("more than 5 MB");
    await expect(send({ url: `${url}/packed` })).rejects.toThrow(
      "more than 5 MB",
    );
  });
});

describe("internal addresses", () => {
  test.for([
    "127.0.0.1",
    "10.1.2.3",
    "172.16.0.1",
    "192.168.1.1",
    "100.64.0.1",
    "169.254.169.254", // AWS metadata
    "0.0.0.0",
    "255.255.255.255",
    "::1",
    "::",
    "::ffff:127.0.0.1",
    "::ffff:a9fe:a9fe",
    "64:ff9b::a9fe:a9fe",
    "2002:7f00:1::",
    "fd00:ec2::254", // AWS metadata
    "fe80::1",
    "not an address",
  ])("%s is internal", (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });

  test.for(["8.8.8.8", "172.32.0.1", "2001:4860:4860::8888"])(
    "%s is public",
    (address) => {
      expect(isPublicAddress(address)).toBe(true);
    },
  );

  const strict = createHttpClient(quiet);

  test.for([
    "http://127.0.0.1",
    "http://2130706433", // 127.0.0.1 as one number
    "http://0x7f.1",
    "http://169.254.169.254/latest/meta-data/",
    "http://[::1]",
    "http://[::ffff:169.254.169.254]",
    "http://localhost", // a name that leads to one
  ])("%s is refused", async (url) => {
    await expect(strict.send({ method: "GET", url }, null)).rejects.toThrow(
      "internal address",
    );
  });

  test("a redirect to one is refused", async () => {
    const url = await serve((_request, response) => {
      const location = "http://169.254.169.254/latest/meta-data/";
      response.writeHead(302, { location }).end();
    });
    await expect(send({ url })).rejects.toThrow("internal address");
  });
});

describe("redirects", () => {
  /** Two servers. The first sends everything on to the second. */
  async function pair(status: number, answer: RequestListener = echo) {
    const second = await serve(answer);
    const first = await serve((_request, response) => {
      response.writeHead(status, { location: `${second}/next` }).end();
    });
    return first;
  }
  const post = (url: string) =>
    send({
      method: "POST",
      url,
      headers: { "x-api-key": "s3cret", authorization: "s3cret" },
      body: { n: 1 },
    });

  test("302 fetches the result, and 307 sends the same thing again", async () => {
    expect((await post(await pair(302))).body).toMatchObject({
      method: "GET",
      url: "/next",
      body: "",
    });
    expect((await post(await pair(307))).body).toMatchObject({
      method: "POST",
      body: '{"n":1}',
    });
  });

  test.for([
    ["POST", 301, "GET"],
    ["POST", 302, "GET"],
    ["POST", 303, "GET"],
    ["PUT", 301, "PUT"],
    ["PUT", 302, "PUT"],
    ["PUT", 303, "GET"],
    ["PATCH", 301, "PATCH"],
    ["PATCH", 302, "PATCH"],
    ["PATCH", 303, "GET"],
    ["DELETE", 301, "DELETE"],
    ["DELETE", 302, "DELETE"],
    ["DELETE", 303, "GET"],
  ] as const)(
    "a %s that gets a %d goes on as a %s",
    async ([method, status, next]) => {
      const url = await pair(status);
      const { body } = await send({ method, url, body: { n: 1 } });
      expect(body).toMatchObject({
        method: next,
        body: next === "GET" ? "" : '{"n":1}',
      });
    },
  );

  test("a move to a secure connection sends the same thing again", () => {
    const rules = (from: string, to: string) =>
      redirectRules("POST", 301, new URL(from), new URL(to));
    const from = "http://app.com/orders?a=1";

    expect(rules(from, "https://app.com/orders?a=1")).toEqual({
      fetchesResult: false,
      keepsHeaders: true,
    });
    expect(rules(from, "https://app.com/done")).toEqual({
      fetchesResult: true,
      keepsHeaders: true,
    });
    for (const elsewhere of [
      "https://other.com/orders?a=1",
      "https://app.com:8443/orders?a=1",
    ]) {
      expect(rules(from, elsewhere)).toEqual({
        fetchesResult: true,
        keepsHeaders: false,
      });
    }
    // The other way round, the headers would travel in the open.
    expect(
      rules("https://app.com/orders", "http://app.com/orders").keepsHeaders,
    ).toBe(false);
  });

  test("headers that may hold a secret do not go to another server", async () => {
    const { body } = await post(await pair(307));
    expect(JSON.stringify(body)).not.toContain("s3cret");
  });

  test("a loop ends", async () => {
    const url = await serve((_request, response) => {
      response.writeHead(302, { location: "/" }).end();
    });
    await expect(send({ url })).rejects.toThrow("more than 5 times");
  });

  test("a problem after the thing was done never causes a second sending", async () => {
    const busy = await pair(302, (_request, response) => {
      response.writeHead(429).end();
    });
    await expect(post(busy)).rejects.toThrow(NoAnswerError);
    await expect(send({ url: busy })).rejects.toThrow(BusyError);
  });
});

describe("calls per connected account", () => {
  test("counts each account over the last minute", () => {
    let now = 0;
    const count = callLimit(() => now);
    const google = { ...connection, id: "a", app: "google" };
    for (let call = 0; call < 60; call++) {
      now += 100;
      count(google);
    }
    expect(() => count(google)).toThrow(BusyError);
    // Another account, and an app with a name like a built-in one, still work.
    count({ ...google, id: "b" });
    count({ ...google, id: "c", app: "constructor" });

    // The oldest call was at 100, so its place is free a minute later.
    now = 60_100;
    count(google);
    expect(() => count(google)).toThrow(
      expect.objectContaining({ retryAfterMs: 100 }),
    );
  });

  test("counts reads and writes apart, and all accounts of the app together", () => {
    const count = callLimit(() => 0);
    const google = (id: string) => ({ ...connection, id, app: "google" });
    const times = (many: number, call: () => void) => {
      for (let n = 0; n < many; n++) call();
    };
    times(60, () => count(google("a"), { isRead: true }));
    expect(() => count(google("a"), { isRead: true })).toThrow("60 reads");
    times(60, () => count(google("a")));
    expect(() => count(google("a"))).toThrow("60 writes");

    for (const id of ["b", "c", "d", "e"]) {
      times(60, () => count(google(id), { isRead: true }));
    }
    expect(() => count(google("f"), { isRead: true })).toThrow("300 reads");
    count(google("f"));
    count({ ...connection, id: "g", app: "telegram" }, { isRead: true });
  });

  test("looks at watched resources use half of an account's reads", () => {
    let now = 0;
    const count = callLimit(() => now);
    const google = { ...connection, id: "a", app: "google" };
    const look = () => count(google, { isRead: true, isCheck: true });
    for (let call = 0; call < 30; call++) look();
    expect(look).toThrow(BusyError);
    // A refused look took no place of the steps.
    for (let call = 0; call < 30; call++) count(google, { isRead: true });
    expect(() => count(google, { isRead: true })).toThrow(BusyError);
    now = 60_000;
    look();
  });

  test("a POST that only reads counts as a read", async () => {
    const url = await serve((_request, response) => {
      response.end();
    });
    const google = { ...connection, id: "mixed", app: "google" };
    const read = { method: "POST", url, onlyReads: true } as const;
    for (let call = 0; call < 60; call++) await send({ url }, google);
    await expect(send(read, google)).rejects.toThrow("60 reads");
    await send({ ...read, onlyReads: false }, google);
  });

  test("a call over the limit is not sent", async () => {
    let received = 0;
    const url = await serve((_request, response) => {
      received++;
      response.end();
    });
    const google = { ...connection, id: "full", app: "google" };
    for (let call = 0; call < 60; call++) await send({ url }, google);
    await expect(send({ url }, google)).rejects.toThrow(BusyError);
    expect(received).toBe(60);
    await send({ url });
  });
});

describe("a login for any web address", () => {
  const KEY = "s3cret-key";
  const login = (secrets: Record<string, string>) => ({
    id: "web-1",
    app: "web-login",
    secrets,
  });
  const bearer = login({ kind: "bearer", token: KEY });
  const basic = login({ kind: "basic", username: "asha", password: KEY });
  const header = login({ kind: "header", header: "X-Key", value: KEY });
  const every = [bearer, basic, header];
  /** Other headers of these names do go to another host. */
  const named = ["User-Agent", "Accept", "Content-Type"].map((name) =>
    login({ kind: "header", header: name, value: KEY }),
  );

  /** A server that keeps the headers it got. */
  async function listening(answer: RequestListener = (_, r) => r.end("ok")) {
    const got: IncomingHttpHeaders[] = [];
    const url = await serve((request, response) => {
      got.push(request.headers);
      answer(request, response);
    });
    return { url, got };
  }

  test("is added to the request, over a header of the same name", async () => {
    const { url, got } = await listening();
    for (const each of every) {
      const headers = { "x-key": "typed", Authorization: "typed" };
      await client.send({ method: "GET", url, headers }, each);
    }
    expect(got).toMatchObject([
      { authorization: `Bearer ${KEY}`, "x-key": "typed" },
      { authorization: `Basic ${btoa(`asha:${KEY}`)}`, "x-key": "typed" },
      { authorization: "typed", "x-key": KEY },
    ]);
  });

  test.each([...every, ...named])(
    "never reaches another host ($secrets.kind $secrets.header)",
    async (each) => {
      const second = await listening();
      for (const status of [301, 302, 303, 307, 308]) {
        const first = await serve((_request, response) => {
          response.writeHead(status, { location: second.url }).end();
        });
        await client.send({ method: "POST", url: first, body: "a" }, each);
      }
      expect(second.got).toHaveLength(5);
      const seen = JSON.stringify(second.got);
      expect(seen).not.toContain(KEY);
      expect(seen).not.toContain(btoa(`asha:${KEY}`));
    },
  );

  test("stays with a redirect on the same host", async () => {
    const { url, got } = await listening((request, response) => {
      if (request.url === "/") {
        response.writeHead(307, { location: "/next" });
      }
      response.end();
    });
    await client.send({ method: "GET", url }, header);
    expect(got).toMatchObject([{ "x-key": KEY }, { "x-key": KEY }]);
  });

  test("a 401 says that the login may be wrong, but only from its own host", async () => {
    const refuse: RequestListener = (_request, response) => {
      response.writeHead(401).end("no");
    };
    const { url } = await listening(refuse);
    const refused = client.send({ method: "GET", url }, bearer);
    await expect(refused).rejects.toThrow(SignInExpiredError);
    await expect(refused).rejects.toThrow(
      "did not accept the login. It may be wrong or expired",
    );

    const first = await serve((_request, response) => {
      response.writeHead(302, { location: url }).end();
    });
    expect(
      await client.send({ method: "GET", url: first }, bearer),
    ).toMatchObject({ status: 401, body: "no" });
  });

  test("is taken out of an answer that repeats it", async () => {
    const { url } = await listening((request, response) => {
      const { authorization = "", "x-key": own = "" } = request.headers;
      response.setHeader("x-echo", `${authorization}${own}`);
      response.setHeader("content-type", "application/json");
      response.end(
        JSON.stringify({
          error: `wrong key: ${KEY}`,
          list: [{ [KEY]: 1, header: authorization }],
        }),
      );
    });
    for (const each of every) {
      const answer = await client.send({ method: "GET", url }, each);
      const text = JSON.stringify(answer);
      expect(text).not.toContain(KEY);
      expect(text).not.toContain(btoa(`asha:${KEY}`));
      expect(answer.body).toMatchObject({ error: "wrong key: •••" });
    }
  });

  test("stays out of logs and errors", async () => {
    const lines: string[] = [];
    const logged = createHttpClient({
      allowedAddresses: ["127.0.0.1"],
      log: (line) => lines.push(line),
    });
    const url = await serve((request, response) => {
      if (request.url === "/lost") request.socket.destroy();
      else response.writeHead(401).end();
    });
    const broken = login({
      kind: "header",
      header: "X-Key",
      value: `${KEY}\n₹`,
    });
    for (const [path, each] of [
      ["/lost", bearer],
      ["/refused", basic],
      ["/", broken],
    ] as const) {
      const error = await logged
        .send({ method: "GET", url: `${url}${path}` }, each)
        .catch((error) => error);
      expect(error).toBeInstanceOf(Error);
      expect(`${error.stack} ${error.cause}`).not.toContain(KEY);
    }
    expect(lines.join()).not.toContain(KEY);
  });
});

test("secrets stay out of logs and errors", async () => {
  const lines: string[] = [];
  const logged = createHttpClient({
    allowedAddresses: ["127.0.0.1"],
    log: (line) => lines.push(line),
  });
  const url = await serve((request, response) => {
    if (request.url?.includes("lost")) request.socket.destroy();
    else response.writeHead(request.url?.includes("busy") ? 429 : 401).end();
  });
  const { token } = connection.secrets;
  const errors: string[] = [];
  for (const path of ["lost", "busy", "expired"]) {
    await logged
      .send(
        {
          method: "POST",
          url: `${url}/bot${token}/${path}?key=${token}`,
          headers: { authorization: `Bearer ${token}` },
          body: { token },
        },
        connection,
      )
      .catch((error) => errors.push(`${error.stack} ${error.cause}`));
  }
  expect(errors).toHaveLength(3);
  expect(lines).toHaveLength(3);
  expect(lines[1]).toMatch(/^POST 127\.0\.0\.1:\d+ 429 \d+ms$/);
  expect([...lines, ...errors].join()).not.toContain(token);
});
