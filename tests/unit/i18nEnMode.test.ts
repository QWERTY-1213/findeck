import { describe, expect, it } from 'vitest';
import { validateCloudConfig } from '../../src/adapters/cloudConfig';
import {
  BUILTIN_POLICY_CATALOG,
  formatLocalizedDomainLabel,
  isChineseDominantMaterial,
  isEquivalentBuiltinPolicyGroup,
  localizeCatalogGroup,
  localizeGeneratedBoilerplate,
  matchesCatalogFilter,
} from '../../src/core/catalog';
import { extractPolicyAnalysis } from '../../src/core/documentPack';
import { renderSafeMarkdown } from '../../src/core/markdown';
import { analyzeMaterialContent } from '../../src/core/materialsAnalyzer';
import { buildStandaloneOriginalHtml } from '../../src/core/originalHtmlView';
import { filterHubDirectory, searchCurriculum } from '../../src/core/search';
import {
  BUILTIN_POLICY_GUIDE_ID,
  BUILTIN_POLICY_GUIDE_STUB,
  BUILTIN_POLICY_GUIDE_STUB_EN,
  getBuiltinPolicyGuideStub,
  loadBuiltinPolicyGuide,
  loadSamplePolicyPackJson,
} from '../../src/data/builtinCatalogIndex';
import { BUILTIN_POLICY_GUIDE } from '../../src/data/builtinPolicyGuide';
import {
  BUILTIN_POLICY_GUIDE_EN,
  SAMPLE_FINDECK_POLICY_PACK_JSON_EN,
} from '../../src/data/builtinPolicyGuideEn';
import { SAMPLE_COURSE_PACK_V2_OBJ } from '../../src/data/coursePackTemplates';
import { COURSES, loadAllCourseCorpora } from '../../src/data/courses/registry';
import { FLASHCARDS } from '../../src/data/flashcards';
import { KNOWLEDGE_POINTS } from '../../src/data/knowledgePoints';
import type { MaterialRecord } from '../../src/data/materialsTypes';
import { QUIZZES } from '../../src/data/quizzes';
import type { StorageAdapter } from '../../src/data/types';
import { localizeDualMessage, localizeErrorMessage } from '../../src/ui/dom';
import { AppStore } from '../../src/ui/store';

const CJK_RE = /[\p{Script=Han}\u3000-\u303f\ufe30-\ufe4f\uff01-\uff0f\uff1a-\uff20\uff3b-\uff40\uff5b-\uff65]/u;

function makeMemoryStorage(): StorageAdapter {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
      return true;
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

describe('EN-Mode Localization Parity & Zero-CJK Leak Guardrails', () => {
  it('keeps EN built-in policy guide & stub 100% ID-aligned with ZH and free of CJK leaks', async () => {
    expect(BUILTIN_POLICY_GUIDE_EN.id).toBe(BUILTIN_POLICY_GUIDE_ID);
    expect(BUILTIN_POLICY_GUIDE_STUB_EN.id).toBe(BUILTIN_POLICY_GUIDE_ID);
    expect(getBuiltinPolicyGuideStub('en').title).toBe(BUILTIN_POLICY_GUIDE_EN.title);
    expect(getBuiltinPolicyGuideStub('zh').title).toBe(BUILTIN_POLICY_GUIDE_STUB.title);

    const zhP = BUILTIN_POLICY_GUIDE.analysis.policy!;
    const enP = BUILTIN_POLICY_GUIDE_EN.analysis.policy!;
    const stubEnP = BUILTIN_POLICY_GUIDE_STUB_EN.analysis.policy!;

    expect(enP.clauses?.map((c) => c.id)).toEqual(zhP.clauses?.map((c) => c.id));
    // Slim policy stubs defer heavy clause arrays until lazy load while keeping outline anchors 100% aligned
    expect(BUILTIN_POLICY_GUIDE_STUB_EN.rawTextLoaded).toBe(false);
    expect(stubEnP.clauses).toEqual([]);
    expect(BUILTIN_POLICY_GUIDE_STUB_EN.analysis.outline.map((o) => o.anchor)).toEqual(
      BUILTIN_POLICY_GUIDE_STUB.analysis.outline.map((o) => o.anchor)
    );
    const fullClauseIdSet = new Set((zhP.clauses ?? []).map((c) => c.id));
    for (const item of BUILTIN_POLICY_GUIDE_STUB_EN.analysis.outline) {
      expect(fullClauseIdSet.has(item.anchor)).toBe(true);
    }
    expect(enP.redLines.map((r) => r.id)).toEqual(zhP.redLines.map((r) => r.id));
    expect(enP.decisionRules.map((d) => d.id)).toEqual(zhP.decisionRules.map((d) => d.id));
    expect(enP.procedures.map((p) => p.step)).toEqual(zhP.procedures.map((p) => p.step));
    expect(enP.checklist.map((c) => c.id)).toEqual(zhP.checklist.map((c) => c.id));
    expect(enP.faqs.map((f) => f.id)).toEqual(zhP.faqs.map((f) => f.id));

    // Verify EN policy stub and full guide (excluding intentional glossary termZh) have zero CJK
    const enWithoutGlossaryTermZh = {
      ...BUILTIN_POLICY_GUIDE_EN,
      analysis: {
        ...BUILTIN_POLICY_GUIDE_EN.analysis,
        glossary: BUILTIN_POLICY_GUIDE_EN.analysis.glossary.map((g) => ({
          termEn: g.termEn,
          definition: g.definition,
        })),
      },
    };
    expect(JSON.stringify(BUILTIN_POLICY_GUIDE_STUB_EN)).not.toMatch(CJK_RE);
    expect(JSON.stringify(enWithoutGlossaryTermZh)).not.toMatch(CJK_RE);
    expect(SAMPLE_FINDECK_POLICY_PACK_JSON_EN).not.toMatch(CJK_RE);

    // Verify rendered EN markdown produces every clause-NN anchor needed for deep jumps
    const rendered = renderSafeMarkdown(BUILTIN_POLICY_GUIDE_EN.rawText);
    for (const cl of enP.clauses ?? []) {
      expect(rendered.html).toContain(`id="${cl.id}"`);
    }

    const loadedEn = await loadBuiltinPolicyGuide('en');
    expect(loadedEn.title).toBe(BUILTIN_POLICY_GUIDE_EN.title);
    const sampleEn = await loadSamplePolicyPackJson('en');
    expect(() => JSON.parse(sampleEn)).not.toThrow();
    expect(sampleEn).not.toMatch(CJK_RE);
  });

  it('provides CJK-free EN formulas across all 12 built-in knowledge points and indexes them in search', () => {
    for (const kp of KNOWLEDGE_POINTS) {
      const enFormula = kp.formulaEn ?? kp.formula;
      expect(enFormula.trim().length).toBeGreaterThan(0);
      expect(enFormula, `${kp.id} EN formula must not contain CJK`).not.toMatch(CJK_RE);
    }

    const hits = searchCurriculum('Left Overpriced', {
      knowledgePoints: KNOWLEDGE_POINTS,
      flashcards: FLASHCARDS,
      quizzes: QUIZZES,
    });
    expect(hits.knowledgePoints.some((h) => h.item.id === 'kp-m4-1')).toBe(true);
  });

  it('localizes canonical domainLabel, handles built-in policy group equivalence, and flags Chinese-only user uploads', () => {
    const zhPolicyLabel = formatLocalizedDomainLabel(BUILTIN_POLICY_GUIDE, 'en');
    expect(zhPolicyLabel).toBe('Academics · Academic Status & Merit');
    expect(formatLocalizedDomainLabel(BUILTIN_POLICY_GUIDE, 'zh')).toBe('学籍教务 · 学籍与评优');

    const userAwardDoc: MaterialRecord = {
      ...BUILTIN_POLICY_GUIDE,
      id: 'user-cn-1',
      title: '国家奖学金评选细则',
      source: 'local',
      analysis: {
        ...BUILTIN_POLICY_GUIDE.analysis,
        catalogSection: 'awards',
        catalogGroup: '国家奖学金',
        domainLabel: '奖助评优 · 国家奖学金',
      },
    };
    expect(formatLocalizedDomainLabel(userAwardDoc, 'en')).toBe('Awards · 国家奖学金');
    expect(isChineseDominantMaterial(BUILTIN_POLICY_GUIDE)).toBe(false);
    expect(isChineseDominantMaterial(userAwardDoc)).toBe(true);

    const userEnDoc: MaterialRecord = {
      ...BUILTIN_POLICY_GUIDE_EN,
      id: 'user-en-1',
      source: 'local',
    };
    expect(isChineseDominantMaterial(userEnDoc)).toBe(false);

    expect(
      isEquivalentBuiltinPolicyGroup(BUILTIN_POLICY_CATALOG.groupZh, BUILTIN_POLICY_CATALOG.groupEn)
    ).toBe(true);
    expect(
      matchesCatalogFilter(
        { section: 'academics', group: BUILTIN_POLICY_CATALOG.groupEn },
        'public',
        'academics',
        BUILTIN_POLICY_CATALOG.groupZh
      )
    ).toBe(true);
  });

  it('localizes standalone original HTML chrome and bilingual error messages cleanly for EN mode', () => {
    const enHtml = buildStandaloneOriginalHtml({
      title: 'Sample Doc',
      fileName: 'sample.md',
      formatLabel: 'MARKDOWN ORIGINAL',
      bodyHtml: '<p>Hello world</p>',
      lang: 'en',
    });
    expect(enHtml).toContain('<html lang="en">');
    expect(enHtml).toContain('FinDeck Content View (Press Ctrl+F to search)');
    expect(enHtml).not.toMatch(CJK_RE);

    const badConfigs = [
      { supabaseUrl: '', supabaseAnonKey: '' },
      { supabaseUrl: 'http://evil.example.com', supabaseAnonKey: 'pub-key' },
      { supabaseUrl: 'https://demo.supabase.co', supabaseAnonKey: 'sb_secret_fake1234567890' },
      { supabaseUrl: 'https://demo.supabase.co', supabaseAnonKey: 'bad key with spaces' },
      { supabaseUrl: 'https://demo.supabase.co', supabaseAnonKey: 'pub', functionName: 'bad name!' },
    ];
    for (const cfg of badConfigs) {
      const res = validateCloudConfig(cfg);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        const enMsg = localizeDualMessage('en', res.error);
        const zhMsg = localizeDualMessage('zh', res.error);
        expect(enMsg).not.toMatch(CJK_RE);
        expect(zhMsg).toMatch(CJK_RE);
      }
    }

    expect(localizeErrorMessage('en', new Error('失败。 / Operation failed.'), '默认', 'Fallback')).toBe(
      'Operation failed.'
    );
    expect(localizeErrorMessage('en', null, '默认', 'Fallback')).toBe('Fallback');
    // Internal " / " inside Chinese half must not truncate ZH or leak CJK into EN
    const multiSlash =
      '暂仅支持 .findeck.json / Word (.docx/.doc) / PPT (.pptx/.ppt) / .pdf 格式。 / Unsupported format.';
    expect(localizeDualMessage('en', multiSlash)).toBe('Unsupported format.');
    expect(localizeDualMessage('zh', multiSlash)).toBe(
      '暂仅支持 .findeck.json / Word (.docx/.doc) / PPT (.pptx/.ppt) / .pdf 格式。'
    );
    // Multi-line warnings localize line-by-line
    const multiLine = '第一条警告。 / First warning.\n第二条警告。 / Second warning.';
    expect(localizeDualMessage('en', multiLine)).toBe('First warning.\nSecond warning.');
    expect(localizeDualMessage('zh', multiLine)).toBe('第一条警告。\n第二条警告。');
    // Non-bilingual strings stay untouched
    expect(localizeDualMessage('en', 'Plain English / Path')).toBe('Plain English / Path');
    expect(localizeDualMessage('en', '选项 A / B')).toBe('选项 A / B');
    // Non-sentence-boundary slashes (paths / user content) must never be truncated
    expect(localizeDualMessage('en', '无效路径 / docs / Error details')).toBe(
      '无效路径 / docs / Error details'
    );
    // Ambiguous nested messages stay untouched (never mis-truncate rather than guess)
    expect(localizeDualMessage('en', '错误。 / 中文细节 / Actual English message.')).toBe(
      '错误。 / 中文细节 / Actual English message.'
    );
    // Adversarial long input stays linear and untouched
    const evil = `中文${' / a'.repeat(50_000)}`;
    const t0 = Date.now();
    expect(localizeDualMessage('en', evil)).toBe(evil);
    expect(Date.now() - t0).toBeLessThan(200);
  });

  it('switches AppStore built-in policy guide and active group filter seamlessly on setLang("en")', async () => {
    const store = new AppStore(makeMemoryStorage());
    store.setHubCatalogScope('academics', BUILTIN_POLICY_CATALOG.groupZh);
    expect(store.getAllCatalogMaterials()[0].title).toBe(BUILTIN_POLICY_GUIDE_STUB.title);

    store.setLang('en');
    expect(store.getUi().hubGroupFilter).toBe(BUILTIN_POLICY_CATALOG.groupEn);
    expect(store.getAllCatalogMaterials()[0].title).toBe(BUILTIN_POLICY_GUIDE_EN.title);

    const fullEn = await store.ensureFullPolicyGuideLoaded();
    expect(fullEn.rawTextLoaded).toBe(true);
    expect(fullEn.title).toBe(BUILTIN_POLICY_GUIDE_EN.title);
    expect(store.getAllCatalogMaterials()[0].rawText).not.toMatch(CJK_RE);
  });

  it('ships complete CJK-free EN corpora across all 3 built-in courses (FRM, Acct, Marx) and Sample Course Pack', async () => {
    const corpora = await loadAllCourseCorpora();
    for (let i = 0; i < COURSES.length; i += 1) {
      const meta = COURSES[i];
      const corpus = corpora[i];
      expect(meta.bilingual, `${meta.id} must be bilingual`).toBe(true);
      expect(meta.titleEn).not.toMatch(CJK_RE);
      expect(meta.groupEn).not.toMatch(CJK_RE);
      for (const m of meta.modules) {
        expect(m.titleEn).not.toMatch(CJK_RE);
        expect(m.summaryEn).not.toMatch(CJK_RE);
      }
      for (const s of meta.spine) {
        expect(s.titleEn).not.toMatch(CJK_RE);
        expect(s.subtitleEn).not.toMatch(CJK_RE);
      }
      for (const kp of corpus.knowledgePoints) {
        expect(kp.anchorEn ?? kp.anchor, `${kp.id} anchorEn`).not.toMatch(CJK_RE);
        expect(kp.modLabelEn, `${kp.id} modLabelEn`).not.toMatch(CJK_RE);
        expect(kp.titleEn, `${kp.id} titleEn`).not.toMatch(CJK_RE);
        expect(kp.essenceEn.trim().length, `${kp.id} essenceEn`).toBeGreaterThan(0);
        expect(kp.essenceEn, `${kp.id} essenceEn CJK`).not.toMatch(CJK_RE);
        expect(kp.headersEn.length, `${kp.id} headersEn len`).toBe(kp.headersZh.length);
        for (const h of kp.headersEn) expect(h, `${kp.id} headerEn`).not.toMatch(CJK_RE);
        for (const row of kp.rows) {
          expect(row.en.length, `${kp.id} row.en len`).toBe(row.zh.length);
          for (const cell of row.en) {
            expect(cell.trim().length).toBeGreaterThan(0);
            expect(cell, `${kp.id} row cell`).not.toMatch(CJK_RE);
          }
        }
        expect(kp.formulaEn ?? kp.formula, `${kp.id} formulaEn`).not.toMatch(CJK_RE);
        expect(kp.pitfallEn.trim().length, `${kp.id} pitfallEn`).toBeGreaterThan(0);
        expect(kp.pitfallEn, `${kp.id} pitfallEn CJK`).not.toMatch(CJK_RE);
        if (kp.figure) {
          expect(kp.figure.titleEn ?? '', `${kp.id} fig.titleEn`).toBeTruthy();
          expect(kp.figure.titleEn ?? '').not.toMatch(CJK_RE);
          expect(kp.figure.nodesEn?.length ?? 0, `${kp.id} fig.nodesEn`).toBe(kp.figure.nodesZh.length);
          for (const n of kp.figure.nodesEn ?? []) expect(n).not.toMatch(CJK_RE);
          if (kp.figure.captionZh) {
            expect(kp.figure.captionEn ?? '').toBeTruthy();
            expect(kp.figure.captionEn ?? '').not.toMatch(CJK_RE);
          }
        }
      }
      for (const c of corpus.flashcards) {
        expect(c.qEn.trim().length, `${c.id} qEn`).toBeGreaterThan(0);
        expect(c.qEn).not.toMatch(CJK_RE);
        expect(c.aEn.trim().length, `${c.id} aEn`).toBeGreaterThan(0);
        expect(c.aEn).not.toMatch(CJK_RE);
        if (c.takeawaysZh?.length) {
          expect(c.takeawaysEn?.length).toBe(c.takeawaysZh.length);
          for (const t of c.takeawaysEn ?? []) expect(t).not.toMatch(CJK_RE);
        }
        if (c.formula) {
          expect(c.formulaEn ?? c.formula, `${c.id} formulaEn`).not.toMatch(CJK_RE);
        }
      }
      for (const q of corpus.quizzes) {
        expect(q.topicEn.trim().length, `${q.id} topicEn`).toBeGreaterThan(0);
        expect(q.topicEn).not.toMatch(CJK_RE);
        expect(q.qEn.trim().length, `${q.id} qEn`).toBeGreaterThan(0);
        expect(q.qEn).not.toMatch(CJK_RE);
        expect(q.optsEn).toHaveLength(4);
        for (const o of q.optsEn) {
          expect(o.trim().length).toBeGreaterThan(0);
          expect(o).not.toMatch(CJK_RE);
        }
        expect(q.expEn.trim().length, `${q.id} expEn`).toBeGreaterThan(0);
        expect(q.expEn).not.toMatch(CJK_RE);
        expect(q.trapNotesEn.trim().length, `${q.id} trapNotesEn`).toBeGreaterThan(0);
        expect(q.trapNotesEn).not.toMatch(CJK_RE);
      }
    }

    // Canonical sample course pack is also bilingual and CJK-free across all EN fields
    expect(SAMPLE_COURSE_PACK_V2_OBJ.bilingual).toBe(true);
    expect(SAMPLE_COURSE_PACK_V2_OBJ.titleEn).not.toMatch(CJK_RE);
    expect(SAMPLE_COURSE_PACK_V2_OBJ.groupEn).not.toMatch(CJK_RE);
    expect(SAMPLE_COURSE_PACK_V2_OBJ.summaryEn ?? '').toBeTruthy();
    expect(SAMPLE_COURSE_PACK_V2_OBJ.summaryEn ?? '').not.toMatch(CJK_RE);
    for (const m of SAMPLE_COURSE_PACK_V2_OBJ.modules) {
      expect(m.titleEn).not.toMatch(CJK_RE);
      expect(m.summaryEn).not.toMatch(CJK_RE);
    }
    for (const s of SAMPLE_COURSE_PACK_V2_OBJ.spine) {
      expect(s.titleEn).not.toMatch(CJK_RE);
      expect(s.subtitleEn).not.toMatch(CJK_RE);
    }
    for (const kp of SAMPLE_COURSE_PACK_V2_OBJ.knowledgePoints) {
      expect(kp.modLabelEn).not.toMatch(CJK_RE);
      expect(kp.titleEn).not.toMatch(CJK_RE);
      expect(kp.anchorEn ?? kp.anchor).not.toMatch(CJK_RE);
      expect(kp.essenceEn).not.toMatch(CJK_RE);
      for (const h of kp.headersEn) expect(h).not.toMatch(CJK_RE);
      for (const r of kp.rows) for (const cell of r.en) expect(cell).not.toMatch(CJK_RE);
      expect(kp.formulaEn ?? kp.formula).not.toMatch(CJK_RE);
      expect(kp.pitfallEn).not.toMatch(CJK_RE);
      if (kp.figure) {
        expect(kp.figure.titleEn ?? '').not.toMatch(CJK_RE);
        for (const n of kp.figure.nodesEn ?? []) expect(n).not.toMatch(CJK_RE);
        expect(kp.figure.captionEn ?? '').not.toMatch(CJK_RE);
      }
    }
    for (const c of SAMPLE_COURSE_PACK_V2_OBJ.flashcards) {
      expect(c.qEn).not.toMatch(CJK_RE);
      expect(c.aEn).not.toMatch(CJK_RE);
      for (const t of c.takeawaysEn ?? []) expect(t).not.toMatch(CJK_RE);
      expect(c.formulaEn ?? c.formula ?? '').not.toMatch(CJK_RE);
    }
    for (const q of SAMPLE_COURSE_PACK_V2_OBJ.quizzes) {
      expect(q.topicEn).not.toMatch(CJK_RE);
      expect(q.qEn).not.toMatch(CJK_RE);
      for (const o of q.optsEn) expect(o).not.toMatch(CJK_RE);
      expect(q.expEn).not.toMatch(CJK_RE);
      expect(q.trapNotesEn).not.toMatch(CJK_RE);
    }
  });

  it('localizes catalog groups, cloud HTTP errors, EN analyzer fallbacks, and Hub search snippet prefixes cleanly', () => {
    expect(localizeCatalogGroup('course', '会计学原理', 'en')).toBe('Principles of Accounting');
    expect(localizeCatalogGroup('course', '马克思主义基本原理', 'en')).toBe('Basic Principles of Marxism');
    expect(localizeCatalogGroup('academics', '学籍与评优', 'en')).toBe('Academic Status & Merit');

    // Cloud HTTP error format splits cleanly at Chinese period + " / "
    expect(
      localizeDualMessage('en', '云端请求失败（HTTP 502）。 / Cloud request failed (HTTP 502).')
    ).toBe('Cloud request failed (HTTP 502).');

    // EN-mode local analyzer & policy extractor emit zero CJK defaults
    const analyzed = analyzeMaterialContent({
      fileName: 'lab-rules.md',
      format: 'md',
      text: '# Safety Policy\nArticle 1 Students must wear goggles before entering the lab.\nIf goggles are missing, entry is denied.',
      lang: 'en',
    });
    expect(analyzed.summary).not.toMatch(CJK_RE);
    for (const d of analyzed.flashcardDrafts) {
      expect(d.q).not.toMatch(CJK_RE);
    }
    const pol = extractPolicyAnalysis({
      title: 'Lab Safety',
      text: 'Article 1 Students must not bring food into the lab.',
      outline: [],
      lang: 'en',
    });
    expect(pol.scope.audience).not.toMatch(CJK_RE);
    expect(pol.scope.effectiveDate).not.toMatch(CJK_RE);
    expect(pol.scope.issuingBody).not.toMatch(CJK_RE);
    for (const rl of pol.redLines) expect(rl.consequence).not.toMatch(CJK_RE);
    for (const fq of pol.faqs) expect(fq.question).not.toMatch(CJK_RE);

    // EN-mode Hub search snippet prefixes stay English even when a custom uploaded course has empty *En fields
    const zhOnlyCourseSearch = filterHubDirectory(
      '特殊词条',
      {
        courses: [
          {
            id: 'dyn:test',
            metaText: '测试课',
            modules: [{ id: 'm1', code: 'M1', titleZh: '模块一', titleEn: 'M1', summaryZh: '', summaryEn: '' }],
            knowledgePoints: [],
            flashcards: [
              { id: 't-c01', kpId: 'kp-t-m1-1', mod: 'm1', qZh: '特殊词条闪卡问题', qEn: '', aZh: '答案', aEn: '' },
            ],
            quizzes: [
              {
                id: 't-q01',
                kpId: 'kp-t-m1-1',
                mod: 'm1',
                topicZh: '特殊词条专题',
                topicEn: '',
                qZh: '特殊词条题目',
                qEn: '',
                optsZh: ['1', '2', '3', '4'],
                optsEn: ['', '', '', ''],
                ans: 0,
                expZh: '解析',
                expEn: '',
                trapNotesZh: '排雷',
                trapNotesEn: '',
              },
            ],
          },
        ],
        materials: [],
      },
      'en'
    );
    expect(zhOnlyCourseSearch.courses['dyn:test'].snippets.some((s) => s.label.startsWith('Card · '))).toBe(true);
    expect(zhOnlyCourseSearch.courses['dyn:test'].snippets.some((s) => s.label.startsWith('Quiz · '))).toBe(true);
  });

  it('dynamically localizes persisted FinDeck-generated boilerplate bidirectionally (ZH <-> EN) without touching user prose', () => {
    const zhAnalyzed = analyzeMaterialContent({
      fileName: 'campus-policy.md',
      format: 'md',
      text: '# Campus Policy\nArticle 1 Students must not share lab badges.\nIf a badge is shared, access is revoked.',
      lang: 'zh',
    });
    const zhPol = extractPolicyAnalysis({
      title: 'Campus Policy',
      text: 'Article 1 Students must not share lab badges.\nIf a badge is shared, access is revoked.',
      outline: [],
      lang: 'zh',
    });

    // Persisted ZH-generated defaults localize cleanly to EN at render time
    expect(localizeGeneratedBoilerplate(zhPol.scope.audience, 'en')).not.toMatch(CJK_RE);
    expect(localizeGeneratedBoilerplate(zhPol.scope.effectiveDate, 'en')).not.toMatch(CJK_RE);
    expect(localizeGeneratedBoilerplate(zhPol.scope.issuingBody, 'en')).not.toMatch(CJK_RE);
    for (const rl of zhPol.redLines) {
      expect(localizeGeneratedBoilerplate(rl.consequence, 'en')).not.toMatch(CJK_RE);
      expect(localizeGeneratedBoilerplate(rl.clauseRef, 'en')).not.toMatch(CJK_RE);
    }
    for (const dr of zhPol.decisionRules) {
      expect(localizeGeneratedBoilerplate(dr.scenario, 'en')).not.toMatch(CJK_RE);
    }
    for (const fq of zhPol.faqs) {
      expect(localizeGeneratedBoilerplate(fq.question, 'en')).not.toMatch(CJK_RE);
    }
    for (const fc of zhAnalyzed.flashcardDrafts) {
      expect(localizeGeneratedBoilerplate(fc.q, 'en')).not.toMatch(CJK_RE);
    }

    // Legacy bilingual glossary flashcard draft extracts English term with zero CJK leak
    expect(localizeGeneratedBoilerplate('解释术语：资产（Assets）', 'en')).toBe(
      'Define term: Assets'
    );
    expect(localizeGeneratedBoilerplate('解释术语：资产（Assets）', 'en')).not.toMatch(CJK_RE);

    // Reverse round-trip: unmistakably FinDeck-generated long EN sentences flip back to ZH,
    // while short user-authored English labels ("Student", "Step 1", "Related Clause") stay untouched!
    const enPol = extractPolicyAnalysis({
      title: 'Campus Policy',
      text: 'Article 1 Students must not share lab badges.',
      outline: [],
      lang: 'en',
    });
    expect(localizeGeneratedBoilerplate(enPol.scope.audience, 'zh')).toContain('未在正文中自动识别');
    expect(localizeGeneratedBoilerplate(enPol.scope.effectiveDate, 'zh')).toContain('生效条款');
    expect(localizeGeneratedBoilerplate(enPol.redLines[0].consequence, 'zh')).toContain('触碰红线');
    expect(localizeGeneratedBoilerplate('Verify this option against the course key points.', 'zh')).toBe(
      '请对照课程要点核验该选项。'
    );
    expect(localizeGeneratedBoilerplate('Student', 'zh')).toBe('Student');
    expect(localizeGeneratedBoilerplate('Step 1', 'zh')).toBe('Step 1');
    expect(localizeGeneratedBoilerplate('Related Clause', 'zh')).toBe('Related Clause');
    expect(localizeGeneratedBoilerplate('Define term: Assets', 'zh')).toBe('Define term: Assets');
    expect(localizeGeneratedBoilerplate('Custom user authored sentence.', 'en')).toBe(
      'Custom user authored sentence.'
    );
    expect(localizeGeneratedBoilerplate('自定义原文条款内容', 'en')).toBe('自定义原文条款内容');

    // Sample pack m2-1 accurately distinguishes AVC < P < ATC from shutdown point P = min AVC
    const shutdownKp = SAMPLE_COURSE_PACK_V2_OBJ.knowledgePoints.find(
      (k) => k.id === 'kp-micro-demo-m2-1'
    )!;
    expect(shutdownKp.essenceEn).toContain('AVC < P < ATC');
    expect(shutdownKp.essenceEn).toContain('P = min AVC');
    expect(shutdownKp.rows.some((r) => r.en[0].includes('AVC < P < ATC'))).toBe(true);
    expect(shutdownKp.rows.some((r) => r.en[0].includes('P = min AVC'))).toBe(true);
  });
});
