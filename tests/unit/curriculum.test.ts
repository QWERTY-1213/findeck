import { describe, expect, it } from 'vitest';
import { searchCurriculum } from '../../src/core/search';
import { FLASHCARDS } from '../../src/data/flashcards';
import { KNOWLEDGE_POINTS } from '../../src/data/knowledgePoints';
import { MODULES, SPINE_NODES } from '../../src/data/modules';
import { QUIZZES } from '../../src/data/quizzes';
import type { ModuleId } from '../../src/data/types';

const MODULE_IDS: readonly ModuleId[] = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6'];
const PLACEHOLDER_RE = /\b(?:TODO|TBD|FIXME|placeholder|lorem ipsum)\b/i;
const HTML_TAG_RE = /<[^>]+>/;

function assertNonEmptyClean(value: string, fieldLabel: string): void {
  expect(value.trim().length, `${fieldLabel} must be non-empty`).toBeGreaterThan(0);
  expect(value, `${fieldLabel} must not contain placeholders`).not.toMatch(PLACEHOLDER_RE);
}

describe('Bilingual Curriculum Integrity & Baseline Parity', () => {
  it('defines 4 spine nodes and 6 modules (m1..m6) with valid cross-references', () => {
    expect(SPINE_NODES).toHaveLength(4);
    expect(MODULES).toHaveLength(6);
    expect(MODULES.map((m) => m.id)).toEqual(MODULE_IDS);

    const modSet = new Set(MODULES.map((m) => m.id));
    for (const node of SPINE_NODES) {
      expect(modSet.has(node.mod)).toBe(true);
      assertNonEmptyClean(node.step, `spine.${node.step}`);
      assertNonEmptyClean(node.titleZh, `spine.${node.step}.titleZh`);
      assertNonEmptyClean(node.titleEn, `spine.${node.step}.titleEn`);
      assertNonEmptyClean(node.subtitleZh, `spine.${node.step}.subtitleZh`);
      assertNonEmptyClean(node.subtitleEn, `spine.${node.step}.subtitleEn`);
    }

    for (const mod of MODULES) {
      assertNonEmptyClean(mod.code, `module.${mod.id}.code`);
      assertNonEmptyClean(mod.titleZh, `module.${mod.id}.titleZh`);
      assertNonEmptyClean(mod.titleEn, `module.${mod.id}.titleEn`);
      assertNonEmptyClean(mod.summaryZh, `module.${mod.id}.summaryZh`);
      assertNonEmptyClean(mod.summaryEn, `module.${mod.id}.summaryEn`);
    }
  });

  it('provides 12 structured KPs (2 per module) with aligned bilingual tables and required diagrams', () => {
    expect(KNOWLEDGE_POINTS).toHaveLength(12);

    const expectedIds = MODULE_IDS.flatMap((m) => [`kp-${m}-1`, `kp-${m}-2`]);
    expect(KNOWLEDGE_POINTS.map((k) => k.id)).toEqual(expectedIds);

    const anchors = new Set<string>();
    for (const kp of KNOWLEDGE_POINTS) {
      expect(anchors.has(kp.anchor)).toBe(false);
      anchors.add(kp.anchor);

      assertNonEmptyClean(kp.modLabelZh, `${kp.id}.modLabelZh`);
      assertNonEmptyClean(kp.modLabelEn, `${kp.id}.modLabelEn`);
      assertNonEmptyClean(kp.titleZh, `${kp.id}.titleZh`);
      assertNonEmptyClean(kp.titleEn, `${kp.id}.titleEn`);
      assertNonEmptyClean(kp.essenceZh, `${kp.id}.essenceZh`);
      assertNonEmptyClean(kp.essenceEn, `${kp.id}.essenceEn`);
      assertNonEmptyClean(kp.formula, `${kp.id}.formula`);
      assertNonEmptyClean(kp.pitfallZh, `${kp.id}.pitfallZh`);
      assertNonEmptyClean(kp.pitfallEn, `${kp.id}.pitfallEn`);

      expect(kp.headersZh.length).toBeGreaterThanOrEqual(2);
      expect(kp.headersEn.length).toBe(kp.headersZh.length);
      expect(kp.rows.length).toBeGreaterThanOrEqual(3);

      for (const h of kp.headersZh) assertNonEmptyClean(h, `${kp.id}.headersZh`);
      for (const h of kp.headersEn) assertNonEmptyClean(h, `${kp.id}.headersEn`);
      for (const row of kp.rows) {
        expect(row.zh.length).toBe(kp.headersZh.length);
        expect(row.en.length).toBe(kp.headersEn.length);
        for (const cell of row.zh) assertNonEmptyClean(cell, `${kp.id}.row.zh`);
        for (const cell of row.en) assertNonEmptyClean(cell, `${kp.id}.row.en`);
      }
    }

    const termKp = KNOWLEDGE_POINTS.find((k) => k.diagram === 'term-structure');
    const bsmKp = KNOWLEDGE_POINTS.find((k) => k.diagram === 'bsm-payoff');
    const ccpKp = KNOWLEDGE_POINTS.find((k) => k.diagram === 'ccp-waterfall');
    expect(termKp?.mod).toBe('m3');
    expect(bsmKp?.mod).toBe('m4');
    expect(ccpKp?.mod).toBe('m6');
  });

  it('provides 24 XSS-safe plain-text flashcards (c01..c24, 4 per module) with valid kpId foreign keys', () => {
    expect(FLASHCARDS).toHaveLength(24);
    const kpMap = new Map(KNOWLEDGE_POINTS.map((kp) => [kp.id, kp]));

    const expectedCardIds = Array.from({ length: 24 }, (_, idx) =>
      `c${String(idx + 1).padStart(2, '0')}`
    );
    expect(FLASHCARDS.map((c) => c.id)).toEqual(expectedCardIds);

    const perMod: Record<ModuleId, number> = { m1: 0, m2: 0, m3: 0, m4: 0, m5: 0, m6: 0 };
    for (const card of FLASHCARDS) {
      perMod[card.mod] += 1;
      const kp = kpMap.get(card.kpId);
      expect(kp, `Missing KP ${card.kpId} for card ${card.id}`).toBeDefined();
      expect(kp?.mod).toBe(card.mod);

      assertNonEmptyClean(card.qZh, `${card.id}.qZh`);
      assertNonEmptyClean(card.qEn, `${card.id}.qEn`);
      assertNonEmptyClean(card.aZh, `${card.id}.aZh`);
      assertNonEmptyClean(card.aEn, `${card.id}.aEn`);

      expect(card.aZh, `${card.id}.aZh must be plain text`).not.toMatch(HTML_TAG_RE);
      expect(card.aEn, `${card.id}.aEn must be plain text`).not.toMatch(HTML_TAG_RE);
      expect(card.qZh, `${card.id}.qZh must be plain text`).not.toMatch(HTML_TAG_RE);
      expect(card.qEn, `${card.id}.qEn must be plain text`).not.toMatch(HTML_TAG_RE);

      if (card.takeawaysZh) {
        expect(card.takeawaysZh.length).toBeGreaterThan(0);
        for (const t of card.takeawaysZh) {
          assertNonEmptyClean(t, `${card.id}.takeawaysZh`);
          expect(t).not.toMatch(HTML_TAG_RE);
        }
      }
      if (card.takeawaysEn) {
        expect(card.takeawaysEn.length).toBeGreaterThan(0);
        for (const t of card.takeawaysEn) {
          assertNonEmptyClean(t, `${card.id}.takeawaysEn`);
          expect(t).not.toMatch(HTML_TAG_RE);
        }
      }
      if (card.formula !== undefined) {
        assertNonEmptyClean(card.formula, `${card.id}.formula`);
      }
    }

    for (const mod of MODULE_IDS) {
      expect(perMod[mod], `Module ${mod} flashcard count`).toBe(4);
    }
  });

  it('provides 24 bilingual MCQs (q01..q24, 4 per module) with valid options, answers, and trapNotes', () => {
    expect(QUIZZES).toHaveLength(24);
    const kpMap = new Map(KNOWLEDGE_POINTS.map((kp) => [kp.id, kp]));

    const expectedQuizIds = Array.from({ length: 24 }, (_, idx) =>
      `q${String(idx + 1).padStart(2, '0')}`
    );
    expect(QUIZZES.map((q) => q.id)).toEqual(expectedQuizIds);

    const perMod: Record<ModuleId, number> = { m1: 0, m2: 0, m3: 0, m4: 0, m5: 0, m6: 0 };
    for (const q of QUIZZES) {
      perMod[q.mod] += 1;
      const kp = kpMap.get(q.kpId);
      expect(kp, `Missing KP ${q.kpId} for quiz ${q.id}`).toBeDefined();
      expect(kp?.mod).toBe(q.mod);

      assertNonEmptyClean(q.topicZh, `${q.id}.topicZh`);
      assertNonEmptyClean(q.topicEn, `${q.id}.topicEn`);
      assertNonEmptyClean(q.qZh, `${q.id}.qZh`);
      assertNonEmptyClean(q.qEn, `${q.id}.qEn`);
      assertNonEmptyClean(q.expZh, `${q.id}.expZh`);
      assertNonEmptyClean(q.expEn, `${q.id}.expEn`);
      assertNonEmptyClean(q.trapNotesZh, `${q.id}.trapNotesZh`);
      assertNonEmptyClean(q.trapNotesEn, `${q.id}.trapNotesEn`);

      expect(q.optsZh).toHaveLength(4);
      expect(q.optsEn).toHaveLength(4);
      expect(new Set(q.optsZh).size).toBe(4);
      expect(new Set(q.optsEn).size).toBe(4);
      for (const opt of q.optsZh) assertNonEmptyClean(opt, `${q.id}.optsZh`);
      for (const opt of q.optsEn) assertNonEmptyClean(opt, `${q.id}.optsEn`);
      expect([0, 1, 2, 3]).toContain(q.ans);
    }

    for (const mod of MODULE_IDS) {
      expect(perMod[mod], `Module ${mod} quiz count`).toBe(4);
    }
  });

  it('preserves semantic legacy ID alignment (c01..c16, q01..q12) and 100% baseline topic parity', () => {
    const legacyCardModules: Record<string, ModuleId> = {
      c01: 'm1', c02: 'm1', c03: 'm1',
      c04: 'm2', c05: 'm2', c06: 'm2',
      c07: 'm3', c08: 'm3', c09: 'm3', c10: 'm3',
      c11: 'm4', c12: 'm4', c13: 'm4',
      c14: 'm5', c15: 'm5',
      c16: 'm6',
    };
    const cardMap = new Map(FLASHCARDS.map((c) => [c.id, c]));
    for (const [id, expectedMod] of Object.entries(legacyCardModules)) {
      expect(cardMap.get(id)?.mod, `Legacy card ${id} module alignment`).toBe(expectedMod);
    }

    const legacyQuizModules: Record<string, { mod: ModuleId; ans: 0 | 1 | 2 | 3 }> = {
      q01: { mod: 'm1', ans: 1 },
      q02: { mod: 'm1', ans: 1 },
      q03: { mod: 'm1', ans: 2 },
      q04: { mod: 'm2', ans: 2 },
      q05: { mod: 'm2', ans: 1 },
      q06: { mod: 'm2', ans: 1 },
      q07: { mod: 'm3', ans: 1 },
      q08: { mod: 'm3', ans: 1 },
      q09: { mod: 'm4', ans: 1 },
      q10: { mod: 'm4', ans: 1 },
      q11: { mod: 'm5', ans: 1 },
      q12: { mod: 'm6', ans: 2 },
    };
    const quizMap = new Map(QUIZZES.map((q) => [q.id, q]));
    for (const [id, expected] of Object.entries(legacyQuizModules)) {
      const q = quizMap.get(id);
      expect(q?.mod, `Legacy quiz ${id} module alignment`).toBe(expected.mod);
      expect(q?.ans, `Legacy quiz ${id} answer alignment`).toBe(expected.ans);
    }

    const requiredBaselineTerms = [
      'Moral Hazard',
      'MNPI',
      'Closed-end',
      'Merger Arbitrage',
      'HWM',
      'Maintenance Margin',
      'Open Interest',
      'Market-if-Touched',
      'G20',
      'Lease Rate',
      'Backwardation',
      'CTD',
      'Put-Call Parity',
      'Knock-out',
      'Short Straddle',
      'Lookback',
      'Bankruptcy Remoteness',
      'WAC',
      'Longevity',
      'Solvency II',
      'Default Waterfall',
      'Procyclicality',
      'LME',
      'Close-out Netting',
    ];

    const corpus = {
      knowledgePoints: KNOWLEDGE_POINTS,
      flashcards: FLASHCARDS,
      quizzes: QUIZZES,
    };
    for (const term of requiredBaselineTerms) {
      const res = searchCurriculum(term, corpus);
      const totalHits = res.knowledgePoints.length + res.flashcards.length + res.quizzes.length;
      expect(totalHits, `Baseline topic "${term}" must appear in curriculum`).toBeGreaterThan(0);
    }
  });
});
