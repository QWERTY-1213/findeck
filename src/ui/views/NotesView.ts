import { formatCourseItemCode } from '../../core/dynamicCourse';
import { getSandboxForKp } from '../../data/sandboxes';
import '../../styles/content-blocks.css';
import '../../styles/course.css';
import type { KnowledgePoint, LangMode, ModuleId } from '../../data/types';
import {
  clearEl,
  createBiSpan,
  el,
  pickLangText,
  pickUiText,
  pulseHighlight,
} from '../dom';
import {
  createKpVisualSession,
  type KpVisualSession,
  renderEmbeddedDiagramParts,
  renderLogicFigure,
} from '../kpVisuals';
import { type SplitPaneMode, SplitVisualPane } from '../splitVisualPane';
import type { AppStore } from '../store';
import { getActiveCourseContext } from './courseContext';

export class NotesView {
  private visualSession: KpVisualSession = createKpVisualSession();
  private unpinnedDiagramIds = new Set<string>();
  private splitPane: SplitVisualPane | null = null;
  private currentFilteredKps: readonly KnowledgePoint[] = [];

  private activeKpId: string | null = null;
  private lastCourseId: string | null = null;
  private compactDrawerOpen = false;
  private tocNotice: string | null = null;
  private noticeFromToc = false;
  private pendingNavTargetKpId: string | null = null;
  private pendingNavTimer: number | null = null;
  private navInterruptCleanup: (() => void) | null = null;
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

  private clearPendingNavLock(): void {
    this.pendingNavTargetKpId = null;
    if (this.pendingNavTimer !== null) {
      window.clearTimeout(this.pendingNavTimer);
      this.pendingNavTimer = null;
    }
    if (this.navInterruptCleanup) {
      this.navInterruptCleanup();
      this.navInterruptCleanup = null;
    }
  }

  private lockScrollSpyUntilTarget(kpId: string): void {
    this.clearPendingNavLock();
    this.pendingNavTargetKpId = kpId;
    const onUserInterrupt = () => this.clearPendingNavLock();
    const onKeyInterrupt = (e: KeyboardEvent) => {
      if (
        e.key === 'PageDown' ||
        e.key === 'PageUp' ||
        e.key === 'ArrowDown' ||
        e.key === 'ArrowUp' ||
        e.key === 'Home' ||
        e.key === 'End' ||
        e.key === ' '
      ) {
        this.clearPendingNavLock();
      }
    };
    const onScrollEnd = () => this.clearPendingNavLock();
    const hasScrollEnd = typeof window !== 'undefined' && 'onscrollend' in window;
    window.addEventListener('wheel', onUserInterrupt, { passive: true, once: true });
    window.addEventListener('touchstart', onUserInterrupt, { passive: true, once: true });
    window.addEventListener('pointerdown', onUserInterrupt, { passive: true, once: true });
    window.addEventListener('keydown', onKeyInterrupt);
    if (hasScrollEnd) {
      window.addEventListener('scrollend', onScrollEnd, { once: true });
    }
    this.navInterruptCleanup = () => {
      window.removeEventListener('wheel', onUserInterrupt);
      window.removeEventListener('touchstart', onUserInterrupt);
      window.removeEventListener('pointerdown', onUserInterrupt);
      window.removeEventListener('keydown', onKeyInterrupt);
      if (hasScrollEnd) {
        window.removeEventListener('scrollend', onScrollEnd);
      }
    };
    // Fallback safety cap only when browser lacks scrollend or target is already settled without firing scroll
    this.pendingNavTimer = window.setTimeout(() => this.clearPendingNavLock(), hasScrollEnd ? 4000 : 1800);
  }

  private cleanupObservers(): void {
    this.clearPendingNavLock();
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

  private syncSplitPaneForKp(kpId: string | null, preferredMode?: SplitPaneMode): void {
    if (!this.splitPane || !this.store.getUi().notesSplitOpen) return;
    const kp =
      (kpId ? this.currentFilteredKps.find((k) => k.id === kpId) : null) ??
      this.currentFilteredKps[0] ??
      null;
    this.splitPane.setContext(
      {
        kp,
        contextLabelZh: '笔记图文对照',
        contextLabelEn: 'NOTE VISUAL SYNC',
        spoilerSafe: false,
        showJumpToNote: false,
      },
      preferredMode
    );
    if (this.lastContainer && kp) {
      const cards = this.lastContainer.querySelectorAll<HTMLElement>('[data-kp-id]');
      for (const c of cards) {
        const isCurrent = c.getAttribute('data-kp-id') === kp.id;
        c.classList.toggle('is-split-focused', isCurrent);
      }
      const focusBtns = this.lastContainer.querySelectorAll<HTMLButtonElement>('[data-notes-focus-kp]');
      const lang = this.store.getLang();
      for (const b of focusBtns) {
        const isCurrent = b.getAttribute('data-notes-focus-kp') === kp.id;
        b.classList.toggle('btn-quant', isCurrent);
        b.setAttribute('aria-pressed', String(isCurrent));
        b.textContent = isCurrent
          ? pickUiText(lang, '对照中', 'Active')
          : pickUiText(lang, '对照图解', 'Inspect');
      }
    }
  }

  private updateTocCurrentMarker(kpId: string, syncSplit = true): void {
    this.activeKpId = kpId;
    if (this.lastContainer) {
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
    if (syncSplit) {
      this.syncSplitPaneForKp(kpId);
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

    this.activeKpId = kp.id;
    this.lockScrollSpyUntilTarget(kp.id);
    this.updateTocCurrentMarker(kp.id, true);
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
          el('span', {
            className: 'notes-toc-kp-code mono',
            text: formatCourseItemCode(kp.id).toUpperCase(),
          })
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
    const splitOpen = ui.notesSplitOpen;

    const filtered = KNOWLEDGE_POINTS.filter((kp) => {
      if (ui.notesModFilter !== 'all' && kp.mod !== ui.notesModFilter) return false;
      if (ui.notesBookmarksOnly && !bookmarks.has(kp.id)) return false;
      return true;
    });
    this.currentFilteredKps = filtered;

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

    // Compact Editorial Header + Split Visual Mode Toggle
    const header = el('div', { className: 'view-header notes-view-header' });
    const titleWrap = el('div');
    titleWrap.appendChild(
      el('h2', {
        className: 'view-title',
        text: activeModMeta
          ? `${activeModMeta.code} · ${pickUiText(lang, activeModMeta.titleZh, activeModMeta.titleEn)}`
          : pickUiText(
              lang,
              `${course.titleZh} · 核心笔记 · 全部模块`,
              `${course.titleEn} · Core Notes`
            ),
      })
    );
    const stageCue = activeModMeta ? this.getStageLabelForModule(activeModMeta.id, lang) : '';
    titleWrap.appendChild(
      el('p', {
        className: 'view-subtitle',
        text: activeModMeta
          ? stageCue
            ? `${stageCue} · ${pickUiText(lang, `本模块共 ${filtered.length} 个高频知识点`, `${filtered.length} KPs in this module`)}`
            : pickUiText(
                lang,
                `本模块共 ${filtered.length} 个高频知识点`,
                `${filtered.length} KPs in this module`
              )
          : pickUiText(
              lang,
              `${course.titleZh} · 共 ${MODULES.length} 大模块 ${KNOWLEDGE_POINTS.length} 个高频知识点 · 点击目录快速定位`,
              `${MODULES.length} modules, ${KNOWLEDGE_POINTS.length} structured KPs · use the TOC to jump`
            ),
      })
    );
    header.appendChild(titleWrap);

    const headerActions = el('div', { className: 'view-header-actions' });
    const splitBtn = el('button', {
      className: `btn btn-sm${splitOpen ? ' btn-quant' : ''}`,
      text: splitOpen
        ? `◫ ${pickUiText(lang, '退出图文分屏', 'Exit Split')}`
        : `◫ ${pickUiText(lang, '图文分屏', 'Split Visual')}`,
      attrs: {
        type: 'button',
        'data-action': 'toggle-notes-split',
        'aria-pressed': String(splitOpen),
      },
    });
    splitBtn.addEventListener('click', () => this.store.setNotesSplitOpen(!splitOpen));
    headerActions.appendChild(splitBtn);
    header.appendChild(headerActions);
    container.appendChild(header);

    // Compact Sticky Chapter Drawer (also shown on desktop when Split Visual hides left TOC)
    const compactBar = el('div', {
      className: `notes-mobile-toc${splitOpen ? ' is-force-visible' : ''}`,
      attrs: { 'data-notes-toc': 'compact' },
    });
    const triggerLabel = activeModMeta
      ? `${activeModMeta.code} ${pickUiText(lang, activeModMeta.titleZh, activeModMeta.titleEn)} (${filtered.length})`
      : pickUiText(
          lang,
          `全部模块 (${filtered.length}/${KNOWLEDGE_POINTS.length})`,
          `All Modules (${filtered.length}/${KNOWLEDGE_POINTS.length})`
        );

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

    // Main Workbench: either [Sticky TOC + Notes] OR [Notes + Sticky Split Visual/Sandbox Pane]
    const workbench = el('div', {
      className: `notes-workbench${splitOpen ? ' is-split-visual' : ''}`,
    });

    if (!splitOpen) {
      const tocAside = el('aside', {
        className: 'card notes-toc-sidebar',
        attrs: {
          'aria-label': pickUiText(
            lang,
            '笔记模块与知识点目录',
            'Notes Module & KP Table of Contents'
          ),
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
    }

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
      const card = this.renderKpCard(
        kp,
        lang,
        bookmarks.has(kp.id),
        collapseLongByDefault,
        splitOpen
      );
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

    // Split Visual Reference Pane (sticky right on >=1024px, sticky collapsible top dock on <1024px)
    if (splitOpen) {
      if (!this.splitPane) {
        this.splitPane = new SplitVisualPane(this.store, this.visualSession, () =>
          this.store.setNotesSplitOpen(false)
        );
      }
      workbench.appendChild(this.splitPane.root);
      this.syncSplitPaneForKp(this.activeKpId);
    }

    container.appendChild(workbench);

    // Scroll spy for Sticky TOC & Split Visual Pane active sync
    if (typeof IntersectionObserver !== 'undefined' && filtered.length > 1) {
      this.observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            const id = entry.target.getAttribute('data-kp-id');
            if (!id) continue;
            if (this.pendingNavTargetKpId) {
              if (id === this.pendingNavTargetKpId) {
                this.clearPendingNavLock();
              } else {
                continue;
              }
            }
            if (id !== this.activeKpId) {
              this.updateTocCurrentMarker(id, true);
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
      const targetId = target.getAttribute('data-kp-id');
      this.store.clearHighlightedKp();
      if (targetId) this.lockScrollSpyUntilTarget(targetId);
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
    collapseLongByDefault: boolean,
    splitOpen: boolean
  ): HTMLElement {
    const hasInlineMedia = !splitOpen && Boolean(kp.diagram || kp.figure);
    const hasAnyVisualOrSandbox = Boolean(kp.diagram || kp.figure || getSandboxForKp(kp.id));
    const isFocusedInSplit = splitOpen && this.activeKpId === kp.id;
    const card = el('article', {
      className: `card kp-card${hasInlineMedia ? ' has-media' : ''}${isFocusedInSplit ? ' is-split-focused' : ''}`,
      attrs: { id: kp.id, 'data-kp-id': kp.id },
    });

    // Head
    const head = el('div', { className: 'kp-head' });
    const titleBox = el('div');
    const anchorText = lang === 'en' ? kp.anchorEn || kp.anchor : kp.anchor;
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

    const headBtns = el('div', { className: 'kp-head-actions' });
    if (splitOpen) {
      const inspectBtn = el('button', {
        className: `btn btn-sm${isFocusedInSplit ? ' btn-quant' : ''}`,
        text: isFocusedInSplit
          ? pickUiText(lang, '对照中', 'Active')
          : pickUiText(lang, '对照图解', 'Inspect'),
        attrs: {
          type: 'button',
          'data-notes-focus-kp': kp.id,
          'aria-pressed': String(isFocusedInSplit),
        },
      });
      inspectBtn.addEventListener('click', () => {
        this.lockScrollSpyUntilTarget(kp.id);
        this.updateTocCurrentMarker(kp.id, true);
      });
      headBtns.appendChild(inspectBtn);
    } else if (hasAnyVisualOrSandbox) {
      const splitQuickBtn = el('button', {
        className: 'btn btn-sm',
        text: `◫ ${pickUiText(lang, '分屏对照', 'Split')}`,
        attrs: {
          type: 'button',
          'data-notes-open-split': kp.id,
          title: pickUiText(lang, '在右侧分屏中对照本知识点图解与沙盒', 'Inspect figure or sandbox in split pane'),
        },
      });
      splitQuickBtn.addEventListener('click', () => {
        this.activeKpId = kp.id;
        this.store.setNotesSplitOpen(true);
      });
      headBtns.appendChild(splitQuickBtn);
    }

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
    headBtns.appendChild(bmBtn);
    head.appendChild(headBtns);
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

    const dataHost = hasInlineMedia ? el('div', { className: 'kp-media-main' }) : card;

    // Collapsible Comparison Matrix Table
    const tableFold = el('details', {
      className: 'kp-fold',
      attrs: collapseLongByDefault && kp.rows.length >= 4 && !hasInlineMedia ? {} : { open: '' },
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
    const formulaText = lang === 'en' ? kp.formulaEn || kp.formula : kp.formula;
    if (formulaText.trim()) {
      const formulaBox = el('pre', { className: 'formula-box', text: formulaText });
      dataHost.appendChild(formulaBox);
    }

    if (hasInlineMedia) {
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

        const rail = el('div', { className: 'kp-media-rail' });
        const parts = renderEmbeddedDiagramParts(kp.diagram, lang, this.visualSession);
        aside.appendChild(parts.visualEl);
        rail.appendChild(aside);
        if (parts.controlsEl) {
          parts.controlsEl.classList.add('kp-media-controls');
          rail.appendChild(parts.controlsEl);
        }
        split.appendChild(rail);
        split.appendChild(dataHost);
      } else if (kp.figure) {
        aside.appendChild(renderLogicFigure(kp.figure, lang));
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

    const linkedSb = getSandboxForKp(kp.id);
    if (linkedSb) {
      const toSb = el('button', {
        className: 'btn btn-sm',
        text: `${pickUiText(lang, `演练 ${linkedSb.code} 沙盒`, `Open ${linkedSb.code} Sandbox`)} →`,
        attrs: { type: 'button', 'data-kp-sandbox': linkedSb.id },
      });
      toSb.addEventListener('click', () => {
        if (splitOpen) {
          this.activeKpId = kp.id;
          this.lockScrollSpyUntilTarget(kp.id);
          this.updateTocCurrentMarker(kp.id, false);
          this.syncSplitPaneForKp(kp.id, 'sandbox');
        } else {
          this.store.openSandbox(linkedSb.id);
        }
      });
      actions.appendChild(toSb);
    }
    card.appendChild(actions);

    return card;
  }
}
