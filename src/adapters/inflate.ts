import { MAX_DECOMPRESSED_BYTES, type InflateFn } from '../core/fileParsers';

/**
 * Browser-native Deflate/Inflate adapter using Web Streams DecompressionStream (0 external deps).
 */
export const browserInflate: InflateFn = async (
  compressed: Uint8Array,
  rawDeflate: boolean,
  maxOutputBytes: number = MAX_DECOMPRESSED_BYTES
): Promise<Uint8Array> => {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Current browser does not support native DecompressionStream.');
  }

  const format = rawDeflate ? 'deflate-raw' : 'deflate';
  const ds = new DecompressionStream(format);
  const writer = ds.writable.getWriter();
  const safeCopy = new Uint8Array(compressed.byteLength);
  safeCopy.set(compressed);
  await writer.write(safeCopy);
  await writer.close();

  const reader = ds.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxOutputBytes) {
        await reader.cancel();
        throw new Error('Decompressed stream exceeded safety size limit.');
      }
      chunks.push(value);
    }
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
};
