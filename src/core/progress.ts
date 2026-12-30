import type {
  LangMode,
  SM2CardState,
  ThemeMode,
  UserProgressState,
} from '../data/types';
import { DAY_MS } from './sm2';

export const STORAGE_KEY = 'findeck_progress_v2';
export const LEGACY_STORAGE_KEY = 'frm_bilingual_demo_v1';

const VALID_CARD_ID_RE = /^c(0[1-9]|1[0-9]|2[0-4])$/;
const VALID_QUIZ_ID_RE = /^q(0[1-9]|1[0-9]|2[0-4])$/;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidLang(value: unknown): value is LangMode {
  return value === 'zh' || value === 'bi' || value === 'en';
}

function isValidTheme(value: unknown): value is ThemeMode {
  return value === 'light' || value === 'dark';
}

function isValidCardState(value: unknown): value is SM2CardState {
  if (!isPlainObject(value)) return false;
  const { easiness, intervalDays, repetitions, lapses, dueAt, lastRatedAt, status } = value;
  if (typeof easiness !== 'number' || !Number.isFinite(easiness) || easiness < 1.3) return false;
  if (typeof intervalDays !== 'number' || !Number.isFinite(intervalDays) || intervalDays < 0) return false;
  if (typeof repetitions !== 'number' || !Number.isInteger(repetitions) || repetitions < 0) return false;
  if (typeof lapses !== 'number' || !Number.isInteger(lapses) || lapses < 0) return false;
  if (typeof dueAt !== 'number' || !Number.isFinite(dueAt)) return false;
  if (lastRatedAt !== null && (typeof lastRatedAt !== 'number' || !Number.isFinite(lastRatedAt))) {
    return false;
  }
  if (status !== 'new' && status !== 'learning' && status !== 'mastered') return false;
  return true;
}

export function createDefaultProgress(now: number = Date.now()): UserProgressState {
  return {
    schemaVersion: 2,
    lang: 'zh',
    theme: 'light',
    cards: {},
    quizAnswers: {},
    wrongQuizIds: [],
    bookmarkedKpIds: [],
    updatedAt: now,
  };
}

function validateStrictV2(parsed: unknown): { ok: true; state: UserProgressState } | { ok: false; error: string } {
  if (!isPlainObject(parsed)) {
    return { ok: false, error: 'Progress payload must be a JSON object.' };
  }
  if (parsed.schemaVersion !== 2) {
    return { ok: false, error: 'Unsupported or missing schemaVersion (expected 2).' };
  }
  if (!isValidLang(parsed.lang)) {
    return { ok: false, error: 'Invalid lang field (expected zh | bi | en).' };
  }
  if (!isValidTheme(parsed.theme)) {
    return { ok: false, error: 'Invalid theme field (expected light | dark).' };
  }
  if (!isPlainObject(parsed.cards)) {
    return { ok: false, error: 'Invalid cards map.' };
  }

  const cards: Record<string, SM2CardState> = {};
  for (const [id, cardVal] of Object.entries(parsed.cards)) {
    if (FORBIDDEN_KEYS.has(id) || !id) {
      return { ok: false, error: `Invalid card key: ${id}` };
    }
    if (!isValidCardState(cardVal)) {
      return { ok: false, error: `Invalid SM2 card state for "${id}".` };
    }
    cards[id] = {
      easiness: cardVal.easiness,
      intervalDays: cardVal.intervalDays,
      repetitions: cardVal.repetitions,
      lapses: cardVal.lapses,
      dueAt: cardVal.dueAt,
      lastRatedAt: cardVal.lastRatedAt,
      status: cardVal.status,
    };
  }

  if (!isPlainObject(parsed.quizAnswers)) {
    return { ok: false, error: 'Invalid quizAnswers map.' };
  }
  const quizAnswers: Record<string, number> = {};
  for (const [qid, ans] of Object.entries(parsed.quizAnswers)) {
    if (FORBIDDEN_KEYS.has(qid) || !qid) {
      return { ok: false, error: `Invalid quiz key: ${qid}` };
    }
    if (typeof ans !== 'number' || !Number.isInteger(ans) || ans < 0 || ans > 3) {
      return { ok: false, error: `Invalid quiz answer index for "${qid}".` };
    }
    quizAnswers[qid] = ans;
  }

  if (!Array.isArray(parsed.wrongQuizIds)) {
    return { ok: false, error: 'Invalid wrongQuizIds array.' };
  }
  const wrongSet = new Set<string>();
  for (const item of parsed.wrongQuizIds) {
    if (typeof item !== 'string' || !item || FORBIDDEN_KEYS.has(item)) {
      return { ok: false, error: 'wrongQuizIds must contain valid non-empty strings.' };
    }
    wrongSet.add(item);
  }

  if (!Array.isArray(parsed.bookmarkedKpIds)) {
    return { ok: false, error: 'Invalid bookmarkedKpIds array.' };
  }
  const bookmarkSet = new Set<string>();
  for (const item of parsed.bookmarkedKpIds) {
    if (typeof item !== 'string' || !item || FORBIDDEN_KEYS.has(item)) {
      return { ok: false, error: 'bookmarkedKpIds must contain valid non-empty strings.' };
    }
    bookmarkSet.add(item);
  }

  if (typeof parsed.updatedAt !== 'number' || !Number.isFinite(parsed.updatedAt)) {
    return { ok: false, error: 'Invalid updatedAt timestamp.' };
  }

  return {
    ok: true,
    state: {
      schemaVersion: 2,
      lang: parsed.lang,
      theme: parsed.theme,
      cards,
      quizAnswers,
      wrongQuizIds: Array.from(wrongSet),
      bookmarkedKpIds: Array.from(bookmarkSet),
      updatedAt: parsed.updatedAt,
    },
  };
}

function migrateLegacyV1(legacyRaw: string, now: number): UserProgressState | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(legacyRaw);
  } catch {
    return null;
  }
  if (!isPlainObject(parsed)) {
    return null;
  }
  const hasRecognizedV1Field =
    isPlainObject(parsed.mastered) ||
    isPlainObject(parsed.hard) ||
    isPlainObject(parsed.answers) ||
    isPlainObject(parsed.wrong);
  if (!hasRecognizedV1Field) {
    return null;
  }

  const mastered = isPlainObject(parsed.mastered) ? parsed.mastered : {};
  const hard = isPlainObject(parsed.hard) ? parsed.hard : {};
  const answers = isPlainObject(parsed.answers) ? parsed.answers : {};
  const wrong = isPlainObject(parsed.wrong) ? parsed.wrong : {};

  const cards: Record<string, SM2CardState> = {};
  const candidateCardIds = new Set<string>([
    ...Object.keys(mastered),
    ...Object.keys(hard),
  ]);

  for (const id of candidateCardIds) {
    if (!VALID_CARD_ID_RE.test(id)) continue;
    if (mastered[id] === true) {
      cards[id] = {
        easiness: 2.5,
        intervalDays: 6,
        repetitions: 2,
        lapses: 0,
        dueAt: now + 6 * DAY_MS,
        lastRatedAt: now,
        status: 'mastered',
      };
    } else if (hard[id] === true) {
      cards[id] = {
        easiness: 2.36,
        intervalDays: 1,
        repetitions: 1,
        lapses: 1,
        dueAt: now,
        lastRatedAt: now,
        status: 'learning',
      };
    }
  }

  const quizAnswers: Record<string, number> = {};
  for (const [qid, ans] of Object.entries(answers)) {
    if (!VALID_QUIZ_ID_RE.test(qid)) continue;
    if (typeof ans === 'number' && Number.isInteger(ans) && ans >= 0 && ans <= 3) {
      quizAnswers[qid] = ans;
    }
  }

  const wrongSet = new Set<string>();
  for (const [qid, isWrong] of Object.entries(wrong)) {
    if (!VALID_QUIZ_ID_RE.test(qid)) continue;
    if (isWrong === true) {
      wrongSet.add(qid);
    }
  }

  return {
    schemaVersion: 2,
    lang: 'bi',
    theme: 'light',
    cards,
    quizAnswers,
    wrongQuizIds: Array.from(wrongSet),
    bookmarkedKpIds: [],
    updatedAt: now,
  };
}

function recoverPartialV2Progress(
  parsed: Record<string, unknown>,
  now: number
): UserProgressState | null {
  if (parsed.schemaVersion !== undefined && parsed.schemaVersion !== 2) {
    return null;
  }

  const cards: Record<string, SM2CardState> = {};
  if (isPlainObject(parsed.cards)) {
    for (const [id, cardVal] of Object.entries(parsed.cards)) {
      if (FORBIDDEN_KEYS.has(id) || !id) continue;
      if (!isValidCardState(cardVal)) continue;
      cards[id] = {
        easiness: cardVal.easiness,
        intervalDays: cardVal.intervalDays,
        repetitions: cardVal.repetitions,
        lapses: cardVal.lapses,
        dueAt: cardVal.dueAt,
        lastRatedAt: cardVal.lastRatedAt,
        status: cardVal.status,
      };
    }
  }

  const quizAnswers: Record<string, number> = {};
  if (isPlainObject(parsed.quizAnswers)) {
    for (const [qid, ans] of Object.entries(parsed.quizAnswers)) {
      if (FORBIDDEN_KEYS.has(qid) || !qid) continue;
      if (typeof ans !== 'number' || !Number.isInteger(ans) || ans < 0 || ans > 3) continue;
      quizAnswers[qid] = ans;
    }
  }

  const wrongSet = new Set<string>();
  if (Array.isArray(parsed.wrongQuizIds)) {
    for (const item of parsed.wrongQuizIds) {
      if (typeof item === 'string' && item && !FORBIDDEN_KEYS.has(item)) {
        wrongSet.add(item);
      }
    }
  }

  const bookmarkSet = new Set<string>();
  if (Array.isArray(parsed.bookmarkedKpIds)) {
    for (const item of parsed.bookmarkedKpIds) {
      if (typeof item === 'string' && item && !FORBIDDEN_KEYS.has(item)) {
        bookmarkSet.add(item);
      }
    }
  }

  const hasValidActivity =
    Object.keys(cards).length > 0 ||
    Object.keys(quizAnswers).length > 0 ||
    wrongSet.size > 0 ||
    bookmarkSet.size > 0;

  const lang: LangMode = isValidLang(parsed.lang)
    ? parsed.lang
    : hasValidActivity
      ? 'bi'
      : 'zh';

  const theme: ThemeMode = isValidTheme(parsed.theme) ? parsed.theme : 'light';
  const updatedAt =
    typeof parsed.updatedAt === 'number' && Number.isFinite(parsed.updatedAt)
      ? parsed.updatedAt
      : now;

  return {
    schemaVersion: 2,
    lang,
    theme,
    cards,
    quizAnswers,
    wrongQuizIds: Array.from(wrongSet),
    bookmarkedKpIds: Array.from(bookmarkSet),
    updatedAt,
  };
}

export function parseAndMigrateProgress(
  raw: string | null,
  legacyRaw?: string | null,
  now: number = Date.now()
): UserProgressState {
  if (raw !== null && raw.trim() !== '') {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (isPlainObject(parsed)) {
        const direct = validateStrictV2(parsed);
        if (direct.ok) {
          return direct.state;
        }
        // Deterministic 5-state recovery for valid JSON objects (including partial objects or missing/invalid lang):
        // preserves valid 'zh'|'bi'|'en', keeps 'bi' if valid historical activity exists, otherwise normalizes to 'zh'.
        const recovered = recoverPartialV2Progress(parsed, now);
        if (recovered) {
          return recovered;
        }
      }
    } catch {
      // Malformed JSON falls through to valid legacy v1 migration if present, else safe 'zh' default
    }
  }

  if (legacyRaw !== undefined && legacyRaw !== null && legacyRaw.trim() !== '') {
    const migrated = migrateLegacyV1(legacyRaw, now);
    if (migrated) {
      return migrated;
    }
  }

  return createDefaultProgress(now);
}

export function exportProgressJson(state: UserProgressState): string {
  return JSON.stringify(state, null, 2);
}

export function importProgressJson(
  jsonText: string,
  now: number = Date.now()
): { ok: true; state: UserProgressState } | { ok: false; error: string } {
  if (typeof jsonText !== 'string' || jsonText.trim() === '') {
    return { ok: false, error: 'Import payload is empty.' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return { ok: false, error: 'Malformed JSON syntax.' };
  }

  const validated = validateStrictV2(parsed);
  if (!validated.ok) {
    return validated;
  }

  return {
    ok: true,
    state: {
      ...validated.state,
      updatedAt: Number.isFinite(validated.state.updatedAt) ? validated.state.updatedAt : now,
    },
  };
}
