import { describe, expect, it } from 'vitest';
import { formatLocalizedDomainLabel } from '../../src/core/catalog';
import {
  buildMaterialsDirectoryTree,
  findFolderKeyForMaterial,
  makeDirectoryFolderKey,
} from '../../src/core/materialsDirectory';
import { BUILTIN_POLICY_GUIDE } from '../../src/data/builtinPolicyGuide';
import type { MaterialRecord } from '../../src/data/materialsTypes';
import { toPublicMaterialRecord } from '../../cloud/supabase/functions/findeck-materials/handler';
import { sanitizeAnalysisPayload } from '../../cloud/supabase/functions/findeck-materials/security';

function makeRawCourseMaterial(overrides: Partial<MaterialRecord>): MaterialRecord {
  const base = BUILTIN_POLICY_GUIDE;
  return {
    ...base,
    id: overrides.id ?? 'mat_test_1',
    title: overrides.title ?? '会计学原理原件 · 第十章财务报告课件（26页 PPT）',
    fileName: overrides.fileName ?? '01_会计学原理_第十章财务报告课件（26页）.pptx',
    format: overrides.format ?? 'pptx',
    mimeType:
      overrides.mimeType ??
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    sizeBytes: overrides.sizeBytes ?? 1_569_399,
    docType: overrides.docType ?? 'course',
    moduleTag: 'general',
    visibility: overrides.visibility ?? 'private',
    source: overrides.source ?? 'cloud',
    rawText: overrides.rawText ?? '',
    rawTextLoaded: overrides.rawTextLoaded ?? base.rawTextLoaded,
    createdAt: overrides.createdAt ?? 1_798_784_121_308,
    updatedAt: overrides.updatedAt ?? 1_798_785_683_104,
    analysis: {
      ...base.analysis,
      docType: overrides.docType ?? 'course',
      catalogSection: 'course',
      catalogGroup: '会计学原理',
      domainLabel: '学科课程 · 会计学原理',
      tags: ['会计学原理', '原始课件', '财务报告', 'PPTX'],
      summary: '《会计学原理》第十章「财务报告」26 页课堂原版 PPT 课件。',
      outline: [
        { level: 1, text: '第十章 财务报告概述', anchor: 'sec-1' },
        { level: 2, text: '资产负债表结构与填列方法', anchor: 'sec-2' },
      ],
      keyPoints: ['资产负债表 5 种主要填列方法与往来重分类规则'],
      formulas: ['流动比率 = 流动资产 ÷ 流动负债'],
      pitfalls: [],
      glossary: [
        { termZh: '账结法', termEn: 'Ledger Closing Method', definition: '每月末将损益类转入本年利润' },
      ],
      flashcardDrafts: [],
      policy: undefined,
      ...(overrides.analysis ?? {}),
    },
  };
}

function buildSampleMaterials(): MaterialRecord[] {
  return [
    makeRawCourseMaterial({
      id: 'mat_acc_2',
      title: '会计学原理原件 · 星桥收纳两期连续案例计划（21页 PDF）',
      fileName: '02_会计学原理_星桥收纳两期连续案例计划（21页）.pdf',
      format: 'pdf',
      sizeBytes: 214_986,
      updatedAt: 1_798_785_683_200,
      rawText: '星桥收纳用品有限公司 12 月与次年 1 月 39 笔连续经济业务，叠加 13% 增值税留抵进项税。',
      analysis: {
        ...makeRawCourseMaterial({}).analysis,
        catalogGroup: '会计学原理',
        domainLabel: '学科课程 · 会计学原理',
        tags: ['会计学原理', '星桥两期', '增值税', 'PDF'],
        summary: '星桥收纳用品有限公司两期连续案例计划。',
        outline: [{ level: 2, text: '六、13% 增值税概念、分录与留抵进项税汇总', anchor: 'sec-5' }],
        keyPoints: ['12 月净利润 17,040 元，含 13% 增值税价外税口径'],
        formulas: [],
        glossary: [],
      },
    }),
    makeRawCourseMaterial({
      id: 'mat_acc_1',
      title: '会计学原理原件 · 第十章财务报告课件（26页 PPT）',
      fileName: '01_会计学原理_第十章财务报告课件（26页）.pptx',
      format: 'pptx',
      sizeBytes: 1_569_399,
      updatedAt: 1_798_785_683_100,
    }),
    makeRawCourseMaterial({
      id: 'mat_marx_2',
      title: '马原2023版原件 · 官方练习题课件（48页 PPT）',
      fileName: '07_马原2023版_官方练习题课件（48页）.pptx',
      format: 'pptx',
      sizeBytes: 490_865,
      updatedAt: 1_798_785_683_300,
      analysis: {
        ...makeRawCourseMaterial({}).analysis,
        catalogGroup: '马克思主义基本原理',
        domainLabel: '学科课程 · 马克思主义基本原理',
        tags: ['马克思主义基本原理', '48页PPT', '官方题库'],
        summary: '《马克思主义基本原理》48 页课堂官方练习题 PPT 原件。',
        outline: [{ level: 2, text: '材料分析与综合考察风向题', anchor: 'sec-3' }],
        keyPoints: ['48 页完整分章练习题原件（含 2023 版排雷对照）'],
        formulas: [],
        glossary: [],
      },
    }),
    makeRawCourseMaterial({
      id: 'mat_marx_1',
      title: '马原2023版原件 · 46 核心考点复习大纲（DOCX）',
      fileName: '06_马原2023版_46核心考点复习大纲.docx',
      format: 'docx',
      sizeBytes: 18_208,
      updatedAt: 1_798_785_683_250,
      rawText: '导论与唯物论、实践与认识论、唯物史观、剩余价值学说。',
      analysis: {
        ...makeRawCourseMaterial({}).analysis,
        catalogGroup: '马克思主义基本原理',
        domainLabel: '学科课程 · 马克思主义基本原理',
        tags: ['马克思主义基本原理', '46考点', 'DOCX'],
        summary: '导论至第七章 46 个核心期末考点 Word 原件。',
        outline: [{ level: 1, text: '导论与第一章（唯物论与辩证法）', anchor: 'sec-1' }],
        keyPoints: ['覆盖导论及第一至第七章全部 46 个期末核心复习考点'],
        formulas: [],
        glossary: [],
      },
    }),
    BUILTIN_POLICY_GUIDE,
  ];
}

describe('Materials Directory Tree & Full-Detail Search (src/core/materialsDirectory.ts)', () => {
  it('groups flat materials into canonical Section -> Subject Folder -> ordered File tree', () => {
    const items = buildSampleMaterials();
    const tree = buildMaterialsDirectoryTree(items, {
      lang: 'zh',
      selectedId: 'mat_marx_1',
      sortMode: 'order',
    });

    expect(tree.activeSearch).toBe(false);
    expect(tree.totalInputFiles).toBe(5);
    expect(tree.matchedFiles).toBe(5);
    expect(tree.totalFolders).toBe(3);
    expect(tree.sections.map((s) => s.section)).toEqual(['course', 'academics']);

    const courseSec = tree.sections[0];
    expect(courseSec.label).toBe('学科课程');
    expect(courseSec.totalFiles).toBe(4);
    expect(courseSec.folders.map((f) => f.label)).toEqual(['会计学原理', '马克思主义基本原理']);

    // Default 'order' preserves natural 01 -> 02 and 06 -> 07 file order inside each folder
    expect(courseSec.folders[0].items.map((x) => x.record.id)).toEqual(['mat_acc_1', 'mat_acc_2']);
    expect(courseSec.folders[1].items.map((x) => x.record.id)).toEqual(['mat_marx_1', 'mat_marx_2']);
    expect(courseSec.folders[0].containsSelected).toBe(false);
    expect(courseSec.folders[1].containsSelected).toBe(true);
    expect(courseSec.folders[0].totalSizeBytes).toBe(1_569_399 + 214_986);
    expect(courseSec.folders[0].formats).toEqual(['pdf', 'pptx']);

    expect(findFolderKeyForMaterial(tree, 'mat_marx_1')).toBe(
      makeDirectoryFolderKey('course', '马克思主义基本原理')
    );
  });

  it('supports updated and title sort modes inside folders', () => {
    const items = buildSampleMaterials();
    const byUpdated = buildMaterialsDirectoryTree(items, { sortMode: 'updated' });
    expect(byUpdated.sections[0].folders[0].items.map((x) => x.record.id)).toEqual([
      'mat_acc_2',
      'mat_acc_1',
    ]);
    const byTitle = buildMaterialsDirectoryTree(items, { sortMode: 'title' });
    expect(byTitle.sections[0].folders[0].items.length).toBe(2);
  });

  it('searches by top-level directory/subject name (ZH & EN) and marks matchedByFolderName', () => {
    const items = buildSampleMaterials();

    const marxZh = buildMaterialsDirectoryTree(items, { query: '马克思主义', lang: 'zh' });
    expect(marxZh.activeSearch).toBe(true);
    expect(marxZh.matchedFiles).toBe(2);
    expect(marxZh.totalFolders).toBe(1);
    expect(marxZh.sections[0].folders[0].label).toBe('马克思主义基本原理');
    expect(marxZh.sections[0].folders[0].matchedByFolderName).toBe(true);

    const acctEn = buildMaterialsDirectoryTree(items, { query: 'Accounting', lang: 'en' });
    expect(acctEn.matchedFiles).toBe(2);
    expect(acctEn.sections[0].label).toBe('Courses');
    expect(acctEn.sections[0].folders[0].label).toBe('Principles of Accounting');
    expect(acctEn.sections[0].folders[0].matchedByFolderName).toBe(true);
  });

  it('searches deep file details (filename, outline, keyPoints, formulas, glossary, policy clauses, rawText)', () => {
    const items = buildSampleMaterials();

    // Outline + body detail inside accounting PDF (non-DOM format falls back outline anchor to analysis-summary!)
    const vat = buildMaterialsDirectoryTree(items, { query: '留抵进项税', lang: 'zh' });
    expect(vat.matchedFiles).toBe(1);
    const vatEntry = vat.sections[0].folders[0].items[0];
    expect(vatEntry.record.id).toBe('mat_acc_2');
    expect(vatEntry.hits.some((h) => h.kind === 'outline' && h.anchor === 'analysis-summary')).toBe(
      true
    );
    expect(vatEntry.hits.some((h) => h.kind === 'body')).toBe(true);

    // PPTX supports DOM outline anchors (`sec-*`)
    const pptxOutline = buildMaterialsDirectoryTree(items, { query: '财务报告概述', lang: 'zh' });
    expect(pptxOutline.matchedFiles).toBe(1);
    expect(
      pptxOutline.sections[0].folders[0].items[0].hits.some(
        (h) => h.kind === 'outline' && h.anchor === 'sec-1'
      )
    ).toBe(true);

    // Formula match
    const formulaHit = buildMaterialsDirectoryTree(items, { query: '流动比率', lang: 'zh' });
    expect(formulaHit.matchedFiles).toBe(1);
    expect(formulaHit.sections[0].folders[0].items[0].hits.some((h) => h.kind === 'formula')).toBe(
      true
    );

    // Raw text body-only detail (including beyond 64,000 chars!)
    const longBodyMat = makeRawCourseMaterial({
      id: 'mat_long_body',
      title: '超长正文测试文档',
      fileName: '09_超长测试.md',
      format: 'md',
      rawText: `${'占位正文 '.repeat(15_000)}尾部唯一锚点关键词XYZ`,
      analysis: {
        ...makeRawCourseMaterial({}).analysis,
        catalogGroup: '马克思主义基本原理',
        domainLabel: '学科课程 · 马克思主义基本原理',
        tags: [],
        summary: '简短摘要',
        outline: [],
        keyPoints: [],
        formulas: [],
        pitfalls: ['注意审题陷阱ABC'],
        glossary: [],
        flashcardDrafts: [{ q: '什么是唯物史观核心问题？', a: '社会存在决定社会意识' }],
        courseQuizzes: [
          {
            id: 'q1',
            question: '下列哪项体现剩余价值规律？',
            options: ['A', 'B', 'C', 'D'],
            answerIndex: 0,
            explanation: '资本增殖的核心机制',
          },
        ],
      },
    });
    const extended = [...items, longBodyMat];
    const farBody = buildMaterialsDirectoryTree(extended, { query: '尾部唯一锚点关键词XYZ', lang: 'zh' });
    expect(farBody.matchedFiles).toBe(1);
    expect(farBody.sections[0].folders[0].items[0].hits.some((h) => h.kind === 'body')).toBe(true);

    // Pitfall, flashcardDrafts, courseQuizzes, and folder course alias ("马原" when title doesn't say "马原")
    const pitHit = buildMaterialsDirectoryTree(extended, { query: '审题陷阱ABC', lang: 'zh' });
    expect(pitHit.sections[0].folders[0].items[0].hits.some((h) => h.kind === 'pitfall')).toBe(true);
    const cardHit = buildMaterialsDirectoryTree(extended, { query: '唯物史观核心问题', lang: 'zh' });
    expect(cardHit.sections[0].folders[0].items[0].hits.some((h) => h.kind === 'card')).toBe(true);
    const quizHit = buildMaterialsDirectoryTree(extended, { query: '资本增殖的核心机制', lang: 'zh' });
    expect(quizHit.sections[0].folders[0].items[0].hits.some((h) => h.kind === 'quiz')).toBe(true);
    const aliasHit = buildMaterialsDirectoryTree([longBodyMat], { query: '马原', lang: 'zh' });
    expect(aliasHit.matchedFiles).toBe(1);
    expect(aliasHit.sections[0].folders[0].matchedByFolderName).toBe(true);

    // Built-in policy bilingual group normalization merges ZH & EN into one folder
    const enPolicyMat = makeRawCourseMaterial({
      id: 'mat_pol_en',
      title: 'Enrollment Handbook',
      fileName: 'enrollment.md',
      format: 'md',
      docType: 'policy',
      analysis: {
        ...BUILTIN_POLICY_GUIDE.analysis,
        catalogSection: 'academics',
        catalogGroup: 'Academic Status & Merit',
        domainLabel: 'Academics · Academic Status & Merit',
      },
    });
    const mergedPolTree = buildMaterialsDirectoryTree([BUILTIN_POLICY_GUIDE, enPolicyMat], {
      lang: 'zh',
    });
    expect(mergedPolTree.totalFolders).toBe(1);
    expect(mergedPolTree.sections[0].folders[0].items.length).toBe(2);

    // Raw text body-only detail in Marxism DOCX
    const bodyHit = buildMaterialsDirectoryTree(items, { query: '剩余价值学说', lang: 'zh' });
    expect(bodyHit.matchedFiles).toBe(1);
    expect(bodyHit.sections[0].folders[0].items[0].record.id).toBe('mat_marx_1');
    expect(bodyHit.sections[0].folders[0].items[0].hits.some((h) => h.kind === 'body')).toBe(true);

    // Multi-token AND query combining subject + filename/detail
    const multi = buildMaterialsDirectoryTree(items, { query: '马原 48页', lang: 'zh' });
    expect(multi.matchedFiles).toBe(1);
    expect(multi.sections[0].folders[0].items[0].record.id).toBe('mat_marx_2');

    // Policy detail search (built-in policy guide — redLines, checklist, faqs, procedures)
    const policyHit = buildMaterialsDirectoryTree(items, { query: '缓考', lang: 'zh' });
    expect(policyHit.sections.some((s) => s.section === 'academics')).toBe(true);
    const policyEntry = policyHit.sections.find((s) => s.section === 'academics')!.folders[0].items[0];
    expect(policyEntry.hits.some((h) => h.kind === 'policy')).toBe(true);

    // Zero matches returns clean empty tree
    const empty = buildMaterialsDirectoryTree(items, { query: '不存在的关键词xyz', lang: 'zh' });
    expect(empty.activeSearch).toBe(true);
    expect(empty.matchedFiles).toBe(0);
    expect(empty.sections).toEqual([]);
  });

  it('localizes course domainLabel in EN mode and preserves course taxonomy + pptxMeta across Edge sanitizer', () => {
    const acctPpt = makeRawCourseMaterial({
      analysis: {
        ...makeRawCourseMaterial({}).analysis,
        pptxMeta: {
          slideCount: 26,
          aspectRatio: 1.7778,
          aspectLabel: '16:9',
          hasMedia: false,
          hiddenCount: 0,
        },
      },
    });
    const marxDoc = makeRawCourseMaterial({
      id: 'mat_marx_en',
      analysis: {
        ...makeRawCourseMaterial({}).analysis,
        catalogGroup: '马克思主义基本原理',
        domainLabel: '学科课程 · 马克思主义基本原理',
      },
    });

    expect(formatLocalizedDomainLabel(acctPpt, 'en')).toBe('Courses · Principles of Accounting');
    expect(formatLocalizedDomainLabel(marxDoc, 'en')).toBe('Courses · Basic Principles of Marxism');

    const sanitized = sanitizeAnalysisPayload(acctPpt.analysis);
    expect(sanitized.ok).toBe(true);
    if (sanitized.ok) {
      expect(sanitized.value.docType).toBe('course');
      expect(sanitized.value.catalogSection).toBe('course');
      expect(sanitized.value.catalogGroup).toBe('会计学原理');
      expect(sanitized.value.domainLabel).toBe('学科课程 · 会计学原理');
      expect((sanitized.value.pptxMeta as { slideCount?: number })?.slideCount).toBe(26);

      const pub = toPublicMaterialRecord(
        {
          id: acctPpt.id,
          title: acctPpt.title,
          file_name: acctPpt.fileName,
          format: acctPpt.format,
          mime_type: acctPpt.mimeType,
          size_bytes: acctPpt.sizeBytes,
          doc_type: 'course',
          module_tag: 'general',
          visibility: 'private',
          passcode_hash: 'hashed',
          pepper_version: 2,
          storage_path: 'materials/mat_test_1/blob',
          analysis_json: sanitized.value,
          raw_text: '',
          created_at: acctPpt.createdAt,
          updated_at: acctPpt.updatedAt,
        },
        false
      );
      expect(pub.docType).toBe('course');
      expect((pub.analysis as Record<string, unknown>).catalogSection).toBe('course');
      expect((pub.analysis as Record<string, unknown>).catalogGroup).toBe('会计学原理');
      expect((pub.analysis as Record<string, unknown>).domainLabel).toBe('学科课程 · 会计学原理');
    }
  });

  it('tracks unloadedBodyCount and matches body-only keywords across 20+ files (beyond 16)', () => {
    const many: MaterialRecord[] = Array.from({ length: 20 }, (_, idx) =>
      makeRawCourseMaterial({
        id: `mat_bulk_${idx + 1}`,
        title: `会计学原理原件 · 第${idx + 1}份资料`,
        fileName: `${String(idx + 1).padStart(2, '0')}_doc.pdf`,
        format: 'pdf',
        rawText: idx === 18 ? '第19份文档专属正文锚点_BATCH2_TOKEN' : '',
        rawTextLoaded: idx === 18,
        analysis: {
          ...makeRawCourseMaterial({}).analysis,
          summary: `第 ${idx + 1} 份摘要`,
          outline: [],
          keyPoints: [],
          formulas: [],
          pitfalls: [],
          glossary: [],
          tags: [],
        },
      })
    );
    const tree = buildMaterialsDirectoryTree(many, {
      query: 'BATCH2_TOKEN',
      lang: 'zh',
    });
    expect(tree.totalInputFiles).toBe(20);
    expect(tree.unloadedBodyCount).toBe(19);
    expect(tree.matchedFiles).toBe(1);
    expect(tree.sections[0].folders[0].items[0].record.id).toBe('mat_bulk_19');
    expect(tree.sections[0].folders[0].items[0].hits.some((h) => h.kind === 'body')).toBe(true);
  });
});
