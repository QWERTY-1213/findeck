import { MAX_DECOMPRESSED_BYTES, type InflateFn } from '../core/fileParsers';

/**
 * Browser-native Deflate/Inflate adapter using Web Streams DecompressionStream (0 external deps).
 * Runs write & read concurrently so maxOutputBytes hard-stops zip bombs mid-stream without
 * buffering full output or leaving unhandled promise rejections on abort/corrupt streams.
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
  const reader = ds.readable.getReader();

  const safeCopy = new Uint8Array(compressed.byteLength);
  safeCopy.set(compressed);

  let aborted = false;
  let writeError: unknown = null;
  const writePromise = (async () => {
    try {
      await writer.write(safeCopy);
      await writer.close();
    } catch (err) {
      if (!aborted) {
        writeError = err;
      }
    }
  })();

  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxOutputBytes) {
          aborted = true;
          await reader.cancel().catch(() => {});
          await writer.abort().catch(() => {});
          throw new Error('Decompressed stream exceeded safety size limit.');
        }
        chunks.push(value);
      }
    }
    await writePromise;
    if (writeError) {
      throw writeError;
    }
  } catch (err) {
    aborted = true;
    await reader.cancel().catch(() => {});
    await writer.abort().catch(() => {});
    await writePromise;
    throw err;
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // ignore
    }
    try {
      writer.releaseLock();
    } catch {
      // ignore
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
