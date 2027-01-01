/**
 * Shared Sticky Split-Screen Visual & Sandbox Reference Pane.
 *
 * Powers the side-by-side "图文对照分屏" mode in both NotesView and QuizView:
 *  - Desktop (>=1024px): sticky right pane synced to the active KP / quiz question
 *  - Mobile/narrow (<1024px): collapsible sticky top dock with zero horizontal overflow
 *  - Supports switching cleanly between the KP's Diagram/Logic Figure and its linked
 *    interactive Sandbox (lazy-loaded on demand via dynamic import).
 */

import { formatCourseItemCode } from '../core/dynamicCourse';
import { getSandboxForKp, type SandboxMeta } from '../data/sandboxes';
import type { KnowledgePoint, LangMode } from '../data/types';
import { clearEl, createBiSpan, el, pickLangText, pickUiText } from './dom';
import {
  type KpVisualSession,
  renderEmbeddedDiagramParts,
  renderLogicFigure,
} from './kpVisuals';
import type { AppStore } from './store';

const CJK_RE = /[\p{Script=Han}\u3000-\u303f\ufe30-\ufe4f\uff01-\uff0f\uff1a-\uff20\uff3b-\uff40\uff5b-\uff65]/u;

function pickSafeEn(enVal: string | undefined, zhFallback: string, asciiDefault: string): string {
  if (enVal && enVal.trim() && !CJK_RE.test(enVal)) return enVal;
  if (zhFallback && zhFallback.trim() && !CJK_RE.test(zhFallback)) return zhFallback;
  return asciiDefault;
}

export type SplitPaneMode = 'visual' | 'sandbox';

export interface SplitVisualContext {
  kp: KnowledgePoint | null;
  /** Context label above title (e.g. '正在对照' or 'Q05 · 对照图解'). */
  contextLabelZh: string;
  contextLabelEn: string;
  /** In Quiz mode before answering, keep conceptual essence hidden to avoid spoiling MCQ answers. */
  spoilerSafe?: boolean;
  /** Optional "jump to full source note" action (used in QuizView). */
  showJumpToNote?: boolean;
}

export class SplitVisualPane {
  readonly root: HTMLElement;
  private mode: SplitPaneMode = 'visual';
  private userChosenModeForKpId: string | null = null;
  private mobileCollapsed = false;
  private currentCtx: SplitVisualContext | null = null;
  private sandboxLoadSeq = 0;
  private sandboxMod: typeof import('./sandboxWidgets') | null = null;

  constructor(
    private readonly store: AppStore,
    private readonly visualSession: KpVisualSession,
    private readonly onClose: () => void
  ) {
    this.root = el('aside', {
      className: 'split-visual-pane',
      attrs: {
        'data-split-visual-pane': 'true',
        'aria-label': pickUiText(
          this.store.getLang(),
          '图文对照分屏面板',
          'Split Visual Reference Pane'
        ),
      },
    });
  }

  setContext(ctx: SplitVisualContext, preferredMode?: SplitPaneMode): void {
    const nextKpId = ctx.kp?.id ?? null;
    const prevKpId = this.currentCtx?.kp?.id ?? null;
    this.currentCtx = ctx;

    if (preferredMode) {
      this.mode = preferredMode;
      this.userChosenModeForKpId = nextKpId;
    } else if (nextKpId !== prevKpId) {
      // Auto-pick best default mode for the newly focused KP
      const kp = ctx.kp;
      const hasVisual = Boolean(kp && (kp.diagram || kp.figure));
      const hasSandbox = Boolean(kp && getSandboxForKp(kp.id));
      if (!hasVisual && hasSandbox) {
        this.mode = 'sandbox';
      } else {
        this.mode = 'visual';
      }
      this.userChosenModeForKpId = null;
    } else if (this.userChosenModeForKpId !== nextKpId) {
      const kp = ctx.kp;
      if (this.mode === 'sandbox' && !(kp && getSandboxForKp(kp.id))) {
        this.mode = 'visual';
      }
    }

    this.render();
  }

  private render(): void {
    clearEl(this.root);
    const lang = this.store.getLang();
    this.root.setAttribute(
      'aria-label',
      pickUiText(lang, '图文对照分屏面板', 'Split Visual Reference Pane')
    );
    this.root.classList.toggle('is-collapsed-mobile', this.mobileCollapsed);

    const ctx = this.currentCtx;
    const kp = ctx?.kp ?? null;
    const linkedSandbox: SandboxMeta | undefined = kp ? getSandboxForKp(kp.id) : undefined;
    const hasVisual = Boolean(kp && (kp.diagram || kp.figure));

    // Top Header Bar
    const head = el('div', { className: 'split-visual-head' });
    const titleCol = el('div', { className: 'split-visual-title-col' });
    titleCol.appendChild(
      el('span', {
        className: 'split-visual-kicker mono',
        text: ctx
          ? pickUiText(lang, ctx.contextLabelZh, ctx.contextLabelEn)
          : pickUiText(lang, '图文对照', 'VISUAL REFERENCE'),
      })
    );
    if (kp) {
      const codeFallback = formatCourseItemCode(kp.id).toUpperCase();
      const anchor =
        lang === 'en' ? pickSafeEn(kp.anchorEn, kp.anchor, codeFallback) : kp.anchor;
      const kpTitle =
        lang === 'en' ? pickSafeEn(kp.titleEn, kp.titleZh, codeFallback) : kp.titleZh;
      titleCol.appendChild(
        el('strong', {
          className: 'split-visual-title',
          text: `${anchor} · ${kpTitle}`,
        })
      );
    } else {
      titleCol.appendChild(
        el('strong', {
          className: 'split-visual-title',
          text: pickUiText(lang, '未选中知识点', 'No topic selected'),
        })
      );
    }
    head.appendChild(titleCol);

    const actions = el('div', { className: 'split-visual-actions' });

    // Mode toggle (Diagram vs Sandbox) only when KP links to an interactive sandbox
    if (kp && linkedSandbox) {
      const seg = el('div', {
        className: 'segmented segmented-compact',
        attrs: { role: 'group', 'aria-label': pickUiText(lang, '切换图解或沙盒', 'Switch visual or sandbox') },
      });
      const visBtn = el('button', {
        className: `seg-btn${this.mode === 'visual' ? ' active' : ''}`,
        text: pickUiText(lang, '图解', 'Visual'),
        attrs: {
          type: 'button',
          'data-split-mode': 'visual',
          'aria-pressed': String(this.mode === 'visual'),
        },
      });
      const sbBtn = el('button', {
        className: `seg-btn${this.mode === 'sandbox' ? ' active' : ''}`,
        text: pickUiText(lang, '沙盒', 'Sandbox'),
        attrs: {
          type: 'button',
          'data-split-mode': 'sandbox',
          'aria-pressed': String(this.mode === 'sandbox'),
        },
      });
      visBtn.addEventListener('click', () => {
        if (this.mode === 'visual') return;
        this.mode = 'visual';
        this.userChosenModeForKpId = kp.id;
        this.mobileCollapsed = false;
        this.render();
      });
      sbBtn.addEventListener('click', () => {
        if (this.mode === 'sandbox') return;
        this.mode = 'sandbox';
        this.userChosenModeForKpId = kp.id;
        this.mobileCollapsed = false;
        this.render();
      });
      seg.appendChild(visBtn);
      seg.appendChild(sbBtn);
      actions.appendChild(seg);
    }

    // Mobile collapse button (<1024px)
    const collapseBtn = el('button', {
      className: 'btn btn-sm split-mobile-collapse-btn',
      text: this.mobileCollapsed
        ? pickUiText(lang, '展开图解', 'Show')
        : pickUiText(lang, '收起', 'Hide'),
      attrs: {
        type: 'button',
        'data-action': 'split-toggle-collapse',
        'aria-expanded': String(!this.mobileCollapsed),
      },
    });
    collapseBtn.addEventListener('click', () => {
      this.mobileCollapsed = !this.mobileCollapsed;
      this.render();
    });
    actions.appendChild(collapseBtn);

    const closeBtn = el('button', {
      className: 'btn btn-sm split-close-btn',
      text: '×',
      attrs: {
        type: 'button',
        'data-action': 'close-split-visual',
        'aria-label': pickUiText(lang, '关闭图文分屏', 'Close split visual pane'),
        title: pickUiText(lang, '关闭图文分屏', 'Close split visual pane'),
      },
    });
    closeBtn.addEventListener('click', () => this.onClose());
    actions.appendChild(closeBtn);

    head.appendChild(actions);
    this.root.appendChild(head);

    // Collapsible Body
    const body = el('div', { className: 'split-visual-body' });
    if (!kp) {
      body.appendChild(
        el('div', {
          className: 'info-banner',
          text: pickUiText(
            lang,
            '点击左侧任意知识点或题目，即可在此同步对照图解与沙盒。',
            'Select any knowledge point or question on the left to inspect its diagram or sandbox here.'
          ),
        })
      );
      this.root.appendChild(body);
      return;
    }

    if (this.mode === 'sandbox' && linkedSandbox) {
      this.renderSandboxSlot(body, linkedSandbox, lang);
    } else {
      this.renderVisualSlot(body, kp, linkedSandbox, hasVisual, Boolean(ctx?.spoilerSafe), lang);
    }

    // Quiet footer links
    const foot = el('div', { className: 'split-visual-foot' });
    if (linkedSandbox) {
      const fullSbBtn = el('button', {
        className: 'hub-child-quicklink',
        text: `${pickUiText(lang, `全屏打开 ${linkedSandbox.code} 沙盒`, `Open ${linkedSandbox.code} Full Sandbox`)} ↗`,
        attrs: { type: 'button', 'data-action': 'split-open-full-sandbox' },
      });
      fullSbBtn.addEventListener('click', () => this.store.openSandbox(linkedSandbox.id));
      foot.appendChild(fullSbBtn);
    }
    if (ctx?.showJumpToNote && !ctx?.spoilerSafe) {
      if (foot.childElementCount > 0) {
        foot.appendChild(el('span', { className: 'hub-child-sep', text: '·' }));
      }
      const noteBtn = el('button', {
        className: 'hub-child-quicklink',
        text: `${pickUiText(lang, '回看完整笔记', 'Open Full Note')} →`,
        attrs: { type: 'button', 'data-action': 'split-jump-note' },
      });
      noteBtn.addEventListener('click', () => this.store.jumpToKp(kp.id));
      foot.appendChild(noteBtn);
    }
    if (foot.childElementCount > 0) {
      body.appendChild(foot);
    }

    this.root.appendChild(body);
  }

  private renderVisualSlot(
    body: HTMLElement,
    kp: KnowledgePoint,
    linkedSandbox: SandboxMeta | undefined,
    hasVisual: boolean,
    spoilerSafe: boolean,
    lang: LangMode
  ): void {
    if (kp.diagram) {
      const parts = renderEmbeddedDiagramParts(kp.diagram, lang, this.visualSession);
      body.appendChild(parts.visualEl);
      if (parts.controlsEl) {
        body.appendChild(parts.controlsEl);
      }
    } else if (kp.figure) {
      body.appendChild(renderLogicFigure(kp.figure, lang));
    } else {
      const note = el('div', { className: 'info-banner split-visual-empty' });
      if (linkedSandbox) {
        note.appendChild(
          el('p', {
            text: pickUiText(
              lang,
              `本知识点配有交互计算沙盒「${linkedSandbox.code} · ${linkedSandbox.titleZh}」，可点击上方「沙盒」切换演练。`,
              `This topic links to interactive sandbox "${linkedSandbox.code} · ${linkedSandbox.titleEn}". Switch to Sandbox above to calculate live.`
            ),
          })
        );
      } else {
        note.appendChild(
          el('p', {
            text: spoilerSafe
              ? pickUiText(
                  lang,
                  '本题对应考点以概念辨析为主，暂无独立配图；作答后可查看完整解析与原知识点。',
                  'This question tests conceptual distinctions without a standalone figure; submit an answer to view full explanation.'
                )
              : pickUiText(
                  lang,
                  '本知识点以表格对比与条文归纳为主，暂无独立配图。',
                  'This knowledge point relies on structured comparison tables rather than a standalone figure.'
                ),
          })
        );
      }
      body.appendChild(note);
    }

    // Show formula card cleanly below diagram/figure when present (folded on unanswered quiz to avoid spoiling MCQs)
    const formulaText =
      lang === 'en' ? pickSafeEn(kp.formulaEn, kp.formula, '') : kp.formula;
    if (formulaText && formulaText.trim()) {
      if (spoilerSafe) {
        const fold = el('details', { className: 'kp-fold split-spoiler-fold' });
        fold.appendChild(
          el('summary', {
            className: 'kp-fold-summary',
            text: pickUiText(lang, '展开考点公式提示（防剧透默认折叠）', 'Show Formula Hint (collapsed before submit)'),
          })
        );
        fold.appendChild(el('pre', { className: 'formula-box', text: formulaText }));
        body.appendChild(fold);
      } else {
        const formulaWrap = el('div', { className: 'split-formula-ref' });
        formulaWrap.appendChild(
          el('span', {
            className: 'callout-label',
            text: pickUiText(lang, '核心公式 / 逻辑口诀', 'Key Formula / Rule'),
          })
        );
        formulaWrap.appendChild(el('pre', { className: 'formula-box', text: formulaText }));
        body.appendChild(formulaWrap);
      }
    } else if (!hasVisual && !spoilerSafe) {
      const ess = el('div', { className: 'callout-essence' });
      ess.appendChild(
        el('span', {
          className: 'callout-label',
          text: pickLangText(lang, '核心本质', 'Core Essence'),
        })
      );
      ess.appendChild(
        lang === 'en'
          ? el('span', { text: pickSafeEn(kp.essenceEn, kp.essenceZh, '') })
          : createBiSpan(lang, kp.essenceZh, kp.essenceEn)
      );
      body.appendChild(ess);
    }
  }

  private renderSandboxSlot(body: HTMLElement, sb: SandboxMeta, lang: LangMode): void {
    const slot = el('div', {
      className: 'split-sandbox-host',
      attrs: { 'data-split-sandbox': sb.id },
    });
    body.appendChild(slot);

    if (this.sandboxMod) {
      slot.appendChild(
        this.sandboxMod.sharedSandboxEngine.renderSandbox(sb.id, lang, { compact: true })
      );
      return;
    }

    slot.appendChild(
      el('div', {
        className: 'view-loading-shell',
        text: pickUiText(lang, '正在载入交互沙盒…', 'Loading interactive sandbox…'),
      })
    );
    const seq = ++this.sandboxLoadSeq;
    void import('./sandboxWidgets')
      .then((mod) => {
        this.sandboxMod = mod;
        if (seq !== this.sandboxLoadSeq || !slot.isConnected) return;
        clearEl(slot);
        slot.appendChild(
          mod.sharedSandboxEngine.renderSandbox(sb.id, this.store.getLang(), { compact: true })
        );
      })
      .catch(() => {
        if (seq !== this.sandboxLoadSeq || !slot.isConnected) return;
        clearEl(slot);
        const curLang = this.store.getLang();
        const errBox = el('div', { className: 'error-banner', attrs: { role: 'alert' } });
        errBox.appendChild(
          el('p', {
            text: pickUiText(curLang, '沙盒模块加载失败，请重试。', 'Failed to load sandbox widget.'),
          })
        );
        const retryBtn = el('button', {
          className: 'btn btn-sm btn-primary',
          text: pickUiText(curLang, '重试加载', 'Retry'),
          attrs: { type: 'button', 'data-action': 'split-retry-sandbox' },
        });
        retryBtn.addEventListener('click', () => this.render());
        errBox.appendChild(retryBtn);
        slot.appendChild(errBox);
      });
  }
}
