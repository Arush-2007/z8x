import { AnswerTooLargeError } from "@z8x/core/node-format";
import type {
  NumberFormat,
  Spreadsheet,
} from "../shared/google-sheets/spreadsheet";
import { FIRST_ROW } from "../shared/google-sheets/table";
import { spansOf } from "./rules";

export const SHOW_AS = {
  rupees: "Rupees",
  "rupees-paise": "Rupees and paise",
  unit: "Number with a unit",
};
export type ShowAs = keyof typeof SHOW_AS;

/** Which numbers look how. The numbers themselves do not change. */
export interface NumberFormatSettings {
  columns: string[];
  showAs: ShowAs;
  /** Only for `unit`. */
  unit: string;
}

/**
 * Google itself puts commas only after every three digits. So the numbers from a
 * lakh and from a crore get a format of their own, with the commas as text.
 */
const inLakhs = (before: string, after: string) =>
  [
    String.raw`[>=10000000]${before}##\,##\,##\,##0${after}`,
    String.raw`[>=100000]${before}##\,##\,##0${after}`,
    `${before}##,##0${after}`,
  ].join(";");

function patternOf({ showAs, unit }: NumberFormatSettings): string {
  switch (showAs) {
    case "rupees":
      return inLakhs('"₹ "', "");
    case "rupees-paise":
      return inLakhs('"₹ "', ".00");
    case "unit":
      return inLakhs("", `" ${unit}"`);
  }
}

/** What Google makes of a number with this format. */
export function asShown(
  { showAs, unit }: Pick<NumberFormatSettings, "showAs" | "unit">,
  number: number,
): string {
  const places = showAs === "rupees-paise" ? 2 : 0;
  const digits = Math.abs(number).toLocaleString(
    // The formats for lakhs are only for numbers above zero.
    number < 0 ? "en-US" : "en-IN",
    { minimumFractionDigits: places, maximumFractionDigits: places },
  );
  const text = showAs === "unit" ? `${digits} ${unit}` : `₹ ${digits}`;
  return number < 0 ? `-${text}` : text;
}

/** For every row below the names, also the empty ones. */
export const numberFormatsFor = (
  settings: NumberFormatSettings[],
  tab: { sheetId: number; columns: readonly string[]; rowCount: number },
): NumberFormat[] =>
  settings.flatMap((one) =>
    spansOf(one.columns, tab.columns).map(([start, end]) => ({
      range: {
        sheetId: tab.sheetId,
        startRowIndex: FIRST_ROW - 1,
        endRowIndex: Math.max(tab.rowCount, FIRST_ROW),
        startColumnIndex: start,
        endColumnIndex: end,
      },
      pattern: patternOf(one),
    })),
  );

/** Whether every cell looks as it should. A new row may not. */
export async function isSetIn(
  spreadsheet: Spreadsheet,
  formats: NumberFormat[],
): Promise<boolean> {
  if (formats.length === 0) return true;
  const found = await spreadsheet
    .numberFormats(formats.map(({ range }) => range))
    .catch((error) => {
      // Setting them once more does no harm.
      if (error instanceof AnswerTooLargeError) return [];
      throw error;
    });
  return formats.every(({ range, pattern }, index) => {
    const { startRowIndex = 0, endRowIndex = 0 } = range;
    const { startColumnIndex = 0, endColumnIndex = 0 } = range;
    const rows = found[index] ?? [];
    return (
      rows.length >= endRowIndex - startRowIndex &&
      rows.every(
        (cells) =>
          cells.length >= endColumnIndex - startColumnIndex &&
          cells.every((cell) => cell === pattern),
      )
    );
  });
}
