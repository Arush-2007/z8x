// The layers. `npm run build` fails when one of these rules is broken.
// A test imports nothing special, except that a node's test may use Vitest.

/** @type {import("dependency-cruiser").IConfiguration} */
export default {
  forbidden: [
    {
      name: "core-stands-alone",
      comment:
        "core holds rules and contracts. Adapters are passed in instead.",
      severity: "error",
      from: { path: "^packages/core/" },
      to: { path: "^(packages/(adapters|nodes)|apps)/|^@z8x/(?!core)" },
    },
    {
      name: "nodes-import-only-core",
      comment:
        "A node may import core and files in its own folder, nothing else.",
      severity: "error",
      from: { path: "^packages/nodes/([^/]+)/", pathNot: "[.]test[.]ts$" },
      to: { pathNot: "^packages/(core|nodes/$1)/" },
    },
    {
      name: "node-tests-import-only-core-and-vitest",
      severity: "error",
      from: { path: "^packages/nodes/([^/]+)/.+[.]test[.]ts$" },
      to: { pathNot: "^packages/(core|nodes/$1)/|^node_modules/vitest/" },
    },
    {
      name: "adapters-import-only-core",
      comment: "Adapters fill in contracts. They know no node and no app.",
      severity: "error",
      from: { path: "^packages/adapters/" },
      to: { path: "^(packages/nodes|apps)/|^@z8x/(?!core|adapters)" },
    },
    {
      name: "every-import-exists",
      comment: "An import that cannot be found could hide a broken layer.",
      severity: "error",
      from: {},
      to: { couldNotResolve: true },
    },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    exclude: { path: "(^|/)([.]next|dist|generated)/" },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: "tsconfig.json" },
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "types", "node", "default"],
      extensions: [".ts", ".tsx", ".mjs", ".js", ".d.ts"],
    },
  },
};
