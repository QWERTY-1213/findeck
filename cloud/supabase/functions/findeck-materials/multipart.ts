/**
 * Bounded Single-Pass Streaming Multipart Form-Data Parser (Zero External Dependencies).
 *
 * Replaces unbounded `req.formData()` in Edge Functions:
 *   - Enforces hard total stream byte limit, part count cap (<= 4), max 1 file part,
 *     UTF-8 metadata byte cap (e.g., 192 KB for submissions, 256 KB for admin uploads),
 *     and cooperative AbortSignal cancellation (`reader.cancel()` -> 413/408).
 */

export interface BoundedMultipartLimits {
  maxTotalBytes: number;
  maxFileBytes: number;
  maxMetadataBytes: number;
  maxParts?: number;
  signal?: AbortSignal;
}

export interface ParsedMultipartPayload {
  metadataText: string;
  fileName: string;
  fileContentType: string;
  fileBytes: Uint8Array;
  fields: Record<string, string>;
}

export type BoundedMultipartResult =
  | { ok: true; value: ParsedMultipartPayload }
  | { ok: false; status: 400 | 408 | 413; code: string; error: string };

const CRLF = new Uint8Array([13, 10]);
const CRLF_CRLF = new Uint8Array([13, 10, 13, 10]);

function extractBoundary(contentType: string): string | null {
  if (!/^multipart\/form-data\b/i.test(contentType)) return null;
  const match = /;\s*boundary=(?:"([^"]+)"|([^\s;]+))/i.exec(contentType);
  const boundary = (match?.[1] ?? match?.[2] ?? '').trim();
  if (!boundary || boundary.length > 128) return null;
  return boundary;
}

function indexOfBytes(haystack: Uint8Array, needle: Uint8Array, fromIndex = 0): number {
  const hLen = haystack.length;
  const nLen = needle.length;
  if (nLen === 0) return fromIndex;
  if (fromIndex < 0 || hLen - fromIndex < nLen) return -1;
  const first = needle[0];
  outer: for (let i = fromIndex; i <= hLen - nLen; i += 1) {
    if (haystack[i] !== first) continue;
    for (let j = 1; j < nLen; j += 1) {
      if (haystack[i + j] !== needle[j]) continue outer;
    }
    return i;
  }
  return -1;
}

function parseContentDisposition(headerLine: string): { name: string; filename?: string } | null {
  const nameMatch = /\bname="([^"]+)"/i.exec(headerLine);
  if (!nameMatch) return null;
  const fileMatch = /\bfilename="([^"]*)"/i.exec(headerLine);
  const fileStarMatch = /\bfilename\*=UTF-8''([^\s;]+)/i.exec(headerLine);
  let filename = fileMatch?.[1];
  if (fileStarMatch?.[1]) {
    try {
      filename = decodeURIComponent(fileStarMatch[1]);
    } catch {
      // keep raw fallback
    }
  }
  return { name: nameMatch[1], filename };
}

export async function parseBoundedMultipart(
  req: Request,
  limits: BoundedMultipartLimits
): Promise<BoundedMultipartResult> {
  const contentType = req.headers.get('content-type') ?? '';
  const boundary = extractBoundary(contentType);
  if (!boundary) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_MULTIPART_HEADER',
      error: 'Expected multipart/form-data payload with valid boundary.',
    };
  }

  const contentLengthHeader = req.headers.get('content-length');
  if (contentLengthHeader !== null) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > limits.maxTotalBytes) {
      return {
        ok: false,
        status: 413,
        code: 'PAYLOAD_TOO_LARGE',
        error: `Multipart body exceeds ${limits.maxTotalBytes} byte cap.`,
      };
    }
  }

  if (!req.body) {
    return {
      ok: false,
      status: 400,
      code: 'EMPTY_BODY',
      error: 'Empty multipart body.',
    };
  }

  const maxParts = limits.maxParts ?? 4;
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  const onAbort = () => {
    void reader.cancel('Multipart read timed out').catch(() => undefined);
  };
  if (limits.signal) {
    if (limits.signal.aborted) {
      await reader.cancel('Aborted before read').catch(() => undefined);
      return { ok: false, status: 408, code: 'BODY_READ_TIMEOUT', error: 'Request body read timed out.' };
    }
    limits.signal.addEventListener('abort', onAbort, { once: true });
  }

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      total += value.byteLength;
      if (total > limits.maxTotalBytes) {
        await reader.cancel('Multipart stream exceeded byte cap').catch(() => undefined);
        return {
          ok: false,
          status: 413,
          code: 'PAYLOAD_TOO_LARGE',
          error: `Multipart stream exceeded ${limits.maxTotalBytes} byte cap.`,
        };
      }
      chunks.push(value);
    }
  } catch {
    if (limits.signal?.aborted) {
      return { ok: false, status: 408, code: 'BODY_READ_TIMEOUT', error: 'Request body read timed out.' };
    }
    return { ok: false, status: 400, code: 'STREAM_READ_ERROR', error: 'Failed reading multipart stream.' };
  } finally {
    if (limits.signal) {
      limits.signal.removeEventListener('abort', onAbort);
    }
  }

  if (limits.signal?.aborted) {
    return { ok: false, status: 408, code: 'BODY_READ_TIMEOUT', error: 'Request body read timed out.' };
  }

  const buffer = new Uint8Array(total);
  let writeOff = 0;
  for (const c of chunks) {
    buffer.set(c, writeOff);
    writeOff += c.byteLength;
  }
  // Free streamed chunk references immediately to cut Edge Isolate peak RAM
  chunks.length = 0;

  const enc = new TextEncoder();
  const dec = new TextDecoder('utf-8');
  const delim = enc.encode(`--${boundary}`);
  const firstPos = indexOfBytes(buffer, delim, 0);
  if (firstPos < 0) {
    return { ok: false, status: 400, code: 'MALFORMED_MULTIPART', error: 'Multipart boundary not found.' };
  }

  let cursor = firstPos + delim.length;
  let partCount = 0;
  let fileCount = 0;
  let fileBytes: Uint8Array | null = null;
  let fileName = '';
  let fileContentType = 'application/octet-stream';
  let metadataText: string | null = null;
  const fields: Record<string, string> = Object.create(null) as Record<string, string>;

  while (cursor < buffer.length) {
    // Check closing '--'
    if (buffer[cursor] === 45 && buffer[cursor + 1] === 45) {
      break;
    }
    // Consume CRLF after boundary
    if (buffer[cursor] === 13 && buffer[cursor + 1] === 10) {
      cursor += 2;
    } else if (buffer[cursor] === 10) {
      cursor += 1;
    } else {
      return { ok: false, status: 400, code: 'MALFORMED_MULTIPART', error: 'Invalid multipart boundary delimiter.' };
    }

    partCount += 1;
    if (partCount > maxParts) {
      return {
        ok: false,
        status: 400,
        code: 'TOO_MANY_PARTS',
        error: `Multipart payload exceeded maximum of ${maxParts} parts.`,
      };
    }

    const headerEnd = indexOfBytes(buffer, CRLF_CRLF, cursor);
    if (headerEnd < 0 || headerEnd - cursor > 8192) {
      return { ok: false, status: 400, code: 'MALFORMED_PART_HEADERS', error: 'Malformed or oversized part headers.' };
    }

    const headerText = dec.decode(buffer.subarray(cursor, headerEnd));
    const bodyStart = headerEnd + 4;
    const nextDelim = indexOfBytes(buffer, delim, bodyStart);
    if (nextDelim < 0) {
      return { ok: false, status: 400, code: 'UNTERMINATED_PART', error: 'Unterminated multipart section.' };
    }

    // Strip the single trailing CRLF before boundary
    let bodyEnd = nextDelim;
    if (bodyEnd >= bodyStart + 2 && buffer[bodyEnd - 2] === CRLF[0] && buffer[bodyEnd - 1] === CRLF[1]) {
      bodyEnd -= 2;
    } else if (bodyEnd >= bodyStart + 1 && buffer[bodyEnd - 1] === 10) {
      bodyEnd -= 1;
    }

    const headerLines = headerText.split(/\r?\n/);
    let disp: { name: string; filename?: string } | null = null;
    let partMime = 'application/octet-stream';
    for (const line of headerLines) {
      const colon = line.indexOf(':');
      if (colon < 0) continue;
      const k = line.slice(0, colon).trim().toLowerCase();
      const v = line.slice(colon + 1).trim();
      if (k === 'content-disposition') {
        disp = parseContentDisposition(v);
      } else if (k === 'content-type') {
        partMime = v;
      }
    }

    if (!disp) {
      return { ok: false, status: 400, code: 'MISSING_CONTENT_DISPOSITION', error: 'Missing Content-Disposition header.' };
    }

    const partSlice = buffer.subarray(bodyStart, bodyEnd);
    if (disp.name === 'file' || disp.filename !== undefined) {
      fileCount += 1;
      if (fileCount > 1) {
        return { ok: false, status: 400, code: 'MULTIPLE_FILES_NOT_ALLOWED', error: 'Only a single file part is allowed.' };
      }
      if (partSlice.byteLength <= 0 || partSlice.byteLength > limits.maxFileBytes) {
        return {
          ok: false,
          status: partSlice.byteLength > limits.maxFileBytes ? 413 : 400,
          code: partSlice.byteLength > limits.maxFileBytes ? 'FILE_TOO_LARGE' : 'EMPTY_FILE',
          error: `File size must be between 1 B and ${limits.maxFileBytes} B.`,
        };
      }
      // Avoid duplicating large file payload when buffer overhead is small; copy only if tiny file inside huge buffer
      if (buffer.byteLength - partSlice.byteLength <= 262_144) {
        fileBytes = partSlice;
      } else {
        const copy = new Uint8Array(partSlice.byteLength);
        copy.set(partSlice);
        fileBytes = copy;
      }
      fileName = disp.filename ?? 'upload.bin';
      fileContentType = partMime;
    } else if (disp.name === 'metadata') {
      if (metadataText !== null) {
        return { ok: false, status: 400, code: 'DUPLICATE_METADATA_PART', error: 'Duplicate metadata part is not allowed.' };
      }
      if (partSlice.byteLength > limits.maxMetadataBytes) {
        return {
          ok: false,
          status: 413,
          code: 'METADATA_TOO_LARGE',
          error: `Metadata UTF-8 byte length exceeds ${limits.maxMetadataBytes} byte limit.`,
        };
      }
      metadataText = dec.decode(partSlice);
    } else {
      if (partSlice.byteLength > 8192) {
        return { ok: false, status: 413, code: 'FIELD_TOO_LARGE', error: 'Form field exceeds 8 KB cap.' };
      }
      if (disp.name !== '__proto__' && disp.name !== 'constructor' && disp.name !== 'prototype') {
        fields[disp.name] = dec.decode(partSlice);
      }
    }

    cursor = nextDelim + delim.length;
  }

  if (!fileBytes || metadataText === null) {
    return {
      ok: false,
      status: 400,
      code: 'MISSING_FILE_OR_METADATA',
      error: 'Missing required file or metadata part.',
    };
  }

  return {
    ok: true,
    value: {
      metadataText,
      fileName,
      fileContentType,
      fileBytes,
      fields,
    },
  };
}
