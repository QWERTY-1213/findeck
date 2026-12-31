import { browserInflate } from '../../adapters/inflate';
import { computeBytesSha256Hex } from '../../adapters/submissions';
import { parseMaterialBytes } from '../../core/fileParsers';
import { analyzeMaterialContent } from '../../core/materialsAnalyzer';
import {
  describeSubmissionErrorCode,
  generateRandomCampaignSlug,
  generateStrongIntakeCode,
  parseLocalReceiptBook,
  RECEIPT_BOOK_STORAGE_KEY,
  rotateKeysOnFileChange,
  sanitizeSubmissionMetadataFields,
  serializeLocalReceiptBook,
  type SubmissionKeyBundle,
} from '../../core/submissionProtocol';
import {
  buildBatchZipFileName,
  buildSubmissionsBatchZip,
  estimateBatchZipOverheadBytes,
  MAX_ZIP_BATCH_ENTRIES,
  MAX_ZIP_BATCH_TOTAL_BYTES,
  type BatchSubmissionPackInput,
} from '../../core/zipBuilder';
import {
  type DocumentType,
  type MaterialFormat,
  type MaterialModuleTag,
  type MaterialVisibility,
  MIN_PASSCODE_LENGTH,
} from '../../data/materialsTypes';
import type {
  AdminSubmissionsPage,
  IntakeCampaignAdmin,
  IntakeCampaignPublic,
  SubmissionInternalStatus,
  SubmissionReceiptLocal,
  SubmissionReceiptResponse,
  SubmissionRecordAdmin,
  SubmissionStatusPublic,
} from '../../data/submissionsTypes';
import type { LangMode } from '../../data/types';
import { clearEl, el, pickLangText, pickUiText } from '../dom';
import type { AppStore } from '../store';

export type SubmissionsModalMode = 'submit' | 'admin-inbox';

interface SubmitDraftFile {
  fileName: string;
  format: MaterialFormat;
  bytes: Uint8Array;
  sha256: string;
  titleGuess: string;
  rawText: string;
  docType: DocumentType;
  analysisSummary: string;
  draftAnalysis: ReturnType<typeof analyzeMaterialContent>;
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function toZeroCopyBlobPart(bytes: Uint8Array): BlobPart {
  if (
    bytes.buffer instanceof ArrayBuffer &&
    bytes.byteOffset === 0 &&
    bytes.byteLength === bytes.buffer.byteLength
  ) {
    return bytes.buffer;
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function triggerBlobPartsDownload(
  parts: readonly BlobPart[],
  mimeType: string,
  fileName: string,
  revokeDelayMs = 15_000
): void {
  const blob = new Blob(parts as BlobPart[], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener noreferrer';
  document.body.appendChild(a);
  try {
    a.click();
  } finally {
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), revokeDelayMs);
  }
}

function triggerBlobDownload(
  bytes: Uint8Array,
  mimeType: string,
  fileName: string,
  revokeDelayMs = 15_000
): void {
  triggerBlobPartsDownload([toZeroCopyBlobPart(bytes)], mimeType, fileName, revokeDelayMs);
}

function isSubmissionDownloadable(sub: SubmissionRecordAdmin): boolean {
  return sub.status !== 'erased' && !sub.storageReleased;
}

function resolveBatchFileName(payloadFileName: string, sub: SubmissionRecordAdmin): string {
  const trimmed = (payloadFileName || '').trim();
  if (trimmed && trimmed !== `${sub.id}.bin`) {
    return trimmed;
  }
  return sub.fileName;
}

export class SubmissionsPanel {
  private overlayEl: HTMLElement | null = null;
  private mode: SubmissionsModalMode | null = null;
  private submitSubTab: 'upload' | 'receipt' = 'upload';
  private adminSubTab: 'queue' | 'campaigns' = 'queue';

  // Submitter state
  private campaignSlug = '';
  private intakeCode = '';
  private loadedCampaign: IntakeCampaignPublic | null = null;
  private draftFile: SubmitDraftFile | null = null;
  private keyBundle: SubmissionKeyBundle | null = null;
  private titleInput = '';
  private docType: DocumentType = 'general';
  private moduleTag: MaterialModuleTag = 'general';
  private submitterAlias = '';
  private submitterNote = '';
  private lastReceipt: SubmissionReceiptResponse | null = null;
  private lastReceiptCampaignSlug = '';
  private lastReceiptToken = '';
  private lastIdempotencyKey = '';
  private rememberOnPersonalDevice = false;

  // Receipt lookup / recovery state
  private lookupSubId = '';
  private lookupToken = '';
  private lookupIdemKey = '';
  private lookupSlug = '';
  private lookupStatusResult: SubmissionStatusPublic | null = null;

  // Admin state
  private adminFilterStatus: SubmissionInternalStatus | 'all' = 'pending';
  private adminPage: AdminSubmissionsPage | null = null;
  private adminCampaigns: IntakeCampaignAdmin[] = [];
  private approvingId: string | null = null;
  private approveVisibility: MaterialVisibility = 'public';
  private approvePasscode = '';
  private approveReviewNote = '';
  private approveUseDraftAnalysis = false;
  private approveVerifiedRawText = '';
  private erasePublishedToggle = new Set<string>();
  private selectedDownloadIds = new Set<string>();
  private batchDownloading = false;
  private batchProgressText = '';
  private batchProgressEl: HTMLElement | null = null;
  private batchRunSeq = 0;
  private batchAbortCtrl: AbortController | null = null;
  private adminListSeq = 0;
  private loadingMoreAdmin = false;
  private previouslyFocusedEl: HTMLElement | null = null;

  // New campaign form state
  private newCampSlug = generateRandomCampaignSlug('inbox');
  private newCampTitle = '';
  private newCampDesc = '';
  private newCampCode = generateStrongIntakeCode(10);
  private newCampMaxMb = 10;

  private busy = false;
  private notice: { kind: 'info' | 'error'; text: string } | null = null;
  private keydownHandler: ((e: KeyboardEvent) => void) | null = null;

  constructor(private readonly store: AppStore) {
    this.store.subscribe(() => {
      if (
        this.mode === 'admin-inbox' &&
        (!this.store.isAdminVerified() || !this.store.isInboxEnabled())
      ) {
        this.close();
      }
    });
  }

  isOpen(): boolean {
    return this.mode !== null;
  }

  openSubmit(initialSlug?: string): void {
    this.cancelBatchDownload(true);
    this.adminListSeq += 1;
    this.loadingMoreAdmin = false;
    if (!this.mode && document.activeElement instanceof HTMLElement) {
      this.previouslyFocusedEl = document.activeElement;
    }
    this.mode = 'submit';
    this.submitSubTab = 'upload';
    this.notice = null;
    if (initialSlug) {
      this.campaignSlug = initialSlug.trim().toLowerCase();
      this.lookupSlug = this.campaignSlug;
    }
    this.mountOverlay();
    this.render();
    if (this.campaignSlug) {
      void this.loadPublicCampaign();
    }
  }

  openAdminInbox(): void {
    this.cancelBatchDownload(true);
    this.adminListSeq += 1;
    this.loadingMoreAdmin = false;
    if (!this.store.isAdminVerified() || !this.store.isInboxEnabled()) {
      this.openSubmit();
      return;
    }
    if (!this.mode && document.activeElement instanceof HTMLElement) {
      this.previouslyFocusedEl = document.activeElement;
    }
    this.mode = 'admin-inbox';
    this.adminSubTab = 'queue';
    this.notice = null;
    this.mountOverlay();
    this.render();
    void this.refreshAdminData();
  }

  close(): void {
    this.cancelBatchDownload(true);
    this.adminListSeq += 1;
    this.mode = null;
    // Clear sensitive disposable credentials & file buffer on close to protect shared classroom PCs
    this.intakeCode = '';
    this.draftFile = null;
    this.keyBundle = null;
    this.lastReceipt = null;
    this.lastReceiptCampaignSlug = '';
    this.lastReceiptToken = '';
    this.lastIdempotencyKey = '';
    this.lookupToken = '';
    this.lookupStatusResult = null;
    this.approvePasscode = '';
    this.approveReviewNote = '';
    this.approvingId = null;
    this.approveUseDraftAnalysis = false;
    this.approveVerifiedRawText = '';
    this.adminPage = null;
    this.adminCampaigns = [];
    this.selectedDownloadIds.clear();
    this.loadingMoreAdmin = false;
    this.busy = false;
    this.batchProgressEl = null;

    if (this.keydownHandler) {
      window.removeEventListener('keydown', this.keydownHandler);
      this.keydownHandler = null;
    }
    if (this.overlayEl) {
      this.overlayEl.remove();
      this.overlayEl = null;
    }
    const prev = this.previouslyFocusedEl;
    this.previouslyFocusedEl = null;
    if (prev && prev.isConnected) {
      try {
        prev.focus();
      } catch {
        // ignore focus errors
      }
    }
  }

  private mountOverlay(): void {
    if (!this.overlayEl) {
      this.overlayEl = el('div', {
        className: 'modal-backdrop submissions-backdrop',
        attrs: {
          role: 'dialog',
          'aria-modal': 'true',
          'aria-label': 'FinDeck Submissions Dialog',
          'data-submissions-dialog': 'true',
        },
      });
      this.overlayEl.addEventListener('click', (e) => {
        if (e.target === this.overlayEl) this.close();
      });
      document.body.appendChild(this.overlayEl);
    }
    if (!this.keydownHandler) {
      this.keydownHandler = (e: KeyboardEvent) => {
        if (e.key === 'Escape' && this.mode !== null) {
          e.preventDefault();
          e.stopPropagation();
          this.close();
        }
      };
      window.addEventListener('keydown', this.keydownHandler);
    }
  }

  private loadSavedReceipts(): SubmissionReceiptLocal[] {
    try {
      const raw = window.localStorage.getItem(RECEIPT_BOOK_STORAGE_KEY);
      return parseLocalReceiptBook(raw);
    } catch {
      return [];
    }
  }

  private saveReceiptOptIn(entry: SubmissionReceiptLocal): void {
    try {
      const prev = this.loadSavedReceipts().filter((r) => r.submissionId !== entry.submissionId);
      window.localStorage.setItem(
        RECEIPT_BOOK_STORAGE_KEY,
        serializeLocalReceiptBook([entry, ...prev])
      );
    } catch {
      // ignore storage failure
    }
  }

  private clearSavedReceipts(): void {
    try {
      window.localStorage.removeItem(RECEIPT_BOOK_STORAGE_KEY);
    } catch {
      // ignore
    }
  }

  private async loadPublicCampaign(): Promise<void> {
    const slug = this.campaignSlug.trim().toLowerCase();
    if (!slug) return;
    this.busy = true;
    this.notice = null;
    this.render();
    try {
      const repo = this.store.getSubmissionsRepo();
      const camp = await repo.getPublicCampaign(slug);
      this.loadedCampaign = camp;
      if (camp) {
        this.docType = camp.defaultDocType;
      } else {
        this.notice = {
          kind: 'error',
          text: pickLangText(
            this.store.getLang(),
            '未找到该投稿箱，或投稿箱已关闭/过期（若您曾投递过，可切换到「回执查询与恢复」）。',
            'Campaign not found or closed (existing receipts can still be checked under Receipt & Recovery).'
          ),
        };
      }
    } catch (err) {
      this.notice = { kind: 'error', text: this.formatError(err) };
    } finally {
      this.busy = false;
      this.render();
    }
  }

  private pruneSelectedDownloadIds(): void {
    const validIds = new Set(
      (this.adminPage?.submissions ?? [])
        .filter((s) => isSubmissionDownloadable(s))
        .map((s) => s.id)
    );
    for (const id of Array.from(this.selectedDownloadIds)) {
      if (!validIds.has(id)) {
        this.selectedDownloadIds.delete(id);
      }
    }
  }

  private updateBatchProgressText(text: string): void {
    this.batchProgressText = text;
    if (this.batchProgressEl && this.batchProgressEl.isConnected) {
      this.batchProgressEl.textContent = text;
    }
  }

  private cancelBatchDownload(silent = false): void {
    const wasRunning = this.batchDownloading;
    this.batchRunSeq += 1;
    if (this.batchAbortCtrl) {
      try {
        this.batchAbortCtrl.abort();
      } catch {
        // ignore
      }
      this.batchAbortCtrl = null;
    }
    this.batchDownloading = false;
    this.batchProgressText = '';
    this.batchProgressEl = null;
    if (wasRunning && !silent) {
      const lang = this.store.getLang();
      this.notice = {
        kind: 'info',
        text: pickUiText(
          lang,
          '已取消批量打包下载，未保存压缩包。',
          'Batch ZIP download cancelled.'
        ),
      };
      this.render();
    }
  }

  private async refreshAdminData(): Promise<void> {
    const listSeq = ++this.adminListSeq;
    this.loadingMoreAdmin = false;
    this.busy = true;
    this.render();
    try {
      const repo = this.store.getSubmissionsRepo();
      const token = this.store.getAdminToken();
      const [page, camps] = await Promise.all([
        repo.listAdminSubmissions({ status: this.adminFilterStatus, limit: 30 }, token),
        repo.listCampaigns(token),
      ]);
      if (listSeq !== this.adminListSeq || this.mode !== 'admin-inbox') return;
      this.adminPage = page;
      this.adminCampaigns = camps;
      this.pruneSelectedDownloadIds();
      await this.store.refreshPendingInboxCount();
    } catch (err) {
      if (listSeq !== this.adminListSeq || this.mode !== 'admin-inbox') return;
      this.notice = { kind: 'error', text: this.formatError(err) };
    } finally {
      if (listSeq === this.adminListSeq) {
        this.busy = false;
        if (this.mode === 'admin-inbox') {
          this.render();
        }
      }
    }
  }

  private async loadMoreAdminSubmissions(): Promise<void> {
    if (
      !this.adminPage ||
      this.adminPage.nextCursorCreatedAt == null ||
      this.busy ||
      this.batchDownloading ||
      this.loadingMoreAdmin
    ) {
      return;
    }
    const listSeq = ++this.adminListSeq;
    const expectedStatus = this.adminFilterStatus;
    const basePage = this.adminPage;
    this.loadingMoreAdmin = true;
    this.notice = null;
    this.render();
    try {
      const repo = this.store.getSubmissionsRepo();
      const token = this.store.getAdminToken();
      const nextPage = await repo.listAdminSubmissions(
        {
          status: expectedStatus,
          cursorCreatedAt: basePage.nextCursorCreatedAt!,
          cursorId: basePage.nextCursorId ?? undefined,
          limit: 30,
        },
        token
      );
      if (
        listSeq !== this.adminListSeq ||
        this.mode !== 'admin-inbox' ||
        this.adminFilterStatus !== expectedStatus
      ) {
        return;
      }
      const seen = new Set(basePage.submissions.map((s) => s.id));
      const merged = [...basePage.submissions];
      for (const item of nextPage.submissions) {
        if (!seen.has(item.id)) {
          seen.add(item.id);
          merged.push(item);
        }
      }
      this.adminPage = {
        submissions: merged,
        nextCursorCreatedAt: nextPage.nextCursorCreatedAt,
        nextCursorId: nextPage.nextCursorId,
        stats: nextPage.stats,
      };
      this.pruneSelectedDownloadIds();
    } catch (err) {
      if (listSeq !== this.adminListSeq || this.mode !== 'admin-inbox') return;
      this.notice = { kind: 'error', text: this.formatError(err) };
    } finally {
      if (listSeq === this.adminListSeq) {
        this.loadingMoreAdmin = false;
        if (this.mode === 'admin-inbox') {
          this.render();
        }
      }
    }
  }

  private async handleBatchZipDownload(targets: readonly SubmissionRecordAdmin[]): Promise<void> {
    if (this.batchDownloading || this.busy || this.loadingMoreAdmin) return;
    const lang = this.store.getLang();
    const downloadable = targets.filter((s) => isSubmissionDownloadable(s));
    if (downloadable.length === 0) {
      this.notice = {
        kind: 'error',
        text: pickUiText(lang, '当前没有可打包下载的原件。', 'No downloadable files selected.'),
      };
      this.render();
      return;
    }

    if (downloadable.length > MAX_ZIP_BATCH_ENTRIES - 1) {
      this.notice = {
        kind: 'error',
        text: pickUiText(
          lang,
          `单次最多打包 ${MAX_ZIP_BATCH_ENTRIES - 1} 份原件，请分批勾选后再下载。`,
          `Up to ${MAX_ZIP_BATCH_ENTRIES - 1} files per ZIP batch; please download in smaller batches.`
        ),
      };
      this.render();
      return;
    }

    const overheadReserve = estimateBatchZipOverheadBytes(downloadable.length);
    const maxPayloadBudget = Math.max(0, MAX_ZIP_BATCH_TOTAL_BYTES - overheadReserve);
    const estimatedBytes = downloadable.reduce((sum, s) => sum + Math.max(0, s.sizeBytes), 0);
    if (estimatedBytes > maxPayloadBudget) {
      const capMb = Math.round(MAX_ZIP_BATCH_TOTAL_BYTES / (1024 * 1024));
      this.notice = {
        kind: 'error',
        text: pickUiText(
          lang,
          `所选文件预计约 ${formatBytes(estimatedBytes)}，超出浏览器单包安全上限（${capMb} MB），请分批勾选下载。`,
          `Estimated batch size (${formatBytes(estimatedBytes)}) exceeds the ${capMb} MB browser ZIP guardrail; please select fewer files per batch.`
        ),
      };
      this.render();
      return;
    }

    const seq = ++this.batchRunSeq;
    const abortCtrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    this.batchAbortCtrl = abortCtrl;
    this.batchDownloading = true;
    this.notice = null;
    this.batchProgressText = pickUiText(
      lang,
      `准备拉取 ${downloadable.length} 份隔离原件...`,
      `Preparing ${downloadable.length} quarantined files...`
    );
    // Single full render to enter batch-downloading UI (creates stable Cancel button & progress span)
    this.render();

    const repo = this.store.getSubmissionsRepo();
    const token = this.store.getAdminToken();
    const packInputs: BatchSubmissionPackInput[] = [];
    let accumulatedBytes = 0;

    try {
      for (let i = 0; i < downloadable.length; i += 1) {
        if (seq !== this.batchRunSeq) return;
        const sub = downloadable[i];

        // Preflight remaining budget BEFORE firing network fetch so we never waste bandwidth
        const estItemSize = Math.max(0, sub.sizeBytes);
        if (accumulatedBytes + estItemSize > maxPayloadBudget) {
          packInputs.push({
            submissionId: sub.id,
            title: sub.title,
            originalFileName: sub.fileName,
            fallbackFileName: `${sub.id}.${sub.format}`,
            status: sub.status,
            format: sub.format,
            sizeBytes: sub.sizeBytes,
            submitterAlias: sub.submitterAlias,
            submitterNote: sub.submitterNote,
            contentSha256: sub.contentSha256,
            createdAtMs: sub.createdAt,
            bytes: null,
            errorReason: '超出单包安全体积上限，已跳过 / Skipped due to batch size guardrail',
          });
          continue;
        }

        // Update progress text in-place (zero DOM teardown -> Cancel button stays clickable & focus intact)
        this.updateBatchProgressText(
          pickUiText(
            lang,
            `正在拉取 ${i + 1}/${downloadable.length}：${sub.fileName}`,
            `Downloading ${i + 1}/${downloadable.length}: ${sub.fileName}`
          )
        );

        try {
          const payload = await repo.downloadAdminSubmissionFile(sub.id, token, {
            signal: abortCtrl?.signal,
          });
          if (seq !== this.batchRunSeq) return;
          if (!payload) {
            packInputs.push({
              submissionId: sub.id,
              title: sub.title,
              originalFileName: sub.fileName,
              fallbackFileName: `${sub.id}.${sub.format}`,
              status: sub.status,
              format: sub.format,
              sizeBytes: sub.sizeBytes,
              submitterAlias: sub.submitterAlias,
              submitterNote: sub.submitterNote,
              contentSha256: sub.contentSha256,
              createdAtMs: sub.createdAt,
              bytes: null,
              errorReason: '原件已清理或不存在 / Original file missing or released',
            });
            continue;
          }

          if (accumulatedBytes + payload.bytes.byteLength > maxPayloadBudget) {
            packInputs.push({
              submissionId: sub.id,
              title: sub.title,
              originalFileName: resolveBatchFileName(payload.fileName, sub),
              fallbackFileName: `${sub.id}.${sub.format}`,
              status: sub.status,
              format: sub.format,
              sizeBytes: payload.bytes.byteLength,
              submitterAlias: sub.submitterAlias,
              submitterNote: sub.submitterNote,
              contentSha256: sub.contentSha256,
              createdAtMs: sub.createdAt,
              bytes: null,
              errorReason: '超出单包安全体积上限，已跳过 / Skipped due to batch size guardrail',
            });
            continue;
          }

          accumulatedBytes += payload.bytes.byteLength;
          packInputs.push({
            submissionId: sub.id,
            title: sub.title,
            originalFileName: resolveBatchFileName(payload.fileName, sub),
            fallbackFileName: `${sub.id}.${sub.format}`,
            status: sub.status,
            format: sub.format,
            sizeBytes: payload.bytes.byteLength,
            submitterAlias: sub.submitterAlias,
            submitterNote: sub.submitterNote,
            contentSha256: sub.contentSha256,
            createdAtMs: sub.createdAt,
            bytes: payload.bytes,
          });
        } catch (err) {
          if (seq !== this.batchRunSeq) return;
          packInputs.push({
            submissionId: sub.id,
            title: sub.title,
            originalFileName: sub.fileName,
            fallbackFileName: `${sub.id}.${sub.format}`,
            status: sub.status,
            format: sub.format,
            sizeBytes: sub.sizeBytes,
            submitterAlias: sub.submitterAlias,
            submitterNote: sub.submitterNote,
            contentSha256: sub.contentSha256,
            createdAtMs: sub.createdAt,
            bytes: null,
            errorReason: this.formatError(err),
          });
        }
      }

      if (seq !== this.batchRunSeq) return;

      const downloadedCount = packInputs.filter((p) => p.bytes !== null).length;
      if (downloadedCount === 0) {
        const firstErr = packInputs.find((r) => r.errorReason)?.errorReason;
        this.notice = {
          kind: 'error',
          text: pickUiText(
            lang,
            `批量打包失败：0/${downloadable.length} 份原件下载成功${firstErr ? `（${firstErr}）` : ''}。`,
            `Batch download failed: 0/${downloadable.length} files succeeded${firstErr ? ` (${firstErr})` : ''}.`
          ),
        };
        return;
      }

      this.updateBatchProgressText(
        pickUiText(
          lang,
          `正在封装 ZIP（${downloadedCount} 份原件 + 清单）...`,
          `Packaging ZIP (${downloadedCount} files + manifest)...`
        )
      );
      // Yield one frame so the packaging progress text visibly paints before synchronous CRC-32 work
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      if (seq !== this.batchRunSeq) return;

      const nowMs = Date.now();
      const built = buildSubmissionsBatchZip(packInputs, { nowMs });
      if (seq !== this.batchRunSeq) return;

      const blobParts = built.chunks.map((c) => toZeroCopyBlobPart(c));
      // Release intermediate references immediately before triggering browser download
      packInputs.length = 0;
      built.chunks.length = 0;

      const zipFileName = buildBatchZipFileName(this.adminFilterStatus, nowMs);
      triggerBlobPartsDownload(blobParts, 'application/zip', zipFileName, 20_000);

      this.notice = {
        kind: 'info',
        text:
          built.failedCount > 0
            ? pickUiText(
                lang,
                `已打包下载 ${built.includedCount}/${downloadable.length} 份原件（${formatBytes(built.totalBytes)}），另有 ${built.failedCount} 份未能拉取，明细已写入压缩包内 ${built.manifestFileName}。`,
                `Exported ${built.includedCount}/${downloadable.length} files (${formatBytes(built.totalBytes)}); ${built.failedCount} skipped/failed (see ${built.manifestFileName}).`
              )
            : pickUiText(
                lang,
                `已一键打包下载 ${built.includedCount} 份原件（含 ${built.manifestFileName}，共 ${formatBytes(built.totalBytes)}）。请在隔离目录/受保护视图中核验原件。`,
                `Downloaded ${built.includedCount} files as ${zipFileName} (${formatBytes(built.totalBytes)}, manifest included). Open in Protected View.`
              ),
      };
    } catch (err) {
      if (seq !== this.batchRunSeq) return;
      this.notice = { kind: 'error', text: this.formatError(err) };
    } finally {
      packInputs.length = 0;
      if (seq === this.batchRunSeq) {
        this.batchAbortCtrl = null;
        this.batchDownloading = false;
        this.batchProgressText = '';
        this.batchProgressEl = null;
        if (this.mode === 'admin-inbox') {
          this.render();
        }
      }
    }
  }

  private formatError(err: unknown): string {
    const isEn = this.store.getLang() === 'en';
    if (err && typeof err === 'object' && 'code' in err && typeof (err as { code?: string }).code === 'string') {
      return describeSubmissionErrorCode((err as { code: string }).code, isEn);
    }
    const msg = err instanceof Error ? err.message : String(err);
    const codeMatch = /^([A-Z0-9_]+):/.exec(msg);
    if (codeMatch) {
      return describeSubmissionErrorCode(codeMatch[1], isEn);
    }
    return describeSubmissionErrorCode(msg, isEn);
  }

  render(): void {
    if (!this.overlayEl || !this.mode) return;
    const lang = this.store.getLang();
    clearEl(this.overlayEl);

    const dialog = el('div', { className: 'modal-card submissions-modal' });

    const header = el('div', { className: 'submissions-modal-header' });
    const titleBox = el('div');
    titleBox.appendChild(
      el('h2', {
        className: 'section-title',
        text:
          this.mode === 'admin-inbox'
            ? pickUiText(lang, '站长隔离审核收件箱', 'Admin Quarantine Review Inbox')
            : pickUiText(lang, '单向隔离投稿箱（Write-Only）', 'Write-Only Submission Portal'),
      })
    );
    titleBox.appendChild(
      el('p', {
        className: 'section-subtitle',
        text:
          this.mode === 'admin-inbox'
            ? pickUiText(
                lang,
                '未审稿件与公开目录物理隔离；原件下载仅在隔离环境核验，转正或清理自动回收物理配额。',
                'Quarantined submissions stay isolated from public catalogs until approved or purged.'
              )
            : pickUiText(
                lang,
                '免登录单向投递；文件未经站长审核绝不公开，严禁上传个人隐私表或未授权教材。',
                'No login needed. Submissions remain strictly private until reviewed. Never upload PII or unauthorized textbooks.'
              ),
      })
    );
    header.appendChild(titleBox);

    const headBtns = el('div', { className: 'submissions-header-actions' });
    if (this.store.isAdminVerified()) {
      const switchBtn = el('button', {
        className: 'btn btn-sm',
        text:
          this.mode === 'admin-inbox'
            ? pickUiText(lang, '切至投稿视角', 'Submitter View')
            : pickUiText(lang, '切至审核收件箱', 'Admin Inbox'),
        attrs: { type: 'button' },
      });
      switchBtn.addEventListener('click', () => {
        if (this.mode === 'admin-inbox') this.openSubmit();
        else this.openAdminInbox();
      });
      headBtns.appendChild(switchBtn);
    }
    const closeBtn = el('button', {
      className: 'btn btn-sm',
      text: pickUiText(lang, '关闭 (Esc)', 'Close (Esc)'),
      attrs: { type: 'button', 'data-action': 'close-submissions-dialog' },
    });
    closeBtn.addEventListener('click', () => this.close());
    headBtns.appendChild(closeBtn);
    header.appendChild(headBtns);
    dialog.appendChild(header);

    if (this.notice) {
      dialog.appendChild(
        el('div', {
          className: this.notice.kind === 'error' ? 'error-banner' : 'info-banner',
          text: this.notice.text,
        })
      );
    }

    const body = el('div', { className: 'submissions-modal-body' });
    if (this.mode === 'admin-inbox') {
      this.renderAdminInbox(body, lang);
    } else {
      this.renderSubmitPortal(body, lang);
    }
    dialog.appendChild(body);
    this.overlayEl.appendChild(dialog);
  }

  private renderSubmitPortal(container: HTMLElement, lang: LangMode): void {
    const seg = el('div', { className: 'segmented submissions-seg' });
    const uploadTabBtn = el('button', {
      className: `seg-btn${this.submitSubTab === 'upload' ? ' active' : ''}`,
      text: pickUiText(lang, '投递资料', 'Submit Material'),
      attrs: { type: 'button' },
    });
    uploadTabBtn.addEventListener('click', () => {
      this.submitSubTab = 'upload';
      this.render();
    });
    const receiptTabBtn = el('button', {
      className: `seg-btn${this.submitSubTab === 'receipt' ? ' active' : ''}`,
      text: pickUiText(lang, '回执查询 / 撤回 / 恢复', 'Receipt / Withdraw / Recover'),
      attrs: { type: 'button' },
    });
    receiptTabBtn.addEventListener('click', () => {
      this.submitSubTab = 'receipt';
      this.render();
    });
    seg.appendChild(uploadTabBtn);
    seg.appendChild(receiptTabBtn);
    container.appendChild(seg);

    if (this.submitSubTab === 'receipt') {
      this.renderReceiptTab(container, lang);
      return;
    }

    // Campaign loader row
    const campRow = el('div', { className: 'submissions-grid-2' });
    const slugGroup = el('div', { className: 'field-group' });
    slugGroup.appendChild(el('label', { className: 'field-label', text: pickUiText(lang, '投稿箱标识 (Slug)', 'Campaign Slug') }));
    const slugInline = el('div', { className: 'submissions-inline-row' });
    const slugInput = el('input', {
      className: 'field-input',
      attrs: { type: 'text', value: this.campaignSlug, placeholder: 'e.g. course-a7x3k9m2' },
    }) as HTMLInputElement;
    slugInput.addEventListener('input', () => {
      this.campaignSlug = slugInput.value;
    });
    const loadCampBtn = el('button', {
      className: 'btn btn-sm',
      text: pickUiText(lang, '加载活动', 'Load'),
      attrs: { type: 'button' },
    });
    loadCampBtn.disabled = this.busy;
    loadCampBtn.addEventListener('click', () => void this.loadPublicCampaign());
    slugInline.appendChild(slugInput);
    slugInline.appendChild(loadCampBtn);
    slugGroup.appendChild(slugInline);
    campRow.appendChild(slugGroup);

    const codeGroup = el('div', { className: 'field-group' });
    codeGroup.appendChild(el('label', { className: 'field-label', text: pickUiText(lang, '活动投稿码 (>= 8 位)', 'Intake Code (>= 8 chars)') }));
    const codeInput = el('input', {
      className: 'field-input',
      attrs: { type: 'password', value: this.intakeCode, placeholder: pickUiText(lang, '向老师或管理员获取投稿码', 'Enter campaign intake code') },
    }) as HTMLInputElement;
    codeInput.addEventListener('input', () => {
      this.intakeCode = codeInput.value;
    });
    codeGroup.appendChild(codeInput);
    campRow.appendChild(codeGroup);
    container.appendChild(campRow);

    if (this.loadedCampaign) {
      const info = el('div', { className: 'callout-note submissions-camp-banner' });
      info.appendChild(el('strong', { text: this.loadedCampaign.title }));
      if (this.loadedCampaign.description) {
        info.appendChild(el('div', { text: this.loadedCampaign.description }));
      }
      info.appendChild(
        el('div', {
          className: 'submissions-meta-line',
          text: `${pickUiText(lang, '单文件上限', 'Max size')}: ${formatBytes(this.loadedCampaign.maxFileBytes)} · ${pickUiText(lang, '允许格式', 'Formats')}: ${this.loadedCampaign.allowedFormats.join(', ')}`,
        })
      );
      container.appendChild(info);
    }

    // File input + zero-traffic client precheck
    const fileGroup = el('div', { className: 'field-group' });
    fileGroup.appendChild(
      el('label', {
        className: 'field-label',
        text: pickUiText(lang, '选择文件（前端零流量安全预检 + SHA-256 计算）', 'Select File (Zero-Traffic Client Pre-Check + SHA-256)'),
      })
    );
    const fileInput = el('input', {
      className: 'field-input',
      attrs: { type: 'file', accept: '.md,.pdf,.docx,.pptx,.doc,.ppt,.html,.htm,.txt,.json' },
    }) as HTMLInputElement;
    fileInput.addEventListener('change', async () => {
      const f = fileInput.files?.[0];
      if (!f) return;
      this.busy = true;
      this.notice = null;
      this.render();
      try {
        const bytes = new Uint8Array(await f.arrayBuffer());
        const parsed = await parseMaterialBytes(f.name, f.type, bytes, browserInflate);
        const sha256 = await computeBytesSha256Hex(bytes);
        const analysis = analyzeMaterialContent({
          fileName: parsed.cleanFileName,
          format: parsed.format,
          text: parsed.rawText,
          headings: parsed.headings,
          warning: parsed.warning,
        });
        this.draftFile = {
          fileName: parsed.cleanFileName,
          format: parsed.format,
          bytes,
          sha256,
          titleGuess: parsed.titleGuess,
          rawText: parsed.rawText,
          docType: analysis.docType,
          analysisSummary: analysis.summary,
          draftAnalysis: analysis,
        };
        if (!this.titleInput.trim()) this.titleInput = parsed.titleGuess;
        this.docType = this.loadedCampaign?.defaultDocType ?? analysis.docType;
        this.keyBundle = rotateKeysOnFileChange(
          this.keyBundle,
          parsed.cleanFileName,
          bytes.byteLength,
          sha256,
          this.campaignSlug
        );
        this.notice = {
          kind: 'info',
          text: pickLangText(
            lang,
            `预检通过：${parsed.cleanFileName}（${formatBytes(bytes.byteLength)}，SHA-256 前缀 ${sha256.slice(0, 12)}）。`,
            `Pre-check passed: ${parsed.cleanFileName} (${formatBytes(bytes.byteLength)}, SHA-256 ${sha256.slice(0, 12)}).`
          ),
        };
      } catch (err) {
        this.draftFile = null;
        this.notice = { kind: 'error', text: err instanceof Error ? err.message : 'Pre-check failed.' };
      } finally {
        this.busy = false;
        this.render();
      }
    });
    fileGroup.appendChild(fileInput);
    container.appendChild(fileGroup);

    // Metadata fields
    const metaGrid = el('div', { className: 'submissions-grid-2' });
    const titleGroup = el('div', { className: 'field-group' });
    titleGroup.appendChild(el('label', { className: 'field-label', text: pickUiText(lang, '资料标题', 'Document Title') }));
    const titleEl = el('input', {
      className: 'field-input',
      attrs: { type: 'text', value: this.titleInput, maxlength: '140', placeholder: pickUiText(lang, '例如：第 4 章 期权定价课堂笔记', 'e.g. Chapter 4 Option Pricing Notes') },
    }) as HTMLInputElement;
    titleEl.addEventListener('input', () => {
      this.titleInput = titleEl.value;
    });
    titleGroup.appendChild(titleEl);
    metaGrid.appendChild(titleGroup);

    const aliasGroup = el('div', { className: 'field-group' });
    aliasGroup.appendChild(el('label', { className: 'field-label', text: pickUiText(lang, '可选署名/昵称（勿填真实学号/手机号）', 'Optional Alias (No Student ID / Phone)') }));
    const aliasEl = el('input', {
      className: 'field-input',
      attrs: { type: 'text', value: this.submitterAlias, maxlength: '40', placeholder: pickUiText(lang, '可留空匿名', 'Optional') },
    }) as HTMLInputElement;
    aliasEl.addEventListener('input', () => {
      this.submitterAlias = aliasEl.value;
    });
    aliasGroup.appendChild(aliasEl);
    metaGrid.appendChild(aliasGroup);
    container.appendChild(metaGrid);

    const noteGroup = el('div', { className: 'field-group' });
    noteGroup.appendChild(el('label', { className: 'field-label', text: pickUiText(lang, '给审核者的备注（可选，<= 500 字）', 'Note to Reviewer (optional)') }));
    const noteEl = el('textarea', {
      className: 'field-input',
      attrs: { rows: '2', maxlength: '500', placeholder: pickUiText(lang, '补充来源、适用章节或注意事项', 'Source, chapter scope, or notes') },
    }) as HTMLTextAreaElement;
    noteEl.value = this.submitterNote;
    noteEl.addEventListener('input', () => {
      this.submitterNote = noteEl.value;
    });
    noteGroup.appendChild(noteEl);
    container.appendChild(noteGroup);

    // Explicit opt-in personal device receipt checkbox (default UNCHECKED to protect shared classroom PCs)
    const optInLabel = el('label', { className: 'submissions-checkbox-row' });
    const optInCb = el('input', { attrs: { type: 'checkbox' } }) as HTMLInputElement;
    optInCb.checked = this.rememberOnPersonalDevice;
    optInCb.addEventListener('change', () => {
      this.rememberOnPersonalDevice = optInCb.checked;
    });
    optInLabel.appendChild(optInCb);
    optInLabel.appendChild(
      el('span', {
        text: pickUiText(
          lang,
          '在个人设备记住回执（公共/教室电脑请勿勾选；默认仅一次性显示）',
          'Remember receipt on this personal device (leave unchecked on shared/classroom PCs)'
        ),
      })
    );
    container.appendChild(optInLabel);

    const submitActions = el('div', { className: 'kp-actions' });
    const submitBtn = el('button', {
      className: 'btn btn-primary',
      text: this.busy ? pickUiText(lang, '正在加密投递...', 'Submitting...') : pickUiText(lang, '安全单向投递', 'Submit Quarantined File'),
      attrs: { type: 'button', 'data-action': 'submit-quarantine-file' },
    });
    submitBtn.disabled = this.busy || !this.draftFile || !this.campaignSlug.trim() || this.intakeCode.trim().length < 8;
    submitBtn.addEventListener('click', () => void this.handleSubmit());
    submitActions.appendChild(submitBtn);
    container.appendChild(submitActions);

    // Disposable Receipt Card
    if (this.lastReceipt) {
      const card = el('div', { className: 'card submissions-receipt-card' });
      card.appendChild(
        el('h4', {
          className: 'kp-title',
          text: pickUiText(lang, '投递成功 · 请妥善保存一次性回执', 'Submission Received · Save Your One-Time Receipt'),
        })
      );
      const summaryText = `Submission ID: ${this.lastReceipt.submissionId}\nCampaign: ${this.lastReceiptCampaignSlug || this.campaignSlug}\nReceipt Token: ${this.lastReceiptToken}\nIdempotency Key: ${this.lastIdempotencyKey}\nSHA-256: ${this.lastReceipt.contentSha256}`;
      card.appendChild(el('pre', { className: 'submissions-receipt-pre', text: summaryText }));
      const copyBtn = el('button', {
        className: 'btn btn-sm btn-primary',
        text: pickUiText(lang, '复制完整回执', 'Copy Receipt'),
        attrs: { type: 'button' },
      });
      copyBtn.addEventListener('click', () => {
        if (!navigator.clipboard?.writeText) {
          this.notice = { kind: 'error', text: pickUiText(lang, '当前浏览器不支持剪贴板 API，请手动选中复制。', 'Clipboard API unavailable; please copy manually.') };
          this.render();
          return;
        }
        navigator.clipboard
          .writeText(summaryText)
          .then(() => {
            this.notice = { kind: 'info', text: pickUiText(lang, '回执已复制到剪贴板。', 'Receipt copied to clipboard.') };
            this.render();
          })
          .catch(() => {
            this.notice = { kind: 'error', text: pickUiText(lang, '剪贴板写入被拒绝，请手动选中上方回执复制。', 'Clipboard write denied; copy receipt manually.') };
            this.render();
          });
      });
      card.appendChild(copyBtn);
      container.appendChild(card);
    }
  }

  private async handleSubmit(): Promise<void> {
    if (!this.draftFile) return;
    this.busy = true;
    this.notice = null;
    this.render();
    try {
      const targetSlug = this.campaignSlug.trim().toLowerCase();
      const keys = rotateKeysOnFileChange(
        this.keyBundle,
        this.draftFile.fileName,
        this.draftFile.bytes.byteLength,
        this.draftFile.sha256,
        targetSlug
      );
      this.keyBundle = keys;
      const fields = sanitizeSubmissionMetadataFields({
        title: this.titleInput || this.draftFile.titleGuess,
        submitterAlias: this.submitterAlias,
        submitterNote: this.submitterNote,
      });
      const repo = this.store.getSubmissionsRepo();
      const res = await repo.submitMaterial({
        campaignSlug: targetSlug,
        intakeCode: this.intakeCode.trim(),
        receiptToken: keys.receiptToken,
        idempotencyKey: keys.idempotencyKey,
        contentSha256: this.draftFile.sha256,
        title: fields.title || this.draftFile.fileName,
        fileName: this.draftFile.fileName,
        format: this.draftFile.format,
        docType: this.docType,
        moduleTag: this.moduleTag,
        submitterAlias: fields.submitterAlias,
        submitterNote: fields.submitterNote,
        bytes: this.draftFile.bytes,
        draftAnalysis: this.draftFile.draftAnalysis,
        previewExcerpt: this.draftFile.rawText.slice(0, 8000),
      });
      this.lastReceipt = res;
      this.lastReceiptCampaignSlug = targetSlug;
      this.lastReceiptToken = keys.receiptToken;
      this.lastIdempotencyKey = keys.idempotencyKey;
      this.lookupSubId = res.submissionId;
      this.lookupToken = keys.receiptToken;
      this.lookupIdemKey = keys.idempotencyKey;
      this.lookupSlug = this.campaignSlug.trim().toLowerCase();

      if (this.rememberOnPersonalDevice) {
        this.saveReceiptOptIn({
          submissionId: res.submissionId,
          campaignSlug: this.campaignSlug.trim().toLowerCase(),
          receiptToken: keys.receiptToken,
          idempotencyKey: keys.idempotencyKey,
          fileName: res.fileName,
          title: fields.title || res.fileName,
          contentSha256: res.contentSha256,
          submittedAt: Date.now(),
          expiresAt: res.expiresAt,
        });
      }
      this.notice = {
        kind: 'info',
        text: res.idempotentReplay
          ? pickUiText(this.store.getLang(), '已命中幂等重放，返回原投递回执（未重复扣配额）。', 'Idempotent replay matched existing receipt.')
          : pickUiText(this.store.getLang(), '已安全投递至隔离审核区，等待站长核验。', 'Submitted to quarantine review inbox.'),
      };
    } catch (err) {
      this.notice = { kind: 'error', text: this.formatError(err) };
    } finally {
      this.busy = false;
      this.render();
    }
  }

  private renderReceiptTab(container: HTMLElement, lang: LangMode): void {
    const saved = this.loadSavedReceipts();
    if (saved.length > 0) {
      const savedCard = el('div', { className: 'card submissions-saved-box' });
      const top = el('div', { className: 'control-row' });
      top.appendChild(el('strong', { text: pickUiText(lang, '本机已选记住的回执', 'Saved Personal Receipts') }));
      const clearBtn = el('button', {
        className: 'btn btn-sm btn-danger',
        text: pickUiText(lang, '清空本机回执', 'Clear Saved'),
        attrs: { type: 'button' },
      });
      clearBtn.addEventListener('click', () => {
        this.clearSavedReceipts();
        this.render();
      });
      top.appendChild(clearBtn);
      savedCard.appendChild(top);
      for (const item of saved) {
        const row = el('button', {
          className: 'btn btn-sm',
          text: `${item.title} (${item.submissionId})`,
          attrs: { type: 'button' },
        });
        row.addEventListener('click', () => {
          this.lookupSubId = item.submissionId;
          this.lookupToken = item.receiptToken;
          this.lookupIdemKey = item.idempotencyKey;
          this.lookupSlug = item.campaignSlug;
          this.render();
        });
        savedCard.appendChild(row);
      }
      container.appendChild(savedCard);
    }

    const grid = el('div', { className: 'submissions-grid-2' });
    const idGroup = el('div', { className: 'field-group' });
    idGroup.appendChild(el('label', { className: 'field-label', text: pickUiText(lang, '投稿编号 (Submission ID)', 'Submission ID') }));
    const idInput = el('input', {
      className: 'field-input',
      attrs: { type: 'text', value: this.lookupSubId, placeholder: 'sub_...' },
    }) as HTMLInputElement;
    idInput.addEventListener('input', () => {
      this.lookupSubId = idInput.value;
    });
    idGroup.appendChild(idInput);
    grid.appendChild(idGroup);

    const tokGroup = el('div', { className: 'field-group' });
    tokGroup.appendChild(el('label', { className: 'field-label', text: pickUiText(lang, '回执令牌 (64 位 hex)', 'Receipt Token (64-hex)') }));
    const tokInput = el('input', {
      className: 'field-input',
      attrs: { type: 'password', value: this.lookupToken },
    }) as HTMLInputElement;
    tokInput.addEventListener('input', () => {
      this.lookupToken = tokInput.value;
    });
    tokGroup.appendChild(tokInput);
    grid.appendChild(tokGroup);
    container.appendChild(grid);

    const actions = el('div', { className: 'kp-actions' });
    const queryBtn = el('button', {
      className: 'btn btn-primary btn-sm',
      text: pickUiText(lang, '查询审核状态', 'Check Status'),
      attrs: { type: 'button' },
    });
    queryBtn.disabled = this.busy || !this.lookupSubId.trim() || !this.lookupToken.trim();
    queryBtn.addEventListener('click', async () => {
      this.busy = true;
      this.notice = null;
      this.render();
      try {
        const res = await this.store
          .getSubmissionsRepo()
          .getSubmissionStatus(this.lookupSubId.trim(), this.lookupToken.trim());
        this.lookupStatusResult = res;
        if (!res) {
          this.notice = { kind: 'error', text: pickUiText(lang, '未找到对应回执或该稿件已擦除。', 'Receipt not found or erased.') };
        }
      } catch (err) {
        this.notice = { kind: 'error', text: this.formatError(err) };
      } finally {
        this.busy = false;
        this.render();
      }
    });
    actions.appendChild(queryBtn);

    const withdrawBtn = el('button', {
      className: 'btn btn-danger btn-sm',
      text: pickUiText(lang, '撤回待审投稿', 'Withdraw Pending'),
      attrs: { type: 'button' },
    });
    withdrawBtn.disabled = this.busy || !this.lookupSubId.trim() || !this.lookupToken.trim();
    withdrawBtn.addEventListener('click', async () => {
      this.busy = true;
      this.notice = null;
      this.render();
      try {
        await this.store
          .getSubmissionsRepo()
          .withdrawSubmission(this.lookupSubId.trim(), this.lookupToken.trim());
        this.lookupStatusResult = null;
        this.notice = { kind: 'info', text: pickUiText(lang, '已撤回投稿并触发隔离原件清理。', 'Submission withdrawn and queued for cleanup.') };
      } catch (err) {
        this.notice = { kind: 'error', text: this.formatError(err) };
      } finally {
        this.busy = false;
        this.render();
      }
    });
    actions.appendChild(withdrawBtn);
    container.appendChild(actions);

    if (this.lookupStatusResult) {
      const s = this.lookupStatusResult;
      const box = el('div', { className: 'callout-note' });
      box.appendChild(el('strong', { text: `${s.title} · [${s.status.toUpperCase()}]` }));
      if (s.reviewNote) {
        box.appendChild(el('div', { text: `${pickUiText(lang, '审核意见', 'Review Note')}: ${s.reviewNote}` }));
      }
      if (s.publishedMaterialId) {
        const jump = el('button', {
          className: 'btn btn-sm btn-primary',
          text: pickUiText(lang, '直达已发布资料', 'Open Published Material'),
          attrs: { type: 'button' },
        });
        jump.addEventListener('click', () => {
          this.close();
          this.store.jumpToMaterial(s.publishedMaterialId!);
        });
        box.appendChild(jump);
      }
      container.appendChild(box);
    }

    // Recovery by Idempotency Key (survives campaign close / code rotation)
    const recBox = el('div', { className: 'card submissions-recover-box' });
    recBox.appendChild(
      el('h4', {
        className: 'kp-title',
        text: pickUiText(lang, '断网/关箱回执恢复（凭幂等键 + 回执令牌）', 'Lost-Response Recovery (by Idempotency Key)'),
      })
    );
    const recGrid = el('div', { className: 'submissions-grid-2' });
    const recSlug = el('input', {
      className: 'field-input',
      attrs: { type: 'text', value: this.lookupSlug, placeholder: 'Campaign slug' },
    }) as HTMLInputElement;
    recSlug.addEventListener('input', () => {
      this.lookupSlug = recSlug.value;
    });
    const recKey = el('input', {
      className: 'field-input',
      attrs: { type: 'text', value: this.lookupIdemKey, placeholder: 'Idempotency UUID' },
    }) as HTMLInputElement;
    recKey.addEventListener('input', () => {
      this.lookupIdemKey = recKey.value;
    });
    recGrid.appendChild(recSlug);
    recGrid.appendChild(recKey);
    recBox.appendChild(recGrid);
    const recBtn = el('button', {
      className: 'btn btn-sm',
      text: pickUiText(lang, '恢复回执编号', 'Recover Receipt'),
      attrs: { type: 'button' },
    });
    recBtn.disabled = this.busy || !this.lookupSlug.trim() || !this.lookupIdemKey.trim() || !this.lookupToken.trim();
    recBtn.addEventListener('click', async () => {
      this.busy = true;
      this.notice = null;
      this.render();
      try {
        const res = await this.store
          .getSubmissionsRepo()
          .recoverByIdempotency(this.lookupSlug.trim(), this.lookupIdemKey.trim(), this.lookupToken.trim());
        if (res.kind === 'committed') {
          this.lookupSubId = res.receipt.submissionId;
          this.notice = { kind: 'info', text: `已恢复投稿编号：${res.receipt.submissionId}（状态：${res.receipt.status}）` };
        } else if (res.kind === 'in_flight') {
          this.notice = { kind: 'info', text: `投递仍在处理中，请 ${res.retryAfterSec} 秒后重试。` };
        } else {
          this.notice = { kind: 'error', text: '未匹配到该幂等键对应的投稿记录。' };
        }
      } catch (err) {
        this.notice = { kind: 'error', text: this.formatError(err) };
      } finally {
        this.busy = false;
        this.render();
      }
    });
    recBox.appendChild(recBtn);
    container.appendChild(recBox);
  }

  private renderAdminInbox(container: HTMLElement, lang: LangMode): void {
    // Stats & Sweep bar
    if (this.adminPage) {
      const st = this.adminPage.stats;
      const statsBar = el('div', { className: 'submissions-stats-bar' });
      statsBar.appendChild(
        el('span', {
          className: 'meta-pill',
          text: `${pickUiText(lang, '待审占用', 'Active')}: ${st.logicalCount} (${formatBytes(st.logicalBytes)})`,
        })
      );
      statsBar.appendChild(
        el('span', {
          className: 'meta-pill',
          text: `${pickUiText(lang, '隔离池物理占用', 'Quarantine Pool')}: ${formatBytes(st.physicalReservedBytes)} / ${formatBytes(st.physicalCapBytes)}`,
        })
      );
      statsBar.appendChild(
        el('span', {
          className: 'meta-pill',
          text: `${pickUiText(lang, '待删队列', 'Delete Queue')}: ${st.pendingDeleteQueueCount}`,
        })
      );
      statsBar.appendChild(
        el('span', {
          className: 'meta-pill',
          text:
            st.schedulingMode === 'cron_enabled'
              ? pickUiText(lang, '清理调度: Cron', 'Sweep: Cron')
              : pickUiText(lang, '清理调度: 手动/按需', 'Sweep: Manual/On-Demand'),
        })
      );
      const sweepBtn = el('button', {
        className: 'btn btn-sm',
        text: pickUiText(lang, '立即扫尾 (Sweep)', 'Run Sweep'),
        attrs: { type: 'button' },
      });
      sweepBtn.disabled = this.busy || this.batchDownloading || this.loadingMoreAdmin;
      sweepBtn.addEventListener('click', async () => {
        if (this.busy || this.batchDownloading || this.loadingMoreAdmin) return;
        this.busy = true;
        this.notice = null;
        this.render();
        try {
          const r = await this.store.getSubmissionsRepo().triggerSweep(this.store.getAdminToken());
          this.notice = {
            kind: 'info',
            text: `扫尾完成：删队已清 ${r.deleteQueueDrained.deleted} 项（待重试 ${r.deleteQueueDrained.failed}）。`,
          };
          await this.refreshAdminData();
        } catch (err) {
          this.notice = { kind: 'error', text: this.formatError(err) };
          this.busy = false;
          this.render();
        }
      });
      statsBar.appendChild(sweepBtn);
      container.appendChild(statsBar);
    }

    // Honest local-app security notice
    container.appendChild(
      el('div', {
        className: 'callout-pitfall',
        text: pickUiText(
          lang,
          '安全提示：HTTP 响应头（octet-stream / sandbox CSP）仅防浏览器脚本执行，不保证下载原件对本机 Office/PDF 阅读器无害；请在受保护视图/隔离环境打开，喂给本地 Agent 时遵守最小权限。',
          'Security notice: HTTP download headers only protect the browser session, not local Office/PDF apps. Open downloads in Protected View or an isolated sandbox.'
        ),
      })
    );

    // Sub-tabs
    const seg = el('div', { className: 'segmented submissions-seg' });
    const qBtn = el('button', {
      className: `seg-btn${this.adminSubTab === 'queue' ? ' active' : ''}`,
      text: pickUiText(lang, '审核队列', 'Review Queue'),
      attrs: { type: 'button' },
    });
    qBtn.addEventListener('click', () => {
      this.adminSubTab = 'queue';
      this.render();
    });
    const cBtn = el('button', {
      className: `seg-btn${this.adminSubTab === 'campaigns' ? ' active' : ''}`,
      text: pickUiText(lang, '投稿箱活动管理', 'Campaigns'),
      attrs: { type: 'button' },
    });
    cBtn.disabled = this.batchDownloading;
    cBtn.addEventListener('click', () => {
      if (this.batchDownloading) return;
      this.adminSubTab = 'campaigns';
      this.render();
    });
    seg.appendChild(qBtn);
    seg.appendChild(cBtn);
    container.appendChild(seg);

    if (this.adminSubTab === 'campaigns') {
      this.renderAdminCampaigns(container, lang);
      return;
    }

    // Filter row
    const filterRow = el('div', { className: 'kp-actions' });
    const statuses: Array<SubmissionInternalStatus | 'all'> = [
      'pending',
      'approved',
      'archived_offline',
      'rejected',
      'withdrawn',
      'all',
    ];
    for (const st of statuses) {
      const fBtn = el('button', {
        className: `btn btn-sm${this.adminFilterStatus === st ? ' btn-primary' : ''}`,
        text: st,
        attrs: { type: 'button' },
      });
      fBtn.disabled = this.busy || this.batchDownloading || this.loadingMoreAdmin;
      fBtn.addEventListener('click', () => {
        if (this.busy || this.batchDownloading || this.loadingMoreAdmin) return;
        this.adminFilterStatus = st;
        this.approvingId = null;
        this.approvePasscode = '';
        this.selectedDownloadIds.clear();
        void this.refreshAdminData();
      });
      filterRow.appendChild(fBtn);
    }
    container.appendChild(filterRow);

    const list = this.adminPage?.submissions ?? [];
    if (list.length === 0) {
      this.batchProgressEl = null;
      container.appendChild(
        el('div', {
          className: 'empty-state',
          text: pickUiText(lang, '当前筛选下暂无投稿记录。', 'No submissions match this filter.'),
        })
      );
      return;
    }

    const downloadableList = list.filter((s) => isSubmissionDownloadable(s));
    const selectedDownloadable = downloadableList.filter((s) => this.selectedDownloadIds.has(s.id));
    const batchTargets = selectedDownloadable.length > 0 ? selectedDownloadable : downloadableList;
    const batchEstBytes = batchTargets.reduce((sum, s) => sum + Math.max(0, s.sizeBytes), 0);
    const hasMorePages = this.adminPage?.nextCursorCreatedAt != null;
    const adminLocked = this.busy || this.batchDownloading || this.loadingMoreAdmin;

    // Batch ZIP Download Toolbar
    const batchBar = el('div', {
      className: 'submissions-batch-bar',
      attrs: { 'data-inbox-batch-bar': 'true' },
    });
    const selectAllLbl = el('label', { className: 'submissions-checkbox-inline' });
    const selectAllCb = el('input', {
      attrs: {
        type: 'checkbox',
        'data-action': 'inbox-select-all-downloadable',
        'aria-label': pickUiText(lang, '全选当前列表可下载原件', 'Select all downloadable submissions'),
      },
    }) as HTMLInputElement;
    selectAllCb.disabled = downloadableList.length === 0 || adminLocked;
    selectAllCb.checked =
      downloadableList.length > 0 && selectedDownloadable.length === downloadableList.length;
    selectAllCb.indeterminate =
      selectedDownloadable.length > 0 && selectedDownloadable.length < downloadableList.length;
    selectAllCb.addEventListener('change', () => {
      if (adminLocked) return;
      if (selectAllCb.checked) {
        for (const s of downloadableList) this.selectedDownloadIds.add(s.id);
      } else {
        this.selectedDownloadIds.clear();
      }
      this.render();
    });
    selectAllLbl.appendChild(selectAllCb);
    selectAllLbl.appendChild(
      el('span', {
        text:
          selectedDownloadable.length > 0
            ? pickUiText(
                lang,
                `已选 ${selectedDownloadable.length}/${downloadableList.length} 份可下载原件`,
                `Selected ${selectedDownloadable.length}/${downloadableList.length} downloadable`
              )
            : hasMorePages
              ? pickUiText(
                  lang,
                  `已加载 ${downloadableList.length} 份可下载（底部可加载更多）`,
                  `${downloadableList.length} loaded downloadable (more below)`
                )
              : pickUiText(
                  lang,
                  `当前列表可下载 ${downloadableList.length} 份原件`,
                  `${downloadableList.length} downloadable in view`
                ),
      })
    );
    batchBar.appendChild(selectAllLbl);

    const batchActions = el('div', { className: 'submissions-batch-actions' });
    if (this.batchDownloading) {
      const progEl = el('span', {
        className: 'submissions-batch-progress mono',
        text: this.batchProgressText,
        attrs: { 'data-inbox-batch-progress': 'true' },
      });
      this.batchProgressEl = progEl;
      batchActions.appendChild(progEl);
      const cancelBtn = el('button', {
        className: 'btn btn-sm btn-danger',
        text: pickUiText(lang, '取消打包', 'Cancel'),
        attrs: { type: 'button', 'data-action': 'cancel-batch-zip' },
      });
      cancelBtn.addEventListener('click', () => this.cancelBatchDownload(false));
      batchActions.appendChild(cancelBtn);
    } else {
      this.batchProgressEl = null;
      const zipBtnLabel =
        selectedDownloadable.length > 0
          ? pickUiText(
              lang,
              `打包下载已选 (${selectedDownloadable.length} · ${formatBytes(batchEstBytes)})`,
              `Download Selected ZIP (${selectedDownloadable.length} · ${formatBytes(batchEstBytes)})`
            )
          : hasMorePages
            ? pickUiText(
                lang,
                `一键打包当前已加载 (${downloadableList.length} · ${formatBytes(batchEstBytes)})`,
                `Download Loaded as ZIP (${downloadableList.length} · ${formatBytes(batchEstBytes)})`
              )
            : pickUiText(
                lang,
                `一键打包下载当前全部 (${downloadableList.length} · ${formatBytes(batchEstBytes)})`,
                `Download All as ZIP (${downloadableList.length} · ${formatBytes(batchEstBytes)})`
              );
      const zipBtn = el('button', {
        className: 'btn btn-sm btn-primary',
        text: zipBtnLabel,
        attrs: { type: 'button', 'data-action': 'batch-download-zip' },
      });
      zipBtn.disabled = adminLocked || downloadableList.length === 0;
      zipBtn.addEventListener('click', () => {
        void this.handleBatchZipDownload(batchTargets);
      });
      batchActions.appendChild(zipBtn);
    }
    batchBar.appendChild(batchActions);
    container.appendChild(batchBar);

    for (const sub of list) {
      container.appendChild(this.renderAdminSubmissionCard(sub, lang));
    }

    if (hasMorePages) {
      const moreRow = el('div', { className: 'submissions-load-more-row' });
      const moreBtn = el('button', {
        className: 'btn btn-sm',
        text: this.loadingMoreAdmin
          ? pickUiText(lang, '正在加载更多稿件...', 'Loading more...')
          : pickUiText(lang, '加载更多历史稿件（便于一并打包）', 'Load More Submissions'),
        attrs: { type: 'button', 'data-action': 'load-more-admin-submissions' },
      });
      moreBtn.disabled = adminLocked;
      moreBtn.addEventListener('click', () => void this.loadMoreAdminSubmissions());
      moreRow.appendChild(moreBtn);
      container.appendChild(moreRow);
    }
  }

  private renderAdminSubmissionCard(sub: SubmissionRecordAdmin, lang: LangMode): HTMLElement {
    const card = el('div', { className: 'card submissions-item-card' });
    const top = el('div', { className: 'control-row' });
    const downloadable = isSubmissionDownloadable(sub);
    const adminLocked = this.busy || this.batchDownloading || this.loadingMoreAdmin;
    if (downloadable) {
      const titleWrap = el('label', { className: 'submissions-card-title-wrap' });
      const cb = el('input', {
        attrs: {
          type: 'checkbox',
          'data-select-submission': sub.id,
          'aria-label': pickUiText(lang, `选择打包 ${sub.title}`, `Select ${sub.title} for ZIP`),
        },
      }) as HTMLInputElement;
      cb.checked = this.selectedDownloadIds.has(sub.id);
      cb.disabled = adminLocked;
      cb.addEventListener('change', () => {
        if (adminLocked) return;
        if (cb.checked) this.selectedDownloadIds.add(sub.id);
        else this.selectedDownloadIds.delete(sub.id);
        this.render();
      });
      titleWrap.appendChild(cb);
      titleWrap.appendChild(el('strong', { text: `${sub.title} (${sub.fileName})` }));
      top.appendChild(titleWrap);
    } else {
      top.appendChild(el('strong', { text: `${sub.title} (${sub.fileName})` }));
    }
    top.appendChild(
      el('span', {
        className: 'meta-pill',
        text: `${sub.status} · .${sub.format} · ${formatBytes(sub.sizeBytes)}${sub.contentSha256Prefix ? ` · #${sub.contentSha256Prefix}` : ''}`,
      })
    );
    card.appendChild(top);

    if (sub.draftAnalysisTrust === 'untrusted_client_draft') {
      card.appendChild(
        el('div', {
          className: 'submissions-untrusted-tag',
          text: pickUiText(
            lang,
            'untrusted_client_draft · 客户端草稿未经核验（默认绝不自动发布；仅勾选采纳才会使用）',
            'untrusted_client_draft · Client draft is NOT auto-published unless explicitly opted in'
          ),
        })
      );
    }

    if (sub.draftAnalysis?.summary || sub.previewExcerpt) {
      const previewDetails = el('details', { className: 'submissions-draft-preview' });
      previewDetails.appendChild(
        el('summary', {
          text: pickUiText(lang, '展开审阅投稿草稿摘要与纯文本片段（只读文本）', 'Inspect Untrusted Draft & Excerpt (plain text)'),
        })
      );
      if (sub.draftAnalysis?.summary) {
        previewDetails.appendChild(
          el('div', {
            className: 'submissions-meta-line',
            text: `草稿摘要: ${sub.draftAnalysis.summary}`,
          })
        );
      }
      if (sub.previewExcerpt) {
        previewDetails.appendChild(
          el('pre', {
            className: 'submissions-receipt-pre',
            text: sub.previewExcerpt.slice(0, 1200),
          })
        );
      }
      card.appendChild(previewDetails);
    }

    if (sub.submitterAlias || sub.submitterNote) {
      card.appendChild(
        el('div', {
          className: 'submissions-meta-line',
          text: `${sub.submitterAlias ? `[${sub.submitterAlias}] ` : ''}${sub.submitterNote}`,
        })
      );
    }

    const actions = el('div', { className: 'kp-actions' });

    if (sub.status !== 'erased' && !sub.storageReleased) {
      const dlBtn = el('button', {
        className: 'btn btn-sm',
        text: pickUiText(lang, '隔离下载原件', 'Download Quarantined'),
        attrs: { type: 'button' },
      });
      dlBtn.disabled = adminLocked;
      dlBtn.addEventListener('click', async () => {
        if (this.busy || this.batchDownloading || this.loadingMoreAdmin) return;
        try {
          const payload = await this.store
            .getSubmissionsRepo()
            .downloadAdminSubmissionFile(sub.id, this.store.getAdminToken());
          if (!payload) {
            this.notice = { kind: 'error', text: '原件已清理或不存在。' };
            this.render();
            return;
          }
          triggerBlobDownload(
            payload.bytes,
            'application/octet-stream',
            resolveBatchFileName(payload.fileName, sub)
          );
        } catch (err) {
          this.notice = { kind: 'error', text: this.formatError(err) };
          this.render();
        }
      });
      actions.appendChild(dlBtn);
    }

    if (sub.status === 'pending') {
      const appBtn = el('button', {
        className: 'btn btn-sm btn-primary',
        text: pickUiText(lang, '转正发布', 'Approve & Publish'),
        attrs: { type: 'button' },
      });
      appBtn.disabled = adminLocked;
      appBtn.addEventListener('click', () => {
        if (this.busy || this.batchDownloading || this.loadingMoreAdmin) return;
        this.approvingId = this.approvingId === sub.id ? null : sub.id;
        this.approveVisibility = 'public';
        this.approvePasscode = '';
        this.approveReviewNote = '';
        this.approveUseDraftAnalysis = false;
        this.approveVerifiedRawText = '';
        this.render();
      });
      actions.appendChild(appBtn);

      const resBtn = el('button', {
        className: 'btn btn-sm',
        text: pickUiText(lang, '线下留档', 'Archive Offline'),
        attrs: { type: 'button' },
      });
      resBtn.disabled = adminLocked;
      resBtn.addEventListener('click', async () => {
        if (this.busy || this.batchDownloading || this.loadingMoreAdmin) return;
        this.busy = true;
        try {
          await this.store.getSubmissionsRepo().resolveSubmissionOffline(sub.id, 'Archived offline', this.store.getAdminToken());
          await this.refreshAdminData();
        } catch (err) {
          this.notice = { kind: 'error', text: this.formatError(err) };
          this.busy = false;
          this.render();
        }
      });
      actions.appendChild(resBtn);

      const rejBtn = el('button', {
        className: 'btn btn-sm btn-danger',
        text: pickUiText(lang, '驳回', 'Reject'),
        attrs: { type: 'button' },
      });
      rejBtn.disabled = adminLocked;
      rejBtn.addEventListener('click', async () => {
        if (this.busy || this.batchDownloading || this.loadingMoreAdmin) return;
        this.busy = true;
        try {
          await this.store.getSubmissionsRepo().rejectSubmission(sub.id, 'Rejected by reviewer', this.store.getAdminToken());
          await this.refreshAdminData();
        } catch (err) {
          this.notice = { kind: 'error', text: this.formatError(err) };
          this.busy = false;
          this.render();
        }
      });
      actions.appendChild(rejBtn);
    }

    if (sub.status !== 'approving' && sub.status !== 'erased') {
      if (sub.status === 'approved') {
        const alsoLabel = el('label', { className: 'submissions-checkbox-inline' });
        const cb = el('input', { attrs: { type: 'checkbox' } }) as HTMLInputElement;
        cb.checked = this.erasePublishedToggle.has(sub.id);
        cb.disabled = adminLocked;
        cb.addEventListener('change', () => {
          if (adminLocked) return;
          if (cb.checked) this.erasePublishedToggle.add(sub.id);
          else this.erasePublishedToggle.delete(sub.id);
        });
        alsoLabel.appendChild(cb);
        alsoLabel.appendChild(el('span', { text: pickUiText(lang, '连删正式副本', 'Also delete published') }));
        actions.appendChild(alsoLabel);
      }

      const eraseBtn = el('button', {
        className: 'btn btn-sm btn-danger',
        text: pickUiText(lang, '隐私硬擦除', 'Privacy Erase'),
        attrs: { type: 'button' },
      });
      eraseBtn.disabled = adminLocked;
      eraseBtn.addEventListener('click', async () => {
        if (this.busy || this.batchDownloading || this.loadingMoreAdmin) return;
        this.busy = true;
        this.notice = null;
        this.render();
        try {
          await this.store.getSubmissionsRepo().eraseSubmissionPrivacy(
            sub.id,
            { alsoDeletePublished: this.erasePublishedToggle.has(sub.id) },
            this.store.getAdminToken()
          );
          await this.store.refreshMaterials();
          await this.refreshAdminData();
        } catch (err) {
          this.notice = { kind: 'error', text: this.formatError(err) };
          this.busy = false;
          this.render();
        }
      });
      actions.appendChild(eraseBtn);
    }
    card.appendChild(actions);

    // Inline Approve panel
    if (this.approvingId === sub.id) {
      const box = el('div', { className: 'submissions-approve-box' });
      const visRow = el('div', { className: 'submissions-grid-2' });
      const visSelect = el('select', { className: 'field-input' }) as HTMLSelectElement;
      visSelect.appendChild(el('option', { text: pickUiText(lang, '公开可见', 'Public'), attrs: { value: 'public' } }));
      visSelect.appendChild(el('option', { text: pickUiText(lang, '口令私密', 'Private'), attrs: { value: 'private' } }));
      visSelect.value = this.approveVisibility;
      visSelect.disabled = adminLocked;
      visSelect.addEventListener('change', () => {
        if (adminLocked) return;
        this.approveVisibility = visSelect.value === 'private' ? 'private' : 'public';
        this.render();
      });
      visRow.appendChild(visSelect);

      if (this.approveVisibility === 'private') {
        const passIn = el('input', {
          className: 'field-input',
          attrs: { type: 'password', value: this.approvePasscode, placeholder: `>= ${MIN_PASSCODE_LENGTH} chars passcode` },
        }) as HTMLInputElement;
        passIn.disabled = adminLocked;
        passIn.addEventListener('input', () => {
          this.approvePasscode = passIn.value;
        });
        visRow.appendChild(passIn);
      }
      box.appendChild(visRow);

      const noteIn = el('input', {
        className: 'field-input',
        attrs: {
          type: 'text',
          value: this.approveReviewNote,
          maxlength: '200',
          placeholder: pickUiText(lang, '审核意见（可选，投稿者回执可见）', 'Review note (optional)'),
        },
      }) as HTMLInputElement;
      noteIn.disabled = adminLocked;
      noteIn.addEventListener('input', () => {
        this.approveReviewNote = noteIn.value;
      });
      box.appendChild(noteIn);

      if (sub.format === 'pdf') {
        const pdfText = el('textarea', {
          className: 'field-input',
          attrs: {
            rows: '2',
            placeholder: pickUiText(lang, 'PDF 人工核验文本（可选；留空则仅留原件）', 'Verified PDF plain text (optional)'),
          },
        }) as HTMLTextAreaElement;
        pdfText.value = this.approveVerifiedRawText;
        pdfText.disabled = adminLocked;
        pdfText.addEventListener('input', () => {
          this.approveVerifiedRawText = pdfText.value;
        });
        box.appendChild(pdfText);
      }

      if (sub.draftAnalysis) {
        const useDraftLbl = el('label', { className: 'submissions-checkbox-row' });
        const useDraftCb = el('input', { attrs: { type: 'checkbox' } }) as HTMLInputElement;
        useDraftCb.checked = this.approveUseDraftAnalysis;
        useDraftCb.disabled = adminLocked;
        useDraftCb.addEventListener('change', () => {
          this.approveUseDraftAnalysis = useDraftCb.checked;
        });
        useDraftLbl.appendChild(useDraftCb);
        useDraftLbl.appendChild(
          el('span', {
            text: pickUiText(
              lang,
              '采纳投稿者草稿分析（已核验无误；默认不采纳，防止未审文本直接上线）',
              'Adopt submitter draft analysis (verified clean; unchecked by default)'
            ),
          })
        );
        box.appendChild(useDraftLbl);
      }

      const confirmAppBtn = el('button', {
        className: 'btn btn-primary btn-sm',
        text: pickUiText(lang, '确认原子转正并入库', 'Confirm Atomic Approve'),
        attrs: { type: 'button', 'data-action': 'confirm-approve-submission' },
      });
      confirmAppBtn.disabled =
        adminLocked || (this.approveVisibility === 'private' && this.approvePasscode.trim().length < MIN_PASSCODE_LENGTH);
      confirmAppBtn.addEventListener('click', async () => {
        if (this.busy || this.batchDownloading || this.loadingMoreAdmin) return;
        this.busy = true;
        this.notice = null;
        this.render();
        try {
          await this.store.getSubmissionsRepo().approveSubmission(
            sub.id,
            {
              visibility: this.approveVisibility,
              passcode: this.approveVisibility === 'private' ? this.approvePasscode.trim() : undefined,
              useDraftAnalysis: this.approveUseDraftAnalysis,
              verifiedRawText: sub.format === 'pdf' && this.approveVerifiedRawText.trim() ? this.approveVerifiedRawText : undefined,
              reviewNote: this.approveReviewNote,
            },
            this.store.getAdminToken()
          );
          this.approvingId = null;
          this.approvePasscode = '';
          this.approveReviewNote = '';
          this.approveVerifiedRawText = '';
          this.notice = { kind: 'info', text: '已原子转正并发布到正式资料库，旧隔离原件已触发清理。' };
          await this.store.refreshMaterials();
          await this.refreshAdminData();
        } catch (err) {
          this.notice = { kind: 'error', text: this.formatError(err) };
          this.busy = false;
          this.render();
        }
      });
      box.appendChild(confirmAppBtn);
      card.appendChild(box);
    }

    return card;
  }

  private renderAdminCampaigns(container: HTMLElement, lang: LangMode): void {
    const createCard = el('div', { className: 'card submissions-item-card' });
    createCard.appendChild(el('h4', { className: 'kp-title', text: pickUiText(lang, '新建投稿箱活动', 'Create Intake Campaign') }));
    const g = el('div', { className: 'submissions-grid-2' });

    const slugIn = el('input', {
      className: 'field-input',
      attrs: { type: 'text', value: this.newCampSlug, placeholder: 'slug (e.g. inbox-a7x3k9m2)' },
    }) as HTMLInputElement;
    slugIn.addEventListener('input', () => {
      this.newCampSlug = slugIn.value;
    });
    const titleIn = el('input', {
      className: 'field-input',
      attrs: { type: 'text', value: this.newCampTitle, placeholder: pickUiText(lang, '活动标题（如：期中复习资料征集）', 'Campaign title') },
    }) as HTMLInputElement;
    titleIn.addEventListener('input', () => {
      this.newCampTitle = titleIn.value;
    });
    const codeIn = el('input', {
      className: 'field-input',
      attrs: { type: 'text', value: this.newCampCode, placeholder: 'Intake code (>= 8 random chars)' },
    }) as HTMLInputElement;
    codeIn.addEventListener('input', () => {
      this.newCampCode = codeIn.value;
    });
    const descIn = el('input', {
      className: 'field-input',
      attrs: { type: 'text', value: this.newCampDesc, placeholder: pickUiText(lang, '活动说明（可选）', 'Description (optional)') },
    }) as HTMLInputElement;
    descIn.addEventListener('input', () => {
      this.newCampDesc = descIn.value;
    });

    g.appendChild(slugIn);
    g.appendChild(titleIn);
    g.appendChild(codeIn);
    g.appendChild(descIn);
    createCard.appendChild(g);

    const createActions = el('div', { className: 'kp-actions' });
    const regenBtn = el('button', {
      className: 'btn btn-sm',
      text: pickUiText(lang, '重随 Slug/投稿码', 'Regenerate Code'),
      attrs: { type: 'button' },
    });
    regenBtn.addEventListener('click', () => {
      this.newCampSlug = generateRandomCampaignSlug('inbox');
      this.newCampCode = generateStrongIntakeCode(10);
      this.render();
    });
    const createBtn = el('button', {
      className: 'btn btn-primary btn-sm',
      text: pickUiText(lang, '创建投稿箱', 'Create Campaign'),
      attrs: { type: 'button' },
    });
    createBtn.disabled = this.busy || !this.newCampTitle.trim();
    createBtn.addEventListener('click', async () => {
      this.busy = true;
      this.notice = null;
      this.render();
      try {
        const created = await this.store.getSubmissionsRepo().createCampaign(
          {
            slug: this.newCampSlug.trim().toLowerCase(),
            title: this.newCampTitle.trim(),
            description: this.newCampDesc.trim(),
            intakeCode: this.newCampCode.trim(),
            maxFileBytes: this.newCampMaxMb * 1024 * 1024,
          },
          this.store.getAdminToken()
        );
        this.notice = {
          kind: 'info',
          text: `投稿箱已创建！直达链接参数：?submit=${created.slug}，投稿码：${this.newCampCode.trim()}`,
        };
        this.newCampSlug = generateRandomCampaignSlug('inbox');
        this.newCampCode = generateStrongIntakeCode(10);
        this.newCampTitle = '';
        this.newCampDesc = '';
        await this.refreshAdminData();
      } catch (err) {
        this.notice = { kind: 'error', text: this.formatError(err) };
        this.busy = false;
        this.render();
      }
    });
    createActions.appendChild(regenBtn);
    createActions.appendChild(createBtn);
    createCard.appendChild(createActions);
    container.appendChild(createCard);

    for (const c of this.adminCampaigns) {
      const card = el('div', { className: 'card submissions-item-card' });
      const top = el('div', { className: 'control-row' });
      top.appendChild(el('strong', { text: `${c.title} (?submit=${c.slug})` }));
      top.appendChild(
        el('span', {
          className: 'meta-pill',
          text: `${c.enabled ? 'OPEN' : 'CLOSED'} · ${c.usedItems}/${c.maxItems} · ${formatBytes(c.usedBytes)}/${formatBytes(c.quotaBytes)}`,
        })
      );
      card.appendChild(top);

      const acts = el('div', { className: 'kp-actions' });
      const copyLink = el('button', {
        className: 'btn btn-sm',
        text: pickUiText(lang, '复制直达链接', 'Copy ?submit Link'),
        attrs: { type: 'button' },
      });
      copyLink.addEventListener('click', () => {
        const shareUrl = `${window.location.origin}${window.location.pathname}?submit=${c.slug}`;
        void navigator.clipboard?.writeText(shareUrl);
        this.notice = { kind: 'info', text: `已复制投稿链接：${shareUrl}` };
        this.render();
      });
      const toggleBtn = el('button', {
        className: 'btn btn-sm',
        text: c.enabled ? pickUiText(lang, '关闭收稿', 'Close') : pickUiText(lang, '重新开启', 'Reopen'),
        attrs: { type: 'button' },
      });
      toggleBtn.addEventListener('click', async () => {
        await this.store.getSubmissionsRepo().updateCampaign(c.id, { enabled: !c.enabled }, this.store.getAdminToken());
        await this.refreshAdminData();
      });
      acts.appendChild(copyLink);
      acts.appendChild(toggleBtn);
      card.appendChild(acts);
      container.appendChild(card);
    }
  }
}
