import { describe, expect, it } from 'vitest';
import { MemoryStorageAdapter } from '../../src/adapters/storage';
import {
  calcBetaHedge,
  calcBsmOption,
  calcHedgeFundFee,
  calcIrp,
  calcMarginPath,
  normCdf,
} from '../../src/core/finance';
import {
  createDefaultProgress,
  exportProgressJson,
  importProgressJson,
  parseAndMigrateProgress,
} from '../../src/core/progress';
import { searchCurriculum } from '../../src/core/search';
import {
  buildSessionQueue,
  createInitialCardState,
  rateCard,
} from '../../src/core/sm2';
import { FLASHCARDS } from '../../src/data/flashcards';
import { KNOWLEDGE_POINTS } from '../../src/data/knowledgePoints';
import { QUIZZES } from '../../src/data/quizzes';
import { AppStore } from '../../src/ui/store';

describe('Gate 2 Challenger Empirical Probes', () => {
  describe('1. Finance Reference-Differential & Numerical Stress Probes', () => {
    it('Put-Call Parity holds across standard, deep ITM/OTM, dividend, negative-rate, and extreme maturities/vols', () => {
      const cases = [
        { S: 100, K: 100, rPct: 5, qPct: 2, sigmaPct: 20, T: 1 },
        { S: 1e-6, K: 1e-6, rPct: 3, qPct: 1, sigmaPct: 0.01, T: 0.25 },
        { S: 1e-6, K: 1e-6, rPct: 5, qPct: 2, sigmaPct: 500, T: 50 },
        { S: 1e9, K: 1e9, rPct: 5, qPct: 2, sigmaPct: 25, T: 10 },
        { S: 1e9, K: 1e9, rPct: 4, qPct: 1, sigmaPct: 500, T: 50 },
        { S: 100, K: 250, rPct: -1.5, qPct: 3.5, sigmaPct: 0.01, T: 50 },
        { S: 100, K: 50, rPct: 10, qPct: 0, sigmaPct: 150, T: 0 },
        { S: 1e-6, K: 1e9, rPct: 5, qPct: 0, sigmaPct: 30, T: 5 },
      ];

      for (const c of cases) {
        const res = calcBsmOption(c);
        expect(res.ok).toBe(true);
        if (!res.ok) continue;

        const r = c.rPct / 100;
        const q = c.qPct / 100;
        const lhs = res.data.callPrice + c.K * Math.exp(-r * c.T);
        const rhs = res.data.putPrice + c.S * Math.exp(-q * c.T);
        expect(Number.isFinite(lhs)).toBe(true);
        expect(Number.isFinite(rhs)).toBe(true);
        const scale = Math.max(1, c.S, c.K);
        // Relative parity within 1e-10 (and absolute within 1e-10 for unit-scale strikes)
        expect(Math.abs(lhs - rhs) / scale).toBeLessThan(1e-10);
        if (scale <= 1000) {
          expect(Math.abs(lhs - rhs)).toBeLessThan(1e-10);
        }
      }
    });

    it('BSM Greeks match central finite differences across ATM, ITM, OTM, dividend, and negative-rate regimes', () => {
      const regimes = [
        { S: 100, K: 100, rPct: 5, qPct: 2, sigmaPct: 20, T: 1 },
        { S: 135, K: 100, rPct: 4.5, qPct: 3.2, sigmaPct: 35, T: 2.5 },
        { S: 72, K: 100, rPct: -0.75, qPct: 1.5, sigmaPct: 45, T: 0.25 },
      ];

      for (const baseIn of regimes) {
        const base = calcBsmOption(baseIn);
        expect(base.ok).toBe(true);
        if (!base.ok) continue;
        const d = base.data;

        const hS = baseIn.S * 1e-4;
        const upS = calcBsmOption({ ...baseIn, S: baseIn.S + hS });
        const dnS = calcBsmOption({ ...baseIn, S: baseIn.S - hS });
        expect(upS.ok && dnS.ok).toBe(true);
        if (upS.ok && dnS.ok) {
          const fdCallDelta = (upS.data.callPrice - dnS.data.callPrice) / (2 * hS);
          const fdPutDelta = (upS.data.putPrice - dnS.data.putPrice) / (2 * hS);
          const fdGamma =
            (upS.data.callPrice - 2 * d.callPrice + dnS.data.callPrice) / (hS * hS);

          expect(d.callDelta).toBeCloseTo(fdCallDelta, 5);
          expect(d.putDelta).toBeCloseTo(fdPutDelta, 5);
          expect(d.gamma).toBeCloseTo(fdGamma, 4);
        }

        const hSig = 0.01;
        const upSig = calcBsmOption({ ...baseIn, sigmaPct: baseIn.sigmaPct + hSig });
        const dnSig = calcBsmOption({ ...baseIn, sigmaPct: baseIn.sigmaPct - hSig });
        if (upSig.ok && dnSig.ok) {
          const fdVega = (upSig.data.callPrice - dnSig.data.callPrice) / (2 * hSig);
          expect(d.vega).toBeCloseTo(fdVega, 4);
        }

        const hR = 0.01;
        const upR = calcBsmOption({ ...baseIn, rPct: baseIn.rPct + hR });
        const dnR = calcBsmOption({ ...baseIn, rPct: baseIn.rPct - hR });
        if (upR.ok && dnR.ok) {
          const fdCallRho = (upR.data.callPrice - dnR.data.callPrice) / (2 * hR);
          const fdPutRho = (upR.data.putPrice - dnR.data.putPrice) / (2 * hR);
          expect(d.callRho).toBeCloseTo(fdCallRho, 4);
          expect(d.putRho).toBeCloseTo(fdPutRho, 4);
        }

        const hT = 1e-4;
        const upT = calcBsmOption({ ...baseIn, T: baseIn.T + hT });
        const dnT = calcBsmOption({ ...baseIn, T: baseIn.T - hT });
        if (upT.ok && dnT.ok) {
          const fdCallThetaDaily = -((upT.data.callPrice - dnT.data.callPrice) / (2 * hT)) / 365;
          const fdPutThetaDaily = -((upT.data.putPrice - dnT.data.putPrice) / (2 * hT)) / 365;
          expect(d.callThetaDaily).toBeCloseTo(fdCallThetaDaily, 5);
          expect(d.putThetaDaily).toBeCloseTo(fdPutThetaDaily, 5);
        }
      }
    });

    it('normCdf handles extreme tails and non-finite inputs without crashing', () => {
      expect(normCdf(10)).toBeCloseTo(1, 10);
      expect(normCdf(-10)).toBeCloseTo(0, 10);
      expect(normCdf(Infinity)).toBe(1);
      expect(normCdf(-Infinity)).toBe(0);
      expect(Number.isNaN(normCdf(Number.NaN))).toBe(true);
    });

    it('rejects NaN, Infinity, -Infinity, negative prices, mm > im, and extreme invalid domain inputs', () => {
      for (const bad of [Number.NaN, Infinity, -Infinity, -1, 0]) {
        expect(
          calcBsmOption({ S: bad, K: 100, rPct: 5, qPct: 0, sigmaPct: 20, T: 1 }).ok
        ).toBe(false);
        expect(
          calcBsmOption({ S: 100, K: bad, rPct: 5, qPct: 0, sigmaPct: 20, T: 1 }).ok
        ).toBe(false);
        expect(
          calcBsmOption({ S: 100, K: 100, rPct: 5, qPct: 0, sigmaPct: bad, T: 1 }).ok
        ).toBe(false);
        expect(
          calcIrp({
            spot: bad,
            tenorYears: 1,
            baseRatePct: 2,
            quoteRatePct: 3,
            compounding: 'annual',
          }).ok
        ).toBe(false);
        expect(
          calcBetaHedge({
            portfolioValueWan: 1000,
            currentBeta: 1,
            targetBeta: 0,
            futuresPrice: bad,
            multiplier: 300,
          }).ok
        ).toBe(false);
        expect(
          calcMarginPath({
            contractCount: 1,
            multiplier: 300,
            imPerContract: 10000,
            mmPerContract: 7000,
            entryPrice: bad,
            direction: 'long',
            prices: [100],
          }).ok
        ).toBe(false);
      }

      // Negative market option prices
      expect(
        calcBsmOption({
          S: 100,
          K: 100,
          rPct: 5,
          qPct: 0,
          sigmaPct: 20,
          T: 1,
          marketCall: -0.01,
          marketPut: 5,
        }).ok
      ).toBe(false);
      expect(
        calcBsmOption({
          S: 100,
          K: 100,
          rPct: 5,
          qPct: 0,
          sigmaPct: 20,
          T: 1,
          marketCall: 5,
          marketPut: -0.01,
        }).ok
      ).toBe(false);

      // mmPerContract > imPerContract
      expect(
        calcMarginPath({
          contractCount: 1,
          multiplier: 300,
          imPerContract: 90000,
          mmPerContract: 90001,
          entryPrice: 4000,
          direction: 'long',
          prices: [3900],
        }).ok
      ).toBe(false);
    });

    it('handles priorLossCarryPct=99.99 cleanly without NaN or Infinity', () => {
      const res = calcHedgeFundFee({
        grossReturnPct: 50,
        hurdlePct: 5,
        hurdleType: 'hard',
        priorLossCarryPct: 99.99,
      });
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(Number.isFinite(res.data.hwmRecoveryNeededPct)).toBe(true);
        expect(res.data.hwmRecoveryNeededPct).toBeCloseTo(999900, 1);
        expect(res.data.incentiveFee).toBe(0);
        expect(Number.isFinite(res.data.netReturnPct)).toBe(true);
        expect(Number.isFinite(res.data.newLossCarryPct)).toBe(true);
      }
    });

    it('calcBetaHedge never leaks Infinity/NaN inside { ok: true } results on extreme portfolio/contract scale', () => {
      const betaOverflow = calcBetaHedge({
        portfolioValueWan: 1e306,
        currentBeta: 1,
        targetBeta: 2,
        futuresPrice: 1,
        multiplier: 1,
      });
      if (betaOverflow.ok) {
        expect(Number.isFinite(betaOverflow.data.contractsExact)).toBe(true);
        expect(Number.isFinite(betaOverflow.data.contractsRounded)).toBe(true);
      }
    });

    it('calcIrp never leaks Infinity/NaN inside { ok: true } results on extreme spot/forwardPoints', () => {
      const irpOverflow = calcIrp({
        spot: 1e305,
        tenorYears: 1,
        baseRatePct: 0,
        quoteRatePct: 50,
        compounding: 'annual',
      });
      if (irpOverflow.ok) {
        expect(Number.isFinite(irpOverflow.data.forwardPoints)).toBe(true);
      }
    });

    it('calcBsmOption never leaks Infinity/NaN inside { ok: true } results on extreme negative rate * T', () => {
      const bsmRateOverflow = calcBsmOption({
        S: 100,
        K: 100,
        rPct: -5000,
        qPct: 0,
        sigmaPct: 20,
        T: 50,
      });
      if (bsmRateOverflow.ok) {
        expect(Number.isFinite(bsmRateOverflow.data.callPrice)).toBe(true);
        expect(Number.isFinite(bsmRateOverflow.data.putPrice)).toBe(true);
      }
    });

    it('calcBsmOption never leaks Infinity/NaN inside { ok: true } results on subnormal S * sigma * sqrt(T) underflow', () => {
      const bsmUnderflow = calcBsmOption({
        S: 1e-300,
        K: 1e-300,
        rPct: 5,
        qPct: 0,
        sigmaPct: 0.01,
        T: 1e-10,
      });
      if (bsmUnderflow.ok) {
        expect(Number.isFinite(bsmUnderflow.data.gamma)).toBe(true);
        expect(Number.isFinite(bsmUnderflow.data.callPrice)).toBe(true);
      }
    });
  });

  describe('2. State, SM-2, Prototype Pollution & XSS Probes', () => {
    it('blocks prototype pollution attempts in importProgressJson and parseAndMigrateProgress', () => {
      const payloads = [
        '{"__proto__":{"polluted":true},"schemaVersion":2,"lang":"bi","theme":"light","cards":{},"quizAnswers":{},"wrongQuizIds":[],"bookmarkedKpIds":[],"updatedAt":1}',
        '{"schemaVersion":2,"lang":"bi","theme":"light","cards":{"__proto__":{"easiness":2.5,"intervalDays":1,"repetitions":1,"lapses":0,"dueAt":1,"lastRatedAt":1,"status":"learning"}},"quizAnswers":{},"wrongQuizIds":[],"bookmarkedKpIds":[],"updatedAt":1}',
        '{"schemaVersion":2,"lang":"bi","theme":"light","cards":{},"quizAnswers":{"constructor":1},"wrongQuizIds":[],"bookmarkedKpIds":[],"updatedAt":1}',
        '{"schemaVersion":2,"lang":"bi","theme":"light","cards":{},"quizAnswers":{},"wrongQuizIds":["__proto__"],"bookmarkedKpIds":[],"updatedAt":1}',
        '{"schemaVersion":2,"lang":"bi","theme":"light","cards":{},"quizAnswers":{},"wrongQuizIds":[],"bookmarkedKpIds":["prototype"],"updatedAt":1}',
      ];

      for (const payload of payloads) {
        const imp = importProgressJson(payload, 1000);
        // Either rejected or ignored cleanly, but NEVER pollutes Object.prototype
        expect(({} as Record<string, unknown>).polluted).toBeUndefined();
        expect((Object.prototype as Record<string, unknown>).polluted).toBeUndefined();
        if (payload.includes('"cards":{"__proto__') || payload.includes('"constructor"') || payload.includes('["__proto__"]') || payload.includes('["prototype"]')) {
          expect(imp.ok).toBe(false);
        }
      }

      // Partial v2 recovery prototype pollution probe
      const partialPollute =
        '{"__proto__":{"polluted":true},"cards":{"__proto__":{"easiness":2.5,"intervalDays":1,"repetitions":1,"lapses":0,"dueAt":1000,"lastRatedAt":1000,"status":"mastered"},"c01":{"easiness":2.5,"intervalDays":6,"repetitions":2,"lapses":0,"dueAt":1000,"lastRatedAt":1000,"status":"mastered"}},"quizAnswers":{"constructor":1},"wrongQuizIds":["prototype"],"bookmarkedKpIds":["__proto__"]}';
      const recovered = parseAndMigrateProgress(partialPollute, 1000);
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
      expect((Object.prototype as Record<string, unknown>).polluted).toBeUndefined();
      expect(recovered.cards['c01']?.status).toBe('mastered');
      expect(Object.prototype.hasOwnProperty.call(recovered.cards, '__proto__')).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(recovered.quizAnswers, 'constructor')).toBe(false);
      expect(recovered.wrongQuizIds).toEqual([]);
      expect(recovered.bookmarkedKpIds).toEqual([]);
    });

    it('clamps easiness >= 1.3 and keeps all SM-2 counters finite across 100 consecutive Again lapses and 100 Easy ratings', () => {
      let state = createInitialCardState(1_700_000_000_000);
      for (let i = 0; i < 100; i += 1) {
        state = rateCard(state, 'again', 1_700_000_000_000 + i * 1000);
        expect(state.easiness).toBeGreaterThanOrEqual(1.3);
        expect(Number.isFinite(state.easiness)).toBe(true);
        expect(state.repetitions).toBe(0);
        expect(state.intervalDays).toBe(0);
        expect(state.lapses).toBe(i + 1);
        expect(state.status).toBe('learning');
      }

      // Recover with 100 consecutive Easy ratings
      for (let i = 0; i < 100; i += 1) {
        state = rateCard(state, 'easy', 1_700_001_000_000 + i * 1000);
        expect(Number.isFinite(state.easiness)).toBe(true);
        expect(Number.isFinite(state.intervalDays)).toBe(true);
        expect(Number.isFinite(state.dueAt)).toBe(true);
      }
      expect(state.status).toBe('mastered');
    });

    it('handles XSS payloads safely in searchCurriculum and progress export/import round-trip', () => {
      const xssPayloads = [
        '<script>alert(1)</script>',
        '<img src=x onerror=alert(1)>',
        '" onmouseover="alert(1)" autofocus="',
        'javascript:alert(document.cookie)',
      ];

      for (const payload of xssPayloads) {
        const hits = searchCurriculum(payload, {
          knowledgePoints: KNOWLEDGE_POINTS,
          flashcards: FLASHCARDS,
          quizzes: QUIZZES,
        });
        expect(hits.knowledgePoints).toEqual([]);
        expect(hits.flashcards).toEqual([]);
        expect(hits.quizzes).toEqual([]);
      }

      // Imported state with XSS string in wrongQuizIds / bookmarkedKpIds
      const base = createDefaultProgress(1000);
      base.bookmarkedKpIds = ['<img src=x onerror=alert(1)>'];
      const exported = exportProgressJson(base);
      const reimported = importProgressJson(exported, 2000);
      expect(reimported.ok).toBe(true);
    });
  });

  describe('3. AppStore & Queue State Integrity Probes', () => {
    it('rebuilds due queue cleanly after AppStore.resetAllProgress()', () => {
      const mem = new MemoryStorageAdapter();
      const store = new AppStore(mem);

      // Rate all 24 flashcards as good -> 0 cards due
      for (const card of FLASHCARDS) {
        store.rateFlashcard(card.id, 'good');
      }
      const dueBeforeReset = buildSessionQueue(
        FLASHCARDS,
        store.getProgress().cards,
        'all',
        'due',
        Date.now()
      );
      expect(dueBeforeReset).toHaveLength(0);

      // Reset progress
      store.resetAllProgress();
      const dueAfterReset = buildSessionQueue(
        FLASHCARDS,
        store.getProgress().cards,
        'all',
        'due',
        Date.now()
      );
      expect(dueAfterReset).toHaveLength(FLASHCARDS.length);
    });
  });
});
