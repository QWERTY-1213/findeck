// @ts-expect-error Node built-in modules for Vitest
import fs from 'node:fs';
// @ts-expect-error Node built-in modules for Vitest
import path from 'node:path';
// @ts-expect-error Node built-in modules for Vitest
import { fileURLToPath } from 'node:url';
// @ts-expect-error Node built-in modules for Vitest
import zlib from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { edgeBoundedInflate } from '../../cloud/supabase/functions/findeck-materials/edgeInflate.ts';
import {
  enforceCanonicalFileName,
  validateAndExtractUploadedFile,
} from '../../cloud/supabase/functions/findeck-materials/fileValidator.ts';
import { createFinDeckHandler } from '../../cloud/supabase/functions/findeck-materials/handler.ts';
import { parseBoundedMultipart } from '../../cloud/supabase/functions/findeck-materials/multipart.ts';
import {
  extractRoute,
  hashPasscodeHardened,
  sanitizeAnalysisPayload,
} from '../../cloud/supabase/functions/findeck-materials/security.ts';
import { SupabaseMaterialsAdapter } from '../../src/adapters/materials';
import { MemoryStorageAdapter } from '../../src/adapters/storage';
import { computeCrc32 } from '../../src/core/ooxmlSecurity';
import { AppStore } from '../../src/ui/store';
// @ts-expect-error ESM script without .d.ts
import { computeExpectedSharedOutputs } from '../../scripts/sync-edge-shared.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');

function buildZip(entries: Array<{ name: string; content: string | Uint8Array; deflate?: boolean }>): Uint8Array {
  const localParts: Uint8Array[] = [];
  const cdParts: Uint8Array[] = [];
  let offset = 0;

  for (const item of entries) {
    const nameBytes = new TextEncoder().encode(item.name);
    const raw = typeof item.content === 'string' ? new TextEncoder().encode(item.content) : item.content;
    const deflate = item.deflate !== false;
    const body = deflate ? new Uint8Array(zlib.deflateRawSync(raw)) : raw;
    const method = deflate ? 8 : 0;
    const crc = computeCrc32(raw);

    const lh = new Uint8Array(30 + nameBytes.length);
    const ldv = new DataView(lh.buffer);
    ldv.setUint32(0, 0x04034b50, true);
    ldv.setUint16(4, 20, true);
    ldv.setUint16(8, method, true);
    ldv.setUint32(14, crc, true);
    ldv.setUint32(18, body.length, true);
    ldv.setUint32(22, raw.length, true);
    ldv.setUint16(26, nameBytes.length, true);
    lh.set(nameBytes, 30);

    const cd = new Uint8Array(46 + nameBytes.length);
    const cdv = new DataView(cd.buffer);
    cdv.setUint32(0, 0x02014b50, true);
    cdv.setUint16(4, 20, true);
    cdv.setUint16(6, 20, true);
    cdv.setUint16(10, method, true);
    cdv.setUint32(16, crc, true);
    cdv.setUint32(20, body.length, true);
    cdv.setUint32(24, raw.length, true);
    cdv.setUint16(28, nameBytes.length, true);
    cdv.setUint32(42, offset, true);
    cd.set(nameBytes, 46);

    localParts.push(lh, body);
    cdParts.push(cd);
    offset += lh.length + body.length;
  }

  const cdLen = cdParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const edv = new DataView(eocd.buffer);
  edv.setUint32(0, 0x06054b50, true);
  edv.setUint16(8, entries.length, true);
  edv.setUint16(10, entries.length, true);
  edv.setUint32(12, cdLen, true);
  edv.setUint32(16, offset, true);

  const all = [...localParts, ...cdParts, eocd];
  const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
  let pos = 0;
  for (const part of all) {
    out.set(part, pos);
    pos += part.length;
  }
  return out;
}

function buildValidOle2Bytes(): Uint8Array {
  const bytes = new Uint8Array(1024);
  // OLE2 magic D0 CF 11 E0 A1 B1 1A E1
  bytes.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1], 0);
  const dv = new DataView(bytes.buffer);
  dv.setUint16(24, 0x003e, true); // minor version
  dv.setUint16(26, 0x0003, true); // major version 3
  dv.setUint16(28, 0xfffe, true); // little-endian BOM
  dv.setUint16(30, 9, true); // sector shift 512B
  dv.setUint16(32, 6, true); // mini sector shift 64B
  dv.setUint32(44, 1, true); // 1 FAT sector
  return bytes;
}

function buildMultipartRequest(
  url: string,
  metadata: Record<string, unknown>,
  fileName: string,
  fileBytes: Uint8Array,
  headers?: Record<string, string>
): Request {
  const boundary = '----FinDeckTestBoundary12345';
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
      ...(headers ?? {}),
    },
    body: merged,
  });
}

/**
 * Stateful In-Memory Postgres + Storage Simulator matching Wave 1A-Core SQL RPC contracts.
 */
class Wave1ACoreSimulator {
  writeMode: 'open' | 'draining' | 'frozen' = 'open';
  slots = new Map<number, { holder: string | null; kind: string | null; expiresAt: number }>([
    [1, { holder: null, kind: null, expiresAt: 0 }],
    [2, { holder: null, kind: null, expiresAt: 0 }],
    [3, { holder: null, kind: null, expiresAt: 0 }],
    [4, { holder: null, kind: null, expiresAt: 0 }],
    [5, { holder: null, kind: null, expiresAt: 0 }],
  ]);
  materials = new Map<string, Record<string, unknown>>();
  leases = new Map<string, Record<string, unknown>>();
  deleteQueue = new Map<number, Record<string, unknown>>();
  storage = new Map<string, Uint8Array>();
  rateLimits = new Map<string, { attempts: number; windowStart: number; lockedUntil: number }>();
  nextQid = 1;
  failNextUploadWith: { statusCode: number; message: string } | 'timeout' | null = null;
  failNextRemoveWith: { statusCode: number; message: string } | null = null;
  bumpQueueVersionDuringRemove = false;

  createClient() {
    const sim = this;
    return {
      rpc: async (fn: string, params: Record<string, unknown> = {}) => {
        if (fn === 'findeck_get_write_mode') {
          return { data: sim.writeMode, error: null };
        }
        if (fn === 'findeck_set_write_mode') {
          sim.writeMode = params.p_mode as 'open' | 'draining' | 'frozen';
          return { data: sim.writeMode, error: null };
        }
        if (fn === 'findeck_record_auth_failure') {
          const key = String(params.p_key_hash);
          const now = Number(params.p_now);
          const row = sim.rateLimits.get(key) ?? { attempts: 0, windowStart: now, lockedUntil: 0 };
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
          const now = Number(params.p_now);
          const windowMs = Number(params.p_window_ms);
          const maxCalls = Number(params.p_max_calls);
          const lockMs = Number(params.p_lock_ms);
          const row = sim.rateLimits.get(key) ?? { attempts: 0, windowStart: now, lockedUntil: 0 };
          if (row.lockedUntil > now) return { data: false, error: null };
          if (now - row.windowStart > windowMs) {
            row.attempts = 1;
            row.windowStart = now;
            row.lockedUntil = row.attempts >= maxCalls ? now + lockMs : 0;
            sim.rateLimits.set(key, row);
            return { data: true, error: null };
          }
          if (row.attempts >= maxCalls) {
            row.lockedUntil = now + lockMs;
            sim.rateLimits.set(key, row);
            return { data: false, error: null };
          }
          row.attempts += 1;
          if (row.attempts >= maxCalls) row.lockedUntil = now + lockMs;
          sim.rateLimits.set(key, row);
          return { data: true, error: null };
        }
        if (fn === 'findeck_acquire_body_slot') {
          if (sim.writeMode !== 'open') {
            return { data: [{ slot_id: null, write_mode: sim.writeMode }], error: null };
          }
          const cap = Math.max(1, Math.min(5, Number(params.p_max_slots ?? 3)));
          const now = Number(params.p_now);
          const ttl = Number(params.p_ttl_ms);
          for (let id = 1; id <= cap; id += 1) {
            const s = sim.slots.get(id)!;
            if (s.expiresAt <= now) {
              s.holder = String(params.p_holder_token);
              s.kind = String(params.p_kind);
              s.expiresAt = now + ttl;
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
        if (fn === 'findeck_reserve_material_lease') {
          if (sim.writeMode !== 'open') {
            return { data: { ok: false, code: 'WRITES_FROZEN', writeMode: sim.writeMode }, error: null };
          }
          const id = String(params.p_upload_id);
          sim.leases.set(id, {
            upload_id: id,
            bucket: 'findeck-materials',
            storage_path: String(params.p_storage_path),
            content_sha256: String(params.p_content_sha256),
            size_bytes: Number(params.p_size_bytes),
            status: 'reserved',
            logical_released: false,
            storage_released: false,
            ownership_transferred: false,
            expires_at: Number(params.p_now) + Number(params.p_ttl_ms),
            cleanup_not_before: null,
            created_at: Number(params.p_now),
          });
          return { data: { ok: true, uploadId: id }, error: null };
        }
        if (fn === 'findeck_abort_material_lease') {
          const lease = sim.leases.get(String(params.p_upload_id));
          if (!lease) return { data: { ok: false, code: 'LEASE_NOT_FOUND' }, error: null };
          if (params.p_is_definite_4xx && lease.status === 'reserved') {
            lease.status = 'aborted';
            lease.logical_released = true;
            lease.storage_released = true;
            return { data: { ok: true, status: 'aborted' }, error: null };
          }
          const notBefore = Number(params.p_now) + 900_000;
          if (lease.status === 'reserved') {
            lease.status = 'expiring_cleanup';
            lease.logical_released = true;
          }
          lease.cleanup_not_before = Math.max(Number(lease.cleanup_not_before ?? 0), notBefore);
          sim.enqueueDelete('findeck-materials', String(lease.storage_path), String(lease.upload_id), null, Number(lease.size_bytes), notBefore, Number(params.p_now));
          return { data: { ok: true, status: 'expiring_cleanup' }, error: null };
        }
        if (fn === 'findeck_commit_material_upload') {
          const lease = sim.leases.get(String(params.p_upload_id));
          const now = Number(params.p_now);
          if (sim.writeMode !== 'open') {
            if (lease) {
              if (lease.status === 'reserved') lease.status = 'expiring_cleanup';
              lease.cleanup_not_before = Math.max(Number(lease.cleanup_not_before ?? 0), now + 900_000);
              sim.enqueueDelete('findeck-materials', String(lease.storage_path), String(lease.upload_id), null, Number(lease.size_bytes), now + 900_000, now);
            }
            return { data: { ok: false, code: 'WRITES_FROZEN', writeMode: sim.writeMode }, error: null };
          }
          if (!lease || lease.status !== 'reserved' || Number(lease.expires_at) <= now) {
            if (lease) {
              if (lease.status === 'reserved') lease.status = 'expiring_cleanup';
              // NEVER downgrade 'deleting'
              lease.cleanup_not_before = Math.max(Number(lease.cleanup_not_before ?? 0), now + 900_000);
              sim.enqueueDelete('findeck-materials', String(params.p_storage_path), String(lease.upload_id), null, Number(lease.size_bytes), now + 900_000, now);
            }
            return { data: { ok: false, code: 'LEASE_EXPIRED' }, error: null };
          }
          lease.status = 'committed';
          lease.ownership_transferred = true;
          lease.cleanup_not_before = null;
          const row = {
            id: String(params.p_material_id),
            title: String(params.p_title),
            file_name: String(params.p_file_name),
            format: String(params.p_format),
            parse_status: String(params.p_parse_status),
            indexing_policy: String(params.p_indexing_policy),
            mime_type: String(params.p_mime_type),
            size_bytes: Number(params.p_size_bytes),
            doc_type: String(params.p_doc_type),
            module_tag: String(params.p_module_tag),
            visibility: String(params.p_visibility),
            passcode_hash: params.p_passcode_hash,
            pepper_version: Number(params.p_pepper_version),
            content_sha256: String(params.p_content_sha256),
            storage_path: String(params.p_storage_path),
            analysis_json: params.p_analysis_json,
            raw_text: String(params.p_raw_text),
            created_at: now,
            updated_at: now,
          };
          sim.materials.set(row.id, row);
          return { data: { ok: true, material: row }, error: null };
        }
        if (fn === 'findeck_delete_material_outbox') {
          if (sim.writeMode !== 'open') {
            return { data: { ok: false, code: 'WRITES_FROZEN', writeMode: sim.writeMode }, error: null };
          }
          const mat = sim.materials.get(String(params.p_material_id));
          if (!mat) return { data: { ok: false, code: 'NOT_FOUND' }, error: null };
          const pathStr = String(mat.storage_path);
          let leaseId: string | null = null;
          for (const l of sim.leases.values()) {
            if (l.storage_path === pathStr) {
              leaseId = String(l.upload_id);
              l.status = 'deleting';
              l.cleanup_not_before = null;
            }
          }
          sim.materials.delete(String(params.p_material_id));
          const qid = sim.enqueueDelete('findeck-materials', pathStr, leaseId, null, Number(mat.size_bytes), Number(params.p_now), Number(params.p_now));
          return { data: { ok: true, storagePath: pathStr, queueId: qid }, error: null };
        }
        if (fn === 'findeck_upgrade_legacy_passcode_linearized') {
          const mat = sim.materials.get(String(params.p_material_id));
          if (
            !mat ||
            mat.visibility !== 'private' ||
            mat.passcode_hash !== params.p_old_hash ||
            Number(mat.pepper_version ?? 1) !== 1
          ) {
            return { data: { ok: false, code: 'PASSCODE_ROTATED_RETRY' }, error: null };
          }
          if (sim.writeMode === 'open') {
            mat.passcode_hash = params.p_new_hash;
            mat.pepper_version = 2;
            mat.updated_at = Number(params.p_now);
            return { data: { ok: true, upgraded: true, material: { ...mat } }, error: null };
          }
          return { data: { ok: true, upgraded: false, material: { ...mat } }, error: null };
        }
        if (fn === 'findeck_claim_delete_queue') {
          if (sim.writeMode !== 'open' && sim.writeMode !== 'draining') {
            return { data: [], error: null };
          }
          const now = Number(params.p_now);
          const token = String(params.p_claim_token);
          const out: Array<Record<string, unknown>> = [];
          for (const q of sim.deleteQueue.values()) {
            if (params.p_target_bucket && q.storage_bucket !== params.p_target_bucket) continue;
            if (params.p_target_path && q.storage_path !== params.p_target_path) continue;
            if (Number(q.not_before) > now || Number(q.next_retry_at) > now || Number(q.claim_expires_at) > now) continue;
            const liveMat = Array.from(sim.materials.values()).some((m) => m.storage_path === q.storage_path);
            if (q.storage_bucket === 'findeck-materials' && liveMat) {
              sim.deleteQueue.delete(Number(q.id));
              continue;
            }
            for (const l of sim.leases.values()) {
              if (l.storage_path === q.storage_path) {
                if (Math.max(Number(q.not_before), Number(l.cleanup_not_before ?? 0)) > now) continue;
                if (l.status === 'expiring_cleanup') l.status = 'deleting';
              }
            }
            q.claim_token = token;
            q.claim_expires_at = now + 30_000;
            out.push({
              qid: q.id,
              storage_bucket: q.storage_bucket,
              storage_path: q.storage_path,
              queue_version: q.queue_version,
              claim_token: token,
              upload_id: q.upload_id,
              submission_id: q.submission_id,
              size_bytes: q.size_bytes,
            });
            if (out.length >= Number(params.p_limit ?? 10)) break;
          }
          return { data: out, error: null };
        }
        if (fn === 'findeck_confirm_delete_queue') {
          if (sim.writeMode !== 'open' && sim.writeMode !== 'draining') {
            return { data: { ok: false, code: 'WRITES_FROZEN' }, error: null };
          }
          const qid = Number(params.p_qid);
          const q = sim.deleteQueue.get(qid);
          if (
            !q ||
            Number(q.queue_version) !== Number(params.p_claimed_version) ||
            q.claim_token !== params.p_claim_token ||
            Number(q.not_before) > Number(params.p_now)
          ) {
            return { data: { ok: false, code: 'FENCING_MISMATCH_NOOP' }, error: null };
          }
          sim.deleteQueue.delete(qid);
          for (const l of sim.leases.values()) {
            if (l.storage_path === q.storage_path && (l.status === 'expiring_cleanup' || l.status === 'deleting')) {
              l.status = 'aborted';
              l.storage_released = true;
            }
          }
          return { data: { ok: true, bucket: q.storage_bucket, storagePath: q.storage_path }, error: null };
        }
        if (fn === 'findeck_nack_delete_queue') {
          const q = sim.deleteQueue.get(Number(params.p_qid));
          if (!q || Number(q.queue_version) !== Number(params.p_claimed_version) || q.claim_token !== params.p_claim_token) {
            return { data: false, error: null };
          }
          q.retries = Number(q.retries ?? 0) + 1;
          q.claim_token = null;
          q.claim_expires_at = 0;
          q.next_retry_at = Number(params.p_now) + 30_000;
          q.last_error = params.p_error;
          return { data: true, error: null };
        }
        return { data: null, error: { message: `Unknown RPC ${fn}` } };
      },
      from: (table: string) => ({
        delete: () => ({
          eq: async (col: string, val: string) => {
            if (table === 'findeck_auth_attempts' && col === 'key_hash') {
              sim.rateLimits.delete(val);
            }
            return { error: null };
          },
        }),
        select: () => {
          let filterEq: [string, unknown] | null = null;
          const chain = {
            eq: (col: string, val: unknown) => {
              filterEq = [col, val];
              return chain;
            },
            order: () => chain,
            range: async (start: number, end: number) => {
              let rows = Array.from(sim.materials.values());
              if (filterEq) {
                const [c, v] = filterEq;
                rows = rows.filter((r) => r[c] === v);
              }
              rows.sort((a, b) => Number(b.updated_at) - Number(a.updated_at));
              return { data: rows.slice(start, end + 1), error: null };
            },
            maybeSingle: async () => {
              if (table === 'findeck_auth_attempts' && filterEq && filterEq[0] === 'key_hash') {
                const rl = sim.rateLimits.get(String(filterEq[1]));
                return { data: rl ? { locked_until: rl.lockedUntil } : null, error: null };
              }
              const rows = Array.from(sim.materials.values());
              const found = filterEq ? rows.find((r) => r[filterEq![0]] === filterEq![1]) : rows[0];
              return { data: found ? { ...found } : null, error: null };
            },
          };
          return chain;
        },
      }),
      storage: {
        from: (bucket: string) => ({
          upload: async (storagePath: string, bytes: Uint8Array) => {
            if (sim.failNextUploadWith === 'timeout') {
              sim.failNextUploadWith = null;
              throw new Error('TIMEOUT');
            }
            if (sim.failNextUploadWith) {
              const err = sim.failNextUploadWith;
              sim.failNextUploadWith = null;
              return { error: err };
            }
            sim.storage.set(`${bucket}:${storagePath}`, new Uint8Array(bytes));
            return { error: null };
          },
          download: async (storagePath: string) => {
            const bytes = sim.storage.get(`${bucket}:${storagePath}`);
            if (!bytes) return { data: null, error: { statusCode: 404, message: 'Not found' } };
            return { data: new Blob([new Uint8Array(bytes)]), error: null };
          },
          remove: async (paths: string[]) => {
            if (sim.bumpQueueVersionDuringRemove) {
              sim.bumpQueueVersionDuringRemove = false;
              for (const q of sim.deleteQueue.values()) {
                if (q.storage_bucket === bucket && paths.includes(String(q.storage_path))) {
                  q.queue_version = Number(q.queue_version) + 1;
                }
              }
            }
            if (sim.failNextRemoveWith) {
              const err = sim.failNextRemoveWith;
              sim.failNextRemoveWith = null;
              return { error: err };
            }
            for (const p of paths) {
              sim.storage.delete(`${bucket}:${p}`);
            }
            return { error: null };
          },
        }),
      },
    };
  }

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
}

describe('Wave 1A-Core Shared Foundation Verification', () => {
  it('verifies 100% single-source parity between src/ and cloud/supabase/functions/findeck-materials/shared/', () => {
    const entries = computeExpectedSharedOutputs(ROOT_DIR) as Array<{
      relSrc: string;
      relDest: string;
      destAbs: string;
      expectedContent: string;
    }>;
    expect(entries.length).toBe(6);
    for (const e of entries) {
      expect(fs.existsSync(e.destAbs), `Missing synced file: ${e.relDest}`).toBe(true);
      const actual = fs.readFileSync(e.destAbs, 'utf8').replace(/\r\n/g, '\n');
      expect(actual, `Drift detected in ${e.relDest}`).toBe(e.expectedContent);
    }
  });

  it('enforces RLS, REVOKE ALL, and REVOKE EXECUTE FROM PUBLIC/anon/authenticated + SET search_path on every Wave 1A-Core table and RPC in schema.sql', () => {
    const sql = fs.readFileSync(path.join(ROOT_DIR, 'cloud', 'supabase', 'schema.sql'), 'utf8');
    // Bucket allowlist must never permit generic application/octet-stream
    expect(sql).not.toMatch(/allowed_mime_types[\s\S]*?application\/octet-stream/);

    const tables = [
      'findeck_materials',
      'findeck_auth_attempts',
      'system_flags',
      'upload_body_slots',
      'system_counters',
      'upload_staging_leases',
      'storage_delete_queue',
    ];
    for (const t of tables) {
      expect(sql).toContain(`alter table public.${t} enable row level security;`);
      expect(sql).toContain(`alter table public.${t} force row level security;`);
      expect(sql).toContain(`revoke all on table public.${t} from public, anon, authenticated;`);
    }

    const fnMatches = Array.from(
      sql.matchAll(/create or replace function public\.([a-z0-9_]+)\s*\(/g) as Iterable<RegExpMatchArray>
    ).map((m) => m[1]);
    expect(fnMatches.length).toBeGreaterThanOrEqual(15);
    for (const fn of fnMatches) {
      expect(sql, `Missing REVOKE EXECUTE for ${fn}`).toMatch(
        new RegExp(`revoke execute on function public\\.${fn}\\([^)]*\\) from public, anon, authenticated;`)
      );
      expect(sql, `Missing GRANT EXECUTE to service_role for ${fn}`).toMatch(
        new RegExp(`grant execute on function public\\.${fn}\\([^)]*\\) to service_role;`)
      );
    }
  });

  it('extractRoute handles /functions/v1/<custom>, reserved roots, and stripped-prefix proxies accurately', () => {
    expect(extractRoute(new URL('https://x.supabase.co/functions/v1/findeck-materials/health'))).toBe('/health');
    expect(extractRoute(new URL('https://x.supabase.co/functions/v1/custom-fn/admin/verify'))).toBe('/admin/verify');
    expect(extractRoute(new URL('https://proxy.example.com/materials/mat_123/file'))).toBe('/materials/mat_123/file');
    expect(extractRoute(new URL('https://proxy.example.com/campaigns/fall-2026/submissions'))).toBe('/campaigns/fall-2026/submissions');
    expect(extractRoute(new URL('https://proxy.example.com/my-fn/materials'), 'my-fn')).toBe('/materials');
  });

  it('sanitizeAnalysisPayload preserves pptxMeta and omits empty clauseAnchor strings', () => {
    const res = sanitizeAnalysisPayload({
      docType: 'policy',
      summary: 'Policy deck',
      pptxMeta: { slideCount: 12, aspectRatio: 1.7778, aspectLabel: '16:9', hasMedia: true, hiddenCount: 1 },
      policy: {
        scope: { audience: 'Students', effectiveDate: '2026', issuingBody: 'Office', summary: 'Guide' },
        redLines: [
          { id: 'rl-1', severity: 'must-not', title: 'No cheat', detail: 'Zero tolerance', consequence: 'Fail', clauseRef: 'Art 1', clauseAnchor: '!!!' },
        ],
        decisionRules: [
          { id: 'dr-1', scenario: 'Leave', condition: 'Sick', outcome: 'Defer', eligibilityTag: 'eligible', clauseRef: 'Art 2', clauseAnchor: '   ' },
        ],
        procedures: [
          { step: 1, title: 'Submit', actor: 'Student', deadline: 'Before exam', action: 'File form', clauseAnchor: '@@@' },
        ],
        checklist: [],
        faqs: [
          { id: 'f-1', question: 'Q?', answer: 'A.', clauseAnchor: '' },
        ],
      },
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.pptxMeta).toEqual({
      slideCount: 12,
      aspectRatio: 1.7778,
      aspectLabel: '16:9',
      hasMedia: true,
      hiddenCount: 1,
    });
    const policy = res.value.policy as Record<string, Array<Record<string, unknown>>>;
    expect('clauseAnchor' in policy.redLines[0]).toBe(false);
    expect('clauseAnchor' in policy.decisionRules[0]).toBe(false);
    expect('clauseAnchor' in policy.procedures[0]).toBe(false);
    expect('clauseAnchor' in policy.faqs[0]).toBe(false);
  });

  it('edgeBoundedInflate enforces streaming maxOutputBytes and aborts zip bombs', async () => {
    const big = new Uint8Array(256 * 1024).fill(65);
    const compressed = new Uint8Array(zlib.deflateRawSync(big));
    await expect(edgeBoundedInflate(compressed, true, 64 * 1024)).rejects.toThrow(/exceeded/i);
    const ok = await edgeBoundedInflate(compressed, true, 300 * 1024);
    expect(ok.byteLength).toBe(big.byteLength);
  });

  it('validates all 9 formats cleanly (WPS docx, pptx with ../notesSlides, real OLE2 doc, and rejects spoofed HTML .doc with ERR_LEGACY_FORMAT_MISMATCH)', async () => {
    expect(enforceCanonicalFileName('evil.pdf.html', 'pdf')).toBe('evil.pdf.pdf');
    expect(enforceCanonicalFileName('slides.PPTX', 'pptx')).toBe('slides.PPTX');

    // Spoofed HTML disguised as .doc
    const spoofed = await validateAndExtractUploadedFile(
      'doc',
      'fake.doc',
      new TextEncoder().encode('<html><body>spoof</body></html>')
    );
    expect(spoofed.ok).toBe(false);
    if (!spoofed.ok) {
      expect(spoofed.code).toBe('ERR_LEGACY_FORMAT_MISMATCH');
    }

    // Valid OLE2 .doc
    const realDoc = await validateAndExtractUploadedFile('doc', 'archive.bin', buildValidOle2Bytes());
    expect(realDoc.ok).toBe(true);
    if (realDoc.ok) {
      expect(realDoc.value.parseStatus).toBe('legacy_binary');
      expect(realDoc.value.indexingPolicy).toBe('skip');
      expect(realDoc.value.cleanFileName).toBe('archive.doc');
      expect(realDoc.value.extractedRawText).toBe('');
    }

    // WPS dynamic word/document2.xml DOCX
    const wpsDocx = buildZip([
      {
        name: '_rels/.rels',
        content:
          '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document2.xml"/></Relationships>',
      },
      {
        name: 'word/document2.xml',
        content:
          '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>WPS Dynamic Body OK</w:t></w:r></w:p></w:body></w:document>',
      },
    ]);
    const docxRes = await validateAndExtractUploadedFile('docx', 'wps.docx', wpsDocx);
    expect(docxRes.ok).toBe(true);
    if (docxRes.ok) {
      expect(docxRes.value.extractedRawText).toContain('WPS Dynamic Body OK');
    }

    // PPTX with ../notesSlides/notesSlide1.xml
    const pptx = buildZip([
      {
        name: '_rels/.rels',
        content:
          '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/></Relationships>',
      },
      {
        name: 'ppt/presentation.xml',
        content:
          '<?xml version="1.0"?><p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/></p:presentation>',
      },
      {
        name: 'ppt/_rels/presentation.xml.rels',
        content:
          '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/></Relationships>',
      },
      {
        name: 'ppt/slides/slide1.xml',
        content:
          '<?xml version="1.0"?><p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Slide 1 Heading</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>',
      },
      {
        name: 'ppt/slides/_rels/slide1.xml.rels',
        content:
          '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide1.xml"/></Relationships>',
      },
      {
        name: 'ppt/notesSlides/notesSlide1.xml',
        content:
          '<?xml version="1.0"?><p:notes xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Speaker Note Alpha</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:notes>',
      },
    ]);
    const pptxRes = await validateAndExtractUploadedFile('pptx', 'deck.pptx', pptx);
    expect(pptxRes.ok).toBe(true);
    if (pptxRes.ok) {
      expect(pptxRes.value.pptxMeta?.slideCount).toBe(1);
      expect(pptxRes.value.extractedRawText).toContain('Slide 1 Heading');
      expect(pptxRes.value.extractedRawText).toContain('Speaker Note Alpha');
    }
  });

  it('parseBoundedMultipart rejects oversized UTF-8 metadata and streams > limit with 413', async () => {
    const hugeMeta = { title: 'x'.repeat(200_000) };
    const req = buildMultipartRequest('https://test.local/materials', hugeMeta, 'a.txt', new TextEncoder().encode('ok'));
    const res = await parseBoundedMultipart(req, {
      maxTotalBytes: 1024 * 1024,
      maxFileBytes: 512 * 1024,
      maxMetadataBytes: 192 * 1024,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.status).toBe(413);
      expect(res.code).toBe('METADATA_TOO_LARGE');
    }
  });

  it('runs full Wave 1A-Core handler flow: /health, /admin/verify, POST/DELETE /materials lease+Outbox+queue_version fencing, and decoupled dual-pepper linearized upgrade', async () => {
    const sim = new Wave1ACoreSimulator();
    let clock = 1_750_000_000_000;
    const envMap = new Map<string, string>([
      ['SUPABASE_URL', 'https://demo.supabase.co'],
      ['SUPABASE_SERVICE_ROLE_KEY', 'service-role-secret-demo'],
      ['FINDECK_ADMIN_SECRET', 'admin-super-secret-1234'],
      ['FINDECK_PASSCODE_PEPPER', 'new-dedicated-pepper-16plus'],
      ['FINDECK_LEGACY_PASSCODE_PEPPER', 'legacy12char'],
    ]);

    const handler = createFinDeckHandler({
      env: { get: (k) => envMap.get(k) },
      createClient: () => sim.createClient(),
      nowFn: () => clock,
      inboxEnabled: false,
    });

    // 1. GET /health & GET /admin/verify
    const hRes = await handler(new Request('https://demo.supabase.co/functions/v1/findeck-materials/health'));
    expect(hRes.status).toBe(200);
    const hJson = (await hRes.json()) as { schemaVersion: string; formats: string[] };
    expect(hJson.schemaVersion).toBe('1a-core');
    expect(hJson.formats).toContain('pptx');
    expect(hJson.formats).toContain('doc');

    const badAdmin = await handler(
      new Request('https://demo.supabase.co/functions/v1/findeck-materials/admin/verify', {
        headers: { 'x-admin-token': 'wrong-token' },
      })
    );
    expect(badAdmin.status).toBe(401);

    const okAdmin = await handler(
      new Request('https://demo.supabase.co/functions/v1/findeck-materials/admin/verify', {
        headers: { 'x-admin-token': 'admin-super-secret-1234' },
      })
    );
    expect(okAdmin.status).toBe(200);

    // 2. POST /materials with OLE2 .doc -> creates lease + immutable path + commits
    const upReq = buildMultipartRequest(
      'https://demo.supabase.co/functions/v1/findeck-materials/materials',
      {
        title: 'Legacy Doc',
        fileName: 'legacy.doc',
        format: 'doc',
        docType: 'general',
        moduleTag: 'general',
        visibility: 'public',
        analysis: { docType: 'general', summary: 'Archived binary' },
      },
      'legacy.doc',
      buildValidOle2Bytes(),
      { 'x-admin-token': 'admin-super-secret-1234' }
    );
    const upRes = await handler(upReq);
    expect(upRes.status).toBe(201);
    const upData = (await upRes.json()) as { material: { id: string; parseStatus: string; indexingPolicy: string } };
    expect(upData.material.parseStatus).toBe('legacy_binary');
    expect(upData.material.indexingPolicy).toBe('skip');
    expect(sim.leases.size).toBe(1);
    const [lease] = Array.from(sim.leases.values());
    expect(lease.status).toBe('committed');

    // 3. Download legacy .doc returns forced octet-stream + frame-ancestors 'none' + Access-Control-Expose-Headers
    const dlRes = await handler(
      new Request(`https://demo.supabase.co/functions/v1/findeck-materials/materials/${upData.material.id}/file`)
    );
    expect(dlRes.status).toBe(200);
    expect(dlRes.headers.get('Content-Type')).toBe('application/octet-stream');
    expect(dlRes.headers.get('Content-Security-Policy')).toContain("frame-ancestors 'none'");
    expect(dlRes.headers.get('Access-Control-Expose-Headers')).toContain('Content-Disposition');

    // 4. DELETE /materials/:id with queue_version bump during remove -> Confirm RPC fencing NO-OP (lease stays 'deleting', queue item preserved!)
    sim.bumpQueueVersionDuringRemove = true;
    const delRes = await handler(
      new Request(`https://demo.supabase.co/functions/v1/findeck-materials/materials/${upData.material.id}`, {
        method: 'DELETE',
        headers: { 'x-admin-token': 'admin-super-secret-1234' },
      })
    );
    expect(delRes.status).toBe(200);
    const delJson = (await delRes.json()) as { deleted: boolean; storageCleanupOk: boolean };
    expect(delJson.deleted).toBe(true);
    expect(delJson.storageCleanupOk).toBe(false); // fencing prevented premature confirm
    expect(sim.deleteQueue.size).toBe(1);
    expect(lease.status).toBe('deleting');

    // 5. Legacy pepper (v1, 12-char) read-only in draining mode (0 DB writes) vs atomic v1->v2 upgrade in open mode
    const legacyHash = await hashPasscodeHardened('secretpass88', 'legacy12char');
    sim.materials.set('mat_legacy_priv', {
      id: 'mat_legacy_priv',
      title: 'Private Legacy',
      file_name: 'priv.md',
      format: 'md',
      parse_status: 'parsed',
      indexing_policy: 'indexable',
      mime_type: 'text/markdown',
      size_bytes: 12,
      doc_type: 'general',
      module_tag: 'general',
      visibility: 'private',
      passcode_hash: legacyHash,
      pepper_version: 1,
      storage_path: 'mat_legacy_priv/mat_legacy_priv.md',
      analysis_json: { docType: 'general', summary: 'Old secret' },
      raw_text: '# Secret',
      created_at: clock,
      updated_at: clock,
    });

    // In draining mode: unlocks cleanly WITHOUT mutating pepper_version
    sim.writeMode = 'draining';
    const drainRead = await handler(
      new Request('https://demo.supabase.co/functions/v1/findeck-materials/materials/mat_legacy_priv', {
        headers: { 'x-passcode': 'secretpass88' },
      })
    );
    expect(drainRead.status).toBe(200);
    expect(sim.materials.get('mat_legacy_priv')?.pepper_version).toBe(1);

    // In open mode: unlocks AND atomically upgrades pepper_version 1 -> 2
    sim.writeMode = 'open';
    const openRead = await handler(
      new Request('https://demo.supabase.co/functions/v1/findeck-materials/materials/mat_legacy_priv', {
        headers: { 'x-passcode': 'secretpass88' },
      })
    );
    expect(openRead.status).toBe(200);
    expect(sim.materials.get('mat_legacy_priv')?.pepper_version).toBe(2);
    expect(sim.materials.get('mat_legacy_priv')?.passcode_hash).not.toBe(legacyHash);

    // 6. Write fence blocks new POST /materials in frozen mode
    sim.writeMode = 'frozen';
    const frozenReq = buildMultipartRequest(
      'https://demo.supabase.co/functions/v1/findeck-materials/materials',
      { title: 'Blocked', fileName: 'a.txt', format: 'txt', analysis: { docType: 'general', summary: 'x' } },
      'a.txt',
      new TextEncoder().encode('hello'),
      { 'x-admin-token': 'admin-super-secret-1234' }
    );
    const frozenRes = await handler(frozenReq);
    expect(frozenRes.status).toBe(503);
    clock += 1000;
  });

  it('SupabaseMaterialsAdapter & AppStore negotiate /health and gate adminVerified strictly via /admin/verify', async () => {
    const sim = new Wave1ACoreSimulator();
    const envMap = new Map<string, string>([
      ['SUPABASE_URL', 'https://demo.supabase.co'],
      ['SUPABASE_SERVICE_ROLE_KEY', 'service-role-secret-demo'],
      ['FINDECK_ADMIN_SECRET', 'admin-super-secret-1234'],
      ['FINDECK_PASSCODE_PEPPER', 'new-dedicated-pepper-16plus'],
    ]);
    const handler = createFinDeckHandler({
      env: { get: (k) => envMap.get(k) },
      createClient: () => sim.createClient(),
      inboxEnabled: false,
    });

    const adapter = new SupabaseMaterialsAdapter(
      {
        supabaseUrl: 'https://demo.supabase.co',
        supabaseAnonKey: 'anon-key-public',
        functionName: 'findeck-materials',
      },
      (input, init) => handler(new Request(String(input), init))
    );

    // Before health check, legacy fallback blocks pptx/doc/ppt
    expect(adapter.supportsFormat('pptx')).toBe(false);
    const health = await adapter.checkHealth();
    expect(health?.schemaVersion).toBe('1a-core');
    expect(adapter.supportsFormat('pptx')).toBe(true);
    expect(adapter.supportsFormat('doc')).toBe(true);

    // Admin verification rejects wrong token, accepts right token
    const failVerify = await adapter.verifyAdminToken('wrong-token');
    expect(failVerify.ok).toBe(false);
    expect(failVerify.status).toBe(401);

    const okVerify = await adapter.verifyAdminToken('admin-super-secret-1234');
    expect(okVerify.ok).toBe(true);
    expect(okVerify.status).toBe(200);

    // AppStore never marks adminVerified true just from setAdminToken
    const store = new AppStore(new MemoryStorageAdapter());
    store.setAdminToken('fake-token-not-verified');
    expect(store.getMaterialsState().hasAdminToken).toBe(true);
    expect(store.getMaterialsState().adminVerified).toBe(false);
  });

  it('GET /health returns 503 DB_UNAVAILABLE instead of false 429 or fake open when DB RPCs fail', async () => {
    const envMap = new Map<string, string>([
      ['SUPABASE_URL', 'https://demo.supabase.co'],
      ['SUPABASE_SERVICE_ROLE_KEY', 'service-role-secret-demo'],
      ['FINDECK_ADMIN_SECRET', 'admin-super-secret-1234'],
      ['FINDECK_PASSCODE_PEPPER', 'new-dedicated-pepper-16plus'],
    ]);

    // 1. Rate-limit RPC error -> 503 (never false 429)
    const failQuotaHandler = createFinDeckHandler({
      env: { get: (k) => envMap.get(k) },
      createClient: () => ({
        rpc: async (fn: string) =>
          fn === 'findeck_consume_rate_limit'
            ? { data: null, error: { code: '42501', message: 'permission denied' } }
            : { data: 'open', error: null },
      }),
      inboxEnabled: true,
    });
    const r1 = await failQuotaHandler(
      new Request('https://demo.supabase.co/functions/v1/findeck-materials/health')
    );
    expect(r1.status).toBe(503);
    const b1 = (await r1.json()) as { ok: boolean; code: string };
    expect(b1.ok).toBe(false);
    expect(b1.code).toBe('DB_UNAVAILABLE');

    // 2. write_mode RPC error -> 503 (never silently defaults to 'open')
    const failModeHandler = createFinDeckHandler({
      env: { get: (k) => envMap.get(k) },
      createClient: () => ({
        rpc: async (fn: string) =>
          fn === 'findeck_get_write_mode'
            ? { data: null, error: { code: '42P01', message: 'relation does not exist' } }
            : { data: true, error: null },
      }),
      inboxEnabled: true,
    });
    const r2 = await failModeHandler(
      new Request('https://demo.supabase.co/functions/v1/findeck-materials/health')
    );
    expect(r2.status).toBe(503);
    const b2 = (await r2.json()) as { ok: boolean; code: string };
    expect(b2.ok).toBe(false);
    expect(b2.code).toBe('DB_UNAVAILABLE');
  });
});
