import type { Flashcard, ModuleId, SM2CardState, SM2Rating } from '../data/types';

export const DAY_MS = 86_400_000;
export type DeckQueueMode = 'due' | 'all' | 'unmastered';

const QUALITY_MAP: Record<SM2Rating, number> = {
  again: 1,
  hard: 3,
  good: 4,
  easy: 5,
};

export function createInitialCardState(now: number = Date.now()): SM2CardState {
  return {
    easiness: 2.5,
    intervalDays: 0,
    repetitions: 0,
    lapses: 0,
    dueAt: now,
    lastRatedAt: null,
    status: 'new',
  };
}

export function rateCard(
  state: SM2CardState,
  rating: SM2Rating,
  now: number = Date.now()
): SM2CardState {
  const q = QUALITY_MAP[rating];
  const baseEf = Number.isFinite(state.easiness) ? Math.max(1.3, state.easiness) : 2.5;
  const baseReps = Number.isFinite(state.repetitions) && state.repetitions >= 0 ? Math.floor(state.repetitions) : 0;
  const baseInterval = Number.isFinite(state.intervalDays) && state.intervalDays >= 0 ? state.intervalDays : 0;
  const baseLapses = Number.isFinite(state.lapses) && state.lapses >= 0 ? Math.floor(state.lapses) : 0;

  const efDelta = 0.1 - (5 - q) * (0.08 + (5 - q) * 0.02);
  const easiness = Math.max(1.3, Number((baseEf + efDelta).toFixed(4)));

  if (rating === 'again') {
    return {
      easiness,
      intervalDays: 0,
      repetitions: 0,
      lapses: baseLapses + 1,
      dueAt: now,
      lastRatedAt: now,
      status: 'learning',
    };
  }

  if (rating === 'hard') {
    const repetitions = baseReps === 0 ? 1 : baseReps + 1;
    let intervalDays: number;
    if (baseReps === 0) {
      intervalDays = 1;
    } else if (baseReps === 1) {
      intervalDays = 3;
    } else {
      intervalDays = Math.max(1, Math.round(baseInterval * 1.2));
    }
    return {
      easiness,
      intervalDays,
      repetitions,
      lapses: baseLapses,
      dueAt: now + intervalDays * DAY_MS,
      lastRatedAt: now,
      status: intervalDays >= 6 ? 'mastered' : 'learning',
    };
  }

  if (rating === 'good') {
    const repetitions = baseReps + 1;
    let intervalDays: number;
    if (repetitions === 1) {
      intervalDays = 1;
    } else if (repetitions === 2) {
      intervalDays = 6;
    } else {
      intervalDays = Math.max(1, Math.round(baseInterval * easiness));
    }
    return {
      easiness,
      intervalDays,
      repetitions,
      lapses: baseLapses,
      dueAt: now + intervalDays * DAY_MS,
      lastRatedAt: now,
      status: 'mastered',
    };
  }

  // rating === 'easy'
  const repetitions = baseReps + 1;
  let intervalDays: number;
  if (repetitions === 1) {
    intervalDays = 4;
  } else if (repetitions === 2) {
    intervalDays = 10;
  } else {
    intervalDays = Math.max(1, Math.round(baseInterval * easiness * 1.3));
  }
  return {
    easiness,
    intervalDays,
    repetitions,
    lapses: baseLapses,
    dueAt: now + intervalDays * DAY_MS,
    lastRatedAt: now,
    status: 'mastered',
  };
}

export function previewIntervals(
  state: SM2CardState,
  now: number = Date.now()
): Record<SM2Rating, number> {
  return {
    again: rateCard(state, 'again', now).intervalDays,
    hard: rateCard(state, 'hard', now).intervalDays,
    good: rateCard(state, 'good', now).intervalDays,
    easy: rateCard(state, 'easy', now).intervalDays,
  };
}

export function buildSessionQueue(
  cards: readonly Pick<Flashcard, 'id' | 'mod'>[],
  cardStates: Record<string, SM2CardState>,
  modFilter: ModuleId | 'all',
  mode: DeckQueueMode,
  now: number = Date.now()
): string[] {
  const filteredByMod = modFilter === 'all' ? cards : cards.filter((c) => c.mod === modFilter);

  const selected = filteredByMod.filter((card) => {
    const st = Object.prototype.hasOwnProperty.call(cardStates, card.id)
      ? cardStates[card.id]
      : undefined;

    if (mode === 'all') {
      return true;
    }
    if (mode === 'unmastered') {
      return !st || st.status !== 'mastered';
    }
    // mode === 'due'
    return !st || st.dueAt <= now;
  });

  return selected.map((c) => c.id);
}
