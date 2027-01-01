/**
 * Pure-TS Submission Inbox Protocol Kernel (100% Zero-DOM / ES2015 / Mini-Program Portable).
 *
 * Invariants:
 *   - Zero browser host globals, DOM APIs, or storage globals
 *   - ES2015-safe regexes only (zero lookbehind or Unicode property escapes)
 *   - Prototype-pollution-safe receipt book serialization (opt-in only; never auto-persisted)
 */

import type {
  SubmissionInternalStatus,
  SubmissionPublicStatus,
  SubmissionReceiptLocal,
} from '../data/submissionsTypes';

import { FORBIDDEN_OBJECT_KEYS as FORBIDDEN_KEYS } from '../data/types';

export const RECEIPT_BOOK_STORAGE_KEY = 'findeck_submission_receipts_optin_v1';
export const CAMPAIGN_SLUG_RE = /^[a-z0-9][a-z0-9-]{3,47}$/;
export const HEX64_RE = /^[0-9a-f]{64}$/;
export const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const UNAMBIGUOUS_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const WEAK_CODES = new Set([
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

/**
 * Pure string parser for `?submit=<slug>` query strings (works without URLSearchParams in Mini Programs).
 */
export function parseSubmitSlugFromQuery(rawSearch: string): string | null {
  if (!rawSearch || typeof rawSearch !== 'string') return null;
  const trimmed = rawSearch.startsWith('?') ? rawSearch.slice(1) : rawSearch;
  if (!trimmed) return null;
  const pairs = trimmed.split('&');
  for (let i = 0; i < pairs.length; i += 1) {
    const pair = pairs[i];
    if (!pair) continue;
    const eq = pair.indexOf('=');
    const rawKey = eq >= 0 ? pair.slice(0, eq) : pair;
    if (rawKey !== 'submit') continue;
    const rawVal = eq >= 0 ? pair.slice(eq + 1) : '';
    let decoded = rawVal;
    try {
      decoded = decodeURIComponent(rawVal.replace(/\+/g, ' '));
    } catch {
      return null;
    }
    const slug = decoded.trim().toLowerCase();
    return CAMPAIGN_SLUG_RE.test(slug) ? slug : null;
  }
  return null;
}

export function isWeakIntakeCode(code: string): boolean {
  const trimmed = (code ?? '').trim();
  if (trimmed.length < 8) return true;
  const lower = trimmed.toLowerCase();
  if (WEAK_CODES.has(lower)) return true;
  if (/^(.)\1+$/.test(lower)) return true;
  return false;
}

function getRandomBytes(count: number): Uint8Array {
  if (typeof crypto === 'undefined' || typeof crypto.getRandomValues !== 'function') {
    throw new Error('CSPRNG_UNAVAILABLE: Web Crypto getRandomValues is required for submission tokens.');
  }
  const bytes = new Uint8Array(count);
  crypto.getRandomValues(bytes);
  return bytes;
}

function bytesToHexLower(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    const h = bytes[i].toString(16);
    out += h.length === 1 ? `0${h}` : h;
  }
  return out;
}

/**
 * Generates a 256-bit (64 lowercase hex) write-only receipt token.
 */
export function generateReceiptToken(): string {
  return bytesToHexLower(getRandomBytes(32));
}

/**
 * Generates a lowercase RFC 4122 v4 UUID for `x-idempotency-key`.
 */
export function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().toLowerCase();
  }
  const b = getRandomBytes(16);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const hex = bytesToHexLower(b);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Generates a strong, unambiguous random intake code (>= 8 chars, default 10 chars).
 */
export function generateStrongIntakeCode(length = 10): string {
  const n = Math.max(8, Math.min(24, Math.floor(length)));
  const bytes = getRandomBytes(n);
  let out = '';
  for (let i = 0; i < n; i += 1) {
    out += UNAMBIGUOUS_CODE_CHARS[bytes[i] % UNAMBIGUOUS_CODE_CHARS.length];
  }
  return out;
}

/**
 * Generates a URL-safe random campaign slug (e.g., `course-a7x3k9m2`).
 */
export function generateRandomCampaignSlug(prefix = 'box'): string {
  const cleanPrefix = prefix
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '')
    .replace(/^-+|-+$/g, '')
    .slice(0, 18) || 'box';
  const rand = bytesToHexLower(getRandomBytes(4));
  const candidate = `${cleanPrefix}-${rand}`;
  return CAMPAIGN_SLUG_RE.test(candidate) ? candidate : `box-${rand}`;
}

export interface SubmissionKeyBundle {
  receiptToken: string;
  idempotencyKey: string;
  fileSignature: string;
}

/**
 * Creates or rotates `(receiptToken, idempotencyKey)` strictly whenever the selected file OR target
 * campaign slug changes, preventing cross-campaign token reuse and `IDEMPOTENCY_PAYLOAD_MISMATCH`.
 */
export function rotateKeysOnFileChange(
  prev: SubmissionKeyBundle | null,
  fileName: string,
  sizeBytes: number,
  contentSha256: string,
  campaignSlug = ''
): SubmissionKeyBundle {
  const normSlug = campaignSlug.trim().toLowerCase();
  const sig = `${normSlug}:${fileName}:${sizeBytes}:${contentSha256.toLowerCase()}`;
  if (prev && prev.fileSignature === sig && HEX64_RE.test(prev.receiptToken) && UUID_RE.test(prev.idempotencyKey)) {
    return prev;
  }
  return {
    receiptToken: generateReceiptToken(),
    idempotencyKey: generateIdempotencyKey(),
    fileSignature: sig,
  };
}

export function sanitizeSubmissionMetadataFields(input: {
  title?: string;
  submitterAlias?: string;
  submitterNote?: string;
}): { title: string; submitterAlias: string; submitterNote: string } {
  const clean = (s: string | undefined, max: number) =>
    typeof s === 'string' ? s.replace(/\u0000/g, '').trim().slice(0, max) : '';
  return {
    title: clean(input.title, 140),
    submitterAlias: clean(input.submitterAlias, 40),
    submitterNote: clean(input.submitterNote, 500),
  };
}

export function mapInternalToPublicStatus(
  status: SubmissionInternalStatus
): SubmissionPublicStatus | null {
  if (status === 'erased') return null;
  if (status === 'approving') return 'pending';
  return status;
}

/**
 * Prototype-pollution-safe serializer/parser for opt-in personal-device receipt book.
 */
export function parseLocalReceiptBook(rawJson: string | null): SubmissionReceiptLocal[] {
  if (!rawJson || !rawJson.trim()) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const out: SubmissionReceiptLocal[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < parsed.length && out.length < 30; i += 1) {
    const item = parsed[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const keys = Object.keys(obj);
    let unsafe = false;
    for (let k = 0; k < keys.length; k += 1) {
      if (FORBIDDEN_KEYS.has(keys[k])) {
        unsafe = true;
        break;
      }
    }
    if (unsafe) continue;
    const submissionId = typeof obj.submissionId === 'string' ? obj.submissionId.trim().slice(0, 64) : '';
    const campaignSlug = typeof obj.campaignSlug === 'string' ? obj.campaignSlug.trim().toLowerCase().slice(0, 48) : '';
    const receiptToken = typeof obj.receiptToken === 'string' ? obj.receiptToken.trim().toLowerCase() : '';
    const idempotencyKey = typeof obj.idempotencyKey === 'string' ? obj.idempotencyKey.trim().toLowerCase() : '';
    const contentSha256 = typeof obj.contentSha256 === 'string' ? obj.contentSha256.trim().toLowerCase() : '';
    if (!submissionId || !HEX64_RE.test(receiptToken) || seen.has(submissionId)) continue;
    seen.add(submissionId);
    out.push({
      submissionId,
      campaignSlug,
      receiptToken,
      idempotencyKey: UUID_RE.test(idempotencyKey) ? idempotencyKey : '',
      fileName: typeof obj.fileName === 'string' ? obj.fileName.trim().slice(0, 140) : 'submission',
      title: typeof obj.title === 'string' ? obj.title.trim().slice(0, 140) : 'Untitled',
      contentSha256: HEX64_RE.test(contentSha256) ? contentSha256 : '',
      submittedAt: Number.isFinite(Number(obj.submittedAt)) ? Number(obj.submittedAt) : 0,
      expiresAt: Number.isFinite(Number(obj.expiresAt)) ? Number(obj.expiresAt) : 0,
    });
  }
  return out;
}

export function serializeLocalReceiptBook(entries: SubmissionReceiptLocal[]): string {
  return JSON.stringify(entries.slice(0, 30));
}

export function describeSubmissionErrorCode(code: string | undefined, isEn: boolean): string {
  const c = (code ?? '').trim().toUpperCase();
  const map: Record<string, [string, string]> = {
    MISSING_INTAKE_CODE: ['该投稿箱需要活动投稿码，请填写后再投递。', 'This campaign requires an intake code. Please enter it and retry.'],
    INVALID_INTAKE_CODE: ['投稿码不正确，请核对后重试。', 'Incorrect intake code. Please check and retry.'],
    INTAKE_CODE_REQUIRED: ['切换为「需口令」模式时必须设置 ≥8 位强投稿码。', 'A strong intake code (>= 8 chars) is required when enabling code protection.'],
    INTAKE_CODE_ROTATED: ['投稿箱验证策略已更新，请重新加载活动后再提交。', 'Campaign access policy changed while uploading. Reload the campaign and retry.'],
    INTAKE_CODE_LOCKED: ['当前网络在此投稿箱连续输错次数过多，请 15 分钟后再试或联系管理员解锁。', 'Too many wrong intake code attempts. Retry in 15 min or ask admin to unlock.'],
    CLASSROOM_RATE_LIMIT: ['当前网络本小时投递次数已达上限，请稍后再试。', 'Hourly submission limit reached for this network. Please retry later.'],
    RATE_LIMITED: ['当前投递通道繁忙，请稍后再试。', 'Submission gateway is temporarily busy. Please retry shortly.'],
    TURNSTILE_FAILED: ['人机验证未通过，请刷新后重试。', 'Human verification failed. Please refresh and retry.'],
    CAMPAIGN_CLOSED: ['该投稿箱已关闭或过期（已提交的回执仍可查询）。', 'This submission campaign is closed or expired (existing receipts can still be checked).'],
    INBOX_STORAGE_FULL: ['隔离收件箱存储池已达上限，请联系管理员清理审核队列后再交。', 'Quarantine storage pool is full. Ask admin to review/sweep pending items.'],
    INBOX_QUEUE_FULL: ['待审队列已满，请稍后再试。', 'Pending review queue is full. Please try again later.'],
    CAMPAIGN_QUOTA_EXCEEDED: ['该活动投稿配额已满，请联系管理员调整配额或清理旧稿。', 'Campaign quota reached. Contact admin to expand or clear items.'],
    DUPLICATE_PENDING: ['同一份文件已在待审队列中，无需重复投递。', 'This exact file is already pending review in this campaign.'],
    IDEMPOTENCY_PAYLOAD_MISMATCH: ['检测到更换了不同文件但沿用了旧幂等键，请重新选择文件后再提交。', 'File changed under the same idempotency key; re-select the file to rotate keys.'],
    REQUEST_IN_FLIGHT: ['相同投递正在处理中，请等待 5 秒后点击「恢复回执」查看结果。', 'Upload already in flight. Wait 5s and click Recover Receipt.'],
    SERVER_BUSY: ['当前并发上传通道已满，请 5 秒后重试。', 'Upload slots are busy; please retry in 5 seconds.'],
    WRITES_FROZEN: ['系统处于维护只读模式，暂时停止新投稿。', 'System is temporarily in read-only maintenance mode.'],
    ERR_LEGACY_FORMAT_MISMATCH: ['文件头与旧版 Office OLE2 二进制不符（疑似 HTML/RTF 伪装），请用 Office/WPS 另存为 .docx / .pptx / .pdf 后重传。', 'Legacy Office binary header mismatch (disguised HTML/RTF). Resave as .docx/.pptx/.pdf.'],
    PUBLISHED_MATERIAL_STILL_EXISTS: ['该稿件已转正发布在正式资料库中，请先删正式副本或勾选「同时删除正式副本」。', 'Published copy still exists in main library. Delete it first or enable "Also delete published copy".'],
  };
  const hit = map[c];
  if (hit) return isEn ? hit[1] : hit[0];
  return isEn ? `Request failed (${c || 'ERROR'}).` : `操作未能完成（${c || 'ERROR'}）。`;
}
