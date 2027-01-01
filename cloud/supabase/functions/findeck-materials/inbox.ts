/**
 * FinDeck Wave 1A-Inbox — Quarantine Submission Inbox & Review Queue Route Handler
 *
 * Implements the full Write-Only Quarantine Airlock:
 *   - Public: GET /campaigns/:slug, POST /campaigns/:slug/submissions,
 *             GET /campaigns/:slug/submissions/by-idempotency/:key,
 *             GET /submissions/:id/status, DELETE /submissions/:id
 *   - Admin:  GET /admin/submissions, GET /admin/submissions/:id/file,
 *             POST /admin/submissions/:id/approve, resolve, reject,
 *             DELETE /admin/submissions/:id[?alsoDeletePublished=true],
 *             GET/POST/PATCH/DELETE /admin/campaigns, POST /admin/campaigns/:id/unlock-ratelimit,
 *             POST /admin/submissions/sweep (admin OR x-cron-secret >= 24)
 */

import {
  ALL_CANONICAL_FORMATS,
  FORMAT_CANONICAL_MIME,
  isCanonicalFormat,
  validateAndExtractUploadedFile,
} from './fileValidator.ts';
import {
  type DbMaterialRow,
  type HandlerRequestContext,
  MATERIALS_BUCKET,
  MATERIALS_TABLE,
  RATE_TABLE,
  toPublicMaterialRecord,
} from './handler.ts';
import { parseBoundedMultipart } from './multipart.ts';
import {
  ALLOWED_DOC_TYPES,
  ALLOWED_MODULES,
  BODY_IO_CUTOFF_MS,
  BODY_READ_CUTOFF_MS,
  CAMPAIGN_SLUG_RE,
  CORS_HEADERS,
  hashPasscodeHardened,
  HEX64_RE,
  hmacSha256Hex,
  isAllowedSubmissionWebhookUrl,
  isWeakIntakeCode,
  jsonResponse,
  LEASE_TTL_MS,
  MAX_FILE_BYTES,
  MAX_JSON_BODY_BYTES,
  MAX_PREVIEW_EXCERPT_CHARS,
  MAX_RAW_TEXT_CHARS,
  MAX_SUBMISSION_METADATA_BYTES,
  MIN_CRON_SECRET_LEN,
  MIN_PASSCODE_LEN,
  MIN_PEPPER_LEN,
  readBoundedTextBody,
  safeStr,
  sanitizeAnalysisPayload,
  sha256Hex,
  STORAGE_WRITE_CUTOFF_MS,
  SUBMISSION_TTL_MS,
  timingSafeEqualSecret,
  utf8ByteLength,
  UUID_RE,
  verifyPasscodeHash,
} from './security.ts';

export const SUBMISSIONS_BUCKET = 'findeck-submissions';
export const CAMPAIGNS_TABLE = 'findeck_intake_campaigns';
export const SUBMISSIONS_TABLE = 'findeck_submissions';

const DEFAULT_INBOX_PHYSICAL_CAP_BYTES = 300 * 1024 * 1024; // 300 MB
const GLOBAL_MAX_ACTIVE_SUBMISSIONS = 50;
const GLOBAL_PBKDF2_PER_MINUTE = 120;
const RECEIPT_IP_PER_10M = 60;
const RECEIPT_GLOBAL_PER_10M = 600;
const WRONG_INTAKE_CODE_MAX = 15;
const WRONG_INTAKE_CODE_WINDOW_MS = 15 * 60 * 1000;
const CAMPAIGN_ATTEMPT_WINDOW_MS = 60 * 60 * 1000;
const OPEN_CAMPAIGN_GLOBAL_PER_10M = 40;
const OPEN_CAMPAIGN_GLOBAL_WINDOW_MS = 10 * 60 * 1000;
const OPEN_CAMPAIGN_IP_TOTAL_PER_HOUR = 60;
const OPEN_CAMPAIGN_MAX_IP_HOURLY = 60;
const CAMPAIGN_LIST_GLOBAL_PER_MIN = 300;

interface DbCampaignRow {
  id: string;
  slug: string;
  workspace_id?: string | null;
  title: string;
  description: string;
  intake_code_hash: string | null;
  require_intake_code?: boolean;
  enabled: boolean;
  dedup_enabled: boolean;
  expires_at: number | null;
  max_file_bytes: number;
  ip_hourly_limit: number;
  quota_bytes: number;
  used_bytes: number;
  max_items: number;
  used_items: number;
  allowed_formats: string[];
  default_doc_type: string;
  created_at: number;
  updated_at: number;
}

interface DbSubmissionRow {
  id: string;
  campaign_id: string;
  client_idempotency_key: string | null;
  dedup_key: string | null;
  title: string;
  file_name: string;
  format: string;
  parse_status: string;
  indexing_policy: string;
  mime_type: string;
  size_bytes: number;
  doc_type: string;
  module_tag: string;
  submitter_alias: string | null;
  submitter_note: string | null;
  content_sha256: string | null;
  storage_bucket: string;
  storage_path: string;
  receipt_token_hash: string | null;
  draft_analysis_json: unknown;
  preview_excerpt: string | null;
  status:
    | 'pending'
    | 'approving'
    | 'approved'
    | 'rejected'
    | 'withdrawn'
    | 'expired'
    | 'archived_offline'
    | 'erased';
  approval_op_id: string | null;
  approval_fencing_token: number;
  target_material_id: string | null;
  target_storage_path: string | null;
  approving_started_at: number | null;
  quota_released: boolean;
  storage_released: boolean;
  review_note: string | null;
  published_material_id: string | null;
  created_at: number;
  reviewed_at: number | null;
  expires_at: number;
}

function mapPublicSubmissionStatus(status: DbSubmissionRow['status']): string | null {
  if (status === 'erased') return null;
  if (status === 'approving') return 'pending';
  return status;
}

function toPublicCampaign(c: DbCampaignRow) {
  return {
    id: c.id,
    slug: c.slug,
    title: c.title,
    description: c.description,
    requireIntakeCode: c.require_intake_code !== false,
    maxFileBytes: Number(c.max_file_bytes),
    allowedFormats: Array.isArray(c.allowed_formats) ? c.allowed_formats : ALL_CANONICAL_FORMATS,
    defaultDocType: c.default_doc_type,
    dedupEnabled: Boolean(c.dedup_enabled),
    expiresAt: c.expires_at ? Number(c.expires_at) : null,
  };
}

function toAdminCampaign(c: DbCampaignRow) {
  return {
    ...toPublicCampaign(c),
    enabled: Boolean(c.enabled),
    ipHourlyLimit: Number(c.ip_hourly_limit),
    quotaBytes: Number(c.quota_bytes),
    usedBytes: Number(c.used_bytes),
    maxItems: Number(c.max_items),
    usedItems: Number(c.used_items),
    createdAt: Number(c.created_at),
    updatedAt: Number(c.updated_at),
  };
}

function toAdminSubmission(s: DbSubmissionRow) {
  return {
    id: s.id,
    campaignId: s.campaign_id,
    title: s.title,
    fileName: s.file_name,
    format: s.format,
    parseStatus: s.parse_status,
    indexingPolicy: s.indexing_policy,
    mimeType: s.mime_type,
    sizeBytes: Number(s.size_bytes),
    docType: s.doc_type,
    moduleTag: s.module_tag,
    submitterAlias: s.submitter_alias ?? '',
    submitterNote: s.submitter_note ?? '',
    contentSha256: s.content_sha256 ?? null,
    contentSha256Prefix: s.content_sha256 ? s.content_sha256.slice(0, 12) : null,
    draftAnalysisTrust: s.draft_analysis_json ? 'untrusted_client_draft' : null,
    draftAnalysis: s.draft_analysis_json ?? null,
    previewExcerpt: s.preview_excerpt ?? '',
    status: s.status,
    publicStatus: mapPublicSubmissionStatus(s.status),
    reviewNote: s.review_note ?? '',
    publishedMaterialId: s.published_material_id ?? null,
    quotaReleased: Boolean(s.quota_released),
    storageReleased: Boolean(s.storage_released),
    createdAt: Number(s.created_at),
    reviewedAt: s.reviewed_at ? Number(s.reviewed_at) : null,
    expiresAt: Number(s.expires_at),
  };
}

const DEFINITE_NON_CREATING_STORAGE_4XX = new Set([400, 401, 403, 413, 415, 422]);

function isDefiniteStorage4xx(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { statusCode?: number | string; status?: number | string };
  const code = Number(e.statusCode ?? e.status ?? 0);
  // Treat 408 (timeout), 409 (already exists), and 429 as indeterminate -> 15m conservative grace cleanup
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

async function verifyTurnstileIfConfigured(
  ctx: HandlerRequestContext,
  token: string
): Promise<boolean> {
  const secret = (ctx.env.get('FINDECK_TURNSTILE_SECRET') ?? '').trim();
  if (!secret) return true;
  if (!token) return false;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5_000);
  try {
    const res = await ctx.fetchImpl('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      redirect: 'error',
      signal: ctrl.signal,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `secret=${encodeURIComponent(secret)}&response=${encodeURIComponent(token)}&remoteip=${encodeURIComponent(ctx.ip)}`,
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { success?: boolean };
    return data.success === true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function notifySubmissionWebhookBestEffort(
  ctx: HandlerRequestContext,
  summary: { campaignSlug: string; submissionId: string; title: string; format: string; sizeBytes: number }
): Promise<void> {
  const webhookUrl = (ctx.env.get('FINDECK_SUBMISSION_WEBHOOK_URL') ?? '').trim();
  if (!webhookUrl || !isAllowedSubmissionWebhookUrl(webhookUrl)) return;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4_000);
  try {
    await ctx.fetchImpl(webhookUrl, {
      method: 'POST',
      redirect: 'error',
      signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        msg_type: 'text',
        content: {
          text: `[FinDeck Inbox] New submission ${summary.submissionId} in ${summary.campaignSlug}: ${summary.title} (.${summary.format}, ${Math.ceil(summary.sizeBytes / 1024)} KB)`,
        },
      }),
    });
  } catch {
    // Non-blocking best-effort notification
  } finally {
    clearTimeout(timer);
  }
}

export async function handleInboxRoutes(ctx: HandlerRequestContext): Promise<Response | null> {
  const { req, url, route, ip, isAdmin, passcodePepper, supabase, now } = ctx;

  const rawPhysicalCap = Number(ctx.env.get('FINDECK_INBOX_PHYSICAL_CAP_BYTES') ?? DEFAULT_INBOX_PHYSICAL_CAP_BYTES);
  const physicalCapBytes =
    Number.isFinite(rawPhysicalCap) && rawPhysicalCap >= 15 * 1024 * 1024
      ? Math.floor(rawPhysicalCap)
      : DEFAULT_INBOX_PHYSICAL_CAP_BYTES;

  // =========================================================================
  // 1a. PUBLIC: GET /campaigns (list active passwordless open campaigns ONLY)
  // =========================================================================
  if (req.method === 'GET' && route === '/campaigns') {
    const allowedIp = await ctx.consumeAtomicQuota('campaign_list', ip, 60, 60_000, 60_000);
    const allowedGlobal = allowedIp
      ? await ctx.consumeAtomicQuota('campaign_list_global', 'global', CAMPAIGN_LIST_GLOBAL_PER_MIN, 60_000, 60_000)
      : false;
    if (!allowedIp || !allowedGlobal) {
      return jsonResponse({ error: 'Too many requests.' }, 429, { 'Retry-After': '60' });
    }
    const nowMs = now();
    const { data, error } = await supabase
      .from(CAMPAIGNS_TABLE)
      .select(
        'id,slug,title,description,enabled,dedup_enabled,require_intake_code,expires_at,max_file_bytes,allowed_formats,default_doc_type'
      )
      .eq('enabled', true)
      .eq('require_intake_code', false)
      .or(`expires_at.is.null,expires_at.gt.${nowMs}`)
      .order('created_at', { ascending: false })
      .limit(20);

    if (error) {
      return jsonResponse({ error: 'Failed to load open campaigns.' }, 500);
    }
    const rows = ((data ?? []) as DbCampaignRow[])
      .filter((c) => c.enabled && c.require_intake_code === false && (!c.expires_at || Number(c.expires_at) > nowMs))
      .slice(0, 20);
    return jsonResponse({ campaigns: rows.map(toPublicCampaign) }, 200);
  }

  // =========================================================================
  // 1b. PUBLIC: GET /campaigns/:slug
  // =========================================================================
  const campPublicMatch = /^\/campaigns\/([a-z0-9][a-z0-9-]{3,47})$/.exec(route);
  if (req.method === 'GET' && campPublicMatch) {
    const allowed = await ctx.consumeAtomicQuota('campaign_info', ip, 60, 60_000, 60_000);
    if (!allowed) {
      return jsonResponse({ error: 'Too many requests.' }, 429, { 'Retry-After': '60' });
    }
    const slug = campPublicMatch[1];
    const { data, error } = await supabase
      .from(CAMPAIGNS_TABLE)
      .select(
        'id,slug,title,description,enabled,dedup_enabled,require_intake_code,expires_at,max_file_bytes,allowed_formats,default_doc_type'
      )
      .eq('slug', slug)
      .maybeSingle();

    if (error || !data) {
      return jsonResponse({ error: 'Submission campaign not found.', code: 'CAMPAIGN_NOT_FOUND' }, 404);
    }
    const camp = data as DbCampaignRow;
    if (!camp.enabled || (camp.expires_at && Number(camp.expires_at) <= now())) {
      return jsonResponse({ error: 'Submission campaign is closed.', code: 'CAMPAIGN_CLOSED' }, 404);
    }
    return jsonResponse({ campaign: toPublicCampaign(camp) }, 200);
  }

  // =========================================================================
  // 2. PUBLIC: GET /campaigns/:slug/submissions/by-idempotency/:key (survives close/rotation)
  // =========================================================================
  const recoverMatch =
    /^\/campaigns\/([a-z0-9][a-z0-9-]{3,47})\/submissions\/by-idempotency\/([0-9a-fA-F-]{36})$/.exec(route);
  if (req.method === 'GET' && recoverMatch) {
    if (passcodePepper.length < MIN_PEPPER_LEN) {
      return jsonResponse({ error: 'Submission service is not configured.' }, 500);
    }
    const ipOk = await ctx.consumeAtomicQuota('receipt_ip', ip, RECEIPT_IP_PER_10M);
    const globOk = ipOk ? await ctx.consumeAtomicQuota('receipt_global', 'global', RECEIPT_GLOBAL_PER_10M) : false;
    if (!ipOk || !globOk) {
      return jsonResponse({ error: 'Too many receipt lookups.' }, 429, { 'Retry-After': '60' });
    }

    const receiptToken = (req.headers.get('x-receipt-token') ?? '').trim().toLowerCase();
    if (!HEX64_RE.test(receiptToken)) {
      return jsonResponse({ error: 'Invalid receipt token header.' }, 400);
    }
    const receiptHash = await hmacSha256Hex(passcodePepper, receiptToken);
    const slug = recoverMatch[1];
    const idemKey = recoverMatch[2].toLowerCase();

    const campRes = await supabase
      .from(CAMPAIGNS_TABLE)
      .select('id')
      .eq('slug', slug)
      .maybeSingle();
    if (campRes.error || !campRes.data) {
      return jsonResponse({ error: 'Submission not found.' }, 404);
    }
    const campaignId = String((campRes.data as { id: string }).id);

    // Check committed submissions first
    const subRes = await supabase
      .from(SUBMISSIONS_TABLE)
      .select('id,status,file_name,size_bytes,content_sha256,receipt_token_hash,expires_at')
      .eq('campaign_id', campaignId)
      .eq('client_idempotency_key', idemKey)
      .maybeSingle();

    if (!subRes.error && subRes.data) {
      const sub = subRes.data as DbSubmissionRow;
      const pubStatus = mapPublicSubmissionStatus(sub.status);
      if (
        pubStatus &&
        sub.receipt_token_hash &&
        (await timingSafeEqualSecret(receiptHash, sub.receipt_token_hash))
      ) {
        return jsonResponse(
          {
            submissionId: sub.id,
            status: pubStatus,
            fileName: sub.file_name,
            sizeBytes: Number(sub.size_bytes),
            contentSha256: sub.content_sha256,
            expiresAt: Number(sub.expires_at),
          },
          200
        );
      }
      return jsonResponse({ error: 'Submission not found.' }, 404);
    }

    // Check active in-flight reserved lease
    const leaseRes = await supabase
      .from('upload_staging_leases')
      .select('upload_id,receipt_token_hash,expires_at,status')
      .eq('campaign_id', campaignId)
      .eq('client_idempotency_key', idemKey)
      .eq('status', 'reserved')
      .maybeSingle();

    if (!leaseRes.error && leaseRes.data) {
      const lease = leaseRes.data as {
        receipt_token_hash: string | null;
        expires_at: number;
      };
      if (
        Number(lease.expires_at) > now() &&
        lease.receipt_token_hash &&
        (await timingSafeEqualSecret(receiptHash, lease.receipt_token_hash))
      ) {
        return jsonResponse({ status: 'in_flight', retryAfterSec: 5 }, 202, { 'Retry-After': '5' });
      }
    }

    return jsonResponse({ error: 'Submission not found.' }, 404);
  }

  // =========================================================================
  // 3. PUBLIC: POST /campaigns/:slug/submissions (8-Step Write-Only Intake)
  // =========================================================================
  const submitMatch = /^\/campaigns\/([a-z0-9][a-z0-9-]{3,47})\/submissions$/.exec(route);
  if (req.method === 'POST' && submitMatch) {
    if (passcodePepper.length < MIN_PEPPER_LEN) {
      return jsonResponse(
        { error: 'Server FINDECK_PASSCODE_PEPPER (>= 16 chars) is required.', code: 'PEPPER_UNCONFIGURED' },
        500
      );
    }

    // Step 1 (Pre-Body): Required lowercase headers + cheap IP & global PBKDF2 gate
    const receiptToken = (req.headers.get('x-receipt-token') ?? '').trim().toLowerCase();
    const idempotencyKey = (req.headers.get('x-idempotency-key') ?? '').trim().toLowerCase();
    const declaredSha256 = (req.headers.get('x-content-sha256') ?? '').trim().toLowerCase();
    const intakeCode = (req.headers.get('x-intake-code') ?? '').trim();
    const turnstileToken = (req.headers.get('x-turnstile-token') ?? '').trim();

    if (!HEX64_RE.test(receiptToken)) {
      return jsonResponse(
        { error: 'Missing or invalid x-receipt-token (64 lowercase hex required).', code: 'INVALID_RECEIPT_TOKEN' },
        400
      );
    }
    if (!UUID_RE.test(idempotencyKey)) {
      return jsonResponse(
        { error: 'Missing or invalid x-idempotency-key (UUID required).', code: 'INVALID_IDEMPOTENCY_KEY' },
        400
      );
    }
    if (!HEX64_RE.test(declaredSha256)) {
      return jsonResponse(
        { error: 'Missing or invalid x-content-sha256 (64 lowercase hex required).', code: 'INVALID_CONTENT_SHA256' },
        400
      );
    }

    // Step 1 (Pre-Body): Cheap per-IP gate (strictly below global PBKDF2 cap to block single-IP classroom DoS)
    const cheapIpOk = await ctx.consumeAtomicQuota('submit_precheck_ip', ip, 30, 60_000, 60_000);
    if (!cheapIpOk) {
      return jsonResponse(
        { error: 'Submission gateway busy; retry shortly.', code: 'RATE_LIMITED' },
        429,
        { 'Retry-After': '15' }
      );
    }

    // Step 2 (Pre-Body): Campaign lookup + open check + intake-code/Turnstile check BEFORE consuming global PBKDF2 budget!
    const slug = submitMatch[1];
    const campRes = await supabase
      .from(CAMPAIGNS_TABLE)
      .select('*')
      .eq('slug', slug)
      .maybeSingle();

    if (campRes.error || !campRes.data) {
      return jsonResponse({ error: 'Campaign not found.', code: 'CAMPAIGN_NOT_FOUND' }, 404);
    }
    const camp = campRes.data as DbCampaignRow;
    if (!camp.enabled || (camp.expires_at && Number(camp.expires_at) <= now())) {
      return jsonResponse({ error: 'Submission campaign is closed or expired.', code: 'CAMPAIGN_CLOSED' }, 403);
    }

    const requireCode = camp.require_intake_code !== false;

    if (requireCode) {
      if (!intakeCode) {
        return jsonResponse({ error: 'Missing x-intake-code header.', code: 'MISSING_INTAKE_CODE' }, 401);
      }

      // Per-(ip, campaign_id) wrong-code lock gate (15 wrong tries / 15m; valid classroom traffic never trips it!)
      if (await ctx.isRateLocked(`intake_wrong:${camp.id}`, ip)) {
        return jsonResponse(
          { error: 'Too many incorrect intake code attempts for this campaign.', code: 'INTAKE_CODE_LOCKED' },
          429,
          { 'Retry-After': '900' }
        );
      }
    }

    if (!(await verifyTurnstileIfConfigured(ctx, turnstileToken))) {
      return jsonResponse({ error: 'Human verification failed.', code: 'TURNSTILE_FAILED' }, 403);
    }

    if (requireCode) {
      if (!camp.intake_code_hash) {
        return jsonResponse({ error: 'Campaign intake code is not configured.', code: 'INTAKE_CODE_REQUIRED' }, 500);
      }
      // Consume global PBKDF2 CPU budget ONLY right before running actual PBKDF2 verification
      const pbkdf2Ok = await ctx.consumeAtomicQuota(
        'submit_pbkdf2_global',
        'global',
        GLOBAL_PBKDF2_PER_MINUTE,
        60_000,
        60_000
      );
      if (!pbkdf2Ok) {
        return jsonResponse(
          { error: 'Verification capacity busy; retry shortly.', code: 'RATE_LIMITED' },
          429,
          { 'Retry-After': '10' }
        );
      }

      const codeValid = await verifyPasscodeHash(intakeCode, camp.intake_code_hash, passcodePepper);
      if (!codeValid) {
        await ctx.recordAuthFailure(
          `intake_wrong:${camp.id}`,
          ip,
          WRONG_INTAKE_CODE_MAX,
          WRONG_INTAKE_CODE_WINDOW_MS,
          WRONG_INTAKE_CODE_WINDOW_MS
        );
        return jsonResponse({ error: 'Invalid intake code.', code: 'INVALID_INTAKE_CODE' }, 401);
      }
      await ctx.resetAuthAttempts(`intake_wrong:${camp.id}`, ip);
    }

    // Step 3 (Pre-Body): Early idempotency check + in-place atomic reclamation of expired reserved lease
    const receiptHash = await hmacSha256Hex(passcodePepper, receiptToken);

    const existingSubRes = await supabase
      .from(SUBMISSIONS_TABLE)
      .select('id,status,file_name,size_bytes,content_sha256,receipt_token_hash,expires_at')
      .eq('campaign_id', camp.id)
      .eq('client_idempotency_key', idempotencyKey)
      .maybeSingle();

    if (!existingSubRes.error && existingSubRes.data) {
      const existing = existingSubRes.data as DbSubmissionRow;
      const tokenMatches =
        Boolean(existing.receipt_token_hash) &&
        (await timingSafeEqualSecret(receiptHash, existing.receipt_token_hash!));
      if (!tokenMatches) {
        return jsonResponse(
          { error: 'Idempotency key belongs to another receipt token.', code: 'IDEMPOTENCY_KEY_CONFLICT' },
          409
        );
      }
      if (existing.content_sha256 !== declaredSha256) {
        return jsonResponse(
          {
            error: 'Idempotency key was already used for a different file payload. Please select file again to rotate key.',
            code: 'IDEMPOTENCY_PAYLOAD_MISMATCH',
          },
          409
        );
      }
      return jsonResponse(
        {
          submissionId: existing.id,
          status: mapPublicSubmissionStatus(existing.status) ?? 'erased',
          fileName: existing.file_name,
          sizeBytes: Number(existing.size_bytes),
          contentSha256: existing.content_sha256,
          expiresAt: Number(existing.expires_at),
          idempotentReplay: true,
        },
        200
      );
    }

    const existingLeaseRes = await supabase
      .from('upload_staging_leases')
      .select('upload_id,receipt_token_hash,content_sha256,expires_at,status')
      .eq('campaign_id', camp.id)
      .eq('client_idempotency_key', idempotencyKey)
      .eq('status', 'reserved')
      .maybeSingle();

    if (!existingLeaseRes.error && existingLeaseRes.data) {
      const lease = existingLeaseRes.data as {
        upload_id: string;
        receipt_token_hash: string | null;
        content_sha256: string | null;
        expires_at: number;
      };
      if (Number(lease.expires_at) > now()) {
        const tokenMatches =
          Boolean(lease.receipt_token_hash) &&
          (await timingSafeEqualSecret(receiptHash, lease.receipt_token_hash!));
        if (!tokenMatches) {
          return jsonResponse({ error: 'Idempotency key conflict.', code: 'IDEMPOTENCY_KEY_CONFLICT' }, 409);
        }
        if (lease.content_sha256 && lease.content_sha256 !== declaredSha256) {
          return jsonResponse(
            { error: 'Idempotency key payload hash mismatch.', code: 'IDEMPOTENCY_PAYLOAD_MISMATCH' },
            409
          );
        }
        return jsonResponse(
          { error: 'Upload with this idempotency key is currently in flight.', code: 'REQUEST_IN_FLIGHT' },
          409,
          { 'Retry-After': '5' }
        );
      }
      // Expired reserved lease -> reclaim atomically in place so no-Cron deployments never deadlock
      await supabase.rpc('findeck_reclaim_expired_submission_lease', {
        p_campaign_id: camp.id,
        p_idempotency_key: idempotencyKey,
        p_now: now(),
      });
    }

    // Step 4: Atomic upload_body_slots admission throttle FIRST, then classroom hourly attempt cap
    // so 429 SERVER_BUSY / 503 WRITES_FROZEN retries never burn classroom hourly quotas.
    const slot = await ctx.acquireBodySlot('submission_upload');
    if (!slot.ok) {
      return jsonResponse(
        { error: slot.error, code: slot.code },
        slot.status,
        slot.status === 429 ? { 'Retry-After': '5' } : undefined
      );
    }

    const classroomOk = await ctx.consumeAtomicQuota(
      `campaign_attempt:${camp.id}`,
      ip,
      Number(camp.ip_hourly_limit || (requireCode ? 60 : 10)),
      CAMPAIGN_ATTEMPT_WINDOW_MS,
      CAMPAIGN_ATTEMPT_WINDOW_MS
    );
    if (!classroomOk) {
      await ctx.releaseBodySlot(slot.slotId, slot.holderToken);
      return jsonResponse(
        { error: 'Hourly submission attempt limit reached for this network.', code: 'CLASSROOM_RATE_LIMIT' },
        429,
        { 'Retry-After': '300' }
      );
    }

    // Defense-in-depth burst caps for passwordless open campaigns (checked narrowest -> broadest):
    //   1) Fixed cross-campaign per-IP hourly cap (never inflated by any single campaign's config)
    //   2) Per-campaign hourly cap (prevents one noisy open box from starving other open boxes or burning bandwidth)
    //   3) Global 10-minute cap across all open campaigns
    if (!requireCode) {
      const openIpTotalOk = await ctx.consumeAtomicQuota(
        'open_ip_total',
        ip,
        OPEN_CAMPAIGN_IP_TOTAL_PER_HOUR,
        CAMPAIGN_ATTEMPT_WINDOW_MS,
        CAMPAIGN_ATTEMPT_WINDOW_MS
      );
      if (!openIpTotalOk) {
        await ctx.releaseBodySlot(slot.slotId, slot.holderToken);
        return jsonResponse(
          { error: 'Hourly open-submission limit reached for this network.', code: 'CLASSROOM_RATE_LIMIT' },
          429,
          { 'Retry-After': '300' }
        );
      }

      const perCampaignOpenCap = Math.min(100, Math.max(20, Number(camp.ip_hourly_limit || 10) * 2));
      const campOpenOk = await ctx.consumeAtomicQuota(
        `campaign_open_total:${camp.id}`,
        'campaign',
        perCampaignOpenCap,
        CAMPAIGN_ATTEMPT_WINDOW_MS,
        CAMPAIGN_ATTEMPT_WINDOW_MS
      );
      if (!campOpenOk) {
        await ctx.releaseBodySlot(slot.slotId, slot.holderToken);
        return jsonResponse(
          { error: 'Hourly submission capacity reached for this open campaign; retry later.', code: 'RATE_LIMITED' },
          429,
          { 'Retry-After': '300' }
        );
      }

      const openGlobalOk = await ctx.consumeAtomicQuota(
        'submit_open_global',
        'global',
        OPEN_CAMPAIGN_GLOBAL_PER_10M,
        OPEN_CAMPAIGN_GLOBAL_WINDOW_MS,
        OPEN_CAMPAIGN_GLOBAL_WINDOW_MS
      );
      if (!openGlobalOk) {
        await ctx.releaseBodySlot(slot.slotId, slot.holderToken);
        return jsonResponse(
          { error: 'Open submission gateway is temporarily busy; retry shortly.', code: 'RATE_LIMITED' },
          429,
          { 'Retry-After': '60' }
        );
      }
    }

    const overallCtrl = new AbortController();
    const overallTimer = setTimeout(() => overallCtrl.abort(), BODY_IO_CUTOFF_MS);
    try {
      // Step 5: Bounded streaming multipart parser (metadata <= 192 KB, total <= min(15MB, camp.max) + 256 KB)
      const maxFileBytes = Math.min(MAX_FILE_BYTES, Number(camp.max_file_bytes || MAX_FILE_BYTES));
      const readCtrl = new AbortController();
      const readTimer = setTimeout(() => readCtrl.abort(), BODY_READ_CUTOFF_MS);
      const onOverall = () => readCtrl.abort();
      overallCtrl.signal.addEventListener('abort', onOverall, { once: true });

      let parsedMp;
      try {
        parsedMp = await parseBoundedMultipart(req, {
          maxTotalBytes: maxFileBytes + 256 * 1024,
          maxFileBytes,
          maxMetadataBytes: MAX_SUBMISSION_METADATA_BYTES,
          maxParts: 4,
          signal: readCtrl.signal,
        });
      } finally {
        clearTimeout(readTimer);
        overallCtrl.signal.removeEventListener('abort', onOverall);
      }

      if (!parsedMp.ok) {
        return jsonResponse({ error: parsedMp.error, code: parsedMp.code }, parsedMp.status);
      }

      const { metadataText, fileBytes, fileName: partFileName } = parsedMp.value;
      if (utf8ByteLength(metadataText) > MAX_SUBMISSION_METADATA_BYTES) {
        return jsonResponse({ error: 'Metadata exceeds 192 KB UTF-8 limit.', code: 'METADATA_TOO_LARGE' }, 413);
      }

      // Verify actual SHA-256 matches mandatory x-content-sha256 header
      const actualSha256 = await sha256Hex(fileBytes);
      if (actualSha256 !== declaredSha256) {
        return jsonResponse(
          { error: 'Uploaded file SHA-256 does not match x-content-sha256 header.', code: 'HASH_MISMATCH' },
          400
        );
      }

      let meta: {
        title?: string;
        fileName?: string;
        format?: string;
        docType?: string;
        moduleTag?: string;
        submitterAlias?: string;
        submitterNote?: string;
        draftAnalysis?: unknown;
        previewExcerpt?: string;
      };
      try {
        meta = JSON.parse(metadataText);
      } catch {
        return jsonResponse({ error: 'Malformed metadata JSON.', code: 'MALFORMED_METADATA' }, 400);
      }

      const requestedFormat = String(meta.format ?? '').trim().toLowerCase();
      if (
        Array.isArray(camp.allowed_formats) &&
        camp.allowed_formats.length > 0 &&
        !camp.allowed_formats.includes(requestedFormat)
      ) {
        return jsonResponse(
          { error: `Format .${requestedFormat} is not enabled for this campaign.`, code: 'FORMAT_NOT_ALLOWED' },
          400
        );
      }

      const validated = await validateAndExtractUploadedFile(
        requestedFormat,
        meta.fileName || partFileName,
        fileBytes,
        { extractTrustedText: false }
      );
      if (!validated.ok) {
        return jsonResponse({ error: validated.error, code: validated.code }, validated.status);
      }

      let sanitizedDraft: Record<string, unknown> | null = null;
      if (meta.draftAnalysis !== undefined && meta.draftAnalysis !== null) {
        // Untrusted client draft MUST NEVER forge `aiEnhanced: true`
        const draftCheck = sanitizeAnalysisPayload(meta.draftAnalysis, { allowAiEnhanced: false });
        if (draftCheck.ok) {
          sanitizedDraft = draftCheck.value;
        }
      }

      const rawDocType = safeStr(meta.docType, 20).toLowerCase();
      const docType = ALLOWED_DOC_TYPES.has(rawDocType)
        ? rawDocType
        : ALLOWED_DOC_TYPES.has(camp.default_doc_type)
          ? camp.default_doc_type
          : 'general';
      const moduleTag = ALLOWED_MODULES.has(String(meta.moduleTag ?? 'general'))
        ? String(meta.moduleTag)
        : 'general';

      const uploadId = crypto.randomUUID();
      const submissionId = `sub_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
      const storagePath = `submissions/${camp.id}/${uploadId}-${actualSha256}`;

      // Step 6: Reserve dual-ledger + early idempotency lease + atomic campaign policy revalidation
      const resv = await supabase.rpc('findeck_reserve_submission_lease', {
        p_upload_id: uploadId,
        p_campaign_id: camp.id,
        p_idempotency_key: idempotencyKey,
        p_receipt_token_hash: receiptHash,
        p_content_sha256: actualSha256,
        p_storage_path: storagePath,
        p_size_bytes: fileBytes.byteLength,
        p_global_max_items: GLOBAL_MAX_ACTIVE_SUBMISSIONS,
        p_physical_cap_bytes: physicalCapBytes,
        p_now: now(),
        p_ttl_ms: LEASE_TTL_MS,
        p_format: validated.value.format,
        p_expected_intake_code_hash: requireCode ? camp.intake_code_hash : null,
        p_expected_require_intake_code: requireCode,
      });

      const resvData = resv.data as {
        ok?: boolean;
        code?: string;
        existingReceiptHash?: string;
        existingContentSha256?: string;
      } | null;

      if (resv.error || !resvData?.ok) {
        const code = resvData?.code ?? 'RESERVE_FAILED';
        if (code === 'REQUEST_IN_FLIGHT') {
          if (
            resvData?.existingReceiptHash &&
            !(await timingSafeEqualSecret(receiptHash, resvData.existingReceiptHash))
          ) {
            return jsonResponse({ error: 'Idempotency key conflict.', code: 'IDEMPOTENCY_KEY_CONFLICT' }, 409);
          }
          if (resvData?.existingContentSha256 && resvData.existingContentSha256 !== actualSha256) {
            return jsonResponse({ error: 'Idempotency payload hash mismatch.', code: 'IDEMPOTENCY_PAYLOAD_MISMATCH' }, 409);
          }
          return jsonResponse({ error: 'Request already in flight.', code: 'REQUEST_IN_FLIGHT' }, 409, {
            'Retry-After': '5',
          });
        }
        const status =
          code === 'WRITES_FROZEN'
            ? 503
            : code === 'INBOX_STORAGE_FULL' || code === 'INBOX_QUEUE_FULL' || code === 'CAMPAIGN_QUOTA_EXCEEDED'
              ? 429
              : code === 'CAMPAIGN_CLOSED'
                ? 403
                : code === 'INTAKE_CODE_ROTATED'
                  ? 401
                  : code === 'FILE_TOO_LARGE_FOR_CAMPAIGN'
                    ? 413
                    : code === 'FORMAT_NOT_ALLOWED'
                      ? 400
                      : 500;
        return jsonResponse({ error: `Submission rejected (${code}).`, code }, status);
      }

      // Step 7: Bounded Storage write into private quarantine bucket (`upsert: false`)
      try {
        const up = await withTimeout<{ error: unknown }>(
          supabase.storage.from(SUBMISSIONS_BUCKET).upload(storagePath, fileBytes, {
            contentType: validated.value.canonicalMime,
            upsert: false,
          }),
          STORAGE_WRITE_CUTOFF_MS,
          'STORAGE_UPLOAD_TIMEOUT'
        );
        if (up.error) {
          const definite4xx = isDefiniteStorage4xx(up.error);
          await supabase.rpc('findeck_abort_submission_lease', {
            p_upload_id: uploadId,
            p_is_definite_4xx: definite4xx,
            p_now: now(),
          });
          return jsonResponse(
            { error: 'Failed storing quarantined file.', code: 'STORAGE_UPLOAD_FAILED' },
            definite4xx ? 400 : 502
          );
        }
      } catch {
        await supabase.rpc('findeck_abort_submission_lease', {
          p_upload_id: uploadId,
          p_is_definite_4xx: false,
          p_now: now(),
        });
        return jsonResponse(
          { error: 'Storage upload timed out; scheduled for conservative cleanup.', code: 'STORAGE_UPLOAD_TIMEOUT' },
          504
        );
      }

      // Step 8: Atomic commit RPC (disambiguates 23505 by PG_CONSTRAINT)
      const commitNow = now();
      const title = safeStr(meta.title, 140) || validated.value.cleanFileName;
      const commitRes = await supabase.rpc('findeck_commit_submission', {
        p_upload_id: uploadId,
        p_submission_id: submissionId,
        p_campaign_id: camp.id,
        p_idempotency_key: idempotencyKey,
        p_title: title,
        p_file_name: validated.value.cleanFileName,
        p_format: validated.value.format,
        p_parse_status: validated.value.parseStatus,
        p_indexing_policy: validated.value.indexingPolicy,
        p_mime_type: validated.value.canonicalMime,
        p_size_bytes: fileBytes.byteLength,
        p_doc_type: docType,
        p_module_tag: moduleTag,
        p_submitter_alias: safeStr(meta.submitterAlias, 40) || null,
        p_submitter_note: safeStr(meta.submitterNote, 500) || null,
        p_content_sha256: actualSha256,
        p_storage_path: storagePath,
        p_receipt_token_hash: receiptHash,
        p_draft_analysis_json: sanitizedDraft,
        p_preview_excerpt: safeStr(meta.previewExcerpt, MAX_PREVIEW_EXCERPT_CHARS) || null,
        p_now: commitNow,
        p_expires_at: commitNow + SUBMISSION_TTL_MS,
      });

      const commitData = commitRes.data as {
        ok?: boolean;
        code?: string;
        loserStoragePath?: string;
        winner?: DbSubmissionRow;
        submission?: DbSubmissionRow;
      } | null;

      if (commitRes.error || !commitData?.ok) {
        const code = commitData?.code ?? 'COMMIT_FAILED';
        // Inline cleanup ONLY of this loser's unreferenced object via zero-bypass 3-step pipeline
        if (commitData?.loserStoragePath) {
          await ctx.runDeleteQueuePipeline({
            targetBucket: SUBMISSIONS_BUCKET,
            targetPath: commitData.loserStoragePath,
            limit: 1,
          });
        }
        if (code === 'IDEMPOTENCY_CONFLICT_CHECK' && commitData?.winner) {
          const w = commitData.winner;
          const tokenMatches =
            Boolean(w.receipt_token_hash) &&
            (await timingSafeEqualSecret(receiptHash, w.receipt_token_hash!));
          if (!tokenMatches) {
            return jsonResponse({ error: 'Idempotency key conflict.', code: 'IDEMPOTENCY_KEY_CONFLICT' }, 409);
          }
          if (w.content_sha256 !== actualSha256) {
            return jsonResponse({ error: 'Idempotency payload hash mismatch.', code: 'IDEMPOTENCY_PAYLOAD_MISMATCH' }, 409);
          }
          return jsonResponse(
            {
              submissionId: w.id,
              status: mapPublicSubmissionStatus(w.status) ?? 'erased',
              fileName: w.file_name,
              sizeBytes: Number(w.size_bytes),
              contentSha256: w.content_sha256,
              expiresAt: Number(w.expires_at),
              idempotentReplay: true,
            },
            200
          );
        }
        const status =
          code === 'DUPLICATE_PENDING'
            ? 409
            : code === 'WRITES_FROZEN'
              ? 503
              : code === 'LEASE_EXPIRED'
                ? 408
                : 500;
        return jsonResponse({ error: `Submission failed (${code}).`, code }, status);
      }

      const created = commitData.submission!;
      void notifySubmissionWebhookBestEffort(ctx, {
        campaignSlug: camp.slug,
        submissionId: created.id,
        title: created.title,
        format: created.format,
        sizeBytes: Number(created.size_bytes),
      });

      return jsonResponse(
        {
          submissionId: created.id,
          status: 'pending',
          fileName: created.file_name,
          sizeBytes: Number(created.size_bytes),
          contentSha256: created.content_sha256,
          expiresAt: Number(created.expires_at),
          idempotentReplay: false,
        },
        201
      );
    } finally {
      clearTimeout(overallTimer);
      await ctx.releaseBodySlot(slot.slotId, slot.holderToken);
    }
  }

  // =========================================================================
  // 4. PUBLIC: GET /submissions/:id/status (Write-Only: never returns original or rawText)
  // =========================================================================
  const statusMatch = /^\/submissions\/([A-Za-z0-9_-]+)\/status$/.exec(route);
  if (req.method === 'GET' && statusMatch) {
    if (passcodePepper.length < MIN_PEPPER_LEN) {
      return jsonResponse({ error: 'Submission service is not configured.' }, 500);
    }
    const ipOk = await ctx.consumeAtomicQuota('receipt_ip', ip, RECEIPT_IP_PER_10M);
    const globOk = ipOk ? await ctx.consumeAtomicQuota('receipt_global', 'global', RECEIPT_GLOBAL_PER_10M) : false;
    if (!ipOk || !globOk) {
      return jsonResponse({ error: 'Too many status requests.' }, 429, { 'Retry-After': '60' });
    }

    const receiptToken = (req.headers.get('x-receipt-token') ?? '').trim().toLowerCase();
    if (!HEX64_RE.test(receiptToken)) {
      return jsonResponse({ error: 'Invalid x-receipt-token header.' }, 400);
    }
    const receiptHash = await hmacSha256Hex(passcodePepper, receiptToken);
    const id = statusMatch[1];

    const subRes = await supabase
      .from(SUBMISSIONS_TABLE)
      .select('id,title,file_name,format,size_bytes,status,review_note,published_material_id,receipt_token_hash,created_at,reviewed_at,expires_at')
      .eq('id', id)
      .maybeSingle();

    if (subRes.error || !subRes.data) {
      return jsonResponse({ error: 'Submission not found.' }, 404);
    }
    const sub = subRes.data as DbSubmissionRow;
    const pubStatus = mapPublicSubmissionStatus(sub.status);
    if (
      !pubStatus ||
      !sub.receipt_token_hash ||
      !(await timingSafeEqualSecret(receiptHash, sub.receipt_token_hash))
    ) {
      return jsonResponse({ error: 'Submission not found.' }, 404);
    }

    // Live-verify published_material_id exists and is public before surfacing
    let publicPublishedMaterialId: string | null = null;
    if (pubStatus === 'approved' && sub.published_material_id) {
      const matRes = await supabase
        .from(MATERIALS_TABLE)
        .select('id,visibility')
        .eq('id', sub.published_material_id)
        .maybeSingle();
      if (!matRes.error && matRes.data && (matRes.data as { visibility: string }).visibility === 'public') {
        publicPublishedMaterialId = String((matRes.data as { id: string }).id);
      }
    }

    return jsonResponse(
      {
        submissionId: sub.id,
        title: sub.title,
        fileName: sub.file_name,
        format: sub.format,
        sizeBytes: Number(sub.size_bytes),
        status: pubStatus,
        reviewNote: sub.review_note ?? '',
        publishedMaterialId: publicPublishedMaterialId,
        createdAt: Number(sub.created_at),
        reviewedAt: sub.reviewed_at ? Number(sub.reviewed_at) : null,
        expiresAt: Number(sub.expires_at),
      },
      200
    );
  }

  // =========================================================================
  // 5. PUBLIC: DELETE /submissions/:id (Submitter Outbox Withdraw + Zero-Bypass 3-Step Pipeline)
  // =========================================================================
  const subDeleteMatch = /^\/submissions\/([A-Za-z0-9_-]+)$/.exec(route);
  if (req.method === 'DELETE' && subDeleteMatch) {
    if (passcodePepper.length < MIN_PEPPER_LEN) {
      return jsonResponse({ error: 'Submission service is not configured.' }, 500);
    }
    const ipOk = await ctx.consumeAtomicQuota('receipt_ip', ip, RECEIPT_IP_PER_10M);
    const globOk = ipOk ? await ctx.consumeAtomicQuota('receipt_global', 'global', RECEIPT_GLOBAL_PER_10M) : false;
    if (!ipOk || !globOk) {
      return jsonResponse({ error: 'Too many withdraw requests.' }, 429, { 'Retry-After': '60' });
    }

    const receiptToken = (req.headers.get('x-receipt-token') ?? '').trim().toLowerCase();
    if (!HEX64_RE.test(receiptToken)) {
      return jsonResponse({ error: 'Invalid x-receipt-token header.' }, 400);
    }
    const receiptHash = await hmacSha256Hex(passcodePepper, receiptToken);
    const id = subDeleteMatch[1];

    const wdRes = await supabase.rpc('findeck_withdraw_submission_outbox', {
      p_submission_id: id,
      p_receipt_token_hash: receiptHash,
      p_now: now(),
    });
    const wdData = wdRes.data as {
      ok?: boolean;
      code?: string;
      status?: string;
      storagePath?: string;
    } | null;

    if (wdRes.error || !wdData?.ok) {
      const code = wdData?.code ?? 'WITHDRAW_FAILED';
      const status =
        code === 'NOT_FOUND'
          ? 404
          : code === 'NOT_WITHDRAWABLE'
            ? 409
            : code === 'WRITES_FROZEN'
              ? 503
              : 500;
      return jsonResponse({ error: `Cannot withdraw submission (${code}).`, code }, status);
    }

    let storageCleanupOk = true;
    if (wdData.storagePath) {
      const pipe = await ctx.runDeleteQueuePipeline({
        targetBucket: SUBMISSIONS_BUCKET,
        targetPath: wdData.storagePath,
        limit: 1,
      });
      storageCleanupOk = pipe.deleted > 0;
    }
    return jsonResponse({ withdrawn: true, storageCleanupOk }, 200);
  }

  // =========================================================================
  // 6. ADMIN: POST /admin/submissions/sweep (admin OR x-cron-secret >= 24)
  // =========================================================================
  if (req.method === 'POST' && route === '/admin/submissions/sweep') {
    const cronHeader = (req.headers.get('x-cron-secret') ?? '').trim();
    const cronSecret = (ctx.env.get('FINDECK_CRON_SECRET') ?? '').trim();
    let authorized = isAdmin;
    if (!authorized && cronHeader && cronSecret.length >= MIN_CRON_SECRET_LEN) {
      if (await ctx.isRateLocked('cron_sweep', ip)) {
        return jsonResponse({ error: 'Too many cron auth failures.' }, 429, { 'Retry-After': '900' });
      }
      authorized = await timingSafeEqualSecret(cronHeader, cronSecret);
      if (authorized) {
        await ctx.resetAuthAttempts('cron_sweep', ip);
      } else {
        await ctx.recordAuthFailure('cron_sweep', ip, 10);
      }
    }
    if (!authorized) {
      return jsonResponse({ error: 'Invalid admin or cron credentials.' }, 401);
    }

    const maint = await supabase.rpc('findeck_sweep_maintenance', {
      p_now: now(),
      p_max_batch: 25,
    });
    const maintData = maint.data as Record<string, unknown> | null;
    if (maint.error || !maintData?.ok) {
      const code = String(maintData?.code ?? 'SWEEP_FAILED');
      return jsonResponse({ error: `Sweep failed (${code}).`, code }, code === 'WRITES_FROZEN' ? 503 : 500);
    }

    const drainRes = await ctx.runDeleteQueuePipeline({ limit: 25 });
    return jsonResponse(
      {
        ok: true,
        maintenance: maintData,
        deleteQueueDrained: drainRes,
        schedulingMode: cronSecret.length >= MIN_CRON_SECRET_LEN ? 'cron_enabled' : 'manual_on_demand',
      },
      200
    );
  }

  // =========================================================================
  // 7. ADMIN: GET /admin/submissions (Cursor Pagination + Dual-Ledger Stats)
  // =========================================================================
  if (req.method === 'GET' && route === '/admin/submissions') {
    if (!isAdmin) return jsonResponse({ error: 'Invalid or missing admin token.' }, 401);

    const statusFilter = (url.searchParams.get('status') ?? '').trim();
    const campaignFilter = (url.searchParams.get('campaignId') ?? '').trim();
    const rawLimit = Number(url.searchParams.get('limit') ?? 30);
    const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(50, Math.floor(rawLimit))) : 30;
    const cursorBefore = Number(url.searchParams.get('cursorCreatedAt') ?? 0);
    const rawCursorId = (url.searchParams.get('cursorId') ?? '').trim();
    const cursorId = /^[A-Za-z0-9_-]{1,64}$/.test(rawCursorId) ? rawCursorId : '';

    let q = supabase.from(SUBMISSIONS_TABLE).select('*');
    if (statusFilter && statusFilter !== 'all') {
      q = q.eq('status', statusFilter);
    }
    if (campaignFilter) {
      q = q.eq('campaign_id', campaignFilter);
    }
    if (Number.isFinite(cursorBefore) && cursorBefore > 0) {
      const ts = Math.floor(cursorBefore);
      if (cursorId && typeof q.or === 'function') {
        q = q.or(`created_at.lt.${ts},and(created_at.eq.${ts},id.lt.${cursorId})`);
      } else {
        q = q.lt('created_at', ts);
      }
    }

    const [listRes, countersRes, queueRes] = await Promise.all([
      q.order('created_at', { ascending: false }).order('id', { ascending: false }).limit(limit + 1),
      supabase.from('system_counters').select('key,val'),
      supabase.from('storage_delete_queue').select('id', { count: 'exact', head: true }),
    ]);

    if (listRes.error) {
      return jsonResponse({ error: 'Failed to load submissions.' }, 500);
    }

    const rows = (listRes.data ?? []) as DbSubmissionRow[];
    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    const lastRow = pageRows[pageRows.length - 1];
    const nextCursor = hasMore ? Number(lastRow?.created_at ?? 0) : null;
    const nextCursorId = hasMore ? (lastRow?.id ?? null) : null;

    const counterMap: Record<string, number> = {};
    for (const c of (countersRes.data ?? []) as Array<{ key: string; val: number }>) {
      counterMap[c.key] = Number(c.val ?? 0);
    }

    return jsonResponse(
      {
        submissions: pageRows.map(toAdminSubmission),
        nextCursorCreatedAt: nextCursor,
        nextCursorId,
        stats: {
          logicalCount: counterMap.submissions_logical_count ?? 0,
          logicalBytes: counterMap.submissions_logical_bytes ?? 0,
          physicalReservedBytes: counterMap.submissions_physical_bytes ?? 0,
          physicalCapBytes,
          pendingDeleteQueueCount: Number(queueRes.count ?? 0),
          schedulingMode:
            (ctx.env.get('FINDECK_CRON_SECRET') ?? '').trim().length >= MIN_CRON_SECRET_LEN
              ? 'cron_enabled'
              : 'manual_on_demand',
        },
      },
      200
    );
  }

  // =========================================================================
  // 8. ADMIN: GET /admin/submissions/:id/file (Strict Untrusted Quarantine Download)
  // =========================================================================
  const adminSubFileMatch = /^\/admin\/submissions\/([A-Za-z0-9_-]+)\/file$/.exec(route);
  if (req.method === 'GET' && adminSubFileMatch) {
    if (!isAdmin) return jsonResponse({ error: 'Invalid or missing admin token.' }, 401);
    const id = adminSubFileMatch[1];

    const subRes = await supabase
      .from(SUBMISSIONS_TABLE)
      .select('id,file_name,format,storage_path,status,storage_released')
      .eq('id', id)
      .maybeSingle();

    if (subRes.error || !subRes.data) {
      return jsonResponse({ error: 'Submission not found.' }, 404);
    }
    const sub = subRes.data as DbSubmissionRow;
    if (sub.status === 'erased' || sub.storage_released) {
      return jsonResponse({ error: 'Quarantined original file is no longer retained.' }, 410);
    }

    const dl = await supabase.storage.from(SUBMISSIONS_BUCKET).download(sub.storage_path);
    if (dl.error || !dl.data) {
      return jsonResponse({ error: 'Original file missing from quarantine storage.' }, 404);
    }

    return new Response(dl.data.stream(), {
      status: 200,
      headers: {
        ...CORS_HEADERS,
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(sub.file_name)}`,
        'Content-Security-Policy': "default-src 'none'; sandbox; frame-ancestors 'none'",
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'Cache-Control': 'private, no-store',
      },
    });
  }

  // =========================================================================
  // 9. ADMIN: POST /admin/submissions/:id/approve (4-Step Recoverable Cross-Bucket Approve)
  // =========================================================================
  const approveMatch = /^\/admin\/submissions\/([A-Za-z0-9_-]+)\/approve$/.exec(route);
  if (req.method === 'POST' && approveMatch) {
    if (!isAdmin) return jsonResponse({ error: 'Invalid or missing admin token.' }, 401);
    const id = approveMatch[1];

    const bodyRes = await readBoundedTextBody(req.body, MAX_JSON_BODY_BYTES);
    if (!bodyRes.ok) return jsonResponse({ error: bodyRes.error }, bodyRes.status);

    let reqBody: {
      title?: string;
      docType?: string;
      moduleTag?: string;
      visibility?: 'public' | 'private';
      passcode?: string;
      analysis?: unknown;
      useDraftAnalysis?: boolean;
      verifiedRawText?: string;
      reviewNote?: string;
    };
    try {
      reqBody = JSON.parse(bodyRes.text);
    } catch {
      return jsonResponse({ error: 'Malformed JSON body.' }, 400);
    }

    // Fail-fast validation of explicit admin analysis payload BEFORE touching Step 1 / Storage
    if (reqBody.analysis !== undefined && reqBody.analysis !== null) {
      const preCheck = sanitizeAnalysisPayload(reqBody.analysis);
      if (!preCheck.ok) {
        return jsonResponse({ error: preCheck.error, code: 'INVALID_ANALYSIS' }, 400);
      }
    }

    const visibility: 'public' | 'private' = reqBody.visibility === 'private' ? 'private' : 'public';
    const trimmedPass = (reqBody.passcode ?? '').trim();
    if (visibility === 'private') {
      if (passcodePepper.length < MIN_PEPPER_LEN) {
        return jsonResponse(
          { error: 'FINDECK_PASSCODE_PEPPER (>= 16 chars) is required for private publish.', code: 'PEPPER_UNCONFIGURED' },
          500
        );
      }
      if (trimmedPass.length < MIN_PASSCODE_LEN) {
        return jsonResponse(
          { error: `Private materials require a passcode >= ${MIN_PASSCODE_LEN} characters.` },
          400
        );
      }
    }

    // Step 1: Begin approve (fresh op_id + target_storage_path + formal lease + fencing token)
    const opId = crypto.randomUUID();
    const defaultMatId = `mat_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
    const beginRes = await supabase.rpc('findeck_begin_submission_approve', {
      p_submission_id: id,
      p_op_id: opId,
      p_default_material_id: defaultMatId,
      p_now: now(),
      p_lease_ttl_ms: LEASE_TTL_MS,
    });
    const beginData = beginRes.data as {
      ok?: boolean;
      code?: string;
      fencingToken?: number;
      targetMaterialId?: string;
      targetStoragePath?: string;
      publishedMaterialId?: string;
      submission?: DbSubmissionRow;
    } | null;

    if (beginRes.error || !beginData?.ok || !beginData.submission) {
      const code = beginData?.code ?? 'APPROVE_BEGIN_FAILED';
      if (code === 'ALREADY_APPROVED' && beginData?.publishedMaterialId) {
        const matRes = await supabase
          .from(MATERIALS_TABLE)
          .select('*')
          .eq('id', beginData.publishedMaterialId)
          .maybeSingle();
        return jsonResponse(
          {
            ok: true,
            idempotentReplay: true,
            publishedMaterialId: beginData.publishedMaterialId,
            material: matRes.data ? toPublicMaterialRecord(matRes.data as DbMaterialRow, true) : null,
          },
          200
        );
      }
      const status =
        code === 'NOT_FOUND'
          ? 404
          : code === 'APPROVAL_IN_PROGRESS' || code === 'INVALID_STATE'
            ? 409
            : code === 'WRITES_FROZEN'
              ? 503
              : 500;
      return jsonResponse({ error: `Cannot start approve (${code}).`, code }, status);
    }

    const sub = beginData.submission;
    const fencingToken = Number(beginData.fencingToken);
    const targetMaterialId = String(beginData.targetMaterialId);
    const targetStoragePath = String(beginData.targetStoragePath);
    const needsTrustedExtraction =
      sub.format === 'md' ||
      sub.format === 'txt' ||
      sub.format === 'html' ||
      sub.format === 'json' ||
      sub.format === 'docx' ||
      sub.format === 'pptx';

    // Step 2: Cross-bucket copy + bounded memory slot for trusted text extraction
    let slotHandle: { slotId: number; holderToken: string } | null = null;
    let trustedRawText = '';
    let extractedPptxMeta: Record<string, unknown> | undefined;
    let extractedPackAnalysis: Record<string, unknown> | undefined;

    try {
      const slot = await ctx.acquireBodySlot('approve_extract');
      if (!slot.ok) {
        await supabase.rpc('findeck_rollback_submission_approve', {
          p_submission_id: id,
          p_fencing_token: fencingToken,
          p_is_definite_4xx: true,
          p_now: now(),
        });
        return jsonResponse(
          { error: slot.error, code: slot.code },
          slot.status,
          slot.status === 429 ? { 'Retry-After': '5' } : undefined
        );
      }
      slotHandle = { slotId: slot.slotId, holderToken: slot.holderToken };

      const canonicalMime = isCanonicalFormat(sub.format)
        ? FORMAT_CANONICAL_MIME[sub.format]
        : sub.mime_type;

      // Prefer native cross-bucket server-side copy for non-text binary formats (.pdf/.doc/.ppt)
      // to minimize Edge Isolate RAM peak. The private quarantine bucket is service_role-only with
      // `upsert: false` and intake-verified SHA-256 encoded into the immutable storage path; verify
      // path-to-hash binding before copying, and NEVER fall back after an uncertain timeout!
      let copiedNatively = false;
      if (!needsTrustedExtraction) {
        if (!sub.content_sha256 || !sub.storage_path.endsWith(`-${sub.content_sha256}`)) {
          await supabase.rpc('findeck_rollback_submission_approve', {
            p_submission_id: id,
            p_fencing_token: fencingToken,
            p_is_definite_4xx: true,
            p_now: now(),
          });
          return jsonResponse(
            { error: 'Quarantined file path failed SHA-256 key-binding check.', code: 'QUARANTINE_INTEGRITY_MISMATCH' },
            409
          );
        }
        trustedRawText = sub.format === 'pdf' ? safeStr(reqBody.verifiedRawText, MAX_RAW_TEXT_CHARS) : '';
        const srcBucketApi = supabase.storage.from(SUBMISSIONS_BUCKET);
        if (typeof srcBucketApi.copy === 'function') {
          const cpRes = await withTimeout<{ error: unknown }>(
            srcBucketApi.copy(sub.storage_path, targetStoragePath, {
              destinationBucket: MATERIALS_BUCKET,
            }),
            STORAGE_WRITE_CUTOFF_MS,
            'NATIVE_COPY_TIMEOUT'
          );
          if (!cpRes.error) {
            copiedNatively = true;
          } else {
            const cpErrCode = Number(
              (cpRes.error as { statusCode?: number | string; status?: number | string }).statusCode ??
                (cpRes.error as { statusCode?: number | string; status?: number | string }).status ??
                0
            );
            // Only fall back when Storage clearly reports copy unsupported (400/404/405/501); otherwise abort conservatively!
            if (cpErrCode !== 400 && cpErrCode !== 405 && cpErrCode !== 501) {
              await supabase.rpc('findeck_rollback_submission_approve', {
                p_submission_id: id,
                p_fencing_token: fencingToken,
                p_is_definite_4xx: isDefiniteStorage4xx(cpRes.error),
                p_now: now(),
              });
              return jsonResponse(
                { error: 'Failed copying file to published bucket.', code: 'FORMAL_COPY_FAILED' },
                isDefiniteStorage4xx(cpRes.error) ? 400 : 502
              );
            }
          }
        }
      }

      if (!copiedNatively) {
        const dl = await withTimeout<{ data: Blob | null; error: unknown }>(
          supabase.storage.from(SUBMISSIONS_BUCKET).download(sub.storage_path),
          STORAGE_WRITE_CUTOFF_MS,
          'QUARANTINE_DOWNLOAD_TIMEOUT'
        );
        if (dl.error || !dl.data) {
          const definite4xx = isDefiniteStorage4xx(dl.error);
          await supabase.rpc('findeck_rollback_submission_approve', {
            p_submission_id: id,
            p_fencing_token: fencingToken,
            p_is_definite_4xx: definite4xx,
            p_now: now(),
          });
          return jsonResponse(
            { error: 'Quarantined original file unavailable.', code: 'SOURCE_DOWNLOAD_FAILED' },
            definite4xx ? 404 : 502
          );
        }

        const fileBytes = new Uint8Array(await dl.data.arrayBuffer());

        // Integrity gate: verify downloaded quarantine blob matches recorded size cap & SHA-256
        if (
          !sub.content_sha256 ||
          fileBytes.byteLength <= 0 ||
          fileBytes.byteLength > MAX_FILE_BYTES ||
          (await sha256Hex(fileBytes)) !== sub.content_sha256
        ) {
          await supabase.rpc('findeck_rollback_submission_approve', {
            p_submission_id: id,
            p_fencing_token: fencingToken,
            p_is_definite_4xx: true,
            p_now: now(),
          });
          return jsonResponse(
            { error: 'Quarantined file failed SHA-256 integrity verification.', code: 'QUARANTINE_INTEGRITY_MISMATCH' },
            409
          );
        }

        // Re-validate & extract trusted raw_text server-side for the 6 text/OOXML formats
        if (needsTrustedExtraction) {
          const val = await validateAndExtractUploadedFile(sub.format, sub.file_name, fileBytes, {
            extractTrustedText: true,
          });
          if (!val.ok) {
            await supabase.rpc('findeck_rollback_submission_approve', {
              p_submission_id: id,
              p_fencing_token: fencingToken,
              p_is_definite_4xx: true,
              p_now: now(),
            });
            return jsonResponse({ error: val.error, code: val.code }, 400);
          }
          trustedRawText = val.value.extractedRawText;
          if (val.value.pptxMeta) {
            extractedPptxMeta = val.value.pptxMeta as unknown as Record<string, unknown>;
          }
          if (val.value.packParsed?.isCoursePack) {
            extractedPackAnalysis = val.value.packParsed.analysis as unknown as Record<string, unknown>;
          }
        } else if (sub.format === 'pdf') {
          trustedRawText = safeStr(reqBody.verifiedRawText, MAX_RAW_TEXT_CHARS);
        } else {
          // Legacy binary .doc/.ppt strictly forced empty raw_text
          trustedRawText = '';
        }

        // Upload into immutable formal target_storage_path (`upsert: false`)
        const up = await withTimeout<{ error: unknown }>(
          supabase.storage.from(MATERIALS_BUCKET).upload(targetStoragePath, fileBytes, {
            contentType: canonicalMime,
            upsert: false,
          }),
          STORAGE_WRITE_CUTOFF_MS,
          'FORMAL_COPY_TIMEOUT'
        );
        if (up.error) {
          const definite4xx = isDefiniteStorage4xx(up.error);
          await supabase.rpc('findeck_rollback_submission_approve', {
            p_submission_id: id,
            p_fencing_token: fencingToken,
            p_is_definite_4xx: definite4xx,
            p_now: now(),
          });
          return jsonResponse(
            { error: 'Failed copying file to published bucket.', code: 'FORMAL_COPY_FAILED' },
            definite4xx ? 400 : 502
          );
        }
      }
    } catch {
      await supabase.rpc('findeck_rollback_submission_approve', {
        p_submission_id: id,
        p_fencing_token: fencingToken,
        p_is_definite_4xx: false,
        p_now: now(),
      });
      return jsonResponse(
        { error: 'Cross-bucket approve timed out; safely rolled back to pending.', code: 'APPROVE_COPY_TIMEOUT' },
        504
      );
    } finally {
      if (slotHandle) {
        await ctx.releaseBodySlot(slotHandle.slotId, slotHandle.holderToken);
      }
    }

    // Trust boundary: NEVER silently promote untrusted client draft_analysis_json unless admin explicitly opts in
    // via `reqBody.analysis` or `reqBody.useDraftAnalysis === true`.
    // When the quarantined file is a server-validated `findeck-course/v2` pack, the verified pack ALWAYS remains
    // the authoritative source of truth for `coursePack`/`docType`/`catalogSection`/`tags` — admin request body may
    // only merge whitelisted display metadata (`summary`, `catalogGroup`, `domainLabel`).
    const adminBodyAnalysis =
      reqBody.analysis && typeof reqBody.analysis === 'object' && !Array.isArray(reqBody.analysis)
        ? (reqBody.analysis as Record<string, unknown>)
        : null;
    const baseAnalysis: Record<string, unknown> = extractedPackAnalysis
      ? {
          ...extractedPackAnalysis,
          ...(adminBodyAnalysis && typeof adminBodyAnalysis.summary === 'string' && adminBodyAnalysis.summary.trim()
            ? { summary: adminBodyAnalysis.summary }
            : {}),
          ...(adminBodyAnalysis && typeof adminBodyAnalysis.catalogGroup === 'string' && adminBodyAnalysis.catalogGroup.trim()
            ? { catalogGroup: adminBodyAnalysis.catalogGroup }
            : {}),
          ...(adminBodyAnalysis && typeof adminBodyAnalysis.domainLabel === 'string' && adminBodyAnalysis.domainLabel.trim()
            ? { domainLabel: adminBodyAnalysis.domainLabel }
            : {}),
        }
      : adminBodyAnalysis
        ? adminBodyAnalysis
        : reqBody.useDraftAnalysis === true &&
            sub.draft_analysis_json &&
            typeof sub.draft_analysis_json === 'object' &&
            !Array.isArray(sub.draft_analysis_json)
          ? (sub.draft_analysis_json as Record<string, unknown>)
          : { docType: sub.doc_type, summary: safeStr(reqBody.title, 140) || sub.title };
    const mergedAnalysis = extractedPptxMeta && !baseAnalysis.pptxMeta
      ? { ...baseAnalysis, pptxMeta: extractedPptxMeta }
      : baseAnalysis;
    const allowAiEnhanced = Boolean(adminBodyAnalysis) || Boolean(extractedPackAnalysis);
    const analysisRes = sanitizeAnalysisPayload(mergedAnalysis, { allowAiEnhanced });
    if (!analysisRes.ok) {
      await supabase.rpc('findeck_rollback_submission_approve', {
        p_submission_id: id,
        p_fencing_token: fencingToken,
        p_is_definite_4xx: true,
        p_now: now(),
      });
      await ctx.runDeleteQueuePipeline({
        targetBucket: MATERIALS_BUCKET,
        targetPath: targetStoragePath,
        limit: 1,
      });
      return jsonResponse({ error: analysisRes.error, code: 'INVALID_ANALYSIS' }, 400);
    }

    const rawDocType = safeStr(reqBody.docType, 20).toLowerCase();
    const docType = extractedPackAnalysis
      ? 'course'
      : ALLOWED_DOC_TYPES.has(rawDocType)
        ? rawDocType
        : ALLOWED_DOC_TYPES.has(sub.doc_type)
          ? sub.doc_type
          : 'general';
    analysisRes.value.docType = docType;
    const moduleTag = ALLOWED_MODULES.has(String(reqBody.moduleTag ?? sub.module_tag))
      ? String(reqBody.moduleTag ?? sub.module_tag)
      : 'general';

    let passcodeHash: string | null = null;
    try {
      passcodeHash =
        visibility === 'private' ? await hashPasscodeHardened(trimmedPass, passcodePepper) : null;
    } catch {
      await supabase.rpc('findeck_rollback_submission_approve', {
        p_submission_id: id,
        p_fencing_token: fencingToken,
        p_is_definite_4xx: false,
        p_now: now(),
      });
      return jsonResponse({ error: 'Failed deriving private passcode hash.', code: 'PASSCODE_HASH_FAILED' }, 500);
    }

    // Step 3: Atomic commit RPC (verifies fencingToken + full op bindings + target lease === 'reserved' mutex)
    let commitRes: { data: unknown; error: unknown };
    try {
      commitRes = await supabase.rpc('findeck_commit_submission_approve', {
        p_submission_id: id,
        p_op_id: opId,
        p_fencing_token: fencingToken,
        p_target_material_id: targetMaterialId,
        p_target_storage_path: targetStoragePath,
        p_title: safeStr(reqBody.title, 140) || sub.title,
        p_doc_type: docType,
        p_module_tag: moduleTag,
        p_visibility: visibility,
        p_passcode_hash: passcodeHash,
        p_analysis_json: analysisRes.value,
        p_raw_text: trustedRawText,
        p_review_note: safeStr(reqBody.reviewNote, 200) || null,
        p_now: now(),
      });
    } catch {
      // Ambiguous commit timeout: reconcile against committed material BEFORE any rollback!
      let liveCheck: { data: unknown; error: unknown } = { data: null, error: true };
      try {
        liveCheck = await supabase
          .from(MATERIALS_TABLE)
          .select('*')
          .eq('source_submission_id', id)
          .maybeSingle();
      } catch {
        // PostgrestFilterBuilder has no .catch()
      }
      if (!liveCheck.error && liveCheck.data) {
        return jsonResponse(
          {
            ok: true,
            idempotentReplay: true,
            material: toPublicMaterialRecord(liveCheck.data as DbMaterialRow, true),
            submission: null,
            isolationCleanupOk: false,
          },
          200
        );
      }
      return jsonResponse(
        { error: 'Approve commit outcome ambiguous; run sweep or retry shortly.', code: 'APPROVE_COMMIT_TIMEOUT' },
        504
      );
    }
    const commitData = commitRes.data as {
      ok?: boolean;
      code?: string;
      idempotentReplay?: boolean;
      material?: DbMaterialRow;
      submission?: DbSubmissionRow;
      oldIsolationPath?: string;
    } | null;

    if (commitRes.error || !commitData?.ok || !commitData.material) {
      const code = commitData?.code ?? 'APPROVE_COMMIT_FAILED';
      return jsonResponse({ error: `Approve commit failed (${code}).`, code }, code === 'WRITES_FROZEN' ? 503 : 409);
    }

    // Step 4: Inline delete of old isolation key via unified 3-step pipeline
    let isolationCleanupOk = true;
    if (commitData.oldIsolationPath) {
      const pipe = await ctx.runDeleteQueuePipeline({
        targetBucket: SUBMISSIONS_BUCKET,
        targetPath: commitData.oldIsolationPath,
        limit: 1,
      });
      isolationCleanupOk = pipe.deleted > 0;
    }

    return jsonResponse(
      {
        ok: true,
        idempotentReplay: Boolean(commitData.idempotentReplay),
        material: toPublicMaterialRecord(commitData.material, true),
        submission: commitData.submission ? toAdminSubmission(commitData.submission) : null,
        isolationCleanupOk,
      },
      200
    );
  }

  // =========================================================================
  // 10. ADMIN: POST /admin/submissions/:id/resolve | reject
  // =========================================================================
  const actionMatch = /^\/admin\/submissions\/([A-Za-z0-9_-]+)\/(resolve|reject)$/.exec(route);
  if (req.method === 'POST' && actionMatch) {
    if (!isAdmin) return jsonResponse({ error: 'Invalid or missing admin token.' }, 401);
    const id = actionMatch[1];
    const targetStatus = actionMatch[2] === 'resolve' ? 'archived_offline' : 'rejected';

    let reviewNote = '';
    if (req.body) {
      const bRes = await readBoundedTextBody(req.body, 16 * 1024);
      if (!bRes.ok) {
        return jsonResponse({ error: bRes.error }, bRes.status);
      }
      if (bRes.text.trim()) {
        try {
          const parsed = JSON.parse(bRes.text) as { reviewNote?: string };
          reviewNote = safeStr(parsed.reviewNote, 200);
        } catch {
          return jsonResponse({ error: 'Malformed JSON body.' }, 400);
        }
      }
    }

    const res = await supabase.rpc('findeck_resolve_or_reject_submission', {
      p_submission_id: id,
      p_target_status: targetStatus,
      p_review_note: reviewNote || null,
      p_now: now(),
    });
    const payload = res.data as {
      ok?: boolean;
      code?: string;
      storagePath?: string;
      submission?: DbSubmissionRow;
    } | null;

    if (res.error || !payload?.ok) {
      const code = payload?.code ?? 'ACTION_FAILED';
      const status =
        code === 'NOT_FOUND' ? 404 : code === 'WRITES_FROZEN' ? 503 : 409;
      return jsonResponse({ error: `Submission action failed (${code}).`, code }, status);
    }

    let storageCleanupOk = true;
    if (payload.storagePath) {
      const pipe = await ctx.runDeleteQueuePipeline({
        targetBucket: SUBMISSIONS_BUCKET,
        targetPath: payload.storagePath,
        limit: 1,
      });
      storageCleanupOk = pipe.deleted > 0;
    }

    return jsonResponse(
      {
        ok: true,
        submission: payload.submission ? toAdminSubmission(payload.submission) : null,
        storageCleanupOk,
      },
      200
    );
  }

  // =========================================================================
  // 11. ADMIN: DELETE /admin/submissions/:id[?alsoDeletePublished=true] (Full-State Privacy Erasure)
  // =========================================================================
  const adminSubDelMatch = /^\/admin\/submissions\/([A-Za-z0-9_-]+)$/.exec(route);
  if (req.method === 'DELETE' && adminSubDelMatch) {
    if (!isAdmin) return jsonResponse({ error: 'Invalid or missing admin token.' }, 401);
    const id = adminSubDelMatch[1];
    const alsoDeletePublished = url.searchParams.get('alsoDeletePublished') === 'true';

    let eraseRes = await supabase.rpc('findeck_erase_submission_privacy', {
      p_submission_id: id,
      p_also_delete_published: alsoDeletePublished,
      p_now: now(),
    });
    let eraseData = eraseRes.data as {
      ok?: boolean;
      code?: string;
      idempotent?: boolean;
      isolationPath?: string | null;
      publishedPath?: string | null;
    } | null;

    // Retry once on concurrent state transition detected during Rank 4 peek revalidation
    if (!eraseRes.error && eraseData?.code === 'CONCURRENT_STATE_CHANGE_RETRY') {
      eraseRes = await supabase.rpc('findeck_erase_submission_privacy', {
        p_submission_id: id,
        p_also_delete_published: alsoDeletePublished,
        p_now: now(),
      });
      eraseData = eraseRes.data as typeof eraseData;
    }

    if (eraseRes.error || !eraseData?.ok) {
      const code = eraseData?.code ?? 'ERASE_FAILED';
      const status =
        code === 'NOT_FOUND'
          ? 404
          : code === 'APPROVAL_IN_PROGRESS' || code === 'PUBLISHED_MATERIAL_STILL_EXISTS'
            ? 409
            : code === 'WRITES_FROZEN'
              ? 503
              : 500;
      return jsonResponse({ error: `Privacy erasure blocked (${code}).`, code }, status);
    }

    let isolationCleanupOk = true;
    if (eraseData.isolationPath) {
      const p1 = await ctx.runDeleteQueuePipeline({
        targetBucket: SUBMISSIONS_BUCKET,
        targetPath: eraseData.isolationPath,
        limit: 1,
      });
      isolationCleanupOk = p1.deleted > 0;
    }
    let publishedCleanupOk = true;
    if (eraseData.publishedPath) {
      const p2 = await ctx.runDeleteQueuePipeline({
        targetBucket: MATERIALS_BUCKET,
        targetPath: eraseData.publishedPath,
        limit: 1,
      });
      publishedCleanupOk = p2.deleted > 0;
    }

    return jsonResponse(
      {
        ok: true,
        status: 'erased',
        idempotent: Boolean(eraseData.idempotent),
        isolationCleanupOk,
        publishedCleanupOk,
      },
      200
    );
  }

  // =========================================================================
  // 12. ADMIN: Campaign Management (/admin/campaigns)
  // =========================================================================
  if (req.method === 'GET' && route === '/admin/campaigns') {
    if (!isAdmin) return jsonResponse({ error: 'Invalid or missing admin token.' }, 401);
    const { data, error } = await supabase
      .from(CAMPAIGNS_TABLE)
      .select('*')
      .order('created_at', { ascending: false });
    if (error) return jsonResponse({ error: 'Failed to load campaigns.' }, 500);
    return jsonResponse({ campaigns: ((data ?? []) as DbCampaignRow[]).map(toAdminCampaign) }, 200);
  }

  if (req.method === 'POST' && route === '/admin/campaigns') {
    if (!isAdmin) return jsonResponse({ error: 'Invalid or missing admin token.' }, 401);
    if (passcodePepper.length < MIN_PEPPER_LEN) {
      return jsonResponse(
        { error: 'FINDECK_PASSCODE_PEPPER (>= 16 chars) is required.', code: 'PEPPER_UNCONFIGURED' },
        500
      );
    }

    const bodyRes = await readBoundedTextBody(req.body, 32 * 1024);
    if (!bodyRes.ok) return jsonResponse({ error: bodyRes.error }, bodyRes.status);

    let input: {
      slug?: string;
      title?: string;
      description?: string;
      requireIntakeCode?: boolean;
      intakeCode?: string;
      dedupEnabled?: boolean;
      expiresAt?: number | null;
      maxFileBytes?: number;
      ipHourlyLimit?: number;
      quotaBytes?: number;
      maxItems?: number;
      allowedFormats?: string[];
      defaultDocType?: string;
    };
    try {
      input = JSON.parse(bodyRes.text);
    } catch {
      return jsonResponse({ error: 'Malformed JSON body.' }, 400);
    }

    const slug = safeStr(input.slug, 48).toLowerCase();
    if (!CAMPAIGN_SLUG_RE.test(slug)) {
      return jsonResponse(
        { error: 'Campaign slug must match ^[a-z0-9][a-z0-9-]{3,47}$ (recommended 8+ random chars).' },
        400
      );
    }
    const title = safeStr(input.title, 120);
    if (!title) return jsonResponse({ error: 'Campaign title is required.' }, 400);

    const requireIntakeCode = input.requireIntakeCode !== false;
    const intakeCode = (input.intakeCode ?? '').trim();
    if (requireIntakeCode && isWeakIntakeCode(intakeCode)) {
      return jsonResponse(
        { error: 'Intake code must be >= 8 non-trivial characters (avoid weak/repeated strings).', code: 'WEAK_INTAKE_CODE' },
        400
      );
    }

    const allowedFormats = Array.isArray(input.allowedFormats)
      ? input.allowedFormats.map((f) => String(f).toLowerCase()).filter(isCanonicalFormat)
      : [...ALL_CANONICAL_FORMATS];
    if (allowedFormats.length === 0) {
      return jsonResponse({ error: 'At least one allowed format is required.' }, 400);
    }

    const maxFileBytes = Math.max(
      1024,
      Math.min(MAX_FILE_BYTES, Math.floor(Number(input.maxFileBytes) || 10 * 1024 * 1024))
    );
    const defaultIpHourly = requireIntakeCode ? 60 : 10;
    const maxIpHourly = requireIntakeCode ? 1000 : OPEN_CAMPAIGN_MAX_IP_HOURLY;
    const ipHourlyLimit = Math.max(1, Math.min(maxIpHourly, Math.floor(Number(input.ipHourlyLimit) || defaultIpHourly)));
    const quotaBytes = Math.max(maxFileBytes, Math.floor(Number(input.quotaBytes) || 100 * 1024 * 1024));
    const maxItems = Math.max(1, Math.min(500, Math.floor(Number(input.maxItems) || 30)));
    const defaultDocType = ALLOWED_DOC_TYPES.has(String(input.defaultDocType ?? 'general'))
      ? String(input.defaultDocType ?? 'general')
      : 'general';

    const t = now();
    const id = `cmp_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
    const codeHash = requireIntakeCode ? await hashPasscodeHardened(intakeCode, passcodePepper) : null;

    // Transactional write-fenced campaign create RPC (zero TOCTOU)
    const createRes = await supabase.rpc('findeck_create_campaign_guarded', {
      p_id: id,
      p_slug: slug,
      p_title: title,
      p_description: safeStr(input.description, 400),
      p_intake_code_hash: codeHash,
      p_dedup_enabled: input.dedupEnabled !== false,
      p_expires_at: typeof input.expiresAt === 'number' && input.expiresAt > t ? Math.floor(input.expiresAt) : null,
      p_max_file_bytes: maxFileBytes,
      p_ip_hourly_limit: ipHourlyLimit,
      p_quota_bytes: quotaBytes,
      p_max_items: maxItems,
      p_allowed_formats: allowedFormats,
      p_default_doc_type: defaultDocType,
      p_now: t,
      p_require_intake_code: requireIntakeCode,
    });
    const createData = createRes.data as { ok?: boolean; code?: string; campaign?: DbCampaignRow } | null;

    if (createRes.error || !createData?.ok || !createData.campaign) {
      const code = createData?.code ?? 'CREATE_FAILED';
      return jsonResponse(
        {
          error:
            code === 'WRITES_FROZEN'
              ? 'Writes are temporarily paused.'
              : code === 'INTAKE_CODE_REQUIRED'
                ? 'Intake code is required when code protection is enabled.'
                : 'Failed to create campaign (slug may already exist).',
          code,
        },
        code === 'WRITES_FROZEN' ? 503 : code === 'INTAKE_CODE_REQUIRED' ? 400 : 409
      );
    }
    return jsonResponse({ campaign: toAdminCampaign(createData.campaign) }, 201);
  }

  const campItemMatch = /^\/admin\/campaigns\/([A-Za-z0-9_-]+)$/.exec(route);
  if (req.method === 'PATCH' && campItemMatch) {
    if (!isAdmin) return jsonResponse({ error: 'Invalid or missing admin token.' }, 401);
    const id = campItemMatch[1];
    const bodyRes = await readBoundedTextBody(req.body, 32 * 1024);
    if (!bodyRes.ok) return jsonResponse({ error: bodyRes.error }, bodyRes.status);

    let patch: {
      title?: string;
      description?: string;
      enabled?: boolean;
      dedupEnabled?: boolean;
      requireIntakeCode?: boolean;
      intakeCode?: string;
      expiresAt?: number | null;
      maxFileBytes?: number;
      ipHourlyLimit?: number;
      quotaBytes?: number;
      maxItems?: number;
      allowedFormats?: string[];
      defaultDocType?: string;
    };
    try {
      patch = JSON.parse(bodyRes.text);
    } catch {
      return jsonResponse({ error: 'Malformed JSON body.' }, 400);
    }

    let nextCodeHash: string | null = null;
    if (patch.requireIntakeCode !== false && typeof patch.intakeCode === 'string' && patch.intakeCode.trim()) {
      if (passcodePepper.length < MIN_PEPPER_LEN) {
        return jsonResponse({ error: 'FINDECK_PASSCODE_PEPPER (>= 16 chars) is required.' }, 500);
      }
      if (isWeakIntakeCode(patch.intakeCode)) {
        return jsonResponse({ error: 'Intake code is too weak.', code: 'WEAK_INTAKE_CODE' }, 400);
      }
      nextCodeHash = await hashPasscodeHardened(patch.intakeCode.trim(), passcodePepper);
    }

    const cleanedFormats = Array.isArray(patch.allowedFormats)
      ? patch.allowedFormats.map((f) => String(f).toLowerCase()).filter(isCanonicalFormat)
      : null;

    // Transactional write-fenced campaign patch RPC (zero TOCTOU)
    const patchRes = await supabase.rpc('findeck_patch_campaign_guarded', {
      p_campaign_id: id,
      p_title: typeof patch.title === 'string' && patch.title.trim() ? safeStr(patch.title, 120) : null,
      p_description: typeof patch.description === 'string' ? safeStr(patch.description, 400) : null,
      p_enabled: typeof patch.enabled === 'boolean' ? patch.enabled : null,
      p_dedup_enabled: typeof patch.dedupEnabled === 'boolean' ? patch.dedupEnabled : null,
      p_intake_code_hash: nextCodeHash,
      p_set_expires_at: patch.expiresAt === null || typeof patch.expiresAt === 'number',
      p_expires_at: typeof patch.expiresAt === 'number' ? Math.floor(patch.expiresAt) : null,
      p_max_file_bytes:
        typeof patch.maxFileBytes === 'number'
          ? Math.max(1024, Math.min(MAX_FILE_BYTES, Math.floor(patch.maxFileBytes)))
          : null,
      p_ip_hourly_limit:
        typeof patch.ipHourlyLimit === 'number'
          ? Math.max(
              1,
              Math.min(
                patch.requireIntakeCode === false ? OPEN_CAMPAIGN_MAX_IP_HOURLY : 1000,
                Math.floor(patch.ipHourlyLimit)
              )
            )
          : null,
      p_quota_bytes: typeof patch.quotaBytes === 'number' && patch.quotaBytes > 0 ? Math.floor(patch.quotaBytes) : null,
      p_max_items: typeof patch.maxItems === 'number' && patch.maxItems > 0 ? Math.min(500, Math.floor(patch.maxItems)) : null,
      p_allowed_formats: cleanedFormats && cleanedFormats.length > 0 ? cleanedFormats : null,
      p_default_doc_type: patch.defaultDocType && ALLOWED_DOC_TYPES.has(patch.defaultDocType) ? patch.defaultDocType : null,
      p_now: now(),
      p_require_intake_code: typeof patch.requireIntakeCode === 'boolean' ? patch.requireIntakeCode : null,
    });
    const patchData = patchRes.data as { ok?: boolean; code?: string; campaign?: DbCampaignRow } | null;

    if (patchRes.error || !patchData?.ok || !patchData.campaign) {
      const code = patchData?.code ?? 'PATCH_FAILED';
      return jsonResponse(
        {
          error:
            code === 'WRITES_FROZEN'
              ? 'Writes are temporarily paused.'
              : code === 'INTAKE_CODE_REQUIRED'
                ? 'A strong intake code (>= 8 chars) is required when enabling code protection.'
                : 'Campaign not found or update failed.',
          code,
        },
        code === 'WRITES_FROZEN' ? 503 : code === 'INTAKE_CODE_REQUIRED' ? 400 : 404
      );
    }
    return jsonResponse({ campaign: toAdminCampaign(patchData.campaign) }, 200);
  }

  if (req.method === 'DELETE' && campItemMatch) {
    if (!isAdmin) return jsonResponse({ error: 'Invalid or missing admin token.' }, 401);
    const id = campItemMatch[1];
    const delRes = await supabase.rpc('findeck_delete_campaign_guarded', { p_campaign_id: id });
    const delData = delRes.data as { ok?: boolean; code?: string } | null;
    if (delRes.error || !delData?.ok) {
      const code = delData?.code ?? 'DELETE_FAILED';
      return jsonResponse(
        {
          error:
            code === 'WRITES_FROZEN'
              ? 'Writes are temporarily paused.'
              : code === 'NOT_FOUND'
                ? 'Campaign not found.'
                : 'Cannot delete campaign while submissions or leases still reference it (ON DELETE RESTRICT).',
          code,
        },
        code === 'WRITES_FROZEN' ? 503 : code === 'NOT_FOUND' ? 404 : 409
      );
    }
    return jsonResponse({ deleted: true }, 200);
  }

  const unlockMatch = /^\/admin\/campaigns\/([A-Za-z0-9_-]+)\/unlock-ratelimit$/.exec(route);
  if (req.method === 'POST' && unlockMatch) {
    if (!isAdmin) return jsonResponse({ error: 'Invalid or missing admin token.' }, 401);
    const cid = unlockMatch[1];
    let targetIp = '';
    if (req.body) {
      const bRes = await readBoundedTextBody(req.body, 4096);
      if (bRes.ok && bRes.text.trim()) {
        try {
          targetIp = safeStr((JSON.parse(bRes.text) as { ip?: string }).ip, 96);
        } catch {
          // ignore
        }
      }
    }
    if (targetIp) {
      await ctx.resetAuthAttempts(`intake_wrong:${cid}`, targetIp);
      await ctx.resetAuthAttempts(`campaign_attempt:${cid}`, targetIp);
    } else {
      // Strictly scoped unlock: ONLY clear this campaign's rate-limit buckets, NEVER admin/passcode/other campaigns!
      await supabase
        .from(RATE_TABLE)
        .delete()
        .in('scope', [`intake_wrong:${cid}`, `campaign_attempt:${cid}`]);
    }
    return jsonResponse({ ok: true, unlockedCampaignId: cid }, 200);
  }

  return null;
}
