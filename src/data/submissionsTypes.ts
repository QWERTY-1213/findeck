import type {
  DocumentType,
  MaterialAnalysis,
  MaterialFilePayload,
  MaterialFormat,
  MaterialIndexingPolicy,
  MaterialModuleTag,
  MaterialParseStatus,
  MaterialRecord,
  MaterialVisibility,
} from './materialsTypes';

/**
 * Internal 8-state machine for Quarantine Submissions.
 */
export type SubmissionInternalStatus =
  | 'pending'
  | 'approving'
  | 'approved'
  | 'rejected'
  | 'withdrawn'
  | 'expired'
  | 'archived_offline'
  | 'erased';

/**
 * Public 6-state view exposed to submitters (`approving -> pending`, `erased -> 404`).
 */
export type SubmissionPublicStatus =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'withdrawn'
  | 'expired'
  | 'archived_offline';

export interface IntakeCampaignPublic {
  id: string;
  slug: string;
  title: string;
  description: string;
  requireIntakeCode: boolean;
  maxFileBytes: number;
  allowedFormats: MaterialFormat[];
  defaultDocType: DocumentType;
  dedupEnabled: boolean;
  expiresAt: number | null;
}

export interface IntakeCampaignAdmin extends IntakeCampaignPublic {
  enabled: boolean;
  ipHourlyLimit: number;
  quotaBytes: number;
  usedBytes: number;
  maxItems: number;
  usedItems: number;
  createdAt: number;
  updatedAt: number;
}

export interface CreateCampaignInput {
  slug: string;
  title: string;
  description?: string;
  requireIntakeCode?: boolean;
  intakeCode?: string;
  dedupEnabled?: boolean;
  expiresAt?: number | null;
  maxFileBytes?: number;
  ipHourlyLimit?: number;
  quotaBytes?: number;
  maxItems?: number;
  allowedFormats?: MaterialFormat[];
  defaultDocType?: DocumentType;
}

export interface UpdateCampaignPatch {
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
  allowedFormats?: MaterialFormat[];
  defaultDocType?: DocumentType;
}

export interface SubmissionUploadInput {
  campaignSlug: string;
  intakeCode?: string;
  receiptToken: string;
  idempotencyKey: string;
  contentSha256: string;
  turnstileToken?: string;
  title: string;
  fileName: string;
  format: MaterialFormat;
  docType: DocumentType;
  moduleTag: MaterialModuleTag;
  submitterAlias?: string;
  submitterNote?: string;
  bytes: Uint8Array;
  draftAnalysis?: MaterialAnalysis;
  previewExcerpt?: string;
}

export interface SubmissionReceiptResponse {
  submissionId: string;
  status: SubmissionPublicStatus;
  fileName: string;
  sizeBytes: number;
  contentSha256: string;
  expiresAt: number;
  idempotentReplay: boolean;
}

export interface SubmissionStatusPublic {
  submissionId: string;
  title: string;
  fileName: string;
  format: MaterialFormat;
  sizeBytes: number;
  status: SubmissionPublicStatus;
  reviewNote: string;
  publishedMaterialId: string | null;
  createdAt: number;
  reviewedAt: number | null;
  expiresAt: number;
}

export interface SubmissionReceiptLocal {
  submissionId: string;
  campaignSlug: string;
  receiptToken: string;
  idempotencyKey: string;
  fileName: string;
  title: string;
  contentSha256: string;
  submittedAt: number;
  expiresAt: number;
}

export interface SubmissionRecordAdmin {
  id: string;
  campaignId: string;
  title: string;
  fileName: string;
  format: MaterialFormat;
  parseStatus: MaterialParseStatus;
  indexingPolicy: MaterialIndexingPolicy;
  mimeType: string;
  sizeBytes: number;
  docType: DocumentType;
  moduleTag: MaterialModuleTag;
  submitterAlias: string;
  submitterNote: string;
  contentSha256: string | null;
  contentSha256Prefix: string | null;
  draftAnalysisTrust: 'untrusted_client_draft' | null;
  draftAnalysis: MaterialAnalysis | null;
  previewExcerpt: string;
  status: SubmissionInternalStatus;
  publicStatus: SubmissionPublicStatus | null;
  reviewNote: string;
  publishedMaterialId: string | null;
  quotaReleased: boolean;
  storageReleased: boolean;
  createdAt: number;
  reviewedAt: number | null;
  expiresAt: number;
}

export interface InboxStatsSnapshot {
  logicalCount: number;
  logicalBytes: number;
  physicalReservedBytes: number;
  physicalCapBytes: number;
  pendingDeleteQueueCount: number;
  schedulingMode: 'cron_enabled' | 'manual_on_demand';
}

export interface AdminSubmissionsPage {
  submissions: SubmissionRecordAdmin[];
  nextCursorCreatedAt: number | null;
  nextCursorId?: string | null;
  stats: InboxStatsSnapshot;
}

export interface ApproveSubmissionInput {
  title?: string;
  docType?: DocumentType;
  moduleTag?: MaterialModuleTag;
  visibility: MaterialVisibility;
  passcode?: string;
  analysis?: MaterialAnalysis;
  useDraftAnalysis?: boolean;
  verifiedRawText?: string;
  reviewNote?: string;
}

export interface ApproveSubmissionResult {
  ok: boolean;
  idempotentReplay: boolean;
  material: MaterialRecord | null;
  submission: SubmissionRecordAdmin | null;
  isolationCleanupOk: boolean;
}

export interface SweepResult {
  ok: boolean;
  maintenance: Record<string, unknown>;
  deleteQueueDrained: { claimed: number; deleted: number; failed: number; noop: number };
  schedulingMode: 'cron_enabled' | 'manual_on_demand';
}

export interface SubmissionsRepository {
  readonly mode: 'cloud' | 'local';
  listOpenCampaigns(): Promise<IntakeCampaignPublic[]>;
  getPublicCampaign(slug: string): Promise<IntakeCampaignPublic | null>;
  submitMaterial(input: SubmissionUploadInput): Promise<SubmissionReceiptResponse>;
  recoverByIdempotency(
    slug: string,
    idempotencyKey: string,
    receiptToken: string
  ): Promise<
    | { kind: 'committed'; receipt: SubmissionReceiptResponse }
    | { kind: 'in_flight'; retryAfterSec: number }
    | { kind: 'not_found' }
  >;
  getSubmissionStatus(
    submissionId: string,
    receiptToken: string
  ): Promise<SubmissionStatusPublic | null>;
  withdrawSubmission(
    submissionId: string,
    receiptToken: string
  ): Promise<{ withdrawn: boolean; storageCleanupOk: boolean }>;

  // Admin endpoints (require verified adminToken in cloud mode)
  listCampaigns(adminToken?: string): Promise<IntakeCampaignAdmin[]>;
  createCampaign(input: CreateCampaignInput, adminToken?: string): Promise<IntakeCampaignAdmin>;
  updateCampaign(
    id: string,
    patch: UpdateCampaignPatch,
    adminToken?: string
  ): Promise<IntakeCampaignAdmin>;
  deleteCampaign(id: string, adminToken?: string): Promise<void>;
  unlockCampaignRateLimit(id: string, ip?: string, adminToken?: string): Promise<void>;

  listAdminSubmissions(
    options?: {
      status?: SubmissionInternalStatus | 'all';
      campaignId?: string;
      cursorCreatedAt?: number;
      cursorId?: string;
      limit?: number;
    },
    adminToken?: string
  ): Promise<AdminSubmissionsPage>;
  downloadAdminSubmissionFile(
    submissionId: string,
    adminToken?: string,
    options?: { signal?: AbortSignal }
  ): Promise<MaterialFilePayload | null>;
  approveSubmission(
    submissionId: string,
    input: ApproveSubmissionInput,
    adminToken?: string
  ): Promise<ApproveSubmissionResult>;
  resolveSubmissionOffline(
    submissionId: string,
    reviewNote?: string,
    adminToken?: string
  ): Promise<SubmissionRecordAdmin | null>;
  rejectSubmission(
    submissionId: string,
    reviewNote?: string,
    adminToken?: string
  ): Promise<SubmissionRecordAdmin | null>;
  eraseSubmissionPrivacy(
    submissionId: string,
    options?: { alsoDeletePublished?: boolean },
    adminToken?: string
  ): Promise<{ ok: boolean; status: 'erased'; idempotent: boolean }>;
  triggerSweep(adminToken?: string): Promise<SweepResult>;
}
