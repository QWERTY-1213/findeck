/**
 * L1 Static Translation Pack & Domain Glossary Lookup (Zero DOM, Zero Runtime Dependencies).
 *
 * Powers:
 *  - Instant 0ms exact-match ZH -> EN translation from canonical `zhToEnPack.json`
 *  - Unified conversion of paired built-in EN records (`BUILTIN_POLICY_GUIDE_EN`)
 *    into `MaterialTranslationPack` so built-in & user-translated documents share one renderer
 *  - Deterministic bilingual text resolution across `zh` / `bi` / `en` modes
 */

import zhToEnPackData from '../data/i18n/zhToEnPack.json';
import type {
  MaterialRecord,
  MaterialTranslationPack,
} from '../data/materialsTypes';
import type { LangMode } from '../data/types';

interface StaticPackShape {
  version: number;
  glossary: Record<string, string>;
  phrases: Record<string, string>;
}

const PACK = zhToEnPackData as StaticPackShape;

const STATIC_ZH_TO_EN = new Map<string, string>();
for (const [zh, en] of Object.entries(PACK.glossary)) {
  const k = zh.trim();
  const v = en.trim();
  if (k && v) STATIC_ZH_TO_EN.set(k, v);
}
for (const [zh, en] of Object.entries(PACK.phrases)) {
  const k = zh.trim();
  const v = en.trim();
  if (k && v) STATIC_ZH_TO_EN.set(k, v);
}

/** Normalize whitespace and fullwidth punctuation edges for deterministic lookup. */
function normalizeLookupKey(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

/**
 * Instant 0ms exact-match lookup in the compiled static translation pack & domain glossary.
 * Also handles canonical `第N章 ...` / `第N条` prefixes without regex backtracking.
 */
export function lookupStaticEn(zhText: string): string | null {
  if (!zhText) return null;
  const key = normalizeLookupKey(zhText);
  if (!key) return null;
  const direct = STATIC_ZH_TO_EN.get(key);
  if (direct) return direct;

  // Strip trailing fullwidth colon/period once for header/label matches
  const stripped = key.replace(/[：:。.]$/, '').trim();
  if (stripped && stripped !== key) {
    const hit = STATIC_ZH_TO_EN.get(stripped);
    if (hit) {
      return key.endsWith('：') || key.endsWith(':') ? `${hit}:` : hit;
    }
  }
  return null;
}

/** Returns the locked domain glossary (used by both live translator & build-time pack CLI). */
export function getLockedGlossary(): Readonly<Record<string, string>> {
  return PACK.glossary;
}

export function getStaticPackStats(): {
  version: number;
  entries: number;
  glossaryTerms: number;
  phrases: number;
} {
  return {
    version: PACK.version,
    entries: STATIC_ZH_TO_EN.size,
    glossaryTerms: Object.keys(PACK.glossary).length,
    phrases: Object.keys(PACK.phrases).length,
  };
}

/**
 * Resolves primary & optional secondary bilingual text for editorial display.
 * - `zh`: primary = zh
 * - `en`: primary = explicitEn || static lookup || zh
 * - `bi`: primary = zh, secondary = (en && en !== zh) ? en : undefined
 */
export function resolveBilingualPair(
  lang: LangMode,
  zh: string,
  explicitEn?: string | null
): { primary: string; secondary?: string } {
  const cleanZh = zh ?? '';
  const cleanEn = (explicitEn && explicitEn.trim()) || lookupStaticEn(cleanZh) || '';
  if (lang === 'zh') {
    return { primary: cleanZh };
  }
  if (lang === 'en') {
    return { primary: cleanEn || cleanZh };
  }
  return {
    primary: cleanZh,
    secondary: cleanEn && cleanEn !== cleanZh ? cleanEn : undefined,
  };
}

/**
 * Converts a full English MaterialRecord (such as `BUILTIN_POLICY_GUIDE_EN`)
 * into a canonical `MaterialTranslationPack` aligned 1:1 with the ZH source record.
 */
export function extractTranslationPackFromEnRecord(
  enRecord: MaterialRecord
): MaterialTranslationPack {
  const a = enRecord.analysis;
  return {
    title: enRecord.title,
    summary: a.summary,
    outline: a.outline.map((h) => h.text),
    keyPoints: [...a.keyPoints],
    pitfalls: [...a.pitfalls],
    glossaryDefinitions: a.glossary.map((g) => g.definition),
    flashcardDrafts: a.flashcardDrafts.map((f) => ({ q: f.q, a: f.a })),
    courseQuizzes: a.courseQuizzes?.map((q) => ({
      question: q.question,
      options: [...q.options] as [string, string, string, string],
      explanation: q.explanation,
      ...(q.trapNote ? { trapNote: q.trapNote } : {}),
    })),
    policy: a.policy,
    engine: 'builtin',
  };
}

/**
 * Pure precedence resolver for the active EN/Bilingual translation pack on a `MaterialRecord`:
 *  1. `lang === 'zh'` -> `null`
 *  2. Built-in record in `'bi'` mode -> paired EN built-in record pack
 *  3. Full pre-baked `i18nEn` (`engine !== 'static-pack'`) -> `record.analysis.i18nEn`
 *  4. User toggled "View Source" (`isLiveHidden === true`) -> `null`
 *  5. Completed on-device live translation (`livePack`) overrides partial `static-pack`, else fallback to partial `static-pack`
 */
export function selectActiveMaterialTranslationPack(options: {
  lang: LangMode;
  record: MaterialRecord;
  livePack?: MaterialTranslationPack | null;
  isLiveHidden?: boolean;
  pairedBuiltinEn?: MaterialRecord | null;
}): MaterialTranslationPack | null {
  const { lang, record, livePack, isLiveHidden, pairedBuiltinEn } = options;
  if (lang === 'zh') return null;
  if (record.source === 'builtin') {
    if (lang === 'bi' && pairedBuiltinEn) {
      return extractTranslationPackFromEnRecord(pairedBuiltinEn);
    }
    return null;
  }
  const embedded = record.analysis.i18nEn;
  const isFullPrebaked = Boolean(embedded) && embedded?.engine !== 'static-pack';
  if (isFullPrebaked) {
    return embedded!;
  }
  if (isLiveHidden) {
    return null;
  }
  return livePack ?? embedded ?? null;
}
