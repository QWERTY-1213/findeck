import { describe, expect, it } from 'vitest';
import {
  calcBankReconciliation,
  calcProfitAndSolvency,
  calcReceivablePayableReclass,
} from '../../src/core/accounting';
import { loadCourseCorpus } from '../../src/data/courses/registry';
import {
  getSandboxById,
  getSandboxCountForCourse,
  getSandboxCourseGroups,
  getSandboxForKp,
  isSandboxId,
  SANDBOXES,
} from '../../src/data/sandboxes';
import type { StorageAdapter } from '../../src/data/types';
import { AppStore } from '../../src/ui/store';

const CJK_RE = /[\p{Script=Han}\u3000-\u303f\ufe30-\ufe4f\uff01-\uff0f\uff1a-\uff20\uff3b-\uff40\uff5b-\uff65]/u;

function makeMemoryStorage(): StorageAdapter {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
      return true;
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

describe('Accounting Sandbox Engines (Pure Zero-DOM Math & Boundary Guards)', () => {
  it('computes textbook Bank Reconciliation accurately and detects unbalanced differences', () => {
    // Textbook case from kp-acct-m4-2: 158,000 + 21,000 - 4,500 = 172,500 + 12,000 - 10,000 = 174,500
    const balanced = calcBankReconciliation({
      bookBalance: 158000,
      bankReceiptsNotBook: 21000,
      bankPaymentsNotBook: 4500,
      bankStatementBalance: 172500,
      bookReceiptsNotBank: 12000,
      bookPaymentsNotBank: 10000,
    });
    expect(balanced.ok).toBe(true);
    if (balanced.ok) {
      expect(balanced.data.adjustedBookBalance).toBe(174500);
      expect(balanced.data.adjustedBankBalance).toBe(174500);
      expect(balanced.data.isBalanced).toBe(true);
      expect(balanced.data.actualAvailableBalance).toBe(174500);
      expect(balanced.data.difference).toBe(0);
    }

    const unbalanced = calcBankReconciliation({
      bookBalance: 158000,
      bankReceiptsNotBook: 21000,
      bankPaymentsNotBook: 4500,
      bankStatementBalance: 172500,
      bookReceiptsNotBank: 12000,
      bookPaymentsNotBank: 6000,
    });
    expect(unbalanced.ok).toBe(true);
    if (unbalanced.ok) {
      expect(unbalanced.data.isBalanced).toBe(false);
      expect(unbalanced.data.actualAvailableBalance).toBeNull();
      expect(unbalanced.data.difference).toBe(-4000);
    }

    // Negative outstanding items and NaN rejected with CJK-free EN errors
    const neg = calcBankReconciliation({
      bookBalance: 100000,
      bankReceiptsNotBook: -100,
      bankPaymentsNotBook: 0,
      bankStatementBalance: 100000,
      bookReceiptsNotBank: 0,
      bookPaymentsNotBank: 0,
    });
    expect(neg.ok).toBe(false);
    if (!neg.ok) {
      expect(neg.errorEn).not.toMatch(CJK_RE);
      expect(neg.errorZh).toMatch(CJK_RE);
    }

    const nanRes = calcBankReconciliation({
      bookBalance: Number.NaN,
      bankReceiptsNotBook: 0,
      bankPaymentsNotBook: 0,
      bankStatementBalance: 0,
      bookReceiptsNotBank: 0,
      bookPaymentsNotBank: 0,
    });
    expect(nanRes.ok).toBe(false);

    // Float64 absorption guard: huge amounts (> 1e12) must reject instead of false-balancing
    const huge = calcBankReconciliation({
      bookBalance: 1e16,
      bankReceiptsNotBook: 1,
      bankPaymentsNotBook: 0,
      bankStatementBalance: 1e16,
      bookReceiptsNotBank: 0,
      bookPaymentsNotBank: 0,
    });
    expect(huge.ok).toBe(false);

    // Cent-level precision check (0.1 + 0.2 === 0.3) and sub-cent rejection (1.004 / 1.005)
    const cents = calcBankReconciliation({
      bookBalance: 100.1,
      bankReceiptsNotBook: 0.2,
      bankPaymentsNotBook: 0,
      bankStatementBalance: 100.3,
      bookReceiptsNotBank: 0,
      bookPaymentsNotBank: 0,
    });
    expect(cents.ok).toBe(true);
    if (cents.ok) {
      expect(cents.data.isBalanced).toBe(true);
      expect(cents.data.adjustedBookBalance).toBe(100.3);
    }

    const subCent = calcBankReconciliation({
      bookBalance: 1.004,
      bankReceiptsNotBook: 0,
      bankPaymentsNotBook: 0,
      bankStatementBalance: 1.003,
      bookReceiptsNotBank: 0,
      bookPaymentsNotBank: 0,
    });
    expect(subCent.ok).toBe(false);
    if (!subCent.ok) {
      expect(subCent.errorEn).not.toMatch(CJK_RE);
    }
  });

  it('reclassifies receivable & payable subsidiary balances and never deducts bad debt from liabilities', () => {
    // Textbook case from kp-acct-m5-2
    const res = calcReceivablePayableReclass({
      arDebit: 110000,
      arCredit: 20000,
      advFromCustDebit: 15000,
      advFromCustCredit: 45000,
      arBadDebt: 5000,
      apDebit: 30000,
      apCredit: 90000,
      prepayDebit: 30000,
      prepayCredit: 1800,
      prepayBadDebt: 0,
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.bsAccountsReceivable).toBe(120000);
      expect(res.data.bsAdvancesFromCustomers).toBe(65000);
      expect(res.data.bsPrepayments).toBe(60000);
      expect(res.data.bsAccountsPayable).toBe(91800);
    }

    // Allowance > gross receivables must fail cleanly
    const overAllowance = calcReceivablePayableReclass({
      arDebit: 10000,
      arCredit: 0,
      advFromCustDebit: 0,
      advFromCustCredit: 0,
      arBadDebt: 15000,
      apDebit: 0,
      apCredit: 0,
      prepayDebit: 0,
      prepayCredit: 0,
      prepayBadDebt: 0,
    });
    expect(overAllowance.ok).toBe(false);
    if (!overAllowance.ok) {
      expect(overAllowance.errorEn).not.toMatch(CJK_RE);
    }
  });

  it('diagnoses Lingnan, Zhujiang, and Antai/Dadi profit quality & solvency cases with boundary guards', () => {
    // 1. Lingnan steady core earnings
    const lingnan = calcProfitAndSolvency({
      operatingRevenue: 260,
      operatingCost: 155,
      taxesAndPeriodExpenses: 43,
      impairmentLosses: 2,
      nonrecurringInvestmentIncome: 0,
      nonOperatingIncome: 3,
      nonOperatingExpense: 1,
      taxRatePct: 25,
      currentAssets: 180,
      inventory: 45,
      cashAndEquivalents: 65,
      currentLiabilities: 100,
    });
    expect(lingnan.ok).toBe(true);
    if (lingnan.ok) {
      expect(lingnan.data.operatingProfit).toBe(60);
      expect(lingnan.data.profitBeforeTax).toBe(62);
      expect(lingnan.data.operatingProfitSharePct).toBeCloseTo(96.774, 2);
      expect(lingnan.data.earningsGrade).toBe('sustainable');
      expect(lingnan.data.solvencyGrade).toBe('strong');
      expect(lingnan.data.currentRatio).toBeCloseTo(1.8, 3);
      expect(lingnan.data.quickRatio).toBeCloseTo(1.35, 3);
    }

    // 2. Zhujiang one-off non-operating grant illusion
    const zhujiang = calcProfitAndSolvency({
      operatingRevenue: 180,
      operatingCost: 128,
      taxesAndPeriodExpenses: 38,
      impairmentLosses: 2,
      nonrecurringInvestmentIncome: 0,
      nonOperatingIncome: 68,
      nonOperatingExpense: 0,
      taxRatePct: 25,
      currentAssets: 120,
      inventory: 55,
      cashAndEquivalents: 25,
      currentLiabilities: 100,
    });
    expect(zhujiang.ok).toBe(true);
    if (zhujiang.ok) {
      expect(zhujiang.data.operatingProfitSharePct).toBeCloseTo(15.0, 2);
      expect(zhujiang.data.earningsGrade).toBe('non-op-heavy');
    }

    // 3. Antai / Dadi investment gain illusion + solvency red flag
    const antai = calcProfitAndSolvency({
      operatingRevenue: 55.5,
      operatingCost: 37.2,
      taxesAndPeriodExpenses: 3.6,
      impairmentLosses: 0,
      nonrecurringInvestmentIncome: 80,
      nonOperatingIncome: 3.12,
      nonOperatingExpense: 1.21,
      taxRatePct: 25,
      currentAssets: 79.8,
      inventory: 42,
      cashAndEquivalents: 11.5,
      currentLiabilities: 139.8,
    });
    expect(antai.ok).toBe(true);
    if (antai.ok) {
      expect(antai.data.coreOperatingProfit).toBeCloseTo(14.7, 2);
      expect(antai.data.operatingProfit).toBeCloseTo(94.7, 2);
      expect(antai.data.coreShareOfOperatingPct).toBeCloseTo(15.523, 2);
      expect(antai.data.earningsGrade).toBe('investment-heavy');
      expect(antai.data.solvencyGrade).toBe('weak');
      expect(antai.data.currentRatio).toBeCloseTo(0.571, 2);
    }

    // 4. Zero current liabilities & negative PBT boundary guards
    const boundary = calcProfitAndSolvency({
      operatingRevenue: 10,
      operatingCost: 30,
      taxesAndPeriodExpenses: 5,
      impairmentLosses: 0,
      nonrecurringInvestmentIncome: 0,
      nonOperatingIncome: 0,
      nonOperatingExpense: 0,
      taxRatePct: 25,
      currentAssets: 50,
      inventory: 10,
      cashAndEquivalents: 20,
      currentLiabilities: 0,
    });
    expect(boundary.ok).toBe(true);
    if (boundary.ok) {
      expect(boundary.data.incomeTax).toBe(0);
      expect(boundary.data.operatingProfitSharePct).toBeNull();
      expect(boundary.data.shareDistorted).toBe(true);
      expect(boundary.data.currentRatio).toBeNull();
      expect(boundary.data.solvencyGrade).toBe('no-short-debt');
      expect(boundary.data.earningsGrade).toBe('distorted');
    }

    // 5. Inventory + cash > currentAssets must reject (including zero-asset tiny-cash guard!)
    const badCa = calcProfitAndSolvency({
      operatingRevenue: 100,
      operatingCost: 50,
      taxesAndPeriodExpenses: 10,
      impairmentLosses: 0,
      nonrecurringInvestmentIncome: 0,
      nonOperatingIncome: 0,
      nonOperatingExpense: 0,
      taxRatePct: 25,
      currentAssets: 50,
      inventory: 30,
      cashAndEquivalents: 30,
      currentLiabilities: 40,
    });
    expect(badCa.ok).toBe(false);
    if (!badCa.ok) {
      expect(badCa.errorEn).not.toMatch(CJK_RE);
    }

    const zeroAssetTinyCash = calcProfitAndSolvency({
      operatingRevenue: 100,
      operatingCost: 50,
      taxesAndPeriodExpenses: 10,
      impairmentLosses: 0,
      nonrecurringInvestmentIncome: 0,
      nonOperatingIncome: 0,
      nonOperatingExpense: 0,
      taxRatePct: 25,
      currentAssets: 0,
      inventory: 0,
      cashAndEquivalents: 5e-7,
      currentLiabilities: 1e-7,
    });
    expect(zeroAssetTinyCash.ok).toBe(false);

    // Tiny excess inventory above currentAssets must reject (prevents negative quickRatio)
    const tinyExcessInv = calcProfitAndSolvency({
      operatingRevenue: 100,
      operatingCost: 50,
      taxesAndPeriodExpenses: 10,
      impairmentLosses: 0,
      nonrecurringInvestmentIncome: 0,
      nonOperatingIncome: 0,
      nonOperatingExpense: 0,
      taxRatePct: 25,
      currentAssets: 1,
      inventory: 1 + 5e-13,
      cashAndEquivalents: 0,
      currentLiabilities: 1,
    });
    expect(tinyExcessInv.ok).toBe(false);

    // Exact IEEE-754 decimal sum (0.1 + 0.2 === 0.3) passes cleanly with quickRatio >= 0
    const ieeeExact = calcProfitAndSolvency({
      operatingRevenue: 100,
      operatingCost: 50,
      taxesAndPeriodExpenses: 10,
      impairmentLosses: 0,
      nonrecurringInvestmentIncome: 0,
      nonOperatingIncome: 0,
      nonOperatingExpense: 0,
      taxRatePct: 25,
      currentAssets: 0.3,
      inventory: 0.1,
      cashAndEquivalents: 0.2,
      currentLiabilities: 0.2,
    });
    expect(ieeeExact.ok).toBe(true);
    if (ieeeExact.ok) {
      expect(ieeeExact.data.quickRatio).toBeCloseTo(1.0, 5);
    }

    // 6. Tiny denominator causing Infinity ratio must be rejected cleanly
    const ratioOverflow = calcProfitAndSolvency({
      operatingRevenue: 100,
      operatingCost: 50,
      taxesAndPeriodExpenses: 10,
      impairmentLosses: 0,
      nonrecurringInvestmentIncome: 0,
      nonOperatingIncome: 0,
      nonOperatingExpense: 0,
      taxRatePct: 25,
      currentAssets: 1,
      inventory: 0,
      cashAndEquivalents: 1,
      currentLiabilities: Number.MIN_VALUE,
    });
    expect(ratioOverflow.ok).toBe(false);
    if (!ratioOverflow.ok) {
      expect(ratioOverflow.errorEn).not.toMatch(CJK_RE);
    }
  });
});

describe('Course Sandbox Directory Registry & Split-Screen Store State', () => {
  it('groups FRM (5) and Accounting (4), omits Marxism (0), and stays 100% CJK-free in EN metadata', async () => {
    const groups = getSandboxCourseGroups();
    expect(groups.map((g) => g.courseId)).toEqual(['frm', 'acct']);
    expect(getSandboxCountForCourse('frm')).toBe(5);
    expect(getSandboxCountForCourse('acct')).toBe(4);
    expect(getSandboxCountForCourse('marx')).toBe(0);

    const [frmCorpus, acctCorpus] = await Promise.all([
      loadCourseCorpus('frm'),
      loadCourseCorpus('acct'),
    ]);
    const validKpIds = new Set([
      ...frmCorpus.knowledgePoints.map((k) => k.id),
      ...acctCorpus.knowledgePoints.map((k) => k.id),
    ]);

    for (const sb of SANDBOXES) {
      expect(isSandboxId(sb.id)).toBe(true);
      expect(getSandboxById(sb.id)).toBe(sb);
      expect(sb.titleEn).not.toMatch(CJK_RE);
      expect(sb.summaryEn).not.toMatch(CJK_RE);
      expect(validKpIds.has(sb.primaryKpId)).toBe(true);
      for (const kpId of sb.kpIds) {
        expect(validKpIds.has(kpId)).toBe(true);
      }
    }

    expect(getSandboxForKp('kp-m4-2')?.id).toBe('bsm');
    expect(getSandboxForKp('kp-acct-m4-2')?.id).toBe('acct-bank-rec');
    expect(getSandboxForKp('kp-acct-m5-2')?.id).toBe('acct-reclass');
    expect(getSandboxForKp('kp-acct-m6-2')?.id).toBe('acct-profit-health');
    expect(getSandboxForKp('kp-marx-m1-1')).toBeUndefined();
  });

  it('routes directory-tree sandbox navigation and split-screen toggles cleanly in AppStore', () => {
    const store = new AppStore(makeMemoryStorage());

    store.openSandbox('acct-bank-rec');
    expect(store.getUi().activeTab).toBe('tools');
    expect(store.getActiveCourseId()).toBe('acct');
    expect(store.getUi().activeSandboxId).toBe('acct-bank-rec');

    // Re-clicking tools tab from focused sandbox returns cleanly to directory tree
    store.setTab('tools');
    expect(store.getUi().activeTab).toBe('tools');
    expect(store.getUi().activeSandboxId).toBeNull();

    // Backup utility opens backup focus view directly
    store.openBackupUtility();
    expect(store.getUi().activeTab).toBe('tools');
    expect(store.getUi().activeSandboxId).toBe('backup');

    // Split visual toggles in Notes & Quiz
    expect(store.getUi().notesSplitOpen).toBe(false);
    expect(store.getUi().quizSplitOpen).toBe(false);
    store.setNotesSplitOpen(true);
    store.setQuizSplitOpen(true);
    expect(store.getUi().notesSplitOpen).toBe(true);
    expect(store.getUi().quizSplitOpen).toBe(true);

    // Marxism still rejects tools tab and falls back cleanly to notes
    store.openCourse('marx', 'tools');
    expect(store.getActiveCourseId()).toBe('marx');
    expect(store.getUi().activeTab).toBe('notes');
  });
});
