/**
 * Unified 9-Format Server-Side File Validator & Trusted Text Extractor
 * Shared across `POST /materials`, `POST /campaigns/:slug/submissions`, and `POST /admin/submissions/:id/approve`.
 *
 * Uses the single-source zero-DOM shared subset synced from `src/core/` via `scripts/sync-edge-shared.mjs`.
 */

import { edgeBoundedInflate } from './edgeInflate.ts';
import { hasUnsafeJsonStructure, MAX_RAW_TEXT_CHARS } from './security.ts';
import {
  parseFinDeckCoursePackV2FromObject,
  parseFinDeckPackJson,
} from './shared/core/documentPack.ts';
import {
  extractTextFromHtml,
  parseDocxBytes,
  parsePptxBytes,
  sanitizeFileName,
} from './shared/core/fileParsers.ts';
import { decodeUtf8Strict, inspectLegacyOfficeBinary } from './shared/core/ooxmlSecurity.ts';
import type {
  MaterialFormat,
  MaterialIndexingPolicy,
  MaterialParseStatus,
  PptxDeckMeta,
} from './shared/data/materialsTypes.ts';
import type { ParsedDocumentPack } from './shared/core/documentPack.ts';

export const ALL_CANONICAL_FORMATS: readonly MaterialFormat[] = [
  'md',
  'pdf',
  'docx',
  'pptx',
  'doc',
  'ppt',
  'html',
  'txt',
  'json',
] as const;

export const FORMAT_CANONICAL_MIME: Record<MaterialFormat, string> = {
  md: 'text/markdown',
  txt: 'text/plain',
  html: 'text/html',
  json: 'application/json',
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  doc: 'application/msword',
  ppt: 'application/vnd.ms-powerpoint',
};

export function isCanonicalFormat(raw: string): raw is MaterialFormat {
  return Object.prototype.hasOwnProperty.call(FORMAT_CANONICAL_MIME, raw);
}

/**
 * Forces the stored & downloaded filename to terminate with the validated canonical `.${format}` extension,
 * preventing extension spoofing (e.g. a PDF named `notes.pdf.html` or `notes.exe`).
 */
export function enforceCanonicalFileName(rawName: string, format: MaterialFormat): string {
  const clean = sanitizeFileName(rawName || `material.${format}`);
  const expectedExt = `.${format}`;
  if (clean.toLowerCase().endsWith(expectedExt)) {
    return clean;
  }
  const lastDot = clean.lastIndexOf('.');
  const stem = (lastDot > 0 ? clean.slice(0, lastDot) : clean)
    .replace(/\.+$/g, '')
    .trim();
  const base = (stem || 'material').slice(0, Math.max(1, 140 - expectedExt.length));
  return `${base}${expectedExt}`;
}

function containsAsciiBytes(haystack: Uint8Array, needle: string): boolean {
  const n = needle.length;
  if (n === 0 || haystack.length < n) return false;
  const first = needle.charCodeAt(0);
  for (let i = 0; i <= haystack.length - n; i += 1) {
    if (haystack[i] !== first) continue;
    let ok = true;
    for (let j = 1; j < n; j += 1) {
      if (haystack[i + j] !== needle.charCodeAt(j)) {
        ok = false;
        break;
      }
    }
    if (ok) return true;
  }
  return false;
}

export interface ValidatedFileOutcome {
  format: MaterialFormat;
  canonicalMime: string;
  cleanFileName: string;
  parseStatus: MaterialParseStatus;
  indexingPolicy: MaterialIndexingPolicy;
  extractedRawText: string;
  pptxMeta?: PptxDeckMeta;
  packParsed?: ParsedDocumentPack;
}

export type FileValidationResult =
  | { ok: true; value: ValidatedFileOutcome }
  | { ok: false; status: 400; code: string; error: string };

/**
 * Validates bytes strictly against the declared `format` and optionally extracts trusted `raw_text`.
 * Rejects spoofed legacy Office formats with `ERR_LEGACY_FORMAT_MISMATCH`.
 */
export async function validateAndExtractUploadedFile(
  rawFormat: string,
  rawFileName: string,
  bytes: Uint8Array,
  options?: { extractTrustedText?: boolean }
): Promise<FileValidationResult> {
  const fmt = rawFormat.trim().toLowerCase();
  if (!isCanonicalFormat(fmt)) {
    return {
      ok: false,
      status: 400,
      code: 'UNSUPPORTED_FORMAT',
      error: `Unsupported material format: ${rawFormat}.`,
    };
  }
  if (bytes.byteLength <= 0) {
    return {
      ok: false,
      status: 400,
      code: 'EMPTY_FILE',
      error: 'Uploaded file is empty.',
    };
  }

  const canonicalMime = FORMAT_CANONICAL_MIME[fmt];
  const cleanFileName = enforceCanonicalFileName(rawFileName, fmt);
  const extractText = options?.extractTrustedText !== false;

  if (fmt === 'md' || fmt === 'txt' || fmt === 'html') {
    const probeLen = Math.min(bytes.length, 8192);
    for (let i = 0; i < probeLen; i += 1) {
      if (bytes[i] === 0) {
        return {
          ok: false,
          status: 400,
          code: 'BINARY_DISGUISED_AS_TEXT',
          error: `Binary NUL bytes detected in ${fmt.toUpperCase()} upload.`,
        };
      }
    }
    let decoded: string;
    try {
      decoded = decodeUtf8Strict(bytes);
    } catch {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_UTF8',
        error: `Uploaded ${fmt.toUpperCase()} file is not valid UTF-8.`,
      };
    }
    const rawText = extractText
      ? fmt === 'html'
        ? extractTextFromHtml(decoded).text.slice(0, MAX_RAW_TEXT_CHARS)
        : decoded.replace(/\u0000/g, '').slice(0, MAX_RAW_TEXT_CHARS)
      : '';
    return {
      ok: true,
      value: {
        format: fmt,
        canonicalMime,
        cleanFileName,
        parseStatus: 'parsed',
        indexingPolicy: 'indexable',
        extractedRawText: rawText,
      },
    };
  }

  if (fmt === 'json') {
    if (bytes.byteLength > 1_500_000) {
      return {
        ok: false,
        status: 400,
        code: 'JSON_PACK_TOO_LARGE',
        error: 'JSON pack file exceeds 1.5 MB limit.',
      };
    }
    let decoded: string;
    let parsed: unknown;
    try {
      decoded = decodeUtf8Strict(bytes);
      parsed = JSON.parse(decoded);
    } catch {
      return {
        ok: false,
        status: 400,
        code: 'MALFORMED_JSON',
        error: 'Uploaded JSON file is malformed UTF-8 or invalid JSON.',
      };
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || hasUnsafeJsonStructure(parsed)) {
      return {
        ok: false,
        status: 400,
        code: 'UNSAFE_JSON_STRUCTURE',
        error: 'Uploaded JSON file has unsafe or disallowed structure.',
      };
    }
    let packParsed: ParsedDocumentPack | undefined;
    const obj = parsed as Record<string, unknown>;
    if (obj.schema === 'findeck-pack/v1') {
      const packRes = parseFinDeckPackJson(decoded);
      if (!packRes.ok) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_FINDECK_PACK',
          error: packRes.error,
        };
      }
      packParsed = packRes.pack;
    } else if (obj.schema === 'findeck-course/v2') {
      // Reuse already-parsed object (strictly single JSON.parse, pre-bounded to 1.5 MB above)
      const courseRes = parseFinDeckCoursePackV2FromObject(obj);
      if (!courseRes.ok) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_FINDECK_PACK',
          error: courseRes.error,
        };
      }
      packParsed = courseRes.pack;
    }
    const rawText = extractText
      ? (packParsed?.rawText ?? decoded).replace(/\u0000/g, '').slice(0, MAX_RAW_TEXT_CHARS)
      : '';
    return {
      ok: true,
      value: {
        format: fmt,
        canonicalMime,
        cleanFileName,
        parseStatus: 'parsed',
        indexingPolicy: 'indexable',
        extractedRawText: rawText,
        packParsed,
      },
    };
  }

  if (fmt === 'pdf') {
    const hasHeader =
      bytes.length >= 16 &&
      bytes[0] === 0x25 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x44 &&
      bytes[3] === 0x46 &&
      bytes[4] === 0x2d;
    const hasEof = containsAsciiBytes(bytes.subarray(Math.max(0, bytes.length - 2048)), '%%EOF');
    if (!hasHeader || !hasEof) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_PDF_STRUCTURE',
        error: 'Uploaded file does not have valid %PDF- header and %%EOF trailer.',
      };
    }
    return {
      ok: true,
      value: {
        format: fmt,
        canonicalMime,
        cleanFileName,
        parseStatus: 'parsed',
        indexingPolicy: 'indexable',
        extractedRawText: '',
      },
    };
  }

  if (fmt === 'docx') {
    try {
      const parsed = await parseDocxBytes(bytes, edgeBoundedInflate);
      return {
        ok: true,
        value: {
          format: fmt,
          canonicalMime,
          cleanFileName,
          parseStatus: 'parsed',
          indexingPolicy: 'indexable',
          extractedRawText: extractText
            ? parsed.text.replace(/\u0000/g, '').slice(0, MAX_RAW_TEXT_CHARS)
            : '',
        },
      };
    } catch (err) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_DOCX_ARCHIVE',
        error: err instanceof Error ? err.message : 'DOCX structural validation failed.',
      };
    }
  }

  if (fmt === 'pptx') {
    try {
      const parsed = await parsePptxBytes(bytes, edgeBoundedInflate);
      return {
        ok: true,
        value: {
          format: fmt,
          canonicalMime,
          cleanFileName,
          parseStatus: 'parsed',
          indexingPolicy: 'indexable',
          extractedRawText: extractText
            ? parsed.text.replace(/\u0000/g, '').slice(0, MAX_RAW_TEXT_CHARS)
            : '',
          pptxMeta: parsed.meta,
        },
      };
    } catch (err) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_PPTX_ARCHIVE',
        error: err instanceof Error ? err.message : 'PPTX structural validation failed.',
      };
    }
  }

  // Legacy binary .doc / .ppt strict OLE2 CFB validation
  const legacyCheck = inspectLegacyOfficeBinary(bytes);
  if (legacyCheck.kind !== 'ole2') {
    return {
      ok: false,
      status: 400,
      code: legacyCheck.code || 'ERR_LEGACY_FORMAT_MISMATCH',
      error: legacyCheck.message,
    };
  }
  return {
    ok: true,
    value: {
      format: fmt,
      canonicalMime,
      cleanFileName,
      parseStatus: 'legacy_binary',
      indexingPolicy: 'skip',
      extractedRawText: '',
    },
  };
}
