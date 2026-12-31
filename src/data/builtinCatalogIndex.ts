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
      redLines: [
        { id: 'rl-absent-third', severity: 'must-not', title: '单门课旷课或无故缺交作业达 1/3', detail: '', consequence: '取消考核资格', clauseRef: '第9条', clauseAnchor: 'clause-09' },
        { id: 'rl-no-pre-defer', severity: 'must-not', title: '未经考前审批缺考或考后补病假条', detail: '', consequence: '按旷考 0 分', clauseRef: '第15条', clauseAnchor: 'clause-15' },
        { id: 'rl-cheat', severity: 'must-not', title: '考试作弊与学术不端一票否决', detail: '', consequence: '取消评优资格', clauseRef: '第12条', clauseAnchor: 'clause-12' },
        { id: 'rl-scholarship-first', severity: 'must', title: '综合奖学金要求首考全过与体测达标', detail: '', consequence: '补考过不解除否决', clauseRef: '第18条', clauseAnchor: 'clause-18' },
        { id: 'rl-grad-hidden', severity: 'must', title: '毕业前核清二课/体测/实践隐藏学分', detail: '', consequence: '缺项暂按结业', clauseRef: '第21条', clauseAnchor: 'clause-21' },
        { id: 'rl-appeal-deadline', severity: 'must', title: '评奖异议须在公示期内书面实名申诉', detail: '', consequence: '逾期不予补录', clauseRef: '第20条', clauseAnchor: 'clause-20' },
      ],
      decisionRules: [
        { id: 'dr-1', scenario: '缓考与补考', condition: '开考前提交二甲医院病历获批缓考', outcome: '按正考计分', eligibilityTag: 'eligible', clauseRef: '第15条', clauseAnchor: 'clause-15' },
        { id: 'dr-2', scenario: '缓考与补考', condition: '未考前审批直接缺考', outcome: '按旷考 0 分且无正常补考', eligibilityTag: 'ineligible', clauseRef: '第15条', clauseAnchor: 'clause-15' },
        { id: 'dr-3', scenario: '奖学金评定', condition: '必修限选首考全过且体测达标', outcome: '具备参评资格', eligibilityTag: 'eligible', clauseRef: '第18条', clauseAnchor: 'clause-18' },
        { id: 'dr-4', scenario: '奖学金评定', condition: '有课程补考及格', outcome: '不符合综合奖学金首考门槛', eligibilityTag: 'ineligible', clauseRef: '第18条', clauseAnchor: 'clause-18' },
        { id: 'dr-5', scenario: '学业预警', condition: '单学期学分不足 50% 或挂科达 12 学分', outcome: '触发学业预警', eligibilityTag: 'conditional', clauseRef: '第10条', clauseAnchor: 'clause-10' },
        { id: 'dr-6', scenario: '毕业核查', condition: '专业课满但体测低于 50 分', outcome: '暂按结业处理', eligibilityTag: 'conditional', clauseRef: '第21条', clauseAnchor: 'clause-21' },
        { id: 'dr-7', scenario: '转专业', condition: '无纪律处分且满足转入考核条件', outcome: '可申请转专业', eligibilityTag: 'conditional', clauseRef: '第22条', clauseAnchor: 'clause-22' },
        { id: 'dr-8', scenario: '评奖复议', condition: '公示期内发现漏算竞赛加分', outcome: '可书面实名申诉', eligibilityTag: 'eligible', clauseRef: '第20条', clauseAnchor: 'clause-20' },
      ],
      procedures: [
        { step: 1, title: '核对条件与截止日期', actor: '学生', deadline: '窗口期前', action: '', clauseRef: '第4条', clauseAnchor: 'clause-04' },
        { step: 2, title: '备齐证明材料', actor: '学生', deadline: '提交前', action: '', clauseRef: '第15条', clauseAnchor: 'clause-15' },
        { step: 3, title: '教务系统前置申报', actor: '学生', deadline: '考前/截止前', action: '', clauseRef: '第15条', clauseAnchor: 'clause-15' },
        { step: 4, title: '学院初核与公示', actor: '学院', deadline: '3–5 工作日', action: '', clauseRef: '第20条', clauseAnchor: 'clause-20' },
        { step: 5, title: '终审归档与复核', actor: '教务/学工', deadline: '公示期满', action: '', clauseRef: '第20条', clauseAnchor: 'clause-20' },
      ],
      checklist: [
        { id: 'ck-transcript', label: '最新教务成绩单', required: true, clauseRef: '第18条' },
        { id: 'ck-pe', label: '体质健康测试达标记录', required: true, clauseRef: '第18条' },
        { id: 'ck-awards', label: '竞赛证书或论文证明', required: false, clauseRef: '第20条' },
        { id: 'ck-medical', label: '缓考二甲医院急诊病历', required: false, clauseRef: '第15条' },
        { id: 'ck-credit-audit', label: '培养方案学分自查表', required: true, clauseRef: '第21条' },
        { id: 'ck-receipt', label: '线上申报提交回执截图', required: true, clauseRef: '第20条' },
      ],
      faqs: [
        { id: 'faq-makeup-award', question: '补考及格还能申评综合奖学金吗？', answer: '', clauseRef: '第18条', clauseAnchor: 'clause-18' },
        { id: 'faq-defer', question: '考后补病假条能否按缓考处理？', answer: '', clauseRef: '第15条', clauseAnchor: 'clause-15' },
        { id: 'faq-retake', question: '补考与重修绩点区别？', answer: '', clauseRef: '第16条', clauseAnchor: 'clause-16' },
        { id: 'faq-elective', question: '选修课直接缺考会怎样？', answer: '', clauseRef: '第4条', clauseAnchor: 'clause-04' },
        { id: 'faq-pe-grad', question: '体测不达标能按期拿毕业证吗？', answer: '', clauseRef: '第21条', clauseAnchor: 'clause-21' },
        { id: 'faq-appeal', question: '公示结束后漏算加分还能改吗？', answer: '', clauseRef: '第20条', clauseAnchor: 'clause-20' },
      ],
      clauses: [
        { id: 'clause-01', clauseNo: '第一条', chapter: '第一章 总则与适用口径', title: '制定依据与适用对象', body: '' },
        { id: 'clause-04', clauseNo: '第四条', chapter: '第一章 总则与适用口径', title: '学期报到注册与选课确认窗口', body: '' },
        { id: 'clause-09', clauseNo: '第九条', chapter: '第二章 考勤纪律与学业预警', title: '旷课取消考核资格红线', body: '' },
        { id: 'clause-10', clauseNo: '第十条', chapter: '第二章 考勤纪律与学业预警', title: '学业预警分级与帮扶机制', body: '' },
        { id: 'clause-12', clauseNo: '第十二条', chapter: '第三章 考试考核、缓考与学术诚信', title: '考试违纪作弊与学术不端一票否决', body: '' },
        { id: 'clause-15', clauseNo: '第十五条', chapter: '第三章 考试考核、缓考与学术诚信', title: '缓考前置申请与旷考认定', body: '' },
        { id: 'clause-16', clauseNo: '第十六条', chapter: '第三章 考试考核、缓考与学术诚信', title: '补考与重修成绩及绩点口径', body: '' },
        { id: 'clause-18', clauseNo: '第十八条', chapter: '第四章 评奖评优资格与评审流程', title: '综合奖学金三项前置门槛与一票否决', body: '' },
        { id: 'clause-19', clauseNo: '第十九条', chapter: '第四章 评奖评优资格与评审流程', title: '公派交流、大病缓考与单项奖通道', body: '' },
        { id: 'clause-20', clauseNo: '第二十条', chapter: '第四章 评奖评优资格与评审流程', title: '材料申报、班级评议与公示复议时限', body: '' },
        { id: 'clause-21', clauseNo: '第二十一条', chapter: '第五章 学分核查、毕业审核与转专业', title: '毕业隐藏前置学分与体质健康达标要求', body: '' },
        { id: 'clause-22', clauseNo: '第二十二条', chapter: '第五章 学分核查、毕业审核与转专业', title: '转专业条件、考核与学分认定', body: '' },
      ],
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
      redLines: [
        { id: 'rl-cheat', severity: 'must-not', title: 'Exam Cheating & Academic Misconduct Hard Disqualifier', detail: '', consequence: 'Grade 0 & award disqualification', clauseRef: 'Art. 12', clauseAnchor: 'clause-12' },
        { id: 'rl-absent', severity: 'must-not', title: '1/3 Unexcused Absences or Missing Work Revokes Exam Eligibility', detail: '', consequence: 'Grade 0, no make-up', clauseRef: 'Art. 9', clauseAnchor: 'clause-09' },
        { id: 'rl-defer', severity: 'must-not', title: 'No Retroactive Exam Deferrals', detail: '', consequence: 'Unexcused absence (0)', clauseRef: 'Art. 15', clauseAnchor: 'clause-15' },
        { id: 'rl-register', severity: 'must', title: 'Register Within 2 Weeks & Lock Add/Drop On Time', detail: '', consequence: 'Auto-withdrawal / 0 grade', clauseRef: 'Art. 4', clauseAnchor: 'clause-04' },
        { id: 'rl-scholarship', severity: 'must', title: 'Scholarships Require First-Attempt Pass & Passing PE', detail: '', consequence: 'Make-up does not lift veto', clauseRef: 'Art. 18', clauseAnchor: 'clause-18' },
        { id: 'rl-grad', severity: 'must', title: 'Audit Hidden Credits & 50-Point PE Floor Early', detail: '', consequence: 'Completion cert only', clauseRef: 'Art. 21', clauseAnchor: 'clause-21' },
      ],
      decisionRules: [
        { id: 'dr-1', scenario: 'Merit & Awards', condition: 'All required courses passed 1st attempt + PE passed', outcome: 'Eligible for merit scholarship', eligibilityTag: 'eligible', clauseRef: 'Art. 18', clauseAnchor: 'clause-18' },
        { id: 'dr-2', scenario: 'Merit & Awards', condition: 'Passed required course via make-up exam', outcome: 'Ineligible for comprehensive scholarship', eligibilityTag: 'ineligible', clauseRef: 'Art. 18', clauseAnchor: 'clause-18' },
        { id: 'dr-3', scenario: 'Merit & Awards', condition: 'Grades pending from approved exchange/deferral', outcome: 'Conditional preliminary review', eligibilityTag: 'conditional', clauseRef: 'Art. 19', clauseAnchor: 'clause-19' },
        { id: 'dr-4', scenario: 'Exams & Deferral', condition: 'Pre-approved Tier-2A+ emergency medical deferral', outcome: 'Graded as regular first attempt', eligibilityTag: 'eligible', clauseRef: 'Art. 15', clauseAnchor: 'clause-15' },
        { id: 'dr-5', scenario: 'Exams & Deferral', condition: 'Missed exam without prior approval', outcome: 'Unexcused absence (0, no make-up)', eligibilityTag: 'ineligible', clauseRef: 'Art. 15', clauseAnchor: 'clause-15' },
        { id: 'dr-6', scenario: 'Status & Attendance', condition: 'Earned < 50% credits or 12 failed required credits', outcome: 'Triggers Academic Warning', eligibilityTag: 'conditional', clauseRef: 'Art. 10', clauseAnchor: 'clause-10' },
        { id: 'dr-7', scenario: 'Credits & Transfer', condition: 'Zero sanctions, zero fails, top GPA cutoff', outcome: 'Eligible to apply for major transfer', eligibilityTag: 'eligible', clauseRef: 'Art. 22', clauseAnchor: 'clause-22' },
        { id: 'dr-8', scenario: 'Credits & Transfer', condition: 'PE composite < 50 or missing hidden credits', outcome: 'Issued Completion Certificate', eligibilityTag: 'ineligible', clauseRef: 'Art. 21', clauseAnchor: 'clause-21' },
      ],
      procedures: [
        { step: 1, title: 'Verify Prerequisites & Deadlines', actor: 'Student', deadline: 'Before period', action: '', clauseRef: 'Art. 18', clauseAnchor: 'clause-18' },
        { step: 2, title: 'Gather & Scan Proof Documents', actor: 'Student', deadline: '3 days prior', action: '', clauseRef: 'Art. 20', clauseAnchor: 'clause-20' },
        { step: 3, title: 'Submit Online & Class Verification', actor: 'Student', deadline: '24h before close', action: '', clauseRef: 'Art. 20', clauseAnchor: 'clause-20' },
        { step: 4, title: 'College Review & Public Notice Audit', actor: 'College', deadline: '3–5 business days', action: '', clauseRef: 'Art. 20', clauseAnchor: 'clause-20' },
        { step: 5, title: 'Final Archiving & Portal Recheck', actor: 'Registrar', deadline: 'After notice', action: '', clauseRef: 'Art. 22', clauseAnchor: 'clause-22' },
      ],
      checklist: [
        { id: 'ck-transcript', label: 'Official digital transcript', required: true, clauseRef: 'Art. 18' },
        { id: 'ck-pe-cert', label: 'Physical fitness passing record', required: true, clauseRef: 'Art. 21' },
        { id: 'ck-awards', label: 'Competition / research proof', required: false, clauseRef: 'Art. 20' },
        { id: 'ck-medical', label: 'Deferral emergency medical record', required: false, clauseRef: 'Art. 15' },
        { id: 'ck-credit-audit', label: 'Degree-plan credit self-audit sheet', required: true, clauseRef: 'Art. 21' },
        { id: 'ck-receipt', label: 'Online submission receipt screenshot', required: true, clauseRef: 'Art. 20' },
      ],
      faqs: [
        { id: 'faq-makeup-award', question: 'Can passing a make-up exam qualify for comprehensive scholarships?', answer: '', clauseRef: 'Art. 18', clauseAnchor: 'clause-18' },
        { id: 'faq-defer-vs-makeup', question: 'How does an exam deferral differ from a make-up exam?', answer: '', clauseRef: 'Art. 15', clauseAnchor: 'clause-15' },
        { id: 'faq-retake-gpa', question: 'Does a retake overwrite the failed grade in GPA?', answer: '', clauseRef: 'Art. 16', clauseAnchor: 'clause-16' },
        { id: 'faq-drop-elective', question: 'What happens if I skip an elective final without dropping?', answer: '', clauseRef: 'Art. 4', clauseAnchor: 'clause-04' },
        { id: 'faq-pe-grad', question: 'Can I graduate on time with a failing PE score or missing co-curricular credit?', answer: '', clauseRef: 'Art. 21', clauseAnchor: 'clause-21' },
        { id: 'faq-appeal', question: 'Can missed bonus points be added after public notice closes?', answer: '', clauseRef: 'Art. 20', clauseAnchor: 'clause-20' },
      ],
      clauses: [
        { id: 'clause-01', clauseNo: 'Article 1', chapter: 'Chapter 1 General Provisions & Scope', title: 'Statutory Basis & Applicability', body: '' },
        { id: 'clause-04', clauseNo: 'Article 4', chapter: 'Chapter 1 General Provisions & Scope', title: 'Semester Registration & Add/Drop Window', body: '' },
        { id: 'clause-09', clauseNo: 'Article 9', chapter: 'Chapter 2 Attendance & Academic Warning', title: 'One-Third Absence / Missing-Work Exam Disqualification Red Line', body: '' },
        { id: 'clause-10', clauseNo: 'Article 10', chapter: 'Chapter 2 Attendance & Academic Warning', title: 'Tiered Academic Warning & Support Mechanism', body: '' },
        { id: 'clause-12', clauseNo: 'Article 12', chapter: 'Chapter 3 Exams, Deferrals & Academic Integrity', title: 'Exam Cheating & Academic Misconduct Hard Disqualifier', body: '' },
        { id: 'clause-15', clauseNo: 'Article 15', chapter: 'Chapter 3 Exams, Deferrals & Academic Integrity', title: 'Pre-Approved Exam Deferral vs Unexcused Absence', body: '' },
        { id: 'clause-16', clauseNo: 'Article 16', chapter: 'Chapter 3 Exams, Deferrals & Academic Integrity', title: 'Make-Up vs Retake Grading & GPA Rules', body: '' },
        { id: 'clause-18', clauseNo: 'Article 18', chapter: 'Chapter 4 Merit Scholarships & Review Process', title: 'Three Prerequisite Thresholds & Hard Disqualifiers for Comprehensive Scholarships', body: '' },
        { id: 'clause-19', clauseNo: 'Article 19', chapter: 'Chapter 4 Merit Scholarships & Review Process', title: 'Approved Exchange, Medical Deferral & Single-Item Award Tracks', body: '' },
        { id: 'clause-20', clauseNo: 'Article 20', chapter: 'Chapter 4 Merit Scholarships & Review Process', title: 'Submission, Class Review & Public Notice Appeal Window', body: '' },
        { id: 'clause-21', clauseNo: 'Article 21', chapter: 'Chapter 5 Credit Audit, Graduation & Major Transfer', title: 'Hidden Graduation Credits & Physical Fitness Baseline', body: '' },
        { id: 'clause-22', clauseNo: 'Article 22', chapter: 'Chapter 5 Credit Audit, Graduation & Major Transfer', title: 'Major Transfer Eligibility, Assessment & Credit Recognition', body: '' },
      ],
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
