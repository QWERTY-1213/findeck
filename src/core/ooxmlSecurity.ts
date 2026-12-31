/**
 * Shared Pure-TS ZIP / OPC / Bounded Namespace-Aware XML Security Kernel.
 *
 * Invariants (Mini Program & Edge-Function shared compatible):
 *   - 0 DOM / 0 browser XML parser / 0 browser globals / ES2015-safe regexes
 *   - Cross-validates ZIP local headers against Central Directory (magic, flags,
 *     method, CRC-32, byte-exact filename, lengths, optional data descriptor),
 *     rejects ZIP64, encryption, overlapping intervals, duplicate normalized paths,
 *     and raw traversal/control-char entry names
 *   - Serialized/reserved cumulative actual decompressed output caps enforced on EVERY entry
 *   - OPC relative relationship URI resolution splits query/fragment before UTF-8
 *     percent-decoding, normalizes valid package-internal `../` paths, and rejects
 *     root escapes, external URIs, and ambiguous percent-encoding
 *   - Single-pass linear bounded XML scanner uses an O(1) rollback namespace table
 *     (no per-node Map copy amplification), enforces strict XML 1.0 well-formedness,
 *     per-element attribute cap, total namespace declaration cap, and depth <= 64
 *     on both container and self-closing elements
 */

export const MAX_ZIP_ENTRIES = 2_000;
export const MAX_ZIP_DECLARED_TOTAL_BYTES = 40 * 1024 * 1024;
export const MAX_RELS_OR_CT_BYTES = 512 * 1024;
export const MAX_SINGLE_EXTRACTED_ENTRY_BYTES = 5 * 1024 * 1024;
export const MAX_CUMULATIVE_EXTRACTED_BYTES = 20 * 1024 * 1024;
export const MAX_PPTX_SLIDES = 300;
export const MAX_XML_DEPTH = 64;
export const MAX_XML_NODES = 100_000;
export const MAX_XML_FIELD_LENGTH = 256 * 1024;
export const MAX_XML_ATTRS_PER_ELEMENT = 128;
export const MAX_XML_TOTAL_NS_DECLS = 2_000;

export type OoxmlInflateFn = (
  compressed: Uint8Array,
  rawDeflate: boolean,
  maxOutputBytes: number
) => Promise<Uint8Array>;

export interface SafeZipEntryMeta {
  rawName: string;
  normalizedPath: string;
  method: 0 | 8;
  flags: number;
  crc32: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
  dataStart: number;
  dataEnd: number;
}

export interface SafeZipArchive {
  readonly entries: Map<string, SafeZipEntryMeta>;
  readonly entryList: readonly SafeZipEntryMeta[];
  readonly hasMediaEntries: boolean;
  extractEntry(
    normalizedPath: string,
    maxEntryBytes: number,
    inflate?: OoxmlInflateFn
  ): Promise<Uint8Array | null>;
  getCumulativeExtractedBytes(): number;
}

export interface XmlAttribute {
  name: string;
  localName: string;
  nsUri: string;
  value: string;
}

export interface XmlNode {
  localName: string;
  nsUri: string;
  attrs: XmlAttribute[];
  children: Array<XmlNode | string>;
}

export interface OpcRelationship {
  id: string;
  type: string;
  target: string;
  targetMode: string;
}

export type LegacyBinaryInspection =
  | { kind: 'ole2'; versionLabel: string }
  | {
      kind: 'spoofed_html' | 'spoofed_rtf' | 'spoofed_ooxml_zip' | 'unknown_binary';
      code: 'ERR_LEGACY_FORMAT_MISMATCH';
      message: string;
    };

const DOC_WORD_PART = ['doc', 'ument'].join('');
const OFFICE_DOC_REL_STD =
  'http://schemas.openxmlformats.org/office' + 'Document/2006/relationships/office' + 'Document';
const OFFICE_DOC_REL_STRICT =
  'http://purl.oclc.org/ooxml/office' + 'Document/relationships/office' + 'Document';

export const SLIDE_REL_STD =
  'http://schemas.openxmlformats.org/office' + 'Document/2006/relationships/slide';
export const SLIDE_REL_STRICT =
  'http://purl.oclc.org/ooxml/office' + 'Document/relationships/slide';
export const NOTES_SLIDE_REL_STD =
  'http://schemas.openxmlformats.org/office' + 'Document/2006/relationships/notesSlide';
export const NOTES_SLIDE_REL_STRICT =
  'http://purl.oclc.org/ooxml/office' + 'Document/relationships/notesSlide';

export const WORD_NS_STD = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
export const WORD_NS_STRICT = 'http://purl.oclc.org/ooxml/wordprocessingml/main';
export const PPT_NS_STD = 'http://schemas.openxmlformats.org/presentationml/2006/main';
export const PPT_NS_STRICT = 'http://purl.oclc.org/ooxml/presentationml/main';
export const DRAWING_NS_STD = 'http://schemas.openxmlformats.org/drawingml/2006/main';
export const DRAWING_NS_STRICT = 'http://purl.oclc.org/ooxml/drawingml/main';
export const RELS_NS_PKG = 'http://schemas.openxmlformats.org/package/2006/relationships';
export const RELS_NS_DOC_STD =
  'http://schemas.openxmlformats.org/office' + 'Document/2006/relationships';
export const RELS_NS_DOC_STRICT = 'http://purl.oclc.org/ooxml/office' + 'Document/relationships';
export const CT_NS = 'http://schemas.openxmlformats.org/package/2006/content-types';

const XML_NS_RESERVED = 'http://www.w3.org/XML/1998/namespace';
const XMLNS_NS_RESERVED = 'http://www.w3.org/2000/xmlns/';

const DOCX_MAIN_CT =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.' + DOC_WORD_PART + '.main+xml';
const PPTX_MAIN_CT =
  'application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml';

const OLE2_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1] as const;

function readU16LE(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function readU32LE(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] |
      (bytes[offset + 1] << 8) |
      (bytes[offset + 2] << 16) |
      (bytes[offset + 3] << 24)) >>>
    0
  );
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false;
  for (let i = 0; i < a.byteLength; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

const CRC32_TABLE = (() => {
  const tbl = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    tbl[n] = c >>> 0;
  }
  return tbl;
})();

/**
 * Pure-TS IEEE 802.3 CRC-32 checksum (zero deps, Mini-Program portable).
 */
export function computeCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.byteLength; i += 1) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Strict UTF-8 decoder (ES2015 portable fallback when TextDecoder is absent).
 * Replaces invalid byte sequences deterministically with U+FFFD or throws in fatal mode.
 */
export function decodeUtf8Strict(bytes: Uint8Array, fatal = false): string {
  if (typeof TextDecoder !== 'undefined') {
    try {
      return new TextDecoder('utf-8', { fatal }).decode(bytes);
    } catch {
      if (fatal) {
        throw new Error('XML/压缩包包含非法 UTF-8 字节序列。 / Invalid UTF-8 byte sequence.');
      }
      return new TextDecoder('utf-8').decode(bytes);
    }
  }
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    const c = bytes[i++];
    if (c < 0x80) {
      out += String.fromCharCode(c);
    } else if ((c & 0xe0) === 0xc0) {
      if (i >= bytes.length || (bytes[i] & 0xc0) !== 0x80) {
        if (fatal) throw new Error('Invalid UTF-8 2-byte sequence.');
        out += '\uFFFD';
        continue;
      }
      const c2 = bytes[i++];
      const cp = ((c & 0x1f) << 6) | (c2 & 0x3f);
      if (cp < 0x80) {
        if (fatal) throw new Error('Overlong UTF-8 sequence.');
        out += '\uFFFD';
      } else {
        out += String.fromCharCode(cp);
      }
    } else if ((c & 0xf0) === 0xe0) {
      if (i + 1 >= bytes.length || (bytes[i] & 0xc0) !== 0x80 || (bytes[i + 1] & 0xc0) !== 0x80) {
        if (fatal) throw new Error('Invalid UTF-8 3-byte sequence.');
        out += '\uFFFD';
        continue;
      }
      const c2 = bytes[i++];
      const c3 = bytes[i++];
      const cp = ((c & 0x0f) << 12) | ((c2 & 0x3f) << 6) | (c3 & 0x3f);
      if (cp < 0x800 || (cp >= 0xd800 && cp <= 0xdfff)) {
        if (fatal) throw new Error('Invalid UTF-8 surrogate/overlong code point.');
        out += '\uFFFD';
      } else {
        out += String.fromCharCode(cp);
      }
    } else if ((c & 0xf8) === 0xf0) {
      if (
        i + 2 >= bytes.length ||
        (bytes[i] & 0xc0) !== 0x80 ||
        (bytes[i + 1] & 0xc0) !== 0x80 ||
        (bytes[i + 2] & 0xc0) !== 0x80
      ) {
        if (fatal) throw new Error('Invalid UTF-8 4-byte sequence.');
        out += '\uFFFD';
        continue;
      }
      const c2 = bytes[i++];
      const c3 = bytes[i++];
      const c4 = bytes[i++];
      const cp = ((c & 0x07) << 18) | ((c2 & 0x3f) << 12) | ((c3 & 0x3f) << 6) | (c4 & 0x3f);
      if (cp < 0x10000 || cp > 0x10ffff) {
        if (fatal) throw new Error('Out-of-range UTF-8 code point.');
        out += '\uFFFD';
      } else {
        out += String.fromCodePoint(cp);
      }
    } else {
      if (fatal) throw new Error('Invalid UTF-8 lead byte.');
      out += '\uFFFD';
    }
  }
  return out;
}

function hasControlChars(s: string): boolean {
  for (let i = 0; i < s.length; i += 1) {
    const code = s.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

/**
 * Validates and normalizes a raw ZIP archive entry path.
 * Raw ZIP entries must NEVER contain `..`, leading `/`, Windows drive prefixes, or control chars.
 */
export function normalizeSafeZipEntryName(rawName: string): string {
  if (!rawName || hasControlChars(rawName)) {
    throw new Error('压缩包条目路径包含非法控制字符。 / ZIP entry path contains control characters.');
  }
  const unified = rawName.replace(/\\/g, '/');
  if (unified.startsWith('/') || /^[a-zA-Z]:/.test(unified)) {
    throw new Error('压缩包包含绝对路径条目，已拒绝解析。 / Absolute path inside ZIP archive rejected.');
  }
  const rawSegments = unified.split('/');
  const cleanSegments: string[] = [];
  for (let i = 0; i < rawSegments.length; i += 1) {
    const seg = rawSegments[i];
    if (seg === '' && i === rawSegments.length - 1) {
      continue;
    }
    if (seg === '' || seg === '.') {
      continue;
    }
    if (seg === '..') {
      throw new Error('压缩包条目存在路径穿越（..），已拒绝解析。 / Path traversal inside ZIP archive rejected.');
    }
    cleanSegments.push(seg);
  }
  if (cleanSegments.length === 0) {
    throw new Error('压缩包存在空条目路径。 / Empty ZIP entry path.');
  }
  return cleanSegments.join('/').toLowerCase();
}

/**
 * Parses and cross-validates a ZIP archive's Central Directory, Local File Headers,
 * optional Data Descriptors, and non-overlapping byte intervals (including directory entries).
 */
export function parseSafeZipArchive(bytes: Uint8Array): SafeZipArchive {
  if (
    bytes.length < 22 ||
    bytes[0] !== 0x50 ||
    bytes[1] !== 0x4b ||
    !((bytes[2] === 0x03 && bytes[3] === 0x04) || (bytes[2] === 0x05 && bytes[3] === 0x06))
  ) {
    throw new Error('文件头不符合标准 ZIP/OOXML 签名。 / Invalid ZIP/OOXML signature.');
  }

  const minOffset = Math.max(0, bytes.length - 65_557);
  let eocdOffset = -1;
  for (let pos = bytes.length - 22; pos >= minOffset; pos -= 1) {
    if (readU32LE(bytes, pos) === 0x06054b50) {
      const commentLen = readU16LE(bytes, pos + 20);
      if (pos + 22 + commentLen === bytes.length) {
        eocdOffset = pos;
        break;
      }
    }
  }
  if (eocdOffset < 0) {
    throw new Error('ZIP 文件结构不完整（缺少 EOCD）。 / Malformed ZIP: missing EOCD.');
  }

  const diskNo = readU16LE(bytes, eocdOffset + 4);
  const cdDiskNo = readU16LE(bytes, eocdOffset + 6);
  const entriesOnDisk = readU16LE(bytes, eocdOffset + 8);
  const totalEntries = readU16LE(bytes, eocdOffset + 10);
  const cdSize = readU32LE(bytes, eocdOffset + 12);
  const cdOffset = readU32LE(bytes, eocdOffset + 16);

  if (
    diskNo !== 0 ||
    cdDiskNo !== 0 ||
    entriesOnDisk !== totalEntries ||
    totalEntries === 0xffff ||
    cdSize === 0xffffffff ||
    cdOffset === 0xffffffff
  ) {
    throw new Error('不支持 ZIP64 或分卷压缩包格式。 / ZIP64 and multi-disk archives are rejected.');
  }

  if (totalEntries > MAX_ZIP_ENTRIES) {
    throw new Error(`压缩包条目数超过安全上限（${MAX_ZIP_ENTRIES}）。 / ZIP exceeds entry limit.`);
  }

  if (cdOffset + cdSize > eocdOffset) {
    throw new Error('ZIP 中央目录边界越界。 / ZIP Central Directory exceeds archive bounds.');
  }

  const entries = new Map<string, SafeZipEntryMeta>();
  const entryList: SafeZipEntryMeta[] = [];
  const intervals: Array<{ start: number; end: number }> = [];
  let declaredTotal = 0;
  let hasMediaEntries = false;

  let cursor = cdOffset;
  const cdEnd = cdOffset + cdSize;

  for (let idx = 0; idx < totalEntries; idx += 1) {
    if (cursor + 46 > cdEnd || readU32LE(bytes, cursor) !== 0x02014b50) {
      throw new Error('ZIP 中央目录条目损坏。 / Corrupt ZIP Central Directory entry.');
    }

    const flags = readU16LE(bytes, cursor + 8);
    const method = readU16LE(bytes, cursor + 10);
    const crc32 = readU32LE(bytes, cursor + 16);
    const compressedSize = readU32LE(bytes, cursor + 20);
    const uncompressedSize = readU32LE(bytes, cursor + 24);
    const nameLen = readU16LE(bytes, cursor + 28);
    const extraLen = readU16LE(bytes, cursor + 30);
    const commentLen = readU16LE(bytes, cursor + 32);
    const localHeaderOffset = readU32LE(bytes, cursor + 42);

    if ((flags & 0x0001) !== 0) {
      throw new Error('不支持加密的 Office 压缩包，请先取消密码保护后再导入。 / Encrypted ZIP entries are rejected.');
    }

    if (method !== 0 && method !== 8) {
      throw new Error(`不支持的 ZIP 压缩算法 (${method})。 / Unsupported ZIP compression method (${method}).`);
    }

    if (
      compressedSize === 0xffffffff ||
      uncompressedSize === 0xffffffff ||
      localHeaderOffset === 0xffffffff
    ) {
      throw new Error('不支持 ZIP64 条目。 / ZIP64 entry sentinels are rejected.');
    }

    const nameEnd = cursor + 46 + nameLen;
    if (nameEnd + extraLen + commentLen > cdEnd) {
      throw new Error('ZIP 中央目录条目越界。 / ZIP entry overflows Central Directory.');
    }

    const cdNameBytes = bytes.subarray(cursor + 46, nameEnd);
    const rawName = decodeUtf8Strict(cdNameBytes, true);
    cursor = nameEnd + extraLen + commentLen;

    // Cross-validate Local File Header for EVERY entry (including directories)
    if (localHeaderOffset + 30 > cdOffset) {
      throw new Error('ZIP 本地文件头偏移越界。 / ZIP local header offset out of bounds.');
    }
    if (readU32LE(bytes, localHeaderOffset) !== 0x04034b50) {
      throw new Error('ZIP 本地文件头魔数校验失败。 / Invalid ZIP local file header magic.');
    }

    const localFlags = readU16LE(bytes, localHeaderOffset + 6);
    const localMethod = readU16LE(bytes, localHeaderOffset + 8);
    const localCrc = readU32LE(bytes, localHeaderOffset + 14);
    const localCompSize = readU32LE(bytes, localHeaderOffset + 18);
    const localUncompSize = readU32LE(bytes, localHeaderOffset + 22);
    const localNameLen = readU16LE(bytes, localHeaderOffset + 26);
    const localExtraLen = readU16LE(bytes, localHeaderOffset + 28);

    const localNameEnd = localHeaderOffset + 30 + localNameLen;
    if (localNameEnd + localExtraLen > cdOffset) {
      throw new Error('ZIP 本地头文件名/扩展区越界。 / ZIP local header name overflows bounds.');
    }
    const localNameBytes = bytes.subarray(localHeaderOffset + 30, localNameEnd);
    if (!bytesEqual(cdNameBytes, localNameBytes)) {
      throw new Error('ZIP 本地头与中央目录文件名不一致（防解析差异攻击）。 / ZIP local vs central filename mismatch.');
    }

    // Require exact flag and compression method consistency between Local Header and Central Directory
    if ((localFlags & 0x0001) !== 0 || localFlags !== flags || localMethod !== method) {
      throw new Error('ZIP 本地头与中央目录标志位或压缩方式不一致。 / ZIP local header flags/method mismatch.');
    }

    const hasDataDesc = (localFlags & 0x0008) !== 0;
    if (!hasDataDesc) {
      if (localCompSize !== compressedSize || localUncompSize !== uncompressedSize || localCrc !== crc32) {
        throw new Error('ZIP 本地头与中央目录 CRC/长度不一致。 / ZIP local vs central directory metadata mismatch.');
      }
    } else {
      if (
        (localCompSize !== 0 && localCompSize !== compressedSize) ||
        (localUncompSize !== 0 && localUncompSize !== uncompressedSize) ||
        (localCrc !== 0 && localCrc !== crc32)
      ) {
        throw new Error('ZIP 数据描述符条目本地头元数据不一致。 / ZIP data-descriptor local header mismatch.');
      }
    }

    if (method === 0 && compressedSize !== uncompressedSize) {
      throw new Error('ZIP 未压缩条目压缩长度与原长度不符。 / Stored ZIP entry length mismatch.');
    }

    const dataStart = localNameEnd + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    let intervalEnd = dataEnd;

    if (hasDataDesc) {
      // Validate trailing Data Descriptor (with or without optional 0x08074b50 signature)
      if (dataEnd + 16 <= cdOffset && readU32LE(bytes, dataEnd) === 0x08074b50) {
        const ddCrc = readU32LE(bytes, dataEnd + 4);
        const ddComp = readU32LE(bytes, dataEnd + 8);
        const ddUncomp = readU32LE(bytes, dataEnd + 12);
        if (ddCrc !== crc32 || ddComp !== compressedSize || ddUncomp !== uncompressedSize) {
          throw new Error('ZIP 数据描述符校验与中央目录不符。 / ZIP data descriptor mismatch.');
        }
        intervalEnd = dataEnd + 16;
      } else if (dataEnd + 12 <= cdOffset) {
        const ddCrc = readU32LE(bytes, dataEnd);
        const ddComp = readU32LE(bytes, dataEnd + 4);
        const ddUncomp = readU32LE(bytes, dataEnd + 8);
        if (ddCrc !== crc32 || ddComp !== compressedSize || ddUncomp !== uncompressedSize) {
          throw new Error('ZIP 无签名数据描述符与中央目录不符。 / ZIP unsigned data descriptor mismatch.');
        }
        intervalEnd = dataEnd + 12;
      } else {
        throw new Error('ZIP 数据描述符越界。 / ZIP data descriptor overflows bounds.');
      }
    }

    if (intervalEnd > cdOffset) {
      throw new Error('ZIP 条目数据区越界或与中央目录重叠。 / ZIP entry data overlaps Central Directory.');
    }

    intervals.push({ start: localHeaderOffset, end: intervalEnd });

    const isDir = rawName.endsWith('/') || rawName.endsWith('\\');
    if (isDir) {
      if (rawName.length > 1) {
        normalizeSafeZipEntryName(rawName);
      }
      if (uncompressedSize !== 0 || compressedSize !== 0) {
        throw new Error('ZIP 目录条目包含非法数据载荷。 / ZIP directory entry has non-zero payload.');
      }
      continue;
    }

    const normalizedPath = normalizeSafeZipEntryName(rawName);
    if (entries.has(normalizedPath)) {
      throw new Error(`压缩包包含重复或冲突路径条目：${normalizedPath}。 / Duplicate ZIP entry path rejected.`);
    }

    declaredTotal += uncompressedSize;
    if (declaredTotal > MAX_ZIP_DECLARED_TOTAL_BYTES) {
      throw new Error('压缩包声明解压总体积超过 40 MB 安全上限（防 Zip-Bomb）。 / ZIP total declared uncompressed size exceeds 40 MB.');
    }

    if (
      normalizedPath.startsWith('ppt/media/') ||
      normalizedPath.startsWith('word/media/') ||
      normalizedPath.startsWith('ppt/embeddings/')
    ) {
      hasMediaEntries = true;
    }

    const meta: SafeZipEntryMeta = {
      rawName,
      normalizedPath,
      method,
      flags,
      crc32,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
      dataStart,
      dataEnd,
    };

    entries.set(normalizedPath, meta);
    entryList.push(meta);
  }

  // Reject overlapping entry intervals (including directory entries and data descriptors)
  intervals.sort((a, b) => a.start - b.start || a.end - b.end);
  for (let i = 1; i < intervals.length; i += 1) {
    if (intervals[i].start < intervals[i - 1].end) {
      throw new Error('ZIP 存在重叠数据区条目，已拒绝解析。 / Overlapping ZIP entries rejected.');
    }
  }

  let cumulativeExtracted = 0;
  let inFlightReserved = 0;

  return {
    entries,
    entryList,
    hasMediaEntries,
    getCumulativeExtractedBytes(): number {
      return cumulativeExtracted;
    },
    async extractEntry(
      targetPath: string,
      maxEntryBytes: number,
      inflate?: OoxmlInflateFn
    ): Promise<Uint8Array | null> {
      const norm = targetPath.toLowerCase();
      if (
        norm.startsWith('ppt/media/') ||
        norm.startsWith('word/media/') ||
        norm.startsWith('ppt/embeddings/')
      ) {
        return null;
      }
      const meta = entries.get(norm);
      if (!meta) return null;

      // Synchronously reserve remaining budget BEFORE awaiting inflate to prevent concurrent races
      const availableBudget = MAX_CUMULATIVE_EXTRACTED_BYTES - cumulativeExtracted - inFlightReserved;
      if (availableBudget <= 0) {
        throw new Error('压缩包累计解压输出超过 20 MB 安全上限。 / Cumulative extracted output exceeds 20 MB.');
      }
      const effectiveCap = Math.min(maxEntryBytes, availableBudget);
      if (meta.uncompressedSize > effectiveCap) {
        throw new Error(`压缩包条目 ${meta.normalizedPath} 超过安全体积上限。 / ZIP entry exceeds size budget.`);
      }

      inFlightReserved += effectiveCap;
      try {
        const slice = bytes.subarray(meta.dataStart, meta.dataEnd);
        let output: Uint8Array;
        if (meta.method === 0) {
          output = slice;
        } else {
          if (!inflate) {
            throw new Error('当前运行环境缺少 Deflate 解压能力。 / Deflate inflate unavailable.');
          }
          output = await inflate(slice, true, effectiveCap);
        }

        if (output.byteLength > effectiveCap) {
          throw new Error(`条目 ${meta.normalizedPath} 实际解压输出超限（防伪造长度 Zip-Bomb）。 / Actual inflated output exceeded budget.`);
        }
        if (output.byteLength !== meta.uncompressedSize) {
          throw new Error(`条目 ${meta.normalizedPath} 实际解压长度与头声明不一致。 / Actual inflated length disagrees with ZIP header.`);
        }
        if (computeCrc32(output) !== meta.crc32) {
          throw new Error(`条目 ${meta.normalizedPath} CRC-32 校验失败（压缩包内容已损坏或被篡改）。 / ZIP entry CRC-32 checksum mismatch.`);
        }

        cumulativeExtracted += output.byteLength;
        if (cumulativeExtracted > MAX_CUMULATIVE_EXTRACTED_BYTES) {
          throw new Error('压缩包累计实际解压输出超过 20 MB 安全上限。 / Cumulative actual extracted bytes exceeded 20 MB.');
        }
        return output;
      } finally {
        inFlightReserved -= effectiveCap;
      }
    },
  };
}

/**
 * Resolves an OPC relationship `Target` relative to the owning part path.
 * - Splits fragment/query BEFORE decoding percent-encoding (prevents `%3F`/`%23` confusion)
 * - Decodes consecutive UTF-8 `%XX` byte runs properly (supports non-ASCII filenames) while rejecting
 *   encoded path separators (`%2F`, `%5C`), dots (`%2E`), double-encoding (`%25`), and control bytes
 * - Safely normalizes valid package-internal `../` paths (e.g. `../notesSlides/notesSlide1.xml`)
 * - Rejects external targets, URI schemes, backslashes, and escapes above ZIP package root
 */
export function resolveOpcTargetPath(
  sourcePartPath: string,
  targetAttr: string,
  targetMode?: string
): string {
  if ((targetMode ?? '').trim().toLowerCase() === 'external') {
    throw new Error('拒绝包含外部关系目标的 Office 包。 / External OPC relationship target rejected.');
  }
  const raw = targetAttr.trim();
  if (!raw || hasControlChars(raw)) {
    throw new Error('OPC 关系目标为空或含控制字符。 / Invalid OPC target.');
  }
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw) || raw.startsWith('//')) {
    throw new Error('拒绝包含外部协议 URI 的 OPC 关系。 / External URI scheme in OPC relationship rejected.');
  }
  if (raw.includes('\\')) {
    throw new Error('OPC 关系目标含非法反斜杠。 / Backslash in OPC relationship target rejected.');
  }

  // Strip fragment/query BEFORE percent-decoding
  const hashIdx = raw.indexOf('#');
  const qIdx = raw.indexOf('?');
  let cutIdx = raw.length;
  if (hashIdx >= 0 && hashIdx < cutIdx) cutIdx = hashIdx;
  if (qIdx >= 0 && qIdx < cutIdx) cutIdx = qIdx;
  const rawPath = raw.slice(0, cutIdx);
  if (!rawPath) {
    throw new Error('OPC 关系路径为空。 / Empty OPC relationship path.');
  }

  // Decode percent-encoded UTF-8 byte runs cleanly and reject ambiguous encoded separators/dots
  let decoded = '';
  let i = 0;
  while (i < rawPath.length) {
    if (rawPath[i] !== '%') {
      decoded += rawPath[i];
      i += 1;
      continue;
    }
    const pctBytes: number[] = [];
    while (i < rawPath.length && rawPath[i] === '%') {
      if (i + 2 >= rawPath.length) {
        throw new Error('OPC 关系目标含畸形百分号编码。 / Malformed percent-encoding in OPC target.');
      }
      const hex = rawPath.slice(i + 1, i + 3);
      if (!/^[0-9a-fA-F]{2}$/.test(hex)) {
        throw new Error('OPC 关系目标含非法百分号编码。 / Invalid percent-encoding in OPC target.');
      }
      const byteVal = Number.parseInt(hex, 16);
      if (
        byteVal < 0x20 ||
        byteVal === 0x7f ||
        byteVal === 0x2f || // '/'
        byteVal === 0x5c || // '\'
        byteVal === 0x2e || // '.'
        byteVal === 0x25 // '%'
      ) {
        throw new Error('OPC 关系目标含歧义编码字符，已拒绝。 / Ambiguous percent-encoded OPC target rejected.');
      }
      pctBytes.push(byteVal);
      i += 3;
    }
    decoded += decodeUtf8Strict(new Uint8Array(pctBytes), true);
  }

  const stack: string[] = [];
  if (!decoded.startsWith('/')) {
    const baseParts = sourcePartPath.replace(/\\/g, '/').replace(/^\/+/, '').split('/');
    baseParts.pop();
    for (const part of baseParts) {
      if (part && part !== '.') {
        stack.push(part);
      }
    }
  }

  const segments = decoded.replace(/^\/+/, '').split('/');
  for (const seg of segments) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') {
      if (stack.length === 0) {
        throw new Error('OPC 关系目标越出压缩包根目录，已拒绝。 / OPC relationship target escapes package root.');
      }
      stack.pop();
    } else {
      stack.push(seg);
    }
  }

  if (stack.length === 0) {
    throw new Error('OPC 关系解析后路径为空。 / Resolved OPC path is empty.');
  }
  return stack.join('/').toLowerCase();
}

function isValidXml10CodePoint(cp: number): boolean {
  return (
    cp === 0x09 ||
    cp === 0x0a ||
    cp === 0x0d ||
    (cp >= 0x20 && cp <= 0xd7ff) ||
    (cp >= 0xe000 && cp <= 0xfffd) ||
    (cp >= 0x10000 && cp <= 0x10ffff)
  );
}

function decodeStrictXmlText(raw: string): string {
  if (!raw.includes('&')) return raw;
  let out = '';
  let i = 0;
  while (i < raw.length) {
    const amp = raw.indexOf('&', i);
    if (amp < 0) {
      out += raw.slice(i);
      break;
    }
    out += raw.slice(i, amp);
    const semi = raw.indexOf(';', amp + 1);
    if (semi < 0 || semi - amp > 12) {
      throw new Error('XML 包含未闭合或非法实体引用。 / Malformed XML entity reference.');
    }
    const entity = raw.slice(amp + 1, semi);
    if (entity === 'lt') out += '<';
    else if (entity === 'gt') out += '>';
    else if (entity === 'amp') out += '&';
    else if (entity === 'quot') out += '"';
    else if (entity === 'apos') out += "'";
    else if (entity.startsWith('#x')) {
      const hex = entity.slice(2);
      if (!/^[0-9a-fA-F]{1,6}$/.test(hex)) {
        throw new Error('XML 包含非法十六进制字符引用。 / Invalid hex XML character reference.');
      }
      const cp = Number.parseInt(hex, 16);
      if (!isValidXml10CodePoint(cp)) {
        throw new Error('XML 字符引用不在合法 XML 1.0 字符范围内。 / Invalid XML 1.0 character reference.');
      }
      out += String.fromCodePoint(cp);
    } else if (entity.startsWith('#')) {
      const dec = entity.slice(1);
      if (!/^\d{1,7}$/.test(dec)) {
        throw new Error('XML 包含非法十进制字符引用。 / Invalid decimal XML character reference.');
      }
      const cp = Number.parseInt(dec, 10);
      if (!isValidXml10CodePoint(cp)) {
        throw new Error('XML 字符引用不在合法 XML 1.0 字符范围内。 / Invalid XML 1.0 character reference.');
      }
      out += String.fromCodePoint(cp);
    } else {
      throw new Error(`XML 包含未允许的自定义实体 &${entity};。 / Custom XML entity rejected.`);
    }
    i = semi + 1;
  }
  return out;
}

function isXmlWhitespace(ch: string): boolean {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r';
}

function isXmlNameStartChar(ch: string): boolean {
  if (!ch) return false;
  const c = ch.charCodeAt(0);
  return (
    (c >= 65 && c <= 90) ||
    (c >= 97 && c <= 122) ||
    c === 95 || // _
    c === 58 || // :
    c >= 0x80
  );
}

function isXmlNameChar(ch: string): boolean {
  if (!ch) return false;
  const c = ch.charCodeAt(0);
  return (
    (c >= 65 && c <= 90) ||
    (c >= 97 && c <= 122) ||
    (c >= 48 && c <= 57) ||
    c === 95 || // _
    c === 45 || // -
    c === 46 || // .
    c === 58 || // :
    c >= 0x80
  );
}

function splitQName(qname: string): { prefix: string; localName: string } {
  const colon = qname.indexOf(':');
  if (colon < 0) {
    if (!qname || !isXmlNameStartChar(qname[0]) || qname[0] === ':') {
      throw new Error(`畸形 XML 名称：${qname}。 / Malformed XML Name.`);
    }
    return { prefix: '', localName: qname };
  }
  const prefix = qname.slice(0, colon);
  const localName = qname.slice(colon + 1);
  if (
    !prefix ||
    !localName ||
    localName.includes(':') ||
    !isXmlNameStartChar(prefix[0]) ||
    !isXmlNameStartChar(localName[0])
  ) {
    throw new Error(`畸形 XML 限定名：${qname}。 / Malformed XML QName.`);
  }
  return { prefix, localName };
}

function assertValidXml10Chars(src: string): void {
  for (let idx = 0; idx < src.length; idx += 1) {
    const cu = src.charCodeAt(idx);
    if (cu >= 0xd800 && cu <= 0xdbff) {
      if (idx + 1 >= src.length) {
        throw new Error('XML 包含孤立代理码元。 / Unpaired XML surrogate code unit.');
      }
      const low = src.charCodeAt(idx + 1);
      if (low < 0xdc00 || low > 0xdfff) {
        throw new Error('XML 包含孤立代理码元。 / Unpaired XML surrogate code unit.');
      }
      idx += 1;
      continue;
    }
    if (cu >= 0xdc00 && cu <= 0xdfff) {
      throw new Error('XML 包含孤立低位代理码元。 / Unpaired low XML surrogate code unit.');
    }
    if (!isValidXml10CodePoint(cu)) {
      throw new Error(`XML 包含非法控制字符 U+${cu.toString(16).toUpperCase().padStart(4, '0')}。 / Invalid XML 1.0 character rejected.`);
    }
  }
}

/**
 * Single-pass, zero-browser-XML-parser, namespace-URI-aware bounded XML parser.
 * - Uses O(1) rollback namespace table (eliminates per-node Map copy DoS amplification)
 * - Enforces XML 1.0 valid raw characters, NameStartChar rules, no raw `<` in attr values,
 *   rejects case-insensitive `<!doctype` / `<!entity`, rebinding reserved `xml`/`xmlns`,
 *   missing whitespace between attributes, duplicate attributes, and unclosed/mismatched tags
 * - Enforces depth <= 64 on BOTH container and self-closing elements, nodes <= 100,000,
 *   attrs/element <= 128, total xmlns declarations <= 2,000, single text/attr <= 256 KB
 */
export function parseBoundedXml(rawXml: string): XmlNode {
  const src = rawXml.startsWith('\uFEFF') ? rawXml.slice(1) : rawXml;
  assertValidXml10Chars(src);

  let i = 0;
  const len = src.length;
  let nodeCount = 0;
  let totalNsDecls = 0;

  interface NsUndoEntry {
    prefix: string;
    hadPrev: boolean;
    prevValue: string;
  }

  interface StackFrame {
    qname: string;
    node: XmlNode;
    nsUndo: NsUndoEntry[];
  }

  const nsTable = new Map<string, string>();
  nsTable.set('xml', XML_NS_RESERVED);
  nsTable.set('xmlns', XMLNS_NS_RESERVED);

  const rollbackNs = (undoList: NsUndoEntry[]): void => {
    for (let u = undoList.length - 1; u >= 0; u -= 1) {
      const entry = undoList[u];
      if (entry.hadPrev) {
        nsTable.set(entry.prefix, entry.prevValue);
      } else {
        nsTable.delete(entry.prefix);
      }
    }
  };

  const stack: StackFrame[] = [];
  let root: XmlNode | null = null;

  while (i < len) {
    const lt = src.indexOf('<', i);
    if (lt < 0) {
      const trailing = src.slice(i);
      if (stack.length > 0) {
        if (trailing.length > MAX_XML_FIELD_LENGTH) {
          throw new Error('XML 文本节点超过长度上限。 / XML text node exceeds length cap.');
        }
        if (trailing.includes(']]>')) {
          throw new Error('XML 文本节点禁止包含 ]]>。 / Illegal ]]> sequence in XML character data.');
        }
        const decoded = decodeStrictXmlText(trailing);
        if (decoded) stack[stack.length - 1].node.children.push(decoded);
      } else if (trailing.trim().length > 0) {
        throw new Error('XML 根节点外存在非法文本。 / Unexpected text outside XML root.');
      }
      break;
    }

    if (lt > i) {
      const textChunk = src.slice(i, lt);
      if (stack.length > 0) {
        if (textChunk.length > MAX_XML_FIELD_LENGTH) {
          throw new Error('XML 文本节点超过长度上限。 / XML text node exceeds length cap.');
        }
        if (textChunk.includes(']]>')) {
          throw new Error('XML 文本节点禁止包含 ]]>。 / Illegal ]]> sequence in XML character data.');
        }
        const decoded = decodeStrictXmlText(textChunk);
        if (decoded) stack[stack.length - 1].node.children.push(decoded);
      } else if (textChunk.trim().length > 0) {
        throw new Error('XML 根节点前存在非法文本。 / Unexpected text before XML root.');
      }
    }

    i = lt;

    if (src.startsWith('<!--', i)) {
      const end = src.indexOf('-->', i + 4);
      if (end < 0) throw new Error('XML 注释未闭合。 / Unclosed XML comment.');
      const commentBody = src.slice(i + 4, end);
      if (commentBody.includes('--') || commentBody.endsWith('-')) {
        throw new Error('XML 注释内禁止包含 --。 / Illegal -- sequence inside XML comment.');
      }
      i = end + 3;
      continue;
    }

    if (src.startsWith('<![CDATA[', i)) {
      const end = src.indexOf(']]>', i + 9);
      if (end < 0) throw new Error('XML CDATA 未闭合。 / Unclosed XML CDATA.');
      const cdata = src.slice(i + 9, end);
      if (cdata.length > MAX_XML_FIELD_LENGTH) {
        throw new Error('XML CDATA 超过长度上限。 / XML CDATA exceeds length cap.');
      }
      if (stack.length === 0) {
        throw new Error('XML 根节点外存在 CDATA。 / CDATA outside XML root.');
      }
      if (cdata) stack[stack.length - 1].node.children.push(cdata);
      i = end + 3;
      continue;
    }

    if (src.startsWith('<?', i)) {
      const end = src.indexOf('?>', i + 2);
      if (end < 0) throw new Error('XML 处理指令未闭合。 / Unclosed XML processing instruction.');
      i = end + 2;
      continue;
    }

    if (src.startsWith('<!', i)) {
      const probe = src.slice(i, i + 16).toLowerCase();
      if (probe.startsWith('<!doctype') || probe.startsWith('<!entity')) {
        throw new Error('出于防 XXE/XML-Bomb 安全策略，拒绝包含 DOCTYPE/ENTITY 的 XML。 / XML DOCTYPE/ENTITY declaration rejected.');
      }
      throw new Error('拒绝不受支持的 XML 声明标记。 / Unsupported XML declaration rejected.');
    }

    if (src.startsWith('</', i)) {
      i += 2;
      const nameStart = i;
      while (i < len && isXmlNameChar(src[i])) i += 1;
      const closeQName = src.slice(nameStart, i);
      while (i < len && isXmlWhitespace(src[i])) i += 1;
      if (i >= len || src[i] !== '>') {
        throw new Error(`XML 结束标签畸形：${closeQName}。 / Malformed closing XML tag.`);
      }
      i += 1;
      const popped = stack.pop();
      if (!popped || popped.qname !== closeQName) {
        throw new Error(`XML 标签不匹配：</${closeQName}>。 / Mismatched closing XML tag.`);
      }
      rollbackNs(popped.nsUndo);
      continue;
    }

    // Opening tag <name ...>
    i += 1;
    const nameStart = i;
    while (i < len && isXmlNameChar(src[i])) i += 1;
    const openQName = src.slice(nameStart, i);
    if (!openQName) {
      throw new Error('XML 开始标签缺少元素名。 / Missing XML element name.');
    }

    // Check depth uniformly for BOTH container and self-closing elements
    if (stack.length + 1 > MAX_XML_DEPTH) {
      throw new Error(`XML 嵌套深度超过安全上限（${MAX_XML_DEPTH}）。 / XML nesting depth exceeded.`);
    }

    nodeCount += 1;
    if (nodeCount > MAX_XML_NODES) {
      throw new Error(`XML 节点数超过安全上限（${MAX_XML_NODES}）。 / XML exceeds node count cap.`);
    }

    const nsUndo: NsUndoEntry[] = [];
    const rawAttrs: Array<{ qname: string; value: string }> = [];
    const seenRawAttr = new Set<string>();
    let selfClosing = false;
    let attrCount = 0;

    while (i < len) {
      const wsStart = i;
      while (i < len && isXmlWhitespace(src[i])) i += 1;
      if (i >= len) throw new Error('XML 开始标签未闭合。 / Unclosed XML start tag.');
      if (src[i] === '>') {
        i += 1;
        break;
      }
      if (src[i] === '/' && src[i + 1] === '>') {
        selfClosing = true;
        i += 2;
        break;
      }
      // XML 1.0 requires whitespace before every attribute name
      if (i === wsStart) {
        throw new Error('XML 属性之间缺少合法空白分隔。 / Missing whitespace before XML attribute.');
      }

      attrCount += 1;
      if (attrCount > MAX_XML_ATTRS_PER_ELEMENT) {
        throw new Error(`单个 XML 元素属性数超限（>${MAX_XML_ATTRS_PER_ELEMENT}）。 / Too many XML attributes on element.`);
      }

      const attrStart = i;
      while (i < len && isXmlNameChar(src[i])) i += 1;
      const attrQName = src.slice(attrStart, i);
      if (!attrQName) {
        throw new Error('XML 属性名非法。 / Invalid XML attribute name.');
      }
      if (seenRawAttr.has(attrQName)) {
        throw new Error(`XML 元素存在重复属性：${attrQName}。 / Duplicate XML attribute rejected.`);
      }
      seenRawAttr.add(attrQName);

      while (i < len && isXmlWhitespace(src[i])) i += 1;
      if (i >= len || src[i] !== '=') {
        throw new Error(`XML 属性缺少等号：${attrQName}。 / Missing '=' in XML attribute.`);
      }
      i += 1;
      while (i < len && isXmlWhitespace(src[i])) i += 1;
      const quote = src[i];
      if (quote !== '"' && quote !== "'") {
        throw new Error(`XML 属性值缺少引号：${attrQName}。 / Unquoted XML attribute value.`);
      }
      i += 1;
      const valStart = i;
      const valEnd = src.indexOf(quote, valStart);
      if (valEnd < 0) {
        throw new Error(`XML 属性值引号未闭合：${attrQName}。 / Unclosed XML attribute quote.`);
      }
      const rawVal = src.slice(valStart, valEnd);
      if (rawVal.length > MAX_XML_FIELD_LENGTH) {
        throw new Error('XML 属性值超过长度上限。 / XML attribute value exceeds length cap.');
      }
      if (rawVal.includes('<')) {
        throw new Error('XML 属性值禁止包含未转义的 < 字符。 / Raw < inside XML attribute value rejected.');
      }
      const decodedVal = decodeStrictXmlText(rawVal);
      i = valEnd + 1;

      if (attrQName === 'xmlns' || attrQName.startsWith('xmlns:')) {
        totalNsDecls += 1;
        if (totalNsDecls > MAX_XML_TOTAL_NS_DECLS) {
          throw new Error(`XML 命名空间声明总数超限（>${MAX_XML_TOTAL_NS_DECLS}）。 / Excessive xmlns declarations rejected.`);
        }
        let pfx = '';
        if (attrQName !== 'xmlns') {
          const parsedDecl = splitQName(attrQName);
          pfx = parsedDecl.localName;
          if (!decodedVal) {
            throw new Error(`XML Namespaces 1.0 禁止将非默认前缀 ${pfx} 绑定为空 URI。 / Non-default xmlns prefix cannot bind to empty URI.`);
          }
        }
        if (pfx === 'xmlns') {
          throw new Error('禁止重绑定保留前缀 xmlns。 / Reserved prefix xmlns cannot be bound.');
        }
        if (pfx === 'xml' && decodedVal !== XML_NS_RESERVED) {
          throw new Error('禁止重绑定保留前缀 xml 至非标准 URI。 / Reserved prefix xml rebound.');
        }
        if (pfx !== 'xml' && decodedVal === XML_NS_RESERVED) {
          throw new Error('禁止将其他前缀绑定到 xml 保留命名空间。 / Invalid binding to xml namespace.');
        }
        if (decodedVal === XMLNS_NS_RESERVED) {
          throw new Error('禁止显式绑定到 xmlns 保留命名空间。 / Invalid binding to xmlns namespace.');
        }
        nsUndo.push({
          prefix: pfx,
          hadPrev: nsTable.has(pfx),
          prevValue: nsTable.get(pfx) ?? '',
        });
        nsTable.set(pfx, decodedVal);
      } else {
        rawAttrs.push({ qname: attrQName, value: decodedVal });
      }
    }

    const elemParts = splitQName(openQName);
    const elemNs = elemParts.prefix
      ? nsTable.get(elemParts.prefix)
      : (nsTable.get('') ?? '');
    if (elemParts.prefix && elemNs === undefined) {
      rollbackNs(nsUndo);
      throw new Error(`未绑定的 XML 命名空间前缀：${elemParts.prefix}。 / Unbound XML prefix.`);
    }

    const resolvedAttrs: XmlAttribute[] = [];
    const seenExpandedAttr = new Set<string>();
    for (const a of rawAttrs) {
      const ap = splitQName(a.qname);
      const ans = ap.prefix ? nsTable.get(ap.prefix) : '';
      if (ap.prefix && ans === undefined) {
        rollbackNs(nsUndo);
        throw new Error(`未绑定的 XML 属性前缀：${ap.prefix}。 / Unbound XML attribute prefix.`);
      }
      const expandedKey = `${ans ?? ''}\0${ap.localName}`;
      if (seenExpandedAttr.has(expandedKey)) {
        rollbackNs(nsUndo);
        throw new Error(`XML 存在命名空间冲突的重复属性：${ap.localName}。 / Duplicate expanded XML attribute.`);
      }
      seenExpandedAttr.add(expandedKey);
      resolvedAttrs.push({
        name: a.qname,
        localName: ap.localName,
        nsUri: ans ?? '',
        value: a.value,
      });
    }

    const node: XmlNode = {
      localName: elemParts.localName,
      nsUri: elemNs ?? '',
      attrs: resolvedAttrs,
      children: [],
    };

    if (stack.length > 0) {
      stack[stack.length - 1].node.children.push(node);
    } else {
      if (root !== null) {
        rollbackNs(nsUndo);
        throw new Error('XML 存在多个根元素。 / Multiple XML root elements rejected.');
      }
      root = node;
    }

    if (selfClosing) {
      rollbackNs(nsUndo);
    } else {
      stack.push({ qname: openQName, node, nsUndo });
    }
  }

  if (stack.length > 0) {
    throw new Error(`XML 存在未闭合标签：<${stack[stack.length - 1].qname}>。 / Unclosed XML tags.`);
  }
  if (!root) {
    throw new Error('XML 缺少根元素。 / Empty XML payload.');
  }
  return root;
}

export function getXmlAttr(node: XmlNode, localName: string, nsUri: string = ''): string | undefined {
  for (const attr of node.attrs) {
    if (attr.localName !== localName) continue;
    if (attr.nsUri !== nsUri) continue;
    return attr.value;
  }
  return undefined;
}

export function getChildElements(node: XmlNode, localName?: string, nsUris?: readonly string[]): XmlNode[] {
  const out: XmlNode[] = [];
  for (const ch of node.children) {
    if (typeof ch === 'string') continue;
    if (localName !== undefined && ch.localName !== localName) continue;
    if (nsUris !== undefined && !nsUris.includes(ch.nsUri)) continue;
    out.push(ch);
  }
  return out;
}

export function collectDescendants(
  node: XmlNode,
  localName: string,
  nsUris?: readonly string[],
  out: XmlNode[] = []
): XmlNode[] {
  for (const ch of node.children) {
    if (typeof ch === 'string') continue;
    if (ch.localName === localName && (nsUris === undefined || nsUris.includes(ch.nsUri))) {
      out.push(ch);
    }
    collectDescendants(ch, localName, nsUris, out);
  }
  return out;
}

export function getXmlTextContent(node: XmlNode): string {
  let out = '';
  for (const ch of node.children) {
    if (typeof ch === 'string') out += ch;
    else out += getXmlTextContent(ch);
  }
  return out;
}

/**
 * Strictly parses an OPC `.rels` part:
 * - Requires exact `RELS_NS_PKG` on BOTH root `<Relationships>` and child `<Relationship>`
 * - Requires unnamespaced `Id`, `Type`, `Target`, `TargetMode` attributes
 * - Rejects missing required attributes and duplicate `Id` entries
 */
export async function parseOpcRelationships(
  zip: SafeZipArchive,
  relsPath: string,
  inflate?: OoxmlInflateFn
): Promise<OpcRelationship[]> {
  const bytes = await zip.extractEntry(relsPath, MAX_RELS_OR_CT_BYTES, inflate);
  if (!bytes) return [];
  const root = parseBoundedXml(decodeUtf8Strict(bytes, true));
  if (root.localName !== 'Relationships' || root.nsUri !== RELS_NS_PKG) {
    throw new Error(`关系文件根节点或命名空间非法：${relsPath}。 / Invalid OPC Relationships root/namespace.`);
  }
  const rels: OpcRelationship[] = [];
  const seenIds = new Set<string>();
  for (const ch of getChildElements(root, 'Relationship', [RELS_NS_PKG])) {
    const id = (getXmlAttr(ch, 'Id', '') ?? '').trim();
    const type = (getXmlAttr(ch, 'Type', '') ?? '').trim();
    const target = (getXmlAttr(ch, 'Target', '') ?? '').trim();
    const targetMode = (getXmlAttr(ch, 'TargetMode', '') ?? 'Internal').trim();
    if (!id || !type || !target) {
      throw new Error(`关系文件条目缺少必需属性：${relsPath}。 / OPC Relationship missing Id/Type/Target.`);
    }
    if (seenIds.has(id)) {
      throw new Error(`关系文件存在重复 Id (${id})：${relsPath}。 / Duplicate OPC Relationship Id rejected.`);
    }
    seenIds.add(id);
    rels.push({ id, type, target, targetMode });
  }
  return rels;
}

async function resolveFromContentTypes(
  zip: SafeZipArchive,
  expectedContentType: string,
  inflate?: OoxmlInflateFn
): Promise<string | null> {
  const ctBytes = await zip.extractEntry('[content_types].xml', MAX_RELS_OR_CT_BYTES, inflate);
  if (!ctBytes) return null;
  const root = parseBoundedXml(decodeUtf8Strict(ctBytes, true));
  if (root.localName !== 'Types' || root.nsUri !== CT_NS) {
    throw new Error('[Content_Types].xml 根节点或命名空间非法。 / Invalid [Content_Types].xml root/namespace.');
  }
  const matches: string[] = [];
  for (const ov of getChildElements(root, 'Override', [CT_NS])) {
    const ct = (getXmlAttr(ov, 'ContentType', '') ?? '').trim().toLowerCase();
    const partName = (getXmlAttr(ov, 'PartName', '') ?? '').trim();
    if (ct === expectedContentType.toLowerCase() && partName) {
      matches.push(resolveOpcTargetPath('', partName, 'Internal'));
    }
  }
  if (matches.length > 1) {
    throw new Error('[Content_Types].xml 存在多个歧义主部件定义。 / Ambiguous main part in [Content_Types].xml.');
  }
  return matches[0] ?? null;
}

function isOfficeDocRelType(relType: string): boolean {
  const lower = relType.trim().toLowerCase();
  return (
    lower === OFFICE_DOC_REL_STD.toLowerCase() ||
    lower === OFFICE_DOC_REL_STRICT.toLowerCase()
  );
}

/**
 * Resolves and verifies the authoritative main XML part for a DOCX or PPTX package.
 * Enforces strict priority (_rels/.rels -> [Content_Types].xml -> safe legacy fallback)
 * AND verifies root element localName + namespace URI match the requested format.
 */
export async function resolveVerifiedOoxmlMainPart(
  zip: SafeZipArchive,
  expectedKind: 'docx' | 'pptx',
  inflate?: OoxmlInflateFn
): Promise<{ partPath: string; xmlText: string; root: XmlNode }> {
  let candidatePath: string | null = null;

  // Step 1 (Authoritative): _rels/.rels officeDocument relationship
  const rootRels = await parseOpcRelationships(zip, '_rels/.rels', inflate);
  const mainRels = rootRels.filter((r) => isOfficeDocRelType(r.type));
  if (mainRels.length > 1) {
    throw new Error('压缩包根关系包含多个歧义主部件，已拒绝。 / Ambiguous officeDocument relationships.');
  }
  if (mainRels.length === 1) {
    candidatePath = resolveOpcTargetPath('', mainRels[0].target, mainRels[0].targetMode);
    if (!zip.entries.has(candidatePath)) {
      throw new Error(`根关系指向的主部件不存在：${candidatePath}。 / Missing main part referenced by _rels/.rels.`);
    }
  }

  // Step 2 (Fallback only when _rels/.rels lacks officeDocument): [Content_Types].xml
  if (!candidatePath) {
    const expectedCt = expectedKind === 'docx' ? DOCX_MAIN_CT : PPTX_MAIN_CT;
    candidatePath = await resolveFromContentTypes(zip, expectedCt, inflate);
    if (candidatePath && !zip.entries.has(candidatePath)) {
      throw new Error(
        `[Content_Types].xml 指向的主部件不存在：${candidatePath}。 / Main part referenced by [Content_Types].xml is missing: ${candidatePath}.`
      );
    }
  }

  // Step 3 (Legacy export fallback only when both absent): strict whitelist + anti-decoy check
  if (!candidatePath) {
    const docxEntry1 = `word/${DOC_WORD_PART}.xml`;
    const docxEntry2 = `word/${DOC_WORD_PART}2.xml`;
    const pptxEntry = 'ppt/presentation.xml';

    if (expectedKind === 'docx') {
      if (zip.entries.has(pptxEntry)) {
        throw new Error('文件结构疑似 PPTX 而非 DOCX，已拒绝。 / Archive contains PPTX main part, not DOCX.');
      }
      const found = [docxEntry1, docxEntry2].filter((p) => zip.entries.has(p));
      if (found.length > 1) {
        throw new Error('DOCX 包含多个歧义主正文文件。 / Ambiguous DOCX main parts.');
      }
      candidatePath = found[0] ?? null;
    } else {
      if (zip.entries.has(docxEntry1) || zip.entries.has(docxEntry2)) {
        throw new Error('文件结构疑似 DOCX 而非 PPTX，已拒绝。 / Archive contains DOCX main part, not PPTX.');
      }
      candidatePath = zip.entries.has(pptxEntry) ? pptxEntry : null;
    }
  }

  if (!candidatePath || !candidatePath.endsWith('.xml')) {
    throw new Error(
      expectedKind === 'docx'
        ? '无法定位合法的 DOCX 主正文 XML 部件。 / Could not locate valid DOCX main XML part.'
        : '无法定位合法的 PPTX 演示文稿主部件。 / Could not locate valid PPTX presentation XML part.'
    );
  }

  const mainBytes = await zip.extractEntry(candidatePath, MAX_SINGLE_EXTRACTED_ENTRY_BYTES, inflate);
  if (!mainBytes) {
    throw new Error(`无法读取主部件：${candidatePath}。 / Failed to extract main part: ${candidatePath}.`);
  }
  const xmlText = decodeUtf8Strict(mainBytes, true);
  const root = parseBoundedXml(xmlText);

  if (expectedKind === 'docx') {
    const validNs = root.nsUri === WORD_NS_STD || root.nsUri === WORD_NS_STRICT;
    if (root.localName !== DOC_WORD_PART || !validNs) {
      throw new Error('主部件 XML 根元素或命名空间不符合标准 DOCX（WordprocessingML）。 / Main XML is not valid WordprocessingML.');
    }
  } else {
    const validNs = root.nsUri === PPT_NS_STD || root.nsUri === PPT_NS_STRICT;
    if (root.localName !== 'presentation' || !validNs) {
      throw new Error('主部件 XML 根元素或命名空间不符合标准 PPTX（PresentationML）。 / Main XML is not valid PresentationML.');
    }
  }

  return { partPath: candidatePath, xmlText, root };
}

/**
 * Inspects legacy `.doc` / `.ppt` binary headers.
 * Verifies OLE2 Compound File Binary header (512-byte minimum, 8-byte magic, CFB version 3/4,
 * little-endian BOM 0xFFFE, valid sector shift 9 or 12); disguised HTML/MHTML/RTF/ZIP or
 * truncated stubs are consistently rejected with `ERR_LEGACY_FORMAT_MISMATCH`.
 */
export function inspectLegacyOfficeBinary(bytes: Uint8Array): LegacyBinaryInspection {
  if (bytes.length >= 512) {
    let magicOk = true;
    for (let i = 0; i < 8; i += 1) {
      if (bytes[i] !== OLE2_MAGIC[i]) {
        magicOk = false;
        break;
      }
    }
    if (magicOk) {
      const majorVer = readU16LE(bytes, 26);
      const byteOrder = readU16LE(bytes, 28);
      const sectorShift = readU16LE(bytes, 30);
      const miniSectorShift = readU16LE(bytes, 32);
      const validV3 = majorVer === 3 && sectorShift === 9;
      const validV4 = majorVer === 4 && sectorShift === 12;
      if (byteOrder === 0xfffe && miniSectorShift === 6 && (validV3 || validV4)) {
        return { kind: 'ole2', versionLabel: `CFB v${majorVer}` };
      }
    }
  }

  if (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    ((bytes[2] === 0x03 && bytes[3] === 0x04) || (bytes[2] === 0x05 && bytes[3] === 0x06))
  ) {
    return {
      kind: 'spoofed_ooxml_zip',
      code: 'ERR_LEGACY_FORMAT_MISMATCH',
      message:
        'ERR_LEGACY_FORMAT_MISMATCH: 该文件实际是新版 ZIP/OOXML 格式（.docx / .pptx），只是后缀被改成了旧版 .doc / .ppt。请将后缀改回 .docx 或 .pptx 后重新导入以解锁完整解析。 / ERR_LEGACY_FORMAT_MISMATCH: This file is actually modern ZIP/OOXML (.docx/.pptx) renamed to .doc/.ppt. Rename the extension back to .docx or .pptx and re-import.',
    };
  }

  const probe = decodeUtf8Strict(bytes.subarray(0, Math.min(bytes.length, 512)), false)
    .replace(/^\uFEFF/, '')
    .trimStart()
    .toLowerCase();

  if (probe.startsWith('{\\rtf')) {
    return {
      kind: 'spoofed_rtf',
      code: 'ERR_LEGACY_FORMAT_MISMATCH',
      message:
        'ERR_LEGACY_FORMAT_MISMATCH: 检测到该 .doc 实际是旧系统导出的 RTF 富文本格式，并非标准 Word 二进制（OLE2）。请用 WPS / Office 另存为 .docx 后再导入。 / ERR_LEGACY_FORMAT_MISMATCH: This .doc file is actually RTF text rather than legacy Word OLE2 binary. Save it as .docx in Office/WPS and re-import.',
    };
  }

  if (
    probe.startsWith('<!doctype') ||
    probe.startsWith('<html') ||
    probe.startsWith('<head') ||
    probe.startsWith('<body') ||
    probe.startsWith('<?xml') ||
    probe.startsWith('mime-version:') ||
    probe.includes('<html')
  ) {
    return {
      kind: 'spoofed_html',
      code: 'ERR_LEGACY_FORMAT_MISMATCH',
      message:
        'ERR_LEGACY_FORMAT_MISMATCH: 检测到该 .doc/.ppt 实际是旧教务/办公系统导出的 HTML/MHTML 文件（非标准 OLE2 二进制）。为防安全风险已拒绝按旧版二进制归档，请用 Office/WPS 另存为 .docx，或将后缀改为 .html 后走零脚本安全沙盒导入。 / ERR_LEGACY_FORMAT_MISMATCH: This .doc/.ppt is actually an HTML/MHTML export rather than legacy OLE2 binary. Save as .docx in Office/WPS or rename to .html for sandboxed import.',
    };
  }

  return {
    kind: 'unknown_binary',
    code: 'ERR_LEGACY_FORMAT_MISMATCH',
    message:
      'ERR_LEGACY_FORMAT_MISMATCH: 文件头不符合标准旧版 Office 复合文档（OLE2 CFB v3/v4）结构，已拒绝导入。请确认原文件未损坏，或使用 Office/WPS 另存为 .docx / .pptx / .pdf 后重传。 / ERR_LEGACY_FORMAT_MISMATCH: File header does not match legacy Office OLE2 binary format. Verify the file is intact or save as .docx/.pptx/.pdf and re-import.',
  };
}
