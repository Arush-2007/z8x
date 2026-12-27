import type { ColourRuleSettings } from "@z8x/core/node-format";
import { cn } from "../../../lib/utils";
import {
  columnsToShow,
  cssOf,
  isColoured,
  missingColumn,
  NO_STYLE,
} from "./rule-text";

/** A small piece of text in the look of a rule. */
export const Look = ({
  rule,
  className,
}: {
  rule: ColourRuleSettings;
  className?: string;
}) => (
  <span
    aria-hidden
    style={cssOf(rule)}
    className={cn(
      "flex h-8 w-9 shrink-0 items-center justify-center rounded-md border border-black/10 font-medium text-sm",
      className,
    )}
  >
    Aa
  </span>
);

/** More would push the title of the rules away. */
const MOST_SWATCHES = 6;

/** The colours of the rules, each as a small square. */
export const Swatches = ({ rules }: { rules: ColourRuleSettings[] }) => (
  <span aria-hidden className="flex gap-1">
    {rules.slice(0, MOST_SWATCHES).map((rule, index) => (
      <span
        // biome-ignore lint/suspicious/noArrayIndexKey: a square is only its place
        key={index}
        style={{ backgroundColor: rule.background || "#FFFFFF" }}
        className="size-4 rounded-[4px] border border-black/10"
      />
    ))}
  </span>
);

const CELL = "border border-[#D5D9DE] px-2.5 py-1.5 text-left";
const PLAIN = cssOf(NO_STYLE);

const Heading = ({
  columns,
  rule,
}: {
  columns: string[];
  /** The rule for the heading row, if there is one. */
  rule?: ColourRuleSettings;
}) => (
  <tr>
    {columns.map((name) => (
      <th
        key={name}
        scope="col"
        style={
          rule && isColoured(rule, name)
            ? cssOf(rule)
            : { ...PLAIN, backgroundColor: "#F3F5F7" }
        }
        className={cn(CELL, "wrap-anywhere font-normal text-xs")}
      >
        {name}
      </th>
    ))}
  </tr>
);

/** One row of a sheet as the rule makes it look, while the rule is edited. */
export function StylePreview({
  rule,
  columns: all,
}: {
  rule: ColourRuleSettings;
  columns: string[];
}) {
  if (all.length === 0) return null;
  const columns = columnsToShow(rule, all);
  const coloured = all.filter((name) => isColoured(rule, name)).length;
  const isHeading = rule.rows === "heading";
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <p className="font-medium text-sm">Style preview</p>
        <p className="text-muted-foreground text-xs">
          {rule.columns.length === 0
            ? "Whole row"
            : `${coloured} of ${all.length} columns`}
        </p>
      </div>
      <table className="w-full table-fixed border-collapse">
        <thead>
          <Heading columns={columns} rule={isHeading ? rule : undefined} />
        </thead>
        {isHeading ? null : (
          <tbody>
            <tr>
              {columns.map((name) => (
                <td
                  key={name}
                  style={isColoured(rule, name) ? cssOf(rule) : PLAIN}
                  className={cn(CELL, "text-sm")}
                >
                  Aa
                </td>
              ))}
            </tr>
          </tbody>
        )}
      </table>
    </div>
  );
}

/**
 * The whole width of the tab, with one sample row for each rule. The values of
 * the sheet itself are not read, so it says what a rule does, and not which rows
 * it is for.
 */
export function SheetPreview({
  rules,
  columns,
}: {
  rules: { key: string; rule: ColourRuleSettings; title: string }[];
  columns: string[];
}) {
  // A rule with a missing column makes the step fail, so it colours nothing.
  const working = rules.filter(({ rule }) => !missingColumn(rule, columns));
  const heading = working.find(({ rule }) => rule.rows === "heading")?.rule;
  return (
    <div className="themed-scrollbar overflow-x-auto pb-2">
      <table className="min-w-full border-collapse">
        <thead>
          <Heading columns={columns} rule={heading} />
        </thead>
        <tbody>
          {working
            .filter(({ rule }) => rule.rows !== "heading")
            .map(({ key, rule, title }) => (
              <tr key={key}>
                {columns.map((name) => (
                  <td
                    key={name}
                    style={isColoured(rule, name) ? cssOf(rule) : PLAIN}
                    className={cn(CELL, "min-w-20 text-sm")}
                  >
                    {name === columns[0] ? title : "Aa"}
                  </td>
                ))}
              </tr>
            ))}
        </tbody>
      </table>
    </div>
  );
}
