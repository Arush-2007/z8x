import { crc32, inflateRawSync } from "node:zlib";

/** The tabs of an Excel file as `writeWorkbook` makes it. Dates are numbers. */
export function readWorkbook(
  bytes: Uint8Array,
): { name: string; rows: (string | number | boolean | null)[][] }[] {
  const files = unzip(Buffer.from(bytes));
  const file = (name: string) => {
    const text = files.get(name);
    if (text === undefined) throw new Error(`“${name}” is missing`);
    return text;
  };
  const sheets = file("xl/workbook.xml").matchAll(/<sheet name="([^"]*)"/g);
  return [...sheets].map(([, name = ""], index) => {
    const sheet = file(`xl/worksheets/sheet${index + 1}.xml`);
    const rows = [...sheet.matchAll(/<row>(.*?)<\/row>/gs)];
    return {
      name: plain(name),
      rows: rows.map(([, row = ""]) =>
        [...row.matchAll(/<c([^>]*?)(?:\/>|>(.*?)<\/c>)/gs)].map(cell),
      ),
    };
  });
}

function cell([, kind = "", inside]: RegExpMatchArray) {
  if (inside === undefined) return null;
  const value = plain(inside.replace(/<[^>]*>/g, ""));
  if (kind.includes('t="inlineStr"')) return value;
  return kind.includes('t="b"') ? value === "1" : Number(value);
}

const plain = (text: string) =>
  text
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&amp;", "&")
    .replace(/_x([0-9a-f]{4})_/gi, (_, code) =>
      String.fromCharCode(Number.parseInt(code, 16)),
    );

/** Goes by the list at the end, as Excel does, and checks every sum. */
function unzip(zip: Buffer): Map<string, string> {
  const end = zip.lastIndexOf(Buffer.from("PK\x05\x06"));
  const files = new Map<string, string>();
  let at = zip.readUInt32LE(end + 16);
  for (let left = zip.readUInt16LE(end + 10); left > 0; left -= 1) {
    const nameLength = zip.readUInt16LE(at + 28);
    const name = zip.toString("utf8", at + 46, at + 46 + nameLength);
    const start = zip.readUInt32LE(at + 42) + 30 + nameLength;
    const packed = zip.subarray(start, start + zip.readUInt32LE(at + 20));
    const content = inflateRawSync(packed);
    if (
      crc32(content) !== zip.readUInt32LE(at + 16) ||
      content.byteLength !== zip.readUInt32LE(at + 24)
    ) {
      throw new Error(`“${name}” is broken`);
    }
    files.set(name, content.toString());
    at += 46 + nameLength;
  }
  return files;
}
