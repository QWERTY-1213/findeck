// @ts-expect-error Node built-in modules for Vitest
import fs from 'node:fs';
// @ts-expect-error Node built-in modules for Vitest
import path from 'node:path';
// @ts-expect-error Node built-in modules for Vitest
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createFinDeckHandler } from '../../cloud/supabase/functions/findeck-materials/handler.ts';
import { handleInboxRoutes } from '../../cloud/supabase/functions/findeck-materials/inbox.ts';
import {
  isAllowedSubmissionWebhookUrl,
  sha256Hex,
} from '../../cloud/supabase/functions/findeck-materials/security.ts';
import { MemoryMaterialsAdapter } from '../../src/adapters/materials';
import {
  computeBytesSha256Hex,
  LocalIndexedDBSubmissionsAdapter,
  SupabaseSubmissionsAdapter,
} from '../../src/adapters/submissions';
import {
  generateIdempotencyKey,
  generateRandomCampaignSlug,
  generateReceiptToken,
  generateStrongIntakeCode,
  isWeakIntakeCode,
  parseLocalReceiptBook,
  parseSubmitSlugFromQuery,
  rotateKeysOnFileChange,
  serializeLocalReceiptBook,
} from '../../src/core/submissionProtocol';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');

function buildSubmissionMultipart(
  url: string,
  metadata: Record<string, unknown>,
  fileName: string,
  fileBytes: Uint8Array,
  headers: Record<string, string>
): Request {
  const boundary = '----FinDeckInboxTestBoundary999';
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [
    enc.encode(`--${boundary}\r\nContent-Disposition: form-data; name="metadata"\r\nContent-Type: application/json\r\n\r\n`),
    enc.encode(JSON.stringify(metadata)),
    enc.encode(`\r\n--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${fileName}"\r\nContent-Type: application/octet-stream\r\n\r\n`),
    fileBytes,
    enc.encode(`\r\n--${boundary}--\r\n`),
  ];
  const merged = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let off = 0;
  for (const p of parts) {
    merged.set(p, off);
    off += p.length;
  }
  return new Request(url, {
    method: 'POST',
    headers: {
      'content-type': `multipart/form-data; boundary=${boundary}`,
      ...headers,
    },
    body: merged,
  });
}

/**
 * Full-fidelity Wave 1A-Inbox + Core Postgres & Storage state-machine simulator
 * for deterministic fault-injection, concurrency, fencing, tombstone & erasure tests.
 */
class Wave1AInboxSimulator {
  writeMode: 'open' | 'draining' | 'frozen' = 'open';
  slots = new Map<number, { holder: string | null; kind: string | null; expiresAt: number }>([
    [1, { holder: null, kind: null, expiresAt: 0 }],
    [2, { holder: null, kind: null, expiresAt: 0 }],
    [3, { holder: null, kind: null, expiresAt: 0 }],
    [4, { holder: null, kind: null, expiresAt: 0 }],
    [5, { holder: null, kind: null, expiresAt: 0 }],
  ]);
  counters = new Map<string, number>([
    ['submissions_logical_count', 0],
    ['submissions_logical_bytes', 0],
    ['submissions_physical_bytes', 0],
  ]);
  campaigns = new Map<string, Record<string, unknown>>();
  submissions = new Map<string, Record<string, unknown>>();
  materials = new Map<string, Record<string, unknown>>();
  leases = new Map<string, Record<string, unknown>>();
  deleteQueue = new Map<number, Record<string, unknown>>();
  storage = new Map<string, Uint8Array>();
  rateLimits = new Map<string, { scope: string | null; attempts: number; windowStart: number; lockedUntil: number }>();
  nextQid = 1;
  failNextStorageUpload: 'timeout' | { statusCode: number; message: string } | null = null;
  bumpQueueVersionOnNextRemove = false;
  nativeCopyCount = 0;
  downloadCount = 0;

  enqueueDelete(
    bucket: string,
    storagePath: string,
    uploadId: string | null,
    submissionId: string | null,
    sizeBytes: number,
    notBefore: number,
    now: number
  ): number {
    for (const q of this.deleteQueue.values()) {
      if (q.storage_bucket === bucket && q.storage_path === storagePath) {
        q.queue_version = Number(q.queue_version) + 1;
        q.not_before = Math.max(Number(q.not_before), notBefore);
        q.upload_id = uploadId ?? q.upload_id;
        q.submission_id = submissionId ?? q.submission_id;
        q.size_bytes = Math.max(Number(q.size_bytes), sizeBytes);
        return Number(q.id);
      }
    }
    const id = this.nextQid++;
    this.deleteQueue.set(id, {
      id,
      storage_bucket: bucket,
      storage_path: storagePath,
      queue_version: 1,
      claim_token: null,
      claim_expires_at: 0,
      upload_id: uploadId,
      submission_id: submissionId,
      size_bytes: sizeBytes,
      not_before: notBefore,
      retries: 0,
      next_retry_at: 0,
      created_at: now,
    });
    return id;
  }

  decLogical(campaignId: string, sizeBytes: number) {
    this.counters.set('submissions_logical_count', Math.max(0, (this.counters.get('submissions_logical_count') ?? 0) - 1));
    this.counters.set('submissions_logical_bytes', Math.max(0, (this.counters.get('submissions_logical_bytes') ?? 0) - sizeBytes));
    const camp = this.campaigns.get(campaignId);
    if (camp) {
      camp.used_items = Math.max(0, Number(camp.used_items) - 1);
      camp.used_bytes = Math.max(0, Number(camp.used_bytes) - sizeBytes);
    }
  }

  createClient() {
    const sim = this;
    return {
      rpc: async (fn: string, params: Record<string, unknown> = {}) => {
        const now = Number(params.p_now ?? Date.now());
        if (fn === 'findeck_get_write_mode') return { data: sim.writeMode, error: null };
        if (fn === 'findeck_set_write_mode') {
          sim.writeMode = params.p_mode as 'open' | 'draining' | 'frozen';
          return { data: sim.writeMode, error: null };
        }
        if (fn === 'findeck_record_auth_failure') {
          const key = String(params.p_key_hash);
          const scope = typeof params.p_scope === 'string' ? params.p_scope : null;
          const row = sim.rateLimits.get(key) ?? { scope, attempts: 0, windowStart: now, lockedUntil: 0 };
          row.scope = scope ?? row.scope;
          if (now - row.windowStart > Number(params.p_window_ms)) {
            row.attempts = 1;
            row.windowStart = now;
          } else {
            row.attempts += 1;
          }
          row.lockedUntil = row.attempts >= Number(params.p_max_failures) ? now + Number(params.p_lock_ms) : 0;
          sim.rateLimits.set(key, row);
          return { data: row.lockedUntil, error: null };
        }
        if (fn === 'findeck_consume_rate_limit') {
          const key = String(params.p_key_hash);
          const scope = typeof params.p_scope === 'string' ? params.p_scope : null;
          const row = sim.rateLimits.get(key) ?? { scope, attempts: 0, windowStart: now, lockedUntil: 0 };
          row.scope = scope ?? row.scope;
          if (row.lockedUntil > now) return { data: false, error: null };
          if (now - row.windowStart > Number(params.p_window_ms)) {
            row.attempts = 1;
            row.windowStart = now;
            row.lockedUntil = row.attempts >= Number(params.p_max_calls) ? now + Number(params.p_lock_ms) : 0;
            sim.rateLimits.set(key, row);
            return { data: true, error: null };
          }
          if (row.attempts >= Number(params.p_max_calls)) {
            row.lockedUntil = now + Number(params.p_lock_ms);
            sim.rateLimits.set(key, row);
            return { data: false, error: null };
          }
          row.attempts += 1;
          if (row.attempts >= Number(params.p_max_calls)) row.lockedUntil = now + Number(params.p_lock_ms);
          sim.rateLimits.set(key, row);
          return { data: true, error: null };
        }
        if (fn === 'findeck_acquire_body_slot') {
          if (sim.writeMode !== 'open') return { data: [{ slot_id: null, write_mode: sim.writeMode }], error: null };
          const cap = Math.max(1, Math.min(5, Number(params.p_max_slots ?? 3)));
          for (let id = 1; id <= cap; id += 1) {
            const s = sim.slots.get(id)!;
            if (s.expiresAt <= now) {
              s.holder = String(params.p_holder_token);
              s.kind = String(params.p_kind);
              s.expiresAt = now + Number(params.p_ttl_ms);
              return { data: [{ slot_id: id, write_mode: sim.writeMode }], error: null };
            }
          }
          return { data: [{ slot_id: null, write_mode: sim.writeMode }], error: null };
        }
        if (fn === 'findeck_release_body_slot') {
          const s = sim.slots.get(Number(params.p_slot_id));
          if (s && s.holder === params.p_holder_token) {
            s.holder = null;
            s.kind = null;
            s.expiresAt = 0;
            return { data: true, error: null };
          }
          return { data: false, error: null };
        }
        if (fn === 'findeck_reclaim_expired_submission_lease') {
          for (const l of sim.leases.values()) {
            if (
              l.campaign_id === params.p_campaign_id &&
              l.client_idempotency_key === params.p_idempotency_key &&
              l.status === 'reserved' &&
              Number(l.expires_at) <= now
            ) {
              l.status = 'expiring_cleanup';
              if (!l.logical_released) {
                l.logical_released = true;
                sim.decLogical(String(l.campaign_id), Number(l.size_bytes));
              }
              l.cleanup_not_before = Math.max(Number(l.cleanup_not_before ?? 0), now + 900_000);
              sim.enqueueDelete('findeck-submissions', String(l.storage_path), String(l.upload_id), null, Number(l.size_bytes), now + 900_000, now);
              return { data: true, error: null };
            }
          }
          return { data: false, error: null };
        }
        if (fn === 'findeck_reserve_submission_lease') {
          if (sim.writeMode !== 'open') return { data: { ok: false, code: 'WRITES_FROZEN', writeMode: sim.writeMode }, error: null };
          const camp = sim.campaigns.get(String(params.p_campaign_id));
          if (!camp || !camp.enabled || (camp.expires_at && Number(camp.expires_at) <= now)) {
            return { data: { ok: false, code: 'CAMPAIGN_CLOSED' }, error: null };
          }
          const campRequiresCode = camp.require_intake_code !== false;
          if (
            typeof params.p_expected_require_intake_code === 'boolean' &&
            campRequiresCode !== params.p_expected_require_intake_code
          ) {
            return { data: { ok: false, code: 'INTAKE_CODE_ROTATED' }, error: null };
          }
          if (
            campRequiresCode &&
            ((typeof params.p_expected_require_intake_code === 'boolean' && params.p_expected_intake_code_hash == null) ||
              (params.p_expected_intake_code_hash != null && camp.intake_code_hash !== params.p_expected_intake_code_hash))
          ) {
            return { data: { ok: false, code: 'INTAKE_CODE_ROTATED' }, error: null };
          }
          for (const l of sim.leases.values()) {
            if (l.campaign_id === params.p_campaign_id && l.client_idempotency_key === params.p_idempotency_key && l.status === 'reserved') {
              return {
                data: {
                  ok: false,
                  code: 'REQUEST_IN_FLIGHT',
                  existingReceiptHash: l.receipt_token_hash,
                  existingContentSha256: l.content_sha256,
                },
                error: null,
              };
            }
          }
          const size = Number(params.p_size_bytes);
          if ((sim.counters.get('submissions_physical_bytes') ?? 0) + size > Number(params.p_physical_cap_bytes)) {
            return { data: { ok: false, code: 'INBOX_STORAGE_FULL' }, error: null };
          }
          if ((sim.counters.get('submissions_logical_count') ?? 0) + 1 > Number(params.p_global_max_items)) {
            return { data: { ok: false, code: 'INBOX_QUEUE_FULL' }, error: null };
          }
          if (Number(camp.used_items) + 1 > Number(camp.max_items) || Number(camp.used_bytes) + size > Number(camp.quota_bytes)) {
            return { data: { ok: false, code: 'CAMPAIGN_QUOTA_EXCEEDED' }, error: null };
          }
          sim.counters.set('submissions_logical_count', (sim.counters.get('submissions_logical_count') ?? 0) + 1);
          sim.counters.set('submissions_logical_bytes', (sim.counters.get('submissions_logical_bytes') ?? 0) + size);
          sim.counters.set('submissions_physical_bytes', (sim.counters.get('submissions_physical_bytes') ?? 0) + size);
          camp.used_items = Number(camp.used_items) + 1;
          camp.used_bytes = Number(camp.used_bytes) + size;
          sim.leases.set(String(params.p_upload_id), {
            upload_id: String(params.p_upload_id),
            bucket: 'findeck-submissions',
            campaign_id: String(params.p_campaign_id),
            client_idempotency_key: String(params.p_idempotency_key),
            receipt_token_hash: String(params.p_receipt_token_hash),
            content_sha256: String(params.p_content_sha256),
            storage_path: String(params.p_storage_path),
            size_bytes: size,
            status: 'reserved',
            logical_released: false,
            storage_released: false,
            ownership_transferred: false,
            expires_at: now + Number(params.p_ttl_ms),
            cleanup_not_before: null,
            created_at: now,
          });
          return { data: { ok: true, uploadId: params.p_upload_id }, error: null };
        }
        if (fn === 'findeck_abort_submission_lease') {
          const l = sim.leases.get(String(params.p_upload_id));
          if (!l || l.ownership_transferred) return { data: { ok: false, code: 'LEASE_NOT_ABORTABLE' }, error: null };
          if (params.p_is_definite_4xx && l.status === 'reserved') {
            l.status = 'aborted';
            if (!l.logical_released) {
              l.logical_released = true;
              sim.decLogical(String(l.campaign_id), Number(l.size_bytes));
            }
            if (!l.storage_released) {
              l.storage_released = true;
              sim.counters.set('submissions_physical_bytes', Math.max(0, (sim.counters.get('submissions_physical_bytes') ?? 0) - Number(l.size_bytes)));
            }
            return { data: { ok: true, status: 'aborted' }, error: null };
          }
          const nb = now + 900_000;
          if (l.status === 'reserved') {
            l.status = 'expiring_cleanup';
            if (!l.logical_released) {
              l.logical_released = true;
              sim.decLogical(String(l.campaign_id), Number(l.size_bytes));
            }
          }
          l.cleanup_not_before = Math.max(Number(l.cleanup_not_before ?? 0), nb);
          sim.enqueueDelete('findeck-submissions', String(l.storage_path), String(l.upload_id), null, Number(l.size_bytes), nb, now);
          return { data: { ok: true, status: 'expiring_cleanup' }, error: null };
        }
        if (fn === 'findeck_commit_submission') {
          const l = sim.leases.get(String(params.p_upload_id));
          const camp = sim.campaigns.get(String(params.p_campaign_id));
          if (!l || !camp) return { data: { ok: false, code: 'LEASE_NOT_FOUND' }, error: null };
          if (sim.writeMode !== 'open' || l.status !== 'reserved' || Number(l.expires_at) <= now) {
            if (l.status === 'reserved') {
              l.status = 'expiring_cleanup';
              if (!l.logical_released) {
                l.logical_released = true;
                sim.decLogical(String(l.campaign_id), Number(l.size_bytes));
              }
            }
            l.cleanup_not_before = Math.max(Number(l.cleanup_not_before ?? 0), now + 900_000);
            sim.enqueueDelete('findeck-submissions', String(l.storage_path), String(l.upload_id), null, Number(l.size_bytes), now + 900_000, now);
            return { data: { ok: false, code: sim.writeMode !== 'open' ? 'WRITES_FROZEN' : 'LEASE_EXPIRED' }, error: null };
          }
          // Check idempotency conflict vs dedup conflict
          for (const existing of sim.submissions.values()) {
            if (existing.campaign_id === params.p_campaign_id && existing.client_idempotency_key === params.p_idempotency_key) {
              l.status = 'expiring_cleanup';
              if (!l.logical_released) {
                l.logical_released = true;
                sim.decLogical(String(l.campaign_id), Number(l.size_bytes));
              }
              sim.enqueueDelete('findeck-submissions', String(l.storage_path), String(l.upload_id), null, Number(l.size_bytes), now, now);
              return { data: { ok: false, code: 'IDEMPOTENCY_CONFLICT_CHECK', loserStoragePath: l.storage_path, winner: existing }, error: null };
            }
            if (
              camp.dedup_enabled &&
              existing.campaign_id === params.p_campaign_id &&
              existing.dedup_key === params.p_content_sha256 &&
              (existing.status === 'pending' || existing.status === 'approving')
            ) {
              l.status = 'expiring_cleanup';
              if (!l.logical_released) {
                l.logical_released = true;
                sim.decLogical(String(l.campaign_id), Number(l.size_bytes));
              }
              sim.enqueueDelete('findeck-submissions', String(l.storage_path), String(l.upload_id), null, Number(l.size_bytes), now, now);
              return { data: { ok: false, code: 'DUPLICATE_PENDING', loserStoragePath: l.storage_path }, error: null };
            }
          }

          const row = {
            id: String(params.p_submission_id),
            campaign_id: String(params.p_campaign_id),
            client_idempotency_key: String(params.p_idempotency_key),
            dedup_key: camp.dedup_enabled ? String(params.p_content_sha256) : null,
            title: String(params.p_title),
            file_name: String(params.p_file_name),
            format: String(params.p_format),
            parse_status: String(params.p_parse_status),
            indexing_policy: String(params.p_indexing_policy),
            mime_type: String(params.p_mime_type),
            size_bytes: Number(params.p_size_bytes),
            doc_type: String(params.p_doc_type),
            module_tag: String(params.p_module_tag),
            submitter_alias: params.p_submitter_alias,
            submitter_note: params.p_submitter_note,
            content_sha256: String(params.p_content_sha256),
            storage_bucket: 'findeck-submissions',
            storage_path: String(params.p_storage_path),
            receipt_token_hash: String(params.p_receipt_token_hash),
            draft_analysis_json: params.p_draft_analysis_json,
            preview_excerpt: params.p_preview_excerpt,
            status: 'pending',
            approval_op_id: null,
            approval_fencing_token: 0,
            target_material_id: null,
            target_storage_path: null,
            approving_started_at: null,
            quota_released: false,
            storage_released: false,
            review_note: null,
            published_material_id: null,
            created_at: now,
            reviewed_at: null,
            expires_at: Number(params.p_expires_at),
          };
          sim.submissions.set(row.id, row);
          l.status = 'committed';
          l.ownership_transferred = true;
          return { data: { ok: true, submission: row }, error: null };
        }
        if (fn === 'findeck_withdraw_submission_outbox') {
          if (sim.writeMode !== 'open') return { data: { ok: false, code: 'WRITES_FROZEN' }, error: null };
          const s = sim.submissions.get(String(params.p_submission_id));
          if (!s || s.status === 'erased' || s.receipt_token_hash !== params.p_receipt_token_hash) {
            return { data: { ok: false, code: 'NOT_FOUND' }, error: null };
          }
          if (s.status !== 'pending') return { data: { ok: false, code: 'NOT_WITHDRAWABLE' }, error: null };
          s.status = 'withdrawn';
          s.reviewed_at = now;
          if (!s.quota_released) {
            s.quota_released = true;
            sim.decLogical(String(s.campaign_id), Number(s.size_bytes));
          }
          sim.enqueueDelete('findeck-submissions', String(s.storage_path), null, String(s.id), Number(s.size_bytes), now, now);
          return { data: { ok: true, storagePath: s.storage_path, status: 'withdrawn' }, error: null };
        }
        if (fn === 'findeck_begin_submission_approve') {
          if (sim.writeMode !== 'open') return { data: { ok: false, code: 'WRITES_FROZEN' }, error: null };
          const s = sim.submissions.get(String(params.p_submission_id));
          if (!s || s.status === 'erased') return { data: { ok: false, code: 'NOT_FOUND' }, error: null };
          if (s.status === 'approved') return { data: { ok: false, code: 'ALREADY_APPROVED', publishedMaterialId: s.published_material_id }, error: null };
          if (s.status === 'approving') return { data: { ok: false, code: 'APPROVAL_IN_PROGRESS' }, error: null };
          if (s.status !== 'pending') return { data: { ok: false, code: 'INVALID_STATE' }, error: null };
          const matId = String(s.target_material_id ?? params.p_default_material_id);
          const targetPath = `materials/${matId}/${params.p_op_id}-${s.content_sha256}`;
          const nextTok = Number(s.approval_fencing_token) + 1;
          sim.leases.set(String(params.p_op_id), {
            upload_id: String(params.p_op_id),
            bucket: 'findeck-materials',
            storage_path: targetPath,
            content_sha256: s.content_sha256,
            size_bytes: s.size_bytes,
            status: 'reserved',
            logical_released: false,
            storage_released: false,
            ownership_transferred: false,
            expires_at: now + Number(params.p_lease_ttl_ms),
            cleanup_not_before: null,
            created_at: now,
          });
          s.status = 'approving';
          s.approval_op_id = String(params.p_op_id);
          s.approval_fencing_token = nextTok;
          s.target_material_id = matId;
          s.target_storage_path = targetPath;
          s.approving_started_at = now;
          return { data: { ok: true, fencingToken: nextTok, targetMaterialId: matId, targetStoragePath: targetPath, submission: { ...s } }, error: null };
        }
        if (fn === 'findeck_rollback_submission_approve') {
          const s = sim.submissions.get(String(params.p_submission_id));
          if (!s || s.status !== 'approving' || Number(s.approval_fencing_token) !== Number(params.p_fencing_token)) {
            return { data: { ok: false, code: 'FENCING_MISMATCH' }, error: null };
          }
          const l = sim.leases.get(String(s.approval_op_id));
          const nb = params.p_is_definite_4xx ? now : now + 900_000;
          if (l) {
            if (l.status === 'reserved') l.status = 'expiring_cleanup';
            if (!params.p_is_definite_4xx) l.cleanup_not_before = Math.max(Number(l.cleanup_not_before ?? 0), nb);
            sim.enqueueDelete('findeck-materials', String(l.storage_path), String(l.upload_id), null, Number(l.size_bytes), nb, now);
          }
          s.status = 'pending';
          s.approval_fencing_token = Number(s.approval_fencing_token) + 1;
          s.approval_op_id = null;
          s.target_storage_path = null;
          s.approving_started_at = null;
          return { data: { ok: true }, error: null };
        }
        if (fn === 'findeck_commit_submission_approve') {
          const s = sim.submissions.get(String(params.p_submission_id));
          const l = sim.leases.get(String(params.p_op_id));
          const existingMat = Array.from(sim.materials.values()).find(
            (m) => m.storage_path === params.p_target_storage_path || m.source_submission_id === params.p_submission_id
          );
          if (existingMat && existingMat.storage_path === params.p_target_storage_path && l?.status === 'committed') {
            return { data: { ok: true, idempotentReplay: true, material: existingMat, submission: s, oldIsolationPath: s?.storage_path }, error: null };
          }
          if (
            sim.writeMode !== 'open' ||
            !s ||
            s.status !== 'approving' ||
            Number(s.approval_fencing_token) !== Number(params.p_fencing_token) ||
            !l ||
            l.status !== 'reserved' ||
            Number(l.expires_at) <= now ||
            existingMat
          ) {
            if (l && l.status !== 'committed' && !Array.from(sim.materials.values()).some((m) => m.storage_path === params.p_target_storage_path)) {
              if (l.status === 'reserved') l.status = 'expiring_cleanup';
              sim.enqueueDelete('findeck-materials', String(params.p_target_storage_path), String(l.upload_id), null, Number(l.size_bytes), now + 900_000, now);
            }
            return { data: { ok: false, code: 'APPROVE_FENCING_OR_LEASE_MISMATCH' }, error: null };
          }
          l.status = 'committed';
          l.ownership_transferred = true;
          const mat = {
            id: String(params.p_target_material_id),
            title: String(params.p_title),
            file_name: s.file_name,
            format: s.format,
            parse_status: s.parse_status,
            indexing_policy: s.indexing_policy,
            mime_type: s.mime_type,
            size_bytes: s.size_bytes,
            doc_type: String(params.p_doc_type),
            module_tag: String(params.p_module_tag),
            visibility: String(params.p_visibility),
            passcode_hash: params.p_passcode_hash,
            pepper_version: 2,
            content_sha256: s.content_sha256,
            source_submission_id: s.id,
            storage_path: String(params.p_target_storage_path),
            analysis_json: params.p_analysis_json,
            raw_text: String(params.p_raw_text),
            created_at: now,
            updated_at: now,
          };
          sim.materials.set(mat.id, mat);
          const wasReleased = Boolean(s.quota_released);
          s.status = 'approved';
          s.published_material_id = mat.id;
          s.review_note = params.p_review_note;
          s.reviewed_at = now;
          s.quota_released = true;
          if (!wasReleased) sim.decLogical(String(s.campaign_id), Number(s.size_bytes));
          sim.enqueueDelete('findeck-submissions', String(s.storage_path), null, String(s.id), Number(s.size_bytes), now, now);
          return { data: { ok: true, idempotentReplay: false, material: mat, submission: { ...s }, oldIsolationPath: s.storage_path }, error: null };
        }
        if (fn === 'findeck_resolve_or_reject_submission') {
          if (sim.writeMode !== 'open') return { data: { ok: false, code: 'WRITES_FROZEN' }, error: null };
          const s = sim.submissions.get(String(params.p_submission_id));
          if (!s || s.status === 'erased') return { data: { ok: false, code: 'NOT_FOUND' }, error: null };
          if (s.status === 'approving') return { data: { ok: false, code: 'APPROVAL_IN_PROGRESS' }, error: null };
          if (s.status !== 'pending') return { data: { ok: false, code: 'INVALID_STATE' }, error: null };
          s.status = String(params.p_target_status);
          s.review_note = params.p_review_note;
          s.reviewed_at = now;
          if (!s.quota_released) {
            s.quota_released = true;
            sim.decLogical(String(s.campaign_id), Number(s.size_bytes));
          }
          sim.enqueueDelete('findeck-submissions', String(s.storage_path), null, String(s.id), Number(s.size_bytes), now, now);
          return { data: { ok: true, storagePath: s.storage_path, submission: { ...s } }, error: null };
        }
        if (fn === 'findeck_erase_submission_privacy') {
          if (sim.writeMode !== 'open') return { data: { ok: false, code: 'WRITES_FROZEN' }, error: null };
          const s = sim.submissions.get(String(params.p_submission_id));
          if (!s) return { data: { ok: false, code: 'NOT_FOUND' }, error: null };
          if (s.status === 'approving') return { data: { ok: false, code: 'APPROVAL_IN_PROGRESS' }, error: null };
          if (s.status === 'erased') return { data: { ok: true, idempotent: true, status: 'erased', isolationPath: s.storage_released ? null : s.storage_path }, error: null };

          let deletedPubPath: string | null = null;
          if (s.status === 'approved' && s.published_material_id) {
            const pub = sim.materials.get(String(s.published_material_id));
            if (pub) {
              if (!params.p_also_delete_published) {
                return { data: { ok: false, code: 'PUBLISHED_MATERIAL_STILL_EXISTS' }, error: null };
              }
              deletedPubPath = String(pub.storage_path);
              sim.materials.delete(String(s.published_material_id));
              for (const l of sim.leases.values()) {
                if (l.storage_path === deletedPubPath) l.status = 'deleting';
              }
              sim.enqueueDelete('findeck-materials', deletedPubPath, null, null, Number(pub.size_bytes), now, now);
            }
          }
          if (!s.quota_released) {
            s.quota_released = true;
            sim.decLogical(String(s.campaign_id), Number(s.size_bytes));
          }
          let isoPath: string | null = null;
          if (!s.storage_released) {
            isoPath = String(s.storage_path);
            sim.enqueueDelete('findeck-submissions', isoPath, null, String(s.id), Number(s.size_bytes), now, now);
          }
          s.title = '[ERASED]';
          s.file_name = 'erased';
          s.submitter_alias = null;
          s.submitter_note = null;
          s.draft_analysis_json = null;
          s.preview_excerpt = null;
          s.review_note = null;
          s.receipt_token_hash = null;
          s.client_idempotency_key = null;
          s.dedup_key = null;
          s.published_material_id = null;
          s.status = 'erased';
          s.reviewed_at = now;
          s.content_sha256 = null;
          for (const l of sim.leases.values()) {
            if (l.storage_path === isoPath || l.storage_path === s.storage_path) {
              l.client_idempotency_key = null;
              l.receipt_token_hash = null;
              l.content_sha256 = null;
              if (s.storage_released) l.storage_path = `erased/lease/${l.upload_id}`;
            }
          }
          if (s.storage_released) {
            s.storage_path = `erased/${s.id}`;
          }
          return { data: { ok: true, idempotent: false, status: 'erased', isolationPath: isoPath, publishedPath: deletedPubPath }, error: null };
        }
        if (fn === 'findeck_claim_delete_queue') {
          if (sim.writeMode !== 'open' && sim.writeMode !== 'draining') return { data: [], error: null };
          const token = String(params.p_claim_token);
          const out: Array<Record<string, unknown>> = [];
          for (const q of sim.deleteQueue.values()) {
            if (params.p_target_bucket && q.storage_bucket !== params.p_target_bucket) continue;
            if (params.p_target_path && q.storage_path !== params.p_target_path) continue;
            if (Number(q.not_before) > now || Number(q.next_retry_at) > now || Number(q.claim_expires_at) > now) continue;
            if (q.storage_bucket === 'findeck-materials') {
              if (Array.from(sim.materials.values()).some((m) => m.storage_path === q.storage_path)) {
                sim.deleteQueue.delete(Number(q.id));
                continue;
              }
            } else {
              if (Array.from(sim.submissions.values()).some((s) => s.storage_path === q.storage_path && (s.status === 'pending' || s.status === 'approving'))) {
                continue;
              }
            }
            for (const l of sim.leases.values()) {
              if (l.storage_path === q.storage_path && l.status === 'expiring_cleanup') l.status = 'deleting';
            }
            q.claim_token = token;
            q.claim_expires_at = now + 30_000;
            out.push({
              qid: q.id,
              storage_bucket: q.storage_bucket,
              storage_path: q.storage_path,
              queue_version: q.queue_version,
              claim_token: token,
            });
            if (out.length >= Number(params.p_limit ?? 10)) break;
          }
          return { data: out, error: null };
        }
        if (fn === 'findeck_confirm_delete_queue') {
          const q = sim.deleteQueue.get(Number(params.p_qid));
          if (!q || Number(q.queue_version) !== Number(params.p_claimed_version) || q.claim_token !== params.p_claim_token || Number(q.not_before) > now) {
            return { data: { ok: false, code: 'FENCING_MISMATCH_NOOP' }, error: null };
          }
          sim.deleteQueue.delete(Number(params.p_qid));
          let released = 0;
          if (q.storage_bucket === 'findeck-submissions') {
            const sub = Array.from(sim.submissions.values()).find((s) => s.id === q.submission_id || s.storage_path === q.storage_path);
            const lease = Array.from(sim.leases.values()).find((l) => l.storage_path === q.storage_path);
            if (sub && !sub.storage_released) {
              sub.storage_released = true;
              released = Number(sub.size_bytes);
              if (sub.status === 'erased') {
                sub.content_sha256 = null;
                sub.storage_path = `erased/${sub.id}`;
              }
            } else if (!sub && lease && !lease.ownership_transferred && !lease.storage_released) {
              released = Number(lease.size_bytes);
            }
            if (lease) {
              lease.storage_released = true;
              if (lease.status === 'expiring_cleanup' || lease.status === 'deleting') lease.status = 'aborted';
            }
            if (released > 0) {
              sim.counters.set('submissions_physical_bytes', Math.max(0, (sim.counters.get('submissions_physical_bytes') ?? 0) - released));
            }
          } else {
            // Formal bucket NEVER decrements submissions_physical_bytes
            const lease = Array.from(sim.leases.values()).find((l) => l.storage_path === q.storage_path);
            if (lease && (lease.status === 'expiring_cleanup' || lease.status === 'deleting')) {
              lease.status = 'aborted';
              lease.storage_released = true;
            }
          }
          return { data: { ok: true, releasedPhysicalBytes: released }, error: null };
        }
        if (fn === 'findeck_sweep_maintenance') {
          let recoveredReset = 0;
          for (const s of sim.submissions.values()) {
            if (s.status === 'approving' && s.approving_started_at && now - Number(s.approving_started_at) > 300_000) {
              const hasMat = Array.from(sim.materials.values()).some((m) => m.source_submission_id === s.id);
              if (!hasMat) {
                s.status = 'pending';
                s.approval_fencing_token = Number(s.approval_fencing_token) + 1;
                if (s.target_storage_path) {
                  sim.enqueueDelete('findeck-materials', String(s.target_storage_path), String(s.approval_op_id), null, Number(s.size_bytes), now + 900_000, now);
                }
                s.approval_op_id = null;
                s.target_storage_path = null;
                s.approving_started_at = null;
                recoveredReset += 1;
              }
            }
          }
          return { data: { ok: true, recoveredReset }, error: null };
        }
        if (fn === 'findeck_create_campaign_guarded') {
          if (sim.writeMode !== 'open') return { data: { ok: false, code: 'WRITES_FROZEN', writeMode: sim.writeMode }, error: null };
          for (const c of sim.campaigns.values()) {
            if (c.slug === params.p_slug) return { data: { ok: false, code: 'SLUG_CONFLICT' }, error: null };
          }
          const requireCode = params.p_require_intake_code !== false;
          const codeHash = requireCode ? String(params.p_intake_code_hash ?? '').trim() || null : null;
          if (requireCode && !codeHash) {
            return { data: { ok: false, code: 'INTAKE_CODE_REQUIRED' }, error: null };
          }
          const row = {
            id: String(params.p_id),
            slug: String(params.p_slug),
            title: String(params.p_title),
            description: String(params.p_description ?? ''),
            require_intake_code: requireCode,
            intake_code_hash: codeHash,
            enabled: true,
            dedup_enabled: params.p_dedup_enabled !== false,
            expires_at: params.p_expires_at ?? null,
            max_file_bytes: Number(params.p_max_file_bytes),
            ip_hourly_limit: Number(params.p_ip_hourly_limit),
            quota_bytes: Number(params.p_quota_bytes),
            used_bytes: 0,
            max_items: Number(params.p_max_items),
            used_items: 0,
            allowed_formats: params.p_allowed_formats,
            default_doc_type: String(params.p_default_doc_type ?? 'general'),
            created_at: now,
            updated_at: now,
          };
          sim.campaigns.set(row.id, row);
          return { data: { ok: true, campaign: { ...row } }, error: null };
        }
        if (fn === 'findeck_patch_campaign_guarded') {
          if (sim.writeMode !== 'open') return { data: { ok: false, code: 'WRITES_FROZEN', writeMode: sim.writeMode }, error: null };
          const cur = sim.campaigns.get(String(params.p_campaign_id));
          if (!cur) return { data: { ok: false, code: 'NOT_FOUND' }, error: null };
          const curRequire = cur.require_intake_code !== false;
          const nextRequire =
            typeof params.p_require_intake_code === 'boolean'
              ? params.p_require_intake_code
              : curRequire;
          let nextHash: string | null = null;
          if (nextRequire) {
            const supplied = typeof params.p_intake_code_hash === 'string' ? params.p_intake_code_hash.trim() : '';
            nextHash = supplied || (typeof cur.intake_code_hash === 'string' ? cur.intake_code_hash : null);
            if (!nextHash) {
              return { data: { ok: false, code: 'INTAKE_CODE_REQUIRED' }, error: null };
            }
          }
          if (params.p_title != null) cur.title = params.p_title;
          if (params.p_description != null) cur.description = params.p_description;
          if (params.p_enabled != null) cur.enabled = params.p_enabled;
          if (params.p_dedup_enabled != null) cur.dedup_enabled = params.p_dedup_enabled;
          cur.require_intake_code = nextRequire;
          cur.intake_code_hash = nextHash;
          if (params.p_set_expires_at) cur.expires_at = params.p_expires_at ?? null;
          if (params.p_max_file_bytes != null) cur.max_file_bytes = params.p_max_file_bytes;
          if (params.p_ip_hourly_limit != null) {
            cur.ip_hourly_limit = !nextRequire
              ? Math.min(Number(params.p_ip_hourly_limit), 60)
              : Number(params.p_ip_hourly_limit);
          } else if (curRequire && !nextRequire) {
            cur.ip_hourly_limit = Math.min(Number(cur.ip_hourly_limit ?? 60), 10);
          } else if (!nextRequire) {
            cur.ip_hourly_limit = Math.min(Number(cur.ip_hourly_limit ?? 10), 60);
          }
          if (params.p_quota_bytes != null) cur.quota_bytes = params.p_quota_bytes;
          if (params.p_max_items != null) cur.max_items = params.p_max_items;
          if (params.p_allowed_formats != null) cur.allowed_formats = params.p_allowed_formats;
          if (params.p_default_doc_type != null) cur.default_doc_type = params.p_default_doc_type;
          cur.updated_at = now;
          return { data: { ok: true, campaign: { ...cur } }, error: null };
        }
        if (fn === 'findeck_delete_campaign_guarded') {
          if (sim.writeMode !== 'open') return { data: { ok: false, code: 'WRITES_FROZEN', writeMode: sim.writeMode }, error: null };
          const cid = String(params.p_campaign_id);
          if (!sim.campaigns.has(cid)) return { data: { ok: false, code: 'NOT_FOUND' }, error: null };
          const hasRef = Array.from(sim.submissions.values()).some((s) => s.campaign_id === cid);
          if (hasRef) return { data: { ok: false, code: 'CAMPAIGN_IN_USE' }, error: null };
          sim.campaigns.delete(cid);
          return { data: { ok: true }, error: null };
        }
        if (fn === 'findeck_recalibrate_physical_counter') {
          if (sim.writeMode !== 'frozen') {
            return { data: { ok: false, code: 'REQUIRES_FROZEN_WRITE_MODE', writeMode: sim.writeMode }, error: null };
          }
          const reservedCnt = Array.from(sim.leases.values()).filter((l) => l.status === 'reserved').length;
          const approvingCnt = Array.from(sim.submissions.values()).filter((s) => s.status === 'approving').length;
          const pendingQ = sim.deleteQueue.size;
          if (reservedCnt > 0 || approvingCnt > 0 || pendingQ > 0) {
            return { data: { ok: false, code: 'NOT_DRAINED', reservedLeases: reservedCnt, approvingSubmissions: approvingCnt, pendingDeleteQueue: pendingQ }, error: null };
          }
          const nextVal = Math.max(0, Number(params.p_bucket_observed_bytes ?? 0));
          sim.counters.set('submissions_physical_bytes', nextVal);
          return { data: { ok: true, recalibratedPhysicalBytes: nextVal }, error: null };
        }
        return { data: null, error: { message: `Unhandled RPC ${fn}` } };
      },
      from: (table: string) => {
        const getMap = () => {
          if (table === 'findeck_intake_campaigns') return sim.campaigns;
          if (table === 'findeck_submissions') return sim.submissions;
          if (table === 'findeck_materials') return sim.materials;
          if (table === 'upload_staging_leases') return sim.leases;
          return null;
        };
        return {
          insert: (row: Record<string, unknown>) => ({
            select: () => ({
              single: async () => {
                const map = getMap();
                if (!map) return { data: null, error: { message: 'bad table' } };
                if (table === 'findeck_intake_campaigns') {
                  for (const c of map.values()) {
                    if (c.slug === row.slug) return { data: null, error: { message: 'duplicate slug' } };
                  }
                }
                map.set(String(row.id), { ...row });
                return { data: { ...row }, error: null };
              },
            }),
          }),
          update: (fields: Record<string, unknown>) => ({
            eq: (_col: string, val: string) => ({
              select: () => ({
                maybeSingle: async () => {
                  const map = getMap();
                  const cur = map?.get(val);
                  if (!cur || !map) return { data: null, error: null };
                  const next = { ...cur, ...fields };
                  map.set(val, next);
                  return { data: { ...next }, error: null };
                },
              }),
            }),
          }),
          delete: () => ({
            eq: async (col: string, val: string) => {
              if (table === 'findeck_auth_attempts' && col === 'key_hash') {
                sim.rateLimits.delete(val);
                return { error: null };
              }
              if (table === 'findeck_intake_campaigns') {
                const hasRef = Array.from(sim.submissions.values()).some((s) => s.campaign_id === val);
                if (hasRef) return { error: { message: 'ON DELETE RESTRICT' } };
                sim.campaigns.delete(val);
                return { error: null };
              }
              return { error: null };
            },
            in: async (col: string, vals: string[]) => {
              if (table === 'findeck_auth_attempts' && col === 'scope') {
                const set = new Set(vals);
                for (const [k, v] of sim.rateLimits.entries()) {
                  if (v.scope && set.has(v.scope)) sim.rateLimits.delete(k);
                }
              }
              return { error: null };
            },
            neq: async () => {
              if (table === 'findeck_auth_attempts') sim.rateLimits.clear();
              return { error: null };
            },
          }),
          select: (_cols?: string, opts?: { count?: string; head?: boolean }) => {
            const filters: Array<[string, string, unknown]> = [];
            let orExpr = '';
            let lim = 100;
            const chain = {
              eq: (c: string, v: unknown) => {
                filters.push(['eq', c, v]);
                return chain;
              },
              lt: (c: string, v: unknown) => {
                filters.push(['lt', c, v]);
                return chain;
              },
              or: (expr: string) => {
                orExpr = expr;
                return chain;
              },
              order: () => chain,
              limit: (n: number) => {
                lim = n;
                return chain;
              },
              then: (resolve: (val: unknown) => void) => {
                if (table === 'system_counters') {
                  const rows = Array.from(sim.counters.entries()).map(([key, val]) => ({ key, val }));
                  resolve({ data: rows, error: null });
                  return;
                }
                if (table === 'storage_delete_queue' && opts?.head) {
                  resolve({ count: sim.deleteQueue.size, error: null });
                  return;
                }
                const map = getMap();
                let rows = map ? Array.from(map.values()) : [];
                for (const [op, c, v] of filters) {
                  if (op === 'eq') rows = rows.filter((r) => r[c] === v);
                  if (op === 'lt') rows = rows.filter((r) => Number(r[c]) < Number(v));
                }
                if (orExpr) {
                  const m = /^expires_at\.is\.null,expires_at\.gt\.(\d+)$/.exec(orExpr.trim());
                  if (m) {
                    const cutoff = Number(m[1]);
                    rows = rows.filter((r) => r.expires_at == null || Number(r.expires_at) > cutoff);
                  }
                }
                rows.sort((a, b) => Number(b.created_at ?? 0) - Number(a.created_at ?? 0));
                resolve({ data: rows.slice(0, lim).map((r) => ({ ...r })), error: null });
              },
              maybeSingle: async () => {
                if (table === 'findeck_auth_attempts') {
                  const keyFilter = filters.find((f) => f[1] === 'key_hash');
                  if (keyFilter) {
                    const rl = sim.rateLimits.get(String(keyFilter[2]));
                    return { data: rl ? { locked_until: rl.lockedUntil, scope: rl.scope } : null, error: null };
                  }
                }
                const map = getMap();
                let rows = map ? Array.from(map.values()) : [];
                for (const [op, c, v] of filters) {
                  if (op === 'eq') rows = rows.filter((r) => r[c] === v);
                }
                return { data: rows[0] ? { ...rows[0] } : null, error: null };
              },
            };
            return chain;
          },
        };
      },
      storage: {
        from: (bucket: string) => ({
          upload: async (storagePath: string, bytes: Uint8Array) => {
            if (sim.failNextStorageUpload === 'timeout') {
              sim.failNextStorageUpload = null;
              throw new Error('TIMEOUT');
            }
            if (sim.failNextStorageUpload) {
              const e = sim.failNextStorageUpload;
              sim.failNextStorageUpload = null;
              return { error: e };
            }
            sim.storage.set(`${bucket}:${storagePath}`, new Uint8Array(bytes));
            return { error: null };
          },
          download: async (storagePath: string) => {
            sim.downloadCount += 1;
            const bytes = sim.storage.get(`${bucket}:${storagePath}`);
            if (!bytes) return { data: null, error: { statusCode: 404 } };
            return { data: new Blob([new Uint8Array(bytes)]), error: null };
          },
          copy: async (srcPath: string, dstPath: string, opts?: { destinationBucket?: string }) => {
            const bytes = sim.storage.get(`${bucket}:${srcPath}`);
            if (!bytes) return { error: { statusCode: 404, message: 'Source missing' } };
            const dstBucket = opts?.destinationBucket ?? bucket;
            sim.storage.set(`${dstBucket}:${dstPath}`, new Uint8Array(bytes));
            sim.nativeCopyCount += 1;
            return { error: null };
          },
          remove: async (paths: string[]) => {
            if (sim.bumpQueueVersionOnNextRemove) {
              sim.bumpQueueVersionOnNextRemove = false;
              for (const q of sim.deleteQueue.values()) {
                if (q.storage_bucket === bucket && paths.includes(String(q.storage_path))) {
                  q.queue_version = Number(q.queue_version) + 1;
                }
              }
            }
            for (const p of paths) sim.storage.delete(`${bucket}:${p}`);
            return { error: null };
          },
        }),
      },
    };
  }
}

describe('Wave 1A-Inbox Quarantine Submission Airlock & Fault-Injection Suite', () => {
  it('enforces RLS, REVOKE ALL, ON DELETE RESTRICT, and REVOKE EXECUTE FROM PUBLIC/anon/authenticated on every Wave 1A-Inbox table & RPC in schema.sql', () => {
    const sql = fs.readFileSync(path.join(ROOT_DIR, 'cloud', 'supabase', 'schema.sql'), 'utf8');
    expect(sql).toContain('findeck-submissions');
    expect(sql).toContain('on delete restrict');
    expect(sql).toContain('alter table public.findeck_intake_campaigns force row level security;');
    expect(sql).toContain('alter table public.findeck_submissions force row level security;');
    expect(sql).toContain('revoke all on table public.findeck_intake_campaigns from public, anon, authenticated;');
    expect(sql).toContain('revoke all on table public.findeck_submissions from public, anon, authenticated;');
    expect(sql).toContain('idx_submissions_dedup_pending');
    expect(sql).toContain('idx_submissions_idempotency');
    expect(sql).toContain('idx_submissions_erased_gc');
    expect(sql).toContain('chk_campaigns_intake_code_consistency');
    expect(sql).toContain('idx_campaigns_open_public');

    const inboxRpcs = [
      'findeck_reclaim_expired_submission_lease',
      'findeck_reserve_submission_lease',
      'findeck_abort_submission_lease',
      'findeck_commit_submission',
      'findeck_withdraw_submission_outbox',
      'findeck_begin_submission_approve',
      'findeck_rollback_submission_approve',
      'findeck_commit_submission_approve',
      'findeck_resolve_or_reject_submission',
      'findeck_erase_submission_privacy',
      'findeck_sweep_maintenance',
      'findeck_recalibrate_physical_counter',
      'findeck_create_campaign_guarded',
      'findeck_patch_campaign_guarded',
      'findeck_delete_campaign_guarded',
    ];
    for (const fn of inboxRpcs) {
      expect(sql).toMatch(new RegExp(`revoke execute on function public\\.${fn}\\([^)]*\\) from public, anon, authenticated;`));
      expect(sql).toMatch(new RegExp(`grant execute on function public\\.${fn}\\([^)]*\\) to service_role;`));
    }
    // Single canonical definitions (no duplicate create-or-replace copies in schema.sql)
    expect((sql.match(/create or replace function public\.findeck_claim_delete_queue\(/g) ?? []).length).toBe(1);
    expect((sql.match(/create or replace function public\.findeck_confirm_delete_queue\(/g) ?? []).length).toBe(1);
    // Regression guard against Postgres 42702 ambiguous OUT variable `upload_id` inside findeck_claim_delete_queue
    const claimBodyMatch = /create or replace function public\.findeck_claim_delete_queue[\s\S]*?\$\$;/.exec(sql);
    expect(claimBodyMatch).toBeTruthy();
    expect(claimBodyMatch![0]).not.toMatch(/\bwhere\s+upload_id\s*=/i);
  });

  it('verifies zero-DOM submissionProtocol helpers, query parsing, key rotation, and webhook allowlist', () => {
    expect(parseSubmitSlugFromQuery('?foo=1&submit=Fall-2026&bar=2')).toBe('fall-2026');
    expect(parseSubmitSlugFromQuery('?submit=../evil')).toBeNull();
    expect(isWeakIntakeCode('12345678')).toBe(true);
    expect(isWeakIntakeCode('aaaaaaaa')).toBe(true);
    const strong = generateStrongIntakeCode(10);
    expect(strong.length).toBe(10);
    expect(isWeakIntakeCode(strong)).toBe(false);
    expect(generateRandomCampaignSlug('course')).toMatch(/^course-[0-9a-f]{8}$/);

    const k1 = rotateKeysOnFileChange(null, 'a.md', 100, 'a'.repeat(64), 'box-a');
    const k1Same = rotateKeysOnFileChange(k1, 'a.md', 100, 'a'.repeat(64), 'box-a');
    const k2Changed = rotateKeysOnFileChange(k1, 'b.md', 100, 'b'.repeat(64), 'box-a');
    const k3OtherCamp = rotateKeysOnFileChange(k1, 'a.md', 100, 'a'.repeat(64), 'box-b');
    expect(k1Same.idempotencyKey).toBe(k1.idempotencyKey);
    expect(k2Changed.idempotencyKey).not.toBe(k1.idempotencyKey);
    expect(k2Changed.receiptToken).not.toBe(k1.receiptToken);
    expect(k3OtherCamp.idempotencyKey).not.toBe(k1.idempotencyKey);
    expect(k3OtherCamp.receiptToken).not.toBe(k1.receiptToken);

    // Prototype pollution guard in receipt book
    const parsedBook = parseLocalReceiptBook(
      `[{"__proto__":{"polluted":true},"submissionId":"sub_bad","receiptToken":"${'a'.repeat(64)}"},{"submissionId":"sub_ok","campaignSlug":"box-1","receiptToken":"${'b'.repeat(64)}","idempotencyKey":"${generateIdempotencyKey()}","fileName":"ok.md","title":"OK","contentSha256":"${'c'.repeat(64)}","submittedAt":1,"expiresAt":2}]`
    );
    expect(parsedBook).toHaveLength(1);
    expect(parsedBook[0].submissionId).toBe('sub_ok');
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(parseLocalReceiptBook(serializeLocalReceiptBook(parsedBook))).toHaveLength(1);

    // Official webhook host allowlist (zero arbitrary URL SSRF)
    expect(isAllowedSubmissionWebhookUrl('https://open.feishu.cn/open-apis/bot/v2/hook/abc')).toBe(true);
    expect(isAllowedSubmissionWebhookUrl('https://evil.example.com/hook')).toBe(false);
    expect(isAllowedSubmissionWebhookUrl('http://open.feishu.cn/hook')).toBe(false);
  });

  it('exercises full Wave 1A-Inbox E2E + fault injection: mandatory SHA-256 idempotency, post-close receipt recovery, expired lease reclaim, approve fencing + trusted raw_text, full-state approved privacy erasure, and dual-ledger bucket isolation', async () => {
    const sim = new Wave1AInboxSimulator();
    let clock = 1_760_000_000_000;
    const envMap = new Map<string, string>([
      ['SUPABASE_URL', 'https://demo.supabase.co'],
      ['SUPABASE_SERVICE_ROLE_KEY', 'service-role-key'],
      ['FINDECK_ADMIN_SECRET', 'admin-super-secret-1234'],
      ['FINDECK_PASSCODE_PEPPER', 'dedicated-pepper-16plus-chars'],
      ['FINDECK_CRON_SECRET', 'cron-secret-at-least-24-chars-long'],
    ]);
    const handler = createFinDeckHandler({
      env: { get: (k) => envMap.get(k) },
      createClient: () => sim.createClient(),
      nowFn: () => clock,
      inboxRouteHandler: handleInboxRoutes,
      inboxEnabled: true,
    });

    const adminToken = 'admin-super-secret-1234';
    const base = 'https://demo.supabase.co/functions/v1/findeck-materials';

    // 1. /health reports 1a-inbox + inboxEnabled: true
    const health = await (await handler(new Request(`${base}/health`))).json() as { schemaVersion: string; inboxEnabled: boolean };
    expect(health.schemaVersion).toBe('1a-inbox');
    expect(health.inboxEnabled).toBe(true);

    // 2. Admin creates campaign with weak code rejected, strong code accepted
    const weakRes = await handler(
      new Request(`${base}/admin/campaigns`, {
        method: 'POST',
        headers: { 'x-admin-token': adminToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug: 'fall-2026', title: 'Fall Notes', intakeCode: '12345678' }),
      })
    );
    expect(weakRes.status).toBe(400);

    const campRes = await handler(
      new Request(`${base}/admin/campaigns`, {
        method: 'POST',
        headers: { 'x-admin-token': adminToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug: 'fall-2026', title: 'Fall Notes', intakeCode: 'K7M9P2X4Q8' }),
      })
    );
    expect(campRes.status).toBe(201);
    const { campaign } = (await campRes.json()) as { campaign: { id: string; slug: string } };

    // 3. Submitter uploads markdown with mandatory SHA-256 + receiptToken + idempotencyKey
    const payloadBytes = new TextEncoder().encode('# Chapter 1\nCore theorem: Put-Call Parity.');
    const sha = await sha256Hex(payloadBytes);
    const receiptToken = generateReceiptToken();
    const idemKey = generateIdempotencyKey();

    const subReq1 = buildSubmissionMultipart(
      `${base}/campaigns/fall-2026/submissions`,
      {
        title: 'Chapter 1 Notes',
        fileName: 'ch1.md',
        format: 'md',
        docType: 'course',
        moduleTag: 'm4',
        submitterAlias: 'Alice',
        draftAnalysis: { docType: 'course', summary: 'Client draft summary' },
      },
      'ch1.md',
      payloadBytes,
      {
        'x-intake-code': 'K7M9P2X4Q8',
        'x-receipt-token': receiptToken,
        'x-idempotency-key': idemKey,
        'x-content-sha256': sha,
      }
    );
    const subRes1 = await handler(subReq1);
    expect(subRes1.status).toBe(201);
    const subJson1 = (await subRes1.json()) as { submissionId: string; idempotentReplay: boolean };
    expect(subJson1.idempotentReplay).toBe(false);
    expect(sim.counters.get('submissions_logical_count')).toBe(1);
    expect(sim.counters.get('submissions_physical_bytes')).toBe(payloadBytes.byteLength);

    // 4. Same idempotencyKey + same SHA-256 replays 200 idempotently; different SHA-256 rejects 409 IDEMPOTENCY_PAYLOAD_MISMATCH!
    const replaySame = await handler(
      buildSubmissionMultipart(
        `${base}/campaigns/fall-2026/submissions`,
        { title: 'Chapter 1 Notes', fileName: 'ch1.md', format: 'md' },
        'ch1.md',
        payloadBytes,
        {
          'x-intake-code': 'K7M9P2X4Q8',
          'x-receipt-token': receiptToken,
          'x-idempotency-key': idemKey,
          'x-content-sha256': sha,
        }
      )
    );
    expect(replaySame.status).toBe(200);
    expect(((await replaySame.json()) as { idempotentReplay: boolean }).idempotentReplay).toBe(true);

    const otherBytes = new TextEncoder().encode('# Different file');
    const otherSha = await sha256Hex(otherBytes);
    const replayMismatch = await handler(
      buildSubmissionMultipart(
        `${base}/campaigns/fall-2026/submissions`,
        { title: 'Different', fileName: 'diff.md', format: 'md' },
        'diff.md',
        otherBytes,
        {
          'x-intake-code': 'K7M9P2X4Q8',
          'x-receipt-token': receiptToken,
          'x-idempotency-key': idemKey,
          'x-content-sha256': otherSha,
        }
      )
    );
    expect(replayMismatch.status).toBe(409);
    expect(((await replayMismatch.json()) as { code: string }).code).toBe('IDEMPOTENCY_PAYLOAD_MISMATCH');

    // 5. Close campaign -> post-close receipt recovery STILL succeeds!
    await handler(
      new Request(`${base}/admin/campaigns/${campaign.id}`, {
        method: 'PATCH',
        headers: { 'x-admin-token': adminToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: false }),
      })
    );
    const recRes = await handler(
      new Request(`${base}/campaigns/fall-2026/submissions/by-idempotency/${idemKey}`, {
        headers: { 'x-receipt-token': receiptToken },
      })
    );
    expect(recRes.status).toBe(200);
    expect(((await recRes.json()) as { submissionId: string }).submissionId).toBe(subJson1.submissionId);

    // 6. Admin download enforces octet-stream + attachment + frame-ancestors 'none'
    const adminDl = await handler(
      new Request(`${base}/admin/submissions/${subJson1.submissionId}/file`, {
        headers: { 'x-admin-token': adminToken },
      })
    );
    expect(adminDl.status).toBe(200);
    expect(adminDl.headers.get('Content-Type')).toBe('application/octet-stream');
    expect(adminDl.headers.get('Content-Security-Policy')).toContain("frame-ancestors 'none'");

    // 7. Admin approves -> server re-extracts trusted raw_text, publishes to formal bucket, cleans isolation key & decrements physical bytes to 0!
    const appRes = await handler(
      new Request(`${base}/admin/submissions/${subJson1.submissionId}/approve`, {
        method: 'POST',
        headers: { 'x-admin-token': adminToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({ visibility: 'public', reviewNote: 'Verified clean' }),
      })
    );
    expect(appRes.status).toBe(200);
    const appJson = (await appRes.json()) as {
      material: { id: string; rawText: string };
      isolationCleanupOk: boolean;
    };
    expect(appJson.material.rawText).toContain('Put-Call Parity');
    expect(appJson.isolationCleanupOk).toBe(true);
    expect(sim.counters.get('submissions_logical_count')).toBe(0);
    expect(sim.counters.get('submissions_physical_bytes')).toBe(0);

    // 8. Submitter status check sees approved + live public publishedMaterialId
    const statRes = await handler(
      new Request(`${base}/submissions/${subJson1.submissionId}/status`, {
        headers: { 'x-receipt-token': receiptToken },
      })
    );
    expect(statRes.status).toBe(200);
    expect(((await statRes.json()) as { publishedMaterialId: string | null }).publishedMaterialId).toBe(appJson.material.id);

    // 9. Full-state privacy erasure on approved: blocks without ?alsoDeletePublished=true (409), succeeds with ?alsoDeletePublished=true (200) and scrubs content_sha256 & storage_path immediately!
    const blockedErase = await handler(
      new Request(`${base}/admin/submissions/${subJson1.submissionId}`, {
        method: 'DELETE',
        headers: { 'x-admin-token': adminToken },
      })
    );
    expect(blockedErase.status).toBe(409);
    expect(((await blockedErase.json()) as { code: string }).code).toBe('PUBLISHED_MATERIAL_STILL_EXISTS');

    const fullErase = await handler(
      new Request(`${base}/admin/submissions/${subJson1.submissionId}?alsoDeletePublished=true`, {
        method: 'DELETE',
        headers: { 'x-admin-token': adminToken },
      })
    );
    expect(fullErase.status).toBe(200);
    expect(sim.materials.size).toBe(0);
    const erasedSub = sim.submissions.get(subJson1.submissionId)!;
    expect(erasedSub.status).toBe('erased');
    expect(erasedSub.title).toBe('[ERASED]');
    expect(erasedSub.content_sha256).toBeNull();
    expect(erasedSub.storage_path).toBe(`erased/${subJson1.submissionId}`);
    // Erased submission returns 404 on public status check
    const postEraseStatus = await handler(
      new Request(`${base}/submissions/${subJson1.submissionId}/status`, {
        headers: { 'x-receipt-token': receiptToken },
      })
    );
    expect(postEraseStatus.status).toBe(404);

    // 10. Reopen campaign + test expired reserved lease in-place reclamation (no Cron needed) + Cron sweep
    await handler(
      new Request(`${base}/admin/campaigns/${campaign.id}`, {
        method: 'PATCH',
        headers: { 'x-admin-token': adminToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: true }),
      })
    );
    const stuckIdem = generateIdempotencyKey();
    const stuckTok = generateReceiptToken();
    sim.leases.set('up_expired', {
      upload_id: 'up_expired',
      bucket: 'findeck-submissions',
      campaign_id: campaign.id,
      client_idempotency_key: stuckIdem,
      receipt_token_hash: 'stale',
      content_sha256: otherSha,
      storage_path: `submissions/${campaign.id}/up_expired-${otherSha}`,
      size_bytes: otherBytes.byteLength,
      status: 'reserved',
      logical_released: false,
      storage_released: false,
      ownership_transferred: false,
      expires_at: clock - 10_000, // already expired!
      cleanup_not_before: null,
      created_at: clock - 400_000,
    });
    sim.counters.set('submissions_logical_count', 1);
    sim.counters.set('submissions_logical_bytes', otherBytes.byteLength);
    sim.counters.set('submissions_physical_bytes', otherBytes.byteLength);

    const retryAfterExpire = await handler(
      buildSubmissionMultipart(
        `${base}/campaigns/fall-2026/submissions`,
        { title: 'Recovered After Expire', fileName: 'rec.md', format: 'md' },
        'rec.md',
        otherBytes,
        {
          'x-intake-code': 'K7M9P2X4Q8',
          'x-receipt-token': stuckTok,
          'x-idempotency-key': stuckIdem,
          'x-content-sha256': otherSha,
        }
      )
    );
    expect(retryAfterExpire.status).toBe(201);
    expect(sim.leases.get('up_expired')?.status).toBe('expiring_cleanup');

    // Cron sweep works with x-cron-secret >= 24
    const cronRes = await handler(
      new Request(`${base}/admin/submissions/sweep`, {
        method: 'POST',
        headers: { 'x-cron-secret': 'cron-secret-at-least-24-chars-long' },
      })
    );
    expect(cronRes.status).toBe(200);
    clock += 1000;
  });

  it('runs complete zero-cloud LocalIndexedDBSubmissionsAdapter + SupabaseSubmissionsAdapter contract parity', async () => {
    const localMats = new MemoryMaterialsAdapter();
    const localInbox = new LocalIndexedDBSubmissionsAdapter(localMats);
    const camp = await localInbox.createCampaign({
      slug: 'offline-demo',
      title: 'Offline Demo Box',
      intakeCode: 'D3M0C0D399',
    });
    const bytes = new TextEncoder().encode('# Demo\nOffline test');
    const sha = await computeBytesSha256Hex(bytes);
    const tok = generateReceiptToken();
    const idem = generateIdempotencyKey();

    const receipt = await localInbox.submitMaterial({
      campaignSlug: camp.slug,
      intakeCode: 'D3M0C0D399',
      receiptToken: tok,
      idempotencyKey: idem,
      contentSha256: sha,
      title: 'Offline Note',
      fileName: 'note.md',
      format: 'md',
      docType: 'general',
      moduleTag: 'general',
      bytes,
    });
    expect(receipt.status).toBe('pending');
    const approved = await localInbox.approveSubmission(receipt.submissionId, { visibility: 'public' });
    expect(approved.ok).toBe(true);
    expect((await localMats.listMaterials()).length).toBe(1);

    // Also verify SupabaseSubmissionsAdapter round-trip against live handler
    const sim = new Wave1AInboxSimulator();
    const envMap = new Map<string, string>([
      ['SUPABASE_URL', 'https://demo.supabase.co'],
      ['SUPABASE_SERVICE_ROLE_KEY', 'service-role-key'],
      ['FINDECK_ADMIN_SECRET', 'admin-super-secret-1234'],
      ['FINDECK_PASSCODE_PEPPER', 'dedicated-pepper-16plus-chars'],
    ]);
    const handler = createFinDeckHandler({
      env: { get: (k) => envMap.get(k) },
      createClient: () => sim.createClient(),
      inboxRouteHandler: handleInboxRoutes,
      inboxEnabled: true,
    });
    const cloudInbox = new SupabaseSubmissionsAdapter(
      { supabaseUrl: 'https://demo.supabase.co', supabaseAnonKey: 'anon-pub', functionName: 'findeck-materials' },
      (input, init) => handler(new Request(String(input), init))
    );
    const cloudCamp = await cloudInbox.createCampaign(
      { slug: 'cloud-box', title: 'Cloud Box', intakeCode: 'X8V4N2K9Q3' },
      'admin-super-secret-1234'
    );
    expect(cloudCamp.slug).toBe('cloud-box');
    const pubCamp = await cloudInbox.getPublicCampaign('cloud-box');
    expect(pubCamp?.title).toBe('Cloud Box');
  });

  it('enforces wrong-code lockout without false positives, scoped unlock-ratelimit, body-slot saturation, write_mode fences, DUPLICATE_PENDING cleanup, submitter withdraw, queue_version fencing, zombie approving recovery, and native PDF copy', async () => {
    const sim = new Wave1AInboxSimulator();
    let clock = 1_760_100_000_000;
    const envMap = new Map<string, string>([
      ['SUPABASE_URL', 'https://demo.supabase.co'],
      ['SUPABASE_SERVICE_ROLE_KEY', 'service-role-key'],
      ['FINDECK_ADMIN_SECRET', 'admin-super-secret-1234'],
      ['FINDECK_PASSCODE_PEPPER', 'dedicated-pepper-16plus-chars'],
      ['FINDECK_INBOX_MAX_CONCURRENT_SLOTS', '2'],
    ]);
    const handler = createFinDeckHandler({
      env: { get: (k) => envMap.get(k) },
      createClient: () => sim.createClient(),
      nowFn: () => clock,
      inboxRouteHandler: handleInboxRoutes,
      inboxEnabled: true,
    });
    const adminToken = 'admin-super-secret-1234';
    const base = 'https://demo.supabase.co/functions/v1/findeck-materials';

    const camp = ((await (await handler(
      new Request(`${base}/admin/campaigns`, {
        method: 'POST',
        headers: { 'x-admin-token': adminToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug: 'fault-lab', title: 'Fault Lab', intakeCode: 'Q9W8E7R6T5', maxItems: 50 }),
      })
    )).json()) as { campaign: { id: string } }).campaign;

    // 1. Lock admin from IP 10.0.0.9 via 10 bad admin tries, AND lock campaign intake_wrong from IP 10.0.0.2 via 15 bad codes
    for (let i = 0; i < 10; i += 1) {
      const r = await handler(
        new Request(`${base}/admin/verify`, {
          headers: { 'x-admin-token': 'wrong-admin-token', 'x-forwarded-for': '10.0.0.9' },
        })
      );
      expect(r.status).toBe(401);
    }
    const adminLocked = await handler(
      new Request(`${base}/admin/verify`, {
        headers: { 'x-admin-token': adminToken, 'x-forwarded-for': '10.0.0.9' },
      })
    );
    expect(adminLocked.status).toBe(429);

    const samplePdf = new TextEncoder().encode('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF');
    const pdfSha = await sha256Hex(samplePdf);
    for (let i = 0; i < 15; i += 1) {
      const badRes = await handler(
        buildSubmissionMultipart(
          `${base}/campaigns/fault-lab/submissions`,
          { title: 'Bad', fileName: 'a.pdf', format: 'pdf' },
          'a.pdf',
          samplePdf,
          {
            'x-forwarded-for': '10.0.0.2',
            'x-intake-code': 'WRONG_CODE_99',
            'x-receipt-token': generateReceiptToken(),
            'x-idempotency-key': generateIdempotencyKey(),
            'x-content-sha256': pdfSha,
          }
        )
      );
      expect(badRes.status).toBe(401);
    }
    const lockedCamp = await handler(
      buildSubmissionMultipart(
        `${base}/campaigns/fault-lab/submissions`,
        { title: 'Blocked', fileName: 'a.pdf', format: 'pdf' },
        'a.pdf',
        samplePdf,
        {
          'x-forwarded-for': '10.0.0.2',
          'x-intake-code': 'Q9W8E7R6T5',
          'x-receipt-token': generateReceiptToken(),
          'x-idempotency-key': generateIdempotencyKey(),
          'x-content-sha256': pdfSha,
        }
      )
    );
    expect(lockedCamp.status).toBe(429);
    expect(((await lockedCamp.json()) as { code: string }).code).toBe('INTAKE_CODE_LOCKED');

    // Scoped unlock-ratelimit (no IP) clears campaign lockout WITHOUT clearing admin lockout on 10.0.0.9!
    const unlockRes = await handler(
      new Request(`${base}/admin/campaigns/${camp.id}/unlock-ratelimit`, {
        method: 'POST',
        headers: { 'x-admin-token': adminToken, 'x-forwarded-for': '10.0.0.1' },
      })
    );
    expect(unlockRes.status).toBe(200);
    const adminStillLocked = await handler(
      new Request(`${base}/admin/verify`, {
        headers: { 'x-admin-token': adminToken, 'x-forwarded-for': '10.0.0.9' },
      })
    );
    expect(adminStillLocked.status).toBe(429);

    // 2. Submit PDF after unlock -> succeeds; duplicate PDF with new idempotencyKey -> 409 DUPLICATE_PENDING & physical bytes restored!
    const pdfTok = generateReceiptToken();
    const pdfRes = await handler(
      buildSubmissionMultipart(
        `${base}/campaigns/fault-lab/submissions`,
        { title: 'Valid PDF', fileName: 'lecture.pdf', format: 'pdf' },
        'lecture.pdf',
        samplePdf,
        {
          'x-forwarded-for': '10.0.0.2',
          'x-intake-code': 'Q9W8E7R6T5',
          'x-receipt-token': pdfTok,
          'x-idempotency-key': generateIdempotencyKey(),
          'x-content-sha256': pdfSha,
        }
      )
    );
    expect(pdfRes.status).toBe(201);
    const { submissionId: pdfSubId } = (await pdfRes.json()) as { submissionId: string };
    expect(sim.counters.get('submissions_physical_bytes')).toBe(samplePdf.byteLength);

    const dupRes = await handler(
      buildSubmissionMultipart(
        `${base}/campaigns/fault-lab/submissions`,
        { title: 'Dup PDF', fileName: 'lecture-dup.pdf', format: 'pdf' },
        'lecture-dup.pdf',
        samplePdf,
        {
          'x-forwarded-for': '10.0.0.2',
          'x-intake-code': 'Q9W8E7R6T5',
          'x-receipt-token': generateReceiptToken(),
          'x-idempotency-key': generateIdempotencyKey(),
          'x-content-sha256': pdfSha,
        }
      )
    );
    expect(dupRes.status).toBe(409);
    expect(((await dupRes.json()) as { code: string }).code).toBe('DUPLICATE_PENDING');
    expect(sim.counters.get('submissions_physical_bytes')).toBe(samplePdf.byteLength);
    expect(sim.counters.get('submissions_logical_count')).toBe(1);

    // 3. Approve PDF -> uses native cross-bucket copy() (0 extra download calls!)
    const downloadsBefore = sim.downloadCount;
    const copiesBefore = sim.nativeCopyCount;
    const pdfApprove = await handler(
      new Request(`${base}/admin/submissions/${pdfSubId}/approve`, {
        method: 'POST',
        headers: { 'x-admin-token': adminToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({ visibility: 'public', verifiedRawText: 'Verified PDF extract' }),
      })
    );
    expect(pdfApprove.status).toBe(200);
    expect(sim.nativeCopyCount).toBe(copiesBefore + 1);
    expect(sim.downloadCount).toBe(downloadsBefore);
    expect(sim.counters.get('submissions_physical_bytes')).toBe(0);

    // Withdraw on already-approved submission returns 409 NOT_WITHDRAWABLE
    const badWithdraw = await handler(
      new Request(`${base}/submissions/${pdfSubId}`, {
        method: 'DELETE',
        headers: { 'x-receipt-token': pdfTok },
      })
    );
    expect(badWithdraw.status).toBe(409);

    // 4. Submit MD & test submitter Outbox withdraw + queue_version fencing NOOP protection
    const mdBytes = new TextEncoder().encode('# Withdraw Me');
    const mdSha = await sha256Hex(mdBytes);
    const mdTok = generateReceiptToken();
    const mdRes = await handler(
      buildSubmissionMultipart(
        `${base}/campaigns/fault-lab/submissions`,
        { title: 'Withdraw Me', fileName: 'w.md', format: 'md' },
        'w.md',
        mdBytes,
        {
          'x-intake-code': 'Q9W8E7R6T5',
          'x-receipt-token': mdTok,
          'x-idempotency-key': generateIdempotencyKey(),
          'x-content-sha256': mdSha,
        }
      )
    );
    expect(mdRes.status).toBe(201);
    const { submissionId: mdSubId } = (await mdRes.json()) as { submissionId: string };

    // Simulate concurrent queue_version bump during storage.remove -> confirm NOOPs, physical bytes remain reserved until next sweep!
    sim.bumpQueueVersionOnNextRemove = true;
    const wdRes = await handler(
      new Request(`${base}/submissions/${mdSubId}`, {
        method: 'DELETE',
        headers: { 'x-receipt-token': mdTok },
      })
    );
    expect(wdRes.status).toBe(200);
    expect(((await wdRes.json()) as { storageCleanupOk: boolean }).storageCleanupOk).toBe(false);
    expect(sim.counters.get('submissions_logical_count')).toBe(0);
    expect(sim.counters.get('submissions_physical_bytes')).toBe(mdBytes.byteLength);

    // Sweep drains the bumped queue entry cleanly after claim TTL expires
    clock += 35_000;
    const drainAfterFence = await handler(
      new Request(`${base}/admin/submissions/sweep`, {
        method: 'POST',
        headers: { 'x-admin-token': adminToken },
      })
    );
    expect(drainAfterFence.status).toBe(200);
    expect(sim.counters.get('submissions_physical_bytes')).toBe(0);

    // 5. Body-slot saturation -> 429 SERVER_BUSY; write_mode=draining/frozen -> 503 WRITES_FROZEN
    sim.slots.get(1)!.expiresAt = clock + 60_000;
    sim.slots.get(2)!.expiresAt = clock + 60_000;
    const busyRes = await handler(
      buildSubmissionMultipart(
        `${base}/campaigns/fault-lab/submissions`,
        { title: 'Busy', fileName: 'b.md', format: 'md' },
        'b.md',
        mdBytes,
        {
          'x-intake-code': 'Q9W8E7R6T5',
          'x-receipt-token': generateReceiptToken(),
          'x-idempotency-key': generateIdempotencyKey(),
          'x-content-sha256': mdSha,
        }
      )
    );
    expect(busyRes.status).toBe(429);
    expect(((await busyRes.json()) as { code: string }).code).toBe('SERVER_BUSY');
    sim.slots.get(1)!.expiresAt = 0;
    sim.slots.get(2)!.expiresAt = 0;

    // 6. Zombie approving (> 5m) recovery + recalibrate guard
    const client = sim.createClient();
    const recNotFrozen = await client.rpc('findeck_recalibrate_physical_counter', { p_bucket_observed_bytes: 0, p_now: clock });
    expect((recNotFrozen.data as { code: string }).code).toBe('REQUIRES_FROZEN_WRITE_MODE');

    sim.submissions.set('sub_zombie', {
      id: 'sub_zombie',
      campaign_id: camp.id,
      status: 'approving',
      approval_op_id: 'op_zombie',
      approval_fencing_token: 1,
      target_storage_path: 'materials/m_z/op_zombie-sha',
      approving_started_at: clock - 400_000,
      size_bytes: 128,
      storage_path: 'submissions/c/z',
      storage_released: false,
      quota_released: false,
    });
    sim.writeMode = 'frozen';
    const recNotDrained = await client.rpc('findeck_recalibrate_physical_counter', { p_bucket_observed_bytes: 0, p_now: clock });
    expect((recNotDrained.data as { code: string }).code).toBe('NOT_DRAINED');

    // Switch to draining so sweep recovers zombie approving -> pending + increments fencing token
    sim.writeMode = 'draining';
    const frozenSubRes = await handler(
      buildSubmissionMultipart(
        `${base}/campaigns/fault-lab/submissions`,
        { title: 'Draining', fileName: 'd.md', format: 'md' },
        'd.md',
        mdBytes,
        {
          'x-intake-code': 'Q9W8E7R6T5',
          'x-receipt-token': generateReceiptToken(),
          'x-idempotency-key': generateIdempotencyKey(),
          'x-content-sha256': mdSha,
        }
      )
    );
    expect(frozenSubRes.status).toBe(503);
    expect(((await frozenSubRes.json()) as { code: string }).code).toBe('WRITES_FROZEN');

    const sweepRecover = await handler(
      new Request(`${base}/admin/submissions/sweep`, {
        method: 'POST',
        headers: { 'x-admin-token': adminToken },
      })
    );
    expect(sweepRecover.status).toBe(200);
    expect(sim.submissions.get('sub_zombie')?.status).toBe('pending');
    expect(sim.submissions.get('sub_zombie')?.approval_fencing_token).toBe(2);

    // 7. Campaign CRUD returns 503 WRITES_FROZEN in draining/frozen (transactional fence)
    const blockedCampCreate = await handler(
      new Request(`${base}/admin/campaigns`, {
        method: 'POST',
        headers: { 'x-admin-token': adminToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug: 'blocked-box', title: 'Blocked', intakeCode: 'Z9Y8X7W6V5' }),
      })
    );
    expect(blockedCampCreate.status).toBe(503);

    // 8. Reopen -> verify forged `aiEnhanced: true` in client draft is stripped AND untrusted draft is NOT auto-promoted on approve unless opted in, AND HTTP 409 Storage failure preserves 15m grace (never definite 4xx)!
    sim.writeMode = 'open';
    const spoofBytes = new TextEncoder().encode('# Benign Notes\nClean content.');
    const spoofSha = await sha256Hex(spoofBytes);

    // 409 Storage error -> treated as indeterminate (15m expiring_cleanup + physical bytes preserved!)
    sim.failNextStorageUpload = { statusCode: 409, message: 'Already exists' };
    const conflict409Res = await handler(
      buildSubmissionMultipart(
        `${base}/campaigns/fault-lab/submissions`,
        { title: '409 Test', fileName: 'c409.md', format: 'md' },
        'c409.md',
        spoofBytes,
        {
          'x-intake-code': 'Q9W8E7R6T5',
          'x-receipt-token': generateReceiptToken(),
          'x-idempotency-key': generateIdempotencyKey(),
          'x-content-sha256': spoofSha,
        }
      )
    );
    expect(conflict409Res.status).toBe(502);
    expect(sim.counters.get('submissions_physical_bytes')).toBe(spoofBytes.byteLength);

    // Submit with forged aiEnhanced: true + spoofed summary
    const spoofRes = await handler(
      buildSubmissionMultipart(
        `${base}/campaigns/fault-lab/submissions`,
        {
          title: 'Trusted Title',
          fileName: 'benign.md',
          format: 'md',
          draftAnalysis: { docType: 'course', summary: 'SPOOFED UNTRUSTED SUMMARY', aiEnhanced: true },
        },
        'benign.md',
        spoofBytes,
        {
          'x-intake-code': 'Q9W8E7R6T5',
          'x-receipt-token': generateReceiptToken(),
          'x-idempotency-key': generateIdempotencyKey(),
          'x-content-sha256': spoofSha,
        }
      )
    );
    expect(spoofRes.status).toBe(201);
    const { submissionId: spoofSubId } = (await spoofRes.json()) as { submissionId: string };
    const storedSub = sim.submissions.get(spoofSubId) as { draft_analysis_json: { aiEnhanced?: boolean } };
    expect(storedSub.draft_analysis_json.aiEnhanced).toBeUndefined();

    // Default approve (without useDraftAnalysis: true) MUST NOT publish SPOOFED UNTRUSTED SUMMARY!
    const safeApprove = await handler(
      new Request(`${base}/admin/submissions/${spoofSubId}/approve`, {
        method: 'POST',
        headers: { 'x-admin-token': adminToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({ visibility: 'public' }),
      })
    );
    expect(safeApprove.status).toBe(200);
    const safeMat = ((await safeApprove.json()) as { material: { analysis: { summary: string; aiEnhanced?: boolean } } }).material;
    expect(safeMat.analysis.summary).not.toContain('SPOOFED UNTRUSTED SUMMARY');
    expect(safeMat.analysis.aiEnhanced).toBeUndefined();
  });

  it('supports passwordless open campaigns end-to-end: GET /campaigns filtering, zero-code submit, TOCTOU mode-flip fencing, mode switching, tighter anti-abuse guardrails, and adapter parity', async () => {
    const sim = new Wave1AInboxSimulator();
    let clock = 1_760_200_000_000;
    const envMap = new Map<string, string>([
      ['SUPABASE_URL', 'https://demo.supabase.co'],
      ['SUPABASE_SERVICE_ROLE_KEY', 'service-role-key'],
      ['FINDECK_ADMIN_SECRET', 'admin-super-secret-1234'],
      ['FINDECK_PASSCODE_PEPPER', 'dedicated-pepper-16plus-chars'],
    ]);
    const handler = createFinDeckHandler({
      env: { get: (k) => envMap.get(k) },
      createClient: () => sim.createClient(),
      nowFn: () => clock,
      inboxRouteHandler: handleInboxRoutes,
      inboxEnabled: true,
    });
    const adminToken = 'admin-super-secret-1234';
    const base = 'https://demo.supabase.co/functions/v1/findeck-materials';

    // 1. Create 1 passwordless open box, 1 coded box, and 1 short-lived expiring open box
    const openCreateRes = await handler(
      new Request(`${base}/admin/campaigns`, {
        method: 'POST',
        headers: { 'x-admin-token': adminToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slug: 'open-drop-2027',
          title: 'Open Drop Box',
          requireIntakeCode: false,
          maxItems: 50,
        }),
      })
    );
    expect(openCreateRes.status).toBe(201);
    const { campaign: openCamp } = (await openCreateRes.json()) as {
      campaign: { id: string; slug: string; requireIntakeCode: boolean; ipHourlyLimit: number };
    };
    expect(openCamp.requireIntakeCode).toBe(false);
    expect(openCamp.ipHourlyLimit).toBe(10); // tighter default for passwordless open mode

    const codedCreateRes = await handler(
      new Request(`${base}/admin/campaigns`, {
        method: 'POST',
        headers: { 'x-admin-token': adminToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slug: 'secret-box-2027',
          title: 'Coded Box',
          intakeCode: 'M8N7P6Q5R4',
        }),
      })
    );
    expect(codedCreateRes.status).toBe(201);

    const expCreateRes = await handler(
      new Request(`${base}/admin/campaigns`, {
        method: 'POST',
        headers: { 'x-admin-token': adminToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slug: 'expiring-open-box',
          title: 'Expiring Open Box',
          requireIntakeCode: false,
          expiresAt: clock + 1000,
        }),
      })
    );
    expect(expCreateRes.status).toBe(201);

    // Advance clock past expiring box's deadline
    clock += 2000;

    // 2. GET /campaigns ONLY returns enabled, non-expired passwordless boxes (never leaks coded or expired boxes)
    const listRes = await handler(new Request(`${base}/campaigns`));
    expect(listRes.status).toBe(200);
    const listed = ((await listRes.json()) as { campaigns: Array<{ slug: string; requireIntakeCode: boolean }> }).campaigns;
    expect(listed.map((c) => c.slug)).toEqual(['open-drop-2027']);
    expect(listed[0].requireIntakeCode).toBe(false);

    // 3. Submit to passwordless box with NO x-intake-code header -> 201 Created!
    const bytes1 = new TextEncoder().encode('# Open Submission\nNo code needed.');
    const sha1 = await sha256Hex(bytes1);
    const tok1 = generateReceiptToken();
    const idem1 = generateIdempotencyKey();
    const openSubRes = await handler(
      buildSubmissionMultipart(
        `${base}/campaigns/open-drop-2027/submissions`,
        { title: 'Open Note', fileName: 'open.md', format: 'md' },
        'open.md',
        bytes1,
        {
          'x-forwarded-for': '203.0.113.10',
          'x-receipt-token': tok1,
          'x-idempotency-key': idem1,
          'x-content-sha256': sha1,
        }
      )
    );
    expect(openSubRes.status).toBe(201);
    const openSubJson = (await openSubRes.json()) as { submissionId: string; status: string };
    expect(openSubJson.status).toBe('pending');

    // Coded box still strictly rejects missing x-intake-code with 401 MISSING_INTAKE_CODE
    const codedNoCode = await handler(
      buildSubmissionMultipart(
        `${base}/campaigns/secret-box-2027/submissions`,
        { title: 'Blocked', fileName: 'b.md', format: 'md' },
        'b.md',
        bytes1,
        {
          'x-forwarded-for': '203.0.113.10',
          'x-receipt-token': generateReceiptToken(),
          'x-idempotency-key': generateIdempotencyKey(),
          'x-content-sha256': sha1,
        }
      )
    );
    expect(codedNoCode.status).toBe(401);
    expect(((await codedNoCode.json()) as { code: string }).code).toBe('MISSING_INTAKE_CODE');

    // 4. PATCH mode transitions: open -> coded without intakeCode rejected 400 INTAKE_CODE_REQUIRED
    const badSwitch = await handler(
      new Request(`${base}/admin/campaigns/${openCamp.id}`, {
        method: 'PATCH',
        headers: { 'x-admin-token': adminToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({ requireIntakeCode: true }),
      })
    );
    expect(badSwitch.status).toBe(400);
    expect(((await badSwitch.json()) as { code: string }).code).toBe('INTAKE_CODE_REQUIRED');

    // open -> coded with strong code succeeds, removes from GET /campaigns, and rejects passwordless submits
    const goodSwitch = await handler(
      new Request(`${base}/admin/campaigns/${openCamp.id}`, {
        method: 'PATCH',
        headers: { 'x-admin-token': adminToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({ requireIntakeCode: true, intakeCode: 'V9B8N7M6K5' }),
      })
    );
    expect(goodSwitch.status).toBe(200);
    const listAfterLock = ((await (await handler(new Request(`${base}/campaigns`))).json()) as { campaigns: unknown[] }).campaigns;
    expect(listAfterLock).toHaveLength(0);

    // Atomic Rank-2 TOCTOU check: reserve_submission_lease rejects open-started upload after admin enabled code!
    const client = sim.createClient();
    const toctouRes = await client.rpc('findeck_reserve_submission_lease', {
      p_upload_id: 'up_toctou',
      p_campaign_id: openCamp.id,
      p_idempotency_key: generateIdempotencyKey(),
      p_receipt_token_hash: 'r'.repeat(64),
      p_content_sha256: sha1,
      p_storage_path: `submissions/${openCamp.id}/up_toctou-${sha1}`,
      p_size_bytes: bytes1.byteLength,
      p_global_max_items: 50,
      p_physical_cap_bytes: 300 * 1024 * 1024,
      p_now: clock,
      p_ttl_ms: 300_000,
      p_format: 'md',
      p_expected_intake_code_hash: null,
      p_expected_require_intake_code: false,
    });
    expect((toctouRes.data as { ok: boolean; code: string }).ok).toBe(false);
    expect((toctouRes.data as { code: string }).code).toBe('INTAKE_CODE_ROTATED');

    // coded -> open clears intake_code_hash, tightens ip_hourly_limit (<= 10 when unspecified), and restores box to GET /campaigns
    const unlockToOpen = await handler(
      new Request(`${base}/admin/campaigns/${openCamp.id}`, {
        method: 'PATCH',
        headers: { 'x-admin-token': adminToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({ requireIntakeCode: false }),
      })
    );
    expect(unlockToOpen.status).toBe(200);
    expect(sim.campaigns.get(openCamp.id)?.intake_code_hash).toBeNull();

    // Switching a coded 60/h campaign to open without specifying ipHourlyLimit automatically tightens it to <= 10/h
    const codedRow = Array.from(sim.campaigns.values()).find((c) => c.slug === 'secret-box-2027')!;
    expect(codedRow.ip_hourly_limit).toBe(60);
    const tightenRes = await handler(
      new Request(`${base}/admin/campaigns/${codedRow.id}`, {
        method: 'PATCH',
        headers: { 'x-admin-token': adminToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({ requireIntakeCode: false }),
      })
    );
    expect(tightenRes.status).toBe(200);
    expect(((await tightenRes.json()) as { campaign: { ipHourlyLimit: number } }).campaign.ipHourlyLimit).toBe(10);

    // Even explicit ipHourlyLimit=500 on an open campaign is hard-clamped to <= 60!
    const clampRes = await handler(
      new Request(`${base}/admin/campaigns/${codedRow.id}`, {
        method: 'PATCH',
        headers: { 'x-admin-token': adminToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ipHourlyLimit: 500 }),
      })
    );
    expect(clampRes.status).toBe(200);
    expect(((await clampRes.json()) as { campaign: { ipHourlyLimit: number } }).campaign.ipHourlyLimit).toBe(60);
    // Re-lock secret-box-2027 back to coded so subsequent GET /campaigns assertions stay focused on open-drop-2027
    await handler(
      new Request(`${base}/admin/campaigns/${codedRow.id}`, {
        method: 'PATCH',
        headers: { 'x-admin-token': adminToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({ requireIntakeCode: true, intakeCode: 'M8N7P6Q5R4' }),
      })
    );

    // 5. Anti-abuse: per-IP hourly limit (10) blocks IP A without blocking IP B; idempotent replay still returns 200
    for (let i = 0; i < 9; i += 1) {
      const b = new TextEncoder().encode(`# Flood ${i}`);
      const s = await sha256Hex(b);
      const r = await handler(
        buildSubmissionMultipart(
          `${base}/campaigns/open-drop-2027/submissions`,
          { title: `Note ${i}`, fileName: `f${i}.md`, format: 'md' },
          `f${i}.md`,
          b,
          {
            'x-forwarded-for': '203.0.113.10',
            'x-receipt-token': generateReceiptToken(),
            'x-idempotency-key': generateIdempotencyKey(),
            'x-content-sha256': s,
          }
        )
      );
      expect(r.status).toBe(201);
    }
    // 11th upload from same IP hits 429 CLASSROOM_RATE_LIMIT
    const b11 = new TextEncoder().encode('# Flood 11');
    const s11 = await sha256Hex(b11);
    const blockedIpA = await handler(
      buildSubmissionMultipart(
        `${base}/campaigns/open-drop-2027/submissions`,
        { title: 'Blocked 11', fileName: 'f11.md', format: 'md' },
        'f11.md',
        b11,
        {
          'x-forwarded-for': '203.0.113.10',
          'x-receipt-token': generateReceiptToken(),
          'x-idempotency-key': generateIdempotencyKey(),
          'x-content-sha256': s11,
        }
      )
    );
    expect(blockedIpA.status).toBe(429);
    expect(((await blockedIpA.json()) as { code: string }).code).toBe('CLASSROOM_RATE_LIMIT');

    // Idempotent replay from IP A STILL returns 200 (never blocked by hourly cap!)
    const replayIpA = await handler(
      buildSubmissionMultipart(
        `${base}/campaigns/open-drop-2027/submissions`,
        { title: 'Open Note', fileName: 'open.md', format: 'md' },
        'open.md',
        bytes1,
        {
          'x-forwarded-for': '203.0.113.10',
          'x-receipt-token': tok1,
          'x-idempotency-key': idem1,
          'x-content-sha256': sha1,
        }
      )
    );
    expect(replayIpA.status).toBe(200);

    // Different IP B can still upload cleanly
    const okIpB = await handler(
      buildSubmissionMultipart(
        `${base}/campaigns/open-drop-2027/submissions`,
        { title: 'From IP B', fileName: 'b.md', format: 'md' },
        'b.md',
        b11,
        {
          'x-forwarded-for': '203.0.113.99',
          'x-receipt-token': generateReceiptToken(),
          'x-idempotency-key': generateIdempotencyKey(),
          'x-content-sha256': s11,
        }
      )
    );
    expect(okIpB.status).toBe(201);

    // 6. LocalIndexedDBSubmissionsAdapter + SupabaseSubmissionsAdapter parity for open campaigns
    const localInbox = new LocalIndexedDBSubmissionsAdapter(new MemoryMaterialsAdapter());
    const localOpen = await localInbox.createCampaign({
      slug: 'local-open-box',
      title: 'Local Open Box',
      requireIntakeCode: false,
    });
    expect(localOpen.requireIntakeCode).toBe(false);
    expect((await localInbox.listOpenCampaigns()).map((c) => c.slug)).toEqual(['local-open-box']);
    const localReceipt = await localInbox.submitMaterial({
      campaignSlug: localOpen.slug,
      receiptToken: generateReceiptToken(),
      idempotencyKey: generateIdempotencyKey(),
      contentSha256: sha1,
      title: 'Local Zero Code',
      fileName: 'local.md',
      format: 'md',
      docType: 'general',
      moduleTag: 'general',
      bytes: bytes1,
    });
    expect(localReceipt.status).toBe('pending');
    // Failed local updateCampaign must NOT partially mutate title/other fields
    await expect(
      localInbox.updateCampaign(localOpen.id, { title: 'Should Not Persist', requireIntakeCode: true })
    ).rejects.toThrow('INTAKE_CODE_REQUIRED');
    expect((await localInbox.listCampaigns()).find((c) => c.id === localOpen.id)?.title).toBe('Local Open Box');

    // Legacy backend omitting `requireIntakeCode` MUST normalize safely to `true` (never falsely open)
    const legacyCloudInbox = new SupabaseSubmissionsAdapter(
      { supabaseUrl: 'https://demo.supabase.co', supabaseAnonKey: 'anon-pub', functionName: 'findeck-materials' },
      async () =>
        new Response(
          JSON.stringify({
            campaign: {
              id: 'cmp_legacy',
              slug: 'legacy-box',
              title: 'Legacy Box',
              description: '',
              maxFileBytes: 10_485_760,
              allowedFormats: ['md'],
              defaultDocType: 'general',
              dedupEnabled: true,
              expiresAt: null,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
    );
    const legacyCamp = await legacyCloudInbox.getPublicCampaign('legacy-box');
    expect(legacyCamp?.requireIntakeCode).toBe(true);

    // >50 newer expired open campaigns must NOT push out an older still-active open campaign in GET /campaigns
    for (let i = 0; i < 55; i += 1) {
      sim.campaigns.set(`cmp_exp_${i}`, {
        id: `cmp_exp_${i}`,
        slug: `expired-open-${i}`,
        title: `Expired ${i}`,
        description: '',
        require_intake_code: false,
        intake_code_hash: null,
        enabled: true,
        dedup_enabled: true,
        expires_at: clock - 1000,
        max_file_bytes: 10 * 1024 * 1024,
        ip_hourly_limit: 10,
        quota_bytes: 100 * 1024 * 1024,
        used_bytes: 0,
        max_items: 30,
        used_items: 0,
        allowed_formats: ['md'],
        default_doc_type: 'general',
        created_at: clock + 1000 + i,
        updated_at: clock + 1000 + i,
      });
    }

    const cloudInbox = new SupabaseSubmissionsAdapter(
      { supabaseUrl: 'https://demo.supabase.co', supabaseAnonKey: 'anon-pub', functionName: 'findeck-materials' },
      (input, init) => handler(new Request(String(input), init))
    );
    const cloudOpenList = await cloudInbox.listOpenCampaigns();
    expect(cloudOpenList.map((c) => c.slug)).toEqual(['open-drop-2027']);
  });
});
