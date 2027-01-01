import type { MaterialRecord } from '../data/materialsTypes';
import type { Flashcard, KnowledgePoint, LangMode, ModuleId, ModuleMeta, QuizQuestion } from '../data/types';
import { getCatalogSectionLabel, resolveMaterialCatalog } from './catalog';

export interface SearchHit<T> {
  item: T;
  score: number;
  matchAnchor?: string;
  matchLabel?: string;
}

export interface SearchResults {
  knowledgePoints: Array<SearchHit<KnowledgePoint>>;
  flashcards: Array<SearchHit<Flashcard>>;
  quizzes: Array<SearchHit<QuizQuestion>>;
}

export interface HubCourseSearchMatch {
  matched: boolean;
  kpIds: string[];
  moduleIds: ModuleId[];
  flashcardCount: number;
  quizCount: number;
  snippets: Array<{
    label: string;
    targetTab: 'notes' | 'cards' | 'quiz';
    kpId?: string;
    mod?: ModuleId;
  }>;
}

export interface HubMaterialSearchMatch {
  matched: boolean;
  score: number;
  matchedClauseIds: string[];
  matchedOutlineAnchors: string[];
  matchLabels: Array<{
    text: string;
    anchor?: string;
    readerMode: 'split' | 'original';
  }>;
  hitNodeCount: number;
}

export interface HubDirectorySearchResult {
  active: boolean;
  normalizedQuery: string;
  /** Per built-in course match, keyed by course id ('frm' | 'acct' | 'marx'). */
  courses: Record<string, HubCourseSearchMatch>;
  materials: Record<string, HubMaterialSearchMatch>;
  totalMatchedDocs: number;
  totalMatchedNodes: number;
}

/** One built-in course fed into the Hub directory search. */
export interface HubCourseSearchInput {
  id: string;
  /** Course title / group / keyword header text. */
  metaText: string;
  modules: readonly ModuleMeta[];
  knowledgePoints: readonly KnowledgePoint[];
  flashcards: readonly Flashcard[];
  quizzes: readonly QuizQuestion[];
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
      { text: `${kp.id} ${kp.anchor} ${kp.anchorEn ?? ''} ${kp.modLabelZh} ${kp.modLabelEn}`, weight: 6 },
      { text: `${kp.titleZh} ${kp.titleEn}`, weight: 10 },
      { text: `${kp.essenceZh} ${kp.essenceEn}`, weight: 5 },
      { text: `${kp.formula} ${kp.formulaEn ?? ''}`, weight: 6 },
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
      { text: `${card.formula ?? ''} ${card.formulaEn ?? ''}`, weight: 6 },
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

function findDeepPolicyAnchor(
  tokens: readonly string[],
  mat: MaterialRecord,
  lang: LangMode = 'zh'
): { anchor?: string; label?: string } {
  const p = mat.analysis.policy;
  if (!p) return {};
  const isEn = lang === 'en';

  const matchesAll = (txt: string): boolean => {
    const lower = txt.toLowerCase();
    return tokens.every((t) => lower.includes(t));
  };

  for (const rl of p.redLines) {
    if (matchesAll(`${rl.title} ${rl.detail} ${rl.consequence} ${rl.clauseRef}`)) {
      return {
        anchor: 'policy-redlines',
        label: `${isEn ? 'Red Line' : '红线'} · ${rl.title.slice(0, 28)} (${rl.clauseRef})`,
      };
    }
  }
  for (const dr of p.decisionRules) {
    if (matchesAll(`${dr.scenario} ${dr.condition} ${dr.outcome} ${dr.exceptions ?? ''} ${dr.clauseRef}`)) {
      return {
        anchor: 'policy-decisions',
        label: `${isEn ? 'Rule' : '判定'} · ${dr.scenario} (${dr.clauseRef})`,
      };
    }
  }
  for (const fq of p.faqs) {
    if (matchesAll(`${fq.question} ${fq.answer} ${fq.trapWarning ?? ''}`)) {
      return {
        anchor: 'policy-faq',
        label: `FAQ · ${fq.question.slice(0, 28)}`,
      };
    }
  }
  for (const st of p.procedures) {
    if (matchesAll(`${st.title} ${st.action} ${st.deadline} ${st.actor}`)) {
      return {
        anchor: 'policy-procedures',
        label: isEn ? `Step ${st.step} · ${st.title}` : `流程第${st.step}步 · ${st.title}`,
      };
    }
  }
  for (const cl of p.clauses ?? []) {
    if (matchesAll(`${cl.clauseNo} ${cl.chapter} ${cl.title} ${cl.body}`)) {
      return {
        anchor: cl.id,
        label: `${cl.clauseNo} · ${cl.title}`,
      };
    }
  }
  return {};
}

export function searchMaterials(
  query: string,
  materials: readonly MaterialRecord[],
  lang: LangMode = 'zh'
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
    const p = mat.analysis.policy;
    const policyText = p
      ? [
          p.scope.audience,
          p.scope.summary,
          ...p.redLines.map((r) => `${r.title} ${r.detail} ${r.consequence} ${r.clauseRef}`),
          ...p.decisionRules.map((d) => `${d.scenario} ${d.condition} ${d.outcome} ${d.exceptions ?? ''}`),
          ...p.procedures.map((s) => `${s.title} ${s.actor} ${s.deadline} ${s.action}`),
          ...p.checklist.map((c) => `${c.label} ${c.note ?? ''}`),
          ...p.faqs.map((f) => `${f.question} ${f.answer} ${f.trapWarning ?? ''}`),
          ...(p.clauses ?? []).map((cl) => `${cl.clauseNo} ${cl.chapter} ${cl.title} ${cl.body}`),
        ].join(' ')
      : '';
    const quizText = (mat.analysis.courseQuizzes ?? [])
      .map((q) => `${q.question} ${q.options.join(' ')} ${q.explanation}`)
      .join(' ');

    const placement = resolveMaterialCatalog(mat);
    const secLabelZh = getCatalogSectionLabel(placement.section, 'zh');
    const secLabelEn = getCatalogSectionLabel(placement.section, 'en');
    const score = scoreFields(phrase, tokens, [
      {
        text: `${mat.title} ${mat.fileName} ${mat.docType} ${secLabelZh} ${secLabelEn} ${placement.group ?? ''} ${mat.analysis.domainLabel ?? ''} ${(mat.analysis.tags ?? []).join(' ')}`,
        weight: 10,
      },
      { text: mat.analysis.summary, weight: 6 },
      { text: policyText, weight: 6 },
      {
        text: `${mat.analysis.keyPoints.join(' ')} ${mat.analysis.formulas.join(' ')} ${mat.analysis.pitfalls.join(' ')} ${glossaryText} ${quizText}`,
        weight: 4,
      },
      { text: mat.rawText.slice(0, 48_000), weight: 2 },
    ]);
    if (score > 0) {
      const deep = findDeepPolicyAnchor(tokens, mat, lang);
      hits.push({
        item: mat,
        score,
        matchAnchor: deep.anchor,
        matchLabel: deep.label,
      });
    }
  }
  hits.sort((a, b) => b.score - a.score);
  return hits;
}

function tokensMatchText(tokens: readonly string[], text: string): boolean {
  const lower = text.toLowerCase();
  for (let i = 0; i < tokens.length; i += 1) {
    if (!lower.includes(tokens[i])) return false;
  }
  return true;
}

/**
 * Pure-TS Homepage Directory search & node filter (0 DOM, ES2015-safe).
 * Synchronously evaluates every built-in Course (modules/KPs/cards/quizzes)
 * and all polymorphic MaterialRecords (titles, summaries, policy panels, clauses, outlines, rawText).
 */
function matchHubCourse(
  phrase: string,
  tokens: readonly string[],
  course: HubCourseSearchInput,
  isEn: boolean
): HubCourseSearchMatch {
  const currHits = searchCurriculum(phrase, course);
  const matchedKpIdSet = new Set<string>(currHits.knowledgePoints.map((h) => h.item.id));
  const matchedModIdSet = new Set<ModuleId>(currHits.knowledgePoints.map((h) => h.item.mod));

  for (const mod of course.modules) {
    if (tokensMatchText(tokens, `${mod.code} ${mod.titleZh} ${mod.titleEn} ${mod.summaryZh} ${mod.summaryEn}`)) {
      matchedModIdSet.add(mod.id);
      for (const kp of course.knowledgePoints) {
        if (kp.mod === mod.id) matchedKpIdSet.add(kp.id);
      }
    }
  }

  const courseHeaderMatched = tokensMatchText(tokens, course.metaText);
  const matched =
    courseHeaderMatched ||
    matchedKpIdSet.size > 0 ||
    currHits.flashcards.length > 0 ||
    currHits.quizzes.length > 0;

  const snippets: HubCourseSearchMatch['snippets'] = [];
  for (const h of currHits.knowledgePoints.slice(0, 3)) {
    snippets.push({
      label: `${h.item.id} · ${isEn && h.item.titleEn ? h.item.titleEn : h.item.titleZh}`,
      targetTab: 'notes',
      kpId: h.item.id,
    });
  }
  if (snippets.length < 3 && currHits.flashcards.length > 0) {
    const fc = currHits.flashcards[0].item;
    snippets.push({
      label: isEn ? `Card · ${(fc.qEn || fc.qZh).slice(0, 28)}` : `闪卡 · ${fc.qZh.slice(0, 28)}`,
      targetTab: 'cards',
      mod: fc.mod,
    });
  }
  if (snippets.length < 3 && currHits.quizzes.length > 0) {
    const q = currHits.quizzes[0].item;
    snippets.push({
      label: isEn ? `Quiz · ${q.topicEn || q.topicZh}` : `测验 · ${q.topicZh}`,
      targetTab: 'quiz',
      mod: q.mod,
    });
  }

  return {
    matched,
    kpIds: Array.from(matchedKpIdSet),
    moduleIds: Array.from(matchedModIdSet),
    flashcardCount: currHits.flashcards.length,
    quizCount: currHits.quizzes.length,
    snippets,
  };
}

export function filterHubDirectory(
  query: string,
  corpus: {
    courses: readonly HubCourseSearchInput[];
    materials: readonly MaterialRecord[];
  },
  lang: LangMode = 'zh'
): HubDirectorySearchResult {
  const isEn = lang === 'en';
  const phrase = query.trim().toLowerCase();
  const materialMap = Object.create(null) as Record<string, HubMaterialSearchMatch>;
  const courseMap = Object.create(null) as Record<string, HubCourseSearchMatch>;

  if (!phrase) {
    for (const mat of corpus.materials) {
      materialMap[mat.id] = {
        matched: true,
        score: 0,
        matchedClauseIds: (mat.analysis.policy?.clauses ?? []).map((c) => c.id),
        matchedOutlineAnchors: mat.analysis.outline.map((h) => h.anchor),
        matchLabels: [],
        hitNodeCount: 0,
      };
    }
    for (const course of corpus.courses) {
      courseMap[course.id] = {
        matched: true,
        kpIds: course.knowledgePoints.map((k) => k.id),
        moduleIds: course.modules.map((m) => m.id),
        flashcardCount: course.flashcards.length,
        quizCount: course.quizzes.length,
        snippets: [],
      };
    }
    return {
      active: false,
      normalizedQuery: '',
      courses: courseMap,
      materials: materialMap,
      totalMatchedDocs: corpus.courses.length + corpus.materials.length,
      totalMatchedNodes: 0,
    };
  }

  const tokens = phrase.split(/\s+/).filter(Boolean);

  // 1. Built-in course matching
  let totalMatchedDocs = 0;
  let totalMatchedNodes = 0;
  for (const course of corpus.courses) {
    const res = matchHubCourse(phrase, tokens, course, isEn);
    courseMap[course.id] = res;
    if (res.matched) {
      totalMatchedDocs += 1;
      totalMatchedNodes +=
        res.kpIds.length + (res.flashcardCount > 0 ? 1 : 0) + (res.quizCount > 0 ? 1 : 0);
    }
  }

  // 2. Materials matching (with deep node-level match extraction)
  const matHits = searchMaterials(phrase, corpus.materials, lang);
  const scoreById = new Map<string, number>();
  for (const h of matHits) {
    scoreById.set(h.item.id, h.score);
  }

  for (const mat of corpus.materials) {
    const baseScore = scoreById.get(mat.id) ?? 0;
    const matchedClauseIds: string[] = [];
    const matchedOutlineAnchors: string[] = [];
    const matchLabels: HubMaterialSearchMatch['matchLabels'] = [];
    const p = mat.analysis.policy;

    if (p) {
      for (const rl of p.redLines) {
        if (tokensMatchText(tokens, `${rl.title} ${rl.detail} ${rl.consequence} ${rl.clauseRef}`)) {
          if (matchLabels.length < 3) {
            matchLabels.push({
              text: `${isEn ? 'Red Line' : '红线'} · ${rl.title.slice(0, 24)} (${rl.clauseRef})`,
              anchor: 'policy-redlines',
              readerMode: 'split',
            });
          }
        }
      }
      for (const dr of p.decisionRules) {
        if (tokensMatchText(tokens, `${dr.scenario} ${dr.condition} ${dr.outcome} ${dr.exceptions ?? ''} ${dr.clauseRef}`)) {
          if (matchLabels.length < 3) {
            matchLabels.push({
              text: `${isEn ? 'Rule' : '判定'} · ${dr.scenario} (${dr.clauseRef})`,
              anchor: 'policy-decisions',
              readerMode: 'split',
            });
          }
        }
      }
      for (const fq of p.faqs) {
        if (tokensMatchText(tokens, `${fq.question} ${fq.answer} ${fq.trapWarning ?? ''}`)) {
          if (matchLabels.length < 3) {
            matchLabels.push({
              text: `FAQ · ${fq.question.slice(0, 24)}`,
              anchor: 'policy-faq',
              readerMode: 'split',
            });
          }
        }
      }
      for (const cl of p.clauses ?? []) {
        if (tokensMatchText(tokens, `${cl.clauseNo} ${cl.chapter} ${cl.title} ${cl.body}`)) {
          matchedClauseIds.push(cl.id);
          if (matchLabels.length < 3) {
            matchLabels.push({
              text: `${cl.clauseNo} · ${cl.title || cl.body.slice(0, 20)}`,
              anchor: cl.id,
              readerMode: 'split',
            });
          }
        }
      }
    }

    for (const h of mat.analysis.outline) {
      if (tokensMatchText(tokens, h.text)) {
        matchedOutlineAnchors.push(h.anchor);
        if (matchLabels.length < 3) {
          matchLabels.push({
            text: `${isEn ? 'Section' : '目录'} · ${h.text.slice(0, 24)}`,
            anchor: h.anchor,
            readerMode: 'split',
          });
        }
      }
    }

    const matched = baseScore > 0 || matchedClauseIds.length > 0 || matchedOutlineAnchors.length > 0;
    const hitNodeCount =
      matchedClauseIds.length +
      matchedOutlineAnchors.length +
      (matched && matchedClauseIds.length === 0 && matchedOutlineAnchors.length === 0 ? 1 : 0);

    if (matched) {
      totalMatchedDocs += 1;
      totalMatchedNodes += hitNodeCount;
    }

    materialMap[mat.id] = {
      matched,
      score: baseScore,
      matchedClauseIds,
      matchedOutlineAnchors,
      matchLabels,
      hitNodeCount,
    };
  }

  return {
    active: true,
    normalizedQuery: phrase,
    courses: courseMap,
    materials: materialMap,
    totalMatchedDocs,
    totalMatchedNodes,
  };
}
