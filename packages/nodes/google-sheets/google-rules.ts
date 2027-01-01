import type { Json } from "@z8x/core/contracts";
import type { GridRange } from "../shared/google-sheets/spreadsheet";

/** How a rule makes cells look. A colour is `#RRGGBB`, or empty to leave it as it is. */
export interface RuleStyle {
  background: string;
  textColour: string;
  bold: boolean;
  italic: boolean;
  strikethrough: boolean;
}

/** A rule of a tab, which people find under “Conditional formatting”. */
export interface ColourRule {
  ranges: GridRange[];
  /** Null for a rule of another kind, such as a colour scale. */
  formula: string | null;
  style: RuleStyle;
}

/** Each part from 0 to 1. Google leaves out a 0. */
type GoogleColour = { red?: number; green?: number; blue?: number };
export type GoogleRule = {
  ranges?: Partial<GridRange>[];
  booleanRule?: {
    condition?: { type?: string; values?: { userEnteredValue?: string }[] };
    format?: {
      backgroundColor?: GoogleColour;
      textFormat?: {
        foregroundColor?: GoogleColour;
        bold?: boolean;
        italic?: boolean;
        strikethrough?: boolean;
      };
    };
  };
};

export function readRule({ ranges = [], booleanRule }: GoogleRule): ColourRule {
  const { condition, format = {} } = booleanRule ?? {};
  const { backgroundColor, textFormat = {} } = format;
  return {
    ranges: ranges.map((range) => ({ ...range, sheetId: range.sheetId ?? 0 })),
    formula:
      condition?.type === "CUSTOM_FORMULA"
        ? (condition.values?.[0]?.userEnteredValue ?? null)
        : null,
    style: {
      background: readColour(backgroundColor),
      textColour: readColour(textFormat.foregroundColor),
      bold: textFormat.bold ?? false,
      italic: textFormat.italic ?? false,
      strikethrough: textFormat.strikethrough ?? false,
    },
  };
}

export function writeRule({ ranges, formula, style }: ColourRule): Json {
  const { background, textColour, bold, italic, strikethrough } = style;
  // A false would take away what a person has made bold.
  const textFormat = {
    ...(textColour && { foregroundColor: writeColour(textColour) }),
    ...(bold && { bold }),
    ...(italic && { italic }),
    ...(strikethrough && { strikethrough }),
  };
  return {
    ranges,
    booleanRule: {
      condition: {
        type: "CUSTOM_FORMULA",
        values: [{ userEnteredValue: formula ?? "" }],
      },
      format: {
        ...(background && { backgroundColor: writeColour(background) }),
        // Google refuses the whole request when this is there and empty.
        ...(Object.keys(textFormat).length > 0 && { textFormat }),
      },
    },
  };
}

const readColour = (colour: GoogleColour | undefined) =>
  colour
    ? `#${[colour.red, colour.green, colour.blue]
        .map((part = 0) =>
          Math.round(part * 255)
            .toString(16)
            .padStart(2, "0"),
        )
        .join("")}`
    : "";

const writeColour = (colour: string) => {
  const part = (at: number) =>
    Number.parseInt(colour.slice(at, at + 2), 16) / 255;
  return { red: part(1), green: part(3), blue: part(5) };
};
