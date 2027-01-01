/**
 * Built-in Course Registry (multi-course, zero DOM).
 *
 * Every built-in course follows the SAME shape as the flagship
 * 「金融市场与衍生品」course: 6 modules (m1..m6) -> knowledge-point cards
 * (essence + comparison table + figure/diagram + formula + pitfall)
 * -> SM-2 flashcards -> single-choice quiz with distractor analysis.
 *
 * Only lightweight metadata + static id indexes live in the main chunk; the
 * heavy corpora are lazy-loaded per course on demand.
 */

import {
  BUILTIN_FLASHCARD_INDEX,
  BUILTIN_KP_INDEX,
  getLoadedBuiltinCurriculum,
  loadBuiltinCurriculum,
  type FlashcardIndexEntry,
  type KnowledgePointIndexEntry,
} from '../builtinCatalogIndex';
import { MODULES, SPINE_NODES } from '../modules';
import type {
  CourseId,
  Flashcard,
  KnowledgePoint,
  ModuleId,
  ModuleMeta,
  QuizQuestion,
  SpineNode,
} from '../types';
import { ACCT_MODULES, ACCT_SPINE } from './acctMeta';
import {
  ACCT_CARD_INDEX,
  ACCT_KP_INDEX,
  ACCT_QUIZ_IDS,
  MARX_CARD_INDEX,
  MARX_KP_INDEX,
  MARX_QUIZ_IDS,
} from './courseIndex.generated';
import { MARX_MODULES, MARX_SPINE } from './marxMeta';

export interface CourseCorpus {
  knowledgePoints: readonly KnowledgePoint[];
  flashcards: readonly Flashcard[];
  quizzes: readonly QuizQuestion[];
}

export interface CourseMeta {
  readonly id: CourseId;
  /** Stable Hub catalog row id. */
  readonly catalogId: string;
  readonly titleZh: string;
  readonly titleEn: string;
  /** Second-level catalog group shown in the Hub (学科课程 · <group>). */
  readonly groupZh: string;
  readonly groupEn: string;
  readonly updatedAt: number;
  readonly modules: readonly ModuleMeta[];
  readonly spine: readonly SpineNode[];
  readonly kpIndex: readonly KnowledgePointIndexEntry[];
  readonly cardIndex: readonly FlashcardIndexEntry[];
  readonly quizIds: readonly string[];
  /** Whether the course owns the quantitative sandboxes tab. */
  readonly hasTools: boolean;
  /** True when every *En field is authored (FRM); false = Chinese-only course. */
  readonly bilingual: boolean;
  /** Extra header keywords matched by Hub / global search. */
  readonly searchText: string;
}

const FRM_QUIZ_IDS: readonly string[] = Array.from(
  { length: 24 },
  (_, i) => `q${String(i + 1).padStart(2, '0')}`
);

export const COURSES: readonly CourseMeta[] = [
  {
    id: 'frm',
    catalogId: 'builtin-course-finance',
    titleZh: '金融市场与衍生品',
    titleEn: 'Financial Markets & Derivatives',
    groupZh: '精算学（FRM）',
    groupEn: 'Actuarial Science (FRM)',
    updatedAt: 1_767_050_000_000,
    modules: MODULES,
    spine: SPINE_NODES,
    kpIndex: BUILTIN_KP_INDEX,
    cardIndex: BUILTIN_FLASHCARD_INDEX,
    quizIds: FRM_QUIZ_IDS,
    hasTools: true,
    bilingual: true,
    searchText:
      '金融市场与衍生品 金融市场与金融产品 精算学（FRM） 精算学(FRM) 精算学 FRM Actuarial Science (FRM) 双语衍生品工作台 期货 远期 期权定价 风险对冲 Financial Markets & Derivatives Risk Workbench SM-2 闪卡 记忆卡 量化沙盒 BSM IRP HWM Beta Margin',
  },
  {
    id: 'acct',
    catalogId: 'builtin-course-acct',
    titleZh: '会计学原理',
    titleEn: 'Principles of Accounting',
    groupZh: '会计学原理',
    groupEn: 'Principles of Accounting',
    updatedAt: 1_798_720_000_000,
    modules: ACCT_MODULES,
    spine: ACCT_SPINE,
    kpIndex: ACCT_KP_INDEX,
    cardIndex: ACCT_CARD_INDEX,
    quizIds: ACCT_QUIZ_IDS,
    hasTools: true,
    bilingual: true,
    searchText:
      '会计学原理 会计学 基础会计 会计恒等式 借贷记账 复式记账 会计分录 财务报表 资产负债表 利润表 期末 量化沙盒 工具沙盒 银行存款余额调节表 往来重分类 偿债能力 盈利质量 Principles of Accounting SM-2 闪卡 记忆卡 Bank Reconciliation Reclassification Solvency',
  },
  {
    id: 'marx',
    catalogId: 'builtin-course-marx',
    titleZh: '马克思主义基本原理（2023 版）',
    titleEn: 'Basic Principles of Marxism (2023 ed.)',
    groupZh: '马克思主义基本原理',
    groupEn: 'Basic Principles of Marxism',
    updatedAt: 1_798_719_000_000,
    modules: MARX_MODULES,
    spine: MARX_SPINE,
    kpIndex: MARX_KP_INDEX,
    cardIndex: MARX_CARD_INDEX,
    quizIds: MARX_QUIZ_IDS,
    hasTools: false,
    bilingual: true,
    searchText:
      '马克思主义基本原理 马原 马克思主义 唯物论 辩证法 认识论 唯物史观 剩余价值 资本主义 社会主义 共产主义 2023 Basic Principles of Marxism SM-2 闪卡 记忆卡',
  },
];

export const DEFAULT_COURSE_ID: CourseId = 'frm';

const COURSE_BY_ID = new Map<CourseId, CourseMeta>(COURSES.map((c) => [c.id, c]));

export function isCourseId(val: unknown): val is CourseId {
  return typeof val === 'string' && COURSE_BY_ID.has(val as CourseId);
}

export function getCourseMeta(id: CourseId): CourseMeta {
  return COURSE_BY_ID.get(id) ?? COURSES[0];
}

export function findCourseByCatalogId(catalogId: string): CourseMeta | undefined {
  return COURSES.find((c) => c.catalogId === catalogId);
}

/**
 * Resolves the owning course from any KP / flashcard / quiz id.
 * FRM keeps its legacy un-prefixed ids (kp-m1-1 / c01 / q01) so existing SM-2
 * progress survives; new courses namespace every id (kp-acct-m1-1 / acct-c01 / acct-q01).
 */
export function courseIdFromItemId(itemId: string): CourseId {
  for (const course of COURSES) {
    if (course.id === 'frm') continue;
    if (itemId.startsWith(`${course.id}-`) || itemId.startsWith(`kp-${course.id}-`)) {
      return course.id;
    }
  }
  return 'frm';
}

/** Strict parser returning undefined for malformed/unknown IDs (for validation boundaries). */
export function parseCourseIdStrict(itemId: string): CourseId | undefined {
  for (const course of COURSES) {
    if (course.id === 'frm') {
      if (/^(?:kp-m[1-6]-\d+|[cq]\d{2})$/.test(itemId)) return 'frm';
    } else if (itemId.startsWith(`${course.id}-`) || itemId.startsWith(`kp-${course.id}-`)) {
      return course.id;
    }
  }
  return undefined;
}

export function moduleIdFromKpId(kpId: string): ModuleId {
  const m = /-(m[1-6])-\d+$/.exec(kpId);
  return m ? (m[1] as ModuleId) : 'm1';
}

const corpusCache = new Map<CourseId, CourseCorpus>();
const corpusPending = new Map<CourseId, Promise<CourseCorpus>>();

export function getLoadedCourseCorpus(id: CourseId): CourseCorpus | null {
  if (id === 'frm') return getLoadedBuiltinCurriculum();
  return corpusCache.get(id) ?? null;
}

function importCourseCorpus(id: Exclude<CourseId, 'frm'>): Promise<CourseCorpus> {
  if (id === 'acct') {
    return import('./acct').then((m) => ({
      knowledgePoints: m.ACCT_KNOWLEDGE_POINTS,
      flashcards: m.ACCT_FLASHCARDS,
      quizzes: m.ACCT_QUIZZES,
    }));
  }
  return import('./marx').then((m) => ({
    knowledgePoints: m.MARX_KNOWLEDGE_POINTS,
    flashcards: m.MARX_FLASHCARDS,
    quizzes: m.MARX_QUIZZES,
  }));
}

export function loadCourseCorpus(id: CourseId): Promise<CourseCorpus> {
  if (id === 'frm') return loadBuiltinCurriculum();
  const cached = corpusCache.get(id);
  if (cached) return Promise.resolve(cached);
  let pending = corpusPending.get(id);
  if (!pending) {
    pending = importCourseCorpus(id)
      .then((corpus) => {
        corpusCache.set(id, corpus);
        corpusPending.delete(id);
        return corpus;
      })
      .catch((err) => {
        corpusPending.delete(id);
        throw err;
      });
    corpusPending.set(id, pending);
  }
  return pending;
}

export function loadAllCourseCorpora(): Promise<CourseCorpus[]> {
  return Promise.all(COURSES.map((c) => loadCourseCorpus(c.id)));
}

/** Returns every course with its corpus, or null while any corpus is still loading. */
export function getAllLoadedCourses(): Array<{ meta: CourseMeta; corpus: CourseCorpus }> | null {
  const out: Array<{ meta: CourseMeta; corpus: CourseCorpus }> = [];
  for (const meta of COURSES) {
    const corpus = getLoadedCourseCorpus(meta.id);
    if (!corpus) return null;
    out.push({ meta, corpus });
  }
  return out;
}

/** Merged corpus of all loaded courses (global search dropdown). */
export function getMergedLoadedCorpus(): CourseCorpus | null {
  const all = getAllLoadedCourses();
  if (!all) return null;
  return {
    knowledgePoints: all.flatMap((c) => c.corpus.knowledgePoints),
    flashcards: all.flatMap((c) => c.corpus.flashcards),
    quizzes: all.flatMap((c) => c.corpus.quizzes),
  };
}
