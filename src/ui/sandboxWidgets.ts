/**
 * Reusable Stateful Quantitative & Accounting Sandbox Widgets (9 Sandboxes).
 *
 * Powers BOTH:
 *  - ToolsView (full-width focused sandbox view with side-by-side live chart split)
 *  - NotesView & QuizView split-screen right pane (`compact: true` single-column stack)
 *
 * Strict ZH / BI / EN localization parity (zero CJK characters in EN mode).
 */

import {
  calcBankReconciliation,
  calcProfitAndSolvency,
  calcReceivablePayableReclass,
} from '../core/accounting';
import {
  calcBetaHedge,
  calcBsmOption,
  calcHedgeFundFee,
  calcIrp,
  calcMarginPath,
} from '../core/finance';
import type { SandboxId } from '../data/sandboxes';
import type { LangMode } from '../data/types';
import {
  type AccountingEquationSessionState,
  createAccountingEquationSession,
  renderAccountingEquationParts,
} from './accountingEquation';
import { clearEl, el, pickLangText, pickUiText } from './dom';
import {
  renderBankRecBridgeSvg,
  renderBsmPayoffSvg,
  renderMarginPathSvg,
  renderProfitQualitySvg,
  renderReclassFlowSvg,
} from './svgCharts';

interface MarginPreset {
  id: string;
  zh: string;
  en: string;
  entryPrice: number;
  direction: 'long' | 'short';
  pricesText: string;
}

const MARGIN_PRESETS: readonly MarginPreset[] = [
  {
    id: 'normal',
    zh: '常规波动',
    en: 'Normal Volatility',
    entryPrice: 4000,
    direction: 'long',
    pricesText: '3980, 4015, 3990, 4040, 4065',
  },
  {
    id: 'gap-down',
    zh: '跳空下挫追保',
    en: 'Gap Down Margin Call',
    entryPrice: 4000,
    direction: 'long',
    pricesText: '3950, 3860, 3780, 3810, 3890',
  },
  {
    id: 'squeeze',
    zh: '空头逼空追保',
    en: 'Extreme Short Squeeze',
    entryPrice: 4000,
    direction: 'short',
    pricesText: '4050, 4160, 4280, 4230, 4310',
  },
];

const BANK_REC_PRESETS = [
  {
    id: 'exam-balanced',
    zh: '讲义原题 (平衡 174,500)',
    en: 'Exam Case (174,500)',
    bookBalance: '158000',
    bankReceiptsNotBook: '21000',
    bankPaymentsNotBook: '4500',
    bankStatementBalance: '172500',
    bookReceiptsNotBank: '12000',
    bookPaymentsNotBank: '10000',
  },
  {
    id: 'unbalanced',
    zh: '差错告警 (不平 -4,000)',
    en: 'Error Alert (Diff -4,000)',
    bookBalance: '158000',
    bankReceiptsNotBook: '21000',
    bankPaymentsNotBook: '4500',
    bankStatementBalance: '172500',
    bookReceiptsNotBank: '12000',
    bookPaymentsNotBank: '6000',
  },
  {
    id: 'clean',
    zh: '无未达账项',
    en: 'Zero Outstanding',
    bookBalance: '200000',
    bankReceiptsNotBook: '0',
    bankPaymentsNotBook: '0',
    bankStatementBalance: '200000',
    bookReceiptsNotBank: '0',
    bookPaymentsNotBank: '0',
  },
] as const;

const RECLASS_PRESETS = [
  {
    id: 'exam-combo',
    zh: '讲义组合例题',
    en: 'Textbook Combined',
    arDebit: '110000',
    arCredit: '20000',
    advFromCustDebit: '15000',
    advFromCustCredit: '45000',
    arBadDebt: '5000',
    apDebit: '30000',
    apCredit: '90000',
    prepayDebit: '30000',
    prepayCredit: '1800',
    prepayBadDebt: '0',
  },
  {
    id: 'bad-debt-trap',
    zh: '坏账避坑演练',
    en: 'Allowance Trap',
    arDebit: '100000',
    arCredit: '50000',
    advFromCustDebit: '20000',
    advFromCustCredit: '30000',
    arBadDebt: '12000',
    apDebit: '10000',
    apCredit: '60000',
    prepayDebit: '15000',
    prepayCredit: '5000',
    prepayBadDebt: '1000',
  },
] as const;

const PROFIT_PRESETS = [
  {
    id: 'lingnan',
    zh: '岭南 · 主业稳健型',
    en: 'Lingnan · Core Steady',
    operatingRevenue: '260',
    operatingCost: '155',
    taxesAndPeriodExpenses: '43',
    impairmentLosses: '2',
    nonrecurringInvestmentIncome: '0',
    nonOperatingIncome: '3',
    nonOperatingExpense: '1',
    taxRatePct: '25',
    currentAssets: '180',
    inventory: '45',
    cashAndEquivalents: '65',
    currentLiabilities: '100',
  },
  {
    id: 'zhujiang',
    zh: '珠江 · 一次性补助虚高',
    en: 'Zhujiang · One-Off Grants',
    operatingRevenue: '180',
    operatingCost: '128',
    taxesAndPeriodExpenses: '38',
    impairmentLosses: '2',
    nonrecurringInvestmentIncome: '0',
    nonOperatingIncome: '68',
    nonOperatingExpense: '0',
    taxRatePct: '25',
    currentAssets: '120',
    inventory: '55',
    cashAndEquivalents: '25',
    currentLiabilities: '100',
  },
  {
    id: 'antai-dadi',
    zh: '安泰/大地 · 投资收益+偿债警报',
    en: 'Antai/Dadi · Inv. Gain & Liquidity',
    operatingRevenue: '55.5',
    operatingCost: '37.2',
    taxesAndPeriodExpenses: '3.6',
    impairmentLosses: '0',
    nonrecurringInvestmentIncome: '80',
    nonOperatingIncome: '3.12',
    nonOperatingExpense: '1.21',
    taxRatePct: '25',
    currentAssets: '79.8',
    inventory: '42',
    cashAndEquivalents: '11.5',
    currentLiabilities: '139.8',
  },
] as const;

export interface SliderRangeSpec {
  min: number;
  max: number;
  step: number;
}

export interface ComputedSliderBounds {
  min: number;
  max: number;
  syncValue: number | null;
}

/**
 * Pure step-aligned slider bound calculator for linked number+range fields.
 * - Ignores empty strings, NaN/Infinity, and invalid negative/zero values for positive-only ranges.
 * - Aligns dynamic expansion to `spec.min + k * spec.step` so browser step-snapping never drifts.
 * - Caps expansion to 5x the default span and shrinks cleanly back when inputs return inside default bounds.
 */
export function computeSliderBounds(
  rawValue: string,
  spec: SliderRangeSpec
): ComputedSliderBounds {
  const trimmed = rawValue.trim();
  if (trimmed === '') {
    return { min: spec.min, max: spec.max, syncValue: null };
  }
  const n = Number(trimmed);
  if (!Number.isFinite(n)) {
    return { min: spec.min, max: spec.max, syncValue: null };
  }
  const step = spec.step > 0 && Number.isFinite(spec.step) ? spec.step : 1;
  if ((spec.min > 0 && n <= 0) || (spec.min === 0 && n < 0)) {
    return { min: spec.min, max: spec.max, syncValue: null };
  }
  const span = Math.max(spec.max - spec.min, step);
  const hardLow = spec.min - span * 5;
  const hardHigh = spec.max + span * 5;
  if (n < hardLow || n > hardHigh) {
    return { min: spec.min, max: spec.max, syncValue: null };
  }

  let nextMin = spec.min;
  let nextMax = spec.max;
  if (n < spec.min) {
    const stepsBelow = Math.max(1, Math.ceil((spec.min - n) / step - 1e-9));
    const candidate = Number((spec.min - stepsBelow * step).toFixed(10));
    if ((spec.min > 0 && candidate <= 0) || (spec.min === 0 && candidate < 0)) {
      return { min: spec.min, max: spec.max, syncValue: null };
    }
    nextMin = candidate;
  }
  if (n > spec.max) {
    const stepsAbove = Math.max(1, Math.ceil((n - spec.max) / step - 1e-9));
    nextMax = Number((spec.max + stepsAbove * step).toFixed(10));
  }
  return { min: nextMin, max: nextMax, syncValue: n };
}

export interface SandboxRenderOptions {
  /** Compact single-column layout for Notes/Quiz split-screen right pane. */
  compact?: boolean;
}

export class SandboxWidgetEngine {
  private fieldIdSeq = 0;

  // FRM 1: Beta & Cross-Hedge
  private betaState = {
    portfolioValueWan: '1200',
    currentBeta: '1.25',
    targetBeta: '0.50',
    futuresPrice: '3800',
    multiplier: '300',
    rho: '0.85',
    sigmaSpot: '22',
    sigmaFutures: '20',
  };

  // FRM 2: FX IRP & CIA
  private irpState = {
    spot: '7.2000',
    tenorYears: '1',
    baseRatePct: '4.5',
    quoteRatePct: '2.0',
    compounding: 'annual' as 'annual' | 'continuous',
    marketForward: '7.0900',
  };

  // FRM 3: Hedge Fund 2-and-20 + HWM
  private hwmState = {
    grossReturnPct: '22',
    mgmtFeePct: '2',
    incentiveFeePct: '20',
    hurdlePct: '5',
    hurdleType: 'hard' as 'hard' | 'soft',
    priorLossCarryPct: '10',
  };

  // FRM 4: BSM + Greeks + Put-Call Parity
  private bsmState = {
    S: '105',
    K: '100',
    rPct: '4.0',
    qPct: '1.0',
    sigmaPct: '24',
    T: '0.5',
    marketCall: '10.2',
    marketPut: '3.8',
    chartType: 'call' as 'call' | 'put',
  };

  // FRM 5: Futures Margin Path
  private marginState = {
    contractCount: '2',
    multiplier: '300',
    imPerContract: '120000',
    mmPerContract: '90000',
    entryPrice: '4000',
    direction: 'long' as 'long' | 'short',
    pricesText: '3950, 3860, 3780, 3810, 3890',
  };

  // ACCT 1: Accounting Equation
  private acctEquationSession: AccountingEquationSessionState = createAccountingEquationSession();

  // ACCT 2: Bank Reconciliation
  private bankRecState = {
    bookBalance: '158000',
    bankReceiptsNotBook: '21000',
    bankPaymentsNotBook: '4500',
    bankStatementBalance: '172500',
    bookReceiptsNotBank: '12000',
    bookPaymentsNotBank: '10000',
  };

  // ACCT 3: Receivable & Payable Reclassification
  private reclassState = {
    arDebit: '110000',
    arCredit: '20000',
    advFromCustDebit: '15000',
    advFromCustCredit: '45000',
    arBadDebt: '5000',
    apDebit: '30000',
    apCredit: '90000',
    prepayDebit: '30000',
    prepayCredit: '1800',
    prepayBadDebt: '0',
  };

  // ACCT 4: Multi-Step Profit Ladder & Solvency Analyzer
  private profitState = {
    operatingRevenue: '260',
    operatingCost: '155',
    taxesAndPeriodExpenses: '43',
    impairmentLosses: '2',
    nonrecurringInvestmentIncome: '0',
    nonOperatingIncome: '3',
    nonOperatingExpense: '1',
    taxRatePct: '25',
    currentAssets: '180',
    inventory: '45',
    cashAndEquivalents: '65',
    currentLiabilities: '100',
  };

  renderSandbox(id: SandboxId, lang: LangMode, opts: SandboxRenderOptions = {}): HTMLElement {
    const compact = Boolean(opts.compact);
    switch (id) {
      case 'beta':
        return this.renderBetaSandbox(lang, compact);
      case 'irp':
        return this.renderIrpSandbox(lang, compact);
      case 'hwm':
        return this.renderHwmSandbox(lang, compact);
      case 'bsm':
        return this.renderBsmSandbox(lang, compact);
      case 'margin':
        return this.renderMarginSandbox(lang, compact);
      case 'acct-equation':
        return this.renderAcctEquationSandbox(lang, compact);
      case 'acct-bank-rec':
        return this.renderBankRecSandbox(lang, compact);
      case 'acct-reclass':
        return this.renderReclassSandbox(lang, compact);
      case 'acct-profit-health':
        return this.renderProfitHealthSandbox(lang, compact);
    }
  }

  private nextFieldId(prefix: string): string {
    this.fieldIdSeq += 1;
    return `findeck-sb-${prefix}-${this.fieldIdSeq}`;
  }

  private numOrErr(raw: string): number {
    if (raw.trim() === '') return Number.NaN;
    return Number(raw);
  }

  private optionalNum(raw: string): number | undefined {
    if (raw.trim() === '') return undefined;
    return Number(raw);
  }

  private makeField(
    labelText: string,
    value: string,
    onInput: (val: string) => void,
    type: 'number' | 'text' = 'number',
    step: string = 'any'
  ): { group: HTMLElement; input: HTMLInputElement } {
    const id = this.nextFieldId('input');
    const group = el('div', { className: 'field-group' });
    const label = el('label', {
      className: 'field-label',
      text: labelText,
      attrs: { for: id },
    });
    const input = el('input', {
      className: 'field-input',
      attrs: {
        id,
        type,
        value,
        ...(type === 'number' ? { step } : {}),
      },
    }) as HTMLInputElement;
    input.value = value;
    input.addEventListener('input', () => onInput(input.value));
    group.appendChild(label);
    group.appendChild(input);
    return { group, input };
  }

  private makeNumericField(
    labelText: string,
    value: string,
    onInput: (val: string) => void,
    step: string = 'any',
    sliderSpec?: SliderRangeSpec
  ): { group: HTMLElement; input: HTMLInputElement; slider?: HTMLInputElement } {
    const id = this.nextFieldId('num');
    const group = el('div', { className: 'field-group' });
    group.appendChild(
      el('label', {
        className: 'field-label',
        text: labelText,
        attrs: { for: id },
      })
    );
    const input = el('input', {
      className: 'field-input',
      attrs: { id, type: 'number', value, step },
    }) as HTMLInputElement;
    input.value = value;

    const syncSliderFromRaw = (targetSlider: HTMLInputElement, raw: string, spec: SliderRangeSpec) => {
      const bounds = computeSliderBounds(raw, spec);
      targetSlider.min = String(bounds.min);
      targetSlider.max = String(bounds.max);
      if (bounds.syncValue !== null) {
        targetSlider.value = String(bounds.syncValue);
      }
    };

    let slider: HTMLInputElement | undefined;
    if (sliderSpec) {
      const initBounds = computeSliderBounds(value, sliderSpec);
      slider = el('input', {
        className: 'sandbox-range',
        attrs: {
          type: 'range',
          min: String(initBounds.min),
          max: String(initBounds.max),
          step: String(sliderSpec.step),
          value: String(initBounds.syncValue ?? sliderSpec.min),
          'aria-label': `${labelText} slider`,
        },
      }) as HTMLInputElement;
      if (initBounds.syncValue !== null) {
        slider.value = String(initBounds.syncValue);
      }
      slider.addEventListener('input', () => {
        input.value = slider!.value;
        onInput(slider!.value);
      });
    }

    input.addEventListener('input', () => {
      if (slider && sliderSpec) {
        syncSliderFromRaw(slider, input.value, sliderSpec);
      }
      onInput(input.value);
    });

    group.appendChild(input);
    if (slider) group.appendChild(slider);
    return { group, input, slider };
  }

  private makeSelect(
    labelText: string,
    value: string,
    options: Array<{ value: string; label: string }>,
    onChange: (val: string) => void
  ): { group: HTMLElement; select: HTMLSelectElement } {
    const id = this.nextFieldId('select');
    const group = el('div', { className: 'field-group' });
    group.appendChild(
      el('label', { className: 'field-label', text: labelText, attrs: { for: id } })
    );
    const select = el('select', {
      className: 'field-select',
      attrs: { id },
    }) as HTMLSelectElement;
    for (const opt of options) {
      const optEl = el('option', { text: opt.label, attrs: { value: opt.value } }) as HTMLOptionElement;
      if (opt.value === value) optEl.selected = true;
      select.appendChild(optEl);
    }
    select.addEventListener('change', () => onChange(select.value));
    group.appendChild(select);
    return { group, select };
  }

  private makeMetric(label: string, value: string): HTMLElement {
    const box = el('div', { className: 'metric-box' });
    box.appendChild(el('span', { className: 'metric-label', text: label }));
    box.appendChild(el('span', { className: 'metric-val', text: value }));
    return box;
  }

  private makeLiveVisualDock(
    lang: LangMode,
    titleText: string,
    compact: boolean,
    extraRight?: HTMLElement
  ): { dock: HTMLElement; kpiStrip: HTMLElement; chartSlot: HTMLElement } {
    const dock = el('div', {
      className: `sandbox-live-visual${compact ? ' is-compact' : ' is-pinned'}`,
      attrs: { 'data-live-visual': 'true' },
    });
    const bar = el('div', { className: 'live-dock-bar' });
    bar.appendChild(el('span', { className: 'live-dock-badge mono', text: titleText }));

    const rightControls = el('div', { className: 'live-dock-actions' });
    if (extraRight) rightControls.appendChild(extraRight);

    if (!compact) {
      const pinBtn = el('button', {
        className: 'live-pin-btn is-active',
        text: pickUiText(lang, '已固定随数动', 'Pinned'),
        attrs: {
          type: 'button',
          'data-action': 'toggle-pin-chart',
          'aria-pressed': 'true',
        },
      });
      pinBtn.addEventListener('click', () => {
        const pinned = dock.classList.toggle('is-pinned');
        pinBtn.classList.toggle('is-active', pinned);
        pinBtn.setAttribute('aria-pressed', String(pinned));
        pinBtn.textContent = pinned
          ? pickUiText(lang, '已固定随数动', 'Pinned')
          : pickUiText(lang, '固定图随数动', 'Pin Chart');
      });
      rightControls.appendChild(pinBtn);
    }

    bar.appendChild(rightControls);
    const kpiStrip = el('div', { className: 'live-kpi-strip' });
    const chartSlot = el('div', { className: 'sandbox-chart-slot' });
    dock.appendChild(bar);
    dock.appendChild(kpiStrip);
    dock.appendChild(chartSlot);
    return { dock, kpiStrip, chartSlot };
  }

  /* ========================================================================
     FRM Sandboxes (F1 – F5)
     ======================================================================== */

  private renderBetaSandbox(lang: LangMode, compact: boolean): HTMLElement {
    const card = el('section', {
      className: `card tool-card-wide${compact ? ' sandbox-compact-card' : ''}`,
      attrs: { 'data-sandbox': 'beta' },
    });
    card.appendChild(
      el('h3', {
        className: 'kp-title',
        text: `F1 · ${pickLangText(lang, '股指期货 Beta 调整与交叉对冲', 'Index Futures Beta & Cross-Hedge')}`,
      })
    );

    const outputSlot = el('div');
    outputSlot.style.marginTop = '12px';

    const updateOutput = () => {
      clearEl(outputSlot);
      const hasAnyCross =
        this.betaState.rho.trim() !== '' ||
        this.betaState.sigmaSpot.trim() !== '' ||
        this.betaState.sigmaFutures.trim() !== '';

      const res = calcBetaHedge({
        portfolioValueWan: this.numOrErr(this.betaState.portfolioValueWan),
        currentBeta: this.numOrErr(this.betaState.currentBeta),
        targetBeta: this.numOrErr(this.betaState.targetBeta),
        futuresPrice: this.numOrErr(this.betaState.futuresPrice),
        multiplier: this.numOrErr(this.betaState.multiplier),
        rho: hasAnyCross ? this.numOrErr(this.betaState.rho) : undefined,
        sigmaSpot: hasAnyCross ? this.numOrErr(this.betaState.sigmaSpot) : undefined,
        sigmaFutures: hasAnyCross ? this.numOrErr(this.betaState.sigmaFutures) : undefined,
      });

      if (!res.ok) {
        outputSlot.appendChild(el('div', { className: 'error-banner', text: res.error }));
        return;
      }

      const d = res.data;
      const dirLabel =
        d.direction === 'short'
          ? pickLangText(lang, '做空 Short', 'Short')
          : d.direction === 'long'
            ? pickLangText(lang, '做多 Long', 'Long')
            : pickLangText(lang, '无需交易 Flat', 'Flat');

      const metrics = el('div', { className: `metrics-grid${compact ? ' is-compact' : ''}` });
      metrics.appendChild(
        this.makeMetric(
          pickLangText(lang, '单张合约价值(万)', 'Contract Val (10k)'),
          d.contractValueWan.toFixed(2)
        )
      );
      metrics.appendChild(
        this.makeMetric(
          pickLangText(lang, '精确合约手数 N*', 'Exact Contracts N*'),
          d.contractsExact.toFixed(2)
        )
      );
      metrics.appendChild(
        this.makeMetric(
          pickLangText(lang, '建议操作与手数', 'Action & Rounded'),
          `${dirLabel} ${d.contractsRounded}`
        )
      );
      metrics.appendChild(
        this.makeMetric(
          pickLangText(lang, '最小方差套保率 h*', 'Min-Var Hedge h*'),
          d.minVarianceRatio !== null ? d.minVarianceRatio.toFixed(4) : '—'
        )
      );
      outputSlot.appendChild(metrics);
    };

    const form = el('div', { className: 'form-grid' });
    form.style.marginTop = '12px';
    form.appendChild(
      this.makeField(pickLangText(lang, '组合市值 V_A (万元)', 'Portfolio Value (10k)'), this.betaState.portfolioValueWan, (v) => {
        this.betaState.portfolioValueWan = v;
        updateOutput();
      }).group
    );
    form.appendChild(
      this.makeField(pickLangText(lang, '当前 Beta (β)', 'Current Beta (β)'), this.betaState.currentBeta, (v) => {
        this.betaState.currentBeta = v;
        updateOutput();
      }).group
    );
    form.appendChild(
      this.makeField(pickLangText(lang, '目标 Beta (β*)', 'Target Beta (β*)'), this.betaState.targetBeta, (v) => {
        this.betaState.targetBeta = v;
        updateOutput();
      }).group
    );
    form.appendChild(
      this.makeField(pickLangText(lang, '期货点位 F', 'Futures Price F'), this.betaState.futuresPrice, (v) => {
        this.betaState.futuresPrice = v;
        updateOutput();
      }).group
    );
    form.appendChild(
      this.makeField(pickLangText(lang, '合约乘数 M', 'Multiplier M'), this.betaState.multiplier, (v) => {
        this.betaState.multiplier = v;
        updateOutput();
      }).group
    );
    form.appendChild(
      this.makeField(pickLangText(lang, '相关系数 ρ (可选)', 'Correlation ρ (opt)'), this.betaState.rho, (v) => {
        this.betaState.rho = v;
        updateOutput();
      }).group
    );
    form.appendChild(
      this.makeField(pickLangText(lang, '现货波动率 σ_S % (可选)', 'Spot Vol σ_S % (opt)'), this.betaState.sigmaSpot, (v) => {
        this.betaState.sigmaSpot = v;
        updateOutput();
      }).group
    );
    form.appendChild(
      this.makeField(pickLangText(lang, '期货波动率 σ_F % (可选)', 'Futures Vol σ_F % (opt)'), this.betaState.sigmaFutures, (v) => {
        this.betaState.sigmaFutures = v;
        updateOutput();
      }).group
    );

    updateOutput();
    card.appendChild(outputSlot);
    card.appendChild(form);
    return card;
  }

  private renderIrpSandbox(lang: LangMode, compact: boolean): HTMLElement {
    const card = el('section', {
      className: `card tool-card-wide${compact ? ' sandbox-compact-card' : ''}`,
      attrs: { 'data-sandbox': 'irp' },
    });
    card.appendChild(
      el('h3', {
        className: 'kp-title',
        text: `F2 · ${pickLangText(lang, '外汇利率平价 IRP 与抛补套利检测', 'FX IRP & Covered Interest Arbitrage')}`,
      })
    );

    const outputSlot = el('div');
    outputSlot.style.marginTop = '12px';

    const updateOutput = () => {
      clearEl(outputSlot);
      const res = calcIrp({
        spot: this.numOrErr(this.irpState.spot),
        tenorYears: this.numOrErr(this.irpState.tenorYears),
        baseRatePct: this.numOrErr(this.irpState.baseRatePct),
        quoteRatePct: this.numOrErr(this.irpState.quoteRatePct),
        compounding: this.irpState.compounding,
        marketForward: this.optionalNum(this.irpState.marketForward),
      });

      if (!res.ok) {
        outputSlot.appendChild(el('div', { className: 'error-banner', text: res.error }));
        return;
      }

      const d = res.data;
      const metrics = el('div', { className: `metrics-grid${compact ? ' is-compact' : ''}` });
      metrics.appendChild(
        this.makeMetric(
          pickLangText(lang, '理论远期汇率 F*', 'Theoretical Forward'),
          d.theoreticalForward.toFixed(4)
        )
      );
      metrics.appendChild(
        this.makeMetric(
          pickLangText(lang, '远期点数 (pips)', 'Forward Points (pips)'),
          d.forwardPoints.toFixed(1)
        )
      );
      const premiumLabel =
        d.premiumStatus === 'parity'
          ? pickLangText(lang, '平价', 'Parity')
          : d.premiumStatus === 'quote-discount'
            ? pickLangText(lang, '报价币远期贴水', 'Quote Discount')
            : pickLangText(lang, '基准币远期贴水', 'Base Discount');
      metrics.appendChild(
        this.makeMetric(pickLangText(lang, '升贴水状态', 'Premium Status'), premiumLabel)
      );
      metrics.appendChild(
        this.makeMetric(
          pickLangText(lang, 'CIA 套利空间 (bps)', 'CIA Profit (bps)'),
          d.arbitrage ? d.arbitrage.profitBps.toFixed(2) : '—'
        )
      );
      outputSlot.appendChild(metrics);

      if (d.arbitrage) {
        const arbText =
          d.arbitrage.direction === 'parity'
            ? pickLangText(lang, '无套利空间 (Market ≈ IRP Parity)', 'No Arbitrage (At Parity)')
            : d.arbitrage.direction === 'short-forward-long-synthetic'
              ? pickLangText(
                  lang,
                  `套利方向：市场远期高估 → 卖出现汇远期 + 借入报价币/买入基准币合成多头 (${d.arbitrage.profitBps.toFixed(2)} bps)`,
                  `Arbitrage: Short overpriced forward + Long synthetic forward (${d.arbitrage.profitBps.toFixed(2)} bps)`
                )
              : pickLangText(
                  lang,
                  `套利方向：市场远期低估 → 买入远期 + 借入基准币/买入报价币合成空头 (${d.arbitrage.profitBps.toFixed(2)} bps)`,
                  `Arbitrage: Long underpriced forward + Short synthetic forward (${d.arbitrage.profitBps.toFixed(2)} bps)`
                );
        const banner = el('div', { className: 'info-banner', text: arbText });
        banner.style.marginTop = '8px';
        outputSlot.appendChild(banner);
      }
    };

    const form = el('div', { className: 'form-grid' });
    form.style.marginTop = '12px';
    form.appendChild(
      this.makeField(pickLangText(lang, '即期汇率 S (Quote/Base)', 'Spot Rate S (Quote/Base)'), this.irpState.spot, (v) => {
        this.irpState.spot = v;
        updateOutput();
      }).group
    );
    form.appendChild(
      this.makeField(pickLangText(lang, '期限 T (年)', 'Tenor T (Years)'), this.irpState.tenorYears, (v) => {
        this.irpState.tenorYears = v;
        updateOutput();
      }).group
    );
    form.appendChild(
      this.makeField(pickLangText(lang, '基准货币利率 r_b (%)', 'Base Rate r_b (%)'), this.irpState.baseRatePct, (v) => {
        this.irpState.baseRatePct = v;
        updateOutput();
      }).group
    );
    form.appendChild(
      this.makeField(pickLangText(lang, '报价货币利率 r_q (%)', 'Quote Rate r_q (%)'), this.irpState.quoteRatePct, (v) => {
        this.irpState.quoteRatePct = v;
        updateOutput();
      }).group
    );
    form.appendChild(
      this.makeSelect(
        pickLangText(lang, '复利方式', 'Compounding'),
        this.irpState.compounding,
        [
          { value: 'annual', label: pickLangText(lang, '离散复利', 'Annual') },
          { value: 'continuous', label: pickLangText(lang, '连续复利', 'Continuous') },
        ],
        (v) => {
          this.irpState.compounding = v as 'annual' | 'continuous';
          updateOutput();
        }
      ).group
    );
    form.appendChild(
      this.makeField(pickLangText(lang, '市场远期报价 F_mkt (可选)', 'Market Forward F_mkt (opt)'), this.irpState.marketForward, (v) => {
        this.irpState.marketForward = v;
        updateOutput();
      }).group
    );

    updateOutput();
    card.appendChild(outputSlot);
    card.appendChild(form);
    return card;
  }

  private renderHwmSandbox(lang: LangMode, compact: boolean): HTMLElement {
    const card = el('section', {
      className: `card tool-card-wide${compact ? ' sandbox-compact-card' : ''}`,
      attrs: { 'data-sandbox': 'hwm' },
    });
    card.appendChild(
      el('h3', {
        className: 'kp-title',
        text: `F3 · ${pickLangText(lang, '对冲基金 2-and-20 与高水位线 HWM 模拟器', 'Hedge Fund 2-and-20 & HWM Simulator')}`,
      })
    );

    const outputSlot = el('div');
    outputSlot.style.marginTop = '12px';

    const updateOutput = () => {
      clearEl(outputSlot);
      const res = calcHedgeFundFee({
        grossReturnPct: this.numOrErr(this.hwmState.grossReturnPct),
        mgmtFeePct: this.numOrErr(this.hwmState.mgmtFeePct),
        incentiveFeePct: this.numOrErr(this.hwmState.incentiveFeePct),
        hurdlePct: this.numOrErr(this.hwmState.hurdlePct),
        hurdleType: this.hwmState.hurdleType,
        priorLossCarryPct: this.numOrErr(this.hwmState.priorLossCarryPct),
      });

      if (!res.ok) {
        outputSlot.appendChild(el('div', { className: 'error-banner', text: res.error }));
        return;
      }

      const d = res.data;
      const metrics = el('div', { className: `metrics-grid${compact ? ' is-compact' : ''}` });
      metrics.appendChild(
        this.makeMetric(pickLangText(lang, '管理费 (%)', 'Mgmt Fee (%)'), d.mgmtFee.toFixed(2))
      );
      metrics.appendChild(
        this.makeMetric(
          pickLangText(lang, '填平HWM所需净涨幅 (%)', 'HWM Recovery Needed (%)'),
          d.hwmRecoveryNeededPct.toFixed(2)
        )
      );
      metrics.appendChild(
        this.makeMetric(pickLangText(lang, '业绩提成 (%)', 'Incentive Fee (%)'), d.incentiveFee.toFixed(2))
      );
      metrics.appendChild(
        this.makeMetric(pickLangText(lang, '投资者净回报 (%)', 'Investor Net Return (%)'), d.netReturnPct.toFixed(2))
      );
      outputSlot.appendChild(metrics);
    };

    const form = el('div', { className: 'form-grid' });
    form.style.marginTop = '12px';
    form.appendChild(
      this.makeField(pickLangText(lang, '毛收益率 (%)', 'Gross Return (%)'), this.hwmState.grossReturnPct, (v) => {
        this.hwmState.grossReturnPct = v;
        updateOutput();
      }).group
    );
    form.appendChild(
      this.makeField(pickLangText(lang, '前期亏损结转 (%)', 'Prior Loss Carry (%)'), this.hwmState.priorLossCarryPct, (v) => {
        this.hwmState.priorLossCarryPct = v;
        updateOutput();
      }).group
    );
    form.appendChild(
      this.makeField(pickLangText(lang, '门槛收益率 Hurdle (%)', 'Hurdle Rate (%)'), this.hwmState.hurdlePct, (v) => {
        this.hwmState.hurdlePct = v;
        updateOutput();
      }).group
    );
    form.appendChild(
      this.makeSelect(
        pickLangText(lang, '门槛类型', 'Hurdle Type'),
        this.hwmState.hurdleType,
        [
          { value: 'hard', label: pickLangText(lang, '硬门槛 (超额部分计提)', 'Hard Hurdle') },
          { value: 'soft', label: pickLangText(lang, '软门槛 (达标全额计提)', 'Soft Hurdle') },
        ],
        (v) => {
          this.hwmState.hurdleType = v as 'hard' | 'soft';
          updateOutput();
        }
      ).group
    );
    form.appendChild(
      this.makeField(pickLangText(lang, '管理费率 (%)', 'Mgmt Fee (%)'), this.hwmState.mgmtFeePct, (v) => {
        this.hwmState.mgmtFeePct = v;
        updateOutput();
      }).group
    );
    form.appendChild(
      this.makeField(pickLangText(lang, '业绩报酬率 (%)', 'Incentive Fee (%)'), this.hwmState.incentiveFeePct, (v) => {
        this.hwmState.incentiveFeePct = v;
        updateOutput();
      }).group
    );

    updateOutput();
    card.appendChild(outputSlot);
    card.appendChild(form);
    return card;
  }

  private renderBsmSandbox(lang: LangMode, compact: boolean): HTMLElement {
    const card = el('section', {
      className: `card tool-card-wide has-live-visual${compact ? ' sandbox-compact-card' : ''}`,
      attrs: { 'data-sandbox': 'bsm' },
    });
    card.appendChild(
      el('h3', {
        className: 'kp-title',
        text: `F4 · ${pickLangText(
          lang,
          'Black-Scholes-Merton 欧式期权定价、Greeks 与平价套利',
          'BSM Option Pricer, Greeks & Put-Call Parity'
        )}`,
      })
    );

    const chartSeg = el('div', { className: 'segmented segmented-compact' });
    const callBtn = el('button', {
      className: `seg-btn${this.bsmState.chartType === 'call' ? ' active' : ''}`,
      text: 'Call',
      attrs: { type: 'button' },
    });
    const putBtn = el('button', {
      className: `seg-btn${this.bsmState.chartType === 'put' ? ' active' : ''}`,
      text: 'Put',
      attrs: { type: 'button' },
    });
    chartSeg.appendChild(callBtn);
    chartSeg.appendChild(putBtn);

    const { dock, kpiStrip, chartSlot } = this.makeLiveVisualDock(
      lang,
      pickUiText(lang, '实时曲线 · 改数即动', 'LIVE BSM CURVE'),
      compact,
      chartSeg
    );

    const detailsSlot = el('div', { className: 'sandbox-details-slot' });

    const updateOutput = () => {
      clearEl(detailsSlot);
      clearEl(kpiStrip);
      clearEl(chartSlot);
      const S = this.numOrErr(this.bsmState.S);
      const K = this.numOrErr(this.bsmState.K);
      const mCall = this.optionalNum(this.bsmState.marketCall);
      const mPut = this.optionalNum(this.bsmState.marketPut);

      const res = calcBsmOption({
        S,
        K,
        rPct: this.numOrErr(this.bsmState.rPct),
        qPct: this.numOrErr(this.bsmState.qPct),
        sigmaPct: this.numOrErr(this.bsmState.sigmaPct),
        T: this.numOrErr(this.bsmState.T),
        marketCall: mCall !== undefined && mPut !== undefined ? mCall : undefined,
        marketPut: mCall !== undefined && mPut !== undefined ? mPut : undefined,
      });

      if (!res.ok) {
        kpiStrip.appendChild(
          el('span', {
            className: 'live-kpi-chip mono is-warn',
            text: pickUiText(lang, '参数待修正', 'Invalid input'),
          })
        );
        chartSlot.appendChild(
          el('div', { className: 'error-banner', text: res.error, attrs: { role: 'alert' } })
        );
        return;
      }

      const d = res.data;
      kpiStrip.appendChild(el('span', { className: 'live-kpi-chip mono', text: `Call ${d.callPrice.toFixed(3)}` }));
      kpiStrip.appendChild(el('span', { className: 'live-kpi-chip mono', text: `Put ${d.putPrice.toFixed(3)}` }));
      kpiStrip.appendChild(
        el('span', {
          className: 'live-kpi-chip mono',
          text: `Δ ${this.bsmState.chartType === 'call' ? d.callDelta.toFixed(3) : d.putDelta.toFixed(3)}`,
        })
      );
      kpiStrip.appendChild(el('span', { className: 'live-kpi-chip mono', text: `Γ ${d.gamma.toFixed(4)}` }));
      kpiStrip.appendChild(el('span', { className: 'live-kpi-chip mono', text: `Vega ${d.vega.toFixed(3)}` }));

      chartSlot.appendChild(
        renderBsmPayoffSvg({
          curve: d.curve,
          spot: S,
          strike: K,
          optionType: this.bsmState.chartType,
          lang,
          currentValue: this.bsmState.chartType === 'call' ? d.callPrice : d.putPrice,
        })
      );

      const metrics = el('div', { className: `metrics-grid${compact ? ' is-compact' : ''}` });
      metrics.appendChild(this.makeMetric('Call (c)', d.callPrice.toFixed(4)));
      metrics.appendChild(this.makeMetric('Put (p)', d.putPrice.toFixed(4)));
      metrics.appendChild(this.makeMetric('Call Delta (Δ_c)', d.callDelta.toFixed(4)));
      metrics.appendChild(this.makeMetric('Put Delta (Δ_p)', d.putDelta.toFixed(4)));
      metrics.appendChild(this.makeMetric('Gamma (Γ)', d.gamma.toFixed(5)));
      metrics.appendChild(this.makeMetric('Vega (per 1% σ)', d.vega.toFixed(4)));
      metrics.appendChild(this.makeMetric('Call Theta / day', d.callThetaDaily.toFixed(4)));
      metrics.appendChild(this.makeMetric('Call Rho (per 1% r)', d.callRho.toFixed(4)));
      detailsSlot.appendChild(metrics);

      if (d.parityCheck) {
        const pc = d.parityCheck;
        const parityMsg =
          pc.action === 'no-arbitrage'
            ? pickLangText(
                lang,
                `Put-Call Parity 成立：LHS=${pc.lhs.toFixed(3)} ≈ RHS=${pc.rhs.toFixed(3)}`,
                `Put-Call Parity holds: LHS=${pc.lhs.toFixed(3)} ≈ RHS=${pc.rhs.toFixed(3)}`
              )
            : pc.action === 'sell-call-borrow-buy-put-buy-spot'
              ? pickLangText(
                  lang,
                  `平价偏离 (LHS > RHS)：卖 Call + 借钱买 Put + 买现货，锁定无风险利润 ${pc.lockedProfit.toFixed(4)}`,
                  `Parity Mispricing (LHS > RHS): Short Call + Borrow + Long Put + Long Spot, locked profit ${pc.lockedProfit.toFixed(4)}`
                )
              : pickLangText(
                  lang,
                  `平价偏离 (LHS < RHS)：买 Call + 存钱卖 Put + 融券做空现货，锁定无风险利润 ${pc.lockedProfit.toFixed(4)}`,
                  `Parity Mispricing (LHS < RHS): Long Call + Lend + Short Put + Short Spot, locked profit ${pc.lockedProfit.toFixed(4)}`
                );
        const banner = el('div', { className: 'info-banner', text: parityMsg });
        banner.style.marginTop = '10px';
        detailsSlot.appendChild(banner);
      }
    };

    callBtn.addEventListener('click', () => {
      this.bsmState.chartType = 'call';
      callBtn.classList.add('active');
      putBtn.classList.remove('active');
      updateOutput();
    });
    putBtn.addEventListener('click', () => {
      this.bsmState.chartType = 'put';
      putBtn.classList.add('active');
      callBtn.classList.remove('active');
      updateOutput();
    });

    const form = el('div', { className: 'form-grid' });
    form.appendChild(
      this.makeNumericField(
        pickLangText(lang, '标的价格 S', 'Spot Price S'),
        this.bsmState.S,
        (v) => {
          this.bsmState.S = v;
          updateOutput();
        },
        '1',
        { min: 50, max: 160, step: 1 }
      ).group
    );
    form.appendChild(
      this.makeNumericField(
        pickLangText(lang, '行权价 K', 'Strike K'),
        this.bsmState.K,
        (v) => {
          this.bsmState.K = v;
          updateOutput();
        },
        '1',
        { min: 50, max: 160, step: 1 }
      ).group
    );
    form.appendChild(
      this.makeNumericField(
        pickLangText(lang, '波动率 σ (%)', 'Volatility σ (%)'),
        this.bsmState.sigmaPct,
        (v) => {
          this.bsmState.sigmaPct = v;
          updateOutput();
        },
        '1',
        { min: 5, max: 80, step: 1 }
      ).group
    );
    form.appendChild(
      this.makeNumericField(
        pickLangText(lang, '到期时间 T (年, 0=到期)', 'Time to Maturity T (Y)'),
        this.bsmState.T,
        (v) => {
          this.bsmState.T = v;
          updateOutput();
        },
        '0.05',
        { min: 0, max: 3, step: 0.05 }
      ).group
    );
    form.appendChild(
      this.makeField(pickLangText(lang, '无风险利率 r (%)', 'Risk-free Rate r (%)'), this.bsmState.rPct, (v) => {
        this.bsmState.rPct = v;
        updateOutput();
      }).group
    );
    form.appendChild(
      this.makeField(pickLangText(lang, '股息率 q (%)', 'Dividend Yield q (%)'), this.bsmState.qPct, (v) => {
        this.bsmState.qPct = v;
        updateOutput();
      }).group
    );
    form.appendChild(
      this.makeField(pickLangText(lang, '市场 Call 报价 (平价检测)', 'Market Call Quote (opt)'), this.bsmState.marketCall, (v) => {
        this.bsmState.marketCall = v;
        updateOutput();
      }).group
    );
    form.appendChild(
      this.makeField(pickLangText(lang, '市场 Put 报价 (平价检测)', 'Market Put Quote (opt)'), this.bsmState.marketPut, (v) => {
        this.bsmState.marketPut = v;
        updateOutput();
      }).group
    );

    const controlsCol = el('div', { className: 'sandbox-live-controls' });
    controlsCol.appendChild(form);
    controlsCol.appendChild(detailsSlot);

    const split = el('div', { className: `sandbox-live-split${compact ? ' is-compact' : ''}` });
    split.appendChild(dock);
    split.appendChild(controlsCol);
    card.appendChild(split);

    updateOutput();
    return card;
  }

  private renderMarginSandbox(lang: LangMode, compact: boolean): HTMLElement {
    const card = el('section', {
      className: `card tool-card-wide has-live-visual${compact ? ' sandbox-compact-card' : ''}`,
      attrs: { 'data-sandbox': 'margin' },
    });
    card.appendChild(
      el('h3', {
        className: 'kp-title',
        text: `F5 · ${pickLangText(
          lang,
          '期货保证金逐日盯市与追保路径模拟器 (IM / MM / VM)',
          'Futures Margin Call Path Simulator (IM / MM / VM)'
        )}`,
      })
    );

    const { dock, kpiStrip, chartSlot } = this.makeLiveVisualDock(
      lang,
      pickUiText(lang, '实时保证金路径 · 改数即动', 'LIVE MARGIN PATH'),
      compact
    );

    const detailsSlot = el('div', { className: 'sandbox-details-slot' });

    const parsePrices = (text: string): number[] =>
      text
        .split(/[\s,，]+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .map((p) => Number(p));

    const updateOutput = () => {
      clearEl(detailsSlot);
      clearEl(kpiStrip);
      clearEl(chartSlot);
      const res = calcMarginPath({
        contractCount: this.numOrErr(this.marginState.contractCount),
        multiplier: this.numOrErr(this.marginState.multiplier),
        imPerContract: this.numOrErr(this.marginState.imPerContract),
        mmPerContract: this.numOrErr(this.marginState.mmPerContract),
        entryPrice: this.numOrErr(this.marginState.entryPrice),
        direction: this.marginState.direction,
        prices: parsePrices(this.marginState.pricesText),
      });

      if (!res.ok) {
        kpiStrip.appendChild(
          el('span', {
            className: 'live-kpi-chip mono is-warn',
            text: pickUiText(lang, '参数待修正', 'Invalid input'),
          })
        );
        chartSlot.appendChild(
          el('div', { className: 'error-banner', text: res.error, attrs: { role: 'alert' } })
        );
        return;
      }

      const d = res.data;
      kpiStrip.appendChild(
        el('span', {
          className: `live-kpi-chip mono${d.callCount > 0 ? ' is-warn' : ''}`,
          text: pickUiText(lang, `追保 ${d.callCount}次`, `Calls ${d.callCount}`),
        })
      );
      kpiStrip.appendChild(
        el('span', {
          className: 'live-kpi-chip mono',
          text: `${pickUiText(lang, '补缴', 'Top-Up')} ${Math.round(d.totalTopUp).toLocaleString('en-US')}`,
        })
      );
      kpiStrip.appendChild(
        el('span', {
          className: 'live-kpi-chip mono',
          text: `${pickUiText(lang, '期末权益', 'Equity')} ${Math.round(d.finalEquity).toLocaleString('en-US')}`,
        })
      );

      chartSlot.appendChild(
        renderMarginPathSvg({
          initialMarginTotal: d.initialMarginTotal,
          maintenanceMarginTotal: d.maintenanceMarginTotal,
          rows: d.rows,
          lang,
        })
      );

      const metrics = el('div', { className: `metrics-grid${compact ? ' is-compact' : ''}` });
      metrics.appendChild(
        this.makeMetric(
          pickLangText(lang, '初始保证金 IM', 'Initial Margin IM'),
          d.initialMarginTotal.toLocaleString('en-US')
        )
      );
      metrics.appendChild(
        this.makeMetric(
          pickLangText(lang, '维持保证金 MM', 'Maint. Margin MM'),
          d.maintenanceMarginTotal.toLocaleString('en-US')
        )
      );
      metrics.appendChild(
        this.makeMetric(
          pickLangText(lang, '追保次数 / 累计补缴', 'Calls / Total Top-Up'),
          `${d.callCount} / ${Math.round(d.totalTopUp).toLocaleString('en-US')}`
        )
      );
      metrics.appendChild(
        this.makeMetric(
          pickLangText(lang, '期末账户权益', 'Final Equity'),
          Math.round(d.finalEquity).toLocaleString('en-US')
        )
      );
      detailsSlot.appendChild(metrics);

      const tableWrap = el('div', { className: 'table-scroll' });
      tableWrap.style.marginTop = '10px';
      const table = el('table', { className: 'broadsheet-table' });
      const thead = el('thead');
      const hRow = el('tr');
      const cols = [
        pickLangText(lang, '交易日', 'Day'),
        pickLangText(lang, '结算价', 'Settle'),
        pickLangText(lang, '当日盈亏 VM', 'Daily PnL'),
        pickLangText(lang, '追保前权益', 'Pre-Call Eq'),
        pickLangText(lang, '追保补缴 (至IM)', 'Margin Call'),
        pickLangText(lang, '日终权益', 'End Equity'),
      ];
      for (const c of cols) hRow.appendChild(el('th', { text: c }));
      thead.appendChild(hRow);
      table.appendChild(thead);

      const tbody = el('tbody');
      for (const row of d.rows) {
        const tr = el('tr', { className: row.marginCallTriggered ? 'is-call-row' : '' });
        tr.appendChild(el('td', { className: 'mono', text: `D${row.day}` }));
        tr.appendChild(el('td', { className: 'mono', text: row.price.toFixed(1) }));
        tr.appendChild(el('td', { className: 'mono', text: Math.round(row.dailyPnl).toLocaleString('en-US') }));
        tr.appendChild(
          el('td', { className: 'mono', text: Math.round(row.equityBeforeCall).toLocaleString('en-US') })
        );
        tr.appendChild(
          el('td', {
            className: 'mono',
            text: row.marginCallTriggered
              ? `CALL +${Math.round(row.topUpRequired).toLocaleString('en-US')}`
              : '—',
          })
        );
        tr.appendChild(
          el('td', { className: 'mono', text: Math.round(row.equityAfterCall).toLocaleString('en-US') })
        );
        tbody.appendChild(tr);
      }
      table.appendChild(tbody);
      tableWrap.appendChild(table);
      detailsSlot.appendChild(tableWrap);
    };

    const form = el('div', { className: 'form-grid' });
    const entryCtrl = this.makeNumericField(
      pickLangText(lang, '开仓价格', 'Entry Price'),
      this.marginState.entryPrice,
      (v) => {
        this.marginState.entryPrice = v;
        updateOutput();
      },
      '10',
      { min: 3500, max: 4500, step: 10 }
    );
    const imCtrl = this.makeNumericField(
      pickLangText(lang, '单手初始保证金 IM', 'IM / Contract'),
      this.marginState.imPerContract,
      (v) => {
        this.marginState.imPerContract = v;
        updateOutput();
      },
      '5000',
      { min: 40000, max: 240000, step: 5000 }
    );
    const mmCtrl = this.makeNumericField(
      pickLangText(lang, '单手维持保证金 MM', 'MM / Contract'),
      this.marginState.mmPerContract,
      (v) => {
        this.marginState.mmPerContract = v;
        updateOutput();
      },
      '5000',
      { min: 20000, max: 200000, step: 5000 }
    );
    const posCtrl = this.makeSelect(
      pickLangText(lang, '持仓方向', 'Position'),
      this.marginState.direction,
      [
        { value: 'long', label: pickLangText(lang, '多头 Long', 'Long') },
        { value: 'short', label: pickLangText(lang, '空头 Short', 'Short') },
      ],
      (v) => {
        this.marginState.direction = v as 'long' | 'short';
        updateOutput();
      }
    );
    const pricesCtrl = this.makeField(
      pickLangText(lang, '逐日结算价序列 (逗号分隔)', 'Daily Settlement Prices (comma-separated)'),
      this.marginState.pricesText,
      (v) => {
        this.marginState.pricesText = v;
        updateOutput();
      },
      'text'
    );
    pricesCtrl.group.style.gridColumn = '1 / -1';

    form.appendChild(entryCtrl.group);
    form.appendChild(posCtrl.group);
    form.appendChild(imCtrl.group);
    form.appendChild(mmCtrl.group);
    form.appendChild(
      this.makeField(pickLangText(lang, '合约手数', 'Contracts'), this.marginState.contractCount, (v) => {
        this.marginState.contractCount = v;
        updateOutput();
      }).group
    );
    form.appendChild(
      this.makeField(pickLangText(lang, '合约乘数', 'Multiplier'), this.marginState.multiplier, (v) => {
        this.marginState.multiplier = v;
        updateOutput();
      }).group
    );
    form.appendChild(pricesCtrl.group);

    const presetRow = el('div', { className: 'filter-strip sandbox-presets' });
    for (const preset of MARGIN_PRESETS) {
      const btn = el('button', {
        className: 'pill-btn',
        text: pickUiText(lang, `情景: ${preset.zh}`, `Scenario: ${preset.en}`),
        attrs: { type: 'button' },
      });
      btn.addEventListener('click', () => {
        this.marginState.entryPrice = String(preset.entryPrice);
        this.marginState.direction = preset.direction;
        this.marginState.pricesText = preset.pricesText;
        entryCtrl.input.value = this.marginState.entryPrice;
        if (entryCtrl.slider) {
          const b = computeSliderBounds(this.marginState.entryPrice, {
            min: 3500,
            max: 4500,
            step: 10,
          });
          entryCtrl.slider.min = String(b.min);
          entryCtrl.slider.max = String(b.max);
          if (b.syncValue !== null) entryCtrl.slider.value = String(b.syncValue);
        }
        posCtrl.select.value = preset.direction;
        pricesCtrl.input.value = preset.pricesText;
        updateOutput();
      });
      presetRow.appendChild(btn);
    }

    const controlsCol = el('div', { className: 'sandbox-live-controls' });
    controlsCol.appendChild(presetRow);
    controlsCol.appendChild(form);
    controlsCol.appendChild(detailsSlot);

    const split = el('div', { className: `sandbox-live-split${compact ? ' is-compact' : ''}` });
    split.appendChild(dock);
    split.appendChild(controlsCol);
    card.appendChild(split);

    updateOutput();
    return card;
  }

  /* ========================================================================
     Accounting Sandboxes (A1 – A4)
     ======================================================================== */

  private renderAcctEquationSandbox(lang: LangMode, compact: boolean): HTMLElement {
    const card = el('section', {
      className: `card tool-card-wide has-live-visual${compact ? ' sandbox-compact-card' : ''}`,
      attrs: { 'data-sandbox': 'acct-equation' },
    });
    card.appendChild(
      el('h3', {
        className: 'kp-title',
        text: `A1 · ${pickLangText(
          lang,
          '会计恒等式与复式记账模拟 (资产 = 负债 + 所有者权益)',
          'Accounting Equation & Double-Entry Simulator (A = L + E)'
        )}`,
      })
    );

    const parts = renderAccountingEquationParts(lang, this.acctEquationSession);
    const split = el('div', { className: `sandbox-live-split${compact ? ' is-compact' : ''}` });
    const visualWrap = el('div', {
      className: `sandbox-live-visual${compact ? ' is-compact' : ' is-pinned'}`,
      attrs: { 'data-live-visual': 'true' },
    });
    visualWrap.appendChild(parts.visualEl);

    const controlsWrap = el('div', { className: 'sandbox-live-controls' });
    controlsWrap.appendChild(parts.controlsEl);
    controlsWrap.appendChild(
      el('div', {
        className: 'info-banner',
        text: pickUiText(
          lang,
          '复式记账铁律：资产与费用类「借增贷减」，负债、权益与收入类「贷增借减」；任意一笔经济业务都不会破坏恒等式。',
          'Double-entry rule: Assets & expenses increase on Debit; liabilities, equity & revenue increase on Credit. No valid transaction breaks A = L + E.'
        ),
      })
    );

    split.appendChild(visualWrap);
    split.appendChild(controlsWrap);
    card.appendChild(split);
    return card;
  }

  private renderBankRecSandbox(lang: LangMode, compact: boolean): HTMLElement {
    const card = el('section', {
      className: `card tool-card-wide has-live-visual${compact ? ' sandbox-compact-card' : ''}`,
      attrs: { 'data-sandbox': 'acct-bank-rec' },
    });
    card.appendChild(
      el('h3', {
        className: 'kp-title',
        text: `A2 · ${pickLangText(
          lang,
          '银行存款余额调节表与未达账项模拟器',
          'Bank Reconciliation & Outstanding Items Simulator'
        )}`,
      })
    );

    const { dock, kpiStrip, chartSlot } = this.makeLiveVisualDock(
      lang,
      pickUiText(lang, '双边调节桥 · 改数即动', 'LIVE RECONCILIATION BRIDGE'),
      compact
    );
    const detailsSlot = el('div', { className: 'sandbox-details-slot' });

    const updateOutput = () => {
      clearEl(detailsSlot);
      clearEl(kpiStrip);
      clearEl(chartSlot);

      const bankReceiptsNotBook = this.numOrErr(this.bankRecState.bankReceiptsNotBook);
      const bankPaymentsNotBook = this.numOrErr(this.bankRecState.bankPaymentsNotBook);
      const bookReceiptsNotBank = this.numOrErr(this.bankRecState.bookReceiptsNotBank);
      const bookPaymentsNotBank = this.numOrErr(this.bankRecState.bookPaymentsNotBank);

      const res = calcBankReconciliation({
        bookBalance: this.numOrErr(this.bankRecState.bookBalance),
        bankReceiptsNotBook,
        bankPaymentsNotBook,
        bankStatementBalance: this.numOrErr(this.bankRecState.bankStatementBalance),
        bookReceiptsNotBank,
        bookPaymentsNotBank,
      });

      if (!res.ok) {
        kpiStrip.appendChild(
          el('span', {
            className: 'live-kpi-chip mono is-warn',
            text: pickUiText(lang, '参数待修正', 'Invalid input'),
          })
        );
        chartSlot.appendChild(
          el('div', {
            className: 'error-banner',
            text: pickUiText(lang, res.errorZh, res.errorEn),
            attrs: { role: 'alert' },
          })
        );
        return;
      }

      const d = res.data;
      kpiStrip.appendChild(
        el('span', {
          className: 'live-kpi-chip mono',
          text: `${pickUiText(lang, '调后企账', 'Adj Book')} ${Math.round(d.adjustedBookBalance).toLocaleString('en-US')}`,
        })
      );
      kpiStrip.appendChild(
        el('span', {
          className: 'live-kpi-chip mono',
          text: `${pickUiText(lang, '调后银单', 'Adj Bank')} ${Math.round(d.adjustedBankBalance).toLocaleString('en-US')}`,
        })
      );
      kpiStrip.appendChild(
        el('span', {
          className: `live-kpi-chip mono${d.isBalanced ? '' : ' is-warn'}`,
          text: d.isBalanced
            ? pickUiText(lang, '核对平衡 ✓', 'Balanced ✓')
            : `${pickUiText(lang, '差额', 'Diff')} ${Math.round(d.difference).toLocaleString('en-US')}`,
        })
      );

      chartSlot.appendChild(
        renderBankRecBridgeSvg({
          result: d,
          bankReceiptsNotBook,
          bankPaymentsNotBook,
          bookReceiptsNotBank,
          bookPaymentsNotBank,
          lang,
        })
      );

      const metrics = el('div', { className: `metrics-grid${compact ? ' is-compact' : ''}` });
      metrics.appendChild(
        this.makeMetric(
          pickLangText(lang, '企业侧净调额', 'Book Net Adj'),
          `${d.bookNetAdj >= 0 ? '+' : ''}${Math.round(d.bookNetAdj).toLocaleString('en-US')}`
        )
      );
      metrics.appendChild(
        this.makeMetric(
          pickLangText(lang, '银行侧净调额', 'Bank Net Adj'),
          `${d.bankNetAdj >= 0 ? '+' : ''}${Math.round(d.bankNetAdj).toLocaleString('en-US')}`
        )
      );
      metrics.appendChild(
        this.makeMetric(
          pickLangText(lang, '可动用实有数', 'Actual Available'),
          d.actualAvailableBalance !== null
            ? Math.round(d.actualAvailableBalance).toLocaleString('en-US')
            : pickUiText(lang, '未调平', 'Unbalanced')
        )
      );
      metrics.appendChild(
        this.makeMetric(
          pickLangText(lang, '双方差额 Δ', 'Difference Δ'),
          Math.round(d.difference).toLocaleString('en-US')
        )
      );
      detailsSlot.appendChild(metrics);

      detailsSlot.appendChild(
        el('div', {
          className: d.isBalanced ? 'info-banner' : 'error-banner',
          text: d.isBalanced
            ? pickUiText(
                lang,
                '考场铁律：调节后余额即为企业当前可动用的银行存款实有数，但余额调节表不能作为调账依据，须等结算凭证到达后再入账。',
                'Exam rule: The reconciled balance shows actual available cash, but the reconciliation statement itself cannot be used for journal postings until settlement vouchers arrive.'
              )
            : pickUiText(
                lang,
                '调节后仍不相等，说明存在未查明的记账差错（如串户、漏记、数字倒置）或未达账项归类方向错误。',
                'Adjusted balances still disagree — check for posting errors (transposition, omission) or misclassified outstanding items.'
              ),
        })
      );
    };

    const form = el('div', { className: 'form-grid' });
    const fBook = this.makeField(
      pickLangText(lang, '企业日记账余额', 'Company Book Balance'),
      this.bankRecState.bookBalance,
      (v) => {
        this.bankRecState.bookBalance = v;
        updateOutput();
      }
    );
    const fBank = this.makeField(
      pickLangText(lang, '银行对账单余额', 'Bank Statement Balance'),
      this.bankRecState.bankStatementBalance,
      (v) => {
        this.bankRecState.bankStatementBalance = v;
        updateOutput();
      }
    );
    const fBr = this.makeField(
      pickLangText(lang, '加：银收企未收', 'Add: Bank Receipts Not Booked'),
      this.bankRecState.bankReceiptsNotBook,
      (v) => {
        this.bankRecState.bankReceiptsNotBook = v;
        updateOutput();
      }
    );
    const fCr = this.makeField(
      pickLangText(lang, '加：企收银未收', 'Add: Deposits in Transit'),
      this.bankRecState.bookReceiptsNotBank,
      (v) => {
        this.bankRecState.bookReceiptsNotBank = v;
        updateOutput();
      }
    );
    const fBp = this.makeField(
      pickLangText(lang, '减：银付企未付', 'Less: Bank Payments Not Booked'),
      this.bankRecState.bankPaymentsNotBook,
      (v) => {
        this.bankRecState.bankPaymentsNotBook = v;
        updateOutput();
      }
    );
    const fCp = this.makeField(
      pickLangText(lang, '减：企付银未付', 'Less: Outstanding Checks'),
      this.bankRecState.bookPaymentsNotBank,
      (v) => {
        this.bankRecState.bookPaymentsNotBank = v;
        updateOutput();
      }
    );

    form.appendChild(fBook.group);
    form.appendChild(fBank.group);
    form.appendChild(fBr.group);
    form.appendChild(fCr.group);
    form.appendChild(fBp.group);
    form.appendChild(fCp.group);

    const presetRow = el('div', { className: 'filter-strip sandbox-presets' });
    for (const p of BANK_REC_PRESETS) {
      const btn = el('button', {
        className: 'pill-btn',
        text: pickUiText(lang, p.zh, p.en),
        attrs: { type: 'button', 'data-preset': p.id },
      });
      btn.addEventListener('click', () => {
        this.bankRecState = {
          bookBalance: p.bookBalance,
          bankReceiptsNotBook: p.bankReceiptsNotBook,
          bankPaymentsNotBook: p.bankPaymentsNotBook,
          bankStatementBalance: p.bankStatementBalance,
          bookReceiptsNotBank: p.bookReceiptsNotBank,
          bookPaymentsNotBank: p.bookPaymentsNotBank,
        };
        fBook.input.value = p.bookBalance;
        fBank.input.value = p.bankStatementBalance;
        fBr.input.value = p.bankReceiptsNotBook;
        fBp.input.value = p.bankPaymentsNotBook;
        fCr.input.value = p.bookReceiptsNotBank;
        fCp.input.value = p.bookPaymentsNotBank;
        updateOutput();
      });
      presetRow.appendChild(btn);
    }

    const controlsCol = el('div', { className: 'sandbox-live-controls' });
    controlsCol.appendChild(presetRow);
    controlsCol.appendChild(form);
    controlsCol.appendChild(detailsSlot);

    const split = el('div', { className: `sandbox-live-split${compact ? ' is-compact' : ''}` });
    split.appendChild(dock);
    split.appendChild(controlsCol);
    card.appendChild(split);

    updateOutput();
    return card;
  }

  private renderReclassSandbox(lang: LangMode, compact: boolean): HTMLElement {
    const card = el('section', {
      className: `card tool-card-wide has-live-visual${compact ? ' sandbox-compact-card' : ''}`,
      attrs: { 'data-sandbox': 'acct-reclass' },
    });
    card.appendChild(
      el('h3', {
        className: 'kp-title',
        text: `A3 · ${pickLangText(
          lang,
          '往来四兄弟重分类与资产负债表填列器',
          'Receivable & Payable Reclassification Tool'
        )}`,
      })
    );

    const { dock, kpiStrip, chartSlot } = this.makeLiveVisualDock(
      lang,
      pickUiText(lang, '借资贷负分流图 · 改数即动', 'LIVE RECLASSIFICATION FLOW'),
      compact
    );
    const detailsSlot = el('div', { className: 'sandbox-details-slot' });

    const updateOutput = () => {
      clearEl(detailsSlot);
      clearEl(kpiStrip);
      clearEl(chartSlot);

      const res = calcReceivablePayableReclass({
        arDebit: this.numOrErr(this.reclassState.arDebit),
        arCredit: this.numOrErr(this.reclassState.arCredit),
        advFromCustDebit: this.numOrErr(this.reclassState.advFromCustDebit),
        advFromCustCredit: this.numOrErr(this.reclassState.advFromCustCredit),
        arBadDebt: this.numOrErr(this.reclassState.arBadDebt),
        apDebit: this.numOrErr(this.reclassState.apDebit),
        apCredit: this.numOrErr(this.reclassState.apCredit),
        prepayDebit: this.numOrErr(this.reclassState.prepayDebit),
        prepayCredit: this.numOrErr(this.reclassState.prepayCredit),
        prepayBadDebt: this.numOrErr(this.reclassState.prepayBadDebt),
      });

      if (!res.ok) {
        kpiStrip.appendChild(
          el('span', {
            className: 'live-kpi-chip mono is-warn',
            text: pickUiText(lang, '参数待修正', 'Invalid input'),
          })
        );
        chartSlot.appendChild(
          el('div', {
            className: 'error-banner',
            text: pickUiText(lang, res.errorZh, res.errorEn),
            attrs: { role: 'alert' },
          })
        );
        return;
      }

      const d = res.data;
      kpiStrip.appendChild(
        el('span', {
          className: 'live-kpi-chip mono',
          text: `${pickUiText(lang, '应收', 'AR')} ${Math.round(d.bsAccountsReceivable).toLocaleString('en-US')}`,
        })
      );
      kpiStrip.appendChild(
        el('span', {
          className: 'live-kpi-chip mono',
          text: `${pickUiText(lang, '预收', 'Adv')} ${Math.round(d.bsAdvancesFromCustomers).toLocaleString('en-US')}`,
        })
      );
      kpiStrip.appendChild(
        el('span', {
          className: 'live-kpi-chip mono',
          text: `${pickUiText(lang, '预付', 'Prepay')} ${Math.round(d.bsPrepayments).toLocaleString('en-US')}`,
        })
      );
      kpiStrip.appendChild(
        el('span', {
          className: 'live-kpi-chip mono',
          text: `${pickUiText(lang, '应付', 'AP')} ${Math.round(d.bsAccountsPayable).toLocaleString('en-US')}`,
        })
      );

      chartSlot.appendChild(renderReclassFlowSvg({ result: d, lang }));

      const metrics = el('div', { className: `metrics-grid${compact ? ' is-compact' : ''}` });
      metrics.appendChild(
        this.makeMetric(
          pickLangText(lang, '报表·应收账款', 'BS Accounts Receivable'),
          Math.round(d.bsAccountsReceivable).toLocaleString('en-US')
        )
      );
      metrics.appendChild(
        this.makeMetric(
          pickLangText(lang, '报表·预收款项', 'BS Advances (Liab)'),
          Math.round(d.bsAdvancesFromCustomers).toLocaleString('en-US')
        )
      );
      metrics.appendChild(
        this.makeMetric(
          pickLangText(lang, '报表·预付款项', 'BS Prepayments'),
          Math.round(d.bsPrepayments).toLocaleString('en-US')
        )
      );
      metrics.appendChild(
        this.makeMetric(
          pickLangText(lang, '报表·应付账款', 'BS Accounts Payable'),
          Math.round(d.bsAccountsPayable).toLocaleString('en-US')
        )
      );
      detailsSlot.appendChild(metrics);

      detailsSlot.appendChild(
        el('div', {
          className: 'info-banner',
          text: pickUiText(
            lang,
            '口诀：两收看应收与预收，两付看应付与预付；借余归资产并扣相应坏账准备，贷余归负债绝不扣坏账准备。',
            'Rule: Pair AR with Advances, and AP with Prepayments. Debit balances map to Assets (net of allowance); credit balances map to Liabilities (never deduct bad-debt allowance).'
          ),
        })
      );
    };

    const form = el('div', { className: 'form-grid' });
    const fArD = this.makeField(pickLangText(lang, '应收明细·借余', 'AR Sub-Ledger Dr'), this.reclassState.arDebit, (v) => {
      this.reclassState.arDebit = v;
      updateOutput();
    });
    const fArC = this.makeField(pickLangText(lang, '应收明细·贷余', 'AR Sub-Ledger Cr'), this.reclassState.arCredit, (v) => {
      this.reclassState.arCredit = v;
      updateOutput();
    });
    const fAdvD = this.makeField(pickLangText(lang, '预收明细·借余', 'Advances Sub Dr'), this.reclassState.advFromCustDebit, (v) => {
      this.reclassState.advFromCustDebit = v;
      updateOutput();
    });
    const fAdvC = this.makeField(pickLangText(lang, '预收明细·贷余', 'Advances Sub Cr'), this.reclassState.advFromCustCredit, (v) => {
      this.reclassState.advFromCustCredit = v;
      updateOutput();
    });
    const fArBd = this.makeField(pickLangText(lang, '应收坏账准备', 'AR Bad-Debt Allowance'), this.reclassState.arBadDebt, (v) => {
      this.reclassState.arBadDebt = v;
      updateOutput();
    });
    const fPreBd = this.makeField(pickLangText(lang, '预付坏账准备', 'Prepay Allowance'), this.reclassState.prepayBadDebt, (v) => {
      this.reclassState.prepayBadDebt = v;
      updateOutput();
    });
    const fApD = this.makeField(pickLangText(lang, '应付明细·借余', 'AP Sub-Ledger Dr'), this.reclassState.apDebit, (v) => {
      this.reclassState.apDebit = v;
      updateOutput();
    });
    const fApC = this.makeField(pickLangText(lang, '应付明细·贷余', 'AP Sub-Ledger Cr'), this.reclassState.apCredit, (v) => {
      this.reclassState.apCredit = v;
      updateOutput();
    });
    const fPreD = this.makeField(pickLangText(lang, '预付明细·借余', 'Prepay Sub Dr'), this.reclassState.prepayDebit, (v) => {
      this.reclassState.prepayDebit = v;
      updateOutput();
    });
    const fPreC = this.makeField(pickLangText(lang, '预付明细·贷余', 'Prepay Sub Cr'), this.reclassState.prepayCredit, (v) => {
      this.reclassState.prepayCredit = v;
      updateOutput();
    });

    for (const f of [fArD, fArC, fAdvD, fAdvC, fArBd, fPreBd, fApD, fApC, fPreD, fPreC]) {
      form.appendChild(f.group);
    }

    const presetRow = el('div', { className: 'filter-strip sandbox-presets' });
    for (const p of RECLASS_PRESETS) {
      const btn = el('button', {
        className: 'pill-btn',
        text: pickUiText(lang, p.zh, p.en),
        attrs: { type: 'button', 'data-preset': p.id },
      });
      btn.addEventListener('click', () => {
        this.reclassState = {
          arDebit: p.arDebit,
          arCredit: p.arCredit,
          advFromCustDebit: p.advFromCustDebit,
          advFromCustCredit: p.advFromCustCredit,
          arBadDebt: p.arBadDebt,
          apDebit: p.apDebit,
          apCredit: p.apCredit,
          prepayDebit: p.prepayDebit,
          prepayCredit: p.prepayCredit,
          prepayBadDebt: p.prepayBadDebt,
        };
        fArD.input.value = p.arDebit;
        fArC.input.value = p.arCredit;
        fAdvD.input.value = p.advFromCustDebit;
        fAdvC.input.value = p.advFromCustCredit;
        fArBd.input.value = p.arBadDebt;
        fPreBd.input.value = p.prepayBadDebt;
        fApD.input.value = p.apDebit;
        fApC.input.value = p.apCredit;
        fPreD.input.value = p.prepayDebit;
        fPreC.input.value = p.prepayCredit;
        updateOutput();
      });
      presetRow.appendChild(btn);
    }

    const controlsCol = el('div', { className: 'sandbox-live-controls' });
    controlsCol.appendChild(presetRow);
    controlsCol.appendChild(form);
    controlsCol.appendChild(detailsSlot);

    const split = el('div', { className: `sandbox-live-split${compact ? ' is-compact' : ''}` });
    split.appendChild(dock);
    split.appendChild(controlsCol);
    card.appendChild(split);

    updateOutput();
    return card;
  }

  private renderProfitHealthSandbox(lang: LangMode, compact: boolean): HTMLElement {
    const card = el('section', {
      className: `card tool-card-wide has-live-visual${compact ? ' sandbox-compact-card' : ''}`,
      attrs: { 'data-sandbox': 'acct-profit-health' },
    });
    card.appendChild(
      el('h3', {
        className: 'kp-title',
        text: `A4 · ${pickLangText(
          lang,
          '多步式利润阶梯与偿债/盈利质量诊断器（单位：万元）',
          'Multi-Step Profit Ladder & Solvency Analyzer (10k CNY)'
        )}`,
      })
    );

    const { dock, kpiStrip, chartSlot } = this.makeLiveVisualDock(
      lang,
      pickUiText(lang, '利润阶梯与偿债透视 · 改数即动', 'LIVE PROFIT & SOLVENCY'),
      compact
    );
    const detailsSlot = el('div', { className: 'sandbox-details-slot' });

    const updateOutput = () => {
      clearEl(detailsSlot);
      clearEl(kpiStrip);
      clearEl(chartSlot);

      const res = calcProfitAndSolvency({
        operatingRevenue: this.numOrErr(this.profitState.operatingRevenue),
        operatingCost: this.numOrErr(this.profitState.operatingCost),
        taxesAndPeriodExpenses: this.numOrErr(this.profitState.taxesAndPeriodExpenses),
        impairmentLosses: this.numOrErr(this.profitState.impairmentLosses),
        nonrecurringInvestmentIncome: this.numOrErr(this.profitState.nonrecurringInvestmentIncome),
        nonOperatingIncome: this.numOrErr(this.profitState.nonOperatingIncome),
        nonOperatingExpense: this.numOrErr(this.profitState.nonOperatingExpense),
        taxRatePct: this.numOrErr(this.profitState.taxRatePct),
        currentAssets: this.numOrErr(this.profitState.currentAssets),
        inventory: this.numOrErr(this.profitState.inventory),
        cashAndEquivalents: this.numOrErr(this.profitState.cashAndEquivalents),
        currentLiabilities: this.numOrErr(this.profitState.currentLiabilities),
      });

      if (!res.ok) {
        kpiStrip.appendChild(
          el('span', {
            className: 'live-kpi-chip mono is-warn',
            text: pickUiText(lang, '参数待修正', 'Invalid input'),
          })
        );
        chartSlot.appendChild(
          el('div', {
            className: 'error-banner',
            text: pickUiText(lang, res.errorZh, res.errorEn),
            attrs: { role: 'alert' },
          })
        );
        return;
      }

      const d = res.data;
      const opShareStr =
        d.operatingProfitSharePct !== null && !d.shareDistorted
          ? `${d.operatingProfitSharePct.toFixed(1)}%`
          : pickUiText(lang, '比例失真', 'Distorted');
      const crStr = d.currentRatio !== null ? `${d.currentRatio.toFixed(2)}x` : 'N/A';

      kpiStrip.appendChild(
        el('span', {
          className: 'live-kpi-chip mono',
          text: `${pickUiText(lang, '主业利润', 'Core')} ${d.coreOperatingProfit.toFixed(1)}`,
        })
      );
      kpiStrip.appendChild(
        el('span', {
          className: `live-kpi-chip mono${d.earningsGrade === 'sustainable' ? '' : ' is-warn'}`,
          text: `${pickUiText(lang, '营利占比', 'Op/PBT')} ${opShareStr}`,
        })
      );
      kpiStrip.appendChild(
        el('span', {
          className: `live-kpi-chip mono${d.solvencyGrade === 'weak' ? ' is-warn' : ''}`,
          text: `${pickUiText(lang, '流动比率', 'Current')} ${crStr}`,
        })
      );

      chartSlot.appendChild(renderProfitQualitySvg({ result: d, lang }));

      const metrics = el('div', { className: `metrics-grid${compact ? ' is-compact' : ''}` });
      metrics.appendChild(
        this.makeMetric(pickLangText(lang, '主业经营利润', 'Core Op. Profit'), d.coreOperatingProfit.toFixed(2))
      );
      metrics.appendChild(
        this.makeMetric(pickLangText(lang, '营业利润 / 利润总额', 'Op. Profit / PBT'), `${d.operatingProfit.toFixed(1)} / ${d.profitBeforeTax.toFixed(1)}`)
      );
      metrics.appendChild(
        this.makeMetric(
          pickLangText(lang, '主业占营业利润比', 'Core / Op. Profit'),
          d.coreShareOfOperatingPct !== null ? `${d.coreShareOfOperatingPct.toFixed(1)}%` : '—'
        )
      );
      metrics.appendChild(
        this.makeMetric(
          pickLangText(lang, '流动 / 速动比率', 'Current / Quick'),
          d.currentRatio !== null && d.quickRatio !== null
            ? `${d.currentRatio.toFixed(2)} / ${d.quickRatio.toFixed(2)}`
            : pickUiText(lang, '无流动负债', 'No ST Debt')
        )
      );
      detailsSlot.appendChild(metrics);

      const earnDiag =
        d.earningsGrade === 'sustainable'
          ? pickUiText(
              lang,
              '盈利质量扎实：利润主要来源于经常性主营业务，可持续性强。',
              'Earnings quality is solid: profits come predominantly from recurring core operations.'
            )
          : d.earningsGrade === 'non-op-heavy'
            ? pickUiText(
                lang,
                '警惕营业外虚高：营业利润占利润总额偏低，利润过度依赖一次性政府补助或营业外利得，不可持续。',
                'Non-operating profit alert: Operating profit share is low; earnings rely heavily on one-off non-operating gains.'
              )
            : d.earningsGrade === 'investment-heavy'
              ? pickUiText(
                  lang,
                  '警惕投资收益掩盖主业：虽营业利润占比高，但剔除偶发投资收益后主业贡献薄弱，可持续性差。',
                  'Investment-gain trap: Operating profit looks high, but stripping one-off investment gains reveals weak core earnings.'
                )
              : pickUiText(
                  lang,
                  '盈利比例失真（利润总额 ≤ 0 或占比异常），应改按绝对金额逐层拆解主业亏损与非经常性项目。',
                  'Ratio distorted (PBT <= 0 or share out of bounds); analyze absolute amounts layer by layer instead.'
                );

      const solvDiag =
        d.solvencyGrade === 'strong'
          ? pickUiText(lang, '短期偿债稳健（流动 ≥ 1.5 且速动 ≥ 1.0）。', 'Short-term solvency is sound (Current >= 1.5, Quick >= 1.0).')
          : d.solvencyGrade === 'watch'
            ? pickUiText(lang, '短期偿债达基础线但需关注存货变现与经营现金流。', 'Passes 1.0x baseline; inspect inventory liquidity and operating cash flow.')
            : d.solvencyGrade === 'weak'
              ? pickUiText(
                  lang,
                  `短期偿债风险高（流动比率 < 1.0，营运资金 ${d.workingCapital.toFixed(1)}）。`,
                  `High short-term liquidity risk (Current < 1.0, working capital ${d.workingCapital.toFixed(1)}).`
                )
              : pickUiText(
                  lang,
                  `流动负债为 0，比率无意义，改看绝对营运资金（${d.workingCapital.toFixed(1)}）。`,
                  `Current liabilities = 0 (ratios undefined); assess absolute working capital (${d.workingCapital.toFixed(1)}).`
                );

      detailsSlot.appendChild(
        el('div', {
          className:
            d.earningsGrade === 'sustainable' && d.solvencyGrade !== 'weak'
              ? 'info-banner'
              : 'error-banner',
          text: `${earnDiag} ${solvDiag}`,
        })
      );
    };

    const form = el('div', { className: 'form-grid' });
    const fRev = this.makeField(pickLangText(lang, '营业收入', 'Operating Revenue'), this.profitState.operatingRevenue, (v) => {
      this.profitState.operatingRevenue = v;
      updateOutput();
    });
    const fCost = this.makeField(pickLangText(lang, '营业成本', 'Operating Cost'), this.profitState.operatingCost, (v) => {
      this.profitState.operatingCost = v;
      updateOutput();
    });
    const fExp = this.makeField(pickLangText(lang, '税金及三费', 'Taxes & Period Exp.'), this.profitState.taxesAndPeriodExpenses, (v) => {
      this.profitState.taxesAndPeriodExpenses = v;
      updateOutput();
    });
    const fImp = this.makeField(pickLangText(lang, '信用/资产减值损失', 'Impairment Losses'), this.profitState.impairmentLosses, (v) => {
      this.profitState.impairmentLosses = v;
      updateOutput();
    });
    const fInv = this.makeField(pickLangText(lang, '偶发投资收益(可负)', 'One-Off Inv. Income'), this.profitState.nonrecurringInvestmentIncome, (v) => {
      this.profitState.nonrecurringInvestmentIncome = v;
      updateOutput();
    });
    const fNoi = this.makeField(pickLangText(lang, '营业外收入(补助等)', 'Non-Op Income'), this.profitState.nonOperatingIncome, (v) => {
      this.profitState.nonOperatingIncome = v;
      updateOutput();
    });
    const fNoe = this.makeField(pickLangText(lang, '营业外支出', 'Non-Op Expense'), this.profitState.nonOperatingExpense, (v) => {
      this.profitState.nonOperatingExpense = v;
      updateOutput();
    });
    const fTax = this.makeField(pickLangText(lang, '所得税税率 (%)', 'Tax Rate (%)'), this.profitState.taxRatePct, (v) => {
      this.profitState.taxRatePct = v;
      updateOutput();
    });
    const fCa = this.makeField(pickLangText(lang, '流动资产', 'Current Assets'), this.profitState.currentAssets, (v) => {
      this.profitState.currentAssets = v;
      updateOutput();
    });
    const fInvt = this.makeField(pickLangText(lang, '其中：存货', 'Of which: Inventory'), this.profitState.inventory, (v) => {
      this.profitState.inventory = v;
      updateOutput();
    });
    const fCash = this.makeField(pickLangText(lang, '其中：货币资金', 'Of which: Cash'), this.profitState.cashAndEquivalents, (v) => {
      this.profitState.cashAndEquivalents = v;
      updateOutput();
    });
    const fCl = this.makeField(pickLangText(lang, '流动负债', 'Current Liabilities'), this.profitState.currentLiabilities, (v) => {
      this.profitState.currentLiabilities = v;
      updateOutput();
    });

    for (const f of [fRev, fCost, fExp, fImp, fInv, fNoi, fNoe, fTax, fCa, fInvt, fCash, fCl]) {
      form.appendChild(f.group);
    }

    const presetRow = el('div', { className: 'filter-strip sandbox-presets' });
    for (const p of PROFIT_PRESETS) {
      const btn = el('button', {
        className: 'pill-btn',
        text: pickUiText(lang, p.zh, p.en),
        attrs: { type: 'button', 'data-preset': p.id },
      });
      btn.addEventListener('click', () => {
        this.profitState = {
          operatingRevenue: p.operatingRevenue,
          operatingCost: p.operatingCost,
          taxesAndPeriodExpenses: p.taxesAndPeriodExpenses,
          impairmentLosses: p.impairmentLosses,
          nonrecurringInvestmentIncome: p.nonrecurringInvestmentIncome,
          nonOperatingIncome: p.nonOperatingIncome,
          nonOperatingExpense: p.nonOperatingExpense,
          taxRatePct: p.taxRatePct,
          currentAssets: p.currentAssets,
          inventory: p.inventory,
          cashAndEquivalents: p.cashAndEquivalents,
          currentLiabilities: p.currentLiabilities,
        };
        fRev.input.value = p.operatingRevenue;
        fCost.input.value = p.operatingCost;
        fExp.input.value = p.taxesAndPeriodExpenses;
        fImp.input.value = p.impairmentLosses;
        fInv.input.value = p.nonrecurringInvestmentIncome;
        fNoi.input.value = p.nonOperatingIncome;
        fNoe.input.value = p.nonOperatingExpense;
        fTax.input.value = p.taxRatePct;
        fCa.input.value = p.currentAssets;
        fInvt.input.value = p.inventory;
        fCash.input.value = p.cashAndEquivalents;
        fCl.input.value = p.currentLiabilities;
        updateOutput();
      });
      presetRow.appendChild(btn);
    }

    const controlsCol = el('div', { className: 'sandbox-live-controls' });
    controlsCol.appendChild(presetRow);
    controlsCol.appendChild(form);
    controlsCol.appendChild(detailsSlot);

    const split = el('div', { className: `sandbox-live-split${compact ? ' is-compact' : ''}` });
    split.appendChild(dock);
    split.appendChild(controlsCol);
    card.appendChild(split);

    updateOutput();
    return card;
  }
}

/** Shared singleton engine so sandbox inputs persist cleanly between ToolsView & Split Panes. */
export const sharedSandboxEngine = new SandboxWidgetEngine();
