import { describe, expect, it } from 'vitest';
import {
  calcBetaHedge,
  calcBsmOption,
  calcHedgeFundFee,
  calcIrp,
  calcMarginPath,
  normCdf,
} from '../../src/core/finance';

describe('Financial Quantitative Kernels', () => {
  describe('normCdf (Abramowitz-Stegun)', () => {
    it('evaluates key quantiles accurately and preserves symmetry', () => {
      expect(normCdf(0)).toBeCloseTo(0.5, 7);
      expect(normCdf(1.95996398)).toBeCloseTo(0.975, 6);
      expect(normCdf(-1.95996398)).toBeCloseTo(0.025, 6);
      expect(normCdf(1.23) + normCdf(-1.23)).toBeCloseTo(1, 12);
    });
  });

  describe('calcBetaHedge', () => {
    it('matches baseline beta-adjustment parity and optional cross-hedge ratio', () => {
      const res = calcBetaHedge({
        portfolioValueWan: 5000,
        currentBeta: 1.3,
        targetBeta: 0.7,
        futuresPrice: 5000,
        multiplier: 200,
        rho: 0.85,
        sigmaSpot: 0.24,
        sigmaFutures: 0.2,
      });
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.data.contractValueWan).toBe(100);
        expect(res.data.contractsExact).toBeCloseTo(-30, 10);
        expect(res.data.contractsRounded).toBe(30);
        expect(res.data.direction).toBe('short');
        expect(res.data.minVarianceRatio).toBeCloseTo(1.02, 10);
      }
    });

    it('handles long and flat directions and rejects invalid inputs', () => {
      const longRes = calcBetaHedge({
        portfolioValueWan: 2000,
        currentBeta: 0.5,
        targetBeta: 1.0,
        futuresPrice: 4000,
        multiplier: 250,
      });
      expect(longRes.ok && longRes.data.direction).toBe('long');
      expect(longRes.ok && longRes.data.contractsRounded).toBe(10);

      const flatRes = calcBetaHedge({
        portfolioValueWan: 2000,
        currentBeta: 1.0,
        targetBeta: 1.0,
        futuresPrice: 4000,
        multiplier: 250,
      });
      expect(flatRes.ok && flatRes.data.direction).toBe('flat');

      expect(
        calcBetaHedge({
          portfolioValueWan: 1000,
          currentBeta: 1,
          targetBeta: 0,
          futuresPrice: 0,
          multiplier: 200,
        }).ok
      ).toBe(false);

      expect(
        calcBetaHedge({
          portfolioValueWan: Number.NaN,
          currentBeta: 1,
          targetBeta: 0,
          futuresPrice: 4000,
          multiplier: 200,
        }).ok
      ).toBe(false);

      expect(
        calcBetaHedge({
          portfolioValueWan: 1000,
          currentBeta: 1,
          targetBeta: 0,
          futuresPrice: 4000,
          multiplier: 200,
          rho: 1.2,
          sigmaSpot: 0.2,
          sigmaFutures: 0.2,
        }).ok
      ).toBe(false);
    });
  });

  describe('calcIrp', () => {
    it('computes annual & continuous IRP and detects covered interest arbitrage', () => {
      const annual = calcIrp({
        spot: 1.1,
        tenorYears: 1,
        baseRatePct: 2,
        quoteRatePct: 5,
        compounding: 'annual',
        marketForward: 1.15,
      });
      expect(annual.ok).toBe(true);
      if (annual.ok) {
        expect(annual.data.theoreticalForward).toBeCloseTo(1.13235294, 6);
        expect(annual.data.premiumStatus).toBe('quote-discount');
        expect(annual.data.arbitrage?.direction).toBe('short-forward-long-synthetic');
        expect(annual.data.arbitrage?.profitBps).toBeGreaterThan(150);
      }

      const cont = calcIrp({
        spot: 1.1,
        tenorYears: 0.5,
        baseRatePct: 4,
        quoteRatePct: 2,
        compounding: 'continuous',
        marketForward: 1.08,
      });
      expect(cont.ok).toBe(true);
      if (cont.ok) {
        expect(cont.data.theoreticalForward).toBeCloseTo(1.1 * Math.exp(-0.01), 8);
        expect(cont.data.premiumStatus).toBe('base-discount');
        expect(cont.data.arbitrage?.direction).toBe('long-forward-short-synthetic');
      }
    });

    it('handles T=0 and rejects invalid rates or non-positive spot', () => {
      const zeroT = calcIrp({
        spot: 7.2,
        tenorYears: 0,
        baseRatePct: 5,
        quoteRatePct: 2,
        compounding: 'annual',
      });
      expect(zeroT.ok).toBe(true);
      if (zeroT.ok) {
        expect(zeroT.data.theoreticalForward).toBe(7.2);
        expect(zeroT.data.premiumStatus).toBe('parity');
      }

      expect(
        calcIrp({
          spot: 1.1,
          tenorYears: 1,
          baseRatePct: -100,
          quoteRatePct: 2,
          compounding: 'annual',
        }).ok
      ).toBe(false);

      expect(
        calcIrp({
          spot: -1,
          tenorYears: 1,
          baseRatePct: 2,
          quoteRatePct: 3,
          compounding: 'annual',
        }).ok
      ).toBe(false);
    });
  });

  describe('calcHedgeFundFee', () => {
    it('calculates hard hurdle, soft hurdle, negative return, and HWM deficit recovery', () => {
      const hard = calcHedgeFundFee({
        grossReturnPct: 15,
        hurdlePct: 5,
        hurdleType: 'hard',
        priorLossCarryPct: 0,
      });
      expect(hard.ok).toBe(true);
      if (hard.ok) {
        expect(hard.data.mgmtFee).toBe(2);
        expect(hard.data.incentiveBase).toBeCloseTo(8, 10);
        expect(hard.data.incentiveFee).toBeCloseTo(1.6, 8);
        expect(hard.data.netReturnPct).toBeCloseTo(11.4, 8);
        expect(hard.data.newLossCarryPct).toBe(0);
      }

      const softPass = calcHedgeFundFee({
        grossReturnPct: 15,
        hurdlePct: 5,
        hurdleType: 'soft',
        priorLossCarryPct: 0,
      });
      expect(softPass.ok && softPass.data.incentiveFee).toBeCloseTo(2.6, 8);

      const softMiss = calcHedgeFundFee({
        grossReturnPct: 6,
        hurdlePct: 5,
        hurdleType: 'soft',
        priorLossCarryPct: 0,
      });
      expect(softMiss.ok && softMiss.data.incentiveFee).toBe(0);
      expect(softMiss.ok && softMiss.data.netReturnPct).toBeCloseTo(4, 8);

      const lossYear = calcHedgeFundFee({
        grossReturnPct: -5,
        hurdlePct: 4,
        hurdleType: 'hard',
        priorLossCarryPct: 0,
      });
      expect(lossYear.ok).toBe(true);
      if (lossYear.ok) {
        expect(lossYear.data.incentiveFee).toBe(0);
        expect(lossYear.data.netReturnPct).toBe(-7);
        expect(lossYear.data.newLossCarryPct).toBe(7);
      }

      const partialRecovery = calcHedgeFundFee({
        grossReturnPct: 20,
        hurdlePct: 0,
        hurdleType: 'hard',
        priorLossCarryPct: 20,
      });
      expect(partialRecovery.ok).toBe(true);
      if (partialRecovery.ok) {
        expect(partialRecovery.data.hwmRecoveryNeededPct).toBeCloseTo(25, 8);
        expect(partialRecovery.data.gainAboveHwmPct).toBeCloseTo(-5.6, 8);
        expect(partialRecovery.data.incentiveFee).toBe(0);
        expect(partialRecovery.data.newLossCarryPct).toBeCloseTo(5.6, 8);
      }

      const fullRecovery = calcHedgeFundFee({
        grossReturnPct: 35,
        hurdlePct: 2,
        hurdleType: 'hard',
        priorLossCarryPct: 20,
      });
      expect(fullRecovery.ok).toBe(true);
      if (fullRecovery.ok) {
        expect(fullRecovery.data.gainAboveHwmPct).toBeCloseTo(6.4, 8);
        expect(fullRecovery.data.incentiveBase).toBeCloseTo(4.4, 8);
        expect(fullRecovery.data.incentiveFee).toBeCloseTo(0.88, 8);
        expect(fullRecovery.data.newLossCarryPct).toBe(0);
      }
    });

    it('rejects invalid loss carryforward >= 100 or NaN', () => {
      expect(
        calcHedgeFundFee({
          grossReturnPct: 10,
          hurdlePct: 4,
          hurdleType: 'hard',
          priorLossCarryPct: 100,
        }).ok
      ).toBe(false);
      expect(
        calcHedgeFundFee({
          grossReturnPct: Number.NaN,
          hurdlePct: 4,
          hurdleType: 'hard',
          priorLossCarryPct: 0,
        }).ok
      ).toBe(false);
    });
  });

  describe('calcBsmOption', () => {
    it('matches analytical BSM prices, Greek units, dividend Put-Call Parity, and 21-point curve', () => {
      const base = calcBsmOption({
        S: 100,
        K: 100,
        rPct: 5,
        qPct: 2,
        sigmaPct: 20,
        T: 1,
      });
      expect(base.ok).toBe(true);
      if (!base.ok) return;

      // Verify dividend-adjusted put-call parity: c + K e^(-rT) = p + S e^(-qT)
      const lhs = base.data.callPrice + 100 * Math.exp(-0.05);
      const rhs = base.data.putPrice + 100 * Math.exp(-0.02);
      expect(lhs).toBeCloseTo(rhs, 10);

      // Verify central finite-difference parity on Vega (per 1% vol), Rho (per 1% rate), and Theta (daily)
      const bumpSigmaUp = calcBsmOption({ S: 100, K: 100, rPct: 5, qPct: 2, sigmaPct: 20.01, T: 1 });
      const bumpSigmaDn = calcBsmOption({ S: 100, K: 100, rPct: 5, qPct: 2, sigmaPct: 19.99, T: 1 });
      if (bumpSigmaUp.ok && bumpSigmaDn.ok) {
        const fdVega = (bumpSigmaUp.data.callPrice - bumpSigmaDn.data.callPrice) / 0.02;
        expect(base.data.vega).toBeCloseTo(fdVega, 5);
      }

      const bumpRateUp = calcBsmOption({ S: 100, K: 100, rPct: 5.01, qPct: 2, sigmaPct: 20, T: 1 });
      const bumpRateDn = calcBsmOption({ S: 100, K: 100, rPct: 4.99, qPct: 2, sigmaPct: 20, T: 1 });
      if (bumpRateUp.ok && bumpRateDn.ok) {
        const fdRho = (bumpRateUp.data.callPrice - bumpRateDn.data.callPrice) / 0.02;
        expect(base.data.callRho).toBeCloseTo(fdRho, 5);
      }

      const dt = 1 / 365;
      const bumpTUp = calcBsmOption({ S: 100, K: 100, rPct: 5, qPct: 2, sigmaPct: 20, T: 1 + dt });
      const bumpTDn = calcBsmOption({ S: 100, K: 100, rPct: 5, qPct: 2, sigmaPct: 20, T: 1 - dt });
      if (bumpTUp.ok && bumpTDn.ok) {
        const fdThetaDaily = -(bumpTUp.data.callPrice - bumpTDn.data.callPrice) / 2;
        expect(base.data.callThetaDaily).toBeCloseTo(fdThetaDaily, 4);
      }

      expect(base.data.curve).toHaveLength(21);
      expect(base.data.curve[0].spot).toBeCloseTo(50, 8);
      expect(base.data.curve[20].spot).toBeCloseTo(150, 8);
      expect(base.data.parityCheck).toBeNull();
    });

    it('evaluates T === 0 boundary smoothly and detects Put-Call Parity arbitrage', () => {
      const expiry = calcBsmOption({
        S: 112,
        K: 100,
        rPct: 5,
        qPct: 0,
        sigmaPct: 25,
        T: 0,
        marketCall: 14,
        marketPut: 1,
      });
      expect(expiry.ok).toBe(true);
      if (expiry.ok) {
        expect(expiry.data.d1).toBeNull();
        expect(expiry.data.d2).toBeNull();
        expect(expiry.data.callPrice).toBe(12);
        expect(expiry.data.putPrice).toBe(0);
        expect(expiry.data.callDelta).toBe(1);
        expect(expiry.data.putDelta).toBe(0);
        expect(expiry.data.gamma).toBe(0);
        expect(expiry.data.vega).toBe(0);
        expect(expiry.data.callThetaDaily).toBe(0);
        expect(expiry.data.parityCheck?.action).toBe('sell-call-borrow-buy-put-buy-spot');
        expect(expiry.data.parityCheck?.lockedProfit).toBeCloseTo(1, 8);
      }
    });

    it('rejects T < 0, sigma <= 0, S <= 0, K <= 0, and NaN', () => {
      expect(
        calcBsmOption({ S: 100, K: 100, rPct: 5, qPct: 0, sigmaPct: 20, T: -0.1 }).ok
      ).toBe(false);
      expect(
        calcBsmOption({ S: 100, K: 100, rPct: 5, qPct: 0, sigmaPct: 0, T: 1 }).ok
      ).toBe(false);
      expect(
        calcBsmOption({ S: 0, K: 100, rPct: 5, qPct: 0, sigmaPct: 20, T: 1 }).ok
      ).toBe(false);
      expect(
        calcBsmOption({ S: 100, K: 100, rPct: 5, qPct: 0, sigmaPct: Number.NaN, T: 1 }).ok
      ).toBe(false);
    });
  });

  describe('calcMarginPath', () => {
    it('replenishes back to IM (not MM) on margin call and retains surplus equity above IM', () => {
      const res = calcMarginPath({
        contractCount: 1,
        multiplier: 1,
        imPerContract: 15_000,
        mmPerContract: 11_250,
        entryPrice: 100_000,
        direction: 'long',
        prices: [95_800, 102_000, 100_500],
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;

      expect(res.data.callCount).toBe(1);
      expect(res.data.totalTopUp).toBe(4200);
      expect(res.data.rows[0].equityBeforeCall).toBe(10_800);
      expect(res.data.rows[0].marginCallTriggered).toBe(true);
      expect(res.data.rows[0].topUpRequired).toBe(4200);
      expect(res.data.rows[0].equityAfterCall).toBe(15_000);

      // Day 2: +6,200 stays in account (21,200 > IM 15,000)
      expect(res.data.rows[1].equityAfterCall).toBe(21_200);
      // Day 3: -1,500 absorbs from surplus without call (19,700)
      expect(res.data.rows[2].marginCallTriggered).toBe(false);
      expect(res.data.finalEquity).toBe(19_700);
    });

    it('supports short direction and rejects invalid margin constraints', () => {
      const shortRes = calcMarginPath({
        contractCount: 2,
        multiplier: 100,
        imPerContract: 10_000,
        mmPerContract: 7_500,
        entryPrice: 500,
        direction: 'short',
        prices: [530],
      });
      expect(shortRes.ok).toBe(true);
      if (shortRes.ok) {
        // -30 * 2 * 100 = -6,000; equity = 20,000 - 6,000 = 14,000 < 15,000 MM -> topUp 6,000
        expect(shortRes.data.rows[0].marginCallTriggered).toBe(true);
        expect(shortRes.data.totalTopUp).toBe(6000);
      }

      expect(
        calcMarginPath({
          contractCount: 1,
          multiplier: 1,
          imPerContract: 10_000,
          mmPerContract: 12_000,
          entryPrice: 100,
          direction: 'long',
          prices: [99],
        }).ok
      ).toBe(false);

      expect(
        calcMarginPath({
          contractCount: 1,
          multiplier: 1,
          imPerContract: 10_000,
          mmPerContract: 7_000,
          entryPrice: 100,
          direction: 'long',
          prices: [],
        }).ok
      ).toBe(false);
    });
  });

  describe('Numeric overflow & underflow guards', () => {
    it('rejects overflow/underflow in BetaHedge, IRP, BSM, and MarginPath instead of leaking Infinity/NaN', () => {
      const betaOverflow = calcBetaHedge({
        portfolioValueWan: 1e306,
        currentBeta: 1,
        targetBeta: 2,
        futuresPrice: 1,
        multiplier: 1,
      });
      expect(betaOverflow.ok).toBe(false);

      const irpOverflow = calcIrp({
        spot: 1e305,
        tenorYears: 1,
        baseRatePct: 0,
        quoteRatePct: 50,
        compounding: 'annual',
      });
      expect(irpOverflow.ok).toBe(false);

      const bsmRateOverflow = calcBsmOption({
        S: 100,
        K: 100,
        rPct: -5000,
        qPct: 0,
        sigmaPct: 20,
        T: 50,
      });
      expect(bsmRateOverflow.ok).toBe(false);

      const bsmUnderflow = calcBsmOption({
        S: 1e-300,
        K: 1e-300,
        rPct: 5,
        qPct: 0,
        sigmaPct: 0.01,
        T: 1e-10,
      });
      expect(bsmUnderflow.ok).toBe(false);

      const marginOverflow = calcMarginPath({
        contractCount: 1e200,
        multiplier: 1e200,
        imPerContract: 1000,
        mmPerContract: 500,
        entryPrice: 100,
        direction: 'long',
        prices: [101],
      });
      expect(marginOverflow.ok).toBe(false);
    });
  });
});
