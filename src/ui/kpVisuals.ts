/**
 * Shared Knowledge-Point Visual Renderers (Interactive Diagrams + Logic Figures).
 *
 * Used by both NotesView (inline card or split-screen visual pane) and QuizView
 * (split-screen visual pane) so every course diagram renders identically with
 * zero code duplication and strict ZH / BI / EN parity.
 */

import { calcBsmOption } from '../core/finance';
import type { KnowledgeFigure, KnowledgePoint, LangMode } from '../data/types';
import {
  type AccountingEquationSessionState,
  createAccountingEquationSession,
  renderAccountingEquationParts,
} from './accountingEquation';
import { clearEl, createBiSpan, el, pickLangText, pickUiText } from './dom';
import {
  CCP_WATERFALL_LAYERS,
  renderBsmPayoffSvg,
  renderCcpWaterfallSvg,
  renderTermStructureSvg,
} from './svgCharts';

export interface KpVisualSession {
  termStoragePct: number;
  termConveniencePct: number;
  termSpot: number;
  bsmSigmaPct: number;
  bsmTenor: number;
  bsmOptionType: 'call' | 'put';
  selectedWaterfallLayer: string;
  acctEquationSession: AccountingEquationSessionState;
}

export function createKpVisualSession(): KpVisualSession {
  return {
    termStoragePct: 2.0,
    termConveniencePct: 5.5,
    termSpot: 100,
    bsmSigmaPct: 25,
    bsmTenor: 0.5,
    bsmOptionType: 'call',
    selectedWaterfallLayer: 'l1',
    acctEquationSession: createAccountingEquationSession(),
  };
}

/** Static logic figure (flow chain / cycle) rendered as accessible HTML nodes + arrows. */
export function renderLogicFigure(fig: KnowledgeFigure, lang: LangMode): HTMLElement {
  const panel = el('figure', { className: `diagram-panel logic-figure is-${fig.kind}` });
  panel.appendChild(
    el('strong', {
      className: 'logic-figure-title',
      text: `${fig.kind === 'cycle' ? '↻' : '→'} ${pickLangText(lang, fig.titleZh, fig.titleEn ?? '')}`,
    })
  );
  const chain = el('ol', { className: 'logic-figure-chain' });
  fig.nodesZh.forEach((nodeZh, idx) => {
    const li = el('li', { className: 'logic-figure-node' });
    li.appendChild(el('span', { className: 'logic-figure-step mono', text: String(idx + 1) }));
    li.appendChild(createBiSpan(lang, nodeZh, fig.nodesEn?.[idx] ?? ''));
    chain.appendChild(li);
  });
  if (fig.kind === 'cycle' && fig.nodesZh.length > 0) {
    const hasEnNodes = Boolean(fig.nodesEn && fig.nodesEn.length > 0);
    const back = el('li', {
      className: 'logic-figure-node is-return',
      attrs: { 'aria-hidden': 'true' },
    });
    back.appendChild(el('span', { className: 'logic-figure-step mono', text: '↺' }));
    back.appendChild(
      el('span', {
        text: pickUiText(
          lang,
          `回到「${fig.nodesZh[0]}」螺旋上升`,
          `Back to "${hasEnNodes ? fig.nodesEn![0] : fig.nodesZh[0]}" (spiral)`
        ),
      })
    );
    chain.appendChild(back);
  }
  panel.appendChild(chain);
  if (fig.captionZh) {
    const cap = el('figcaption', { className: 'logic-figure-caption' });
    cap.appendChild(createBiSpan(lang, fig.captionZh, fig.captionEn ?? ''));
    panel.appendChild(cap);
  }
  return panel;
}

export function renderEmbeddedDiagramParts(
  diagram: NonNullable<KnowledgePoint['diagram']>,
  lang: LangMode,
  session: KpVisualSession
): { visualEl: HTMLElement; controlsEl?: HTMLElement } {
  if (diagram === 'accounting-equation') {
    return renderAccountingEquationParts(lang, session.acctEquationSession);
  }

  const panel = el('div', { className: 'diagram-panel' });

  if (diagram === 'term-structure') {
    panel.appendChild(
      el('strong', {
        className: 'diagram-panel-title',
        text: pickLangText(
          lang,
          '交互图解 · 商品期货期限结构 (Contango vs Backwardation)',
          'Interactive Diagram · Commodity Futures Term Structure'
        ),
      })
    );

    const kpiStrip = el('div', { className: 'live-kpi-strip' });
    const chartSlot = el('div');
    const controlsCard = el('div', { className: 'diagram-controls-card' });
    const controls = el('div', { className: 'diagram-controls' });

    const yValSpan = el('span', { text: `${session.termConveniencePct.toFixed(1)}%` });
    const uValSpan = el('span', { text: `${session.termStoragePct.toFixed(1)}%` });

    const redraw = () => {
      const netCarry = 3.0 + session.termStoragePct - session.termConveniencePct;
      const f1y = session.termSpot * Math.exp(netCarry / 100);
      const regime =
        netCarry > 0.15
          ? pickUiText(lang, 'Contango 正向', 'Contango')
          : netCarry < -0.15
            ? pickUiText(lang, 'Backwardation 反向', 'Backwardation')
            : pickUiText(lang, 'Flat 持平', 'Flat');
      clearEl(kpiStrip);
      kpiStrip.appendChild(
        el('span', {
          className: 'live-kpi-chip mono',
          text: `${pickUiText(lang, '形态', 'Curve')} ${regime}`,
        })
      );
      kpiStrip.appendChild(
        el('span', {
          className: 'live-kpi-chip mono',
          text: `r+u−y = ${netCarry >= 0 ? '+' : ''}${netCarry.toFixed(1)}%`,
        })
      );
      kpiStrip.appendChild(
        el('span', { className: 'live-kpi-chip mono', text: `F(1Y) = ${f1y.toFixed(2)}` })
      );

      clearEl(chartSlot);
      chartSlot.appendChild(
        renderTermStructureSvg({
          spot: session.termSpot,
          rPct: 3.0,
          storagePct: session.termStoragePct,
          conveniencePct: session.termConveniencePct,
          lang,
        })
      );
    };

    const yInput = el('input', {
      attrs: {
        type: 'range',
        min: '0',
        max: '15',
        step: '0.5',
        value: String(session.termConveniencePct),
        'aria-label': 'Convenience yield y (%)',
      },
    }) as HTMLInputElement;
    yInput.addEventListener('input', () => {
      session.termConveniencePct = Number(yInput.value);
      yValSpan.textContent = `${session.termConveniencePct.toFixed(1)}%`;
      redraw();
    });

    const uInput = el('input', {
      attrs: {
        type: 'range',
        min: '0',
        max: '10',
        step: '0.5',
        value: String(session.termStoragePct),
        'aria-label': 'Storage cost u (%)',
      },
    }) as HTMLInputElement;
    uInput.addEventListener('input', () => {
      session.termStoragePct = Number(uInput.value);
      uValSpan.textContent = `${session.termStoragePct.toFixed(1)}%`;
      redraw();
    });

    const yLabel = el('label', { className: 'slider-label' });
    yLabel.appendChild(document.createTextNode('y (Convenience): '));
    yLabel.appendChild(yInput);
    yLabel.appendChild(yValSpan);

    const uLabel = el('label', { className: 'slider-label' });
    uLabel.appendChild(document.createTextNode('u (Storage): '));
    uLabel.appendChild(uInput);
    uLabel.appendChild(uValSpan);

    controls.appendChild(yLabel);
    controls.appendChild(uLabel);
    controlsCard.appendChild(controls);
    panel.appendChild(kpiStrip);
    panel.appendChild(chartSlot);
    redraw();
    return { visualEl: panel, controlsEl: controlsCard };
  }

  if (diagram === 'ccp-waterfall') {
    panel.appendChild(
      el('strong', {
        className: 'diagram-panel-title',
        text: pickLangText(
          lang,
          '交互图解 · CCP 四层违约瀑布 (点击各层查看吸收顺序)',
          'Interactive Diagram · CCP 4-Layer Default Waterfall (Click Layers)'
        ),
      })
    );

    const chartSlot = el('div');
    const controlsCard = el('div', { className: 'diagram-controls-card' });
    const detailBox = el('div', { className: 'info-banner' });

    const redraw = () => {
      clearEl(chartSlot);
      const svg = renderCcpWaterfallSvg(session.selectedWaterfallLayer, lang, (layerId) => {
        session.selectedWaterfallLayer = layerId;
        redraw();
      });
      chartSlot.appendChild(svg);

      const activeLayer =
        CCP_WATERFALL_LAYERS.find((l) => l.id === session.selectedWaterfallLayer) ??
        CCP_WATERFALL_LAYERS[0];
      clearEl(detailBox);
      detailBox.appendChild(createBiSpan(lang, activeLayer.detailZh, activeLayer.detailEn));
    };

    redraw();
    panel.appendChild(chartSlot);
    controlsCard.appendChild(detailBox);
    return { visualEl: panel, controlsEl: controlsCard };
  }

  // diagram === 'bsm-payoff'
  panel.appendChild(
    el('strong', {
      className: 'diagram-panel-title',
      text: pickLangText(
        lang,
        '交互图解 · BSM 欧式期权现值曲线 vs 到期损益',
        'Interactive Diagram · BSM Option Value Curve vs Expiry Payoff'
      ),
    })
  );

  const kpiStrip = el('div', { className: 'live-kpi-strip' });
  const chartSlot = el('div');
  const controlsCard = el('div', { className: 'diagram-controls-card' });
  const controls = el('div', { className: 'diagram-controls' });

  const tValSpan = el('span', { text: `${session.bsmTenor.toFixed(2)}Y` });
  const sigValSpan = el('span', { text: `${session.bsmSigmaPct.toFixed(0)}%` });

  const redraw = () => {
    clearEl(chartSlot);
    clearEl(kpiStrip);
    const res = calcBsmOption({
      S: 100,
      K: 100,
      rPct: 4,
      qPct: 0,
      sigmaPct: session.bsmSigmaPct,
      T: session.bsmTenor,
    });
    if (res.ok) {
      const d = res.data;
      const price = session.bsmOptionType === 'call' ? d.callPrice : d.putPrice;
      const delta = session.bsmOptionType === 'call' ? d.callDelta : d.putDelta;
      kpiStrip.appendChild(
        el('span', {
          className: 'live-kpi-chip mono',
          text: `${session.bsmOptionType === 'call' ? 'Call' : 'Put'} ${price.toFixed(2)}`,
        })
      );
      kpiStrip.appendChild(
        el('span', { className: 'live-kpi-chip mono', text: `Δ ${delta.toFixed(3)}` })
      );
      kpiStrip.appendChild(
        el('span', { className: 'live-kpi-chip mono', text: `Vega ${d.vega.toFixed(3)}` })
      );
      chartSlot.appendChild(
        renderBsmPayoffSvg({
          curve: d.curve,
          spot: 100,
          strike: 100,
          optionType: session.bsmOptionType,
          lang,
          currentValue: price,
        })
      );
    }
  };

  const callPutSeg = el('div', { className: 'segmented' });
  const callBtn = el('button', {
    className: `seg-btn${session.bsmOptionType === 'call' ? ' active' : ''}`,
    text: 'Call',
    attrs: { type: 'button' },
  });
  const putBtn = el('button', {
    className: `seg-btn${session.bsmOptionType === 'put' ? ' active' : ''}`,
    text: 'Put',
    attrs: { type: 'button' },
  });
  callBtn.addEventListener('click', () => {
    session.bsmOptionType = 'call';
    callBtn.classList.add('active');
    putBtn.classList.remove('active');
    redraw();
  });
  putBtn.addEventListener('click', () => {
    session.bsmOptionType = 'put';
    putBtn.classList.add('active');
    callBtn.classList.remove('active');
    redraw();
  });
  callPutSeg.appendChild(callBtn);
  callPutSeg.appendChild(putBtn);
  controls.appendChild(callPutSeg);

  const tInput = el('input', {
    attrs: {
      type: 'range',
      min: '0',
      max: '2',
      step: '0.1',
      value: String(session.bsmTenor),
      'aria-label': 'Tenor T (years)',
    },
  }) as HTMLInputElement;
  tInput.addEventListener('input', () => {
    session.bsmTenor = Number(tInput.value);
    tValSpan.textContent = `${session.bsmTenor.toFixed(2)}Y`;
    redraw();
  });
  const tLabel = el('label', { className: 'slider-label' });
  tLabel.appendChild(document.createTextNode('T: '));
  tLabel.appendChild(tInput);
  tLabel.appendChild(tValSpan);
  controls.appendChild(tLabel);

  const sigInput = el('input', {
    attrs: {
      type: 'range',
      min: '5',
      max: '60',
      step: '5',
      value: String(session.bsmSigmaPct),
      'aria-label': 'Volatility sigma (%)',
    },
  }) as HTMLInputElement;
  sigInput.addEventListener('input', () => {
    session.bsmSigmaPct = Number(sigInput.value);
    sigValSpan.textContent = `${session.bsmSigmaPct.toFixed(0)}%`;
    redraw();
  });
  const sigLabel = el('label', { className: 'slider-label' });
  sigLabel.appendChild(document.createTextNode('σ: '));
  sigLabel.appendChild(sigInput);
  sigLabel.appendChild(sigValSpan);
  controls.appendChild(sigLabel);

  controlsCard.appendChild(controls);
  panel.appendChild(kpiStrip);
  panel.appendChild(chartSlot);
  redraw();
  return { visualEl: panel, controlsEl: controlsCard };
}
