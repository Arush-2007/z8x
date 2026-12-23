import { randomBytes } from "node:crypto";
import { sealerFor } from "@z8x/adapters/keys";
import type { KeyVault, SealedSecret } from "@z8x/core/contracts";
import { PermanentError, TemporaryError } from "@z8x/core/node-format";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { keyVaultFor } from "../packages/adapters/keys/vault";
import { fakeKms } from "./fake-kms";

const SECRET = JSON.stringify({ token: "s3cret-token ₹" });
const LOCAL_MASTER_KEY = randomBytes(32).toString("hex");

let kms: Awaited<ReturnType<typeof fakeKms>>;
beforeAll(async () => {
  kms = await fakeKms();
  for (const [name, value] of Object.entries(kms.env)) vi.stubEnv(name, value);
});
afterAll(() => {
  kms.close();
  vi.unstubAllEnvs();
});

const damaged = (bytes: Uint8Array<ArrayBuffer>) => {
  const copy = Uint8Array.from(bytes);
  const last = copy.length - 1;
  copy[last] = (copy[last] ?? 0) ^ 1;
  return copy;
};

describe.each([
  ["in AWS", () => ({ NODE_ENV: "production", ...kms.env })],
  ["on a developer's computer", () => ({ LOCAL_MASTER_KEY })],
])("a master key %s", (_place, env) => {
  const vault = (): KeyVault => keyVaultFor(env());

  test("the web app seals, and only the worker opens", async () => {
    const web = sealerFor(env());
    expect(Object.keys(web ?? {})).toEqual(["seal"]);
    const sealed = (await web?.seal("one", SECRET)) as SealedSecret;
    expect(Buffer.from(sealed.encryptedData).toString()).not.toContain(
      "s3cret",
    );
    expect(await vault().open("one", sealed)).toBe(SECRET);
  });

  test("the same secret never looks the same twice", async () => {
    const [first, second] = await Promise.all([
      vault().seal("one", SECRET),
      vault().seal("one", SECRET),
    ]);
    expect(first.encryptedData).not.toEqual(second.encryptedData);
    expect(first.lockedKey).not.toEqual(second.lockedKey);
  });

  test("another workspace cannot open it, nor can anybody who changes it", async () => {
    const sealed = await vault().seal("one", SECRET);
    for (const [workspace, changed] of [
      ["two", {}],
      ["one", { encryptedData: damaged(sealed.encryptedData) }],
      ["one", { encryptedData: new Uint8Array() }],
      ["one", { lockedKey: new Uint8Array([1, 2]) }],
      ["one", { masterKeyVersion: "local:another" }],
    ] as const) {
      const opening = vault().open(workspace, { ...sealed, ...changed });
      await expect(opening).rejects.toThrow(PermanentError);
      await expect(opening).rejects.toThrow("cannot be opened");
    }
  });

  test("the key of one secret does not open another", async () => {
    const ours = await vault().seal("one", SECRET);
    const theirs = await vault().seal("two", SECRET);
    await expect(
      vault().open("one", { ...theirs, lockedKey: ours.lockedKey }),
    ).rejects.toThrow(PermanentError);
  });
});

test("KMS gets the workspace's id with every call", async () => {
  const { env, calls } = kms;
  calls.length = 0;
  await keyVaultFor(env).open(
    "one",
    await keyVaultFor(env).seal("one", SECRET),
  );
  expect(calls).toEqual([
    'GenerateDataKey {"workspaceId":"one"}',
    'Decrypt {"workspaceId":"one"}',
  ]);
});

test("a failing KMS, or a missing permission, can be tried again", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const sealed = await keyVaultFor(kms.env).seal("one", SECRET);
  kms.failWith("AccessDeniedException");
  try {
    await expect(keyVaultFor(kms.env).open("one", sealed)).rejects.toThrow(
      TemporaryError,
    );
    expect(log).toHaveBeenCalledWith(
      "KMS did not answer: AccessDeniedException",
    );
  } finally {
    kms.failWith(null);
    log.mockRestore();
  }
});

test("a key that is missing or wrong", async () => {
  // A local key would let the web app open everything.
  for (const start of [sealerFor, keyVaultFor]) {
    expect(() => start({ NODE_ENV: "production", LOCAL_MASTER_KEY })).toThrow(
      "KMS_KEY_ARN is not set",
    );
    expect(() => start({ KMS_KEY_ARN: "alias/logins" })).toThrow("must be");
    expect(() => start({ LOCAL_MASTER_KEY: "short" })).toThrow("64 characters");
  }

  // `npm start` runs the production version on this computer.
  const local = {
    NODE_ENV: "production",
    BETTER_AUTH_URL: "http://127.0.0.1:3001",
    LOCAL_MASTER_KEY,
  };
  expect(sealerFor(local)).not.toBeNull();
  expect(() =>
    sealerFor({ ...local, BETTER_AUTH_URL: "https://app.example.com" }),
  ).toThrow("KMS_KEY_ARN is not set");

  // An older `.env` has no key. Everything without a login still works.
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  expect(sealerFor({})).toBeNull();
  await expect(keyVaultFor({}).seal("one", SECRET)).rejects.toThrow(
    "LOCAL_MASTER_KEY is missing",
  );
  expect(warn).toHaveBeenCalledOnce();
  warn.mockRestore();
});
