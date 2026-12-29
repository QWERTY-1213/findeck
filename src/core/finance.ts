export type FinanceResult<T> = { ok: true; data: T } | { ok: false; error: string };

export interface BetaHedgeInput {
  portfolioValueWan: number;
  currentBeta: number;
  targetBeta: number;
  futuresPrice: number;
  multiplier: number;
  rho?: number;
  sigmaSpot?: number;
  sigmaFutures?: number;
}

export interface BetaHedgeResult {
  contractValueWan: number;
  contractsExact: number;
  contractsRounded: number;
  direction: 'short' | 'long' | 'flat';
  minVarianceRatio: number | null;
}

export interface IrpInput {
  spot: number;
  tenorYears: number;
  baseRatePct: number;
  quoteRatePct: number;
  compounding: 'annual' | 'continuous';
  marketForward?: number;
}

export interface IrpResult {
  theoreticalForward: number;
  forwardPoints: number;
  premiumStatus: 'quote-discount' | 'base-discount' | 'parity';
  arbitrage: null | {
    direction: 'parity' | 'short-forward-long-synthetic' | 'long-forward-short-synthetic';
    profitBps: number;
  };
}

export interface HedgeFundFeeInput {
  grossReturnPct: number;
  mgmtFeePct?: number;
  incentiveFeePct?: number;
  hurdlePct: number;
  hurdleType: 'hard' | 'soft';
  priorLossCarryPct: number;
}

export interface HedgeFundFeeResult {
  mgmtFee: number;
  hwmRecoveryNeededPct: number;
  gainAboveHwmPct: number;
  incentiveBase: number;
  incentiveFee: number;
  netReturnPct: number;
  newLossCarryPct: number;
}

export interface BsmInput {
  S: number;
  K: number;
  rPct: number;
  qPct: number;
  sigmaPct: number;
  T: number;
  marketCall?: number;
  marketPut?: number;
}

export interface BsmCurvePoint {
  spot: number;
  intrinsicCall: number;
  bsmCall: number;
  intrinsicPut: number;
  bsmPut: number;
}

export interface BsmResult {
  callPrice: number;
  putPrice: number;
  d1: number | null;
  d2: number | null;
  callDelta: number;
  putDelta: number;
  gamma: number;
  vega: number;
  callThetaDaily: number;
  putThetaDaily: number;
  callRho: number;
  putRho: number;
  parityCheck: null | {
    lhs: number;
    rhs: number;
    diff: number;
    lockedProfit: number;
    action: 'no-arbitrage' | 'sell-call-borrow-buy-put-buy-spot' | 'buy-call-lend-sell-put-short-spot';
  };
  curve: BsmCurvePoint[];
}

export interface MarginPathInput {
  contractCount: number;
  multiplier: number;
  imPerContract: number;
  mmPerContract: number;
  entryPrice: number;
  direction: 'long' | 'short';
  prices: number[];
}

export interface MarginDayRow {
  day: number;
  price: number;
  dailyPnl: number;
  equityBeforeCall: number;
  marginCallTriggered: boolean;
  topUpRequired: number;
  equityAfterCall: number;
  cumulativePnl: number;
}

export interface MarginPathResult {
  initialMarginTotal: number;
  maintenanceMarginTotal: number;
  totalTopUp: number;
  callCount: number;
  finalEquity: number;
  rows: MarginDayRow[];
}

function isFiniteNum(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function allFinite(...values: number[]): boolean {
  for (let i = 0; i < values.length; i += 1) {
    if (!Number.isFinite(values[i])) return false;
  }
  return true;
}

/**
 * Standard Normal CDF via Abramowitz-Stegun (26.2.17), |error| < 7.5e-8.
 */
export function normCdf(x: number): number {
  if (!Number.isFinite(x)) {
    return x > 0 ? 1 : x < 0 ? 0 : Number.NaN;
  }
  if (x < 0) {
    return 1 - normCdf(-x);
  }
  const p = 0.2316419;
  const b1 = 0.31938153;
  const b2 = -0.356563782;
  const b3 = 1.781477937;
  const b4 = -1.821255978;
  const b5 = 1.330274429;
  const t = 1 / (1 + p * x);
  const pdf = Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
  const poly = ((((b5 * t + b4) * t + b3) * t + b2) * t + b1) * t;
  const result = 1 - pdf * poly;
  return Math.min(1, Math.max(0, result));
}

function normPdf(x: number): number {
  return Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
}

export function calcBetaHedge(input: BetaHedgeInput): FinanceResult<BetaHedgeResult> {
  const {
    portfolioValueWan,
    currentBeta,
    targetBeta,
    futuresPrice,
    multiplier,
    rho,
    sigmaSpot,
    sigmaFutures,
  } = input;

  if (
    !isFiniteNum(portfolioValueWan) ||
    !isFiniteNum(currentBeta) ||
    !isFiniteNum(targetBeta) ||
    !isFiniteNum(futuresPrice) ||
    !isFiniteNum(multiplier)
  ) {
    return { ok: false, error: 'All required numeric inputs must be finite numbers.' };
  }
  if (portfolioValueWan < 0) {
    return { ok: false, error: 'Portfolio value must be non-negative.' };
  }
  if (futuresPrice <= 0 || multiplier <= 0) {
    return { ok: false, error: 'Futures price and contract multiplier must be positive.' };
  }

  const hasCross =
    rho !== undefined || sigmaSpot !== undefined || sigmaFutures !== undefined;
  let minVarianceRatio: number | null = null;

  if (hasCross) {
    if (!isFiniteNum(rho) || !isFiniteNum(sigmaSpot) || !isFiniteNum(sigmaFutures)) {
      return { ok: false, error: 'Cross-hedge requires finite rho, sigmaSpot, and sigmaFutures.' };
    }
    if (rho < -1 || rho > 1) {
      return { ok: false, error: 'Correlation rho must lie within [-1, 1].' };
    }
    if (sigmaSpot < 0 || sigmaFutures <= 0) {
      return { ok: false, error: 'sigmaSpot must be >= 0 and sigmaFutures must be > 0.' };
    }
    minVarianceRatio = rho * (sigmaSpot / sigmaFutures);
    if (!Number.isFinite(minVarianceRatio)) {
      return { ok: false, error: 'Cross-hedge ratio overflowed or underflowed numeric range.' };
    }
  }

  const contractValueWan = (futuresPrice * multiplier) / 10_000;
  if (!Number.isFinite(contractValueWan) || contractValueWan <= 0) {
    return { ok: false, error: 'Contract value must be positive and finite.' };
  }

  const contractsExact = ((targetBeta - currentBeta) * portfolioValueWan) / contractValueWan;
  const contractsRounded = Math.round(Math.abs(contractsExact));
  if (!allFinite(contractsExact, contractsRounded)) {
    return { ok: false, error: 'Beta hedge contract count overflowed numeric range.' };
  }
  const direction =
    contractsExact < -1e-9 ? 'short' : contractsExact > 1e-9 ? 'long' : 'flat';

  return {
    ok: true,
    data: {
      contractValueWan,
      contractsExact,
      contractsRounded,
      direction,
      minVarianceRatio,
    },
  };
}

export function calcIrp(input: IrpInput): FinanceResult<IrpResult> {
  const { spot, tenorYears, baseRatePct, quoteRatePct, compounding, marketForward } = input;

  if (
    !isFiniteNum(spot) ||
    !isFiniteNum(tenorYears) ||
    !isFiniteNum(baseRatePct) ||
    !isFiniteNum(quoteRatePct)
  ) {
    return { ok: false, error: 'Spot, tenor, and interest rates must be finite numbers.' };
  }
  if (spot <= 0) {
    return { ok: false, error: 'Spot exchange rate must be positive.' };
  }
  if (tenorYears < 0) {
    return { ok: false, error: 'Tenor years must be non-negative.' };
  }
  if (baseRatePct <= -100 || quoteRatePct <= -100) {
    return { ok: false, error: 'Interest rates must be strictly greater than -100%.' };
  }
  if (marketForward !== undefined && (!isFiniteNum(marketForward) || marketForward <= 0)) {
    return { ok: false, error: 'Market forward quote must be a positive finite number.' };
  }

  const rb = baseRatePct / 100;
  const rq = quoteRatePct / 100;
  const theoreticalForward =
    compounding === 'continuous'
      ? spot * Math.exp((rq - rb) * tenorYears)
      : (spot * Math.pow(1 + rq, tenorYears)) / Math.pow(1 + rb, tenorYears);

  if (!Number.isFinite(theoreticalForward) || theoreticalForward <= 0) {
    return { ok: false, error: 'Theoretical forward overflowed numeric range.' };
  }

  const forwardPoints = (theoreticalForward - spot) * 10_000;
  if (!Number.isFinite(forwardPoints)) {
    return { ok: false, error: 'Forward points overflowed numeric range.' };
  }
  const parityTol = 1e-9 * spot;
  let premiumStatus: IrpResult['premiumStatus'] = 'parity';
  if (theoreticalForward - spot > parityTol) {
    premiumStatus = 'quote-discount';
  } else if (spot - theoreticalForward > parityTol) {
    premiumStatus = 'base-discount';
  }

  let arbitrage: IrpResult['arbitrage'] = null;
  if (marketForward !== undefined) {
    const diff = marketForward - theoreticalForward;
    const tol = 1e-6 * spot;
    const profitBps = (Math.abs(diff) / theoreticalForward) * 10_000;
    if (!allFinite(diff, tol, profitBps)) {
      return { ok: false, error: 'IRP arbitrage computation overflowed numeric range.' };
    }
    if (Math.abs(diff) <= tol) {
      arbitrage = { direction: 'parity', profitBps };
    } else if (diff > tol) {
      arbitrage = { direction: 'short-forward-long-synthetic', profitBps };
    } else {
      arbitrage = { direction: 'long-forward-short-synthetic', profitBps };
    }
  }

  return {
    ok: true,
    data: {
      theoreticalForward,
      forwardPoints,
      premiumStatus,
      arbitrage,
    },
  };
}

export function calcHedgeFundFee(input: HedgeFundFeeInput): FinanceResult<HedgeFundFeeResult> {
  const mgmtFeePct = input.mgmtFeePct ?? 2;
  const incentiveFeePct = input.incentiveFeePct ?? 20;
  const { grossReturnPct, hurdlePct, hurdleType, priorLossCarryPct } = input;

  if (
    !isFiniteNum(grossReturnPct) ||
    !isFiniteNum(mgmtFeePct) ||
    !isFiniteNum(incentiveFeePct) ||
    !isFiniteNum(hurdlePct) ||
    !isFiniteNum(priorLossCarryPct)
  ) {
    return { ok: false, error: 'All fee parameters must be finite numbers.' };
  }
  if (mgmtFeePct < 0) {
    return { ok: false, error: 'Management fee percentage must be non-negative.' };
  }
  if (incentiveFeePct < 0 || incentiveFeePct > 100) {
    return { ok: false, error: 'Incentive fee percentage must lie within [0, 100].' };
  }
  if (hurdlePct < 0) {
    return { ok: false, error: 'Hurdle rate must be non-negative.' };
  }
  if (priorLossCarryPct < 0 || priorLossCarryPct >= 100) {
    return { ok: false, error: 'Prior loss carryforward must satisfy 0 <= loss < 100.' };
  }

  const nav0 = 100 - priorLossCarryPct;
  const mgmtFee = mgmtFeePct;
  const netBeforeIncentive = grossReturnPct - mgmtFee;
  const hwmRecoveryNeededPct = priorLossCarryPct === 0 ? 0 : (100 / nav0 - 1) * 100;
  const navAfterMgmt = nav0 * (1 + netBeforeIncentive / 100);
  const gainAboveHwmPct = navAfterMgmt - 100;

  let incentiveBase = 0;
  let incentiveFee = 0;
  let newLossCarryPct = 0;

  if (gainAboveHwmPct <= 0) {
    incentiveBase = 0;
    incentiveFee = 0;
    newLossCarryPct = Math.min(100, Math.max(0, 100 - navAfterMgmt));
  } else {
    incentiveBase =
      hurdleType === 'hard'
        ? Math.max(gainAboveHwmPct - hurdlePct, 0)
        : gainAboveHwmPct > hurdlePct
          ? gainAboveHwmPct
          : 0;
    incentiveFee = (incentiveFeePct / 100) * incentiveBase;
    newLossCarryPct = 0;
  }

  const netReturnPct = netBeforeIncentive - incentiveFee;

  if (
    !allFinite(
      mgmtFee,
      hwmRecoveryNeededPct,
      gainAboveHwmPct,
      incentiveBase,
      incentiveFee,
      netReturnPct,
      newLossCarryPct
    )
  ) {
    return { ok: false, error: 'Hedge fund fee computation overflowed numeric range.' };
  }

  return {
    ok: true,
    data: {
      mgmtFee,
      hwmRecoveryNeededPct,
      gainAboveHwmPct,
      incentiveBase,
      incentiveFee,
      netReturnPct,
      newLossCarryPct,
    },
  };
}

function priceBsmAtSpot(
  spot: number,
  K: number,
  r: number,
  q: number,
  sigma: number,
  T: number
): { call: number; put: number } | null {
  if (!Number.isFinite(spot) || spot <= 0) {
    return null;
  }
  if (T === 0) {
    const call = Math.max(spot - K, 0);
    const put = Math.max(K - spot, 0);
    return allFinite(call, put) ? { call, put } : null;
  }
  const sqrtT = Math.sqrt(T);
  const denom = sigma * sqrtT;
  if (!Number.isFinite(denom) || denom <= 0) {
    return null;
  }
  const d1 = (Math.log(spot / K) + (r - q + 0.5 * sigma * sigma) * T) / denom;
  const d2 = d1 - denom;
  const discR = Math.exp(-r * T);
  const discQ = Math.exp(-q * T);
  if (!allFinite(d1, d2, discR, discQ)) {
    return null;
  }
  const call = spot * discQ * normCdf(d1) - K * discR * normCdf(d2);
  const put = K * discR * normCdf(-d2) - spot * discQ * normCdf(-d1);
  if (!allFinite(call, put)) {
    return null;
  }
  return { call, put };
}

export function calcBsmOption(input: BsmInput): FinanceResult<BsmResult> {
  const { S, K, rPct, qPct, sigmaPct, T, marketCall, marketPut } = input;

  if (
    !isFiniteNum(S) ||
    !isFiniteNum(K) ||
    !isFiniteNum(rPct) ||
    !isFiniteNum(qPct) ||
    !isFiniteNum(sigmaPct) ||
    !isFiniteNum(T)
  ) {
    return { ok: false, error: 'All BSM inputs must be finite numbers.' };
  }
  if (S <= 0 || K <= 0) {
    return { ok: false, error: 'Spot price S and strike K must be positive.' };
  }
  if (sigmaPct <= 0) {
    return { ok: false, error: 'Volatility sigmaPct must be strictly positive.' };
  }
  if (T < 0) {
    return { ok: false, error: 'Time to maturity T must be non-negative.' };
  }
  if (marketCall !== undefined && (!isFiniteNum(marketCall) || marketCall < 0)) {
    return { ok: false, error: 'Market call price must be a non-negative finite number.' };
  }
  if (marketPut !== undefined && (!isFiniteNum(marketPut) || marketPut < 0)) {
    return { ok: false, error: 'Market put price must be a non-negative finite number.' };
  }

  const r = rPct / 100;
  const q = qPct / 100;
  const sigma = sigmaPct / 100;

  let callPrice: number;
  let putPrice: number;
  let d1: number | null = null;
  let d2: number | null = null;
  let callDelta: number;
  let putDelta: number;
  let gamma: number;
  let vega: number;
  let callThetaDaily: number;
  let putThetaDaily: number;
  let callRho: number;
  let putRho: number;

  if (T === 0) {
    callPrice = Math.max(S - K, 0);
    putPrice = Math.max(K - S, 0);
    callDelta = S > K ? 1 : S < K ? 0 : 0.5;
    putDelta = S < K ? -1 : S > K ? 0 : -0.5;
    gamma = 0;
    vega = 0;
    callThetaDaily = 0;
    putThetaDaily = 0;
    callRho = 0;
    putRho = 0;
  } else {
    const sqrtT = Math.sqrt(T);
    const denom = sigma * sqrtT;
    if (!Number.isFinite(denom) || denom <= 0) {
      return { ok: false, error: 'BSM volatility-time denominator underflowed to zero.' };
    }
    const d1Val = (Math.log(S / K) + (r - q + 0.5 * sigma * sigma) * T) / denom;
    const d2Val = d1Val - denom;
    d1 = d1Val;
    d2 = d2Val;

    const discR = Math.exp(-r * T);
    const discQ = Math.exp(-q * T);
    if (!allFinite(d1Val, d2Val, discR, discQ)) {
      return { ok: false, error: 'BSM intermediate discount or log-moneyness overflowed.' };
    }

    const nd1 = normCdf(d1Val);
    const nd2 = normCdf(d2Val);
    const nMinusD1 = normCdf(-d1Val);
    const nMinusD2 = normCdf(-d2Val);
    const pdfD1 = normPdf(d1Val);
    const gammaDenom = S * denom;
    if (!Number.isFinite(gammaDenom) || gammaDenom <= 0) {
      return { ok: false, error: 'BSM gamma denominator underflowed to zero.' };
    }

    callPrice = S * discQ * nd1 - K * discR * nd2;
    putPrice = K * discR * nMinusD2 - S * discQ * nMinusD1;
    callDelta = discQ * nd1;
    putDelta = discQ * (nd1 - 1);
    gamma = (discQ * pdfD1) / gammaDenom;
    vega = (S * discQ * pdfD1 * sqrtT) / 100;

    const callThetaAnnual =
      -(S * discQ * pdfD1 * sigma) / (2 * sqrtT) - r * K * discR * nd2 + q * S * discQ * nd1;
    const putThetaAnnual =
      -(S * discQ * pdfD1 * sigma) / (2 * sqrtT) + r * K * discR * nMinusD2 - q * S * discQ * nMinusD1;
    callThetaDaily = callThetaAnnual / 365;
    putThetaDaily = putThetaAnnual / 365;
    callRho = (K * T * discR * nd2) / 100;
    putRho = (-K * T * discR * nMinusD2) / 100;
  }

  if (
    !allFinite(
      callPrice,
      putPrice,
      callDelta,
      putDelta,
      gamma,
      vega,
      callThetaDaily,
      putThetaDaily,
      callRho,
      putRho
    )
  ) {
    return { ok: false, error: 'BSM option prices or Greeks overflowed numeric range.' };
  }

  let parityCheck: BsmResult['parityCheck'] = null;
  if (marketCall !== undefined && marketPut !== undefined) {
    const lhs = marketCall + K * Math.exp(-r * T);
    const rhs = marketPut + S * Math.exp(-q * T);
    const diff = lhs - rhs;
    const lockedProfit = Math.abs(diff);
    const tol = 1e-4 * S;
    if (!allFinite(lhs, rhs, diff, lockedProfit, tol)) {
      return { ok: false, error: 'Put-call parity check overflowed numeric range.' };
    }
    const action =
      diff > tol
        ? 'sell-call-borrow-buy-put-buy-spot'
        : diff < -tol
          ? 'buy-call-lend-sell-put-short-spot'
          : 'no-arbitrage';
    parityCheck = {
      lhs,
      rhs,
      diff,
      lockedProfit,
      action,
    };
  }

  const curve: BsmCurvePoint[] = [];
  for (let i = 0; i <= 20; i += 1) {
    const spot = K * (0.5 + i / 20);
    const bsm = priceBsmAtSpot(spot, K, r, q, sigma, T);
    const intrinsicCall = Math.max(spot - K, 0);
    const intrinsicPut = Math.max(K - spot, 0);
    if (!bsm || !allFinite(spot, intrinsicCall, intrinsicPut, bsm.call, bsm.put)) {
      return { ok: false, error: 'BSM payoff curve overflowed or underflowed numeric range.' };
    }
    curve.push({
      spot,
      intrinsicCall,
      bsmCall: bsm.call,
      intrinsicPut,
      bsmPut: bsm.put,
    });
  }

  return {
    ok: true,
    data: {
      callPrice,
      putPrice,
      d1,
      d2,
      callDelta,
      putDelta,
      gamma,
      vega,
      callThetaDaily,
      putThetaDaily,
      callRho,
      putRho,
      parityCheck,
      curve,
    },
  };
}

export function calcMarginPath(input: MarginPathInput): FinanceResult<MarginPathResult> {
  const {
    contractCount,
    multiplier,
    imPerContract,
    mmPerContract,
    entryPrice,
    direction,
    prices,
  } = input;

  if (
    !isFiniteNum(contractCount) ||
    !isFiniteNum(multiplier) ||
    !isFiniteNum(imPerContract) ||
    !isFiniteNum(mmPerContract) ||
    !isFiniteNum(entryPrice)
  ) {
    return { ok: false, error: 'All margin parameters must be finite numbers.' };
  }
  if (contractCount <= 0 || multiplier <= 0 || imPerContract <= 0 || entryPrice <= 0) {
    return { ok: false, error: 'Contract count, multiplier, IM, and entry price must be positive.' };
  }
  if (mmPerContract < 0 || mmPerContract > imPerContract) {
    return { ok: false, error: 'Maintenance margin must satisfy 0 <= MM <= IM.' };
  }
  if (!Array.isArray(prices) || prices.length === 0) {
    return { ok: false, error: 'Price path must contain at least one settlement price.' };
  }
  for (let i = 0; i < prices.length; i += 1) {
    if (!isFiniteNum(prices[i]) || prices[i] <= 0) {
      return { ok: false, error: `Settlement price at index ${i} must be positive and finite.` };
    }
  }

  const initialMarginTotal = contractCount * imPerContract;
  const maintenanceMarginTotal = contractCount * mmPerContract;
  if (!allFinite(initialMarginTotal, maintenanceMarginTotal)) {
    return { ok: false, error: 'Margin totals overflowed numeric range.' };
  }
  const sign = direction === 'long' ? 1 : -1;

  let prevPrice = entryPrice;
  let prevEquity = initialMarginTotal;
  let cumulativePnl = 0;
  let totalTopUp = 0;
  let callCount = 0;
  const rows: MarginDayRow[] = [];

  for (let i = 0; i < prices.length; i += 1) {
    const price = prices[i];
    const dailyPnl = sign * (price - prevPrice) * contractCount * multiplier;
    cumulativePnl += dailyPnl;
    const equityBeforeCall = prevEquity + dailyPnl;
    const marginCallTriggered = equityBeforeCall < maintenanceMarginTotal;
    const topUpRequired = marginCallTriggered ? initialMarginTotal - equityBeforeCall : 0;
    const equityAfterCall = marginCallTriggered ? initialMarginTotal : equityBeforeCall;

    if (
      !allFinite(
        dailyPnl,
        cumulativePnl,
        equityBeforeCall,
        topUpRequired,
        equityAfterCall
      )
    ) {
      return { ok: false, error: `Margin path computation overflowed at day ${i + 1}.` };
    }

    if (marginCallTriggered) {
      callCount += 1;
      totalTopUp += topUpRequired;
      if (!Number.isFinite(totalTopUp)) {
        return { ok: false, error: 'Total variation margin top-up overflowed numeric range.' };
      }
    }

    rows.push({
      day: i + 1,
      price,
      dailyPnl,
      equityBeforeCall,
      marginCallTriggered,
      topUpRequired,
      equityAfterCall,
      cumulativePnl,
    });

    prevPrice = price;
    prevEquity = equityAfterCall;
  }

  if (!allFinite(totalTopUp, prevEquity)) {
    return { ok: false, error: 'Final margin summary overflowed numeric range.' };
  }

  return {
    ok: true,
    data: {
      initialMarginTotal,
      maintenanceMarginTotal,
      totalTopUp,
      callCount,
      finalEquity: prevEquity,
      rows,
    },
  };
}
