/**
 * Pure Web-Standard Crypto, Routing, Payload Sanitization & Security Helpers
 * shared across Wave 1A-Core and Wave 1A-Inbox (100% Deno & Node 20+ compatible).
 */

import { normalizeCoursePackDataV2 } from './shared/core/documentPack.ts';

export const MAX_FILE_BYTES = 15 * 1024 * 1024;
export const MAX_ADMIN_MULTIPART_BYTES = MAX_FILE_BYTES + 512 * 1024;
export const MAX_SUBMISSION_METADATA_BYTES = 192 * 1024;
export const MAX_ADMIN_METADATA_BYTES = 256 * 1024;
export const MAX_JSON_BODY_BYTES = 256 * 1024;
export const MAX_ANALYSIS_BYTES = 128 * 1024;
export const MAX_RAW_TEXT_CHARS = 120_000;
export const MAX_PREVIEW_EXCERPT_CHARS = 8_000;
export const MAX_AI_INPUT_CHARS = 24_000;
export const MAX_AI_RESPONSE_BYTES = 256 * 1024;
export const MIN_PASSCODE_LEN = 8;
export const MIN_PEPPER_LEN = 16;
export const MIN_LEGACY_PEPPER_LEN = 12;
export const MIN_ADMIN_SECRET_LEN = 12;
export const MIN_CRON_SECRET_LEN = 24;
export const PBKDF2_ITERATIONS = 100_000;

export const LEASE_TTL_MS = 5 * 60 * 1000; // 5 min
export const UNKNOWN_ERROR_GRACE_MS = 15 * 60 * 1000; // 15 min conservative grace
export const BODY_SLOT_TTL_MS = 60 * 1000; // 60 s slot TTL
export const BODY_IO_CUTOFF_MS = 45 * 1000; // <= 45 s AbortController cutoff
export const BODY_READ_CUTOFF_MS = 20 * 1000; // <= 20 s body read cutoff
export const STORAGE_WRITE_CUTOFF_MS = 25 * 1000; // <= 25 s Storage write cutoff
export const STORAGE_REMOVE_CUTOFF_MS = 8 * 1000; // <= 8 s inline remove timeout
export const SUBMISSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

export const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
export const ALLOWED_MODULES = new Set(['general', 'm1', 'm2', 'm3', 'm4', 'm5', 'm6']);
export const ALLOWED_DOC_TYPES = new Set(['course', 'policy', 'general']);
export const RESERVED_ROUTE_ROOTS = new Set([
  'health',
  'materials',
  'campaigns',
  'submissions',
  'admin',
]);

export const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-passcode, x-admin-token, x-intake-code, x-receipt-token, x-turnstile-token, x-idempotency-key, x-content-sha256, x-cron-secret',
  'Access-Control-Expose-Headers': 'Content-Disposition, Retry-After',
};

export const HEX64_RE = /^[0-9a-f]{64}$/;
export const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const CAMPAIGN_SLUG_RE = /^[a-z0-9][a-z0-9-]{3,47}$/;

const WEAK_INTAKE_CODES = new Set([
  '12345678',
  '87654321',
  '00000000',
  '11111111',
  'password',
  'passcode',
  'qwertyui',
  'abcdefgh',
  'findeck1',
]);

export function utf8ByteLength(str: string): number {
  return new TextEncoder().encode(str).byteLength;
}

export function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders?: Record<string, string>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
      ...extraHeaders,
    },
  });
}

export function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

export async function sha256Bytes(input: string | Uint8Array): Promise<Uint8Array> {
  const raw = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  // Avoid redundant 15 MB copy when caller already passes a full unshared Uint8Array
  let buf: ArrayBuffer;
  if (raw.byteOffset === 0 && raw.byteLength === raw.buffer.byteLength && raw.buffer instanceof ArrayBuffer) {
    buf = raw.buffer;
  } else {
    const copy = new Uint8Array(raw.byteLength);
    copy.set(raw);
    buf = copy.buffer;
  }
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return new Uint8Array(digest);
}

export async function sha256Hex(input: string | Uint8Array): Promise<string> {
  return bytesToHex(await sha256Bytes(input));
}

export async function hmacSha256Hex(pepper: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(pepper),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return bytesToHex(new Uint8Array(sig));
}

export async function timingSafeEqualSecret(
  candidate: string,
  expected: string
): Promise<boolean> {
  if (!candidate || !expected) return false;
  const a = await sha256Bytes(candidate);
  const b = await sha256Bytes(expected);
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export async function derivePbkdf2Hex(
  secret: string,
  salt: string,
  pepper: string,
  iterations: number
): Promise<string> {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(`${pepper}:${secret.trim()}`),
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

export async function hashPasscodeHardened(
  passcode: string,
  pepper: string
): Promise<string> {
  const saltBytes = new Uint8Array(16);
  crypto.getRandomValues(saltBytes);
  const salt = bytesToHex(saltBytes);
  const hex = await derivePbkdf2Hex(passcode, salt, pepper, PBKDF2_ITERATIONS);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${salt}$${hex}`;
}

export async function verifyPasscodeHash(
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

export function isWeakIntakeCode(code: string): boolean {
  const trimmed = code.trim();
  if (trimmed.length < MIN_PASSCODE_LEN) return true;
  const lower = trimmed.toLowerCase();
  if (WEAK_INTAKE_CODES.has(lower)) return true;
  // Reject single repeated char (e.g., "aaaaaaaa")
  if (/^(.)\1+$/.test(lower)) return true;
  return false;
}

/**
 * Route extractor compatible with custom `functionName` AND prefix-stripped reverse proxies.
 * Only strips a leading function segment when matching `/functions/v1/<name>/...` OR when
 * the first segment is NOT in RESERVED_ROUTE_ROOTS (`health|materials|campaigns|submissions|admin`).
 */
export function extractRoute(url: URL, configuredFunctionName?: string): string {
  const cleanPath = url.pathname.replace(/\/{2,}/g, '/');
  const fnPrefix = /^\/functions\/v1\/[^/]+(\/.*)?$/i.exec(cleanPath);
  if (fnPrefix) {
    return (fnPrefix[1] || '/').replace(/\/+$/, '') || '/';
  }
  const segments = cleanPath.split('/').filter(Boolean);
  if (segments.length === 0) return '/';
  const first = segments[0].toLowerCase();
  if (RESERVED_ROUTE_ROOTS.has(first)) {
    return `/${segments.join('/')}`;
  }
  if (
    configuredFunctionName &&
    first === configuredFunctionName.trim().toLowerCase()
  ) {
    return segments.length > 1 ? `/${segments.slice(1).join('/')}` : '/';
  }
  // Custom Edge function mount prefix (e.g., `/my-custom-fn/materials/...`)
  if (segments.length >= 2 && RESERVED_ROUTE_ROOTS.has(segments[1].toLowerCase())) {
    return `/${segments.slice(1).join('/')}`;
  }
  return `/${segments.join('/')}`;
}

export function getClientIp(req: Request): string {
  const cf = req.headers.get('cf-connecting-ip');
  if (cf && cf.trim()) return cf.trim().slice(0, 96);
  const realIp = req.headers.get('x-real-ip');
  if (realIp && realIp.trim()) return realIp.trim().slice(0, 96);
  const xff = req.headers.get('x-forwarded-for');
  if (xff) {
    const parts = xff
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length > 0) return parts[parts.length - 1].slice(0, 96);
  }
  return 'edge-unknown';
}

export function safeStr(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.replace(/\u0000/g, '').trim().slice(0, maxLen);
}

export function safeAnchor(val: unknown, fallback: string): string {
  const s = safeStr(val, 64).replace(/[^A-Za-z0-9_-]/g, '');
  return s || fallback;
}

export function safeOptionalAnchor(val: unknown): string | undefined {
  const s = safeStr(val, 64).replace(/[^A-Za-z0-9_-]/g, '');
  return s.length > 0 ? s : undefined;
}

export function hasUnsafeJsonStructure(val: unknown): boolean {
  let visited = 0;
  const walk = (node: unknown, depth: number): boolean => {
    if (depth > 14) return true;
    visited += 1;
    if (visited > 20_000) return true;
    if (node === null || typeof node !== 'object') return false;
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i += 1) {
        if (walk(node[i], depth + 1)) return true;
      }
      return false;
    }
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      if (FORBIDDEN_KEYS.has(k) || walk(v, depth + 1)) return true;
    }
    return false;
  };
  return walk(val, 0);
}

export async function readBoundedTextBody(
  stream: ReadableStream<Uint8Array> | null,
  maxBytes: number,
  signal?: AbortSignal
): Promise<{ ok: true; text: string } | { ok: false; status: 400 | 408 | 413; error: string }> {
  if (!stream) return { ok: false, status: 400, error: 'Empty body.' };
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  // Enforce a default hard deadline (BODY_READ_CUTOFF_MS) whenever caller omits an explicit AbortSignal
  let internalCtrl: AbortController | null = null;
  let internalTimer: ReturnType<typeof setTimeout> | null = null;
  let effectiveSignal = signal;
  if (!effectiveSignal) {
    internalCtrl = new AbortController();
    effectiveSignal = internalCtrl.signal;
    internalTimer = setTimeout(() => internalCtrl?.abort(), BODY_READ_CUTOFF_MS);
  }

  const onAbort = () => {
    void reader.cancel('Body timeout').catch(() => undefined);
  };
  if (effectiveSignal.aborted) {
    if (internalTimer) clearTimeout(internalTimer);
    await reader.cancel('Aborted').catch(() => undefined);
    return { ok: false, status: 408, error: 'Body read timed out.' };
  }
  effectiveSignal.addEventListener('abort', onAbort, { once: true });
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return { ok: false, status: 413, error: `Payload exceeds ${maxBytes} byte cap.` };
      }
      chunks.push(value);
    }
  } catch {
    if (effectiveSignal.aborted) {
      return { ok: false, status: 408, error: 'Body read timed out.' };
    }
    return { ok: false, status: 400, error: 'Failed reading stream body.' };
  } finally {
    if (internalTimer) clearTimeout(internalTimer);
    effectiveSignal.removeEventListener('abort', onAbort);
  }
  // Guard against reader.cancel() resolving `{ done: true }` cleanly on abort instead of throwing!
  if (effectiveSignal.aborted) {
    return { ok: false, status: 408, error: 'Body read timed out.' };
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return { ok: true, text: new TextDecoder('utf-8').decode(merged) };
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
  const scopeRaw =
    p.scope && typeof p.scope === 'object' && !Array.isArray(p.scope)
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
        .map((r, i) => {
          const anchor = safeOptionalAnchor(r.clauseAnchor);
          return {
            id: makeUniqueId(safeAnchor(r.id, `rl-${i + 1}`), seenRed),
            severity: r.severity === 'must' ? 'must' : 'must-not',
            title: safeStr(r.title, 120),
            detail: safeStr(r.detail, 360),
            consequence: safeStr(r.consequence, 240),
            clauseRef: safeStr(r.clauseRef, 40) || '相关条款',
            ...(anchor ? { clauseAnchor: anchor } : {}),
          };
        })
        .filter((r) => r.title || r.detail)
    : [];

  const seenDec = new Set<string>();
  const decisionRules = Array.isArray(p.decisionRules)
    ? p.decisionRules
        .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
        .slice(0, 24)
        .map((d, i) => {
          const anchor = safeOptionalAnchor(d.clauseAnchor);
          const exceptions = safeStr(d.exceptions, 220);
          return {
            id: makeUniqueId(safeAnchor(d.id, `dr-${i + 1}`), seenDec),
            scenario: safeStr(d.scenario, 40) || '通用判定',
            condition: safeStr(d.condition, 240),
            outcome: safeStr(d.outcome, 240),
            eligibilityTag:
              d.eligibilityTag === 'eligible' || d.eligibilityTag === 'ineligible'
                ? d.eligibilityTag
                : 'conditional',
            ...(exceptions ? { exceptions } : {}),
            clauseRef: safeStr(d.clauseRef, 40) || '相关条款',
            ...(anchor ? { clauseAnchor: anchor } : {}),
          };
        })
        .filter((d) => d.condition && d.outcome)
    : [];

  const procedures = Array.isArray(p.procedures)
    ? p.procedures
        .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
        .slice(0, 16)
        .map((st, i) => {
          const anchor = safeOptionalAnchor(st.clauseAnchor);
          const clauseRef = safeStr(st.clauseRef, 40);
          return {
            step: Math.max(1, Math.min(99, Math.floor(Number(st.step) || i + 1))),
            title: safeStr(st.title, 100),
            actor: safeStr(st.actor, 60) || '经办人',
            deadline: safeStr(st.deadline, 80) || '按通知时间',
            action: safeStr(st.action, 320),
            ...(clauseRef ? { clauseRef } : {}),
            ...(anchor ? { clauseAnchor: anchor } : {}),
          };
        })
        .filter((st) => st.title || st.action)
    : [];

  const seenCk = new Set<string>();
  const checklist = Array.isArray(p.checklist)
    ? p.checklist
        .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
        .slice(0, 20)
        .map((c, i) => {
          const note = safeStr(c.note, 200);
          const clauseRef = safeStr(c.clauseRef, 40);
          return {
            id: makeUniqueId(safeAnchor(c.id, `ck-${i + 1}`), seenCk),
            label: safeStr(c.label, 180),
            required: c.required !== false,
            ...(note ? { note } : {}),
            ...(clauseRef ? { clauseRef } : {}),
          };
        })
        .filter((c) => c.label)
    : [];

  const seenFaq = new Set<string>();
  const faqs = Array.isArray(p.faqs)
    ? p.faqs
        .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
        .slice(0, 16)
        .map((f, i) => {
          const anchor = safeOptionalAnchor(f.clauseAnchor);
          const trapWarning = safeStr(f.trapWarning, 240);
          const clauseRef = safeStr(f.clauseRef, 40);
          return {
            id: makeUniqueId(safeAnchor(f.id, `faq-${i + 1}`), seenFaq),
            question: safeStr(f.question, 180),
            answer: safeStr(f.answer, 420),
            ...(trapWarning ? { trapWarning } : {}),
            ...(clauseRef ? { clauseRef } : {}),
            ...(anchor ? { clauseAnchor: anchor } : {}),
          };
        })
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

function sanitizePptxMeta(raw: unknown): Record<string, unknown> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const src = raw as Record<string, unknown>;
  const slideCount = Math.max(0, Math.min(300, Math.floor(Number(src.slideCount) || 0)));
  if (slideCount <= 0) return undefined;
  const aspectRaw = Number(src.aspectRatio);
  const aspectRatio =
    Number.isFinite(aspectRaw) && aspectRaw > 0.2 && aspectRaw < 5
      ? Number(aspectRaw.toFixed(4))
      : Number((16 / 9).toFixed(4));
  const aspectLabel = safeStr(src.aspectLabel, 24) || '16:9';
  const hiddenCount = Math.max(0, Math.min(slideCount, Math.floor(Number(src.hiddenCount) || 0)));
  return {
    slideCount,
    aspectRatio,
    aspectLabel,
    hasMedia: src.hasMedia === true,
    hiddenCount,
  };
}

export function sanitizeAnalysisPayload(
  raw: unknown,
  optsOrRequire?: boolean | { requireSemanticContent?: boolean; allowAiEnhanced?: boolean }
): { ok: true; value: Record<string, unknown> } | { ok: false; error: string } {
  const requireSemanticContent =
    typeof optsOrRequire === 'boolean' ? optsOrRequire : optsOrRequire?.requireSemanticContent === true;
  const allowAiEnhanced =
    typeof optsOrRequire === 'object' && optsOrRequire !== null
      ? optsOrRequire.allowAiEnhanced !== false
      : true;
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
          .map((s) => s.replace(/\u0000/g, '').trim().slice(0, 300))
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
          const opts = Array.isArray(q.options)
            ? q.options.slice(0, 4).map((o) => safeStr(o, 200))
            : [];
          const ans = Number(q.answerIndex);
          if (opts.length !== 4 || opts.some((o) => !o) || !Number.isInteger(ans) || ans < 0 || ans > 3) {
            return null;
          }
          const question = safeStr(q.question, 300);
          if (!question) return null;
          const trapNote = safeStr(q.trapNote, 320);
          return {
            id: makeUniqueId(safeAnchor(q.id, `cq-${i + 1}`), seenQuiz),
            question,
            options: opts,
            answerIndex: ans,
            explanation: safeStr(q.explanation, 500) || '请对照核心要点核验。',
            ...(trapNote ? { trapNote } : {}),
          };
        })
        .filter(Boolean)
    : [];

  const policy = sanitizePolicyPayload(src.policy);
  const pptxMeta = sanitizePptxMeta(src.pptxMeta);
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
    if (
      !summary ||
      (docType === 'policy'
        ? !policyHasSignal
        : keyPoints.length === 0 && flashcardDrafts.length === 0)
    ) {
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
  const allowedCatalogSections = new Set([
    'course',
    'academics',
    'awards',
    'second_class',
    'general',
  ]);
  const rawCatalogSec = safeStr(src.catalogSection, 24).toLowerCase();
  if (allowedCatalogSections.has(rawCatalogSec)) {
    sanitized.catalogSection = rawCatalogSec;
  }
  const catalogGroup = safeStr(src.catalogGroup, 32);
  if (catalogGroup) sanitized.catalogGroup = catalogGroup;
  const domainLabel = safeStr(src.domainLabel, 60);
  if (domainLabel) sanitized.domainLabel = domainLabel;
  const tags = safeStringArray(src.tags, 8).map((t) => t.slice(0, 28));
  if (tags.length > 0) sanitized.tags = tags;
  if (policy) sanitized.policy = policy;
  if (courseQuizzes.length > 0) sanitized.courseQuizzes = courseQuizzes;
  if (pptxMeta) sanitized.pptxMeta = pptxMeta;
  if (allowAiEnhanced && src.aiEnhanced === true) sanitized.aiEnhanced = true;
  if (typeof src.extractionWarning === 'string' && src.extractionWarning.trim()) {
    sanitized.extractionWarning = src.extractionWarning.trim().slice(0, 400);
  }

  if (src.i18nEn !== undefined && src.i18nEn !== null && typeof src.i18nEn === 'object' && !Array.isArray(src.i18nEn)) {
    const trSrc = src.i18nEn as Record<string, unknown>;
    const trOut: Record<string, unknown> = {};
    // Preserve positional index alignment for translated arrays (do NOT compact empty slots).
    const safePositionalStringArray = (val: unknown, maxLen: number, itemMax: number): string[] => {
      if (!Array.isArray(val)) return [];
      const mapped = val
        .slice(0, maxLen)
        .map((x) => (typeof x === 'string' ? x.replace(/\u0000/g, '').trim().slice(0, itemMax) : ''));
      return mapped.some(Boolean) ? mapped : [];
    };
    const tTitle = safeStr(trSrc.title, 180);
    if (tTitle) trOut.title = tTitle;
    const tSummary = safeStr(trSrc.summary, 900);
    if (tSummary) trOut.summary = tSummary;
    const tOutline = safePositionalStringArray(trSrc.outline, 30, 160);
    if (tOutline.length > 0) trOut.outline = tOutline;
    const tKeyPoints = safePositionalStringArray(trSrc.keyPoints, 16, 360);
    if (tKeyPoints.length > 0) trOut.keyPoints = tKeyPoints;
    const tPitfalls = safePositionalStringArray(trSrc.pitfalls, 12, 360);
    if (tPitfalls.length > 0) trOut.pitfalls = tPitfalls;
    const tGlossDefs = safePositionalStringArray(trSrc.glossaryDefinitions, 20, 340);
    if (tGlossDefs.length > 0) trOut.glossaryDefinitions = tGlossDefs;
    if (Array.isArray(trSrc.flashcardDrafts)) {
      const fds = trSrc.flashcardDrafts
        .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
        .slice(0, 16)
        .map((c) => ({ q: safeStr(c.q, 300), a: safeStr(c.a, 500) }))
        .filter((c) => c.q.length > 0 || c.a.length > 0);
      if (fds.length > 0) trOut.flashcardDrafts = fds;
    }
    if (Array.isArray(trSrc.courseQuizzes)) {
      const cqs = trSrc.courseQuizzes
        .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
        .slice(0, 24)
        .map((q) => {
          const opts = Array.isArray(q.options) ? q.options.slice(0, 4).map((o) => safeStr(o, 240)) : [];
          const question = safeStr(q.question, 360);
          if (!question || opts.length !== 4 || opts.some((o) => !o)) return null;
          const trapNote = safeStr(q.trapNote, 360);
          return {
            question,
            options: opts,
            explanation: safeStr(q.explanation, 600),
            ...(trapNote ? { trapNote } : {}),
          };
        })
        .filter(Boolean);
      if (cqs.length > 0) trOut.courseQuizzes = cqs;
    }
    const tPolicy = sanitizePolicyPayload(trSrc.policy);
    if (tPolicy) trOut.policy = tPolicy;
    const tEngine = safeStr(trSrc.engine, 40);
    if (tEngine) trOut.engine = tEngine;
    if (typeof trSrc.generatedAt === 'number' && Number.isFinite(trSrc.generatedAt) && trSrc.generatedAt > 0) {
      trOut.generatedAt = Math.floor(trSrc.generatedAt);
    }
    if (Object.keys(trOut).length > 0) {
      const candidateWithTr = { ...sanitized, i18nEn: trOut };
      if (utf8ByteLength(JSON.stringify(candidateWithTr)) <= MAX_ANALYSIS_BYTES) {
        sanitized.i18nEn = trOut;
      }
    }
  }

  if (src.coursePack !== undefined) {
    const courseRes = normalizeCoursePackDataV2(src.coursePack);
    if (!courseRes.ok) {
      return { ok: false, error: courseRes.error };
    }
    const candidateWithCourse = { ...sanitized, coursePack: courseRes.course };
    if (utf8ByteLength(JSON.stringify(candidateWithCourse)) <= MAX_ANALYSIS_BYTES) {
      sanitized.coursePack = courseRes.course;
    }
  }

  if (utf8ByteLength(JSON.stringify(sanitized)) > MAX_ANALYSIS_BYTES) {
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

export function isSafeExternalAiUrl(rawUrl: string, customAllowedHostsRaw = ''): boolean {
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

/**
 * Built-in official notification provider host allowlist ONLY (eliminates DNS-rebinding SSRF).
 */
const OFFICIAL_WEBHOOK_HOSTS = new Set([
  'open.feishu.cn',
  'open.larksuite.com',
  'qyapi.weixin.qq.com',
  'oapi.dingtalk.com',
  'hooks.slack.com',
  'discord.com',
  'discordapp.com',
]);

export function isAllowedSubmissionWebhookUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    if (parsed.port && parsed.port !== '443') return false;
    return OFFICIAL_WEBHOOK_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}
