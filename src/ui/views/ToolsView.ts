import '../../styles/content-blocks.css';
import '../../styles/course.css';
import {
  calcBetaHedge,
  calcBsmOption,
  calcHedgeFundFee,
  calcIrp,
  calcMarginPath,
} from '../../core/finance';
import type { LangMode } from '../../data/types';
import { clearEl, el, pickLangText, pickUiText, triggerBlobDownload } from '../dom';
import type { AppStore } from '../store';
import { renderBsmPayoffSvg, renderMarginPathSvg } from '../svgCharts';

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

export class ToolsView {
  // Sandbox 1: Beta & Cross-Hedge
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

  // Sandbox 2: FX IRP & CIA
  private irpState = {
    spot: '7.2000',
    tenorYears: '1',
    baseRatePct: '4.5',
    quoteRatePct: '2.0',
    compounding: 'annual' as 'annual' | 'continuous',
    marketForward: '7.0900',
  };

  // Sandbox 3: Hedge Fund 2-and-20 + HWM
  private hwmState = {
    grossReturnPct: '22',
    mgmtFeePct: '2',
    incentiveFeePct: '20',
    hurdlePct: '5',
    hurdleType: 'hard' as 'hard' | 'soft',
    priorLossCarryPct: '10',
  };

  // Sandbox 4: BSM + Greeks + Put-Call Parity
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

  // Sandbox 5: Futures Margin Path
  private marginState = {
    contractCount: '2',
    multiplier: '300',
    imPerContract: '120000',
    mmPerContract: '90000',
    entryPrice: '4000',
    direction: 'long' as 'long' | 'short',
    pricesText: '3950, 3860, 3780, 3810, 3890',
  };

  private dataStatusMsg: { ok: boolean; text: string } | null = null;
  private importDraft = '';
  private activeContainer: HTMLElement | null = null;
  private fieldIdSeq = 0;

  constructor(private readonly store: AppStore) {}

  private nextFieldId(prefix: string): string {
    this.fieldIdSeq += 1;
    return `findeck-${prefix}-${this.fieldIdSeq}`;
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
  ): HTMLElement {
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
    return group;
  }

  private makeSelect(
    labelText: string,
    value: string,
    options: Array<{ value: string; label: string }>,
    onChange: (val: string) => void
  ): HTMLElement {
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
    return group;
  }

  private makeMetric(label: string, value: string): HTMLElement {
    const box = el('div', { className: 'metric-box' });
    box.appendChild(el('span', { className: 'metric-label', text: label }));
    box.appendChild(el('span', { className: 'metric-val', text: value }));
    return box;
  }

  render(container: HTMLElement): void {
    this.activeContainer = container;
    this.fieldIdSeq = 0;
    clearEl(container);
    const lang = this.store.getLang();

    const header = el('div', { className: 'view-header' });
    const titleWrap = el('div');
    titleWrap.appendChild(
      el('h2', {
        className: 'view-title',
        text: pickLangText(lang, '量化公式沙盒与交互图解', 'Quantitative Formula Sandboxes & Visualizers'),
      })
    );
    titleWrap.appendChild(
      el('p', {
        className: 'view-subtitle',
        text: pickLangText(
          lang,
          '5大实时金融工程计算器 · 严格边界校验，支持动态 SVG 收益与保证金路径',
          '5 Live Financial Engineering Calculators with Boundary Guards & Interactive SVG Plots'
        ),
      })
    );
    header.appendChild(titleWrap);
    container.appendChild(header);

    const grid = el('div', { className: 'tools-grid' });
    grid.appendChild(this.renderBetaSandbox(lang));
    grid.appendChild(this.renderIrpSandbox(lang));
    grid.appendChild(this.renderHwmSandbox(lang));
    grid.appendChild(this.renderBsmSandbox(lang));
    grid.appendChild(this.renderMarginSandbox(lang));
    grid.appendChild(this.renderBackupCard(lang));
    container.appendChild(grid);

    container.appendChild(this.renderComplianceFooter(lang));
  }

  private renderBetaSandbox(lang: LangMode): HTMLElement {
    const card = el('section', { className: 'card', attrs: { 'data-sandbox': 'beta' } });
    card.appendChild(
      el('h3', {
        className: 'kp-title',
        text: `1. ${pickLangText(lang, '股指期货 Beta 调整与交叉对冲', 'Index Futures Beta & Cross-Hedge')}`,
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

      const metrics = el('div', { className: 'metrics-grid' });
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
      })
    );
    form.appendChild(
      this.makeField(pickLangText(lang, '当前 Beta (β)', 'Current Beta (β)'), this.betaState.currentBeta, (v) => {
        this.betaState.currentBeta = v;
        updateOutput();
      })
    );
    form.appendChild(
      this.makeField(pickLangText(lang, '目标 Beta (β*)', 'Target Beta (β*)'), this.betaState.targetBeta, (v) => {
        this.betaState.targetBeta = v;
        updateOutput();
      })
    );
    form.appendChild(
      this.makeField(pickLangText(lang, '期货点位 F', 'Futures Price F'), this.betaState.futuresPrice, (v) => {
        this.betaState.futuresPrice = v;
        updateOutput();
      })
    );
    form.appendChild(
      this.makeField(pickLangText(lang, '合约乘数 M', 'Multiplier M'), this.betaState.multiplier, (v) => {
        this.betaState.multiplier = v;
        updateOutput();
      })
    );
    form.appendChild(
      this.makeField(pickLangText(lang, '相关系数 ρ (可选)', 'Correlation ρ (opt)'), this.betaState.rho, (v) => {
        this.betaState.rho = v;
        updateOutput();
      })
    );
    form.appendChild(
      this.makeField(pickLangText(lang, '现货波动率 σ_S % (可选)', 'Spot Vol σ_S % (opt)'), this.betaState.sigmaSpot, (v) => {
        this.betaState.sigmaSpot = v;
        updateOutput();
      })
    );
    form.appendChild(
      this.makeField(pickLangText(lang, '期货波动率 σ_F % (可选)', 'Futures Vol σ_F % (opt)'), this.betaState.sigmaFutures, (v) => {
        this.betaState.sigmaFutures = v;
        updateOutput();
      })
    );

    updateOutput();
    card.appendChild(outputSlot);
    card.appendChild(form);
    return card;
  }

  private renderIrpSandbox(lang: LangMode): HTMLElement {
    const card = el('section', { className: 'card', attrs: { 'data-sandbox': 'irp' } });
    card.appendChild(
      el('h3', {
        className: 'kp-title',
        text: `2. ${pickLangText(lang, '外汇利率平价 IRP 与抛补套利检测', 'FX IRP & Covered Interest Arbitrage')}`,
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
      const metrics = el('div', { className: 'metrics-grid' });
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
        this.makeMetric(
          pickLangText(lang, '升贴水状态', 'Premium Status'),
          premiumLabel
        )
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
      })
    );
    form.appendChild(
      this.makeField(pickLangText(lang, '期限 T (年)', 'Tenor T (Years)'), this.irpState.tenorYears, (v) => {
        this.irpState.tenorYears = v;
        updateOutput();
      })
    );
    form.appendChild(
      this.makeField(pickLangText(lang, '基准货币利率 r_b (%)', 'Base Rate r_b (%)'), this.irpState.baseRatePct, (v) => {
        this.irpState.baseRatePct = v;
        updateOutput();
      })
    );
    form.appendChild(
      this.makeField(pickLangText(lang, '报价货币利率 r_q (%)', 'Quote Rate r_q (%)'), this.irpState.quoteRatePct, (v) => {
        this.irpState.quoteRatePct = v;
        updateOutput();
      })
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
      )
    );
    form.appendChild(
      this.makeField(pickLangText(lang, '市场远期报价 F_mkt (可选)', 'Market Forward F_mkt (opt)'), this.irpState.marketForward, (v) => {
        this.irpState.marketForward = v;
        updateOutput();
      })
    );

    updateOutput();
    card.appendChild(outputSlot);
    card.appendChild(form);
    return card;
  }

  private renderHwmSandbox(lang: LangMode): HTMLElement {
    const card = el('section', { className: 'card', attrs: { 'data-sandbox': 'hwm' } });
    card.appendChild(
      el('h3', {
        className: 'kp-title',
        text: `3. ${pickLangText(lang, '对冲基金 2-and-20 与高水位线 HWM 模拟器', 'Hedge Fund 2-and-20 & HWM Simulator')}`,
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
      const metrics = el('div', { className: 'metrics-grid' });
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
        this.makeMetric(
          pickLangText(lang, '业绩提成 (%)', 'Incentive Fee (%)'),
          d.incentiveFee.toFixed(2)
        )
      );
      metrics.appendChild(
        this.makeMetric(
          pickLangText(lang, '投资者净回报 (%)', 'Investor Net Return (%)'),
          d.netReturnPct.toFixed(2)
        )
      );
      outputSlot.appendChild(metrics);
    };

    const form = el('div', { className: 'form-grid' });
    form.style.marginTop = '12px';
    form.appendChild(
      this.makeField(pickLangText(lang, '毛收益率 (%)', 'Gross Return (%)'), this.hwmState.grossReturnPct, (v) => {
        this.hwmState.grossReturnPct = v;
        updateOutput();
      })
    );
    form.appendChild(
      this.makeField(pickLangText(lang, '前期亏损结转 (%)', 'Prior Loss Carry (%)'), this.hwmState.priorLossCarryPct, (v) => {
        this.hwmState.priorLossCarryPct = v;
        updateOutput();
      })
    );
    form.appendChild(
      this.makeField(pickLangText(lang, '门槛收益率 Hurdle (%)', 'Hurdle Rate (%)'), this.hwmState.hurdlePct, (v) => {
        this.hwmState.hurdlePct = v;
        updateOutput();
      })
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
      )
    );
    form.appendChild(
      this.makeField(pickLangText(lang, '管理费率 (%)', 'Mgmt Fee (%)'), this.hwmState.mgmtFeePct, (v) => {
        this.hwmState.mgmtFeePct = v;
        updateOutput();
      })
    );
    form.appendChild(
      this.makeField(pickLangText(lang, '业绩报酬率 (%)', 'Incentive Fee (%)'), this.hwmState.incentiveFeePct, (v) => {
        this.hwmState.incentiveFeePct = v;
        updateOutput();
      })
    );

    updateOutput();
    card.appendChild(outputSlot);
    card.appendChild(form);
    return card;
  }

  private makeNumericField(
    labelText: string,
    value: string,
    onInput: (val: string) => void,
    step: string = 'any',
    sliderSpec?: { min: number; max: number; step: number }
  ): { group: HTMLElement; input: HTMLInputElement; slider?: HTMLInputElement } {
    const id = this.nextFieldId('input');
    const group = el('div', { className: 'field-group' });
    const label = el('label', {
      className: 'field-label',
      text: labelText,
      attrs: { for: id },
    });
    const input = el('input', {
      className: 'field-input',
      attrs: { id, type: 'number', value, step },
    }) as HTMLInputElement;
    input.value = value;

    let slider: HTMLInputElement | undefined;
    if (sliderSpec) {
      slider = el('input', {
        className: 'sandbox-range',
        attrs: {
          type: 'range',
          min: String(sliderSpec.min),
          max: String(sliderSpec.max),
          step: String(sliderSpec.step),
          value,
          'aria-label': `${labelText} slider`,
        },
      }) as HTMLInputElement;
      slider.value = value;
      slider.addEventListener('input', () => {
        input.value = slider!.value;
        onInput(slider!.value);
      });
    }

    input.addEventListener('input', () => {
      if (slider) {
        const n = Number(input.value);
        if (Number.isFinite(n)) {
          // Dynamically widen range bounds if user types a valid value outside defaults so slider & input never disagree
          if (n > Number(slider.max)) slider.max = String(Math.ceil(n));
          if (n < Number(slider.min)) slider.min = String(Math.floor(n));
          slider.value = String(n);
        }
      }
      onInput(input.value);
    });

    group.appendChild(label);
    group.appendChild(input);
    if (slider) group.appendChild(slider);
    return { group, input, slider };
  }

  /** Builds the responsive live-chart dock header (sticky on mobile, side-by-side sticky on desktop). */
  private makeLiveVisualDock(
    lang: LangMode,
    titleText: string,
    extraRight?: HTMLElement
  ): { dock: HTMLElement; kpiStrip: HTMLElement; chartSlot: HTMLElement } {
    const dock = el('div', {
      className: 'sandbox-live-visual is-pinned',
      attrs: { 'data-live-visual': 'true' },
    });
    const bar = el('div', { className: 'live-dock-bar' });
    bar.appendChild(el('span', { className: 'live-dock-badge mono', text: titleText }));

    const rightControls = el('div', { className: 'live-dock-actions' });
    if (extraRight) rightControls.appendChild(extraRight);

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
    bar.appendChild(rightControls);

    const kpiStrip = el('div', { className: 'live-kpi-strip' });
    const chartSlot = el('div', { className: 'sandbox-chart-slot' });
    dock.appendChild(bar);
    dock.appendChild(kpiStrip);
    dock.appendChild(chartSlot);
    return { dock, kpiStrip, chartSlot };
  }

  private renderBsmSandbox(lang: LangMode): HTMLElement {
    const card = el('section', {
      className: 'card tool-card-wide has-live-visual',
      attrs: { 'data-sandbox': 'bsm' },
    });
    card.appendChild(
      el('h3', {
        className: 'kp-title',
        text: `4. ${pickLangText(
          lang,
          'Black-Scholes-Merton 欧式期权定价、Greeks、平价套利与曲线',
          'BSM Option Pricer, Greeks, Put-Call Parity & SVG Curve'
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
        })
      );

      const metrics = el('div', { className: 'metrics-grid' });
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
      })
    );
    form.appendChild(
      this.makeField(pickLangText(lang, '股息率 q (%)', 'Dividend Yield q (%)'), this.bsmState.qPct, (v) => {
        this.bsmState.qPct = v;
        updateOutput();
      })
    );
    form.appendChild(
      this.makeField(pickLangText(lang, '市场 Call 报价 (平价检测)', 'Market Call Quote (opt)'), this.bsmState.marketCall, (v) => {
        this.bsmState.marketCall = v;
        updateOutput();
      })
    );
    form.appendChild(
      this.makeField(pickLangText(lang, '市场 Put 报价 (平价检测)', 'Market Put Quote (opt)'), this.bsmState.marketPut, (v) => {
        this.bsmState.marketPut = v;
        updateOutput();
      })
    );

    const controlsCol = el('div', { className: 'sandbox-live-controls' });
    controlsCol.appendChild(form);
    controlsCol.appendChild(detailsSlot);

    const split = el('div', { className: 'sandbox-live-split' });
    split.appendChild(dock);
    split.appendChild(controlsCol);
    card.appendChild(split);

    updateOutput();
    return card;
  }

  private renderMarginSandbox(lang: LangMode): HTMLElement {
    const card = el('section', {
      className: 'card tool-card-wide has-live-visual',
      attrs: { 'data-sandbox': 'margin' },
    });
    card.appendChild(
      el('h3', {
        className: 'kp-title',
        text: `5. ${pickLangText(
          lang,
          '期货保证金逐日盯市与追保路径模拟器 (IM / MM / VM)',
          'Futures Margin Call Path Simulator (IM / MM / VM)'
        )}`,
      })
    );

    const { dock, kpiStrip, chartSlot } = this.makeLiveVisualDock(
      lang,
      pickUiText(lang, '实时保证金路径 · 改数即动', 'LIVE MARGIN PATH')
    );

    const detailsSlot = el('div', { className: 'sandbox-details-slot' });

    const parsePrices = (text: string): number[] => {
      const parts = text
        .split(/[\s,，]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      return parts.map((p) => Number(p));
    };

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
          text: `${pickUiText(lang, '补缴', 'Top-Up')} ${Math.round(d.totalTopUp).toLocaleString()}`,
        })
      );
      kpiStrip.appendChild(
        el('span', {
          className: 'live-kpi-chip mono',
          text: `${pickUiText(lang, '期末权益', 'Equity')} ${Math.round(d.finalEquity).toLocaleString()}`,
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

      const metrics = el('div', { className: 'metrics-grid' });
      metrics.appendChild(
        this.makeMetric(
          pickLangText(lang, '初始保证金 IM', 'Initial Margin IM'),
          d.initialMarginTotal.toLocaleString()
        )
      );
      metrics.appendChild(
        this.makeMetric(
          pickLangText(lang, '维持保证金 MM', 'Maint. Margin MM'),
          d.maintenanceMarginTotal.toLocaleString()
        )
      );
      metrics.appendChild(
        this.makeMetric(
          pickLangText(lang, '追保次数 / 累计补缴', 'Calls / Total Top-Up'),
          `${d.callCount} / ${Math.round(d.totalTopUp).toLocaleString()}`
        )
      );
      metrics.appendChild(
        this.makeMetric(
          pickLangText(lang, '期末账户权益', 'Final Equity'),
          Math.round(d.finalEquity).toLocaleString()
        )
      );
      detailsSlot.appendChild(metrics);

      const tableWrap = el('div', { className: 'table-scroll' });
      tableWrap.style.marginTop = '12px';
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
        tr.appendChild(el('td', { className: 'mono', text: Math.round(row.dailyPnl).toLocaleString() }));
        tr.appendChild(
          el('td', { className: 'mono', text: Math.round(row.equityBeforeCall).toLocaleString() })
        );
        tr.appendChild(
          el('td', {
            className: 'mono',
            text: row.marginCallTriggered
              ? `CALL +${Math.round(row.topUpRequired).toLocaleString()}`
              : '—',
          })
        );
        tr.appendChild(
          el('td', { className: 'mono', text: Math.round(row.equityAfterCall).toLocaleString() })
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
    const posGroup = this.makeSelect(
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
    const posSelect = posGroup.querySelector('select') as HTMLSelectElement;

    const pricesGroup = this.makeField(
      pickLangText(lang, '逐日结算价序列 (逗号分隔)', 'Daily Settlement Prices (comma-separated)'),
      this.marginState.pricesText,
      (v) => {
        this.marginState.pricesText = v;
        updateOutput();
      },
      'text'
    );
    pricesGroup.style.gridColumn = '1 / -1';
    const pricesInput = pricesGroup.querySelector('input') as HTMLInputElement;

    form.appendChild(entryCtrl.group);
    form.appendChild(posGroup);
    form.appendChild(imCtrl.group);
    form.appendChild(mmCtrl.group);
    form.appendChild(
      this.makeField(pickLangText(lang, '合约手数', 'Contracts'), this.marginState.contractCount, (v) => {
        this.marginState.contractCount = v;
        updateOutput();
      })
    );
    form.appendChild(
      this.makeField(pickLangText(lang, '合约乘数', 'Multiplier'), this.marginState.multiplier, (v) => {
        this.marginState.multiplier = v;
        updateOutput();
      })
    );
    form.appendChild(pricesGroup);

    // Scenario Presets — update inputs in place without blowing away scroll/DOM
    const presetRow = el('div', { className: 'filter-strip sandbox-presets' });
    for (const preset of MARGIN_PRESETS) {
      const btn = el('button', {
        className: 'pill-btn',
        text: pickLangText(lang, `情景: ${preset.zh}`, `Scenario: ${preset.en}`),
        attrs: { type: 'button' },
      });
      btn.addEventListener('click', () => {
        this.marginState.entryPrice = String(preset.entryPrice);
        this.marginState.direction = preset.direction;
        this.marginState.pricesText = preset.pricesText;
        entryCtrl.input.value = this.marginState.entryPrice;
        if (entryCtrl.slider) entryCtrl.slider.value = this.marginState.entryPrice;
        posSelect.value = preset.direction;
        pricesInput.value = preset.pricesText;
        updateOutput();
      });
      presetRow.appendChild(btn);
    }

    const controlsCol = el('div', { className: 'sandbox-live-controls' });
    controlsCol.appendChild(presetRow);
    controlsCol.appendChild(form);
    controlsCol.appendChild(detailsSlot);

    const split = el('div', { className: 'sandbox-live-split' });
    split.appendChild(dock);
    split.appendChild(controlsCol);
    card.appendChild(split);

    updateOutput();
    return card;
  }

  private renderBackupCard(lang: LangMode): HTMLElement {
    const card = el('section', { className: 'card tool-card-wide' });
    card.appendChild(
      el('h3', {
        className: 'kp-title',
        text: pickLangText(lang, '学习进度备份、迁移与重置 (Schema v2 JSON)', 'Progress Backup, Import & Reset (Schema v2 JSON)'),
      })
    );
    card.appendChild(
      el('p', {
        className: 'view-subtitle',
        text: pickLangText(
          lang,
          '所有 SM-2 记忆卡状态、测验作答、错题本与收藏均保存在本地 localStorage，可随时导出 JSON 备份或恢复。',
          'All SM-2 states, quiz history, wrong book, and bookmarks stay in localStorage. Export or import validated JSON anytime.'
        ),
      })
    );

    const btnRow = el('div', { className: 'kp-actions' });
    btnRow.style.marginTop = '10px';

    const exportBtn = el('button', {
      className: 'btn btn-primary btn-sm',
      text: pickLangText(lang, '导出 JSON 备份', 'Export Progress JSON'),
      attrs: { type: 'button', 'data-action': 'export-json' },
    });
    exportBtn.addEventListener('click', () => {
      const json = this.store.exportJson();
      this.importDraft = json;
      triggerBlobDownload(
        json,
        'application/json',
        `findeck-progress-${new Date().toISOString().slice(0, 10)}.json`
      );
      this.dataStatusMsg = {
        ok: true,
        text: pickLangText(lang, '已导出并填入下方预览框。', 'Exported JSON backup successfully.'),
      };
      if (this.activeContainer) {
        this.render(this.activeContainer);
      }
    });
    btnRow.appendChild(exportBtn);

    const importBtn = el('button', {
      className: 'btn btn-quant btn-sm',
      text: pickLangText(lang, '导入下方 JSON', 'Import JSON Below'),
      attrs: { type: 'button', 'data-action': 'import-json' },
    });

    const resetBtn = el('button', {
      className: 'btn btn-danger btn-sm',
      text: pickLangText(lang, '重置本地进度', 'Reset Progress'),
      attrs: { type: 'button', 'data-action': 'reset-progress' },
    });
    resetBtn.addEventListener('click', () => {
      this.dataStatusMsg = {
        ok: true,
        text: pickLangText(lang, '本地学习进度已重置。', 'Local learning progress has been reset.'),
      };
      this.store.resetAllProgress();
    });

    btnRow.appendChild(importBtn);
    btnRow.appendChild(resetBtn);
    card.appendChild(btnRow);

    const jsonAreaId = this.nextFieldId('backup-json');
    const jsonLabel = el('label', {
      className: 'sr-only',
      text: pickLangText(lang, '进度 JSON 备份内容', 'Progress JSON backup payload'),
      attrs: { for: jsonAreaId },
    });
    card.appendChild(jsonLabel);

    const textarea = el('textarea', {
      className: 'field-input',
      attrs: {
        id: jsonAreaId,
        rows: '4',
        'aria-label': pickLangText(lang, '进度 JSON 备份内容', 'Progress JSON backup payload'),
        placeholder: pickLangText(
          lang,
          '在此粘贴导出的 JSON 备份内容，然后点击「导入下方 JSON」...',
          'Paste exported JSON backup here, then click Import JSON Below...'
        ),
      },
    }) as HTMLTextAreaElement;
    textarea.style.marginTop = '10px';
    textarea.value = this.importDraft;
    textarea.addEventListener('input', () => {
      this.importDraft = textarea.value;
    });
    card.appendChild(textarea);

    importBtn.addEventListener('click', () => {
      const res = this.store.importJson(this.importDraft);
      if (res.ok) {
        this.dataStatusMsg = {
          ok: true,
          text: pickLangText(lang, '进度 JSON 校验通过并已成功导入！', 'Validated and imported progress JSON!'),
        };
      } else {
        this.dataStatusMsg = {
          ok: false,
          text: res.error,
        };
      }
      if (this.activeContainer) {
        this.render(this.activeContainer);
      }
    });

    if (this.dataStatusMsg) {
      const status = el('div', {
        className: this.dataStatusMsg.ok ? 'info-banner' : 'error-banner',
        text: this.dataStatusMsg.text,
      });
      status.style.marginTop = '8px';
      card.appendChild(status);
    }

    return card;
  }

  private renderComplianceFooter(lang: LangMode): HTMLElement {
    const footer = el('footer', { className: 'compliance-footer' });
    footer.appendChild(
      el('strong', {
        text: pickLangText(
          lang,
          'FinDeck · 双语金融与衍生品交互工作台 (PolyForm Noncommercial 1.0.0)',
          'FinDeck · Bilingual Quantitative Finance Workbench (PolyForm Noncommercial 1.0.0)'
        ),
      })
    );
    footer.appendChild(
      el('span', {
        text: pickLangText(
          lang,
          '离线与授权声明：本应用为 100% 纯前端零 API 离线架构，所有计算与 SM-2 数据仅保存在浏览器本地 localStorage，不依赖外部 CDN 或远程服务器。使用须以仓库内 PolyForm Noncommercial 1.0.0 协议全文为准；超出其许可范围的使用或定制授权，请通过 GitHub (QWERTY-1213) 另行书面约定。',
          'Offline & Licensing Notice: 100% zero-API offline client execution via localStorage with zero external CDNs. All use is governed by the full PolyForm Noncommercial License 1.0.0 in this repository; uses outside its permitted scope require separate written authorization via GitHub (QWERTY-1213).'
        ),
      })
    );
    return footer;
  }
}
