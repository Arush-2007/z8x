import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

/**
 * What can go wrong with a call: the host is busy, refuses it, closes the
 * connection, never answers, or stops in the middle of its answer.
 */
export type Fault = "busy" | "refused" | "cut" | "silent" | "half";

/** A file host that behaves like S3 for the calls we make. */
export async function fakeS3({ keysPerPage = 1_000 } = {}) {
  const files = new Map<string, { contentType?: string; data: Buffer }>();
  let faults: Fault[] = [];
  let calls = 0;

  const server = createServer(async (request, response) => {
    calls += 1;
    const fault = faults.shift();
    if (fault === "cut") return request.socket.destroy();
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk);
    const { pathname, searchParams } = new URL(request.url ?? "", "http://s3");
    const answer = (status: number, body: string | Buffer = "") => {
      response.writeHead(status, { "content-type": "application/xml" });
      response.end(body);
    };
    const problem = (status: number, code: string) =>
      answer(status, `<Error><Code>${code}</Code></Error>`);

    if (!request.headers.authorization) return problem(403, "AccessDenied");
    if (fault === "busy") return problem(503, "SlowDown");
    if (fault === "refused") return problem(403, "AccessDenied");
    if (fault === "silent") return;
    if (fault === "half") {
      response.writeHead(200, { "content-length": "1000" });
      return response.write("half");
    }
    const [, bucket, ...parts] = pathname.split("/").map(decodeURIComponent);
    if (bucket !== "files") return problem(404, "NoSuchBucket");
    const key = parts.join("/");
    if (request.method === "GET" && searchParams.get("list-type") === "2") {
      const after = searchParams.get("continuation-token") ?? "";
      const found = [...files.keys()]
        .sort()
        .filter((name) => name.startsWith(searchParams.get("prefix") ?? ""))
        .filter((name) => name > after);
      const page = found.slice(0, keysPerPage);
      const isLast = page.length === found.length;
      return answer(
        200,
        `<ListBucketResult>${page.map((name) => `<Contents><Key>${name}</Key></Contents>`).join("")}<IsTruncated>${!isLast}</IsTruncated>${isLast ? "" : `<NextContinuationToken>${page.at(-1)}</NextContinuationToken>`}</ListBucketResult>`,
      );
    }
    if (request.method === "PUT") {
      files.set(key, {
        contentType: request.headers["content-type"],
        data: Buffer.concat(chunks),
      });
      return answer(200);
    }
    if (request.method === "DELETE") {
      files.delete(key);
      return answer(204);
    }
    const file = files.get(key);
    return file ? answer(200, file.data) : problem(404, "NoSuchKey");
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return {
    files,
    env: {
      FILES_BUCKET: "files",
      FILES_REGION: "here",
      FILES_ENDPOINT: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
      FILES_KEY_ID: "not-a-real-id",
      FILES_SECRET_KEY: "not-a-real-key",
    },
    /** What happens to the next calls, one each. */
    failNext(...next: Fault[]) {
      faults = next;
      calls = 0;
    },
    /** Since the last `failNext`. */
    calls: () => calls,
    close() {
      server.closeAllConnections();
      server.close();
    },
  };
}
