/**
 * Pure-TS Zero-Dependency ZIP32 Archive Builder (STORE mode, UTF-8 filenames)
 *
 * Invariants (Mini Program & Pure Node portable):
 *   - 0 DOM / 0 browser globals / ES2015-safe regexes
 *   - Reuses IEEE 802.3 CRC-32 from `ooxmlSecurity.ts`
 *   - Zero-copy payload chunking (`buildStoreZipChunks`) keeps browser peak memory minimal
 *   - Sets General Purpose Bit 11 (0x0800) so Windows Explorer, macOS Archive Utility,
 *     7-Zip, and Linux unzip preserve Chinese/UTF-8 filenames cleanly
 *   - Sanitizes path traversal, C0/C1/Bidi/zero-width chars, and multi-dot Windows reserved names
 *   - NFC + case-insensitive deduplication prevents silent overwrites on Windows/macOS filesystems
 */

import { computeCrc32 } from './ooxmlSecurity';

export const MAX_ZIP_BATCH_ENTRIES = 500;
export const MAX_ZIP_BATCH_TOTAL_BYTES = 180 * 1024 * 1024; // 180 MiB browser memory guardrail
export const MAX_ZIP32_ENTRIES = 65534; // 0xFFFF is reserved as ZIP64 sentinel
const MAX_ZIP32_UINT32 = 0xffffffff;
const MAX_ZIP_ENTRY_NAME_UTF8_BYTES = 180;
const ZIP_UTF8_EFS_FLAG = 0x0800;
export const SUBMISSIONS_MANIFEST_FILENAME = '00_投稿清单.txt';

const WINDOWS_RESERVED_BASENAMES = new Set([
  'con',
  'prn',
  'aux',
  'nul',
  'com1',
  'com2',
  'com3',
  'com4',
  'com5',
  'com6',
  'com7',
  'com8',
  'com9',
  'com\u00b9',
  'com\u00b2',
  'com\u00b3',
  'lpt1',
  'lpt2',
  'lpt3',
  'lpt4',
  'lpt5',
  'lpt6',
  'lpt7',
  'lpt8',
  'lpt9',
  'lpt\u00b9',
  'lpt\u00b2',
  'lpt\u00b3',
]);

// C0, DEL, C1 (including 8-bit CSI 0x9B and NEL 0x85), Arabic letter mark, zero-width, Bidi, LS/PS, BOM
const DANGEROUS_TEXT_CHARS_RE =
  /[\u0000-\u001F\u007F-\u009F\u061C\u200B-\u200F\u2028-\u202E\u2066-\u2069\uFEFF]/g;

let sharedTextEncoder: TextEncoder | null | undefined;

export interface ZipSourceEntry {
  name: string;
  bytes: Uint8Array;
  modifiedAtMs?: number;
}

export interface BuildZipOptions {
  maxEntries?: number;
  maxTotalBytes?: number;
  nowMs?: number;
}

export interface BuiltZipEntryRecord {
  originalName: string;
  entryName: string;
  sizeBytes: number;
  crc32: number;
}

export interface BuildZipChunksResult {
  chunks: Uint8Array[];
  totalBytes: number;
  entries: BuiltZipEntryRecord[];
}

export interface BuildZipResult {
  bytes: Uint8Array;
  entries: BuiltZipEntryRecord[];
}

export interface SubmissionManifestRow {
  submissionId: string;
  title: string;
  originalFileName: string;
  zipEntryName: string | null;
  status: string;
  format: string;
  sizeBytes: number;
  submitterAlias: string;
  submitterNote: string;
  contentSha256: string | null;
  createdAtMs: number;
  outcome: 'included' | 'failed';
  errorReason?: string;
}

export interface BatchSubmissionPackInput {
  submissionId: string;
  title: string;
  originalFileName: string;
  fallbackFileName?: string;
  status: string;
  format: string;
  sizeBytes: number;
  submitterAlias: string;
  submitterNote: string;
  contentSha256: string | null;
  createdAtMs: number;
  bytes: Uint8Array | null;
  errorReason?: string;
}

export interface BuiltSubmissionsBatchZip {
  chunks: Uint8Array[];
  totalBytes: number;
  includedCount: number;
  failedCount: number;
  manifestFileName: string;
  rows: SubmissionManifestRow[];
}

/**
 * Pure ES2015 UTF-8 encoder (used as fallback when TextEncoder is unavailable and tested directly).
 */
export function encodeUtf8Fallback(input: string): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < input.length; i += 1) {
    let cp = input.charCodeAt(i);
    if (cp >= 0xd800 && cp <= 0xdbff && i + 1 < input.length) {
      const next = input.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        cp = ((cp - 0xd800) << 10) + (next - 0xdc00) + 0x10000;
        i += 1;
      } else {
        cp = 0xfffd;
      }
    } else if (cp >= 0xdc00 && cp <= 0xdfff) {
      cp = 0xfffd;
    }

    if (cp < 0x80) {
      out.push(cp);
    } else if (cp < 0x800) {
      out.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    } else if (cp < 0x10000) {
      out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    } else {
      out.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f)
      );
    }
  }
  return new Uint8Array(out);
}

/**
 * Portable UTF-8 encoder (cached TextEncoder fast path + pure ES2015 fallback).
 */
export function encodeUtf8Bytes(input: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') {
    if (!sharedTextEncoder) {
      sharedTextEncoder = new TextEncoder();
    }
    return sharedTextEncoder.encode(input);
  }
  return encodeUtf8Fallback(input);
}

function truncateCodeUnitsSafe(text: string, maxUnits: number): string {
  if (maxUnits <= 0) return '';
  if (text.length <= maxUnits) return text;
  let end = maxUnits;
  // Never slice between a UTF-16 high/low surrogate pair
  const lastCode = text.charCodeAt(end - 1);
  if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
    end -= 1;
  }
  return text.slice(0, end);
}

function truncateUtf8Safe(text: string, maxBytes: number): string {
  if (maxBytes <= 0) return '';
  if (encodeUtf8Bytes(text).byteLength <= maxBytes) return text;
  let out = '';
  let used = 0;
  for (let i = 0; i < text.length; i += 1) {
    let ch = text[i];
    const code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        ch = text.slice(i, i + 2);
        i += 1;
      }
    }
    const chLen = encodeUtf8Bytes(ch).byteLength;
    if (used + chLen > maxBytes) break;
    out += ch;
    used += chLen;
  }
  return out;
}

function splitFileNameExt(fileName: string): { stem: string; ext: string } {
  const dot = fileName.lastIndexOf('.');
  if (dot > 0 && dot < fileName.length - 1) {
    const ext = fileName.slice(dot);
    if (ext.length <= 16 && /^\.[A-Za-z0-9]+$/.test(ext)) {
      return { stem: fileName.slice(0, dot), ext };
    }
  }
  return { stem: fileName, ext: '' };
}

function cleanSingleSegmentRaw(raw: string): string {
  const withoutDirs = String(raw || '')
    .split(/[\\/]/)
    .pop() ?? '';

  return withoutDirs
    .replace(DANGEROUS_TEXT_CHARS_RE, '')
    .replace(/[<>:"|?*]/g, '_')
    .replace(/\.{2,}/g, '.')
    .replace(/^[\s.]+|[\s.]+$/g, '')
    .trim();
}

function isWindowsReservedStem(stem: string): boolean {
  const lower = stem.toLowerCase();
  if (WINDOWS_RESERVED_BASENAMES.has(lower)) return true;
  // Win32 treats `CON.tar.gz`, `nul.pdf.bak`, etc. (first dot-delimited token) as reserved device names
  const firstDot = lower.indexOf('.');
  if (firstDot > 0) {
    const baseToken = lower.slice(0, firstDot).replace(/[\s]+$/g, '');
    if (WINDOWS_RESERVED_BASENAMES.has(baseToken)) return true;
  }
  return false;
}

function normalizeDedupKey(name: string): string {
  const normalized = typeof name.normalize === 'function' ? name.normalize('NFC') : name;
  return normalized.toLowerCase();
}

/**
 * Flattens and sanitizes any raw filename into a single-segment, cross-platform-safe ZIP entry name.
 */
export function sanitizeZipEntryFileName(rawName: string, fallbackName = 'file.bin'): string {
  let cleaned = cleanSingleSegmentRaw(rawName);
  if (!cleaned) {
    cleaned = cleanSingleSegmentRaw(fallbackName) || 'file.bin';
  }

  let { stem, ext } = splitFileNameExt(cleaned);
  stem = stem.replace(/^[\s.]+|[\s.]+$/g, '').trim();
  if (!stem) {
    stem = 'file';
  }
  if (isWindowsReservedStem(stem)) {
    stem = `_${stem}`;
  }

  const extBytes = encodeUtf8Bytes(ext).byteLength;
  const maxStemBytes = Math.max(12, MAX_ZIP_ENTRY_NAME_UTF8_BYTES - extBytes);
  const safeStem = truncateUtf8Safe(stem, maxStemBytes).replace(/[\s.]+$/g, '') || 'file';
  return `${safeStem}${ext}`;
}

/**
 * Allocates a unique NFC + case-insensitive ZIP entry name within `usedLowerNames`.
 */
export function deduplicateZipEntryName(
  sanitizedName: string,
  usedLowerNames: Set<string>
): string {
  const initialKey = normalizeDedupKey(sanitizedName);
  if (!usedLowerNames.has(initialKey)) {
    usedLowerNames.add(initialKey);
    return sanitizedName;
  }

  const { stem, ext } = splitFileNameExt(sanitizedName);
  const extBytes = encodeUtf8Bytes(ext).byteLength;
  for (let n = 2; n <= 9999; n += 1) {
    const suffix = ` (${n})`;
    const suffixBytes = encodeUtf8Bytes(suffix).byteLength;
    const maxStemBytes = Math.max(8, MAX_ZIP_ENTRY_NAME_UTF8_BYTES - extBytes - suffixBytes);
    const trimmedStem = truncateUtf8Safe(stem, maxStemBytes).replace(/[\s.]+$/g, '') || 'file';
    const candidate = `${trimmedStem}${suffix}${ext}`;
    const key = normalizeDedupKey(candidate);
    if (!usedLowerNames.has(key)) {
      usedLowerNames.add(key);
      return candidate;
    }
  }
  throw new Error('ZIP 重名文件过多，无法分配唯一文件名。 / Too many duplicate ZIP filenames.');
}

function toSafeValidDate(timestampMs: number, fallbackMs = Date.now()): Date {
  if (Number.isFinite(timestampMs)) {
    const d = new Date(timestampMs);
    if (!Number.isNaN(d.getTime())) return d;
  }
  const fb = new Date(Number.isFinite(fallbackMs) ? fallbackMs : Date.now());
  return Number.isNaN(fb.getTime()) ? new Date(0) : fb;
}

/**
 * Converts a JS epoch timestamp into standard MS-DOS 16-bit time & date fields (clamped 1980..2107).
 */
export function toDosDateTime(timestampMs: number): { dosTime: number; dosDate: number } {
  const d = toSafeValidDate(timestampMs);
  let year = d.getFullYear();
  let month = d.getMonth() + 1;
  let day = d.getDate();
  let hours = d.getHours();
  let minutes = d.getMinutes();
  let seconds = d.getSeconds();

  if (year < 1980) {
    year = 1980;
    month = 1;
    day = 1;
    hours = 0;
    minutes = 0;
    seconds = 0;
  } else if (year > 2107) {
    year = 2107;
    month = 12;
    day = 31;
    hours = 23;
    minutes = 59;
    seconds = 58;
  }

  const dosTime = ((hours & 0x1f) << 11) | ((minutes & 0x3f) << 5) | ((seconds >> 1) & 0x1f);
  const dosDate = (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f);
  return { dosTime: dosTime & 0xffff, dosDate: dosDate & 0xffff };
}

interface PreparedZipEntry {
  originalName: string;
  entryName: string;
  nameBytes: Uint8Array;
  data: Uint8Array;
  crc32: number;
  dosTime: number;
  dosDate: number;
  localOffset: number;
}

function resolveBoundedOptions(options?: BuildZipOptions): {
  maxEntries: number;
  maxTotalBytes: number;
  defaultNow: number;
} {
  const rawMaxEntries =
    typeof options?.maxEntries === 'number' && Number.isFinite(options.maxEntries)
      ? Math.floor(options.maxEntries)
      : MAX_ZIP_BATCH_ENTRIES;
  const maxEntries = Math.max(1, Math.min(MAX_ZIP32_ENTRIES, rawMaxEntries));

  const rawMaxBytes =
    typeof options?.maxTotalBytes === 'number' && Number.isFinite(options.maxTotalBytes)
      ? Math.floor(options.maxTotalBytes)
      : MAX_ZIP_BATCH_TOTAL_BYTES;
  const maxTotalBytes = Math.max(1024, Math.min(MAX_ZIP32_UINT32, rawMaxBytes));

  const defaultNow =
    typeof options?.nowMs === 'number' && Number.isFinite(options.nowMs)
      ? options.nowMs
      : Date.now();

  return { maxEntries, maxTotalBytes, defaultNow };
}

/**
 * Estimates conservative ZIP header + manifest byte overhead for preflight budgeting.
 */
export function estimateBatchZipOverheadBytes(itemCount: number): number {
  const n = Math.max(1, Math.floor(Number.isFinite(itemCount) ? itemCount : 1));
  // Each entry: 30 LFH + 46 CD + 2*180 filename = 436 B; generous manifest allowance ~3.2 KB/item + 64 KB base
  return Math.max(512 * 1024, 64 * 1024 + n * 3800);
}

/**
 * Builds a standards-compliant ZIP32 archive in STORE mode as zero-copy chunks
 * (`[localHeader+name, data, ..., centralDir+EOCD]`) suitable for direct `new Blob(chunks)`.
 */
export function buildStoreZipChunks(
  entries: readonly ZipSourceEntry[],
  options?: BuildZipOptions
): BuildZipChunksResult {
  const { maxEntries, maxTotalBytes, defaultNow } = resolveBoundedOptions(options);

  if (!Array.isArray(entries) || entries.length === 0) {
    throw new Error('没有可打包的文件。 / No files provided for ZIP archive.');
  }
  if (entries.length > maxEntries) {
    throw new Error(
      `单次最多打包 ${maxEntries} 份文件，请分批勾选下载。 / Exceeded max batch ZIP entry cap (${maxEntries}).`
    );
  }

  const usedLowerNames = new Set<string>();
  const prepared: PreparedZipEntry[] = [];
  let localAreaSize = 0;
  let centralDirSize = 0;

  for (let i = 0; i < entries.length; i += 1) {
    const src = entries[i];
    const clean = sanitizeZipEntryFileName(src.name, `file-${i + 1}.bin`);
    const uniqueName = deduplicateZipEntryName(clean, usedLowerNames);
    const nameBytes = encodeUtf8Bytes(uniqueName);
    const data = src.bytes;
    const size = data.byteLength;

    if (size > maxTotalBytes || size > MAX_ZIP32_UINT32) {
      throw new Error(
        `文件「${uniqueName}」超出单包大小上限。 / File "${uniqueName}" exceeds ZIP size limit.`
      );
    }

    const localOffset = localAreaSize;
    const localHeaderAndData = 30 + nameBytes.byteLength + size;
    const centralHeader = 46 + nameBytes.byteLength;

    localAreaSize += localHeaderAndData;
    centralDirSize += centralHeader;
    const projectedTotal = localAreaSize + centralDirSize + 22;

    if (projectedTotal > maxTotalBytes || projectedTotal > MAX_ZIP32_UINT32) {
      const limitMb = Math.max(1, Math.round(maxTotalBytes / (1024 * 1024)));
      throw new Error(
        `打包总体积超出安全上限（${limitMb} MB），请分批勾选下载。 / Total ZIP archive size exceeds ${limitMb} MB limit; please download in smaller batches.`
      );
    }

    const { dosTime, dosDate } = toDosDateTime(src.modifiedAtMs ?? defaultNow);
    const crc32 = computeCrc32(data);

    prepared.push({
      originalName: src.name,
      entryName: uniqueName,
      nameBytes,
      data,
      crc32,
      dosTime,
      dosDate,
      localOffset,
    });
  }

  const totalBytes = localAreaSize + centralDirSize + 22;
  const chunks: Uint8Array[] = [];

  for (const item of prepared) {
    const lh = new Uint8Array(30 + item.nameBytes.byteLength);
    const view = new DataView(lh.buffer, lh.byteOffset, lh.byteLength);
    view.setUint32(0, 0x04034b50, true); // Local file header signature
    view.setUint16(4, 20, true); // Version needed to extract (2.0)
    view.setUint16(6, ZIP_UTF8_EFS_FLAG, true); // General purpose bit flag (UTF-8)
    view.setUint16(8, 0, true); // Compression method: 0 (STORE)
    view.setUint16(10, item.dosTime, true);
    view.setUint16(12, item.dosDate, true);
    view.setUint32(14, item.crc32, true);
    view.setUint32(18, item.data.byteLength, true);
    view.setUint32(22, item.data.byteLength, true);
    view.setUint16(26, item.nameBytes.byteLength, true);
    view.setUint16(28, 0, true);
    lh.set(item.nameBytes, 30);

    chunks.push(lh);
    if (item.data.byteLength > 0) {
      chunks.push(item.data);
    }
  }

  const tail = new Uint8Array(centralDirSize + 22);
  const tailView = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
  let pos = 0;

  for (const item of prepared) {
    tailView.setUint32(pos, 0x02014b50, true); // Central directory file header signature
    tailView.setUint16(pos + 4, 20, true); // Version made by
    tailView.setUint16(pos + 6, 20, true); // Version needed to extract
    tailView.setUint16(pos + 8, ZIP_UTF8_EFS_FLAG, true); // General purpose bit flag (UTF-8)
    tailView.setUint16(pos + 10, 0, true); // Compression method: 0 (STORE)
    tailView.setUint16(pos + 12, item.dosTime, true);
    tailView.setUint16(pos + 14, item.dosDate, true);
    tailView.setUint32(pos + 16, item.crc32, true);
    tailView.setUint32(pos + 20, item.data.byteLength, true);
    tailView.setUint32(pos + 24, item.data.byteLength, true);
    tailView.setUint16(pos + 28, item.nameBytes.byteLength, true);
    tailView.setUint16(pos + 30, 0, true);
    tailView.setUint16(pos + 32, 0, true);
    tailView.setUint16(pos + 34, 0, true);
    tailView.setUint16(pos + 36, 0, true);
    tailView.setUint32(pos + 38, 0, true);
    tailView.setUint32(pos + 42, item.localOffset, true);
    pos += 46;

    tail.set(item.nameBytes, pos);
    pos += item.nameBytes.byteLength;
  }

  // End of Central Directory Record (EOCD, 0x06054b50)
  tailView.setUint32(pos, 0x06054b50, true);
  tailView.setUint16(pos + 4, 0, true);
  tailView.setUint16(pos + 6, 0, true);
  tailView.setUint16(pos + 8, prepared.length, true);
  tailView.setUint16(pos + 10, prepared.length, true);
  tailView.setUint32(pos + 12, centralDirSize, true);
  tailView.setUint32(pos + 16, localAreaSize, true);
  tailView.setUint16(pos + 20, 0, true);

  chunks.push(tail);

  return {
    chunks,
    totalBytes,
    entries: prepared.map((item) => ({
      originalName: item.originalName,
      entryName: item.entryName,
      sizeBytes: item.data.byteLength,
      crc32: item.crc32,
    })),
  };
}

/**
 * Builds a contiguous single-Uint8Array ZIP32 archive (reuses `buildStoreZipChunks`).
 */
export function buildStoreZipArchive(
  entries: readonly ZipSourceEntry[],
  options?: BuildZipOptions
): BuildZipResult {
  const { chunks, totalBytes, entries: builtEntries } = buildStoreZipChunks(entries, options);
  const out = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { bytes: out, entries: builtEntries };
}

function formatIsoCompact(tsMs: number): string {
  const d = toSafeValidDate(tsMs);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function sanitizeManifestLine(raw: string, maxLen = 300): string {
  const cleaned = String(raw || '')
    .replace(DANGEROUS_TEXT_CHARS_RE, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim();
  return truncateCodeUnitsSafe(cleaned, maxLen).trim();
}

/**
 * Generates a UTF-8 (with BOM for Windows Notepad) plain-text manifest describing every
 * submission in the exported batch ZIP, including any skipped/failed items.
 */
export function buildSubmissionsManifestText(
  rows: readonly SubmissionManifestRow[],
  exportedAtMs: number
): string {
  const includedCount = rows.filter((r) => r.outcome === 'included').length;
  const failedCount = rows.length - includedCount;

  const lines: string[] = [
    '\uFEFFFinDeck 站长收件箱批量打包清单 / FinDeck Admin Inbox Batch Export Manifest',
    `导出时间 / Exported At: ${formatIsoCompact(exportedAtMs)}`,
    `总计 / Total: ${rows.length} | 成功打包 / Included: ${includedCount} | 失败跳过 / Failed: ${failedCount}`,
    '安全提示 / Security Notice: 压缩包内为外部投稿原件，请在隔离目录或 Office/WPS 受保护视图中核验后再打开。',
    '========================================================================',
  ];

  rows.forEach((row, idx) => {
    lines.push('');
    lines.push(`[${idx + 1}] ${sanitizeManifestLine(row.title, 160)}`);
    lines.push(
      `  状态 / Outcome      : ${row.outcome === 'included' ? 'OK (已打包)' : `FAILED (${sanitizeManifestLine(row.errorReason ?? 'download failed', 180)})`}`
    );
    lines.push(
      `  包内文件名 / In ZIP : ${row.zipEntryName ? sanitizeManifestLine(row.zipEntryName, 180) : '—'}`
    );
    lines.push(`  原文件名 / Original : ${sanitizeManifestLine(row.originalFileName, 160)}`);
    lines.push(`  稿件编号 / Sub ID   : ${sanitizeManifestLine(row.submissionId, 80)}`);
    lines.push(
      `  审核状态 / Status   : ${sanitizeManifestLine(row.status, 40)} | 格式 / Format: .${sanitizeManifestLine(row.format, 12)} | 大小 / Size: ${row.sizeBytes} B`
    );
    lines.push(`  投稿时间 / Created  : ${formatIsoCompact(row.createdAtMs)}`);
    if (row.submitterAlias.trim()) {
      lines.push(`  署名 / Alias        : ${sanitizeManifestLine(row.submitterAlias, 60)}`);
    }
    if (row.submitterNote.trim()) {
      lines.push(`  备注 / Note         : ${sanitizeManifestLine(row.submitterNote, 300)}`);
    }
    if (row.contentSha256) {
      lines.push(`  SHA-256             : ${sanitizeManifestLine(row.contentSha256, 80)}`);
    }
  });

  lines.push('');
  return lines.join('\r\n');
}

/**
 * Single-source batch packager:
 *   1. Allocates sanitized, NFC + case-insensitive unique ZIP entry names once
 *      (reserving `00_投稿清单.txt` upfront so submitted files never collide with it)
 *   2. Automatically fits within `maxTotalBytes` by gracefully spilling trailing items
 *      to `failed` in the manifest instead of throwing after downloading all files
 *   3. Returns zero-copy ZIP chunks + exact final manifest rows
 */
export function buildSubmissionsBatchZip(
  items: readonly BatchSubmissionPackInput[],
  options?: BuildZipOptions
): BuiltSubmissionsBatchZip {
  const { maxEntries, maxTotalBytes, defaultNow } = resolveBoundedOptions(options);
  const manifestFileName = sanitizeZipEntryFileName(SUBMISSIONS_MANIFEST_FILENAME, 'manifest.txt');
  const manifestNameBytesLen = encodeUtf8Bytes(manifestFileName).byteLength;

  const usedLowerNames = new Set<string>([normalizeDedupKey(manifestFileName)]);
  const working: Array<{
    input: BatchSubmissionPackInput;
    entryName: string | null;
    outcome: 'included' | 'failed';
    errorReason?: string;
    bytes: Uint8Array | null;
  }> = [];

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (!item.bytes) {
      working.push({
        input: item,
        entryName: null,
        outcome: 'failed',
        errorReason: item.errorReason || '原件已清理或不存在 / Original file missing or released',
        bytes: null,
      });
      continue;
    }

    const clean = sanitizeZipEntryFileName(
      item.originalFileName,
      item.fallbackFileName || `${item.submissionId}.${item.format}`
    );
    const unique = deduplicateZipEntryName(clean, usedLowerNames);
    working.push({
      input: item,
      entryName: unique,
      outcome: 'included',
      bytes: item.bytes,
    });
  }

  const computeRows = (): SubmissionManifestRow[] =>
    working.map((w) => ({
      submissionId: w.input.submissionId,
      title: w.input.title,
      originalFileName: w.input.originalFileName,
      zipEntryName: w.outcome === 'included' ? w.entryName : null,
      status: w.input.status,
      format: w.input.format,
      sizeBytes: w.bytes ? w.bytes.byteLength : w.input.sizeBytes,
      submitterAlias: w.input.submitterAlias,
      submitterNote: w.input.submitterNote,
      contentSha256: w.input.contentSha256,
      createdAtMs: w.input.createdAtMs,
      outcome: w.outcome,
      errorReason: w.errorReason,
    }));

  const computeProjectedZipTotal = (manifestLen: number): number => {
    let total = 30 + manifestNameBytesLen + manifestLen + 46 + manifestNameBytesLen + 22;
    for (const w of working) {
      if (w.outcome !== 'included' || !w.bytes || !w.entryName) continue;
      const nLen = encodeUtf8Bytes(w.entryName).byteLength;
      total += 30 + nLen + w.bytes.byteLength + 46 + nLen;
    }
    return total;
  };

  // Fit strictly within maxEntries (reserving 1 slot for manifest) and maxTotalBytes
  const maxFileSlots = Math.max(0, maxEntries - 1);
  let includedIndices = working
    .map((w, idx) => (w.outcome === 'included' ? idx : -1))
    .filter((idx) => idx >= 0);

  while (includedIndices.length > maxFileSlots) {
    const dropIdx = includedIndices.pop()!;
    working[dropIdx].outcome = 'failed';
    working[dropIdx].entryName = null;
    working[dropIdx].bytes = null;
    working[dropIdx].errorReason = `超出单包最多 ${maxFileSlots} 份文件上限，已跳过 / Skipped due to entry count guardrail`;
  }

  let rows = computeRows();
  let manifestBytes = encodeUtf8Bytes(buildSubmissionsManifestText(rows, defaultNow));

  while (
    includedIndices.length > 0 &&
    computeProjectedZipTotal(manifestBytes.byteLength) > maxTotalBytes
  ) {
    const dropIdx = includedIndices.pop()!;
    working[dropIdx].outcome = 'failed';
    working[dropIdx].entryName = null;
    working[dropIdx].bytes = null;
    working[dropIdx].errorReason = '超出单包安全体积上限，已跳过 / Skipped due to batch size guardrail';
    rows = computeRows();
    manifestBytes = encodeUtf8Bytes(buildSubmissionsManifestText(rows, defaultNow));
  }

  const includedCount = includedIndices.length;
  if (includedCount === 0) {
    const firstErr = rows.find((r) => r.errorReason)?.errorReason;
    throw new Error(
      firstErr
        ? `没有可封装进压缩包的原件（${firstErr}）。 / No files could fit into the ZIP archive (${firstErr}).`
        : '没有可封装进压缩包的原件。 / No files available for ZIP packaging.'
    );
  }

  const zipSources: ZipSourceEntry[] = [
    { name: manifestFileName, bytes: manifestBytes, modifiedAtMs: defaultNow },
  ];
  for (const w of working) {
    if (w.outcome === 'included' && w.bytes && w.entryName) {
      zipSources.push({
        name: w.entryName,
        bytes: w.bytes,
        modifiedAtMs: w.input.createdAtMs,
      });
    }
  }

  const built = buildStoreZipChunks(zipSources, {
    maxEntries,
    maxTotalBytes,
    nowMs: defaultNow,
  });

  return {
    chunks: built.chunks,
    totalBytes: built.totalBytes,
    includedCount,
    failedCount: rows.length - includedCount,
    manifestFileName,
    rows,
  };
}

/**
 * Generates a clean timestamped ZIP filename for the exported inbox batch.
 */
export function buildBatchZipFileName(filterStatus: string, nowMs = Date.now()): string {
  const safeStatus =
    String(filterStatus || 'all')
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '')
      .slice(0, 24) || 'all';
  const d = toSafeValidDate(nowMs);
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
  return `findeck-inbox-${safeStatus}-${stamp}.zip`;
}
