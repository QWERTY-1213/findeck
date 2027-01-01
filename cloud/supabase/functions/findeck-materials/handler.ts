/**
 * FinDeck Wave 1A-Core + Wave 1A-Inbox — Pure Web-Standard Edge Function Core Handler
 *
 * Designed around pure Web Standard APIs (`Request`, `Response`, `crypto.subtle`, `ReadableStream`)
 * with injected `env` and `createSupabaseClient` factory so the exact production handler runs
 * natively on Deno Edge Runtime AND executes directly in Vitest fault-injection/concurrency tests.
 */

import {
  ALL_CANONICAL_FORMATS,
  FORMAT_CANONICAL_MIME,
  isCanonicalFormat,
  validateAndExtractUploadedFile,
} from './fileValidator.ts';
import { parseBoundedMultipart } from './multipart.ts';
import {
  ALLOWED_DOC_TYPES,
  ALLOWED_MODULES,
  BODY_IO_CUTOFF_MS,
  BODY_READ_CUTOFF_MS,
  BODY_SLOT_TTL_MS,
  CORS_HEADERS,
  extractRoute,
  getClientIp,
  hashPasscodeHardened,
  isSafeExternalAiUrl,
  jsonResponse,
  LEASE_TTL_MS,
  MAX_ADMIN_METADATA_BYTES,
  MAX_ADMIN_MULTIPART_BYTES,
  MAX_AI_INPUT_CHARS,
  MAX_AI_RESPONSE_BYTES,
  MAX_FILE_BYTES,
  MAX_JSON_BODY_BYTES,
  MAX_RAW_TEXT_CHARS,
  MIN_ADMIN_SECRET_LEN,
  MIN_LEGACY_PEPPER_LEN,
  MIN_PASSCODE_LEN,
  MIN_PEPPER_LEN,
  readBoundedTextBody,
  safeStr,
  sanitizeAnalysisPayload,
  sha256Hex,
  STORAGE_REMOVE_CUTOFF_MS,
  STORAGE_WRITE_CUTOFF_MS,
  timingSafeEqualSecret,
  utf8ByteLength,
  verifyPasscodeHash,
} from './security.ts';

export const MATERIALS_BUCKET = 'findeck-materials';
export const MATERIALS_TABLE = 'findeck_materials';
export const RATE_TABLE = 'findeck_auth_attempts';

const MAX_LIST_LIMIT = 50;
const PRIVATE_CANDIDATE_SCAN_LIMIT = 200;
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_LOCK_MS = 15 * 60 * 1000;
const RATE_MAX_FAILURES = 10;
const AI_RATE_MAX_PER_IP = 15;
const AI_RATE_MAX_GLOBAL = 60;
const AI_TIMEOUT_MS = 25_000;

// deno-lint-ignore no-explicit-any
export type SupabaseLikeClient = any;

export interface EdgeEnvReader {
  get(key: string): string | undefined;
}

export interface HandlerRuntimeOptions {
  env: EdgeEnvReader;
  createClient: (url: string, serviceKey: string) => SupabaseLikeClient;
  fetchImpl?: typeof fetch;
  nowFn?: () => number;
  inboxRouteHandler?: (ctx: HandlerRequestContext) => Promise<Response | null>;
  inboxEnabled?: boolean;
}

export interface HandlerRequestContext {
  req: Request;
  url: URL;
  route: string;
  ip: string;
  isAdmin: boolean;
  adminSecret: string;
  passcodePepper: string;
  legacyPepper: string;
  maxBodySlots: number;
  supabase: SupabaseLikeClient;
  env: EdgeEnvReader;
  fetchImpl: typeof fetch;
  now: () => number;
  consumeAtomicQuota: (scope: string, key: string, maxCalls: number, windowMs?: number, lockMs?: number) => Promise<boolean>;
  isRateLocked: (scope: string, key: string) => Promise<boolean>;
  recordAuthFailure: (scope: string, key: string, maxFailures?: number, windowMs?: number, lockMs?: number) => Promise<number>;
  resetAuthAttempts: (scope: string, key: string) => Promise<void>;
  runDeleteQueuePipeline: (options?: {
    targetBucket?: string;
    targetPath?: string;
    limit?: number;
  }) => Promise<{ claimed: number; deleted: number; failed: number; noop: number }>;
  acquireBodySlot: (kind: 'submission_upload' | 'approve_extract' | 'material_upload') => Promise<
    | { ok: true; slotId: number; holderToken: string }
    | { ok: false; status: 503 | 429; code: string; error: string }
  >;
  releaseBodySlot: (slotId: number, holderToken: string) => Promise<void>;
}

export interface DbMaterialRow {
  id: string;
  title: string;
  file_name: string;
  format: string;
  parse_status?: string;
  indexing_policy?: string;
  mime_type: string;
  size_bytes: number;
  doc_type?: string;
  module_tag: string;
  visibility: 'public' | 'private';
  passcode_hash: string | null;
  pepper_version?: number;
  content_sha256?: string | null;
  storage_path: string;
  analysis_json: unknown;
  raw_text?: string;
  created_at: number;
  updated_at: number;
}

export function toPublicMaterialRecord(row: DbMaterialRow, includeRawText: boolean) {
  const analysisObj =
    row.analysis_json && typeof row.analysis_json === 'object'
      ? (row.analysis_json as Record<string, unknown>)
      : {};
  const rawDocType = String(row.doc_type ?? analysisObj.docType ?? 'general').toLowerCase();
  const docType = ALLOWED_DOC_TYPES.has(rawDocType) ? rawDocType : 'general';
  const format = isCanonicalFormat(row.format) ? row.format : 'txt';
  const parseStatus =
    row.parse_status === 'legacy_binary' || row.parse_status === 'parse_failed'
      ? row.parse_status
      : format === 'doc' || format === 'ppt'
        ? 'legacy_binary'
        : 'parsed';
  const indexingPolicy =
    row.indexing_policy === 'skip' || parseStatus === 'legacy_binary' ? 'skip' : 'indexable';

  return {
    id: row.id,
    title: row.title,
    fileName: row.file_name,
    format,
    parseStatus,
    indexingPolicy,
    mimeType: FORMAT_CANONICAL_MIME[format] ?? 'application/octet-stream',
    sizeBytes: Number(row.size_bytes),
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

const DEFINITE_NON_CREATING_STORAGE_4XX = new Set([400, 401, 403, 413, 415, 422]);

function isDefiniteStorage4xx(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { statusCode?: number | string; status?: number | string };
  const code = Number(e.statusCode ?? e.status ?? 0);
  // 408 (timeout), 409 (conflict / already created), and 429 are indeterminate and MUST use 15m grace cleanup
  return Number.isInteger(code) && DEFINITE_NON_CREATING_STORAGE_4XX.has(code);
}

async function withTimeout<T>(promise: Promise<T>, ms: number, timeoutCode = 'TIMEOUT'): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(timeoutCode)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function createFinDeckHandler(options: HandlerRuntimeOptions) {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
  const nowFn = options.nowFn ?? (() => Date.now());
  const inboxEnabled = options.inboxEnabled === true;

  return async (req: Request): Promise<Response> => {
    if (req.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const supabaseUrl = (options.env.get('SUPABASE_URL') ?? '').trim();
    const serviceKey = (options.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '').trim();
    const adminSecret = (options.env.get('FINDECK_ADMIN_SECRET') ?? '').trim();
    // Decoupled fail-closed pepper: NEVER falls back to FINDECK_ADMIN_SECRET
    const passcodePepper = (options.env.get('FINDECK_PASSCODE_PEPPER') ?? '').trim();
    const legacyPepper = (options.env.get('FINDECK_LEGACY_PASSCODE_PEPPER') ?? '').trim();
    const configuredFnName = (options.env.get('FINDECK_FUNCTION_NAME') ?? 'findeck-materials').trim();
    const rawSlotsStr = (options.env.get('FINDECK_INBOX_MAX_CONCURRENT_SLOTS') ?? '').trim();
    const rawSlots = rawSlotsStr ? Number(rawSlotsStr) : 3;
    const maxBodySlots = Number.isInteger(rawSlots)
      ? Math.max(1, Math.min(5, rawSlots))
      : 3;

    if (!supabaseUrl || !serviceKey) {
      return jsonResponse({ error: 'Server storage environment is not configured.' }, 500);
    }

    const supabase = options.createClient(supabaseUrl, serviceKey);
    const url = new URL(req.url);
    const route = extractRoute(url, configuredFnName);
    const ip = getClientIp(req);
    const passcode = (req.headers.get('x-passcode') ?? '').trim();
    const adminHeader = (req.headers.get('x-admin-token') ?? '').trim();

    const resetAuthAttempts = async (scope: string, key: string): Promise<void> => {
      const keyHash = await sha256Hex(`${scope}:${key}`);
      await supabase.from(RATE_TABLE).delete().eq('key_hash', keyHash);
    };

    const isRateLocked = async (scope: string, key: string): Promise<boolean> => {
      const keyHash = await sha256Hex(`${scope}:${key}`);
      const { data, error } = await supabase
        .from(RATE_TABLE)
        .select('locked_until')
        .eq('key_hash', keyHash)
        .maybeSingle();
      if (error || !data) return false;
      return Number((data as { locked_until?: number }).locked_until ?? 0) > nowFn();
    };

    const recordAuthFailure = async (
      scope: string,
      key: string,
      maxFailures = RATE_MAX_FAILURES,
      windowMs = RATE_WINDOW_MS,
      lockMs = RATE_LOCK_MS
    ): Promise<number> => {
      const keyHash = await sha256Hex(`${scope}:${key}`);
      const { data, error } = await supabase.rpc('findeck_record_auth_failure', {
        p_key_hash: keyHash,
        p_now: nowFn(),
        p_window_ms: windowMs,
        p_max_failures: maxFailures,
        p_lock_ms: lockMs,
        p_scope: scope,
      });
      if (error) return 0;
      return Number(data ?? 0);
    };

    const consumeAtomicQuota = async (
      scope: string,
      key: string,
      maxCalls: number,
      windowMs = RATE_WINDOW_MS,
      lockMs = RATE_LOCK_MS
    ): Promise<boolean> => {
      const keyHash = await sha256Hex(`${scope}:${key}`);
      const { data, error } = await supabase.rpc('findeck_consume_rate_limit', {
        p_key_hash: keyHash,
        p_now: nowFn(),
        p_window_ms: windowMs,
        p_max_calls: maxCalls,
        p_lock_ms: lockMs,
        p_scope: scope,
      });
      if (error) return false;
      return data === true;
    };

    const acquireBodySlot = async (
      kind: 'submission_upload' | 'approve_extract' | 'material_upload'
    ): Promise<
      | { ok: true; slotId: number; holderToken: string }
      | { ok: false; status: 503 | 429; code: string; error: string }
    > => {
      const holderToken = crypto.randomUUID();
      const { data, error } = await supabase.rpc('findeck_acquire_body_slot', {
        p_holder_token: holderToken,
        p_kind: kind,
        p_now: nowFn(),
        p_ttl_ms: BODY_SLOT_TTL_MS,
        p_max_slots: maxBodySlots,
      });
      if (error) {
        return {
          ok: false,
          status: 503,
          code: 'SLOT_ACQUIRE_ERROR',
          error: 'Unable to reserve server processing slot.',
        };
      }
      const row = Array.isArray(data) ? data[0] : data;
      if (!row) {
        return { ok: false, status: 503, code: 'SERVER_BUSY', error: 'Server is busy; retry shortly.' };
      }
      if (row.write_mode && row.write_mode !== 'open') {
        return {
          ok: false,
          status: 503,
          code: 'WRITES_FROZEN',
          error: `Writes are temporarily paused (mode: ${row.write_mode}).`,
        };
      }
      if (!Number.isInteger(row.slot_id)) {
        return {
          ok: false,
          status: 429,
          code: 'SERVER_BUSY',
          error: 'All concurrent upload processing slots are busy. Please retry shortly.',
        };
      }
      return { ok: true, slotId: row.slot_id as number, holderToken };
    };

    const releaseBodySlot = async (slotId: number, holderToken: string): Promise<void> => {
      try {
        await supabase.rpc('findeck_release_body_slot', {
          p_slot_id: slotId,
          p_holder_token: holderToken,
        });
      } catch {
        // PostgrestFilterBuilder is a PromiseLike without .catch(); use try/catch so finally never throws
      }
    };

    /**
     * Unified zero-bypass 3-step deletion pipeline shared across ALL inline & background deletes:
     *   1. Claim RPC (exclusive claim_token + 30s TTL + dual-bucket ref check + 'deleting' tombstone)
     *   2. storage.remove([path]) (<= 8s timeout)
     *   3. Confirm RPC (queue_version + claim_token + not_before fencing) or Nack RPC
     */
    const runDeleteQueuePipeline = async (opts?: {
      targetBucket?: string;
      targetPath?: string;
      limit?: number;
    }): Promise<{ claimed: number; deleted: number; failed: number; noop: number }> => {
      const claimToken = crypto.randomUUID();
      const { data, error } = await supabase.rpc('findeck_claim_delete_queue', {
        p_now: nowFn(),
        p_limit: opts?.limit ?? 10,
        p_claim_token: claimToken,
        p_target_bucket: opts?.targetBucket ?? null,
        p_target_path: opts?.targetPath ?? null,
      });
      if (error || !Array.isArray(data) || data.length === 0) {
        return { claimed: 0, deleted: 0, failed: 0, noop: 0 };
      }

      let deleted = 0;
      let failed = 0;
      let noop = 0;

      for (const item of data as Array<{
        qid: number;
        storage_bucket: string;
        storage_path: string;
        queue_version: number;
        claim_token: string;
      }>) {
        try {
          const rm = await withTimeout<{ error: { statusCode?: number | string; status?: number | string; message?: string } | null }>(
            supabase.storage.from(item.storage_bucket).remove([item.storage_path]),
            STORAGE_REMOVE_CUTOFF_MS,
            'STORAGE_REMOVE_TIMEOUT'
          );
          const rmStatus = Number(rm.error?.statusCode ?? rm.error?.status ?? 0);
          // Treat 200 (no error) and 404 (already absent) as confirmed deletion
          if (!rm.error || rmStatus === 404) {
            const conf = await supabase.rpc('findeck_confirm_delete_queue', {
              p_qid: item.qid,
              p_claimed_version: item.queue_version,
              p_claim_token: item.claim_token,
              p_now: nowFn(),
            });
            const payload = conf.data as { ok?: boolean; code?: string } | null;
            if (!conf.error && payload?.ok) {
              deleted += 1;
            } else {
              noop += 1;
            }
          } else {
            failed += 1;
            await supabase.rpc('findeck_nack_delete_queue', {
              p_qid: item.qid,
              p_claimed_version: item.queue_version,
              p_claim_token: item.claim_token,
              p_error: rm.error.message ?? `HTTP ${rmStatus}`,
              p_now: nowFn(),
            });
          }
        } catch (err) {
          failed += 1;
          try {
            await supabase.rpc('findeck_nack_delete_queue', {
              p_qid: item.qid,
              p_claimed_version: item.queue_version,
              p_claim_token: item.claim_token,
              p_error: err instanceof Error ? err.message : 'remove_exception',
              p_now: nowFn(),
            });
          } catch {
            // PostgrestFilterBuilder has no .catch(); swallow secondary nack failure cleanly
          }
        }
      }
      return { claimed: data.length, deleted, failed, noop };
    };

    /**
     * Decoupled dual-pepper verification + write-fence-compliant linearized upgrade:
     *   1. Try new `FINDECK_PASSCODE_PEPPER` (>= 16 chars)
     *   2. If mismatch and row.pepper_version === 1 and `FINDECK_LEGACY_PASSCODE_PEPPER` (>= 12 chars),
     *      verify read-only with legacy pepper, then call `findeck_upgrade_legacy_passcode_linearized`:
     *      - In `open`: atomic conditional UPDATE ... RETURNING * (0 rows -> PASSCODE_ROTATED_RETRY)
     *      - In `draining`/`frozen`: pure read-only SELECT ... FOR SHARE (0 DB writes)
     */
    const verifyAndLinearizePrivateRow = async (
      row: DbMaterialRow,
      candidatePasscode: string
    ): Promise<
      | { ok: true; row: DbMaterialRow }
      | { ok: false; code: 'PEPPER_UNCONFIGURED' | 'INVALID_PASSCODE' | 'PASSCODE_ROTATED_RETRY' }
    > => {
      const hasNewPepper = passcodePepper.length >= MIN_PEPPER_LEN;
      const hasLegacyPepper = legacyPepper.length >= MIN_LEGACY_PEPPER_LEN;
      if (!hasNewPepper && !hasLegacyPepper) {
        return { ok: false, code: 'PEPPER_UNCONFIGURED' };
      }

      if (hasNewPepper) {
        const matchedNew = await verifyPasscodeHash(candidatePasscode, row.passcode_hash, passcodePepper);
        if (matchedNew) {
          return { ok: true, row };
        }
      }

      const rowVersion = Number(row.pepper_version ?? 1);
      if (rowVersion === 1 && hasLegacyPepper && row.passcode_hash) {
        const matchedLegacy = await verifyPasscodeHash(candidatePasscode, row.passcode_hash, legacyPepper);
        if (matchedLegacy) {
          // If new pepper is configured, linearize upgrade (or read-only snapshot if draining/frozen)
          if (hasNewPepper) {
            const newHash = await hashPasscodeHardened(candidatePasscode, passcodePepper);
            const upRes = await supabase.rpc('findeck_upgrade_legacy_passcode_linearized', {
              p_material_id: row.id,
              p_old_hash: row.passcode_hash,
              p_new_hash: newHash,
              p_now: nowFn(),
            });
            const payload = upRes.data as { ok?: boolean; code?: string; material?: DbMaterialRow } | null;
            if (upRes.error || !payload?.ok || !payload.material) {
              return { ok: false, code: 'PASSCODE_ROTATED_RETRY' };
            }
            return { ok: true, row: payload.material };
          }
          return { ok: true, row };
        }
      }

      return { ok: false, code: 'INVALID_PASSCODE' };
    };

    try {
      // GET /health — public capability discovery (lightweight rate limit + honest DB probe)
      if (req.method === 'GET' && route === '/health') {
        const healthKeyHash = await sha256Hex(`health:${ip}`);
        const quotaRes = await supabase.rpc('findeck_consume_rate_limit', {
          p_key_hash: healthKeyHash,
          p_now: nowFn(),
          p_window_ms: 60_000,
          p_max_calls: 120,
          p_lock_ms: 60_000,
          p_scope: 'health',
        });
        if (quotaRes.error) {
          return jsonResponse(
            { ok: false, code: 'DB_UNAVAILABLE', error: 'Database health probe failed.' },
            503
          );
        }
        if (quotaRes.data !== true) {
          return jsonResponse({ error: 'Rate limit exceeded.' }, 429, { 'Retry-After': '60' });
        }
        const modeRes = await supabase.rpc('findeck_get_write_mode');
        const rawMode = modeRes.data;
        if (
          modeRes.error ||
          (rawMode !== 'open' && rawMode !== 'draining' && rawMode !== 'frozen')
        ) {
          return jsonResponse(
            { ok: false, code: 'DB_UNAVAILABLE', error: 'Unable to read database write_mode.' },
            503
          );
        }
        return jsonResponse(
          {
            ok: true,
            schemaVersion: inboxEnabled ? '1a-inbox' : '1a-core',
            formats: ALL_CANONICAL_FORMATS,
            inboxEnabled,
            writeMode: rawMode,
            maxFileBytes: MAX_FILE_BYTES,
            pepperConfigured: passcodePepper.length >= MIN_PEPPER_LEN,
            legacyPepperActive: legacyPepper.length >= MIN_LEGACY_PEPPER_LEN,
          },
          200
        );
      }

      // Admin authentication check (only when header is provided)
      let isAdmin = false;
      if (adminHeader) {
        if (await isRateLocked('admin', ip)) {
          return jsonResponse(
            { error: 'Too many failed auth attempts. Please wait 15 minutes.' },
            429,
            { 'Retry-After': '900' }
          );
        }
        isAdmin =
          adminSecret.length >= MIN_ADMIN_SECRET_LEN &&
          (await timingSafeEqualSecret(adminHeader, adminSecret));
        if (isAdmin) {
          await resetAuthAttempts('admin', ip);
        } else {
          await recordAuthFailure('admin', ip, RATE_MAX_FAILURES, RATE_WINDOW_MS, RATE_LOCK_MS);
        }
      }

      // GET /admin/verify — independent admin token verification (fixes false adminVerified gate)
      if (req.method === 'GET' && route === '/admin/verify') {
        if (!isAdmin) {
          return jsonResponse({ ok: false, error: 'Invalid or missing admin token.' }, 401);
        }
        return jsonResponse({ ok: true, inboxEnabled }, 200);
      }

      // Delegate Wave 1A-Inbox routes when registered
      if (options.inboxRouteHandler) {
        const ctx: HandlerRequestContext = {
          req,
          url,
          route,
          ip,
          isAdmin,
          adminSecret,
          passcodePepper,
          legacyPepper,
          maxBodySlots,
          supabase,
          env: options.env,
          fetchImpl,
          now: nowFn,
          consumeAtomicQuota,
          isRateLocked,
          recordAuthFailure,
          resetAuthAttempts,
          runDeleteQueuePipeline,
          acquireBodySlot,
          releaseBodySlot,
        };
        const inboxRes = await options.inboxRouteHandler(ctx);
        if (inboxRes) return inboxRes;
      }

      // POST /materials/analyze-ai — Author-gated optional Cloud AI deep decomposition
      if (req.method === 'POST' && route === '/materials/analyze-ai') {
        if (!isAdmin) {
          return jsonResponse({ error: 'Invalid or missing admin token.' }, 401);
        }

        const aiApiUrl = (options.env.get('FINDECK_AI_API_URL') ?? '').trim();
        const aiApiKey = (options.env.get('FINDECK_AI_API_KEY') ?? '').trim();
        const aiModel = (options.env.get('FINDECK_AI_MODEL') ?? 'gemini-2.5-flash').trim();
        const customAiHosts = (options.env.get('FINDECK_AI_ALLOWED_HOSTS') ?? '').trim();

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

        const ipQuotaOk = await consumeAtomicQuota('ai_analyze', ip, AI_RATE_MAX_PER_IP);
        const globalQuotaOk = ipQuotaOk
          ? await consumeAtomicQuota('ai_analyze_global', 'global', AI_RATE_MAX_GLOBAL)
          : false;
        if (!ipQuotaOk || !globalQuotaOk) {
          return jsonResponse(
            { error: 'AI analysis rate limit reached. Please wait 15 minutes.' },
            429,
            { 'Retry-After': '900' }
          );
        }

        const bodyRes = await readBoundedTextBody(req.body, MAX_JSON_BODY_BYTES);
        if (!bodyRes.ok) {
          return jsonResponse({ error: bodyRes.error }, bodyRes.status);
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
          const aiRes = await fetchImpl(aiApiUrl, {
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

      // GET /materials — lightweight list (omits raw_text; supports dual-pepper unlock)
      if (req.method === 'GET' && route === '/materials') {
        if (passcode && !isAdmin) {
          const allowed = await consumeAtomicQuota('passcode', ip, RATE_MAX_FAILURES);
          if (!allowed) {
            return jsonResponse(
              { error: 'Too many failed passcode attempts. Please wait 15 minutes.' },
              429,
              { 'Retry-After': '900' }
            );
          }
        }

        const rawLimit = Number(url.searchParams.get('limit') ?? MAX_LIST_LIMIT);
        const limit = Number.isFinite(rawLimit)
          ? Math.max(1, Math.min(MAX_LIST_LIMIT, Math.floor(rawLimit)))
          : MAX_LIST_LIMIT;
        const rawOffset = Number(url.searchParams.get('offset') ?? 0);
        const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.floor(rawOffset)) : 0;

        let query = supabase
          .from(MATERIALS_TABLE)
          .select(
            'id,title,file_name,format,parse_status,indexing_policy,mime_type,size_bytes,doc_type,module_tag,visibility,passcode_hash,pepper_version,analysis_json,created_at,updated_at'
          );

        if (!isAdmin && !passcode) {
          query = query.eq('visibility', 'public');
        }

        const scanRangeEnd =
          !isAdmin && passcode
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
            visible.push(toPublicMaterialRecord(row, false));
          } else if (passcode) {
            privateChecked += 1;
            const res = await verifyAndLinearizePrivateRow(row, passcode);
            if (res.ok) {
              privateMatched += 1;
              visible.push(toPublicMaterialRecord(res.row, false));
            }
          }
        }

        if (passcode && !isAdmin && (privateChecked === 0 || privateMatched > 0)) {
          await resetAuthAttempts('passcode', ip);
        }

        const paged = !isAdmin && passcode ? visible.slice(offset, offset + limit) : visible;
        return jsonResponse({ materials: paged }, 200);
      }

      // GET /materials/:id — full detail including raw_text
      const detailMatch = /^\/materials\/([A-Za-z0-9_-]+)$/.exec(route);
      if (req.method === 'GET' && detailMatch) {
        const id = detailMatch[1];
        const { data, error } = await supabase
          .from(MATERIALS_TABLE)
          .select('*')
          .eq('id', id)
          .maybeSingle();

        if (error || !data) {
          return jsonResponse({ error: 'Material not found.' }, 404);
        }
        let row = data as DbMaterialRow;
        if (row.visibility === 'private' && !isAdmin) {
          if (!(await consumeAtomicQuota('passcode', ip, RATE_MAX_FAILURES))) {
            return jsonResponse({ error: 'Too many failed passcode attempts.' }, 429, {
              'Retry-After': '900',
            });
          }
          const check = await verifyAndLinearizePrivateRow(row, passcode);
          if (!check.ok) {
            if (check.code === 'PEPPER_UNCONFIGURED') {
              return jsonResponse({ error: 'Private passcode verification is not configured.' }, 500);
            }
            return jsonResponse(
              {
                error:
                  check.code === 'PASSCODE_ROTATED_RETRY'
                    ? 'Passcode was updated concurrently; please retry.'
                    : 'Valid passcode required.',
                code: check.code,
              },
              403
            );
          }
          row = check.row;
          await resetAuthAttempts('passcode', ip);
        }

        return jsonResponse({ material: toPublicMaterialRecord(row, true) }, 200);
      }

      // GET /materials/:id/file — stream original binary with strict sandbox CSP + frame-ancestors 'none'
      const fileMatch = /^\/materials\/([A-Za-z0-9_-]+)\/file$/.exec(route);
      if (req.method === 'GET' && fileMatch) {
        const id = fileMatch[1];
        const { data, error } = await supabase
          .from(MATERIALS_TABLE)
          .select('id,file_name,format,visibility,passcode_hash,pepper_version,storage_path')
          .eq('id', id)
          .maybeSingle();

        if (error || !data) {
          return jsonResponse({ error: 'Material not found.' }, 404);
        }
        const row = data as DbMaterialRow;
        if (row.visibility === 'private' && !isAdmin) {
          if (!(await consumeAtomicQuota('passcode', ip, RATE_MAX_FAILURES))) {
            return jsonResponse({ error: 'Too many failed passcode attempts.' }, 429, {
              'Retry-After': '900',
            });
          }
          const check = await verifyAndLinearizePrivateRow(row, passcode);
          if (!check.ok) {
            if (check.code === 'PEPPER_UNCONFIGURED') {
              return jsonResponse({ error: 'Private passcode verification is not configured.' }, 500);
            }
            return jsonResponse(
              {
                error:
                  check.code === 'PASSCODE_ROTATED_RETRY'
                    ? 'Passcode was updated concurrently; please retry.'
                    : 'Valid passcode required.',
                code: check.code,
              },
              403
            );
          }
          await resetAuthAttempts('passcode', ip);
        }

        const dl = await supabase.storage.from(MATERIALS_BUCKET).download(row.storage_path);
        if (dl.error || !dl.data) {
          return jsonResponse({ error: 'Original file missing from storage.' }, 404);
        }

        const isLegacyBinary = row.format === 'doc' || row.format === 'ppt';
        const responseMime = isLegacyBinary
          ? 'application/octet-stream'
          : row.format === 'html'
            ? 'text/plain; charset=utf-8'
            : isCanonicalFormat(row.format)
              ? FORMAT_CANONICAL_MIME[row.format]
              : 'application/octet-stream';

        return new Response(dl.data.stream(), {
          status: 200,
          headers: {
            ...CORS_HEADERS,
            'Content-Type': responseMime,
            'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(row.file_name)}`,
            'Content-Security-Policy': "default-src 'none'; sandbox; frame-ancestors 'none'",
            'X-Content-Type-Options': 'nosniff',
            'Referrer-Policy': 'no-referrer',
            'Cache-Control': 'private, no-store',
          },
        });
      }

      // POST /materials — admin upload wired into upload_body_slots + upload_staging_leases + shared 9-format fileValidator
      if (req.method === 'POST' && route === '/materials') {
        if (!isAdmin) {
          return jsonResponse({ error: 'Invalid or missing admin token.' }, 401);
        }

        const slot = await acquireBodySlot('material_upload');
        if (!slot.ok) {
          return jsonResponse(
            { error: slot.error, code: slot.code },
            slot.status,
            slot.status === 429 ? { 'Retry-After': '5' } : undefined
          );
        }

        const overallCtrl = new AbortController();
        const overallTimer = setTimeout(() => overallCtrl.abort(), BODY_IO_CUTOFF_MS);
        try {
          const readCtrl = new AbortController();
          const readTimer = setTimeout(() => readCtrl.abort(), BODY_READ_CUTOFF_MS);
          const onOverallAbort = () => readCtrl.abort();
          overallCtrl.signal.addEventListener('abort', onOverallAbort, { once: true });

          let parsedMultipart;
          try {
            parsedMultipart = await parseBoundedMultipart(req, {
              maxTotalBytes: MAX_ADMIN_MULTIPART_BYTES,
              maxFileBytes: MAX_FILE_BYTES,
              maxMetadataBytes: MAX_ADMIN_METADATA_BYTES,
              maxParts: 4,
              signal: readCtrl.signal,
            });
          } finally {
            clearTimeout(readTimer);
            overallCtrl.signal.removeEventListener('abort', onOverallAbort);
          }

          if (!parsedMultipart.ok) {
            return jsonResponse(
              { error: parsedMultipart.error, code: parsedMultipart.code },
              parsedMultipart.status
            );
          }

          const { metadataText, fileBytes, fileName: partFileName } = parsedMultipart.value;
          if (utf8ByteLength(metadataText) > MAX_ADMIN_METADATA_BYTES) {
            return jsonResponse({ error: 'Metadata payload exceeds 256 KB UTF-8 limit.' }, 413);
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
            meta = JSON.parse(metadataText);
          } catch {
            return jsonResponse({ error: 'Malformed metadata JSON.' }, 400);
          }

          const validated = await validateAndExtractUploadedFile(
            String(meta.format ?? ''),
            meta.fileName || partFileName,
            fileBytes,
            { extractTrustedText: true }
          );
          if (!validated.ok) {
            return jsonResponse(
              { error: validated.error, code: validated.code },
              validated.status
            );
          }

          const analysisInput =
            meta.analysis && typeof meta.analysis === 'object' && !Array.isArray(meta.analysis)
              ? {
                  ...(meta.analysis as Record<string, unknown>),
                  ...(validated.value.pptxMeta && !(meta.analysis as Record<string, unknown>).pptxMeta
                    ? { pptxMeta: validated.value.pptxMeta }
                    : {}),
                }
              : meta.analysis;
          const analysisRes = sanitizeAnalysisPayload(analysisInput);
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
            if (passcodePepper.length < MIN_PEPPER_LEN) {
              return jsonResponse(
                {
                  error: 'Server FINDECK_PASSCODE_PEPPER (>= 16 chars) is not configured.',
                  code: 'PEPPER_UNCONFIGURED',
                },
                500
              );
            }
            if (trimmedPass.length < MIN_PASSCODE_LEN) {
              return jsonResponse(
                { error: `Private materials require a passcode of at least ${MIN_PASSCODE_LEN} characters.` },
                400
              );
            }
          }

          const materialId = `mat_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
          const uploadId = crypto.randomUUID();
          const contentSha256 = await sha256Hex(fileBytes);
          const storagePath = `materials/${materialId}/${uploadId}-${contentSha256}`;

          // Step 1: Reserve formal-bucket lease (Rank 0 -> Rank 3)
          const leaseRes = await supabase.rpc('findeck_reserve_material_lease', {
            p_upload_id: uploadId,
            p_storage_path: storagePath,
            p_content_sha256: contentSha256,
            p_size_bytes: fileBytes.byteLength,
            p_now: nowFn(),
            p_ttl_ms: LEASE_TTL_MS,
          });
          const leasePayload = leaseRes.data as { ok?: boolean; code?: string; writeMode?: string } | null;
          if (leaseRes.error || !leasePayload?.ok) {
            const isFrozen = leasePayload?.code === 'WRITES_FROZEN';
            return jsonResponse(
              {
                error: isFrozen
                  ? `Writes are temporarily paused (mode: ${leasePayload?.writeMode ?? 'frozen'}).`
                  : 'Failed to reserve material upload lease.',
                code: leasePayload?.code ?? 'LEASE_RESERVE_FAILED',
              },
              isFrozen ? 503 : 500
            );
          }

          // Step 2: Bounded immutable Storage upload (`upsert: false`)
          try {
            const up = await withTimeout<{ error: unknown }>(
              supabase.storage.from(MATERIALS_BUCKET).upload(storagePath, fileBytes, {
                contentType: validated.value.canonicalMime,
                upsert: false,
              }),
              STORAGE_WRITE_CUTOFF_MS,
              'STORAGE_UPLOAD_TIMEOUT'
            );
            if (up.error) {
              const definite4xx = isDefiniteStorage4xx(up.error);
              await supabase.rpc('findeck_abort_material_lease', {
                p_upload_id: uploadId,
                p_is_definite_4xx: definite4xx,
                p_now: nowFn(),
              });
              return jsonResponse(
                { error: 'Failed to store uploaded file.', code: 'STORAGE_UPLOAD_FAILED' },
                definite4xx ? 400 : 502
              );
            }
          } catch {
            // Unknown outcome / timeout -> conservative 15m expiring_cleanup + monotonic delete queue
            await supabase.rpc('findeck_abort_material_lease', {
              p_upload_id: uploadId,
              p_is_definite_4xx: false,
              p_now: nowFn(),
            });
            return jsonResponse(
              { error: 'Storage upload timed out; scheduled for safe cleanup.', code: 'STORAGE_UPLOAD_TIMEOUT' },
              504
            );
          }

          // Step 3: Conditional atomic commit RPC (checks status='reserved' & expires_at > now)
          const passcodeHash =
            visibility === 'private' ? await hashPasscodeHardened(trimmedPass, passcodePepper) : null;
          const trustedRawText =
            validated.value.parseStatus === 'legacy_binary'
              ? ''
              : validated.value.format === 'pdf'
                ? String(meta.rawText ?? '').replace(/\u0000/g, '').slice(0, MAX_RAW_TEXT_CHARS)
                : validated.value.extractedRawText ||
                  String(meta.rawText ?? '').replace(/\u0000/g, '').slice(0, MAX_RAW_TEXT_CHARS);

          const commitRes = await supabase.rpc('findeck_commit_material_upload', {
            p_upload_id: uploadId,
            p_material_id: materialId,
            p_title: String(meta.title || validated.value.cleanFileName).trim().slice(0, 140),
            p_file_name: validated.value.cleanFileName,
            p_format: validated.value.format,
            p_parse_status: validated.value.parseStatus,
            p_indexing_policy: validated.value.indexingPolicy,
            p_mime_type: validated.value.canonicalMime,
            p_size_bytes: fileBytes.byteLength,
            p_doc_type: docType,
            p_module_tag: moduleTag,
            p_visibility: visibility,
            p_passcode_hash: passcodeHash,
            p_pepper_version: 2,
            p_content_sha256: contentSha256,
            p_storage_path: storagePath,
            p_analysis_json: analysisRes.value,
            p_raw_text: trustedRawText,
            p_now: nowFn(),
          });

          const commitPayload = commitRes.data as {
            ok?: boolean;
            code?: string;
            material?: DbMaterialRow;
          } | null;

          if (commitRes.error || !commitPayload?.ok || !commitPayload.material) {
            const code = commitPayload?.code ?? 'COMMIT_FAILED';
            const status = code === 'WRITES_FROZEN' ? 503 : code === 'LEASE_EXPIRED' ? 408 : 500;
            return jsonResponse({ error: `Failed to commit material (${code}).`, code }, status);
          }

          return jsonResponse({ material: toPublicMaterialRecord(commitPayload.material, true) }, 201);
        } finally {
          clearTimeout(overallTimer);
          await releaseBodySlot(slot.slotId, slot.holderToken);
        }
      }

      // PATCH /materials/:id — admin edit metadata/analysis/visibility under write fence
      const itemMatch = /^\/materials\/([A-Za-z0-9_-]+)$/.exec(route);
      if (req.method === 'PATCH' && itemMatch) {
        if (!isAdmin) {
          return jsonResponse({ error: 'Invalid or missing admin token.' }, 401);
        }
        const id = itemMatch[1];

        const bodyRes = await readBoundedTextBody(req.body, MAX_JSON_BODY_BYTES);
        if (!bodyRes.ok) {
          return jsonResponse({ error: bodyRes.error }, bodyRes.status);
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
          .from(MATERIALS_TABLE)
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

        const nextTitle =
          typeof patch.title === 'string' && patch.title.trim()
            ? patch.title.trim().slice(0, 140)
            : null;
        const nextDocType =
          patch.docType && ALLOWED_DOC_TYPES.has(patch.docType.toLowerCase())
            ? patch.docType.toLowerCase()
            : null;
        const nextModuleTag =
          patch.moduleTag && ALLOWED_MODULES.has(patch.moduleTag) ? patch.moduleTag : null;

        let nextAnalysis: Record<string, unknown> | null = null;
        if (patch.analysis !== undefined) {
          const analysisRes = sanitizeAnalysisPayload(patch.analysis);
          if (!analysisRes.ok) {
            return jsonResponse({ error: analysisRes.error }, 400);
          }
          if (nextDocType) {
            analysisRes.value.docType = nextDocType;
          }
          nextAnalysis = analysisRes.value;
        } else if (nextDocType && existing.analysis_json && typeof existing.analysis_json === 'object') {
          nextAnalysis = { ...existing.analysis_json, docType: nextDocType };
        }

        let nextVisibility: 'public' | 'private' | null = null;
        let nextPasscodeHash: string | null = null;
        let clearPasscode = false;
        let nextPepperVersion: number | null = null;

        if (patch.visibility === 'public') {
          nextVisibility = 'public';
          clearPasscode = true;
          nextPepperVersion = 2;
        } else if (patch.visibility === 'private') {
          const nextPass = (patch.passcode ?? '').trim();
          if (nextPass) {
            if (passcodePepper.length < MIN_PEPPER_LEN) {
              return jsonResponse(
                { error: 'Server FINDECK_PASSCODE_PEPPER (>= 16 chars) is not configured.' },
                500
              );
            }
            if (nextPass.length < MIN_PASSCODE_LEN) {
              return jsonResponse(
                { error: `Passcode must be at least ${MIN_PASSCODE_LEN} characters.` },
                400
              );
            }
            nextVisibility = 'private';
            nextPasscodeHash = await hashPasscodeHardened(nextPass, passcodePepper);
            nextPepperVersion = 2;
          } else if (existing.passcode_hash) {
            nextVisibility = 'private';
          } else {
            return jsonResponse(
              { error: 'Switching a public material to private requires a new passcode (>= 8 chars).' },
              400
            );
          }
        }

        const updRes = await supabase.rpc('findeck_patch_material_guarded', {
          p_material_id: id,
          p_title: nextTitle,
          p_doc_type: nextDocType,
          p_module_tag: nextModuleTag,
          p_visibility: nextVisibility,
          p_passcode_hash: nextPasscodeHash,
          p_clear_passcode: clearPasscode,
          p_pepper_version: nextPepperVersion,
          p_analysis_json: nextAnalysis,
          p_now: nowFn(),
        });

        const updPayload = updRes.data as {
          ok?: boolean;
          code?: string;
          material?: DbMaterialRow;
        } | null;

        if (updRes.error || !updPayload?.ok || !updPayload.material) {
          const code = updPayload?.code ?? 'UPDATE_FAILED';
          const status = code === 'WRITES_FROZEN' ? 503 : code === 'NOT_FOUND' ? 404 : 500;
          return jsonResponse({ error: `Update failed (${code}).`, code }, status);
        }

        return jsonResponse({ material: toPublicMaterialRecord(updPayload.material, true) }, 200);
      }

      // DELETE /materials/:id — Outbox transactional delete (flips lease -> 'deleting' + monotonic queue) + zero-bypass inline 3-step pipeline
      if (req.method === 'DELETE' && itemMatch) {
        if (!isAdmin) {
          return jsonResponse({ error: 'Invalid or missing admin token.' }, 401);
        }
        const id = itemMatch[1];

        const delRes = await supabase.rpc('findeck_delete_material_outbox', {
          p_material_id: id,
          p_now: nowFn(),
        });
        const delPayload = delRes.data as {
          ok?: boolean;
          code?: string;
          storagePath?: string;
        } | null;

        if (delRes.error || !delPayload?.ok) {
          const code = delPayload?.code ?? 'DELETE_FAILED';
          const status = code === 'WRITES_FROZEN' ? 503 : code === 'NOT_FOUND' ? 404 : 500;
          return jsonResponse({ error: `Delete failed (${code}).`, code }, status);
        }

        let storageCleanupOk = true;
        if (delPayload.storagePath) {
          const pipeRes = await runDeleteQueuePipeline({
            targetBucket: MATERIALS_BUCKET,
            targetPath: delPayload.storagePath,
            limit: 1,
          });
          storageCleanupOk = pipeRes.deleted > 0;
        }

        return jsonResponse({ deleted: true, storageCleanupOk }, 200);
      }

      return jsonResponse({ error: 'Route not found.' }, 404);
    } catch {
      return jsonResponse({ error: 'Unexpected internal error.' }, 500);
    }
  };
}
