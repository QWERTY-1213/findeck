// @ts-expect-error Node built-in module (Vitest runs in Node; @types/node is not in devDependencies)
import fs from 'node:fs';
// @ts-expect-error Node built-in module (Vitest runs in Node; @types/node is not in devDependencies)
import path from 'node:path';
// @ts-expect-error Node built-in module (Vitest runs in Node; @types/node is not in devDependencies)
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { MemoryStorageAdapter } from '../../src/adapters/storage';
import {
  calcBetaHedge,
  calcBsmOption,
  calcHedgeFundFee,
  calcIrp,
  calcMarginPath,
} from '../../src/core/finance';
import {
  exportProgressJson,
  importProgressJson,
  parseAndMigrateProgress,
  STORAGE_KEY,
} from '../../src/core/progress';
import { computeQuizAnalytics, gradeQuizAnswer } from '../../src/core/quiz';
import { searchCurriculum } from '../../src/core/search';
import {
  buildSessionQueue,
  createInitialCardState,
  DAY_MS,
  previewIntervals,
  rateCard,
} from '../../src/core/sm2';
import { FLASHCARDS } from '../../src/data/flashcards';
import { KNOWLEDGE_POINTS } from '../../src/data/knowledgePoints';
import { QUIZZES } from '../../src/data/quizzes';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FINDECK_ROOT = path.resolve(__dirname, '../..');

const BASE_TIME = 1_720_000_000_000;

interface DirentLike {
  name: string;
  isDirectory(): boolean;
  isFile(): boolean;
}

function collectTsFiles(dirPath: string): string[] {
  const entries = fs.readdirSync(dirPath, { withFileTypes: true }) as DirentLike[];
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dirPath, entry.name) as string;
    if (entry.isDirectory()) {
      files.push(...collectTsFiles(full));
    } else if (entry.isFile() && entry.name.endsWith('.ts')) {
      files.push(full);
    }
  }
  return files;
}

describe('FinDeck Black-Box Acceptance & Integration Suite', () => {
  describe('1. End-to-End Learning Workflow (Storage -> Search -> SM-2 -> Quiz -> Export/Import)', () => {
    it('completes a full multi-day study cycle across curriculum, SM-2 queue, quiz wrong-book, and JSON backup', () => {
      const storage = new MemoryStorageAdapter();

      // Step 1: Cold start from empty storage initializes clean v2 defaults
      let state = parseAndMigrateProgress(
        storage.getItem(STORAGE_KEY),
        BASE_TIME
      );
      expect(state.schemaVersion).toBe(2);
      expect(state.cards).toEqual({});
      expect(state.wrongQuizIds).toEqual([]);

      // Step 2: Search curriculum for Put-Call Parity & navigate to KP -> Cards -> Quizzes
      const searchHits = searchCurriculum('Put-Call Parity', {
        knowledgePoints: KNOWLEDGE_POINTS,
        flashcards: FLASHCARDS,
        quizzes: QUIZZES,
      });
      expect(searchHits.knowledgePoints.length).toBeGreaterThanOrEqual(1);
      expect(searchHits.flashcards.length).toBeGreaterThanOrEqual(1);
      expect(searchHits.quizzes.length).toBeGreaterThanOrEqual(1);

      const targetKp = searchHits.knowledgePoints[0].item;
      const relatedCards = FLASHCARDS.filter((c) => c.kpId === targetKp.id);
      const relatedQuizzes = QUIZZES.filter((q) => q.kpId === targetKp.id);
      expect(relatedCards.length).toBeGreaterThanOrEqual(1);
      expect(relatedQuizzes.length).toBeGreaterThanOrEqual(1);

      state = {
        ...state,
        bookmarkedKpIds: [targetKp.id],
        updatedAt: BASE_TIME + 1000,
      };

      // Step 3: Build initial due queue for target module & run SM-2 ratings
      const targetMod = targetKp.mod;
      const initialQueue = buildSessionQueue(
        FLASHCARDS,
        state.cards,
        targetMod,
        'due',
        BASE_TIME
      );
      expect(initialQueue).toHaveLength(4);

      const [firstCardId, secondCardId, thirdCardId, fourthCardId] = initialQueue;
      const firstInit = createInitialCardState(BASE_TIME);
      expect(previewIntervals(firstInit, BASE_TIME)).toEqual({
        again: 0,
        hard: 1,
        good: 1,
        easy: 4,
      });

      // Rate first card 'again' -> stays due now, status 'learning'
      // Rate second card 'good' -> due +1d, status 'mastered'
      // Rate third card 'easy' -> due +4d, status 'mastered'
      state = {
        ...state,
        cards: {
          ...state.cards,
          [firstCardId]: rateCard(firstInit, 'again', BASE_TIME),
          [secondCardId]: rateCard(createInitialCardState(BASE_TIME), 'good', BASE_TIME),
          [thirdCardId]: rateCard(createInitialCardState(BASE_TIME), 'easy', BASE_TIME),
        },
        updatedAt: BASE_TIME + 2000,
      };

      // Immediately after: only first (lapsed) and fourth (unrated) remain due in targetMod
      const dueSameDay = buildSessionQueue(
        FLASHCARDS,
        state.cards,
        targetMod,
        'due',
        BASE_TIME + 60_000
      );
      expect(dueSameDay).toEqual([firstCardId, fourthCardId]);

      // Unmastered queue also contains only first (learning) and fourth (new)
      const unmastered = buildSessionQueue(
        FLASHCARDS,
        state.cards,
        targetMod,
        'unmastered',
        BASE_TIME + 60_000
      );
      expect(unmastered).toEqual([firstCardId, fourthCardId]);

      // Advance clock by 2 days -> secondCard (due +1d) becomes due again; thirdCard (due +4d) does not
      const dueDay2 = buildSessionQueue(
        FLASHCARDS,
        state.cards,
        targetMod,
        'due',
        BASE_TIME + 2 * DAY_MS
      );
      expect(dueDay2).toEqual([firstCardId, secondCardId, fourthCardId]);

      // Step 4: Answer quizzes — intentionally miss one, answer one correctly, verify analytics & correction
      const qTarget = relatedQuizzes[0];
      const wrongChoice = (qTarget.ans + 1) % 4;
      state = gradeQuizAnswer(qTarget, wrongChoice, state, BASE_TIME + 3000);
      expect(state.wrongQuizIds).toContain(qTarget.id);

      const qOther = QUIZZES.find((q) => q.id !== qTarget.id && q.mod === 'm1')!;
      state = gradeQuizAnswer(qOther, qOther.ans, state, BASE_TIME + 4000);

      const midAnalytics = computeQuizAnalytics(QUIZZES, state.quizAnswers);
      expect(midAnalytics.total).toBe(24);
      expect(midAnalytics.answered).toBe(2);
      expect(midAnalytics.correct).toBe(1);
      expect(midAnalytics.wrong).toBe(1);
      expect(midAnalytics.byModule[qTarget.mod].wrong).toBe(1);
      expect(midAnalytics.byModule.m1.correct).toBe(1);

      // Re-answer qTarget correctly -> clears from wrongQuizIds
      state = gradeQuizAnswer(qTarget, qTarget.ans, state, BASE_TIME + 5000);
      expect(state.wrongQuizIds).toEqual([]);
      const finalAnalytics = computeQuizAnalytics(QUIZZES, state.quizAnswers);
      expect(finalAnalytics.answered).toBe(2);
      expect(finalAnalytics.correct).toBe(2);
      expect(finalAnalytics.wrong).toBe(0);

      // Step 5: Persist to MemoryStorageAdapter, export JSON, wipe storage, import back & verify equality
      state = { ...state, lang: 'en', theme: 'dark' };
      const exported = exportProgressJson(state);
      expect(storage.setItem(STORAGE_KEY, exported)).toBe(true);

      const reloadedFromAdapter = parseAndMigrateProgress(
        storage.getItem(STORAGE_KEY),
        BASE_TIME + 6000
      );
      expect(reloadedFromAdapter).toEqual(state);

      storage.clear();
      expect(storage.getItem(STORAGE_KEY)).toBeNull();

      const imported = importProgressJson(exported, BASE_TIME + 7000);
      expect(imported.ok).toBe(true);
      if (imported.ok) {
        storage.setItem(STORAGE_KEY, exportProgressJson(imported.state));
        const restored = parseAndMigrateProgress(storage.getItem(STORAGE_KEY));
        expect(restored).toEqual(state);
      }
    });

    it('recovers partial v2 data from MemoryStorageAdapter and seamlessly integrates with SM-2 & Quiz engines', () => {
      const partialPayload = JSON.stringify({
        lang: 'invalid-lang',
        cards: {
          c01: {
            easiness: 2.5,
            intervalDays: 6,
            repetitions: 2,
            lapses: 0,
            dueAt: BASE_TIME + 6 * DAY_MS,
            lastRatedAt: BASE_TIME,
            status: 'mastered',
          },
          c02: {
            easiness: 2.36,
            intervalDays: 1,
            repetitions: 1,
            lapses: 1,
            dueAt: BASE_TIME,
            lastRatedAt: BASE_TIME,
            status: 'learning',
          },
        },
        quizAnswers: { q01: QUIZZES[0].ans, q02: (QUIZZES[1].ans + 1) % 4 },
        wrongQuizIds: ['q02'],
      });
      const storage = new MemoryStorageAdapter({
        [STORAGE_KEY]: partialPayload,
      });

      const recovered = parseAndMigrateProgress(
        storage.getItem(STORAGE_KEY),
        BASE_TIME
      );
      expect(recovered.schemaVersion).toBe(2);
      expect(recovered.lang).toBe('bi');
      expect(recovered.cards['c01']?.status).toBe('mastered');
      expect(recovered.cards['c02']?.status).toBe('learning');

      const queueAllDue = buildSessionQueue(
        FLASHCARDS,
        recovered.cards,
        'm1',
        'due',
        BASE_TIME + 1000
      );
      const expectedM1Due = FLASHCARDS.filter((c) => c.mod === 'm1' && c.id !== 'c01').map(
        (c) => c.id
      );
      // c01 is due at BASE_TIME + 6d (excluded), c02 is due at BASE_TIME (included), c03 & c17 are new (included)
      expect(queueAllDue).toEqual(expectedM1Due);
      expect(queueAllDue).toEqual(['c02', 'c03', 'c17']);

      const analytics = computeQuizAnalytics(QUIZZES, recovered.quizAnswers);
      expect(analytics.answered).toBe(2);
      expect(analytics.correct).toBe(1);
      expect(analytics.wrong).toBe(1);
    });
  });

  describe('2. Textbook & FRM Quantitative Benchmark Verification (All 5 Kernels)', () => {
    it('Kernel 1 (Beta Hedge): verifies Hull S&P 500 full & partial beta adjustment + cross-hedge MVHR', () => {
      // Example: $5M portfolio (5000 wan), beta 1.5 -> target beta 0.75, index futures 4000 * 250 = 100 wan/contract
      const partial = calcBetaHedge({
        portfolioValueWan: 5000,
        currentBeta: 1.5,
        targetBeta: 0.75,
        futuresPrice: 4000,
        multiplier: 250,
        rho: 0.9,
        sigmaSpot: 0.25,
        sigmaFutures: 0.2,
      });
      expect(partial.ok).toBe(true);
      if (partial.ok) {
        expect(partial.data.contractValueWan).toBe(100);
        expect(partial.data.contractsExact).toBeCloseTo(-37.5, 10);
        expect(partial.data.contractsRounded).toBe(38);
        expect(partial.data.direction).toBe('short');
        // h* = 0.9 * (0.25 / 0.20) = 1.125
        expect(partial.data.minVarianceRatio).toBeCloseTo(1.125, 10);
      }

      // Full hedge to targetBeta = 0
      const zeroBeta = calcBetaHedge({
        portfolioValueWan: 3000,
        currentBeta: 1.2,
        targetBeta: 0,
        futuresPrice: 3000,
        multiplier: 200,
      });
      expect(zeroBeta.ok).toBe(true);
      if (zeroBeta.ok) {
        expect(zeroBeta.data.contractValueWan).toBe(60);
        expect(zeroBeta.data.contractsExact).toBeCloseTo(-60, 10);
        expect(zeroBeta.data.direction).toBe('short');
        expect(zeroBeta.data.minVarianceRatio).toBeNull();
      }
    });

    it('Kernel 2 (FX IRP + CIA Arbitrage): verifies annual/continuous parity and bidirectional arbitrage signals', () => {
      // Textbook EUR/USD (base=EUR r_b=3%, quote=USD r_q=5%, S=1.0800, T=0.5yr)
      const annual = calcIrp({
        spot: 1.08,
        tenorYears: 0.5,
        baseRatePct: 3,
        quoteRatePct: 5,
        compounding: 'annual',
      });
      expect(annual.ok).toBe(true);
      if (annual.ok) {
        const expected = 1.08 * Math.pow(1.05, 0.5) / Math.pow(1.03, 0.5);
        expect(annual.data.theoreticalForward).toBeCloseTo(expected, 10);
        expect(annual.data.forwardPoints).toBeCloseTo((expected - 1.08) * 10_000, 6);
        expect(annual.data.premiumStatus).toBe('quote-discount');
        expect(annual.data.arbitrage).toBeNull();
      }

      // Continuous compounding CIA arbitrage check: market forward overpriced vs overpriced-underpriced
      const cont = calcIrp({
        spot: 1.25,
        tenorYears: 1,
        baseRatePct: 2,
        quoteRatePct: 6,
        compounding: 'continuous',
        marketForward: 1.29,
      });
      expect(cont.ok).toBe(true);
      if (cont.ok) {
        const expected = 1.25 * Math.exp(0.04); // ~1.301013
        expect(cont.data.theoreticalForward).toBeCloseTo(expected, 8);
        expect(cont.data.arbitrage?.direction).toBe('long-forward-short-synthetic');
        expect(cont.data.arbitrage?.profitBps).toBeCloseTo(((expected - 1.29) / expected) * 10_000, 6);
      }
    });

    it('Kernel 3 (Hedge Fund 2-and-20 HWM): verifies multi-year drawdown -> HWM recovery -> hurdle fee waterfall', () => {
      // Year 1: +20% gross, 2/20, 4% hard hurdle, no prior loss
      const y1 = calcHedgeFundFee({
        grossReturnPct: 20,
        mgmtFeePct: 2,
        incentiveFeePct: 20,
        hurdlePct: 4,
        hurdleType: 'hard',
        priorLossCarryPct: 0,
      });
      expect(y1.ok).toBe(true);
      if (y1.ok) {
        // net before incentive = 18%; incentive base = 18 - 4 = 14%; fee = 2.8%; net = 15.2%
        expect(y1.data.incentiveFee).toBeCloseTo(2.8, 8);
        expect(y1.data.netReturnPct).toBeCloseTo(15.2, 8);
        expect(y1.data.newLossCarryPct).toBe(0);
      }

      // Year 2: -10% gross -> -12% net -> 12% loss carryforward
      const y2 = calcHedgeFundFee({
        grossReturnPct: -10,
        hurdlePct: 4,
        hurdleType: 'hard',
        priorLossCarryPct: 0,
      });
      expect(y2.ok).toBe(true);
      if (!y2.ok) return;
      expect(y2.data.netReturnPct).toBeCloseTo(-12, 8);
      expect(y2.data.newLossCarryPct).toBeCloseTo(12, 8);

      // Year 3: +12% gross on NAV=88 -> netBeforeIncentive = +10%, NAV=88*1.10 = 96.8 < 100 HWM -> 0 incentive fee
      const y3 = calcHedgeFundFee({
        grossReturnPct: 12,
        hurdlePct: 4,
        hurdleType: 'soft',
        priorLossCarryPct: y2.data.newLossCarryPct,
      });
      expect(y3.ok).toBe(true);
      if (!y3.ok) return;
      expect(y3.data.hwmRecoveryNeededPct).toBeCloseTo((100 / 88 - 1) * 100, 8);
      expect(y3.data.gainAboveHwmPct).toBeCloseTo(-3.2, 8);
      expect(y3.data.incentiveFee).toBe(0);
      expect(y3.data.newLossCarryPct).toBeCloseTo(3.2, 8);

      // Year 4: +15% gross on NAV=96.8 -> netBeforeIncentive = +13%, NAV = 96.8 * 1.13 = 109.384 > 100 HWM
      // Soft hurdle 5%: gainAboveHwmPct = 9.384 > 5 -> incentive on full 9.384 = 1.8768
      const y4 = calcHedgeFundFee({
        grossReturnPct: 15,
        hurdlePct: 5,
        hurdleType: 'soft',
        priorLossCarryPct: y3.data.newLossCarryPct,
      });
      expect(y4.ok).toBe(true);
      if (y4.ok) {
        expect(y4.data.gainAboveHwmPct).toBeCloseTo(9.384, 6);
        expect(y4.data.incentiveFee).toBeCloseTo(1.8768, 6);
        expect(y4.data.netReturnPct).toBeCloseTo(13 - 1.8768, 6);
        expect(y4.data.newLossCarryPct).toBe(0);
      }
    });

    it('Kernel 4 (BSM + Greeks + Put-Call Parity): matches Hull Example 15.6 benchmark & parity arbitrage', () => {
      // Hull classic benchmark: S=42, K=40, r=10%, q=0%, sigma=20%, T=0.5
      const hull = calcBsmOption({
        S: 42,
        K: 40,
        rPct: 10,
        qPct: 0,
        sigmaPct: 20,
        T: 0.5,
      });
      expect(hull.ok).toBe(true);
      if (hull.ok) {
        expect(hull.data.d1).toBeCloseTo(0.7692626, 5);
        expect(hull.data.d2).toBeCloseTo(0.6278413, 5);
        expect(hull.data.callPrice).toBeCloseTo(4.7594, 3);
        expect(hull.data.putPrice).toBeCloseTo(0.8086, 3);
        expect(hull.data.callDelta).toBeCloseTo(0.7791, 3);
        expect(hull.data.putDelta).toBeCloseTo(hull.data.callDelta - 1, 8);
        expect(hull.data.gamma).toBeGreaterThan(0);
        expect(hull.data.vega).toBeGreaterThan(0);
        expect(hull.data.callThetaDaily).toBeLessThan(0);
      }

      // Dividend-adjusted parity violation: buy-call-lend-sell-put-short-spot
      // Theoretical S=100, K=100, r=4%, q=2%, T=1 => S*e^-qT - K*e^-rT = 100*e^-0.02 - 100*e^-0.04 ≈ 1.9413
      // Market call=5, put=4 => lhs - rhs = (5 + 96.0789) - (4 + 98.0199) = -0.9410 < 0
      const arb = calcBsmOption({
        S: 100,
        K: 100,
        rPct: 4,
        qPct: 2,
        sigmaPct: 20,
        T: 1,
        marketCall: 5,
        marketPut: 4,
      });
      expect(arb.ok).toBe(true);
      if (arb.ok && arb.data.parityCheck) {
        expect(arb.data.parityCheck.action).toBe('buy-call-lend-sell-put-short-spot');
        expect(arb.data.parityCheck.lockedProfit).toBeCloseTo(
          Math.abs(5 + 100 * Math.exp(-0.04) - (4 + 100 * Math.exp(-0.02))),
          8
        );
      }
    });

    it('Kernel 5 (Futures Margin Call Path): verifies Hull 2-contract gold futures IM/MM replenishment path', () => {
      // 2 long gold contracts, multiplier 100 oz, entry 2000, IM=6000/contract (12000 total), MM=4500/contract (9000 total)
      // Day 1: 1982 -> -18 * 200 = -3600 -> equity = 8400 < 9000 -> call +3600 -> reset to 12000
      // Day 2: 1995 -> +13 * 200 = +2600 -> equity = 14600 (> IM, retained)
      // Day 3: 1970 -> -25 * 200 = -5000 -> equity = 9600 (>= 9000 MM, no call!)
      // Day 4: 1965 -> -5 * 200 = -1000 -> equity = 8600 < 9000 -> call +3400 -> reset to 12000
      const pathRes = calcMarginPath({
        contractCount: 2,
        multiplier: 100,
        imPerContract: 6000,
        mmPerContract: 4500,
        entryPrice: 2000,
        direction: 'long',
        prices: [1982, 1995, 1970, 1965],
      });
      expect(pathRes.ok).toBe(true);
      if (!pathRes.ok) return;

      expect(pathRes.data.initialMarginTotal).toBe(12_000);
      expect(pathRes.data.maintenanceMarginTotal).toBe(9_000);
      expect(pathRes.data.callCount).toBe(2);
      expect(pathRes.data.totalTopUp).toBe(7_000);
      expect(pathRes.data.finalEquity).toBe(12_000);

      expect(pathRes.data.rows.map((r) => r.marginCallTriggered)).toEqual([
        true,
        false,
        false,
        true,
      ]);
      expect(pathRes.data.rows[2].equityAfterCall).toBe(9_600);
      expect(pathRes.data.rows[3].topUpRequired).toBe(3_400);
    });
  });

  describe('3. Mini-Program Portability Invariant', () => {
    const FORBIDDEN_BROWSER_GLOBALS_RE = /\b(?:window|document|HTMLElement|localStorage|DOMParser)\b/g;

    it('contains zero references to window, document, HTMLElement, localStorage, or DOMParser and avoids ES2018 lookbehind/Unicode-property regexes in src/core/**, src/data/**, and src/adapters/sync.ts', () => {
      const targetFiles = [
        ...collectTsFiles(path.join(FINDECK_ROOT, 'src', 'core')),
        ...collectTsFiles(path.join(FINDECK_ROOT, 'src', 'data')),
        path.join(FINDECK_ROOT, 'src', 'adapters', 'sync.ts'),
      ];

      expect(targetFiles.length).toBeGreaterThanOrEqual(12);

      const violations: string[] = [];
      const ES2018_REGEX_RE = /\(\?<[=!]|\\p\{/g;
      for (const filePath of targetFiles) {
        const content = fs.readFileSync(filePath, 'utf8');
        const matches = content.match(FORBIDDEN_BROWSER_GLOBALS_RE);
        if (matches && matches.length > 0) {
          const rel = path.relative(FINDECK_ROOT, filePath).replace(/\\/g, '/');
          violations.push(`${rel}: ${Array.from(new Set(matches)).join(', ')}`);
        }
        const es2018Matches = content.match(ES2018_REGEX_RE);
        if (es2018Matches && es2018Matches.length > 0) {
          const rel = path.relative(FINDECK_ROOT, filePath).replace(/\\/g, '/');
          violations.push(`${rel}: ES2018 regex syntax (${Array.from(new Set(es2018Matches)).join(', ')})`);
        }
      }

      expect(violations, `Mini-Program portability violations found: ${violations.join('; ')}`).toEqual([]);
    });

    it('keeps MemoryStorageAdapter completely DOM-free and operational without browser globals', () => {
      const storageSrc = fs.readFileSync(
        path.join(FINDECK_ROOT, 'src', 'adapters', 'storage.ts'),
        'utf8'
      );
      const memClassIdx = storageSrc.indexOf('export class MemoryStorageAdapter');
      expect(memClassIdx).toBeGreaterThan(-1);
      const memSlice = storageSrc.slice(memClassIdx);
      expect(memSlice.match(FORBIDDEN_BROWSER_GLOBALS_RE)).toBeNull();

      // Runtime sanity check under Node (where window/document/HTMLElement/localStorage are undefined)
      expect(typeof (globalThis as Record<string, unknown>).window).toBe('undefined');
      expect(typeof (globalThis as Record<string, unknown>).document).toBe('undefined');

      const adapter = new MemoryStorageAdapter();
      adapter.setItem('mp_key', 'ok');
      expect(adapter.getItem('mp_key')).toBe('ok');
      adapter.removeItem('mp_key');
      expect(adapter.getItem('mp_key')).toBeNull();
    });
  });
});
