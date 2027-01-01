import '../../styles/content-blocks.css';
import '../../styles/course.css';
import { formatCourseItemCode } from '../../core/dynamicCourse';
import { buildSessionQueue, createInitialCardState, previewIntervals } from '../../core/sm2';
import type { DeckQueueMode } from '../../core/sm2';
import type { Flashcard, LangMode, ModuleId, SM2Rating } from '../../data/types';
import {
  appendPlainMultiline,
  clearEl,
  createBiSpan,
  el,
  pickLangText,
} from '../dom';
import type { AppStore } from '../store';
import { getActiveCourseContext } from './courseContext';

export class FlashcardsView {
  private queue: string[] = [];
  private cursor = 0;
  private isFlipped = false;
  private lastFilterSignature = '';
  private currentCardId: string | null = null;
  private activeContainer: HTMLElement | null = null;
  private keyListenerBound = false;
  private renderNonce = 0;
  private pendingRebuildAfterRate = false;

  constructor(private readonly store: AppStore) {}

  private ensureKeyListener(): void {
    if (this.keyListenerBound || typeof window === 'undefined') return;
    this.keyListenerBound = true;
    window.addEventListener('keydown', (e) => {
      if (e.repeat || this.store.getUi().activeTab !== 'cards') return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === ' ' || e.key === 'Enter') {
        if (target && target.tagName === 'BUTTON') return;
        e.preventDefault();
        this.toggleFlip();
      } else if (this.isFlipped && (e.key === '1' || e.key === '2' || e.key === '3' || e.key === '4')) {
        e.preventDefault();
        const map: Record<string, SM2Rating> = {
          '1': 'again',
          '2': 'hard',
          '3': 'good',
          '4': 'easy',
        };
        this.handleRate(map[e.key]);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        this.step(1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        this.step(-1);
      }
    });
  }

  private syncQueueIfNeeded(): void {
    const ui = this.store.getUi();
    const signature = `${ui.activeCourseId}|${ui.cardsModFilter}|${ui.cardsQueueMode}|${this.store.getProgressRevision()}`;
    if (signature !== this.lastFilterSignature) {
      this.lastFilterSignature = signature;
      this.rebuildQueue();
    }
  }

  private rebuildQueue(): void {
    this.pendingRebuildAfterRate = false;
    const ui = this.store.getUi();
    const progress = this.store.getProgress();
    this.queue = buildSessionQueue(
      getActiveCourseContext(this.store).corpus.flashcards,
      progress.cards,
      ui.cardsModFilter,
      ui.cardsQueueMode,
      Date.now()
    );
    this.cursor = 0;
    this.isFlipped = false;
    this.currentCardId = this.queue[0] ?? null;
  }

  private toggleFlip(): void {
    if (!this.currentCardId) return;
    this.isFlipped = !this.isFlipped;
    const before = this.renderNonce;
    if (this.isFlipped) {
      this.store.touchFlashcard(this.currentCardId);
    }
    if (this.renderNonce === before && this.activeContainer) {
      this.render(this.activeContainer);
    }
  }

  private step(delta: number): void {
    if (this.queue.length === 0) return;
    const next = Math.max(0, Math.min(this.queue.length - 1, this.cursor + delta));
    if (next !== this.cursor) {
      this.cursor = next;
      this.currentCardId = this.queue[this.cursor] ?? null;
      this.isFlipped = false;
      if (this.activeContainer) {
        this.render(this.activeContainer);
      }
    }
  }

  private handleRate(rating: SM2Rating): void {
    const cardId = this.queue[this.cursor];
    if (!cardId) return;

    if (rating === 'again') {
      // Re-insert +3 positions later in current session queue
      const insertAt = Math.min(this.queue.length, this.cursor + 4);
      this.queue.splice(insertAt, 0, cardId);
    }

    if (this.cursor + 1 < this.queue.length) {
      this.cursor += 1;
      this.currentCardId = this.queue[this.cursor];
      this.isFlipped = false;
    } else {
      // Reached end of session queue; rebuild remaining due/filtered cards once store updates
      this.pendingRebuildAfterRate = true;
    }

    const before = this.renderNonce;
    this.store.rateFlashcard(cardId, rating);
    if (this.pendingRebuildAfterRate) {
      this.pendingRebuildAfterRate = false;
      this.rebuildQueue();
    }
    if (this.renderNonce === before && this.activeContainer) {
      this.render(this.activeContainer);
    }
  }

  private formatIntervalLabel(days: number, lang: LangMode): string {
    if (days === 0) {
      return pickLangText(lang, '本次重来 (+3位)', 'Again (+3)');
    }
    return `${days}d`;
  }

  render(container: HTMLElement): void {
    this.renderNonce += 1;
    this.activeContainer = container;
    this.ensureKeyListener();
    this.syncQueueIfNeeded();
    if (this.pendingRebuildAfterRate) {
      this.pendingRebuildAfterRate = false;
      this.rebuildQueue();
    }

    clearEl(container);
    const ui = this.store.getUi();
    const progress = this.store.getProgress();
    const lang = progress.lang;
    const { meta: course, corpus } = getActiveCourseContext(this.store);
    const deckSize = corpus.flashcards.length;

    // Header
    const header = el('div', { className: 'view-header' });
    const titleWrap = el('div');
    titleWrap.appendChild(
      el('h2', {
        className: 'view-title',
        text: pickLangText(lang, `${course.titleZh} · SM-2 记忆卡`, `${course.titleEn} · SM-2 Deck`),
      })
    );
    const subP = el('p', {
      className: 'view-subtitle',
      text: pickLangText(lang, `${deckSize} 张高频核心概念卡`, `${deckSize} Core Cards`),
    });
    subP.appendChild(
      el('span', {
        className: 'desktop-only-hint',
        text: pickLangText(
          lang,
          ' · 快捷键: Space/Enter 翻转 · 1/2/3/4 评分 · ←/→ 切换',
          ' · Shortcuts: Space/Enter Flip · 1/2/3/4 Rate · ←/→ Navigate'
        ),
      })
    );
    titleWrap.appendChild(subP);
    header.appendChild(titleWrap);

    // Queue Mode Segmented Switch
    const modeSeg = el('div', { className: 'segmented' });
    const modes: Array<{ key: DeckQueueMode; zh: string; en: string }> = [
      { key: 'due', zh: '今日到期', en: 'Due Today' },
      { key: 'all', zh: '全部卡片', en: 'All Cards' },
      { key: 'unmastered', zh: '未掌握', en: 'Unmastered' },
    ];
    for (const m of modes) {
      const btn = el('button', {
        className: `seg-btn${ui.cardsQueueMode === m.key ? ' active' : ''}`,
        text: pickLangText(lang, m.zh, m.en),
        attrs: { type: 'button', 'data-queue-mode': m.key },
      });
      btn.addEventListener('click', () => {
        this.store.setCardsFilter(ui.cardsModFilter, m.key);
      });
      modeSeg.appendChild(btn);
    }
    header.appendChild(modeSeg);
    container.appendChild(header);

    // Module Filter Strip
    const filterStrip = el('div', {
      className: 'filter-strip course-mod-filter-strip',
      attrs: {
        role: 'group',
        tabindex: '0',
        'aria-label': pickLangText(lang, '按模块筛选记忆卡', 'Filter flashcards by module'),
      },
    });
    const addModPill = (label: string, mod: ModuleId | 'all') => {
      const pill = el('button', {
        className: `pill-btn${ui.cardsModFilter === mod ? ' active' : ''}`,
        text: label,
        attrs: { type: 'button' },
      });
      pill.addEventListener('click', () => {
        this.store.setCardsFilter(mod, ui.cardsQueueMode);
      });
      filterStrip.appendChild(pill);
    };
    addModPill(pickLangText(lang, '全部模块', 'All Modules'), 'all');
    for (const m of course.modules) {
      addModPill(`${m.code} · ${pickLangText(lang, m.titleZh, m.titleEn)}`, m.id);
    }
    container.appendChild(filterStrip);

    // Empty Queue State
    const activeId = this.queue[this.cursor];
    const card: Flashcard | undefined = corpus.flashcards.find((c) => c.id === activeId);

    if (!card) {
      const doneCard = el('div', { className: 'card deck-stage' });
      doneCard.appendChild(
        el('h3', {
          className: 'font-serif',
          text: pickLangText(lang, '当前队列已全部完成！', 'Session Queue Complete!'),
        })
      );
      doneCard.appendChild(
        el('p', {
          text: pickLangText(
            lang,
            '今日到期的记忆卡已复习完毕。你可以切换为「全部卡片」继续巩固，或前往测验检验实战准确率。',
            'All due cards in this filter are reviewed. Switch to "All Cards" to continue drilling or open Quiz.'
          ),
        })
      );
      const ctaRow = el('div', { className: 'kp-actions' });
      const reviewAllBtn = el('button', {
        className: 'btn btn-primary',
        text: pickLangText(lang, '复习全部卡片', 'Review All Cards'),
        attrs: { type: 'button' },
      });
      reviewAllBtn.addEventListener('click', () => {
        this.store.setCardsFilter(ui.cardsModFilter, 'all');
      });
      const toQuizBtn = el('button', {
        className: 'btn',
        text: pickLangText(lang, '前往模块测验', 'Go to Quiz'),
        attrs: { type: 'button' },
      });
      toQuizBtn.addEventListener('click', () => this.store.setTab('quiz'));
      ctaRow.appendChild(reviewAllBtn);
      ctaRow.appendChild(toQuizBtn);
      doneCard.appendChild(ctaRow);
      container.appendChild(doneCard);
      return;
    }

    const cardState = Object.prototype.hasOwnProperty.call(progress.cards, card.id)
      ? progress.cards[card.id]
      : createInitialCardState(Date.now());
    const intervals = previewIntervals(cardState, Date.now());

    const stage = el('div', { className: 'deck-stage' });

    // Card Surface
    const cardEl = el('div', { className: 'sm2-card' });

    // Meta row
    const meta = el('div', { className: 'flashcard-meta' });
    const leftMeta = el('span', {
      className: 'mono',
      text: `${formatCourseItemCode(card.id).toUpperCase()} · ${card.mod.toUpperCase()} · ${this.cursor + 1} / ${this.queue.length}`,
    });
    const statusClass =
      cardState.status === 'mastered' ? 'ok' : cardState.status === 'learning' ? 'warn' : 'neutral';
    const statusPill = el('span', {
      className: `status-pill ${statusClass}`,
      text: `${cardState.status.toUpperCase()} · EF ${cardState.easiness.toFixed(2)} · I ${cardState.intervalDays}d · Lapses ${cardState.lapses}`,
    });
    meta.appendChild(leftMeta);
    meta.appendChild(statusPill);
    cardEl.appendChild(meta);

    // Question Prompt
    const promptEl = el('h3', { className: 'flashcard-question' });
    promptEl.appendChild(createBiSpan(lang, card.qZh, card.qEn));
    cardEl.appendChild(promptEl);

    if (!this.isFlipped) {
      const flipBtn = el('button', {
        className: 'btn btn-primary',
        attrs: { type: 'button', 'data-action': 'flip-card' },
      });
      flipBtn.appendChild(
        document.createTextNode(pickLangText(lang, '翻转查看答案', 'Flip to Show Answer'))
      );
      flipBtn.appendChild(
        el('span', { className: 'desktop-only-hint', text: ' (Space / Enter)' })
      );
      flipBtn.addEventListener('click', () => this.toggleFlip());
      cardEl.appendChild(flipBtn);
    } else {
      const answerBox = el('div', { className: 'flashcard-answer' });
      const answerLines = el('div', { className: 'flashcard-answer-lines' });
      if (lang === 'zh') {
        appendPlainMultiline(answerLines, card.aZh);
      } else if (lang === 'en') {
        appendPlainMultiline(answerLines, card.aEn || card.aZh);
      } else {
        appendPlainMultiline(answerLines, card.aZh);
        if (card.aEn && card.aEn !== card.aZh) {
          answerLines.appendChild(document.createElement('br'));
          const sec = el('span', { className: 'bilingual-secondary' });
          appendPlainMultiline(sec, card.aEn);
          answerLines.appendChild(sec);
        }
      }
      answerBox.appendChild(answerLines);

      const takeaways =
        lang === 'en' && (card.takeawaysEn ?? []).length > 0
          ? card.takeawaysEn ?? []
          : card.takeawaysZh ?? [];
      if (takeaways.length > 0) {
        const ul = el('ul', { className: 'takeaway-list' });
        takeaways.forEach((item, idx) => {
          const li = el('li');
          if (lang === 'bi' && card.takeawaysEn?.[idx]) {
            li.appendChild(createBiSpan(lang, item, card.takeawaysEn[idx]));
          } else {
            li.textContent = item;
          }
          ul.appendChild(li);
        });
        answerBox.appendChild(ul);
      }

      const cardFormula = lang === 'en' ? (card.formulaEn || card.formula) : card.formula;
      if (cardFormula) {
        answerBox.appendChild(el('pre', { className: 'formula-box', text: cardFormula }));
      }

      const cardFooter = el('div', { className: 'kp-actions' });
      const hideBtn = el('button', {
        className: 'btn btn-sm',
        text: pickLangText(lang, '收起答案', 'Hide Answer'),
        attrs: { type: 'button', 'data-action': 'flip-card' },
      });
      hideBtn.addEventListener('click', () => this.toggleFlip());
      cardFooter.appendChild(hideBtn);

      const shortKp = formatCourseItemCode(card.kpId);
      const jumpBtn = el('button', {
        className: 'btn btn-sm btn-quant',
        text: pickLangText(lang, `回看原知识点 (${shortKp})`, `Source KP (${shortKp})`),
        attrs: { type: 'button', 'data-jump-kp': card.kpId },
      });
      jumpBtn.addEventListener('click', () => this.store.jumpToKp(card.kpId));
      cardFooter.appendChild(jumpBtn);

      answerBox.appendChild(cardFooter);
      cardEl.appendChild(answerBox);
    }

    stage.appendChild(cardEl);

    // Rating Bar (enabled & prominent when flipped, still accessible or shown clearly)
    if (this.isFlipped) {
      const ratingBar = el('div', { className: 'rating-bar' });
      const specs: Array<{ rating: SM2Rating; zh: string; en: string; keyHint: string }> = [
        { rating: 'again', zh: '重来', en: 'Again', keyHint: '1' },
        { rating: 'hard', zh: '困难', en: 'Hard', keyHint: '2' },
        { rating: 'good', zh: '良好', en: 'Good', keyHint: '3' },
        { rating: 'easy', zh: '简单', en: 'Easy', keyHint: '4' },
      ];
      for (const spec of specs) {
        const btn = el('button', {
          className: 'rate-btn',
          attrs: { type: 'button', 'data-rating': spec.rating },
        });
        btn.appendChild(
          el('span', { text: `[${spec.keyHint}] ${pickLangText(lang, spec.zh, spec.en)}` })
        );
        btn.appendChild(
          el('small', { text: this.formatIntervalLabel(intervals[spec.rating], lang) })
        );
        btn.addEventListener('click', () => this.handleRate(spec.rating));
        ratingBar.appendChild(btn);
      }
      stage.appendChild(ratingBar);
    }

    // Prev / Next Nav Row
    const navRow = el('div', { className: 'kp-actions' });
    const prevBtn = el('button', {
      className: 'btn btn-sm',
      text: pickLangText(lang, '← 上一张', '← Previous'),
      attrs: { type: 'button' },
    });
    prevBtn.disabled = this.cursor === 0;
    prevBtn.addEventListener('click', () => this.step(-1));

    const nextBtn = el('button', {
      className: 'btn btn-sm',
      text: pickLangText(lang, '下一张 →', 'Next →'),
      attrs: { type: 'button' },
    });
    nextBtn.disabled = this.cursor >= this.queue.length - 1;
    nextBtn.addEventListener('click', () => this.step(1));

    navRow.appendChild(prevBtn);
    navRow.appendChild(nextBtn);
    stage.appendChild(navRow);

    container.appendChild(stage);
  }
}
