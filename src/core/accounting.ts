/**
 * Pure Accounting Calculation & Diagnostic Engines (Zero DOM, strict boundary guards).
 *
 * Designed for the Principles of Accounting built-in course sandboxes:
 *  1. Bank Reconciliation Statement (银行存款余额调节表)
 *  2. Receivable / Payable Subsidiary Reclassification (往来四兄弟重分类)
 *  3. Multi-Step Profit Ladder & Solvency / Earnings Quality Analyzer (利润阶梯与偿债盈利质量)
 */

export type AccountingResult<T> =
  | { ok: true; data: T }
  | { ok: false; errorZh: string; errorEn: string };

/** Safe upper magnitude (1 trillion) so cent-level fixed-point math stays well inside Number.MAX_SAFE_INTEGER. */
const MAX_SAFE_AMOUNT = 1e12;

function isSafeAmount(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= MAX_SAFE_AMOUNT;
}

function toCents(v: number): number {
  return Math.round(v * 100);
}

/** Ensures currency input has at most 2 decimal places (cents) without silent rounding drift. */
function isExactCents(v: number): boolean {
  const scaled = v * 100;
  return Math.abs(scaled - Math.round(scaled)) <= 1e-7 * Math.max(1, Math.abs(scaled));
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function allFinite(...values: number[]): boolean {
  for (let i = 0; i < values.length; i += 1) {
    if (!Number.isFinite(values[i])) return false;
  }
  return true;
}

/* ==========================================================================
   1. Bank Reconciliation Statement (银行存款余额调节表)
   ========================================================================== */

export interface BankRecInput {
  bookBalance: number;
  bankReceiptsNotBook: number;
  bankPaymentsNotBook: number;
  bankStatementBalance: number;
  bookReceiptsNotBank: number;
  bookPaymentsNotBank: number;
}

export interface BankRecResult {
  bookBalance: number;
  bankStatementBalance: number;
  bookNetAdj: number;
  bankNetAdj: number;
  adjustedBookBalance: number;
  adjustedBankBalance: number;
  difference: number;
  isBalanced: boolean;
  actualAvailableBalance: number | null;
  overdraftWarning: boolean;
}

export function calcBankReconciliation(input: BankRecInput): AccountingResult<BankRecResult> {
  const {
    bookBalance,
    bankReceiptsNotBook,
    bankPaymentsNotBook,
    bankStatementBalance,
    bookReceiptsNotBank,
    bookPaymentsNotBank,
  } = input;

  if (
    !isSafeAmount(bookBalance) ||
    !isSafeAmount(bankReceiptsNotBook) ||
    !isSafeAmount(bankPaymentsNotBook) ||
    !isSafeAmount(bankStatementBalance) ||
    !isSafeAmount(bookReceiptsNotBank) ||
    !isSafeAmount(bookPaymentsNotBank)
  ) {
    return {
      ok: false,
      errorZh: '所有余额与未达账项金额必须为有效数字且不超过 ±1万亿安全精度范围。',
      errorEn: 'All balances and outstanding items must be finite numbers within ±1e12 precision bounds.',
    };
  }

  if (
    bankReceiptsNotBook < 0 ||
    bankPaymentsNotBook < 0 ||
    bookReceiptsNotBank < 0 ||
    bookPaymentsNotBank < 0
  ) {
    return {
      ok: false,
      errorZh: '四类未达账项应录入非负金额（加减方向已由公式固定）。',
      errorEn: 'All four outstanding item amounts must be non-negative (signs are fixed by formula).',
    };
  }

  if (
    !isExactCents(bookBalance) ||
    !isExactCents(bankReceiptsNotBook) ||
    !isExactCents(bankPaymentsNotBook) ||
    !isExactCents(bankStatementBalance) ||
    !isExactCents(bookReceiptsNotBank) ||
    !isExactCents(bookPaymentsNotBank)
  ) {
    return {
      ok: false,
      errorZh: '银行存款余额调节表金额最多支持精确到分（两位小数），避免四舍五入造成虚假平衡。',
      errorEn: 'Bank reconciliation amounts support at most 2 decimal places (cents) to avoid rounding drift.',
    };
  }

  // Exact integer-cent arithmetic avoids float64 absorption (e.g. 1e16 + 1 === 1e16)
  const bookC = toCents(bookBalance);
  const brC = toCents(bankReceiptsNotBook);
  const bpC = toCents(bankPaymentsNotBook);
  const bankC = toCents(bankStatementBalance);
  const crC = toCents(bookReceiptsNotBank);
  const cpC = toCents(bookPaymentsNotBank);

  const bookNetAdjC = brC - bpC;
  const bankNetAdjC = crC - cpC;
  const adjBookC = bookC + bookNetAdjC;
  const adjBankC = bankC + bankNetAdjC;
  const diffC = adjBookC - adjBankC;

  const bookNetAdj = bookNetAdjC / 100;
  const bankNetAdj = bankNetAdjC / 100;
  const adjustedBookBalance = adjBookC / 100;
  const adjustedBankBalance = adjBankC / 100;
  const difference = diffC / 100;

  if (!allFinite(bookNetAdj, bankNetAdj, adjustedBookBalance, adjustedBankBalance, difference)) {
    return {
      ok: false,
      errorZh: '金额超出可计算范围，请检查输入数值。',
      errorEn: 'Reconciliation calculation overflowed numeric range.',
    };
  }

  const isBalanced = diffC === 0;
  const actualAvailableBalance = isBalanced ? adjustedBookBalance : null;
  const overdraftWarning = adjBookC < 0 || adjBankC < 0;

  return {
    ok: true,
    data: {
      bookBalance,
      bankStatementBalance,
      bookNetAdj,
      bankNetAdj,
      adjustedBookBalance,
      adjustedBankBalance,
      difference,
      isBalanced,
      actualAvailableBalance,
      overdraftWarning,
    },
  };
}

/* ==========================================================================
   2. Receivable & Payable Reclassification (往来四兄弟重分类)
   ========================================================================== */

export interface ReclassInput {
  arDebit: number;
  arCredit: number;
  advFromCustDebit: number;
  advFromCustCredit: number;
  arBadDebt: number;
  apDebit: number;
  apCredit: number;
  prepayDebit: number;
  prepayCredit: number;
  prepayBadDebt: number;
}

export interface ReclassResult {
  grossAccountsReceivable: number;
  bsAccountsReceivable: number;
  bsAdvancesFromCustomers: number;
  grossPrepayments: number;
  bsPrepayments: number;
  bsAccountsPayable: number;
  totalAssetSide: number;
  totalLiabilitySide: number;
  arBadDebt: number;
  prepayBadDebt: number;
}

export function calcReceivablePayableReclass(input: ReclassInput): AccountingResult<ReclassResult> {
  const fields = [
    input.arDebit,
    input.arCredit,
    input.advFromCustDebit,
    input.advFromCustCredit,
    input.arBadDebt,
    input.apDebit,
    input.apCredit,
    input.prepayDebit,
    input.prepayCredit,
    input.prepayBadDebt,
  ];

  if (!fields.every(isSafeAmount)) {
    return {
      ok: false,
      errorZh: '所有明细余额与坏账准备必须为有效数字且不超过安全精度范围（1万亿）。',
      errorEn: 'All subsidiary balances and allowances must be finite numbers within ±1e12 bounds.',
    };
  }
  if (fields.some((v) => v < 0)) {
    return {
      ok: false,
      errorZh: '借方/贷方明细余额及坏账准备均不可为负数。',
      errorEn: 'Debit/credit subsidiary balances and allowances must be non-negative.',
    };
  }

  const grossAccountsReceivable = input.arDebit + input.advFromCustDebit;
  const grossPrepayments = input.apDebit + input.prepayDebit;

  if (input.arBadDebt > grossAccountsReceivable) {
    return {
      ok: false,
      errorZh: '应收账款坏账准备不能超过重分类后的应收借方总额。',
      errorEn: 'Allowance for doubtful receivables cannot exceed gross reclassified receivables.',
    };
  }
  if (input.prepayBadDebt > grossPrepayments) {
    return {
      ok: false,
      errorZh: '预付款项坏账准备不能超过重分类后的预付借方总额。',
      errorEn: 'Allowance for prepayments cannot exceed gross reclassified prepayments.',
    };
  }

  const bsAccountsReceivable = grossAccountsReceivable - input.arBadDebt;
  // Liability items NEVER deduct bad debt allowance
  const bsAdvancesFromCustomers = input.arCredit + input.advFromCustCredit;
  const bsPrepayments = grossPrepayments - input.prepayBadDebt;
  const bsAccountsPayable = input.apCredit + input.prepayCredit;
  const totalAssetSide = bsAccountsReceivable + bsPrepayments;
  const totalLiabilitySide = bsAdvancesFromCustomers + bsAccountsPayable;

  if (
    !allFinite(
      grossAccountsReceivable,
      bsAccountsReceivable,
      bsAdvancesFromCustomers,
      grossPrepayments,
      bsPrepayments,
      bsAccountsPayable,
      totalAssetSide,
      totalLiabilitySide
    )
  ) {
    return {
      ok: false,
      errorZh: '重分类金额超出可计算范围。',
      errorEn: 'Reclassification calculation overflowed numeric range.',
    };
  }

  return {
    ok: true,
    data: {
      grossAccountsReceivable,
      bsAccountsReceivable,
      bsAdvancesFromCustomers,
      grossPrepayments,
      bsPrepayments,
      bsAccountsPayable,
      totalAssetSide,
      totalLiabilitySide,
      arBadDebt: input.arBadDebt,
      prepayBadDebt: input.prepayBadDebt,
    },
  };
}

/* ==========================================================================
   3. Multi-Step Profit Ladder & Solvency / Earnings Quality Analyzer
   ========================================================================== */

export interface ProfitSolvencyInput {
  operatingRevenue: number;
  operatingCost: number;
  taxesAndPeriodExpenses: number;
  impairmentLosses: number;
  nonrecurringInvestmentIncome: number;
  nonOperatingIncome: number;
  nonOperatingExpense: number;
  taxRatePct: number;
  currentAssets: number;
  inventory: number;
  cashAndEquivalents: number;
  currentLiabilities: number;
}

export type SolvencyGrade = 'strong' | 'watch' | 'weak' | 'no-short-debt';
export type EarningsGrade = 'sustainable' | 'investment-heavy' | 'non-op-heavy' | 'distorted';

export interface ProfitSolvencyResult {
  grossProfit: number;
  coreOperatingProfit: number;
  operatingProfit: number;
  profitBeforeTax: number;
  incomeTax: number;
  netProfit: number;
  operatingProfitSharePct: number | null;
  coreShareOfOperatingPct: number | null;
  shareDistorted: boolean;
  workingCapital: number;
  currentRatio: number | null;
  quickRatio: number | null;
  cashRatio: number | null;
  solvencyGrade: SolvencyGrade;
  earningsGrade: EarningsGrade;
}

export function calcProfitAndSolvency(
  input: ProfitSolvencyInput
): AccountingResult<ProfitSolvencyResult> {
  const {
    operatingRevenue,
    operatingCost,
    taxesAndPeriodExpenses,
    impairmentLosses,
    nonrecurringInvestmentIncome,
    nonOperatingIncome,
    nonOperatingExpense,
    taxRatePct,
    currentAssets,
    inventory,
    cashAndEquivalents,
    currentLiabilities,
  } = input;

  const amountVals = [
    operatingRevenue,
    operatingCost,
    taxesAndPeriodExpenses,
    impairmentLosses,
    nonrecurringInvestmentIncome,
    nonOperatingIncome,
    nonOperatingExpense,
    currentAssets,
    inventory,
    cashAndEquivalents,
    currentLiabilities,
  ];
  if (!amountVals.every(isSafeAmount) || !isFiniteNum(taxRatePct)) {
    return {
      ok: false,
      errorZh: '利润表与偿债指标输入均须为有效数字且在安全精度范围内（±1万亿）。',
      errorEn: 'All income statement and liquidity inputs must be finite numbers within ±1e12 bounds.',
    };
  }

  if (
    operatingRevenue < 0 ||
    operatingCost < 0 ||
    taxesAndPeriodExpenses < 0 ||
    impairmentLosses < 0 ||
    nonOperatingIncome < 0 ||
    nonOperatingExpense < 0
  ) {
    return {
      ok: false,
      errorZh: '收入、成本、费用、减值损失与营业外收支应为非负数（偶发投资收益允许填负值表示投资亏损）。',
      errorEn:
        'Revenue, costs, expenses, impairments, and non-operating items must be non-negative (investment income may be negative for losses).',
    };
  }

  if (taxRatePct < 0 || taxRatePct > 100) {
    return {
      ok: false,
      errorZh: '所得税税率须位于 0% 至 100% 之间。',
      errorEn: 'Income tax rate must lie within [0%, 100%].',
    };
  }

  if (currentAssets < 0 || inventory < 0 || cashAndEquivalents < 0 || currentLiabilities < 0) {
    return {
      ok: false,
      errorZh: '流动资产、存货、货币资金与流动负债均不可为负数。',
      errorEn: 'Current assets, inventory, cash, and current liabilities must be non-negative.',
    };
  }

  // Strict individual checks block negative quickRatio (e.g. inventory = 1 + 5e-13 > 1) and zero-asset excess;
  // tiny 4-ULP relative check on sum only allows IEEE-754 representation sum (e.g. 0.1 + 0.2 === 0.3)
  if (
    inventory > currentAssets ||
    cashAndEquivalents > currentAssets ||
    inventory + cashAndEquivalents > currentAssets + currentAssets * Number.EPSILON * 4
  ) {
    return {
      ok: false,
      errorZh: '存货与货币资金之和不能大于流动资产总额。',
      errorEn: 'Inventory plus cash cannot exceed total current assets.',
    };
  }

  const grossProfit = operatingRevenue - operatingCost;
  const coreOperatingProfit = grossProfit - taxesAndPeriodExpenses - impairmentLosses;
  const operatingProfit = coreOperatingProfit + nonrecurringInvestmentIncome;
  const profitBeforeTax = operatingProfit + nonOperatingIncome - nonOperatingExpense;
  const incomeTax = profitBeforeTax > 0 ? profitBeforeTax * (taxRatePct / 100) : 0;
  const netProfit = profitBeforeTax - incomeTax;

  const operatingProfitSharePct =
    profitBeforeTax > 0 ? (operatingProfit / profitBeforeTax) * 100 : null;
  const coreShareOfOperatingPct =
    operatingProfit > 0 ? (coreOperatingProfit / operatingProfit) * 100 : null;
  const shareDistorted =
    operatingProfitSharePct === null ||
    operatingProfitSharePct > 100.01 ||
    operatingProfitSharePct < 0;

  const workingCapital = currentAssets - currentLiabilities;
  const currentRatio = currentLiabilities > 0 ? currentAssets / currentLiabilities : null;
  const quickRatio =
    currentLiabilities > 0 ? (currentAssets - inventory) / currentLiabilities : null;
  const cashRatio = currentLiabilities > 0 ? cashAndEquivalents / currentLiabilities : null;

  const ratioVals = [
    operatingProfitSharePct,
    coreShareOfOperatingPct,
    currentRatio,
    quickRatio,
    cashRatio,
  ].filter((v): v is number => v !== null);

  if (
    !allFinite(
      grossProfit,
      coreOperatingProfit,
      operatingProfit,
      profitBeforeTax,
      incomeTax,
      netProfit,
      workingCapital,
      ...ratioVals
    )
  ) {
    return {
      ok: false,
      errorZh: '利润或偿债比率超出可表示数值范围（分母过小或发生溢出）。',
      errorEn: 'Profit or solvency ratio overflowed numeric range (denominator too small).',
    };
  }

  let solvencyGrade: SolvencyGrade;
  if (currentRatio === null || quickRatio === null) {
    solvencyGrade = 'no-short-debt';
  } else if (currentRatio < 1.0) {
    solvencyGrade = 'weak';
  } else if (currentRatio >= 1.5 && quickRatio >= 1.0) {
    solvencyGrade = 'strong';
  } else {
    solvencyGrade = 'watch';
  }

  let earningsGrade: EarningsGrade;
  if (shareDistorted || operatingProfit <= 0 || coreOperatingProfit <= 0) {
    earningsGrade = 'distorted';
  } else if ((operatingProfitSharePct ?? 0) < 75) {
    earningsGrade = 'non-op-heavy';
  } else if ((coreShareOfOperatingPct ?? 0) < 75) {
    earningsGrade = 'investment-heavy';
  } else {
    earningsGrade = 'sustainable';
  }

  return {
    ok: true,
    data: {
      grossProfit,
      coreOperatingProfit,
      operatingProfit,
      profitBeforeTax,
      incomeTax,
      netProfit,
      operatingProfitSharePct,
      coreShareOfOperatingPct,
      shareDistorted,
      workingCapital,
      currentRatio,
      quickRatio,
      cashRatio,
      solvencyGrade,
      earningsGrade,
    },
  };
}
