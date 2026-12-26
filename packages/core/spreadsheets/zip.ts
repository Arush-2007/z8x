/**
 * Writes a ZIP file piece by piece, so that a large one never lies in memory. The
 * format is described in PKWARE's APPNOTE. Every number in it is little-endian.
 */
export class ZipFile {
  private readonly entries: Entry[] = [];
  private size = 0;

  constructor(private readonly write: (bytes: Uint8Array) => Promise<void>) {}

  async add(name: string, texts: AsyncIterable<string>): Promise<void> {
    const entry = {
      name: new TextEncoder().encode(name),
      at: this.size,
      checksum: 0,
      size: 0,
      packedSize: 0,
    };
    await this.put(header(0x04034b50, [VERSION], entry, []));

    const source = ReadableStream.from(encoded(texts, entry));
    const packed = source.pipeThrough(new CompressionStream("deflate-raw"));
    for await (const bytes of packed) {
      entry.packedSize += bytes.byteLength;
      await this.put(bytes);
    }
    if (entry.size > LARGEST || this.size > LARGEST) {
      throw new Error("A ZIP file of this format holds at most 4 GB");
    }
    // The sizes are known only now, so they follow the content.
    await this.put(
      numbers([4, 0x08074b50], [4, entry.checksum], ...sizesOf(entry)),
    );
    this.entries.push(entry);
  }

  /** Writes the list of everything in it. */
  async finish(): Promise<void> {
    const start = this.size;
    for (const entry of this.entries) {
      await this.put(
        header(0x02014b50, [VERSION, VERSION], entry, [
          [2, 0],
          [2, 0],
          [2, 0],
          [4, 0],
          [4, entry.at],
        ]),
      );
    }
    const count = this.entries.length;
    await this.put(
      numbers(
        [4, 0x06054b50],
        ...[[2, 0] as const, [2, 0] as const, [2, count] as const],
        ...[[2, count] as const, [4, this.size - start] as const],
        ...[[4, start] as const, [2, 0] as const],
      ),
    );
  }

  private async put(bytes: Uint8Array): Promise<void> {
    this.size += bytes.byteLength;
    await this.write(bytes);
  }
}

interface Entry {
  name: Uint8Array;
  at: number;
  checksum: number;
  size: number;
  packedSize: number;
}

const LARGEST = 0xffffffff;
const VERSION = 20;
/** The sizes follow the content, and names are UTF-8. */
const FLAGS = 0x0808;
const DEFLATED = 8;
/** 1 January 1980, because the moment is of no use to anybody. */
const NO_DATE = 0x0021;

type Field = readonly [bytes: 2 | 4, value: number];

const sizesOf = ({ packedSize, size }: Entry): Field[] => [
  [4, packedSize],
  [4, size],
];

/** What stands before the content, and once more in the list at the end. */
function header(
  signature: number,
  versions: number[],
  entry: Entry,
  more: Field[],
): Uint8Array {
  return joined([
    numbers(
      [4, signature],
      ...versions.map((version): Field => [2, version]),
      [2, FLAGS],
      [2, DEFLATED],
      [2, 0],
      [2, NO_DATE],
      [4, entry.checksum],
      ...sizesOf(entry),
      [2, entry.name.byteLength],
      [2, 0],
      ...more,
    ),
    entry.name,
  ]);
}

function numbers(...fields: Field[]): Uint8Array {
  const bytes = new Uint8Array(fields.reduce((all, [size]) => all + size, 0));
  const view = new DataView(bytes.buffer);
  let at = 0;
  for (const [size, value] of fields) {
    if (size === 2) view.setUint16(at, value, true);
    else view.setUint32(at, value, true);
    at += size;
  }
  return bytes;
}

export function joined(parts: Uint8Array[]): Uint8Array {
  const all = new Uint8Array(
    parts.reduce((size, { byteLength }) => size + byteLength, 0),
  );
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.byteLength;
  }
  return all;
}

async function* encoded(texts: AsyncIterable<string>, entry: Entry) {
  const encoder = new TextEncoder();
  for await (const text of texts) {
    const bytes = encoder.encode(text);
    entry.checksum = checksum(bytes, entry.checksum);
    entry.size += bytes.byteLength;
    yield bytes;
  }
}

const REMAINDERS = Uint32Array.from({ length: 256 }, (_, byte) => {
  let value = byte;
  for (let bit = 0; bit < 8; bit++) {
    value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1;
  }
  return value;
});

/** The CRC-32 of the bytes, going on from that of the ones before. */
function checksum(bytes: Uint8Array, before: number): number {
  let value = ~before;
  for (const byte of bytes) {
    value = (REMAINDERS[(value ^ byte) & 0xff] ?? 0) ^ (value >>> 8);
  }
  return ~value >>> 0;
}
