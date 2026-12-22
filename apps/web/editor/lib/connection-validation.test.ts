import { describe, expect, it } from "vitest";
import {
  invalidConnectionReason,
  wouldCreateCycle,
} from "./connection-validation";

const edge = (source: string, target: string) => ({ source, target });

describe("wouldCreateCycle", () => {
  it("is false when there are no edges", () => {
    expect(wouldCreateCycle("a", "b", [])).toBe(false);
  });

  it("detects a direct back-edge (A->B already exists, adding B->A)", () => {
    expect(wouldCreateCycle("b", "a", [edge("a", "b")])).toBe(true);
  });

  it("detects a cycle across a longer chain (A->B->C, adding C->A)", () => {
    const edges = [edge("a", "b"), edge("b", "c")];
    expect(wouldCreateCycle("c", "a", edges)).toBe(true);
  });

  it("allows a forward edge into an independent branch", () => {
    // a->b, a->c ; connecting b->c walks forward from c and never reaches b.
    const edges = [edge("a", "b"), edge("a", "c")];
    expect(wouldCreateCycle("b", "c", edges)).toBe(false);
  });

  it("terminates when the existing graph already contains a cycle", () => {
    // b<->c loop; asking about a->d must not hang.
    const edges = [edge("b", "c"), edge("c", "b")];
    expect(wouldCreateCycle("a", "d", edges)).toBe(false);
  });
});

describe("invalidConnectionReason", () => {
  const isTrigger = (id: string) => id === "trigger";

  it("rejects a self-loop", () => {
    expect(
      invalidConnectionReason(edge("http", "http"), isTrigger, []),
    ).toMatch(/itself/);
  });

  it("rejects an edge whose target is a trigger", () => {
    expect(
      invalidConnectionReason(edge("http", "trigger"), isTrigger, []),
    ).toMatch(/trigger/i);
  });

  it("rejects an edge that would create a loop", () => {
    const edges = [edge("http", "slack")];
    expect(
      invalidConnectionReason(edge("slack", "http"), isTrigger, edges),
    ).toMatch(/loop/);
  });

  it("allows a valid forward edge", () => {
    expect(
      invalidConnectionReason(edge("trigger", "http"), isTrigger, []),
    ).toBeNull();
  });

  it("rejects a connection missing an endpoint", () => {
    expect(
      invalidConnectionReason(edge("http", ""), isTrigger, []),
    ).not.toBeNull();
  });
});
