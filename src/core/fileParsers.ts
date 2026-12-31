import {
  defaultMimeForFormat,
  MATERIAL_FORMAT_MIME,
  MAX_MATERIAL_SIZE_BYTES,
  type MaterialFormat,
  type MaterialHeading,
  type MaterialIndexingPolicy,
  type MaterialParseStatus,
  type PptxDeckMeta,
  type PptxSlideRecord,
  SANDBOX_HTML_CSP,
} from '../data/materialsTypes';
export { defaultMimeForFormat, MAX_MATERIAL_SIZE_BYTES, SANDBOX_HTML_CSP };
import { renderSafeMarkdown, slugifyHeading } from './markdown';
import {
  collectDescendants,
  decodeUtf8Strict,
  DRAWING_NS_STD,
  DRAWING_NS_STRICT,
  getChildElements,
  getXmlAttr,
  getXmlTextContent,
  inspectLegacyOfficeBinary,
  MAX_PPTX_SLIDES,
  MAX_SINGLE_EXTRACTED_ENTRY_BYTES,
  NOTES_SLIDE_REL_STD,
  NOTES_SLIDE_REL_STRICT,
  parseBoundedXml,
  parseOpcRelationships,
  parseSafeZipArchive,
  PPT_NS_STD,
  PPT_NS_STRICT,
  RELS_NS_DOC_STD,
  RELS_NS_DOC_STRICT,
  resolveOpcTargetPath,
  resolveVerifiedOoxmlMainPart,
  SLIDE_REL_STD,
  SLIDE_REL_STRICT,
  WORD_NS_STD,
  WORD_NS_STRICT,
  type XmlNode,
} from './ooxmlSecurity';

export const MAX_DECOMPRESSED_BYTES = 20 * 1024 * 1024; // 20 MB zip-bomb cap
const MAX_STORED_RAW_TEXT = 120_000;

export type InflateFn = (
  compressed: Uint8Array,
  rawDeflate: boolean,
  maxOutputBytes?: number
) => Promise<Uint8Array>;

export interface ParsedMaterialResult {
  format: MaterialFormat;
  parseStatus: MaterialParseStatus;
  indexingPolicy: MaterialIndexingPolicy;
  mimeType: string;
  cleanFileName: string;
  titleGuess: string;
  rawText: string;
  headings: MaterialHeading[];
  pptxMeta?: PptxDeckMeta;
  warning?: string;
}

const EXT_TO_FORMAT: Record<string, MaterialFormat> = {
  md: 'md',
  markdown: 'md',
  txt: 'txt',
  pdf: 'pdf',
  docx: 'docx',
  pptx: 'pptx',
  doc: 'doc',
  ppt: 'ppt',
  html: 'html',
  htm: 'html',
  json: 'json',
};

const DOCX_MIME = MATERIAL_FORMAT_MIME.docx;
const PPTX_MIME = MATERIAL_FORMAT_MIME.pptx;
const DOC_LEGACY_MIME = MATERIAL_FORMAT_MIME.doc;
const PPT_LEGACY_MIME = MATERIAL_FORMAT_MIME.ppt;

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
  if (mime === PPTX_MIME) return 'pptx';
  if (mime === DOC_LEGACY_MIME) return 'doc';
  if (mime === PPT_LEGACY_MIME) return 'ppt';
  if (mime === 'text/markdown' || mime === 'text/x-markdown') return 'md';
  if (mime === 'text/html') return 'html';
  if (mime === 'text/plain') return 'txt';
  if (mime === 'application/json') return 'json';
  return null;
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

const WORD_NAMESPACES = [WORD_NS_STD, WORD_NS_STRICT] as const;

function extractParagraphTextFromWordNode(pNode: XmlNode): string {
  const parts: string[] = [];
  const walk = (node: XmlNode): void => {
    for (const ch of node.children) {
      if (typeof ch === 'string') continue;
      if (WORD_NAMESPACES.includes(ch.nsUri as (typeof WORD_NAMESPACES)[number])) {
        if (ch.localName === 't') {
          parts.push(getXmlTextContent(ch));
          continue;
        }
        if (ch.localName === 'tab') {
          parts.push(' ');
          continue;
        }
        if (ch.localName === 'br' || ch.localName === 'cr') {
          parts.push('\n');
          continue;
        }
        if (
          ch.localName === 'pPr' ||
          ch.localName === 'rPr' ||
          ch.localName === 'del' ||
          ch.localName === 'delText' ||
          ch.localName === 'txbxContent'
        ) {
          continue;
        }
      }
      walk(ch);
    }
  };
  walk(pNode);
  return parts.join('').replace(/[ \t]+/g, ' ').trim();
}

function detectWordHeadingLevelFromNode(pNode: XmlNode): 1 | 2 | 3 | 4 | null {
  const pPr = getChildElements(pNode, 'pPr', WORD_NAMESPACES)[0];
  if (!pPr) return null;
  const pStyle = getChildElements(pPr, 'pStyle', WORD_NAMESPACES)[0];
  if (!pStyle) return null;
  const val = (
    getXmlAttr(pStyle, 'val', WORD_NS_STD) ??
    getXmlAttr(pStyle, 'val', WORD_NS_STRICT) ??
    getXmlAttr(pStyle, 'val', '') ??
    ''
  ).trim();
  if (!val) return null;
  const numMatch = /^(?:Heading|标题|Title)\s*([1-4])?/i.exec(val);
  if (!numMatch) return null;
  if (/^Title$/i.test(val)) return 1;
  const level = Number(numMatch[1] ?? '1');
  if (level >= 1 && level <= 4) return level as 1 | 2 | 3 | 4;
  return null;
}

function collectVisibleWordParagraphs(node: XmlNode, out: XmlNode[], depth = 0): void {
  if (depth > 16) return;
  for (const ch of node.children) {
    if (typeof ch === 'string') continue;
    if (WORD_NAMESPACES.includes(ch.nsUri as (typeof WORD_NAMESPACES)[number])) {
      if (
        ch.localName === 'del' ||
        ch.localName === 'delText' ||
        ch.localName === 'txbxContent' ||
        ch.localName === 'pPr' ||
        ch.localName === 'rPr'
      ) {
        continue;
      }
      if (ch.localName === 'p') {
        out.push(ch);
        continue;
      }
    }
    collectVisibleWordParagraphs(ch, out, depth + 1);
  }
}

function escapeMarkdownTableCell(raw: string): string {
  return raw.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
}

/**
 * Hardened DOCX main XML extractor via OPC discovery (_rels/.rels -> [Content_Types].xml -> legacy fallback).
 * Supports WPS variants (e.g., word/document2.xml) while enforcing ZIP/OPC/XML security caps.
 */
export async function extractDocxMainXml(
  bytes: Uint8Array,
  inflate?: InflateFn
): Promise<{ xml: string | null; warning?: string }> {
  const zip = parseSafeZipArchive(bytes);
  const mainPart = await resolveVerifiedOoxmlMainPart(zip, 'docx', inflate);
  return { xml: mainPart.xmlText };
}

const PPT_NAMESPACES = [PPT_NS_STD, PPT_NS_STRICT] as const;
const DRAWING_NAMESPACES = [DRAWING_NS_STD, DRAWING_NS_STRICT] as const;
const RELS_DOC_NAMESPACES = [RELS_NS_DOC_STD, RELS_NS_DOC_STRICT] as const;

function buildPartRelsPath(partPath: string): string {
  const norm = partPath.replace(/\\/g, '/').replace(/^\/+/, '');
  const slash = norm.lastIndexOf('/');
  if (slash < 0) return `_rels/${norm}.rels`;
  const dir = norm.slice(0, slash);
  const file = norm.slice(slash + 1);
  return `${dir}/_rels/${file}.rels`;
}

function formatAspectLabel(ratio: number): string {
  if (Math.abs(ratio - 16 / 9) < 0.05) return '16:9';
  if (Math.abs(ratio - 4 / 3) < 0.05) return '4:3';
  if (Math.abs(ratio - 16 / 10) < 0.05) return '16:10';
  return `${ratio.toFixed(2)}:1`;
}

function extractDrawingParagraphText(pNode: XmlNode): string {
  const parts: string[] = [];
  for (const ch of pNode.children) {
    if (typeof ch === 'string') continue;
    if (DRAWING_NAMESPACES.includes(ch.nsUri as (typeof DRAWING_NAMESPACES)[number])) {
      if (ch.localName === 'r' || ch.localName === 'fld') {
        for (const sub of ch.children) {
          if (typeof sub === 'string') continue;
          if (sub.localName === 't' && DRAWING_NAMESPACES.includes(sub.nsUri as (typeof DRAWING_NAMESPACES)[number])) {
            parts.push(getXmlTextContent(sub));
          } else if (sub.localName === 'br') {
            parts.push('\n');
          }
        }
      } else if (ch.localName === 'br') {
        parts.push('\n');
      }
    }
  }
  return parts.join('').replace(/[ \t]+/g, ' ').trim();
}

function getDrawingParagraphLevel(pNode: XmlNode): number {
  const pPr = getChildElements(pNode, 'pPr', DRAWING_NAMESPACES)[0];
  if (!pPr) return 0;
  const lvlRaw = getXmlAttr(pPr, 'lvl');
  const lvl = Number.parseInt(lvlRaw ?? '0', 10);
  if (!Number.isFinite(lvl) || lvl < 0) return 0;
  return Math.min(4, lvl);
}

function getPlaceholderType(spNode: XmlNode): string {
  const nvSpPr = getChildElements(spNode, 'nvSpPr', PPT_NAMESPACES)[0];
  if (!nvSpPr) return '';
  const nvPr = getChildElements(nvSpPr, 'nvPr', PPT_NAMESPACES)[0];
  if (!nvPr) return '';
  const ph = getChildElements(nvPr, 'ph', PPT_NAMESPACES)[0];
  if (!ph) return '';
  return (getXmlAttr(ph, 'type') ?? '').trim().toLowerCase();
}

function extractDrawingTable(tblNode: XmlNode): string[][] {
  const rows: string[][] = [];
  for (const tr of getChildElements(tblNode, 'tr', DRAWING_NAMESPACES)) {
    const cells: string[] = [];
    for (const tc of getChildElements(tr, 'tc', DRAWING_NAMESPACES)) {
      const cellParas: string[] = [];
      const txBody = getChildElements(tc, 'txBody', DRAWING_NAMESPACES)[0];
      if (txBody) {
        for (const p of getChildElements(txBody, 'p', DRAWING_NAMESPACES)) {
          const text = extractDrawingParagraphText(p);
          if (text) cellParas.push(text);
        }
      }
      cells.push(cellParas.join(' / '));
    }
    if (cells.some((c) => c.length > 0)) {
      rows.push(cells);
    }
  }
  return rows;
}

function extractSlideShapesRecursive(
  containerNode: XmlNode,
  out: {
    titles: string[];
    bullets: Array<{ level: number; text: string }>;
    tables: string[][][];
  },
  depth = 0
): void {
  if (depth > 16) return;
  for (const ch of containerNode.children) {
    if (typeof ch === 'string') continue;
    if (!PPT_NAMESPACES.includes(ch.nsUri as (typeof PPT_NAMESPACES)[number])) continue;

    if (ch.localName === 'grpSp') {
      extractSlideShapesRecursive(ch, out, depth + 1);
      continue;
    }

    if (ch.localName === 'sp') {
      const phType = getPlaceholderType(ch);
      if (phType === 'sldnum' || phType === 'ftr' || phType === 'dt') {
        continue;
      }
      const txBody = getChildElements(ch, 'txBody', PPT_NAMESPACES)[0];
      if (!txBody) continue;
      const isTitlePh = phType === 'title' || phType === 'ctrtitle';
      for (const p of getChildElements(txBody, 'p', DRAWING_NAMESPACES)) {
        const text = extractDrawingParagraphText(p);
        if (!text) continue;
        if (isTitlePh) {
          out.titles.push(text);
        } else {
          out.bullets.push({ level: getDrawingParagraphLevel(p), text });
        }
      }
      continue;
    }

    if (ch.localName === 'graphicFrame') {
      const tbls = collectDescendants(ch, 'tbl', DRAWING_NAMESPACES);
      for (const tbl of tbls) {
        const parsedTbl = extractDrawingTable(tbl);
        if (parsedTbl.length > 0) {
          out.tables.push(parsedTbl);
        }
      }
    }
  }
}

function extractNotesSlideText(notesRoot: XmlNode): string {
  const lines: string[] = [];
  const shapes = collectDescendants(notesRoot, 'sp', PPT_NAMESPACES);
  for (const sp of shapes) {
    const phType = getPlaceholderType(sp);
    if (phType === 'sldnum' || phType === 'sldimg' || phType === 'hdr' || phType === 'ftr' || phType === 'dt') {
      continue;
    }
    const txBody = getChildElements(sp, 'txBody', PPT_NAMESPACES)[0];
    if (!txBody) continue;
    for (const p of getChildElements(txBody, 'p', DRAWING_NAMESPACES)) {
      const text = extractDrawingParagraphText(p);
      if (text) lines.push(text);
    }
  }
  return lines.join('\n').trim();
}

function getRelIdAttr(node: XmlNode): string | undefined {
  for (const ns of RELS_DOC_NAMESPACES) {
    const v = getXmlAttr(node, 'id', ns);
    if (v) return v;
  }
  return undefined;
}

function isSlideRelType(relType: string): boolean {
  const lower = relType.trim().toLowerCase();
  return lower === SLIDE_REL_STD.toLowerCase() || lower === SLIDE_REL_STRICT.toLowerCase();
}

function isNotesSlideRelType(relType: string): boolean {
  const lower = relType.trim().toLowerCase();
  return (
    lower === NOTES_SLIDE_REL_STD.toLowerCase() || lower === NOTES_SLIDE_REL_STRICT.toLowerCase()
  );
}

export interface ParsedPptxResult {
  slides: PptxSlideRecord[];
  meta: PptxDeckMeta;
  text: string;
  headings: MaterialHeading[];
  warning?: string;
}

/**
 * Pure-TS zero-dependency PPTX parser (OPC order, namespace-URI XML scanner, real aspect ratio, notesSlides).
 */
export async function parsePptxBytes(
  bytes: Uint8Array,
  inflate?: InflateFn
): Promise<ParsedPptxResult> {
  const zip = parseSafeZipArchive(bytes);
  const mainPart = await resolveVerifiedOoxmlMainPart(zip, 'pptx', inflate);
  const presRoot = mainPart.root;

  // Read real slide aspect ratio from <sldSz cx="..." cy="..."/>
  let aspectRatio = 16 / 9;
  const sldSz = getChildElements(presRoot, 'sldSz', PPT_NAMESPACES)[0];
  if (sldSz) {
    const cx = Number(getXmlAttr(sldSz, 'cx') ?? '');
    const cy = Number(getXmlAttr(sldSz, 'cy') ?? '');
    if (Number.isFinite(cx) && Number.isFinite(cy) && cx > 0 && cy > 0) {
      const computed = cx / cy;
      if (computed >= 0.5 && computed <= 3.5) {
        aspectRatio = computed;
      }
    }
  }
  const aspectLabel = formatAspectLabel(aspectRatio);

  // Resolve presentation relationships (exact standard/strict slide relationship URI only)
  const presRelsPath = buildPartRelsPath(mainPart.partPath);
  const presRels = await parseOpcRelationships(zip, presRelsPath, inflate);
  const relMap = new Map<string, string>();
  for (const r of presRels) {
    if (isSlideRelType(r.type)) {
      const resolved = resolveOpcTargetPath(mainPart.partPath, r.target, r.targetMode);
      if (!resolved.startsWith('ppt/slides/') || !resolved.endsWith('.xml')) {
        throw new Error(`幻灯片关系指向非法包内路径：${resolved}。 / Slide relationship outside ppt/slides/ rejected.`);
      }
      relMap.set(r.id, resolved);
    }
  }

  // Gather ordered slide paths strictly from <sldIdLst> (reject missing/duplicate refs instead of silent drop)
  const orderedSlidePaths: string[] = [];
  const seenSlidePaths = new Set<string>();
  const sldIdLst = getChildElements(presRoot, 'sldIdLst', PPT_NAMESPACES)[0];
  if (sldIdLst) {
    for (const sldId of getChildElements(sldIdLst, 'sldId', PPT_NAMESPACES)) {
      const rid = getRelIdAttr(sldId);
      if (!rid) {
        throw new Error('PPTX <sldId> 缺少标准关系 ID。 / PPTX slide entry missing relationship id.');
      }
      const targetPath = relMap.get(rid);
      if (!targetPath || !zip.entries.has(targetPath)) {
        throw new Error(`PPTX 幻灯片关系目标缺失（${rid}）。 / Missing PPTX slide target (${rid}).`);
      }
      if (seenSlidePaths.has(targetPath)) {
        throw new Error(`PPTX 存在重复引用的幻灯片：${targetPath}。 / Duplicate PPTX slide reference rejected.`);
      }
      seenSlidePaths.add(targetPath);
      orderedSlidePaths.push(targetPath);
    }
  }

  let truncatedSlides = false;
  const cappedSlidePaths =
    orderedSlidePaths.length > MAX_PPTX_SLIDES
      ? ((truncatedSlides = true), orderedSlidePaths.slice(0, MAX_PPTX_SLIDES))
      : orderedSlidePaths;

  const slides: PptxSlideRecord[] = [];
  const headings: MaterialHeading[] = [];
  const mdLines: string[] = [];
  let hiddenCount = 0;

  for (let idx = 0; idx < cappedSlidePaths.length; idx += 1) {
    const slidePath = cappedSlidePaths[idx];
    const slideNum = idx + 1;
    const anchor = `slide-${slideNum}`;
    const slideBytes = await zip.extractEntry(slidePath, MAX_SINGLE_EXTRACTED_ENTRY_BYTES, inflate);
    if (!slideBytes) {
      throw new Error(`无法提取第 ${slideNum} 页幻灯片：${slidePath}。 / Failed to extract slide ${slideNum}.`);
    }

    const slideRoot = parseBoundedXml(decodeUtf8Strict(slideBytes, true));
    if (
      slideRoot.localName !== 'sld' ||
      !PPT_NAMESPACES.includes(slideRoot.nsUri as (typeof PPT_NAMESPACES)[number])
    ) {
      throw new Error(`第 ${slideNum} 页幻灯片 XML 根节点非法（${slidePath}）。 / Invalid PPTX slide XML root.`);
    }

    const showAttr = (getXmlAttr(slideRoot, 'show') ?? '').trim().toLowerCase();
    const hidden = showAttr === '0' || showAttr === 'false';
    if (hidden) hiddenCount += 1;

    const extracted = {
      titles: [] as string[],
      bullets: [] as Array<{ level: number; text: string }>,
      tables: [] as string[][][],
    };

    const cSld = getChildElements(slideRoot, 'cSld', PPT_NAMESPACES)[0];
    const spTree = cSld ? getChildElements(cSld, 'spTree', PPT_NAMESPACES)[0] : undefined;
    if (spTree) {
      extractSlideShapesRecursive(spTree, extracted);
    }

    let title = extracted.titles.join(' · ').trim();
    if (!title && extracted.bullets.length > 0 && extracted.bullets[0].level === 0) {
      const firstLine = extracted.bullets[0].text;
      if (firstLine.length <= 80) {
        title = firstLine;
        extracted.bullets.shift();
      }
    }
    const displayTitle = title || `第 ${slideNum} 页`;

    // Resolve optional speaker notes via per-slide .rels (exact standard/strict notesSlide URI, reject duplicates/missing/bad root)
    let notes = '';
    const slideRelsPath = buildPartRelsPath(slidePath);
    if (zip.entries.has(slideRelsPath)) {
      const sRels = await parseOpcRelationships(zip, slideRelsPath, inflate);
      const notesRels = sRels.filter((r) => isNotesSlideRelType(r.type));
      if (notesRels.length > 1) {
        throw new Error(`第 ${slideNum} 页幻灯片包含多个冲突的讲者备注关系。 / Ambiguous multiple notesSlide relationships rejected.`);
      }
      if (notesRels.length === 1) {
        const notesRel = notesRels[0];
        const notesPath = resolveOpcTargetPath(slidePath, notesRel.target, notesRel.targetMode);
        if (!notesPath.startsWith('ppt/notesslides/') || !notesPath.endsWith('.xml')) {
          throw new Error(`讲者备注关系指向非法包内路径：${notesPath}。 / Notes relationship outside ppt/notesSlides/.`);
        }
        const notesBytes = await zip.extractEntry(notesPath, MAX_SINGLE_EXTRACTED_ENTRY_BYTES, inflate);
        if (!notesBytes) {
          throw new Error(`第 ${slideNum} 页讲者备注目标缺失：${notesPath}。 / Missing PPTX notesSlide target.`);
        }
        const notesRoot = parseBoundedXml(decodeUtf8Strict(notesBytes, true));
        if (
          notesRoot.localName !== 'notes' ||
          !PPT_NAMESPACES.includes(notesRoot.nsUri as (typeof PPT_NAMESPACES)[number])
        ) {
          throw new Error(`第 ${slideNum} 页讲者备注 XML 根节点非法（${notesPath}）。 / Invalid PPTX notesSlide XML root.`);
        }
        notes = extractNotesSlideText(notesRoot);
      }
    }

    const hasText =
      title.length > 0 ||
      extracted.bullets.length > 0 ||
      extracted.tables.length > 0 ||
      notes.length > 0;

    slides.push({
      index: slideNum,
      anchor,
      title: displayTitle,
      bullets: extracted.bullets,
      tables: extracted.tables,
      notes,
      hidden,
      hasText,
    });

    headings.push({
      level: 2,
      text: `P${slideNum} · ${displayTitle}${hidden ? ' [已隐藏]' : ''}`,
      anchor,
    });

    mdLines.push(`## 第 ${slideNum} 页 · ${displayTitle}${hidden ? '（已隐藏）' : ''}`);
    for (const b of extracted.bullets) {
      const indent = '  '.repeat(Math.min(3, b.level));
      mdLines.push(`${indent}- ${b.text}`);
    }
    for (const tbl of extracted.tables) {
      if (tbl.length === 0) continue;
      const maxCols = Math.max(1, ...tbl.map((r) => r.length));
      const padRow = (row: string[]): string[] =>
        Array.from({ length: maxCols }, (_, cIdx) => escapeMarkdownTableCell(row[cIdx] ?? ''));
      const [headRow, ...restRows] = tbl;
      mdLines.push(`| ${padRow(headRow).join(' | ')} |`);
      mdLines.push(`| ${Array.from({ length: maxCols }, () => '---').join(' | ')} |`);
      for (const r of restRows) {
        mdLines.push(`| ${padRow(r).join(' | ')} |`);
      }
    }
    if (notes) {
      mdLines.push(`> 讲者备注：${notes.replace(/\n+/g, ' ')}`);
    }
    if (!hasText) {
      mdLines.push('（本页无提取文本，可能为纯图片/图表，请下载原 .pptx 查看）');
    }
  }

  const warnings: string[] = [];
  if (truncatedSlides) {
    warnings.push(
      `演示文稿页数超过安全上限（${MAX_PPTX_SLIDES} 页），已提取前 ${MAX_PPTX_SLIDES} 页，完整原件仍可下载查看。 / Presentation exceeds the ${MAX_PPTX_SLIDES}-slide cap; extracted the first ${MAX_PPTX_SLIDES} slides while keeping the full original downloadable.`
    );
  }
  if (zip.hasMediaEntries) {
    warnings.push(
      '检测到演示文稿含内嵌图片/媒体；纯前端视图已提取文字、表格与讲者备注（文内检索不含图片 OCR），如需查看原图或动画请下载原 .pptx。 / Embedded images/media detected; browser view extracted text, tables, and speaker notes (no image OCR). Download the original .pptx for full visuals.'
    );
  }
  if (slides.length === 0) {
    warnings.push(
      'PPTX 未检测到可读幻灯片文本，原文件仍可下载查看。 / No readable slide text detected in this PPTX; the original file can still be downloaded.'
    );
  }

  return {
    slides,
    meta: {
      slideCount: slides.length,
      aspectRatio,
      aspectLabel,
      hasMedia: zip.hasMediaEntries,
      hiddenCount,
    },
    text: mdLines.join('\n\n'),
    headings,
    warning: warnings.length > 0 ? warnings.join('\n') : undefined,
  };
}

/**
 * Pure DOCX archive + OOXML parser producing structured Markdown text and headings.
 * Traverses the namespace-URI-resolved XmlNode tree (never hardcoded `w:` regexes).
 */
export async function parseDocxBytes(
  bytes: Uint8Array,
  inflate?: InflateFn
): Promise<{ text: string; headings: MaterialHeading[]; warning?: string }> {
  const zip = parseSafeZipArchive(bytes);
  const mainPart = await resolveVerifiedOoxmlMainPart(zip, 'docx', inflate);
  const bodyNode = getChildElements(mainPart.root, 'body', WORD_NAMESPACES)[0] ?? mainPart.root;

  const headings: MaterialHeading[] = [];
  const textLines: string[] = [];

  const walkWordBlocks = (parentNode: XmlNode, depth: number): void => {
    if (depth > 8) return;
    for (const child of parentNode.children) {
      if (typeof child === 'string') continue;
      if (!WORD_NAMESPACES.includes(child.nsUri as (typeof WORD_NAMESPACES)[number])) continue;

      if (child.localName === 'sdt') {
        const sdtContent = getChildElements(child, 'sdtContent', WORD_NAMESPACES)[0];
        if (sdtContent) {
          walkWordBlocks(sdtContent, depth + 1);
        }
        continue;
      }

      if (child.localName === 'tbl') {
        const rows: string[][] = [];
        for (const tr of getChildElements(child, 'tr', WORD_NAMESPACES)) {
          const cells: string[] = [];
          for (const tc of getChildElements(tr, 'tc', WORD_NAMESPACES)) {
            const cellParas: string[] = [];
            const visiblePs: XmlNode[] = [];
            collectVisibleWordParagraphs(tc, visiblePs);
            for (const p of visiblePs) {
              const pt = extractParagraphTextFromWordNode(p);
              if (pt) cellParas.push(pt);
            }
            cells.push(escapeMarkdownTableCell(cellParas.join(' / ')));
          }
          if (cells.some((c) => c.length > 0)) {
            rows.push(cells);
          }
        }
        if (rows.length > 0) {
          const maxCols = Math.max(1, ...rows.map((r) => r.length));
          const padRow = (row: string[]): string[] =>
            Array.from({ length: maxCols }, (_, idx) => row[idx] ?? '');
          const [headRow, ...restRows] = rows;
          textLines.push(`| ${padRow(headRow).join(' | ')} |`);
          textLines.push(`| ${Array.from({ length: maxCols }, () => '---').join(' | ')} |`);
          for (const r of restRows) {
            textLines.push(`| ${padRow(r).join(' | ')} |`);
          }
        }
        continue;
      }

      if (child.localName === 'p') {
        const paraText = extractParagraphTextFromWordNode(child);
        if (!paraText) continue;
        const headingLevel = detectWordHeadingLevelFromNode(child);
        if (headingLevel) {
          const anchor = slugifyHeading(paraText, headings.length);
          headings.push({ level: headingLevel, text: paraText, anchor });
          textLines.push(`${'#'.repeat(headingLevel)} ${paraText}`);
        } else {
          textLines.push(paraText);
        }
      }
    }
  };

  walkWordBlocks(bodyNode, 0);

  return {
    text: textLines.join('\n\n'),
    headings,
    warning:
      textLines.length === 0
        ? 'DOCX 未检测到可读正文段落（可能是纯图片排版），原文件仍可下载，建议手动补充摘要。 / No readable paragraphs detected in this DOCX (it may be image-only). The original file can still be downloaded; consider adding a manual summary.'
        : undefined,
  };
}

function hexDigitVal(code: number): number {
  if (code >= 48 && code <= 57) return code - 48; // 0-9
  if (code >= 65 && code <= 70) return code - 55; // A-F
  if (code >= 97 && code <= 102) return code - 87; // a-f
  return -1;
}

function isPdfDelimiterOrSpace(code: number): boolean {
  return (
    code <= 32 ||
    code === 40 || // (
    code === 41 || // )
    code === 60 || // <
    code === 62 || // >
    code === 91 || // [
    code === 93 || // ]
    code === 123 || // {
    code === 125 || // }
    code === 47 || // /
    code === 37 // %
  );
}

/**
 * Incremental zero-copy PDF literal string reader starting at `(` (index `openPos`).
 * Decodes at most `maxChars` characters directly; once budget is reached, stops allocating
 * and advances `i` linearly to the matching closing `)` so the caller can verify the operator.
 */
function scanPdfLiteralAt(
  src: string,
  openPos: number,
  endLimit: number,
  maxChars: number
): { text: string; nextPos: number; clipped: boolean } {
  let i = openPos + 1;
  let depth = 1;
  let out = '';
  let clipped = maxChars <= 0;

  while (i < endLimit && depth > 0) {
    const ch = src[i];
    if (ch === '\\') {
      i += 1;
      if (i >= endLimit) break;
      const esc = src[i];
      if (!clipped) {
        let decoded = '';
        if (esc === 'n') decoded = '\n';
        else if (esc === 'r') decoded = '\r';
        else if (esc === 't') decoded = '\t';
        else if (esc === 'b') decoded = '\b';
        else if (esc === 'f') decoded = '\f';
        else if (esc === '(' || esc === ')' || esc === '\\') decoded = esc;
        else if (esc === '\r' || esc === '\n') {
          if (esc === '\r' && src[i + 1] === '\n') i += 1;
        } else if (esc >= '0' && esc <= '7') {
          let oct = esc;
          for (
            let k = 0;
            k < 2 && i + 1 < endLimit && src[i + 1] >= '0' && src[i + 1] <= '7';
            k += 1
          ) {
            i += 1;
            oct += src[i];
          }
          decoded = String.fromCharCode(Number.parseInt(oct, 8));
        } else {
          decoded = esc;
        }
        if (decoded) {
          if (out.length < maxChars) out += decoded;
          else clipped = true;
        }
      } else if (esc === '\r' && src[i + 1] === '\n') {
        i += 1;
      }
      i += 1;
      continue;
    }
    if (ch === '(') {
      depth += 1;
      if (!clipped) {
        if (out.length < maxChars) out += ch;
        else clipped = true;
      }
      i += 1;
      continue;
    }
    if (ch === ')') {
      depth -= 1;
      if (depth > 0 && !clipped) {
        if (out.length < maxChars) out += ch;
        else clipped = true;
      }
      i += 1;
      continue;
    }
    if (!clipped) {
      if (out.length < maxChars) out += ch;
      else clipped = true;
    }
    i += 1;
  }

  return { text: out, nextPos: i, clipped };
}

/**
 * Incremental zero-allocation PDF hex string reader starting at `<` (index `openPos`).
 * Stops collecting bytes immediately once `maxChars` is covered, then advances `i` linearly
 * to `>` with zero allocations so the caller can verify whether the token feeds a text operator.
 */
function scanPdfHexAt(
  src: string,
  openPos: number,
  endLimit: number,
  maxChars: number
): { text: string; nextPos: number; clipped: boolean } {
  const utf16MaxBytes = Math.max(4, (maxChars + 2) * 2);
  const latinMaxBytes = Math.max(4, maxChars + 1);
  const bytes: number[] = [];
  let i = openPos + 1;
  let highNibble = -1;
  let clipped = maxChars <= 0;

  while (i < endLimit) {
    const code = src.charCodeAt(i);
    if (code === 62) {
      i += 1;
      break;
    }
    if (clipped) {
      i += 1;
      continue;
    }
    if (code <= 32) {
      i += 1;
      continue;
    }
    const val = hexDigitVal(code);
    if (val < 0) {
      // Malformed non-hex char inside <...>: advance to closing `>` or abort token
      while (i < endLimit && src.charCodeAt(i) !== 62) i += 1;
      if (i < endLimit && src.charCodeAt(i) === 62) i += 1;
      return { text: '', nextPos: i, clipped: false };
    }
    if (highNibble < 0) {
      highNibble = val;
    } else {
      const cap =
        bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff
          ? utf16MaxBytes
          : bytes.length >= 2
            ? latinMaxBytes
            : utf16MaxBytes;
      if (bytes.length < cap) {
        bytes.push((highNibble << 4) | val);
      } else {
        clipped = true;
      }
      highNibble = -1;
    }
    i += 1;
  }

  const finalCap =
    bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff ? utf16MaxBytes : latinMaxBytes;
  if (!clipped && highNibble >= 0 && bytes.length < finalCap) {
    bytes.push(highNibble << 4);
  }

  if (bytes.length === 0) {
    return { text: '', nextPos: i, clipped };
  }

  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    let out = '';
    for (let k = 2; k + 1 < bytes.length; k += 2) {
      if (out.length >= maxChars) {
        clipped = true;
        break;
      }
      out += String.fromCharCode((bytes[k] << 8) | bytes[k + 1]);
    }
    return { text: out, nextPos: i, clipped };
  }

  let printable = 0;
  for (let k = 0; k < bytes.length; k += 1) {
    const b = bytes[k];
    if ((b >= 32 && b <= 126) || b === 9 || b === 10) printable += 1;
  }
  if (printable / bytes.length >= 0.75) {
    const take = Math.min(bytes.length, maxChars);
    if (bytes.length > maxChars) clipped = true;
    let out = '';
    for (let k = 0; k < take; k += 1) {
      out += String.fromCharCode(bytes[k]);
    }
    return { text: out, nextPos: i, clipped };
  }
  return { text: '', nextPos: i, clipped };
}

function skipPdfComment(src: string, startPos: number, endLimit: number): number {
  let i = startPos + 1;
  while (i < endLimit) {
    const c = src.charCodeAt(i);
    if (c === 10 || c === 13) break;
    i += 1;
  }
  return i;
}

function skipPdfDictionary(src: string, startPos: number, endLimit: number): number {
  let i = startPos + 2;
  let depth = 1;
  while (i < endLimit && depth > 0) {
    const c = src.charCodeAt(i);
    if (c === 37) {
      i = skipPdfComment(src, i, endLimit);
      continue;
    }
    if (c === 40) {
      i = scanPdfLiteralAt(src, i, endLimit, 0).nextPos;
      continue;
    }
    if (c === 60) {
      if (src.charCodeAt(i + 1) === 60) {
        depth += 1;
        i += 2;
      } else {
        i = scanPdfHexAt(src, i, endLimit, 0).nextPos;
      }
      continue;
    }
    if (c === 62 && src.charCodeAt(i + 1) === 62) {
      depth -= 1;
      i += 2;
      continue;
    }
    i += 1;
  }
  return i;
}

/**
 * Single-pass bounded PDF 1.7 content-stream lexical scanner (zero regex, zero full-block copies).
 * - Properly skips `% ... EOL` comments, `<< ... >>` dictionaries, and strings containing `BT`/`ET`
 * - Fails closed on `BI` (inline image binary regions) by flushing any prior text and stopping
 *   current stream scan so raw/filtered inline image bytes can never spoof PDF operators
 * - Tracks `BT`..`ET` text objects and the immediately preceding operand (`string` or `array`)
 * - Strictly enforces `maxChars` during every literal/hex/TJ token scan, and ONLY commits text
 *   or triggers truncation when the immediately following operator is `Tj`, `'`, `"`, or `TJ`
 */
function extractPdfOperatorsText(
  streamText: string,
  maxChars: number
): { chunks: string[]; truncated: boolean; hitInlineImage: boolean } {
  const chunks: string[] = [];
  let remaining = Math.max(0, maxChars);
  let truncated = false;
  let hitInlineImage = false;
  const len = streamText.length;

  let inTextObject = false;
  let lineParts: string[] = [];
  let blockChars = 0;
  let lastOperand: { kind: 'string' | 'array'; text: string; clipped: boolean } | null = null;

  const flushBlock = (): void => {
    if (lineParts.length === 0) return;
    const joined = lineParts.join(' ').replace(/\s+/g, ' ').trim();
    lineParts = [];
    blockChars = 0;
    if (joined.length >= 2) {
      const clipped =
        joined.length > remaining ? ((truncated = true), joined.slice(0, remaining)) : joined;
      chunks.push(clipped);
      remaining = Math.max(0, remaining - clipped.length - 1);
      if (remaining <= 0) truncated = true;
    }
  };

  let cursor = 0;
  while (cursor < len) {
    const code = streamText.charCodeAt(cursor);

    if (code <= 32) {
      cursor += 1;
      continue;
    }

    // PDF Comment: `%` to CR/LF (never parsed as operands or operators)
    if (code === 37) {
      cursor = skipPdfComment(streamText, cursor, len);
      continue;
    }

    // PDF Dictionary: `<< ... >>`
    if (code === 60 && streamText.charCodeAt(cursor + 1) === 60) {
      cursor = skipPdfDictionary(streamText, cursor, len);
      lastOperand = null;
      continue;
    }

    // Literal String: `(...)`
    if (code === 40) {
      const budget = inTextObject ? Math.max(0, remaining - blockChars) : 0;
      const lit = scanPdfLiteralAt(streamText, cursor, len, budget);
      cursor = lit.nextPos;
      lastOperand = inTextObject
        ? { kind: 'string', text: lit.text, clipped: lit.clipped }
        : null;
      continue;
    }

    // Hex String: `<...>`
    if (code === 60) {
      const budget = inTextObject ? Math.max(0, remaining - blockChars) : 0;
      const hex = scanPdfHexAt(streamText, cursor, len, budget);
      cursor = hex.nextPos;
      lastOperand = inTextObject
        ? { kind: 'string', text: hex.text, clipped: hex.clipped }
        : null;
      continue;
    }

    // Array: `[ ... ]` (respects comments, nested arrays, dicts, and strings)
    if (code === 91) {
      cursor += 1;
      let piece = '';
      let arrayClipped = false;
      let arrDepth = 1;
      while (cursor < len && arrDepth > 0) {
        const ac = streamText.charCodeAt(cursor);
        if (ac <= 32) {
          cursor += 1;
        } else if (ac === 37) {
          cursor = skipPdfComment(streamText, cursor, len);
        } else if (ac === 93) {
          arrDepth -= 1;
          cursor += 1;
        } else if (ac === 91) {
          arrDepth += 1;
          cursor += 1;
        } else if (ac === 60 && streamText.charCodeAt(cursor + 1) === 60) {
          cursor = skipPdfDictionary(streamText, cursor, len);
        } else if (ac === 40) {
          const pieceBudget =
            !inTextObject || arrDepth > 1 || arrayClipped
              ? 0
              : Math.max(0, remaining - blockChars - piece.length);
          const lit = scanPdfLiteralAt(streamText, cursor, len, pieceBudget);
          cursor = lit.nextPos;
          if (inTextObject && arrDepth === 1 && !arrayClipped) {
            if (lit.text) piece += lit.text;
            if (lit.clipped || remaining - blockChars - piece.length <= 0) {
              arrayClipped = true;
            }
          }
        } else if (ac === 60) {
          const pieceBudget =
            !inTextObject || arrDepth > 1 || arrayClipped
              ? 0
              : Math.max(0, remaining - blockChars - piece.length);
          const hex = scanPdfHexAt(streamText, cursor, len, pieceBudget);
          cursor = hex.nextPos;
          if (inTextObject && arrDepth === 1 && !arrayClipped) {
            if (hex.text) piece += hex.text;
            if (hex.clipped || remaining - blockChars - piece.length <= 0) {
              arrayClipped = true;
            }
          }
        } else {
          cursor += 1;
        }
      }
      lastOperand = inTextObject
        ? { kind: 'array', text: piece, clipped: arrayClipped }
        : null;
      continue;
    }

    // Name token: `/Name`
    if (code === 47) {
      cursor += 1;
      while (cursor < len && !isPdfDelimiterOrSpace(streamText.charCodeAt(cursor))) {
        cursor += 1;
      }
      lastOperand = null;
      continue;
    }

    // Single-character text-showing operators `'` and `"`
    if (code === 39 || code === 34) {
      cursor += 1;
      if (inTextObject && lastOperand?.kind === 'string') {
        if (lastOperand.text) {
          lineParts.push(lastOperand.text);
          blockChars += lastOperand.text.length + 1;
        }
        const hitClip = lastOperand.clipped || remaining - blockChars <= 0;
        lastOperand = null;
        if (hitClip) {
          truncated = true;
          flushBlock();
          break;
        }
      } else {
        lastOperand = null;
      }
      continue;
    }

    // Stray delimiters (`)`, `>`, `]`, `{`, `}`)
    if (isPdfDelimiterOrSpace(code)) {
      cursor += 1;
      lastOperand = null;
      continue;
    }

    // Regular keyword / operator / number token
    const tokStart = cursor;
    while (cursor < len && !isPdfDelimiterOrSpace(streamText.charCodeAt(cursor))) {
      cursor += 1;
    }
    const tok = streamText.slice(tokStart, cursor);

    if (tok === 'BI') {
      // Fail closed on inline image binary data (`BI ... ID ... EI`): flush prior text and stop scanning this stream
      hitInlineImage = true;
      if (inTextObject) {
        flushBlock();
        inTextObject = false;
      }
      lastOperand = null;
      break;
    } else if (tok === 'BT') {
      if (inTextObject) flushBlock();
      inTextObject = true;
      lastOperand = null;
      if (remaining <= 0) {
        truncated = true;
        break;
      }
    } else if (tok === 'ET') {
      if (inTextObject) {
        flushBlock();
        inTextObject = false;
      }
      lastOperand = null;
      if (truncated || remaining <= 0) {
        truncated = true;
        break;
      }
    } else if (inTextObject && tok === 'Tj' && lastOperand?.kind === 'string') {
      if (lastOperand.text) {
        lineParts.push(lastOperand.text);
        blockChars += lastOperand.text.length + 1;
      }
      const hitClip = lastOperand.clipped || remaining - blockChars <= 0;
      lastOperand = null;
      if (hitClip) {
        truncated = true;
        flushBlock();
        break;
      }
    } else if (inTextObject && tok === 'TJ' && lastOperand?.kind === 'array') {
      if (lastOperand.text) {
        lineParts.push(lastOperand.text);
        blockChars += lastOperand.text.length + 1;
      }
      const hitClip = lastOperand.clipped || remaining - blockChars <= 0;
      lastOperand = null;
      if (hitClip) {
        truncated = true;
        flushBlock();
        break;
      }
    } else {
      lastOperand = null;
    }
  }

  if (inTextObject && lineParts.length > 0) {
    flushBlock();
  }

  return { chunks, truncated, hitInlineImage };
}

interface ParsedPdfStreamDict {
  directLength: number | null;
  isFlate: boolean;
  isImage: boolean;
  nextPos: number;
}

/**
 * Forward lexical parser for a PDF top-level `<< ... >>` dictionary starting at `dictStart` (`<<`).
 * Properly skips `%` comments, strings, arrays, and nested `<< ... >>` dictionaries so nested,
 * commented, or string-embedded `/Length`, `/Filter`, or `/Subtype` tokens can never spoof top-level fields.
 */
function parseTopLevelPdfStreamDict(src: string, dictStart: number): ParsedPdfStreamDict | null {
  const len = src.length;
  if (dictStart + 1 >= len || src.charCodeAt(dictStart) !== 60 || src.charCodeAt(dictStart + 1) !== 60) {
    return null;
  }
  let i = dictStart + 2;

  let directLength: number | null = null;
  let lengthSeen = false;
  let lengthAmbiguous = false;
  let isFlate = false;
  let isImage = false;
  let closed = false;

  const readToken = (): string => {
    const start = i;
    while (i < len && !isPdfDelimiterOrSpace(src.charCodeAt(i))) i += 1;
    return src.slice(start, i);
  };

  const skipWsAndComments = (): void => {
    while (i < len) {
      const c = src.charCodeAt(i);
      if (c <= 32) i += 1;
      else if (c === 37) i = skipPdfComment(src, i, len);
      else break;
    }
  };

  const skipValue = (): void => {
    skipWsAndComments();
    if (i >= len) return;
    const c = src.charCodeAt(i);
    if (c === 60 && src.charCodeAt(i + 1) === 60) {
      i = skipPdfDictionary(src, i, len);
    } else if (c === 60) {
      i = scanPdfHexAt(src, i, len, 0).nextPos;
    } else if (c === 40) {
      i = scanPdfLiteralAt(src, i, len, 0).nextPos;
    } else if (c === 91) {
      let d = 1;
      i += 1;
      while (i < len && d > 0) {
        const ac = src.charCodeAt(i);
        if (ac === 37) i = skipPdfComment(src, i, len);
        else if (ac === 40) i = scanPdfLiteralAt(src, i, len, 0).nextPos;
        else if (ac === 60) {
          if (src.charCodeAt(i + 1) === 60) i = skipPdfDictionary(src, i, len);
          else i = scanPdfHexAt(src, i, len, 0).nextPos;
        } else if (ac === 91) {
          d += 1;
          i += 1;
        } else if (ac === 93) {
          d -= 1;
          i += 1;
        } else {
          i += 1;
        }
      }
    } else if (c === 47) {
      i += 1;
      readToken();
    } else {
      const t1 = readToken();
      if (/^\d+$/.test(t1)) {
        const saved = i;
        skipWsAndComments();
        const t2 = readToken();
        if (/^\d+$/.test(t2)) {
          skipWsAndComments();
          const t3 = readToken();
          if (t3 === 'R') return;
        }
        i = saved;
      }
    }
  };

  while (i < len) {
    skipWsAndComments();
    if (i >= len) break;
    const c = src.charCodeAt(i);
    if (c === 62 && src.charCodeAt(i + 1) === 62) {
      i += 2;
      closed = true;
      break;
    }
    if (c !== 47) {
      return null;
    }
    i += 1;
    const key = readToken();
    if (!key || key.includes('#')) return null;

    skipWsAndComments();
    if (key === 'Length') {
      if (lengthSeen) lengthAmbiguous = true;
      lengthSeen = true;
      if (i < len && src.charCodeAt(i) >= 48 && src.charCodeAt(i) <= 57) {
        const t1 = readToken();
        if (/^\d+$/.test(t1)) {
          const saved = i;
          skipWsAndComments();
          const t2 = readToken();
          let isIndirect = false;
          if (/^\d+$/.test(t2)) {
            skipWsAndComments();
            const t3 = readToken();
            if (t3 === 'R') isIndirect = true;
          }
          if (!isIndirect) {
            i = saved;
            const n = Number(t1);
            if (Number.isSafeInteger(n) && n >= 0) {
              directLength = n;
            }
          } else {
            directLength = null;
          }
        } else {
          lengthAmbiguous = true;
        }
      } else {
        lengthAmbiguous = true;
        skipValue();
      }
    } else if (key === 'Filter') {
      if (src.charCodeAt(i) === 47) {
        i += 1;
        const fname = readToken();
        if (fname.includes('#')) return null;
        if (fname === 'FlateDecode') isFlate = true;
      } else if (src.charCodeAt(i) === 91) {
        let d = 1;
        i += 1;
        while (i < len && d > 0) {
          const ac = src.charCodeAt(i);
          if (ac === 37) i = skipPdfComment(src, i, len);
          else if (ac === 40) i = scanPdfLiteralAt(src, i, len, 0).nextPos;
          else if (ac === 60) {
            if (src.charCodeAt(i + 1) === 60) i = skipPdfDictionary(src, i, len);
            else i = scanPdfHexAt(src, i, len, 0).nextPos;
          } else if (ac === 47 && d === 1) {
            i += 1;
            const fname = readToken();
            if (fname.includes('#')) return null;
            if (fname === 'FlateDecode') isFlate = true;
          } else if (ac === 91) {
            d += 1;
            i += 1;
          } else if (ac === 93) {
            d -= 1;
            i += 1;
          } else {
            i += 1;
          }
        }
      } else {
        skipValue();
      }
    } else if (key === 'Subtype') {
      if (src.charCodeAt(i) === 47) {
        i += 1;
        const sname = readToken();
        if (sname.includes('#')) return null;
        if (sname === 'Image') isImage = true;
      } else {
        skipValue();
      }
    } else {
      skipValue();
    }
  }

  if (!closed) return null;

  return {
    directLength: lengthAmbiguous ? null : directLength,
    isFlate,
    isImage,
    nextPos: i,
  };
}

/**
 * Pure single-pass forward-lexing PDF content-stream extractor with FlateDecode support (zero deps).
 * - Lexes the entire PDF strictly forward from byte 0 (skipping comments, strings, arrays, dicts)
 *   so fake `obj` / `stream` / `endstream` tokens inside strings, comments, or streams can never spoof framing.
 * - Requires verified direct integer top-level `/Length N` + matching `endstream` on every stream;
 *   unframed/ambiguous streams or inline image (`BI`) streams fail closed conservatively with a warning.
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
  const len = latin.length;
  const pageMatches = latin.match(/\/Type\s*\/Page\b(?!s)/g);
  const pageCount = pageMatches ? pageMatches.length : 1;

  const collected: string[] = [];
  let cursor = 0;
  let contentStreamsParsed = 0;
  let cumulativeStreamBytes = 0;
  let cumulativeTextChars = 0;
  let budgetTruncated = false;
  let inlineImageSkipped = false;
  let unframedStreamAborted = false;
  const maxExtractedTextBudget = MAX_STORED_RAW_TEXT + 4096;

  const skipFileWsAndComments = (): void => {
    while (cursor < len) {
      const c = latin.charCodeAt(cursor);
      if (c <= 32) cursor += 1;
      else if (c === 37) cursor = skipPdfComment(latin, cursor, len);
      else break;
    }
  };

  const readFileToken = (): string => {
    const start = cursor;
    while (cursor < len && !isPdfDelimiterOrSpace(latin.charCodeAt(cursor))) cursor += 1;
    return latin.slice(start, cursor);
  };

  // Maintain trailing pair of last 2 top-level non-comment tokens to detect `<num> <gen> obj`
  let prev2 = '';
  let prev1 = '';

  while (cursor < len && contentStreamsParsed < 160) {
    const remainingStreamBudget = MAX_DECOMPRESSED_BYTES - cumulativeStreamBytes;
    if (remainingStreamBudget <= 0 || cumulativeTextChars >= maxExtractedTextBudget) {
      budgetTruncated = true;
      break;
    }

    skipFileWsAndComments();
    if (cursor >= len) break;

    const c = latin.charCodeAt(cursor);
    if (c === 40) {
      cursor = scanPdfLiteralAt(latin, cursor, len, 0).nextPos;
      prev2 = prev1;
      prev1 = '';
      continue;
    }
    if (c === 60) {
      if (latin.charCodeAt(cursor + 1) === 60) {
        cursor = skipPdfDictionary(latin, cursor, len);
      } else {
        cursor = scanPdfHexAt(latin, cursor, len, 0).nextPos;
      }
      prev2 = prev1;
      prev1 = '';
      continue;
    }
    if (c === 91) {
      let d = 1;
      cursor += 1;
      while (cursor < len && d > 0) {
        const ac = latin.charCodeAt(cursor);
        if (ac === 37) cursor = skipPdfComment(latin, cursor, len);
        else if (ac === 40) cursor = scanPdfLiteralAt(latin, cursor, len, 0).nextPos;
        else if (ac === 60) {
          if (latin.charCodeAt(cursor + 1) === 60) cursor = skipPdfDictionary(latin, cursor, len);
          else cursor = scanPdfHexAt(latin, cursor, len, 0).nextPos;
        } else if (ac === 91) {
          d += 1;
          cursor += 1;
        } else if (ac === 93) {
          d -= 1;
          cursor += 1;
        } else {
          cursor += 1;
        }
      }
      prev2 = prev1;
      prev1 = '';
      continue;
    }
    if (c === 47) {
      cursor += 1;
      readFileToken();
      prev2 = prev1;
      prev1 = '';
      continue;
    }
    if (isPdfDelimiterOrSpace(c)) {
      cursor += 1;
      prev2 = prev1;
      prev1 = '';
      continue;
    }

    const tok = readFileToken();
    if (tok === 'stream') {
      // Stray stream keyword without a valid preceding `<num> <gen> obj << ... >>` dict -> fail closed
      unframedStreamAborted = true;
      break;
    }
    const isTopLevelObj = tok === 'obj' && /^\d+$/.test(prev2) && /^\d+$/.test(prev1);
    prev2 = prev1;
    prev1 = tok;

    if (!isTopLevelObj) {
      continue;
    }

    // Entered a genuine top-level `<num> <gen> obj`: inspect if it begins with a dictionary `<<`
    skipFileWsAndComments();
    if (cursor + 1 >= len || latin.charCodeAt(cursor) !== 60 || latin.charCodeAt(cursor + 1) !== 60) {
      continue;
    }

    const parsedDict = parseTopLevelPdfStreamDict(latin, cursor);
    if (!parsedDict) {
      // Malformed/ambiguous dictionary right after `obj`: fail closed conservatively
      unframedStreamAborted = true;
      break;
    }
    cursor = parsedDict.nextPos;
    prev2 = '';
    prev1 = '';

    skipFileWsAndComments();
    if (
      !latin.startsWith('stream', cursor) ||
      (cursor + 6 < len && latin.charCodeAt(cursor + 6) !== 10 && latin.charCodeAt(cursor + 6) !== 13)
    ) {
      // Regular dictionary object (e.g. /Type /Page) without a stream body
      continue;
    }

    // Found a genuine stream right after a verified top-level object dictionary!
    let dataStart = cursor + 6;
    if (bytes[dataStart] === 0x0d && bytes[dataStart + 1] === 0x0a) dataStart += 2;
    else if (bytes[dataStart] === 0x0a || bytes[dataStart] === 0x0d) dataStart += 1;
    else {
      unframedStreamAborted = true;
      break;
    }

    if (parsedDict.directLength === null) {
      // Missing or indirect `/Length` cannot be boundary-verified in single-pass mode -> fail closed
      unframedStreamAborted = true;
      break;
    }

    const declaredLen = parsedDict.directLength;
    if (dataStart + declaredLen > bytes.length) {
      unframedStreamAborted = true;
      break;
    }
    let endMarkerPos = dataStart + declaredLen;
    if (bytes[endMarkerPos] === 0x0d && bytes[endMarkerPos + 1] === 0x0a) endMarkerPos += 2;
    else if (bytes[endMarkerPos] === 0x0a || bytes[endMarkerPos] === 0x0d) endMarkerPos += 1;
    if (
      !latin.startsWith('endstream', endMarkerPos) ||
      (endMarkerPos + 9 < len && !isPdfDelimiterOrSpace(latin.charCodeAt(endMarkerPos + 9)))
    ) {
      unframedStreamAborted = true;
      break;
    }

    const dataEnd = dataStart + declaredLen;
    cursor = endMarkerPos + 9;

    if (parsedDict.isImage || dataEnd <= dataStart) continue;
    const slice = bytes.subarray(dataStart, dataEnd);
    if (slice.length > 8 * 1024 * 1024) continue;

    contentStreamsParsed += 1;

    let streamStr = '';
    if (parsedDict.isFlate) {
      if (!inflate) continue;
      try {
        const inflated = await inflate(slice, false, remainingStreamBudget);
        if (inflated.byteLength > remainingStreamBudget) {
          budgetTruncated = true;
          break;
        }
        cumulativeStreamBytes += inflated.byteLength;
        streamStr = decodeLatin1Bytes(inflated);
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (/上限|limit|cap|exceed/i.test(msg)) {
          budgetTruncated = true;
          break;
        }
        continue;
      }
    } else {
      if (slice.byteLength > remainingStreamBudget) {
        budgetTruncated = true;
        break;
      }
      cumulativeStreamBytes += slice.byteLength;
      streamStr = latin.slice(dataStart, dataEnd);
    }

    if (streamStr.includes('BT') || streamStr.includes('BI')) {
      const remainingChars = Math.max(0, maxExtractedTextBudget - cumulativeTextChars);
      const extracted = extractPdfOperatorsText(streamStr, remainingChars);
      for (const p of extracted.chunks) {
        collected.push(p);
        cumulativeTextChars += p.length + 1;
      }
      if (extracted.hitInlineImage) {
        inlineImageSkipped = true;
        break;
      }
      if (extracted.truncated || cumulativeTextChars >= maxExtractedTextBudget) {
        budgetTruncated = true;
        break;
      }
    }
  }

  const text = collected
    .join('\n')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const warnings: string[] = [];
  if (budgetTruncated) {
    warnings.push(
      '该 PDF 内容流累计解压或文本提取已达 20 MB / 12 万字安全上限，已停止后续流解压以保护浏览器内存；完整原文件仍可在线预览与下载。 / PDF stream extraction reached the 20 MB / 120k-char safety budget and stopped early to protect memory; full original preview and download remain available.'
    );
  }
  if (inlineImageSkipped) {
    warnings.push(
      '该 PDF 含有内联图像内容流，为保障解析边界安全已跳过该流内联图像后续提取；完整原文件仍可在线预览与下载。 / Inline image streams detected and skipped safely for parser bounds; full original preview and download remain available.'
    );
  }
  if (unframedStreamAborted) {
    warnings.push(
      '该 PDF 包含间接或未定界流长度字典，为防止边界解析歧义已保守停止后续流文本提取；完整原文件仍可在线预览与下载。 / Indirect or unframed PDF stream length detected; stopped further stream extraction safely while keeping original preview and download available.'
    );
  }
  if (text.length < 40) {
    warnings.push(
      '该 PDF 可能为扫描件或使用了自定义嵌入字库（CID 编码），原文件已支持在线预览与下载；建议你在发布前手动补充摘要与核心要点。 / This PDF may be scanned or use custom embedded font encodings; original preview & download are available, and you can edit the summary manually before publishing.'
    );
  }

  return { text, pageCount, warning: warnings.length > 0 ? warnings.join('\n') : undefined };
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
      '暂仅支持 .findeck.json / Word (.docx/.doc) / PPT (.pptx/.ppt) / .pdf / .md / .html / .txt 格式。 / Unsupported format.'
    );
  }

  // Always derive canonical MIME strictly from format (never trust browser/caller MIME string)
  const canonicalMime = defaultMimeForFormat(format);
  let parseStatus: MaterialParseStatus = 'parsed';
  let indexingPolicy: MaterialIndexingPolicy = 'indexable';
  let rawText = '';
  let headings: MaterialHeading[] = [];
  let titleGuess = guessTitleFromFileName(cleanFileName);
  let pptxMeta: PptxDeckMeta | undefined;
  let warning: string | undefined;

  if (format === 'doc' || format === 'ppt') {
    const legacyCheck = inspectLegacyOfficeBinary(bytes);
    if (legacyCheck.kind !== 'ole2') {
      throw new Error(legacyCheck.message);
    }
    parseStatus = 'legacy_binary';
    indexingPolicy = 'skip';
    rawText = '';
    headings = [];
    warning =
      format === 'doc'
        ? '检测到旧版 Word 二进制格式（.doc / OLE2）。浏览器零依赖引擎不在线渲染旧版二进制：建议在 WPS / Microsoft Office / LibreOffice 中另存为 .docx 或 .pdf 后重传，以解锁完整正文拆解与文内检索；若暂时无法转换或文件受保护，也可直接作为原件归档保存与下载。 / Legacy Word binary (.doc / OLE2) detected. Zero-dependency browser mode does not render legacy binaries inline; save as .docx or .pdf in Office/WPS to unlock full text analysis, or archive and download as-is.'
        : '检测到旧版 PowerPoint 二进制格式（.ppt / OLE2）。浏览器零依赖引擎不在线渲染旧版二进制：建议在 WPS / Microsoft PowerPoint / LibreOffice 中另存为 .pptx 或 .pdf 后重传，以解锁幻灯片拆解与检索；若暂时无法转换或文件受保护，也可直接作为原件归档保存与下载。 / Legacy PowerPoint binary (.ppt / OLE2) detected. Zero-dependency browser mode does not render legacy binaries inline; save as .pptx or .pdf in Office/WPS to unlock slide analysis, or archive and download as-is.';
  } else if (format === 'md') {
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
  } else if (format === 'pptx') {
    const pptxRes = await parsePptxBytes(bytes, inflate);
    rawText = pptxRes.text;
    headings = pptxRes.headings;
    pptxMeta = pptxRes.meta;
    warning = pptxRes.warning;
    if (pptxRes.slides[0]?.title && pptxRes.slides[0].title !== '第 1 页') {
      titleGuess = pptxRes.slides[0].title;
    }
  } else if (format === 'pdf') {
    const pdfRes = await parsePdfBytes(bytes, inflate);
    rawText = pdfRes.text;
    warning = pdfRes.warning;
  }

  if (rawText.length > MAX_STORED_RAW_TEXT) {
    rawText = rawText.slice(0, MAX_STORED_RAW_TEXT);
    const truncNote =
      '正文超过 12 万字上限，在线分析已截取前 12 万字，完整原件仍可下载查看。 / Body text exceeds the 120k-char cap; online analysis truncated to the first 120k chars while the full original remains downloadable.';
    warning = warning ? `${warning}\n${truncNote}` : truncNote;
  }

  return {
    format,
    parseStatus,
    indexingPolicy,
    mimeType: canonicalMime,
    cleanFileName,
    titleGuess: titleGuess.slice(0, 120),
    rawText,
    headings,
    pptxMeta,
    warning,
  };
}
