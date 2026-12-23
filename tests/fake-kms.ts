import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

export const KEY_ARN =
  "arn:aws:kms:ap-south-1:111122223333:key/00000000-0000-0000-0000-000000000000";

/**
 * A key service that behaves like AWS KMS for the two calls we make. It keeps the
 * locked keys itself, instead of encrypting them. The AWS client finds it through
 * the variables in `env`.
 */
export async function fakeKms(port = 0) {
  const locked = new Map<string, { key: string; context: string }>();
  const calls: string[] = [];
  let failure: { name: string; only?: string } | null = null;

  const server = createServer(async (request, response) => {
    const target = String(request.headers["x-amz-target"]).split(".")[1] ?? "";
    let text = "";
    for await (const chunk of request) text += chunk;
    const asked = JSON.parse(text);
    const context = JSON.stringify(asked.EncryptionContext);
    calls.push(`${target} ${context}`);
    const answer = (status: number, body: object) => {
      response.writeHead(status, {
        "content-type": "application/x-amz-json-1.1",
      });
      response.end(JSON.stringify(body));
    };
    if (failure && (failure.only ?? target) === target) {
      return answer(400, { __type: failure.name });
    }
    if (target === "GenerateDataKey") {
      const key = randomBytes(32).toString("base64");
      const blob = randomBytes(48).toString("base64");
      locked.set(blob, { key, context });
      return answer(200, {
        Plaintext: key,
        CiphertextBlob: blob,
        KeyId: asked.KeyId,
      });
    }
    const found = locked.get(asked.CiphertextBlob);
    return found?.context === context
      ? answer(200, { Plaintext: found.key, KeyId: asked.KeyId })
      : answer(400, { __type: "InvalidCiphertextException" });
  });
  await new Promise<void>((done) => server.listen(port, "127.0.0.1", done));
  return {
    env: {
      KMS_KEY_ARN: KEY_ARN,
      AWS_ENDPOINT_URL_KMS: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
      AWS_ACCESS_KEY_ID: "not-a-real-id",
      AWS_SECRET_ACCESS_KEY: "not-a-real-key",
    },
    calls,
    /** From now on every call, or only this one, gets this error, until it is null. */
    failWith(name: string | null, only?: "GenerateDataKey" | "Decrypt") {
      failure = name === null ? null : { name, only };
    },
    close() {
      server.closeAllConnections();
      server.close();
    },
  };
}
