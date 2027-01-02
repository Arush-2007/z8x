import { globSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";

const web = resolve(import.meta.dirname, "..");

/** Steps and boxes on the canvas show the start of a name, and all of it on hover. */
const canvas = ["boxes.css", "canvas.css"].map((file) => join("editor", file));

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
  expect(cutting.sort(), "use LongText of components/long-text.tsx").toEqual(
    canvas,
  );
});
