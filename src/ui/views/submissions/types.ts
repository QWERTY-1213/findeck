import type {
  DocumentType,
  MaterialAnalysis,
  MaterialFormat,
  MaterialModuleTag,
  MaterialVisibility,
} from '../../../data/materialsTypes';
import type {
  AdminSubmissionsPage,
  IntakeCampaignAdmin,
  IntakeCampaignPublic,
  SubmissionInternalStatus,
  SubmissionReceiptLocal,
  SubmissionReceiptResponse,
  SubmissionRecordAdmin,
  SubmissionStatusPublic,
} from '../../../data/submissionsTypes';
import type { SubmissionKeyBundle } from '../../../core/submissionProtocol';
import type { AppStore } from '../../store';

export type SubmissionsModalMode = 'submit' | 'admin-inbox';

export interface SubmitDraftFile {
  fileName: string;
  format: MaterialFormat;
  bytes: Uint8Array;
  sha256: string;
  titleGuess: string;
  rawText: string;
  docType: DocumentType;
  analysisSummary: string;
  draftAnalysis: MaterialAnalysis;
}

export function isSubmissionDownloadable(sub: SubmissionRecordAdmin): boolean {
  return sub.status !== 'erased' && !sub.storageReleased;
}

export function resolveBatchFileName(payloadFileName: string, sub: SubmissionRecordAdmin): string {
  const trimmed = (payloadFileName || '').trim();
  if (trimmed && trimmed !== `${sub.id}.bin`) {
    return trimmed;
  }
  return sub.fileName;
}

export interface SubmissionsPanelHost {
  readonly store: AppStore;
  overlayEl: HTMLElement | null;
  mode: SubmissionsModalMode | null;
  submitSubTab: 'upload' | 'receipt';
  adminSubTab: 'queue' | 'campaigns';

  campaignSlug: string;
  intakeCode: string;
  loadedCampaign: IntakeCampaignPublic | null;
  openCampaigns: IntakeCampaignPublic[];
  openCampaignsLoaded: boolean;
  openCampaignsError: string | null;
  openCampaignsSeq: number;
  publicCampaignSeq: number;
  loadingCampaign: boolean;
  openBoxHostEl: HTMLElement | null;
  draftFile: SubmitDraftFile | null;
  keyBundle: SubmissionKeyBundle | null;
  titleInput: string;
  docType: DocumentType;
  moduleTag: MaterialModuleTag;
  submitterAlias: string;
  submitterNote: string;
  lastReceipt: SubmissionReceiptResponse | null;
  lastReceiptCampaignSlug: string;
  lastReceiptToken: string;
  lastIdempotencyKey: string;
  rememberOnPersonalDevice: boolean;

  lookupSubId: string;
  lookupToken: string;
  lookupIdemKey: string;
  lookupSlug: string;
  lookupStatusResult: SubmissionStatusPublic | null;

  adminFilterStatus: SubmissionInternalStatus | 'all';
  adminPage: AdminSubmissionsPage | null;
  adminCampaigns: IntakeCampaignAdmin[];
  approvingId: string | null;
  approveVisibility: MaterialVisibility;
  approvePasscode: string;
  approveReviewNote: string;
  approveUseDraftAnalysis: boolean;
  approveVerifiedRawText: string;
  erasePublishedToggle: Set<string>;
  selectedDownloadIds: Set<string>;
  loadingMoreAdmin: boolean;
  batchDownloading: boolean;
  batchProgressText: string;
  batchProgressEl: HTMLElement | null;
  batchAbortCtrl: AbortController | null;
  batchRunSeq: number;
  adminListSeq: number;

  newCampSlug: string;
  newCampTitle: string;
  newCampDesc: string;
  newCampRequireCode: boolean;
  newCampCode: string;
  newCampMaxMb: number;
  newCampExpireDays: number;
  newCampIpHourlyLimit: number;

  busy: boolean;
  notice: { kind: 'info' | 'error'; text: string } | null;

  close(): void;
  render(): void;
  formatError(err: unknown): string;
  loadPublicCampaign(): Promise<void>;
  invalidatePublicCampaignLoad(): void;
  refreshOpenCampaigns(hasInitialSlug?: boolean): Promise<void>;
  renderOpenCampaignsSection(): void;
  selectOpenCampaign(camp: IntakeCampaignPublic): void;
  loadSavedReceipts(): SubmissionReceiptLocal[];
  saveReceiptOptIn(entry: SubmissionReceiptLocal): void;
  clearSavedReceipts(): void;
  refreshAdminData(): Promise<void>;
  loadMoreAdminSubmissions(): Promise<void>;
  cancelBatchDownload(silent?: boolean): void;
  updateBatchProgressText(text: string): void;
  handleSubmit(): Promise<void>;
  handleBatchZipDownload(targets: readonly SubmissionRecordAdmin[]): Promise<void>;
}
