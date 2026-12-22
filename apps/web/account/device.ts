/**
 * The first match wins, and browsers name each other: Edge and Opera also say
 * “Chrome”, and Chrome says “Safari”. So the more exact name comes first.
 */
const BROWSERS: ReadonlyArray<[RegExp, string]> = [
  [/\bEdg(?:e|A|iOS)?\//, "Edge"],
  [/\b(?:OPR|Opera)\//, "Opera"],
  [/\bSamsungBrowser\//, "Samsung Internet"],
  [/\bFirefox\/|\bFxiOS\//, "Firefox"],
  [/\bCriOS\//, "Chrome"],
  [/\bChrome\/|\bChromium\//, "Chrome"],
  [/\bSafari\//, "Safari"],
  [/\bcurl\/|\bwget\//i, "Command line"],
  [/\bPostmanRuntime\//, "Postman"],
];

const OPERATING_SYSTEMS: ReadonlyArray<[RegExp, string]> = [
  [/\bWindows NT\b|\bWindows\b/, "Windows"],
  [/\bAndroid\b/, "Android"],
  // iPadOS 13+ masquerades as desktop Safari, so iPad must precede Mac OS X.
  [/\biPad\b/, "iPadOS"],
  [/\biPhone\b|\biPod\b/, "iOS"],
  [/\bMac OS X\b|\bMacintosh\b/, "macOS"],
  [/\bCrOS\b/, "ChromeOS"],
  [/\bLinux\b|\bX11\b/, "Linux"],
];

const firstMatch = (table: ReadonlyArray<[RegExp, string]>, agent: string) =>
  table.find(([pattern]) => pattern.test(agent))?.[1];

/** Such as “Chrome on Windows”, so a person can tell which device it is. */
export function deviceName(userAgent: string | null): string {
  const agent = userAgent ?? "";
  const known = [
    firstMatch(BROWSERS, agent),
    firstMatch(OPERATING_SYSTEMS, agent),
  ].filter((name) => name !== undefined);
  return known.join(" on ") || "Unknown device";
}
