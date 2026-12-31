/**
 * Pure-TS Linear-Time Text Matching & Highlighting Helpers
 *
 * Invariants (Mini Program & Pure Node portable):
 *   - 0 DOM / 0 browser globals / ES2015-safe regexes
 *   - Decoupled from heavy DOCX/PPTX/OOXML/HTML parsers so UI helpers stay tiny
 */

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

export interface TextInterval {
  start: number;
  end: number;
}

export const MAX_HIGHLIGHT_HITS_DEFAULT = 500;

export function normalizeForMatch(raw: string): string {
  return raw.replace(/\u00a0/g, ' ').toLowerCase();
}

/**
 * Case-folds text while building a 1:1 map back to original UTF-16 code unit offsets,
 * so length-expanding Unicode lowercase mappings (e.g. U+0130 `İ` -> `i\u0307`) never
 * drift highlight slice boundaries.
 */
export function buildCaseFoldedWithMap(raw: string): {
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

export function tokenizeQuery(query: string): string[] {
  const cleaned = normalizeForMatch(query).trim();
  if (!cleaned) return [];
  const rawTokens = cleaned.split(/\s+/).filter(Boolean);
  const unique = Array.from(new Set(rawTokens));
  unique.sort((a, b) => b.length - a.length);
  return unique.slice(0, 12);
}

/**
 * Finds and merges all non-overlapping match intervals across multi-token queries in linear time.
 */
export function findMergedTokenIntervals(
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
