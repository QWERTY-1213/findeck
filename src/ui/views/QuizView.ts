import '../../styles/content-blocks.css';
import '../../styles/course.css';
import { formatCourseItemCode } from '../../core/dynamicCourse';
import { computeQuizAnalytics } from '../../core/quiz';
import { getSandboxForKp } from '../../data/sandboxes';
import type { KnowledgePoint, LangMode, ModuleId, QuizQuestion } from '../../data/types';
import { clearEl, createBiSpan, el, pickLangText, pickUiText } from '../dom';
import { createKpVisualSession, type KpVisualSession } from '../kpVisuals';
import { type SplitPaneMode, SplitVisualPane } from '../splitVisualPane';
import type { AppStore } from '../store';
import { getActiveCourseContext } from './courseContext';

const OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const;

export class QuizView {
  private unlockedQuestions = new Set<string>();
  private lastCourseId: string | null = null;
  private activeContainer: HTMLElement | null = null;
  private focusedQuizId: string | null = null;
  private visualSession: KpVisualSession = createKpVisualSession();
  private splitPane: SplitVisualPane | null = null;
  private currentFilteredQuizzes: readonly QuizQuestion[] = [];
  private kpById = new Map<string, KnowledgePoint>();

  constructor(private readonly store: AppStore) {}

  private syncSplitPaneForQuiz(
    q: QuizQuestion | null,
    preferredMode?: SplitPaneMode
  ): void {
    if (!this.splitPane || !this.store.getUi().quizSplitOpen) return;
    const targetQ = q ?? this.currentFilteredQuizzes[0] ?? null;
    this.focusedQuizId = targetQ?.id ?? null;
    const kp = targetQ ? this.kpById.get(targetQ.kpId) ?? null : null;
    const progress = this.store.getProgress();
    const isAnswered =
      Boolean(targetQ) &&
      progress.quizAnswers[targetQ!.id] !== undefined &&
      !this.unlockedQuestions.has(targetQ!.id);
    const qCode = targetQ ? formatCourseItemCode(targetQ.id).toUpperCase() : '';

    this.splitPane.setContext(
      {
        kp,
        contextLabelZh: qCode ? `${qCode} · 图文对照` : '做题图文对照',
        contextLabelEn: qCode ? `${qCode} · VISUAL REF` : 'QUIZ VISUAL REF',
        spoilerSafe: !isAnswered,
        showJumpToNote: true,
      },
      preferredMode
    );

    if (this.activeContainer && targetQ) {
      const lang = this.store.getLang();
      const cards = this.activeContainer.querySelectorAll<HTMLElement>('[data-quiz-id]');
      for (const c of cards) {
        c.classList.toggle('is-split-focused', c.getAttribute('data-quiz-id') === targetQ.id);
      }
      const visBtns = this.activeContainer.querySelectorAll<HTMLButtonElement>('[data-quiz-visual]');
      for (const b of visBtns) {
        const isCurrent = b.getAttribute('data-quiz-visual') === targetQ.id;
        b.classList.toggle('btn-quant', isCurrent);
        b.setAttribute('aria-pressed', String(isCurrent));
        b.textContent = isCurrent
          ? pickUiText(lang, '对照中', 'Active')
          : pickUiText(lang, '对照图解', 'Visual');
      }
    }
  }

  render(container: HTMLElement): void {
    this.activeContainer = container;
    clearEl(container);
    const ui = this.store.getUi();
    if (this.lastCourseId !== null && this.lastCourseId !== ui.activeCourseId) {
      this.unlockedQuestions.clear();
      this.focusedQuizId = null;
    }
    this.lastCourseId = ui.activeCourseId;
    const progress = this.store.getProgress();
    const lang = progress.lang;
    const { meta: course, corpus } = getActiveCourseContext(this.store);
    const QUIZZES = corpus.quizzes;
    const MODULES = course.modules;
    this.kpById = new Map(corpus.knowledgePoints.map((k) => [k.id, k]));
    const courseQuizIds = new Set(QUIZZES.map((q) => q.id));
    const wrongSet = new Set(progress.wrongQuizIds.filter((id) => courseQuizIds.has(id)));
    const analytics = computeQuizAnalytics(QUIZZES, progress.quizAnswers);
    const splitOpen = ui.quizSplitOpen;

    // Header + Split Visual Mode Toggle
    const header = el('div', { className: 'view-header' });
    const titleWrap = el('div');
    titleWrap.appendChild(
      el('h2', {
        className: 'view-title',
        text: pickLangText(
          lang,
          `${course.titleZh} · 实战选择题与错题诊断本`,
          `${course.titleEn} · Exam Quiz & Wrong-Answer Book`
        ),
      })
    );
    titleWrap.appendChild(
      el('p', {
        className: 'view-subtitle',
        text: pickLangText(
          lang,
          `${QUIZZES.length} 道高频真题 · 逐项干扰项排雷 + 图文/沙盒分屏对照`,
          `${QUIZZES.length} Exam Questions · Distractor Trap Analysis & Split Visual/Sandbox Mode`
        ),
      })
    );
    header.appendChild(titleWrap);

    const headerActions = el('div', { className: 'view-header-actions' });
    const splitBtn = el('button', {
      className: `btn btn-sm${splitOpen ? ' btn-quant' : ''}`,
      text: splitOpen
        ? `◫ ${pickUiText(lang, '退出图文对照', 'Exit Split')}`
        : `◫ ${pickUiText(lang, '图文对照', 'Split Visual')}`,
      attrs: {
        type: 'button',
        'data-action': 'toggle-quiz-split',
        'aria-pressed': String(splitOpen),
      },
    });
    splitBtn.addEventListener('click', () => this.store.setQuizSplitOpen(!splitOpen));
    headerActions.appendChild(splitBtn);
    header.appendChild(headerActions);
    container.appendChild(header);

    // Module Accuracy Breakdown Bar
    const breakdownCard = el('div', { className: 'card accuracy-bar-card' });
    const accPct =
      analytics.answered > 0
        ? Math.round((analytics.correct / analytics.answered) * 100)
        : 0;
    const summaryLine = el('div', { className: 'control-row quiz-summary-line' });
    summaryLine.appendChild(
      el('strong', {
        className: 'quiz-summary-text',
        text: pickLangText(
          lang,
          `总体作答 ${analytics.answered}/${analytics.total} · 正确 ${analytics.correct} · 错题本 ${wrongSet.size}`,
          `Answered ${analytics.answered}/${analytics.total} · Correct ${analytics.correct} · Wrong Book ${wrongSet.size}`
        ),
      })
    );
    summaryLine.appendChild(
      el('span', {
        className: `status-pill ${accPct >= 75 ? 'ok' : analytics.answered > 0 ? 'warn' : 'neutral'}`,
        text: `${accPct}% ACC`,
      })
    );
    breakdownCard.appendChild(summaryLine);

    const modRow = el('div', { className: 'module-stats-row' });
    for (const m of MODULES) {
      const st = analytics.byModule[m.id];
      const modPct = st.answered > 0 ? Math.round((st.correct / st.answered) * 100) : 0;
      const chip = el('div', { className: 'mod-stat-chip' });
      chip.appendChild(el('strong', { className: 'mono', text: m.code }));
      chip.appendChild(
        el('div', {
          className: 'mono',
          text: `${st.correct}/${st.answered} (${st.total})`,
        })
      );
      chip.appendChild(
        el('div', {
          className: 'mono',
          text: st.answered > 0 ? `${modPct}%` : '—',
        })
      );
      modRow.appendChild(chip);
    }
    breakdownCard.appendChild(modRow);
    container.appendChild(breakdownCard);

    // Filter Strip
    const filterStrip = el('div', {
      className: 'filter-strip course-mod-filter-strip',
      attrs: {
        role: 'group',
        tabindex: '0',
        'aria-label': pickUiText(lang, '按模块筛选测验题', 'Filter quizzes by module'),
      },
    });
    const addModPill = (label: string, mod: ModuleId | 'all') => {
      const pill = el('button', {
        className: `pill-btn${ui.quizModFilter === mod && !ui.quizWrongOnly ? ' active' : ''}`,
        text: label,
        attrs: { type: 'button' },
      });
      pill.addEventListener('click', () => this.store.setQuizFilter(mod, false));
      filterStrip.appendChild(pill);
    };
    addModPill(
      pickLangText(lang, `全部 (${QUIZZES.length})`, `All (${QUIZZES.length})`),
      'all'
    );
    for (const m of MODULES) {
      addModPill(`${m.code} · ${pickLangText(lang, m.titleZh, m.titleEn)}`, m.id);
    }

    const wrongPill = el('button', {
      className: `pill-btn${ui.quizWrongOnly ? ' active' : ''}`,
      text: pickLangText(lang, `错题本 (${wrongSet.size})`, `Wrong Book (${wrongSet.size})`),
      attrs: { type: 'button', 'data-filter-wrong': 'true' },
    });
    wrongPill.addEventListener('click', () => {
      this.store.setQuizFilter(ui.quizModFilter, !ui.quizWrongOnly);
    });
    filterStrip.appendChild(wrongPill);
    container.appendChild(filterStrip);

    // Filtered Questions
    const filtered = QUIZZES.filter((q) => {
      if (ui.quizModFilter !== 'all' && q.mod !== ui.quizModFilter) return false;
      if (ui.quizWrongOnly && !wrongSet.has(q.id)) return false;
      return true;
    });
    this.currentFilteredQuizzes = filtered;

    if (filtered.length === 0) {
      const empty = el('div', { className: 'card' });
      empty.appendChild(
        el('p', {
          text: ui.quizWrongOnly
            ? pickLangText(
                lang,
                '错题本当前为空！保持这个节奏，或者返回全部题库继续练习。',
                'Your Wrong Book is empty! Return to all questions to keep practicing.'
              )
            : pickLangText(lang, '暂无匹配题目。', 'No matching questions.'),
        })
      );
      const resetBtn = el('button', {
        className: 'btn btn-primary btn-sm',
        text: pickLangText(lang, '查看全部题目', 'Show All Questions'),
        attrs: { type: 'button' },
      });
      resetBtn.addEventListener('click', () => this.store.setQuizFilter('all', false));
      empty.appendChild(resetBtn);
      container.appendChild(empty);
      return;
    }

    if (!this.focusedQuizId || !filtered.some((q) => q.id === this.focusedQuizId)) {
      this.focusedQuizId = filtered[0].id;
    }

    const list = el('div', { className: 'quiz-list' });
    for (const q of filtered) {
      list.appendChild(
        this.renderQuestionCard(q, lang, progress.quizAnswers[q.id], wrongSet.has(q.id), splitOpen)
      );
    }

    if (splitOpen) {
      const splitWrap = el('div', { className: 'quiz-split-workbench is-split-visual' });
      splitWrap.appendChild(list);
      if (!this.splitPane) {
        this.splitPane = new SplitVisualPane(this.store, this.visualSession, () =>
          this.store.setQuizSplitOpen(false)
        );
      }
      splitWrap.appendChild(this.splitPane.root);
      container.appendChild(splitWrap);
      const focusedQ = filtered.find((q) => q.id === this.focusedQuizId) ?? filtered[0];
      this.syncSplitPaneForQuiz(focusedQ);
    } else {
      container.appendChild(list);
    }
  }

  private renderQuestionCard(
    q: QuizQuestion,
    lang: LangMode,
    savedAnswer: number | undefined,
    isInWrongBook: boolean,
    splitOpen: boolean
  ): HTMLElement {
    const isFocused = splitOpen && this.focusedQuizId === q.id;
    const card = el('article', {
      className: `card quiz-card${isFocused ? ' is-split-focused' : ''}`,
      attrs: { id: `quiz-${q.id}`, 'data-quiz-id': q.id },
    });

    const isUnlockedForRetry = this.unlockedQuestions.has(q.id);
    const hasAnswered = savedAnswer !== undefined && !isUnlockedForRetry;
    const linkedSb = getSandboxForKp(q.kpId);

    // Meta Header
    const head = el('div', { className: 'flashcard-meta' });
    head.appendChild(
      el('span', {
        className: 'mono',
        text: `${formatCourseItemCode(q.id).toUpperCase()} · ${q.mod.toUpperCase()} · ${pickLangText(lang, q.topicZh, q.topicEn)}`,
      })
    );

    const metaRight = el('div', { className: 'quiz-meta-right' });
    if (isInWrongBook) {
      metaRight.appendChild(
        el('span', {
          className: 'status-pill warn',
          text: pickLangText(lang, '错题本', 'Wrong Book'),
        })
      );
    } else if (savedAnswer === q.ans) {
      metaRight.appendChild(
        el('span', {
          className: 'status-pill ok',
          text: pickLangText(lang, '已答对', 'Correct'),
        })
      );
    }

    const visBtn = el('button', {
      className: `btn btn-sm${isFocused ? ' btn-quant' : ''}`,
      text: isFocused
        ? pickUiText(lang, '对照中', 'Active')
        : linkedSb
          ? pickUiText(lang, '对照图解/沙盒', 'Visual / Sandbox')
          : pickUiText(lang, '对照图解', 'Visual'),
      attrs: {
        type: 'button',
        'data-quiz-visual': q.id,
        'aria-pressed': String(isFocused),
      },
    });
    visBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.focusedQuizId = q.id;
      if (!this.store.getUi().quizSplitOpen) {
        this.store.setQuizSplitOpen(true);
      } else {
        this.syncSplitPaneForQuiz(q);
      }
    });
    metaRight.appendChild(visBtn);
    head.appendChild(metaRight);
    card.appendChild(head);

    // Clicking a question card while split mode is open syncs the right visual pane cleanly
    if (splitOpen) {
      card.addEventListener('click', (e) => {
        const target = e.target as HTMLElement | null;
        if (target?.closest('button')) return;
        if (this.focusedQuizId !== q.id) {
          this.syncSplitPaneForQuiz(q);
        }
      });
    }

    // Stem
    const stem = el('h3', { className: 'kp-title' });
    stem.style.marginTop = '8px';
    stem.appendChild(createBiSpan(lang, q.qZh, q.qEn));
    card.appendChild(stem);

    // Options
    const optsWrap = el('div', { className: 'quiz-options' });
    for (let idx = 0; idx < 4; idx += 1) {
      let cls = 'quiz-option';
      if (hasAnswered) {
        if (idx === q.ans) {
          cls += ' correct';
        } else if (idx === savedAnswer) {
          cls += ' wrong';
        }
      }

      const btn = el('button', {
        className: cls,
        attrs: {
          type: 'button',
          'data-quiz-option': String(idx),
        },
      });
      if (hasAnswered) {
        btn.disabled = true;
      }

      const prefix = `${OPTION_LETTERS[idx]}. `;
      const optZh = `${prefix}${q.optsZh[idx]}`;
      const optEn = q.optsEn[idx] ? `${prefix}${q.optsEn[idx]}` : '';
      btn.appendChild(createBiSpan(lang, optZh, optEn));

      btn.addEventListener('click', () => {
        this.focusedQuizId = q.id;
        this.unlockedQuestions.delete(q.id);
        this.store.answerQuiz(q, idx);
      });
      optsWrap.appendChild(btn);
    }
    card.appendChild(optsWrap);

    // Feedback & Distractor Traps
    if (hasAnswered) {
      const isRight = savedAnswer === q.ans;
      const fb = el('div', { className: 'quiz-feedback' });

      const statusLine = el('strong', {
        text: isRight
          ? pickLangText(
              lang,
              `✓ 回答正确 (${OPTION_LETTERS[q.ans]})`,
              `✓ Correct (${OPTION_LETTERS[q.ans]})`
            )
          : pickLangText(
              lang,
              `✕ 回答错误 · 你选了 ${OPTION_LETTERS[savedAnswer]}，正确答案为 ${OPTION_LETTERS[q.ans]}`,
              `✕ Incorrect · Selected ${OPTION_LETTERS[savedAnswer]}, Correct is ${OPTION_LETTERS[q.ans]}`
            ),
      });
      statusLine.style.color = isRight ? 'var(--ok)' : 'var(--danger)';
      fb.appendChild(statusLine);

      const expBox = el('div');
      expBox.appendChild(
        el('span', {
          className: 'callout-label',
          text: pickLangText(lang, '解析', 'Explanation'),
        })
      );
      expBox.appendChild(createBiSpan(lang, q.expZh, q.expEn));
      fb.appendChild(expBox);

      const trapBox = el('div', { className: 'callout-pitfall' });
      trapBox.appendChild(
        el('span', {
          className: 'callout-label',
          text: pickLangText(lang, '干扰项排雷', 'Distractor Trap Analysis'),
        })
      );
      trapBox.appendChild(createBiSpan(lang, q.trapNotesZh, q.trapNotesEn));
      fb.appendChild(trapBox);

      const actionRow = el('div', { className: 'kp-actions' });
      const shortKp = formatCourseItemCode(q.kpId);
      const jumpBtn = el('button', {
        className: 'btn btn-sm btn-quant',
        text: `→ ${pickLangText(lang, '回看原知识点', 'Source KP')} (${shortKp})`,
        attrs: { type: 'button', 'data-jump-kp': q.kpId },
      });
      jumpBtn.addEventListener('click', () => this.store.jumpToKp(q.kpId));
      actionRow.appendChild(jumpBtn);

      if (linkedSb) {
        const sbBtn = el('button', {
          className: 'btn btn-sm',
          text: `${pickUiText(lang, `用 ${linkedSb.code} 沙盒验算`, `Verify in ${linkedSb.code}`)}`,
          attrs: { type: 'button', 'data-quiz-sandbox': linkedSb.id },
        });
        sbBtn.addEventListener('click', () => {
          this.focusedQuizId = q.id;
          if (this.store.getUi().quizSplitOpen) {
            this.syncSplitPaneForQuiz(q, 'sandbox');
          } else {
            this.store.openSandbox(linkedSb.id);
          }
        });
        actionRow.appendChild(sbBtn);
      }

      const retryBtn = el('button', {
        className: 'btn btn-sm',
        text: pickLangText(lang, '重做此题', 'Retry Question'),
        attrs: { type: 'button' },
      });
      retryBtn.addEventListener('click', () => {
        this.focusedQuizId = q.id;
        this.unlockedQuestions.add(q.id);
        if (this.activeContainer) {
          this.render(this.activeContainer);
        }
      });
      actionRow.appendChild(retryBtn);

      fb.appendChild(actionRow);
      card.appendChild(fb);
    }

    return card;
  }
}
