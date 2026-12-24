import { createHash, generateKeyPairSync, randomBytes } from "node:crypto";
import { sealerFor } from "@z8x/adapters/keys";
import type { KeyVault, SealedSecret } from "@z8x/core/contracts";
import { PermanentError, TemporaryError } from "@z8x/core/node-format";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { keyVaultFor } from "../packages/adapters/keys/vault";
import { fakeKms } from "./fake-kms";

const SECRET = JSON.stringify({ token: "s3cret-token ₹" });
const LOCAL_MASTER_KEY = randomBytes(32).toString("hex");

const newPair = (modulusLength = 3072) => {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", {
    modulusLength,
    publicKeyEncoding: { format: "der", type: "spki" },
    privateKeyEncoding: { format: "der", type: "pkcs8" },
  });
  return {
    LOGIN_LOCKING_KEY: publicKey.toString("base64"),
    LOGIN_OPENING_KEY: privateKey.toString("base64"),
  };
};
const { LOGIN_LOCKING_KEY, LOGIN_OPENING_KEY } = newPair();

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

const same = (env: () => Record<string, string>) => ({ web: env, worker: env });

describe.each([
  [
    "of our own",
    {
      web: () => ({ NODE_ENV: "production", LOGIN_LOCKING_KEY }),
      worker: () => ({ NODE_ENV: "production", LOGIN_OPENING_KEY }),
    },
  ],
  ["in AWS", same(() => ({ NODE_ENV: "production", ...kms.env }))],
  ["on a developer's computer", same(() => ({ LOCAL_MASTER_KEY }))],
])("a master key %s", (_place, env) => {
  const vault = (): KeyVault => keyVaultFor(env.worker());

  test("the web app seals, and only the worker opens", async () => {
    const web = sealerFor(env.web());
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

test("what the web app knows opens nothing, and neither does another pair", async () => {
  // It does not even start a worker.
  expect(() =>
    keyVaultFor({ NODE_ENV: "production", LOGIN_LOCKING_KEY }),
  ).toThrow("LOGIN_OPENING_KEY is not set");
  expect(() => keyVaultFor({ LOGIN_OPENING_KEY: LOGIN_LOCKING_KEY })).toThrow(
    "LOGIN_OPENING_KEY must be the private half",
  );
  expect(() => sealerFor({ LOGIN_LOCKING_KEY: LOGIN_OPENING_KEY })).toThrow(
    "LOGIN_LOCKING_KEY must be the public half",
  );
  expect(() => sealerFor(newPair(2048))).toThrow("LOGIN_LOCKING_KEY must be");

  const sealed = await keyVaultFor({ LOGIN_OPENING_KEY }).seal("one", SECRET);
  const other = keyVaultFor({ LOGIN_OPENING_KEY: newPair().LOGIN_OPENING_KEY });
  await expect(other.open("one", sealed)).rejects.toThrow(PermanentError);
  const { masterKeyVersion } = await other.seal("one", SECRET);
  await expect(
    other.open("one", { ...sealed, masterKeyVersion }),
  ).rejects.toThrow(PermanentError);
});

test("a deploy can tell from the locking half which pair saved a login", async () => {
  // `deploy/manage.sh` compares this name with the ones in the database.
  const der = Buffer.from(LOGIN_LOCKING_KEY, "base64");
  const name = createHash("sha256").update(der).digest("hex").slice(0, 16);
  const sealed = await sealerFor({ LOGIN_LOCKING_KEY })?.seal("one", SECRET);
  expect(sealed?.masterKeyVersion).toBe(`pair:${name}`);
});

test("a key that is missing or wrong", async () => {
  // A local key would let the web app open everything.
  for (const [start, name] of [
    [sealerFor, "LOGIN_LOCKING_KEY"],
    [keyVaultFor, "LOGIN_OPENING_KEY"],
  ] as const) {
    expect(() => start({ NODE_ENV: "production", LOCAL_MASTER_KEY })).toThrow(
      `${name} is not set`,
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
  ).toThrow("LOGIN_LOCKING_KEY is not set");

  // An older `.env` has no key. Everything without a login still works.
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  expect(sealerFor({})).toBeNull();
  await expect(keyVaultFor({}).seal("one", SECRET)).rejects.toThrow(
    "LOCAL_MASTER_KEY is missing",
  );
  expect(warn).toHaveBeenCalledOnce();
  warn.mockRestore();
});
