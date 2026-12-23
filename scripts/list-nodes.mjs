// Writes packages/nodes/folders.generated.ts, which imports every node folder.
// The file is not committed, so adding a node changes nothing but its folder.
import { existsSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const nodesDir = join(import.meta.dirname, "../packages/nodes");
// Code that several nodes of one app use. It is no node itself.
const notNodes = ["node_modules", "shared"];

const folders = readdirSync(nodesDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && !notNodes.includes(entry.name))
  .map((entry) => entry.name)
  .sort();

for (const folder of folders) {
  if (!existsSync(join(nodesDir, folder, "index.ts"))) {
    throw new Error(`packages/nodes/${folder} has no index.ts`);
  }
}

const imports = folders.map((name, i) => `import node${i} from "./${name}";`);
const entries = folders.map(
  (name, i) => `  ${JSON.stringify(name)}: node${i},`,
);

writeFileSync(
  join(nodesDir, "folders.generated.ts"),
  `// Made by scripts/list-nodes.mjs. Do not edit.
${imports.join("\n")}

export const folders = {
${entries.join("\n")}
};
`,
);
