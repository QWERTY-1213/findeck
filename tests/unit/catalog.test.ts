import { describe, expect, it } from 'vitest';
import {
  buildCatalogTreeOverview,
  CATALOG_SECTIONS,
  collectGroupSuggestions,
  formatCatalogDomainLabel,
  getDefaultDocTypeForSection,
  inferCatalogSection,
  isCanonicalCatalogDomainLabel,
  isEquivalentBuiltinCourseGroup,
  matchesCatalogFilter,
  normalizeHubCatalogFilter,
  resolveMaterialCatalog,
  sortByCatalogMode,
} from '../../src/core/catalog';
import { parseFinDeckPackJson, parseMarkdownFrontmatter } from '../../src/core/documentPack';
import { analyzeMaterialContent, normalizeMaterialAnalysis } from '../../src/core/materialsAnalyzer';
import { BUILTIN_POLICY_GUIDE } from '../../src/data/builtinPolicyGuide';
import type { MaterialRecord } from '../../src/data/materialsTypes';
import { sanitizeAnalysisPayload } from '../../cloud/supabase/functions/findeck-materials/security';

function makeMaterial(overrides: Partial<MaterialRecord>): MaterialRecord {
  const base = BUILTIN_POLICY_GUIDE;
  return {
    ...base,
    id: overrides.id ?? 'mat-test-1',
    title: overrides.title ?? '测试文档',
    fileName: overrides.fileName ?? 'test.md',
    docType: overrides.docType ?? 'general',
    visibility: overrides.visibility ?? 'public',
    source: overrides.source ?? 'local',
    createdAt: overrides.createdAt ?? 1_767_100_000_000,
    updatedAt: overrides.updatedAt ?? 1_767_100_000_000,
    analysis: {
      ...base.analysis,
      docType: overrides.docType ?? 'general',
      catalogSection: undefined,
      catalogGroup: undefined,
      domainLabel: undefined,
      tags: undefined,
      policy: undefined,
      ...(overrides.analysis ?? {}),
    },
  };
}

describe('University Catalog Taxonomy (src/core/catalog.ts)', () => {
  it('exposes 5 generic university top-level sections with default docTypes', () => {
    expect(CATALOG_SECTIONS.map((s) => s.id)).toEqual([
      'course',
      'academics',
      'awards',
      'second_class',
      'general',
    ]);
    expect(getDefaultDocTypeForSection('course')).toBe('course');
    expect(getDefaultDocTypeForSection('awards')).toBe('policy');
    expect(getDefaultDocTypeForSection('second_class')).toBe('policy');
    expect(getDefaultDocTypeForSection('academics')).toBe('policy');
    expect(getDefaultDocTypeForSection('general')).toBe('general');
    expect(normalizeHubCatalogFilter('policy')).toBe('academics');
    expect(normalizeHubCatalogFilter('awards')).toBe('awards');
  });

  it('infers university sections accurately for courses, scholarships, second classroom, and academics', () => {
    expect(
      inferCatalogSection({ docType: 'course', title: '概率论与数理统计期末复习' })
    ).toBe('course');
    expect(
      inferCatalogSection({ docType: 'policy', title: '国家奖学金与综合测评评定细则' })
    ).toBe('awards');
    expect(
      inferCatalogSection({ docType: 'policy', title: '第二课堂学分认定与社会实践管理办法' })
    ).toBe('second_class');
    expect(
      inferCatalogSection({ docType: 'policy', title: '本科生缓考补考与转专业实施细则' })
    ).toBe('academics');
    expect(
      inferCatalogSection({ docType: 'general', title: '实验室设备借用说明' })
    ).toBe('general');
  });

  it('round-trips catalogSection and catalogGroup via domainLabel fallback even if explicit fields are absent', () => {
    const encoded = formatCatalogDomainLabel('awards', '国家奖学金');
    expect(encoded).toBe('奖助评优 · 国家奖学金');

    const legacyCloudRecord = makeMaterial({
      id: 'cloud-legacy-1',
      title: '2026 年度评审方案',
      docType: 'policy',
      analysis: {
        ...BUILTIN_POLICY_GUIDE.analysis,
        catalogSection: undefined,
        catalogGroup: undefined,
        domainLabel: encoded,
      },
    });
    const resolved = resolveMaterialCatalog(legacyCloudRecord);
    expect(resolved).toEqual({ section: 'awards', group: '国家奖学金' });
  });

  it('parses catalogSection and catalogGroup in YAML frontmatter, Agent packs, analyzer, and Edge sanitizer', () => {
    const md = [
      '---',
      'docType: policy',
      'catalogSection: second_class',
      'catalogGroup: 志愿服务',
      'title: 志愿时长认定说明',
      '---',
      '',
      '## 第一条 认定口径',
      '每学期须在平台提交审核。',
    ].join('\n');

    const fm = parseMarkdownFrontmatter(md);
    expect(fm.catalogSection).toBe('second_class');
    expect(fm.catalogGroup).toBe('志愿服务');

    const analyzed = analyzeMaterialContent({
      fileName: 'volunteer.md',
      format: 'md',
      text: md,
    });
    expect(analyzed.catalogSection).toBe('second_class');
    expect(analyzed.catalogGroup).toBe('志愿服务');

    const normalized = normalizeMaterialAnalysis(analyzed);
    expect(normalized.catalogSection).toBe('second_class');
    expect(normalized.catalogGroup).toBe('志愿服务');

    const edgeSanitized = sanitizeAnalysisPayload(analyzed);
    expect(edgeSanitized.ok).toBe(true);
    if (edgeSanitized.ok) {
      expect(edgeSanitized.value.catalogSection).toBe('second_class');
      expect(edgeSanitized.value.catalogGroup).toBe('志愿服务');
    }

    const packJson = JSON.stringify({
      schema: 'findeck-pack/v1',
      docType: 'course',
      catalogSection: 'course',
      catalogGroup: '概率论',
      title: '概率论核心公式',
      summary: '常用分布与极限定理速查。',
      keyPoints: ['大数定律与中心极限定理'],
    });
    const packRes = parseFinDeckPackJson(packJson);
    expect(packRes.ok).toBe(true);
    if (packRes.ok) {
      expect(packRes.pack.analysis.catalogSection).toBe('course');
      expect(packRes.pack.analysis.catalogGroup).toBe('概率论');
    }
  });

  it('builds dynamic 2-level catalog tree overview, filters, sorts, and keeps empty sections at 0', () => {
    const items: MaterialRecord[] = [
      BUILTIN_POLICY_GUIDE,
      makeMaterial({
        id: 'c-prob',
        title: '概率论与数理统计',
        docType: 'course',
        updatedAt: 1_767_200_000_000,
        analysis: {
          ...BUILTIN_POLICY_GUIDE.analysis,
          docType: 'course',
          catalogSection: 'course',
          catalogGroup: '数理统计',
          policy: undefined,
        },
      }),
      makeMaterial({
        id: 'a-nat',
        title: '国家奖学金评定办法',
        docType: 'policy',
        visibility: 'private',
        updatedAt: 1_767_300_000_000,
        analysis: {
          ...BUILTIN_POLICY_GUIDE.analysis,
          docType: 'policy',
          catalogSection: 'awards',
          catalogGroup: '国家奖学金',
        },
      }),
    ];

    const tree = buildCatalogTreeOverview(items, 'zh');
    expect(tree.totalAllCount).toBe(6); // 3 built-in courses + 3 materials
    expect(tree.privateCount).toBe(1);

    const courseSec = tree.sections.find((s) => s.meta.id === 'course')!;
    expect(courseSec.totalCount).toBe(4);
    expect(courseSec.groups.map((g) => g.name)).toEqual([
      '会计学原理',
      '精算学（FRM）',
      '马克思主义基本原理',
      '数理统计',
    ]);

    const secondSec = tree.sections.find((s) => s.meta.id === 'second_class')!;
    expect(secondSec.totalCount).toBe(0);
    expect(secondSec.groups).toEqual([]);

    expect(
      matchesCatalogFilter({ section: 'awards', group: '国家奖学金' }, 'private', 'awards', '国家奖学金')
    ).toBe(true);
    expect(
      matchesCatalogFilter({ section: 'awards', group: '国家奖学金' }, 'private', 'private', null)
    ).toBe(true);
    expect(
      matchesCatalogFilter({ section: 'awards', group: '国家奖学金' }, 'public', 'private', null)
    ).toBe(false);

    const sortedByUpdated = sortByCatalogMode(items, 'updated');
    expect(sortedByUpdated[0].id).toBe('a-nat');
    const sortedByTitle = sortByCatalogMode(items, 'title');
    expect(sortedByTitle.map((x) => x.id)).toContain('c-prob');

    const suggestions = collectGroupSuggestions(items, 'awards', 'zh');
    expect(suggestions[0]).toBe('国家奖学金');
    expect(collectGroupSuggestions([], 'course', 'zh')).toContain('精算学（FRM）');
    expect(collectGroupSuggestions([], 'course', 'en')).toContain('Actuarial Science (FRM)');
  });

  it('guards against R1 edge cases: custom slash domainLabel, builtin lang-switch group equivalence, and canonical check', () => {
    expect(isCanonicalCatalogDomainLabel('奖助评优 · 国家奖学金')).toBe(true);
    expect(isCanonicalCatalogDomainLabel('ACCA/F2 Financial Reporting')).toBe(false);
    expect(isCanonicalCatalogDomainLabel('CFA Ethics 2025')).toBe(false);

    const customDomainRec = makeMaterial({
      id: 'custom-slash-1',
      title: 'ACCA F2 管理会计',
      docType: 'course',
      analysis: {
        ...BUILTIN_POLICY_GUIDE.analysis,
        docType: 'course',
        catalogSection: undefined,
        catalogGroup: undefined,
        domainLabel: 'ACCA/F2 资料',
        policy: undefined,
      },
    });
    const resolvedCustom = resolveMaterialCatalog(customDomainRec);
    expect(resolvedCustom.section).toBe('course');
    expect(resolvedCustom.group).toBeUndefined(); // never blindly chopped at '/'

    expect(isEquivalentBuiltinCourseGroup('精算学（FRM）', 'Actuarial Science (FRM)')).toBe(true);
    expect(isEquivalentBuiltinCourseGroup('精算学(FRM)', 'Actuarial Science (FRM)')).toBe(true);
    expect(isEquivalentBuiltinCourseGroup('精算学(FRM)', '精算学（FRM）')).toBe(true);
    expect(isEquivalentBuiltinCourseGroup('金融学', 'Finance')).toBe(false);
    expect(
      matchesCatalogFilter(
        { section: 'course', group: 'Actuarial Science (FRM)' },
        'public',
        'course',
        '精算学（FRM）'
      )
    ).toBe(true);
    expect(
      matchesCatalogFilter(
        { section: 'course', group: '精算学（FRM）' },
        'public',
        'course',
        'Actuarial Science (FRM)'
      )
    ).toBe(true);
    expect(
      matchesCatalogFilter(
        { section: 'course', group: '精算学(FRM)' },
        'public',
        'course',
        '精算学（FRM）'
      )
    ).toBe(true);
    // Non-course section with same group name MUST NOT trigger built-in course aliasing
    expect(
      matchesCatalogFilter(
        { section: 'awards', group: '精算学（FRM）' },
        'public',
        'awards',
        'Actuarial Science (FRM)'
      )
    ).toBe(false);
    expect(
      matchesCatalogFilter({ section: 'awards', group: '精算学（FRM）' }, 'public', 'awards', '精算学（FRM）')
    ).toBe(true);
  });
});
