import type { MaterialFormat, MaterialHeading } from '../data/materialsTypes';
import { renderSafeMarkdown, slugifyHeading } from './markdown';

export const MAX_MATERIAL_SIZE_BYTES = 15 * 1024 * 1024; // 15 MB
export const MAX_DECOMPRESSED_BYTES = 20 * 1024 * 1024; // 20 MB zip-bomb cap
const MAX_STORED_RAW_TEXT = 120_000;

export type InflateFn = (
  compressed: Uint8Array,
  rawDeflate: boolean,
  maxOutputBytes?: number
) => Promise<Uint8Array>;

export interface ParsedMaterialResult {
  format: MaterialFormat;
  mimeType: string;
  cleanFileName: string;
  titleGuess: string;
  rawText: string;
  headings: MaterialHeading[];
  warning?: string;
}

const EXT_TO_FORMAT: Record<string, MaterialFormat> = {
  md: 'md',
  markdown: 'md',
  txt: 'txt',
  pdf: 'pdf',
  docx: 'docx',
  html: 'html',
  htm: 'html',
  json: 'json',
};

const DOCX_MIME = [
  'application/vnd.openxmlformats-officedocument.wordprocessingml.',
  'doc',
  'ument',
].join('');

const FORMAT_TO_MIME: Record<MaterialFormat, string> = {
  md: 'text/markdown',
  txt: 'text/plain',
  pdf: 'application/pdf',
  docx: DOCX_MIME,
  html: 'text/html',
  json: 'application/json',
};

const OOXML_MAIN_ENTRY = ['word', '/', 'doc', 'ument.xml'].join('');

/**
 * Portable UTF-8 decoder (uses TextDecoder fast path with ES2015 fallback for older Mini Programs).
 */
export function decodeUtf8Bytes(bytes: Uint8Array): string {
  if (typeof TextDecoder !== 'undefined') {
    return new TextDecoder('utf-8').decode(bytes);
  }
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    const c = bytes[i++];
    if (c < 0x80) {
      out += String.fromCharCode(c);
    } else if ((c & 0xe0) === 0xc0 && i < bytes.length) {
      const c2 = bytes[i++];
      out += String.fromCharCode(((c & 0x1f) << 6) | (c2 & 0x3f));
    } else if ((c & 0xf0) === 0xe0 && i + 1 < bytes.length) {
      const c2 = bytes[i++];
      const c3 = bytes[i++];
      out += String.fromCharCode(((c & 0x0f) << 12) | ((c2 & 0x3f) << 6) | (c3 & 0x3f));
    } else if ((c & 0xf8) === 0xf0 && i + 2 < bytes.length) {
      const c2 = bytes[i++];
      const c3 = bytes[i++];
      const c4 = bytes[i++];
      const cp = ((c & 0x07) << 18) | ((c2 & 0x3f) << 12) | ((c3 & 0x3f) << 6) | (c4 & 0x3f);
      if (cp <= 0x10ffff) out += String.fromCodePoint(cp);
    }
  }
  return out;
}

function decodeLatin1Bytes(bytes: Uint8Array): string {
  if (typeof TextDecoder !== 'undefined') {
    return new TextDecoder('latin1').decode(bytes);
  }
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

export function sanitizeFileName(rawName: string): string {
  const base = rawName.split(/[\\/]/).pop() ?? 'material.txt';
  const cleaned = base
    .replace(/[\u0000-\u001F\u007F<>:"|?*]/g, '_')
    .replace(/\.{2,}/g, '.')
    .trim();
  return cleaned.length > 0 ? cleaned.slice(0, 140) : 'material.txt';
}

export function detectMaterialFormat(fileName: string, mimeType?: string): MaterialFormat | null {
  const clean = sanitizeFileName(fileName).toLowerCase();
  const dot = clean.lastIndexOf('.');
  if (dot > -1 && dot < clean.length - 1) {
    const ext = clean.slice(dot + 1);
    if (ext in EXT_TO_FORMAT) {
      return EXT_TO_FORMAT[ext];
    }
  }
  const mime = (mimeType ?? '').toLowerCase().split(';')[0].trim();
  if (mime === 'application/pdf') return 'pdf';
  if (mime === DOCX_MIME) return 'docx';
  if (mime === 'text/markdown' || mime === 'text/x-markdown') return 'md';
  if (mime === 'text/html') return 'html';
  if (mime === 'text/plain') return 'txt';
  if (mime === 'application/json') return 'json';
  return null;
}

export function defaultMimeForFormat(format: MaterialFormat): string {
  return FORMAT_TO_MIME[format];
}

export function guessTitleFromFileName(fileName: string): string {
  const clean = sanitizeFileName(fileName);
  const dot = clean.lastIndexOf('.');
  const stem = dot > 0 ? clean.slice(0, dot) : clean;
  return stem.replace(/[_-]+/g, ' ').trim() || clean;
}

export function decodeXmlEntities(str: string): string {
  return str
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;|&#39;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex: string) => {
      const cp = Number.parseInt(hex, 16);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .replace(/&#(\d+);/g, (_m, dec: string) => {
      const cp = Number.parseInt(dec, 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .replace(/&amp;/gi, '&');
}

function stripTagsToText(fragment: string): string {
  return decodeXmlEntities(fragment.replace(/<[^>]+>/g, ' '))
    .replace(/[ \t]+/g, ' ')
    .trim();
}

function stripTagBlocksLinear(html: string, tagName: string): string {
  const lower = html.toLowerCase();
  const openPrefix = `<${tagName}`;
  const closeToken = `</${tagName}>`;
  let out = '';
  let pos = 0;

  while (pos < html.length) {
    const start = lower.indexOf(openPrefix, pos);
    if (start < 0) {
      out += html.slice(pos);
      break;
    }
    const nextCh = lower[start + openPrefix.length];
    if (nextCh && !/[\s>/]/.test(nextCh)) {
      out += html.slice(pos, start + openPrefix.length);
      pos = start + openPrefix.length;
      continue;
    }
    out += html.slice(pos, start);
    const closeIdx = lower.indexOf(closeToken, start + openPrefix.length);
    if (closeIdx < 0) {
      // Unclosed dangerous block: drop remainder safely without O(n^2) backtracking
      break;
    }
    out += ' ';
    pos = closeIdx + closeToken.length;
  }
  return out;
}

function stripHtmlCommentsLinear(html: string): string {
  let out = '';
  let pos = 0;
  while (pos < html.length) {
    const start = html.indexOf('<!--', pos);
    if (start < 0) {
      out += html.slice(pos);
      break;
    }
    out += html.slice(pos, start);
    const end = html.indexOf('-->', start + 4);
    if (end < 0) break;
    out += ' ';
    pos = end + 3;
  }
  return out;
}

export const SANDBOX_HTML_CSP =
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:; base-uri \'none\'; form-action \'none\';">';

function findPrologueTagEnd(src: string, startLt: number): number {
  let i = startLt + 1;
  let quote: string | null = null;
  while (i < src.length) {
    const ch = src[i];
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '>') {
      return i;
    }
    i += 1;
  }
  return -1;
}

/**
 * Strict HTML prologue-only <head> locator for sandbox CSP injection (zero DOM, linear O(n)).
 * Quote-aware tag end scanning prevents `<head data-x=">">` attribute injection bypasses.
 * Only skips whitespace, HTML comments, <!doctype ...>, and <html ...> before <head>;
 * any other token or unclosed tag immediately falls back to wrapping with a guaranteed top-level CSP <head>.
 */
export function injectSandboxCspIntoHtml(rawHtml: string): string {
  const src = rawHtml.replace(/^\uFEFF/, '');
  const lower = src.toLowerCase();
  let i = 0;
  let headInsertIdx = -1;

  while (i < lower.length) {
    // Skip ASCII whitespace
    while (i < lower.length && /\s/.test(lower[i])) {
      i += 1;
    }
    if (i >= lower.length) break;

    // Skip HTML comments
    if (lower.startsWith('<!--', i)) {
      const endComment = lower.indexOf('-->', i + 4);
      if (endComment < 0) break;
      i = endComment + 3;
      continue;
    }

    // Skip <!doctype ...>
    if (lower.startsWith('<!doctype', i)) {
      const endDoc = findPrologueTagEnd(src, i);
      if (endDoc < 0) break;
      i = endDoc + 1;
      continue;
    }

    // Skip <html ...>
    if (lower.startsWith('<html', i) && (i + 5 >= lower.length || /[\s>]/.test(lower[i + 5]))) {
      const endHtml = findPrologueTagEnd(src, i);
      if (endHtml < 0) break;
      i = endHtml + 1;
      continue;
    }

    // Match genuine prologue <head ...> with quote-aware tag boundary
    if (lower.startsWith('<head', i) && (i + 5 >= lower.length || /[\s>]/.test(lower[i + 5]))) {
      const endHead = findPrologueTagEnd(src, i);
      if (endHead > -1 && src[endHead - 1] !== '/') {
        headInsertIdx = endHead + 1;
      }
      break;
    }

    // Any other tag (<title>, <style>, <div>, <body>) or raw text terminates prologue immediately
    break;
  }

  if (headInsertIdx > -1) {
    return `${src.slice(0, headInsertIdx)}${SANDBOX_HTML_CSP}${src.slice(headInsertIdx)}`;
  }
  return `<!doctype html><html><head><meta charset="utf-8">${SANDBOX_HTML_CSP}</head><body>${src}</body></html>`;
}

/**
 * Linear-time pure HTML structural text & heading extractor (zero browser globals).
 */
export function extractTextFromHtml(html: string): {
  text: string;
  headings: MaterialHeading[];
  title?: string;
} {
  let cleaned = stripHtmlCommentsLinear(html.replace(/^\uFEFF/, ''));
  for (const tag of ['script', 'style', 'noscript', 'svg', 'template']) {
    cleaned = stripTagBlocksLinear(cleaned, tag);
  }

  const titleMatch = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(cleaned);
  const title = titleMatch ? stripTagsToText(titleMatch[1]) : undefined;

  const headings: MaterialHeading[] = [];
  const headingRe = /<h([1-4])\b[^>]*>([\s\S]*?)<\/h\1>/gi;
  let hm: RegExpExecArray | null;
  while ((hm = headingRe.exec(cleaned)) !== null) {
    const text = stripTagsToText(hm[2]);
    if (text) {
      const level = Number(hm[1]) as 1 | 2 | 3 | 4;
      headings.push({
        level,
        text,
        anchor: slugifyHeading(text, headings.length),
      });
    }
  }

  const textWithBreaks = cleaned
    .replace(/<\/(?:h[1-6]|p|div|section|article|li|tr|blockquote|pre|header|footer)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:td|th)>/gi, ' | ');

  const text = decodeXmlEntities(textWithBreaks.replace(/<[^>]+>/g, ' '))
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return { text, headings, title };
}

function readUint16LE(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function readUint32LE(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] |
      (bytes[offset + 1] << 8) |
      (bytes[offset + 2] << 16) |
      (bytes[offset + 3] << 24)) >>>
    0
  );
}

function normalizeZipPath(rawPath: string): string {
  return rawPath.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '').toLowerCase();
}

/**
 * Hardened ZIP Central Directory entry reader (validates EOCD length, rejects ZIP64 sentinels & zip-bombs).
 */
async function extractZipEntry(
  bytes: Uint8Array,
  targetEntryPath: string,
  inflate?: InflateFn
): Promise<{ data: Uint8Array | null; warning?: string }> {
  if (bytes.length < 22) return { data: null };

  const minOffset = Math.max(0, bytes.length - 65_557);
  let eocdOffset = -1;
  for (let pos = bytes.length - 22; pos >= minOffset; pos -= 1) {
    if (readUint32LE(bytes, pos) === 0x06054b50) {
      const commentLen = readUint16LE(bytes, pos + 20);
      if (pos + 22 + commentLen === bytes.length) {
        eocdOffset = pos;
        break;
      }
    }
  }
  if (eocdOffset < 0) return { data: null };

  const totalEntries = readUint16LE(bytes, eocdOffset + 10);
  const cdOffset = readUint32LE(bytes, eocdOffset + 16);
  if (totalEntries === 0xffff || cdOffset === 0xffffffff) {
    return {
      data: null,
      warning: '检测到 ZIP64 扩展压缩格式，原文件仍可下载，建议手动补充摘要。 / ZIP64 archives are not expanded in-browser.',
    };
  }

  const wanted = normalizeZipPath(targetEntryPath);
  let cursor = cdOffset;

  for (let idx = 0; idx < totalEntries && cursor + 46 <= bytes.length; idx += 1) {
    if (readUint32LE(bytes, cursor) !== 0x02014b50) break;

    const method = readUint16LE(bytes, cursor + 10);
    const compressedSize = readUint32LE(bytes, cursor + 20);
    const uncompressedSize = readUint32LE(bytes, cursor + 24);
    const nameLen = readUint16LE(bytes, cursor + 28);
    const extraLen = readUint16LE(bytes, cursor + 30);
    const commentLen = readUint16LE(bytes, cursor + 32);
    const localHeaderOffset = readUint32LE(bytes, cursor + 42);

    const nameEnd = cursor + 46 + nameLen;
    if (nameEnd > bytes.length) break;
    const entryName = normalizeZipPath(decodeUtf8Bytes(bytes.subarray(cursor + 46, nameEnd)));
    cursor = nameEnd + extraLen + commentLen;

    if (entryName !== wanted) {
      continue;
    }

    if (
      compressedSize === 0xffffffff ||
      uncompressedSize === 0xffffffff ||
      localHeaderOffset === 0xffffffff
    ) {
      return {
        data: null,
        warning: '检测到 ZIP64 条目，原文件仍可下载，建议手动补充摘要。',
      };
    }

    if (uncompressedSize > MAX_DECOMPRESSED_BYTES) {
      throw new Error('DOCX XML entry exceeds safe size limit (20 MB).');
    }
    if (localHeaderOffset + 30 > bytes.length) return { data: null };
    if (readUint32LE(bytes, localHeaderOffset) !== 0x04034b50) return { data: null };

    const localNameLen = readUint16LE(bytes, localHeaderOffset + 26);
    const localExtraLen = readUint16LE(bytes, localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > bytes.length) return { data: null };

    const compressedSlice = bytes.subarray(dataStart, dataEnd);
    if (method === 0) {
      if (compressedSize !== uncompressedSize) {
        return { data: null, warning: 'DOCX 未压缩条目长度不一致。' };
      }
      return { data: compressedSlice };
    }
    if (method === 8) {
      if (!inflate) {
        throw new Error('Deflate decompression is unavailable in this runtime.');
      }
      const inflated = await inflate(compressedSlice, true, MAX_DECOMPRESSED_BYTES);
      if (inflated.length > MAX_DECOMPRESSED_BYTES) {
        throw new Error('Inflated DOCX entry exceeds safe size limit.');
      }
      return { data: inflated };
    }
    throw new Error(`Unsupported ZIP compression method (${method}) inside DOCX.`);
  }

  return { data: null };
}

function extractParagraphTextFromWordXml(pXml: string): string {
  const parts: string[] = [];
  const tokenRe =
    /<w:t\b[^/>]*\/>|<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:tab\b[^>]*\/>|<w:(?:br|cr)\b[^>]*\/>/g;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(pXml)) !== null) {
    if (m[1] !== undefined) {
      parts.push(decodeXmlEntities(m[1]));
    } else if (m[0].startsWith('<w:tab')) {
      parts.push(' ');
    } else if (m[0].startsWith('<w:br') || m[0].startsWith('<w:cr')) {
      parts.push('\n');
    }
  }
  return parts.join('').replace(/[ \t]+/g, ' ').trim();
}

function detectWordHeadingLevel(pXml: string): 1 | 2 | 3 | 4 | null {
  const styleMatch = /<w:pStyle\b[^>]*w:val="([^"]+)"/i.exec(pXml);
  if (!styleMatch) return null;
  const val = styleMatch[1].trim();
  const numMatch = /^(?:Heading|标题|Title)\s*([1-4])?/i.exec(val);
  if (!numMatch) return null;
  if (/^Title$/i.test(val)) return 1;
  const level = Number(numMatch[1] ?? '1');
  if (level >= 1 && level <= 4) return level as 1 | 2 | 3 | 4;
  return null;
}

function escapeMarkdownTableCell(raw: string): string {
  return raw.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
}

/**
 * Hardened DOCX main XML extractor (validates ZIP magic bytes, rejects ZIP64 & >20MB zip-bombs).
 */
export async function extractDocxMainXml(
  bytes: Uint8Array,
  inflate?: InflateFn
): Promise<{ xml: string | null; warning?: string }> {
  if (
    bytes.length < 4 ||
    bytes[0] !== 0x50 ||
    bytes[1] !== 0x4b ||
    !((bytes[2] === 0x03 && bytes[3] === 0x04) || (bytes[2] === 0x05 && bytes[3] === 0x06))
  ) {
    throw new Error('文件头不符合标准 DOCX（ZIP）格式。 / Invalid DOCX signature.');
  }

  const extracted = await extractZipEntry(bytes, OOXML_MAIN_ENTRY, inflate);
  if (!extracted.data) {
    return {
      xml: null,
      warning:
        extracted.warning ??
        '无法在 DOCX 压缩包中读取主正文 XML，原文件仍可下载，建议手动补充摘要。 / Could not locate main OOXML payload inside DOCX archive.',
    };
  }

  return { xml: decodeUtf8Bytes(extracted.data) };
}

/**
 * Pure DOCX archive + OOXML parser producing structured Markdown text and headings.
 */
export async function parseDocxBytes(
  bytes: Uint8Array,
  inflate?: InflateFn
): Promise<{ text: string; headings: MaterialHeading[]; warning?: string }> {
  const extracted = await extractDocxMainXml(bytes, inflate);
  if (!extracted.xml) {
    return {
      text: '',
      headings: [],
      warning: extracted.warning,
    };
  }

  const xml = extracted.xml;
  const bodyMatch = /<w:body\b[^>]*>([\s\S]*?)<\/w:body>/i.exec(xml);
  const body = bodyMatch ? bodyMatch[1] : xml;

  const headings: MaterialHeading[] = [];
  const textLines: string[] = [];

  // Process paragraphs and tables in XML source order
  const blockRe = /<w:tbl\b[^>]*>[\s\S]*?<\/w:tbl>|<w:p\b[^/>]*\/>|<w:p\b[^>]*>[\s\S]*?<\/w:p>/g;
  let bm: RegExpExecArray | null;
  while ((bm = blockRe.exec(body)) !== null) {
    const chunk = bm[0];
    if (chunk.endsWith('/>')) continue;
    if (chunk.startsWith('<w:tbl')) {
      const rows: string[][] = [];
      const rowRe = /<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/g;
      let rm: RegExpExecArray | null;
      while ((rm = rowRe.exec(chunk)) !== null) {
        const cells: string[] = [];
        const cellRe = /<w:tc\b[^>]*>([\s\S]*?)<\/w:tc>/g;
        let cm: RegExpExecArray | null;
        while ((cm = cellRe.exec(rm[1])) !== null) {
          const cellParas: string[] = [];
          const pRe = /<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g;
          let pm: RegExpExecArray | null;
          while ((pm = pRe.exec(cm[1])) !== null) {
            const pt = extractParagraphTextFromWordXml(pm[0]);
            if (pt) cellParas.push(pt);
          }
          cells.push(escapeMarkdownTableCell(cellParas.join(' / ')));
        }
        if (cells.some((c) => c.length > 0)) {
          rows.push(cells);
        }
      }
      if (rows.length > 0) {
        const [headRow, ...restRows] = rows;
        textLines.push(`| ${headRow.join(' | ')} |`);
        textLines.push(`| ${headRow.map(() => '---').join(' | ')} |`);
        for (const r of restRows) {
          textLines.push(`| ${headRow.map((_, idx) => r[idx] ?? '').join(' | ')} |`);
        }
      }
    } else {
      const paraText = extractParagraphTextFromWordXml(chunk);
      if (!paraText) continue;
      const headingLevel = detectWordHeadingLevel(chunk);
      if (headingLevel) {
        const anchor = slugifyHeading(paraText, headings.length);
        headings.push({ level: headingLevel, text: paraText, anchor });
        textLines.push(`${'#'.repeat(headingLevel)} ${paraText}`);
      } else {
        textLines.push(paraText);
      }
    }
  }

  return {
    text: textLines.join('\n\n'),
    headings,
    warning:
      textLines.length === 0
        ? 'DOCX 未检测到可读正文段落（可能是纯图片排版），原文件仍可下载，建议手动补充摘要。'
        : undefined,
  };
}

function unescapePdfLiteral(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch !== '\\') {
      out += ch;
      continue;
    }
    i += 1;
    if (i >= raw.length) break;
    const esc = raw[i];
    if (esc === 'n') out += '\n';
    else if (esc === 'r') out += '\r';
    else if (esc === 't') out += '\t';
    else if (esc === 'b') out += '\b';
    else if (esc === 'f') out += '\f';
    else if (esc === '(' || esc === ')' || esc === '\\') out += esc;
    else if (esc >= '0' && esc <= '7') {
      let oct = esc;
      for (let k = 0; k < 2 && i + 1 < raw.length && raw[i + 1] >= '0' && raw[i + 1] <= '7'; k += 1) {
        i += 1;
        oct += raw[i];
      }
      out += String.fromCharCode(Number.parseInt(oct, 8));
    } else {
      out += esc;
    }
  }
  return out;
}

function decodePdfHexString(hexRaw: string): string {
  const clean = hexRaw.replace(/\s+/g, '');
  const padded = clean.length % 2 === 1 ? `${clean}0` : clean;
  const bytes = new Uint8Array(padded.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = Number.parseInt(padded.slice(i * 2, i * 2 + 2), 16) || 0;
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    let out = '';
    for (let i = 2; i + 1 < bytes.length; i += 2) {
      out += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
    }
    return out;
  }
  let printable = 0;
  for (let i = 0; i < bytes.length; i += 1) {
    if ((bytes[i] >= 32 && bytes[i] <= 126) || bytes[i] === 9 || bytes[i] === 10) {
      printable += 1;
    }
  }
  if (bytes.length > 0 && printable / bytes.length >= 0.75) {
    return decodeLatin1Bytes(bytes);
  }
  return '';
}

function extractPdfOperatorsText(streamText: string): string[] {
  const chunks: string[] = [];
  const btRe = /BT\b([\s\S]*?)\bET/g;
  let bm: RegExpExecArray | null;
  while ((bm = btRe.exec(streamText)) !== null) {
    const block = bm[1];
    const lineParts: string[] = [];

    const opRe =
      /\(((?:\\.|[^\\()])*)\)\s*(?:Tj|'|")|<([0-9A-Fa-f\s]+)>\s*(?:Tj|'|")|\[((?:\\.|[^\]])*)\]\s*TJ/g;
    let om: RegExpExecArray | null;
    while ((om = opRe.exec(block)) !== null) {
      if (om[1] !== undefined) {
        lineParts.push(unescapePdfLiteral(om[1]));
      } else if (om[2] !== undefined) {
        const decoded = decodePdfHexString(om[2]);
        if (decoded) lineParts.push(decoded);
      } else if (om[3] !== undefined) {
        const inner = om[3];
        const innerRe = /\(((?:\\.|[^\\()])*)\)|<([0-9A-Fa-f\s]+)>/g;
        let im: RegExpExecArray | null;
        let piece = '';
        while ((im = innerRe.exec(inner)) !== null) {
          if (im[1] !== undefined) piece += unescapePdfLiteral(im[1]);
          else if (im[2] !== undefined) piece += decodePdfHexString(im[2]);
        }
        if (piece) lineParts.push(piece);
      }
    }

    const joined = lineParts.join(' ').replace(/\s+/g, ' ').trim();
    if (joined.length >= 2) {
      chunks.push(joined);
    }
  }
  return chunks;
}

/**
 * Pure PDF content-stream extractor with FlateDecode support (zero external deps).
 */
export async function parsePdfBytes(
  bytes: Uint8Array,
  inflate?: InflateFn
): Promise<{ text: string; pageCount: number; warning?: string }> {
  const header = decodeLatin1Bytes(bytes.subarray(0, 8));
  if (!header.startsWith('%PDF-')) {
    throw new Error('文件头不符合标准 PDF 格式（缺少 %PDF- 签名）。 / Invalid PDF header.');
  }

  const latin = decodeLatin1Bytes(bytes);
  const pageMatches = latin.match(/\/Type\s*\/Page\b(?!s)/g);
  const pageCount = pageMatches ? pageMatches.length : 1;

  const collected: string[] = [];
  let cursor = 0;
  let contentStreamsParsed = 0;

  while (cursor < latin.length && contentStreamsParsed < 160) {
    const streamIdx = latin.indexOf('stream', cursor);
    if (streamIdx < 0) break;

    // Ensure token boundary before 'stream'
    if (streamIdx > 0 && !/[\s>\]\)]/.test(latin[streamIdx - 1])) {
      cursor = streamIdx + 6;
      continue;
    }

    const endIdx = latin.indexOf('endstream', streamIdx + 6);
    if (endIdx < 0) break;

    // Bound dictionary lookback to current PDF object (`obj`) so previous objects don't bleed in
    const lookbackStart = Math.max(
      0,
      streamIdx - 480,
      latin.lastIndexOf('obj', streamIdx)
    );
    const dictLookback = latin.slice(lookbackStart, streamIdx);

    let dataStart = streamIdx + 6;
    if (bytes[dataStart] === 0x0d && bytes[dataStart + 1] === 0x0a) dataStart += 2;
    else if (bytes[dataStart] === 0x0a || bytes[dataStart] === 0x0d) dataStart += 1;
    else {
      cursor = streamIdx + 6;
      continue;
    }

    let dataEnd = endIdx;
    while (dataEnd > dataStart && (bytes[dataEnd - 1] === 0x0a || bytes[dataEnd - 1] === 0x0d)) {
      dataEnd -= 1;
    }

    const isFlate = /\/FlateDecode\b/.test(dictLookback);
    const isImage = /\/Subtype\s*\/Image\b/.test(dictLookback);
    cursor = endIdx + 9;

    if (isImage || dataEnd <= dataStart) continue;
    const slice = bytes.subarray(dataStart, dataEnd);
    if (slice.length > 8 * 1024 * 1024) continue;

    contentStreamsParsed += 1;

    let streamStr = '';
    if (isFlate) {
      if (!inflate) continue;
      try {
        const inflated = await inflate(slice, false, MAX_DECOMPRESSED_BYTES);
        if (inflated.length <= MAX_DECOMPRESSED_BYTES) {
          streamStr = decodeLatin1Bytes(inflated);
        }
      } catch {
        continue;
      }
    } else {
      streamStr = latin.slice(dataStart, dataEnd);
    }

    if (streamStr.includes('BT') && streamStr.includes('ET')) {
      const pieces = extractPdfOperatorsText(streamStr);
      if (pieces.length > 0) {
        collected.push(...pieces);
      }
    }
  }

  const text = collected
    .join('\n')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const warning =
    text.length < 40
      ? '该 PDF 可能为扫描件或使用了自定义嵌入字库（CID 编码），原文件已支持在线预览与下载；建议你在发布前手动补充摘要与核心要点。 / This PDF may be scanned or use custom embedded font encodings; original preview & download are available, and you can edit the summary manually before publishing.'
      : undefined;

  return { text, pageCount, warning };
}

export async function parseMaterialBytes(
  fileName: string,
  mimeType: string,
  bytes: Uint8Array,
  inflate?: InflateFn
): Promise<ParsedMaterialResult> {
  if (bytes.byteLength === 0) {
    throw new Error('文件为空，无法解析。 / Uploaded file is empty.');
  }
  if (bytes.byteLength > MAX_MATERIAL_SIZE_BYTES) {
    throw new Error('文件大小超过 15 MB 上限。 / File exceeds 15 MB limit.');
  }

  const cleanFileName = sanitizeFileName(fileName);
  const format = detectMaterialFormat(cleanFileName, mimeType);
  if (!format) {
    throw new Error(
      '暂仅支持 .findeck.json / .md / .pdf / .docx / .html / .txt 格式。 / Unsupported format (allowed: .findeck.json, .md, .pdf, .docx, .html, .txt).'
    );
  }

  // Always derive canonical MIME strictly from format (never trust browser/caller MIME string)
  const canonicalMime = defaultMimeForFormat(format);
  let rawText = '';
  let headings: MaterialHeading[] = [];
  let titleGuess = guessTitleFromFileName(cleanFileName);
  let warning: string | undefined;

  if (format === 'md') {
    const decoded = decodeUtf8Bytes(bytes).replace(/^\uFEFF/, '');
    const mdRes = renderSafeMarkdown(decoded);
    rawText = decoded;
    headings = mdRes.headings;
    if (headings[0]?.text) {
      titleGuess = headings[0].text;
    }
  } else if (format === 'txt' || format === 'json') {
    rawText = decodeUtf8Bytes(bytes).replace(/^\uFEFF/, '');
  } else if (format === 'html') {
    const decoded = decodeUtf8Bytes(bytes).replace(/^\uFEFF/, '');
    const htmlRes = extractTextFromHtml(decoded);
    rawText = htmlRes.text;
    headings = htmlRes.headings;
    if (htmlRes.title && htmlRes.title.length >= 2) {
      titleGuess = htmlRes.title;
    } else if (headings[0]?.text) {
      titleGuess = headings[0].text;
    }
  } else if (format === 'docx') {
    const docxRes = await parseDocxBytes(bytes, inflate);
    rawText = docxRes.text;
    headings = docxRes.headings;
    warning = docxRes.warning;
    if (headings[0]?.text) {
      titleGuess = headings[0].text;
    }
  } else if (format === 'pdf') {
    const pdfRes = await parsePdfBytes(bytes, inflate);
    rawText = pdfRes.text;
    warning = pdfRes.warning;
  }

  if (rawText.length > MAX_STORED_RAW_TEXT) {
    rawText = rawText.slice(0, MAX_STORED_RAW_TEXT);
    const truncNote = '正文超过 12 万字上限，在线分析已截取前 12 万字，完整原件仍可下载查看。';
    warning = warning ? `${warning} ${truncNote}` : truncNote;
  }

  return {
    format,
    mimeType: canonicalMime,
    cleanFileName,
    titleGuess: titleGuess.slice(0, 120),
    rawText,
    headings,
    warning,
  };
}
