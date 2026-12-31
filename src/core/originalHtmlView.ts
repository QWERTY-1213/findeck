import { escapeSafeHtml } from './markdown';
import type { LangMode } from '../data/types';
import { findMergedTokenIntervals, MAX_HIGHLIGHT_HITS_DEFAULT, tokenizeQuery } from './textHighlight';

/**
 * Strict static-sheet CSP for zero-script, zero-image standalone blob previews (DOCX / PPTX / MD).
 * Note: HTTP `frame-ancestors 'none'` is enforced strictly on Edge/Worker HTTP responses rather than <meta>.
 */
export const STANDALONE_STATIC_CSP =
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src \'none\'; base-uri \'none\'; form-action \'none\';">';

export interface SafeHtmlHighlightResult {
  html: string;
  count: number;
  truncated: boolean;
}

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

export const SANDBOX_SEARCH_HIGHLIGHT_STYLE =
  '<style>mark.doc-search-hit{background:#fde047 !important;color:#181612 !important;padding:0 2px !important;border-radius:2px !important;box-shadow:0 0 0 1px rgba(154,63,37,.45) !important;}</style>';

export function decodeEntitiesPreservingNbsp(str: string): string {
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

export function readTagEnd(html: string, startLt: number, allowMultilineQuotes = true): number {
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
  lang?: LangMode;
}): string {
  const safeTitle = escapeSafeHtml(options.title);
  const safeFile = escapeSafeHtml(options.fileName);
  const safeFmt = escapeSafeHtml(options.formatLabel);
  const sheetClass = options.isDocxSheet ? 'sheet sheet-docx' : 'sheet';
  const isEn = options.lang === 'en';
  const htmlLang = isEn ? 'en' : 'zh-CN';
  const metaRight = isEn
    ? 'FinDeck Content View (Press Ctrl+F to search)'
    : 'FinDeck 内容视图（按 Ctrl+F 可全页检索）';

  return [
    '<!doctype html>',
    `<html lang="${htmlLang}">`,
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
    `<div class="doc-meta"><span><strong>${safeFmt}</strong> · ${safeFile}</span><span>${metaRight}</span></div>`,
    options.bodyHtml,
    '</article>',
    '</body>',
    '</html>',
  ].join('\n');
}

