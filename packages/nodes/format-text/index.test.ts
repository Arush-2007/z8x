import { inputItems, type NodeTools } from "@z8x/core/node-format";
import { expect, test } from "vitest";
import formatText from "./index";

test("changes the text of every item", async () => {
  const input = formatText.input.parse({ text: " Hello ", change: "upper" });
  const result = await formatText.run?.({
    items: inputItems([
      { input, key: "a" },
      { input: formatText.input.parse({ text: "Bye" }), key: "b" },
    ]),
    connection: null,
    tools: {} as NodeTools,
    resumed: null,
  });

  expect(result).toEqual({
    items: [
      { data: { text: " HELLO " }, from: [0], branch: null },
      { data: { text: "Bye" }, from: [1], branch: null },
    ],
  });
});
