import type {
  CatalogSectionId,
  DocumentType,
  MaterialRecord,
} from '../data/materialsTypes';
import { COURSES } from '../data/courses/registry';
import type { LangMode } from '../data/types';

export interface CatalogSectionMeta {
  readonly id: CatalogSectionId;
  readonly labelZh: string;
  readonly labelEn: string;
  readonly shortZh: string;
  readonly shortEn: string;
  readonly defaultDocType: DocumentType;
  readonly groupPlaceholderZh: string;
  readonly groupPlaceholderEn: string;
}

export const CATALOG_SECTIONS: readonly CatalogSectionMeta[] = [
  {
    id: 'course',
    labelZh: '学科课程',
    labelEn: 'Courses',
    shortZh: '学科',
    shortEn: 'Courses',
    defaultDocType: 'course',
    groupPlaceholderZh: '如：精算学（FRM）、金融学、概率论、会计学',
    groupPlaceholderEn: 'e.g. Actuarial Science (FRM), Finance, Probability',
  },
  {
    id: 'academics',
    labelZh: '学籍教务',
    labelEn: 'Academics',
    shortZh: '学籍',
    shortEn: 'Academics',
    defaultDocType: 'policy',
    groupPlaceholderZh: '如：学籍管理、缓考补考、转专业',
    groupPlaceholderEn: 'e.g. Enrollment, Exams, Major Transfer',
  },
  {
    id: 'awards',
    labelZh: '奖助评优',
    labelEn: 'Awards',
    shortZh: '奖助',
    shortEn: 'Awards',
    defaultDocType: 'policy',
    groupPlaceholderZh: '如：国家奖学金、综合测评、助学金',
    groupPlaceholderEn: 'e.g. Scholarships, Merit Review, Aid',
  },
  {
    id: 'second_class',
    labelZh: '第二课堂',
    labelEn: 'Co-Curricular',
    shortZh: '二课',
    shortEn: 'Co-Curr',
    defaultDocType: 'policy',
    groupPlaceholderZh: '如：志愿服务、社会实践、竞赛认定',
    groupPlaceholderEn: 'e.g. Volunteering, Practice, Contests',
  },
  {
    id: 'general',
    labelZh: '通用资料',
    labelEn: 'General',
    shortZh: '通用',
    shortEn: 'General',
    defaultDocType: 'general',
    groupPlaceholderZh: '如：办事指南、实验安全、通用手记',
    groupPlaceholderEn: 'e.g. Guides, Lab Safety, Notes',
  },
];

export const ALLOWED_CATALOG_SECTIONS = new Set<string>(
  CATALOG_SECTIONS.map((s) => s.id)
);

export type HubCatalogFilter = 'all' | CatalogSectionId | 'private';
export type HubSortMode = 'grouped' | 'updated' | 'title';

export const BUILTIN_COURSE_CATALOG = {
  id: 'builtin-course-finance',
  section: 'course' as CatalogSectionId,
  groupZh: '精算学（FRM）',
  groupEn: 'Actuarial Science (FRM)',
  updatedAt: 1_767_050_000_000,
};

export const BUILTIN_POLICY_CATALOG = {
  id: 'builtin-policy-academic-guide',
  section: 'academics' as CatalogSectionId,
  groupZh: '学籍与评优',
  groupEn: 'Academic Status & Merit',
};

const AWARDS_SIGNAL_RE =
  /(?:奖学金|助学金|评奖评优|评优|综合测评|综测|国奖|国家励志|三好学生|优秀学生|先进个人|困难认定|助学贷款|勤工助学|scholarship|stipend|merit\s*award|financial\s*aid)/i;

const SECOND_CLASS_SIGNAL_RE =
  /(?:第二课堂|二课|志愿服务|志愿时长|社会实践|社团活动|素拓|素质拓展|创新创业学分|学科竞赛|竞赛认定|美育|劳动教育|co-curricular|extracurricular|volunteer|student\s*club)/i;

const ACADEMICS_SIGNAL_RE =
  /(?:学籍|教务|选课|退课|缓考|补考|重修|旷考|考勤|学业预警|转专业|休学|复学|毕业审核|学位授予|成绩单|绩点|校纪|违纪处分|学术诚信|academic\s*status|enrollment|graduation|deferral|probation)/i;

const GENERIC_GROUP_NOISE = new Set([
  '通用示例',
  '办事指南',
  '课程资料',
  '复习笔记',
  '通用参考资料',
  '规章制度',
  '学科课件',
  '通用资料',
  'sample',
  'general',
]);

export function isCatalogSectionId(val: unknown): val is CatalogSectionId {
  return typeof val === 'string' && ALLOWED_CATALOG_SECTIONS.has(val);
}

export function sanitizeCatalogGroup(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw.replace(/[\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 32);
  return cleaned.length > 0 ? cleaned : undefined;
}

export function getCatalogSectionMeta(id: CatalogSectionId): CatalogSectionMeta {
  return CATALOG_SECTIONS.find((s) => s.id === id) ?? CATALOG_SECTIONS[4];
}

export function getCatalogSectionLabel(id: CatalogSectionId, lang: LangMode): string {
  const meta = getCatalogSectionMeta(id);
  return lang === 'en' ? meta.labelEn : meta.labelZh;
}

export function getCatalogSectionShortLabel(id: CatalogSectionId, lang: LangMode): string {
  const meta = getCatalogSectionMeta(id);
  return lang === 'en' ? meta.shortEn : meta.shortZh;
}

export function getDefaultDocTypeForSection(id: CatalogSectionId): DocumentType {
  return getCatalogSectionMeta(id).defaultDocType;
}

/**
 * Backward-compatible filter normalizer (maps legacy `'policy'` -> `'academics'`).
 */
export function normalizeHubCatalogFilter(raw: string): HubCatalogFilter {
  if (raw === 'all' || raw === 'private') return raw;
  if (isCatalogSectionId(raw)) return raw;
  if (raw === 'policy') return 'academics';
  return 'all';
}

/**
 * Encodes section + subgroup into a clean human-readable `domainLabel` so even
 * an un-redeployed Supabase Edge Function preserves catalog taxonomy via the
 * already-whitelisted `domainLabel` field.
 */
export function formatCatalogDomainLabel(
  section: CatalogSectionId,
  group?: string
): string {
  const sec = getCatalogSectionMeta(section);
  const cleanGroup = sanitizeCatalogGroup(group);
  if (cleanGroup) {
    return `${sec.labelZh} · ${cleanGroup}`.slice(0, 60);
  }
  return sec.labelZh;
}

export function formatLocalizedDomainLabel(
  mat: MaterialRecord,
  lang: LangMode
): string | undefined {
  const raw = mat.analysis.domainLabel?.trim();
  if (!raw) return undefined;
  if (lang !== 'en') return raw;
  const parsed = parseEncodedDomainLabel(raw);
  if (!parsed.section) return raw;
  const secLabel = getCatalogSectionLabel(parsed.section, 'en');
  if (!parsed.group) return secLabel;
  let localizedGroup = parsed.group;
  const builtinCourse =
    parsed.section === 'course'
      ? COURSES.find((c) => isEquivalentBuiltinCourseGroup(parsed.group, c.groupZh))
      : undefined;
  if (builtinCourse) {
    localizedGroup = builtinCourse.groupEn;
  } else if (
    parsed.section === 'academics' &&
    isEquivalentBuiltinPolicyGroup(parsed.group, BUILTIN_POLICY_CATALOG.groupZh)
  ) {
    localizedGroup = BUILTIN_POLICY_CATALOG.groupEn;
  }
  return `${secLabel} · ${localizedGroup}`;
}

const CJK_CHAR_RE = /[\u4e00-\u9fff]/g;
const LATIN_CHAR_RE = /[A-Za-z]/g;

/**
 * Returns true when a user-uploaded / cloud material is predominantly Chinese so
 * EN mode can display a quiet "Original: ZH" indicator (zero live machine translation).
 */
export function isChineseDominantMaterial(mat: MaterialRecord): boolean {
  if (mat.source === 'builtin') return false;
  const raw = mat.rawText ?? '';
  const mid = Math.max(0, Math.floor(raw.length / 2) - 300);
  const sample = `${mat.title} ${mat.analysis.summary} ${raw.slice(0, 600)} ${raw.slice(mid, mid + 600)} ${raw.slice(-400)}`;
  const cjkCount = (sample.match(CJK_CHAR_RE) ?? []).length;
  if (cjkCount < 4) return false;
  const latinCount = (sample.match(LATIN_CHAR_RE) ?? []).length;
  return cjkCount * 2 >= latinCount;
}

export function isCanonicalCatalogDomainLabel(domainLabel?: string): boolean {
  if (!domainLabel) return false;
  const trimmed = domainLabel.trim();
  if (!trimmed) return false;
  const parts = trimmed.split(/\s*[·｜]\s*/).map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0 || parts.length > 2) return false;
  const head = parts[0];
  const headLower = head.toLowerCase();
  for (let i = 0; i < CATALOG_SECTIONS.length; i += 1) {
    const s = CATALOG_SECTIONS[i];
    if (
      head === s.labelZh ||
      head === s.shortZh ||
      headLower === s.labelEn.toLowerCase() ||
      headLower === s.shortEn.toLowerCase() ||
      headLower === s.id
    ) {
      return true;
    }
  }
  return false;
}

function parseEncodedDomainLabel(
  domainLabel?: string
): { section?: CatalogSectionId; group?: string } {
  if (!domainLabel) return {};
  const trimmed = domainLabel.trim();
  if (!trimmed) return {};
  // Only split on canonical catalog delimiters ('·' or '｜') and ONLY treat as encoded
  // when the first segment strictly matches a canonical university section label.
  const parts = trimmed.split(/\s*[·｜]\s*/).map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0) return {};

  const head = parts[0];
  const headLower = head.toLowerCase();
  let matchedSection: CatalogSectionId | undefined;
  for (let i = 0; i < CATALOG_SECTIONS.length; i += 1) {
    const s = CATALOG_SECTIONS[i];
    if (
      head === s.labelZh ||
      head === s.shortZh ||
      headLower === s.labelEn.toLowerCase() ||
      headLower === s.shortEn.toLowerCase() ||
      headLower === s.id
    ) {
      matchedSection = s.id;
      break;
    }
  }

  if (matchedSection) {
    const tail = parts[1] ? sanitizeCatalogGroup(parts[1]) : undefined;
    const group = tail && !GENERIC_GROUP_NOISE.has(tail.toLowerCase()) ? tail : undefined;
    return { section: matchedSection, group };
  }

  return {};
}

export function inferCatalogSection(input: {
  docType: DocumentType;
  title?: string;
  domainLabel?: string;
  tags?: readonly string[];
  summary?: string;
}): CatalogSectionId {
  if (input.docType === 'course') return 'course';
  const fromDomain = parseEncodedDomainLabel(input.domainLabel);
  if (fromDomain.section) return fromDomain.section;

  const haystack = `${input.title ?? ''} ${input.domainLabel ?? ''} ${(input.tags ?? []).join(' ')} ${input.summary ?? ''}`;
  const hasAcademics = ACADEMICS_SIGNAL_RE.test(haystack);
  const hasSecondClass = SECOND_CLASS_SIGNAL_RE.test(haystack);
  const hasAwards = AWARDS_SIGNAL_RE.test(haystack);

  // Title/domain direct signals take priority over broad summary mentions
  const titleHaystack = `${input.title ?? ''} ${input.domainLabel ?? ''}`;
  if (SECOND_CLASS_SIGNAL_RE.test(titleHaystack) && !ACADEMICS_SIGNAL_RE.test(titleHaystack)) {
    return 'second_class';
  }
  if (AWARDS_SIGNAL_RE.test(titleHaystack) && !ACADEMICS_SIGNAL_RE.test(titleHaystack)) {
    return 'awards';
  }
  if (ACADEMICS_SIGNAL_RE.test(titleHaystack)) {
    return 'academics';
  }

  if (hasSecondClass && !hasAcademics) return 'second_class';
  if (hasAwards && !hasAcademics) return 'awards';
  if (hasAcademics || input.docType === 'policy') return 'academics';
  return 'general';
}

export interface ResolvedCatalogPlacement {
  section: CatalogSectionId;
  group?: string;
}

export function resolveMaterialCatalog(mat: MaterialRecord): ResolvedCatalogPlacement {
  const fromDomain = parseEncodedDomainLabel(mat.analysis.domainLabel);
  const explicitSection = isCatalogSectionId(mat.analysis.catalogSection)
    ? mat.analysis.catalogSection
    : undefined;
  const section: CatalogSectionId =
    explicitSection ??
    fromDomain.section ??
    inferCatalogSection({
      docType: mat.docType,
      title: mat.title,
      domainLabel: mat.analysis.domainLabel,
      tags: mat.analysis.tags,
      summary: mat.analysis.summary,
    });

  const explicitGroup = sanitizeCatalogGroup(mat.analysis.catalogGroup);
  const group = explicitGroup ?? fromDomain.group;
  return { section, group };
}

export interface CatalogGroupSummary {
  name: string;
  count: number;
}

export interface CatalogSectionOverview {
  meta: CatalogSectionMeta;
  totalCount: number;
  groups: CatalogGroupSummary[];
}

export interface CatalogTreeOverview {
  totalAllCount: number;
  privateCount: number;
  sections: CatalogSectionOverview[];
}

/**
 * Computes deterministic counts & dynamic 2nd-level subgroups across all 5 university
 * sections (including built-in flagship course + all loaded MaterialRecords).
 */
export function buildCatalogTreeOverview(
  materials: readonly MaterialRecord[],
  lang: LangMode = 'zh'
): CatalogTreeOverview {
  const sectionMap = new Map<CatalogSectionId, Map<string, number>>();
  const sectionTotals = new Map<CatalogSectionId, number>();

  for (let i = 0; i < CATALOG_SECTIONS.length; i += 1) {
    const id = CATALOG_SECTIONS[i].id;
    sectionMap.set(id, new Map<string, number>());
    sectionTotals.set(id, 0);
  }

  // Include every built-in course (金融市场与衍生品 / 会计学原理 / 马克思主义基本原理)
  const courseGroups = sectionMap.get('course')!;
  for (const course of COURSES) {
    const name = lang === 'en' ? course.groupEn : course.groupZh;
    courseGroups.set(name, (courseGroups.get(name) ?? 0) + 1);
  }
  sectionTotals.set('course', COURSES.length);

  let privateCount = 0;
  for (let i = 0; i < materials.length; i += 1) {
    const mat = materials[i];
    if (mat.visibility === 'private') {
      privateCount += 1;
    }
    const placement = resolveMaterialCatalog(mat);
    sectionTotals.set(placement.section, (sectionTotals.get(placement.section) ?? 0) + 1);
    if (placement.group) {
      let normalizedGroup = placement.group;
      if (placement.section === 'course') {
        const matchedCourse = COURSES.find((c) =>
          isEquivalentBuiltinCourseGroup(placement.group, c.groupZh)
        );
        if (matchedCourse) {
          normalizedGroup = lang === 'en' ? matchedCourse.groupEn : matchedCourse.groupZh;
        }
      } else if (
        placement.section === 'academics' &&
        isEquivalentBuiltinPolicyGroup(placement.group, BUILTIN_POLICY_CATALOG.groupZh)
      ) {
        normalizedGroup = lang === 'en' ? BUILTIN_POLICY_CATALOG.groupEn : BUILTIN_POLICY_CATALOG.groupZh;
      }
      const grpMap = sectionMap.get(placement.section)!;
      grpMap.set(normalizedGroup, (grpMap.get(normalizedGroup) ?? 0) + 1);
    }
  }

  const sections: CatalogSectionOverview[] = CATALOG_SECTIONS.map((meta) => {
    const grpMap = sectionMap.get(meta.id)!;
    const groups: CatalogGroupSummary[] = Array.from(grpMap.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => {
        if (b.count !== a.count) return b.count - a.count;
        return a.name.localeCompare(b.name, lang === 'en' ? 'en' : 'zh-CN');
      });
    return {
      meta,
      totalCount: sectionTotals.get(meta.id) ?? 0,
      groups,
    };
  });

  return {
    totalAllCount: COURSES.length + materials.length,
    privateCount,
    sections,
  };
}

export function collectGroupSuggestions(
  materials: readonly MaterialRecord[],
  section: CatalogSectionId,
  lang: LangMode = 'zh'
): string[] {
  const overview = buildCatalogTreeOverview(materials, lang);
  const sec = overview.sections.find((s) => s.meta.id === section);
  const seen = new Set<string>();
  const out: string[] = [];
  if (sec) {
    for (let i = 0; i < sec.groups.length; i += 1) {
      const g = sec.groups[i].name;
      if (!seen.has(g)) {
        seen.add(g);
        out.push(g);
      }
    }
  }
  const presets: Record<CatalogSectionId, string[]> =
    lang === 'en'
      ? {
          course: ['Actuarial Science (FRM)', 'Finance', 'Mathematics', 'Economics', 'Accounting', 'General Ed'],
          academics: ['Academic Status', 'Exams & Deferral', 'Major Transfer', 'Graduation'],
          awards: ['National Scholarship', 'Merit Evaluation', 'Financial Aid'],
          second_class: ['Volunteering', 'Social Practice', 'Competitions', 'Clubs'],
          general: ['Campus Guides', 'Lab Safety', 'Reference Notes'],
        }
      : {
          course: ['精算学（FRM）', '金融学', '数理统计', '会计与经济', '专业核心课', '通识公共课'],
          academics: ['学籍与评优', '选课与缓考', '转专业', '毕业与学位'],
          awards: ['国家奖学金', '校级奖学金', '综合测评', '助学金与认定'],
          second_class: ['志愿服务', '社会实践', '竞赛认定', '社团与素拓'],
          general: ['办事指南', '实验与安全', '通用参考'],
        };
  for (let i = 0; i < presets[section].length; i += 1) {
    const p = presets[section][i];
    if (!seen.has(p)) {
      seen.add(p);
      out.push(p);
    }
  }
  return out;
}

export function isEquivalentBuiltinCourseGroup(a?: string | null, b?: string | null): boolean {
  if (!a || !b) return false;
  for (const course of COURSES) {
    const set = new Set([course.groupZh, course.groupEn]);
    if (course.id === 'frm') set.add('精算学(FRM)');
    if (set.has(a) && set.has(b)) return true;
  }
  return false;
}

export function isEquivalentBuiltinPolicyGroup(a?: string | null, b?: string | null): boolean {
  if (!a || !b) return false;
  const set = new Set([
    BUILTIN_POLICY_CATALOG.groupZh,
    BUILTIN_POLICY_CATALOG.groupEn,
  ]);
  return set.has(a) && set.has(b);
}

export function matchesCatalogFilter(
  placement: ResolvedCatalogPlacement,
  visibility: 'public' | 'private',
  filter: HubCatalogFilter,
  groupFilter: string | null
): boolean {
  if (filter === 'private') {
    if (visibility !== 'private') return false;
  } else if (filter !== 'all') {
    if (placement.section !== filter) return false;
  }
  if (groupFilter) {
    const exactMatch = placement.group === groupFilter;
    const builtinAliasMatch =
      (placement.section === 'course' && isEquivalentBuiltinCourseGroup(placement.group, groupFilter)) ||
      (placement.section === 'academics' && isEquivalentBuiltinPolicyGroup(placement.group, groupFilter));
    if (!exactMatch && !builtinAliasMatch) return false;
  }
  return true;
}

export function sortByCatalogMode<T extends { title: string; updatedAt: number }>(
  items: readonly T[],
  mode: HubSortMode,
  lang: LangMode = 'zh'
): T[] {
  const copy = items.slice();
  if (mode === 'title') {
    copy.sort((a, b) => a.title.localeCompare(b.title, lang === 'en' ? 'en' : 'zh-CN'));
  } else {
    copy.sort((a, b) => {
      if (b.updatedAt !== a.updatedAt) return b.updatedAt - a.updatedAt;
      return a.title.localeCompare(b.title, 'zh-CN');
    });
  }
  return copy;
}
