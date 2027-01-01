/**
 * Pure-TS Materials Directory Tree & Full-Detail Search Engine (zero DOM).
 *
 * Organizes flat MaterialRecords into a deterministic 2-level academic directory
 * (`CatalogSection -> Subject/Group Folder -> Files`) and supports instant
 * multi-token search across BOTH directory taxonomy (section/subject/aliases)
 * and granular file details (title, fileName, format, tags, summary, outline,
 * keyPoints, formulas, pitfalls, glossary, flashcards, quizzes, policy panels,
 * clauses, and full rawText body excerpts).
 */

import type {
  CatalogSectionId,
  MaterialFormat,
  MaterialRecord,
} from '../data/materialsTypes';
import { COURSES } from '../data/courses/registry';
import type { LangMode } from '../data/types';
import {
  BUILTIN_POLICY_CATALOG,
  CATALOG_SECTIONS,
  getCatalogSectionLabel,
  isEquivalentBuiltinCourseGroup,
  isEquivalentBuiltinPolicyGroup,
  localizeCatalogGroup,
  resolveMaterialCatalog,
} from './catalog';

export type MaterialsDirSortMode = 'order' | 'updated' | 'title';

export type MaterialsDirHitKind =
  | 'folder'
  | 'title'
  | 'file'
  | 'tag'
  | 'summary'
  | 'outline'
  | 'keypoint'
  | 'formula'
  | 'pitfall'
  | 'glossary'
  | 'card'
  | 'quiz'
  | 'policy'
  | 'body';

export interface MaterialsDirMatchHit {
  kind: MaterialsDirHitKind;
  label: string;
  text: string;
  anchor?: string;
}

export interface MaterialsDirFileEntry {
  record: MaterialRecord;
  folderKey: string;
  section: CatalogSectionId;
  groupCanonical: string | null;
  groupLabel: string;
  score: number;
  matched: boolean;
  hits: MaterialsDirMatchHit[];
}

export interface MaterialsDirFolder {
  key: string;
  section: CatalogSectionId;
  groupCanonical: string | null;
  label: string;
  totalSizeBytes: number;
  formats: MaterialFormat[];
  items: MaterialsDirFileEntry[];
  matchedByFolderName: boolean;
  containsSelected: boolean;
}

export interface MaterialsDirSection {
  section: CatalogSectionId;
  label: string;
  totalFiles: number;
  folders: MaterialsDirFolder[];
}

export interface MaterialsDirectoryTree {
  activeSearch: boolean;
  normalizedQuery: string;
  totalInputFiles: number;
  matchedFiles: number;
  totalFolders: number;
  unloadedBodyCount: number;
  sections: MaterialsDirSection[];
}

const UNGROUPED_CANONICAL_KEY = '__ungrouped__';
const MAX_DETAIL_HITS = 3;

function tokenize(query: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of query.trim().toLowerCase().split(/\s+/)) {
    if (!raw || seen.has(raw)) continue;
    seen.add(raw);
    out.push(raw);
  }
  return out;
}

function allTokensIn(tokens: readonly string[], text: string): boolean {
  if (tokens.length === 0) return true;
  const lower = text.toLowerCase();
  for (let i = 0; i < tokens.length; i += 1) {
    if (!lower.includes(tokens[i])) return false;
  }
  return true;
}

function anyTokenIn(tokens: readonly string[], text: string): boolean {
  if (tokens.length === 0) return false;
  const lower = text.toLowerCase();
  for (let i = 0; i < tokens.length; i += 1) {
    if (lower.includes(tokens[i])) return true;
  }
  return false;
}

function supportsOutlineDomAnchor(format: MaterialFormat): boolean {
  return format === 'md' || format === 'docx' || format === 'pptx' || format === 'json';
}

function extractBodyExcerpt(rawText: string, tokens: readonly string[]): string {
  const lower = rawText.toLowerCase();
  let firstIdx = -1;
  for (let i = 0; i < tokens.length; i += 1) {
    const idx = lower.indexOf(tokens[i]);
    if (idx >= 0 && (firstIdx < 0 || idx < firstIdx)) {
      firstIdx = idx;
    }
  }
  if (firstIdx < 0) return '';
  const start = Math.max(0, firstIdx - 22);
  const end = Math.min(rawText.length, firstIdx + 76);
  const compact = rawText.slice(start, end).replace(/\s+/g, ' ').trim();
  const prefix = start > 0 ? '…' : '';
  const suffix = end < rawText.length ? '…' : '';
  return `${prefix}${compact}${suffix}`;
}

function buildBuiltinAliasText(section: CatalogSectionId, group?: string): string {
  if (!group) return '';
  if (section === 'course') {
    const matched = COURSES.find((c) => isEquivalentBuiltinCourseGroup(group, c.groupZh));
    if (!matched) return '';
    return `${matched.titleZh} ${matched.titleEn} ${matched.groupZh} ${matched.groupEn} ${matched.searchText}`;
  }
  if (section === 'academics' && isEquivalentBuiltinPolicyGroup(group, BUILTIN_POLICY_CATALOG.groupZh)) {
    return `${BUILTIN_POLICY_CATALOG.groupZh} ${BUILTIN_POLICY_CATALOG.groupEn}`;
  }
  return '';
}

function docTypeSearchTokens(docType: MaterialRecord['docType']): string {
  if (docType === 'course') return 'course 学科课程 学科课件 课程 课件 讲义';
  if (docType === 'policy') return 'policy 规章制度 制度 政策 手册 条例';
  return 'general 通用资料 资料 文档';
}

function visibilitySearchTokens(vis: MaterialRecord['visibility']): string {
  return vis === 'private' ? 'private 私密 口令私密 加密' : 'public 公开 公开可见';
}

function canonicalGroupForKey(section: CatalogSectionId, group?: string): string | null {
  if (!group) return null;
  if (section === 'course') {
    const matched = COURSES.find((c) => isEquivalentBuiltinCourseGroup(group, c.groupZh));
    if (matched) return matched.groupZh;
  } else if (
    section === 'academics' &&
    isEquivalentBuiltinPolicyGroup(group, BUILTIN_POLICY_CATALOG.groupZh)
  ) {
    return BUILTIN_POLICY_CATALOG.groupZh;
  }
  return group;
}

export function makeDirectoryFolderKey(section: CatalogSectionId, group?: string | null): string {
  const canonical = canonicalGroupForKey(section, group ?? undefined);
  return `${section}::${canonical ?? UNGROUPED_CANONICAL_KEY}`;
}

function collectDetailHitsForMatcher(
  mat: MaterialRecord,
  tokens: readonly string[],
  matcher: (txt: string) => boolean,
  isEn: boolean,
  hits: MaterialsDirMatchHit[]
): void {
  const a = mat.analysis;
  const p = a.policy;
  const canOutlineJump = supportsOutlineDomAnchor(mat.format);

  const pushHit = (hit: MaterialsDirMatchHit) => {
    if (hits.length >= MAX_DETAIL_HITS) return;
    if (hits.some((h) => h.text === hit.text && h.kind === hit.kind)) return;
    hits.push(hit);
  };

  for (const h of a.outline) {
    if (matcher(h.text)) {
      pushHit({
        kind: 'outline',
        label: isEn ? 'Section' : '目录',
        text: h.text.slice(0, 60),
        anchor: canOutlineJump ? h.anchor : 'analysis-summary',
      });
    }
  }

  if (p) {
    const scopeHay = `${p.scope.audience} ${p.scope.issuingBody} ${p.scope.effectiveDate} ${p.scope.summary}`;
    if (scopeHay.trim() && matcher(scopeHay)) {
      pushHit({
        kind: 'policy',
        label: isEn ? 'Scope' : '口径',
        text: (p.scope.summary || p.scope.audience || p.scope.issuingBody).slice(0, 56),
        anchor: 'policy-scope',
      });
    }
    for (const rl of p.redLines) {
      const hay = `${rl.title} ${rl.detail} ${rl.consequence} ${rl.clauseRef}`;
      if (matcher(hay)) {
        pushHit({
          kind: 'policy',
          label: isEn ? 'Red Line' : '红线',
          text: `${rl.title || rl.detail}`.slice(0, 56),
          anchor: 'policy-redlines',
        });
      }
    }
    for (const dr of p.decisionRules) {
      const hay = `${dr.scenario} ${dr.condition} ${dr.outcome} ${dr.exceptions ?? ''} ${dr.clauseRef}`;
      if (matcher(hay)) {
        pushHit({
          kind: 'policy',
          label: isEn ? 'Rule' : '判定',
          text: `${dr.scenario} · ${dr.outcome}`.slice(0, 56),
          anchor: 'policy-decisions',
        });
      }
    }
    for (const st of p.procedures) {
      const hay = `${st.title} ${st.actor} ${st.deadline} ${st.action}`;
      if (matcher(hay)) {
        pushHit({
          kind: 'policy',
          label: isEn ? `Step ${st.step}` : `流程${st.step}`,
          text: `${st.title || st.action}`.slice(0, 56),
          anchor: 'policy-procedures',
        });
      }
    }
    for (const ck of p.checklist) {
      const hay = `${ck.label} ${ck.note ?? ''}`;
      if (matcher(hay)) {
        pushHit({
          kind: 'policy',
          label: isEn ? 'Checklist' : '清单',
          text: `${ck.label}${ck.note ? ` · ${ck.note}` : ''}`.slice(0, 56),
          anchor: 'policy-procedures',
        });
      }
    }
    for (const fq of p.faqs) {
      const hay = `${fq.question} ${fq.answer} ${fq.trapWarning ?? ''}`;
      if (matcher(hay)) {
        pushHit({
          kind: 'policy',
          label: 'FAQ',
          text: `${fq.question}`.slice(0, 56),
          anchor: 'policy-faq',
        });
      }
    }
    for (const cl of p.clauses ?? []) {
      const hay = `${cl.clauseNo} ${cl.chapter} ${cl.title} ${cl.body}`;
      if (matcher(hay)) {
        pushHit({
          kind: 'policy',
          label: cl.clauseNo || (isEn ? 'Clause' : '条款'),
          text: `${cl.title || cl.body}`.slice(0, 56),
          anchor: cl.id,
        });
      }
    }
  }

  for (const kp of a.keyPoints) {
    if (matcher(kp)) {
      pushHit({
        kind: 'keypoint',
        label: isEn ? 'Key Point' : '要点',
        text: kp.slice(0, 64),
        anchor: 'analysis-keypoints',
      });
    }
  }

  for (const fm of a.formulas) {
    if (matcher(fm)) {
      pushHit({
        kind: 'formula',
        label: isEn ? 'Formula' : '公式',
        text: fm.slice(0, 60),
        anchor: 'analysis-formulas',
      });
    }
  }

  for (const pf of a.pitfalls) {
    if (matcher(pf)) {
      pushHit({
        kind: 'pitfall',
        label: isEn ? 'Pitfall' : '避坑',
        text: pf.slice(0, 64),
        anchor: 'analysis-pitfalls',
      });
    }
  }

  for (const g of a.glossary) {
    if (matcher(`${g.termZh} ${g.termEn} ${g.definition}`)) {
      pushHit({
        kind: 'glossary',
        label: isEn ? 'Term' : '术语',
        text: `${g.termZh || g.termEn}：${g.definition}`.slice(0, 64),
        anchor: 'analysis-summary',
      });
    }
  }

  for (const card of a.flashcardDrafts) {
    if (matcher(`${card.q} ${card.a}`)) {
      pushHit({
        kind: 'card',
        label: isEn ? 'Card' : '闪卡',
        text: `${card.q}`.slice(0, 64),
        anchor: 'analysis-cards',
      });
    }
  }

  for (const quiz of a.courseQuizzes ?? []) {
    if (matcher(`${quiz.question} ${quiz.options.join(' ')} ${quiz.explanation}`)) {
      pushHit({
        kind: 'quiz',
        label: isEn ? 'Quiz' : '测验',
        text: `${quiz.question}`.slice(0, 64),
        anchor: 'analysis-summary',
      });
    }
  }

  for (const tag of a.tags ?? []) {
    if (matcher(tag)) {
      pushHit({
        kind: 'tag',
        label: isEn ? 'Tag' : '标签',
        text: tag.slice(0, 48),
        anchor: 'analysis-summary',
      });
    }
  }

  if (a.summary && matcher(a.summary)) {
    pushHit({
      kind: 'summary',
      label: isEn ? 'Summary' : '摘要',
      text: a.summary.slice(0, 68),
      anchor: 'analysis-summary',
    });
  }

  const rawBody = mat.rawText || '';
  if (hits.length < MAX_DETAIL_HITS && rawBody && matcher(rawBody)) {
    const excerpt = extractBodyExcerpt(rawBody, tokens);
    if (excerpt) {
      pushHit({
        kind: 'body',
        label: isEn ? 'Content' : '正文',
        text: excerpt,
      });
    }
  }
}

function scoreAndExtractHits(
  mat: MaterialRecord,
  phrase: string,
  tokens: readonly string[],
  folderContextText: string,
  lang: LangMode
): { matched: boolean; score: number; hits: MaterialsDirMatchHit[] } {
  const isEn = lang === 'en';
  const a = mat.analysis;
  const outlineText = a.outline.map((h) => h.text).join(' ');
  const glossaryText = a.glossary
    .map((g) => `${g.termZh} ${g.termEn} ${g.definition}`)
    .join(' ');
  const cardsText = a.flashcardDrafts.map((c) => `${c.q} ${c.a}`).join(' ');
  const quizzesText = (a.courseQuizzes ?? [])
    .map((q) => `${q.question} ${q.options.join(' ')} ${q.explanation}`)
    .join(' ');
  const p = a.policy;
  const policyText = p
    ? [
        p.scope.audience,
        p.scope.issuingBody,
        p.scope.effectiveDate,
        p.scope.summary,
        ...p.redLines.map((r) => `${r.title} ${r.detail} ${r.consequence} ${r.clauseRef}`),
        ...p.decisionRules.map(
          (d) => `${d.scenario} ${d.condition} ${d.outcome} ${d.exceptions ?? ''} ${d.clauseRef}`
        ),
        ...p.procedures.map((s) => `${s.title} ${s.actor} ${s.deadline} ${s.action}`),
        ...p.checklist.map((c) => `${c.label} ${c.note ?? ''}`),
        ...p.faqs.map((f) => `${f.question} ${f.answer} ${f.trapWarning ?? ''}`),
        ...(p.clauses ?? []).map((cl) => `${cl.clauseNo} ${cl.chapter} ${cl.title} ${cl.body}`),
      ].join(' ')
    : '';
  const bodyText = mat.rawText || '';

  const fields: Array<{ text: string; weight: number }> = [
    { text: folderContextText, weight: 12 },
    {
      text: `${mat.title} ${mat.fileName} ${mat.format} ${(a.tags ?? []).join(' ')} ${visibilitySearchTokens(mat.visibility)}`,
      weight: 10,
    },
    { text: `${a.summary} ${outlineText}`, weight: 7 },
    { text: policyText, weight: 6 },
    {
      text: `${a.keyPoints.join(' ')} ${a.formulas.join(' ')} ${a.pitfalls.join(' ')} ${glossaryText} ${cardsText} ${quizzesText}`,
      weight: 5,
    },
    { text: bodyText, weight: 2 },
  ];

  const normalizedFields = fields.map((f) => ({
    text: f.text.toLowerCase(),
    weight: f.weight,
  }));
  const combined = normalizedFields.map((f) => f.text).join('\n');
  for (let i = 0; i < tokens.length; i += 1) {
    if (!combined.includes(tokens[i])) {
      return { matched: false, score: 0, hits: [] };
    }
  }

  let score = 0;
  for (let i = 0; i < normalizedFields.length; i += 1) {
    const f = normalizedFields[i];
    if (!f.text) continue;
    if (f.text.includes(phrase)) score += f.weight * 2;
    for (let j = 0; j < tokens.length; j += 1) {
      if (f.text.includes(tokens[j])) score += f.weight;
    }
  }

  const hits: MaterialsDirMatchHit[] = [];
  // Pass 1: fields containing ALL tokens
  collectDetailHitsForMatcher(mat, tokens, (txt) => allTokensIn(tokens, txt), isEn, hits);
  // Pass 2: if multi-token query spanned multiple fields (e.g. subject + detail), match ANY token
  if (hits.length === 0 && tokens.length > 1) {
    collectDetailHitsForMatcher(mat, tokens, (txt) => anyTokenIn(tokens, txt), isEn, hits);
  }

  return { matched: true, score, hits };
}

function compareFiles(
  a: MaterialsDirFileEntry,
  b: MaterialsDirFileEntry,
  sortMode: MaterialsDirSortMode,
  activeSearch: boolean,
  lang: LangMode
): number {
  if (activeSearch && b.score !== a.score) {
    return b.score - a.score;
  }
  const locale = lang === 'en' ? 'en' : 'zh-CN';
  if (sortMode === 'updated') {
    if (b.record.updatedAt !== a.record.updatedAt) {
      return b.record.updatedAt - a.record.updatedAt;
    }
    return a.record.fileName.localeCompare(b.record.fileName, locale, { numeric: true });
  }
  if (sortMode === 'title') {
    return a.record.title.localeCompare(b.record.title, locale, { numeric: true });
  }
  const byFile = a.record.fileName.localeCompare(b.record.fileName, locale, { numeric: true });
  if (byFile !== 0) return byFile;
  return a.record.title.localeCompare(b.record.title, locale, { numeric: true });
}

export function buildMaterialsDirectoryTree(
  items: readonly MaterialRecord[],
  options?: {
    query?: string;
    lang?: LangMode;
    selectedId?: string | null;
    sortMode?: MaterialsDirSortMode;
  }
): MaterialsDirectoryTree {
  const lang: LangMode = options?.lang ?? 'zh';
  const sortMode: MaterialsDirSortMode = options?.sortMode ?? 'order';
  const selectedId = options?.selectedId ?? null;
  const rawQuery = (options?.query ?? '').trim();
  const normalizedQuery = rawQuery.toLowerCase();
  const tokens = tokenize(rawQuery);
  const activeSearch = tokens.length > 0;
  const locale = lang === 'en' ? 'en' : 'zh-CN';
  const ungroupedLabel = lang === 'en' ? 'Ungrouped' : '未分组';

  const sectionBuckets = new Map<CatalogSectionId, Map<string, MaterialsDirFolder>>();
  for (let i = 0; i < CATALOG_SECTIONS.length; i += 1) {
    sectionBuckets.set(CATALOG_SECTIONS[i].id, new Map<string, MaterialsDirFolder>());
  }

  let matchedFiles = 0;
  let unloadedBodyCount = 0;

  for (let i = 0; i < items.length; i += 1) {
    const mat = items[i];
    if ((mat.source === 'cloud' || mat.source === 'builtin') && !mat.rawTextLoaded) {
      unloadedBodyCount += 1;
    }
    const placement = resolveMaterialCatalog(mat);
    const section = placement.section;
    const canonicalGroup = canonicalGroupForKey(section, placement.group);
    const folderKey = makeDirectoryFolderKey(section, canonicalGroup);
    const localizedGroup =
      localizeCatalogGroup(section, canonicalGroup ?? undefined, lang) ?? ungroupedLabel;
    const localizedGroupEn =
      localizeCatalogGroup(section, canonicalGroup ?? undefined, 'en') ?? 'Ungrouped';
    const secLabelZh = getCatalogSectionLabel(section, 'zh');
    const secLabelEn = getCatalogSectionLabel(section, 'en');
    const aliasText = buildBuiltinAliasText(section, canonicalGroup ?? undefined);

    const folderContextText = [
      secLabelZh,
      secLabelEn,
      canonicalGroup ?? '',
      localizedGroup,
      localizedGroupEn,
      aliasText,
      mat.analysis.domainLabel ?? '',
      docTypeSearchTokens(mat.docType),
    ].join(' ');

    let matched = true;
    let score = 0;
    let hits: MaterialsDirMatchHit[] = [];

    if (activeSearch) {
      const res = scoreAndExtractHits(mat, normalizedQuery, tokens, folderContextText, lang);
      matched = res.matched;
      score = res.score;
      hits = res.hits;
    }

    if (!matched) continue;
    matchedFiles += 1;

    const grpMap = sectionBuckets.get(section)!;
    let folder = grpMap.get(folderKey);
    if (!folder) {
      folder = {
        key: folderKey,
        section,
        groupCanonical: canonicalGroup,
        label: localizedGroup,
        totalSizeBytes: 0,
        formats: [],
        items: [],
        matchedByFolderName:
          activeSearch &&
          anyTokenIn(
            tokens,
            `${secLabelZh} ${secLabelEn} ${canonicalGroup ?? ''} ${localizedGroup} ${localizedGroupEn} ${aliasText}`
          ),
        containsSelected: false,
      };
      grpMap.set(folderKey, folder);
    }

    const entry: MaterialsDirFileEntry = {
      record: mat,
      folderKey,
      section,
      groupCanonical: canonicalGroup,
      groupLabel: localizedGroup,
      score,
      matched: true,
      hits,
    };

    folder.items.push(entry);
    folder.totalSizeBytes += Math.max(0, Number(mat.sizeBytes) || 0);
    if (!folder.formats.includes(mat.format)) {
      folder.formats.push(mat.format);
    }
    if (selectedId && mat.id === selectedId) {
      folder.containsSelected = true;
    }
  }

  const sections: MaterialsDirSection[] = [];
  let totalFolders = 0;

  for (let i = 0; i < CATALOG_SECTIONS.length; i += 1) {
    const meta = CATALOG_SECTIONS[i];
    const grpMap = sectionBuckets.get(meta.id)!;
    if (grpMap.size === 0) continue;

    const folders = Array.from(grpMap.values());
    for (const f of folders) {
      f.items.sort((a, b) => compareFiles(a, b, sortMode, activeSearch, lang));
      f.formats.sort();
    }
    folders.sort((a, b) => {
      if (a.groupCanonical === null && b.groupCanonical !== null) return 1;
      if (a.groupCanonical !== null && b.groupCanonical === null) return -1;
      if (activeSearch) {
        const aTop = a.items[0]?.score ?? 0;
        const bTop = b.items[0]?.score ?? 0;
        if (bTop !== aTop) return bTop - aTop;
      }
      if (b.items.length !== a.items.length) return b.items.length - a.items.length;
      return a.label.localeCompare(b.label, locale, { numeric: true });
    });

    const totalFiles = folders.reduce((sum, f) => sum + f.items.length, 0);
    totalFolders += folders.length;
    sections.push({
      section: meta.id,
      label: getCatalogSectionLabel(meta.id, lang),
      totalFiles,
      folders,
    });
  }

  return {
    activeSearch,
    normalizedQuery,
    totalInputFiles: items.length,
    matchedFiles,
    totalFolders,
    unloadedBodyCount,
    sections,
  };
}

export function findFolderKeyForMaterial(
  tree: MaterialsDirectoryTree,
  materialId: string | null
): string | null {
  if (!materialId) return null;
  for (const sec of tree.sections) {
    for (const folder of sec.folders) {
      if (folder.items.some((it) => it.record.id === materialId)) {
        return folder.key;
      }
    }
  }
  return null;
}
