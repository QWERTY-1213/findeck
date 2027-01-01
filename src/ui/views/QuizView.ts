import '../../styles/content-blocks.css';
import '../../styles/course.css';
import { formatCourseItemCode } from '../../core/dynamicCourse';
import { computeQuizAnalytics } from '../../core/quiz';
import type { LangMode, ModuleId, QuizQuestion } from '../../data/types';
import { clearEl, createBiSpan, el, pickLangText } from '../dom';
import type { AppStore } from '../store';
import { getActiveCourseContext } from './courseContext';

const OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const;

export class QuizView {
  private unlockedQuestions = new Set<string>();
  private lastCourseId: string | null = null;
  private activeContainer: HTMLElement | null = null;

  constructor(private readonly store: AppStore) {}

  render(container: HTMLElement): void {
    this.activeContainer = container;
    clearEl(container);
    const ui = this.store.getUi();
    if (this.lastCourseId !== null && this.lastCourseId !== ui.activeCourseId) {
      this.unlockedQuestions.clear();
    }
    this.lastCourseId = ui.activeCourseId;
    const progress = this.store.getProgress();
    const lang = progress.lang;
    const { meta: course, corpus } = getActiveCourseContext(this.store);
    const QUIZZES = corpus.quizzes;
    const MODULES = course.modules;
    const courseQuizIds = new Set(QUIZZES.map((q) => q.id));
    // Wrong-book is global in progress state; scope it to the active course's questions
    const wrongSet = new Set(progress.wrongQuizIds.filter((id) => courseQuizIds.has(id)));
    const analytics = computeQuizAnalytics(QUIZZES, progress.quizAnswers);

    // Header
    const header = el('div', { className: 'view-header' });
    const titleWrap = el('div');
    titleWrap.appendChild(
      el('h2', {
        className: 'view-title',
        text: pickLangText(lang, `${course.titleZh} · 实战选择题与错题诊断本`, `${course.titleEn} · Exam Quiz & Wrong-Answer Book`),
      })
    );
    titleWrap.appendChild(
      el('p', {
        className: 'view-subtitle',
        text: pickLangText(
          lang,
          `${QUIZZES.length} 道高频真题 · 逐项干扰项排雷 + 一键回跳原知识点`,
          `${QUIZZES.length} Exam Questions · Distractor Trap Analysis & One-Click Source KP Jump`
        ),
      })
    );
    header.appendChild(titleWrap);
    container.appendChild(header);

    // Module Accuracy Breakdown Bar
    const breakdownCard = el('div', { className: 'card accuracy-bar-card' });
    const accPct =
      analytics.answered > 0
        ? Math.round((analytics.correct / analytics.answered) * 100)
        : 0;
    const summaryLine = el('div', { className: 'control-row' });
    summaryLine.appendChild(
      el('strong', {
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
    const filterStrip = el('div', { className: 'filter-strip' });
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

    const list = el('div', { className: 'quiz-list' });
    for (const q of filtered) {
      list.appendChild(
        this.renderQuestionCard(q, lang, progress.quizAnswers[q.id], wrongSet.has(q.id))
      );
    }
    container.appendChild(list);
  }

  private renderQuestionCard(
    q: QuizQuestion,
    lang: LangMode,
    savedAnswer: number | undefined,
    isInWrongBook: boolean
  ): HTMLElement {
    const card = el('article', {
      className: 'card',
      attrs: { id: `quiz-${q.id}`, 'data-quiz-id': q.id },
    });

    const isUnlockedForRetry = this.unlockedQuestions.has(q.id);
    const hasAnswered = savedAnswer !== undefined && !isUnlockedForRetry;

    // Meta Header
    const head = el('div', { className: 'flashcard-meta' });
    head.appendChild(
      el('span', {
        className: 'mono',
        text: `${formatCourseItemCode(q.id).toUpperCase()} · ${q.mod.toUpperCase()} · ${pickLangText(lang, q.topicZh, q.topicEn)}`,
      })
    );
    if (isInWrongBook) {
      head.appendChild(
        el('span', {
          className: 'status-pill warn',
          text: pickLangText(lang, '错题本', 'Wrong Book'),
        })
      );
    } else if (savedAnswer === q.ans) {
      head.appendChild(
        el('span', {
          className: 'status-pill ok',
          text: pickLangText(lang, '已答对', 'Correct'),
        })
      );
    }
    card.appendChild(head);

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

      const retryBtn = el('button', {
        className: 'btn btn-sm',
        text: pickLangText(lang, '重做此题', 'Retry Question'),
        attrs: { type: 'button' },
      });
      retryBtn.addEventListener('click', () => {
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
