import { resolveBilingualPair } from '../core/i18nPack';
import { splitTextByQuery } from '../core/textHighlight';
import type { LangMode } from '../data/types';

export function clearEl(node: Element): void {
  while (node.firstChild) {
    node.removeChild(node.firstChild);
  }
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  options?: {
    className?: string;
    text?: string;
    attrs?: Record<string, string>;
    children?: Array<Node | string | null | undefined>;
  }
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (options?.className) {
    node.className = options.className;
  }
  if (options?.text !== undefined) {
    node.textContent = options.text;
  }
  if (options?.attrs) {
    for (const [k, v] of Object.entries(options.attrs)) {
      node.setAttribute(k, v);
    }
  }
  if (options?.children) {
    for (const child of options.children) {
      if (child === null || child === undefined) continue;
      if (typeof child === 'string') {
        node.appendChild(document.createTextNode(child));
      } else {
        node.appendChild(child);
      }
    }
  }
  return node;
}

export function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs?: Record<string, string | number>,
  text?: string
): SVGElementTagNameMap[K] {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      node.setAttribute(k, String(v));
    }
  }
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

export function createChevronSvg(expanded: boolean): SVGSVGElement {
  const svg = svgEl('svg', {
    class: `chevron-icon${expanded ? ' is-open' : ''}`,
    viewBox: '0 0 12 12',
    width: 11,
    height: 11,
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': 1.7,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  });
  svg.appendChild(svgEl('polyline', { points: '4 2.5 8 6 4 9.5' }));
  return svg;
}

export function createSearchIconSvg(className = 'hub-search-icon'): SVGSVGElement {
  const svg = svgEl('svg', {
    class: className,
    viewBox: '0 0 20 20',
    width: 15,
    height: 15,
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': 1.8,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  });
  svg.appendChild(svgEl('circle', { cx: 9, cy: 9, r: 6 }));
  svg.appendChild(svgEl('line', { x1: 13.5, y1: 13.5, x2: 17.5, y2: 17.5 }));
  return svg;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function toZeroCopyBlobPart(bytes: Uint8Array): BlobPart {
  if (
    bytes.buffer instanceof ArrayBuffer &&
    bytes.byteOffset === 0 &&
    bytes.byteLength === bytes.buffer.byteLength
  ) {
    return bytes.buffer;
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

interface FinDeckAndroidBridgeLike {
  saveBase64File?: (base64: string, mimeType: string, fileName: string) => boolean;
}

export function triggerBlobPartsDownload(
  parts: readonly BlobPart[],
  mimeType: string,
  fileName: string,
  revokeDelayMs = 15_000
): void {
  const blob = new Blob(parts as BlobPart[], { type: mimeType });

  // Inside Capacitor Android WebView, standard `<a download href="blob:...">` is ignored;
  // route through our zero-permission MediaStore.Downloads bridge when present.
  const androidBridge =
    typeof window !== 'undefined'
      ? ((window as unknown as { FinDeckAndroidBridge?: FinDeckAndroidBridgeLike })
          .FinDeckAndroidBridge ?? null)
      : null;
  if (androidBridge && typeof androidBridge.saveBase64File === 'function' && typeof FileReader !== 'undefined') {
    const notifyExportError = (reason: string) => {
      try {
        if (typeof window.alert === 'function') {
          window.alert(reason);
        }
      } catch {
        // ignore restricted WebView alert error
      }
    };
    const MAX_NATIVE_EXPORT_BYTES = 20 * 1024 * 1024;
    if (blob.size > MAX_NATIVE_EXPORT_BYTES) {
      notifyExportError(`Export failed: ${fileName} exceeds the 20 MB Android export limit.`);
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => {
      notifyExportError(`Export failed: could not encode ${fileName} for saving.`);
    };
    reader.onloadend = () => {
      if (reader.error) return;
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      const base64 = commaIdx >= 0 ? result.slice(commaIdx + 1) : '';
      if (!base64) {
        notifyExportError(`Export failed: ${fileName} was empty.`);
        return;
      }
      try {
        const saved = androidBridge.saveBase64File?.(base64, mimeType, fileName);
        if (saved === false) {
          notifyExportError(`Export failed: could not write ${fileName} to device storage.`);
        }
      } catch {
        notifyExportError(`Export failed: Android storage bridge rejected ${fileName}.`);
      }
    };
    reader.readAsDataURL(blob);
    return;
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener noreferrer';
  document.body.appendChild(a);
  try {
    a.click();
  } finally {
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), revokeDelayMs);
  }
}

export function triggerBlobDownload(
  payload: Uint8Array | string,
  mimeType: string,
  fileName: string,
  revokeDelayMs = 15_000
): void {
  const part: BlobPart = typeof payload === 'string' ? payload : toZeroCopyBlobPart(payload);
  triggerBlobPartsDownload([part], mimeType, fileName, revokeDelayMs);
}

export function pickLangText(lang: LangMode, zh: string, en: string): string {
  if (lang === 'zh' || !en) return zh;
  if (lang === 'en') return en;
  return zh === en ? zh : `${zh} · ${en}`;
}

/**
 * Clean UI chrome label picker: keeps buttons, badges, tabs, and Hub directory chrome
 * crisp and single-language in 'bi' mode (reserving dual-language pairing for study content).
 */
export function pickUiText(lang: LangMode, zh: string, en: string): string {
  return lang === 'en' && en ? en : zh;
}

const CJK_ANY_RE = /[\u4e00-\u9fff]/;
const CJK_OR_FULLWIDTH_RE = /[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/;
const EN_WORD_RE = /[A-Za-z]{2,}/;

/** Bilingual messages are authored as "中文句末标点 / English"; only split at that exact boundary. */
const ZH_SENTENCE_END = '。！？；）」』';

function localizeDualSegment(lang: LangMode, seg: string): string {
  const trimmed = seg.trim();
  if (!trimmed || !CJK_ANY_RE.test(trimmed)) return seg;
  // Single forward O(n) scan over " / " occurrences (no repeated slice/join).
  let from = 0;
  while (from < trimmed.length) {
    const idx = trimmed.indexOf(' / ', from);
    if (idx < 0) break;
    from = idx + 3;
    if (idx === 0 || !ZH_SENTENCE_END.includes(trimmed[idx - 1])) continue;
    const left = trimmed.slice(0, idx).trim();
    const right = trimmed.slice(idx + 3).trim();
    if (
      CJK_ANY_RE.test(left) &&
      right.length >= 4 &&
      !CJK_OR_FULLWIDTH_RE.test(right) &&
      /^[A-Za-z0-9(["']/.test(right) &&
      EN_WORD_RE.test(right)
    ) {
      if (lang === 'en') return right;
      if (lang === 'zh') return left;
      return trimmed;
    }
  }
  return seg;
}

/**
 * Splits bilingual "中文提示。 / English message." strings thrown by pure-TS parsers
 * and adapters so EN mode renders pure English and ZH mode renders pure Chinese.
 * Linear-time O(n) scan immune to internal " / " slashes and ReDoS.
 */
export function localizeDualMessage(lang: LangMode, raw: string): string {
  if (!raw.includes('\n')) return localizeDualSegment(lang, raw);
  return raw
    .split('\n')
    .map((line) => localizeDualSegment(lang, line))
    .join('\n');
}

export function localizeErrorMessage(
  lang: LangMode,
  err: unknown,
  fallbackZh: string,
  fallbackEn: string
): string {
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : '';
  const trimmed = raw.trim();
  if (!trimmed) return pickUiText(lang, fallbackZh, fallbackEn);
  return localizeDualMessage(lang, trimmed);
}

/**
 * Safely appends plain text to container with <mark> highlights for matched query tokens (zero innerHTML).
 */
export function appendHighlightedText(
  container: HTMLElement,
  text: string,
  query: string,
  options?: { markClass?: string; startHitIndex?: number; maxHits?: number }
): number {
  const { parts, nextHitIndex } = splitTextByQuery(
    text,
    query,
    options?.startHitIndex ?? 0,
    options?.maxHits ?? 500
  );
  const cls = options?.markClass ?? 'hub-search-mark';
  for (const part of parts) {
    if (part.hit) {
      const attrs: Record<string, string> = {};
      if (part.hitIndex !== undefined) {
        attrs['data-hit-idx'] = String(part.hitIndex);
      }
      container.appendChild(el('mark', { className: cls, text: part.text, attrs }));
    } else {
      container.appendChild(document.createTextNode(part.text));
    }
  }
  return nextHitIndex;
}

export function createBiSpan(lang: LangMode, zh: string, en: string): HTMLElement {
  const wrap = el('span');
  const pair = resolveBilingualPair(lang, zh, en);
  wrap.appendChild(document.createTextNode(pair.primary));
  if (pair.secondary) {
    wrap.appendChild(el('span', { className: 'bilingual-secondary', text: pair.secondary }));
  }
  return wrap;
}

/**
 * Appends localized text directly to a block container (zero innerHTML).
 * - `zh`: Chinese only
 * - `en`: English (explicitEn -> L1 static pack -> fallback zh)
 * - `bi`: Chinese primary + subtle `.bilingual-secondary` English line below
 */
export function appendBilingualText(
  container: HTMLElement,
  lang: LangMode,
  zh: string,
  explicitEn?: string | null
): void {
  const pair = resolveBilingualPair(lang, zh, explicitEn);
  container.appendChild(document.createTextNode(pair.primary));
  if (pair.secondary) {
    container.appendChild(el('span', { className: 'bilingual-secondary', text: pair.secondary }));
  }
}

/**
 * Creates a block element (`h3`, `h4`, `p`, `div`, `strong`, `li`, `span`) with clean
 * ZH / EN / stacked Bilingual content.
 */
export function createBiBlock<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  lang: LangMode,
  zh: string,
  explicitEn?: string | null,
  options?: { className?: string; attrs?: Record<string, string>; prefix?: string }
): HTMLElementTagNameMap[K] {
  const node = el(tag, { className: options?.className, attrs: options?.attrs });
  const pair = resolveBilingualPair(lang, zh, explicitEn);
  const prefix = options?.prefix ?? '';
  node.appendChild(document.createTextNode(`${prefix}${pair.primary}`));
  if (pair.secondary) {
    node.appendChild(el('span', { className: 'bilingual-secondary', text: pair.secondary }));
  }
  return node;
}

export function appendPlainMultiline(container: HTMLElement, text: string): void {
  const lines = text.split(/\r?\n/);
  lines.forEach((line, idx) => {
    container.appendChild(document.createTextNode(line));
    if (idx < lines.length - 1) {
      container.appendChild(document.createElement('br'));
    }
  });
}

export function pulseHighlight(element: HTMLElement | null): void {
  if (!element) return;
  element.classList.remove('pulse-highlight');
  // Force reflow so consecutive jumps re-trigger highlight
  void element.offsetWidth;
  element.classList.add('pulse-highlight');
  window.setTimeout(() => {
    element.classList.remove('pulse-highlight');
  }, 1900);
}
