import { mkdtemp, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { localFileStore } from "./file-store";

const file = { contentType: "text/plain", data: new Uint8Array([1]) };

test("removing a folder takes all its files, and nothing beside it", async () => {
  const root = await mkdtemp(join(tmpdir(), "z8x-test-"));
  const files = localFileStore(root);
  for (const key of ["runs/1/a", "runs/1/b", "runs/10/a"]) {
    await files.save("mine", key, file);
  }
  await files.save("theirs", "runs/1/a", file);

  await files.removeFolder("mine", "runs/1");
  await files.removeFolder("mine", "runs/none");
  expect(await readdir(join(root, "mine/runs"))).toEqual(["10"]);
  expect(await files.read("theirs", "runs/1/a")).toHaveLength(1);

  for (const folder of ["", ".", "..", "../theirs"]) {
    await expect(files.removeFolder("mine", folder)).rejects.toThrow(
      "cannot lead out",
    );
  }
  await expect(files.removeFolder("", "mine")).rejects.toThrow();
  expect(await files.read("theirs", "runs/1/a")).toHaveLength(1);
});
