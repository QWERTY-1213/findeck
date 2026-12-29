import {
  calcBsmOption,
} from '../../core/finance';
import { KNOWLEDGE_POINTS } from '../../data/knowledgePoints';
import { MODULES, SPINE_NODES } from '../../data/modules';
import type { KnowledgePoint, LangMode, ModuleId } from '../../data/types';
import {
  clearEl,
  createBiSpan,
  el,
  pickLangText,
  pulseHighlight,
} from '../dom';
import type { AppStore } from '../store';
import {
  CCP_WATERFALL_LAYERS,
  renderBsmPayoffSvg,
  renderCcpWaterfallSvg,
  renderTermStructureSvg,
} from '../svgCharts';

export class NotesView {
  private termStoragePct = 2.0;
  private termConveniencePct = 5.5;
  private termSpot = 100;
  private bsmSigmaPct = 25;
  private bsmTenor = 0.5;
  private bsmOptionType: 'call' | 'put' = 'call';
  private selectedWaterfallLayer = 'l1';

  constructor(private readonly store: AppStore) {}

  render(container: HTMLElement): void {
    clearEl(container);
    const ui = this.store.getUi();
    const progress = this.store.getProgress();
    const lang = progress.lang;
    const bookmarks = new Set(progress.bookmarkedKpIds);

    // Header
    const header = el('div', { className: 'view-header' });
    const titleWrap = el('div');
    titleWrap.appendChild(
      el('h2', {
        className: 'view-title',
        text: pickLangText(lang, '逻辑主线与知识精讲', 'Logic Spine & Knowledge Workbench'),
      })
    );
    titleWrap.appendChild(
      el('p', {
        className: 'view-subtitle',
        text: pickLangText(
          lang,
          '4阶宏观逻辑 → 6大核心模块 → 12个高频知识点 · 含对比矩阵、避坑清单与交互图解',
          '4-Stage Spine → 6 Core Modules → 12 Structured Knowledge Points with Pitfalls & Interactive SVG Diagrams'
        ),
      })
    );
    header.appendChild(titleWrap);
    container.appendChild(header);

    // 4-Stage Macro Spine
    const spineSection = el('section', {
      className: 'spine-section',
      attrs: { 'aria-label': 'Macro Logic Spine' },
    });
    const spineGrid = el('div', { className: 'spine-grid' });
    for (const node of SPINE_NODES) {
      const active = ui.notesModFilter === node.mod;
      const btn = el('button', {
        className: `spine-node-btn${active ? ' active' : ''}`,
        attrs: { type: 'button', 'data-spine-mod': node.mod },
      });
      btn.appendChild(el('span', { className: 'spine-step', text: node.step }));
      btn.appendChild(
        el('span', {
          className: 'spine-title',
          text: pickLangText(lang, node.titleZh, node.titleEn),
        })
      );
      btn.appendChild(
        el('span', {
          className: 'spine-sub',
          text: pickLangText(lang, node.subtitleZh, node.subtitleEn),
        })
      );
      btn.addEventListener('click', () => {
        const nextMod = ui.notesModFilter === node.mod ? 'all' : node.mod;
        this.store.setNotesFilter(nextMod, ui.notesBookmarksOnly);
      });
      spineGrid.appendChild(btn);
    }
    spineSection.appendChild(spineGrid);
    container.appendChild(spineSection);

    // Module Filter Strip
    const filterStrip = el('div', { className: 'filter-strip' });
    const addFilterPill = (label: string, mod: ModuleId | 'all') => {
      const active = ui.notesModFilter === mod && !ui.notesBookmarksOnly;
      const pill = el('button', {
        className: `pill-btn${active ? ' active' : ''}`,
        text: label,
        attrs: { type: 'button' },
      });
      pill.addEventListener('click', () => {
        this.store.setNotesFilter(mod, false);
      });
      filterStrip.appendChild(pill);
    };

    addFilterPill(
      pickLangText(lang, `全部 (${KNOWLEDGE_POINTS.length})`, `All (${KNOWLEDGE_POINTS.length})`),
      'all'
    );
    for (const m of MODULES) {
      addFilterPill(`${m.code} · ${pickLangText(lang, m.titleZh, m.titleEn)}`, m.id);
    }

    const bmPill = el('button', {
      className: `pill-btn${ui.notesBookmarksOnly ? ' active' : ''}`,
      text: `★ ${pickLangText(lang, '收藏', 'Bookmarks')} (${bookmarks.size})`,
      attrs: { type: 'button' },
    });
    bmPill.addEventListener('click', () => {
      this.store.setNotesFilter(ui.notesModFilter, !ui.notesBookmarksOnly);
    });
    filterStrip.appendChild(bmPill);
    container.appendChild(filterStrip);

    // Filtered Knowledge Points
    const filtered = KNOWLEDGE_POINTS.filter((kp) => {
      if (ui.notesModFilter !== 'all' && kp.mod !== ui.notesModFilter) return false;
      if (ui.notesBookmarksOnly && !bookmarks.has(kp.id)) return false;
      return true;
    });

    if (filtered.length === 0) {
      const empty = el('div', { className: 'card' });
      empty.appendChild(
        el('p', {
          text: pickLangText(
            lang,
            '当前筛选条件下暂无知识点，可切换至全部模块查看。',
            'No knowledge points match the current filter.'
          ),
        })
      );
      const resetBtn = el('button', {
        className: 'btn btn-primary btn-sm',
        text: pickLangText(lang, '显示全部知识点', 'Show All Knowledge Points'),
        attrs: { type: 'button' },
      });
      resetBtn.addEventListener('click', () => this.store.setNotesFilter('all', false));
      empty.appendChild(resetBtn);
      container.appendChild(empty);
      return;
    }

    const grid = el('div', { className: 'kp-grid' });
    let highlightTarget: HTMLElement | null = null;

    for (const kp of filtered) {
      const card = this.renderKpCard(kp, lang, bookmarks.has(kp.id));
      if (ui.highlightedKpId === kp.id) {
        highlightTarget = card;
      }
      grid.appendChild(card);
    }
    container.appendChild(grid);

    if (highlightTarget) {
      const target = highlightTarget;
      this.store.clearHighlightedKp();
      window.requestAnimationFrame(() => {
        target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        pulseHighlight(target);
      });
    }
  }

  private renderKpCard(kp: KnowledgePoint, lang: LangMode, isBookmarked: boolean): HTMLElement {
    const card = el('article', {
      className: 'card kp-card',
      attrs: { id: kp.id, 'data-kp-id': kp.id },
    });

    // Head
    const head = el('div', { className: 'kp-head' });
    const titleBox = el('div');
    titleBox.appendChild(
      el('span', {
        className: 'kp-mod-tag',
        text: `${kp.anchor} · ${pickLangText(lang, kp.modLabelZh, kp.modLabelEn)}`,
      })
    );
    const h3 = el('h3', { className: 'kp-title' });
    if (lang === 'bi') {
      h3.textContent = kp.titleZh;
      titleBox.appendChild(h3);
      titleBox.appendChild(el('p', { className: 'kp-title-sub', text: kp.titleEn }));
    } else {
      h3.textContent = lang === 'zh' ? kp.titleZh : kp.titleEn;
      titleBox.appendChild(h3);
    }
    head.appendChild(titleBox);

    const bmBtn = el('button', {
      className: `btn btn-sm${isBookmarked ? ' btn-primary' : ''}`,
      text: isBookmarked ? '★' : '☆',
      attrs: {
        type: 'button',
        'aria-label': pickLangText(lang, '收藏知识点', 'Bookmark knowledge point'),
        title: pickLangText(lang, '收藏知识点', 'Bookmark knowledge point'),
      },
    });
    bmBtn.addEventListener('click', () => this.store.toggleBookmarkKp(kp.id));
    head.appendChild(bmBtn);
    card.appendChild(head);

    // Core Essence
    const essence = el('div', { className: 'callout-essence' });
    essence.appendChild(
      el('span', {
        className: 'callout-label',
        text: pickLangText(lang, '核心本质', 'Core Essence'),
      })
    );
    essence.appendChild(createBiSpan(lang, kp.essenceZh, kp.essenceEn));
    card.appendChild(essence);

    // Comparison Matrix Table
    const tableWrap = el('div', { className: 'table-scroll' });
    const table = el('table', { className: 'broadsheet-table' });
    const thead = el('thead');
    const headRow = el('tr');
    const colCount = Math.max(kp.headersZh.length, kp.headersEn.length);
    for (let i = 0; i < colCount; i += 1) {
      const th = el('th');
      th.appendChild(createBiSpan(lang, kp.headersZh[i] ?? '', kp.headersEn[i] ?? ''));
      headRow.appendChild(th);
    }
    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = el('tbody');
    for (const row of kp.rows) {
      const tr = el('tr');
      for (let i = 0; i < colCount; i += 1) {
        const td = el('td');
        td.appendChild(createBiSpan(lang, row.zh[i] ?? '', row.en[i] ?? ''));
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    tableWrap.appendChild(table);
    card.appendChild(tableWrap);

    // Formula
    if (kp.formula.trim()) {
      const formulaBox = el('pre', { className: 'formula-box', text: kp.formula });
      card.appendChild(formulaBox);
    }

    // Embedded Interactive Diagram
    if (kp.diagram) {
      card.appendChild(this.renderEmbeddedDiagram(kp.diagram, lang));
    }

    // Exam Pitfall
    const pitfall = el('div', { className: 'callout-pitfall' });
    pitfall.appendChild(
      el('span', {
        className: 'callout-label',
        text: pickLangText(lang, '高频误区', 'Exam Pitfall'),
      })
    );
    pitfall.appendChild(createBiSpan(lang, kp.pitfallZh, kp.pitfallEn));
    card.appendChild(pitfall);

    // Actions
    const actions = el('div', { className: 'kp-actions' });
    const toCards = el('button', {
      className: 'btn btn-sm btn-quant',
      text: `→ ${pickLangText(lang, '刷本模块记忆卡', 'Module Flashcards')}`,
      attrs: { type: 'button' },
    });
    toCards.addEventListener('click', () => this.store.jumpToModuleCards(kp.mod));
    actions.appendChild(toCards);

    const toQuiz = el('button', {
      className: 'btn btn-sm',
      text: `→ ${pickLangText(lang, '测本模块选择题', 'Module Quiz')}`,
      attrs: { type: 'button' },
    });
    toQuiz.addEventListener('click', () => this.store.jumpToModuleQuiz(kp.mod));
    actions.appendChild(toQuiz);
    card.appendChild(actions);

    return card;
  }

  private renderEmbeddedDiagram(
    diagram: NonNullable<KnowledgePoint['diagram']>,
    lang: LangMode
  ): HTMLElement {
    const panel = el('div', { className: 'diagram-panel' });

    if (diagram === 'term-structure') {
      panel.appendChild(
        el('strong', {
          text: pickLangText(
            lang,
            '交互图解 · 商品期货期限结构 (Contango vs Backwardation)',
            'Interactive Diagram · Commodity Futures Term Structure'
          ),
        })
      );

      const chartSlot = el('div');
      const controls = el('div', { className: 'diagram-controls' });

      const yValSpan = el('span', { text: `${this.termConveniencePct.toFixed(1)}%` });
      const uValSpan = el('span', { text: `${this.termStoragePct.toFixed(1)}%` });

      const redraw = () => {
        clearEl(chartSlot);
        chartSlot.appendChild(
          renderTermStructureSvg({
            spot: this.termSpot,
            rPct: 3.0,
            storagePct: this.termStoragePct,
            conveniencePct: this.termConveniencePct,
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
          value: String(this.termConveniencePct),
          'aria-label': 'Convenience yield y (%)',
        },
      });
      yInput.addEventListener('input', () => {
        this.termConveniencePct = Number(yInput.value);
        yValSpan.textContent = `${this.termConveniencePct.toFixed(1)}%`;
        redraw();
      });

      const uInput = el('input', {
        attrs: {
          type: 'range',
          min: '0',
          max: '10',
          step: '0.5',
          value: String(this.termStoragePct),
          'aria-label': 'Storage cost u (%)',
        },
      });
      uInput.addEventListener('input', () => {
        this.termStoragePct = Number(uInput.value);
        uValSpan.textContent = `${this.termStoragePct.toFixed(1)}%`;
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
      panel.appendChild(controls);
      redraw();
      panel.appendChild(chartSlot);
      return panel;
    }

    if (diagram === 'ccp-waterfall') {
      panel.appendChild(
        el('strong', {
          text: pickLangText(
            lang,
            '交互图解 · CCP 四层违约瀑布 (点击各层查看吸收顺序)',
            'Interactive Diagram · CCP 4-Layer Default Waterfall (Click Layers)'
          ),
        })
      );

      const chartSlot = el('div');
      const detailBox = el('div', { className: 'info-banner' });

      const redraw = () => {
        clearEl(chartSlot);
        const svg = renderCcpWaterfallSvg(this.selectedWaterfallLayer, lang, (layerId) => {
          this.selectedWaterfallLayer = layerId;
          redraw();
        });
        chartSlot.appendChild(svg);

        const activeLayer =
          CCP_WATERFALL_LAYERS.find((l) => l.id === this.selectedWaterfallLayer) ??
          CCP_WATERFALL_LAYERS[0];
        clearEl(detailBox);
        detailBox.appendChild(createBiSpan(lang, activeLayer.detailZh, activeLayer.detailEn));
      };

      redraw();
      panel.appendChild(chartSlot);
      panel.appendChild(detailBox);
      return panel;
    }

    // diagram === 'bsm-payoff'
    panel.appendChild(
      el('strong', {
        text: pickLangText(
          lang,
          '交互图解 · BSM 欧式期权现值曲线 vs 到期损益',
          'Interactive Diagram · BSM Option Value Curve vs Expiry Payoff'
        ),
      })
    );

    const chartSlot = el('div');
    const controls = el('div', { className: 'diagram-controls' });

    const tValSpan = el('span', { text: `${this.bsmTenor.toFixed(2)}Y` });
    const sigValSpan = el('span', { text: `${this.bsmSigmaPct.toFixed(0)}%` });

    const redraw = () => {
      clearEl(chartSlot);
      const res = calcBsmOption({
        S: 100,
        K: 100,
        rPct: 4,
        qPct: 0,
        sigmaPct: this.bsmSigmaPct,
        T: this.bsmTenor,
      });
      if (res.ok) {
        chartSlot.appendChild(
          renderBsmPayoffSvg({
            curve: res.data.curve,
            spot: 100,
            strike: 100,
            optionType: this.bsmOptionType,
            lang,
          })
        );
      }
    };

    const callPutSeg = el('div', { className: 'segmented' });
    const callBtn = el('button', {
      className: `seg-btn${this.bsmOptionType === 'call' ? ' active' : ''}`,
      text: 'Call',
      attrs: { type: 'button' },
    });
    const putBtn = el('button', {
      className: `seg-btn${this.bsmOptionType === 'put' ? ' active' : ''}`,
      text: 'Put',
      attrs: { type: 'button' },
    });
    callBtn.addEventListener('click', () => {
      this.bsmOptionType = 'call';
      callBtn.classList.add('active');
      putBtn.classList.remove('active');
      redraw();
    });
    putBtn.addEventListener('click', () => {
      this.bsmOptionType = 'put';
      putBtn.classList.add('active');
      callBtn.classList.remove('active');
      redraw();
    });
    callPutSeg.appendChild(callBtn);
    callPutSeg.appendChild(putBtn);
    controls.appendChild(callPutSeg);

    const tInput = el('input', {
      attrs: { type: 'range', min: '0', max: '2', step: '0.1', value: String(this.bsmTenor) },
    });
    tInput.addEventListener('input', () => {
      this.bsmTenor = Number(tInput.value);
      tValSpan.textContent = `${this.bsmTenor.toFixed(2)}Y`;
      redraw();
    });
    const tLabel = el('label', { className: 'slider-label' });
    tLabel.appendChild(document.createTextNode('T: '));
    tLabel.appendChild(tInput);
    tLabel.appendChild(tValSpan);
    controls.appendChild(tLabel);

    const sigInput = el('input', {
      attrs: { type: 'range', min: '5', max: '60', step: '5', value: String(this.bsmSigmaPct) },
    });
    sigInput.addEventListener('input', () => {
      this.bsmSigmaPct = Number(sigInput.value);
      sigValSpan.textContent = `${this.bsmSigmaPct.toFixed(0)}%`;
      redraw();
    });
    const sigLabel = el('label', { className: 'slider-label' });
    sigLabel.appendChild(document.createTextNode('σ: '));
    sigLabel.appendChild(sigInput);
    sigLabel.appendChild(sigValSpan);
    controls.appendChild(sigLabel);

    panel.appendChild(controls);
    redraw();
    panel.appendChild(chartSlot);
    return panel;
  }
}
