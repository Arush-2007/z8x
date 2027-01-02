import { existsSync } from "node:fs";
import { nodes } from "@z8x/nodes";
import { describe, expect, it } from "vitest";
import { editorNodes, iconOf } from "./node-types";

describe("the icons of the nodes", () => {
  it.each(nodes.all.map(({ type, icon }) => [type, icon]))(
    "%s has the icon %s",
    (_, icon) => {
      expect(iconOf(icon)).not.toBeNull();
      if (icon.endsWith(".svg")) {
        const file = new URL(`../public/logos/${icon}`, import.meta.url);
        expect(existsSync(file)).toBe(true);
      }
    },
  );

  it("notices a name that no icon has", () => {
    expect(iconOf("no-such-icon")).toBeNull();
  });
});

it("knows the ways out of a step that was just added", () => {
  const { branches } = editorNodes();
  expect(branches["condition@1"]).toEqual([
    { id: "true", name: "True" },
    { id: "false", name: "False" },
  ]);
  expect(branches["code@1"] ?? []).toEqual([]);
  expect(branches["google-sheets@1"] ?? []).toEqual([]);
  expect(branches["google-sheets@1/find"]?.map(({ name }) => name)).toEqual([
    "Found",
    "Not found",
  ]);
});
