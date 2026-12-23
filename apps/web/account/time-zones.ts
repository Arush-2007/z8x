/** Node.js still lists these under the names they had long ago. */
const NEW_NAMES: Record<string, string> = {
  "Africa/Asmera": "Africa/Asmara",
  "America/Buenos_Aires": "America/Argentina/Buenos_Aires",
  "America/Godthab": "America/Nuuk",
  "Asia/Calcutta": "Asia/Kolkata",
  "Asia/Katmandu": "Asia/Kathmandu",
  "Asia/Rangoon": "Asia/Yangon",
  "Asia/Saigon": "Asia/Ho_Chi_Minh",
  "Atlantic/Faeroe": "Atlantic/Faroe",
  "Europe/Kiev": "Europe/Kyiv",
};

/** Every time zone, with the one that is saved. */
export function timeZones(saved: string): string[] {
  const listed = Intl.supportedValuesOf("timeZone").map(
    (zone) => NEW_NAMES[zone] ?? zone,
  );
  return [...new Set(["UTC", ...listed, saved])].sort();
}
