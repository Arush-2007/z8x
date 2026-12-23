// The layers. `npm run build` fails when one of these rules is broken.
// Tests in `core` and `nodes` may also use Vitest.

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
      name: "core-uses-only-zod-and-cron-parser",
      comment:
        "These two only check and calculate. Packages that reach outside belong in adapters.",
      severity: "error",
      from: { path: "^packages/core/", pathNot: "[.]test[.]ts$" },
      to: {
        path: "(^|/)node_modules/",
        pathNot: "(^|/)node_modules/(zod|cron-parser)/",
      },
    },
    {
      name: "core-tests-may-add-only-vitest",
      severity: "error",
      from: { path: "^packages/core/.+[.]test[.]ts$" },
      to: {
        path: "(^|/)node_modules/",
        pathNot: "(^|/)node_modules/(zod|cron-parser|vitest)/",
      },
    },
    {
      name: "nodes-import-only-core",
      comment:
        "A node may import core, files in its own folder and `nodes/shared`, never another node. `shared` may import only core.",
      severity: "error",
      from: { path: "^packages/nodes/([^/]+)/", pathNot: "[.]test[.]ts$" },
      to: { pathNot: "^packages/(core|nodes/($1|shared))/" },
    },
    {
      name: "node-tests-import-only-core-and-vitest",
      severity: "error",
      from: { path: "^packages/nodes/([^/]+)/.+[.]test[.]ts$" },
      to: {
        pathNot: "^packages/(core|nodes/($1|shared))/|^node_modules/vitest/",
      },
    },
    {
      name: "adapters-import-only-core",
      comment: "Adapters fill in contracts. They know no node and no app.",
      severity: "error",
      from: { path: "^packages/adapters/" },
      to: { path: "^(packages/nodes|apps)/|^@z8x/(?!core|adapters)" },
    },
    {
      name: "only-the-worker-opens-logins",
      comment:
        "The web app seals logins and never opens one. Of `keys` it takes only the index, and of `postgres` not the connections of the worker.",
      severity: "error",
      from: { path: "^apps/web/" },
      to: {
        path: "^packages/adapters/(index|keys/(?!index[.]ts$)|postgres/connections/index|local/|aws/)",
      },
    },
    {
      name: "only-commands-see-every-workspace",
      comment:
        "The queries of the owner's commands take no workspace, so nothing that customers reach may use them.",
      severity: "error",
      from: { path: "^(apps|packages/nodes)/" },
      to: { path: "^packages/adapters/postgres/owner/" },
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
    // Only our own build output. Anything wider would hide npm packages that keep
    // their code in `dist`, and an excluded import breaks no rule.
    exclude: { path: "^apps/[^/]+/([.]next|dist)/" },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: "tsconfig.json" },
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "types", "node", "default"],
      extensions: [".ts", ".tsx", ".mjs", ".js", ".d.ts"],
    },
  },
};
