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

export function triggerBlobPartsDownload(
  parts: readonly BlobPart[],
  mimeType: string,
  fileName: string,
  revokeDelayMs = 15_000
): void {
  const blob = new Blob(parts as BlobPart[], { type: mimeType });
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
  if (lang === 'zh') return zh;
  if (lang === 'en') return en;
  return zh === en ? zh : `${zh} · ${en}`;
}

/**
 * Clean UI chrome label picker: keeps buttons, badges, tabs, and Hub directory chrome
 * crisp and single-language in 'bi' mode (reserving dual-language pairing for study content).
 */
export function pickUiText(lang: LangMode, zh: string, en: string): string {
  return lang === 'en' ? en : zh;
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
  if (lang === 'zh') {
    wrap.textContent = zh;
    return wrap;
  }
  if (lang === 'en') {
    wrap.textContent = en;
    return wrap;
  }
  wrap.appendChild(document.createTextNode(zh));
  if (en && en !== zh) {
    wrap.appendChild(el('span', { className: 'bilingual-secondary', text: en }));
  }
  return wrap;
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
