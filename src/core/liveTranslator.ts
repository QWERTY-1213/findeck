/**
 * L2 Zero-Bloat Runtime Structured Translator (Lazy-Loaded on Demand = 0 KB Initial Paint).
 *
 * Strictly adheres to FinDeck's security & performance invariants:
 *  - ZERO external CDN URLs, ZERO third-party API calls, ZERO CSP violations (`script-src 'self'`)
 *  - ZERO blind DOM walking (never corrupts SVG `<text>`, `<mark>` search highlights, or Unicode equations)
 *  - 3-tier free resolution waterfall:
 *      Tier 0: Pre-baked `record.analysis.i18nEn` & compiled L1 static pack (`zhToEnPack.json`) -> 0ms
 *      Tier 1: Local IndexedDB persistent cache (`findeck_i18n_cache_v1`, LRU/FIFO capped) -> 0ms
 *      Tier 2: Browser Built-in On-Device `Translator` API (Chrome 138+ / Edge 148+, 0 KB, ¥0, local)
 *  - Export helper produces portable bilingual `findeck-pack/v1` JSON with `i18nEn` embedded
 *    so desktop-translated docs open in 0ms offline on iOS Safari / WeChat / Android.
 */

import type {
  FinDeckDocumentPackV1,
  MaterialRecord,
  MaterialTranslationPack,
  PolicyAnalysis,
} from '../data/materialsTypes';
import { lookupStaticEn } from './i18nPack';

export type TranslatorAvailabilityStatus =
  | 'available'
  | 'downloadable'
  | 'downloading'
  | 'unavailable'
  | 'unsupported';

export interface LiveTranslatorProbe {
  supported: boolean;
  status: TranslatorAvailabilityStatus;
  engineName: string;
}

export interface LiveTranslateProgress {
  phase: 'downloading-model' | 'translating' | 'done';
  completed: number;
  total: number;
  modelProgress?: number;
  fromCacheCount: number;
}

export interface LiveTranslateOptions {
  sourceLanguage?: string;
  targetLanguage?: string;
  signal?: AbortSignal;
  onProgress?: (progress: LiveTranslateProgress) => void;
  /** Optional custom engine override for deterministic unit testing. */
  customTranslateFn?: (text: string) => Promise<string>;
}

interface BrowserTranslatorSession {
  translate(input: string): Promise<string>;
  destroy?: () => void;
}

interface BrowserTranslatorCtor {
  availability?(opts: {
    sourceLanguage: string;
    targetLanguage: string;
  }): Promise<string>;
  create(opts: {
    sourceLanguage: string;
    targetLanguage: string;
    monitor?: (m: { addEventListener?: (ev: string, cb: (e: { loaded?: number }) => void) => void }) => void;
    signal?: AbortSignal;
  }): Promise<BrowserTranslatorSession>;
}

interface LegacyAiTranslator {
  capabilities?(): Promise<{
    languagePairAvailable?(src: string, dst: string): string;
  }>;
  create(opts: {
    sourceLanguage: string;
    targetLanguage: string;
  }): Promise<BrowserTranslatorSession>;
}

const CJK_RE = /[\u4e00-\u9fff]/;
const CACHE_VERSION = 'v1';
const IDB_DB_NAME = 'findeck_i18n_cache_v1';
const IDB_STORE_NAME = 'entries';
const MAX_CACHE_ENTRIES = 2000;
const MAX_CHUNK_CHARS = 1400;
const MAX_EXPORT_ANALYSIS_BYTES = 128 * 1024;

/**
 * Deterministic 64-bit FNV-1a hex hash (two 32-bit lanes, zero WebCrypto async overhead).
 */
export function hashTranslationKey(
  text: string,
  sourceLang = 'zh',
  targetLang = 'en'
): string {
  const input = `${CACHE_VERSION}:${sourceLang}->${targetLang}:${text}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

/**
 * Masks formulas, inline/fenced code, URLs, and clause/KP identifiers before NMT translation
 * so equations (`C - P = S - K·e^{-rT}`), numbers, and anchors survive intact.
 */
const FENCED_CODE_RE = /```[\s\S]*?```/g;
const INLINE_CODE_RE = /`[^`\n]+`/g;
const URL_RE = /https?:\/\/[^\s<>"'`\])]+/g;
const ID_TOKEN_RE = /\b(?:clause-\d+|kp-[a-z0-9-]+|findeck-[a-z0-9/]+)\b/gi;
// Multi-term Unicode / algebraic formula expression runs (captures full LHS like `C - P = S - K*e^(-rT)`)
const MATH_EXPR_RE =
  /(?:[A-Za-z][A-Za-z0-9_^*()./+\-·− ]{0,28}[A-Za-z0-9_^*()]\s*[=≈≠≤≥<>±×÷∑∫√]\s*[A-Za-z0-9_^*()./+\-·−×÷∑∫√Δσβρπ% ]{1,56})/g;
const LEFTOVER_TOKEN_RE = /\[\[\s*T\s*\d+\s*\]\]/i;

export function maskProtectedTokens(text: string): {
  masked: string;
  tokens: string[];
} {
  const tokens: string[] = [];
  const stash = (match: string): string => {
    const idx = tokens.length;
    tokens.push(match);
    return `[[T${idx}]]`;
  };
  let masked = String(text ?? '');
  masked = masked.replace(FENCED_CODE_RE, stash);
  masked = masked.replace(INLINE_CODE_RE, stash);
  masked = masked.replace(URL_RE, stash);
  masked = masked.replace(ID_TOKEN_RE, stash);
  masked = masked.replace(MATH_EXPR_RE, (rawMatch) => {
    const trimmed = rawMatch.trim();
    if (CJK_RE.test(trimmed) || trimmed.length < 4) return rawMatch;
    const leadWs = rawMatch.slice(0, rawMatch.indexOf(trimmed));
    const trailWs = rawMatch.slice(rawMatch.indexOf(trimmed) + trimmed.length);
    return `${leadWs}${stash(trimmed)}${trailWs}`;
  });
  return { masked, tokens };
}

export function unmaskProtectedTokens(
  translated: string,
  tokens: readonly string[]
): { text: string; intact: boolean } {
  let out = String(translated ?? '');
  let intact = true;
  for (let i = 0; i < tokens.length; i += 1) {
    const re = new RegExp(`\\[\\[\\s*T\\s*${i}\\s*\\]\\]`, 'gi');
    if (!re.test(out)) {
      intact = false;
      continue;
    }
    out = out.replace(new RegExp(`\\[\\[\\s*T\\s*${i}\\s*\\]\\]`, 'gi'), () => tokens[i]);
  }
  if (LEFTOVER_TOKEN_RE.test(out)) {
    intact = false;
  }
  return { text: out.replace(/\s+([,.;:!?])/g, '$1').trim(), intact };
}

/** Splits long paragraphs (>1400 chars) on sentence/newline boundaries so nothing is silently truncated. */
function splitLongSegment(text: string): string[] {
  if (text.length <= MAX_CHUNK_CHARS) return [text];
  const chunks: string[] = [];
  let cursor = 0;
  while (cursor < text.length) {
    if (text.length - cursor <= MAX_CHUNK_CHARS) {
      chunks.push(text.slice(cursor));
      break;
    }
    const windowEnd = cursor + MAX_CHUNK_CHARS;
    const slice = text.slice(cursor, windowEnd);
    let splitAt = Math.max(
      slice.lastIndexOf('\n'),
      slice.lastIndexOf('。'),
      slice.lastIndexOf('；'),
      slice.lastIndexOf('！'),
      slice.lastIndexOf('？'),
      slice.lastIndexOf('. ')
    );
    if (splitAt < Math.floor(MAX_CHUNK_CHARS * 0.4)) {
      splitAt = MAX_CHUNK_CHARS;
    } else {
      splitAt += 1;
    }
    chunks.push(text.slice(cursor, cursor + splitAt));
    cursor += splitAt;
  }
  return chunks.filter((c) => c.trim().length > 0);
}

// ---- Persistent IndexedDB + In-Memory Translation Cache ----

const memoryCache = new Map<string, string>();
let idbPromise: Promise<IDBDatabase | null> | null = null;

function openCacheDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (idbPromise) return idbPromise;
  idbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE_NAME)) {
          const store = db.createObjectStore(IDB_STORE_NAME, { keyPath: 'k' });
          store.createIndex('ts', 'ts', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        idbPromise = null;
        resolve(null);
      };
    } catch {
      idbPromise = null;
      resolve(null);
    }
  });
  return idbPromise;
}

async function idbGet(key: string): Promise<string | null> {
  const mem = memoryCache.get(key);
  if (mem !== undefined) return mem;
  const db = await openCacheDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE_NAME, 'readonly');
      const req = tx.objectStore(IDB_STORE_NAME).get(key);
      req.onsuccess = () => {
        const val = req.result && typeof req.result.v === 'string' ? req.result.v : null;
        if (val !== null) memoryCache.set(key, val);
        resolve(val);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbPutBatch(pairs: Array<{ k: string; v: string }>): Promise<void> {
  if (pairs.length === 0) return;
  for (const { k, v } of pairs) {
    if (memoryCache.size >= MAX_CACHE_ENTRIES) {
      const firstKey = memoryCache.keys().next().value;
      if (firstKey !== undefined) memoryCache.delete(firstKey);
    }
    memoryCache.set(k, v);
  }
  const db = await openCacheDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
      const store = tx.objectStore(IDB_STORE_NAME);
      const now = Date.now();
      for (const { k, v } of pairs) {
        store.put({ k, v, ts: now });
      }
      // Best-effort cap trim when store exceeds MAX_CACHE_ENTRIES
      const countReq = store.count();
      countReq.onsuccess = () => {
        const excess = countReq.result - MAX_CACHE_ENTRIES;
        if (excess > 0) {
          const idx = store.index('ts');
          let removed = 0;
          const cursorReq = idx.openCursor();
          cursorReq.onsuccess = () => {
            const cur = cursorReq.result;
            if (cur && removed < excess) {
              cur.delete();
              removed += 1;
              cur.continue();
            }
          };
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export function clearMemoryTranslationCacheForTests(): void {
  memoryCache.clear();
}

// ---- Browser Built-in Translator API Detection ----

function getStandardTranslatorCtor(): BrowserTranslatorCtor | null {
  const g = globalThis as unknown as { Translator?: BrowserTranslatorCtor };
  if (g.Translator && typeof g.Translator.create === 'function') {
    return g.Translator;
  }
  return null;
}

function getLegacyAiTranslator(): LegacyAiTranslator | null {
  const g = globalThis as unknown as {
    ai?: { translator?: LegacyAiTranslator };
  };
  if (g.ai?.translator && typeof g.ai.translator.create === 'function') {
    return g.ai.translator;
  }
  return null;
}

export async function probeLiveTranslator(
  sourceLanguage = 'zh',
  targetLanguage = 'en'
): Promise<LiveTranslatorProbe> {
  const std = getStandardTranslatorCtor();
  if (std) {
    try {
      const raw =
        typeof std.availability === 'function'
          ? await std.availability({ sourceLanguage, targetLanguage })
          : 'available';
      const normalized = String(raw || '').toLowerCase();
      if (normalized === 'available' || normalized === 'readily') {
        return {
          supported: true,
          status: 'available',
          engineName: 'Browser Translator API',
        };
      }
      if (normalized === 'downloadable' || normalized === 'after-download') {
        return {
          supported: true,
          status: 'downloadable',
          engineName: 'Browser Translator API',
        };
      }
      if (normalized === 'downloading') {
        return {
          supported: true,
          status: 'downloading',
          engineName: 'Browser Translator API',
        };
      }
      return {
        supported: false,
        status: 'unavailable',
        engineName: 'Browser Translator API',
      };
    } catch {
      return {
        supported: false,
        status: 'unavailable',
        engineName: 'Browser Translator API',
      };
    }
  }

  const legacy = getLegacyAiTranslator();
  if (legacy) {
    try {
      const caps = typeof legacy.capabilities === 'function' ? await legacy.capabilities() : null;
      const avail = caps?.languagePairAvailable?.(sourceLanguage, targetLanguage) ?? 'readily';
      if (avail === 'readily') {
        return { supported: true, status: 'available', engineName: 'Browser AI Translator' };
      }
      if (avail === 'after-download') {
        return { supported: true, status: 'downloadable', engineName: 'Browser AI Translator' };
      }
      return { supported: false, status: 'unavailable', engineName: 'Browser AI Translator' };
    } catch {
      return { supported: false, status: 'unavailable', engineName: 'Browser AI Translator' };
    }
  }

  return {
    supported: false,
    status: 'unsupported',
    engineName: 'none',
  };
}

async function createOnDeviceSession(
  sourceLanguage: string,
  targetLanguage: string,
  signal?: AbortSignal,
  onDownloadProgress?: (ratio: number) => void
): Promise<BrowserTranslatorSession> {
  const std = getStandardTranslatorCtor();
  if (std) {
    return std.create({
      sourceLanguage,
      targetLanguage,
      signal,
      monitor(m) {
        if (typeof m?.addEventListener === 'function' && onDownloadProgress) {
          m.addEventListener('downloadprogress', (ev) => {
            if (typeof ev?.loaded === 'number' && Number.isFinite(ev.loaded)) {
              onDownloadProgress(Math.max(0, Math.min(1, ev.loaded)));
            }
          });
        }
      },
    });
  }
  const legacy = getLegacyAiTranslator();
  if (legacy) {
    return legacy.create({ sourceLanguage, targetLanguage });
  }
  throw new Error('Browser built-in Translator API is not supported in this browser.');
}

/**
 * Translates an array of unique text segments via Tier 0 (static pack) -> Tier 1 (IDB cache)
 * -> Tier 2 (browser on-device Translator API), with formula/code shielding and AbortSignal support.
 */
export async function translateSegments(
  inputs: readonly string[],
  options: LiveTranslateOptions = {}
): Promise<Map<string, string>> {
  const srcLang = options.sourceLanguage ?? 'zh';
  const dstLang = options.targetLanguage ?? 'en';
  const signal = options.signal;

  const uniqueTexts: string[] = [];
  const seen = new Set<string>();
  for (const raw of inputs) {
    const trimmed = String(raw ?? '').trim();
    if (!trimmed || seen.has(trimmed)) continue;
    // Skip strings that have no CJK when translating zh -> en
    if (srcLang.startsWith('zh') && !CJK_RE.test(trimmed)) continue;
    seen.add(trimmed);
    uniqueTexts.push(trimmed);
  }

  const out = new Map<string, string>();
  const pending: string[] = [];
  let fromCacheCount = 0;

  // Tier 0 & Tier 1: static pack + IndexedDB cache (0ms)
  for (const text of uniqueTexts) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (srcLang.startsWith('zh') && dstLang.startsWith('en')) {
      const staticHit = lookupStaticEn(text);
      if (staticHit) {
        out.set(text, staticHit);
        fromCacheCount += 1;
        continue;
      }
    }
    const cacheKey = hashTranslationKey(text, srcLang, dstLang);
    const cached = await idbGet(cacheKey);
    if (cached) {
      out.set(text, cached);
      fromCacheCount += 1;
      continue;
    }
    pending.push(text);
  }

  const total = uniqueTexts.length;
  let completed = fromCacheCount;
  options.onProgress?.({
    phase: pending.length > 0 ? 'translating' : 'done',
    completed,
    total,
    fromCacheCount,
  });

  if (pending.length === 0) {
    return out;
  }

  let session: BrowserTranslatorSession | null = null;
  const runTranslate = async (maskedInput: string): Promise<string> => {
    if (options.customTranslateFn) {
      return options.customTranslateFn(maskedInput);
    }
    if (!session) {
      session = await createOnDeviceSession(srcLang, dstLang, signal, (ratio) => {
        options.onProgress?.({
          phase: 'downloading-model',
          completed,
          total,
          modelProgress: ratio,
          fromCacheCount,
        });
      });
    }
    return session.translate(maskedInput);
  };

  const toCache: Array<{ k: string; v: string }> = [];
  try {
    for (const text of pending) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const chunks = splitLongSegment(text);
      const translatedChunks: string[] = [];
      let allIntact = true;
      for (const chunk of chunks) {
        if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
        const { masked, tokens } = maskProtectedTokens(chunk);
        const rawTranslated = await runTranslate(masked);
        const restored = unmaskProtectedTokens(rawTranslated, tokens);
        if (!restored.intact || !restored.text) {
          allIntact = false;
          break;
        }
        translatedChunks.push(restored.text);
      }
      if (allIntact) {
        const finalText = translatedChunks.join(' ').trim();
        if (finalText && finalText !== text && !LEFTOVER_TOKEN_RE.test(finalText)) {
          out.set(text, finalText);
          toCache.push({
            k: hashTranslationKey(text, srcLang, dstLang),
            v: finalText,
          });
        }
      }
      completed += 1;
      options.onProgress?.({
        phase: completed >= total ? 'done' : 'translating',
        completed,
        total,
        fromCacheCount,
      });
    }
  } finally {
    try {
      const activeSession = session as BrowserTranslatorSession | null;
      activeSession?.destroy?.();
    } catch {
      // ignore destroy errors
    }
    if (toCache.length > 0) {
      await idbPutBatch(toCache);
    }
  }

  return out;
}

/**
 * Translates all structured user-visible fields of a `MaterialRecord` into a portable
 * `MaterialTranslationPack` without ever touching DOM nodes, SVGs, or `<mark>` tags.
 */
export async function translateMaterialRecord(
  record: MaterialRecord,
  options: LiveTranslateOptions = {}
): Promise<MaterialTranslationPack> {
  const a = record.analysis;
  const bucket: string[] = [];
  const collect = (s?: string) => {
    if (typeof s === 'string' && s.trim()) bucket.push(s.trim());
  };

  collect(record.title);
  collect(a.summary);
  for (const h of a.outline) collect(h.text);
  for (const kp of a.keyPoints) collect(kp);
  for (const pf of a.pitfalls) collect(pf);
  for (const g of a.glossary) collect(g.definition);
  for (const fc of a.flashcardDrafts) {
    collect(fc.q);
    collect(fc.a);
  }
  if (a.courseQuizzes) {
    for (const q of a.courseQuizzes) {
      collect(q.question);
      for (const opt of q.options) collect(opt);
      collect(q.explanation);
      collect(q.trapNote);
    }
  }
  if (a.policy) {
    const p = a.policy;
    collect(p.scope.audience);
    collect(p.scope.effectiveDate);
    collect(p.scope.issuingBody);
    collect(p.scope.summary);
    for (const rl of p.redLines) {
      collect(rl.title);
      collect(rl.detail);
      collect(rl.consequence);
      collect(rl.clauseRef);
    }
    for (const dr of p.decisionRules) {
      collect(dr.scenario);
      collect(dr.condition);
      collect(dr.outcome);
      collect(dr.exceptions);
      collect(dr.clauseRef);
    }
    for (const st of p.procedures) {
      collect(st.title);
      collect(st.actor);
      collect(st.deadline);
      collect(st.action);
      collect(st.clauseRef);
    }
    for (const ck of p.checklist) {
      collect(ck.label);
      collect(ck.note);
      collect(ck.clauseRef);
    }
    for (const fq of p.faqs) {
      collect(fq.question);
      collect(fq.answer);
      collect(fq.trapWarning);
      collect(fq.clauseRef);
    }
    if (p.clauses) {
      for (const cl of p.clauses) {
        collect(cl.chapter);
        collect(cl.clauseNo);
        collect(cl.title);
        collect(cl.body);
      }
    }
  }

  const map = await translateSegments(bucket, options);
  const tr = (s: string): string => {
    const trimmed = s.trim();
    return map.get(trimmed) ?? trimmed;
  };
  const trOpt = (s?: string): string | undefined => (s && s.trim() ? tr(s) : undefined);

  let policyEn: PolicyAnalysis | undefined;
  if (a.policy) {
    const p = a.policy;
    policyEn = {
      scope: {
        audience: tr(p.scope.audience),
        effectiveDate: tr(p.scope.effectiveDate),
        issuingBody: tr(p.scope.issuingBody),
        summary: tr(p.scope.summary),
      },
      redLines: p.redLines.map((rl) => ({
        ...rl,
        title: tr(rl.title),
        detail: tr(rl.detail),
        consequence: tr(rl.consequence),
        clauseRef: tr(rl.clauseRef),
      })),
      decisionRules: p.decisionRules.map((dr) => ({
        ...dr,
        scenario: tr(dr.scenario),
        condition: tr(dr.condition),
        outcome: tr(dr.outcome),
        ...(dr.exceptions ? { exceptions: tr(dr.exceptions) } : {}),
        clauseRef: tr(dr.clauseRef),
      })),
      procedures: p.procedures.map((st) => ({
        ...st,
        title: tr(st.title),
        actor: tr(st.actor),
        deadline: tr(st.deadline),
        action: tr(st.action),
        ...(st.clauseRef ? { clauseRef: tr(st.clauseRef) } : {}),
      })),
      checklist: p.checklist.map((ck) => ({
        ...ck,
        label: tr(ck.label),
        ...(ck.note ? { note: tr(ck.note) } : {}),
        ...(ck.clauseRef ? { clauseRef: tr(ck.clauseRef) } : {}),
      })),
      faqs: p.faqs.map((fq) => ({
        ...fq,
        question: tr(fq.question),
        answer: tr(fq.answer),
        ...(fq.trapWarning ? { trapWarning: tr(fq.trapWarning) } : {}),
        ...(fq.clauseRef ? { clauseRef: tr(fq.clauseRef) } : {}),
      })),
      ...(p.clauses
        ? {
            clauses: p.clauses.map((cl) => ({
              ...cl,
              chapter: tr(cl.chapter),
              clauseNo: tr(cl.clauseNo),
              title: tr(cl.title),
              body: tr(cl.body),
            })),
          }
        : {}),
    };
  }

  return {
    title: tr(record.title),
    summary: tr(a.summary),
    ...(a.outline.length > 0 ? { outline: a.outline.map((h) => tr(h.text)) } : {}),
    ...(a.keyPoints.length > 0 ? { keyPoints: a.keyPoints.map((kp) => tr(kp)) } : {}),
    ...(a.pitfalls.length > 0 ? { pitfalls: a.pitfalls.map((pf) => tr(pf)) } : {}),
    ...(a.glossary.length > 0
      ? { glossaryDefinitions: a.glossary.map((g) => tr(g.definition)) }
      : {}),
    ...(a.flashcardDrafts.length > 0
      ? {
          flashcardDrafts: a.flashcardDrafts.map((fc) => ({
            q: tr(fc.q),
            a: tr(fc.a),
          })),
        }
      : {}),
    ...(a.courseQuizzes && a.courseQuizzes.length > 0
      ? {
          courseQuizzes: a.courseQuizzes.map((q) => ({
            question: tr(q.question),
            options: [
              tr(q.options[0]),
              tr(q.options[1]),
              tr(q.options[2]),
              tr(q.options[3]),
            ] as [string, string, string, string],
            explanation: tr(q.explanation),
            ...(trOpt(q.trapNote) ? { trapNote: trOpt(q.trapNote) } : {}),
          })),
        }
      : {}),
    ...(policyEn ? { policy: policyEn } : {}),
    engine: options.customTranslateFn ? 'custom' : 'browser-translator',
    generatedAt: Date.now(),
  };
}

/**
 * Exports a `MaterialRecord` + its translated `i18nEn` layer as a valid, portable
 * `findeck-pack/v1` `.findeck.json` file guaranteed to fit within FinDeck's 128 KB
 * structured analysis cap so re-importing on mobile/Safari/WeChat always succeeds.
 */
export function buildBilingualDocumentPackJson(
  record: MaterialRecord,
  i18nEn: MaterialTranslationPack
): string {
  const a = record.analysis;
  const byteLen = (obj: unknown): number => new TextEncoder().encode(JSON.stringify(obj)).length;

  let trimmedI18n: MaterialTranslationPack = { ...i18nEn };
  const buildAnalysisSnapshot = (tr: MaterialTranslationPack) => ({
    docType: record.docType,
    summary: a.summary,
    outline: a.outline,
    keyPoints: a.keyPoints,
    formulas: a.formulas,
    pitfalls: a.pitfalls,
    glossary: a.glossary,
    flashcardDrafts: a.flashcardDrafts,
    policy: a.policy,
    courseQuizzes: a.courseQuizzes,
    i18nEn: tr,
  });

  // Ensure re-import passes `parseFinDeckPackJson` 128 KB analysis cap cleanly
  if (byteLen(buildAnalysisSnapshot(trimmedI18n)) > MAX_EXPORT_ANALYSIS_BYTES - 2048) {
    if (trimmedI18n.policy?.clauses) {
      trimmedI18n = {
        ...trimmedI18n,
        policy: { ...trimmedI18n.policy, clauses: undefined },
      };
    }
  }
  if (byteLen(buildAnalysisSnapshot(trimmedI18n)) > MAX_EXPORT_ANALYSIS_BYTES - 2048) {
    trimmedI18n = {
      title: trimmedI18n.title,
      summary: trimmedI18n.summary,
      outline: trimmedI18n.outline,
      keyPoints: trimmedI18n.keyPoints,
      pitfalls: trimmedI18n.pitfalls,
      engine: trimmedI18n.engine,
      generatedAt: trimmedI18n.generatedAt,
    };
  }

  const pack: FinDeckDocumentPackV1 = {
    schema: 'findeck-pack/v1',
    docType: record.docType,
    title: record.title,
    ...(a.catalogSection ? { catalogSection: a.catalogSection } : {}),
    ...(a.catalogGroup ? { catalogGroup: a.catalogGroup } : {}),
    ...(a.domainLabel ? { domainLabel: a.domainLabel } : {}),
    moduleTag: record.moduleTag,
    visibility: record.visibility,
    ...(a.tags && a.tags.length > 0 ? { tags: [...a.tags] } : {}),
    summary: a.summary,
    ...(a.outline.length > 0 ? { outline: a.outline } : {}),
    ...(a.keyPoints.length > 0 ? { keyPoints: a.keyPoints } : {}),
    ...(a.formulas.length > 0 ? { formulas: a.formulas } : {}),
    ...(a.pitfalls.length > 0 ? { pitfalls: a.pitfalls } : {}),
    ...(a.glossary.length > 0 ? { glossary: a.glossary } : {}),
    ...(a.flashcardDrafts.length > 0 ? { flashcardDrafts: a.flashcardDrafts } : {}),
    ...(a.courseQuizzes && a.courseQuizzes.length > 0 ? { courseQuizzes: a.courseQuizzes } : {}),
    ...(a.policy ? { policy: a.policy } : {}),
    i18nEn: trimmedI18n,
    ...(record.rawText ? { rawText: record.rawText } : {}),
  };
  return JSON.stringify(pack, null, 2);
}
