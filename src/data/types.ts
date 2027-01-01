export type ModuleId = 'm1' | 'm2' | 'm3' | 'm4' | 'm5' | 'm6';
/** Built-in course identifiers (each course owns modules m1..m6 in its own namespace). */
export type CourseId = 'frm' | 'acct' | 'marx';
export type LangMode = 'zh' | 'bi' | 'en';
export type ThemeMode = 'light' | 'dark';
export type SM2Rating = 'again' | 'hard' | 'good' | 'easy';

export interface ModuleMeta {
  id: ModuleId;
  code: string;
  titleZh: string;
  titleEn: string;
  summaryZh: string;
  summaryEn: string;
}

export interface SpineNode {
  step: string;
  mod: ModuleId;
  titleZh: string;
  titleEn: string;
  subtitleZh: string;
  subtitleEn: string;
}

export interface KnowledgePoint {
  id: string;                 // e.g. 'kp-m1-1'
  mod: ModuleId;
  modLabelZh: string;
  modLabelEn: string;
  anchor: string;
  anchorEn?: string;
  titleZh: string;
  titleEn: string;
  essenceZh: string;
  essenceEn: string;
  headersZh: string[];
  headersEn: string[];
  rows: Array<{ zh: string[]; en: string[] }>;
  formula: string;
  formulaEn?: string;
  pitfallZh: string;
  pitfallEn: string;
  diagram?: 'term-structure' | 'ccp-waterfall' | 'bsm-payoff' | 'accounting-equation';
  /** Static logic figure rendered right beside the comparison table (图随数动). */
  figure?: KnowledgeFigure;
}

/**
 * Lightweight logic figure: `flow` = ordered chain (A → B → C), `cycle` = loop that
 * returns to the first node (e.g. 实践 → 认识 → 再实践). Plain text only, zero HTML.
 */
export interface KnowledgeFigure {
  kind: 'flow' | 'cycle';
  titleZh: string;
  titleEn?: string;
  nodesZh: string[];
  nodesEn?: string[];
  captionZh?: string;
  captionEn?: string;
}

export interface Flashcard {
  id: string;                 // 'c01'..'c24'
  kpId: string;
  mod: ModuleId;
  qZh: string;
  qEn: string;
  aZh: string;                // STRICTLY plain text (\n allowed, zero HTML tags)
  aEn: string;                // STRICTLY plain text (\n allowed, zero HTML tags)
  takeawaysZh?: string[];
  takeawaysEn?: string[];
  formula?: string;
  formulaEn?: string;
}

export interface SM2CardState {
  easiness: number;           // default 2.5, min 1.3
  intervalDays: number;       // 0 for new/lapsed
  repetitions: number;
  lapses: number;
  dueAt: number;              // epoch ms
  lastRatedAt: number | null;
  status: 'new' | 'learning' | 'mastered';
}

export interface QuizQuestion {
  id: string;                 // 'q01'..'q24'
  kpId: string;
  mod: ModuleId;
  topicZh: string;
  topicEn: string;
  qZh: string;
  qEn: string;
  optsZh: [string, string, string, string];
  optsEn: [string, string, string, string];
  ans: 0 | 1 | 2 | 3;
  expZh: string;
  expEn: string;
  trapNotesZh: string;
  trapNotesEn: string;
}

export interface UserProgressState {
  schemaVersion: 2;
  lang: LangMode;
  theme: ThemeMode;
  cards: Record<string, SM2CardState>;
  quizAnswers: Record<string, number>;
  wrongQuizIds: string[];
  bookmarkedKpIds: string[];
  updatedAt: number;
}

export interface StorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string): boolean;
  removeItem(key: string): void;
}

export interface SyncRepository {
  pushProgress(state: UserProgressState): Promise<{ syncedAt: number }>;
  pullProgress(): Promise<UserProgressState | null>;
}

/** Shared prototype-pollution key guard & plain-object check (Edge-shared closure safe). */
export const FORBIDDEN_OBJECT_KEYS: ReadonlySet<string> = new Set([
  '__proto__',
  'constructor',
  'prototype',
]);

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
