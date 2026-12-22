/**
 * Reads the exact bytes of a request, but never much more than `atMost`: a
 * sender may claim any size, or none. Returns null when there are more.
 */
export async function readBody(
  request: Request,
  atMost: number,
): Promise<Uint8Array | null> {
  if (Number(request.headers.get("content-length")) > atMost) return null;
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of request.body ?? []) {
    size += part.byteLength;
    if (size > atMost) return null;
    parts.push(part);
  }
  const body = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    body.set(part, at);
    at += part.byteLength;
  }
  return body;
}
