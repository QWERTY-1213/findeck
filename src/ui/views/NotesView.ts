import { formatCourseItemCode } from '../../core/dynamicCourse';
import { calcBsmOption } from '../../core/finance';
import '../../styles/content-blocks.css';
import '../../styles/course.css';
import type { KnowledgeFigure, KnowledgePoint, LangMode, ModuleId } from '../../data/types';
import {
  clearEl,
  createBiSpan,
  el,
  pickLangText,
  pickUiText,
  pulseHighlight,
} from '../dom';
import type { AppStore } from '../store';
import {
  type AccountingEquationSessionState,
  createAccountingEquationSession,
  renderAccountingEquationParts,
} from '../accountingEquation';
import {
  CCP_WATERFALL_LAYERS,
  renderBsmPayoffSvg,
  renderCcpWaterfallSvg,
  renderTermStructureSvg,
} from '../svgCharts';
import { getActiveCourseContext } from './courseContext';

export class NotesView {
  private termStoragePct = 2.0;
  private termConveniencePct = 5.5;
  private termSpot = 100;
  private bsmSigmaPct = 25;
  private bsmTenor = 0.5;
  private bsmOptionType: 'call' | 'put' = 'call';
  private selectedWaterfallLayer = 'l1';
  private acctEquationSession: AccountingEquationSessionState = createAccountingEquationSession();
  private unpinnedDiagramIds = new Set<string>();

  private activeKpId: string | null = null;
  private lastCourseId: string | null = null;
  private compactDrawerOpen = false;
  private tocNotice: string | null = null;
  private noticeFromToc = false;
  private lastContainer: HTMLElement | null = null;
  private observer: IntersectionObserver | null = null;
  private compactKeydownHandler: ((e: KeyboardEvent) => void) | null = null;
  private setCompactDrawerOpen: ((open: boolean, restoreFocus?: boolean) => void) | null = null;

  constructor(private readonly store: AppStore) {}

  dispose(): void {
    this.cleanupObservers();
    this.lastContainer = null;
    this.compactDrawerOpen = false;
    this.tocNotice = null;
    this.noticeFromToc = false;
  }

  private cleanupObservers(): void {
    if (this.observer) {
      this.observer.disconnect();
      this.observer = null;
    }
    if (this.compactKeydownHandler) {
      window.removeEventListener('keydown', this.compactKeydownHandler);
      this.compactKeydownHandler = null;
    }
    this.setCompactDrawerOpen = null;
  }

  private getStageLabelForModule(modId: ModuleId, lang: LangMode): string {
    const node = getActiveCourseContext(this.store).meta.spine.find((s) => s.mod === modId);
    if (!node) return '';
    return `${node.step} · ${pickUiText(lang, node.titleZh, node.titleEn)}`;
  }

  private updateTocCurrentMarker(kpId: string): void {
    this.activeKpId = kpId;
    if (!this.lastContainer) return;
    const links = this.lastContainer.querySelectorAll<HTMLButtonElement>('[data-toc-kp]');
    for (const btn of links) {
      const isCurrent = btn.getAttribute('data-toc-kp') === kpId;
      btn.classList.toggle('is-current', isCurrent);
      if (isCurrent) {
        btn.setAttribute('aria-current', 'location');
      } else {
        btn.removeAttribute('aria-current');
      }
    }
  }

  private handleTocKpClick(kp: KnowledgePoint, lang: LangMode): void {
    const ui = this.store.getUi();
    const bookmarks = new Set(this.store.getProgress().bookmarkedKpIds);
    const wasCompactOpen = this.compactDrawerOpen;
    this.compactDrawerOpen = false;

    const hiddenByBookmark = ui.notesBookmarksOnly && !bookmarks.has(kp.id);
    const hiddenByModule = ui.notesModFilter !== 'all' && ui.notesModFilter !== kp.mod;

    if (hiddenByBookmark) {
      const code = formatCourseItemCode(kp.id).toUpperCase();
      this.tocNotice = pickUiText(
        lang,
        `「${code}」尚未收藏，已自动退出「仅收藏」筛选并定位至对应模块。`,
        `"${code}" is not bookmarked; exited bookmarks-only filter to navigate.`
      );
      this.noticeFromToc = true;
      this.activeKpId = kp.id;
      this.store.jumpToKp(kp.id);
      return;
    }

    this.tocNotice = null;
    this.noticeFromToc = false;
    if (hiddenByModule) {
      this.activeKpId = kp.id;
      this.store.jumpToKp(kp.id);
      return;
    }

    // Already mounted in DOM -> close compact drawer cleanly (sync caret + focus), then smooth scroll + highlight
    this.activeKpId = kp.id;
    this.updateTocCurrentMarker(kp.id);
    if (wasCompactOpen) {
      this.setCompactDrawerOpen?.(false, true);
    }
    const target = document.getElementById(kp.id);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      pulseHighlight(target);
    } else {
      this.store.jumpToKp(kp.id);
    }
  }

  private buildTocTreeContent(
    lang: LangMode,
    activeMod: ModuleId | 'all',
    bookmarksOnly: boolean,
    bookmarks: Set<string>,
    variant: 'desktop' | 'compact'
  ): HTMLElement {
    const wrap = el('div', { className: 'notes-toc-inner' });
    const { meta: course, corpus } = getActiveCourseContext(this.store);
    const KNOWLEDGE_POINTS = corpus.knowledgePoints;
    const MODULES = course.modules;

    const topTools = el('div', { className: 'notes-toc-tools' });
    const isShowingAll = activeMod === 'all' && !bookmarksOnly;
    const totalKps = KNOWLEDGE_POINTS.length;
    const allBtn = el('button', {
      className: `btn btn-sm${isShowingAll ? ' btn-primary' : ''}`,
      text: isShowingAll
        ? pickUiText(lang, `当前：全部模块 (${totalKps})`, `Showing All (${totalKps})`)
        : pickUiText(lang, `显示全部模块 (${totalKps})`, `Show All Modules (${totalKps})`),
      attrs: {
        type: 'button',
        'data-action': `notes-toggle-all-${variant}`,
        'aria-pressed': String(isShowingAll),
      },
    });
    allBtn.addEventListener('click', () => {
      this.tocNotice = null;
      this.noticeFromToc = false;
      this.compactDrawerOpen = false;
      const nextMod: ModuleId | 'all' = isShowingAll ? (MODULES[0]?.id ?? 'm1') : 'all';
      this.store.setNotesFilter(nextMod, false);
    });
    topTools.appendChild(allBtn);

    const courseBmCount = KNOWLEDGE_POINTS.filter((k) => bookmarks.has(k.id)).length;
    const bmBtn = el('button', {
      className: `btn btn-sm${bookmarksOnly ? ' btn-quant' : ''}`,
      text: `★ ${pickUiText(lang, '仅收藏', 'Saved')} (${courseBmCount})`,
      attrs: {
        type: 'button',
        'data-action': `notes-toggle-bookmarks-${variant}`,
        'aria-pressed': String(bookmarksOnly),
      },
    });
    bmBtn.addEventListener('click', () => {
      this.tocNotice = null;
      this.compactDrawerOpen = false;
      this.store.setNotesFilter(activeMod, !bookmarksOnly);
    });
    topTools.appendChild(bmBtn);
    wrap.appendChild(topTools);

    const list = el('div', { className: 'notes-toc-groups' });
    for (const mod of MODULES) {
      const modKps = KNOWLEDGE_POINTS.filter((k) => k.mod === mod.id);
      const isModActive = activeMod === mod.id;
      const group = el('div', {
        className: `notes-toc-group${isModActive ? ' is-active-mod' : ''}`,
      });

      const modBtn = el('button', {
        className: `notes-toc-mod-btn${isModActive ? ' active' : ''}`,
        attrs: {
          type: 'button',
          'data-toc-mod': mod.id,
          'aria-pressed': String(isModActive),
        },
      });
      modBtn.appendChild(el('span', { className: 'notes-toc-code mono', text: mod.code }));
      modBtn.appendChild(
        el('span', {
          className: 'notes-toc-mod-name',
          text: pickUiText(lang, mod.titleZh, mod.titleEn),
        })
      );
      modBtn.appendChild(
        el('span', { className: 'notes-toc-count mono', text: String(modKps.length) })
      );
      modBtn.addEventListener('click', () => {
        this.tocNotice = null;
        this.compactDrawerOpen = false;
        this.activeKpId = modKps[0]?.id ?? null;
        this.store.setNotesFilter(mod.id, false);
      });
      group.appendChild(modBtn);

      const kpList = el('ul', { className: 'notes-toc-kps' });
      for (const kp of modKps) {
        const li = el('li');
        const isCurrent = this.activeKpId === kp.id;
        const kpBtn = el('button', {
          className: `notes-toc-kp-btn${isCurrent ? ' is-current' : ''}`,
          attrs: {
            type: 'button',
            'data-toc-kp': kp.id,
            ...(isCurrent ? { 'aria-current': 'location' } : {}),
          },
        });
        kpBtn.appendChild(
          el('span', { className: 'notes-toc-kp-code mono', text: formatCourseItemCode(kp.id).toUpperCase() })
        );
        kpBtn.appendChild(
          el('span', {
            className: 'notes-toc-kp-title',
            text: pickUiText(lang, kp.titleZh, kp.titleEn),
          })
        );
        if (bookmarks.has(kp.id)) {
          kpBtn.appendChild(el('span', { className: 'notes-toc-star', text: '★' }));
        }
        kpBtn.addEventListener('click', () => this.handleTocKpClick(kp, lang));
        li.appendChild(kpBtn);
        kpList.appendChild(li);
      }
      group.appendChild(kpList);
      list.appendChild(group);
    }

    wrap.appendChild(list);
    return wrap;
  }

  render(container: HTMLElement): void {
    this.cleanupObservers();
    this.lastContainer = container;
    clearEl(container);

    const ui = this.store.getUi();
    if (this.lastCourseId !== null && this.lastCourseId !== ui.activeCourseId) {
      this.tocNotice = null;
      this.noticeFromToc = false;
      this.compactDrawerOpen = false;
      this.activeKpId = null;
      this.unpinnedDiagramIds.clear();
    }
    this.lastCourseId = ui.activeCourseId;
    const progress = this.store.getProgress();
    const lang = progress.lang;
    const bookmarks = new Set(progress.bookmarkedKpIds);
    const { meta: course, corpus } = getActiveCourseContext(this.store);
    const KNOWLEDGE_POINTS = corpus.knowledgePoints;
    const MODULES = course.modules;

    const filtered = KNOWLEDGE_POINTS.filter((kp) => {
      if (ui.notesModFilter !== 'all' && kp.mod !== ui.notesModFilter) return false;
      if (ui.notesBookmarksOnly && !bookmarks.has(kp.id)) return false;
      return true;
    });

    if (ui.highlightedKpId) {
      this.activeKpId = ui.highlightedKpId;
      if (!this.noticeFromToc) {
        this.tocNotice = null;
      }
    } else if (!this.activeKpId || !filtered.some((k) => k.id === this.activeKpId)) {
      this.activeKpId = filtered[0]?.id ?? null;
    }
    this.noticeFromToc = false;

    const activeModMeta =
      ui.notesModFilter === 'all'
        ? null
        : MODULES.find((m) => m.id === ui.notesModFilter) ?? null;

    // Compact Editorial Header
    const header = el('div', { className: 'view-header notes-view-header' });
    const titleWrap = el('div');
    titleWrap.appendChild(
      el('h2', {
        className: 'view-title',
        text: activeModMeta
          ? `${activeModMeta.code} · ${pickUiText(lang, activeModMeta.titleZh, activeModMeta.titleEn)}`
          : pickUiText(lang, `${course.titleZh} · 核心笔记 · 全部模块`, `${course.titleEn} · Core Notes`),
      })
    );
    const stageCue = activeModMeta ? this.getStageLabelForModule(activeModMeta.id, lang) : '';
    titleWrap.appendChild(
      el('p', {
        className: 'view-subtitle',
        text: activeModMeta
          ? stageCue
            ? `${stageCue} · ${pickUiText(lang, `本模块共 ${filtered.length} 个高频知识点`, `${filtered.length} KPs in this module`)}`
            : pickUiText(lang, `本模块共 ${filtered.length} 个高频知识点`, `${filtered.length} KPs in this module`)
          : pickUiText(
              lang,
              `${course.titleZh} · 共 ${MODULES.length} 大模块 ${KNOWLEDGE_POINTS.length} 个高频知识点 · 点击左侧/顶部目录可快速定位`,
              `${MODULES.length} modules, ${KNOWLEDGE_POINTS.length} structured KPs · use the sticky TOC to jump`
            ),
      })
    );
    header.appendChild(titleWrap);
    container.appendChild(header);

    // Compact (<1200px) Sticky Chapter Drawer / Dropdown
    const compactBar = el('div', {
      className: 'notes-mobile-toc',
      attrs: { 'data-notes-toc': 'compact' },
    });
    const triggerLabel = activeModMeta
      ? `${activeModMeta.code} ${pickUiText(lang, activeModMeta.titleZh, activeModMeta.titleEn)} (${filtered.length})`
      : pickUiText(lang, `全部模块 (${filtered.length}/${KNOWLEDGE_POINTS.length})`, `All Modules (${filtered.length}/${KNOWLEDGE_POINTS.length})`);

    const triggerBtn = el('button', {
      className: 'notes-compact-trigger',
      attrs: {
        type: 'button',
        'data-action': 'toggle-compact-toc',
        'aria-expanded': String(this.compactDrawerOpen),
        'aria-controls': 'notes-compact-toc-panel',
      },
    }) as HTMLButtonElement;
    triggerBtn.appendChild(
      el('span', {
        className: 'notes-compact-trigger-kicker mono',
        text: pickUiText(lang, '目录', 'TOC'),
      })
    );
    triggerBtn.appendChild(
      el('span', { className: 'notes-compact-trigger-title', text: triggerLabel })
    );
    triggerBtn.appendChild(
      el('span', {
        className: 'notes-compact-caret',
        text: this.compactDrawerOpen ? '▴' : '▾',
      })
    );

    const compactPanel = el('div', {
      className: 'card notes-compact-panel',
      attrs: {
        id: 'notes-compact-toc-panel',
        'data-notes-compact-panel': 'true',
      },
    });
    compactPanel.hidden = !this.compactDrawerOpen;
    compactPanel.appendChild(
      this.buildTocTreeContent(lang, ui.notesModFilter, ui.notesBookmarksOnly, bookmarks, 'compact')
    );

    const setCompactOpen = (open: boolean, restoreFocus = false) => {
      this.compactDrawerOpen = open;
      compactPanel.hidden = !open;
      triggerBtn.setAttribute('aria-expanded', String(open));
      const caret = triggerBtn.querySelector('.notes-compact-caret');
      if (caret) caret.textContent = open ? '▴' : '▾';
      if (!open && restoreFocus) {
        triggerBtn.focus();
      }
    };
    this.setCompactDrawerOpen = setCompactOpen;

    triggerBtn.addEventListener('click', () => setCompactOpen(!this.compactDrawerOpen));
    this.compactKeydownHandler = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && this.compactDrawerOpen) {
        e.preventDefault();
        setCompactOpen(false, true);
      }
    };
    window.addEventListener('keydown', this.compactKeydownHandler);

    compactBar.appendChild(triggerBtn);
    compactBar.appendChild(compactPanel);
    container.appendChild(compactBar);

    if (this.tocNotice) {
      container.appendChild(el('div', { className: 'info-banner', text: this.tocNotice }));
    }

    // Two-Column Notes Workbench (>=1200px sticky left TOC + focused reading pane)
    const workbench = el('div', { className: 'notes-workbench' });

    const tocAside = el('aside', {
      className: 'card notes-toc-sidebar',
      attrs: {
        'aria-label': pickUiText(lang, '笔记模块与知识点目录', 'Notes Module & KP Table of Contents'),
        'data-notes-toc': 'desktop',
      },
    });
    tocAside.appendChild(
      el('div', {
        className: 'notes-toc-head mono',
        text: pickUiText(
          lang,
          `模块目录 · ${MODULES[0]?.code ?? 'M1'}–${MODULES[MODULES.length - 1]?.code ?? 'M6'}`,
          `MODULE OUTLINE · ${MODULES[0]?.code ?? 'M1'}–${MODULES[MODULES.length - 1]?.code ?? 'M6'}`
        ),
      })
    );
    tocAside.appendChild(
      this.buildTocTreeContent(lang, ui.notesModFilter, ui.notesBookmarksOnly, bookmarks, 'desktop')
    );
    workbench.appendChild(tocAside);

    const readingPane = el('div', {
      className: 'notes-reading-pane',
      attrs: { 'data-notes-stage': 'true' },
    });

    if (filtered.length === 0) {
      const empty = el('div', { className: 'card' });
      empty.appendChild(
        el('p', {
          text: pickUiText(
            lang,
            '当前筛选条件下暂无知识点（可切换模块或退出「仅收藏」查看）。',
            'No knowledge points match the current filter.'
          ),
        })
      );
      const firstMod = MODULES[0];
      const resetBtn = el('button', {
        className: 'btn btn-primary btn-sm',
        text: pickUiText(
          lang,
          `返回 ${firstMod?.code ?? 'M1'} 模块`,
          `Show Module ${firstMod?.code ?? 'M1'}`
        ),
        attrs: { type: 'button' },
      });
      resetBtn.addEventListener('click', () => {
        this.tocNotice = null;
        this.store.setNotesFilter(firstMod?.id ?? 'm1', false);
      });
      empty.appendChild(resetBtn);
      readingPane.appendChild(empty);
      workbench.appendChild(readingPane);
      container.appendChild(workbench);
      return;
    }

    const kpStack = el('div', { className: 'notes-kp-stack' });
    let highlightTarget: HTMLElement | null = null;
    const collapseLongByDefault = ui.notesModFilter === 'all';

    for (const kp of filtered) {
      const card = this.renderKpCard(kp, lang, bookmarks.has(kp.id), collapseLongByDefault);
      if (ui.highlightedKpId === kp.id) {
        highlightTarget = card;
      }
      kpStack.appendChild(card);
    }
    readingPane.appendChild(kpStack);

    // Module Pager (when focused on a single module)
    if (activeModMeta) {
      const modIdx = MODULES.findIndex((m) => m.id === activeModMeta.id);
      const prevMod = modIdx > 0 ? MODULES[modIdx - 1] : null;
      const nextMod = modIdx >= 0 && modIdx < MODULES.length - 1 ? MODULES[modIdx + 1] : null;
      const pager = el('nav', {
        className: 'notes-mod-pager',
        attrs: { 'aria-label': pickUiText(lang, '切换相邻模块', 'Adjacent Modules') },
      });

      if (prevMod) {
        const pBtn = el('button', {
          className: 'btn btn-sm',
          text: `← ${prevMod.code} · ${pickUiText(lang, prevMod.titleZh, prevMod.titleEn)}`,
          attrs: { type: 'button' },
        });
        pBtn.addEventListener('click', () => {
          this.tocNotice = null;
          this.store.setNotesFilter(prevMod.id, false);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        });
        pager.appendChild(pBtn);
      } else {
        pager.appendChild(el('span'));
      }

      if (nextMod) {
        const nBtn = el('button', {
          className: 'btn btn-sm btn-primary',
          text: `${nextMod.code} · ${pickUiText(lang, nextMod.titleZh, nextMod.titleEn)} →`,
          attrs: { type: 'button' },
        });
        nBtn.addEventListener('click', () => {
          this.tocNotice = null;
          this.store.setNotesFilter(nextMod.id, false);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        });
        pager.appendChild(nBtn);
      }
      readingPane.appendChild(pager);
    }

    workbench.appendChild(readingPane);
    container.appendChild(workbench);

    // Scroll spy for Sticky TOC active highlight
    if (typeof IntersectionObserver !== 'undefined' && filtered.length > 1) {
      this.observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) {
              const id = entry.target.getAttribute('data-kp-id');
              if (id) this.updateTocCurrentMarker(id);
            }
          }
        },
        { rootMargin: '-18% 0px -62% 0px', threshold: 0.05 }
      );
      for (const kp of filtered) {
        const node = document.getElementById(kp.id);
        if (node) this.observer.observe(node);
      }
    }

    if (highlightTarget) {
      const target = highlightTarget;
      this.store.clearHighlightedKp();
      window.requestAnimationFrame(() => {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        pulseHighlight(target);
      });
    }
  }

  private renderKpCard(
    kp: KnowledgePoint,
    lang: LangMode,
    isBookmarked: boolean,
    collapseLongByDefault: boolean
  ): HTMLElement {
    const hasMedia = Boolean(kp.diagram || kp.figure);
    const card = el('article', {
      className: `card kp-card${hasMedia ? ' has-media' : ''}`,
      attrs: { id: kp.id, 'data-kp-id': kp.id },
    });

    // Head
    const head = el('div', { className: 'kp-head' });
    const titleBox = el('div');
    const anchorText = lang === 'en' ? (kp.anchorEn || kp.anchor) : kp.anchor;
    titleBox.appendChild(
      el('span', {
        className: 'kp-mod-tag',
        text: `${anchorText} · ${pickLangText(lang, kp.modLabelZh, kp.modLabelEn)}`,
      })
    );
    const h3 = el('h3', { className: 'kp-title' });
    if (lang === 'bi') {
      h3.textContent = kp.titleZh;
      titleBox.appendChild(h3);
      if (kp.titleEn && kp.titleEn !== kp.titleZh) {
        titleBox.appendChild(el('p', { className: 'kp-title-sub', text: kp.titleEn }));
      }
    } else {
      h3.textContent = lang === 'zh' ? kp.titleZh : kp.titleEn || kp.titleZh;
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

    // 图随数动 Figure-beside-Data layout: when a KP owns a figure/diagram, the table +
    // formula (data) and the figure sit in ONE split block. Desktop (>=1360px): figure sits
    // in a sticky right column level with the rows it explains. Mobile/narrow (<1360px):
    // interactive diagram docks sticky at top (with 1-tap pin toggle) while data scrolls beneath.
    const dataHost = hasMedia ? el('div', { className: 'kp-media-main' }) : card;

    // Collapsible Comparison Matrix Table (open in focused single-module view, collapsible anytime)
    const tableFold = el('details', {
      className: 'kp-fold',
      attrs: collapseLongByDefault && kp.rows.length >= 4 && !hasMedia ? {} : { open: '' },
    });
    tableFold.appendChild(
      el('summary', {
        className: 'kp-fold-summary',
        text: pickUiText(
          lang,
          `结构对比表（${kp.rows.length} 行 · 点击折叠/展开）`,
          `Comparison Matrix (${kp.rows.length} rows · toggle)`
        ),
      })
    );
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
    tableFold.appendChild(tableWrap);
    dataHost.appendChild(tableFold);

    // Formula
    const formulaText = lang === 'en' ? (kp.formulaEn || kp.formula) : kp.formula;
    if (formulaText.trim()) {
      const formulaBox = el('pre', { className: 'formula-box', text: formulaText });
      dataHost.appendChild(formulaBox);
    }

    if (hasMedia) {
      const isInteractive = Boolean(kp.diagram);
      const split = el('div', {
        className: `kp-media-split${isInteractive ? ' is-interactive' : ' is-static'}`,
      });
      const isPinned = isInteractive && !this.unpinnedDiagramIds.has(kp.id);
      const aside = el('div', {
        className: `kp-media-aside${isPinned ? ' is-pinned' : ''}`,
        attrs: { 'data-kp-figure': kp.diagram ?? 'figure' },
      });
      if (isInteractive && kp.diagram) {
        const dockBar = el('div', { className: 'live-dock-bar' });
        dockBar.appendChild(
          el('span', {
            className: 'live-dock-badge mono',
            text: pickUiText(lang, '图随数动 · 实时联动', 'LIVE FIGURE'),
          })
        );
        const pinBtn = el('button', {
          className: `live-pin-btn${isPinned ? ' is-active' : ''}`,
          text: isPinned
            ? pickUiText(lang, '已固定随数动', 'Pinned')
            : pickUiText(lang, '固定图随数动', 'Pin Chart'),
          attrs: {
            type: 'button',
            'data-action': 'toggle-pin-figure',
            'aria-pressed': String(isPinned),
          },
        });
        pinBtn.addEventListener('click', () => {
          const nextPinned = aside.classList.toggle('is-pinned');
          if (nextPinned) this.unpinnedDiagramIds.delete(kp.id);
          else this.unpinnedDiagramIds.add(kp.id);
          pinBtn.classList.toggle('is-active', nextPinned);
          pinBtn.setAttribute('aria-pressed', String(nextPinned));
          pinBtn.textContent = nextPinned
            ? pickUiText(lang, '已固定随数动', 'Pinned')
            : pickUiText(lang, '固定图随数动', 'Pin Chart');
        });
        dockBar.appendChild(pinBtn);
        aside.appendChild(dockBar);

        // Split compact visual (pinned on mobile) from interactive controls (regular flow on mobile).
        // `.kp-media-rail` uses `display: contents` on <1360px and `position: sticky` column on >=1360px.
        const rail = el('div', { className: 'kp-media-rail' });
        const parts = this.renderEmbeddedDiagramParts(kp.diagram, lang);
        aside.appendChild(parts.visualEl);
        rail.appendChild(aside);
        if (parts.controlsEl) {
          parts.controlsEl.classList.add('kp-media-controls');
          rail.appendChild(parts.controlsEl);
        }
        split.appendChild(rail);
        split.appendChild(dataHost);
      } else if (kp.figure) {
        aside.appendChild(this.renderLogicFigure(kp.figure, lang));
        split.appendChild(aside);
        split.appendChild(dataHost);
      }
      card.appendChild(split);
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
      text: `→ ${pickUiText(lang, '刷本模块记忆卡', 'Module Flashcards')}`,
      attrs: { type: 'button' },
    });
    toCards.addEventListener('click', () =>
      this.store.jumpToModuleCards(kp.mod, this.store.getActiveCourseId())
    );
    actions.appendChild(toCards);

    const toQuiz = el('button', {
      className: 'btn btn-sm',
      text: `→ ${pickUiText(lang, '测本模块选择题', 'Module Quiz')}`,
      attrs: { type: 'button' },
    });
    toQuiz.addEventListener('click', () =>
      this.store.jumpToModuleQuiz(kp.mod, this.store.getActiveCourseId())
    );
    actions.appendChild(toQuiz);
    card.appendChild(actions);

    return card;
  }

  /** Static logic figure (flow chain / cycle) rendered as accessible HTML nodes + arrows. */
  private renderLogicFigure(fig: KnowledgeFigure, lang: LangMode): HTMLElement {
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
      const back = el('li', { className: 'logic-figure-node is-return', attrs: { 'aria-hidden': 'true' } });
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

  private renderEmbeddedDiagramParts(
    diagram: NonNullable<KnowledgePoint['diagram']>,
    lang: LangMode
  ): { visualEl: HTMLElement; controlsEl?: HTMLElement } {
    if (diagram === 'accounting-equation') {
      return renderAccountingEquationParts(lang, this.acctEquationSession);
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

      const yValSpan = el('span', { text: `${this.termConveniencePct.toFixed(1)}%` });
      const uValSpan = el('span', { text: `${this.termStoragePct.toFixed(1)}%` });

      const redraw = () => {
        const netCarry = 3.0 + this.termStoragePct - this.termConveniencePct;
        const f1y = this.termSpot * Math.exp(netCarry / 100);
        const regime =
          netCarry > 0.15
            ? pickUiText(lang, 'Contango 正向', 'Contango')
            : netCarry < -0.15
              ? pickUiText(lang, 'Backwardation 反向', 'Backwardation')
              : pickUiText(lang, 'Flat 持平', 'Flat');
        clearEl(kpiStrip);
        kpiStrip.appendChild(
          el('span', { className: 'live-kpi-chip mono', text: `${pickUiText(lang, '形态', 'Curve')} ${regime}` })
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

    const tValSpan = el('span', { text: `${this.bsmTenor.toFixed(2)}Y` });
    const sigValSpan = el('span', { text: `${this.bsmSigmaPct.toFixed(0)}%` });

    const redraw = () => {
      clearEl(chartSlot);
      clearEl(kpiStrip);
      const res = calcBsmOption({
        S: 100,
        K: 100,
        rPct: 4,
        qPct: 0,
        sigmaPct: this.bsmSigmaPct,
        T: this.bsmTenor,
      });
      if (res.ok) {
        const d = res.data;
        const price = this.bsmOptionType === 'call' ? d.callPrice : d.putPrice;
        const delta = this.bsmOptionType === 'call' ? d.callDelta : d.putDelta;
        kpiStrip.appendChild(
          el('span', {
            className: 'live-kpi-chip mono',
            text: `${this.bsmOptionType === 'call' ? 'Call' : 'Put'} ${price.toFixed(2)}`,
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
      attrs: { type: 'range', min: '0', max: '2', step: '0.1', value: String(this.bsmTenor), 'aria-label': 'Tenor T (years)' },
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
      attrs: { type: 'range', min: '5', max: '60', step: '5', value: String(this.bsmSigmaPct), 'aria-label': 'Volatility sigma (%)' },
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

    controlsCard.appendChild(controls);
    panel.appendChild(kpiStrip);
    panel.appendChild(chartSlot);
    redraw();
    return { visualEl: panel, controlsEl: controlsCard };
  }
}
