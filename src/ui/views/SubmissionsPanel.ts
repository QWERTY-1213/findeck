import '../../styles/submissions.css';
import {
  describeSubmissionErrorCode,
  generateRandomCampaignSlug,
  generateStrongIntakeCode,
  parseLocalReceiptBook,
  RECEIPT_BOOK_STORAGE_KEY,
  serializeLocalReceiptBook,
  type SubmissionKeyBundle,
} from '../../core/submissionProtocol';
import type {
  DocumentType,
  MaterialModuleTag,
  MaterialVisibility,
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
import { clearEl, el, localizeDualMessage, pickLangText, pickUiText } from '../dom';
import type { AppStore } from '../store';
import {
  handleBatchZipDownload as runBatchZipDownload,
  renderAdminInbox,
} from './submissions/adminInbox';
import {
  handleSubmit as runSubmit,
  renderOpenCampaignsIntoHost,
  renderSubmitPortal,
} from './submissions/submitPortal';
import {
  isSubmissionDownloadable,
  type SubmissionsModalMode,
  type SubmissionsPanelHost,
  type SubmitDraftFile,
} from './submissions/types';

export type { SubmissionsModalMode };

export class SubmissionsPanel implements SubmissionsPanelHost {
  overlayEl: HTMLElement | null = null;
  mode: SubmissionsModalMode | null = null;
  submitSubTab: 'upload' | 'receipt' = 'upload';
  adminSubTab: 'queue' | 'campaigns' = 'queue';

  // Submitter state
  campaignSlug = '';
  intakeCode = '';
  loadedCampaign: IntakeCampaignPublic | null = null;
  openCampaigns: IntakeCampaignPublic[] = [];
  openCampaignsLoaded = false;
  openCampaignsError: string | null = null;
  openCampaignsSeq = 0;
  publicCampaignSeq = 0;
  loadingCampaign = false;
  openBoxHostEl: HTMLElement | null = null;
  draftFile: SubmitDraftFile | null = null;
  keyBundle: SubmissionKeyBundle | null = null;
  titleInput = '';
  docType: DocumentType = 'general';
  moduleTag: MaterialModuleTag = 'general';
  submitterAlias = '';
  submitterNote = '';
  lastReceipt: SubmissionReceiptResponse | null = null;
  lastReceiptCampaignSlug = '';
  lastReceiptToken = '';
  lastIdempotencyKey = '';
  rememberOnPersonalDevice = false;

  // Receipt lookup / recovery state
  lookupSubId = '';
  lookupToken = '';
  lookupIdemKey = '';
  lookupSlug = '';
  lookupStatusResult: SubmissionStatusPublic | null = null;

  // Admin state
  adminFilterStatus: SubmissionInternalStatus | 'all' = 'pending';
  adminPage: AdminSubmissionsPage | null = null;
  adminCampaigns: IntakeCampaignAdmin[] = [];
  approvingId: string | null = null;
  approveVisibility: MaterialVisibility = 'public';
  approvePasscode = '';
  approveReviewNote = '';
  approveUseDraftAnalysis = false;
  approveVerifiedRawText = '';
  erasePublishedToggle = new Set<string>();
  selectedDownloadIds = new Set<string>();
  batchDownloading = false;
  batchProgressText = '';
  batchProgressEl: HTMLElement | null = null;
  batchRunSeq = 0;
  batchAbortCtrl: AbortController | null = null;
  adminListSeq = 0;
  loadingMoreAdmin = false;
  previouslyFocusedEl: HTMLElement | null = null;

  // New campaign form state (UI defaults to Passwordless Open Mode with strict per-IP guardrails)
  newCampSlug = generateRandomCampaignSlug('inbox');
  newCampTitle = '';
  newCampDesc = '';
  newCampRequireCode = false;
  newCampCode = generateStrongIntakeCode(10);
  newCampMaxMb = 10;
  newCampExpireDays = 7;
  newCampIpHourlyLimit = 10;

  busy = false;
  notice: { kind: 'info' | 'error'; text: string } | null = null;
  keydownHandler: ((e: KeyboardEvent) => void) | null = null;

  constructor(readonly store: AppStore) {
    let lastLang = this.store.getLang();
    this.store.subscribe(() => {
      if (
        this.mode === 'admin-inbox' &&
        (!this.store.isAdminVerified() || !this.store.isInboxEnabled())
      ) {
        this.close();
        return;
      }
      const nextLang = this.store.getLang();
      if (nextLang !== lastLang) {
        lastLang = nextLang;
        this.notice = null;
        if (this.isOpen()) {
          this.render();
        }
      }
    });
  }

  isOpen(): boolean {
    return this.mode !== null;
  }

  openSubmit(initialSlug?: string): void {
    this.cancelBatchDownload(true);
    this.adminListSeq += 1;
    this.openCampaignsSeq += 1;
    this.publicCampaignSeq += 1;
    this.loadingCampaign = false;
    this.loadingMoreAdmin = false;
    this.busy = false;
    this.openCampaignsError = null;
    if (!this.mode && document.activeElement instanceof HTMLElement) {
      this.previouslyFocusedEl = document.activeElement;
    }
    this.mode = 'submit';
    this.submitSubTab = 'upload';
    this.notice = null;
    if (initialSlug) {
      const normalized = initialSlug.trim().toLowerCase();
      if (this.campaignSlug.trim().toLowerCase() !== normalized) {
        this.loadedCampaign = null;
      }
      this.campaignSlug = normalized;
      this.lookupSlug = normalized;
    }
    this.mountOverlay();
    this.render();
    void this.refreshOpenCampaigns(Boolean(initialSlug));
    if (this.campaignSlug) {
      void this.loadPublicCampaign();
    }
  }

  openAdminInbox(): void {
    this.cancelBatchDownload(true);
    this.adminListSeq += 1;
    this.openCampaignsSeq += 1;
    this.publicCampaignSeq += 1;
    this.loadingCampaign = false;
    this.loadingMoreAdmin = false;
    this.busy = false;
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
    this.openCampaignsSeq += 1;
    this.publicCampaignSeq += 1;
    this.loadingCampaign = false;
    this.openBoxHostEl = null;
    this.mode = null;
    // Clear sensitive disposable credentials & file buffer on close to protect shared classroom PCs
    this.intakeCode = '';
    this.loadedCampaign = null;
    this.openCampaigns = [];
    this.openCampaignsLoaded = false;
    this.openCampaignsError = null;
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

  mountOverlay(): void {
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

  loadSavedReceipts(): SubmissionReceiptLocal[] {
    try {
      const raw = window.localStorage.getItem(RECEIPT_BOOK_STORAGE_KEY);
      return parseLocalReceiptBook(raw);
    } catch {
      return [];
    }
  }

  saveReceiptOptIn(entry: SubmissionReceiptLocal): void {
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

  clearSavedReceipts(): void {
    try {
      window.localStorage.removeItem(RECEIPT_BOOK_STORAGE_KEY);
    } catch {
      // ignore
    }
  }

  invalidatePublicCampaignLoad(): void {
    this.publicCampaignSeq += 1;
    this.loadingCampaign = false;
  }

  renderOpenCampaignsSection(): void {
    if (this.openBoxHostEl && this.openBoxHostEl.isConnected && this.mode === 'submit') {
      renderOpenCampaignsIntoHost(this, this.openBoxHostEl, this.store.getLang());
    }
  }

  selectOpenCampaign(camp: IntakeCampaignPublic): void {
    this.publicCampaignSeq += 1;
    this.loadingCampaign = false;
    this.campaignSlug = camp.slug;
    this.lookupSlug = camp.slug;
    this.loadedCampaign = camp;
    this.docType = camp.defaultDocType;
    this.intakeCode = '';
    this.notice = null;
    this.render();
  }

  async refreshOpenCampaigns(hasInitialSlug = false): Promise<void> {
    const seq = ++this.openCampaignsSeq;
    const slugAtStart = this.campaignSlug.trim().toLowerCase();
    this.openCampaignsError = null;
    try {
      const list = await this.store.getSubmissionsRepo().listOpenCampaigns();
      if (seq !== this.openCampaignsSeq || this.mode !== 'submit') return;
      this.openCampaigns = list;
      this.openCampaignsLoaded = true;
      this.openCampaignsError = null;

      // Never tear down DOM focus if user is actively typing in a modal input/textarea
      const activeEl = document.activeElement;
      const userEditingModal =
        Boolean(this.overlayEl && activeEl && this.overlayEl.contains(activeEl)) &&
        (activeEl instanceof HTMLInputElement || activeEl instanceof HTMLTextAreaElement);

      let autoSelected = false;
      const curSlug = this.campaignSlug.trim().toLowerCase();
      if (!hasInitialSlug && !curSlug && !slugAtStart && !userEditingModal && list.length > 0) {
        const first = list[0];
        this.campaignSlug = first.slug;
        this.lookupSlug = first.slug;
        this.loadedCampaign = first;
        this.docType = first.defaultDocType;
        autoSelected = true;
      } else if (curSlug && !this.loadedCampaign && !userEditingModal) {
        const hit = list.find((c) => c.slug === curSlug);
        if (hit) {
          this.loadedCampaign = hit;
          this.docType = hit.defaultDocType;
          autoSelected = true;
        }
      }
      if (this.mode === 'submit') {
        if (autoSelected) {
          this.render();
        } else {
          this.renderOpenCampaignsSection();
        }
      }
    } catch (err) {
      if (seq !== this.openCampaignsSeq || this.mode !== 'submit') return;
      this.openCampaignsLoaded = true;
      this.openCampaignsError = this.formatError(err);
      this.renderOpenCampaignsSection();
    }
  }

  async loadPublicCampaign(): Promise<void> {
    const slug = this.campaignSlug.trim().toLowerCase();
    if (!slug) return;
    const seq = ++this.publicCampaignSeq;
    this.loadingCampaign = true;
    this.notice = null;
    this.render();
    try {
      const repo = this.store.getSubmissionsRepo();
      const camp = await repo.getPublicCampaign(slug);
      if (seq !== this.publicCampaignSeq || this.mode !== 'submit') return;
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
      if (seq !== this.publicCampaignSeq || this.mode !== 'submit') return;
      this.notice = { kind: 'error', text: this.formatError(err) };
    } finally {
      if (seq === this.publicCampaignSeq) {
        this.loadingCampaign = false;
        if (this.mode === 'submit') {
          this.render();
        }
      }
    }
  }

  pruneSelectedDownloadIds(): void {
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

  updateBatchProgressText(text: string): void {
    this.batchProgressText = text;
    if (this.batchProgressEl && this.batchProgressEl.isConnected) {
      this.batchProgressEl.textContent = text;
    }
  }

  cancelBatchDownload(silent = false): void {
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

  async refreshAdminData(): Promise<void> {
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

  async loadMoreAdminSubmissions(): Promise<void> {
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

  formatError(err: unknown): string {
    const lang = this.store.getLang();
    const isEn = lang === 'en';
    if (err && typeof err === 'object' && 'code' in err && typeof (err as { code?: string }).code === 'string') {
      return describeSubmissionErrorCode((err as { code: string }).code, isEn);
    }
    const msg = err instanceof Error ? err.message : String(err);
    const codeMatch = /^([A-Z0-9_]+):/.exec(msg);
    if (codeMatch) {
      return describeSubmissionErrorCode(codeMatch[1], isEn);
    }
    return localizeDualMessage(lang, describeSubmissionErrorCode(msg, isEn));
  }

  render(): void {
    if (!this.overlayEl || !this.mode) return;
    const lang = this.store.getLang();
    clearEl(this.overlayEl);

    const dialog = el('div', { className: 'modal-card submissions-modal' });

    const header = el('div', { className: 'submissions-modal-header' });
    const titleRow = el('div', { className: 'submissions-modal-title-row' });
    titleRow.appendChild(
      el('h2', {
        className: 'section-title',
        text:
          this.mode === 'admin-inbox'
            ? pickUiText(lang, '站长隔离审核收件箱', 'Admin Quarantine Review Inbox')
            : pickUiText(lang, '单向隔离投稿箱（Write-Only）', 'Write-Only Submission Portal'),
      })
    );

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
      attrs: { type: 'button', 'data-action': 'close-submissions-dialog' },
    });
    closeBtn.appendChild(document.createTextNode(pickUiText(lang, '关闭', 'Close')));
    closeBtn.appendChild(el('span', { className: 'desktop-only-hint', text: ' (Esc)' }));
    closeBtn.addEventListener('click', () => this.close());
    headBtns.appendChild(closeBtn);
    titleRow.appendChild(headBtns);
    header.appendChild(titleRow);

    header.appendChild(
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
      renderAdminInbox(this, body, lang);
    } else {
      renderSubmitPortal(this, body, lang);
    }
    dialog.appendChild(body);
    this.overlayEl.appendChild(dialog);
  }

  async handleSubmit(): Promise<void> {
    await runSubmit(this);
  }

  async handleBatchZipDownload(targets: readonly SubmissionRecordAdmin[]): Promise<void> {
    await runBatchZipDownload(this, targets);
  }
}
