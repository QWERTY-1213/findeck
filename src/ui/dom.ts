import { splitTextByQuery } from '../core/originalViewer';
import type { LangMode } from '../data/types';

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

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
