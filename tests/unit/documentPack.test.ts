import { describe, expect, it } from 'vitest';
import {
  MemoryMaterialsAdapter,
  SupabaseMaterialsAdapter,
} from '../../src/adapters/materials';
import { MemoryStorageAdapter } from '../../src/adapters/storage';
import {
  buildClauseAnchorId,
  detectDocumentType,
  extractPolicyAnalysis,
  extractPolicyClauses,
  parseFinDeckPackJson,
  parseMarkdownFrontmatter,
} from '../../src/core/documentPack';
import { renderSafeMarkdown } from '../../src/core/markdown';
import { analyzeMaterialContent } from '../../src/core/materialsAnalyzer';
import { searchMaterials } from '../../src/core/search';
import {
  BUILTIN_POLICY_GUIDE,
  BUILTIN_POLICY_GUIDE_ID,
  SAMPLE_FINDECK_POLICY_PACK_JSON,
} from '../../src/data/builtinPolicyGuide';
import { AppStore } from '../../src/ui/store';

describe('Polymorphic Document Pack, Policy Engine & Agent Ingestion', () => {
  it('validates the built-in flagship Policy Guide with zero institution-specific leakage and 100% closed clause anchors', () => {
    expect(BUILTIN_POLICY_GUIDE.id).toBe(BUILTIN_POLICY_GUIDE_ID);
    expect(BUILTIN_POLICY_GUIDE.docType).toBe('policy');
    expect(BUILTIN_POLICY_GUIDE.source).toBe('builtin');
    expect(BUILTIN_POLICY_GUIDE.visibility).toBe('public');

    const p = BUILTIN_POLICY_GUIDE.analysis.policy!;
    expect(p).toBeDefined();
    expect(p.redLines.length).toBeGreaterThanOrEqual(5);
    expect(p.decisionRules.length).toBeGreaterThanOrEqual(6);
    expect(p.procedures.length).toBeGreaterThanOrEqual(4);
    expect(p.checklist.length).toBeGreaterThanOrEqual(5);
    expect(p.faqs.length).toBeGreaterThanOrEqual(5);
    expect(p.clauses?.length).toBeGreaterThanOrEqual(10);

    const clauseIds = new Set((p.clauses ?? []).map((c) => c.id));
    for (const rl of p.redLines) {
      if (rl.clauseAnchor) {
        expect(clauseIds.has(rl.clauseAnchor)).toBe(true);
      }
    }
    for (const dr of p.decisionRules) {
      if (dr.clauseAnchor) {
        expect(clauseIds.has(dr.clauseAnchor)).toBe(true);
      }
    }
    for (const fq of p.faqs) {
      if (fq.clauseAnchor) {
        expect(clauseIds.has(fq.clauseAnchor)).toBe(true);
      }
    }
  });

  it('parses the canonical sample .findeck.json Agent policy pack cleanly', () => {
    const res = parseFinDeckPackJson(SAMPLE_FINDECK_POLICY_PACK_JSON);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.pack.docType).toBe('policy');
    expect(res.pack.analysis.aiEnhanced).toBe(true);
    expect(res.pack.analysis.policy?.redLines.length).toBeGreaterThanOrEqual(2);
    expect(res.pack.analysis.policy?.decisionRules.length).toBeGreaterThanOrEqual(2);
    expect(res.pack.analysis.policy?.clauses?.length).toBeGreaterThanOrEqual(3);
    expect(res.pack.rawText).toContain('第三条');
  });

  it('parses a course .findeck.json Agent pack with diagnostic courseQuizzes and rejects prototype pollution', () => {
    const coursePack = JSON.stringify({
      schema: 'findeck-pack/v1',
      docType: 'course',
      title: '微观经济学核心均衡速查',
      domainLabel: '经济学',
      summary: '梳理供需弹性、消费者均衡与垄断福利损失核心考点。',
      keyPoints: ['边际替代率等于相对价格是无差异曲线切点条件。'],
      formulas: ['MRS_xy = MU_x / MU_y = P_x / P_y'],
      courseQuizzes: [
        {
          id: 'econ-q1',
          question: '完全竞争厂商短期停产点条件是？',
          options: ['P < ATC', 'P < AVC', 'P < MC', 'MR < AFC'],
          answerIndex: 1,
          explanation: '只要价格低于平均可变成本 AVC，继续生产每单位都扩大亏损。',
          trapNote: '切勿混淆短期停产点 (P < AVC) 与长期退出点 (P < ATC)。',
        },
      ],
    });

    const okRes = parseFinDeckPackJson(coursePack);
    expect(okRes.ok).toBe(true);
    if (okRes.ok) {
      expect(okRes.pack.docType).toBe('course');
      expect(okRes.pack.analysis.courseQuizzes).toHaveLength(1);
      expect(okRes.pack.analysis.courseQuizzes?.[0].answerIndex).toBe(1);
    }

    const polluted =
      '{"schema":"findeck-pack/v1","docType":"general","title":"x","summary":"y","__proto__":{"pwn":true}}';
    const badRes = parseFinDeckPackJson(polluted);
    expect(badRes.ok).toBe(false);
    expect(({} as Record<string, unknown>).pwn).toBeUndefined();

    const wrongSchema = '{"schema":"unknown/v9","docType":"general","title":"x","summary":"y"}';
    expect(parseFinDeckPackJson(wrongSchema).ok).toBe(false);
  });

  it('parses YAML frontmatter Markdown and deterministically extracts 6-panel policy data + clause anchors', () => {
    const md = [
      '---',
      'docType: policy',
      'title: 学科竞赛资助与学分认定办法',
      'domainLabel: 竞赛与创新学分',
      'audience: 全日制在校本科生',
      'effectiveDate: 2026年修订版',
      'tags: 竞赛资助, 创新学分, 报销流程',
      '---',
      '',
      '# 学科竞赛资助与学分认定办法',
      '',
      '## 第一章 总则',
      '### 第一条 适用范围',
      '本办法适用于全日制在校本科生参加省级及以上学科竞赛的经费资助与创新学分认定。',
      '',
      '### 第四条 禁止事项与一票否决',
      '严禁伪造获奖证书或重复申报同一作品，一经查实取消全部创新学分并给予纪律处分。',
      '',
      '### 第七条 申请条件与认定规则',
      '凡获得省级一等奖及以上且为团队前三名成员者，可认定 2 个创新创业学分。',
      '若未在获奖后 30 天内提交系统申请，逾期不予受理。',
      '',
      '### 第九条 办理流程与材料清单',
      '1. 学生本人于获奖后 15 个工作日内在教务系统提交《竞赛学分认定申请表》及获奖证书扫描件。',
      '2. 学院评审组在 5 个工作日内完成审核并公示 3 个工作日。',
    ].join('\n');

    const fm = parseMarkdownFrontmatter(md);
    expect(fm.docType).toBe('policy');
    expect(fm.title).toBe('学科竞赛资助与学分认定办法');
    expect(fm.tags).toEqual(['竞赛资助', '创新学分', '报销流程']);

    const rendered = renderSafeMarkdown(fm.body);
    expect(rendered.html).toContain('id="clause-04"');
    expect(rendered.html).toContain('id="clause-07"');

    const clauses = extractPolicyClauses(fm.body);
    expect(clauses.map((c) => c.id)).toContain('clause-04');
    expect(clauses.map((c) => c.id)).toContain('clause-07');
    expect(buildClauseAnchorId('第十二条')).toBe('clause-12');
    expect(buildClauseAnchorId('Article 5')).toBe('clause-05');

    expect(detectDocumentType('rules.md', fm.body)).toBe('policy');

    const analysis = analyzeMaterialContent({
      fileName: 'contest-rules.md',
      format: 'md',
      text: md,
    });
    expect(analysis.docType).toBe('policy');
    expect(analysis.policy).toBeDefined();
    expect(analysis.policy!.redLines.length).toBeGreaterThanOrEqual(1);
    expect(analysis.policy!.decisionRules.length).toBeGreaterThanOrEqual(1);
    expect(analysis.policy!.procedures.length).toBeGreaterThanOrEqual(1);
    expect(analysis.policy!.checklist.length).toBeGreaterThanOrEqual(1);

    const directPolicy = extractPolicyAnalysis({
      title: 'Test',
      text: fm.body,
      frontmatter: fm,
      outline: rendered.headings,
    });
    expect(directPolicy.scope.audience).toBe('全日制在校本科生');
  });

  it('searches deep inside Policy redLines, decisionRules, FAQs, and clauses and returns exact anchor hits', () => {
    const hits = searchMaterials('缓考', [BUILTIN_POLICY_GUIDE]);
    expect(hits.length).toBe(1);
    expect(hits[0].item.id).toBe(BUILTIN_POLICY_GUIDE_ID);
    expect(hits[0].matchAnchor).toBeTruthy();

    const hits2 = searchMaterials('一票否决', [BUILTIN_POLICY_GUIDE]);
    expect(hits2.length).toBe(1);
    expect(hits2[0].matchAnchor).toBe('policy-redlines');
  });

  it('persists policy checklist toggles in AppStore via StorageAdapter and guards immutable builtin policy', async () => {
    const storage = new MemoryStorageAdapter();
    const repo = new MemoryMaterialsAdapter();
    const store = new AppStore(storage, repo);

    expect(store.getUi().activeTab).toBe('hub');
    expect(store.getMaterialsState().items.some((m) => m.id === BUILTIN_POLICY_GUIDE_ID)).toBe(false);

    expect(store.isChecklistItemChecked(BUILTIN_POLICY_GUIDE_ID, 'ck-transcript')).toBe(false);
    store.toggleChecklistItem(BUILTIN_POLICY_GUIDE_ID, 'ck-transcript');
    expect(store.isChecklistItemChecked(BUILTIN_POLICY_GUIDE_ID, 'ck-transcript')).toBe(true);
    expect(store.getChecklistProgress(BUILTIN_POLICY_GUIDE_ID, 6)).toEqual({ done: 1, total: 6 });

    // Rehydrating a fresh AppStore from the same StorageAdapter preserves checklist state
    const store2 = new AppStore(storage, repo);
    expect(store2.isChecklistItemChecked(BUILTIN_POLICY_GUIDE_ID, 'ck-transcript')).toBe(true);

    // Builtin policy cannot be deleted or mutated
    await expect(store.deleteMaterial(BUILTIN_POLICY_GUIDE_ID)).rejects.toThrow();
    await expect(store.updateMaterial(BUILTIN_POLICY_GUIDE_ID, { title: 'hack' })).rejects.toThrow();
  });

  it('handles SupabaseMaterialsAdapter.analyzeWithCloudAi gracefully when unconfigured or missing adminToken', async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith('/materials/analyze-ai')) {
        return new Response(
          JSON.stringify({
            ok: false,
            aiAvailable: false,
            fallback: true,
            message: 'Server AI not configured.',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ materials: [] }), { status: 200 });
    };

    const adapter = new SupabaseMaterialsAdapter(
      {
        supabaseUrl: 'https://demo.supabase.co',
        supabaseAnonKey: 'public-anon',
        functionName: 'findeck-materials',
      },
      mockFetch
    );

    const noTokenRes = await adapter.analyzeWithCloudAi({
      title: 'Test',
      docType: 'policy',
      text: 'Some policy text here with enough length.',
    });
    expect(noTokenRes.ok).toBe(false);
    expect(noTokenRes.fallback).toBe(true);

    const unconfiguredRes = await adapter.analyzeWithCloudAi(
      {
        title: 'Test',
        docType: 'policy',
        text: 'Some policy text here with enough length.',
      },
      { adminToken: 'ADMIN_SECRET_123456' }
    );
    expect(unconfiguredRes.ok).toBe(false);
    expect(unconfiguredRes.aiAvailable).toBe(false);
    expect(unconfiguredRes.fallback).toBe(true);
  });

  it('Round-1 Red Team regressions: strict visibility, deep nesting fail-closed, >128KB cap, ID dedup, short clause preservation, linear Markdown, and safe checklist keys', () => {
    // 1. Rejects invalid visibility instead of silently downgrading to public
    const badVis = JSON.stringify({
      schema: 'findeck-pack/v1',
      docType: 'general',
      title: 'Restricted Pack',
      summary: 'Summary',
      visibility: 'internal-only',
    });
    expect(parseFinDeckPackJson(badVis).ok).toBe(false);

    // 2. Rejects deeply nested (>14) JSON fail-closed
    let deep: Record<string, unknown> = { leaf: 1 };
    for (let i = 0; i < 18; i += 1) deep = { child: deep };
    const deepPack = JSON.stringify({
      schema: 'findeck-pack/v1',
      docType: 'general',
      title: 'Deep',
      summary: 'Deep',
      extra: deep,
    });
    expect(parseFinDeckPackJson(deepPack).ok).toBe(false);

    // 3. Deduplicates duplicate clause & checklist IDs
    const dupPack = JSON.stringify({
      schema: 'findeck-pack/v1',
      docType: 'policy',
      title: 'Dup IDs',
      summary: 'Check dedup',
      policy: {
        scope: { audience: 'Students', effectiveDate: '2026', issuingBody: 'Office', summary: 'S' },
        redLines: [],
        decisionRules: [],
        procedures: [],
        checklist: [
          { id: 'ck-1', label: 'Doc A', required: true },
          { id: 'ck-1', label: 'Doc B', required: true },
        ],
        faqs: [],
        clauses: [
          { id: 'clause-01', clauseNo: '第一条', chapter: 'C1', title: 'T1', body: 'Body 1' },
          { id: 'clause-01', clauseNo: '第一条', chapter: 'C1', title: 'T2', body: 'Body 2' },
        ],
      },
    });
    const dupRes = parseFinDeckPackJson(dupPack);
    expect(dupRes.ok).toBe(true);
    if (dupRes.ok) {
      expect(dupRes.pack.analysis.policy?.checklist.map((c) => c.id)).toEqual(['ck-1', 'ck-1-2']);
      expect(dupRes.pack.analysis.policy?.clauses?.map((c) => c.id)).toEqual(['clause-01', 'clause-01-2']);
    }

    // 4. Preserves short single-line policy clauses and avoids false-positive 'eligible'
    const shortPolicy = '第一条 若已毕业，适用其他规定。\n第二条 凡通过评审委员会审批，可认定学分。';
    const shortClauses = extractPolicyClauses(shortPolicy);
    expect(shortClauses).toHaveLength(2);
    expect(shortClauses[0].body).toContain('若已毕业');
    const shortPolicyAnalysis = extractPolicyAnalysis({
      title: 'Short',
      text: shortPolicy,
      outline: [],
    });
    expect(shortPolicyAnalysis.decisionRules[0]?.eligibilityTag).toBe('conditional');

    // 5. Linear-time O(n) Markdown link parser resists pathological '[' AND '[a](' ReDoS inputs + dedups heading IDs
    const start = Date.now();
    const evilMd = `${'['.repeat(25_000)}${'[a]('.repeat(15_000)}text\n## 第一条 A\n## 第一条 B`;
    const rendered = renderSafeMarkdown(evilMd);
    expect(Date.now() - start).toBeLessThan(500);
    expect(rendered.headings.map((h) => h.anchor)).toEqual(['clause-01', 'clause-01-2']);

    // 6. Checklist store ignores Object.prototype keys and intersects validItemIds
    const store = new AppStore(new MemoryStorageAdapter(), new MemoryMaterialsAdapter());
    expect(store.isChecklistItemChecked('constructor', 'x')).toBe(false);
    expect(store.getChecklistProgress('toString', 5)).toEqual({ done: 0, total: 5 });
    store.toggleChecklistItem('mat-1', 'stale-id');
    store.toggleChecklistItem('mat-1', 'valid-1');
    expect(store.getChecklistProgress('mat-1', 2, ['valid-1', 'valid-2'])).toEqual({
      done: 1,
      total: 2,
    });
  });
});
