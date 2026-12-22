import { execFileSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { nodes } from "@z8x/nodes";
import { expect, onTestFinished, test } from "vitest";

test("the list holds the example node", () => {
  expect(nodes.find("format-text", 1)?.name).toBe("Format text");
});

test("adding a folder is enough to add a node", () => {
  const root = mkdtempSync(join(tmpdir(), "z8x-nodes-"));
  onTestFinished(() => rmSync(root, { recursive: true }));
  cpSync("scripts/list-nodes.mjs", join(root, "scripts/list-nodes.mjs"));
  mkdirSync(join(root, "packages/nodes/new-node"), { recursive: true });
  writeFileSync(join(root, "packages/nodes/new-node/index.ts"), "");

  execFileSync("node", [join(root, "scripts/list-nodes.mjs")]);

  expect(
    readFileSync(join(root, "packages/nodes/folders.generated.ts"), "utf8"),
  ).toContain('"new-node": node0');
});
