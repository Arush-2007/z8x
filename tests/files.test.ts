import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type S3Patience, s3FileStore, s3Settings } from "@z8x/adapters/aws";
import { localFileStore } from "@z8x/adapters/local";
import type { FileStore } from "@z8x/core/contracts";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Fault, fakeS3 } from "./fake-s3";

let s3: Awaited<ReturnType<typeof fakeS3>>;
beforeAll(async () => {
  s3 = await fakeS3({ keysPerPage: 2 });
});
afterAll(() => s3.close());

function inS3(patience?: S3Patience): FileStore {
  const settings = s3Settings(s3.env);
  if (!settings) throw new Error("The bucket is not set");
  return s3FileStore(settings, patience);
}

const file = (text: string) => ({
  contentType: "application/json",
  data: new TextEncoder().encode(text),
});

describe.each([
  [
    "on disk",
    async () => localFileStore(await mkdtemp(join(tmpdir(), "z8x-"))),
  ],
  ["in S3", async () => inS3()],
])("files %s", (_place, make) => {
  let files: FileStore;
  beforeAll(async () => {
    files = await make();
  });
  const read = async (workspaceId: string, key: string) =>
    new TextDecoder().decode(await files.read(workspaceId, key));

  test("a file comes back as it was, only in its own workspace", async () => {
    await files.save("mine", "runs/1/a b.json", file("₹ 1"));
    expect(await read("mine", "runs/1/a b.json")).toBe("₹ 1");
    await files.save("mine", "runs/1/a b.json", file("₹ 2"));
    expect(await read("mine", "runs/1/a b.json")).toBe("₹ 2");
    await expect(files.read("theirs", "runs/1/a b.json")).rejects.toThrow();
  });

  test("a removed file is gone, and removing it again does nothing", async () => {
    await files.save("mine", "one", file("1"));
    await files.remove("mine", "one");
    await files.remove("mine", "one");
    await expect(files.read("mine", "one")).rejects.toThrow();
  });

  test("a folder goes with all its files, and nothing beside it", async () => {
    for (const name of ["a", "b", "c", "d", "deep/e"]) {
      await files.save("mine", `runs/7/${name}`, file(name));
    }
    await files.save("mine", "runs/70/a", file("beside"));
    await files.save("theirs", "runs/7/a", file("theirs"));
    await files.removeFolder("mine", "runs/7");
    await files.removeFolder("mine", "runs/none");
    for (const name of ["a", "b", "c", "d", "deep/e"]) {
      await expect(files.read("mine", `runs/7/${name}`)).rejects.toThrow();
    }
    expect(await read("mine", "runs/70/a")).toBe("beside");
    expect(await read("theirs", "runs/7/a")).toBe("theirs");
  });

  test("no key leads out of its workspace", async () => {
    await files.save("theirs", "one", file("theirs"));
    for (const [workspaceId, key] of [
      ["mine", "../theirs/one"],
      ["mine", ""],
      ["mine", ".."],
      ["", "theirs/one"],
    ] as const) {
      await expect(files.read(workspaceId, key)).rejects.toThrow();
      await expect(files.save(workspaceId, key, file(""))).rejects.toThrow();
      await expect(files.removeFolder(workspaceId, key)).rejects.toThrow();
    }
    expect(await read("theirs", "one")).toBe("theirs");
  });
});

test("S3 gets the type of a file", async () => {
  await inS3().save("mine", "typed", file("{}"));
  expect(s3.files.get("mine/typed")?.contentType).toBe("application/json");
});

describe("when the bucket has a fault", () => {
  const patience = { tryMs: 200, allTriesMs: 20_000 };

  test.each<Fault>(["busy", "cut", "silent", "half"])(
    "that passes, files are saved and read: %s",
    async (fault) => {
      const files = inS3(patience);
      s3.failNext(fault, fault);
      await files.save("mine", fault, file("₹ 1"));
      s3.failNext(fault, fault);
      const data = await files.read("mine", fault);
      expect(new TextDecoder().decode(data)).toBe("₹ 1");
      expect(s3.calls()).toBe(3);
    },
  );

  test("that stays, it gives up in the end", async () => {
    const files = inS3({ tryMs: 100, allTriesMs: 500 });
    for (const fault of ["silent", "half"] as const) {
      s3.failNext(...Array<Fault>(50).fill(fault));
      const startedAt = Date.now();
      await expect(files.read("mine", "typed")).rejects.toThrow();
      expect(Date.now() - startedAt).toBeLessThan(2_000);
    }
    s3.failNext();
  });

  test("that no waiting can mend, it says so at once", async () => {
    const files = inS3(patience);
    s3.failNext("refused");
    await expect(files.read("mine", "typed")).rejects.toMatchObject({
      name: "AccessDenied",
    });
    await expect(files.read("mine", "none")).rejects.toThrow();
    expect(s3.calls()).toBe(2);
  });
});

test("settings for S3 that cannot be right are refused", () => {
  expect(s3Settings({})).toBeNull();
  expect(
    s3Settings({ FILES_BUCKET: "files", FILES_REGION: "ap-south-1" }),
  ).toEqual({
    bucket: "files",
    region: "ap-south-1",
    endpoint: null,
    key: null,
  });
  for (const [wrong, name] of [
    [{ FILES_REGION: "" }, "FILES_REGION"],
    [{ FILES_ENDPOINT: "blr1.example.com" }, "FILES_ENDPOINT"],
    [{ FILES_SECRET_KEY: undefined }, "FILES_SECRET_KEY"],
  ] as const) {
    expect(() => s3Settings({ ...s3.env, ...wrong })).toThrow(name);
  }
});
