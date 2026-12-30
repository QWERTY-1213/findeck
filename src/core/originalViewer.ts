import type { MaterialHeading, PptxDeckMeta, PptxSlideRecord } from '../data/materialsTypes';
import { buildClauseAnchorId } from './documentPack';
import {
  decodeXmlEntities,
  type InflateFn,
  injectSandboxCspIntoHtml,
  parsePptxBytes,
  SANDBOX_HTML_CSP,
} from './fileParsers';
import { escapeSafeHtml, slugifyHeading } from './markdown';
import {
  getChildElements,
  getXmlAttr,
  getXmlTextContent,
  parseSafeZipArchive,
  resolveVerifiedOoxmlMainPart,
  WORD_NS_STD,
  WORD_NS_STRICT,
  type XmlNode,
} from './ooxmlSecurity';

/**
 * Strict static-sheet CSP for zero-script, zero-image standalone blob previews (DOCX / PPTX / MD).
 * Note: HTTP `frame-ancestors 'none'` is enforced strictly on Edge/Worker HTTP responses rather than <meta>.
 */
export const STANDALONE_STATIC_CSP =
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src \'none\'; base-uri \'none\'; form-action \'none\';">';

export interface RichPptxRenderResult {
  html: string;
  slides: PptxSlideRecord[];
  meta: PptxDeckMeta;
  headings: MaterialHeading[];
  plainText: string;
  warning?: string;
}

export interface TextSearchMatch {
  index: number;
  start: number;
  end: number;
  lineNo: number;
  prefix: string;
  matched: string;
  suffix: string;
}

export interface TextSearchSummary {
  totalCount: number;
  truncated: boolean;
  matches: TextSearchMatch[];
}

export interface TextHighlightPart {
  text: string;
  hit: boolean;
  hitIndex?: number;
}

export interface SafeHtmlHighlightResult {
  html: string;
  count: number;
  truncated: boolean;
}

export interface RichDocxRenderResult {
  html: string;
  headings: MaterialHeading[];
  plainText: string;
  warning?: string;
}

const MAX_HIGHLIGHT_HITS_DEFAULT = 500;
const RAW_TEXT_TAGS = new Set([
  'script',
  'style',
  'title',
  'textarea',
  'noscript',
  'iframe',
  'xmp',
  'noembed',
  'noframes',
  'svg',
]);

const SANDBOX_SEARCH_HIGHLIGHT_STYLE =
  '<style>mark.doc-search-hit{background:#fde047 !important;color:#181612 !important;padding:0 2px !important;border-radius:2px !important;box-shadow:0 0 0 1px rgba(154,63,37,.45) !important;}</style>';

function normalizeForMatch(raw: string): string {
  return raw.replace(/\u00a0/g, ' ').toLowerCase();
}

/**
 * Case-folds text while building a 1:1 map back to original UTF-16 code unit offsets,
 * so length-expanding Unicode lowercase mappings (e.g. U+0130 `İ` -> `i\u0307`) never
 * drift highlight slice boundaries.
 */
function buildCaseFoldedWithMap(raw: string): {
  folded: string;
  origStart: number[];
  origEnd: number[];
} {
  let folded = '';
  const origStart: number[] = [];
  const origEnd: number[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    const mapped = ch === '\u00a0' ? ' ' : ch.toLowerCase();
    folded += mapped;
    for (let k = 0; k < mapped.length; k += 1) {
      origStart.push(i);
      origEnd.push(i + 1);
    }
  }
  return { folded, origStart, origEnd };
}

function tokenizeQuery(query: string): string[] {
  const cleaned = normalizeForMatch(query).trim();
  if (!cleaned) return [];
  const rawTokens = cleaned.split(/\s+/).filter(Boolean);
  // Deduplicate while keeping longer tokens first for clean merging
  const unique = Array.from(new Set(rawTokens));
  unique.sort((a, b) => b.length - a.length);
  return unique.slice(0, 12);
}

interface TextInterval {
  start: number;
  end: number;
}

/**
 * Finds and merges all non-overlapping match intervals across multi-token queries in linear time.
 */
function findMergedTokenIntervals(
  text: string,
  tokens: readonly string[],
  maxIntervals: number
): { intervals: TextInterval[]; truncated: boolean } {
  if (!text || tokens.length === 0 || maxIntervals <= 0) {
    return { intervals: [], truncated: false };
  }
  const { folded: lower, origStart, origEnd } = buildCaseFoldedWithMap(text);
  const raw: TextInterval[] = [];
  const rawCap = Math.min(maxIntervals * 3, 3000);
  let hitCap = false;

  for (let t = 0; t < tokens.length; t += 1) {
    const tok = tokens[t];
    let pos = 0;
    while (pos < lower.length) {
      const idx = lower.indexOf(tok, pos);
      if (idx < 0) break;
      const endFoldIdx = idx + tok.length - 1;
      if (endFoldIdx < origEnd.length) {
        raw.push({ start: origStart[idx], end: origEnd[endFoldIdx] });
      }
      if (raw.length >= rawCap) {
        hitCap = true;
        break;
      }
      pos = idx + tok.length;
    }
    if (hitCap) break;
  }

  if (raw.length === 0) return { intervals: [], truncated: false };

  raw.sort((a, b) => (a.start !== b.start ? a.start - b.start : b.end - a.end));

  const merged: TextInterval[] = [];
  let cur = raw[0];
  for (let i = 1; i < raw.length; i += 1) {
    const next = raw[i];
    if (next.start <= cur.end) {
      if (next.end > cur.end) cur = { start: cur.start, end: next.end };
    } else {
      merged.push(cur);
      if (merged.length >= maxIntervals) {
        return { intervals: merged, truncated: true };
      }
      cur = next;
    }
  }
  merged.push(cur);
  return { intervals: merged, truncated: hitCap || merged.length > maxIntervals };
}

function decodeEntitiesPreservingNbsp(str: string): string {
  return str
    .replace(/&nbsp;/gi, '\u00a0')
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

/**
 * Linear O(n) case-insensitive substring/multi-token matcher returning line numbers & clean snippets.
 * 100% pure ES2015 TypeScript (zero DOM, zero regex backtracking).
 */
export function findTextMatches(
  text: string,
  query: string,
  maxMatches = 300
): TextSearchSummary {
  const tokens = tokenizeQuery(query);
  if (tokens.length === 0 || !text) {
    return { totalCount: 0, truncated: false, matches: [] };
  }

  const { intervals, truncated } = findMergedTokenIntervals(text, tokens, maxMatches);
  const matches: TextSearchMatch[] = [];
  let lineNo = 1;
  let lastLineScanPos = 0;

  for (let i = 0; i < intervals.length; i += 1) {
    const iv = intervals[i];
    for (let k = lastLineScanPos; k < iv.start; k += 1) {
      if (text.charCodeAt(k) === 10) lineNo += 1;
    }
    lastLineScanPos = iv.start;

    const snipStart = Math.max(0, iv.start - 34);
    const snipEnd = Math.min(text.length, iv.end + 52);
    const rawPrefix = text.slice(snipStart, iv.start).replace(/\s+/g, ' ');
    const rawSuffix = text.slice(iv.end, snipEnd).replace(/\s+/g, ' ');

    matches.push({
      index: i,
      start: iv.start,
      end: iv.end,
      lineNo,
      prefix: snipStart > 0 ? `…${rawPrefix}` : rawPrefix,
      matched: text.slice(iv.start, iv.end),
      suffix: snipEnd < text.length ? `${rawSuffix}…` : rawSuffix,
    });
  }

  return {
    totalCount: matches.length,
    truncated,
    matches,
  };
}

/**
 * Splits plain text into alternating non-match / match segments in linear time
 * supporting multi-token space-separated queries for safe DOM rendering (zero innerHTML).
 */
export function splitTextByQuery(
  text: string,
  query: string,
  startHitIndex = 0,
  maxHits = MAX_HIGHLIGHT_HITS_DEFAULT
): { parts: TextHighlightPart[]; nextHitIndex: number } {
  const tokens = tokenizeQuery(query);
  if (tokens.length === 0 || !text || startHitIndex >= maxHits) {
    return {
      parts: text ? [{ text, hit: false }] : [],
      nextHitIndex: startHitIndex,
    };
  }

  const remaining = Math.max(0, maxHits - startHitIndex);
  const { intervals } = findMergedTokenIntervals(text, tokens, remaining);
  if (intervals.length === 0) {
    return { parts: [{ text, hit: false }], nextHitIndex: startHitIndex };
  }

  const parts: TextHighlightPart[] = [];
  let pos = 0;
  let hitIdx = startHitIndex;

  for (let i = 0; i < intervals.length; i += 1) {
    const iv = intervals[i];
    if (iv.start > pos) {
      parts.push({ text: text.slice(pos, iv.start), hit: false });
    }
    parts.push({
      text: text.slice(iv.start, iv.end),
      hit: true,
      hitIndex: hitIdx,
    });
    hitIdx += 1;
    pos = iv.end;
  }

  if (pos < text.length) {
    parts.push({ text: text.slice(pos), hit: false });
  }

  return { parts, nextHitIndex: hitIdx };
}

function readTagEnd(html: string, startLt: number, allowMultilineQuotes = true): number {
  let i = startLt + 1;
  let quote: string | null = null;
  let unquotedFallbackGt = -1;

  while (i < html.length) {
    const ch = html[i];
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else if (ch === '>' && unquotedFallbackGt < 0) {
        unquotedFallbackGt = i;
      } else if (!allowMultilineQuotes && ch === '\n') {
        return unquotedFallbackGt > -1 ? unquotedFallbackGt : -1;
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '>') {
      return i;
    }
    i += 1;
  }
  // If an attribute quote was genuinely never closed until EOF, fall back cleanly to first `>`
  return unquotedFallbackGt;
}

function readTagName(html: string, startLt: number): { closing: boolean; name: string } {
  let i = startLt + 1;
  let closing = false;
  if (html[i] === '/') {
    closing = true;
    i += 1;
  }
  const start = i;
  while (i < html.length && /[A-Za-z0-9_:-]/.test(html[i])) {
    i += 1;
  }
  return { closing, name: html.slice(start, i).toLowerCase() };
}

function findRawTextCloseTag(lowerHtml: string, rawTag: string, fromIndex: number): number {
  const closePrefix = `</${rawTag}`;
  let searchPos = fromIndex;
  while (searchPos < lowerHtml.length) {
    const idx = lowerHtml.indexOf(closePrefix, searchPos);
    if (idx < 0) return -1;
    const afterChar = lowerHtml[idx + closePrefix.length];
    if (afterChar === '>' || afterChar === '/' || (afterChar && /\s/.test(afterChar))) {
      return idx;
    }
    searchPos = idx + closePrefix.length;
  }
  return -1;
}

function escapeTextPreservingNamedEntities(raw: string): string {
  // Escape raw HTML safely without double-escaping intact HTML named entities like &mdash;, &copy;, &hellip;
  const escaped = escapeSafeHtml(raw);
  return escaped.replace(/&amp;([A-Za-z][A-Za-z0-9]{1,15};)/g, (_m, ent: string) => {
    const low = ent.toLowerCase();
    // Never unescape core XML security entities (they were already decoded & re-escaped intentionally)
    if (low === 'lt;' || low === 'gt;' || low === 'quot;' || low === 'apos;' || low === 'amp;') {
      return `&amp;${ent}`;
    }
    return `&${ent}`;
  });
}

/**
 * Entity-safe, NBSP-preserving, linear O(n), XSS-safe HTML text highlighter.
 * Precomputes lowercase buffer ONCE, skips tags/comments/raw-text/svg/iframe blocks untouched,
 * decodes text segments before multi-token matching so HTML entities (&lt;, &amp;, &nbsp;, &mdash;)
 * are NEVER corrupted, and re-escapes every output text slice cleanly.
 */
export function highlightSafeHtml(
  safeHtml: string,
  query: string,
  maxHits = MAX_HIGHLIGHT_HITS_DEFAULT
): SafeHtmlHighlightResult {
  const tokens = tokenizeQuery(query);
  if (tokens.length === 0 || !safeHtml) {
    return { html: safeHtml, count: 0, truncated: false };
  }

  const lowerHtml = safeHtml.toLowerCase();
  const out: string[] = [];
  let i = 0;
  let count = 0;
  let truncated = false;
  let rawTextTag: string | null = null;

  const highlightTextSegment = (segment: string): void => {
    if (!segment) return;
    if (count >= maxHits) {
      out.push(segment);
      return;
    }
    const decoded = decodeEntitiesPreservingNbsp(segment);
    const { intervals, truncated: segTrunc } = findMergedTokenIntervals(
      decoded,
      tokens,
      maxHits - count
    );
    if (segTrunc) truncated = true;
    if (intervals.length === 0) {
      out.push(segment);
      return;
    }

    let pos = 0;
    for (let k = 0; k < intervals.length; k += 1) {
      const iv = intervals[k];
      if (iv.start > pos) {
        out.push(escapeTextPreservingNamedEntities(decoded.slice(pos, iv.start)));
      }
      out.push(
        `<mark class="doc-search-hit" data-hit-idx="${count}">${escapeTextPreservingNamedEntities(decoded.slice(iv.start, iv.end))}</mark>`
      );
      count += 1;
      pos = iv.end;
    }
    if (pos < decoded.length) {
      out.push(escapeTextPreservingNamedEntities(decoded.slice(pos)));
    }
  };

  while (i < safeHtml.length) {
    if (rawTextTag) {
      const closeIdx = findRawTextCloseTag(lowerHtml, rawTextTag, i);
      if (closeIdx < 0) {
        out.push(safeHtml.slice(i));
        break;
      }
      const endGt = readTagEnd(safeHtml, closeIdx);
      if (endGt < 0) {
        out.push(safeHtml.slice(i));
        break;
      }
      out.push(safeHtml.slice(i, endGt + 1));
      i = endGt + 1;
      rawTextTag = null;
      continue;
    }

    const lt = safeHtml.indexOf('<', i);
    if (lt < 0) {
      highlightTextSegment(safeHtml.slice(i));
      break;
    }

    if (lt > i) {
      highlightTextSegment(safeHtml.slice(i, lt));
    }

    // HTML comment
    if (safeHtml.startsWith('<!--', lt)) {
      const endComment = safeHtml.indexOf('-->', lt + 4);
      if (endComment < 0) {
        out.push(safeHtml.slice(lt));
        break;
      }
      out.push(safeHtml.slice(lt, endComment + 3));
      i = endComment + 3;
      continue;
    }

    // CDATA or DOCTYPE declarations (skip intact)
    if (safeHtml.startsWith('<![', lt) || lowerHtml.startsWith('<!doctype', lt)) {
      const endDecl = safeHtml.startsWith('<![CDATA[', lt)
        ? safeHtml.indexOf(']]>', lt + 9)
        : safeHtml.indexOf('>', lt + 2);
      if (endDecl < 0) {
        out.push(safeHtml.slice(lt));
        break;
      }
      const advance = safeHtml.startsWith('<![CDATA[', lt) ? endDecl + 3 : endDecl + 1;
      out.push(safeHtml.slice(lt, advance));
      i = advance;
      continue;
    }

    const gt = readTagEnd(safeHtml, lt);
    if (gt < 0) {
      highlightTextSegment(safeHtml.slice(lt));
      break;
    }

    const tagSlice = safeHtml.slice(lt, gt + 1);
    out.push(tagSlice);
    i = gt + 1;

    const { closing, name } = readTagName(safeHtml, lt);
    const selfClosing = safeHtml[gt - 1] === '/';
    if (!closing && !selfClosing && RAW_TEXT_TAGS.has(name)) {
      rawTextTag = name;
    }
  }

  return {
    html: out.join(''),
    count,
    truncated,
  };
}

/**
 * Strips `<meta http-equiv="refresh" ...>` tags linearly so untrusted uploaded HTML
 * cannot redirect or hijack its own sandboxed preview frame.
 */
function stripMetaRefreshLinear(rawHtml: string): string {
  const lower = rawHtml.toLowerCase();
  let out = '';
  let pos = 0;

  while (pos < rawHtml.length) {
    const idx = lower.indexOf('<meta', pos);
    if (idx < 0) {
      out += rawHtml.slice(pos);
      break;
    }
    const nextCh = lower[idx + 5];
    if (nextCh && !/[\s>/]/.test(nextCh)) {
      out += rawHtml.slice(pos, idx + 5);
      pos = idx + 5;
      continue;
    }
    const gt = readTagEnd(rawHtml, idx, true);
    if (gt < 0) {
      // Malformed/unclosed <meta: skip past `<meta` and keep scanning subsequent tags (never break!)
      out += rawHtml.slice(pos, idx + 5);
      pos = idx + 5;
      continue;
    }
    const tagSlice = rawHtml.slice(idx, gt + 1);
    const decodedTagLower = decodeXmlEntities(tagSlice).toLowerCase();
    if (/http-equiv\s*=\s*["']?\s*refresh\b/.test(decodedTagLower)) {
      out += rawHtml.slice(pos, idx);
    } else {
      out += rawHtml.slice(pos, gt + 1);
    }
    pos = gt + 1;
  }
  return out;
}

/**
 * Prepares untrusted uploaded HTML for <iframe sandbox=""> preview with strict prologue-first CSP,
 * stripped meta-refresh, and optional script-free <mark> highlighting.
 */
export function prepareSandboxedHtmlPreview(
  rawHtml: string,
  searchQuery?: string
): { srcdoc: string; highlightCount: number } {
  let working = stripMetaRefreshLinear(rawHtml);
  let highlightCount = 0;

  if (searchQuery && searchQuery.trim()) {
    const highlighted = highlightSafeHtml(working, searchQuery, 400);
    working = highlighted.html;
    highlightCount = highlighted.count;
  }

  const withCsp = injectSandboxCspIntoHtml(working);
  if (highlightCount === 0) {
    return { srcdoc: withCsp, highlightCount: 0 };
  }

  const cspIdx = withCsp.indexOf(SANDBOX_HTML_CSP);
  if (cspIdx < 0) {
    return { srcdoc: withCsp, highlightCount };
  }
  const insertPos = cspIdx + SANDBOX_HTML_CSP.length;
  return {
    srcdoc: `${withCsp.slice(0, insertPos)}${SANDBOX_SEARCH_HIGHLIGHT_STYLE}${withCsp.slice(insertPos)}`,
    highlightCount,
  };
}

// ---------------------------------------------------------------------------
// Namespace-URI pure-TS OOXML DOCX XmlNode tree renderer (0 DOM, nested tables)
// ---------------------------------------------------------------------------

const WORD_NAMESPACES = [WORD_NS_STD, WORD_NS_STRICT] as const;

function isWordNs(nsUri: string): boolean {
  return WORD_NAMESPACES.includes(nsUri as (typeof WORD_NAMESPACES)[number]);
}

function getWordAttr(node: XmlNode, localName: string): string | undefined {
  return (
    getXmlAttr(node, localName, WORD_NS_STD) ??
    getXmlAttr(node, localName, WORD_NS_STRICT) ??
    getXmlAttr(node, localName, '')
  );
}

function isWordBoolPropNodeEnabled(rPrNode: XmlNode, localName: string): boolean {
  // Exact WordprocessingML localName match so `b` NEVER matches `bCs`
  const prop = getChildElements(rPrNode, localName, WORD_NAMESPACES)[0];
  if (!prop) return false;
  const val = getWordAttr(prop, 'val');
  if (val !== undefined && /^(?:0|false|off|none)$/i.test(val.trim())) {
    return false;
  }
  return true;
}

function detectDocxHeadingLevelNode(pNode: XmlNode): 1 | 2 | 3 | 4 | null {
  const pPr = getChildElements(pNode, 'pPr', WORD_NAMESPACES)[0];
  if (!pPr) return null;
  const pStyle = getChildElements(pPr, 'pStyle', WORD_NAMESPACES)[0];
  if (!pStyle) return null;
  const val = (getWordAttr(pStyle, 'val') ?? '').trim();
  if (!val) return null;
  const numMatch = /^(?:Heading|标题|Title)\s*([1-4])?/i.exec(val);
  if (!numMatch) return null;
  if (/^Title$/i.test(val)) return 1;
  const level = Number(numMatch[1] ?? '1');
  if (level >= 1 && level <= 4) return level as 1 | 2 | 3 | 4;
  return null;
}

function detectDocxAlignClassNode(pNode: XmlNode): string {
  const pPr = getChildElements(pNode, 'pPr', WORD_NAMESPACES)[0];
  if (!pPr) return '';
  const jc = getChildElements(pPr, 'jc', WORD_NAMESPACES)[0];
  if (!jc) return '';
  const v = (getWordAttr(jc, 'val') ?? '').trim().toLowerCase();
  if (v === 'center') return ' docx-align-center';
  if (v === 'right' || v === 'end') return ' docx-align-right';
  if (v === 'both' || v === 'distribute') return ' docx-align-justify';
  return '';
}

function collectParagraphRunNodes(node: XmlNode, out: XmlNode[], depth = 0): void {
  if (depth > 16) return;
  for (const ch of node.children) {
    if (typeof ch === 'string') continue;
    if (isWordNs(ch.nsUri)) {
      if (ch.localName === 'r') {
        out.push(ch);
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
    collectParagraphRunNodes(ch, out, depth + 1);
  }
}

function renderDocxParagraphRunsNode(pNode: XmlNode): { html: string; plain: string } {
  const runs: XmlNode[] = [];
  collectParagraphRunNodes(pNode, runs);
  const htmlParts: string[] = [];
  const plainParts: string[] = [];

  for (let rIdx = 0; rIdx < runs.length; rIdx += 1) {
    const runNode = runs[rIdx];
    const rPr = getChildElements(runNode, 'rPr', WORD_NAMESPACES)[0];

    const bold = rPr ? isWordBoolPropNodeEnabled(rPr, 'b') : false;
    const italic = rPr ? isWordBoolPropNodeEnabled(rPr, 'i') : false;
    const underline = rPr ? isWordBoolPropNodeEnabled(rPr, 'u') : false;
    const strike = rPr ? isWordBoolPropNodeEnabled(rPr, 'strike') : false;

    let runHtml = '';
    let runPlain = '';

    for (const ch of runNode.children) {
      if (typeof ch === 'string' || !isWordNs(ch.nsUri)) continue;
      if (ch.localName === 't') {
        const text = getXmlTextContent(ch);
        if (text) {
          runPlain += text;
          runHtml += escapeSafeHtml(text);
        }
      } else if (ch.localName === 'tab') {
        runPlain += ' ';
        runHtml += '&emsp;';
      } else if (ch.localName === 'br' || ch.localName === 'cr') {
        runPlain += '\n';
        runHtml += '<br />';
      }
    }

    if (!runHtml) continue;
    plainParts.push(runPlain);

    let wrapped = runHtml;
    if (bold) wrapped = `<strong>${wrapped}</strong>`;
    if (italic) wrapped = `<em>${wrapped}</em>`;
    if (underline) wrapped = `<u>${wrapped}</u>`;
    if (strike) wrapped = `<s>${wrapped}</s>`;
    htmlParts.push(wrapped);
  }

  return {
    html: htmlParts.join(''),
    plain: plainParts.join('').replace(/[ \t]+/g, ' ').trim(),
  };
}

function extractPlainTextFromWordCell(cellNode: XmlNode): string {
  const pieces: string[] = [];
  const walk = (n: XmlNode, depth: number): void => {
    if (depth > 16) return;
    for (const ch of n.children) {
      if (typeof ch === 'string') continue;
      if (isWordNs(ch.nsUri)) {
        if (ch.localName === 'pPr' || ch.localName === 'rPr' || ch.localName === 'del' || ch.localName === 'delText') {
          continue;
        }
        if (ch.localName === 't') {
          const t = getXmlTextContent(ch);
          if (t) pieces.push(t);
          continue;
        }
        if (ch.localName === 'tab' || ch.localName === 'br' || ch.localName === 'cr') {
          pieces.push(' ');
          continue;
        }
      }
      walk(ch, depth + 1);
    }
  };
  walk(cellNode, 0);
  return pieces.join('').replace(/\s+/g, ' ').trim();
}

function renderDocxBlocksFromNode(
  parentNode: XmlNode,
  state: {
    headings: MaterialHeading[];
    seenAnchors: Set<string>;
    plainLines: string[];
    depth: number;
  }
): string[] {
  if (state.depth > 6) return [];
  const blocks: string[] = [];

  for (const child of parentNode.children) {
    if (typeof child === 'string' || !isWordNs(child.nsUri)) continue;

    if (child.localName === 'sdt') {
      const sdtContent = getChildElements(child, 'sdtContent', WORD_NAMESPACES)[0];
      if (sdtContent) {
        blocks.push(...renderDocxBlocksFromNode(sdtContent, state));
      }
      continue;
    }

    if (child.localName === 'tbl') {
      const rows = getChildElements(child, 'tr', WORD_NAMESPACES);
      const trParts: string[] = [];

      for (let r = 0; r < rows.length; r += 1) {
        const cells = getChildElements(rows[r], 'tc', WORD_NAMESPACES);
        const cellTag = r === 0 && state.depth === 0 ? 'th' : 'td';
        const cellParts: string[] = [];
        const cellPlains: string[] = [];

        for (let c = 0; c < cells.length; c += 1) {
          const innerBlocks = renderDocxBlocksFromNode(cells[c], {
            ...state,
            depth: state.depth + 1,
          });
          cellParts.push(`<${cellTag}>${innerBlocks.join('')}</${cellTag}>`);
          const plainSnapshot = extractPlainTextFromWordCell(cells[c]);
          if (plainSnapshot) cellPlains.push(plainSnapshot);
        }

        if (cellParts.length > 0) {
          trParts.push(`<tr>${cellParts.join('')}</tr>`);
          if (state.depth === 0 && cellPlains.length > 0) {
            state.plainLines.push(cellPlains.join(' | '));
          }
        }
      }

      if (trParts.length > 0) {
        const cls =
          state.depth === 0
            ? 'broadsheet-table docx-table'
            : 'broadsheet-table docx-table docx-nested-table';
        blocks.push(`<div class="table-scroll"><table class="${cls}">${trParts.join('')}</table></div>`);
      }
      continue;
    }

    if (child.localName !== 'p') continue;

    const rendered = renderDocxParagraphRunsNode(child);
    if (!rendered.plain) continue;
    if (state.depth === 0) {
      state.plainLines.push(rendered.plain);
    }

    const headingLevel = state.depth === 0 ? detectDocxHeadingLevelNode(child) : null;
    const alignCls = detectDocxAlignClassNode(child);
    const pPr = getChildElements(child, 'pPr', WORD_NAMESPACES)[0];
    const isListItem = Boolean(pPr && getChildElements(pPr, 'numPr', WORD_NAMESPACES).length > 0);

    if (headingLevel) {
      const baseAnchor =
        buildClauseAnchorId(rendered.plain) ?? slugifyHeading(rendered.plain, state.headings.length);
      let anchor = baseAnchor;
      let suffix = 2;
      while (state.seenAnchors.has(anchor)) {
        anchor = `${baseAnchor}-${suffix}`;
        suffix += 1;
      }
      state.seenAnchors.add(anchor);
      state.headings.push({ level: headingLevel, text: rendered.plain, anchor });
      blocks.push(
        `<h${headingLevel} id="${escapeSafeHtml(anchor)}" class="md-h md-h${headingLevel} docx-h${alignCls}">${rendered.html}</h${headingLevel}>`
      );
    } else if (isListItem) {
      blocks.push(`<p class="md-p docx-list-item${alignCls}"><span class="docx-bullet">•</span> ${rendered.html}</p>`);
    } else {
      const clauseId = state.depth === 0 ? buildClauseAnchorId(rendered.plain) : null;
      let idAttr = '';
      if (clauseId && !state.seenAnchors.has(clauseId)) {
        state.seenAnchors.add(clauseId);
        idAttr = ` id="${escapeSafeHtml(clauseId)}"`;
      }
      blocks.push(`<p${idAttr} class="md-p docx-p${alignCls}">${rendered.html}</p>`);
    }
  }

  return blocks;
}

/**
 * Zero-dependency, XSS-safe, high-fidelity DOCX original-format HTML sheet renderer.
 * Traverses the namespace-URI-resolved XmlNode tree (custom prefixes & Strict/Transitional OOXML)
 * to support nested tables, Word headings, bold/italic/underline/strike (without confusing bCs),
 * alignment, and list indents.
 */
export async function renderRichDocxHtml(
  bytes: Uint8Array,
  inflate?: InflateFn
): Promise<RichDocxRenderResult> {
  const zip = parseSafeZipArchive(bytes);
  const mainPart = await resolveVerifiedOoxmlMainPart(zip, 'docx', inflate);
  const bodyNode = getChildElements(mainPart.root, 'body', WORD_NAMESPACES)[0] ?? mainPart.root;

  const headings: MaterialHeading[] = [];
  const seenAnchors = new Set<string>();
  const plainLines: string[] = [];

  const blocks = renderDocxBlocksFromNode(bodyNode, {
    headings,
    seenAnchors,
    plainLines,
    depth: 0,
  });

  return {
    html: blocks.join('\n'),
    headings,
    plainText: plainLines.join('\n\n'),
    warning:
      blocks.length === 0
        ? 'DOCX 未检测到可读正文段落（可能是纯图片排版），原文件仍可下载查看。'
        : undefined,
  };
}

/**
 * Zero-dependency, XSS-safe PPTX Slide Deck Content Reconstruction Reader.
 * Renders real-aspect slide cards with headings, multi-level bullets, tables,
 * collapsible speaker notes, hidden-slide badges, and deterministic `slide-{n}` anchors.
 */
export async function renderRichPptxHtml(
  bytes: Uint8Array,
  inflate?: InflateFn
): Promise<RichPptxRenderResult> {
  const parsed = await parsePptxBytes(bytes, inflate);
  const ratioSafe = Math.min(3.5, Math.max(0.5, parsed.meta.aspectRatio));
  const ratioCss = ratioSafe.toFixed(3);
  const cards: string[] = [];

  cards.push(
    `<div class="pptx-deck-banner"><span>幻灯片内容重建视图 · ${parsed.meta.slideCount} 页 · 比例 ${escapeSafeHtml(parsed.meta.aspectLabel)}</span><span>已提取文本内检索（不含图片 OCR）</span></div>`
  );

  for (const slide of parsed.slides) {
    const bodyParts: string[] = [];
    if (slide.bullets.length > 0) {
      const items = slide.bullets
        .map(
          (b) =>
            `<li class="pptx-bullet pptx-lvl-${Math.min(4, Math.max(0, b.level))}">${escapeSafeHtml(b.text)}</li>`
        )
        .join('');
      bodyParts.push(`<ul class="pptx-bullet-list">${items}</ul>`);
    }

    for (const tbl of slide.tables) {
      if (tbl.length === 0) continue;
      const maxCols = Math.max(1, ...tbl.map((r) => r.length));
      const [head, ...rest] = tbl;
      const ths = Array.from({ length: maxCols }, (_, idx) => `<th>${escapeSafeHtml(head[idx] ?? '')}</th>`).join('');
      const trs = rest
        .map(
          (row) =>
            `<tr>${Array.from({ length: maxCols }, (_, idx) => `<td>${escapeSafeHtml(row[idx] ?? '')}</td>`).join('')}</tr>`
        )
        .join('');
      bodyParts.push(
        `<div class="table-scroll"><table class="broadsheet-table pptx-table"><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table></div>`
      );
    }

    if (!slide.hasText) {
      bodyParts.push(
        '<p class="pptx-empty-note">本页无提取文本（可能为纯图片、图表或动画排版），请点击上方「下载原件」在 PowerPoint / WPS 中查看完整画面。</p>'
      );
    }

    const hiddenBadge = slide.hidden
      ? '<span class="pptx-hidden-badge">已隐藏</span>'
      : '';

    const notesHtml = slide.notes
      ? `<details class="pptx-notes"><summary>讲者备注（展开/收起）</summary><div class="pptx-notes-body">${escapeSafeHtml(slide.notes).replace(/\n/g, '<br />')}</div></details>`
      : '';

    cards.push(
      [
        `<section id="${escapeSafeHtml(slide.anchor)}" class="pptx-slide-card${slide.hidden ? ' is-hidden-slide' : ''}" data-slide-index="${slide.index}" style="--slide-ratio:${ratioCss}">`,
        `<header class="pptx-slide-head"><span class="pptx-slide-num mono">P${slide.index}</span><h3 class="pptx-slide-title">${escapeSafeHtml(slide.title)}</h3>${hiddenBadge}</header>`,
        `<div class="pptx-slide-body">${bodyParts.join('\n')}</div>`,
        notesHtml,
        '</section>',
      ].join('\n')
    );
  }

  return {
    html: `<div class="pptx-deck-stream" data-pptx-deck="true">${cards.join('\n')}</div>`,
    slides: parsed.slides,
    meta: parsed.meta,
    headings: parsed.headings,
    plainText: parsed.text,
    warning: parsed.warning,
  };
}

/**
 * Formats JSON nicely for Original Format viewing (safe fallback on non-JSON input).
 */
export function formatPrettyJson(rawText: string): string {
  try {
    return JSON.stringify(JSON.parse(rawText), null, 2);
  } catch {
    return rawText;
  }
}

/**
 * Generates a self-contained, zero-script, zero-image strict-CSP archival HTML sheet
 * strictly from FinDeck's own XSS-safe renderers (renderSafeMarkdown / renderRichDocxHtml / renderRichPptxHtml).
 * NEVER pass raw untrusted user HTML into bodyHtml.
 */
export function buildStandaloneOriginalHtml(options: {
  title: string;
  fileName: string;
  formatLabel: string;
  bodyHtml: string;
  isDocxSheet?: boolean;
}): string {
  const safeTitle = escapeSafeHtml(options.title);
  const safeFile = escapeSafeHtml(options.fileName);
  const safeFmt = escapeSafeHtml(options.formatLabel);
  const sheetClass = options.isDocxSheet ? 'sheet sheet-docx' : 'sheet';

  return [
    '<!doctype html>',
    '<html lang="zh-CN">',
    '<head>',
    '<meta charset="utf-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1" />',
    STANDALONE_STATIC_CSP,
    `<title>${safeTitle} · FinDeck Original</title>`,
    '<style>',
    '*{box-sizing:border-box}',
    'body{margin:0;padding:28px 16px 48px;background:#ece6da;color:#1d1b18;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei UI",sans-serif;line-height:1.75}',
    '.sheet{max-width:860px;margin:0 auto;background:#fffdf9;border:1px solid #d9cfbe;border-radius:10px;padding:36px 44px;box-shadow:0 8px 28px rgba(29,27,24,.08)}',
    '.sheet-docx{max-width:816px;padding:48px 56px}',
    '.doc-meta{display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;padding-bottom:14px;margin-bottom:22px;border-bottom:1px solid #ddd3c2;font-size:12px;color:#6c655a;font-family:ui-monospace,SFMono-Regular,Consolas,monospace}',
    '.doc-meta strong{color:#9a3f25;font-weight:600}',
    'h1,h2,h3,h4{color:#1d1b18;font-weight:600;line-height:1.35;margin:1.3em 0 .5em}',
    'h1{font-size:1.5rem;border-bottom:1px solid #e4dccd;padding-bottom:8px}',
    'h2{font-size:1.22rem}',
    'h3{font-size:1.05rem}',
    'p{margin:.7em 0}',
    '.docx-align-center{text-align:center}.docx-align-right{text-align:right}.docx-align-justify{text-align:justify}',
    '.docx-list-item{padding-left:1.35em;text-indent:-.9em}',
    'blockquote{margin:12px 0;padding:10px 14px;border-left:3px solid #9a3f25;background:#f5efe4;color:#464038}',
    'pre{padding:12px 14px;background:#f4efe6;border:1px solid #ddd3c2;border-radius:6px;overflow:auto;font-size:.85rem}',
    'code{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:.9em}',
    '.table-scroll{overflow-x:auto;margin:14px 0}',
    'table{width:100%;border-collapse:collapse;font-size:.9rem}',
    'th,td{border:1px solid #d8cebd;padding:8px 10px;text-align:left;vertical-align:top}',
    'th{background:#f3ede2;font-weight:600}',
    '.docx-nested-table{margin:6px 0;font-size:.86rem}',
    '.pptx-deck-banner{display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;padding:8px 12px;margin-bottom:16px;border-radius:6px;background:#f4efe6;border:1px solid #ddd3c2;font-size:12px;color:#5a5349}',
    '.pptx-slide-card{border:1px solid #d8cebd;border-radius:8px;padding:20px 24px;margin-bottom:18px;background:#fff;aspect-ratio:var(--slide-ratio,1.778);min-height:240px;display:flex;flex-direction:column;justify-content:flex-start}',
    '.pptx-slide-card.is-hidden-slide{border-style:dashed;opacity:.82}',
    '.pptx-slide-head{display:flex;align-items:center;gap:10px;padding-bottom:10px;margin-bottom:12px;border-bottom:1px solid #ece4d6}',
    '.pptx-slide-num{font-size:12px;padding:2px 7px;border-radius:4px;background:#f3ede2;color:#9a3f25;font-weight:600}',
    '.pptx-slide-title{margin:0;font-size:1.1rem;flex:1}',
    '.pptx-hidden-badge{font-size:11px;padding:2px 6px;border-radius:4px;background:#f7e5d2;color:#a86416}',
    '.pptx-bullet-list{margin:0;padding-left:20px}',
    '.pptx-bullet{margin:4px 0}',
    '.pptx-lvl-1{margin-left:16px}.pptx-lvl-2{margin-left:32px}.pptx-lvl-3,.pptx-lvl-4{margin-left:44px}',
    '.pptx-empty-note{color:#7a7266;font-size:.9rem;font-style:italic}',
    '.pptx-notes{margin-top:auto;padding-top:10px;border-top:1px dashed #e2d8c7;font-size:.86rem;color:#5a5349}',
    '.pptx-notes summary{cursor:pointer;font-weight:600}',
    '.pptx-notes-body{margin-top:6px}',
    '@media (max-width:640px){.sheet,.sheet-docx{padding:22px 18px}.pptx-slide-card{aspect-ratio:auto}}',
    '@media print{body{background:#fff;padding:0}.sheet,.sheet-docx{box-shadow:none;border:none;max-width:none;padding:0}}',
    '</style>',
    '</head>',
    '<body>',
    `<article class="${sheetClass}">`,
    `<div class="doc-meta"><span><strong>${safeFmt}</strong> · ${safeFile}</span><span>FinDeck 内容视图（按 Ctrl+F 可全页检索）</span></div>`,
    options.bodyHtml,
    '</article>',
    '</body>',
    '</html>',
  ].join('\n');
}
