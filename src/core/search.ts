import type { MaterialRecord } from '../data/materialsTypes';
import type { Flashcard, KnowledgePoint, QuizQuestion } from '../data/types';

export interface SearchHit<T> {
  item: T;
  score: number;
}

export interface SearchResults {
  knowledgePoints: Array<SearchHit<KnowledgePoint>>;
  flashcards: Array<SearchHit<Flashcard>>;
  quizzes: Array<SearchHit<QuizQuestion>>;
}

interface WeightedField {
  text: string;
  weight: number;
}

function scoreFields(
  phrase: string,
  tokens: readonly string[],
  fields: readonly WeightedField[]
): number {
  const normalizedFields = fields.map((f) => ({
    text: f.text.toLowerCase(),
    weight: f.weight,
  }));

  const combined = normalizedFields.map((f) => f.text).join('\n');
  for (const token of tokens) {
    if (!combined.includes(token)) {
      return 0;
    }
  }

  let score = 0;
  for (const field of normalizedFields) {
    if (!field.text) continue;
    if (field.text.includes(phrase)) {
      score += field.weight * 2;
    }
    for (const token of tokens) {
      if (field.text.includes(token)) {
        score += field.weight;
      }
    }
  }

  return score;
}

export function searchCurriculum(
  query: string,
  corpus: {
    knowledgePoints: readonly KnowledgePoint[];
    flashcards: readonly Flashcard[];
    quizzes: readonly QuizQuestion[];
  }
): SearchResults {
  const phrase = query.trim().toLowerCase();
  if (!phrase) {
    return {
      knowledgePoints: [],
      flashcards: [],
      quizzes: [],
    };
  }

  const tokens = phrase.split(/\s+/).filter(Boolean);

  const knowledgePoints: Array<SearchHit<KnowledgePoint>> = [];
  for (const kp of corpus.knowledgePoints) {
    const rowsText = kp.rows.map((r) => `${r.zh.join(' ')} ${r.en.join(' ')}`).join(' ');
    const score = scoreFields(phrase, tokens, [
      { text: `${kp.id} ${kp.anchor} ${kp.modLabelZh} ${kp.modLabelEn}`, weight: 6 },
      { text: `${kp.titleZh} ${kp.titleEn}`, weight: 10 },
      { text: `${kp.essenceZh} ${kp.essenceEn}`, weight: 5 },
      { text: kp.formula, weight: 6 },
      { text: `${kp.pitfallZh} ${kp.pitfallEn} ${rowsText}`, weight: 3 },
    ]);
    if (score > 0) {
      knowledgePoints.push({ item: kp, score });
    }
  }

  const flashcards: Array<SearchHit<Flashcard>> = [];
  for (const card of corpus.flashcards) {
    const takeaways = `${(card.takeawaysZh ?? []).join(' ')} ${(card.takeawaysEn ?? []).join(' ')}`;
    const score = scoreFields(phrase, tokens, [
      { text: `${card.id} ${card.kpId}`, weight: 5 },
      { text: `${card.qZh} ${card.qEn}`, weight: 10 },
      { text: card.formula ?? '', weight: 6 },
      { text: `${card.aZh} ${card.aEn} ${takeaways}`, weight: 4 },
    ]);
    if (score > 0) {
      flashcards.push({ item: card, score });
    }
  }

  const quizzes: Array<SearchHit<QuizQuestion>> = [];
  for (const q of corpus.quizzes) {
    const score = scoreFields(phrase, tokens, [
      { text: `${q.id} ${q.kpId} ${q.topicZh} ${q.topicEn}`, weight: 6 },
      { text: `${q.qZh} ${q.qEn}`, weight: 10 },
      { text: `${q.optsZh.join(' ')} ${q.optsEn.join(' ')}`, weight: 4 },
      { text: `${q.expZh} ${q.expEn} ${q.trapNotesZh} ${q.trapNotesEn}`, weight: 3 },
    ]);
    if (score > 0) {
      quizzes.push({ item: q, score });
    }
  }

  knowledgePoints.sort((a, b) => b.score - a.score);
  flashcards.sort((a, b) => b.score - a.score);
  quizzes.sort((a, b) => b.score - a.score);

  return {
    knowledgePoints,
    flashcards,
    quizzes,
  };
}

export function searchMaterials(
  query: string,
  materials: readonly MaterialRecord[]
): Array<SearchHit<MaterialRecord>> {
  const phrase = query.trim().toLowerCase();
  if (!phrase || materials.length === 0) {
    return [];
  }
  const tokens = phrase.split(/\s+/).filter(Boolean);
  const hits: Array<SearchHit<MaterialRecord>> = [];
  for (const mat of materials) {
    const glossaryText = mat.analysis.glossary
      .map((g) => `${g.termZh} ${g.termEn} ${g.definition}`)
      .join(' ');
    const score = scoreFields(phrase, tokens, [
      { text: `${mat.title} ${mat.fileName}`, weight: 10 },
      { text: mat.analysis.summary, weight: 6 },
      {
        text: `${mat.analysis.keyPoints.join(' ')} ${mat.analysis.formulas.join(' ')} ${mat.analysis.pitfalls.join(' ')} ${glossaryText}`,
        weight: 4,
      },
      { text: mat.rawText.slice(0, 8000), weight: 2 },
    ]);
    if (score > 0) {
      hits.push({ item: mat, score });
    }
  }
  hits.sort((a, b) => b.score - a.score);
  return hits;
}
