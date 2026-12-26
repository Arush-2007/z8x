import { ZipFile } from "./zip";

/** Null is an empty cell. */
export type Cell = string | number | boolean | Date | null;

export interface Tab {
  name: string;
  columns: string[];
  rows: AsyncIterable<Cell[]>;
}

/** The limits of Excel. */
const ROWS_PER_TAB = 1_048_576;
const LETTERS_PER_CELL = 32_767;
const LETTERS_PER_TAB_NAME = 31;
export const COLUMNS_PER_TAB = 16_384;

const TOO_LONG = " … (cut here, because a cell holds no more)";
const PIECE = 64 * 1024;

/**
 * Writes an Excel file (Office Open XML, ECMA-376). Texts stand in their cells, so
 * nothing has to be remembered until the end, and a text that begins with “=” is
 * never a formula. Dates are what the clocks of `timeZone` showed.
 */
export async function writeWorkbook(
  tabs: AsyncIterable<Tab>,
  {
    timeZone,
    rowsPerTab = ROWS_PER_TAB,
    write,
  }: {
    timeZone: string;
    rowsPerTab?: number;
    write: (bytes: Uint8Array) => Promise<void>;
  },
): Promise<void> {
  const zip = new ZipFile(write);
  const names: string[] = [];
  const asDate = clockOf(timeZone);
  for await (const { name, columns, rows } of tabs) {
    const reader = rows[Symbol.asyncIterator]();
    let next = await reader.next();
    // What does not fit goes on in another tab.
    do {
      names.push(tabName(name, names));
      const sheet = async function* () {
        yield `${XML}<worksheet ${MAIN}><sheetViews><sheetView workbookViewId="0"${names.length === 1 ? ' tabSelected="1"' : ""}><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`;
        yield `<cols><col min="1" max="${columns.length}" width="22" customWidth="1"/></cols><sheetData>`;
        let piece = `<row>${columns.map((column) => textCell(column, BOLD)).join("")}</row>`;
        for (let row = 1; row < rowsPerTab && !next.done; row++) {
          piece += `<row>${next.value.map((cell) => cellOf(cell, asDate)).join("")}</row>`;
          if (piece.length > PIECE) {
            yield piece;
            piece = "";
          }
          next = await reader.next();
        }
        yield `${piece}</sheetData></worksheet>`;
      };
      await zip.add(`xl/worksheets/sheet${names.length}.xml`, sheet());
    } while (!next.done);
  }
  for (const [name, text] of frameOf(names)) await zip.add(name, only(text));
  await zip.finish();
}

async function* only(text: string) {
  yield text;
}

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN =
  'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
const TYPES = "http://schemas.openxmlformats.org/package/2006/content-types";
const LINKS = "http://schemas.openxmlformats.org/package/2006/relationships";
const OFFICE =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const KIND = "application/vnd.openxmlformats-officedocument.spreadsheetml";

/** The places of the styles in `styles.xml`. */
const BOLD = 1;
const DATE = 2;

const STYLES = `${XML}<styleSheet ${MAIN}><numFmts count="1"><numFmt numFmtId="164" formatCode="d\\ mmm\\ yyyy\\ hh:mm:ss"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

/** The files around the tabs. */
const frameOf = (names: string[]): [name: string, text: string][] => {
  const each = (write: (name: string, number: number) => string) =>
    names.map((name, index) => write(name, index + 1)).join("");
  return [
    [
      "[Content_Types].xml",
      `${XML}<Types xmlns="${TYPES}"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="${KIND}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${KIND}.styles+xml"/>${each((_, at) => `<Override PartName="/xl/worksheets/sheet${at}.xml" ContentType="${KIND}.worksheet+xml"/>`)}</Types>`,
    ],
    [
      "_rels/.rels",
      `${XML}<Relationships xmlns="${LINKS}"><Relationship Id="rId1" Type="${OFFICE}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    ],
    [
      "xl/workbook.xml",
      `${XML}<workbook ${MAIN} xmlns:r="${OFFICE}"><sheets>${each((name, at) => `<sheet name="${escaped(name)}" sheetId="${at}" r:id="rId${at}"/>`)}</sheets></workbook>`,
    ],
    [
      "xl/_rels/workbook.xml.rels",
      `${XML}<Relationships xmlns="${LINKS}">${each((_, at) => `<Relationship Id="rId${at}" Type="${OFFICE}/worksheet" Target="worksheets/sheet${at}.xml"/>`)}<Relationship Id="rId${names.length + 1}" Type="${OFFICE}/styles" Target="styles.xml"/></Relationships>`,
    ],
    ["xl/styles.xml", STYLES],
  ];
};

function cellOf(value: Cell, asDate: (date: Date) => number): string {
  if (value === null || value === "") return "<c/>";
  if (typeof value === "string") return textCell(value);
  if (typeof value === "boolean") {
    return `<c t="b"><v>${value ? 1 : 0}</v></c>`;
  }
  if (typeof value !== "number") {
    return `<c s="${DATE}"><v>${asDate(value)}</v></c>`;
  }
  // Excel keeps 15 digits, and shows long ones such as a phone number as 9.2E+11.
  return Number.isFinite(value) && Math.abs(value) < 1e11
    ? `<c><v>${value}</v></c>`
    : textCell(String(value));
}

function textCell(text: string, style?: number): string {
  const whole =
    text.length > LETTERS_PER_CELL
      ? text.slice(0, LETTERS_PER_CELL - TOO_LONG.length).toWellFormed() +
        TOO_LONG
      : text;
  const look = style === undefined ? "" : ` s="${style}"`;
  return `<c t="inlineStr"${look}><is><t xml:space="preserve">${escaped(whole)}</t></is></c>`;
}

/** Signs that XML does not allow, not even written as numbers. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: they are left out
const FORBIDDEN = /[\0-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g;
const NAMES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
};

const escaped = (text: string) =>
  text
    .toWellFormed()
    .replace(FORBIDDEN, "")
    // Excel would read `_x0041_` as the letter A.
    .replace(/_(?=x[0-9a-f]{4}_)/gi, "_x005F_")
    .replace(/[&<>"]/g, (sign) => NAMES[sign] ?? "");

/** As Excel allows it, and different from the names before. */
function tabName(name: string, before: string[]): string {
  const allowed =
    name
      .replace(/[[\]:*?/\\]/g, " ")
      .replace(/^'+|'+$/g, "")
      .trim() || "Step";
  // Excel keeps “History” for itself.
  const taken = new Set(["history", ...before.map((one) => one.toLowerCase())]);
  for (let number = 1; ; number++) {
    const end = number === 1 ? "" : ` ${number}`;
    const start = allowed.slice(0, LETTERS_PER_TAB_NAME - end.length);
    const full = `${start.toWellFormed().trimEnd()}${end}`;
    if (!taken.has(full.toLowerCase())) return full;
  }
}

const DAY_MS = 86_400_000;
/** 1 January 1970, counted as Excel counts days. */
const FIRST_DAY = 25_569;

/** Turns a moment into the number that Excel shows as what the clocks showed. */
function clockOf(timeZone: string): (date: Date) => number {
  const format = new Intl.DateTimeFormat("en-GB", {
    ...{ timeZone, hourCycle: "h23", year: "numeric", month: "numeric" },
    ...{ day: "numeric", hour: "numeric", minute: "numeric" },
    second: "numeric",
  });
  return (date) => {
    const parts = Object.fromEntries(
      format.formatToParts(date).map(({ type, value }) => [type, +value]),
    );
    const { year = 0, month = 1, day, hour, minute, second } = parts;
    const clock = Date.UTC(year, month - 1, day, hour, minute, second);
    return clock / DAY_MS + FIRST_DAY;
  };
}
