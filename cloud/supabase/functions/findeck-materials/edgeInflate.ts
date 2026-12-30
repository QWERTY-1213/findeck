/**
 * Bounded streaming deflate/inflate for Deno Edge Runtime & Web Streams (Node 20+).
 * Enforces hard `maxOutputBytes` during streaming so zip-bombs abort before OOM.
 */

export const DEFAULT_MAX_INFLATE_BYTES = 5 * 1024 * 1024; // 5 MB single-entry cap

export async function edgeBoundedInflate(
  compressed: Uint8Array,
  rawDeflate: boolean,
  maxOutputBytes: number = DEFAULT_MAX_INFLATE_BYTES
): Promise<Uint8Array> {
  const cap = Math.max(1, Math.floor(maxOutputBytes));
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('DecompressionStream is unavailable in this runtime.');
  }

  const format = rawDeflate ? 'deflate-raw' : 'deflate';
  const ds = new DecompressionStream(format);
  const writer = ds.writable.getWriter();
  const reader = ds.readable.getReader();

  const copy = new Uint8Array(compressed.byteLength);
  copy.set(compressed);

  const writePromise = (async () => {
    try {
      await writer.write(copy);
      await writer.close();
    } catch {
      // Ignore write abort errors when reader cancels early due to zip-bomb cap
    }
  })();

  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      total += value.byteLength;
      if (total > cap) {
        await reader.cancel('Decompressed output exceeded security cap').catch(() => undefined);
        await writer.abort('Decompressed output exceeded security cap').catch(() => undefined);
        throw new Error(`Decompressed entry exceeded ${cap} byte security limit.`);
      }
      chunks.push(value);
    }
  } finally {
    await writePromise;
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}
