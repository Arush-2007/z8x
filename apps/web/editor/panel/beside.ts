"use client";

import { createContext, use } from "react";
import type { Form, Setting } from "./form";

/** The settings around one field: those of the step, or of one item of a list. */
export interface Beside {
  settings: Setting[];
  form: Form;
  /** @param changed the name of the setting that the person changed */
  onChange: (form: Form, changed: string) => void;
}

const BesideContext = createContext<Beside>({
  settings: [],
  form: { values: {}, hidden: {} },
  onChange: () => {},
});

export const BesideProvider = BesideContext;
/** For a field that has to do with others beside it. */
export const useBeside = (): Beside => use(BesideContext);
