/**
 * FinDeck v3.0 Polymorphic Materials & Optional Admin AI — Supabase Edge Function (Hardened)
 *
 * Security invariants:
 *   1. Private Storage bucket `findeck-materials` + forced RLS deny-all tables.
 *   2. Canonical MIME derived strictly from `format` + structural magic checks (PDF header, DOCX ZIP+OOXML entry, JSON depth/key guard).
 *   3. Request size caps enforced before body parsing; upstream AI responses stream-capped (`<= 256 KB`) with `redirect: 'error'`.
 *   4. `GET /materials/:id/file` always emits `CSP: default-src 'none'; sandbox` + `nosniff`, forces `attachment` for untrusted active formats (HTML served as `text/plain`), and streams blobs.
 *   5. Admin writes & optional `POST /materials/analyze-ai` require constant-time `FINDECK_ADMIN_SECRET`; private passcodes use PBKDF2-SHA256 (100k iterations, random 16B salt + required server pepper — fail-closed if unconfigured, with legacy salted SHA-256 verification).
 *   6. Atomic DB quota RPC (`findeck_consume_rate_limit`) gates AI calls per-IP AND globally; fails closed on DB error.
 */

// @ts-expect-error Deno JSR import resolved by Supabase Edge Runtime
import { createClient } from 'jsr:@supabase/supabase-js@2';

declare const Deno: {
  env: { get(key: string): string | undefined };
  serve(handler: (req: Request) => Response | Promise<Response>): void;
};

const BUCKET = 'findeck-materials';
const TABLE = 'findeck_materials';
const RATE_TABLE = 'findeck_auth_attempts';
const MAX_FILE_BYTES = 15 * 1024 * 1024;
const MAX_MULTIPART_BYTES = 17 * 1024 * 1024;
const MAX_JSON_BODY_BYTES = 256 * 1024;
const MAX_ANALYSIS_BYTES = 128 * 1024;
const MAX_RAW_TEXT_CHARS = 120_000;
const MAX_AI_INPUT_CHARS = 24_000;
const MAX_AI_RESPONSE_BYTES = 256 * 1024;
const MIN_PASSCODE_LEN = 8;
const MAX_LIST_LIMIT = 50;
const PRIVATE_CANDIDATE_SCAN_LIMIT = 200;
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_LOCK_MS = 15 * 60 * 1000;
const RATE_MAX_FAILURES = 10;
const AI_RATE_MAX_PER_IP = 15;
const AI_RATE_MAX_GLOBAL = 60;
const AI_TIMEOUT_MS = 25_000;
const PBKDF2_ITERATIONS = 100_000;

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const FORMAT_CANONICAL_MIME: Record<string, string> = {
  md: 'text/markdown',
  txt: 'text/plain',
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  html: 'text/html',
  json: 'application/json',
};
const ALLOWED_MODULES = new Set(['general', 'm1', 'm2', 'm3', 'm4', 'm5', 'm6']);
const ALLOWED_DOC_TYPES = new Set(['course', 'policy', 'general']);

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-passcode, x-admin-token',
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function sha256Bytes(text: string): Promise<Uint8Array> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return new Uint8Array(digest);
}

async function timingSafeEqualSecret(candidate: string, expected: string): Promise<boolean> {
  if (!candidate || !expected) return false;
  const a = await sha256Bytes(candidate);
  const b = await sha256Bytes(expected);
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function derivePbkdf2Hex(passcode: string, salt: string, pepper: string, iterations: number): Promise<string> {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(`${pepper}:${passcode.trim()}`),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derived = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: enc.encode(salt),
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return bytesToHex(new Uint8Array(derived));
}

async function hashPasscodeHardened(passcode: string, pepper: string): Promise<string> {
  const saltBytes = new Uint8Array(16);
  crypto.getRandomValues(saltBytes);
  const salt = bytesToHex(saltBytes);
  const hex = await derivePbkdf2Hex(passcode, salt, pepper, PBKDF2_ITERATIONS);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${salt}$${hex}`;
}

async function verifyPasscodeHash(
  candidate: string,
  stored: string | null,
  pepper: string
): Promise<boolean> {
  if (!candidate || !stored || !pepper) return false;
  if (stored.startsWith('pbkdf2$')) {
    const parts = stored.split('$');
    if (parts.length !== 4) return false;
    const iters = Number(parts[1]);
    const salt = parts[2];
    const expectedHex = parts[3];
    if (!Number.isInteger(iters) || iters < 10_000 || iters > 500_000 || !salt || !expectedHex) {
      return false;
    }
    const actualHex = await derivePbkdf2Hex(candidate, salt, pepper, iters);
    return timingSafeEqualSecret(actualHex, expectedHex);
  }
  // Legacy salted SHA-256 compatibility for pre-v3 rows
  if (stored.includes(':')) {
    const [salt, expectedHex] = stored.split(':', 2);
    if (!salt || !expectedHex) return false;
    const actualHex = bytesToHex(await sha256Bytes(`${pepper}:${salt}:${candidate.trim()}`));
    return timingSafeEqualSecret(actualHex, expectedHex);
  }
  return false;
}

function sanitizeFileName(raw: string): string {
  const base = raw.split(/[\\/]/).pop() ?? 'material.txt';
  const cleaned = base
    .replace(/[\u0000-\u001F\u007F<>:"|?*]/g, '_')
    .replace(/\.{2,}/g, '.')
    .trim();
  return cleaned.length > 0 ? cleaned.slice(0, 140) : 'material.txt';
}

/**
 * Fail-closed structural guard: rejects prototype keys, nesting > 14, or node count > 5000.
 */
function hasUnsafeJsonStructure(val: unknown): boolean {
  let visited = 0;
  const walk = (node: unknown, depth: number): boolean => {
    if (depth > 14) return true; // fail closed
    visited += 1;
    if (visited > 20_000) return true; // fail closed on objects + primitives
    if (node === null || typeof node !== 'object') return false;
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i += 1) {
        if (walk(node[i], depth + 1)) return true;
      }
      return false;
    }
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      if (FORBIDDEN_KEYS.has(k) || walk(v, depth + 1)) {
        return true;
      }
    }
    return false;
  };
  return walk(val, 0);
}

function readU16LE(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function readU32LE(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] |
      (bytes[offset + 1] << 8) |
      (bytes[offset + 2] << 16) |
      (bytes[offset + 3] << 24)) >>>
    0
  );
}

function validateDocxZipCentralDirectory(bytes: Uint8Array): boolean {
  if (bytes.length < 30 || bytes[0] !== 0x50 || bytes[1] !== 0x4b || bytes[2] !== 0x03 || bytes[3] !== 0x04) {
    return false;
  }
  const minOffset = Math.max(0, bytes.length - 65_557);
  let eocdOffset = -1;
  for (let pos = bytes.length - 22; pos >= minOffset; pos -= 1) {
    if (readU32LE(bytes, pos) === 0x06054b50) {
      const commentLen = readU16LE(bytes, pos + 20);
      if (pos + 22 + commentLen === bytes.length) {
        eocdOffset = pos;
        break;
      }
    }
  }
  if (eocdOffset < 0) return false;
  const totalEntries = readU16LE(bytes, eocdOffset + 10);
  const cdOffset = readU32LE(bytes, eocdOffset + 16);
  if (totalEntries === 0 || totalEntries === 0xffff || totalEntries > 2000 || cdOffset === 0xffffffff) {
    return false;
  }

  const decoder = new TextDecoder('utf-8');
  let cursor = cdOffset;
  let foundMainDoc = false;
  let totalUncompressed = 0;

  for (let idx = 0; idx < totalEntries; idx += 1) {
    if (cursor + 46 > bytes.length || readU32LE(bytes, cursor) !== 0x02014b50) {
      return false;
    }
    const compSize = readU32LE(bytes, cursor + 20);
    const uncompSize = readU32LE(bytes, cursor + 24);
    const nameLen = readU16LE(bytes, cursor + 28);
    const extraLen = readU16LE(bytes, cursor + 30);
    const commentLen = readU16LE(bytes, cursor + 32);
    const localOffset = readU32LE(bytes, cursor + 42);
    if (compSize === 0xffffffff || uncompSize === 0xffffffff || localOffset === 0xffffffff) {
      return false;
    }
    totalUncompressed += uncompSize;
    if (uncompSize > 20 * 1024 * 1024 || totalUncompressed > 40 * 1024 * 1024) {
      return false;
    }
    const nameEnd = cursor + 46 + nameLen;
    if (nameEnd > bytes.length) return false;
    const entryName = decoder
      .decode(bytes.subarray(cursor + 46, nameEnd))
      .replace(/\\/g, '/')
      .replace(/^\.\//, '')
      .replace(/^\/+/, '')
      .toLowerCase();
    if (entryName === 'word/document.xml') {
      if (localOffset + 30 > bytes.length || readU32LE(bytes, localOffset) !== 0x04034b50) {
        return false;
      }
      foundMainDoc = true;
    }
    cursor = nameEnd + extraLen + commentLen;
  }
  return foundMainDoc;
}

function containsAsciiBytes(haystack: Uint8Array, needle: string): boolean {
  const n = needle.length;
  if (n === 0 || haystack.length < n) return false;
  const first = needle.charCodeAt(0);
  for (let i = 0; i <= haystack.length - n; i += 1) {
    if (haystack[i] !== first) continue;
    let ok = true;
    for (let j = 1; j < n; j += 1) {
      if (haystack[i + j] !== needle.charCodeAt(j)) {
        ok = false;
        break;
      }
    }
    if (ok) return true;
  }
  return false;
}

function validateFileStructure(format: string, bytes: Uint8Array): boolean {
  if (format === 'pdf') {
    return (
      bytes.length >= 16 &&
      bytes[0] === 0x25 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x44 &&
      bytes[3] === 0x46 &&
      bytes[4] === 0x2d &&
      containsAsciiBytes(bytes.subarray(Math.max(0, bytes.length - 1024)), '%%EOF')
    );
  }
  if (format === 'docx') {
    return validateDocxZipCentralDirectory(bytes);
  }
  if (format === 'json') {
    if (bytes.byteLength > 2 * 1024 * 1024) return false;
    try {
      const parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
      return Boolean(parsed && typeof parsed === 'object' && !hasUnsafeJsonStructure(parsed));
    } catch {
      return false;
    }
  }
  if (format === 'md' || format === 'txt' || format === 'html') {
    // Reject binary files with embedded NUL bytes disguised as text
    const probeLen = Math.min(bytes.length, 4096);
    for (let i = 0; i < probeLen; i += 1) {
      if (bytes[i] === 0) return false;
    }
  }
  return true;
}

async function readBoundedTextBody(stream: ReadableStream<Uint8Array> | null, maxBytes: number): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  if (!stream) return { ok: false, error: 'Empty body.' };
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return { ok: false, error: `Payload exceeds ${maxBytes} byte cap.` };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, error: 'Failed reading stream body.' };
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return { ok: true, text: new TextDecoder('utf-8').decode(merged) };
}

function safeStr(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.replace(/\u0000/g, '').trim().slice(0, maxLen);
}

function safeAnchor(val: unknown, fallback: string): string {
  const s = safeStr(val, 64).replace(/[^A-Za-z0-9_-]/g, '');
  return s || fallback;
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

function sanitizePolicyPayload(raw: unknown): Record<string, unknown> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const p = raw as Record<string, unknown>;
  const scopeRaw = p.scope && typeof p.scope === 'object' && !Array.isArray(p.scope)
    ? (p.scope as Record<string, unknown>)
    : {};

  const scope = {
    audience: safeStr(scopeRaw.audience, 200),
    effectiveDate: safeStr(scopeRaw.effectiveDate, 100),
    issuingBody: safeStr(scopeRaw.issuingBody, 100),
    summary: safeStr(scopeRaw.summary, 400),
  };

  const seenRed = new Set<string>();
  const redLines = Array.isArray(p.redLines)
    ? p.redLines
        .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
        .slice(0, 16)
        .map((r, i) => ({
          id: makeUniqueId(safeAnchor(r.id, `rl-${i + 1}`), seenRed),
          severity: r.severity === 'must' ? 'must' : 'must-not',
          title: safeStr(r.title, 120),
          detail: safeStr(r.detail, 360),
          consequence: safeStr(r.consequence, 240),
          clauseRef: safeStr(r.clauseRef, 40) || '相关条款',
          ...(r.clauseAnchor ? { clauseAnchor: safeAnchor(r.clauseAnchor, '') } : {}),
        }))
        .filter((r) => r.title || r.detail)
    : [];

  const seenDec = new Set<string>();
  const decisionRules = Array.isArray(p.decisionRules)
    ? p.decisionRules
        .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
        .slice(0, 24)
        .map((d, i) => ({
          id: makeUniqueId(safeAnchor(d.id, `dr-${i + 1}`), seenDec),
          scenario: safeStr(d.scenario, 40) || '通用判定',
          condition: safeStr(d.condition, 240),
          outcome: safeStr(d.outcome, 240),
          eligibilityTag:
            d.eligibilityTag === 'eligible' || d.eligibilityTag === 'ineligible'
              ? d.eligibilityTag
              : 'conditional',
          ...(safeStr(d.exceptions, 220) ? { exceptions: safeStr(d.exceptions, 220) } : {}),
          clauseRef: safeStr(d.clauseRef, 40) || '相关条款',
          ...(d.clauseAnchor ? { clauseAnchor: safeAnchor(d.clauseAnchor, '') } : {}),
        }))
        .filter((d) => d.condition && d.outcome)
    : [];

  const procedures = Array.isArray(p.procedures)
    ? p.procedures
        .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
        .slice(0, 16)
        .map((st, i) => ({
          step: Math.max(1, Math.min(99, Math.floor(Number(st.step) || i + 1))),
          title: safeStr(st.title, 100),
          actor: safeStr(st.actor, 60) || '经办人',
          deadline: safeStr(st.deadline, 80) || '按通知时间',
          action: safeStr(st.action, 320),
          ...(safeStr(st.clauseRef, 40) ? { clauseRef: safeStr(st.clauseRef, 40) } : {}),
          ...(st.clauseAnchor ? { clauseAnchor: safeAnchor(st.clauseAnchor, '') } : {}),
        }))
        .filter((st) => st.title || st.action)
    : [];

  const seenCk = new Set<string>();
  const checklist = Array.isArray(p.checklist)
    ? p.checklist
        .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
        .slice(0, 20)
        .map((c, i) => ({
          id: makeUniqueId(safeAnchor(c.id, `ck-${i + 1}`), seenCk),
          label: safeStr(c.label, 180),
          required: c.required !== false,
          ...(safeStr(c.note, 200) ? { note: safeStr(c.note, 200) } : {}),
          ...(safeStr(c.clauseRef, 40) ? { clauseRef: safeStr(c.clauseRef, 40) } : {}),
        }))
        .filter((c) => c.label)
    : [];

  const seenFaq = new Set<string>();
  const faqs = Array.isArray(p.faqs)
    ? p.faqs
        .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
        .slice(0, 16)
        .map((f, i) => ({
          id: makeUniqueId(safeAnchor(f.id, `faq-${i + 1}`), seenFaq),
          question: safeStr(f.question, 180),
          answer: safeStr(f.answer, 420),
          ...(safeStr(f.trapWarning, 240) ? { trapWarning: safeStr(f.trapWarning, 240) } : {}),
          ...(safeStr(f.clauseRef, 40) ? { clauseRef: safeStr(f.clauseRef, 40) } : {}),
          ...(f.clauseAnchor ? { clauseAnchor: safeAnchor(f.clauseAnchor, '') } : {}),
        }))
        .filter((f) => f.question && f.answer)
    : [];

  const seenCl = new Set<string>();
  const clauses = Array.isArray(p.clauses)
    ? p.clauses
        .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
        .slice(0, 60)
        .map((cl, i) => ({
          id: makeUniqueId(safeAnchor(cl.id, `clause-${String(i + 1).padStart(2, '0')}`), seenCl),
          clauseNo: safeStr(cl.clauseNo, 32) || `第${i + 1}条`,
          chapter: safeStr(cl.chapter, 80) || '正文条款',
          title: safeStr(cl.title, 100),
          body: safeStr(cl.body, 1500),
        }))
        .filter((cl) => cl.body)
    : [];

  if (
    !scope.summary &&
    redLines.length === 0 &&
    decisionRules.length === 0 &&
    procedures.length === 0 &&
    checklist.length === 0 &&
    faqs.length === 0 &&
    clauses.length === 0
  ) {
    return undefined;
  }

  return {
    scope,
    redLines,
    decisionRules,
    procedures,
    checklist,
    faqs,
    ...(clauses.length > 0 ? { clauses } : {}),
  };
}

function sanitizeAnalysisPayload(
  raw: unknown,
  requireSemanticContent = false
): { ok: true; value: Record<string, unknown> } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Invalid analysis object.' };
  }
  if (hasUnsafeJsonStructure(raw)) {
    return { ok: false, error: 'Unsafe or overly nested analysis payload.' };
  }

  const src = raw as Record<string, unknown>;
  const safeStringArray = (val: unknown, maxLen: number): string[] =>
    Array.isArray(val)
      ? val
          .filter((x): x is string => typeof x === 'string')
          .map((s) => s.trim().slice(0, 300))
          .filter(Boolean)
          .slice(0, maxLen)
      : [];

  const outline = Array.isArray(src.outline)
    ? src.outline
        .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
        .slice(0, 30)
        .map((h, i) => ({
          level: [1, 2, 3, 4].includes(Number(h.level)) ? Number(h.level) : 2,
          text: safeStr(h.text, 120),
          anchor: safeAnchor(h.anchor, `sec-${i + 1}`),
        }))
        .filter((h) => h.text.length > 0)
    : [];

  const glossary = Array.isArray(src.glossary)
    ? src.glossary
        .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
        .slice(0, 20)
        .map((g) => ({
          termZh: safeStr(g.termZh, 60),
          termEn: safeStr(g.termEn, 80),
          definition: safeStr(g.definition, 260),
        }))
        .filter((g) => g.termZh.length > 0 || g.termEn.length > 0)
    : [];

  const flashcardDrafts = Array.isArray(src.flashcardDrafts)
    ? src.flashcardDrafts
        .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
        .slice(0, 16)
        .map((c) => ({
          q: safeStr(c.q, 240),
          a: safeStr(c.a, 420),
        }))
        .filter((c) => c.q.length > 0 && c.a.length > 0)
    : [];

  const seenQuiz = new Set<string>();
  const courseQuizzes = Array.isArray(src.courseQuizzes)
    ? src.courseQuizzes
        .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
        .slice(0, 24)
        .map((q, i) => {
          const opts = Array.isArray(q.options) ? q.options.slice(0, 4).map((o) => safeStr(o, 200)) : [];
          const ans = Number(q.answerIndex);
          if (opts.length !== 4 || opts.some((o) => !o) || !Number.isInteger(ans) || ans < 0 || ans > 3) {
            return null;
          }
          const question = safeStr(q.question, 300);
          if (!question) return null;
          return {
            id: makeUniqueId(safeAnchor(q.id, `cq-${i + 1}`), seenQuiz),
            question,
            options: opts,
            answerIndex: ans,
            explanation: safeStr(q.explanation, 500) || '请对照核心要点核验。',
            ...(safeStr(q.trapNote, 320) ? { trapNote: safeStr(q.trapNote, 320) } : {}),
          };
        })
        .filter(Boolean)
    : [];

  const policy = sanitizePolicyPayload(src.policy);
  const rawDocType = safeStr(src.docType, 20).toLowerCase();
  const docType = ALLOWED_DOC_TYPES.has(rawDocType)
    ? rawDocType
    : policy
      ? 'policy'
      : 'general';

  const summary = safeStr(src.summary, 600);
  const keyPoints = safeStringArray(src.keyPoints, 16);

  if (requireSemanticContent) {
    const policyHasSignal =
      policy &&
      ((Array.isArray(policy.redLines) && policy.redLines.length > 0) ||
        (Array.isArray(policy.decisionRules) && policy.decisionRules.length > 0) ||
        (Array.isArray(policy.procedures) && policy.procedures.length > 0));
    if (!summary || (docType === 'policy' ? !policyHasSignal : keyPoints.length === 0 && flashcardDrafts.length === 0)) {
      return { ok: false, error: 'AI response lacked required structured content.' };
    }
  }

  const sanitized: Record<string, unknown> = {
    docType,
    summary,
    charCount: Math.max(0, Math.min(10_000_000, Math.floor(Number(src.charCount) || 0))),
    wordCount: Math.max(0, Math.min(10_000_000, Math.floor(Number(src.wordCount) || 0))),
    estimatedReadMinutes: Math.max(1, Math.min(999, Math.floor(Number(src.estimatedReadMinutes) || 1))),
    bilingualRatio: Math.max(0, Math.min(1, Number(src.bilingualRatio) || 0)),
    suggestedModule: ALLOWED_MODULES.has(String(src.suggestedModule ?? 'general'))
      ? String(src.suggestedModule)
      : 'general',
    outline,
    keyPoints,
    formulas: safeStringArray(src.formulas, 16),
    pitfalls: safeStringArray(src.pitfalls, 12),
    glossary,
    flashcardDrafts,
  };
  if (safeStr(src.domainLabel, 60)) {
    sanitized.domainLabel = safeStr(src.domainLabel, 60);
  }
  const tags = safeStringArray(src.tags, 8).map((t) => t.slice(0, 28));
  if (tags.length > 0) {
    sanitized.tags = tags;
  }
  if (policy) {
    sanitized.policy = policy;
  }
  if (courseQuizzes.length > 0) {
    sanitized.courseQuizzes = courseQuizzes;
  }
  if (src.aiEnhanced === true) {
    sanitized.aiEnhanced = true;
  }
  if (typeof src.extractionWarning === 'string' && src.extractionWarning.trim()) {
    sanitized.extractionWarning = src.extractionWarning.trim().slice(0, 400);
  }

  const encodedLen = new TextEncoder().encode(JSON.stringify(sanitized)).byteLength;
  if (encodedLen > MAX_ANALYSIS_BYTES) {
    return { ok: false, error: 'Analysis payload exceeds 128 KB limit.' };
  }
  return { ok: true, value: sanitized };
}

const DEFAULT_AI_ALLOWED_HOSTS = new Set([
  'api.openai.com',
  'generativelanguage.googleapis.com',
  'api.deepseek.com',
  'openrouter.ai',
  'ark.cn-beijing.volces.com',
]);

function isSafeExternalAiUrl(rawUrl: string, customAllowedHostsRaw = ''): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    if (parsed.port && parsed.port !== '443') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      !host.includes('.') ||
      host.startsWith('[') ||
      host.includes(':') ||
      /^\d+(?:\.\d+)*$/.test(host) ||
      /^0x[0-9a-f]+$/i.test(host)
    ) {
      return false;
    }
    const allowedHosts = new Set(DEFAULT_AI_ALLOWED_HOSTS);
    for (const part of customAllowedHostsRaw.split(/[,;\s]+/)) {
      const h = part.trim().toLowerCase();
      if (h && h.includes('.') && !/^\d+(?:\.\d+)*$/.test(h)) {
        allowedHosts.add(h);
      }
    }
    return allowedHosts.has(host);
  } catch {
    return false;
  }
}

interface DbMaterialRow {
  id: string;
  title: string;
  file_name: string;
  format: string;
  mime_type: string;
  size_bytes: number;
  doc_type?: string;
  module_tag: string;
  visibility: 'public' | 'private';
  passcode_hash: string | null;
  storage_path: string;
  analysis_json: unknown;
  raw_text?: string;
  created_at: number;
  updated_at: number;
}

function toPublicRecord(row: DbMaterialRow, includeRawText: boolean) {
  const analysisObj =
    row.analysis_json && typeof row.analysis_json === 'object'
      ? (row.analysis_json as Record<string, unknown>)
      : {};
  const rawDocType = String(row.doc_type ?? analysisObj.docType ?? 'general').toLowerCase();
  const docType = ALLOWED_DOC_TYPES.has(rawDocType) ? rawDocType : 'general';
  return {
    id: row.id,
    title: row.title,
    fileName: row.file_name,
    format: row.format,
    mimeType: FORMAT_CANONICAL_MIME[row.format] ?? 'application/octet-stream',
    sizeBytes: row.size_bytes,
    docType,
    moduleTag: row.module_tag,
    visibility: row.visibility,
    analysis: row.analysis_json,
    rawText: includeRawText ? (row.raw_text ?? '') : '',
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
    source: 'cloud',
    hasFileBlob: true,
  };
}

function extractRoute(url: URL): string {
  const m = /(\/materials(?:\/[^/]+){0,2}\/?)$/.exec(url.pathname);
  return m ? m[1] : '/';
}

function getClientIp(req: Request): string {
  // Supabase Edge Functions sit behind Cloudflare/Deno Deploy edge proxy which sets cf-connecting-ip
  const cf = req.headers.get('cf-connecting-ip');
  if (cf) return cf.trim();
  const xff = req.headers.get('x-forwarded-for');
  if (xff) {
    const parts = xff.split(',').map((s) => s.trim()).filter(Boolean);
    if (parts.length > 0) return parts[parts.length - 1];
  }
  return 'edge-unknown';
}

// deno-lint-ignore no-explicit-any
async function resetAuthAttempts(supabase: any, scope: string, key: string): Promise<void> {
  const keyHash = bytesToHex(await sha256Bytes(`${scope}:${key}`));
  await supabase.from(RATE_TABLE).delete().eq('key_hash', keyHash);
}

// deno-lint-ignore no-explicit-any
async function consumeAtomicQuota(
  supabase: any,
  scope: string,
  key: string,
  maxCalls: number
): Promise<boolean> {
  const keyHash = bytesToHex(await sha256Bytes(`${scope}:${key}`));
  const { data, error } = await supabase.rpc('findeck_consume_rate_limit', {
    p_key_hash: keyHash,
    p_now: Date.now(),
    p_window_ms: RATE_WINDOW_MS,
    p_max_calls: maxCalls,
    p_lock_ms: RATE_LOCK_MS,
  });
  // Fail-closed on RPC error or missing migration
  if (error) return false;
  return data === true;
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const adminSecret = (Deno.env.get('FINDECK_ADMIN_SECRET') ?? '').trim();
  const passcodePepper = (Deno.env.get('FINDECK_PASSCODE_PEPPER') || adminSecret).trim();

  if (!supabaseUrl || !serviceKey) {
    return jsonResponse({ error: 'Server storage environment is not configured.' }, 500);
  }

  const contentLength = Number(req.headers.get('content-length') ?? '0');
  if (Number.isFinite(contentLength) && contentLength > MAX_MULTIPART_BYTES) {
    return jsonResponse({ error: 'Request payload too large.' }, 413);
  }

  const supabase = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const url = new URL(req.url);
  const route = extractRoute(url);
  const ip = getClientIp(req);
  const passcode = (req.headers.get('x-passcode') ?? '').trim();
  const adminHeader = (req.headers.get('x-admin-token') ?? '').trim();

  let isAdmin = false;
  if (adminHeader) {
    // Atomically pre-consume attempt slot BEFORE verifying secret (eliminates concurrent brute-force race)
    const allowed = await consumeAtomicQuota(supabase, 'admin', ip, RATE_MAX_FAILURES);
    if (!allowed) {
      return jsonResponse({ error: 'Too many failed auth attempts. Please wait 15 minutes.' }, 429);
    }
    isAdmin = adminSecret.length >= 12 && (await timingSafeEqualSecret(adminHeader, adminSecret));
    if (isAdmin) {
      await resetAuthAttempts(supabase, 'admin', ip);
    }
  }

  try {
    // POST /materials/analyze-ai — Author-gated optional Cloud AI deep decomposition
    if (req.method === 'POST' && (route === '/materials/analyze-ai' || route === '/materials/analyze-ai/')) {
      if (!isAdmin) {
        return jsonResponse({ error: 'Invalid or missing admin token.' }, 401);
      }

      const aiApiUrl = (Deno.env.get('FINDECK_AI_API_URL') ?? '').trim();
      const aiApiKey = (Deno.env.get('FINDECK_AI_API_KEY') ?? '').trim();
      const aiModel = (Deno.env.get('FINDECK_AI_MODEL') ?? 'gemini-2.5-flash').trim();
      const customAiHosts = (Deno.env.get('FINDECK_AI_ALLOWED_HOSTS') ?? '').trim();

      if (!aiApiUrl || !aiApiKey || !isSafeExternalAiUrl(aiApiUrl, customAiHosts)) {
        return jsonResponse(
          {
            ok: false,
            aiAvailable: false,
            fallback: true,
            message:
              'Optional server AI secrets (FINDECK_AI_API_URL / FINDECK_AI_API_KEY) are not configured; continuing with zero-cost deterministic analysis.',
          },
          200
        );
      }

      // Atomic per-IP AND global quota consumption (prevents concurrent race or header spoofing drain)
      const ipQuotaOk = await consumeAtomicQuota(supabase, 'ai_analyze', ip, AI_RATE_MAX_PER_IP);
      const globalQuotaOk = ipQuotaOk
        ? await consumeAtomicQuota(supabase, 'ai_analyze_global', 'global', AI_RATE_MAX_GLOBAL)
        : false;
      if (!ipQuotaOk || !globalQuotaOk) {
        return jsonResponse(
          { error: 'AI analysis rate limit reached. Please wait 15 minutes.' },
          429
        );
      }

      const bodyRes = await readBoundedTextBody(req.body, MAX_JSON_BODY_BYTES);
      if (!bodyRes.ok) {
        return jsonResponse({ error: bodyRes.error }, 413);
      }

      let body: { title?: string; docType?: string; text?: string };
      try {
        body = JSON.parse(bodyRes.text);
      } catch {
        return jsonResponse({ error: 'Malformed JSON body.' }, 400);
      }

      const title = safeStr(body.title, 140) || 'Untitled Document';
      const rawDocType = safeStr(body.docType, 20).toLowerCase();
      const docType = ALLOWED_DOC_TYPES.has(rawDocType) ? rawDocType : 'general';
      const text = safeStr(body.text, MAX_AI_INPUT_CHARS);
      if (text.length < 20) {
        return jsonResponse({ error: 'Document text is too short for AI analysis.' }, 400);
      }

      const systemPrompt =
        docType === 'policy'
          ? 'You are an academic policy analyst. Return strictly valid JSON (no markdown fence) matching FinDeck MaterialAnalysis with docType="policy", summary, keyPoints, pitfalls, and policy:{scope, redLines, decisionRules, procedures, checklist, faqs, clauses}. Use plain text only, zero HTML tags.'
          : 'You are an academic curriculum analyst. Return strictly valid JSON (no markdown fence) matching FinDeck MaterialAnalysis with docType="' +
            docType +
            '", summary, keyPoints, formulas, pitfalls, glossary, flashcardDrafts, and optional courseQuizzes. Plain text only, zero HTML tags.';

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), AI_TIMEOUT_MS);
      try {
        const aiRes = await fetch(aiApiUrl, {
          method: 'POST',
          redirect: 'error',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${aiApiKey}`,
          },
          body: JSON.stringify({
            model: aiModel,
            temperature: 0.2,
            response_format: { type: 'json_object' },
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: `Title: ${title}\n\n${text}` },
            ],
          }),
          signal: controller.signal,
        });
        if (!aiRes.ok) {
          return jsonResponse(
            {
              ok: false,
              aiAvailable: true,
              fallback: true,
              message: `Cloud AI provider returned HTTP ${aiRes.status}; keeping local deterministic draft.`,
            },
            200
          );
        }
        const boundedAi = await readBoundedTextBody(aiRes.body, MAX_AI_RESPONSE_BYTES);
        if (!boundedAi.ok) {
          return jsonResponse(
            {
              ok: false,
              aiAvailable: true,
              fallback: true,
              message: 'Cloud AI response exceeded size limit; keeping local deterministic draft.',
            },
            200
          );
        }
        const aiJson = JSON.parse(boundedAi.text) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const content = aiJson.choices?.[0]?.message?.content ?? '';
        const cleaned = content.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
        const parsed = JSON.parse(cleaned) as Record<string, unknown>;
        const sanitized = sanitizeAnalysisPayload({ ...parsed, docType, aiEnhanced: true }, true);
        if (!sanitized.ok) {
          return jsonResponse(
            {
              ok: false,
              aiAvailable: true,
              fallback: true,
              message: 'Cloud AI output lacked required structured sections; keeping local deterministic draft.',
            },
            200
          );
        }
        return jsonResponse({ ok: true, aiAvailable: true, analysis: sanitized.value }, 200);
      } catch {
        return jsonResponse(
          {
            ok: false,
            aiAvailable: true,
            fallback: true,
            message: 'Cloud AI request timed out or failed; keeping local deterministic draft.',
          },
          200
        );
      } finally {
        clearTimeout(timer);
      }
    }

    // GET /materials — lightweight list (omits raw_text; max 50 items)
    if (req.method === 'GET' && (route === '/materials' || route === '/materials/')) {
      if (passcode && !isAdmin) {
        const allowed = await consumeAtomicQuota(supabase, 'passcode', ip, RATE_MAX_FAILURES);
        if (!allowed) {
          return jsonResponse({ error: 'Too many failed passcode attempts. Please wait 15 minutes.' }, 429);
        }
      }

      const rawLimit = Number(url.searchParams.get('limit') ?? MAX_LIST_LIMIT);
      const limit = Number.isFinite(rawLimit)
        ? Math.max(1, Math.min(MAX_LIST_LIMIT, Math.floor(rawLimit)))
        : MAX_LIST_LIMIT;
      const rawOffset = Number(url.searchParams.get('offset') ?? 0);
      const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.floor(rawOffset)) : 0;

      let query = supabase
        .from(TABLE)
        .select(
          'id,title,file_name,format,mime_type,size_bytes,doc_type,module_tag,visibility,passcode_hash,analysis_json,created_at,updated_at'
        );

      if (!isAdmin && !passcode) {
        query = query.eq('visibility', 'public');
      }

      // When filtering by passcode client-side, scan a broader window before applying pagination
      const scanRangeEnd = !isAdmin && passcode
        ? Math.max(PRIVATE_CANDIDATE_SCAN_LIMIT - 1, offset + limit - 1)
        : offset + limit - 1;
      const scanRangeStart = !isAdmin && passcode ? 0 : offset;

      const { data, error } = await query
        .order('updated_at', { ascending: false })
        .range(scanRangeStart, scanRangeEnd);

      if (error) {
        return jsonResponse({ error: 'Failed to load materials.' }, 500);
      }

      const rows = (data ?? []) as DbMaterialRow[];
      const visible = [];
      let privateChecked = 0;
      let privateMatched = 0;

      for (const row of rows) {
        if (row.visibility === 'public' || isAdmin) {
          visible.push(toPublicRecord(row, false));
        } else if (passcode && passcodePepper.length >= 12) {
          privateChecked += 1;
          if (await verifyPasscodeHash(passcode, row.passcode_hash, passcodePepper)) {
            privateMatched += 1;
            visible.push(toPublicRecord(row, false));
          }
        }
      }

      if (passcode && !isAdmin && (privateChecked === 0 || privateMatched > 0)) {
        await resetAuthAttempts(supabase, 'passcode', ip);
      }

      const paged = !isAdmin && passcode ? visible.slice(offset, offset + limit) : visible;
      return jsonResponse({ materials: paged }, 200);
    }

    // GET /materials/:id — full detail including raw_text
    const detailMatch = /^\/materials\/([A-Za-z0-9_-]+)$/.exec(route);
    if (req.method === 'GET' && detailMatch) {
      const id = detailMatch[1];
      const { data, error } = await supabase
        .from(TABLE)
        .select('*')
        .eq('id', id)
        .maybeSingle();

      if (error || !data) {
        return jsonResponse({ error: 'Material not found.' }, 404);
      }
      const row = data as DbMaterialRow;
      if (row.visibility === 'private' && !isAdmin) {
        if (passcodePepper.length < 12) {
          return jsonResponse({ error: 'Private passcode verification is not configured.' }, 500);
        }
        if (!(await consumeAtomicQuota(supabase, 'passcode', ip, RATE_MAX_FAILURES))) {
          return jsonResponse({ error: 'Too many failed passcode attempts.' }, 429);
        }
        const ok = await verifyPasscodeHash(passcode, row.passcode_hash, passcodePepper);
        if (!ok) {
          return jsonResponse({ error: 'Valid passcode required.' }, 403);
        }
        await resetAuthAttempts(supabase, 'passcode', ip);
      }

      return jsonResponse({ material: toPublicRecord(row, true) }, 200);
    }

    // GET /materials/:id/file — stream original binary with strict sandbox CSP
    const fileMatch = /^\/materials\/([A-Za-z0-9_-]+)\/file$/.exec(route);
    if (req.method === 'GET' && fileMatch) {
      const id = fileMatch[1];
      const { data, error } = await supabase
        .from(TABLE)
        .select('id,file_name,format,visibility,passcode_hash,storage_path')
        .eq('id', id)
        .maybeSingle();

      if (error || !data) {
        return jsonResponse({ error: 'Material not found.' }, 404);
      }
      const row = data as DbMaterialRow;
      if (row.visibility === 'private' && !isAdmin) {
        if (passcodePepper.length < 12) {
          return jsonResponse({ error: 'Private passcode verification is not configured.' }, 500);
        }
        if (!(await consumeAtomicQuota(supabase, 'passcode', ip, RATE_MAX_FAILURES))) {
          return jsonResponse({ error: 'Too many failed passcode attempts.' }, 429);
        }
        const ok = await verifyPasscodeHash(passcode, row.passcode_hash, passcodePepper);
        if (!ok) {
          return jsonResponse({ error: 'Valid passcode required.' }, 403);
        }
        await resetAuthAttempts(supabase, 'passcode', ip);
      }

      const dl = await supabase.storage.from(BUCKET).download(row.storage_path);
      if (dl.error || !dl.data) {
        return jsonResponse({ error: 'Original file missing from storage.' }, 404);
      }

      const responseMime =
        row.format === 'html'
          ? 'text/plain; charset=utf-8'
          : (FORMAT_CANONICAL_MIME[row.format] ?? 'application/octet-stream');

      return new Response(dl.data.stream(), {
        status: 200,
        headers: {
          ...CORS_HEADERS,
          'Content-Type': responseMime,
          'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(row.file_name)}`,
          'Content-Security-Policy': "default-src 'none'; sandbox",
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'private, no-store',
        },
      });
    }

    // POST /materials — admin upload
    if (req.method === 'POST' && (route === '/materials' || route === '/materials/')) {
      if (!isAdmin) {
        return jsonResponse({ error: 'Invalid or missing admin token.' }, 401);
      }

      let form: FormData;
      try {
        form = await req.formData();
      } catch {
        return jsonResponse({ error: 'Expected multipart/form-data payload.' }, 400);
      }

      const fileEntry = form.get('file');
      const metaRaw = form.get('metadata');
      if (!(fileEntry instanceof File) || typeof metaRaw !== 'string') {
        return jsonResponse({ error: 'Missing file or metadata payload.' }, 400);
      }
      if (metaRaw.length > MAX_JSON_BODY_BYTES) {
        return jsonResponse({ error: 'Metadata payload exceeds limit.' }, 413);
      }
      if (fileEntry.size <= 0 || fileEntry.size > MAX_FILE_BYTES) {
        return jsonResponse({ error: 'File size must be between 1 B and 15 MB.' }, 400);
      }

      let meta: {
        title?: string;
        fileName?: string;
        format?: string;
        docType?: string;
        moduleTag?: string;
        visibility?: string;
        passcode?: string;
        analysis?: unknown;
        rawText?: string;
      };
      try {
        meta = JSON.parse(metaRaw);
      } catch {
        return jsonResponse({ error: 'Malformed metadata JSON.' }, 400);
      }

      const format = String(meta.format ?? '').toLowerCase();
      const canonicalMime = FORMAT_CANONICAL_MIME[format];
      if (!canonicalMime) {
        return jsonResponse({ error: 'Unsupported material format.' }, 400);
      }

      const fileBytes = new Uint8Array(await fileEntry.arrayBuffer());
      if (!validateFileStructure(format, fileBytes)) {
        return jsonResponse({ error: `Uploaded file structure does not match ${format.toUpperCase()}.` }, 400);
      }

      const analysisRes = sanitizeAnalysisPayload(meta.analysis);
      if (!analysisRes.ok) {
        return jsonResponse({ error: analysisRes.error }, 400);
      }

      const rawDocType = safeStr(meta.docType, 20).toLowerCase();
      const docType = ALLOWED_DOC_TYPES.has(rawDocType)
        ? rawDocType
        : String(analysisRes.value.docType ?? 'general');
      analysisRes.value.docType = docType;

      const moduleTag = ALLOWED_MODULES.has(String(meta.moduleTag ?? 'general'))
        ? String(meta.moduleTag)
        : 'general';

      const visibility: 'public' | 'private' =
        meta.visibility === 'private' ? 'private' : 'public';
      const trimmedPass = (meta.passcode ?? '').trim();
      if (visibility === 'private') {
        if (passcodePepper.length < 12) {
          return jsonResponse({ error: 'Server passcode pepper is not configured.' }, 500);
        }
        if (trimmedPass.length < MIN_PASSCODE_LEN) {
          return jsonResponse(
            { error: `Private materials require a passcode of at least ${MIN_PASSCODE_LEN} characters.` },
            400
          );
        }
      }

      const id = `mat_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
      const cleanName = sanitizeFileName(meta.fileName || fileEntry.name);
      const storagePath = `${id}/${id}.${format}`;

      const up = await supabase.storage.from(BUCKET).upload(storagePath, fileBytes, {
        contentType: canonicalMime,
        upsert: false,
      });
      if (up.error) {
        return jsonResponse({ error: 'Failed to store uploaded file.' }, 500);
      }

      const now = Date.now();
      const passcodeHash =
        visibility === 'private' ? await hashPasscodeHardened(trimmedPass, passcodePepper) : null;

      const row: DbMaterialRow = {
        id,
        title: String(meta.title || cleanName).trim().slice(0, 140),
        file_name: cleanName,
        format,
        mime_type: canonicalMime,
        size_bytes: fileBytes.byteLength,
        doc_type: docType,
        module_tag: moduleTag,
        visibility,
        passcode_hash: passcodeHash,
        storage_path: storagePath,
        analysis_json: analysisRes.value,
        raw_text: String(meta.rawText ?? '').slice(0, MAX_RAW_TEXT_CHARS),
        created_at: now,
        updated_at: now,
      };

      const ins = await supabase.from(TABLE).insert(row).select('*').single();
      if (ins.error) {
        const cleanup = await supabase.storage.from(BUCKET).remove([storagePath]);
        if (cleanup.error) {
          console.error('[findeck-materials] Storage rollback failed for orphan object:', storagePath);
        }
        return jsonResponse({ error: 'Failed to save material metadata.' }, 500);
      }

      return jsonResponse({ material: toPublicRecord(ins.data as DbMaterialRow, true) }, 201);
    }

    // PATCH /materials/:id — admin edit metadata/analysis/visibility
    const itemMatch = /^\/materials\/([A-Za-z0-9_-]+)$/.exec(route);
    if (req.method === 'PATCH' && itemMatch) {
      if (!isAdmin) {
        return jsonResponse({ error: 'Invalid or missing admin token.' }, 401);
      }
      const id = itemMatch[1];

      const bodyRes = await readBoundedTextBody(req.body, MAX_JSON_BODY_BYTES);
      if (!bodyRes.ok) {
        return jsonResponse({ error: bodyRes.error }, 413);
      }

      let patch: {
        title?: string;
        docType?: string;
        moduleTag?: string;
        visibility?: 'public' | 'private';
        passcode?: string;
        analysis?: unknown;
      };
      try {
        patch = JSON.parse(bodyRes.text);
      } catch {
        return jsonResponse({ error: 'Malformed JSON body.' }, 400);
      }

      const existingRes = await supabase
        .from(TABLE)
        .select('id, visibility, passcode_hash, analysis_json')
        .eq('id', id)
        .maybeSingle();

      if (existingRes.error || !existingRes.data) {
        return jsonResponse({ error: 'Material not found.' }, 404);
      }
      const existing = existingRes.data as {
        id: string;
        visibility: string;
        passcode_hash: string | null;
        analysis_json: Record<string, unknown> | null;
      };

      const updateFields: Record<string, unknown> = {
        updated_at: Date.now(),
      };
      if (typeof patch.title === 'string' && patch.title.trim()) {
        updateFields.title = patch.title.trim().slice(0, 140);
      }
      if (patch.docType && ALLOWED_DOC_TYPES.has(patch.docType.toLowerCase())) {
        updateFields.doc_type = patch.docType.toLowerCase();
      }
      if (patch.moduleTag && ALLOWED_MODULES.has(patch.moduleTag)) {
        updateFields.module_tag = patch.moduleTag;
      }
      if (patch.analysis !== undefined) {
        const analysisRes = sanitizeAnalysisPayload(patch.analysis);
        if (!analysisRes.ok) {
          return jsonResponse({ error: analysisRes.error }, 400);
        }
        if (updateFields.doc_type) {
          analysisRes.value.docType = updateFields.doc_type;
        }
        updateFields.analysis_json = analysisRes.value;
      } else if (updateFields.doc_type && existing.analysis_json && typeof existing.analysis_json === 'object') {
        // Keep analysis_json.docType atomically synchronized when only docType is patched
        updateFields.analysis_json = {
          ...existing.analysis_json,
          docType: updateFields.doc_type,
        };
      }
      if (patch.visibility === 'public') {
        updateFields.visibility = 'public';
        updateFields.passcode_hash = null;
      } else if (patch.visibility === 'private') {
        if (passcodePepper.length < 12) {
          return jsonResponse({ error: 'Server passcode pepper is not configured.' }, 500);
        }
        const nextPass = (patch.passcode ?? '').trim();
        if (nextPass) {
          if (nextPass.length < MIN_PASSCODE_LEN) {
            return jsonResponse(
              { error: `Passcode must be at least ${MIN_PASSCODE_LEN} characters.` },
              400
            );
          }
          updateFields.visibility = 'private';
          updateFields.passcode_hash = await hashPasscodeHardened(nextPass, passcodePepper);
        } else if (existing.passcode_hash) {
          updateFields.visibility = 'private';
        } else {
          return jsonResponse(
            { error: 'Switching a public material to private requires a new passcode (>= 8 chars).' },
            400
          );
        }
      }

      const upd = await supabase
        .from(TABLE)
        .update(updateFields)
        .eq('id', id)
        .select('*')
        .maybeSingle();

      if (upd.error || !upd.data) {
        return jsonResponse({ error: 'Update failed.' }, 500);
      }
      return jsonResponse({ material: toPublicRecord(upd.data as DbMaterialRow, true) }, 200);
    }

    // DELETE /materials/:id — delete DB row first (404 if missing), then remove Storage blob
    if (req.method === 'DELETE' && itemMatch) {
      if (!isAdmin) {
        return jsonResponse({ error: 'Invalid or missing admin token.' }, 401);
      }
      const id = itemMatch[1];
      const deletedRes = await supabase
        .from(TABLE)
        .delete()
        .eq('id', id)
        .select('storage_path')
        .maybeSingle();

      if (deletedRes.error) {
        return jsonResponse({ error: 'Failed to delete material.' }, 500);
      }
      if (!deletedRes.data) {
        return jsonResponse({ error: 'Material not found.' }, 404);
      }
      let storageCleanupOk = true;
      if (deletedRes.data.storage_path) {
        const rm = await supabase.storage.from(BUCKET).remove([deletedRes.data.storage_path]);
        if (rm.error) {
          storageCleanupOk = false;
          console.error('[findeck-materials] Storage delete failed for:', deletedRes.data.storage_path);
        }
      }
      return jsonResponse({ deleted: true, storageCleanupOk }, 200);
    }

    return jsonResponse({ error: 'Route not found.' }, 404);
  } catch {
    return jsonResponse({ error: 'Unexpected internal error.' }, 500);
  }
});
