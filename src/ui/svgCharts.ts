import type { BankRecResult, ProfitSolvencyResult, ReclassResult } from '../core/accounting';
import type { BsmCurvePoint, MarginDayRow } from '../core/finance';
import { computeProgressPercent } from '../core/progress';
import type { LangMode } from '../data/types';
import { pickLangText, pickUiText, svgEl } from './dom';

export interface MasteryRingOptions {
  masteredCards: number;
  learningCards: number;
  totalCards: number;
  quizCorrect: number;
  quizWrong?: number;
  quizTotal: number;
  lang?: LangMode;
}

function safeNonNegInt(value: number | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : 0;
}

export function renderMasteryRingSvg(opts: MasteryRingOptions): SVGSVGElement {
  const size = 56;
  const cx = 28;
  const cy = 28;
  const r = 22.5;
  const strokeWidth = 5.5;
  const circumference = 2 * Math.PI * r;

  const totalCards = safeNonNegInt(opts.totalCards);
  const quizTotal = safeNonNegInt(opts.quizTotal);
  const rawTotal = totalCards + quizTotal;
  const totalUnits = Math.max(1, rawTotal);

  const rawMastered = safeNonNegInt(opts.masteredCards) + safeNonNegInt(opts.quizCorrect);
  const rawInProgress = safeNonNegInt(opts.learningCards) + safeNonNegInt(opts.quizWrong);
  const masteredUnits = Math.min(rawTotal, rawMastered);
  const inProgressUnits = Math.min(Math.max(0, rawTotal - masteredUnits), rawInProgress);
  const completedUnits = masteredUnits + inProgressUnits;

  const completedRatio = rawTotal > 0 ? Math.min(1, completedUnits / totalUnits) : 0;
  const masteredRatio = rawTotal > 0 ? Math.min(completedRatio, masteredUnits / totalUnits) : 0;
  const pct = computeProgressPercent(completedUnits, rawTotal);
  const lang = opts.lang ?? 'en';

  const svg = svgEl('svg', {
    viewBox: `0 0 ${size} ${size}`,
    width: size,
    height: size,
    role: 'img',
    'aria-label': pickUiText(
      lang,
      `学习进度 ${pct}%（掌握/答对 ${masteredUnits}，学习中/待复盘 ${inProgressUnits}，共 ${rawTotal} 项）`,
      `Progress ${pct}% (${masteredUnits} mastered, ${inProgressUnits} in progress of ${rawTotal})`
    ),
  });

  svg.appendChild(
    svgEl('circle', {
      cx,
      cy,
      r,
      fill: 'none',
      stroke: 'var(--rule-strong)',
      'stroke-width': strokeWidth,
    })
  );

  const hasMixedArcs = inProgressUnits > 0 && masteredRatio > 0;

  if (inProgressUnits > 0 && completedRatio > masteredRatio) {
    const isFull = completedRatio >= 1;
    const completedLen = circumference * completedRatio;
    const amberAttrs: Record<string, string | number> = {
      cx,
      cy,
      r,
      fill: 'none',
      stroke: 'var(--warn)',
      'stroke-width': strokeWidth,
    };
    if (!isFull) {
      amberAttrs['stroke-dasharray'] = `${completedLen.toFixed(2)} ${circumference.toFixed(2)}`;
      amberAttrs.transform = `rotate(-90 ${cx} ${cy})`;
      amberAttrs['stroke-linecap'] = hasMixedArcs ? 'butt' : 'round';
    }
    svg.appendChild(svgEl('circle', amberAttrs));
  }

  if (masteredRatio > 0) {
    const isFull = masteredRatio >= 1;
    const masteredLen = circumference * masteredRatio;
    const greenAttrs: Record<string, string | number> = {
      cx,
      cy,
      r,
      fill: 'none',
      stroke: 'var(--ok)',
      'stroke-width': strokeWidth,
    };
    if (!isFull) {
      greenAttrs['stroke-dasharray'] = `${masteredLen.toFixed(2)} ${circumference.toFixed(2)}`;
      greenAttrs.transform = `rotate(-90 ${cx} ${cy})`;
      greenAttrs['stroke-linecap'] = hasMixedArcs ? 'butt' : 'round';
    }
    svg.appendChild(svgEl('circle', greenAttrs));
  }

  svg.appendChild(
    svgEl(
      'text',
      {
        x: cx,
        y: cy,
        'text-anchor': 'middle',
        'dominant-baseline': 'central',
        fill: 'var(--ink)',
        'font-family': 'var(--font-mono)',
        'font-size': pct >= 100 ? 11.5 : 12.5,
        'font-weight': 700,
      },
      `${pct}%`
    )
  );

  return svg;
}

export interface TermStructureOptions {
  spot: number;
  rPct: number;
  storagePct: number;
  conveniencePct: number;
  lang: LangMode;
}

export function renderTermStructureSvg(opts: TermStructureOptions): SVGSVGElement {
  const w = 520;
  const h = 216;
  const padL = 52;
  const padR = 24;
  const padT = 32;
  const padB = 34;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const r = opts.rPct / 100;
  const u = opts.storagePct / 100;
  const y = opts.conveniencePct / 100;
  const netCarry = r + u - y;

  const tenors = [0, 0.25, 0.5, 0.75, 1, 1.5, 2];
  const points = tenors.map((t) => ({
    t,
    f: opts.spot * Math.exp(netCarry * t),
  }));

  const vals = points.map((p) => p.f).concat([opts.spot * 0.88, opts.spot * 1.15]);
  const minY = Math.min(...vals);
  const maxY = Math.max(...vals);
  const spanY = Math.max(1e-6, maxY - minY);

  const mapX = (t: number) => padL + (t / 2) * plotW;
  const mapY = (val: number) => padT + plotH - ((val - minY) / spanY) * plotH;

  const svg = svgEl('svg', {
    viewBox: `0 0 ${w} ${h}`,
    class: 'svg-chart',
    role: 'img',
    'aria-label': 'Commodity Futures Term Structure Curve',
  });

  const spotY = mapY(opts.spot);
  svg.appendChild(
    svgEl('line', {
      x1: padL,
      y1: spotY.toFixed(1),
      x2: w - padR,
      y2: spotY.toFixed(1),
      stroke: 'var(--muted)',
      'stroke-dasharray': '4 4',
      'stroke-width': 1.2,
    })
  );

  svg.appendChild(
    svgEl(
      'text',
      {
        x: padL + 4,
        y: spotY - 5,
        fill: 'var(--muted)',
        'font-family': 'var(--font-mono)',
        'font-size': 10,
      },
      `S0 = ${opts.spot.toFixed(1)}`
    )
  );

  // Axes
  svg.appendChild(
    svgEl('line', {
      x1: padL,
      y1: padT,
      x2: padL,
      y2: h - padB,
      stroke: 'var(--rule-strong)',
      'stroke-width': 1.2,
    })
  );
  svg.appendChild(
    svgEl('line', {
      x1: padL,
      y1: h - padB,
      x2: w - padR,
      y2: h - padB,
      stroke: 'var(--rule-strong)',
      'stroke-width': 1.2,
    })
  );

  const isContango = netCarry >= 0;
  const curveColor = isContango ? 'var(--quant)' : 'var(--accent)';
  const pathD = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${mapX(p.t).toFixed(1)} ${mapY(p.f).toFixed(1)}`)
    .join(' ');

  svg.appendChild(
    svgEl('path', {
      d: pathD,
      fill: 'none',
      stroke: curveColor,
      'stroke-width': 2.8,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    })
  );

  for (const p of points) {
    svg.appendChild(
      svgEl('circle', {
        cx: mapX(p.t).toFixed(1),
        cy: mapY(p.f).toFixed(1),
        r: 3.8,
        fill: curveColor,
      })
    );
  }

  for (const t of [0, 0.5, 1, 1.5, 2]) {
    svg.appendChild(
      svgEl(
        'text',
        {
          x: mapX(t).toFixed(1),
          y: h - padB + 16,
          'text-anchor': 'middle',
          fill: 'var(--muted)',
          'font-family': 'var(--font-mono)',
          'font-size': 10,
        },
        `${t}Y`
      )
    );
  }

  const regimeLabel =
    Math.abs(netCarry) < 1e-4
      ? pickLangText(opts.lang, '平水', 'Flat')
      : isContango
        ? pickLangText(opts.lang, '正向 Contango', 'Contango')
        : pickLangText(opts.lang, '反向 Backwardation', 'Backwardation');

  const signStr = Math.abs(netCarry) < 1e-4 ? 'r+u = y' : isContango ? 'r+u > y' : 'y > r+u';

  svg.appendChild(
    svgEl(
      'text',
      {
        x: w - padR,
        y: 18,
        'text-anchor': 'end',
        fill: curveColor,
        'font-family': 'var(--font-mono)',
        'font-size': 10.5,
        'font-weight': 700,
      },
      `${regimeLabel} (${signStr}) | F(2Y)=${points[points.length - 1].f.toFixed(2)}`
    )
  );

  return svg;
}

export interface BsmPayoffSvgOptions {
  curve: BsmCurvePoint[];
  spot: number;
  strike: number;
  optionType: 'call' | 'put';
  lang: LangMode;
  currentValue?: number;
}

export function renderBsmPayoffSvg(opts: BsmPayoffSvgOptions): SVGSVGElement {
  const w = 540;
  const h = 246;
  const padL = 52;
  const padR = 24;
  const padT = 44;
  const padB = 34;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const minS = opts.curve[0]?.spot ?? opts.strike * 0.5;
  const maxS = opts.curve[opts.curve.length - 1]?.spot ?? opts.strike * 1.5;
  const spanS = Math.max(1e-6, maxS - minS);

  const yVals = opts.curve.flatMap((pt) =>
    opts.optionType === 'call' ? [pt.intrinsicCall, pt.bsmCall] : [pt.intrinsicPut, pt.bsmPut]
  );
  const hasCurrentVal =
    typeof opts.currentValue === 'number' && Number.isFinite(opts.currentValue) && opts.currentValue >= 0;
  if (hasCurrentVal && opts.spot >= minS && opts.spot <= maxS) {
    yVals.push(opts.currentValue!);
  }
  const maxV = Math.max(1, ...yVals);

  const mapX = (s: number) => padL + ((s - minS) / spanS) * plotW;
  const mapY = (v: number) => padT + plotH - (v / maxV) * plotH;

  const svg = svgEl('svg', {
    viewBox: `0 0 ${w} ${h}`,
    class: 'svg-chart',
    role: 'img',
    'aria-label': 'BSM Option Value vs Expiry Payoff SVG',
  });

  // Grid & axes
  svg.appendChild(
    svgEl('line', {
      x1: padL,
      y1: padT,
      x2: padL,
      y2: h - padB,
      stroke: 'var(--rule-strong)',
      'stroke-width': 1.2,
    })
  );
  svg.appendChild(
    svgEl('line', {
      x1: padL,
      y1: h - padB,
      x2: w - padR,
      y2: h - padB,
      stroke: 'var(--rule-strong)',
      'stroke-width': 1.2,
    })
  );

  // Strike K marker
  const kX = mapX(opts.strike);
  svg.appendChild(
    svgEl('line', {
      x1: kX.toFixed(1),
      y1: padT,
      x2: kX.toFixed(1),
      y2: h - padB,
      stroke: 'var(--muted)',
      'stroke-dasharray': '3 3',
      'stroke-width': 1,
    })
  );
  svg.appendChild(
    svgEl(
      'text',
      {
        x: kX.toFixed(1),
        y: h - padB + 15,
        'text-anchor': 'middle',
        fill: 'var(--muted)',
        'font-family': 'var(--font-mono)',
        'font-size': 10,
      },
      `K=${opts.strike.toFixed(1)}`
    )
  );

  const intrinsicD = opts.curve
    .map((pt, i) => {
      const val = opts.optionType === 'call' ? pt.intrinsicCall : pt.intrinsicPut;
      return `${i === 0 ? 'M' : 'L'} ${mapX(pt.spot).toFixed(1)} ${mapY(val).toFixed(1)}`;
    })
    .join(' ');

  const bsmD = opts.curve
    .map((pt, i) => {
      const val = opts.optionType === 'call' ? pt.bsmCall : pt.bsmPut;
      return `${i === 0 ? 'M' : 'L'} ${mapX(pt.spot).toFixed(1)} ${mapY(val).toFixed(1)}`;
    })
    .join(' ');

  svg.appendChild(
    svgEl('path', {
      d: intrinsicD,
      fill: 'none',
      stroke: 'var(--muted)',
      'stroke-dasharray': '6 4',
      'stroke-width': 2,
    })
  );

  svg.appendChild(
    svgEl('path', {
      d: bsmD,
      fill: 'none',
      stroke: 'var(--quant)',
      'stroke-width': 2.8,
      'stroke-linecap': 'round',
    })
  );

  // Spot S marker (placed below legend row so it never collides; shows edge badge if S leaves [minS, maxS])
  const spotFinite = Number.isFinite(opts.spot);
  const fmtSpot = (s: number) => (Math.abs(s) >= 10_000 ? s.toFixed(0) : s.toFixed(1));
  if (spotFinite && opts.spot >= minS && opts.spot <= maxS) {
    const sX = mapX(opts.spot);
    const sText = `S=${fmtSpot(opts.spot)}`;
    const halfLabelW = Math.max(28, sText.length * 3.4);
    const labelX = Math.min(Math.max(sX, padL + halfLabelW), w - padR - halfLabelW);
    svg.appendChild(
      svgEl('line', {
        x1: sX.toFixed(1),
        y1: 38,
        x2: sX.toFixed(1),
        y2: h - padB,
        stroke: 'var(--accent)',
        'stroke-dasharray': '2 3',
        'stroke-width': 1.2,
      })
    );
    svg.appendChild(
      svgEl(
        'text',
        {
          x: labelX.toFixed(1),
          y: 33,
          'text-anchor': 'middle',
          fill: 'var(--accent)',
          'font-family': 'var(--font-mono)',
          'font-size': 10,
          'font-weight': 700,
        },
        sText
      )
    );

    let spotVal: number | null = hasCurrentVal ? opts.currentValue! : null;
    if (spotVal === null && opts.curve.length >= 2) {
      for (let i = 0; i < opts.curve.length - 1; i += 1) {
        const a = opts.curve[i];
        const b = opts.curve[i + 1];
        if (opts.spot >= a.spot && opts.spot <= b.spot && b.spot > a.spot) {
          const ratio = (opts.spot - a.spot) / (b.spot - a.spot);
          const va = opts.optionType === 'call' ? a.bsmCall : a.bsmPut;
          const vb = opts.optionType === 'call' ? b.bsmCall : b.bsmPut;
          spotVal = va + ratio * (vb - va);
          break;
        }
      }
    }
    if (spotVal !== null && Number.isFinite(spotVal)) {
      svg.appendChild(
        svgEl('circle', {
          cx: sX.toFixed(1),
          cy: mapY(spotVal).toFixed(1),
          r: 4.2,
          fill: 'var(--accent)',
          stroke: 'var(--card)',
          'stroke-width': 1.5,
        })
      );
    }
  } else if (spotFinite) {
    const isRight = opts.spot > maxS;
    const edgeX = isRight ? w - padR : padL;
    svg.appendChild(
      svgEl('line', {
        x1: edgeX.toFixed(1),
        y1: 38,
        x2: edgeX.toFixed(1),
        y2: h - padB,
        stroke: 'var(--accent)',
        'stroke-dasharray': '2 3',
        'stroke-width': 1.4,
      })
    );
    svg.appendChild(
      svgEl(
        'text',
        {
          x: (isRight ? w - padR : padL + 2).toFixed(1),
          y: 33,
          'text-anchor': isRight ? 'end' : 'start',
          fill: 'var(--accent)',
          'font-family': 'var(--font-mono)',
          'font-size': 10,
          'font-weight': 700,
        },
        isRight ? `S=${fmtSpot(opts.spot)} →` : `← S=${fmtSpot(opts.spot)}`
      )
    );
  }

  // Legend (row 1 at y=15, well clear of S=... at y=33)
  const legendLabel =
    opts.optionType === 'call'
      ? `—— BSM Call   -- ${pickLangText(opts.lang, '到期收益', 'Expiry')}`
      : `—— BSM Put   -- ${pickLangText(opts.lang, '到期收益', 'Expiry')}`;

  svg.appendChild(
    svgEl(
      'text',
      {
        x: w - padR,
        y: 15,
        'text-anchor': 'end',
        fill: 'var(--quant)',
        'font-family': 'var(--font-mono)',
        'font-size': 10,
        'font-weight': 700,
      },
      legendLabel
    )
  );

  svg.appendChild(
    svgEl(
      'text',
      {
        x: padL - 6,
        y: padT + 6,
        'text-anchor': 'end',
        fill: 'var(--muted)',
        'font-family': 'var(--font-mono)',
        'font-size': 10,
      },
      maxV.toFixed(1)
    )
  );

  return svg;
}

export interface MarginPathSvgOptions {
  initialMarginTotal: number;
  maintenanceMarginTotal: number;
  rows: MarginDayRow[];
  lang: LangMode;
}

export function renderMarginPathSvg(opts: MarginPathSvgOptions): SVGSVGElement {
  const w = 540;
  const h = 220;
  const padL = 62;
  const padR = 24;
  const padT = 28;
  const padB = 34;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const series = [
    { day: 0, eq: opts.initialMarginTotal, call: false },
    ...opts.rows.map((r) => ({ day: r.day, eq: r.equityBeforeCall, call: r.marginCallTriggered })),
  ];

  const allVals = series
    .map((s) => s.eq)
    .concat([opts.initialMarginTotal, opts.maintenanceMarginTotal]);
  const minV = Math.min(0, ...allVals) * 0.95;
  const maxV = Math.max(...allVals) * 1.1;
  const spanV = Math.max(1, maxV - minV);
  const maxDay = Math.max(1, series[series.length - 1].day);

  const mapX = (d: number) => padL + (d / maxDay) * plotW;
  const mapY = (v: number) => padT + plotH - ((v - minV) / spanV) * plotH;

  const svg = svgEl('svg', {
    viewBox: `0 0 ${w} ${h}`,
    class: 'svg-chart',
    role: 'img',
    'aria-label': 'Futures Margin Equity Path SVG',
  });

  // IM line
  const imY = mapY(opts.initialMarginTotal);
  svg.appendChild(
    svgEl('line', {
      x1: padL,
      y1: imY.toFixed(1),
      x2: w - padR,
      y2: imY.toFixed(1),
      stroke: 'var(--ok)',
      'stroke-dasharray': '5 4',
      'stroke-width': 1.4,
    })
  );
  svg.appendChild(
    svgEl(
      'text',
      {
        x: padL + 4,
        y: imY - 4,
        fill: 'var(--ok)',
        'font-family': 'var(--font-mono)',
        'font-size': 10,
      },
      `IM ${Math.round(opts.initialMarginTotal).toLocaleString()}`
    )
  );

  // MM line
  const mmY = mapY(opts.maintenanceMarginTotal);
  svg.appendChild(
    svgEl('line', {
      x1: padL,
      y1: mmY.toFixed(1),
      x2: w - padR,
      y2: mmY.toFixed(1),
      stroke: 'var(--danger)',
      'stroke-dasharray': '4 3',
      'stroke-width': 1.4,
    })
  );
  svg.appendChild(
    svgEl(
      'text',
      {
        x: padL + 4,
        y: mmY + 12,
        fill: 'var(--danger)',
        'font-family': 'var(--font-mono)',
        'font-size': 10,
      },
      `MM ${Math.round(opts.maintenanceMarginTotal).toLocaleString()}`
    )
  );

  // Axes
  svg.appendChild(
    svgEl('line', {
      x1: padL,
      y1: padT,
      x2: padL,
      y2: h - padB,
      stroke: 'var(--rule-strong)',
      'stroke-width': 1.2,
    })
  );
  svg.appendChild(
    svgEl('line', {
      x1: padL,
      y1: h - padB,
      x2: w - padR,
      y2: h - padB,
      stroke: 'var(--rule-strong)',
      'stroke-width': 1.2,
    })
  );

  const pathD = series
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${mapX(pt.day).toFixed(1)} ${mapY(pt.eq).toFixed(1)}`)
    .join(' ');

  svg.appendChild(
    svgEl('path', {
      d: pathD,
      fill: 'none',
      stroke: 'var(--quant)',
      'stroke-width': 2.6,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    })
  );

  for (const pt of series) {
    svg.appendChild(
      svgEl('circle', {
        cx: mapX(pt.day).toFixed(1),
        cy: mapY(pt.eq).toFixed(1),
        r: pt.call ? 5.2 : 3.6,
        fill: pt.call ? 'var(--danger)' : 'var(--quant)',
        stroke: 'var(--card)',
        'stroke-width': 1.2,
      })
    );
    svg.appendChild(
      svgEl(
        'text',
        {
          x: mapX(pt.day).toFixed(1),
          y: h - padB + 15,
          'text-anchor': 'middle',
          fill: 'var(--muted)',
          'font-family': 'var(--font-mono)',
          'font-size': 10,
        },
        `D${pt.day}`
      )
    );
  }

  svg.appendChild(
    svgEl(
      'text',
      {
        x: w - padR,
        y: 16,
        'text-anchor': 'end',
        fill: 'var(--ink-2)',
        'font-family': 'var(--font-mono)',
        'font-size': 10,
      },
      pickLangText(opts.lang, '红点 = 触发追保 (补足至IM)', 'Red dot = Margin Call (Top up to IM)')
    )
  );

  return svg;
}

export interface CcpWaterfallLayer {
  id: string;
  labelZh: string;
  labelEn: string;
  detailZh: string;
  detailEn: string;
  color: string;
}

export const CCP_WATERFALL_LAYERS: readonly CcpWaterfallLayer[] = [
  {
    id: 'l1',
    labelZh: 'L1 · 违约会员初始保证金 (IM)',
    labelEn: 'L1 · Defaulter Initial Margin (IM)',
    detailZh: '第一道防线（Defaulter-Pays）：违约清算会员自身缴纳的初始保证金与额外抵押品，首先吸收平仓损失。',
    detailEn: 'First line (Defaulter-Pays): Initial margin posted by the defaulting clearing member absorbs close-out losses first.',
    color: 'var(--quant)',
  },
  {
    id: 'l2',
    labelZh: 'L2 · 违约会员违约基金 (DF)',
    labelEn: 'L2 · Defaulter Default Fund (DF)',
    detailZh: '第二道防线：若违约方 IM 不足，继续动用违约会员自身在共担违约基金中的出资份额。',
    detailEn: 'Second line: Depletes the defaulting member’s own contribution to the mutualized Default Fund.',
    color: 'var(--warn)',
  },
  {
    id: 'l3',
    labelZh: 'L3 · CCP 自有资本 (SITG)',
    labelEn: 'L3 · CCP Skin-in-the-Game',
    detailZh: '道德风险约束层：CCP 自有资本先于非违约会员共同违约金承担损失，确保 CCP 审慎设定保证金与准入标准。',
    detailEn: 'Incentive alignment layer: CCP capital tranche absorbed before mutualized survivors’ DF to prevent lax margining.',
    color: 'var(--accent)',
  },
  {
    id: 'l4',
    labelZh: 'L4 · 非违约方共同基金与追缴',
    labelEn: 'L4 · Survivors DF & Assessments',
    detailZh: '损失互助层（Survivors-Pay）：按比例分摊尾部极端损失，并配合补充追缴（Assessment）与 VM 折减/撕毁（Tear-up）。',
    detailEn: 'Mutualized tail absorption (Survivors-Pay): Pro-rata survivors’ DF plus capped assessment powers / VMGH / tear-up.',
    color: 'var(--danger)',
  },
];

export function renderCcpWaterfallSvg(
  selectedLayerId: string,
  lang: LangMode,
  onSelectLayer: (layerId: string) => void
): SVGSVGElement {
  const w = 520;
  const h = 232;
  const svg = svgEl('svg', {
    viewBox: `0 0 ${w} ${h}`,
    class: 'svg-chart',
    role: 'img',
    'aria-label': 'CCP 4-Layer Default Waterfall SVG',
  });

  // Explicit VM Exclusion Callout Banner inside diagram
  svg.appendChild(
    svgEl('rect', {
      x: 16,
      y: 12,
      width: w - 32,
      height: 30,
      rx: 6,
      fill: 'var(--warn-soft)',
      stroke: 'var(--warn)',
      'stroke-width': 1.2,
    })
  );
  svg.appendChild(
    svgEl(
      'text',
      {
        x: w / 2,
        y: 31,
        'text-anchor': 'middle',
        fill: 'var(--warn)',
        'font-family': 'var(--font-mono)',
        'font-size': 10,
        'font-weight': 700,
      },
      `⚠ ${pickLangText(
        lang,
        'VM 为每日盯市现金流，非预缴违约瀑布层',
        'VM is daily MTM pass-through (NOT in waterfall)'
      )}`
    )
  );

  CCP_WATERFALL_LAYERS.forEach((layer, idx) => {
    const y = 54 + idx * 42;
    const width = 468 - idx * 24;
    const x = (w - width) / 2;
    const isSelected = layer.id === selectedLayerId;

    const group = svgEl('g', {
      style: 'cursor: pointer;',
      tabindex: '0',
      role: 'button',
      'aria-label': pickLangText(lang, layer.labelZh, layer.labelEn),
    });

    group.appendChild(
      svgEl('rect', {
        x,
        y,
        width,
        height: 34,
        rx: 6,
        fill: isSelected ? layer.color : 'var(--card-soft)',
        stroke: layer.color,
        'stroke-width': isSelected ? 2.4 : 1.5,
      })
    );

    group.appendChild(
      svgEl(
        'text',
        {
          x: w / 2,
          y: y + 21,
          'text-anchor': 'middle',
          fill: isSelected ? 'var(--accent-ink)' : 'var(--ink)',
          'font-family': 'var(--font-sans)',
          'font-size': 11,
          'font-weight': 700,
        },
        pickLangText(lang, layer.labelZh, layer.labelEn)
      )
    );

    group.addEventListener('click', () => onSelectLayer(layer.id));
    group.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onSelectLayer(layer.id);
      }
    });

    svg.appendChild(group);
  });

  return svg;
}

/* ==========================================================================
   Accounting Sandbox Live SVG Visualizers (Warm Editorial Tokens)
   ========================================================================== */

function fmtCompactNum(n: number): string {
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (abs >= 1000) {
    return `${sign}${Math.round(abs).toLocaleString('en-US')}`;
  }
  return `${sign}${Number(abs.toFixed(2))}`;
}

export function renderBankRecBridgeSvg(opts: {
  result: BankRecResult;
  bankReceiptsNotBook: number;
  bankPaymentsNotBook: number;
  bookReceiptsNotBank: number;
  bookPaymentsNotBank: number;
  lang: LangMode;
}): SVGSVGElement {
  const { result: d, lang } = opts;
  const w = 540;
  const h = 236;
  const svg = svgEl('svg', {
    viewBox: `0 0 ${w} ${h}`,
    class: 'svg-chart',
    role: 'img',
    'aria-label': `Bank Reconciliation: Adjusted Book ${d.adjustedBookBalance}, Adjusted Bank ${d.adjustedBankBalance}`,
  });

  const statusColor = d.isBalanced ? 'var(--ok)' : 'var(--danger)';
  const statusText = d.isBalanced
    ? pickUiText(
        lang,
        `双方实有数一致 · ${fmtCompactNum(d.adjustedBookBalance)} ✓`,
        `RECONCILED · ${fmtCompactNum(d.adjustedBookBalance)} ✓`
      )
    : pickUiText(
        lang,
        `存在差额 Δ = ${fmtCompactNum(d.difference)}（排查漏项或记账错）`,
        `UNBALANCED Δ = ${fmtCompactNum(d.difference)} (Check errors)`
      );

  // Header status banner
  svg.appendChild(
    svgEl('rect', {
      x: 16,
      y: 10,
      width: w - 32,
      height: 28,
      rx: 6,
      fill: d.isBalanced ? 'var(--ok-soft, var(--card-soft))' : 'var(--warn-soft)',
      stroke: statusColor,
      'stroke-width': 1.2,
    })
  );
  svg.appendChild(
    svgEl(
      'text',
      {
        x: w / 2,
        y: 28,
        'text-anchor': 'middle',
        fill: statusColor,
        'font-family': 'var(--font-mono)',
        'font-size': 11,
        'font-weight': 700,
      },
      statusText
    )
  );

  // Left card: Company Book Side | Right card: Bank Statement Side
  const colW = 224;
  const leftX = 20;
  const rightX = w - 20 - colW;
  const topY = 50;
  const rowH = 34;

  const drawSide = (
    x: number,
    heading: string,
    startVal: number,
    addLabel: string,
    addVal: number,
    subLabel: string,
    subVal: number,
    endVal: number,
    accentColor: string
  ) => {
    svg.appendChild(
      svgEl('rect', {
        x,
        y: topY,
        width: colW,
        height: 166,
        rx: 8,
        fill: 'var(--card-soft)',
        stroke: 'var(--rule-strong)',
        'stroke-width': 1,
      })
    );
    svg.appendChild(
      svgEl(
        'text',
        {
          x: x + 12,
          y: topY + 20,
          fill: 'var(--ink)',
          'font-family': 'var(--font-sans)',
          'font-size': 11.5,
          'font-weight': 700,
        },
        heading
      )
    );
    svg.appendChild(
      svgEl('line', {
        x1: x + 10,
        y1: topY + 28,
        x2: x + colW - 10,
        y2: topY + 28,
        stroke: 'var(--rule)',
        'stroke-width': 1,
      })
    );

    const rows: Array<{ label: string; val: string; color: string }> = [
      {
        label: pickUiText(lang, '未调前余额', 'Unadjusted'),
        val: fmtCompactNum(startVal),
        color: 'var(--ink)',
      },
      { label: `+ ${addLabel}`, val: `+${fmtCompactNum(addVal)}`, color: 'var(--ok)' },
      { label: `− ${subLabel}`, val: `−${fmtCompactNum(subVal)}`, color: 'var(--warn)' },
    ];

    rows.forEach((r, idx) => {
      const ry = topY + 48 + idx * rowH;
      svg.appendChild(
        svgEl(
          'text',
          {
            x: x + 12,
            y: ry,
            fill: 'var(--muted)',
            'font-family': 'var(--font-sans)',
            'font-size': 10.5,
          },
          r.label
        )
      );
      svg.appendChild(
        svgEl(
          'text',
          {
            x: x + colW - 12,
            y: ry,
            'text-anchor': 'end',
            fill: r.color,
            'font-family': 'var(--font-mono)',
            'font-size': 11,
            'font-weight': 700,
          },
          r.val
        )
      );
    });

    // Final adjusted pill
    const endY = topY + 130;
    svg.appendChild(
      svgEl('rect', {
        x: x + 10,
        y: endY,
        width: colW - 20,
        height: 28,
        rx: 6,
        fill: 'var(--card)',
        stroke: accentColor,
        'stroke-width': 1.6,
      })
    );
    svg.appendChild(
      svgEl(
        'text',
        {
          x: x + 18,
          y: endY + 18,
          fill: 'var(--ink-2)',
          'font-family': 'var(--font-sans)',
          'font-size': 10.5,
          'font-weight': 600,
        },
        pickUiText(lang, '调节后余额', 'Adjusted')
      )
    );
    svg.appendChild(
      svgEl(
        'text',
        {
          x: x + colW - 18,
          y: endY + 18,
          'text-anchor': 'end',
          fill: accentColor,
          'font-family': 'var(--font-mono)',
          'font-size': 12,
          'font-weight': 700,
        },
        fmtCompactNum(endVal)
      )
    );
  };

  drawSide(
    leftX,
    pickUiText(lang, '企业银行存款日记账', 'Company Cash Book'),
    d.bookBalance,
    pickUiText(lang, '银收企未收', 'Bank Cr'),
    opts.bankReceiptsNotBook,
    pickUiText(lang, '银付企未付', 'Bank Dr'),
    opts.bankPaymentsNotBook,
    d.adjustedBookBalance,
    d.isBalanced ? 'var(--ok)' : 'var(--quant)'
  );

  drawSide(
    rightX,
    pickUiText(lang, '银行对账单', 'Bank Statement'),
    d.bankStatementBalance,
    pickUiText(lang, '企收银未收', 'Deposits in Transit'),
    opts.bookReceiptsNotBank,
    pickUiText(lang, '企付银未付', 'Outstanding Checks'),
    opts.bookPaymentsNotBank,
    d.adjustedBankBalance,
    d.isBalanced ? 'var(--ok)' : 'var(--accent)'
  );

  // Center bridge connector between both adjusted boxes
  const midY = topY + 144;
  svg.appendChild(
    svgEl('line', {
      x1: leftX + colW,
      y1: midY,
      x2: rightX,
      y2: midY,
      stroke: statusColor,
      'stroke-width': 2,
      'stroke-dasharray': d.isBalanced ? 'none' : '4 3',
    })
  );
  svg.appendChild(
    svgEl('circle', {
      cx: w / 2,
      cy: midY,
      r: 13,
      fill: 'var(--card)',
      stroke: statusColor,
      'stroke-width': 1.8,
    })
  );
  svg.appendChild(
    svgEl(
      'text',
      {
        x: w / 2,
        y: midY + 4,
        'text-anchor': 'middle',
        fill: statusColor,
        'font-family': 'var(--font-mono)',
        'font-size': 13,
        'font-weight': 700,
      },
      d.isBalanced ? '=' : '≠'
    )
  );

  return svg;
}

export function renderReclassFlowSvg(opts: {
  result: ReclassResult;
  lang: LangMode;
}): SVGSVGElement {
  const { result: d, lang } = opts;
  const w = 540;
  const h = 240;
  const svg = svgEl('svg', {
    viewBox: `0 0 ${w} ${h}`,
    class: 'svg-chart',
    role: 'img',
    'aria-label': `Reclassification: AR ${d.bsAccountsReceivable}, Prepay ${d.bsPrepayments}, Advances ${d.bsAdvancesFromCustomers}, AP ${d.bsAccountsPayable}`,
  });

  // Top rule legend
  svg.appendChild(
    svgEl(
      'text',
      {
        x: 16,
        y: 20,
        fill: 'var(--quant)',
        'font-family': 'var(--font-mono)',
        'font-size': 10.5,
        'font-weight': 700,
      },
      pickUiText(lang, '● 借方余额 → 资产项（扣坏账准备）', '● Debit Balances → Assets (Net of Allowance)')
    )
  );
  svg.appendChild(
    svgEl(
      'text',
      {
        x: w - 16,
        y: 20,
        'text-anchor': 'end',
        fill: 'var(--accent)',
        'font-family': 'var(--font-mono)',
        'font-size': 10.5,
        'font-weight': 700,
      },
      pickUiText(lang, '● 贷方余额 → 负债项（不扣坏账）', '● Credit Balances → Liabilities (No Allowance)')
    )
  );

  // Left: Subsidiary source accounts (2 pairs)
  const srcX = 16;
  const srcW = 168;
  const dstX = 292;
  const dstW = 232;

  const drawSrcBox = (y: number, title: string, sub: string) => {
    svg.appendChild(
      svgEl('rect', {
        x: srcX,
        y,
        width: srcW,
        height: 40,
        rx: 6,
        fill: 'var(--card-soft)',
        stroke: 'var(--rule-strong)',
        'stroke-width': 1,
      })
    );
    svg.appendChild(
      svgEl(
        'text',
        {
          x: srcX + 10,
          y: y + 17,
          fill: 'var(--ink)',
          'font-family': 'var(--font-sans)',
          'font-size': 11,
          'font-weight': 700,
        },
        title
      )
    );
    svg.appendChild(
      svgEl(
        'text',
        {
          x: srcX + 10,
          y: y + 32,
          fill: 'var(--muted)',
          'font-family': 'var(--font-mono)',
          'font-size': 9.5,
        },
        sub
      )
    );
  };

  drawSrcBox(
    36,
    pickUiText(lang, '两收明细账户', 'Receivable Group'),
    pickUiText(lang, '应收账款 + 预收账款', 'AR + Adv. from Cust.')
  );
  drawSrcBox(
    144,
    pickUiText(lang, '两付明细账户', 'Payable Group'),
    pickUiText(lang, '应付账款 + 预付账款', 'AP + Prepayments')
  );

  // Destination Balance Sheet boxes
  const targets = [
    {
      y: 34,
      side: 'asset',
      title: pickUiText(lang, '应收账款（资产）', 'Accounts Receivable'),
      val: fmtCompactNum(d.bsAccountsReceivable),
      note:
        d.arBadDebt > 0
          ? pickUiText(lang, `已扣坏账 −${fmtCompactNum(d.arBadDebt)}`, `Net −${fmtCompactNum(d.arBadDebt)}`)
          : pickUiText(lang, '借方合计', 'Debit total'),
      fromY: 48,
    },
    {
      y: 84,
      side: 'liab',
      title: pickUiText(lang, '预收款项（负债）', 'Advances (Liability)'),
      val: fmtCompactNum(d.bsAdvancesFromCustomers),
      note: pickUiText(lang, '不扣坏账准备', 'No allowance deducted'),
      fromY: 64,
    },
    {
      y: 138,
      side: 'asset',
      title: pickUiText(lang, '预付款项（资产）', 'Prepayments (Asset)'),
      val: fmtCompactNum(d.bsPrepayments),
      note:
        d.prepayBadDebt > 0
          ? pickUiText(lang, `已扣坏账 −${fmtCompactNum(d.prepayBadDebt)}`, `Net −${fmtCompactNum(d.prepayBadDebt)}`)
          : pickUiText(lang, '应付借 + 预付借', 'AP Dr + Prepay Dr'),
      fromY: 156,
    },
    {
      y: 188,
      side: 'liab',
      title: pickUiText(lang, '应付账款（负债）', 'Accounts Payable'),
      val: fmtCompactNum(d.bsAccountsPayable),
      note: pickUiText(lang, '应付贷 + 预付贷', 'AP Cr + Prepay Cr'),
      fromY: 172,
    },
  ];

  for (const t of targets) {
    const color = t.side === 'asset' ? 'var(--quant)' : 'var(--accent)';
    const cy = t.y + 20;
    const x1 = srcX + srcW;
    const x2 = dstX;
    const midX = (x1 + x2) / 2;

    svg.appendChild(
      svgEl('path', {
        d: `M ${x1} ${t.fromY} C ${midX} ${t.fromY}, ${midX} ${cy}, ${x2} ${cy}`,
        fill: 'none',
        stroke: color,
        'stroke-width': 2,
        opacity: '0.85',
      })
    );
    svg.appendChild(
      svgEl('circle', {
        cx: x2,
        cy,
        r: 3.2,
        fill: color,
      })
    );

    svg.appendChild(
      svgEl('rect', {
        x: dstX,
        y: t.y,
        width: dstW,
        height: 40,
        rx: 6,
        fill: 'var(--card)',
        stroke: color,
        'stroke-width': 1.4,
      })
    );
    svg.appendChild(
      svgEl(
        'text',
        {
          x: dstX + 10,
          y: t.y + 16,
          fill: 'var(--ink)',
          'font-family': 'var(--font-sans)',
          'font-size': 10.5,
          'font-weight': 700,
        },
        t.title
      )
    );
    svg.appendChild(
      svgEl(
        'text',
        {
          x: dstX + 10,
          y: t.y + 32,
          fill: 'var(--muted)',
          'font-family': 'var(--font-mono)',
          'font-size': 9.2,
        },
        t.note
      )
    );
    svg.appendChild(
      svgEl(
        'text',
        {
          x: dstX + dstW - 10,
          y: t.y + 24,
          'text-anchor': 'end',
          fill: color,
          'font-family': 'var(--font-mono)',
          'font-size': 12.5,
          'font-weight': 700,
        },
        t.val
      )
    );
  }

  return svg;
}

export function renderProfitQualitySvg(opts: {
  result: ProfitSolvencyResult;
  lang: LangMode;
}): SVGSVGElement {
  const { result: d, lang } = opts;
  const w = 540;
  const h = 258;
  const svg = svgEl('svg', {
    viewBox: `0 0 ${w} ${h}`,
    class: 'svg-chart',
    role: 'img',
    'aria-label': `Profit Quality & Solvency: Core ${d.coreOperatingProfit.toFixed(1)}, Operating ${d.operatingProfit.toFixed(1)}, PBT ${d.profitBeforeTax.toFixed(1)}, Net ${d.netProfit.toFixed(1)}`,
  });

  // Section 1: Profit Ladder (top half)
  svg.appendChild(
    svgEl(
      'text',
      {
        x: 16,
        y: 20,
        fill: 'var(--ink)',
        'font-family': 'var(--font-sans)',
        'font-size': 11,
        'font-weight': 700,
      },
      pickUiText(lang, '多步式利润阶梯（剔除偶发项透视）', 'Multi-Step Profit Ladder (Core vs Total)')
    )
  );

  const bars = [
    {
      label: pickUiText(lang, '主业经营利润', 'Core Operating'),
      val: d.coreOperatingProfit,
      color: d.coreOperatingProfit >= 0 ? 'var(--quant)' : 'var(--danger)',
    },
    {
      label: pickUiText(lang, '营业利润', 'Operating Profit'),
      val: d.operatingProfit,
      color:
        d.earningsGrade === 'investment-heavy'
          ? 'var(--warn)'
          : d.operatingProfit >= 0
            ? 'var(--ok)'
            : 'var(--danger)',
    },
    {
      label: pickUiText(lang, '利润总额', 'Profit Before Tax'),
      val: d.profitBeforeTax,
      color:
        d.earningsGrade === 'non-op-heavy'
          ? 'var(--warn)'
          : d.profitBeforeTax >= 0
            ? 'var(--accent)'
            : 'var(--danger)',
    },
    {
      label: pickUiText(lang, '净利润', 'Net Profit'),
      val: d.netProfit,
      color: d.netProfit >= 0 ? 'var(--ink-2)' : 'var(--danger)',
    },
  ];

  const labelW = 114;
  const plotLeft = 16 + labelW;
  const plotRight = w - 76;
  const plotW = plotRight - plotLeft;
  const maxAbs = Math.max(10, ...bars.map((b) => Math.abs(b.val)));
  const hasNeg = bars.some((b) => b.val < 0);
  const zeroX = hasNeg ? plotLeft + plotW * 0.35 : plotLeft;
  const posScale = (plotRight - zeroX) / maxAbs;
  const negScale = hasNeg ? (zeroX - plotLeft) / maxAbs : posScale;

  // Zero axis line
  svg.appendChild(
    svgEl('line', {
      x1: zeroX.toFixed(1),
      y1: 28,
      x2: zeroX.toFixed(1),
      y2: 138,
      stroke: 'var(--rule-strong)',
      'stroke-width': 1.2,
    })
  );

  bars.forEach((b, idx) => {
    const y = 32 + idx * 26;
    svg.appendChild(
      svgEl(
        'text',
        {
          x: plotLeft - 8,
          y: y + 14,
          'text-anchor': 'end',
          fill: 'var(--ink-2)',
          'font-family': 'var(--font-sans)',
          'font-size': 10.5,
        },
        b.label
      )
    );
    const barW = Math.max(2, Math.abs(b.val) * (b.val >= 0 ? posScale : negScale));
    const bx = b.val >= 0 ? zeroX : zeroX - barW;
    svg.appendChild(
      svgEl('rect', {
        x: bx.toFixed(1),
        y,
        width: barW.toFixed(1),
        height: 18,
        rx: 4,
        fill: b.color,
        opacity: '0.88',
      })
    );
    svg.appendChild(
      svgEl(
        'text',
        {
          x: w - 16,
          y: y + 13,
          'text-anchor': 'end',
          fill: b.color,
          'font-family': 'var(--font-mono)',
          'font-size': 10.5,
          'font-weight': 700,
        },
        b.val.toFixed(1)
      )
    );
  });

  // Divider between profit ladder and solvency gauges
  svg.appendChild(
    svgEl('line', {
      x1: 16,
      y1: 150,
      x2: w - 16,
      y2: 150,
      stroke: 'var(--rule)',
      'stroke-width': 1,
    })
  );

  // Section 2: Solvency Ratio Gauges (bottom half)
  svg.appendChild(
    svgEl(
      'text',
      {
        x: 16,
        y: 168,
        fill: 'var(--ink)',
        'font-family': 'var(--font-sans)',
        'font-size': 11,
        'font-weight': 700,
      },
      pickUiText(lang, '短期偿债三层检验（虚线 = 1.0x 底线）', 'Short-Term Solvency Gauges (Dashed = 1.0x)')
    )
  );

  const ratios = [
    { label: pickUiText(lang, '流动比率', 'Current Ratio'), val: d.currentRatio },
    { label: pickUiText(lang, '速动比率', 'Quick Ratio'), val: d.quickRatio },
    { label: pickUiText(lang, '现金比率', 'Cash Ratio'), val: d.cashRatio },
  ];
  const maxRatio = Math.max(2.5, ...ratios.map((r) => r.val ?? 0));
  const refX = plotLeft + (1.0 / maxRatio) * plotW;

  svg.appendChild(
    svgEl('line', {
      x1: refX.toFixed(1),
      y1: 174,
      x2: refX.toFixed(1),
      y2: 248,
      stroke: 'var(--accent)',
      'stroke-dasharray': '3 3',
      'stroke-width': 1.2,
    })
  );

  ratios.forEach((r, idx) => {
    const y = 178 + idx * 23;
    svg.appendChild(
      svgEl(
        'text',
        {
          x: plotLeft - 8,
          y: y + 12,
          'text-anchor': 'end',
          fill: 'var(--ink-2)',
          'font-family': 'var(--font-sans)',
          'font-size': 10.5,
        },
        r.label
      )
    );
    svg.appendChild(
      svgEl('rect', {
        x: plotLeft,
        y,
        width: plotW,
        height: 15,
        rx: 4,
        fill: 'var(--card-soft)',
        stroke: 'var(--rule)',
        'stroke-width': 1,
      })
    );
    if (r.val !== null) {
      const rw = Math.min(plotW, Math.max(2, (r.val / maxRatio) * plotW));
      const col =
        idx === 0
          ? r.val < 1
            ? 'var(--danger)'
            : r.val >= 1.5
              ? 'var(--ok)'
              : 'var(--warn)'
          : r.val >= 1
            ? 'var(--quant)'
            : 'var(--muted)';
      svg.appendChild(
        svgEl('rect', {
          x: plotLeft,
          y,
          width: rw.toFixed(1),
          height: 15,
          rx: 4,
          fill: col,
          opacity: '0.86',
        })
      );
      svg.appendChild(
        svgEl(
          'text',
          {
            x: w - 16,
            y: y + 12,
            'text-anchor': 'end',
            fill: col,
            'font-family': 'var(--font-mono)',
            'font-size': 10.5,
            'font-weight': 700,
          },
          `${r.val.toFixed(2)}x`
        )
      );
    } else {
      svg.appendChild(
        svgEl(
          'text',
          {
            x: w - 16,
            y: y + 12,
            'text-anchor': 'end',
            fill: 'var(--muted)',
            'font-family': 'var(--font-mono)',
            'font-size': 10,
          },
          'N/A'
        )
      );
    }
  });

  return svg;
}
