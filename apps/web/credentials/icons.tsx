import type { ReactNode } from "react";
import { iconOf } from "../editor/node-types";
import type { ShownLogin } from "./shown-logins";

/** The icons by app, drawn on the server like those of the nodes. */
export const iconsOf = (logins: ShownLogin[]): Record<string, ReactNode> =>
  Object.fromEntries(logins.map(({ app, icon }) => [app, iconOf(icon)]));
