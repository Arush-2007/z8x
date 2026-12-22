import { PermanentError } from "@z8x/core/node-format";

type Values = Readonly<Record<string, string | number>>;

/** A value that nobody knows before the run. Everything made of it is unknown. */
const UNKNOWN = Number.NaN;

const round = (value: number, places = 0): number => {
  if (Number.isNaN(places)) return UNKNOWN;
  if (!Number.isInteger(places) || places < 0 || places > 100) {
    throw new PermanentError(
      "The second number in round() is how many decimal places to keep, from 0 to 100",
    );
  }
  // Moves the decimal point in the text of the number. Multiplying by 100 would
  // make 1.005 slightly smaller, and round it down.
  const moved = movePoint(value, places);
  // Too large to have decimals.
  return Number.isFinite(moved) ? movePoint(Math.round(moved), -places) : value;
};

function movePoint(value: number, places: number): number {
  const [digits, exponent = "0"] = String(value).split("e");
  return Number(`${digits}e${Number(exponent) + places}`);
}

const FUNCTIONS = new Map<string, (...numbers: number[]) => number>([
  ["round", round],
  ["floor", (value) => Math.floor(value)],
  ["ceil", (value) => Math.ceil(value)],
  ["abs", (value) => Math.abs(value)],
]);

/** What a calculator's keys and copied texts use for the same signs. */
const SAME_SIGN = new Map([
  ["×", "*"],
  ["÷", "/"],
  ["−", "-"],
  ["–", "-"],
  ["—", "-"],
]);

const NAME = String.raw`\p{L}[\p{L}\p{M}\p{N}_]*`;
const TOKEN = new RegExp(
  String.raw`(?<space>\s*)(?:(?<number>[\d.]+)|(?<name>${NAME})|(?<sign>\S))`,
  "gu",
);

type Token =
  | { kind: "number"; value: number; text: string }
  | { kind: "function"; text: string }
  | { kind: "sign"; text: string };

export function isValueName(name: string): boolean {
  return (
    new RegExp(`^${NAME}$`, "u").test(name) &&
    !FUNCTIONS.has(name.toLowerCase())
  );
}

/** Works out a formula, and returns it with the numbers in place of the names. */
export function calculate(
  formula: string,
  values: Values,
): { result: number; formula: string } {
  const tokens: Token[] = [];
  let filledIn = "";
  for (const { space, token } of read(formula, (name) =>
    Object.hasOwn(values, name)
      ? numberFrom(name, values[name] ?? "")
      : undefined,
  )) {
    tokens.push(token);
    filledIn += space + token.text;
  }
  return { result: tidy(new Formula(tokens).workOut()), formula: filledIn };
}

/**
 * Why a formula can never be calculated, whatever its values will be. Null when
 * it can.
 */
export function problemWithFormula(
  formula: string,
  names: readonly string[],
): string | null {
  try {
    const tokens = [
      ...read(formula, (name) => (names.includes(name) ? UNKNOWN : undefined)),
    ].map(({ token }) => token);
    const result = new Formula(tokens).workOut();
    if (!Number.isNaN(result)) tidy(result);
    return null;
  } catch (error) {
    if (error instanceof PermanentError) return error.message;
    throw error;
  }
}

/** Each name becomes one number, so a value can never add a sign or a bracket. */
function* read(
  formula: string,
  numberFor: (name: string) => number | undefined,
): Generator<{ space: string; token: Token }> {
  for (const { groups = {} } of formula.matchAll(TOKEN)) {
    const { space = "", number, name, sign = "" } = groups;
    const token = number
      ? readNumber(number)
      : name
        ? readName(name, numberFor(name))
        : readSign(sign);
    yield { space, token };
  }
}

function readNumber(text: string): Token {
  const value = Number(text);
  if (Number.isNaN(value)) {
    throw new PermanentError(`“${text}” in the formula is not a number`);
  }
  return { kind: "number", value, text };
}

function readName(name: string, value: number | undefined): Token {
  if (value !== undefined) {
    const text = withoutExponent(value);
    return { kind: "number", value, text: value < 0 ? `(${text})` : text };
  }
  const text = name.toLowerCase();
  if (FUNCTIONS.has(text)) return { kind: "function", text };
  throw new PermanentError(
    `The formula uses “${name}”, which is neither one of its values nor a function. The functions are ${[...FUNCTIONS.keys()].join(", ")}`,
  );
}

function readSign(sign: string): Token {
  const text = SAME_SIGN.get(sign) ?? sign;
  if (!"+-*/%(),".includes(text)) {
    throw new PermanentError(`The formula cannot use “${sign}”`);
  }
  return { kind: "sign", text };
}

/** Commas only between groups of digits, as in 100,000 or 1,00,000. */
const NUMBER =
  /^[+-]?(?:(?:\d+|\d{1,3}(?:,\d{2,3})*,\d{3})(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

/**
 * Reads a value from an earlier step as a number. A currency sign before or
 * after it is left out.
 *
 * An empty value is 0, because an empty cell or form field means “nothing yet”.
 * Anything else that is not one clear number fails, such as `N/A`, `12.5%`, `₹`
 * alone, `12 34`, or `1.234,56`. A wrong total would be worse than a failed step.
 */
function numberFrom(name: string, given: string | number): number {
  const text = String(given).trim();
  if (text === "") return 0;
  const number = text
    .replace(/^([+-]?)[$€£₹¥]\s*/, "$1")
    .replace(/\s*[$€£₹¥]$/, "");
  const value = Number(number.replaceAll(",", ""));
  if (!NUMBER.test(number) || !Number.isFinite(value)) {
    throw new PermanentError(`The value “${name}” is not a number: “${text}”`);
  }
  return value;
}

/** Works the formula out while reading it from left to right. */
class Formula {
  private place = 0;
  constructor(private readonly tokens: readonly Token[]) {}

  workOut(): number {
    try {
      const result = this.sum();
      const extra = this.tokens[this.place];
      if (extra) {
        throw new PermanentError(
          extra.text === ")"
            ? "The formula has a closing bracket without an opening one"
            : `Something is missing before “${extra.text}” in the formula`,
        );
      }
      return result;
    } catch (error) {
      // Thousands of brackets inside each other.
      if (error instanceof RangeError) {
        throw new PermanentError("The formula is too long to work out");
      }
      throw error;
    }
  }

  private sum(): number {
    let result = this.product();
    for (;;) {
      if (this.take("+")) result += this.product();
      else if (this.take("-")) result -= this.product();
      else return result;
    }
  }

  private product(): number {
    let result = this.signed();
    for (;;) {
      if (this.take("*")) result *= this.signed();
      else if (this.take("/")) result /= this.divisor();
      // What is left after dividing, not a percentage.
      else if (this.take("%")) result %= this.divisor();
      else return result;
    }
  }

  private divisor(): number {
    const value = this.signed();
    if (value === 0) throw new PermanentError("The formula divides by zero");
    return value;
  }

  private signed(): number {
    if (this.take("-")) return -this.signed();
    if (this.take("+")) return this.signed();
    return this.single();
  }

  private single(): number {
    const token = this.tokens[this.place++];
    if (!token) throw new PermanentError("The formula ends too early");
    if (token.kind === "number") return token.value;
    if (token.text === "(") return this.closed(this.sum());
    if (token.kind === "sign") {
      throw new PermanentError(
        `A number is missing before “${token.text}” in the formula`,
      );
    }
    return this.call(token.text);
  }

  private call(name: string): number {
    if (!this.take("(")) {
      throw new PermanentError(`Write ${name} with brackets: ${name}(…)`);
    }
    const numbers = [this.sum()];
    while (this.take(",")) numbers.push(this.sum());
    const most = name === "round" ? 2 : 1;
    if (numbers.length > most) {
      throw new PermanentError(`${name}() takes at most ${most} number(s)`);
    }
    return this.closed(FUNCTIONS.get(name)?.(...numbers) ?? Number.NaN);
  }

  private closed(value: number): number {
    if (!this.take(")")) {
      throw new PermanentError("A bracket in the formula is never closed");
    }
    return value;
  }

  private take(sign: string): boolean {
    const token = this.tokens[this.place];
    if (token?.kind !== "sign" || token.text !== sign) return false;
    this.place++;
    return true;
  }
}

/**
 * Keeps 15 digits, so that 0.1 + 0.2 is 0.3. Fewer would change large whole
 * numbers.
 */
function tidy(value: number): number {
  const result = Number(value.toPrecision(15));
  if (!Number.isFinite(result)) {
    throw new PermanentError("The result is too large to write as a number");
  }
  return result;
}

/** Writes 0.0000001 instead of 1e-7. */
function withoutExponent(value: number): string {
  const text = String(value);
  const [, sign = "", whole = "", rest = "", exponent] =
    /^(-?)(\d+)\.?(\d*)e([+-]\d+)$/.exec(text) ?? [];
  if (exponent === undefined) return text;
  const digits = whole + rest;
  const point = whole.length + Number(exponent);
  if (point <= 0) return `${sign}0.${"0".repeat(-point)}${digits}`;
  return `${sign}${digits.padEnd(point, "0")}`;
}
