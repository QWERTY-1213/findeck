import type { MaterialHeading, PptxDeckMeta, PptxSlideRecord } from '../data/materialsTypes';
import type { LangMode } from '../data/types';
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
import {
  buildStandaloneOriginalHtml,
  formatPrettyJson,
  highlightSafeHtml,
  readTagEnd,
  type SafeHtmlHighlightResult,
  SANDBOX_SEARCH_HIGHLIGHT_STYLE,
  STANDALONE_STATIC_CSP,
} from './originalHtmlView';
import {
  findTextMatches,
  splitTextByQuery,
  type TextHighlightPart,
  type TextSearchMatch,
  type TextSearchSummary,
} from './textHighlight';
export {
  buildStandaloneOriginalHtml,
  findTextMatches,
  formatPrettyJson,
  highlightSafeHtml,
  type SafeHtmlHighlightResult,
  splitTextByQuery,
  STANDALONE_STATIC_CSP,
  type TextHighlightPart,
  type TextSearchMatch,
  type TextSearchSummary,
};

export interface RichPptxRenderResult {
  html: string;
  slides: PptxSlideRecord[];
  meta: PptxDeckMeta;
  headings: MaterialHeading[];
  plainText: string;
  warning?: string;
}

export interface RichDocxRenderResult {
  html: string;
  headings: MaterialHeading[];
  plainText: string;
  warning?: string;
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
  inflate?: InflateFn,
  lang: LangMode = 'zh'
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
        ? lang === 'en'
          ? 'No readable paragraphs detected in this DOCX (it may be image-only). The original file can still be downloaded.'
          : 'DOCX 未检测到可读正文段落（可能是纯图片排版），原文件仍可下载查看。'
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
  inflate?: InflateFn,
  lang: LangMode = 'zh'
): Promise<RichPptxRenderResult> {
  const parsed = await parsePptxBytes(bytes, inflate);
  const isEn = lang === 'en';
  const ratioSafe = Math.min(3.5, Math.max(0.5, parsed.meta.aspectRatio));
  const ratioCss = ratioSafe.toFixed(3);
  const cards: string[] = [];

  cards.push(
    isEn
      ? `<div class="pptx-deck-banner"><span>Slide Deck Reconstructed View · ${parsed.meta.slideCount} slides · Ratio ${escapeSafeHtml(parsed.meta.aspectLabel)}</span><span>Extracted text search (no image OCR)</span></div>`
      : `<div class="pptx-deck-banner"><span>幻灯片内容重建视图 · ${parsed.meta.slideCount} 页 · 比例 ${escapeSafeHtml(parsed.meta.aspectLabel)}</span><span>已提取文本内检索（不含图片 OCR）</span></div>`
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
        isEn
          ? '<p class="pptx-empty-note">No extracted text on this slide (may contain images, charts, or animations). Click Download above to view the full deck in PowerPoint / WPS.</p>'
          : '<p class="pptx-empty-note">本页无提取文本（可能为纯图片、图表或动画排版），请点击上方「下载原件」在 PowerPoint / WPS 中查看完整画面。</p>'
      );
    }

    const hiddenBadge = slide.hidden
      ? `<span class="pptx-hidden-badge">${isEn ? 'Hidden' : '已隐藏'}</span>`
      : '';

    const notesHtml = slide.notes
      ? `<details class="pptx-notes"><summary>${isEn ? 'Speaker Notes (Expand/Collapse)' : '讲者备注（展开/收起）'}</summary><div class="pptx-notes-body">${escapeSafeHtml(slide.notes).replace(/\n/g, '<br />')}</div></details>`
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

