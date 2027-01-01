import { normalizeMaterialAnalysis } from '../core/materialsAnalyzer';
import {
  CAMPAIGN_SLUG_RE,
  HEX64_RE,
  isWeakIntakeCode,
  mapInternalToPublicStatus,
  UUID_RE,
} from '../core/submissionProtocol';
import {
  type CloudBackendConfig,
  defaultMimeForFormat,
  type MaterialFilePayload,
  type MaterialFormat,
  type MaterialsRepository,
} from '../data/materialsTypes';
import type {
  AdminSubmissionsPage,
  ApproveSubmissionInput,
  ApproveSubmissionResult,
  CreateCampaignInput,
  IntakeCampaignAdmin,
  IntakeCampaignPublic,
  SubmissionInternalStatus,
  SubmissionReceiptResponse,
  SubmissionRecordAdmin,
  SubmissionsRepository,
  SubmissionStatusPublic,
  SubmissionUploadInput,
  SweepResult,
  UpdateCampaignPatch,
} from '../data/submissionsTypes';
import { buildSupabaseApiHeaders, validateCloudConfig } from './cloudConfig';

const CLOUD_TIMEOUT_MS = 25_000;
const DEFAULT_LOCAL_CAP_BYTES = 300 * 1024 * 1024;
const ALL_FORMATS: MaterialFormat[] = [
  'md',
  'pdf',
  'docx',
  'pptx',
  'doc',
  'ppt',
  'html',
  'txt',
  'json',
];

export async function computeBytesSha256Hex(bytes: Uint8Array): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Pure deterministic fallback for constrained environments without WebCrypto
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < bytes.length; i += 1) {
    h1 = Math.imul(h1 ^ bytes[i], 2654435761);
    h2 = Math.imul(h2 ^ bytes[i], 1597334677);
  }
  const part = `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
  return `${part}${part}${part}${part}`;
}

interface StoredLocalCampaign extends IntakeCampaignAdmin {
  intakeCodeHash: string | null;
}

interface StoredLocalSubmission extends SubmissionRecordAdmin {
  receiptTokenHash: string | null;
  idempotencyKey: string | null;
  dedupKey: string | null;
  bytes: Uint8Array | null;
}

async function hashLocalSecret(scope: string, val: string): Promise<string> {
  return computeBytesSha256Hex(new TextEncoder().encode(`findeck-local-inbox:${scope}:${val.trim()}`));
}

/**
 * Full zero-cloud offline demo SubmissionsRepository (IndexedDB-optional / pure in-memory store).
 * Allows complete end-to-end demo of campaign creation, student write-only submission,
 * receipt recovery, withdraw, admin review/download/approve-to-local-library, reject, and privacy erasure.
 */
export class LocalIndexedDBSubmissionsAdapter implements SubmissionsRepository {
  readonly mode = 'local' as const;
  private readonly campaigns = new Map<string, StoredLocalCampaign>();
  private readonly submissions = new Map<string, StoredLocalSubmission>();
  private readonly localMaterialsRepo: MaterialsRepository | null;
  private physicalReservedBytes = 0;

  constructor(localMaterialsRepo?: MaterialsRepository) {
    this.localMaterialsRepo = localMaterialsRepo ?? null;
  }

  private toPublicCamp(c: StoredLocalCampaign): IntakeCampaignPublic {
    return {
      id: c.id,
      slug: c.slug,
      title: c.title,
      description: c.description,
      requireIntakeCode: c.requireIntakeCode !== false,
      maxFileBytes: c.maxFileBytes,
      allowedFormats: [...c.allowedFormats],
      defaultDocType: c.defaultDocType,
      dedupEnabled: c.dedupEnabled,
      expiresAt: c.expiresAt,
    };
  }

  private toAdminCamp(c: StoredLocalCampaign): IntakeCampaignAdmin {
    const { intakeCodeHash: _h, ...rest } = c;
    return {
      ...rest,
      requireIntakeCode: c.requireIntakeCode !== false,
      allowedFormats: [...rest.allowedFormats],
    };
  }

  private toAdminSub(s: StoredLocalSubmission): SubmissionRecordAdmin {
    const { receiptTokenHash: _r, idempotencyKey: _i, dedupKey: _d, bytes: _b, ...rest } = s;
    return { ...rest };
  }

  private findCampaignBySlug(slug: string): StoredLocalCampaign | null {
    const target = slug.trim().toLowerCase();
    for (const c of this.campaigns.values()) {
      if (c.slug === target) return c;
    }
    return null;
  }

  async listOpenCampaigns(): Promise<IntakeCampaignPublic[]> {
    const now = Date.now();
    return Array.from(this.campaigns.values())
      .filter((c) => c.enabled && c.requireIntakeCode === false && (c.expiresAt === null || c.expiresAt > now))
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 20)
      .map((c) => this.toPublicCamp(c));
  }

  async getPublicCampaign(slug: string): Promise<IntakeCampaignPublic | null> {
    const c = this.findCampaignBySlug(slug);
    if (!c || !c.enabled || (c.expiresAt !== null && c.expiresAt <= Date.now())) {
      return null;
    }
    return this.toPublicCamp(c);
  }

  async submitMaterial(input: SubmissionUploadInput): Promise<SubmissionReceiptResponse> {
    const camp = this.findCampaignBySlug(input.campaignSlug);
    if (!camp || !camp.enabled || (camp.expiresAt !== null && camp.expiresAt <= Date.now())) {
      throw new Error('CAMPAIGN_CLOSED');
    }
    const token = input.receiptToken.trim().toLowerCase();
    const idem = input.idempotencyKey.trim().toLowerCase();
    const sha = input.contentSha256.trim().toLowerCase();
    if (!HEX64_RE.test(token) || !UUID_RE.test(idem) || !HEX64_RE.test(sha)) {
      throw new Error('INVALID_SUBMISSION_HEADERS');
    }
    if (camp.requireIntakeCode !== false) {
      const code = (input.intakeCode ?? '').trim();
      if (!code) {
        throw new Error('MISSING_INTAKE_CODE');
      }
      const codeHash = await hashLocalSecret(`code:${camp.id}`, code);
      if (!camp.intakeCodeHash || codeHash !== camp.intakeCodeHash) {
        throw new Error('INVALID_INTAKE_CODE');
      }
    }

    const receiptHash = await hashLocalSecret('receipt', token);
    const actualSha = await computeBytesSha256Hex(input.bytes);
    if (actualSha !== sha) {
      throw new Error('HASH_MISMATCH');
    }

    // Early idempotency replay check
    for (const s of this.submissions.values()) {
      if (s.campaignId === camp.id && s.idempotencyKey === idem) {
        if (s.receiptTokenHash !== receiptHash) throw new Error('IDEMPOTENCY_KEY_CONFLICT');
        if (s.contentSha256 !== sha) throw new Error('IDEMPOTENCY_PAYLOAD_MISMATCH');
        return {
          submissionId: s.id,
          status: mapInternalToPublicStatus(s.status) ?? 'withdrawn',
          fileName: s.fileName,
          sizeBytes: s.sizeBytes,
          contentSha256: sha,
          expiresAt: s.expiresAt,
          idempotentReplay: true,
        };
      }
    }

    if (camp.dedupEnabled) {
      for (const s of this.submissions.values()) {
        if (s.campaignId === camp.id && (s.status === 'pending' || s.status === 'approving') && s.dedupKey === sha) {
          throw new Error('DUPLICATE_PENDING');
        }
      }
    }
    if (input.bytes.byteLength > camp.maxFileBytes) {
      throw new Error('FILE_TOO_LARGE');
    }
    if (camp.usedItems + 1 > camp.maxItems || camp.usedBytes + input.bytes.byteLength > camp.quotaBytes) {
      throw new Error('CAMPAIGN_QUOTA_EXCEEDED');
    }
    if (this.physicalReservedBytes + input.bytes.byteLength > DEFAULT_LOCAL_CAP_BYTES) {
      throw new Error('INBOX_STORAGE_FULL');
    }

    const now = Date.now();
    const id = `sub_${now.toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    const copy = new Uint8Array(input.bytes.byteLength);
    copy.set(input.bytes);
    const parseStatus = input.format === 'doc' || input.format === 'ppt' ? 'legacy_binary' : 'parsed';
    const indexingPolicy = parseStatus === 'legacy_binary' ? 'skip' : 'indexable';

    const record: StoredLocalSubmission = {
      id,
      campaignId: camp.id,
      title: input.title.trim().slice(0, 140) || input.fileName,
      fileName: input.fileName,
      format: input.format,
      parseStatus,
      indexingPolicy,
      mimeType: defaultMimeForFormat(input.format),
      sizeBytes: copy.byteLength,
      docType: input.docType,
      moduleTag: input.moduleTag,
      submitterAlias: (input.submitterAlias ?? '').trim().slice(0, 40),
      submitterNote: (input.submitterNote ?? '').trim().slice(0, 500),
      contentSha256: sha,
      contentSha256Prefix: sha.slice(0, 12),
      draftAnalysisTrust: input.draftAnalysis ? 'untrusted_client_draft' : null,
      draftAnalysis: input.draftAnalysis ? normalizeMaterialAnalysis(input.draftAnalysis) : null,
      previewExcerpt: (input.previewExcerpt ?? '').slice(0, 8000),
      status: 'pending',
      publicStatus: 'pending',
      reviewNote: '',
      publishedMaterialId: null,
      quotaReleased: false,
      storageReleased: false,
      createdAt: now,
      reviewedAt: null,
      expiresAt: now + 30 * 24 * 60 * 60 * 1000,
      receiptTokenHash: receiptHash,
      idempotencyKey: idem,
      dedupKey: camp.dedupEnabled ? sha : null,
      bytes: copy,
    };

    camp.usedItems += 1;
    camp.usedBytes += copy.byteLength;
    camp.updatedAt = now;
    this.physicalReservedBytes += copy.byteLength;
    this.submissions.set(id, record);

    return {
      submissionId: id,
      status: 'pending',
      fileName: record.fileName,
      sizeBytes: record.sizeBytes,
      contentSha256: sha,
      expiresAt: record.expiresAt,
      idempotentReplay: false,
    };
  }

  async recoverByIdempotency(
    slug: string,
    idempotencyKey: string,
    receiptToken: string
  ): Promise<
    | { kind: 'committed'; receipt: SubmissionReceiptResponse }
    | { kind: 'in_flight'; retryAfterSec: number }
    | { kind: 'not_found' }
  > {
    const camp = this.findCampaignBySlug(slug);
    if (!camp) return { kind: 'not_found' };
    const receiptHash = await hashLocalSecret('receipt', receiptToken.trim().toLowerCase());
    const idem = idempotencyKey.trim().toLowerCase();
    for (const s of this.submissions.values()) {
      const pub = mapInternalToPublicStatus(s.status);
      if (s.campaignId === camp.id && s.idempotencyKey === idem && pub && s.receiptTokenHash === receiptHash) {
        return {
          kind: 'committed',
          receipt: {
            submissionId: s.id,
            status: pub,
            fileName: s.fileName,
            sizeBytes: s.sizeBytes,
            contentSha256: s.contentSha256 ?? '',
            expiresAt: s.expiresAt,
            idempotentReplay: true,
          },
        };
      }
    }
    return { kind: 'not_found' };
  }

  async getSubmissionStatus(
    submissionId: string,
    receiptToken: string
  ): Promise<SubmissionStatusPublic | null> {
    const s = this.submissions.get(submissionId);
    if (!s || s.status === 'erased') return null;
    const receiptHash = await hashLocalSecret('receipt', receiptToken.trim().toLowerCase());
    if (s.receiptTokenHash !== receiptHash) return null;
    const pubStatus = mapInternalToPublicStatus(s.status);
    if (!pubStatus) return null;
    return {
      submissionId: s.id,
      title: s.title,
      fileName: s.fileName,
      format: s.format,
      sizeBytes: s.sizeBytes,
      status: pubStatus,
      reviewNote: s.reviewNote,
      publishedMaterialId: pubStatus === 'approved' ? s.publishedMaterialId : null,
      createdAt: s.createdAt,
      reviewedAt: s.reviewedAt,
      expiresAt: s.expiresAt,
    };
  }

  private releaseLocalLogical(s: StoredLocalSubmission): void {
    if (s.quotaReleased) return;
    s.quotaReleased = true;
    const camp = this.campaigns.get(s.campaignId);
    if (camp) {
      camp.usedItems = Math.max(0, camp.usedItems - 1);
      camp.usedBytes = Math.max(0, camp.usedBytes - s.sizeBytes);
    }
  }

  private releaseLocalPhysical(s: StoredLocalSubmission): void {
    if (s.storageReleased) return;
    s.storageReleased = true;
    s.bytes = null;
    this.physicalReservedBytes = Math.max(0, this.physicalReservedBytes - s.sizeBytes);
  }

  async withdrawSubmission(
    submissionId: string,
    receiptToken: string
  ): Promise<{ withdrawn: boolean; storageCleanupOk: boolean }> {
    const s = this.submissions.get(submissionId);
    const receiptHash = await hashLocalSecret('receipt', receiptToken.trim().toLowerCase());
    if (!s || s.status === 'erased' || s.receiptTokenHash !== receiptHash) {
      throw new Error('NOT_FOUND');
    }
    if (s.status !== 'pending') {
      throw new Error('NOT_WITHDRAWABLE');
    }
    s.status = 'withdrawn';
    s.publicStatus = 'withdrawn';
    s.reviewedAt = Date.now();
    this.releaseLocalLogical(s);
    this.releaseLocalPhysical(s);
    return { withdrawn: true, storageCleanupOk: true };
  }

  async listCampaigns(): Promise<IntakeCampaignAdmin[]> {
    return Array.from(this.campaigns.values())
      .map((c) => this.toAdminCamp(c))
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  async createCampaign(input: CreateCampaignInput): Promise<IntakeCampaignAdmin> {
    const slug = input.slug.trim().toLowerCase();
    if (!CAMPAIGN_SLUG_RE.test(slug)) {
      throw new Error('INVALID_SLUG');
    }
    if (this.findCampaignBySlug(slug)) {
      throw new Error('SLUG_ALREADY_EXISTS');
    }
    const requireIntakeCode = input.requireIntakeCode !== false;
    const rawCode = (input.intakeCode ?? '').trim();
    if (requireIntakeCode && isWeakIntakeCode(rawCode)) {
      throw new Error('WEAK_INTAKE_CODE');
    }
    const now = Date.now();
    const id = `cmp_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const camp: StoredLocalCampaign = {
      id,
      slug,
      title: input.title.trim().slice(0, 120) || slug,
      description: (input.description ?? '').trim().slice(0, 400),
      requireIntakeCode,
      intakeCodeHash: requireIntakeCode ? await hashLocalSecret(`code:${id}`, rawCode) : null,
      enabled: true,
      dedupEnabled: input.dedupEnabled !== false,
      expiresAt: input.expiresAt ?? null,
      maxFileBytes: Math.min(15 * 1024 * 1024, Math.max(1024, input.maxFileBytes ?? 10 * 1024 * 1024)),
      ipHourlyLimit: Math.max(
        1,
        Math.min(requireIntakeCode ? 1000 : 60, Math.floor(input.ipHourlyLimit ?? (requireIntakeCode ? 60 : 10)))
      ),
      quotaBytes: input.quotaBytes ?? 100 * 1024 * 1024,
      usedBytes: 0,
      maxItems: input.maxItems ?? 30,
      usedItems: 0,
      allowedFormats: input.allowedFormats?.length ? [...input.allowedFormats] : [...ALL_FORMATS],
      defaultDocType: input.defaultDocType ?? 'general',
      createdAt: now,
      updatedAt: now,
    };
    this.campaigns.set(id, camp);
    return this.toAdminCamp(camp);
  }

  async updateCampaign(id: string, patch: UpdateCampaignPatch): Promise<IntakeCampaignAdmin> {
    // Pre-hash asynchronously BEFORE reading & mutating `camp` so the Map read-validate-write section is 100% synchronous (zero async interleaving!)
    const trimmedPatchCode = typeof patch.intakeCode === 'string' ? patch.intakeCode.trim() : '';
    let preHashedCode: string | null = null;
    if (trimmedPatchCode && patch.requireIntakeCode !== false) {
      if (isWeakIntakeCode(trimmedPatchCode)) throw new Error('WEAK_INTAKE_CODE');
      preHashedCode = await hashLocalSecret(`code:${id}`, trimmedPatchCode);
    }

    const camp = this.campaigns.get(id);
    if (!camp) throw new Error('CAMPAIGN_NOT_FOUND');

    const curRequire = camp.requireIntakeCode !== false;
    const nextRequire = patch.requireIntakeCode !== undefined ? patch.requireIntakeCode : curRequire;
    let nextCodeHash: string | null = null;
    if (nextRequire) {
      if (preHashedCode) {
        nextCodeHash = preHashedCode;
      } else if (camp.intakeCodeHash) {
        nextCodeHash = camp.intakeCodeHash;
      } else {
        throw new Error('INTAKE_CODE_REQUIRED');
      }
    }

    if (patch.title !== undefined && patch.title.trim()) camp.title = patch.title.trim().slice(0, 120);
    if (patch.description !== undefined) camp.description = patch.description.trim().slice(0, 400);
    if (patch.enabled !== undefined) camp.enabled = patch.enabled;
    if (patch.dedupEnabled !== undefined) camp.dedupEnabled = patch.dedupEnabled;
    if (patch.expiresAt !== undefined) camp.expiresAt = patch.expiresAt;
    if (patch.maxFileBytes !== undefined) camp.maxFileBytes = patch.maxFileBytes;
    if (patch.ipHourlyLimit !== undefined) {
      camp.ipHourlyLimit = Math.max(1, Math.min(nextRequire ? 1000 : 60, Math.floor(patch.ipHourlyLimit)));
    } else if (curRequire && !nextRequire) {
      camp.ipHourlyLimit = Math.min(camp.ipHourlyLimit, 10);
    } else if (!nextRequire) {
      camp.ipHourlyLimit = Math.min(camp.ipHourlyLimit, 60);
    }
    if (patch.quotaBytes !== undefined) camp.quotaBytes = patch.quotaBytes;
    if (patch.maxItems !== undefined) camp.maxItems = patch.maxItems;
    if (patch.allowedFormats?.length) camp.allowedFormats = [...patch.allowedFormats];
    if (patch.defaultDocType) camp.defaultDocType = patch.defaultDocType;
    camp.requireIntakeCode = nextRequire;
    camp.intakeCodeHash = nextCodeHash;
    camp.updatedAt = Date.now();
    return this.toAdminCamp(camp);
  }

  async deleteCampaign(id: string): Promise<void> {
    for (const s of this.submissions.values()) {
      if (s.campaignId === id) {
        throw new Error('ON_DELETE_RESTRICT: Campaign still has submission records.');
      }
    }
    this.campaigns.delete(id);
  }

  async unlockCampaignRateLimit(): Promise<void> {
    // No-op in local offline demo
  }

  async listAdminSubmissions(options?: {
    status?: SubmissionInternalStatus | 'all';
    campaignId?: string;
    cursorCreatedAt?: number;
    cursorId?: string;
    limit?: number;
  }): Promise<AdminSubmissionsPage> {
    const limit = Math.max(1, Math.min(50, options?.limit ?? 30));
    let list = Array.from(this.submissions.values());
    if (options?.status && options.status !== 'all') {
      list = list.filter((s) => s.status === options.status);
    }
    if (options?.campaignId) {
      list = list.filter((s) => s.campaignId === options.campaignId);
    }
    if (typeof options?.cursorCreatedAt === 'number' && Number.isFinite(options.cursorCreatedAt)) {
      const ts = Math.floor(options.cursorCreatedAt);
      const cid = (options.cursorId ?? '').trim();
      list = list.filter((s) =>
        cid ? s.createdAt < ts || (s.createdAt === ts && s.id < cid) : s.createdAt < ts
      );
    }
    list.sort((a, b) => {
      if (b.createdAt !== a.createdAt) return b.createdAt - a.createdAt;
      return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
    });
    const hasMore = list.length > limit;
    const page = hasMore ? list.slice(0, limit) : list;
    const last = page[page.length - 1];

    let logicalCount = 0;
    let logicalBytes = 0;
    for (const s of this.submissions.values()) {
      if (!s.quotaReleased) {
        logicalCount += 1;
        logicalBytes += s.sizeBytes;
      }
    }

    return {
      submissions: page.map((s) => this.toAdminSub(s)),
      nextCursorCreatedAt: hasMore && last ? last.createdAt : null,
      nextCursorId: hasMore && last ? last.id : null,
      stats: {
        logicalCount,
        logicalBytes,
        physicalReservedBytes: this.physicalReservedBytes,
        physicalCapBytes: DEFAULT_LOCAL_CAP_BYTES,
        pendingDeleteQueueCount: 0,
        schedulingMode: 'manual_on_demand',
      },
    };
  }

  async downloadAdminSubmissionFile(
    submissionId: string,
    _adminToken?: string,
    options?: { signal?: AbortSignal }
  ): Promise<MaterialFilePayload | null> {
    if (options?.signal?.aborted) {
      const err = new Error('Download aborted');
      err.name = 'AbortError';
      throw err;
    }
    const s = this.submissions.get(submissionId);
    if (!s || s.status === 'erased' || s.storageReleased || !s.bytes) return null;
    const copy = new Uint8Array(s.bytes.byteLength);
    copy.set(s.bytes);
    return {
      bytes: copy,
      mimeType: 'application/octet-stream',
      fileName: s.fileName,
    };
  }

  async approveSubmission(
    submissionId: string,
    input: ApproveSubmissionInput
  ): Promise<ApproveSubmissionResult> {
    const s = this.submissions.get(submissionId);
    if (!s || s.status === 'erased') throw new Error('NOT_FOUND');
    if (s.status === 'approved') {
      return { ok: true, idempotentReplay: true, material: null, submission: this.toAdminSub(s), isolationCleanupOk: true };
    }
    if (s.status !== 'pending' || !s.bytes) {
      throw new Error('INVALID_STATE');
    }

    let published: ApproveSubmissionResult['material'] = null;
    if (this.localMaterialsRepo) {
      const baseAnalysis =
        input.analysis ??
        (input.useDraftAnalysis === true ? s.draftAnalysis : null) ??
        { docType: s.docType, summary: input.title?.trim() || s.title };
      const analysis = normalizeMaterialAnalysis(baseAnalysis);
      published = await this.localMaterialsRepo.uploadMaterial({
        title: input.title?.trim() || s.title,
        fileName: s.fileName,
        format: s.format,
        parseStatus: s.parseStatus,
        indexingPolicy: s.indexingPolicy,
        mimeType: s.mimeType,
        bytes: s.bytes,
        docType: input.docType ?? s.docType,
        moduleTag: input.moduleTag ?? s.moduleTag,
        visibility: input.visibility,
        passcode: input.passcode,
        analysis,
        rawText: s.parseStatus === 'legacy_binary' ? '' : (input.verifiedRawText ?? s.previewExcerpt ?? ''),
      });
    }

    s.status = 'approved';
    s.publicStatus = 'approved';
    s.publishedMaterialId = published?.id ?? `local_pub_${s.id}`;
    s.reviewNote = (input.reviewNote ?? '').trim().slice(0, 200);
    s.reviewedAt = Date.now();
    this.releaseLocalLogical(s);
    this.releaseLocalPhysical(s);

    return {
      ok: true,
      idempotentReplay: false,
      material: published,
      submission: this.toAdminSub(s),
      isolationCleanupOk: true,
    };
  }

  async resolveSubmissionOffline(
    submissionId: string,
    reviewNote = ''
  ): Promise<SubmissionRecordAdmin | null> {
    const s = this.submissions.get(submissionId);
    if (!s || s.status !== 'pending') throw new Error('INVALID_STATE');
    s.status = 'archived_offline';
    s.publicStatus = 'archived_offline';
    s.reviewNote = reviewNote.trim().slice(0, 200);
    s.reviewedAt = Date.now();
    this.releaseLocalLogical(s);
    this.releaseLocalPhysical(s);
    return this.toAdminSub(s);
  }

  async rejectSubmission(
    submissionId: string,
    reviewNote = ''
  ): Promise<SubmissionRecordAdmin | null> {
    const s = this.submissions.get(submissionId);
    if (!s || s.status !== 'pending') throw new Error('INVALID_STATE');
    s.status = 'rejected';
    s.publicStatus = 'rejected';
    s.reviewNote = reviewNote.trim().slice(0, 200);
    s.reviewedAt = Date.now();
    this.releaseLocalLogical(s);
    this.releaseLocalPhysical(s);
    return this.toAdminSub(s);
  }

  async eraseSubmissionPrivacy(
    submissionId: string,
    options?: { alsoDeletePublished?: boolean }
  ): Promise<{ ok: boolean; status: 'erased'; idempotent: boolean }> {
    const s = this.submissions.get(submissionId);
    if (!s) throw new Error('NOT_FOUND');
    if (s.status === 'erased') {
      return { ok: true, status: 'erased', idempotent: true };
    }
    if (s.status === 'approved' && s.publishedMaterialId && this.localMaterialsRepo) {
      const existing = await this.localMaterialsRepo.getMaterialDetail?.(s.publishedMaterialId).catch(() => null);
      if (existing) {
        if (!options?.alsoDeletePublished) {
          throw new Error('PUBLISHED_MATERIAL_STILL_EXISTS');
        }
        await this.localMaterialsRepo.deleteMaterial(s.publishedMaterialId);
      }
    }
    this.releaseLocalLogical(s);
    this.releaseLocalPhysical(s);
    s.title = '[ERASED]';
    s.fileName = 'erased';
    s.submitterAlias = '';
    s.submitterNote = '';
    s.draftAnalysis = null;
    s.draftAnalysisTrust = null;
    s.previewExcerpt = '';
    s.reviewNote = '';
    s.receiptTokenHash = null;
    s.idempotencyKey = null;
    s.dedupKey = null;
    s.publishedMaterialId = null;
    s.contentSha256 = null;
    s.contentSha256Prefix = null;
    s.status = 'erased';
    s.publicStatus = null;
    s.reviewedAt = Date.now();
    return { ok: true, status: 'erased', idempotent: false };
  }

  async triggerSweep(): Promise<SweepResult> {
    return {
      ok: true,
      maintenance: { reclaimedLeases: 0, expiredPending: 0, purgedErased: 0 },
      deleteQueueDrained: { claimed: 0, deleted: 0, failed: 0, noop: 0 },
      schedulingMode: 'manual_on_demand',
    };
  }
}

/**
 * Production Supabase Edge Function SubmissionsRepository adapter.
 */
export class SupabaseSubmissionsAdapter implements SubmissionsRepository {
  readonly mode = 'cloud' as const;
  private readonly baseEndpoint: string;
  private readonly anonKey: string;
  private readonly fetchImpl: typeof fetch;

  constructor(config: CloudBackendConfig, fetchImpl: typeof fetch = globalThis.fetch.bind(globalThis)) {
    const valid = validateCloudConfig(config);
    if (!valid.ok) throw new Error(valid.error);
    this.baseEndpoint = `${valid.config.supabaseUrl}/functions/v1/${valid.config.functionName}`;
    this.anonKey = valid.config.supabaseAnonKey;
    this.fetchImpl = fetchImpl;
  }

  private headers(extra?: Record<string, string>): Record<string, string> {
    return buildSupabaseApiHeaders(this.anonKey, extra);
  }

  private async request(
    url: string,
    init: RequestInit,
    externalSignal?: AbortSignal
  ): Promise<Response> {
    if (externalSignal?.aborted) {
      const abortErr = new Error('Request aborted');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), CLOUD_TIMEOUT_MS) : null;
    const onExternalAbort = (): void => {
      ctrl?.abort();
    };
    if (ctrl && externalSignal) {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
    try {
      return await this.fetchImpl(url, ctrl ? { ...init, signal: ctrl.signal } : init);
    } finally {
      if (timer) clearTimeout(timer);
      if (ctrl && externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    }
  }

  private async throwResponseError(res: Response): Promise<never> {
    let code = '';
    let msg = `HTTP ${res.status}`;
    try {
      const json = (await res.json()) as { code?: string; error?: string };
      if (json.code) code = json.code;
      if (json.error) msg = json.error;
    } catch {
      // ignore
    }
    const err = new Error(code ? `${code}: ${msg}` : msg) as Error & { code?: string; status?: number };
    err.code = code;
    err.status = res.status;
    throw err;
  }

  private normalizeCampaign<T extends IntakeCampaignPublic>(c: T): T {
    return {
      ...c,
      requireIntakeCode: c.requireIntakeCode !== false,
    };
  }

  async listOpenCampaigns(): Promise<IntakeCampaignPublic[]> {
    const res = await this.request(`${this.baseEndpoint}/campaigns`, {
      method: 'GET',
      headers: this.headers(),
    });
    if (res.status === 404) return [];
    if (!res.ok) await this.throwResponseError(res);
    const data = (await res.json()) as { campaigns?: IntakeCampaignPublic[] };
    return Array.isArray(data.campaigns)
      ? data.campaigns
          .map((c) => this.normalizeCampaign(c))
          .filter((c) => c.requireIntakeCode === false)
      : [];
  }

  async getPublicCampaign(slug: string): Promise<IntakeCampaignPublic | null> {
    const res = await this.request(`${this.baseEndpoint}/campaigns/${encodeURIComponent(slug.toLowerCase())}`, {
      method: 'GET',
      headers: this.headers(),
    });
    if (res.status === 404) return null;
    if (!res.ok) await this.throwResponseError(res);
    const data = (await res.json()) as { campaign?: IntakeCampaignPublic | null };
    return data.campaign ? this.normalizeCampaign(data.campaign) : null;
  }

  async submitMaterial(input: SubmissionUploadInput): Promise<SubmissionReceiptResponse> {
    const form = new FormData();
    const copy = new Uint8Array(input.bytes.byteLength);
    copy.set(input.bytes);
    const blob = new Blob([copy.buffer], { type: defaultMimeForFormat(input.format) });
    form.append('file', blob, input.fileName);
    form.append(
      'metadata',
      JSON.stringify({
        title: input.title,
        fileName: input.fileName,
        format: input.format,
        docType: input.docType,
        moduleTag: input.moduleTag,
        submitterAlias: input.submitterAlias,
        submitterNote: input.submitterNote,
        draftAnalysis: input.draftAnalysis,
        previewExcerpt: input.previewExcerpt,
      })
    );

    const extra: Record<string, string> = {
      'x-receipt-token': input.receiptToken.trim().toLowerCase(),
      'x-idempotency-key': input.idempotencyKey.trim().toLowerCase(),
      'x-content-sha256': input.contentSha256.trim().toLowerCase(),
    };
    const trimmedCode = (input.intakeCode ?? '').trim();
    if (trimmedCode) {
      extra['x-intake-code'] = trimmedCode;
    }
    if (input.turnstileToken?.trim()) {
      extra['x-turnstile-token'] = input.turnstileToken.trim();
    }

    const res = await this.request(
      `${this.baseEndpoint}/campaigns/${encodeURIComponent(input.campaignSlug.toLowerCase())}/submissions`,
      {
        method: 'POST',
        headers: this.headers(extra),
        body: form,
      }
    );
    if (!res.ok) await this.throwResponseError(res);
    return (await res.json()) as SubmissionReceiptResponse;
  }

  async recoverByIdempotency(
    slug: string,
    idempotencyKey: string,
    receiptToken: string
  ): Promise<
    | { kind: 'committed'; receipt: SubmissionReceiptResponse }
    | { kind: 'in_flight'; retryAfterSec: number }
    | { kind: 'not_found' }
  > {
    const res = await this.request(
      `${this.baseEndpoint}/campaigns/${encodeURIComponent(slug.toLowerCase())}/submissions/by-idempotency/${encodeURIComponent(idempotencyKey.toLowerCase())}`,
      {
        method: 'GET',
        headers: this.headers({ 'x-receipt-token': receiptToken.trim().toLowerCase() }),
      }
    );
    if (res.status === 404) return { kind: 'not_found' };
    if (res.status === 202) {
      const data = (await res.json()) as { retryAfterSec?: number };
      return { kind: 'in_flight', retryAfterSec: data.retryAfterSec ?? 5 };
    }
    if (!res.ok) await this.throwResponseError(res);
    const receipt = (await res.json()) as SubmissionReceiptResponse;
    return { kind: 'committed', receipt: { ...receipt, idempotentReplay: true } };
  }

  async getSubmissionStatus(
    submissionId: string,
    receiptToken: string
  ): Promise<SubmissionStatusPublic | null> {
    const res = await this.request(
      `${this.baseEndpoint}/submissions/${encodeURIComponent(submissionId)}/status`,
      {
        method: 'GET',
        headers: this.headers({ 'x-receipt-token': receiptToken.trim().toLowerCase() }),
      }
    );
    if (res.status === 404) return null;
    if (!res.ok) await this.throwResponseError(res);
    return (await res.json()) as SubmissionStatusPublic;
  }

  async withdrawSubmission(
    submissionId: string,
    receiptToken: string
  ): Promise<{ withdrawn: boolean; storageCleanupOk: boolean }> {
    const res = await this.request(
      `${this.baseEndpoint}/submissions/${encodeURIComponent(submissionId)}`,
      {
        method: 'DELETE',
        headers: this.headers({ 'x-receipt-token': receiptToken.trim().toLowerCase() }),
      }
    );
    if (!res.ok) await this.throwResponseError(res);
    return (await res.json()) as { withdrawn: boolean; storageCleanupOk: boolean };
  }

  async listCampaigns(adminToken?: string): Promise<IntakeCampaignAdmin[]> {
    const res = await this.request(`${this.baseEndpoint}/admin/campaigns`, {
      method: 'GET',
      headers: this.headers({ 'x-admin-token': (adminToken ?? '').trim() }),
    });
    if (!res.ok) await this.throwResponseError(res);
    const data = (await res.json()) as { campaigns: IntakeCampaignAdmin[] };
    return (data.campaigns ?? []).map((c) => this.normalizeCampaign(c));
  }

  async createCampaign(input: CreateCampaignInput, adminToken?: string): Promise<IntakeCampaignAdmin> {
    const res = await this.request(`${this.baseEndpoint}/admin/campaigns`, {
      method: 'POST',
      headers: this.headers({
        'x-admin-token': (adminToken ?? '').trim(),
        'Content-Type': 'application/json',
      }),
      body: JSON.stringify(input),
    });
    if (!res.ok) await this.throwResponseError(res);
    const data = (await res.json()) as { campaign: IntakeCampaignAdmin };
    return this.normalizeCampaign(data.campaign);
  }

  async updateCampaign(
    id: string,
    patch: UpdateCampaignPatch,
    adminToken?: string
  ): Promise<IntakeCampaignAdmin> {
    const res = await this.request(`${this.baseEndpoint}/admin/campaigns/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: this.headers({
        'x-admin-token': (adminToken ?? '').trim(),
        'Content-Type': 'application/json',
      }),
      body: JSON.stringify(patch),
    });
    if (!res.ok) await this.throwResponseError(res);
    const data = (await res.json()) as { campaign: IntakeCampaignAdmin };
    return this.normalizeCampaign(data.campaign);
  }

  async deleteCampaign(id: string, adminToken?: string): Promise<void> {
    const res = await this.request(`${this.baseEndpoint}/admin/campaigns/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: this.headers({ 'x-admin-token': (adminToken ?? '').trim() }),
    });
    if (!res.ok) await this.throwResponseError(res);
  }

  async unlockCampaignRateLimit(id: string, ip?: string, adminToken?: string): Promise<void> {
    const res = await this.request(
      `${this.baseEndpoint}/admin/campaigns/${encodeURIComponent(id)}/unlock-ratelimit`,
      {
        method: 'POST',
        headers: this.headers({
          'x-admin-token': (adminToken ?? '').trim(),
          'Content-Type': 'application/json',
        }),
        body: JSON.stringify(ip ? { ip } : {}),
      }
    );
    if (!res.ok) await this.throwResponseError(res);
  }

  async listAdminSubmissions(
    options?: {
      status?: SubmissionInternalStatus | 'all';
      campaignId?: string;
      cursorCreatedAt?: number;
      cursorId?: string;
      limit?: number;
    },
    adminToken?: string
  ): Promise<AdminSubmissionsPage> {
    const params: string[] = [];
    if (options?.status && options.status !== 'all') params.push(`status=${encodeURIComponent(options.status)}`);
    if (options?.campaignId) params.push(`campaignId=${encodeURIComponent(options.campaignId)}`);
    if (options?.cursorCreatedAt) params.push(`cursorCreatedAt=${Math.floor(options.cursorCreatedAt)}`);
    if (options?.cursorId) params.push(`cursorId=${encodeURIComponent(options.cursorId)}`);
    if (options?.limit) params.push(`limit=${Math.floor(options.limit)}`);
    const qs = params.length ? `?${params.join('&')}` : '';
    const res = await this.request(`${this.baseEndpoint}/admin/submissions${qs}`, {
      method: 'GET',
      headers: this.headers({ 'x-admin-token': (adminToken ?? '').trim() }),
    });
    if (!res.ok) await this.throwResponseError(res);
    return (await res.json()) as AdminSubmissionsPage;
  }

  async downloadAdminSubmissionFile(
    submissionId: string,
    adminToken?: string,
    options?: { signal?: AbortSignal }
  ): Promise<MaterialFilePayload | null> {
    const externalSignal = options?.signal;
    if (externalSignal?.aborted) {
      const abortErr = new Error('Request aborted');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), CLOUD_TIMEOUT_MS) : null;
    const onExternalAbort = (): void => {
      ctrl?.abort();
    };
    if (ctrl && externalSignal) {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
    try {
      const res = await this.fetchImpl(
        `${this.baseEndpoint}/admin/submissions/${encodeURIComponent(submissionId)}/file`,
        {
          method: 'GET',
          headers: this.headers({ 'x-admin-token': (adminToken ?? '').trim() }),
          ...(ctrl ? { signal: ctrl.signal } : {}),
        }
      );
      if (res.status === 404 || res.status === 410) return null;
      if (!res.ok) await this.throwResponseError(res);
      const cd = res.headers.get('Content-Disposition') ?? '';
      const match = /filename\*=UTF-8''([^\s;]+)/i.exec(cd);
      let fileName = `${submissionId}.bin`;
      if (match?.[1]) {
        try {
          fileName = decodeURIComponent(match[1]);
        } catch {
          // ignore
        }
      }
      const buf = await res.arrayBuffer();
      return {
        bytes: new Uint8Array(buf),
        mimeType: 'application/octet-stream',
        fileName,
      };
    } finally {
      if (timer) clearTimeout(timer);
      if (ctrl && externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    }
  }

  async approveSubmission(
    submissionId: string,
    input: ApproveSubmissionInput,
    adminToken?: string
  ): Promise<ApproveSubmissionResult> {
    const res = await this.request(
      `${this.baseEndpoint}/admin/submissions/${encodeURIComponent(submissionId)}/approve`,
      {
        method: 'POST',
        headers: this.headers({
          'x-admin-token': (adminToken ?? '').trim(),
          'Content-Type': 'application/json',
        }),
        body: JSON.stringify(input),
      }
    );
    if (!res.ok) await this.throwResponseError(res);
    return (await res.json()) as ApproveSubmissionResult;
  }

  async resolveSubmissionOffline(
    submissionId: string,
    reviewNote?: string,
    adminToken?: string
  ): Promise<SubmissionRecordAdmin | null> {
    const res = await this.request(
      `${this.baseEndpoint}/admin/submissions/${encodeURIComponent(submissionId)}/resolve`,
      {
        method: 'POST',
        headers: this.headers({
          'x-admin-token': (adminToken ?? '').trim(),
          'Content-Type': 'application/json',
        }),
        body: JSON.stringify({ reviewNote }),
      }
    );
    if (!res.ok) await this.throwResponseError(res);
    const data = (await res.json()) as { submission?: SubmissionRecordAdmin | null };
    return data.submission ?? null;
  }

  async rejectSubmission(
    submissionId: string,
    reviewNote?: string,
    adminToken?: string
  ): Promise<SubmissionRecordAdmin | null> {
    const res = await this.request(
      `${this.baseEndpoint}/admin/submissions/${encodeURIComponent(submissionId)}/reject`,
      {
        method: 'POST',
        headers: this.headers({
          'x-admin-token': (adminToken ?? '').trim(),
          'Content-Type': 'application/json',
        }),
        body: JSON.stringify({ reviewNote }),
      }
    );
    if (!res.ok) await this.throwResponseError(res);
    const data = (await res.json()) as { submission?: SubmissionRecordAdmin | null };
    return data.submission ?? null;
  }

  async eraseSubmissionPrivacy(
    submissionId: string,
    options?: { alsoDeletePublished?: boolean },
    adminToken?: string
  ): Promise<{ ok: boolean; status: 'erased'; idempotent: boolean }> {
    const qs = options?.alsoDeletePublished ? '?alsoDeletePublished=true' : '';
    const res = await this.request(
      `${this.baseEndpoint}/admin/submissions/${encodeURIComponent(submissionId)}${qs}`,
      {
        method: 'DELETE',
        headers: this.headers({ 'x-admin-token': (adminToken ?? '').trim() }),
      }
    );
    if (!res.ok) await this.throwResponseError(res);
    return (await res.json()) as { ok: boolean; status: 'erased'; idempotent: boolean };
  }

  async triggerSweep(adminToken?: string): Promise<SweepResult> {
    const res = await this.request(`${this.baseEndpoint}/admin/submissions/sweep`, {
      method: 'POST',
      headers: this.headers({ 'x-admin-token': (adminToken ?? '').trim() }),
    });
    if (!res.ok) await this.throwResponseError(res);
    return (await res.json()) as SweepResult;
  }
}
