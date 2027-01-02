"use client";

import { usePanel } from "../panel-context";
import { isMissing, stepAndField } from "./picker-sources";
import { splitReferences, withLineBreaks } from "./variable-field";

/** A text with its references as chips, only for reading. */
export function ShownText({ children: text }: { children: string }) {
  const { sources } = usePanel();
  let at = 0;
  return (
    <span className="chip-editor">
      {splitReferences(text).map(({ text, isReference }) => {
        const key = at;
        at += text.length;
        if (!isReference) return <span key={key}>{text}</span>;
        const path = withLineBreaks(text.slice(2, -2)).trim();
        const { step, field } = stepAndField(path, sources);
        return (
          <span
            key={key}
            data-reference={text}
            data-missing={isMissing(path, sources)}
            title={path}
          >
            <span>
              <strong>{step}</strong>
              {field === "" ? null : <span>› {field}</span>}
            </span>
          </span>
        );
      })}
    </span>
  );
}
