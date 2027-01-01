/**
 * Dynamic Uploaded Course Runtime Adapter (Zero DOM, ES2015-safe).
 *
 * Bridges user-uploaded `findeck-course/v2` MaterialRecords (from IndexedDB or
 * Supabase Cloud) into the exact same `WorkbenchCourseMeta` + `CourseCorpus`
 * contract used by built-in courses (`frm` / `acct` / `marx`).
 *
 * Every dynamic course item ID is isolated with `<materialId>--<rawId>` so two
 * separately uploaded courses that happen to share the same `slug` NEVER collide
 * in SM-2 progress, quiz answers, wrong-answer books, bookmarks, or DOM IDs.
 */

import type { FlashcardIndexEntry, KnowledgePointIndexEntry } from '../data/builtinCatalogIndex';
import type { CourseCorpus, CourseMeta } from '../data/courses/registry';
import {
  COURSE_PACK_V2_TAG,
  type CoursePackDataV2,
  type MaterialRecord,
  type MaterialVisibility,
} from '../data/materialsTypes';
import type { CourseId, Flashcard, KnowledgePoint, ModuleMeta, QuizQuestion } from '../data/types';

export type DynamicCourseId = `dyn:${string}`;
export type AnyCourseId = CourseId | DynamicCourseId;

export interface WorkbenchCourseMeta extends Omit<CourseMeta, 'id'> {
  readonly id: AnyCourseId;
  readonly isDynamic?: boolean;
  readonly materialId?: string;
  readonly visibility?: MaterialVisibility;
  readonly hydrated?: boolean;
}

export interface DynamicCourseRuntime {
  readonly id: DynamicCourseId;
  readonly materialId: string;
  readonly updatedAt: number;
  readonly meta: WorkbenchCourseMeta;
  readonly corpus: CourseCorpus;
}

const DYN_PREFIX = 'dyn:';
const LEN_PREFIX_RE = /^d(\d+)_/;

export function isDynamicCourseId(val: unknown): val is DynamicCourseId {
  return typeof val === 'string' && val.startsWith(DYN_PREFIX) && val.length > DYN_PREFIX.length;
}

export function dynamicCourseIdFromMaterial(materialId: string): DynamicCourseId {
  return `${DYN_PREFIX}${materialId}`;
}

export function materialIdFromDynamicCourseId(courseId: DynamicCourseId): string {
  return courseId.slice(DYN_PREFIX.length);
}

/**
 * Unambiguous length-prefixed bijection `d<len>_<materialId>_<rawId>` for non-empty
 * FinDeck materialIds (`[A-Za-z0-9_-]+`, including `--` or `_`) and validated `safeAnchor`
 * rawIds. Returns `rawId` unchanged if either input is empty so encode/decode never drifts.
 */
export function namespaceDynamicItemId(materialId: string, rawId: string): string {
  if (!materialId || !rawId) return rawId;
  return `d${materialId.length}_${materialId}_${rawId}`;
}

export function extractMaterialIdFromDynamicItem(itemId: string): string | null {
  const m = LEN_PREFIX_RE.exec(itemId);
  if (!m) return null;
  const len = Number(m[1]);
  const start = m[0].length;
  if (!Number.isInteger(len) || len <= 0 || itemId.length <= start + len + 1) return null;
  if (itemId[start + len] !== '_') return null;
  return itemId.slice(start, start + len);
}

/**
 * Strips the internal `d<len>_<materialId>_` isolation prefix when displaying short item
 * codes (e.g. `KP-MACRO-M1-1`, `MACRO-C01`) in UI badges and TOC buttons.
 */
export function formatCourseItemCode(itemId: string): string {
  const m = LEN_PREFIX_RE.exec(itemId);
  if (!m) return itemId;
  const len = Number(m[1]);
  const start = m[0].length;
  if (!Number.isInteger(len) || len <= 0 || itemId.length <= start + len + 1) return itemId;
  if (itemId[start + len] !== '_') return itemId;
  return itemId.slice(start + len + 1);
}

/**
 * Returns true when a MaterialRecord represents an uploaded `findeck-course/v2`
 * interactive course (works even when an older cloud Edge Function stripped `coursePack`
 * from `analysis_json`, because `tags` always preserves `'findeck-course/v2'`).
 */
export function isDynamicCourseMaterial(mat: MaterialRecord): boolean {
  if (mat.source === 'builtin') return false;
  if (mat.analysis.coursePack) return true;
  if (
    mat.format === 'json' &&
    mat.docType === 'course' &&
    Array.isArray(mat.analysis.tags) &&
    mat.analysis.tags.includes(COURSE_PACK_V2_TAG)
  ) {
    return true;
  }
  return false;
}

/**
 * Hydrates a validated `CoursePackDataV2` into the exact Course Workbench runtime shape
 * with `<materialId>--` scoped item IDs to guarantee zero cross-course state collision.
 */
export function buildDynamicCourseRuntime(
  mat: MaterialRecord,
  pack: CoursePackDataV2
): DynamicCourseRuntime {
  const dynId = dynamicCourseIdFromMaterial(mat.id);
  const knowledgePoints: KnowledgePoint[] = pack.knowledgePoints.map((kp) => ({
    ...kp,
    id: namespaceDynamicItemId(mat.id, kp.id),
  }));
  const flashcards: Flashcard[] = pack.flashcards.map((c) => ({
    ...c,
    id: namespaceDynamicItemId(mat.id, c.id),
    kpId: namespaceDynamicItemId(mat.id, c.kpId),
  }));
  const quizzes: QuizQuestion[] = pack.quizzes.map((q) => ({
    ...q,
    id: namespaceDynamicItemId(mat.id, q.id),
    kpId: namespaceDynamicItemId(mat.id, q.kpId),
  }));

  const kpIndex: KnowledgePointIndexEntry[] = knowledgePoints.map((kp) => ({
    id: kp.id,
    mod: kp.mod,
    titleZh: kp.titleZh,
    titleEn: kp.titleEn || kp.titleZh,
  }));
  const cardIndex: FlashcardIndexEntry[] = flashcards.map((c) => ({
    id: c.id,
    mod: c.mod,
  }));
  const quizIds: string[] = quizzes.map((q) => q.id);

  const searchTokens = [
    pack.titleZh,
    pack.titleEn,
    pack.groupZh,
    pack.groupEn,
    pack.summaryZh,
    pack.slug,
    ...(mat.analysis.tags ?? []),
    ...pack.modules.map((m) => `${m.code} ${m.titleZh}`),
  ]
    .filter(Boolean)
    .join(' ');

  const meta: WorkbenchCourseMeta = {
    id: dynId,
    catalogId: mat.id,
    titleZh: mat.title || pack.titleZh,
    titleEn: pack.titleEn || mat.title || pack.titleZh,
    groupZh: mat.analysis.catalogGroup || pack.groupZh,
    groupEn: pack.groupEn || mat.analysis.catalogGroup || pack.groupZh,
    updatedAt: mat.updatedAt || mat.createdAt || 0,
    modules: pack.modules,
    spine: pack.spine,
    kpIndex,
    cardIndex,
    quizIds,
    hasTools: false,
    bilingual: pack.bilingual,
    searchText: searchTokens,
    isDynamic: true,
    materialId: mat.id,
    visibility: mat.visibility,
    hydrated: true,
  };

  return {
    id: dynId,
    materialId: mat.id,
    updatedAt: mat.updatedAt || mat.createdAt || 0,
    meta,
    corpus: {
      knowledgePoints,
      flashcards,
      quizzes,
    },
  };
}

/**
 * Lightweight stub metadata for a cloud dynamic course before its full JSON payload
 * has been hydrated on demand (keeps Hub list, sidebar switcher & search instant).
 */
export function buildDynamicCourseStubMeta(mat: MaterialRecord): WorkbenchCourseMeta {
  const dynId = dynamicCourseIdFromMaterial(mat.id);
  const groupZh = mat.analysis.catalogGroup || mat.title;
  const stubMods: ModuleMeta[] = [
    {
      id: 'm1',
      code: 'M1',
      titleZh: mat.title,
      titleEn: mat.title,
      summaryZh: mat.analysis.summary,
      summaryEn: '',
    },
  ];
  return {
    id: dynId,
    catalogId: mat.id,
    titleZh: mat.title,
    titleEn: mat.title,
    groupZh,
    groupEn: groupZh,
    updatedAt: mat.updatedAt || mat.createdAt || 0,
    modules: stubMods,
    spine: [],
    kpIndex: mat.analysis.outline
      .filter((h) => h.level >= 3)
      .map((h) => ({
        id: namespaceDynamicItemId(mat.id, h.anchor),
        mod: 'm1' as const,
        titleZh: h.text,
        titleEn: h.text,
      })),
    cardIndex: [],
    quizIds: [],
    hasTools: false,
    bilingual: false,
    searchText: [mat.title, groupZh, mat.analysis.summary, ...(mat.analysis.tags ?? [])].join(' '),
    isDynamic: true,
    materialId: mat.id,
    visibility: mat.visibility,
    hydrated: false,
  };
}
