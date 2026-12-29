import { describe, expect, it } from 'vitest';
import {
  buildSessionQueue,
  createInitialCardState,
  DAY_MS,
  previewIntervals,
  rateCard,
} from '../../src/core/sm2';
import type { Flashcard, SM2CardState } from '../../src/data/types';

const NOW = 1_700_000_000_000;

const SAMPLE_CARDS: Flashcard[] = [
  { id: 'c01', kpId: 'kp-m1-1', mod: 'm1', qZh: 'Q1', qEn: 'Q1', aZh: 'A1', aEn: 'A1' },
  { id: 'c02', kpId: 'kp-m1-2', mod: 'm1', qZh: 'Q2', qEn: 'Q2', aZh: 'A2', aEn: 'A2' },
  { id: 'c03', kpId: 'kp-m2-1', mod: 'm2', qZh: 'Q3', qEn: 'Q3', aZh: 'A3', aEn: 'A3' },
  { id: 'c04', kpId: 'kp-m3-1', mod: 'm3', qZh: 'Q4', qEn: 'Q4', aZh: 'A4', aEn: 'A4' },
];

describe('SM-2 Spaced Repetition Engine', () => {
  it('initializes new card state with standard SM-2 defaults', () => {
    const init = createInitialCardState(NOW);
    expect(init).toEqual({
      easiness: 2.5,
      intervalDays: 0,
      repetitions: 0,
      lapses: 0,
      dueAt: NOW,
      lastRatedAt: null,
      status: 'new',
    });
  });

  it('handles "again" lapse: resets repetitions/interval, increments lapses, clamps easiness >= 1.3', () => {
    let state = createInitialCardState(NOW);
    state = rateCard(state, 'good', NOW);
    state = rateCard(state, 'good', NOW + DAY_MS);
    expect(state.repetitions).toBe(2);
    expect(state.intervalDays).toBe(6);

    const lapsed = rateCard(state, 'again', NOW + 7 * DAY_MS);
    expect(lapsed.repetitions).toBe(0);
    expect(lapsed.intervalDays).toBe(0);
    expect(lapsed.lapses).toBe(1);
    expect(lapsed.dueAt).toBe(NOW + 7 * DAY_MS);
    expect(lapsed.status).toBe('learning');
    expect(lapsed.easiness).toBeCloseTo(1.96, 4);

    // Repeated lapses never drop easiness below 1.3
    let floorState = lapsed;
    for (let i = 0; i < 10; i += 1) {
      floorState = rateCard(floorState, 'again', NOW + (8 + i) * DAY_MS);
    }
    expect(floorState.easiness).toBe(1.3);
    expect(floorState.lapses).toBe(11);
  });

  it('follows deterministic "good" progression: 1d -> 6d -> round(6 * 2.5) = 15d', () => {
    const s0 = createInitialCardState(NOW);
    const s1 = rateCard(s0, 'good', NOW);
    expect(s1.repetitions).toBe(1);
    expect(s1.intervalDays).toBe(1);
    expect(s1.easiness).toBe(2.5);
    expect(s1.status).toBe('mastered');
    expect(s1.dueAt).toBe(NOW + 1 * DAY_MS);

    const s2 = rateCard(s1, 'good', NOW + DAY_MS);
    expect(s2.repetitions).toBe(2);
    expect(s2.intervalDays).toBe(6);
    expect(s2.dueAt).toBe(NOW + 7 * DAY_MS);

    const s3 = rateCard(s2, 'good', NOW + 7 * DAY_MS);
    expect(s3.repetitions).toBe(3);
    expect(s3.intervalDays).toBe(15);
    expect(s3.dueAt).toBe(NOW + 22 * DAY_MS);
  });

  it('follows "hard" progression (1d -> 3d -> round(interval*1.2)) and promotes to mastered at >= 6d', () => {
    const s0 = createInitialCardState(NOW);
    const s1 = rateCard(s0, 'hard', NOW);
    expect(s1.intervalDays).toBe(1);
    expect(s1.easiness).toBeCloseTo(2.36, 4);
    expect(s1.status).toBe('learning');

    const s2 = rateCard(s1, 'hard', NOW);
    expect(s2.intervalDays).toBe(3);
    expect(s2.status).toBe('learning');

    const s3 = rateCard(s2, 'hard', NOW);
    expect(s3.intervalDays).toBe(4);
    expect(s3.status).toBe('learning');

    const s4 = rateCard(s3, 'hard', NOW);
    expect(s4.intervalDays).toBe(5);
    expect(s4.status).toBe('learning');

    const s5 = rateCard(s4, 'hard', NOW);
    expect(s5.intervalDays).toBe(6);
    expect(s5.status).toBe('mastered');
  });

  it('follows "easy" progression: 4d -> 10d -> round(10 * ef * 1.3)', () => {
    const s0 = createInitialCardState(NOW);
    const s1 = rateCard(s0, 'easy', NOW);
    expect(s1.intervalDays).toBe(4);
    expect(s1.easiness).toBeCloseTo(2.6, 4);
    expect(s1.status).toBe('mastered');

    const s2 = rateCard(s1, 'easy', NOW);
    expect(s2.intervalDays).toBe(10);
    expect(s2.easiness).toBeCloseTo(2.7, 4);

    const s3 = rateCard(s2, 'easy', NOW);
    expect(s3.easiness).toBeCloseTo(2.8, 4);
    expect(s3.intervalDays).toBe(Math.round(10 * 2.8 * 1.3));
  });

  it('previews all 4 interval outcomes without mutating state', () => {
    const s1 = rateCard(createInitialCardState(NOW), 'good', NOW);
    const snapshot = { ...s1 };
    const previews = previewIntervals(s1, NOW);
    expect(previews).toEqual({
      again: 0,
      hard: 3,
      good: 6,
      easy: 10,
    });
    expect(s1).toEqual(snapshot);
  });

  it('builds session queues accurately across module filters and due/all/unmastered modes', () => {
    const cardStates: Record<string, SM2CardState> = {
      c01: rateCard(createInitialCardState(NOW), 'good', NOW), // mastered, due at NOW + 1d
      c02: rateCard(createInitialCardState(NOW), 'again', NOW), // learning, due at NOW
      // c03 unrated (new, due)
      c04: {
        easiness: 2.5,
        intervalDays: 6,
        repetitions: 2,
        lapses: 0,
        dueAt: NOW - 1000, // mastered but overdue!
        lastRatedAt: NOW - 7 * DAY_MS,
        status: 'mastered',
      },
    };

    expect(buildSessionQueue(SAMPLE_CARDS, cardStates, 'all', 'all', NOW)).toEqual([
      'c01',
      'c02',
      'c03',
      'c04',
    ]);
    expect(buildSessionQueue(SAMPLE_CARDS, cardStates, 'm1', 'all', NOW)).toEqual(['c01', 'c02']);
    expect(buildSessionQueue(SAMPLE_CARDS, cardStates, 'all', 'due', NOW)).toEqual([
      'c02',
      'c03',
      'c04',
    ]);
    expect(buildSessionQueue(SAMPLE_CARDS, cardStates, 'all', 'unmastered', NOW)).toEqual([
      'c02',
      'c03',
    ]);
    expect(buildSessionQueue(SAMPLE_CARDS, cardStates, 'm3', 'unmastered', NOW)).toEqual([]);
  });
});
