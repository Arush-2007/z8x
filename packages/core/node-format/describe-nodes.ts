import { z } from "zod";
import type { AnyNode, ConnectionNeed, IconColour } from "./define-node";
import type { DescribedSchema } from "./field";
import type { NodeList } from "./node-list";

/** Everything a screen needs to know about a node, as plain JSON. */
export interface NodeDescription {
  type: string;
  version: number;
  name: string;
  /** One line for the node picker. */
  description: string;
  /** A file in `public/logos` if it ends in `.svg`, otherwise a Lucide icon. */
  icon: string;
  iconColour: IconColour;
  /** What starts it. Null for an action. */
  start: "manual" | "schedule" | "webhook" | "check" | null;
  connection: ConnectionNeed | null;
  neverFilled: string[];
  /**
   * The settings, in the order they are shown. The description of the whole is
   * the text at the top of the panel.
   */
  input: DescribedSchema;
  output: DescribedSchema;
}

/**
 * Describes every version of every node for the browser, which must never load a
 * node itself: `zod` alone would make the editor much slower to open.
 */
export function describeNodes({ all }: NodeList): NodeDescription[] {
  return all.map((node) => ({
    type: node.type,
    version: node.version,
    name: node.name,
    description: node.description,
    icon: node.icon,
    iconColour: node.iconColour ?? "blue",
    start: node.start?.kind ?? null,
    connection: node.connection ?? null,
    neverFilled: node.neverFilled ?? [],
    // What a person fills in, so a setting with a default is not required.
    input: schemaOf(node.input, "input"),
    output: schemaOf(node.output, "output"),
  }));
}

function schemaOf(
  schema: AnyNode["input"],
  io: "input" | "output",
): DescribedSchema {
  const { $schema: _, ...described } = z.toJSONSchema(schema, {
    io,
    unrepresentable: "any",
  });
  // Zod adds hidden functions, which cannot be sent to a browser.
  return JSON.parse(JSON.stringify(described));
}
