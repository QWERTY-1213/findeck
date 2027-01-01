#!/usr/bin/env node
/**
 * FinDeck L1 Static Translation Pack Generator & Zero-Leak CI Gate
 *
 * Zero runtime npm dependencies (pure Node.js >= 18 ESM).
 *
 * Modes:
 *   1. Zero-Leak CI Gate (`--check`):
 *      - Validates `src/data/i18n/zhToEnPack.json` (no CJK in EN values, no unsafe keys)
 *      - Scans `src/ui`, `src/core`, `src/adapters` for:
 *          a) `pickUiText` / `pickLangText` / `createBiSpan` calls with empty or CJK-leaking EN args
 *          b) Raw hardcoded CJK literals in DOM `text:` / `placeholder:` / `aria-label:` properties
 *
 *   2. Offline / Local-Model Bilingual Pack Generator (`--in <pack.findeck.json> --out <out.findeck.json>`):
 *      - Reads any `findeck-pack/v1` `.findeck.json` (policy, course, or general)
 *      - Applies locked domain glossary + formula/code/ID token shield (`[[T0]]`)
 *      - Translates missing Chinese segments via:
 *          - `--provider ollama` (local `http://127.0.0.1:11434/v1/chat/completions`, default `hy-mt1.5:1.8b`,
 *            NEVER forwards any cloud API keys to loopback!)
 *          - `--provider gemini` (free Gemini API credit pool via `GEMINI_API_KEY`, default `gemini-2.5-flash-lite`)
 *          - `--provider pack-only` (100% offline deterministic lookup from `zhToEnPack.json`)
 *      - Embeds strictly bounded `i18nEn` inside the `.findeck.json` so mobile Safari / WeChat / Android
 *        render instant 0ms EN & Bilingual views with ZERO runtime model downloads.
 */

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const STATIC_PACK_PATH = path.join(ROOT_DIR, 'src', 'data', 'i18n', 'zhToEnPack.json');

const CJK_HAN_RE = /[\u4e00-\u9fff]/;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function readStaticPack() {
  const raw = fs.readFileSync(STATIC_PACK_PATH, 'utf8').replace(/^\uFEFF/, '');
  const data = JSON.parse(raw);
  const dict = new Map();
  for (const [k, v] of Object.entries(data.glossary || {})) {
    dict.set(k.trim(), String(v).trim());
  }
  for (const [k, v] of Object.entries(data.phrases || {})) {
    dict.set(k.trim(), String(v).trim());
  }
  return { data, dict };
}

function collectTsFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectTsFiles(full, out);
    } else if (entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts')) {
      out.push(full);
    }
  }
  return out;
}

/**
 * Lightweight TS/JS lexer producing tokens while tracking line numbers so comments & regexes
 * never cause false positives in the i18n CI gate.
 */
function tokenizeTs(source) {
  const tokens = [];
  let i = 0;
  let line = 1;
  const n = source.length;

  while (i < n) {
    const ch = source[i];
    if (ch === '\n') {
      line += 1;
      i += 1;
      continue;
    }
    if (ch === ' ' || ch === '\t' || ch === '\r') {
      i += 1;
      continue;
    }
    // Line comment
    if (ch === '/' && source[i + 1] === '/') {
      const start = i;
      while (i < n && source[i] !== '\n') i += 1;
      if (source.slice(start, i).includes('i18n-ignore')) {
        tokens.push({ type: 'ignore-line', line });
      }
      continue;
    }
    // Block comment
    if (ch === '/' && source[i + 1] === '*') {
      i += 2;
      while (i < n && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] === '\n') line += 1;
        i += 1;
      }
      i += 2;
      continue;
    }
    // Single or double quoted string
    if (ch === "'" || ch === '"') {
      const quote = ch;
      const startLine = line;
      let val = '';
      i += 1;
      while (i < n && source[i] !== quote) {
        if (source[i] === '\\' && i + 1 < n) {
          val += source[i + 1];
          if (source[i + 1] === '\n') line += 1;
          i += 2;
          continue;
        }
        if (source[i] === '\n') line += 1;
        val += source[i];
        i += 1;
      }
      i += 1;
      tokens.push({ type: 'string', value: val, line: startLine });
      continue;
    }
    // Template literal (simple/interpolated)
    if (ch === '`') {
      const startLine = line;
      let val = '';
      let hasInterpolation = false;
      let depth = 0;
      i += 1;
      while (i < n) {
        if (source[i] === '\\' && i + 1 < n) {
          val += source[i + 1];
          if (source[i + 1] === '\n') line += 1;
          i += 2;
          continue;
        }
        if (source[i] === '$' && source[i + 1] === '{') {
          hasInterpolation = true;
          depth += 1;
          i += 2;
          val += '${';
          continue;
        }
        if (depth > 0) {
          if (source[i] === '{') depth += 1;
          else if (source[i] === '}') depth -= 1;
          if (source[i] === '\n') line += 1;
          val += source[i];
          i += 1;
          continue;
        }
        if (source[i] === '`') {
          i += 1;
          break;
        }
        if (source[i] === '\n') line += 1;
        val += source[i];
        i += 1;
      }
      tokens.push({
        type: hasInterpolation ? 'template-expr' : 'string',
        value: val,
        line: startLine,
      });
      continue;
    }
    // Identifier
    if (/[A-Za-z_$]/.test(ch)) {
      const start = i;
      while (i < n && /[A-Za-z0-9_$]/.test(source[i])) i += 1;
      tokens.push({ type: 'ident', value: source.slice(start, i), line });
      continue;
    }
    // Punctuation
    tokens.push({ type: 'punct', value: ch, line });
    i += 1;
  }
  return tokens;
}

/**
 * Extracts top-level comma-separated argument token slices from a function call starting at `(`.
 */
function extractCallArgs(tokens, openParenIdx) {
  const args = [];
  let depth = 0;
  let current = [];
  for (let i = openParenIdx + 1; i < tokens.length; i += 1) {
    const t = tokens[i];
    if (t.type === 'ignore-line') continue;
    if (t.type === 'punct' && (t.value === '(' || t.value === '[' || t.value === '{')) {
      depth += 1;
      current.push(t);
      continue;
    }
    if (t.type === 'punct' && (t.value === ')' || t.value === ']' || t.value === '}')) {
      if (depth === 0 && t.value === ')') {
        if (current.length > 0) args.push(current);
        return { args, endIdx: i };
      }
      depth = Math.max(0, depth - 1);
      current.push(t);
      continue;
    }
    if (depth === 0 && t.type === 'punct' && t.value === ',') {
      args.push(current);
      current = [];
      continue;
    }
    current.push(t);
  }
  return { args, endIdx: tokens.length - 1 };
}

function stripTemplateInterpolations(raw) {
  let out = '';
  let depth = 0;
  for (let i = 0; i < raw.length; i += 1) {
    if (raw[i] === '$' && raw[i + 1] === '{') {
      depth += 1;
      i += 1;
      continue;
    }
    if (depth > 0) {
      if (raw[i] === '{') depth += 1;
      else if (raw[i] === '}') depth -= 1;
      continue;
    }
    out += raw[i];
  }
  return out;
}

/**
 * Runs the Zero-Leak CI Gate across `src/data/i18n/zhToEnPack.json` and `src/ui/**`.
 */
export function runI18nCheck(rootDir = ROOT_DIR) {
  const issues = [];

  // 1. Validate static pack JSON integrity & zero CJK in EN values
  const packPath = path.join(rootDir, 'src', 'data', 'i18n', 'zhToEnPack.json');
  if (!fs.existsSync(packPath)) {
    issues.push({ file: 'src/data/i18n/zhToEnPack.json', line: 1, msg: 'Missing static translation pack file.' });
  } else {
    const rawPack = fs.readFileSync(packPath, 'utf8').replace(/^\uFEFF/, '');
    const parsed = JSON.parse(rawPack);
    for (const bucketName of ['glossary', 'phrases']) {
      const bucket = parsed[bucketName];
      if (!bucket || typeof bucket !== 'object') {
        issues.push({ file: 'src/data/i18n/zhToEnPack.json', line: 1, msg: `Missing bucket: ${bucketName}` });
        continue;
      }
      for (const [k, v] of Object.entries(bucket)) {
        if (FORBIDDEN_KEYS.has(k)) {
          issues.push({ file: 'src/data/i18n/zhToEnPack.json', line: 1, msg: `Forbidden key "${k}" in ${bucketName}` });
        }
        if (typeof v !== 'string' || !v.trim()) {
          issues.push({ file: 'src/data/i18n/zhToEnPack.json', line: 1, msg: `Empty EN translation for "${k}"` });
        } else if (CJK_HAN_RE.test(v)) {
          issues.push({ file: 'src/data/i18n/zhToEnPack.json', line: 1, msg: `CJK leak in EN value for "${k}": "${v}"` });
        }
      }
    }
  }

  // 2. Scan runtime TypeScript files across src/ui, src/core, and src/adapters
  const uiFiles = [
    ...collectTsFiles(path.join(rootDir, 'src', 'ui')),
    ...collectTsFiles(path.join(rootDir, 'src', 'core')),
    ...collectTsFiles(path.join(rootDir, 'src', 'adapters')),
  ];
  const HELPER_FNS = new Set(['pickUiText', 'pickLangText', 'createBiSpan']);
  let helpersChecked = 0;

  for (const absPath of uiFiles) {
    const relPath = path.relative(rootDir, absPath).replace(/\\/g, '/');
    const isUiFile = relPath.startsWith('src/ui/');
    const src = fs.readFileSync(absPath, 'utf8');
    const tokens = tokenizeTs(src);
    const ignoredLines = new Set(tokens.filter((t) => t.type === 'ignore-line').map((t) => t.line));

    for (let i = 0; i < tokens.length - 1; i += 1) {
      const t = tokens[i];
      if (t.type === 'ident' && HELPER_FNS.has(t.value) && tokens[i + 1]?.type === 'punct' && tokens[i + 1].value === '(') {
        // Skip function declarations `export function pickUiText(...)`
        if (i > 0 && tokens[i - 1]?.type === 'ident' && tokens[i - 1].value === 'function') continue;
        const { args } = extractCallArgs(tokens, i + 1);
        if (args.length >= 3) {
          helpersChecked += 1;
          const enArg = args[2];
          if (enArg.length === 1 && (enArg[0].type === 'string' || enArg[0].type === 'template-expr')) {
            const rawText =
              enArg[0].type === 'template-expr'
                ? stripTemplateInterpolations(enArg[0].value)
                : enArg[0].value;
            if (!ignoredLines.has(enArg[0].line)) {
              if (enArg[0].type === 'string' && !rawText.trim()) {
                issues.push({
                  file: relPath,
                  line: enArg[0].line,
                  msg: `${t.value}() has empty English argument.`,
                });
              } else if (CJK_HAN_RE.test(rawText)) {
                issues.push({
                  file: relPath,
                  line: enArg[0].line,
                  msg: `${t.value}() English argument leaks CJK: "${rawText.slice(0, 60)}"`,
                });
              }
            }
          } else {
            // Also inspect compound expressions (ternary / concatenation) inside EN argument
            for (const subTok of enArg) {
              if (
                (subTok.type === 'string' || subTok.type === 'template-expr') &&
                !ignoredLines.has(subTok.line)
              ) {
                const staticSub =
                  subTok.type === 'template-expr'
                    ? stripTemplateInterpolations(subTok.value)
                    : subTok.value;
                if (CJK_HAN_RE.test(staticSub)) {
                  issues.push({
                    file: relPath,
                    line: subTok.line,
                    msg: `${t.value}() compound English argument leaks CJK: "${staticSub.slice(0, 60)}"`,
                  });
                }
              }
            }
          }
        }
      }

      // Catch raw hardcoded Chinese in DOM text/placeholder/aria-label property literals: `text: '中文'`
      if (
        isUiFile &&
        ((t.type === 'ident' && (t.value === 'text' || t.value === 'placeholder')) ||
          (t.type === 'string' && (t.value === 'aria-label' || t.value === 'placeholder')))
      ) {
        if (tokens[i + 1]?.type === 'punct' && tokens[i + 1].value === ':') {
          const valTok = tokens[i + 2];
          if (
            valTok &&
            (valTok.type === 'string' || valTok.type === 'template-expr') &&
            !ignoredLines.has(valTok.line)
          ) {
            const staticPart =
              valTok.type === 'template-expr'
                ? stripTemplateInterpolations(valTok.value)
                : valTok.value;
            // Allow intentional language switcher button labels ("中文" / "双语")
            const trimmed = staticPart.trim();
            const isLangToggleLabel = trimmed === '中文' || trimmed === '双语' || trimmed === '中/英';
            if (!isLangToggleLabel && CJK_HAN_RE.test(staticPart)) {
              // Ensure it isn't a ternary like `lang === 'en' ? '...' : '中文'`
              const nextTok = tokens[i + 3];
              const isTernaryOrExpr = nextTok && nextTok.type === 'punct' && (nextTok.value === '?' || nextTok.value === '+');
              if (!isTernaryOrExpr) {
                issues.push({
                  file: relPath,
                  line: valTok.line,
                  msg: `Unlocalized CJK literal in DOM "${t.value}": "${staticPart.slice(0, 60)}" (wrap with pickUiText/pickLangText/createBiBlock)`,
                });
              }
            }
          }
        }
      }
    }
  }

  return {
    ok: issues.length === 0,
    filesScanned: uiFiles.length,
    helpersChecked,
    issues,
  };
}

// ---- Formula / Code / ID Protection Shield (mirrors src/core/liveTranslator.ts) ----

const FENCED_CODE_RE = /```[\s\S]*?```/g;
const INLINE_CODE_RE = /`[^`\n]+`/g;
const URL_RE = /https?:\/\/[^\s<>"'`\])]+/g;
const ID_TOKEN_RE = /\b(?:clause-\d+|kp-[a-z0-9-]+|findeck-[a-z0-9/]+)\b/gi;
const MATH_EXPR_RE =
  /(?:[A-Za-z][A-Za-z0-9_^*()./+\-·− ]{0,28}[A-Za-z0-9_^*()]\s*[=≈≠≤≥<>±×÷∑∫√]\s*[A-Za-z0-9_^*()./+\-·−×÷∑∫√Δσβρπ% ]{1,56})/g;
const LEFTOVER_TOKEN_RE = /\[\[\s*T\s*\d+\s*\]\]/i;

function maskProtectedTokens(text) {
  const tokens = [];
  const stash = (m) => {
    const idx = tokens.length;
    tokens.push(m);
    return `[[T${idx}]]`;
  };
  let masked = String(text ?? '');
  masked = masked.replace(FENCED_CODE_RE, stash);
  masked = masked.replace(INLINE_CODE_RE, stash);
  masked = masked.replace(URL_RE, stash);
  masked = masked.replace(ID_TOKEN_RE, stash);
  masked = masked.replace(MATH_EXPR_RE, (rawMatch) => {
    const trimmed = rawMatch.trim();
    if (CJK_HAN_RE.test(trimmed) || trimmed.length < 4) return rawMatch;
    const leadWs = rawMatch.slice(0, rawMatch.indexOf(trimmed));
    const trailWs = rawMatch.slice(rawMatch.indexOf(trimmed) + trimmed.length);
    return `${leadWs}${stash(trimmed)}${trailWs}`;
  });
  return { masked, tokens };
}

function unmaskProtectedTokens(translated, tokens) {
  let out = String(translated ?? '');
  let intact = true;
  for (let i = 0; i < tokens.length; i += 1) {
    const re = new RegExp(`\\[\\[\\s*T\\s*${i}\\s*\\]\\]`, 'gi');
    if (!re.test(out)) {
      intact = false;
      continue;
    }
    out = out.replace(new RegExp(`\\[\\[\\s*T\\s*${i}\\s*\\]\\]`, 'gi'), () => tokens[i]);
  }
  if (LEFTOVER_TOKEN_RE.test(out)) intact = false;
  return { text: out.replace(/\s+([,.;:!?])/g, '$1').trim(), intact };
}

function assertLoopbackUrl(urlStr) {
  const u = new URL(urlStr);
  const host = u.hostname.toLowerCase();
  if (host !== '127.0.0.1' && host !== 'localhost' && host !== '::1') {
    throw new Error(`Refusing non-loopback Ollama endpoint "${urlStr}" (privacy guard).`);
  }
  return u;
}

function buildGlossaryHint(glossary, batch) {
  const joined = batch.join('\n');
  const hits = [];
  for (const [zh, en] of Object.entries(glossary)) {
    if (joined.includes(zh)) {
      hits.push(`${zh} => ${en}`);
      if (hits.length >= 25) break;
    }
  }
  return hits.length > 0 ? `Locked terminology:\n${hits.join('\n')}\n\n` : '';
}

async function translateBatchOllama(maskedItems, glossary, { ollamaUrl, model }) {
  assertLoopbackUrl(ollamaUrl);
  const endpoint = `${ollamaUrl.replace(/\/$/, '')}/v1/chat/completions`;
  const termBlock = buildGlossaryHint(glossary, maskedItems);
  const payload = {
    model,
    temperature: 0.1,
    messages: [
      {
        role: 'system',
        content:
          'You are a precise academic Chinese-to-English translator. Translate every item in the input JSON string array to natural, concise academic English. Preserve every [[T0]], [[T1]], ... placeholder verbatim. Return ONLY a JSON array of translated strings of identical length, no markdown fences, no commentary.',
      },
      {
        role: 'user',
        content: `${termBlock}Input JSON array:\n${JSON.stringify(maskedItems)}`,
      },
    ],
  };
  // HARD PRIVACY GUARD: Never pass any Authorization header or cloud API key to localhost!
  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(90_000),
  });
  if (!resp.ok) {
    throw new Error(`Local Ollama HTTP ${resp.status}: ${await resp.text().catch(() => '')}`);
  }
  const data = await resp.json();
  const raw = String(data?.choices?.[0]?.message?.content ?? '').trim();
  const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  const arr = JSON.parse(cleaned);
  if (!Array.isArray(arr) || arr.length !== maskedItems.length) {
    throw new Error(`Ollama returned ${Array.isArray(arr) ? arr.length : 'non-array'}, expected ${maskedItems.length}`);
  }
  return arr.map((x) => String(x ?? '').trim());
}

async function translateBatchGemini(maskedItems, glossary, { model }) {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '';
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not set in environment. Set GEMINI_API_KEY or use --provider ollama / --provider pack-only.');
  }
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const termBlock = buildGlossaryHint(glossary, maskedItems);
  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json',
      },
      contents: [
        {
          role: 'user',
          parts: [
            {
              text:
                'Translate every Chinese string in the JSON array below into concise, accurate academic English. Preserve every [[T0]], [[T1]], ... placeholder verbatim. Return ONLY a JSON array of strings with the exact same length.\n\n' +
                termBlock +
                JSON.stringify(maskedItems),
            },
          ],
        },
      ],
    }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!resp.ok) {
    throw new Error(`Gemini API HTTP ${resp.status}`);
  }
  const data = await resp.json();
  const raw = String(data?.candidates?.[0]?.content?.parts?.[0]?.text ?? '').trim();
  const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  const arr = JSON.parse(cleaned);
  if (!Array.isArray(arr) || arr.length !== maskedItems.length) {
    throw new Error(`Gemini returned unexpected array length (${Array.isArray(arr) ? arr.length : 'non-array'} vs ${maskedItems.length})`);
  }
  return arr.map((x) => String(x ?? '').trim());
}

/**
 * Generates and embeds `i18nEn` into a `findeck-pack/v1` JSON object.
 */
export async function translatePackObject(packObj, opts = {}) {
  const provider = opts.provider || 'pack-only';
  const ollamaUrl = opts.ollamaUrl || 'http://127.0.0.1:11434';
  const model =
    opts.model || (provider === 'ollama' ? 'hy-mt1.5:1.8b' : 'gemini-2.5-flash-lite');
  const { data: staticData, dict } = readStaticPack();

  const bucket = [];
  const collect = (s) => {
    if (typeof s === 'string' && s.trim() && CJK_HAN_RE.test(s)) {
      bucket.push(s.trim());
    }
  };

  collect(packObj.title);
  collect(packObj.summary);
  for (const h of packObj.outline || []) collect(h?.text);
  for (const kp of packObj.keyPoints || []) collect(kp);
  for (const pf of packObj.pitfalls || []) collect(pf);
  for (const g of packObj.glossary || []) collect(g?.definition);
  for (const fc of packObj.flashcardDrafts || []) {
    collect(fc?.q);
    collect(fc?.a);
  }
  for (const q of packObj.courseQuizzes || []) {
    collect(q?.question);
    for (const o of q?.options || []) collect(o);
    collect(q?.explanation);
    collect(q?.trapNote);
  }
  if (packObj.policy) {
    const p = packObj.policy;
    collect(p.scope?.audience);
    collect(p.scope?.effectiveDate);
    collect(p.scope?.issuingBody);
    collect(p.scope?.summary);
    for (const rl of p.redLines || []) {
      collect(rl?.title);
      collect(rl?.detail);
      collect(rl?.consequence);
      collect(rl?.clauseRef);
    }
    for (const dr of p.decisionRules || []) {
      collect(dr?.scenario);
      collect(dr?.condition);
      collect(dr?.outcome);
      collect(dr?.exceptions);
      collect(dr?.clauseRef);
    }
    for (const st of p.procedures || []) {
      collect(st?.title);
      collect(st?.actor);
      collect(st?.deadline);
      collect(st?.action);
      collect(st?.clauseRef);
    }
    for (const ck of p.checklist || []) {
      collect(ck?.label);
      collect(ck?.note);
      collect(ck?.clauseRef);
    }
    for (const fq of p.faqs || []) {
      collect(fq?.question);
      collect(fq?.answer);
      collect(fq?.trapWarning);
      collect(fq?.clauseRef);
    }
    for (const cl of p.clauses || []) {
      collect(cl?.chapter);
      collect(cl?.clauseNo);
      collect(cl?.title);
      collect(cl?.body);
    }
  }

  const unique = Array.from(new Set(bucket));
  const resolved = new Map();
  const pending = [];

  for (const s of unique) {
    const staticHit = dict.get(s) || dict.get(s.replace(/[：:。.]$/, '').trim());
    if (staticHit) {
      resolved.set(s, staticHit);
    } else {
      pending.push(s);
    }
  }

  let translatedViaModel = 0;
  if (pending.length > 0 && provider !== 'pack-only') {
    const BATCH_SIZE = 12;
    for (let i = 0; i < pending.length; i += BATCH_SIZE) {
      const slice = pending.slice(i, i + BATCH_SIZE);
      const prepared = slice.map((s) => ({ src: s, ...maskProtectedTokens(s) }));
      const maskedList = prepared.map((p) => p.masked);
      const out =
        provider === 'ollama'
          ? await translateBatchOllama(maskedList, staticData.glossary || {}, { ollamaUrl, model })
          : await translateBatchGemini(maskedList, staticData.glossary || {}, { model });
      for (let j = 0; j < prepared.length; j += 1) {
        const unmasked = unmaskProtectedTokens(out[j], prepared[j].tokens);
        if (unmasked.intact && unmasked.text && !LEFTOVER_TOKEN_RE.test(unmasked.text)) {
          resolved.set(prepared[j].src, unmasked.text);
          translatedViaModel += 1;
        }
      }
    }
  }

  const tr = (s) => {
    if (typeof s !== 'string') return '';
    const t = s.trim();
    return resolved.get(t) ?? t;
  };
  const trOpt = (s) => (typeof s === 'string' && s.trim() ? tr(s) : undefined);

  const i18nEn = {
    title: tr(packObj.title),
    summary: tr(packObj.summary),
    ...(Array.isArray(packObj.outline) && packObj.outline.length > 0
      ? { outline: packObj.outline.map((h) => tr(h.text)) }
      : {}),
    ...(Array.isArray(packObj.keyPoints) && packObj.keyPoints.length > 0
      ? { keyPoints: packObj.keyPoints.map((kp) => tr(kp)) }
      : {}),
    ...(Array.isArray(packObj.pitfalls) && packObj.pitfalls.length > 0
      ? { pitfalls: packObj.pitfalls.map((pf) => tr(pf)) }
      : {}),
    ...(Array.isArray(packObj.glossary) && packObj.glossary.length > 0
      ? { glossaryDefinitions: packObj.glossary.map((g) => tr(g.definition)) }
      : {}),
    ...(Array.isArray(packObj.flashcardDrafts) && packObj.flashcardDrafts.length > 0
      ? { flashcardDrafts: packObj.flashcardDrafts.map((f) => ({ q: tr(f.q), a: tr(f.a) })) }
      : {}),
    ...(Array.isArray(packObj.courseQuizzes) && packObj.courseQuizzes.length > 0
      ? {
          courseQuizzes: packObj.courseQuizzes.map((q) => ({
            question: tr(q.question),
            options: q.options.map((o) => tr(o)),
            explanation: tr(q.explanation),
            ...(trOpt(q.trapNote) ? { trapNote: trOpt(q.trapNote) } : {}),
          })),
        }
      : {}),
    ...(packObj.policy
      ? {
          policy: {
            scope: {
              audience: tr(packObj.policy.scope?.audience),
              effectiveDate: tr(packObj.policy.scope?.effectiveDate),
              issuingBody: tr(packObj.policy.scope?.issuingBody),
              summary: tr(packObj.policy.scope?.summary),
            },
            redLines: (packObj.policy.redLines || []).map((rl) => ({
              ...rl,
              title: tr(rl.title),
              detail: tr(rl.detail),
              consequence: tr(rl.consequence),
              clauseRef: tr(rl.clauseRef),
            })),
            decisionRules: (packObj.policy.decisionRules || []).map((dr) => ({
              ...dr,
              scenario: tr(dr.scenario),
              condition: tr(dr.condition),
              outcome: tr(dr.outcome),
              ...(dr.exceptions ? { exceptions: tr(dr.exceptions) } : {}),
              clauseRef: tr(dr.clauseRef),
            })),
            procedures: (packObj.policy.procedures || []).map((st) => ({
              ...st,
              title: tr(st.title),
              actor: tr(st.actor),
              deadline: tr(st.deadline),
              action: tr(st.action),
              ...(st.clauseRef ? { clauseRef: tr(st.clauseRef) } : {}),
            })),
            checklist: (packObj.policy.checklist || []).map((ck) => ({
              ...ck,
              label: tr(ck.label),
              ...(ck.note ? { note: tr(ck.note) } : {}),
              ...(ck.clauseRef ? { clauseRef: tr(ck.clauseRef) } : {}),
            })),
            faqs: (packObj.policy.faqs || []).map((fq) => ({
              ...fq,
              question: tr(fq.question),
              answer: tr(fq.answer),
              ...(fq.trapWarning ? { trapWarning: tr(fq.trapWarning) } : {}),
              ...(fq.clauseRef ? { clauseRef: tr(fq.clauseRef) } : {}),
            })),
            ...(packObj.policy.clauses
              ? {
                  clauses: packObj.policy.clauses.map((cl) => ({
                    ...cl,
                    chapter: tr(cl.chapter),
                    clauseNo: tr(cl.clauseNo),
                    title: tr(cl.title),
                    body: tr(cl.body),
                  })),
                }
              : {}),
          },
        }
      : {}),
    engine: provider === 'pack-only' ? 'static-pack' : `${provider}:${model}`,
    generatedAt: Date.now(),
  };

  return {
    output: { ...packObj, i18nEn },
    stats: {
      totalSegments: unique.length,
      staticHits: unique.length - pending.length,
      translatedViaModel,
      remainingUntranslated: pending.length - translatedViaModel,
    },
  };
}

function parseArgs(argv) {
  const opts = {
    check: false,
    inPath: '',
    outPath: '',
    provider: 'pack-only',
    model: '',
    ollamaUrl: 'http://127.0.0.1:11434',
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--check') opts.check = true;
    else if (a === '-h' || a === '--help') opts.help = true;
    else if (a === '--in' && argv[i + 1]) opts.inPath = argv[++i];
    else if (a === '--out' && argv[i + 1]) opts.outPath = argv[++i];
    else if (a === '--provider' && argv[i + 1]) opts.provider = argv[++i];
    else if (a === '--model' && argv[i + 1]) opts.model = argv[++i];
    else if (a === '--ollama-url' && argv[i + 1]) opts.ollamaUrl = argv[++i];
  }
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help || (!opts.check && !opts.inPath)) {
    console.log(
      [
        'FinDeck L1 Static Translation Pack CLI & Zero-Leak CI Gate',
        '',
        'Usage:',
        '  node scripts/i18n-pack.mjs --check',
        '  node scripts/i18n-pack.mjs --in <file.findeck.json> --out <out.findeck.json> [--provider ollama|gemini|pack-only] [--model hy-mt1.5:1.8b]',
      ].join('\n')
    );
    return;
  }

  if (opts.check) {
    const res = runI18nCheck(ROOT_DIR);
    if (!res.ok) {
      console.error(`[i18n:check] FAILED — ${res.issues.length} issue(s) across ${res.filesScanned} runtime TS files:`);
      for (const iss of res.issues) {
        console.error(`  - ${iss.file}:${iss.line} ${iss.msg}`);
      }
      process.exitCode = 1;
      return;
    }
    console.log(
      `[i18n:check] PASS — scanned ${res.filesScanned} runtime TS files (src/ui, src/core, src/adapters), verified ${res.helpersChecked} localization helper calls + static pack JSON (0 CJK leaks).`
    );
    return;
  }

  const raw = fs.readFileSync(path.resolve(opts.inPath), 'utf8').replace(/^\uFEFF/, '');
  const parsed = JSON.parse(raw);
  if (parsed.schema !== 'findeck-pack/v1') {
    throw new Error(`Expected schema "findeck-pack/v1", got "${parsed.schema}"`);
  }
  const { output, stats } = await translatePackObject(parsed, opts);
  const outAbs = path.resolve(opts.outPath || opts.inPath.replace(/\.json$/i, '.bilingual.json'));
  const tmpPath = `${outAbs}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(output, null, 2), 'utf8');
  fs.renameSync(tmpPath, outAbs);
  console.log(`[i18n:pack] Wrote bilingual pack -> ${outAbs}`);
  console.log(JSON.stringify(stats, null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename)) {
  main().catch((err) => {
    console.error(`[i18n-pack] ERROR: ${err?.message || err}`);
    process.exitCode = 1;
  });
}
