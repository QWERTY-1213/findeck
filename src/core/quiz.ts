import type { ModuleId, QuizQuestion, UserProgressState } from '../data/types';

export interface QuizModuleStats {
  mod: ModuleId;
  total: number;
  answered: number;
  correct: number;
  wrong: number;
}

export interface QuizAnalytics {
  total: number;
  answered: number;
  correct: number;
  wrong: number;
  byModule: Record<ModuleId, QuizModuleStats>;
}

const ALL_MODULES: readonly ModuleId[] = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6'];

export function gradeQuizAnswer(
  question: QuizQuestion,
  selectedIdx: number,
  state: UserProgressState,
  now: number = Date.now()
): UserProgressState {
  if (!Number.isInteger(selectedIdx) || selectedIdx < 0 || selectedIdx > 3) {
    return state;
  }

  const nextQuizAnswers: Record<string, number> = {
    ...state.quizAnswers,
    [question.id]: selectedIdx,
  };

  const isCorrect = selectedIdx === question.ans;
  const wrongSet = new Set(state.wrongQuizIds);
  if (isCorrect) {
    wrongSet.delete(question.id);
  } else {
    wrongSet.add(question.id);
  }

  return {
    ...state,
    quizAnswers: nextQuizAnswers,
    wrongQuizIds: Array.from(wrongSet),
    updatedAt: now,
  };
}

export function computeQuizAnalytics(
  questions: readonly QuizQuestion[],
  answers: Record<string, number>
): QuizAnalytics {
  const byModule = {} as Record<ModuleId, QuizModuleStats>;
  for (const mod of ALL_MODULES) {
    byModule[mod] = {
      mod,
      total: 0,
      answered: 0,
      correct: 0,
      wrong: 0,
    };
  }

  let total = 0;
  let answered = 0;
  let correct = 0;
  let wrong = 0;

  for (const q of questions) {
    total += 1;
    const modStats = byModule[q.mod];
    modStats.total += 1;

    const picked = Object.prototype.hasOwnProperty.call(answers, q.id)
      ? answers[q.id]
      : undefined;

    if (picked !== undefined && Number.isInteger(picked) && picked >= 0 && picked <= 3) {
      answered += 1;
      modStats.answered += 1;
      if (picked === q.ans) {
        correct += 1;
        modStats.correct += 1;
      } else {
        wrong += 1;
        modStats.wrong += 1;
      }
    }
  }

  return {
    total,
    answered,
    correct,
    wrong,
    byModule,
  };
}
