import type { MaterialHeading } from '../data/materialsTypes';

export interface RenderedMarkdownResult {
  html: string;
  headings: MaterialHeading[];
}

const MAX_MARKDOWN_RENDER_CHARS = 200_000;

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function detectClauseAnchorFromHeading(plainText: string): string | null {
  const zhMatch = /^第\s*([一二三四五六七八九十百零〇\d]+)\s*条/.exec(plainText);
  if (zhMatch) {
    const raw = zhMatch[1];
    if (/^\d+$/.test(raw)) {
      const n = Number.parseInt(raw, 10);
      if (Number.isFinite(n) && n > 0) return `clause-${pad2(n)}`;
    } else {
      const digits: Record<string, number> = {
        零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9,
      };
      let sec = 0;
      let num = 0;
      for (let k = 0; k < raw.length; k += 1) {
        const ch = raw[k];
        if (ch in digits) num = digits[ch];
        else if (ch === '十') { sec += (num === 0 ? 1 : num) * 10; num = 0; }
        else if (ch === '百') { sec += (num === 0 ? 1 : num) * 100; num = 0; }
        else return null;
      }
      const total = sec + num;
      if (total > 0) return `clause-${pad2(total)}`;
    }
  }
  const enMatch = /^(?:Article|Section)\s+(\d+)/i.exec(plainText);
  if (enMatch) {
    const n = Number.parseInt(enMatch[1], 10);
    if (Number.isFinite(n) && n > 0) return `clause-${pad2(n)}`;
  }
  return null;
}

/**
 * Linear-time O(n) Markdown link parser avoiding quadratic regex backtracking on repeated '['.
 */
function replaceMarkdownLinksLinear(
  text: string,
  putSlot: (html: string) => string
): string {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const openBracket = text.indexOf('[', i);
    if (openBracket < 0) {
      out += text.slice(i);
      break;
    }
    const closeBracket = text.indexOf(']', openBracket + 1);
    if (closeBracket < 0) {
      // No remaining ']' anywhere in text -> guaranteed O(n) termination
      out += text.slice(i);
      break;
    }
    // If another '[' appears inside label, advance directly to that inner '['
    const nestedOpen = text.indexOf('[', openBracket + 1);
    if (nestedOpen > -1 && nestedOpen < closeBracket) {
      out += text.slice(i, nestedOpen);
      i = nestedOpen;
      continue;
    }
    if (text[closeBracket + 1] !== '(') {
      out += text.slice(i, closeBracket + 1);
      i = closeBracket + 1;
      continue;
    }
    const closeParen = text.indexOf(')', closeBracket + 2);
    if (closeParen < 0) {
      // No remaining ')' anywhere in text -> guaranteed O(n) termination even on '[a]('.repeat(N)
      out += text.slice(i);
      break;
    }
    const label = text.slice(openBracket + 1, closeBracket);
    const href = text.slice(closeBracket + 2, closeParen);
    out += text.slice(i, openBracket);
    const safeUrl = sanitizeSafeHref(href.replace(/&amp;/g, '&'));
    if (!safeUrl) {
      out += label;
    } else {
      const isExternal = /^https?:\/\//i.test(safeUrl);
      const extra = isExternal ? ' target="_blank" rel="noopener noreferrer"' : '';
      out += putSlot(`<a href="${escapeSafeHtml(safeUrl)}"${extra}>${label}</a>`);
    }
    i = closeParen + 1;
  }
  return out;
}

export function escapeSafeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function slugifyHeading(text: string, index: number): string {
  // ES2015-safe ASCII + CJK slug (avoids ES2018 Unicode property escapes for Mini Program parity)
  const cleaned = text
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 48);
  return cleaned ? `sec-${index + 1}-${cleaned}` : `sec-${index + 1}`;
}

function sanitizeSafeHref(rawHref: string): string | null {
  const trimmed = rawHref.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  if (trimmed.startsWith('#') && /^#[A-Za-z0-9_-]+$/.test(trimmed)) {
    return trimmed;
  }
  return null;
}

function formatInlineMarkdown(raw: string): string {
  // Strip NUL bytes up front so placeholder tokens can never collide with user text
  const sanitizedInput = raw.replace(/\u0000/g, '');
  const slots: string[] = [];
  const putSlot = (html: string): string => {
    const idx = slots.length;
    slots.push(html);
    return `\u0000SLOT${idx}\u0000`;
  };

  // 1. Protect inline code spans first
  let text = sanitizedInput.replace(/`([^`]+)`/g, (_m, code: string) =>
    putSlot(`<code>${escapeSafeHtml(code)}</code>`)
  );

  // 2. Escape all remaining raw HTML
  text = escapeSafeHtml(text);

  // 3. Protect safe links BEFORE emphasis rules using linear-time scanner
  text = replaceMarkdownLinksLinear(text, putSlot);

  // 4. Strong & emphasis (ES2015-safe, zero lookbehind)
  text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  text = text.replace(/__([^_]+)__/g, '<strong>$1</strong>');
  text = text.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');

  // 5. Restore protected slots
  text = text.replace(/\u0000SLOT(\d+)\u0000/g, (_m, idxStr: string) => {
    const slot = slots[Number(idxStr)];
    return slot ?? '';
  });

  return text;
}

function isTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|')) return false;
  const cells = trimmed.replace(/^\|/, '').replace(/\|$/, '').split('|');
  return cells.length >= 2 && cells.every((c) => /^:?-+:?$/.test(c.trim()));
}

function splitTableCells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());
}

/**
 * Pure, XSS-safe, ES2015-compatible Markdown-to-HTML renderer (0 deps, 0 browser globals).
 */
export function renderSafeMarkdown(rawMarkdown: string): RenderedMarkdownResult {
  const normalized = rawMarkdown
    .slice(0, MAX_MARKDOWN_RENDER_CHARS)
    .replace(/^\uFEFF/, '')
    .replace(/\u0000/g, '')
    .replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const headings: MaterialHeading[] = [];
  const seenAnchors = new Set<string>();
  const blocks: string[] = [];

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block
    if (/^```/.test(trimmed)) {
      const langTag = trimmed.slice(3).trim().replace(/[^A-Za-z0-9_+-]/g, '');
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !/^```/.test(lines[i].trim())) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      const cls = langTag ? ` class="lang-${escapeSafeHtml(langTag)}"` : '';
      blocks.push(`<pre class="md-code-block"><code${cls}>${escapeSafeHtml(codeLines.join('\n'))}</code></pre>`);
      continue;
    }

    // Horizontal rule
    if (/^(?:---+|\*\*\*+|___+)$/.test(trimmed)) {
      blocks.push('<hr class="md-hr" />');
      i += 1;
      continue;
    }

    // ATX Headings (# .. ####)
    const headingMatch = /^(#{1,6})\s+(.+?)\s*#*$/.exec(trimmed);
    if (headingMatch) {
      const rawLevel = headingMatch[1].length;
      const level = Math.min(4, Math.max(1, rawLevel)) as 1 | 2 | 3 | 4;
      const plainText = headingMatch[2].replace(/[*_`~]/g, '').trim();
      const baseAnchor = detectClauseAnchorFromHeading(plainText) ?? slugifyHeading(plainText, headings.length);
      let anchor = baseAnchor;
      let suffix = 2;
      while (seenAnchors.has(anchor)) {
        anchor = `${baseAnchor}-${suffix}`;
        suffix += 1;
      }
      seenAnchors.add(anchor);
      headings.push({ level, text: plainText, anchor });
      blocks.push(
        `<h${level} id="${escapeSafeHtml(anchor)}" class="md-h md-h${level}">${formatInlineMarkdown(headingMatch[2])}</h${level}>`
      );
      i += 1;
      continue;
    }

    // GFM Table
    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      isTableSeparatorLine(lines[i + 1])
    ) {
      const headers = splitTableCells(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes('|') && lines[i].trim().length > 0) {
        rows.push(splitTableCells(lines[i]));
        i += 1;
      }
      const thead = `<thead><tr>${headers
        .map((h) => `<th>${formatInlineMarkdown(h)}</th>`)
        .join('')}</tr></thead>`;
      const tbody = `<tbody>${rows
        .map(
          (r) =>
            `<tr>${headers
              .map((_, colIdx) => `<td>${formatInlineMarkdown(r[colIdx] ?? '')}</td>`)
              .join('')}</tr>`
        )
        .join('')}</tbody>`;
      blocks.push(`<div class="table-scroll"><table class="broadsheet-table">${thead}${tbody}</table></div>`);
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push(
        `<blockquote class="md-blockquote">${quoteLines
          .map((q) => formatInlineMarkdown(q))
          .join('<br />')}</blockquote>`
      );
      continue;
    }

    // Unordered list
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*+]\s+/, '').trim());
        i += 1;
      }
      blocks.push(
        `<ul class="md-list">${items
          .map((item) => `<li>${formatInlineMarkdown(item)}</li>`)
          .join('')}</ul>`
      );
      continue;
    }

    // Ordered list
    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+[.)]\s+/, '').trim());
        i += 1;
      }
      blocks.push(
        `<ol class="md-list">${items
          .map((item) => `<li>${formatInlineMarkdown(item)}</li>`)
          .join('')}</ol>`
      );
      continue;
    }

    // Paragraph
    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i].trim();
      if (
        !cur ||
        /^```/.test(cur) ||
        /^#{1,6}\s+/.test(cur) ||
        cur.startsWith('>') ||
        /^[-*+]\s+/.test(cur) ||
        /^\d+[.)]\s+/.test(cur) ||
        /^(?:---+|\*\*\*+|___+)$/.test(cur) ||
        (cur.includes('|') && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1]))
      ) {
        break;
      }
      paraLines.push(cur);
      i += 1;
    }
    if (paraLines.length > 0) {
      blocks.push(`<p class="md-p">${paraLines.map((p) => formatInlineMarkdown(p)).join('<br />')}</p>`);
    } else {
      i += 1;
    }
  }

  return {
    html: blocks.join('\n'),
    headings,
  };
}
