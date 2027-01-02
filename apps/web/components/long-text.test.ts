import { globSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";

const web = resolve(import.meta.dirname, "..");

/** Steps on the canvas show two lines of a name, and all of it on hover. */
const canvas = join("editor", "canvas.css");

test("no page cuts text in a way of its own", () => {
  const files = globSync("**/*.{tsx,css}", {
    cwd: web,
    exclude: (name) => name === "node_modules" || name === ".next",
  });
  expect(files).toContain(join("components", "long-text.tsx"));
  const cutting = files.filter((file) =>
    /\b(truncate|line-clamp|(text|overflow)-ellipsis)\b/.test(
      readFileSync(join(web, file), "utf8"),
    ),
  );
  expect(cutting, "use LongText of components/long-text.tsx").toEqual([canvas]);
});
