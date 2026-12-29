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
  it('migrates legacy frm_bilingual_demo_v1 state cleanly and ignores unknown keys', () => {
    const legacy = JSON.stringify({
      mastered: { c01: true, c24: true, c99: true, __proto__: true },
      hard: { c01: true, c02: true, invalid: true },
      answers: { q01: 1, q12: 2, q99: 0, q03: 9 },
      wrong: { q12: true, q99: true },
    });

    const state = parseAndMigrateProgress(null, legacy, NOW);
    expect(state.schemaVersion).toBe(2);
    expect(state.cards['c01']).toEqual({
      easiness: 2.5,
      intervalDays: 6,
      repetitions: 2,
      lapses: 0,
      dueAt: NOW + 6 * DAY_MS,
      lastRatedAt: NOW,
      status: 'mastered',
    });
    expect(state.cards['c02']).toEqual({
      easiness: 2.36,
      intervalDays: 1,
      repetitions: 1,
      lapses: 1,
      dueAt: NOW,
      lastRatedAt: NOW,
      status: 'learning',
    });
    expect(state.cards['c24']?.status).toBe('mastered');
    expect(state.cards['c99']).toBeUndefined();
    expect(state.quizAnswers).toEqual({ q01: 1, q12: 2 });
    expect(state.wrongQuizIds).toEqual(['q12']);
  });

  it('falls back safely when v2 JSON is corrupted', () => {
    const legacy = JSON.stringify({ mastered: { c03: true } });
    const withLegacy = parseAndMigrateProgress('{broken json', legacy, NOW);
    expect(withLegacy.cards['c03']?.status).toBe('mastered');

    const fresh = parseAndMigrateProgress('{broken json', '{also broken', NOW);
    expect(fresh).toEqual(createDefaultProgress(NOW));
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
