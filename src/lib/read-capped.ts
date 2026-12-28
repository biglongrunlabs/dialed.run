import { counted } from "./counted";

/**
 * Read a body, at most `limit` bytes of it, and stop reading when it passes
 * them. A cap on an already-buffered body is no cap: it has already been held
 * in a 128 MB isolate. Content-Length is a claim, not a measurement, so it is
 * only an early reject.
 *
 * `tooLarge` builds the caller's own error from what went over. A message with
 * no body reads as empty.
 */
export async function readCappedText(
  message: Request | Response,
  limit: number,
  tooLarge: (detail: string) => Error,
): Promise<string> {
  return new TextDecoder().decode(
    await readCappedBytes(message, limit, tooLarge),
  );
}

export async function readCappedBytes(
  message: Request | Response,
  limit: number,
  tooLarge: (detail: string) => Error,
): Promise<Uint8Array<ArrayBuffer>> {
  // `Number(null)` is 0, so a missing header needs no branch of its own.
  const claimed = Number(message.headers.get("content-length"));
  if (claimed > limit)
    throw tooLarge(`declares ${counted(claimed, "byte", "bytes")}`);
  return readCappedStream(message.body, limit, tooLarge);
}

async function readCappedStream(
  body: ReadableStream<Uint8Array> | null,
  limit: number,
  tooLarge: (detail: string) => Error,
): Promise<Uint8Array<ArrayBuffer>> {
  const chunks: Uint8Array[] = [];
  let total = 0;
  if (body !== null) {
    const reader = body.getReader();
    try {
      let isDone = false;
      while (!isDone) {
        const chunk = await reader.read();
        isDone = chunk.done;
        if (chunk.value === undefined) continue;
        total += chunk.value.byteLength;
        if (total > limit)
          throw tooLarge(`exceeded ${counted(limit, "byte", "bytes")}`);
        chunks.push(chunk.value);
      }
    } finally {
      await reader.cancel();
    }
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}
