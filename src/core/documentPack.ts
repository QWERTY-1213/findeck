import {
  COURSE_PACK_V2_SCHEMA,
  COURSE_PACK_V2_TAG,
  type CatalogSectionId,
  type CoursePackDataV2,
  type CoursePackQuizItem,
  type DocumentType,
  type MaterialAnalysis,
  type MaterialFlashcardDraft,
  type MaterialHeading,
  type MaterialModuleTag,
  type MaterialTranslationPack,
  type MaterialTranslationQuizItem,
  type MaterialVisibility,
  type PolicyAnalysis,
  type PolicyChecklistItem,
  type PolicyClauseItem,
  type PolicyDecisionRule,
  type PolicyFaqItem,
  type PolicyProcedureStep,
  type PolicyRedLine,
} from '../data/materialsTypes';
import {
  type Flashcard,
  FORBIDDEN_OBJECT_KEYS as FORBIDDEN_KEYS,
  isPlainObject,
  type KnowledgeFigure,
  type KnowledgePoint,
  type LangMode,
  type ModuleId,
  type ModuleMeta,
  type QuizQuestion,
  type SpineNode,
} from '../data/types';
import { slugifyHeading } from './markdown';

const ALLOWED_DOC_TYPES = new Set<DocumentType>(['course', 'policy', 'general']);
const ALLOWED_CATALOG_SECTIONS = new Set<CatalogSectionId>([
  'course',
  'academics',
  'awards',
  'second_class',
  'general',
]);
const ALLOWED_MODULES = new Set<MaterialModuleTag>([
  'general',
  'm1',
  'm2',
  'm3',
  'm4',
  'm5',
  'm6',
]);

const MAX_PACK_RAW_TEXT = 120_000;
const MAX_PACK_ANALYSIS_BYTES = 128 * 1024;

function utf8ByteLength(str: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str).byteLength;
  }
  let bytes = 0;
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      i += 1;
    } else bytes += 3;
  }
  return bytes;
}

function makeUniqueId(candidate: string, seen: Set<string>): string {
  let id = candidate;
  let suffix = 2;
  while (seen.has(id)) {
    id = `${candidate}-${suffix}`;
    suffix += 1;
  }
  seen.add(id);
  return id;
}

export interface ParsedFrontmatter {
  docType?: DocumentType;
  catalogSection?: CatalogSectionId;
  catalogGroup?: string;
  title?: string;
  domainLabel?: string;
  moduleTag?: MaterialModuleTag;
  audience?: string;
  effectiveDate?: string;
  issuingBody?: string;
  summary?: string;
  tags?: string[];
  body: string;
}

export interface ParsedDocumentPack {
  title: string;
  docType: DocumentType;
  moduleTag: MaterialModuleTag;
  visibility: MaterialVisibility;
  analysis: MaterialAnalysis;
  rawText: string;
  isCoursePack?: boolean;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/**
 * Fail-closed structural guard: rejects forbidden prototype keys, nesting > 14, or total value count > 20,000.
 */
function hasForbiddenKeyDeep(val: unknown): boolean {
  let visited = 0;
  const walk = (node: unknown, depth: number): boolean => {
    if (depth > 14) return true; // fail-closed on deep payloads
    visited += 1;
    if (visited > 20_000) return true; // fail-closed on huge object/primitive graphs
    if (node === null || typeof node !== 'object') return false;
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i += 1) {
        if (walk(node[i], depth + 1)) return true;
      }
      return false;
    }
    const keys = Object.keys(node as Record<string, unknown>);
    for (let i = 0; i < keys.length; i += 1) {
      const k = keys[i];
      if (FORBIDDEN_KEYS.has(k)) return true;
      if (walk((node as Record<string, unknown>)[k], depth + 1)) return true;
    }
    return false;
  };
  return walk(val, 0);
}

function safeStr(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.replace(/\u0000/g, '').trim().slice(0, maxLen);
}

function safeAnchor(raw: unknown, fallback: string): string {
  const s = safeStr(raw, 64).replace(/[^A-Za-z0-9_-]/g, '');
  return s.length > 0 ? s : fallback;
}

function chineseNumeralToInt(raw: string): number | null {
  if (/^\d+$/.test(raw)) {
    const n = Number.parseInt(raw, 10);
    return Number.isFinite(n) && n > 0 ? n : null;
  }
  const digits: Record<string, number> = {
    零: 0,
    〇: 0,
    一: 1,
    二: 2,
    两: 2,
    三: 3,
    四: 4,
    五: 5,
    六: 6,
    七: 7,
    八: 8,
    九: 9,
  };
  let total = 0;
  let section = 0;
  let num = 0;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch in digits) {
      num = digits[ch];
    } else if (ch === '十') {
      section += (num === 0 ? 1 : num) * 10;
      num = 0;
    } else if (ch === '百') {
      section += (num === 0 ? 1 : num) * 100;
      num = 0;
    } else {
      return null;
    }
  }
  total += section + num;
  return total > 0 ? total : null;
}

export function buildClauseAnchorId(clauseToken: string): string | null {
  const zhMatch = /第\s*([一二三四五六七八九十百零〇\d]+)\s*条/.exec(clauseToken);
  if (zhMatch) {
    const num = chineseNumeralToInt(zhMatch[1]);
    if (num !== null) {
      return `clause-${pad2(num)}`;
    }
  }
  const enMatch = /(?:Article|Art\.?|Section|Sec\.?)\s*(\d+)/i.exec(clauseToken);
  if (enMatch) {
    const num = Number.parseInt(enMatch[1], 10);
    if (Number.isFinite(num) && num > 0) {
      return `clause-${pad2(num)}`;
    }
  }
  return null;
}

/**
 * Linear-time safe YAML-like frontmatter parser (0 external deps, 0 DOM, ES2015-safe).
 */
export function parseMarkdownFrontmatter(rawMarkdown: string): ParsedFrontmatter {
  const normalized = rawMarkdown.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (!normalized.startsWith('---\n')) {
    return { body: normalized };
  }
  const closeIdx = normalized.indexOf('\n---', 4);
  if (closeIdx < 0) {
    return { body: normalized };
  }
  const afterClose = normalized.slice(closeIdx + 4);
  if (afterClose.length > 0 && afterClose[0] !== '\n') {
    return { body: normalized };
  }

  const headerBlock = normalized.slice(4, closeIdx);
  const body = afterClose.replace(/^\n/, '');
  const out: ParsedFrontmatter = { body };

  const lines = headerBlock.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line || line.startsWith('#')) continue;
    const colonIdx = line.indexOf(':');
    if (colonIdx <= 0) continue;
    const key = line.slice(0, colonIdx).trim().toLowerCase();
    let val = line.slice(colonIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1).trim();
    }
    if (!val) continue;

    if (key === 'doctype' || key === 'doc_type' || key === 'type') {
      const lowered = val.toLowerCase() as DocumentType;
      if (ALLOWED_DOC_TYPES.has(lowered)) out.docType = lowered;
    } else if (key === 'title') {
      out.title = val.slice(0, 140);
    } else if (key === 'catalogsection' || key === 'catalog_section' || key === 'section') {
      const sec = val.toLowerCase() as CatalogSectionId;
      if (ALLOWED_CATALOG_SECTIONS.has(sec)) out.catalogSection = sec;
    } else if (key === 'cataloggroup' || key === 'catalog_group' || key === 'group' || key === 'subject') {
      out.catalogGroup = val.slice(0, 32);
    } else if (key === 'domain' || key === 'domainlabel' || key === 'domain_label' || key === 'category') {
      out.domainLabel = val.slice(0, 60);
    } else if (key === 'module' || key === 'moduletag' || key === 'module_tag') {
      const mod = val.toLowerCase() as MaterialModuleTag;
      if (ALLOWED_MODULES.has(mod)) out.moduleTag = mod;
    } else if (key === 'audience' || key === 'scope') {
      out.audience = val.slice(0, 160);
    } else if (key === 'effectivedate' || key === 'effective_date' || key === 'version') {
      out.effectiveDate = val.slice(0, 80);
    } else if (key === 'issuingbody' || key === 'issuing_body' || key === 'department') {
      out.issuingBody = val.slice(0, 80);
    } else if (key === 'summary' || key === 'description') {
      out.summary = val.slice(0, 600);
    } else if (key === 'tags') {
      const cleaned = val.replace(/^\[/, '').replace(/\]$/, '');
      const list = cleaned
        .split(/[,，、]+/)
        .map((t) => t.replace(/^["']|["']$/g, '').trim())
        .filter(Boolean)
        .slice(0, 8);
      if (list.length > 0) out.tags = list;
    }
  }

  return out;
}

const POLICY_SIGNAL_RE =
  /(?:管理办法|实施细则|暂行规定|管理规定|学生手册|规章制度|办事指南|评选办法|评奖评优|学籍管理|奖学金|缓考|旷考|学业预警|转专业|毕业审核|一票否决|违纪处分|公示期|申诉|申请条件|材料清单|办理流程|第[一二三四五六七八九十百\d]+条|eligibility|regulation|handbook|scholarship|policy|article\s+\d+)/gi;

const COURSE_SIGNAL_RE =
  /(?:知识点|考点|推导|定理|公式|例题|习题|课后题|复习提纲|课件|讲义|衍生品|期权|期货|利率平价|微积分|线性代数|概率论|经济学|会计|flashcard|formula|theorem|syllabus|lecture|derivative|black-scholes|hedging|chapter\s+\d+)/gi;

export function detectDocumentType(
  fileName: string,
  text: string,
  hint?: DocumentType
): DocumentType {
  if (hint && ALLOWED_DOC_TYPES.has(hint)) {
    return hint;
  }
  const sample = `${fileName}\n${text.slice(0, 12_000)}`;
  const policyMatches = sample.match(POLICY_SIGNAL_RE)?.length ?? 0;
  const courseMatches = sample.match(COURSE_SIGNAL_RE)?.length ?? 0;

  if (policyMatches >= 3 && policyMatches >= courseMatches) {
    return 'policy';
  }
  if (courseMatches >= 3) {
    return 'course';
  }
  if (policyMatches >= 2 && courseMatches === 0) {
    return 'policy';
  }
  return 'general';
}

export function extractPolicyClauses(text: string): PolicyClauseItem[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const clauses: PolicyClauseItem[] = [];
  const seenIds = new Set<string>();
  let currentChapter = '正文条款';
  let current: PolicyClauseItem | null = null;

  const flush = (): void => {
    if (!current) return;
    current.body = current.body.replace(/\s+/g, ' ').trim().slice(0, 1200);
    // Preserve short single-line clauses (e.g. "第一条 若已毕业，适用其他规定") instead of dropping them
    if (current.body.length === 0 && current.title && current.title !== current.clauseNo) {
      current.body = current.title;
      current.title = current.clauseNo;
    }
    if (current.body.length >= 4) {
      current.id = makeUniqueId(current.id, seenIds);
      clauses.push(current);
    }
    current = null;
  };

  for (let i = 0; i < lines.length && clauses.length < 40; i += 1) {
    const line = lines[i].trim();
    if (!line) continue;

    const stripped = line.replace(/^#{1,6}\s+/, '').replace(/[*_`]/g, '').trim();

    if (/^(?:第[一二三四五六七八九十\d]+[章篇部分]|Chapter\s+\d+)/i.test(stripped)) {
      flush();
      currentChapter = stripped.slice(0, 80);
      continue;
    }

    const zhClause = /^(第[一二三四五六七八九十百零〇\d]+条)[\s：:·—-]*(.*)$/.exec(stripped);
    const enClause = /^((?:Article|Section)\s+\d+)[\s:.-]*(.*)$/i.exec(stripped);
    const m = zhClause ?? enClause;

    if (m) {
      flush();
      const clauseNo = m[1].trim();
      const rest = m[2].trim();
      const anchor = buildClauseAnchorId(clauseNo) ?? `clause-${pad2(clauses.length + 1)}`;
      const isHeadingLine = /^#{1,6}\s+/.test(line);
      current = {
        id: anchor,
        clauseNo,
        chapter: currentChapter,
        title: isHeadingLine && rest ? rest.slice(0, 80) : clauseNo,
        body: isHeadingLine ? '' : rest,
      };
      continue;
    }

    if (current && !/^#{1,6}\s+/.test(line)) {
      current.body = current.body ? `${current.body} ${stripped}` : stripped;
    }
  }
  flush();
  return clauses;
}

function findClauseRefInLine(
  line: string,
  fallbackClause?: PolicyClauseItem,
  isEn = false
): { ref: string; anchor?: string } {
  const m = /(第\s*[一二三四五六七八九十百零〇\d]+\s*条|(?:Article|Art\.?)\s*\d+)/i.exec(line);
  if (m) {
    const ref = m[1].replace(/\s+/g, ' ').trim();
    const cleanRef = /^第/.test(ref) ? ref.replace(/\s+/g, '') : ref;
    return { ref: cleanRef, anchor: buildClauseAnchorId(cleanRef) ?? undefined };
  }
  if (fallbackClause) {
    return { ref: fallbackClause.clauseNo, anchor: fallbackClause.id };
  }
  return { ref: isEn ? 'Related Clause' : '正文相关条款' };
}

/**
 * Deterministic zero-cost Policy 6-panel extractor for raw .md / .docx / .pdf / .txt policies.
 */
export function extractPolicyAnalysis(input: {
  title: string;
  text: string;
  frontmatter?: ParsedFrontmatter;
  outline: MaterialHeading[];
  lang?: LangMode;
}): PolicyAnalysis {
  const cleanText = input.text.replace(/\r\n?/g, '\n').trim();
  const isEn = input.lang === 'en';
  const clauses = extractPolicyClauses(cleanText);
  const rawLines = cleanText
    .split('\n')
    .map((l) => l.replace(/^[\s>*\-•·]+/, '').trim())
    .filter((l) => l.length >= 8);

  // 1. Scope (conservative: never invent an unverified audience if not stated in source text)
  const audienceLine =
    input.frontmatter?.audience ||
    rawLines.find((l) => /(?:适用于|适用对象|面向对象|applies to|eligible students)/i.test(l))?.slice(0, 160) ||
    (isEn
      ? 'Target audience not auto-detected in text; verify against original clauses before publishing.'
      : '未在正文中自动识别到明确适用对象，发布前请核对原文条款。');
  const dateLine =
    input.frontmatter?.effectiveDate ||
    rawLines.find((l) => /(?:20\d{2}\s*年|自.*起施行|生效|修订|effective)/i.test(l))?.slice(0, 80) ||
    (isEn ? 'Refer to effective clause and latest official notice' : '以正文生效条款及当年最新通知为准');
  const bodyLine =
    input.frontmatter?.issuingBody ||
    (isEn ? 'Registrar / Student Affairs / Issuing Office' : '教务 / 学工 / 相关业务主管部门口径');

  const scopeSummary =
    input.frontmatter?.summary ||
    rawLines.find((l) => !/^#/.test(l) && l.length >= 20)?.slice(0, 220) ||
    (isEn
      ? `Auto-extracted red lines, decision rules, procedures, and clause anchors from "${input.title}". Review before publishing.`
      : `已从《${input.title}》自动提取红线、判定条件、办事流程与条款锚点，可在发布前人工润色。`);

  // 2. Red Lines (must-not vs must)
  const redLines: PolicyRedLine[] = [];
  const seenRed = new Set<string>();
  const MUST_NOT_RE = /(?:严禁|不得|禁止|一票否决|取消.*资格|记\s*0\s*分|旷考|退学|处分|不予受理|逾期不再|prohibited|must not|disqualif)/i;
  const MUST_RE = /(?:必须|应当|须在|务必|截止前|硬门槛|mandatory|must\b|deadline)/i;

  for (const line of rawLines) {
    if (line.startsWith('#') || line.length < 14) continue;
    const isMustNot = MUST_NOT_RE.test(line);
    const isMust = !isMustNot && MUST_RE.test(line);
    if (!isMustNot && !isMust) continue;
    const key = line.slice(0, 40).toLowerCase();
    if (seenRed.has(key)) continue;
    seenRed.add(key);

    const linkedClause = clauses.find((c) => c.body.includes(line.slice(0, 18)));
    const refInfo = findClauseRefInLine(line, linkedClause, isEn);
    const titlePart = line.split(/[。；;：:]/)[0]?.slice(0, 42) || line.slice(0, 42);
    redLines.push({
      id: `rl-${redLines.length + 1}`,
      severity: isMustNot ? 'must-not' : 'must',
      title: titlePart,
      detail: line.slice(0, 220),
      consequence: isMustNot
        ? isEn
          ? 'Violating this red line may cause disqualification, a zero grade, or disciplinary action. Check the original clause.'
          : '触碰红线可能导致资格取消、记 0 分或纪律处分，请务必对照原文。'
        : isEn
          ? 'Missing this mandatory requirement may affect acceptance or eligibility review.'
          : '未按时履行该必守动作可能影响受理或资格审核。',
      clauseRef: refInfo.ref,
      clauseAnchor: refInfo.anchor,
    });
    if (redLines.length >= 6) break;
  }

  // 3. Decision Rules (If-Then)
  const decisionRules: PolicyDecisionRule[] = [];
  const seenDec = new Set<string>();
  const COND_RE = /(?:凡|若|如果|符合|达到|超过|低于|未达到|如有|具备.*条件|因.*导致|if\b|when\b|provided that)/i;

  for (const line of rawLines) {
    if (line.startsWith('#') || line.length < 16) continue;
    if (!COND_RE.test(line)) continue;
    const key = line.slice(0, 36).toLowerCase();
    if (seenDec.has(key)) continue;
    seenDec.add(key);

    const parts = line.split(/[，,；;]/).map((p) => p.trim()).filter(Boolean);
    const condition = parts.length >= 2 ? parts[0].slice(0, 120) : line.slice(0, 100);
    const outcome = parts.length >= 2 ? parts.slice(1).join(isEn ? ', ' : '，').slice(0, 160) : line.slice(0, 160);
    const ineligible = /(?:取消|不予|不得|记\s*0\s*分|不具备|退学|禁止|否决|ineligible|denied)/i.test(outcome);
    const explicitEligible =
      !ineligible &&
      /(?:可申请|可认定|可参评|具备.*资格|批准|开通|准予|eligible|approved|granted)/i.test(outcome);

    const linkedClause = clauses.find((c) => c.body.includes(line.slice(0, 18)));
    const refInfo = findClauseRefInLine(line, linkedClause, isEn);
    const scenario = /奖学金|评奖|评优|综测|scholarship|merit|award/i.test(line)
      ? isEn ? 'Merit & Awards' : '评奖评优'
      : /缓考|补考|考试|旷考|作弊|exam|deferral|cheat/i.test(line)
        ? isEn ? 'Exams & Deferral' : '考核与缓考'
        : /转专业|学分|毕业|体测|transfer|credit|graduat/i.test(line)
          ? isEn ? 'Credits & Graduation' : '学分与毕业'
          : /实验|设备|借用|门禁|lab|equipment|safety/i.test(line)
            ? isEn ? 'Lab & Operations' : '实验与事务'
            : isEn ? 'General Rule' : '通用判定';

    decisionRules.push({
      id: `dr-${decisionRules.length + 1}`,
      scenario,
      condition,
      outcome,
      // Conservative default: only tag 'eligible' when outcome explicitly grants eligibility
      eligibilityTag: ineligible ? 'ineligible' : explicitEligible ? 'eligible' : 'conditional',
      clauseRef: refInfo.ref,
      clauseAnchor: refInfo.anchor,
    });
    if (decisionRules.length >= 8) break;
  }

  // 4. Procedures
  const procedures: PolicyProcedureStep[] = [];
  const PROC_RE = /^(?:第?[一二三四五六七八九\d]+[步、.)]|Step\s*\d+)/i;
  for (const line of rawLines) {
    if (line.startsWith('#')) continue;
    const isStep = PROC_RE.test(line) || /(?:提交|申报|初审|公示|审批|核验|登记|归还|签字|报备|submit|apply|review|approve|verify|register)/i.test(line);
    if (!isStep || line.length < 12) continue;
    const deadlineMatch =
      /(?:开学[^，。；;]{1,12}|开考前[^，。；;]{0,8}|截止前[^，。；;]{0,10}|公示期[^，。；;]{0,12}|\d+\s*个?工作日内?|\d+\s*天内?|\d{1,2}:\d{2}\s*前|within\s+\d+\s+(?:business\s+)?days?|before\s+[^,.;]{3,24})/i.exec(
        line
      );
    const actor = /学院|评审组|导师|管理员|教务|college|committee|advisor|admin|registrar/i.test(line)
      ? isEn ? 'Review Office / Admin' : '审核/管理部门'
      : isEn ? 'Student' : '学生本人';
    const linkedClause = clauses.find((c) => c.body.includes(line.slice(0, 16)));
    const refInfo = findClauseRefInLine(line, linkedClause, isEn);
    procedures.push({
      step: procedures.length + 1,
      title:
        line.replace(PROC_RE, '').trim().split(/[，。；：:]/)[0]?.slice(0, 36) ||
        (isEn ? `Step ${procedures.length + 1}` : `办理步骤 ${procedures.length + 1}`),
      actor,
      deadline: deadlineMatch ? deadlineMatch[0] : isEn ? 'Per official notice' : '按当期通知节点',
      action: line.replace(PROC_RE, '').trim().slice(0, 200),
      clauseRef: refInfo.ref,
      clauseAnchor: refInfo.anchor,
    });
    if (procedures.length >= 6) break;
  }

  // 5. Checklist
  const checklist: PolicyChecklistItem[] = [];
  const seenCk = new Set<string>();
  const DOC_RE = /(?:申请表|登记表|成绩单|证明|病历|复印件|扫描件|佐证|证书|承诺书|回执|审批表|审批件|清单|form|transcript|certificate|medical\s+record|receipt|checklist)/i;
  for (const line of rawLines) {
    if (!DOC_RE.test(line)) continue;
    const clean = line.replace(/^[\d.)、\s]+/, '').slice(0, 110);
    const key = clean.slice(0, 24).toLowerCase();
    if (seenCk.has(key)) continue;
    seenCk.add(key);
    const refInfo = findClauseRefInLine(line, undefined, isEn);
    checklist.push({
      id: `ck-${checklist.length + 1}`,
      label: clean,
      required: !/(?:如有|按需|可选|仅.*需要|optional)/i.test(line),
      clauseRef: refInfo.ref !== '正文相关条款' && refInfo.ref !== 'Related Clause' ? refInfo.ref : undefined,
    });
    if (checklist.length >= 8) break;
  }

  // 6. FAQs
  const faqs: PolicyFaqItem[] = [];
  for (let i = 0; i < rawLines.length && faqs.length < 6; i += 1) {
    const line = rawLines[i];
    if (/^(?:Q\d*|问)[：:.]/i.test(line) || ((line.endsWith('？') || line.endsWith('?')) && line.length <= 80)) {
      const nextLine = rawLines[i + 1] && !rawLines[i + 1].startsWith('#') ? rawLines[i + 1] : '';
      if (nextLine) {
        const refInfo = findClauseRefInLine(`${line} ${nextLine}`, undefined, isEn);
        faqs.push({
          id: `faq-${faqs.length + 1}`,
          question: line.replace(/^(?:Q\d*|问)[：:.\s]*/i, '').slice(0, 120),
          answer: nextLine.replace(/^(?:A\d*|答)[：:.\s]*/i, '').slice(0, 260),
          clauseRef: refInfo.ref,
          clauseAnchor: refInfo.anchor,
        });
      }
    }
  }
  if (faqs.length === 0 && redLines.length > 0) {
    for (const rl of redLines.slice(0, 3)) {
      faqs.push({
        id: `faq-${faqs.length + 1}`,
        question: isEn
          ? `What is the main pitfall regarding "${rl.title}"?`
          : `关于「${rl.title}」最容易踩什么坑？`,
        answer: rl.detail,
        trapWarning: rl.consequence,
        clauseRef: rl.clauseRef,
        clauseAnchor: rl.clauseAnchor,
      });
    }
  }

  return {
    scope: {
      audience: audienceLine,
      effectiveDate: dateLine,
      issuingBody: bodyLine,
      summary: scopeSummary,
    },
    redLines,
    decisionRules,
    procedures,
    checklist,
    faqs,
    clauses: clauses.length > 0 ? clauses : undefined,
  };
}

export function normalizePolicyAnalysis(raw: unknown): PolicyAnalysis | undefined {
  if (!isPlainObject(raw)) return undefined;

  const scopeRaw = isPlainObject(raw.scope) ? raw.scope : {};
  const scope = {
    audience: safeStr(scopeRaw.audience, 200) || '适用对象见正文条款',
    effectiveDate: safeStr(scopeRaw.effectiveDate, 100) || '以最新通知口径为准',
    issuingBody: safeStr(scopeRaw.issuingBody, 100) || '相关管理口径',
    summary: safeStr(scopeRaw.summary, 400) || '',
  };

  const seenRedIds = new Set<string>();
  const redLines: PolicyRedLine[] = Array.isArray(raw.redLines)
    ? raw.redLines
        .filter(isPlainObject)
        .slice(0, 16)
        .map((r, i): PolicyRedLine => ({
          id: makeUniqueId(safeAnchor(r.id, `rl-${i + 1}`), seenRedIds),
          severity: r.severity === 'must' ? 'must' : 'must-not',
          title: safeStr(r.title, 120),
          detail: safeStr(r.detail, 360),
          consequence: safeStr(r.consequence, 240),
          clauseRef: safeStr(r.clauseRef, 40) || '相关条款',
          clauseAnchor: r.clauseAnchor ? safeAnchor(r.clauseAnchor, '') || undefined : undefined,
        }))
        .filter((r) => r.title.length > 0 || r.detail.length > 0)
    : [];

  const seenDecIds = new Set<string>();
  const decisionRules: PolicyDecisionRule[] = Array.isArray(raw.decisionRules)
    ? raw.decisionRules
        .filter(isPlainObject)
        .slice(0, 24)
        .map((d, i): PolicyDecisionRule => {
          const tag = d.eligibilityTag;
          const eligibilityTag: 'eligible' | 'conditional' | 'ineligible' =
            tag === 'eligible' || tag === 'conditional' || tag === 'ineligible'
              ? tag
              : 'conditional';
          return {
            id: makeUniqueId(safeAnchor(d.id, `dr-${i + 1}`), seenDecIds),
            scenario: safeStr(d.scenario, 40) || '通用判定',
            condition: safeStr(d.condition, 240),
            outcome: safeStr(d.outcome, 240),
            eligibilityTag,
            exceptions: safeStr(d.exceptions, 220) || undefined,
            clauseRef: safeStr(d.clauseRef, 40) || '相关条款',
            clauseAnchor: d.clauseAnchor ? safeAnchor(d.clauseAnchor, '') || undefined : undefined,
          };
        })
        .filter((d) => d.condition.length > 0 && d.outcome.length > 0)
    : [];

  const procedures: PolicyProcedureStep[] = Array.isArray(raw.procedures)
    ? raw.procedures
        .filter(isPlainObject)
        .slice(0, 16)
        .map((p, i): PolicyProcedureStep => ({
          step: Math.max(1, Math.min(99, Math.floor(Number(p.step) || i + 1))),
          title: safeStr(p.title, 100),
          actor: safeStr(p.actor, 60) || '经办人',
          deadline: safeStr(p.deadline, 80) || '按通知时间',
          action: safeStr(p.action, 320),
          clauseRef: safeStr(p.clauseRef, 40) || undefined,
          clauseAnchor: p.clauseAnchor ? safeAnchor(p.clauseAnchor, '') || undefined : undefined,
        }))
        .filter((p) => p.title.length > 0 || p.action.length > 0)
    : [];

  const seenCkIds = new Set<string>();
  const checklist: PolicyChecklistItem[] = Array.isArray(raw.checklist)
    ? raw.checklist
        .filter(isPlainObject)
        .slice(0, 20)
        .map((c, i): PolicyChecklistItem => ({
          id: makeUniqueId(safeAnchor(c.id, `ck-${i + 1}`), seenCkIds),
          label: safeStr(c.label, 180),
          required: c.required !== false,
          note: safeStr(c.note, 200) || undefined,
          clauseRef: safeStr(c.clauseRef, 40) || undefined,
        }))
        .filter((c) => c.label.length > 0)
    : [];

  const seenFaqIds = new Set<string>();
  const faqs: PolicyFaqItem[] = Array.isArray(raw.faqs)
    ? raw.faqs
        .filter(isPlainObject)
        .slice(0, 16)
        .map((f, i): PolicyFaqItem => ({
          id: makeUniqueId(safeAnchor(f.id, `faq-${i + 1}`), seenFaqIds),
          question: safeStr(f.question, 180),
          answer: safeStr(f.answer, 420),
          trapWarning: safeStr(f.trapWarning, 240) || undefined,
          clauseRef: safeStr(f.clauseRef, 40) || undefined,
          clauseAnchor: f.clauseAnchor ? safeAnchor(f.clauseAnchor, '') || undefined : undefined,
        }))
        .filter((f) => f.question.length > 0 && f.answer.length > 0)
    : [];

  const seenClauseIds = new Set<string>();
  const clauses: PolicyClauseItem[] = Array.isArray(raw.clauses)
    ? raw.clauses
        .filter(isPlainObject)
        .slice(0, 60)
        .map((cl, i): PolicyClauseItem => ({
          id: makeUniqueId(safeAnchor(cl.id, `clause-${pad2(i + 1)}`), seenClauseIds),
          clauseNo: safeStr(cl.clauseNo, 32) || `第${i + 1}条`,
          chapter: safeStr(cl.chapter, 80) || '正文条款',
          title: safeStr(cl.title, 100),
          body: safeStr(cl.body, 1500),
        }))
        .filter((cl) => cl.body.length > 0)
    : [];

  const hasContent =
    scope.summary.length > 0 ||
    redLines.length > 0 ||
    decisionRules.length > 0 ||
    procedures.length > 0 ||
    checklist.length > 0 ||
    faqs.length > 0 ||
    clauses.length > 0;

  if (!hasContent) return undefined;

  return {
    scope,
    redLines,
    decisionRules,
    procedures,
    checklist,
    faqs,
    clauses: clauses.length > 0 ? clauses : undefined,
  };
}

export function normalizeCourseQuizzes(raw: unknown): CoursePackQuizItem[] {
  if (!Array.isArray(raw)) return [];
  const out: CoursePackQuizItem[] = [];
  const seenIds = new Set<string>();
  for (let i = 0; i < raw.length && out.length < 24; i += 1) {
    const item = raw[i];
    if (!isPlainObject(item)) continue;
    const question = safeStr(item.question, 300);
    const opts = Array.isArray(item.options)
      ? item.options.slice(0, 4).map((o) => safeStr(o, 200))
      : [];
    const ans = Number(item.answerIndex);
    const explanation = safeStr(item.explanation, 500);
    if (
      !question ||
      opts.length !== 4 ||
      opts.some((o) => !o) ||
      !Number.isInteger(ans) ||
      ans < 0 ||
      ans > 3
    ) {
      continue;
    }
    out.push({
      id: makeUniqueId(safeAnchor(item.id, `cq-${out.length + 1}`), seenIds),
      question,
      options: [opts[0], opts[1], opts[2], opts[3]],
      answerIndex: ans as 0 | 1 | 2 | 3,
      explanation: explanation || '请对照课程要点核验该选项。',
      trapNote: safeStr(item.trapNote, 320) || undefined,
    });
  }
  return out;
}

export function normalizeMaterialTranslationPack(
  raw: unknown
): MaterialTranslationPack | undefined {
  if (!isPlainObject(raw)) return undefined;
  const strArr = (v: unknown, max: number, itemMax: number): string[] | undefined => {
    if (!Array.isArray(v)) return undefined;
    const list = v.map((s) => safeStr(s, itemMax)).slice(0, max);
    return list.some(Boolean) ? list : undefined;
  };
  const title = safeStr(raw.title, 180) || undefined;
  const summary = safeStr(raw.summary, 900) || undefined;
  const outline = strArr(raw.outline, 30, 160);
  const keyPoints = strArr(raw.keyPoints, 16, 360);
  const pitfalls = strArr(raw.pitfalls, 12, 360);
  const glossaryDefinitions = strArr(raw.glossaryDefinitions, 20, 340);

  let flashcardDrafts: MaterialFlashcardDraft[] | undefined;
  if (Array.isArray(raw.flashcardDrafts)) {
    const list = raw.flashcardDrafts
      .filter(isPlainObject)
      .slice(0, 16)
      .map((c) => ({ q: safeStr(c.q, 300), a: safeStr(c.a, 500) }))
      .filter((c) => c.q.length > 0 || c.a.length > 0);
    if (list.length > 0) flashcardDrafts = list;
  }

  let courseQuizzes: MaterialTranslationQuizItem[] | undefined;
  if (Array.isArray(raw.courseQuizzes)) {
    const list: MaterialTranslationQuizItem[] = [];
    for (let i = 0; i < raw.courseQuizzes.length && list.length < 24; i += 1) {
      const q = raw.courseQuizzes[i];
      if (!isPlainObject(q)) continue;
      const question = safeStr(q.question, 360);
      const opts = Array.isArray(q.options)
        ? q.options.slice(0, 4).map((o) => safeStr(o, 240))
        : [];
      const explanation = safeStr(q.explanation, 600);
      if (!question || opts.length !== 4 || opts.some((o) => !o)) continue;
      const trapNote = safeStr(q.trapNote, 360) || undefined;
      list.push({
        question,
        options: [opts[0], opts[1], opts[2], opts[3]],
        explanation,
        ...(trapNote ? { trapNote } : {}),
      });
    }
    if (list.length > 0) courseQuizzes = list;
  }

  const policy = normalizePolicyAnalysis(raw.policy);
  const engine = safeStr(raw.engine, 40) || undefined;
  const generatedAt =
    typeof raw.generatedAt === 'number' && Number.isFinite(raw.generatedAt) && raw.generatedAt > 0
      ? Math.floor(raw.generatedAt)
      : undefined;

  if (
    !title &&
    !summary &&
    !outline &&
    !keyPoints &&
    !pitfalls &&
    !glossaryDefinitions &&
    !flashcardDrafts &&
    !courseQuizzes &&
    !policy
  ) {
    return undefined;
  }

  return {
    ...(title ? { title } : {}),
    ...(summary ? { summary } : {}),
    ...(outline ? { outline } : {}),
    ...(keyPoints ? { keyPoints } : {}),
    ...(pitfalls ? { pitfalls } : {}),
    ...(glossaryDefinitions ? { glossaryDefinitions } : {}),
    ...(flashcardDrafts ? { flashcardDrafts } : {}),
    ...(courseQuizzes ? { courseQuizzes } : {}),
    ...(policy ? { policy } : {}),
    ...(engine ? { engine } : {}),
    ...(generatedAt ? { generatedAt } : {}),
  };
}

/**
 * Validate and hydrate a FinDeck Agent Document Pack (`.findeck.json`, schema `findeck-pack/v1`).
 * Blocks prototype pollution, enforces strict payload caps, and generates clean clause Markdown if rawText is omitted.
 */
export function parseFinDeckPackJson(
  jsonText: string
): { ok: true; pack: ParsedDocumentPack } | { ok: false; error: string } {
  if (typeof jsonText !== 'string' || !jsonText.trim()) {
    return { ok: false, error: '知识包 JSON 内容为空。 / Document pack JSON is empty.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return { ok: false, error: 'JSON 语法格式有误，请检查引号与逗号。 / Malformed JSON syntax.' };
  }

  if (!isPlainObject(parsed)) {
    return { ok: false, error: '知识包根节点必须是 JSON 对象。 / Pack root must be a JSON object.' };
  }

  if (hasForbiddenKeyDeep(parsed)) {
    return {
      ok: false,
      error: '检测到非法原型链键名（__proto__/constructor/prototype），已拒绝导入。 / Prototype pollution key rejected.',
    };
  }

  if (parsed.schema !== 'findeck-pack/v1') {
    return {
      ok: false,
      error: '仅支持 schema 为 "findeck-pack/v1" 的 FinDeck 知识包。 / Expected schema: "findeck-pack/v1".',
    };
  }

  const docTypeRaw = safeStr(parsed.docType, 20).toLowerCase() as DocumentType;
  if (!ALLOWED_DOC_TYPES.has(docTypeRaw)) {
    return {
      ok: false,
      error: 'docType 必须为 "course"、"policy" 或 "general"。 / Invalid docType.',
    };
  }

  const title = safeStr(parsed.title, 140);
  if (!title) {
    return { ok: false, error: '知识包缺少必填字段 title。 / Missing required title.' };
  }

  const summary = safeStr(parsed.summary, 600);
  if (!summary) {
    return { ok: false, error: '知识包缺少必填字段 summary。 / Missing required summary.' };
  }

  const moduleRaw = safeStr(parsed.moduleTag, 20).toLowerCase() as MaterialModuleTag;
  const moduleTag: MaterialModuleTag = ALLOWED_MODULES.has(moduleRaw) ? moduleRaw : 'general';
  let visibility: MaterialVisibility = 'public';
  if (parsed.visibility !== undefined) {
    if (parsed.visibility === 'public' || parsed.visibility === 'private') {
      visibility = parsed.visibility;
    } else {
      return {
        ok: false,
        error: 'visibility 字段仅允许 "public" 或 "private"（为防止私密内容误公开已拦截）。 / Invalid visibility value.',
      };
    }
  }
  const rawCatalogSec = safeStr(parsed.catalogSection, 24).toLowerCase() as CatalogSectionId;
  const catalogSection: CatalogSectionId | undefined = ALLOWED_CATALOG_SECTIONS.has(rawCatalogSec)
    ? rawCatalogSec
    : undefined;
  const catalogGroup = safeStr(parsed.catalogGroup, 32) || undefined;
  const domainLabel = safeStr(parsed.domainLabel, 60) || undefined;
  const tags = Array.isArray(parsed.tags)
    ? parsed.tags.map((t) => safeStr(t, 28)).filter(Boolean).slice(0, 8)
    : undefined;

  const policy = normalizePolicyAnalysis(parsed.policy);
  if (docTypeRaw === 'policy' && !policy) {
    return {
      ok: false,
      error:
        'docType 为 "policy" 时必须提供有效的 policy 结构（redLines / decisionRules / procedures / clauses 等）。 / Policy packs require a valid policy structure (redLines, decisionRules, procedures, or clauses).',
    };
  }

  const courseQuizzes = normalizeCourseQuizzes(parsed.courseQuizzes);

  const strArray = (v: unknown, max: number, itemMax: number): string[] =>
    Array.isArray(v)
      ? v.map((s) => safeStr(s, itemMax)).filter(Boolean).slice(0, max)
      : [];

  const outline: MaterialHeading[] = Array.isArray(parsed.outline)
    ? parsed.outline
        .filter(isPlainObject)
        .slice(0, 30)
        .map((h, i) => {
          const lv = Number(h.level);
          const level = (lv >= 1 && lv <= 4 ? lv : 2) as 1 | 2 | 3 | 4;
          const text = safeStr(h.text, 120);
          return {
            level,
            text,
            anchor: safeAnchor(h.anchor, slugifyHeading(text, i)),
          };
        })
        .filter((h) => h.text.length > 0)
    : policy?.clauses
      ? policy.clauses.slice(0, 20).map((cl) => ({
          level: 2 as const,
          text: `${cl.clauseNo} ${cl.title}`.trim(),
          anchor: cl.id,
        }))
      : [];

  const glossary = Array.isArray(parsed.glossary)
    ? parsed.glossary
        .filter(isPlainObject)
        .slice(0, 20)
        .map((g) => ({
          termZh: safeStr(g.termZh, 60),
          termEn: safeStr(g.termEn, 80),
          definition: safeStr(g.definition, 260),
        }))
        .filter((g) => g.termZh.length > 0 || g.termEn.length > 0)
    : [];

  const flashcardDrafts = Array.isArray(parsed.flashcardDrafts)
    ? parsed.flashcardDrafts
        .filter(isPlainObject)
        .slice(0, 16)
        .map((c) => ({
          q: safeStr(c.q, 240),
          a: safeStr(c.a, 420),
        }))
        .filter((c) => c.q.length > 0 && c.a.length > 0)
    : [];

  let rawText = safeStr(parsed.rawText, MAX_PACK_RAW_TEXT);
  if (!rawText && policy?.clauses && policy.clauses.length > 0) {
    const lines: string[] = [`# ${title}`, '', `> ${summary}`, ''];
    for (let i = 0; i < policy.clauses.length; i += 1) {
      const cl = policy.clauses[i];
      lines.push(`### ${cl.clauseNo} ${cl.title}`.trim());
      lines.push(cl.body);
      lines.push('');
    }
    rawText = lines.join('\n');
  } else if (!rawText) {
    rawText = `# ${title}\n\n${summary}`;
  }

  const charCount = rawText.replace(/\s+/g, '').length;
  const enWords = (rawText.match(/[A-Za-z0-9]+(?:[-'][A-Za-z0-9]+)*/g) ?? []).length;
  const zhChars = (rawText.match(/[\u4e00-\u9fff]/g) ?? []).length;
  const wordCount = Math.max(1, zhChars + enWords);
  const bilingualRatio =
    wordCount > 0
      ? Math.min(1, Math.round(((Math.min(zhChars, enWords) * 2) / wordCount) * 100) / 100)
      : 0;

  const i18nEn = normalizeMaterialTranslationPack(parsed.i18nEn);

  const analysis: MaterialAnalysis = {
    docType: docTypeRaw,
    catalogSection,
    catalogGroup,
    domainLabel,
    tags,
    summary,
    charCount,
    wordCount,
    estimatedReadMinutes: Math.max(1, Math.ceil(wordCount / 280)),
    bilingualRatio,
    suggestedModule: moduleTag,
    outline,
    keyPoints: strArray(parsed.keyPoints, 16, 260),
    formulas: strArray(parsed.formulas, 16, 220),
    pitfalls: strArray(parsed.pitfalls, 12, 260),
    glossary,
    flashcardDrafts,
    policy,
    courseQuizzes: courseQuizzes.length > 0 ? courseQuizzes : undefined,
    ...(i18nEn ? { i18nEn } : {}),
    aiEnhanced: true,
  };

  if (utf8ByteLength(JSON.stringify(analysis)) > MAX_PACK_ANALYSIS_BYTES) {
    return {
      ok: false,
      error:
        '知识包结构化分析体积超过 128 KB 上限，请精简长条款文本（完整原文请放到 rawText 或附挂原文件）。 / Structured analysis exceeds 128 KB limit.',
    };
  }

  return {
    ok: true,
    pack: {
      title,
      docType: docTypeRaw,
      moduleTag,
      visibility,
      analysis,
      rawText,
    },
  };
}

const VALID_MODULE_IDS = new Set<ModuleId>(['m1', 'm2', 'm3', 'm4', 'm5', 'm6']);
const RESERVED_COURSE_SLUGS = new Set([
  'frm',
  'acct',
  'marx',
  'builtin',
  'general',
  'all',
  'default',
  'course',
  'policy',
]);
const ALLOWED_DIAGRAMS = new Set<NonNullable<KnowledgePoint['diagram']>>([
  'term-structure',
  'ccp-waterfall',
  'bsm-payoff',
  'accounting-equation',
]);
const COURSE_SLUG_RE = /^[a-z][a-z0-9_-]{1,23}$/;
const HTML_TAG_RE = /<[a-z/][^>]*>/i;
const MAX_COURSE_PACK_FILE_BYTES = 1_500_000;
const INLINE_COURSE_PACK_ANALYSIS_CAP = 112 * 1024;

function hasForbiddenCardMarkup(text: string): boolean {
  return HTML_TAG_RE.test(text) || text.indexOf('**') >= 0;
}

/**
 * Strips leading/trailing Markdown code fences (e.g. ```json ... ```) when users
 * paste AI-generated JSON packs directly into the FinDeck uploader.
 */
export function stripMarkdownJsonFence(raw: string): string {
  const trimmed = raw.replace(/^\uFEFF/, '').trim();
  const fenced = /^```(?:json|jsonc)?\s*\r?\n([\s\S]*?)\r?\n```\s*$/i.exec(trimmed);
  if (fenced) {
    return fenced[1].trim();
  }
  return trimmed;
}

/**
 * Strict, fail-closed validator & normalizer for `CoursePackDataV2` (used by both
 * `findeck-course/v2` import and Edge Function / IndexedDB hydration).
 */
export function normalizeCoursePackDataV2(
  raw: unknown
): { ok: true; course: CoursePackDataV2 } | { ok: false; error: string } {
  if (!isPlainObject(raw)) {
    return { ok: false, error: '课程包数据必须是对象。 / Course pack must be a JSON object.' };
  }
  if (hasForbiddenKeyDeep(raw)) {
    return {
      ok: false,
      error:
        '检测到非法原型链键名或过深嵌套结构，已拒绝导入。 / Prototype pollution or deep nesting rejected.',
    };
  }

  const slug = safeStr(raw.slug, 32).toLowerCase();
  if (!COURSE_SLUG_RE.test(slug)) {
    return {
      ok: false,
      error:
        '课程标识 slug 必须为 2–24 位小写字母开头（仅限 a-z、0-9、-、_，如 "macro" 或 "corp-fin"）。 / Invalid course slug.',
    };
  }
  if (RESERVED_COURSE_SLUGS.has(slug)) {
    return {
      ok: false,
      error: `课程标识 "${slug}" 为内置保留名，请更换其他英文短标识。 / Reserved course slug "${slug}".`,
    };
  }

  const titleZh = safeStr(raw.titleZh, 120);
  if (!titleZh) {
    return { ok: false, error: '课程包缺少必填字段 titleZh。 / Missing required titleZh.' };
  }
  const titleEn = safeStr(raw.titleEn, 140) || titleZh;
  const groupZh = safeStr(raw.groupZh, 32) || titleZh.slice(0, 32);
  const groupEn = safeStr(raw.groupEn, 48) || groupZh;
  const summaryZh = safeStr(raw.summaryZh, 500);
  if (!summaryZh) {
    return { ok: false, error: '课程包缺少必填字段 summaryZh。 / Missing required summaryZh.' };
  }
  const summaryEn = safeStr(raw.summaryEn, 500) || '';
  const bilingual = raw.bilingual === true;

  // 1. Modules (1..6, unique m1..m6)
  if (!Array.isArray(raw.modules) || raw.modules.length === 0 || raw.modules.length > 6) {
    return {
      ok: false,
      error: 'modules 必须包含 1 至 6 个模块（id 位于 m1..m6）。 / modules must have 1 to 6 entries.',
    };
  }
  const modules: ModuleMeta[] = [];
  const declaredMods = new Set<ModuleId>();
  for (let i = 0; i < raw.modules.length; i += 1) {
    const m = raw.modules[i];
    if (!isPlainObject(m)) {
      return { ok: false, error: `modules[${i}] 格式无效。 / Invalid module object at index ${i}.` };
    }
    const idRaw = safeStr(m.id, 8).toLowerCase() as ModuleId;
    if (!VALID_MODULE_IDS.has(idRaw)) {
      return {
        ok: false,
        error: `modules[${i}].id 必须为 m1..m6（收到 "${String(m.id ?? '')}"）。 / Invalid module id.`,
      };
    }
    if (declaredMods.has(idRaw)) {
      return { ok: false, error: `modules 存在重复模块 id "${idRaw}"。 / Duplicate module id "${idRaw}".` };
    }
    declaredMods.add(idRaw);
    const mTitleZh = safeStr(m.titleZh, 90);
    if (!mTitleZh) {
      return { ok: false, error: `模块 ${idRaw} 缺少 titleZh。 / Module ${idRaw} missing titleZh.` };
    }
    modules.push({
      id: idRaw,
      code: safeStr(m.code, 12) || idRaw.toUpperCase(),
      titleZh: mTitleZh,
      titleEn: safeStr(m.titleEn, 110) || mTitleZh,
      summaryZh: safeStr(m.summaryZh, 260),
      summaryEn: safeStr(m.summaryEn, 260),
    });
  }

  // 2. Spine nodes (optional fallback from first <=4 modules if omitted, else 1..6 validated)
  const spine: SpineNode[] = [];
  if (Array.isArray(raw.spine) && raw.spine.length > 0) {
    if (raw.spine.length > 6) {
      return { ok: false, error: 'spine 逻辑主线节点不能超过 6 个。 / spine exceeds max 6 nodes.' };
    }
    for (let i = 0; i < raw.spine.length; i += 1) {
      const s = raw.spine[i];
      if (!isPlainObject(s)) {
        return { ok: false, error: `spine[${i}] 格式无效。 / Invalid spine node at index ${i}.` };
      }
      const modRaw = safeStr(s.mod, 8).toLowerCase() as ModuleId;
      if (!declaredMods.has(modRaw)) {
        return {
          ok: false,
          error: `spine[${i}].mod ("${modRaw}") 未在 modules 中声明。 / Spine mod not declared in modules.`,
        };
      }
      const sTitleZh = safeStr(s.titleZh, 80);
      if (!sTitleZh) {
        return { ok: false, error: `spine[${i}] 缺少 titleZh。 / Spine node missing titleZh.` };
      }
      spine.push({
        step: safeStr(s.step, 8) || pad2(i + 1),
        mod: modRaw,
        titleZh: sTitleZh,
        titleEn: safeStr(s.titleEn, 100) || sTitleZh,
        subtitleZh: safeStr(s.subtitleZh, 200),
        subtitleEn: safeStr(s.subtitleEn, 200),
      });
    }
  } else {
    const fallbackMods = modules.slice(0, 4);
    for (let i = 0; i < fallbackMods.length; i += 1) {
      const fm = fallbackMods[i];
      spine.push({
        step: pad2(i + 1),
        mod: fm.id,
        titleZh: fm.titleZh,
        titleEn: fm.titleEn,
        subtitleZh: fm.summaryZh || fm.titleZh,
        subtitleEn: fm.summaryEn || fm.titleEn,
      });
    }
  }

  // 3. Knowledge Points (1..48, strict slug namespace)
  if (
    !Array.isArray(raw.knowledgePoints) ||
    raw.knowledgePoints.length === 0 ||
    raw.knowledgePoints.length > 48
  ) {
    return {
      ok: false,
      error:
        'knowledgePoints 必须包含 1 至 48 个知识点。 / knowledgePoints must contain 1 to 48 entries.',
    };
  }
  const knowledgePoints: KnowledgePoint[] = [];
  const kpById = new Map<string, KnowledgePoint>();
  const kpPrefix = `kp-${slug}-`;
  const modById = new Map<ModuleId, ModuleMeta>(modules.map((m) => [m.id, m]));

  for (let i = 0; i < raw.knowledgePoints.length; i += 1) {
    const k = raw.knowledgePoints[i];
    if (!isPlainObject(k)) {
      return { ok: false, error: `knowledgePoints[${i}] 格式无效。 / Invalid KP object.` };
    }
    const id = safeAnchor(k.id, '');
    if (!id || !id.startsWith(kpPrefix)) {
      return {
        ok: false,
        error: `知识点 id "${String(k.id ?? '')}" 必须以 "${kpPrefix}" 开头以隔离跨课命名空间。 / KP id must start with "${kpPrefix}".`,
      };
    }
    if (kpById.has(id)) {
      return { ok: false, error: `知识点 id "${id}" 重复。 / Duplicate KP id "${id}".` };
    }
    const mod = safeStr(k.mod, 8).toLowerCase() as ModuleId;
    if (!declaredMods.has(mod)) {
      return {
        ok: false,
        error: `知识点 ${id} 的 mod ("${mod}") 未在 modules 中声明。 / KP mod not declared.`,
      };
    }
    const kpTitleZh = safeStr(k.titleZh, 140);
    const essenceZh = safeStr(k.essenceZh, 600);
    if (!kpTitleZh || !essenceZh) {
      return {
        ok: false,
        error: `知识点 ${id} 缺少 titleZh 或 essenceZh。 / KP ${id} missing titleZh or essenceZh.`,
      };
    }
    const headersZh = Array.isArray(k.headersZh)
      ? k.headersZh.map((h) => safeStr(h, 60)).filter(Boolean).slice(0, 6)
      : [];
    if (headersZh.length < 2) {
      return {
        ok: false,
        error: `知识点 ${id} 的对比表 headersZh 至少需要 2 列。 / KP ${id} needs >= 2 table columns.`,
      };
    }
    const headersEn = Array.isArray(k.headersEn)
      ? k.headersEn.map((h) => safeStr(h, 60)).slice(0, headersZh.length)
      : [];

    if (!Array.isArray(k.rows) || k.rows.length < 2 || k.rows.length > 16) {
      return {
        ok: false,
        error: `知识点 ${id} 的对比表 rows 须包含 2 至 16 行。 / KP ${id} needs 2 to 16 table rows.`,
      };
    }
    const rows: Array<{ zh: string[]; en: string[] }> = [];
    for (let r = 0; r < k.rows.length; r += 1) {
      const rowObj = k.rows[r];
      if (!isPlainObject(rowObj) || !Array.isArray(rowObj.zh)) {
        return { ok: false, error: `知识点 ${id} 第 ${r + 1} 行表格格式无效。 / Invalid table row in ${id}.` };
      }
      const zhCells = rowObj.zh.map((c) => safeStr(c, 360));
      if (zhCells.length !== headersZh.length) {
        return {
          ok: false,
          error: `知识点 ${id} 第 ${r + 1} 行列数 (${zhCells.length}) 与表头 (${headersZh.length}) 不一致。 / Row column mismatch in ${id}.`,
        };
      }
      const enCellsRaw = Array.isArray(rowObj.en)
        ? rowObj.en.slice(0, headersZh.length).map((c) => safeStr(c, 360))
        : [];
      const enCells =
        enCellsRaw.length > 0
          ? Array.from({ length: headersZh.length }, (_, idx) => enCellsRaw[idx] ?? '')
          : [];
      rows.push({ zh: zhCells, en: enCells });
    }

    let figure: KnowledgeFigure | undefined;
    if (isPlainObject(k.figure)) {
      const fKind = k.figure.kind === 'cycle' ? 'cycle' : 'flow';
      const fTitleZh = safeStr(k.figure.titleZh, 80);
      const fNodesZh = Array.isArray(k.figure.nodesZh)
        ? k.figure.nodesZh.map((n) => safeStr(n, 80)).filter(Boolean).slice(0, 8)
        : [];
      if (fTitleZh && fNodesZh.length >= 2) {
        const fNodesEn = Array.isArray(k.figure.nodesEn)
          ? k.figure.nodesEn.map((n) => safeStr(n, 90)).filter(Boolean).slice(0, fNodesZh.length)
          : undefined;
        figure = {
          kind: fKind,
          titleZh: fTitleZh,
          ...(safeStr(k.figure.titleEn, 100) ? { titleEn: safeStr(k.figure.titleEn, 100) } : {}),
          nodesZh: fNodesZh,
          ...(fNodesEn && fNodesEn.length === fNodesZh.length ? { nodesEn: fNodesEn } : {}),
          ...(safeStr(k.figure.captionZh, 220) ? { captionZh: safeStr(k.figure.captionZh, 220) } : {}),
          ...(safeStr(k.figure.captionEn, 220) ? { captionEn: safeStr(k.figure.captionEn, 220) } : {}),
        };
      }
    }

    const rawDiagram = safeStr(k.diagram, 32) as NonNullable<KnowledgePoint['diagram']>;
    const diagram = ALLOWED_DIAGRAMS.has(rawDiagram) ? rawDiagram : undefined;
    const modMeta = modById.get(mod)!;

    const kp: KnowledgePoint = {
      id,
      mod,
      modLabelZh: safeStr(k.modLabelZh, 60) || `${modMeta.code} · ${modMeta.titleZh}`,
      modLabelEn: safeStr(k.modLabelEn, 80) || `${modMeta.code} · ${modMeta.titleEn}`,
      anchor: safeStr(k.anchor, 60) || `${modMeta.code}-${i + 1}`,
      ...(safeStr(k.anchorEn, 80) ? { anchorEn: safeStr(k.anchorEn, 80) } : {}),
      titleZh: kpTitleZh,
      titleEn: safeStr(k.titleEn, 160) || kpTitleZh,
      essenceZh,
      essenceEn: safeStr(k.essenceEn, 600),
      headersZh,
      headersEn,
      rows,
      formula: safeStr(k.formula, 360),
      ...(safeStr(k.formulaEn, 360) ? { formulaEn: safeStr(k.formulaEn, 360) } : {}),
      pitfallZh: safeStr(k.pitfallZh, 600) || '注意结合核心本质与对比表辨析易混条件。',
      pitfallEn: safeStr(k.pitfallEn, 600),
      ...(diagram ? { diagram } : {}),
      ...(figure ? { figure } : {}),
    };
    kpById.set(id, kp);
    knowledgePoints.push(kp);
  }

  // 4. SM-2 Flashcards (1..96, strictly plain text, valid kpId & mod)
  if (!Array.isArray(raw.flashcards) || raw.flashcards.length === 0 || raw.flashcards.length > 96) {
    return {
      ok: false,
      error: 'flashcards 必须包含 1 至 96 张 SM-2 闪卡。 / flashcards must contain 1 to 96 cards.',
    };
  }
  const flashcards: Flashcard[] = [];
  const seenCardIds = new Set<string>();
  const cardPrefix = `${slug}-c`;

  for (let i = 0; i < raw.flashcards.length; i += 1) {
    const c = raw.flashcards[i];
    if (!isPlainObject(c)) {
      return { ok: false, error: `flashcards[${i}] 格式无效。 / Invalid flashcard object.` };
    }
    const id = safeAnchor(c.id, '');
    if (!id || !id.startsWith(cardPrefix)) {
      return {
        ok: false,
        error: `闪卡 id "${String(c.id ?? '')}" 必须以 "${cardPrefix}" 开头（如 ${cardPrefix}01）。 / Card id must start with "${cardPrefix}".`,
      };
    }
    if (seenCardIds.has(id)) {
      return { ok: false, error: `闪卡 id "${id}" 重复。 / Duplicate flashcard id "${id}".` };
    }
    seenCardIds.add(id);

    const kpId = safeAnchor(c.kpId, '');
    const targetKp = kpById.get(kpId);
    if (!targetKp) {
      return {
        ok: false,
        error: `闪卡 ${id} 关联的 kpId "${kpId}" 不存在。 / Card ${id} references missing kpId "${kpId}".`,
      };
    }
    const mod = (safeStr(c.mod, 8).toLowerCase() || targetKp.mod) as ModuleId;
    if (mod !== targetKp.mod) {
      return {
        ok: false,
        error: `闪卡 ${id} 的 mod (${mod}) 与关联知识点 ${kpId} (${targetKp.mod}) 不一致。 / Card mod mismatch.`,
      };
    }
    const qZh = safeStr(c.qZh, 280);
    const aZh = safeStr(c.aZh, 700);
    const qEn = safeStr(c.qEn, 280);
    const aEn = safeStr(c.aEn, 700);
    if (!qZh || !aZh) {
      return { ok: false, error: `闪卡 ${id} 缺少 qZh 或 aZh。 / Card ${id} missing qZh or aZh.` };
    }
    if (
      hasForbiddenCardMarkup(qZh) ||
      hasForbiddenCardMarkup(aZh) ||
      hasForbiddenCardMarkup(qEn) ||
      hasForbiddenCardMarkup(aEn)
    ) {
      return {
        ok: false,
        error: `闪卡 ${id} 含 HTML 标签或 Markdown 粗体 (**)，闪卡正文必须为纯文本。 / Card ${id} must be plain text (zero HTML or **).`,
      };
    }
    const takeawaysZh = Array.isArray(c.takeawaysZh)
      ? c.takeawaysZh.map((t) => safeStr(t, 180)).filter(Boolean).slice(0, 6)
      : undefined;
    const takeawaysEn = Array.isArray(c.takeawaysEn)
      ? c.takeawaysEn.map((t) => safeStr(t, 180)).filter(Boolean).slice(0, 6)
      : undefined;
    if (
      (takeawaysZh && takeawaysZh.some(hasForbiddenCardMarkup)) ||
      (takeawaysEn && takeawaysEn.some(hasForbiddenCardMarkup))
    ) {
      return {
        ok: false,
        error: `闪卡 ${id} 的 takeaways 含 HTML 或 ** 粗体。 / Card takeaways must be plain text.`,
      };
    }
    const formula = safeStr(c.formula, 260) || undefined;
    const formulaEn = safeStr(c.formulaEn, 260) || undefined;

    flashcards.push({
      id,
      kpId,
      mod,
      qZh,
      qEn,
      aZh,
      aEn,
      ...(takeawaysZh && takeawaysZh.length > 0 ? { takeawaysZh } : {}),
      ...(takeawaysEn && takeawaysEn.length > 0 ? { takeawaysEn } : {}),
      ...(formula ? { formula } : {}),
      ...(formulaEn ? { formulaEn } : {}),
    });
  }

  // 5. Interactive Quizzes (1..96, 4 unique options, valid kpId & mod)
  if (!Array.isArray(raw.quizzes) || raw.quizzes.length === 0 || raw.quizzes.length > 96) {
    return {
      ok: false,
      error: 'quizzes 必须包含 1 至 96 道单选题。 / quizzes must contain 1 to 96 questions.',
    };
  }
  const quizzes: QuizQuestion[] = [];
  const seenQuizIds = new Set<string>();
  const quizPrefix = `${slug}-q`;

  for (let i = 0; i < raw.quizzes.length; i += 1) {
    const q = raw.quizzes[i];
    if (!isPlainObject(q)) {
      return { ok: false, error: `quizzes[${i}] 格式无效。 / Invalid quiz object.` };
    }
    const id = safeAnchor(q.id, '');
    if (!id || !id.startsWith(quizPrefix)) {
      return {
        ok: false,
        error: `题目 id "${String(q.id ?? '')}" 必须以 "${quizPrefix}" 开头（如 ${quizPrefix}01）。 / Quiz id must start with "${quizPrefix}".`,
      };
    }
    if (seenQuizIds.has(id)) {
      return { ok: false, error: `题目 id "${id}" 重复。 / Duplicate quiz id "${id}".` };
    }
    seenQuizIds.add(id);

    const kpId = safeAnchor(q.kpId, '');
    const targetKp = kpById.get(kpId);
    if (!targetKp) {
      return {
        ok: false,
        error: `题目 ${id} 关联的 kpId "${kpId}" 不存在。 / Quiz ${id} references missing kpId "${kpId}".`,
      };
    }
    const mod = (safeStr(q.mod, 8).toLowerCase() || targetKp.mod) as ModuleId;
    if (mod !== targetKp.mod) {
      return {
        ok: false,
        error: `题目 ${id} 的 mod (${mod}) 与关联知识点 ${kpId} (${targetKp.mod}) 不一致。 / Quiz mod mismatch.`,
      };
    }
    const qZh = safeStr(q.qZh, 420);
    const optsZhRaw = Array.isArray(q.optsZh) ? q.optsZh.map((o) => safeStr(o, 220)) : [];
    if (!qZh || optsZhRaw.length !== 4 || optsZhRaw.some((o) => !o)) {
      return {
        ok: false,
        error: `题目 ${id} 必须包含非空题干和 4 个有效选项 optsZh。 / Quiz ${id} requires qZh and 4 non-empty optsZh.`,
      };
    }
    if (new Set(optsZhRaw.map((o) => o.toLowerCase())).size !== 4) {
      return { ok: false, error: `题目 ${id} 存在重复选项。 / Quiz ${id} has duplicate options.` };
    }
    if (typeof q.ans !== 'number' || !Number.isInteger(q.ans) || q.ans < 0 || q.ans > 3) {
      return { ok: false, error: `题目 ${id} 的答案 ans 必须为 0..3 的整数。 / Quiz ${id} ans must be an integer 0..3.` };
    }
    const ans = q.ans;
    const expZh = safeStr(q.expZh, 600);
    const trapNotesZh = safeStr(q.trapNotesZh, 450);
    if (!expZh || !trapNotesZh) {
      return {
        ok: false,
        error: `题目 ${id} 缺少解析 expZh 或干扰项排雷 trapNotesZh。 / Quiz ${id} missing expZh or trapNotesZh.`,
      };
    }
    const optsEnRaw = Array.isArray(q.optsEn) ? q.optsEn.slice(0, 4).map((o) => safeStr(o, 220)) : [];
    const optsEn: [string, string, string, string] = [
      optsEnRaw[0] ?? '',
      optsEnRaw[1] ?? '',
      optsEnRaw[2] ?? '',
      optsEnRaw[3] ?? '',
    ];

    quizzes.push({
      id,
      kpId,
      mod,
      topicZh: safeStr(q.topicZh, 60) || targetKp.anchor,
      topicEn: safeStr(q.topicEn, 80),
      qZh,
      qEn: safeStr(q.qEn, 420),
      optsZh: [optsZhRaw[0], optsZhRaw[1], optsZhRaw[2], optsZhRaw[3]],
      optsEn,
      ans: ans as 0 | 1 | 2 | 3,
      expZh,
      expEn: safeStr(q.expEn, 600),
      trapNotesZh,
      trapNotesEn: safeStr(q.trapNotesEn, 450),
    });
  }

  return {
    ok: true,
    course: {
      slug,
      titleZh,
      titleEn,
      groupZh,
      groupEn,
      summaryZh,
      summaryEn,
      bilingual,
      modules,
      spine,
      knowledgePoints,
      flashcards,
      quizzes,
    },
  };
}

/**
 * Validate and hydrate a FinDeck Dynamic Course Pack (`schema: "findeck-course/v2"`).
 * Produces a `MaterialAnalysis` fully compatible with both Local IndexedDB and un-redeployed
 * Supabase Edge Functions (compact summary metadata + inline `coursePack` when <= 112 KB,
 * plus canonical JSON stored in rawText / file bytes for lossless L2/L3 hydration).
 */
export function parseFinDeckCoursePackV2(
  jsonText: string
):
  | { ok: true; pack: ParsedDocumentPack; course: CoursePackDataV2; canonicalJson: string }
  | { ok: false; error: string } {
  const cleaned = stripMarkdownJsonFence(jsonText);
  if (!cleaned) {
    return { ok: false, error: '课程包 JSON 内容为空。 / Course pack JSON is empty.' };
  }
  if (utf8ByteLength(cleaned) > MAX_COURSE_PACK_FILE_BYTES) {
    return {
      ok: false,
      error: '课程包体积超过 1.5 MB 上限，请精简冗余文本。 / Course pack exceeds 1.5 MB limit.',
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    return { ok: false, error: 'JSON 语法格式有误，请检查引号、逗号或括号闭合。 / Malformed JSON syntax.' };
  }
  return parseFinDeckCoursePackV2FromObject(parsed);
}

export function parseFinDeckCoursePackV2FromObject(
  parsed: unknown
):
  | { ok: true; pack: ParsedDocumentPack; course: CoursePackDataV2; canonicalJson: string }
  | { ok: false; error: string } {
  if (!isPlainObject(parsed)) {
    return { ok: false, error: '课程包根节点必须是 JSON 对象。 / Pack root must be a JSON object.' };
  }
  if (parsed.schema !== COURSE_PACK_V2_SCHEMA) {
    return {
      ok: false,
      error: `预期 schema 为 "${COURSE_PACK_V2_SCHEMA}"。 / Expected schema: "${COURSE_PACK_V2_SCHEMA}".`,
    };
  }

  let visibility: MaterialVisibility = 'public';
  if (parsed.visibility !== undefined) {
    if (parsed.visibility === 'public' || parsed.visibility === 'private') {
      visibility = parsed.visibility;
    } else {
      return {
        ok: false,
        error: 'visibility 仅允许 "public" 或 "private"。 / Invalid visibility value.',
      };
    }
  }

  const normalized = normalizeCoursePackDataV2(parsed);
  if (!normalized.ok) return normalized;
  const course = normalized.course;

  const userTags = Array.isArray(parsed.tags)
    ? parsed.tags
        .map((t) => safeStr(t, 28))
        .filter((t) => Boolean(t) && t !== COURSE_PACK_V2_TAG)
        .slice(0, 7)
    : [];
  const tags = [COURSE_PACK_V2_TAG, ...userTags];

  const outline: MaterialHeading[] = [];
  for (let i = 0; i < course.modules.length && outline.length < 24; i += 1) {
    const m = course.modules[i];
    outline.push({
      level: 2,
      text: `${m.code} · ${m.titleZh}`,
      anchor: `mod-${m.id}`,
    });
    for (let j = 0; j < course.knowledgePoints.length && outline.length < 24; j += 1) {
      const kp = course.knowledgePoints[j];
      if (kp.mod === m.id) {
        outline.push({
          level: 3,
          text: `${kp.anchor} · ${kp.titleZh}`,
          anchor: kp.id,
        });
      }
    }
  }

  const keyPoints = course.knowledgePoints.slice(0, 12).map((kp) => `${kp.titleZh}：${kp.essenceZh}`.slice(0, 240));
  const formulas = course.knowledgePoints
    .map((kp) => kp.formula.trim())
    .filter(Boolean)
    .slice(0, 12);
  const pitfalls = course.knowledgePoints
    .map((kp) => kp.pitfallZh.trim())
    .filter(Boolean)
    .slice(0, 10);
  const flashcardDrafts = course.flashcards.slice(0, 12).map((c) => ({
    q: c.qZh.slice(0, 240),
    a: c.aZh.slice(0, 420),
  }));
  const courseQuizzes: CoursePackQuizItem[] = course.quizzes.slice(0, 12).map((q) => ({
    id: q.id,
    question: q.qZh.slice(0, 300),
    options: [
      q.optsZh[0].slice(0, 200),
      q.optsZh[1].slice(0, 200),
      q.optsZh[2].slice(0, 200),
      q.optsZh[3].slice(0, 200),
    ],
    answerIndex: q.ans,
    explanation: q.expZh.slice(0, 500),
    trapNote: q.trapNotesZh.slice(0, 320),
  }));

  const canonicalPackJson = JSON.stringify({
    schema: COURSE_PACK_V2_SCHEMA,
    ...course,
    visibility,
    tags: userTags,
  });
  if (utf8ByteLength(canonicalPackJson) > MAX_COURSE_PACK_FILE_BYTES) {
    return {
      ok: false,
      error: '规范化课程包体积超过 1.5 MB 上限。 / Canonical course pack exceeds 1.5 MB limit.',
    };
  }
  const rawText = canonicalPackJson.slice(0, MAX_PACK_RAW_TEXT);
  const proseSample = [
    course.titleZh,
    course.summaryZh,
    ...course.knowledgePoints.map((k) => `${k.titleZh} ${k.essenceZh} ${k.pitfallZh}`),
  ].join('\n');
  const charCount = proseSample.replace(/\s+/g, '').length;
  const enWords = (proseSample.match(/[A-Za-z0-9]+(?:[-'][A-Za-z0-9]+)*/g) ?? []).length;
  const zhChars = (proseSample.match(/[\u4e00-\u9fff]/g) ?? []).length;
  const wordCount = Math.max(1, zhChars + enWords);
  const bilingualRatio =
    wordCount > 0
      ? Math.min(1, Math.round(((Math.min(zhChars, enWords) * 2) / wordCount) * 100) / 100)
      : 0;

  const baseAnalysis: MaterialAnalysis = {
    docType: 'course',
    catalogSection: 'course',
    catalogGroup: course.groupZh,
    domainLabel: `学科课程 · ${course.groupZh}`.slice(0, 60),
    tags,
    summary: course.summaryZh,
    charCount,
    wordCount,
    estimatedReadMinutes: Math.max(2, Math.ceil(wordCount / 260)),
    bilingualRatio,
    suggestedModule: 'general',
    outline,
    keyPoints,
    formulas,
    pitfalls,
    glossary: [],
    flashcardDrafts,
    courseQuizzes,
    aiEnhanced: true,
  };

  // Embed full `coursePack` inline when it fits comfortably below the 128 KB cloud analysis cap;
  // larger courses stay compact in `analysis` and hydrate losslessly from `rawText` / Storage bytes.
  const analysisWithCourse: MaterialAnalysis = { ...baseAnalysis, coursePack: course };
  const finalAnalysis =
    utf8ByteLength(JSON.stringify(analysisWithCourse)) <= INLINE_COURSE_PACK_ANALYSIS_CAP
      ? analysisWithCourse
      : baseAnalysis;

  return {
    ok: true,
    course,
    canonicalJson: canonicalPackJson,
    pack: {
      title: course.titleZh,
      docType: 'course',
      moduleTag: 'general',
      visibility,
      analysis: finalAnalysis,
      rawText,
      isCoursePack: true,
    },
  };
}

/**
 * Unified FinDeck JSON pack dispatcher supporting both `findeck-course/v2`
 * (full interactive Course Workbench) and `findeck-pack/v1` (Policy / Reference Pack).
 * Enforces byte cap BEFORE JSON.parse to prevent main-thread DoS on huge pastes.
 */
export function parseAnyFinDeckPackJson(
  jsonText: string
):
  | { ok: true; pack: ParsedDocumentPack; course?: CoursePackDataV2; canonicalJson?: string }
  | { ok: false; error: string } {
  const cleaned = stripMarkdownJsonFence(jsonText);
  if (!cleaned) {
    return { ok: false, error: '知识包 JSON 内容为空。 / Document pack JSON is empty.' };
  }
  if (utf8ByteLength(cleaned) > MAX_COURSE_PACK_FILE_BYTES) {
    return {
      ok: false,
      error: '知识包体积超过 1.5 MB 上限，请精简冗余文本。 / Pack exceeds 1.5 MB limit.',
    };
  }
  let peek: unknown;
  try {
    peek = JSON.parse(cleaned);
  } catch {
    return { ok: false, error: 'JSON 语法格式有误，请检查引号与逗号。 / Malformed JSON syntax.' };
  }
  if (!isPlainObject(peek)) {
    return { ok: false, error: '知识包根节点必须是 JSON 对象。 / Pack root must be a JSON object.' };
  }
  if (peek.schema === COURSE_PACK_V2_SCHEMA) {
    return parseFinDeckCoursePackV2FromObject(peek);
  }
  if (peek.schema === 'findeck-pack/v1') {
    return parseFinDeckPackJson(cleaned);
  }
  return {
    ok: false,
    error:
      '仅支持 schema 为 "findeck-course/v2"（完整交互课程包）或 "findeck-pack/v1"（规章/资料知识包）的 JSON。 / Expected schema "findeck-course/v2" or "findeck-pack/v1".',
  };
}
