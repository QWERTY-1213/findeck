import type {
  CatalogSectionId,
  CoursePackQuizItem,
  DocumentType,
  MaterialAnalysis,
  MaterialHeading,
  MaterialModuleTag,
  MaterialVisibility,
  PolicyAnalysis,
  PolicyChecklistItem,
  PolicyClauseItem,
  PolicyDecisionRule,
  PolicyFaqItem,
  PolicyProcedureStep,
  PolicyRedLine,
} from '../data/materialsTypes';
import { slugifyHeading } from './markdown';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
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
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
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

function findClauseRefInLine(line: string, fallbackClause?: PolicyClauseItem): { ref: string; anchor?: string } {
  const m = /(第\s*[一二三四五六七八九十百零〇\d]+\s*条|(?:Article|Art\.?)\s*\d+)/i.exec(line);
  if (m) {
    const ref = m[1].replace(/\s+/g, '');
    return { ref, anchor: buildClauseAnchorId(ref) ?? undefined };
  }
  if (fallbackClause) {
    return { ref: fallbackClause.clauseNo, anchor: fallbackClause.id };
  }
  return { ref: '正文相关条款' };
}

/**
 * Deterministic zero-cost Policy 6-panel extractor for raw .md / .docx / .pdf / .txt policies.
 */
export function extractPolicyAnalysis(input: {
  title: string;
  text: string;
  frontmatter?: ParsedFrontmatter;
  outline: MaterialHeading[];
}): PolicyAnalysis {
  const cleanText = input.text.replace(/\r\n?/g, '\n').trim();
  const clauses = extractPolicyClauses(cleanText);
  const rawLines = cleanText
    .split('\n')
    .map((l) => l.replace(/^[\s>*\-•·]+/, '').trim())
    .filter((l) => l.length >= 8);

  // 1. Scope (conservative: never invent an unverified audience if not stated in source text)
  const audienceLine =
    input.frontmatter?.audience ||
    rawLines.find((l) => /(?:适用于|适用对象|面向对象|applies to|eligible students)/i.test(l))?.slice(0, 160) ||
    '未在正文中自动识别到明确适用对象，发布前请核对原文条款。';
  const dateLine =
    input.frontmatter?.effectiveDate ||
    rawLines.find((l) => /(?:20\d{2}\s*年|自.*起施行|生效|修订|effective)/i.test(l))?.slice(0, 80) ||
    '以正文生效条款及当年最新通知为准';
  const bodyLine =
    input.frontmatter?.issuingBody || '教务 / 学工 / 相关业务主管部门口径';

  const scopeSummary =
    input.frontmatter?.summary ||
    rawLines.find((l) => !/^#/.test(l) && l.length >= 20)?.slice(0, 220) ||
    `已从《${input.title}》自动提取红线、判定条件、办事流程与条款锚点，可在发布前人工润色。`;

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
    const refInfo = findClauseRefInLine(line, linkedClause);
    const titlePart = line.split(/[。；;：:]/)[0]?.slice(0, 42) || line.slice(0, 42);
    redLines.push({
      id: `rl-${redLines.length + 1}`,
      severity: isMustNot ? 'must-not' : 'must',
      title: titlePart,
      detail: line.slice(0, 220),
      consequence: isMustNot
        ? '触碰红线可能导致资格取消、记 0 分或纪律处分，请务必对照原文。'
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
    const outcome = parts.length >= 2 ? parts.slice(1).join('，').slice(0, 160) : line.slice(0, 160);
    const ineligible = /(?:取消|不予|不得|记\s*0\s*分|不具备|退学|禁止|否决|ineligible|denied)/i.test(outcome);
    const explicitEligible =
      !ineligible &&
      /(?:可申请|可认定|可参评|具备.*资格|批准|开通|准予|eligible|approved|granted)/i.test(outcome);

    const linkedClause = clauses.find((c) => c.body.includes(line.slice(0, 18)));
    const refInfo = findClauseRefInLine(line, linkedClause);
    const scenario = /奖学金|评奖|评优|综测/i.test(line)
      ? '评奖评优'
      : /缓考|补考|考试|旷考|作弊/i.test(line)
        ? '考核与缓考'
        : /转专业|学分|毕业|体测/i.test(line)
          ? '学分与毕业'
          : /实验|设备|借用|门禁/i.test(line)
            ? '实验与事务'
            : '通用判定';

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
    const isStep = PROC_RE.test(line) || /(?:提交|申报|初审|公示|审批|核验|登记|归还|签字|报备)/.test(line);
    if (!isStep || line.length < 12) continue;
    const deadlineMatch =
      /(?:开学[^，。；;]{1,12}|开考前[^，。；;]{0,8}|截止前[^，。；;]{0,10}|公示期[^，。；;]{0,12}|\d+\s*个?工作日内?|\d+\s*天内?|\d{1,2}:\d{2}\s*前)/.exec(
        line
      );
    const actor = /学院|评审组|导师|管理员|教务/.test(line) ? '审核/管理部门' : '学生本人';
    const linkedClause = clauses.find((c) => c.body.includes(line.slice(0, 16)));
    const refInfo = findClauseRefInLine(line, linkedClause);
    procedures.push({
      step: procedures.length + 1,
      title: line.replace(PROC_RE, '').trim().split(/[，。；：:]/)[0]?.slice(0, 36) || `办理步骤 ${procedures.length + 1}`,
      actor,
      deadline: deadlineMatch ? deadlineMatch[0] : '按当期通知节点',
      action: line.replace(PROC_RE, '').trim().slice(0, 200),
      clauseRef: refInfo.ref,
      clauseAnchor: refInfo.anchor,
    });
    if (procedures.length >= 6) break;
  }

  // 5. Checklist
  const checklist: PolicyChecklistItem[] = [];
  const seenCk = new Set<string>();
  const DOC_RE = /(?:申请表|登记表|成绩单|证明|病历|复印件|扫描件|佐证|证书|承诺书|回执|审批表|审批件|清单)/;
  for (const line of rawLines) {
    if (!DOC_RE.test(line)) continue;
    const clean = line.replace(/^[\d.)、\s]+/, '').slice(0, 110);
    const key = clean.slice(0, 24).toLowerCase();
    if (seenCk.has(key)) continue;
    seenCk.add(key);
    const refInfo = findClauseRefInLine(line);
    checklist.push({
      id: `ck-${checklist.length + 1}`,
      label: clean,
      required: !/(?:如有|按需|可选|仅.*需要|optional)/i.test(line),
      clauseRef: refInfo.ref !== '正文相关条款' ? refInfo.ref : undefined,
    });
    if (checklist.length >= 8) break;
  }

  // 6. FAQs
  const faqs: PolicyFaqItem[] = [];
  for (let i = 0; i < rawLines.length && faqs.length < 6; i += 1) {
    const line = rawLines[i];
    if (/^(?:Q\d*|问)[：:.]/i.test(line) || (line.endsWith('？') && line.length <= 80)) {
      const nextLine = rawLines[i + 1] && !rawLines[i + 1].startsWith('#') ? rawLines[i + 1] : '';
      if (nextLine) {
        const refInfo = findClauseRefInLine(`${line} ${nextLine}`);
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
        question: `关于「${rl.title}」最容易踩什么坑？`,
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
      error: 'docType 为 "policy" 时必须提供有效的 policy 结构（redLines / decisionRules / procedures / clauses 等）。',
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
