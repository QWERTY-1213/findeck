/**
 * FinDeck Materials & Analysis — Supabase Edge Function (Hardened v2.1)
 *
 * Security invariants:
 *   1. Private Storage bucket `findeck-materials` + RLS deny-all tables.
 *   2. Canonical MIME derived strictly from `format` + magic-byte checks (never trusts client MIME).
 *   3. `GET /materials/:id/file` always emits `CSP: default-src 'none'; sandbox` + `nosniff`,
 *      forces `Content-Disposition: attachment` and neutral `text/plain` for HTML, and streams blobs.
 *   4. `GET /materials` returns lightweight metadata (omits `raw_text`, max 50/page); full `raw_text`
 *      is served on demand via `GET /materials/:id`.
 *   5. Admin writes require constant-time `FINDECK_ADMIN_SECRET`; private reads require >= 8 char
 *      salted+peppered SHA-256 passcodes with persistent per-IP lockout in `findeck_auth_attempts`.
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
const MAX_ANALYSIS_BYTES = 48 * 1024;
const MAX_RAW_TEXT_CHARS = 120_000;
const MIN_PASSCODE_LEN = 8;
const MAX_LIST_LIMIT = 50;
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_LOCK_MS = 15 * 60 * 1000;
const RATE_MAX_FAILURES = 10;

const FORMAT_CANONICAL_MIME: Record<string, string> = {
  md: 'text/markdown',
  txt: 'text/plain',
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  html: 'text/html',
};
const ALLOWED_MODULES = new Set(['general', 'm1', 'm2', 'm3', 'm4', 'm5', 'm6']);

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

async function hashPasscodeSalted(passcode: string, pepper: string): Promise<string> {
  const saltBytes = new Uint8Array(16);
  crypto.getRandomValues(saltBytes);
  const salt = bytesToHex(saltBytes);
  const digest = bytesToHex(await sha256Bytes(`${pepper}:${salt}:${passcode.trim()}`));
  return `${salt}:${digest}`;
}

async function verifySaltedPasscode(
  candidate: string,
  stored: string | null,
  pepper: string
): Promise<boolean> {
  if (!candidate || !stored || !stored.includes(':')) return false;
  const [salt, expectedHex] = stored.split(':', 2);
  if (!salt || !expectedHex) return false;
  const actualHex = bytesToHex(await sha256Bytes(`${pepper}:${salt}:${candidate.trim()}`));
  return timingSafeEqualSecret(actualHex, expectedHex);
}

function sanitizeFileName(raw: string): string {
  const base = raw.split(/[\\/]/).pop() ?? 'material.txt';
  const cleaned = base
    .replace(/[\u0000-\u001F\u007F<>:"|?*]/g, '_')
    .replace(/\.{2,}/g, '.')
    .trim();
  return cleaned.length > 0 ? cleaned.slice(0, 140) : 'material.txt';
}

function validateMagicBytes(format: string, bytes: Uint8Array): boolean {
  if (format === 'pdf') {
    return (
      bytes.length >= 5 &&
      bytes[0] === 0x25 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x44 &&
      bytes[3] === 0x46 &&
      bytes[4] === 0x2d
    );
  }
  if (format === 'docx') {
    return (
      bytes.length >= 4 &&
      bytes[0] === 0x50 &&
      bytes[1] === 0x4b &&
      ((bytes[2] === 0x03 && bytes[3] === 0x04) || (bytes[2] === 0x05 && bytes[3] === 0x06))
    );
  }
  return true;
}

function sanitizeAnalysisPayload(raw: unknown): { ok: true; value: Record<string, unknown> } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Invalid analysis object.' };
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
          text: String(h.text ?? '').trim().slice(0, 120),
          anchor: String(h.anchor ?? `sec-${i + 1}`).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64) || `sec-${i + 1}`,
        }))
        .filter((h) => h.text.length > 0)
    : [];

  const glossary = Array.isArray(src.glossary)
    ? src.glossary
        .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
        .slice(0, 20)
        .map((g) => ({
          termZh: String(g.termZh ?? '').trim().slice(0, 60),
          termEn: String(g.termEn ?? '').trim().slice(0, 80),
          definition: String(g.definition ?? '').trim().slice(0, 260),
        }))
        .filter((g) => g.termZh.length > 0 || g.termEn.length > 0)
    : [];

  const flashcardDrafts = Array.isArray(src.flashcardDrafts)
    ? src.flashcardDrafts
        .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
        .slice(0, 12)
        .map((c) => ({
          q: String(c.q ?? '').trim().slice(0, 240),
          a: String(c.a ?? '').trim().slice(0, 400),
        }))
        .filter((c) => c.q.length > 0 && c.a.length > 0)
    : [];

  const sanitized: Record<string, unknown> = {
    summary: String(src.summary ?? '').trim().slice(0, 600),
    charCount: Math.max(0, Math.min(10_000_000, Math.floor(Number(src.charCount) || 0))),
    wordCount: Math.max(0, Math.min(10_000_000, Math.floor(Number(src.wordCount) || 0))),
    estimatedReadMinutes: Math.max(1, Math.min(999, Math.floor(Number(src.estimatedReadMinutes) || 1))),
    bilingualRatio: Math.max(0, Math.min(1, Number(src.bilingualRatio) || 0)),
    suggestedModule: ALLOWED_MODULES.has(String(src.suggestedModule ?? 'general'))
      ? String(src.suggestedModule)
      : 'general',
    outline,
    keyPoints: safeStringArray(src.keyPoints, 16),
    formulas: safeStringArray(src.formulas, 16),
    pitfalls: safeStringArray(src.pitfalls, 12),
    glossary,
    flashcardDrafts,
  };
  if (typeof src.extractionWarning === 'string' && src.extractionWarning.trim()) {
    sanitized.extractionWarning = src.extractionWarning.trim().slice(0, 400);
  }

  const encodedLen = new TextEncoder().encode(JSON.stringify(sanitized)).byteLength;
  if (encodedLen > MAX_ANALYSIS_BYTES) {
    return { ok: false, error: 'Analysis payload exceeds 48 KB limit.' };
  }
  return { ok: true, value: sanitized };
}

interface DbMaterialRow {
  id: string;
  title: string;
  file_name: string;
  format: string;
  mime_type: string;
  size_bytes: number;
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
  return {
    id: row.id,
    title: row.title,
    fileName: row.file_name,
    format: row.format,
    mimeType: FORMAT_CANONICAL_MIME[row.format] ?? 'application/octet-stream',
    sizeBytes: row.size_bytes,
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
  const cf = req.headers.get('cf-connecting-ip');
  if (cf) return cf.trim();
  const xff = req.headers.get('x-forwarded-for');
  if (xff) {
    const parts = xff.split(',').map((s) => s.trim()).filter(Boolean);
    if (parts.length > 0) return parts[parts.length - 1];
  }
  return 'unknown';
}

// deno-lint-ignore no-explicit-any
async function checkRateLimit(supabase: any, scope: string, ip: string): Promise<boolean> {
  const keyHash = bytesToHex(await sha256Bytes(`${scope}:${ip}`));
  const now = Date.now();
  const { data, error } = await supabase
    .from(RATE_TABLE)
    .select('locked_until')
    .eq('key_hash', keyHash)
    .maybeSingle();

  // Fail closed if rate-limit store is unreachable/unmigrated
  if (error) {
    return false;
  }
  if (data && Number(data.locked_until) > now) {
    return false;
  }
  return true;
}

// deno-lint-ignore no-explicit-any
async function recordAuthFailure(supabase: any, scope: string, ip: string): Promise<void> {
  const keyHash = bytesToHex(await sha256Bytes(`${scope}:${ip}`));
  await supabase.rpc('findeck_record_auth_failure', {
    p_key_hash: keyHash,
    p_now: Date.now(),
    p_window_ms: RATE_WINDOW_MS,
    p_max_failures: RATE_MAX_FAILURES,
    p_lock_ms: RATE_LOCK_MS,
  });
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const adminSecret = Deno.env.get('FINDECK_ADMIN_SECRET') ?? '';
  const passcodePepper = Deno.env.get('FINDECK_PASSCODE_PEPPER') || adminSecret || 'findeck-pepper-v1';

  if (!supabaseUrl || !serviceKey) {
    return jsonResponse({ error: 'Server storage environment is not configured.' }, 500);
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
    const allowed = await checkRateLimit(supabase, 'admin', ip);
    if (!allowed) {
      return jsonResponse({ error: 'Too many failed auth attempts. Please wait 15 minutes.' }, 429);
    }
    isAdmin = adminSecret.length >= 12 && (await timingSafeEqualSecret(adminHeader, adminSecret));
    if (!isAdmin) {
      await recordAuthFailure(supabase, 'admin', ip);
    }
  }

  try {
    // GET /materials — lightweight list (omits raw_text; max 50 items)
    if (req.method === 'GET' && (route === '/materials' || route === '/materials/')) {
      if (passcode && !(await checkRateLimit(supabase, 'passcode', ip))) {
        return jsonResponse({ error: 'Too many failed passcode attempts. Please wait 15 minutes.' }, 429);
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
          'id,title,file_name,format,mime_type,size_bytes,module_tag,visibility,passcode_hash,analysis_json,created_at,updated_at'
        );

      // Push visibility filter into Postgres when caller has neither admin token nor passcode
      if (!isAdmin && !passcode) {
        query = query.eq('visibility', 'public');
      }

      const { data, error } = await query
        .order('updated_at', { ascending: false })
        .range(offset, offset + limit - 1);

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
        } else if (passcode) {
          privateChecked += 1;
          if (await verifySaltedPasscode(passcode, row.passcode_hash, passcodePepper)) {
            privateMatched += 1;
            visible.push(toPublicRecord(row, false));
          }
        }
      }

      if (passcode && !isAdmin && privateChecked > 0 && privateMatched === 0) {
        await recordAuthFailure(supabase, 'passcode', ip);
      }

      return jsonResponse({ materials: visible }, 200);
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
        if (!(await checkRateLimit(supabase, 'passcode', ip))) {
          return jsonResponse({ error: 'Too many failed passcode attempts.' }, 429);
        }
        const ok = await verifySaltedPasscode(passcode, row.passcode_hash, passcodePepper);
        if (!ok) {
          await recordAuthFailure(supabase, 'passcode', ip);
          return jsonResponse({ error: 'Valid passcode required.' }, 403);
        }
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
        if (!(await checkRateLimit(supabase, 'passcode', ip))) {
          return jsonResponse({ error: 'Too many failed passcode attempts.' }, 429);
        }
        const ok = await verifySaltedPasscode(passcode, row.passcode_hash, passcodePepper);
        if (!ok) {
          await recordAuthFailure(supabase, 'passcode', ip);
          return jsonResponse({ error: 'Valid passcode required.' }, 403);
        }
      }

      const dl = await supabase.storage.from(BUCKET).download(row.storage_path);
      if (dl.error || !dl.data) {
        return jsonResponse({ error: 'Original file missing from storage.' }, 404);
      }

      // Never serve active HTML inline on the Supabase origin
      const isPdf = row.format === 'pdf';
      const responseMime =
        row.format === 'html'
          ? 'text/plain; charset=utf-8'
          : (FORMAT_CANONICAL_MIME[row.format] ?? 'application/octet-stream');
      const disposition = isPdf ? 'inline' : 'attachment';

      return new Response(dl.data.stream(), {
        status: 200,
        headers: {
          ...CORS_HEADERS,
          'Content-Type': responseMime,
          'Content-Disposition': `${disposition}; filename*=UTF-8''${encodeURIComponent(row.file_name)}`,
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
      if (fileEntry.size <= 0 || fileEntry.size > MAX_FILE_BYTES) {
        return jsonResponse({ error: 'File size must be between 1 B and 15 MB.' }, 400);
      }

      let meta: {
        title?: string;
        fileName?: string;
        format?: string;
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
      if (!validateMagicBytes(format, fileBytes)) {
        return jsonResponse({ error: `Uploaded file signature does not match ${format.toUpperCase()}.` }, 400);
      }

      const analysisRes = sanitizeAnalysisPayload(meta.analysis);
      if (!analysisRes.ok) {
        return jsonResponse({ error: analysisRes.error }, 400);
      }

      const moduleTag = ALLOWED_MODULES.has(String(meta.moduleTag ?? 'general'))
        ? String(meta.moduleTag)
        : 'general';

      const visibility: 'public' | 'private' =
        meta.visibility === 'private' ? 'private' : 'public';
      const trimmedPass = (meta.passcode ?? '').trim();
      if (visibility === 'private' && trimmedPass.length < MIN_PASSCODE_LEN) {
        return jsonResponse(
          { error: `Private materials require a passcode of at least ${MIN_PASSCODE_LEN} characters.` },
          400
        );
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
        visibility === 'private' ? await hashPasscodeSalted(trimmedPass, passcodePepper) : null;

      const row: DbMaterialRow = {
        id,
        title: String(meta.title || cleanName).trim().slice(0, 140),
        file_name: cleanName,
        format,
        mime_type: canonicalMime,
        size_bytes: fileBytes.byteLength,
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
        await supabase.storage.from(BUCKET).remove([storagePath]);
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

      let patch: {
        title?: string;
        moduleTag?: string;
        visibility?: 'public' | 'private';
        passcode?: string;
        analysis?: unknown;
      };
      try {
        patch = await req.json();
      } catch {
        return jsonResponse({ error: 'Malformed JSON body.' }, 400);
      }

      const existingRes = await supabase
        .from(TABLE)
        .select('id, visibility, passcode_hash')
        .eq('id', id)
        .maybeSingle();

      if (existingRes.error || !existingRes.data) {
        return jsonResponse({ error: 'Material not found.' }, 404);
      }
      const existing = existingRes.data as { id: string; visibility: string; passcode_hash: string | null };

      const updateFields: Record<string, unknown> = {
        updated_at: Date.now(),
      };
      if (typeof patch.title === 'string' && patch.title.trim()) {
        updateFields.title = patch.title.trim().slice(0, 140);
      }
      if (patch.moduleTag && ALLOWED_MODULES.has(patch.moduleTag)) {
        updateFields.module_tag = patch.moduleTag;
      }
      if (patch.analysis !== undefined) {
        const analysisRes = sanitizeAnalysisPayload(patch.analysis);
        if (!analysisRes.ok) {
          return jsonResponse({ error: analysisRes.error }, 400);
        }
        updateFields.analysis_json = analysisRes.value;
      }
      if (patch.visibility === 'public') {
        updateFields.visibility = 'public';
        updateFields.passcode_hash = null;
      } else if (patch.visibility === 'private') {
        const nextPass = (patch.passcode ?? '').trim();
        if (nextPass) {
          if (nextPass.length < MIN_PASSCODE_LEN) {
            return jsonResponse(
              { error: `Passcode must be at least ${MIN_PASSCODE_LEN} characters.` },
              400
            );
          }
          updateFields.visibility = 'private';
          updateFields.passcode_hash = await hashPasscodeSalted(nextPass, passcodePepper);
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
      if (deletedRes.data.storage_path) {
        await supabase.storage.from(BUCKET).remove([deletedRes.data.storage_path]);
      }
      return jsonResponse({ deleted: true }, 200);
    }

    return jsonResponse({ error: 'Route not found.' }, 404);
  } catch {
    return jsonResponse({ error: 'Unexpected internal error.' }, 500);
  }
});
