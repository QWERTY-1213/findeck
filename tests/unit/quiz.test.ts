import { describe, expect, it } from 'vitest';
import { createDefaultProgress } from '../../src/core/progress';
import { computeQuizAnalytics, gradeQuizAnswer } from '../../src/core/quiz';
import { searchCurriculum } from '../../src/core/search';
import type { Flashcard, KnowledgePoint, QuizQuestion } from '../../src/data/types';

const QUESTIONS: QuizQuestion[] = [
  {
    id: 'q01',
    kpId: 'kp-m1-1',
    mod: 'm1',
    topicZh: '市场结构',
    topicEn: 'Market Structure',
    qZh: '场外期权名义规模与风险？',
    qEn: 'OTC notional size & risk?',
    optsZh: ['A', 'B', 'C', 'D'],
    optsEn: ['A', 'B', 'C', 'D'],
    ans: 1,
    expZh: '选B',
    expEn: 'B is right',
    trapNotesZh: '排雷A',
    trapNotesEn: 'Trap A',
  },
  {
    id: 'q02',
    kpId: 'kp-m4-1',
    mod: 'm4',
    topicZh: '看跌看涨平价',
    topicEn: 'Put-Call Parity',
    qZh: 'Put-Call Parity 套利方向？',
    qEn: 'Put-Call Parity arbitrage direction?',
    optsZh: ['A', 'B', 'C', 'D'],
    optsEn: ['A', 'B', 'C', 'D'],
    ans: 2,
    expZh: '选C',
    expEn: 'C is right',
    trapNotesZh: '排雷B',
    trapNotesEn: 'Trap B',
  },
];

describe('Quiz Grading, Analytics & Curriculum Search', () => {
  it('grades answers immutably, updates wrongQuizIds, and clears on correction', () => {
    const base = createDefaultProgress(1000);
    const s1 = gradeQuizAnswer(QUESTIONS[0], 0, base, 2000);
    expect(base.quizAnswers).toEqual({});
    expect(s1.quizAnswers['q01']).toBe(0);
    expect(s1.wrongQuizIds).toEqual(['q01']);
    expect(s1.updatedAt).toBe(2000);

    // Re-answering wrong again should not duplicate q01
    const s2 = gradeQuizAnswer(QUESTIONS[0], 3, s1, 3000);
    expect(s2.wrongQuizIds).toEqual(['q01']);

    // Correcting removes q01 from wrongQuizIds
    const s3 = gradeQuizAnswer(QUESTIONS[0], 1, s2, 4000);
    expect(s3.quizAnswers['q01']).toBe(1);
    expect(s3.wrongQuizIds).toEqual([]);

    // Invalid option index is ignored
    const s4 = gradeQuizAnswer(QUESTIONS[1], 4, s3, 5000);
    expect(s4).toBe(s3);
  });

  it('computes per-module and total quiz analytics accurately', () => {
    const stats = computeQuizAnalytics(QUESTIONS, { q01: 1, q02: 0 });
    expect(stats.total).toBe(2);
    expect(stats.answered).toBe(2);
    expect(stats.correct).toBe(1);
    expect(stats.wrong).toBe(1);
    expect(stats.byModule.m1).toEqual({
      mod: 'm1',
      total: 1,
      answered: 1,
      correct: 1,
      wrong: 0,
    });
    expect(stats.byModule.m4).toEqual({
      mod: 'm4',
      total: 1,
      answered: 1,
      correct: 0,
      wrong: 1,
    });
    expect(stats.byModule.m6.total).toBe(0);
  });

  it('searches bilingual curriculum across KPs, flashcards, and quizzes with ranked relevance', () => {
    const kps: KnowledgePoint[] = [
      {
        id: 'kp-m4-1',
        mod: 'm4',
        modLabelZh: '模块四',
        modLabelEn: 'M4',
        anchor: 'M4 · Parity',
        titleZh: '看跌看涨平价与边界',
        titleEn: 'Put-Call Parity & Option Bounds',
        essenceZh: '无套利锁死欧式期权平价',
        essenceEn: 'No-arbitrage locks European option parity',
        headersZh: ['项目'],
        headersEn: ['Item'],
        rows: [{ zh: ['公式'], en: ['Formula'] }],
        formula: 'c + K e^(-rT) = p + S e^(-qT)',
        pitfallZh: '注意股息调整',
        pitfallEn: 'Watch dividend adjustment',
      },
      {
        id: 'kp-m1-1',
        mod: 'm1',
        modLabelZh: '模块一',
        modLabelEn: 'M1',
        anchor: 'M1 · OTC',
        titleZh: '场外市场与集中清算',
        titleEn: 'OTC vs Exchange',
        essenceZh: '对手方信用风险',
        essenceEn: 'Counterparty credit risk',
        headersZh: ['项目'],
        headersEn: ['Item'],
        rows: [{ zh: ['清算'], en: ['Clearing'] }],
        formula: 'Net = Gross - 2%',
        pitfallZh: '勿混',
        pitfallEn: 'Do not mix',
      },
    ];
    const cards: Flashcard[] = [
      {
        id: 'c12',
        kpId: 'kp-m4-1',
        mod: 'm4',
        qZh: '写出 Put-Call Parity 公式',
        qEn: 'State Put-Call Parity',
        aZh: 'c + Ke^(-rT) = p + Se^(-qT)',
        aEn: 'c + Ke^(-rT) = p + Se^(-qT)',
      },
    ];

    expect(searchCurriculum('   ', { knowledgePoints: kps, flashcards: cards, quizzes: QUESTIONS })).toEqual({
      knowledgePoints: [],
      flashcards: [],
      quizzes: [],
    });

    const hits = searchCurriculum('put-call parity', {
      knowledgePoints: kps,
      flashcards: cards,
      quizzes: QUESTIONS,
    });
    expect(hits.knowledgePoints).toHaveLength(1);
    expect(hits.knowledgePoints[0].item.id).toBe('kp-m4-1');
    expect(hits.flashcards).toHaveLength(1);
    expect(hits.quizzes).toHaveLength(1);
    expect(hits.quizzes[0].item.id).toBe('q02');
  });
});
