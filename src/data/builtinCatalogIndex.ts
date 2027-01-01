/**
 * Lightweight Built-in Catalog Metadata Index & Lazy Full-Corpus Loaders
 *
 * Keeps the initial Hub entry chunk free of 152+ KB static curriculum & policy prose
 * while preserving exact SM-2 due badge counts, catalog filtering, and instant TOC rendering.
 * 100% pure ES2015 TypeScript (zero DOM / zero browser globals).
 */

import type { MaterialRecord } from './materialsTypes';
import type { Flashcard, KnowledgePoint, LangMode, ModuleId, QuizQuestion } from './types';

export const BUILTIN_POLICY_GUIDE_ID = 'builtin-policy-academic-guide';

export interface FlashcardIndexEntry {
  readonly id: string;
  readonly mod: ModuleId;
}

export interface KnowledgePointIndexEntry {
  readonly id: string;
  readonly mod: ModuleId;
  readonly titleZh: string;
  readonly titleEn: string;
}

export const BUILTIN_KP_COUNT = 12;
export const BUILTIN_QUIZ_COUNT = 24;
export const BUILTIN_FLASHCARD_COUNT = 24;

export const BUILTIN_FLASHCARD_INDEX: readonly FlashcardIndexEntry[] = [
  { id: 'c01', mod: 'm1' },
  { id: 'c02', mod: 'm1' },
  { id: 'c03', mod: 'm1' },
  { id: 'c04', mod: 'm2' },
  { id: 'c05', mod: 'm2' },
  { id: 'c06', mod: 'm2' },
  { id: 'c07', mod: 'm3' },
  { id: 'c08', mod: 'm3' },
  { id: 'c09', mod: 'm3' },
  { id: 'c10', mod: 'm3' },
  { id: 'c11', mod: 'm4' },
  { id: 'c12', mod: 'm4' },
  { id: 'c13', mod: 'm4' },
  { id: 'c14', mod: 'm5' },
  { id: 'c15', mod: 'm5' },
  { id: 'c16', mod: 'm6' },
  { id: 'c17', mod: 'm1' },
  { id: 'c18', mod: 'm2' },
  { id: 'c19', mod: 'm4' },
  { id: 'c20', mod: 'm5' },
  { id: 'c21', mod: 'm5' },
  { id: 'c22', mod: 'm6' },
  { id: 'c23', mod: 'm6' },
  { id: 'c24', mod: 'm6' },
];

export const BUILTIN_KP_INDEX: readonly KnowledgePointIndexEntry[] = [
  { id: 'kp-m1-1', mod: 'm1', titleZh: '交易所市场 vs 场外（OTC）市场与清算架构', titleEn: 'Exchange-Traded vs Over-the-Counter (OTC) Markets & Netting' },
  { id: 'kp-m1-2', mod: 'm1', titleZh: '存款保险道德风险、全能银行隔离墙、公募基金与对冲基金费率', titleEn: 'Deposit Insurance Moral Hazard, Chinese Wall, Fund Types & 2-and-20 HWM' },
  { id: 'kp-m2-1', mod: 'm2', titleZh: '保证金三防线（IM / MM / VM）与未平仓量（ΔOI）核算', titleEn: 'IM / MM / VM Margin Mechanics & Open Interest (ΔOI) Accounting' },
  { id: 'kp-m2-2', mod: 'm2', titleZh: '四大交易指令对比与 2009 年 G20 匹兹堡 OTC 改革三支柱', titleEn: 'Four Order Types (Stop-Loss vs MIT vs Limit) & 2009 G20 OTC Pillars' },
  { id: 'kp-m3-1', mod: 'm3', titleZh: '持有成本无套利定价、外汇利率平价（IRP）与期限结构形态', titleEn: 'No-Arbitrage Cost-of-Carry, FX IRP & Contango vs Backwardation' },
  { id: 'kp-m3-2', mod: 'm3', titleZh: '远期中间估值、股指调 Beta、最小方差交叉套保与国债 CTD', titleEn: 'Intermediate Forward Valuation, Beta Adjustment, Cross-Hedge & Treasury CTD' },
  { id: 'kp-m4-1', mod: 'm4', titleZh: '期权六因素与例外、价格下界、提前行权规则与 Put-Call 平价套利', titleEn: 'Six Option Factors, Lower Bounds, Early Exercise Rules & Put-Call Parity' },
  { id: 'kp-m4-2', mod: 'm4', titleZh: '希腊字母（Delta / Gamma / Vega / Theta / Rho）、卖跨式与奇异期权', titleEn: 'Option Greeks, Knock-Out Negative Vega, Short Straddle & Exotic Options' },
  { id: 'kp-m5-1', mod: 'm5', titleZh: '利率与货币互换比较优势、SPV 五步破产隔离与 MBS IO/PO/WAC/WAM', titleEn: 'IRS vs Currency Swap, SPV 5-Step Securitization & MBS IO/PO/WAC/WAM' },
  { id: 'kp-m5-2', mod: 'm5', titleZh: '保险综合比率与经营比率、长寿风险双向影响及 Solvency II 双门槛', titleEn: 'Insurance Combined/Operating Ratios, Longevity Impact & Solvency II SCR/MCR' },
  { id: 'kp-m6-1', mod: 'm6', titleZh: 'CCP 四层违约损失瀑布（不含 VM）与 CCP 五大自身风险', titleEn: 'CCP 4-Layer Default Waterfall (Excluding VM) & Five CCP Systemic Risks' },
  { id: 'kp-m6-2', mod: 'm6', titleZh: '2022 年 LME 镍逼空案深度复盘与我国衍生品清算实践', titleEn: '2022 LME Nickel Short Squeeze Case & China CCP / Close-Out Netting Practice' },
];

export const BUILTIN_POLICY_GUIDE_STUB: MaterialRecord = {
  id: BUILTIN_POLICY_GUIDE_ID,
  title: '大学生学籍管理与评奖评优通用规章指南',
  fileName: 'university-academic-policy-guide.findeck.json',
  format: 'md',
  mimeType: 'text/markdown',
  sizeBytes: 5120,
  docType: 'policy',
  moduleTag: 'general',
  visibility: 'public',
  rawText: '',
  rawTextLoaded: false,
  createdAt: 1_767_000_000_000,
  updatedAt: 1_767_000_000_000,
  source: 'builtin',
  hasFileBlob: false,
  analysis: {
    docType: 'policy',
    catalogSection: 'academics',
    catalogGroup: '学籍与评优',
    domainLabel: '学籍教务 · 学籍与评优',
    tags: ['学籍红线', '缓考补考', '奖学金资格', '转专业', '毕业核查'],
    summary: '涵盖报到注册、考勤预警、缓考补考、评奖评优与毕业审核条款。',
    charCount: 2560,
    wordCount: 2560,
    estimatedReadMinutes: 4,
    bilingualRatio: 0.08,
    suggestedModule: 'general',
    outline: [
      { level: 2, text: '第一章 总则与适用口径（第1、4条）', anchor: 'clause-01' },
      { level: 2, text: '第二章 考勤纪律与学业预警（第9、10条）', anchor: 'clause-09' },
      { level: 2, text: '第三章 考试考核、缓考与学术诚信（第12、15、16条）', anchor: 'clause-12' },
      { level: 2, text: '第四章 评奖评优资格与评审流程（第18、19、20条）', anchor: 'clause-18' },
      { level: 2, text: '第五章 学分核查、毕业审核与转专业（第21、22条）', anchor: 'clause-21' },
    ],
    keyPoints: [
      '缓考必须考前审批，按正考计分；考后补交病假条一律按「旷考」0 分处理且无正常补考。',
      '单门课旷课或无故缺交作业达 1/3 即直接取消考试资格，无补考机会。',
      '综合奖学金普遍要求“必修/限选首考全过 + 零处分 + 体测达标”，补考及格不解除一票否决。',
    ],
    formulas: [],
    pitfalls: [],
    glossary: [],
    flashcardDrafts: [],
    policy: {
      scope: {
        audience: '全日制普通本科在校生',
        effectiveDate: '现行通用版',
        issuingBody: '通用高校学籍与学工规范示范',
        summary: '涵盖报到注册、考勤预警、缓考补考、评奖评优与毕业审核条款。',
      },
      redLines: [],
      decisionRules: [],
      procedures: [],
      checklist: [],
      faqs: [],
      clauses: [],
    },
  },
};

export const BUILTIN_POLICY_GUIDE_STUB_EN: MaterialRecord = {
  id: BUILTIN_POLICY_GUIDE_ID,
  title: 'University Academic Regulations & Merit Awards Guide',
  fileName: 'university-academic-policy-guide.findeck.json',
  format: 'md',
  mimeType: 'text/markdown',
  sizeBytes: 5120,
  docType: 'policy',
  moduleTag: 'general',
  visibility: 'public',
  rawText: '',
  rawTextLoaded: false,
  createdAt: 1_767_000_000_000,
  updatedAt: 1_767_000_000_000,
  source: 'builtin',
  hasFileBlob: false,
  analysis: {
    docType: 'policy',
    catalogSection: 'academics',
    catalogGroup: 'Academic Status & Merit',
    domainLabel: 'Academics · Academic Status & Merit',
    tags: ['Academic Red Lines', 'Exam Deferral', 'Scholarships', 'Major Transfer', 'Graduation Audit'],
    summary: 'Covers registration, attendance warnings, exam deferrals/make-ups, merit awards, and graduation credit audits.',
    charCount: 4800,
    wordCount: 780,
    estimatedReadMinutes: 4,
    bilingualRatio: 1,
    suggestedModule: 'general',
    outline: [
      { level: 2, text: 'Chapter 1 General Provisions & Scope (Art. 1, 4)', anchor: 'clause-01' },
      { level: 2, text: 'Chapter 2 Attendance & Academic Warning (Art. 9, 10)', anchor: 'clause-09' },
      { level: 2, text: 'Chapter 3 Exams, Deferrals & Academic Integrity (Art. 12, 15, 16)', anchor: 'clause-12' },
      { level: 2, text: 'Chapter 4 Merit Scholarships & Review Process (Art. 18, 19, 20)', anchor: 'clause-18' },
      { level: 2, text: 'Chapter 5 Credit Audit, Graduation & Major Transfer (Art. 21, 22)', anchor: 'clause-21' },
    ],
    keyPoints: [
      'Exam deferrals require pre-exam approval and score as regular first attempts; post-exam medical notes count as unexcused absence (0 points).',
      'Reaching 1/3 unexcused absences or missing coursework revokes exam eligibility with no make-up exam.',
      'Comprehensive merit scholarships require passing all required/restricted courses on first attempt + zero sanctions + passing PE.',
    ],
    formulas: [],
    pitfalls: [],
    glossary: [],
    flashcardDrafts: [],
    policy: {
      scope: {
        audience: 'Full-time undergraduate students',
        effectiveDate: '2026 Generic Reference Edition',
        issuingBody: 'General Academic Registrar & Student Affairs Standards',
        summary: 'Covers registration, attendance warnings, exam deferrals/make-ups, merit awards, and graduation credit audits.',
      },
      redLines: [],
      decisionRules: [],
      procedures: [],
      checklist: [],
      faqs: [],
      clauses: [],
    },
  },
};

export function getBuiltinPolicyGuideStub(lang: LangMode = 'zh'): MaterialRecord {
  return lang === 'en' ? BUILTIN_POLICY_GUIDE_STUB_EN : BUILTIN_POLICY_GUIDE_STUB;
}

export interface BuiltinCurriculumCorpus {
  knowledgePoints: readonly KnowledgePoint[];
  flashcards: readonly Flashcard[];
  quizzes: readonly QuizQuestion[];
}

let cachedCurriculum: BuiltinCurriculumCorpus | null = null;
let curriculumPromise: Promise<BuiltinCurriculumCorpus> | null = null;

export function getLoadedBuiltinCurriculum(): BuiltinCurriculumCorpus | null {
  return cachedCurriculum;
}

export function loadBuiltinCurriculum(): Promise<BuiltinCurriculumCorpus> {
  if (cachedCurriculum) return Promise.resolve(cachedCurriculum);
  if (!curriculumPromise) {
    curriculumPromise = Promise.all([
      import('./knowledgePoints'),
      import('./flashcards'),
      import('./quizzes'),
    ])
      .then(([kpMod, fcMod, qzMod]) => {
        cachedCurriculum = {
          knowledgePoints: kpMod.KNOWLEDGE_POINTS,
          flashcards: fcMod.FLASHCARDS,
          quizzes: qzMod.QUIZZES,
        };
        return cachedCurriculum;
      })
      .catch((err) => {
        curriculumPromise = null;
        throw err;
      });
  }
  return curriculumPromise;
}

let cachedPolicyGuideZh: MaterialRecord | null = null;
let policyGuidePromiseZh: Promise<MaterialRecord> | null = null;
let cachedPolicyGuideEn: MaterialRecord | null = null;
let policyGuidePromiseEn: Promise<MaterialRecord> | null = null;

export function getLoadedBuiltinPolicyGuide(lang: LangMode = 'zh'): MaterialRecord | null {
  return lang === 'en' ? cachedPolicyGuideEn : cachedPolicyGuideZh;
}

export function loadBuiltinPolicyGuide(lang: LangMode = 'zh'): Promise<MaterialRecord> {
  if (lang === 'en') {
    if (cachedPolicyGuideEn) return Promise.resolve(cachedPolicyGuideEn);
    if (!policyGuidePromiseEn) {
      policyGuidePromiseEn = import('./builtinPolicyGuideEn')
        .then((m) => {
          cachedPolicyGuideEn = m.BUILTIN_POLICY_GUIDE_EN;
          return cachedPolicyGuideEn;
        })
        .catch((err) => {
          policyGuidePromiseEn = null;
          throw err;
        });
    }
    return policyGuidePromiseEn;
  }
  if (cachedPolicyGuideZh) return Promise.resolve(cachedPolicyGuideZh);
  if (!policyGuidePromiseZh) {
    policyGuidePromiseZh = import('./builtinPolicyGuide')
      .then((m) => {
        cachedPolicyGuideZh = m.BUILTIN_POLICY_GUIDE;
        return cachedPolicyGuideZh;
      })
      .catch((err) => {
        policyGuidePromiseZh = null;
        throw err;
      });
  }
  return policyGuidePromiseZh;
}

export async function loadSamplePolicyPackJson(lang: LangMode = 'zh'): Promise<string> {
  if (lang === 'en') {
    const m = await import('./builtinPolicyGuideEn');
    return m.SAMPLE_FINDECK_POLICY_PACK_JSON_EN;
  }
  const m = await import('./builtinPolicyGuide');
  return m.SAMPLE_FINDECK_POLICY_PACK_JSON;
}
