import { describe, expect, it } from 'vitest';
import { MemoryStorageAdapter, WebLocalStorageAdapter } from '../../src/adapters/storage';
import { NoopSyncRepository } from '../../src/adapters/sync';
import {
  createDefaultProgress,
  exportProgressJson,
  importProgressJson,
  parseAndMigrateProgress,
} from '../../src/core/progress';
import { DAY_MS } from '../../src/core/sm2';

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
});
