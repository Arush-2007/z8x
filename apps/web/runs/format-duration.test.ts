import { expect, test } from "vitest";
import { formatDuration } from "./format-duration";

test.each([
  [null, "—"],
  [-5, "—"],
  [0, "0ms"],
  [850, "850ms"],
  [1_234, "1.2s"],
  [59_990, "1m"],
  [65_000, "1m 5s"],
  [120_000, "2m"],
  [3_600_000, "1h"],
  [3_900_000, "1h 5m"],
  [47 * 3_600_000, "47h"],
  [76 * 3_600_000, "3d 4h"],
])("%s milliseconds", (ms, text) => {
  expect(formatDuration(ms)).toBe(text);
});
