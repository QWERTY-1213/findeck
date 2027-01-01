/**
 * Interactive Accounting Equation Visualizer (资产 = 负债 + 所有者权益).
 *
 * Pure DOM + inline SVG using FinDeck CSS tokens (Light & Dark theme safe, zero external deps).
 * Clicking any of the 4 canonical transaction types immediately updates the balance bars,
 * delta callouts, and double-entry journal (借/贷) in place so figure & numbers move together.
 */

import type { LangMode } from '../data/types';
import { clearEl, el, pickUiText, svgEl } from './dom';

export interface AccountingBalanceState {
  cash: number;
  otherAssets: number;
  liabilities: number;
  equity: number;
}

export type EquationTxType =
  | 'asset-swap'
  | 'claim-swap'
  | 'both-increase'
  | 'both-decrease';

export interface EquationTxResult {
  ok: boolean;
  next: AccountingBalanceState;
  deltaCash: number;
  deltaOtherAssets: number;
  deltaLiabilities: number;
  deltaEquity: number;
  entryZh: string;
  entryEn: string;
  summaryZh: string;
  summaryEn: string;
  errorZh?: string;
  errorEn?: string;
}

export const INITIAL_EQUATION_STATE: Readonly<AccountingBalanceState> = {
  cash: 60,
  otherAssets: 40,
  liabilities: 30,
  equity: 70,
};

/** Pure state transition with non-negative balance guards (unit-testable, zero DOM). */
export function applyAccountingTransaction(
  state: AccountingBalanceState,
  tx: EquationTxType,
  amount: number
): EquationTxResult {
  const noop = (errorZh: string, errorEn: string): EquationTxResult => ({
    ok: false,
    next: { ...state },
    deltaCash: 0,
    deltaOtherAssets: 0,
    deltaLiabilities: 0,
    deltaEquity: 0,
    entryZh: '',
    entryEn: '',
    summaryZh: errorZh,
    summaryEn: errorEn,
    errorZh,
    errorEn,
  });

  if (!Number.isFinite(amount) || amount < 1) {
    return noop(
      '单笔业务金额必须为 ≥ 1 万的有效数值。',
      'Transaction amount must be a finite number >= 1.'
    );
  }
  const amt = Math.round(amount);

  if (tx === 'asset-swap') {
    if (state.cash < amt) {
      return noop(
        `银行存款余额仅 ${state.cash} 万，不足以支出现金 ${amt} 万购料（可先重置或调小金额）。`,
        `Cash (${state.cash}) is below ${amt}; reset or lower amount.`
      );
    }
    return {
      ok: true,
      next: {
        cash: state.cash - amt,
        otherAssets: state.otherAssets + amt,
        liabilities: state.liabilities,
        equity: state.equity,
      },
      deltaCash: -amt,
      deltaOtherAssets: +amt,
      deltaLiabilities: 0,
      deltaEquity: 0,
      entryZh: `借：原材料 ${amt} 万　　贷：银行存款 ${amt} 万`,
      entryEn: `Dr. Inventory ${amt}  /  Cr. Cash ${amt}`,
      summaryZh: `① 资产内部一增一减：总额仍为 ${state.cash + state.otherAssets} 万（恒等式不变）`,
      summaryEn: `Type 1 (Asset swap): Total assets stay ${state.cash + state.otherAssets}`,
    };
  }

  if (tx === 'claim-swap') {
    if (state.liabilities < amt) {
      return noop(
        `负债余额仅 ${state.liabilities} 万，不足以办理 ${amt} 万债转股（可先借入款项或重置）。`,
        `Liabilities (${state.liabilities}) are below ${amt}; borrow first or reset.`
      );
    }
    return {
      ok: true,
      next: {
        cash: state.cash,
        otherAssets: state.otherAssets,
        liabilities: state.liabilities - amt,
        equity: state.equity + amt,
      },
      deltaCash: 0,
      deltaOtherAssets: 0,
      deltaLiabilities: -amt,
      deltaEquity: +amt,
      entryZh: `借：应付账款 ${amt} 万　　贷：实收资本 ${amt} 万`,
      entryEn: `Dr. Accounts Payable ${amt}  /  Cr. Paid-in Capital ${amt}`,
      summaryZh: `② 权益内部一增一减（债转股）：资产总额仍为 ${state.cash + state.otherAssets} 万`,
      summaryEn: `Type 2 (Debt-to-equity): Total claims stay ${state.liabilities + state.equity}`,
    };
  }

  if (tx === 'both-increase') {
    const nextTotal = state.cash + state.otherAssets + amt;
    if (nextTotal > 260) {
      return noop(
        '演示上限为 260 万，请先「还款」或「重置初始」后再试。',
        'Demo cap is 260; repay or reset first.'
      );
    }
    return {
      ok: true,
      next: {
        cash: state.cash + amt,
        otherAssets: state.otherAssets,
        liabilities: state.liabilities + amt,
        equity: state.equity,
      },
      deltaCash: +amt,
      deltaOtherAssets: 0,
      deltaLiabilities: +amt,
      deltaEquity: 0,
      entryZh: `借：银行存款 ${amt} 万　　贷：短期借款 ${amt} 万`,
      entryEn: `Dr. Cash ${amt}  /  Cr. Short-Term Loan ${amt}`,
      summaryZh: `③ 资产与负债同增 ${amt} 万：双方总额同步升至 ${nextTotal} 万`,
      summaryEn: `Type 3 (Both increase +${amt}): Both sides rise to ${nextTotal}`,
    };
  }

  // both-decrease
  if (state.cash < amt || state.liabilities < amt) {
    return noop(
      `需银行存款（${state.cash} 万）与负债（${state.liabilities} 万）均 ≥ ${amt} 万才可还款。`,
      `Need both cash (${state.cash}) and liabilities (${state.liabilities}) >= ${amt}.`
    );
  }
  const nextTotal = state.cash + state.otherAssets - amt;
  return {
    ok: true,
    next: {
      cash: state.cash - amt,
      otherAssets: state.otherAssets,
      liabilities: state.liabilities - amt,
      equity: state.equity,
    },
    deltaCash: -amt,
    deltaOtherAssets: 0,
    deltaLiabilities: -amt,
    deltaEquity: 0,
    entryZh: `借：短期借款 ${amt} 万　　贷：银行存款 ${amt} 万`,
    entryEn: `Dr. Short-Term Loan ${amt}  /  Cr. Cash ${amt}`,
    summaryZh: `④ 资产与负债同减 ${amt} 万：双方总额同步降至 ${nextTotal} 万`,
    summaryEn: `Type 4 (Both decrease -${amt}): Both sides fall to ${nextTotal}`,
  };
}

function fmtDelta(d: number): string {
  if (d === 0) return '';
  return d > 0 ? ` (+${d})` : ` (${d})`;
}

export function renderAccountingEquationSvg(
  state: AccountingBalanceState,
  last: EquationTxResult | null,
  lang: LangMode
): SVGSVGElement {
  const totalAssets = state.cash + state.otherAssets;
  const totalClaims = state.liabilities + state.equity;
  const scaleMax = Math.max(120, totalAssets, totalClaims);

  const w = 520;
  const h = 194;
  const barX = 24;
  const barW = 472;
  const barH = 38;

  const svg = svgEl('svg', {
    class: 'svg-chart',
    viewBox: `0 0 ${w} ${h}`,
    role: 'img',
    'aria-label': `Accounting Equation: Assets ${totalAssets} = Liabilities ${state.liabilities} + Equity ${state.equity}`,
  });

  // Top equation headline
  svg.appendChild(
    svgEl(
      'text',
      {
        x: barX,
        y: 23,
        fill: 'var(--ink)',
        'font-family': 'var(--font-mono)',
        'font-size': 13.5,
        'font-weight': 700,
      },
      pickUiText(
        lang,
        `资产 ${totalAssets}万  =  负债 ${state.liabilities}万  +  所有者权益 ${state.equity}万`,
        `Assets ${totalAssets}  =  Liabilities ${state.liabilities}  +  Equity ${state.equity}`
      )
    )
  );
  svg.appendChild(
    svgEl(
      'text',
      {
        x: barX + barW,
        y: 23,
        'text-anchor': 'end',
        fill: totalAssets === totalClaims ? 'var(--ok)' : 'var(--danger)',
        'font-family': 'var(--font-mono)',
        'font-size': 12.5,
        'font-weight': 700,
      },
      totalAssets === totalClaims
        ? pickUiText(lang, '恒等成立 ✓', 'BALANCED ✓')
        : pickUiText(lang, '不平衡 !', 'IMBALANCED !')
    )
  );

  // Row 1: Assets bar (Cash + Other Assets)
  const y1 = 48;
  svg.appendChild(
    svgEl(
      'text',
      { x: barX, y: y1 - 6, fill: 'var(--muted)', 'font-size': 10.5, 'font-weight': 600 },
      pickUiText(lang, '资金占用 · 资产（借增贷减）', 'ASSETS (Dr + / Cr -)')
    )
  );
  svg.appendChild(
    svgEl(
      'text',
      {
        x: barX + barW,
        y: y1 - 6,
        'text-anchor': 'end',
        fill: 'var(--ink-2)',
        'font-family': 'var(--font-mono)',
        'font-size': 10,
        'font-weight': 600,
      },
      pickUiText(
        lang,
        `存款 ${state.cash}${fmtDelta(last?.deltaCash ?? 0)} + 存货/设备 ${state.otherAssets}${fmtDelta(last?.deltaOtherAssets ?? 0)}`,
        `Cash ${state.cash}${fmtDelta(last?.deltaCash ?? 0)} + Other ${state.otherAssets}${fmtDelta(last?.deltaOtherAssets ?? 0)}`
      )
    )
  );
  svg.appendChild(
    svgEl('rect', {
      x: barX,
      y: y1,
      width: barW,
      height: barH,
      rx: 6,
      fill: 'var(--card-soft)',
      stroke: 'var(--rule)',
    })
  );

  const cashW = (state.cash / scaleMax) * barW;
  const otherW = (state.otherAssets / scaleMax) * barW;
  if (cashW > 0) {
    svg.appendChild(
      svgEl('rect', {
        x: barX,
        y: y1,
        width: cashW,
        height: barH,
        rx: 6,
        fill: 'var(--quant)',
        opacity: '0.88',
      })
    );
  }
  if (otherW > 0) {
    svg.appendChild(
      svgEl('rect', {
        x: barX + cashW,
        y: y1,
        width: otherW,
        height: barH,
        rx: cashW > 0 ? 0 : 6,
        fill: 'var(--ok)',
        opacity: '0.82',
      })
    );
  }
  if (cashW > 56) {
    svg.appendChild(
      svgEl(
        'text',
        {
          x: barX + cashW / 2,
          y: y1 + 23,
          'text-anchor': 'middle',
          fill: '#ffffff',
          'font-family': 'var(--font-mono)',
          'font-size': 12,
          'font-weight': 700,
        },
        `${pickUiText(lang, '存款', 'Cash')} ${state.cash}${fmtDelta(last?.deltaCash ?? 0)}`
      )
    );
  }
  if (otherW > 56) {
    svg.appendChild(
      svgEl(
        'text',
        {
          x: barX + cashW + otherW / 2,
          y: y1 + 23,
          'text-anchor': 'middle',
          fill: '#ffffff',
          'font-family': 'var(--font-mono)',
          'font-size': 12,
          'font-weight': 700,
        },
        `${pickUiText(lang, '存货/设备', 'Other')} ${state.otherAssets}${fmtDelta(last?.deltaOtherAssets ?? 0)}`
      )
    );
  }

  // Row 2: Liabilities + Equity bar
  const y2 = 120;
  svg.appendChild(
    svgEl(
      'text',
      { x: barX, y: y2 - 6, fill: 'var(--muted)', 'font-size': 10.5, 'font-weight': 600 },
      pickUiText(lang, '资金来源 · 负债 + 权益（贷增借减）', 'LIABILITIES + EQUITY (Cr + / Dr -)')
    )
  );
  svg.appendChild(
    svgEl(
      'text',
      {
        x: barX + barW,
        y: y2 - 6,
        'text-anchor': 'end',
        fill: 'var(--ink-2)',
        'font-family': 'var(--font-mono)',
        'font-size': 10,
        'font-weight': 600,
      },
      pickUiText(
        lang,
        `负债 ${state.liabilities}${fmtDelta(last?.deltaLiabilities ?? 0)} + 权益 ${state.equity}${fmtDelta(last?.deltaEquity ?? 0)}`,
        `Liab ${state.liabilities}${fmtDelta(last?.deltaLiabilities ?? 0)} + Equity ${state.equity}${fmtDelta(last?.deltaEquity ?? 0)}`
      )
    )
  );
  svg.appendChild(
    svgEl('rect', {
      x: barX,
      y: y2,
      width: barW,
      height: barH,
      rx: 6,
      fill: 'var(--card-soft)',
      stroke: 'var(--rule)',
    })
  );

  const liabW = (state.liabilities / scaleMax) * barW;
  const eqW = (state.equity / scaleMax) * barW;
  if (liabW > 0) {
    svg.appendChild(
      svgEl('rect', {
        x: barX,
        y: y2,
        width: liabW,
        height: barH,
        rx: 6,
        fill: 'var(--warn)',
        opacity: '0.88',
      })
    );
  }
  if (eqW > 0) {
    svg.appendChild(
      svgEl('rect', {
        x: barX + liabW,
        y: y2,
        width: eqW,
        height: barH,
        rx: liabW > 0 ? 0 : 6,
        fill: 'var(--accent)',
        opacity: '0.88',
      })
    );
  }
  if (liabW > 54) {
    svg.appendChild(
      svgEl(
        'text',
        {
          x: barX + liabW / 2,
          y: y2 + 23,
          'text-anchor': 'middle',
          fill: '#ffffff',
          'font-family': 'var(--font-mono)',
          'font-size': 12,
          'font-weight': 700,
        },
        `${pickUiText(lang, '负债', 'Liab')} ${state.liabilities}${fmtDelta(last?.deltaLiabilities ?? 0)}`
      )
    );
  }
  if (eqW > 54) {
    svg.appendChild(
      svgEl(
        'text',
        {
          x: barX + liabW + eqW / 2,
          y: y2 + 23,
          'text-anchor': 'middle',
          fill: '#ffffff',
          'font-family': 'var(--font-mono)',
          'font-size': 12,
          'font-weight': 700,
        },
        `${pickUiText(lang, '权益', 'Equity')} ${state.equity}${fmtDelta(last?.deltaEquity ?? 0)}`
      )
    );
  }

  // Total vertical alignment guide line at totalAssets width
  const totalX = barX + (totalAssets / scaleMax) * barW;
  svg.appendChild(
    svgEl('line', {
      x1: totalX,
      y1: y1 - 2,
      x2: totalX,
      y2: y2 + barH + 10,
      stroke: 'var(--ink-2)',
      'stroke-width': 1.2,
      'stroke-dasharray': '3 3',
      opacity: '0.55',
    })
  );
  svg.appendChild(
    svgEl(
      'text',
      {
        x: Math.min(totalX, barX + barW - 40),
        y: y2 + barH + 22,
        'text-anchor': 'middle',
        fill: 'var(--muted)',
        'font-family': 'var(--font-mono)',
        'font-size': 10.5,
      },
      `${pickUiText(lang, '对齐总额', 'Total')} ${totalAssets}`
    )
  );

  return svg;
}

export const ACCOUNTING_SLIDER_MIN = 1;
export const ACCOUNTING_SLIDER_MAX = 50;
export const ACCOUNTING_DEFAULT_AMOUNT = 10;

export interface AccountingEquationSessionState {
  balance: AccountingBalanceState;
  /** Balance right before the currently live-linked transaction so slider edits stay reversible. */
  baseBalance: AccountingBalanceState;
  /** Currently live-linked transaction type controlled by the amount slider (null before first action). */
  activeTx: EquationTxType | null;
  /** True when the user dragged the slider from a fresh/reset state before explicitly clicking a tx button. */
  isAutoPreview: boolean;
  amount: number;
  lastResult: EquationTxResult | null;
}

export function createAccountingEquationSession(): AccountingEquationSessionState {
  return {
    balance: { ...INITIAL_EQUATION_STATE },
    baseBalance: { ...INITIAL_EQUATION_STATE },
    activeTx: null,
    isAutoPreview: false,
    amount: ACCOUNTING_DEFAULT_AMOUNT,
    lastResult: null,
  };
}

/**
 * Commits a transaction button click:
 *  - If currently in uncommitted `isAutoPreview` (user dragged slider before clicking any button),
 *    evaluates `tx` directly against `session.baseBalance` so clicking the previewed button confirms
 *    it without double-applying, and clicking another button switches cleanly without leaving a ghost entry.
 *  - Otherwise commits the current balance as the new `baseBalance` and stacks `tx` on top.
 */
export function commitAccountingTransaction(
  session: AccountingEquationSessionState,
  tx: EquationTxType
): EquationTxResult {
  const prevBase: AccountingBalanceState = session.isAutoPreview
    ? { ...session.baseBalance }
    : { ...session.balance };
  const res = applyAccountingTransaction(prevBase, tx, session.amount);
  session.baseBalance = prevBase;
  session.activeTx = tx;
  session.isAutoPreview = false;
  session.balance = res.ok ? res.next : { ...prevBase };
  session.lastResult = res;
  return res;
}

/**
 * Updates the slider amount and immediately re-evaluates the live-linked transaction from
 * `session.baseBalance`. If no transaction has been selected yet, enters uncommitted `isAutoPreview`
 * with `'both-increase'` so dragging always moves the chart immediately without double-applying later.
 */
export function updateAccountingSliderAmount(
  session: AccountingEquationSessionState,
  rawAmount: number
): EquationTxResult {
  if (!Number.isFinite(rawAmount)) {
    return applyAccountingTransaction(
      session.baseBalance,
      session.activeTx ?? 'both-increase',
      rawAmount
    );
  }
  session.amount = Math.max(
    ACCOUNTING_SLIDER_MIN,
    Math.min(ACCOUNTING_SLIDER_MAX, Math.round(rawAmount))
  );
  if (session.activeTx === null) {
    session.activeTx = 'both-increase';
    session.isAutoPreview = true;
  }
  const res = applyAccountingTransaction(session.baseBalance, session.activeTx, session.amount);
  session.balance = res.ok ? res.next : { ...session.baseBalance };
  session.lastResult = res;
  return res;
}

export function resetAccountingEquationSession(
  session: AccountingEquationSessionState
): void {
  session.balance = { ...INITIAL_EQUATION_STATE };
  session.baseBalance = { ...INITIAL_EQUATION_STATE };
  session.activeTx = null;
  session.isAutoPreview = false;
  session.amount = ACCOUNTING_DEFAULT_AMOUNT;
  session.lastResult = null;
}

const EQUATION_ACTIONS: ReadonlyArray<{ tx: EquationTxType; zh: string; en: string }> = [
  { tx: 'asset-swap', zh: '① 资产一增一减（购料）', en: '1. Asset Swap' },
  { tx: 'claim-swap', zh: '② 权益一增一减（债转股）', en: '2. Debt → Equity' },
  { tx: 'both-increase', zh: '③ 双方同增（借款）', en: '3. Both Increase' },
  { tx: 'both-decrease', zh: '④ 双方同减（还款）', en: '4. Both Decrease' },
];

/**
 * Splits the interactive Accounting Equation into:
 *  - `visualEl`: compact live KPI strip + SVG balance bars (pinned on mobile)
 *  - `controlsEl`: live-linked amount slider + 4 transaction buttons + live journal feedback
 * On wide desktop (>=1360px), both render stacked together in the sticky right column.
 */
export function renderAccountingEquationParts(
  lang: LangMode,
  session: AccountingEquationSessionState = createAccountingEquationSession()
): { visualEl: HTMLElement; controlsEl: HTMLElement } {
  const visualEl = el('div', {
    className: 'diagram-panel acct-eq-visual',
    attrs: { 'data-diagram': 'accounting-equation' },
  });
  visualEl.appendChild(
    el('strong', {
      className: 'diagram-panel-title',
      text: pickUiText(
        lang,
        '交互图解 · 会计恒等式动态天平',
        'Interactive · Accounting Equation Balance'
      ),
    })
  );

  const kpiStrip = el('div', { className: 'live-kpi-strip' });
  const chartSlot = el('div', { className: 'acct-eq-chart' });
  visualEl.appendChild(kpiStrip);
  visualEl.appendChild(chartSlot);

  const controlsEl = el('div', { className: 'diagram-controls-card acct-eq-controls-card' });
  const liveHint = el('div', { className: 'acct-eq-live-hint' });
  const feedbackSlot = el('div', { className: 'acct-eq-feedback' });

  const amountLabel = el('span', {
    className: 'mono acct-eq-amount-val',
    text: pickUiText(lang, `${session.amount} 万`, String(session.amount)),
  });
  const amountSlider = el('input', {
    attrs: {
      type: 'range',
      min: String(ACCOUNTING_SLIDER_MIN),
      max: String(ACCOUNTING_SLIDER_MAX),
      step: '1',
      value: String(session.amount),
      'data-acct-slider': 'amount',
      'aria-label': pickUiText(lang, '单笔业务金额（万元）', 'Transaction amount'),
    },
  }) as HTMLInputElement;
  amountSlider.value = String(session.amount);

  const btnEntries: Array<{
    tx: EquationTxType;
    btn: HTMLButtonElement;
    metaEl: HTMLSpanElement;
  }> = [];

  const redraw = () => {
    const st = session.balance;
    const totalA = st.cash + st.otherAssets;

    amountSlider.value = String(session.amount);
    amountLabel.textContent = pickUiText(lang, `${session.amount} 万`, String(session.amount));

    clearEl(kpiStrip);
    kpiStrip.appendChild(
      el('span', {
        className: 'live-kpi-chip mono',
        text: pickUiText(lang, `资产 ${totalA}万`, `Assets ${totalA}`),
      })
    );
    kpiStrip.appendChild(
      el('span', {
        className: 'live-kpi-chip mono',
        text: pickUiText(lang, `负债 ${st.liabilities}万`, `Liab ${st.liabilities}`),
      })
    );
    kpiStrip.appendChild(
      el('span', {
        className: 'live-kpi-chip mono',
        text: pickUiText(lang, `权益 ${st.equity}万`, `Equity ${st.equity}`),
      })
    );

    clearEl(chartSlot);
    chartSlot.appendChild(renderAccountingEquationSvg(st, session.lastResult, lang));

    const activeAction = session.activeTx
      ? EQUATION_ACTIONS.find((a) => a.tx === session.activeTx)
      : undefined;
    liveHint.textContent = activeAction
      ? session.isAutoPreview
        ? pickUiText(
            lang,
            `实时预览：${activeAction.zh} · 点此按钮确认入账，或点其他业务切换预览`,
            `Live preview: ${activeAction.en} · Click it to confirm, or click another button to switch preview`
          )
        : pickUiText(
            lang,
            `当前滑块联动：${activeAction.zh} · 拖滑块实时调本笔金额，点按钮叠加下一笔`,
            `Slider live-linked: ${activeAction.en} · Drag to adjust this entry, click any button to stack next`
          )
      : pickUiText(
          lang,
          '拖动滑块实时预览金额变动，或点击下方四类业务累加记账。',
          'Drag the slider to preview live, or click any transaction below to stack entries.'
        );

    const nextBase = session.isAutoPreview ? session.baseBalance : st;
    for (const entry of btnEntries) {
      const actionMeta = EQUATION_ACTIONS.find((a) => a.tx === entry.tx)!;
      const isActive = session.activeTx === entry.tx;
      const isOverLimit = isActive && session.lastResult?.ok === false;
      const canRunNext = isActive
        ? true
        : applyAccountingTransaction(nextBase, entry.tx, session.amount).ok;

      entry.btn.classList.toggle('active', isActive);
      entry.btn.classList.toggle('is-over-limit', isOverLimit);
      entry.btn.classList.toggle('is-insufficient', !isActive && !canRunNext);
      entry.btn.setAttribute('aria-pressed', String(isActive));

      let statusLabel: string;
      if (isActive) {
        if (isOverLimit) {
          statusLabel = pickUiText(lang, `超额 ${session.amount}万`, `Over ${session.amount}`);
        } else if (session.isAutoPreview) {
          statusLabel = pickUiText(lang, `预览 ${session.amount}万`, `Preview ${session.amount}`);
        } else {
          statusLabel = pickUiText(lang, `再记 +${session.amount}万`, `+${session.amount} again`);
        }
      } else if (!canRunNext) {
        statusLabel =
          entry.tx === 'both-increase'
            ? pickUiText(lang, '超上限', 'Cap')
            : pickUiText(lang, '余额不足', 'Low bal');
      } else {
        statusLabel = pickUiText(lang, `${session.amount}万`, String(session.amount));
      }
      entry.metaEl.textContent = statusLabel;
      entry.btn.setAttribute(
        'aria-label',
        `${pickUiText(lang, actionMeta.zh, actionMeta.en)} (${statusLabel})`
      );
    }

    clearEl(feedbackSlot);
    if (!session.lastResult) {
      feedbackSlot.appendChild(
        el('div', {
          className: 'info-banner',
          text: pickUiText(
            lang,
            '初始状态：银行存款 60 + 存货/设备 40 = 负债 30 + 所有者权益 70（总额 100 万）。拖动金额滑块或点击四类业务观察恒等式实时联动。',
            'Initial state: Cash 60 + Other 40 = Liabilities 30 + Equity 70. Drag the slider or click any transaction below to watch the balance update live.'
          ),
        })
      );
      return;
    }

    if (!session.lastResult.ok) {
      feedbackSlot.appendChild(
        el('div', {
          className: 'error-banner',
          text: pickUiText(lang, session.lastResult.errorZh ?? '', session.lastResult.errorEn ?? ''),
          attrs: { role: 'alert' },
        })
      );
      return;
    }

    const box = el('div', { className: 'info-banner acct-eq-entry' });
    box.appendChild(
      el('div', {
        className: 'mono acct-eq-journal',
        text: pickUiText(lang, session.lastResult.entryZh, session.lastResult.entryEn),
      })
    );
    box.appendChild(
      el('div', {
        className: 'acct-eq-summary',
        text: pickUiText(lang, session.lastResult.summaryZh, session.lastResult.summaryEn),
      })
    );
    feedbackSlot.appendChild(box);
  };

  amountSlider.addEventListener('input', () => {
    updateAccountingSliderAmount(session, Number(amountSlider.value));
    redraw();
  });

  const controls = el('div', { className: 'diagram-controls acct-eq-controls' });
  const sliderWrap = el('label', { className: 'slider-label' });
  sliderWrap.appendChild(
    document.createTextNode(pickUiText(lang, '单笔金额: ', 'Amount: '))
  );
  sliderWrap.appendChild(amountSlider);
  sliderWrap.appendChild(amountLabel);
  controls.appendChild(sliderWrap);

  const resetBtn = el('button', {
    className: 'btn btn-sm',
    text: pickUiText(lang, '重置 (100=30+70)', 'Reset'),
    attrs: { type: 'button', 'data-acct-tx': 'reset' },
  });
  resetBtn.addEventListener('click', () => {
    resetAccountingEquationSession(session);
    redraw();
  });
  controls.appendChild(resetBtn);

  const btnGrid = el('div', { className: 'acct-eq-btn-grid' });
  for (const act of EQUATION_ACTIONS) {
    const btn = el('button', {
      className: 'pill-btn acct-eq-tx-btn',
      attrs: {
        type: 'button',
        'data-acct-tx': act.tx,
        'aria-pressed': 'false',
      },
    }) as HTMLButtonElement;
    btn.appendChild(
      el('span', {
        className: 'acct-eq-tx-label',
        text: pickUiText(lang, act.zh, act.en),
      })
    );
    const metaEl = el('span', { className: 'acct-eq-tx-meta mono' }) as HTMLSpanElement;
    btn.appendChild(metaEl);

    btn.addEventListener('click', () => {
      commitAccountingTransaction(session, act.tx);
      redraw();
    });
    btnEntries.push({ tx: act.tx, btn, metaEl });
    btnGrid.appendChild(btn);
  }

  controlsEl.appendChild(controls);
  controlsEl.appendChild(liveHint);
  controlsEl.appendChild(btnGrid);
  controlsEl.appendChild(feedbackSlot);
  redraw();
  return { visualEl, controlsEl };
}

export function renderAccountingEquationPanel(lang: LangMode): HTMLElement {
  const wrap = el('div', { className: 'acct-eq-panel' });
  const { visualEl, controlsEl } = renderAccountingEquationParts(lang);
  wrap.appendChild(visualEl);
  wrap.appendChild(controlsEl);
  return wrap;
}
