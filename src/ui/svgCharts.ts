import type { BsmCurvePoint, MarginDayRow } from '../core/finance';
import type { LangMode } from '../data/types';
import { pickLangText, svgEl } from './dom';

export interface MasteryRingOptions {
  masteredCards: number;
  learningCards: number;
  totalCards: number;
  quizCorrect: number;
  quizTotal: number;
}

export function renderMasteryRingSvg(opts: MasteryRingOptions): SVGSVGElement {
  const size = 84;
  const cx = 42;
  const cy = 42;
  const r = 33;
  const circumference = 2 * Math.PI * r;

  const totalUnits = Math.max(1, opts.totalCards + opts.quizTotal);
  const masteredUnits = opts.masteredCards + opts.quizCorrect;
  const learningUnits = opts.learningCards;

  const masteredRatio = Math.min(1, masteredUnits / totalUnits);
  const learningRatio = Math.min(1 - masteredRatio, learningUnits / totalUnits);
  const pct = Math.round(masteredRatio * 100);

  const svg = svgEl('svg', {
    viewBox: `0 0 ${size} ${size}`,
    width: size,
    height: size,
    role: 'img',
    'aria-label': `Mastery ${pct}%`,
  });

  svg.appendChild(
    svgEl('circle', {
      cx,
      cy,
      r,
      fill: 'none',
      stroke: 'var(--rule-strong)',
      'stroke-width': 7,
    })
  );

  if (learningRatio > 0) {
    const learningLen = circumference * (masteredRatio + learningRatio);
    svg.appendChild(
      svgEl('circle', {
        cx,
        cy,
        r,
        fill: 'none',
        stroke: 'var(--warn)',
        'stroke-width': 7,
        'stroke-dasharray': `${learningLen.toFixed(2)} ${circumference.toFixed(2)}`,
        transform: `rotate(-90 ${cx} ${cy})`,
        'stroke-linecap': 'round',
      })
    );
  }

  if (masteredRatio > 0) {
    const masteredLen = circumference * masteredRatio;
    svg.appendChild(
      svgEl('circle', {
        cx,
        cy,
        r,
        fill: 'none',
        stroke: 'var(--ok)',
        'stroke-width': 7,
        'stroke-dasharray': `${masteredLen.toFixed(2)} ${circumference.toFixed(2)}`,
        transform: `rotate(-90 ${cx} ${cy})`,
        'stroke-linecap': 'round',
      })
    );
  }

  svg.appendChild(
    svgEl(
      'text',
      {
        x: cx,
        y: cy + 5,
        'text-anchor': 'middle',
        fill: 'var(--ink)',
        'font-family': 'var(--font-mono)',
        'font-size': 15,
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

  // Spot S marker (if inside plot range) — placed below legend row so it never collides
  if (opts.spot >= minS && opts.spot <= maxS) {
    const sX = mapX(opts.spot);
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
          x: sX.toFixed(1),
          y: 33,
          'text-anchor': 'middle',
          fill: 'var(--accent)',
          'font-family': 'var(--font-mono)',
          'font-size': 10,
          'font-weight': 700,
        },
        `S=${opts.spot.toFixed(1)}`
      )
    );
  }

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
