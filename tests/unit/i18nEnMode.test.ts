import { describe, expect, it } from 'vitest';
import { validateCloudConfig } from '../../src/adapters/cloudConfig';
import {
  BUILTIN_POLICY_CATALOG,
  formatLocalizedDomainLabel,
  isChineseDominantMaterial,
  isEquivalentBuiltinPolicyGroup,
  matchesCatalogFilter,
} from '../../src/core/catalog';
import { renderSafeMarkdown } from '../../src/core/markdown';
import { buildStandaloneOriginalHtml } from '../../src/core/originalHtmlView';
import { searchCurriculum } from '../../src/core/search';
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
import { FLASHCARDS } from '../../src/data/flashcards';
import { KNOWLEDGE_POINTS } from '../../src/data/knowledgePoints';
import type { MaterialRecord } from '../../src/data/materialsTypes';
import { QUIZZES } from '../../src/data/quizzes';
import type { StorageAdapter } from '../../src/data/types';
import { localizeDualMessage, localizeErrorMessage } from '../../src/ui/dom';
import { AppStore } from '../../src/ui/store';

const CJK_RE = /[\u4e00-\u9fff]/;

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
    expect(stubEnP.clauses?.map((c) => c.id)).toEqual(zhP.clauses?.map((c) => c.id));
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
});
