import type {
  CatalogSectionId,
  DocumentType,
  MaterialAnalysis,
  MaterialFlashcardDraft,
  MaterialFormat,
  MaterialGlossaryItem,
  MaterialHeading,
  MaterialModuleTag,
  PptxDeckMeta,
} from '../data/materialsTypes';
import {
  formatCatalogDomainLabel,
  inferCatalogSection,
  isCatalogSectionId,
  sanitizeCatalogGroup,
} from './catalog';
import type { LangMode, ModuleId } from '../data/types';
import {
  detectDocumentType,
  extractPolicyAnalysis,
  normalizeCoursePackDataV2,
  normalizeCourseQuizzes,
  normalizePolicyAnalysis,
  parseMarkdownFrontmatter,
} from './documentPack';
import { slugifyHeading } from './markdown';

const ALLOWED_MODULE_TAGS = new Set<MaterialModuleTag>([
  'general',
  'm1',
  'm2',
  'm3',
  'm4',
  'm5',
  'm6',
]);

const ALLOWED_DOC_TYPES = new Set<DocumentType>(['course', 'policy', 'general']);

const MODULE_KEYWORDS: Record<ModuleId, RegExp[]> = {
  m1: [
    /交易所|场外|otc|银行|道德风险|存款保险|隔离墙|chinese wall|对冲基金|2-and-20|高水位|hwm|公募|封闭式|开放式/i,
  ],
  m2: [
    /保证金|初始保证金|维持保证金|变动保证金|逐日盯市|mark-to-market|margin call|限价单|市价单|止损单|基差|交割|ctd|最便宜可交割/i,
  ],
  m3: [
    /远期|期货|持有成本|便利收益|convenience yield|contango|backwardation|利率平价|irp|抛补套利|cia|调\s*beta|交叉套保|最小方差/i,
  ],
  m4: [
    /期权|看涨|看跌|bsm|black-scholes|平价|put-call parity|delta|gamma|vega|theta|rho|美式|欧式|隐含波动率|二叉树/i,
  ],
  m5: [
    /互换|swap|利率互换|货币互换|信用违约互换|cds|证券化|mbs|提前偿付|cpr|psa|保险|偿付能力|再保险/i,
  ],
  m6: [
    /中央对手方|ccp|违约瀑布|default waterfall|违约基金|顺周期|procyclical|逼空|short squeeze|金属所|lme|g20|系统性风险/i,
  ],
};

const ESSENCE_SIGNAL_RE =
  /(?:核心|本质|定义|结论|原则|机制|关键|综上|是指|意味着|决定|取决于|核心区别|core|essence|defined as|therefore|key takeaway|fundamental|in summary|determines)/i;

const PITFALL_SIGNAL_RE =
  /(?:陷阱|易错|误区|注意|切忌|绝不|并非|不等于|不等同|区别于|反直觉|常见错|一票否决|严禁|不得|pitfall|trap|caveat|common mistake|do not confuse|unlike|never|excluding)/i;

const FORMULA_SIGNAL_RE =
  /(?:[A-Za-z][A-Za-z0-9_*^()]{0,12}\s*=\s*[^=\s].{2,}|e\^\(?-?[a-z0-9+* -]+\)?|N\(d[12]\)|Δ|Γ|σ|β\*|∂|∑|≤|≥|IRP|BSM|HWM|IM\b|MM\b|VM\b)/;

function classifyModule(text: string): MaterialModuleTag {
  let bestMod: MaterialModuleTag = 'general';
  let bestScore = 0;

  for (const [mod, patterns] of Object.entries(MODULE_KEYWORDS) as Array<[ModuleId, RegExp[]]>) {
    let score = 0;
    for (const pat of patterns) {
      const globalRe = new RegExp(pat.source, 'gi');
      const matches = text.match(globalRe);
      if (matches) score += matches.length;
    }
    if (score > bestScore) {
      bestScore = score;
      bestMod = mod;
    }
  }

  return bestScore >= 2 ? bestMod : 'general';
}

function inferOutlineFromText(text: string): MaterialHeading[] {
  const headings: MaterialHeading[] = [];
  const lines = text.split(/\r?\n/);

  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.length > 90) continue;

    const mdMatch = /^(#{1,4})\s+(.+)$/.exec(line);
    if (mdMatch) {
      const level = mdMatch[1].length as 1 | 2 | 3 | 4;
      const clean = mdMatch[2].replace(/[*_`]/g, '').trim();
      if (clean) {
        headings.push({ level, text: clean, anchor: slugifyHeading(clean, headings.length) });
      }
      continue;
    }

    if (/^(?:第[一二三四五六七八九十\d]+[章节部分讲条]|Chapter\s+\d+|Article\s+\d+|Module\s+\d+|Part\s+\d+|[一二三四五六七八九十]+、)/i.test(line)) {
      headings.push({
        level: 2,
        text: line,
        anchor: slugifyHeading(line, headings.length),
      });
      continue;
    }

    if (/^\d+\.\d*\s+\S/.test(line) && !/[。！？.!?]$/.test(line)) {
      headings.push({
        level: 3,
        text: line,
        anchor: slugifyHeading(line, headings.length),
      });
    }

    if (headings.length >= 24) break;
  }

  return headings;
}

/**
 * ES2015-safe sentence splitter (avoids ES2018 lookbehind for older Mini Program runtimes).
 */
function splitSentencesEs2015(line: string): string[] {
  const out: string[] = [];
  let buf = '';
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    buf += ch;
    if (ch === '。' || ch === '！' || ch === '？' || ch === ';' || ch === '；' || ch === '!' || ch === '?') {
      const trimmed = buf.trim();
      if (trimmed.length >= 12) out.push(trimmed);
      buf = '';
    } else if (ch === '.' && (i + 1 >= line.length || /\s/.test(line[i + 1]))) {
      const trimmed = buf.trim();
      if (trimmed.length >= 12) out.push(trimmed);
      buf = '';
    }
  }
  const rest = buf.trim();
  if (rest.length >= 12) out.push(rest);
  return out;
}

function splitCandidateSentences(text: string): string[] {
  const lines = text
    .replace(/```[\s\S]*?```/g, '\n')
    .split(/\r?\n/)
    .map((l) => l.replace(/^[\s#>*\-•·\d.)]+/, '').trim())
    .filter((l) => l.length >= 12);

  const sentences: string[] = [];
  for (const line of lines) {
    if (line.length <= 160) {
      sentences.push(line);
    } else {
      sentences.push(...splitSentencesEs2015(line));
    }
  }
  return sentences;
}

function deduplicateClean(items: string[], maxCount: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const clean = item.replace(/\s+/g, ' ').trim();
    if (!clean || clean.length < 8) continue;
    const clipped = clean.slice(0, 240);
    const key = clipped.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clipped);
    if (out.length >= maxCount) break;
  }
  return out;
}

function extractBilingualGlossary(text: string): MaterialGlossaryItem[] {
  const items: MaterialGlossaryItem[] = [];
  const seen = new Set<string>();

  const zhEnRe = /([\u4e00-\u9fff]{2,12})\s*[（(]\s*([A-Za-z][A-Za-z0-9\s/-]{2,42})\s*[）)]/g;
  let m: RegExpExecArray | null;
  while ((m = zhEnRe.exec(text)) !== null) {
    const termZh = m[1].trim();
    const termEn = m[2].trim();
    const key = `${termZh}|${termEn.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const start = Math.max(0, m.index - 20);
    const end = Math.min(text.length, m.index + m[0].length + 90);
    items.push({
      termZh,
      termEn,
      definition: text.slice(start, end).replace(/\s+/g, ' ').trim(),
    });
    if (items.length >= 10) break;
  }

  if (items.length < 10) {
    const enZhRe = /([A-Za-z][A-Za-z0-9\s/-]{2,36})\s*[（(]\s*([\u4e00-\u9fff]{2,14})\s*[）)]/g;
    while ((m = enZhRe.exec(text)) !== null) {
      const termEn = m[1].trim();
      const termZh = m[2].trim();
      const key = `${termZh}|${termEn.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const start = Math.max(0, m.index - 15);
      const end = Math.min(text.length, m.index + m[0].length + 90);
      items.push({
        termZh,
        termEn,
        definition: text.slice(start, end).replace(/\s+/g, ' ').trim(),
      });
      if (items.length >= 10) break;
    }
  }

  return items;
}

function buildFlashcardDrafts(
  outline: MaterialHeading[],
  keyPoints: string[],
  pitfalls: string[],
  glossary: MaterialGlossaryItem[],
  lang: LangMode = 'zh'
): MaterialFlashcardDraft[] {
  const isEn = lang === 'en';
  const drafts: MaterialFlashcardDraft[] = [];

  for (const g of glossary.slice(0, 2)) {
    drafts.push({
      q: isEn
        ? `Define term: ${g.termEn || g.termZh}`
        : `解释术语：${g.termZh}（${g.termEn}）`,
      a: g.definition,
    });
  }

  for (const p of pitfalls.slice(0, 2)) {
    drafts.push({
      q: isEn
        ? `Pitfall check: What is the key trap around "${p.slice(0, 48)}${p.length > 48 ? '…' : ''}"?`
        : `避坑辨析：关于「${p.slice(0, 24)}${p.length > 24 ? '…' : ''}」最容易踩什么坑？`,
      a: p,
    });
  }

  for (let idx = 0; idx < Math.min(2, keyPoints.length); idx += 1) {
    const headingHint =
      outline[idx]?.text ?? (isEn ? `Key Takeaway #${idx + 1}` : `核心要点 #${idx + 1}`);
    drafts.push({
      q: isEn
        ? `Summarize the core conclusion and logic of "${headingHint}":`
        : `请复述「${headingHint}」的核心结论与逻辑：`,
      a: keyPoints[idx],
    });
  }

  return drafts.slice(0, 6);
}

/**
 * Defensively normalize untrusted/partial analysis payloads from storage or cloud APIs.
 */
export function normalizeMaterialAnalysis(raw: unknown): MaterialAnalysis {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {};

  const strArray = (v: unknown): string[] =>
    Array.isArray(v)
      ? v.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
      : [];

  const outline: MaterialHeading[] = Array.isArray(obj.outline)
    ? obj.outline
        .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
        .map((h, idx) => {
          const lv = Number(h.level);
          const level = (lv >= 1 && lv <= 4 ? lv : 2) as 1 | 2 | 3 | 4;
          const text = typeof h.text === 'string' ? h.text.trim() : '';
          const anchor =
            typeof h.anchor === 'string' && h.anchor.trim()
              ? h.anchor.trim()
              : slugifyHeading(text, idx);
          return { level, text, anchor };
        })
        .filter((h) => h.text.length > 0)
    : [];

  const glossary: MaterialGlossaryItem[] = Array.isArray(obj.glossary)
    ? obj.glossary
        .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
        .map((g) => ({
          termZh: typeof g.termZh === 'string' ? g.termZh : '',
          termEn: typeof g.termEn === 'string' ? g.termEn : '',
          definition: typeof g.definition === 'string' ? g.definition : '',
        }))
        .filter((g) => g.termZh.length > 0 || g.termEn.length > 0)
    : [];

  const flashcardDrafts: MaterialFlashcardDraft[] = Array.isArray(obj.flashcardDrafts)
    ? obj.flashcardDrafts
        .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
        .map((c) => ({
          q: typeof c.q === 'string' ? c.q : '',
          a: typeof c.a === 'string' ? c.a : '',
        }))
        .filter((c) => c.q.length > 0 && c.a.length > 0)
    : [];

  const suggestedRaw = String(obj.suggestedModule ?? 'general') as MaterialModuleTag;
  const suggestedModule: MaterialModuleTag = ALLOWED_MODULE_TAGS.has(suggestedRaw)
    ? suggestedRaw
    : 'general';

  const policy = normalizePolicyAnalysis(obj.policy);
  const courseQuizzes = normalizeCourseQuizzes(obj.courseQuizzes);
  const normalizedCourseRes =
    obj.coursePack !== undefined ? normalizeCoursePackDataV2(obj.coursePack) : null;
  const coursePack = normalizedCourseRes?.ok ? normalizedCourseRes.course : undefined;

  const rawDocType = String(obj.docType ?? '').toLowerCase() as DocumentType;
  const docType: DocumentType = ALLOWED_DOC_TYPES.has(rawDocType)
    ? rawDocType
    : policy
      ? 'policy'
      : suggestedModule !== 'general' || courseQuizzes.length > 0
        ? 'course'
        : 'general';

  const tags = strArray(obj.tags).slice(0, 8);

  const pptxMetaRaw = obj.pptxMeta;
  let pptxMeta: PptxDeckMeta | undefined;
  if (pptxMetaRaw && typeof pptxMetaRaw === 'object' && !Array.isArray(pptxMetaRaw)) {
    const pm = pptxMetaRaw as Record<string, unknown>;
    const slideCount = Math.max(0, Math.floor(Number(pm.slideCount) || 0));
    const aspectRatio = Number(pm.aspectRatio);
    if (slideCount >= 0 && Number.isFinite(aspectRatio) && aspectRatio > 0) {
      pptxMeta = {
        slideCount,
        aspectRatio,
        aspectLabel: typeof pm.aspectLabel === 'string' && pm.aspectLabel ? pm.aspectLabel : '16:9',
        hasMedia: pm.hasMedia === true,
        hiddenCount: Math.max(0, Math.floor(Number(pm.hiddenCount) || 0)),
      };
    }
  }

  const rawCatalogSec =
    typeof obj.catalogSection === 'string' ? obj.catalogSection.trim().toLowerCase() : '';
  const catalogSection: CatalogSectionId | undefined = isCatalogSectionId(rawCatalogSec)
    ? rawCatalogSec
    : undefined;
  const catalogGroup = sanitizeCatalogGroup(obj.catalogGroup);

  return {
    docType,
    catalogSection,
    catalogGroup,
    domainLabel:
      typeof obj.domainLabel === 'string' && obj.domainLabel.trim()
        ? obj.domainLabel.trim().slice(0, 60)
        : undefined,
    tags: tags.length > 0 ? tags : undefined,
    summary: typeof obj.summary === 'string' ? obj.summary : '',
    charCount: Math.max(0, Math.floor(Number(obj.charCount) || 0)),
    wordCount: Math.max(0, Math.floor(Number(obj.wordCount) || 0)),
    estimatedReadMinutes: Math.max(1, Math.floor(Number(obj.estimatedReadMinutes) || 1)),
    bilingualRatio: Math.max(0, Math.min(1, Number(obj.bilingualRatio) || 0)),
    suggestedModule,
    outline,
    keyPoints: strArray(obj.keyPoints),
    formulas: strArray(obj.formulas),
    pitfalls: strArray(obj.pitfalls),
    glossary,
    flashcardDrafts,
    policy,
    courseQuizzes: courseQuizzes.length > 0 ? courseQuizzes : undefined,
    ...(coursePack ? { coursePack } : {}),
    pptxMeta,
    aiEnhanced: obj.aiEnhanced === true ? true : undefined,
    extractionWarning:
      typeof obj.extractionWarning === 'string' && obj.extractionWarning.trim()
        ? obj.extractionWarning
        : undefined,
  };
}

/**
 * Deterministic, zero-cost, offline-capable polymorphic structured material analyzer.
 * Supports `course`, `policy`, and `general` documents with YAML Frontmatter support.
 * 100% pure ES2015-safe TypeScript with zero browser globals.
 */
export function analyzeMaterialContent(input: {
  fileName: string;
  format: MaterialFormat;
  text: string;
  headings?: MaterialHeading[];
  warning?: string;
  docTypeHint?: DocumentType;
  pptxMeta?: PptxDeckMeta;
  lang?: LangMode;
}): MaterialAnalysis {
  const isEn = input.lang === 'en';
  const fm =
    input.format === 'md'
      ? parseMarkdownFrontmatter(input.text)
      : { body: input.text };

  const text = fm.body.replace(/\r\n?/g, '\n').trim();
  const charCount = text.replace(/\s+/g, '').length;
  const enWords = (text.match(/[A-Za-z0-9]+(?:[-'][A-Za-z0-9]+)*/g) ?? []).length;
  const zhChars = (text.match(/[\u4e00-\u9fff]/g) ?? []).length;
  const wordCount = zhChars + enWords;
  const estimatedReadMinutes = Math.max(1, Math.ceil(wordCount / 280));
  const bilingualRatio =
    wordCount > 0
      ? Math.min(1, Math.round(((Math.min(zhChars, enWords) * 2) / wordCount) * 100) / 100)
      : 0;

  const outline =
    input.headings && input.headings.length > 0
      ? input.headings.slice(0, 24)
      : inferOutlineFromText(text);

  const sentences = splitCandidateSentences(text);
  const narrativeSentences = sentences.filter((s) => s.length >= 18 && !/^\|.*\|$/.test(s));
  const summaryParts = narrativeSentences.slice(0, 3);
  const summary =
    fm.summary ||
    (summaryParts.length > 0
      ? summaryParts.join(' ').slice(0, 320)
      : input.warning
        ? isEn
          ? 'Original file imported and ready to view or download; add a short manual summary here for quick search.'
          : '已导入原文件，当前可在线查看或下载原件；建议在此补充人工摘要以便检索与查阅。'
        : isEn
          ? `Saved "${input.fileName}" (${input.format.toUpperCase()}). Open the Original File pane to view full content.`
          : `已收录资料《${input.fileName}》（${input.format.toUpperCase()}），可在原文件视图查阅完整内容。`);

  const scoredKeyPoints = sentences
    .filter((s) => s.length >= 16 && s.length <= 240 && !/^\|.*\|$/.test(s))
    .map((s, idx) => {
      let score = 0;
      if (ESSENCE_SIGNAL_RE.test(s)) score += 3;
      if (/[:：]/.test(s)) score += 1;
      if (FORMULA_SIGNAL_RE.test(s)) score += 1;
      if (idx < 10) score += 0.5;
      return { s, score };
    })
    .sort((a, b) => b.score - a.score)
    .map((x) => x.s);

  const keyPoints = deduplicateClean(
    scoredKeyPoints.length > 0 ? scoredKeyPoints : narrativeSentences,
    8
  );

  const rawFormulaLines = text
    .split('\n')
    .map((l) => l.replace(/^[\s>*\-•`]+/, '').replace(/`+$/g, '').trim())
    .filter((l) => l.length >= 6 && l.length <= 180 && FORMULA_SIGNAL_RE.test(l));
  const formulas = deduplicateClean(rawFormulaLines, 8);

  const rawPitfalls = sentences.filter((s) => PITFALL_SIGNAL_RE.test(s));
  const pitfalls = deduplicateClean(rawPitfalls, 6);

  const glossary = extractBilingualGlossary(text);
  const flashcardDrafts = buildFlashcardDrafts(outline, keyPoints, pitfalls, glossary, input.lang);
  const suggestedModule = fm.moduleTag ?? classifyModule(`${input.fileName}\n${text}`);

  const docType = detectDocumentType(
    input.fileName,
    text,
    input.docTypeHint ?? fm.docType ?? (suggestedModule !== 'general' ? 'course' : undefined)
  );

  const policy =
    docType === 'policy'
      ? extractPolicyAnalysis({
          title: fm.title ?? input.fileName,
          text,
          frontmatter: fm,
          outline,
          lang: input.lang,
        })
      : undefined;

  const catalogSection =
    fm.catalogSection ??
    inferCatalogSection({
      docType,
      title: fm.title ?? input.fileName,
      domainLabel: fm.domainLabel,
      tags: fm.tags,
      summary,
    });
  const catalogGroup = sanitizeCatalogGroup(fm.catalogGroup);

  const domainLabel =
    fm.domainLabel ?? formatCatalogDomainLabel(catalogSection, catalogGroup);

  return {
    docType,
    catalogSection,
    catalogGroup,
    domainLabel,
    tags: fm.tags,
    summary,
    charCount,
    wordCount,
    estimatedReadMinutes,
    bilingualRatio,
    suggestedModule,
    outline,
    keyPoints,
    formulas,
    pitfalls,
    glossary,
    flashcardDrafts,
    policy,
    pptxMeta: input.pptxMeta,
    extractionWarning: input.warning,
  };
}
