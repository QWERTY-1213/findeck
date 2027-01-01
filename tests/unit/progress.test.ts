import { describe, expect, it } from 'vitest';
import { MemoryStorageAdapter, WebLocalStorageAdapter } from '../../src/adapters/storage';
import { NoopSyncRepository } from '../../src/adapters/sync';
import {
  computeCourseProgress,
  computeProgressPercent,
  createDefaultProgress,
  exportProgressJson,
  importProgressJson,
  parseAndMigrateProgress,
} from '../../src/core/progress';
import { buildSessionQueue, DAY_MS } from '../../src/core/sm2';
import { AppStore } from '../../src/ui/store';

const NOW = 1_700_000_000_000;

describe('Progress Persistence, Migration & Adapters', () => {
  it('falls back safely when v2 JSON is corrupted', () => {
    const fresh = parseAndMigrateProgress('{broken json', NOW);
    expect(fresh).toEqual(createDefaultProgress(NOW));
    expect(fresh.lang).toBe('zh');
  });

  it('implements deterministic 5-state default language migration (Wave 0)', () => {
    // 1. Fresh user (no storage) -> 'zh'
    const s1 = parseAndMigrateProgress(null, NOW);
    expect(s1.lang).toBe('zh');

    // 2. Corrupted JSON -> safe reset to 'zh'
    const s2 = parseAndMigrateProgress('{not-valid-json', NOW);
    expect(s2.lang).toBe('zh');

    // 3. Valid persisted lang ('zh' | 'bi' | 'en') -> preserved intact
    for (const savedLang of ['zh', 'bi', 'en'] as const) {
      const payload = JSON.stringify({ ...createDefaultProgress(NOW), lang: savedLang });
      expect(parseAndMigrateProgress(payload, NOW).lang).toBe(savedLang);
    }

    // 4. Existing historical study data with missing/invalid lang -> preserves legacy 'bi'
    const oldWithData = JSON.stringify({
      schemaVersion: 2,
      theme: 'light',
      cards: {},
      quizAnswers: { q01: 2 },
      wrongQuizIds: [],
      bookmarkedKpIds: [],
      updatedAt: NOW,
    });
    expect(parseAndMigrateProgress(oldWithData, NOW).lang).toBe('bi');

    const oldInvalidLangWithBookmark = JSON.stringify({
      schemaVersion: 2,
      lang: 'invalid_code',
      theme: 'dark',
      cards: {},
      quizAnswers: {},
      wrongQuizIds: [],
      bookmarkedKpIds: ['kp01'],
      updatedAt: NOW,
    });
    expect(parseAndMigrateProgress(oldInvalidLangWithBookmark, NOW).lang).toBe('bi');

    // 5. Empty progress shell with missing/invalid lang -> normalizes to 'zh'
    const emptyMissingLang = JSON.stringify({
      schemaVersion: 2,
      theme: 'light',
      cards: {},
      quizAnswers: {},
      wrongQuizIds: [],
      bookmarkedKpIds: [],
      updatedAt: NOW,
    });
    expect(parseAndMigrateProgress(emptyMissingLang, NOW).lang).toBe('zh');

    const emptyInvalidLang = JSON.stringify({
      schemaVersion: 2,
      lang: 123,
      theme: 'light',
      cards: {},
      quizAnswers: {},
      wrongQuizIds: [],
      bookmarkedKpIds: [],
      updatedAt: NOW,
    });
    expect(parseAndMigrateProgress(emptyInvalidLang, NOW).lang).toBe('zh');

    // 6. Partial valid JSON objects (missing schemaVersion/other fields) still honor 5-state rules
    expect(parseAndMigrateProgress(JSON.stringify({ lang: 'en' }), NOW).lang).toBe('en');
    const partialWithActivity = parseAndMigrateProgress(
      JSON.stringify({ quizAnswers: { q01: 1 } }),
      NOW
    );
    expect(partialWithActivity.lang).toBe('bi');
    expect(partialWithActivity.quizAnswers).toEqual({ q01: 1 });
    expect(parseAndMigrateProgress(JSON.stringify({}), NOW).lang).toBe('zh');
    // Invalid activity entries do NOT count as valid historical activity
    expect(
      parseAndMigrateProgress(JSON.stringify({ lang: 'bad', quizAnswers: { q01: 999 } }), NOW)
        .lang
    ).toBe('zh');
  });

  it('exports and imports valid v2 JSON and rejects invalid payloads', () => {
    const base = createDefaultProgress(NOW);
    base.lang = 'en';
    base.theme = 'dark';
    base.cards['c01'] = {
      easiness: 2.5,
      intervalDays: 1,
      repetitions: 1,
      lapses: 0,
      dueAt: NOW + DAY_MS,
      lastRatedAt: NOW,
      status: 'mastered',
    };
    base.quizAnswers['q01'] = 1;
    base.bookmarkedKpIds = ['kp-m1-1'];

    const json = exportProgressJson(base);
    const imported = importProgressJson(json, NOW + 1000);
    expect(imported.ok).toBe(true);
    if (imported.ok) {
      expect(imported.state).toEqual(base);
    }

    // Corrupted / invalid cases
    expect(importProgressJson('').ok).toBe(false);
    expect(importProgressJson('not json').ok).toBe(false);
    expect(importProgressJson('[]').ok).toBe(false);
    expect(importProgressJson(JSON.stringify({ ...base, schemaVersion: 1 })).ok).toBe(false);
    expect(importProgressJson(JSON.stringify({ ...base, lang: 'fr' })).ok).toBe(false);
    expect(importProgressJson(JSON.stringify({ ...base, theme: 'sepia' })).ok).toBe(false);
    expect(
      importProgressJson(
        JSON.stringify({
          ...base,
          cards: { c01: { ...base.cards['c01'], easiness: 1.1 } },
        })
      ).ok
    ).toBe(false);
    expect(
      importProgressJson(
        JSON.stringify({
          ...base,
          quizAnswers: { q01: 4 },
        })
      ).ok
    ).toBe(false);
    expect(
      importProgressJson(
        JSON.stringify({
          ...base,
          wrongQuizIds: 'q01',
        })
      ).ok
    ).toBe(false);
  });

  it('provides working MemoryStorageAdapter, safe WebLocalStorageAdapter in Node, and NoopSyncRepository', async () => {
    const mem = new MemoryStorageAdapter({ a: '1' });
    expect(mem.getItem('a')).toBe('1');
    expect(mem.setItem('b', '2')).toBe(true);
    expect(mem.getItem('b')).toBe('2');
    mem.removeItem('a');
    expect(mem.getItem('a')).toBeNull();
    mem.clear();
    expect(mem.getItem('b')).toBeNull();

    const web = new WebLocalStorageAdapter();
    expect(web.getItem('missing')).toBeNull();
    expect(web.setItem('k', 'v')).toBe(false);
    web.removeItem('k');

    const sync = new NoopSyncRepository();
    const pushRes = await sync.pushProgress(createDefaultProgress(NOW));
    expect(typeof pushRes.syncedAt).toBe('number');
    expect(await sync.pullProgress()).toBeNull();
  });

  it('computes live course progress for flipped/learning cards, wrong/right quizzes, and boundary percentages', () => {
    // Boundary percentage clamping: 0 stays 0, >=1 out of large total is >=1%, <total never rounds to 100%
    expect(computeProgressPercent(0, 70)).toBe(0);
    expect(computeProgressPercent(0, 0)).toBe(0);
    expect(computeProgressPercent(1, 250)).toBe(1);
    expect(computeProgressPercent(249, 250)).toBe(99);
    expect(computeProgressPercent(70, 70)).toBe(100);

    const cardIds = ['c01', 'c02', 'c03', 'c04'];
    const quizIds = ['q01', 'q02', 'q03', 'q04'];

    // Fresh course -> 0%
    const empty = computeCourseProgress(cardIds, quizIds, createDefaultProgress(NOW));
    expect(empty.completedUnits).toBe(0);
    expect(empty.completedPct).toBe(0);
    expect(empty.studiedCards).toBe(0);
    expect(empty.quizAnswered).toBe(0);

    // Flipped/learning card + wrong quiz both count immediately toward completedUnits & inProgressUnits;
    // orphaned wrongQuizIds entry (not in quizAnswers) must NOT distort quizCorrect.
    const mixed = computeCourseProgress(cardIds, quizIds, {
      cards: {
        c01: {
          easiness: 2.5,
          intervalDays: 0,
          repetitions: 0,
          lapses: 0,
          dueAt: NOW,
          lastRatedAt: null,
          status: 'learning',
        },
        c02: {
          easiness: 2.5,
          intervalDays: 1,
          repetitions: 1,
          lapses: 0,
          dueAt: NOW + DAY_MS,
          lastRatedAt: NOW,
          status: 'mastered',
        },
      },
      quizAnswers: { q01: 0, q02: 2 },
      wrongQuizIds: ['q01', 'q03'], // q03 is orphaned (unanswered)
    });
    expect(mixed.studiedCards).toBe(2);
    expect(mixed.masteredCards).toBe(1);
    expect(mixed.learningCards).toBe(1);
    expect(mixed.quizAnswered).toBe(2);
    expect(mixed.quizWrong).toBe(1);
    expect(mixed.quizCorrect).toBe(1);
    expect(mixed.completedUnits).toBe(4);
    expect(mixed.masteredUnits).toBe(2);
    expect(mixed.inProgressUnits).toBe(2);
    expect(mixed.completedPct).toBe(50);
    expect(mixed.masteredPct).toBe(25);

    // Duplicate, empty, and forbidden IDs are deduplicated & filtered for BOTH numerator and denominator
    const dedup = computeCourseProgress(
      ['c01', 'c01', '', '__proto__', 'c02'],
      ['q01', 'q01', 'constructor'],
      mixed.completedUnits > 0
        ? {
            cards: {
              c01: {
                easiness: 2.5,
                intervalDays: 0,
                repetitions: 0,
                lapses: 0,
                dueAt: 0,
                lastRatedAt: null,
                status: 'learning',
              },
            },
            quizAnswers: { q01: 1 },
            wrongQuizIds: ['q01'],
          }
        : createDefaultProgress(NOW)
    );
    expect(dedup.totalCards).toBe(2);
    expect(dedup.studiedCards).toBe(1);
    expect(dedup.quizTotal).toBe(1);
    expect(dedup.quizAnswered).toBe(1);
    expect(dedup.quizWrong).toBe(1);
    expect(dedup.totalUnits).toBe(3);
    expect(dedup.completedUnits).toBe(2);
    expect(dedup.completedPct).toBe(67);
  });

  it('records flipped flashcards via AppStore.touchFlashcard idempotently while keeping due/unmastered queues & v2 backup valid', () => {
    const storage = new MemoryStorageAdapter();
    const store = new AppStore(storage);
    const rev0 = store.getMutationRevision();

    // First flip transitions untouched card to 'learning' (dueAt=0 for clock-skew safety) and notifies subscribers
    expect(store.touchFlashcard('c01')).toBe(true);
    expect(store.getMutationRevision()).toBe(rev0 + 1);
    expect(store.getProgress().cards['c01']?.status).toBe('learning');
    expect(store.getProgress().cards['c01']?.dueAt).toBe(0);
    expect(store.getProgress().cards['c01']?.lastRatedAt).toBeNull();

    // Second flip on already-learning card is an idempotent no-op
    expect(store.touchFlashcard('c01')).toBe(false);
    expect(store.getMutationRevision()).toBe(rev0 + 1);

    // Persisted unrated flip survives full reload and remains in 'due' & 'unmastered' queues even under backward clock skew
    const reloaded = new AppStore(storage);
    expect(reloaded.getProgress().cards['c01']?.status).toBe('learning');
    const sampleIndex = [
      { id: 'c01', mod: 'm1' as const },
      { id: 'c02', mod: 'm1' as const },
    ];
    expect(buildSessionQueue(sampleIndex, reloaded.getProgress().cards, 'all', 'due', 1000)).toEqual([
      'c01',
      'c02',
    ]);
    expect(buildSessionQueue(sampleIndex, reloaded.getProgress().cards, 'all', 'unmastered', 1000)).toEqual([
      'c01',
      'c02',
    ]);

    // Prototype pollution guard rejects forbidden keys
    expect(store.touchFlashcard('__proto__')).toBe(false);

    // Rating 'good' upgrades learning -> mastered cleanly and round-trips strict v2 JSON
    store.rateFlashcard('c01', 'good');
    expect(store.getProgress().cards['c01']?.status).toBe('mastered');
    expect(store.touchFlashcard('c01')).toBe(false);

    const exported = store.exportJson();
    const imported = importProgressJson(exported);
    expect(imported.ok).toBe(true);
    if (imported.ok) {
      expect(imported.state.cards['c01']?.status).toBe('mastered');
    }
  });
});
