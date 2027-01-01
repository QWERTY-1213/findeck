import '../../styles/content-blocks.css';
import '../../styles/materials.css';
import {
  formatLocalizedDomainLabel,
  isChineseDominantMaterial,
  localizeGeneratedBoilerplate,
  resolveMaterialCatalog,
} from '../../core/catalog';
import {
  buildMaterialsDirectoryTree,
  findFolderKeyForMaterial,
  makeDirectoryFolderKey,
  type MaterialsDirSortMode,
} from '../../core/materialsDirectory';
import {
  dynamicCourseIdFromMaterial,
  isDynamicCourseMaterial,
} from '../../core/dynamicCourse';
import {
  resolveBilingualPair,
  selectActiveMaterialTranslationPack,
} from '../../core/i18nPack';
import type {
  LiveTranslateProgress,
  LiveTranslatorProbe,
} from '../../core/liveTranslator';
import type {
  CatalogSectionId,
  DocumentType,
  MaterialAnalysis,
  MaterialFormat,
  MaterialRecord,
  MaterialTranslationPack,
} from '../../data/materialsTypes';
import type { LangMode } from '../../data/types';
import {
  appendBilingualText,
  clearEl,
  createBiBlock,
  el,
  formatBytes,
  localizeDualMessage,
  localizeErrorMessage,
  pickLangText,
  pickUiText,
  pulseHighlight,
  triggerBlobDownload,
} from '../dom';
import type { AppStore, OriginalViewMode, ReaderLayoutMode } from '../store';
import {
  createPolicyInteractiveState,
  type PolicyInteractiveState,
  renderCoursePackQuizzesSection,
  renderPolicyAnalysisPanels,
} from './PolicyPanels';
import {
  renderCloudPanel,
  renderInlineEditCard,
  renderPasscodePanel,
} from './materials/drawers';
import { renderMaterialsDirectoryPanel } from './materials/directoryPanel';
import {
  loadBinaryPreview as runLoadBinaryPreview,
  openOriginalInNativeFormat as runOpenOriginalInNativeFormat,
  triggerDownload as runTriggerDownload,
} from './materials/originalActions';
import {
  renderFullscreenOriginalModal,
  renderOriginalPane as buildOriginalPane,
} from './materials/originalPane';
import {
  type CloudFormDraft,
  formatTimestamp,
  getDocTypeLabel,
  getModuleTagLabel,
  type InlineEditDraft,
  type MaterialsViewHost,
  type UploadDraftState,
} from './materials/shared';
import { renderUploadPanel } from './materials/uploadPanel';

export class MaterialsView implements MaterialsViewHost {
  readerMode: ReaderLayoutMode = typeof window !== 'undefined' && window.innerWidth < 1180 ? 'analysis' : 'split';
  readerModeUserChosen = false;
  prepareHtmlPreviewFn: ((rawHtml: string, searchQuery?: string) => { srcdoc: string; highlightCount: number }) | null = null;
  originalViewMode: OriginalViewMode = 'original';
  originalViewUserChosen = false;
  originalSearchQuery = '';
  originalSearchActiveIdx = 0;
  originalSearchHitCount = 0;
  fullscreenOriginal = false;
  showUploadPanel = false;
  showPasteJsonBox = false;
  pasteJsonText = '';
  showCloudPanel = false;
  showPasscodePanel = false;
  passcodeBusy = false;
  passcodeOpSeq = 0;
  passcodeDraft: string | null = null;
  passcodeReveal = false;
  presetCatalogSection: CatalogSectionId | null = null;
  presetCatalogGroup: string | null = null;
  confirmDeleteId: string | null = null;
  draft: UploadDraftState | null = null;
  cloudFormDraft: CloudFormDraft | null = null;
  editDraft: InlineEditDraft | null = null;
  statusNotice: { kind: 'info' | 'error'; text: string; actionHref?: string; actionLabel?: string } | null = null;
  busy = false;
  aiAnalyzing = false;
  flippedDraftCards = new Set<string>();
  coursePackAnswers = new Map<string, number>();
  policyUiState: PolicyInteractiveState = createPolicyInteractiveState();

  // Monotonic async guards & resource tracking
  activeBlobUrl: string | null = null;
  activeBlobSharedToTab = false;
  openTabBlobUrls: string[] = [];
  loadedPreviewForId: string | null = null;
  loadingPreviewForId: string | null = null;
  failedPreviewForId: string | null = null;
  failedPreviewMessage: string | null = null;
  loadedRawHtml: string | null = null;
  loadedDocxHtml: string | null = null;
  loadedPptxHtml: string | null = null;
  loadedJsonSource: string | null = null;
  htmlTooLargeForId: string | null = null;
  loadingDetailForId: string | null = null;
  failedDetailForId: string | null = null;
  lastRenderedRecordId: string | null = null;
  lastPreviewLang: LangMode | null = null;
  previewSeq = 0;
  detailLoadSeq = 0;
  fileParseSeq = 0;
  pendingAnchorJump: string | null = null;
  lastContainer: HTMLElement | null = null;

  // Live DOM refs for zero-focus-loss Original Pane search & decoupled iframes
  origBodyEl: HTMLElement | null = null;
  origSnippetHostEl: HTMLElement | null = null;
  origFrameEl: HTMLIFrameElement | null = null;
  origOpenLinkEl: HTMLAnchorElement | null = null;
  origCountEl: HTMLElement | null = null;
  origPrevBtnEl: HTMLButtonElement | null = null;
  origNextBtnEl: HTMLButtonElement | null = null;
  origClearBtnEl: HTMLButtonElement | null = null;
  htmlDebounceTimer: number | null = null;
  keydownHandler: ((e: KeyboardEvent) => void) | null = null;
  restoreFocusAfterModal = false;
  focusModalOnOpen = false;

  // Directory tree browser, search & collapse/expand state
  dirQuery = '';
  dirSortMode: MaterialsDirSortMode = 'order';
  dirPanelCollapsed = false;
  dirExpandedFolders = new Set<string>();
  dirCollapsedFolders = new Set<string>();
  dirSearchCollapsedFolders = new Set<string>();
  dirLastNormalizedQuery = '';
  dirDownloadingIds = new Set<string>();
  dirHydratingSearch = false;
  dirHydrateSeq = 0;
  dirHydrateFailedIds = new Set<string>();
  dirDebounceTimer: number | null = null;
  dirPanelEl: HTMLElement | null = null;
  dirTreeHostEl: HTMLElement | null = null;
  dirCollapsedBarEl: HTMLElement | null = null;
  dirPanelToggleBtnEl: HTMLButtonElement | null = null;
  dirCountEl: HTMLElement | null = null;
  dirClearBtnEl: HTMLButtonElement | null = null;
  dirToggleAllBtnEl: HTMLButtonElement | null = null;
  dirRenderedItems: readonly MaterialRecord[] = [];
  dirRenderedSelectedId = '';
  dirRenderedLang: LangMode = 'zh';

  // L2 Zero-Bloat Runtime Structured Translator state (lazy-loaded on demand = 0 KB initial)
  private liveTranslatorModPromise: Promise<typeof import('../../core/liveTranslator')> | null = null;
  private liveTranslatorProbe: LiveTranslatorProbe | null = null;
  private liveTranslatorProbing = false;
  private liveTranslations = new Map<string, MaterialTranslationPack>();
  private liveTranslationHidden = new Set<string>();
  private liveAutoAttemptedIds = new Set<string>();
  private liveTranslatingForId: string | null = null;
  private liveTranslateProgress: LiveTranslateProgress | null = null;
  private liveTranslateError: string | null = null;
  private liveTranslateAbort: AbortController | null = null;
  private liveTranslateStatusEl: HTMLElement | null = null;
  private isDisposed = false;

  constructor(readonly store: AppStore) {}

  invalidateLiveTranslation(recordId: string): void {
    if (this.liveTranslatingForId === recordId) {
      this.cancelLiveTranslation();
    }
    this.liveTranslations.delete(recordId);
    this.liveTranslationHidden.delete(recordId);
    this.liveAutoAttemptedIds.delete(recordId);
  }

  private cancelLiveTranslation(): void {
    if (this.liveTranslateAbort) {
      this.liveTranslateAbort.abort();
      this.liveTranslateAbort = null;
    }
    this.liveTranslatingForId = null;
    this.liveTranslateProgress = null;
  }

  private formatLiveProgressText(lang: LangMode, prog: LiveTranslateProgress | null): string {
    return prog?.phase === 'downloading-model'
      ? pickUiText(
          lang,
          `正在下载浏览器端侧翻译语言包（${Math.round((prog.modelProgress ?? 0) * 100)}%，仅首次）...`,
          `Downloading on-device browser translation pack (${Math.round((prog.modelProgress ?? 0) * 100)}%, one-time)...`
        )
      : pickUiText(
          lang,
          `正在调用浏览器端侧本地翻译（${prog?.completed ?? 0}/${prog?.total ?? 1}，¥0 离线）...`,
          `Translating locally on-device (${prog?.completed ?? 0}/${prog?.total ?? 1}, free)...`
        );
  }

  private loadLiveTranslatorModule(): Promise<typeof import('../../core/liveTranslator')> {
    if (!this.liveTranslatorModPromise) {
      this.liveTranslatorModPromise = import('../../core/liveTranslator').catch((err) => {
        this.liveTranslatorModPromise = null;
        throw err;
      });
    }
    return this.liveTranslatorModPromise;
  }

  private ensureLiveTranslatorProbed(): void {
    if (this.liveTranslatorProbe || this.liveTranslatorProbing) return;
    this.liveTranslatorProbing = true;
    void this.loadLiveTranslatorModule()
      .then((mod) => mod.probeLiveTranslator('zh', 'en'))
      .then((probe) => {
        this.liveTranslatorProbe = probe;
        this.liveTranslatorProbing = false;
        this.rerender();
      })
      .catch(() => {
        this.liveTranslatorProbe = { supported: false, status: 'unsupported', engineName: 'none' };
        this.liveTranslatorProbing = false;
        this.rerender();
      });
  }

  getActiveTranslationPack(lang: LangMode, record: MaterialRecord): MaterialTranslationPack | null {
    return selectActiveMaterialTranslationPack({
      lang,
      record,
      livePack: this.liveTranslations.get(record.id) ?? null,
      isLiveHidden: this.liveTranslationHidden.has(record.id),
      pairedBuiltinEn:
        record.source === 'builtin' && lang === 'bi'
          ? this.store.getPairedPolicyGuideEn()
          : null,
    });
  }

  private async runLiveTranslateForRecord(record: MaterialRecord): Promise<void> {
    this.cancelLiveTranslation();
    const ctrl = new AbortController();
    this.liveTranslateAbort = ctrl;
    this.liveTranslatingForId = record.id;
    this.liveTranslateError = null;
    this.liveTranslateProgress = {
      phase: 'translating',
      completed: 0,
      total: 1,
      fromCacheCount: 0,
    };
    this.rerender();
    try {
      const mod = await this.loadLiveTranslatorModule();
      const pack = await mod.translateMaterialRecord(record, {
        sourceLanguage: 'zh',
        targetLanguage: 'en',
        signal: ctrl.signal,
        onProgress: (prog) => {
          if (this.liveTranslateAbort !== ctrl || this.isDisposed) return;
          this.liveTranslateProgress = prog;
          // Update progress text in-place (zero full-DOM / iframe rerender thrash)
          if (this.liveTranslateStatusEl && this.liveTranslateStatusEl.isConnected) {
            this.liveTranslateStatusEl.textContent = this.formatLiveProgressText(
              this.store.getLang(),
              prog
            );
          }
        },
      });
      if (this.liveTranslateAbort !== ctrl || this.isDisposed) return;
      this.liveTranslations.set(record.id, pack);
      this.liveTranslationHidden.delete(record.id);
      this.liveTranslatingForId = null;
      this.liveTranslateProgress = null;
      this.liveTranslateAbort = null;
      this.rerender();
    } catch (err) {
      if (this.liveTranslateAbort !== ctrl) return;
      const isAbort = err instanceof DOMException && err.name === 'AbortError';
      this.liveTranslatingForId = null;
      this.liveTranslateProgress = null;
      this.liveTranslateAbort = null;
      if (!isAbort) {
        this.liveTranslateError = localizeErrorMessage(
          this.store.getLang(),
          err,
          '浏览器本地翻译初始化失败，可稍后重试或改用预置双语包。',
          'Browser on-device translation failed. Retry or import a pre-baked bilingual pack.'
        );
      }
      this.rerender();
    }
  }

  private async exportBilingualPackForRecord(
    record: MaterialRecord,
    pack: MaterialTranslationPack
  ): Promise<void> {
    const mod = await this.loadLiveTranslatorModule();
    const json = mod.buildBilingualDocumentPackJson(record, pack);
    const baseName = record.fileName.replace(/\.(?:findeck\.json|json|md|docx|pptx|pdf|txt|html)$/i, '');
    triggerBlobDownload(json, 'application/octet-stream', `${baseName}-bilingual.findeck.json`, 30_000);
  }

  dispose(): void {
    this.isDisposed = true;
    this.liveTranslateStatusEl = null;
    this.cancelLiveTranslation();
    this.previewSeq += 1;
    this.detailLoadSeq += 1;
    this.fileParseSeq += 1;
    this.dirHydrateSeq += 1;
    this.dirHydratingSearch = false;
    this.dirHydrateFailedIds.clear();
    this.clearHtmlDebounce();
    this.clearDirDebounce();
    this.revokeBlobUrl();
    // Do NOT revoke openTabBlobUrls on tab switch (dispose): user's opened original tabs stay refreshable/printable for the page lifetime!
    this.detachFullscreenEsc();
    this.fullscreenOriginal = false;
    this.focusModalOnOpen = false;
    this.loadedPreviewForId = null;
    this.loadingPreviewForId = null;
    this.failedPreviewForId = null;
    this.failedPreviewMessage = null;
    this.loadedRawHtml = null;
    this.loadedDocxHtml = null;
    this.loadedPptxHtml = null;
    this.loadedJsonSource = null;
    this.htmlTooLargeForId = null;
    this.loadingDetailForId = null;
    this.failedDetailForId = null;
    this.lastRenderedRecordId = null;
    this.confirmDeleteId = null;
    this.editDraft = null;
    this.passcodeOpSeq += 1;
    this.passcodeBusy = false;
    this.passcodeDraft = null;
    this.passcodeReveal = false;
    this.presetCatalogSection = null;
    this.presetCatalogGroup = null;
    this.statusNotice = null;
    this.lastContainer = null;
    this.origBodyEl = null;
    this.origSnippetHostEl = null;
    this.origFrameEl = null;
    this.origOpenLinkEl = null;
    this.origCountEl = null;
    this.origPrevBtnEl = null;
    this.origNextBtnEl = null;
    this.origClearBtnEl = null;
    this.dirQuery = '';
    this.dirLastNormalizedQuery = '';
    this.dirSearchCollapsedFolders.clear();
    this.dirDownloadingIds.clear();
    this.dirPanelEl = null;
    this.dirTreeHostEl = null;
    this.dirCollapsedBarEl = null;
    this.dirPanelToggleBtnEl = null;
    this.dirCountEl = null;
    this.dirClearBtnEl = null;
    this.dirToggleAllBtnEl = null;
  }

  clearHtmlDebounce(): void {
    if (this.htmlDebounceTimer !== null) {
      window.clearTimeout(this.htmlDebounceTimer);
      this.htmlDebounceTimer = null;
    }
  }

  clearDirDebounce(): void {
    if (this.dirDebounceTimer !== null) {
      window.clearTimeout(this.dirDebounceTimer);
      this.dirDebounceTimer = null;
    }
  }

  detachFullscreenEsc(): void {
    if (this.keydownHandler) {
      window.removeEventListener('keydown', this.keydownHandler);
      this.keydownHandler = null;
    }
  }

  attachFullscreenEsc(): void {
    this.detachFullscreenEsc();
    this.keydownHandler = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && this.fullscreenOriginal) {
        const target = e.target as HTMLElement | null;
        if (
          target &&
          (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') &&
          (target as HTMLInputElement | HTMLTextAreaElement).value
        ) {
          return;
        }
        e.preventDefault();
        this.clearHtmlDebounce();
        this.fullscreenOriginal = false;
        this.focusModalOnOpen = false;
        this.restoreFocusAfterModal = true;
        this.detachFullscreenEsc();
        this.rerender();
      }
    };
    window.addEventListener('keydown', this.keydownHandler);
  }

  revokeBlobUrl(): void {
    if (this.activeBlobUrl) {
      // If activeBlobUrl was shared to a new tab, keep it alive in openTabBlobUrls instead of revoking it
      if (!this.activeBlobSharedToTab) {
        URL.revokeObjectURL(this.activeBlobUrl);
      }
      this.activeBlobUrl = null;
      this.activeBlobSharedToTab = false;
    }
  }

  promoteActiveBlobForTab(): string | null {
    if (!this.activeBlobUrl) return null;
    if (!this.activeBlobSharedToTab) {
      this.activeBlobSharedToTab = true;
      this.openTabBlobUrls.push(this.activeBlobUrl);
      while (this.openTabBlobUrls.length > 24) {
        const oldestIdx = this.openTabBlobUrls.findIndex((u) => u !== this.activeBlobUrl);
        if (oldestIdx < 0) break;
        const [oldest] = this.openTabBlobUrls.splice(oldestIdx, 1);
        if (oldest) {
          URL.revokeObjectURL(oldest);
        }
      }
    }
    return this.activeBlobUrl;
  }

  resetRecordTransientState(): void {
    this.cancelLiveTranslation();
    this.liveTranslateError = null;
    this.previewSeq += 1;
    this.detailLoadSeq += 1;
    this.clearHtmlDebounce();
    this.revokeBlobUrl();
    this.detachFullscreenEsc();
    this.fullscreenOriginal = false;
    this.originalViewUserChosen = false;
    this.originalSearchQuery = '';
    this.originalSearchActiveIdx = 0;
    this.originalSearchHitCount = 0;
    this.origSnippetHostEl = null;
    this.origFrameEl = null;
    this.origOpenLinkEl = null;
    this.loadedPreviewForId = null;
    this.loadingPreviewForId = null;
    this.failedPreviewForId = null;
    this.failedPreviewMessage = null;
    this.loadedRawHtml = null;
    this.loadedDocxHtml = null;
    this.loadedPptxHtml = null;
    this.loadedJsonSource = null;
    this.htmlTooLargeForId = null;
    this.loadingDetailForId = null;
    this.failedDetailForId = null;
    this.confirmDeleteId = null;
    this.editDraft = null;
    this.presetCatalogSection = null;
    this.presetCatalogGroup = null;
    this.policyUiState = createPolicyInteractiveState();
  }

  getEffectiveOriginalViewMode(record: MaterialRecord): OriginalViewMode {
    const hasClauses =
      record.docType === 'policy' &&
      Boolean(record.analysis.policy?.clauses && record.analysis.policy.clauses.length > 0);
    if (this.originalViewUserChosen) {
      if (this.originalViewMode === 'clauses' && !hasClauses) return 'original';
      return this.originalViewMode;
    }
    // Binary / slide / archive formats open in Original / Slide Deck view by default
    if (
      record.format === 'pdf' ||
      record.format === 'html' ||
      record.format === 'docx' ||
      record.format === 'pptx' ||
      record.format === 'doc' ||
      record.format === 'ppt'
    ) {
      return 'original';
    }
    // Policy MD/JSON packs with structured clauses show anchored clauses by default when split-comparing
    if (hasClauses) {
      return 'clauses';
    }
    return 'original';
  }

  rerender(): void {
    if (this.lastContainer) {
      this.render(this.lastContainer);
    }
  }

  jumpToOriginalAnchor(anchorId: string): void {
    const needSwitch =
      this.readerMode === 'analysis' || this.originalViewMode === 'source';
    if (needSwitch) {
      if (this.originalViewMode === 'source') {
        this.originalViewMode = 'clauses';
        this.originalViewUserChosen = false;
      }
      if (this.readerMode === 'analysis') {
        this.readerMode = window.innerWidth >= 1180 ? 'split' : 'original';
        this.readerModeUserChosen = true;
      }
      this.pendingAnchorJump = anchorId;
      this.rerender();
      return;
    }
    const target = document.getElementById(anchorId);
    if (target) {
      // Exempt explicitly jumped clause from search dimming so it stays 100% readable
      document.querySelectorAll('.clause-card.anchor-focused').forEach((n) => {
        n.classList.remove('anchor-focused');
      });
      target.classList.remove('search-dimmed');
      target.classList.add('anchor-focused');
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      pulseHighlight(target);
    } else if (this.originalViewMode !== 'clauses') {
      this.originalViewMode = 'clauses';
      this.originalViewUserChosen = true;
      this.pendingAnchorJump = anchorId;
      this.rerender();
    }
  }

  render(container: HTMLElement): void {
    this.lastContainer = container;

    // Consume deep-link / modal intents coming from Hub or Search
    const intent = this.store.consumePendingMaterialIntent();
    if (intent.openUploader) {
      this.showUploadPanel = true;
      this.showCloudPanel = false;
      this.showPasscodePanel = false;
      this.presetCatalogSection = intent.presetCatalogSection;
      this.presetCatalogGroup = intent.presetCatalogGroup;
      if (this.draft && intent.presetCatalogSection) {
        this.draft.catalogSection = intent.presetCatalogSection;
        if (intent.presetCatalogGroup) {
          this.draft.catalogGroup = intent.presetCatalogGroup;
        }
      }
    }
    if (intent.openPasscode) {
      const wasOpen = this.showPasscodePanel;
      this.showPasscodePanel = true;
      if (!wasOpen) {
        this.passcodeDraft = this.store.getMaterialsState().activePasscode;
      }
      this.showUploadPanel = false;
      this.showCloudPanel = false;
    }
    if ((intent.openPasscode || intent.openUploader) && !intent.anchor && typeof window !== 'undefined') {
      window.scrollTo({ top: 0 });
    }
    if (intent.readerMode) {
      this.readerMode = intent.readerMode;
      this.readerModeUserChosen = true;
    } else if (!this.readerModeUserChosen && !this.pendingAnchorJump) {
      this.readerMode = window.innerWidth >= 1180 ? 'split' : 'analysis';
    }
    if (intent.anchor) {
      this.pendingAnchorJump = intent.anchor;
      const isAnalysisAnchor =
        intent.anchor.startsWith('analysis-') ||
        (intent.anchor.startsWith('policy-') && intent.anchor !== 'policy-clauses');
      if (isAnalysisAnchor && this.readerMode === 'original') {
        this.readerMode = window.innerWidth >= 1180 ? 'split' : 'analysis';
        this.readerModeUserChosen = true;
      } else if (!isAnalysisAnchor && this.readerMode === 'analysis') {
        this.readerMode = window.innerWidth >= 1180 ? 'split' : 'original';
        this.readerModeUserChosen = true;
      }
    }

    clearEl(container);

    const lang = this.store.getLang();
    if (this.lastPreviewLang !== null && this.lastPreviewLang !== lang) {
      this.failedDetailForId = null;
      if (this.loadingDetailForId === 'builtin-policy-academic-guide') {
        this.detailLoadSeq += 1;
        this.loadingDetailForId = null;
      }
      // Unconditionally invalidate in-flight/finished previews so stale-language HTML or errors never surface.
      this.previewSeq += 1;
      this.loadedPreviewForId = null;
      this.loadingPreviewForId = null;
      this.failedPreviewForId = null;
      this.failedPreviewMessage = null;
      this.loadedPptxHtml = null;
      this.loadedDocxHtml = null;
      // Single-language transient notices cannot be re-localized; drop them on language switch.
      this.statusNotice = null;
    }
    this.lastPreviewLang = lang;
    const ui = this.store.getUi();
    const matState = this.store.getMaterialsState();

    // Header
    const header = el('div', { className: 'view-header materials-view-header' });
    const titleWrap = el('div', { className: 'materials-title-wrap' });
    const titleRow = el('div', { className: 'materials-title-row' });
    titleRow.appendChild(
      el('h2', {
        className: 'view-title',
        text: pickUiText(lang, '文档拆解与原件工作台', 'Documents & Policy Workbench'),
      })
    );

    const modeBadge = el('span', {
      className: `mode-badge ${matState.mode === 'cloud' ? 'mode-cloud' : 'mode-local'}`,
      text:
        matState.mode === 'cloud'
          ? pickUiText(lang, '云端同步', 'Cloud Sync')
          : pickUiText(lang, '本地离线', 'Local Offline'),
      attrs: { 'data-materials-mode': matState.mode },
    });
    titleRow.appendChild(modeBadge);
    titleWrap.appendChild(titleRow);

    titleWrap.appendChild(
      el('p', {
        className: 'view-subtitle',
        text: pickUiText(
          lang,
          '支持 Agent 知识包与原文件双通道导入，左栏结构拆解、右栏支持直接打开原格式及原文件内全文搜索定位。',
          'Import Agent packs or raw files: structured analysis alongside direct original-format viewing and in-document search.'
        ),
      })
    );
    header.appendChild(titleWrap);

    const actionBar = el('div', { className: 'materials-action-bar' });
    const hasInboxBtn = Boolean(matState.adminVerified && matState.inboxEnabled);
    const secondaryActions = el('div', {
      className: `materials-secondary-actions${hasInboxBtn ? ' cols-4' : ''}`,
    });

    const unlockedCount = matState.unlockedPrivateCount;
    const passcodeBtn = el('button', {
      className: `btn btn-sm${unlockedCount > 0 ? ' btn-quant' : ''}`,
      text: unlockedCount > 0
        ? pickUiText(lang, `已解锁 (${unlockedCount})`, `Unlocked (${unlockedCount})`)
        : pickUiText(lang, '口令解锁', 'Passcode'),
      attrs: { type: 'button', 'data-action': 'toggle-passcode-panel' },
    });
    passcodeBtn.addEventListener('click', () => {
      this.showPasscodePanel = !this.showPasscodePanel;
      if (this.showPasscodePanel) {
        this.passcodeDraft = this.store.getMaterialsState().activePasscode;
      } else {
        this.passcodeReveal = false;
      }
      this.showCloudPanel = false;
      this.rerender();
    });
    secondaryActions.appendChild(passcodeBtn);

    const cloudBtn = el('button', {
      className: 'btn btn-sm',
      text: pickUiText(lang, '云端配置', 'Cloud'),
      attrs: { type: 'button', 'data-action': 'toggle-cloud-panel' },
    });
    cloudBtn.addEventListener('click', () => {
      this.showCloudPanel = !this.showCloudPanel;
      if (this.showCloudPanel && !this.cloudFormDraft) {
        this.cloudFormDraft = {
          supabaseUrl: matState.cloudConfig?.supabaseUrl ?? '',
          functionName: matState.cloudConfig?.functionName ?? 'findeck-materials',
          supabaseAnonKey: matState.cloudConfig?.supabaseAnonKey ?? '',
          adminToken: this.store.getAdminToken(),
        };
      }
      this.showPasscodePanel = false;
      this.rerender();
    });
    secondaryActions.appendChild(cloudBtn);

    const submitBtn = el('button', {
      className: 'btn btn-sm',
      text: pickUiText(lang, '投稿', 'Submit'),
      attrs: { type: 'button', 'data-action': 'open-submit-portal' },
    });
    submitBtn.addEventListener('click', () => {
      this.store.openSubmissionPortal();
    });
    secondaryActions.appendChild(submitBtn);

    if (hasInboxBtn) {
      const inboxBtn = el('button', {
        className: 'btn btn-sm btn-quant',
        text: pickUiText(
          lang,
          `收件箱（${matState.pendingInboxCount}）`,
          `Inbox (${matState.pendingInboxCount})`
        ),
        attrs: { type: 'button', 'data-action': 'open-admin-inbox' },
      });
      inboxBtn.addEventListener('click', () => {
        this.store.openAdminInbox();
      });
      secondaryActions.appendChild(inboxBtn);
    }

    actionBar.appendChild(secondaryActions);

    const uploadBtn = el('button', {
      className: 'btn btn-sm btn-primary materials-primary-cta',
      text: this.showUploadPanel
        ? pickUiText(lang, '收起导入台', 'Close')
        : pickUiText(lang, '+ 导入文档 / 知识包', '+ Import'),
      attrs: { type: 'button', 'data-action': 'toggle-upload-panel' },
    });
    uploadBtn.addEventListener('click', () => {
      this.showUploadPanel = !this.showUploadPanel;
      if (!this.showUploadPanel) {
        this.fileParseSeq += 1;
        this.presetCatalogSection = null;
        this.presetCatalogGroup = null;
      }
      this.editDraft = null;
      this.statusNotice = null;
      this.rerender();
    });
    actionBar.appendChild(uploadBtn);

    header.appendChild(actionBar);
    container.appendChild(header);

    // Feedback banners
    if (matState.error) {
      container.appendChild(
        el('div', {
          className: 'error-banner materials-view-banner',
          text: localizeDualMessage(lang, matState.error),
        })
      );
    }
    if (this.statusNotice) {
      const noticeEl = el('div', {
        className: `${this.statusNotice.kind === 'error' ? 'error-banner' : 'info-banner'} materials-view-banner materials-notice-banner`,
        attrs: { role: 'status' },
      });
      const bodyEl = el('div', { className: 'materials-notice-body' });
      bodyEl.appendChild(document.createTextNode(this.statusNotice.text));
      if (this.statusNotice.actionHref && this.statusNotice.actionLabel) {
        bodyEl.appendChild(
          el('a', {
            className: 'btn btn-sm btn-primary',
            text: this.statusNotice.actionLabel,
            attrs: {
              href: this.statusNotice.actionHref,
              target: '_blank',
              rel: 'noopener noreferrer',
            },
          })
        );
      }
      noticeEl.appendChild(bodyEl);
      const dismissBtn = el('button', {
        className: 'materials-notice-dismiss',
        text: '×',
        attrs: {
          type: 'button',
          'data-action': 'dismiss-materials-notice',
          'aria-label': pickUiText(lang, '关闭提示', 'Dismiss notice'),
        },
      });
      dismissBtn.addEventListener('click', () => {
        this.statusNotice = null;
        this.rerender();
      });
      noticeEl.appendChild(dismissBtn);
      container.appendChild(noticeEl);
    }

    if (this.showPasscodePanel) {
      container.appendChild(renderPasscodePanel(this, lang, matState.activePasscode));
    }
    if (this.showCloudPanel) {
      container.appendChild(renderCloudPanel(this, lang));
    }
    if (this.showUploadPanel) {
      container.appendChild(renderUploadPanel(this, lang));
    }

    // Polymorphic Filters (DocType + Format cleanly separated into two semantic rows)
    const filtersStack = el('div', { className: 'materials-filters-stack' });
    const docTypeStrip = el('div', {
      className: 'filter-strip materials-doctype-strip',
      attrs: { role: 'group', 'aria-label': pickUiText(lang, '按文体筛选', 'Filter by document type') },
    });
    const typeOptions: Array<{ key: DocumentType | 'all'; label: string }> = [
      { key: 'all', label: pickUiText(lang, '全部文体', 'All Types') },
      { key: 'policy', label: pickUiText(lang, '规章制度', 'Policies') },
      { key: 'course', label: pickUiText(lang, '学科课件', 'Courses') },
      { key: 'general', label: pickUiText(lang, '通用资料', 'General') },
    ];
    for (const opt of typeOptions) {
      const pill = el('button', {
        className: `pill-btn${ui.materialsDocTypeFilter === opt.key ? ' active' : ''}`,
        text: opt.label,
        attrs: { type: 'button', 'data-mat-doctype': opt.key },
      });
      pill.addEventListener('click', () => {
        this.store.setMaterialsDocTypeFilter(opt.key);
      });
      docTypeStrip.appendChild(pill);
    }
    filtersStack.appendChild(docTypeStrip);

    const formatRow = el('div', { className: 'materials-format-row' });
    formatRow.appendChild(
      el('span', {
        className: 'materials-format-label',
        text: pickUiText(lang, '格式', 'Format'),
      })
    );
    const formatStrip = el('div', {
      className: 'filter-strip materials-format-strip',
      attrs: {
        role: 'group',
        tabindex: '0',
        'aria-label': pickUiText(lang, '按格式筛选', 'Filter by file format'),
      },
    });
    const fmtOptions: Array<{ key: MaterialFormat | 'all'; label: string }> = [
      { key: 'all', label: pickUiText(lang, '全部', 'All') },
      { key: 'json', label: 'PACK' },
      { key: 'md', label: 'MD' },
      { key: 'pdf', label: 'PDF' },
      { key: 'docx', label: 'DOCX' },
      { key: 'pptx', label: 'PPTX' },
      { key: 'doc', label: 'DOC' },
      { key: 'ppt', label: 'PPT' },
      { key: 'html', label: 'HTML' },
      { key: 'txt', label: 'TXT' },
    ];
    for (const fmt of fmtOptions) {
      const pill = el('button', {
        className: `pill-btn${ui.materialsFormatFilter === fmt.key ? ' active' : ''}`,
        text: fmt.label,
        attrs: { type: 'button', 'data-mat-fmt': fmt.key },
      });
      pill.addEventListener('click', () => {
        this.store.setMaterialsFilter(ui.materialsModFilter, fmt.key, ui.materialsDocTypeFilter);
      });
      formatStrip.appendChild(pill);
    }
    formatRow.appendChild(formatStrip);
    filtersStack.appendChild(formatRow);
    container.appendChild(filtersStack);

    const filtered = matState.items.filter((item) => {
      if (ui.materialsDocTypeFilter !== 'all' && item.docType !== ui.materialsDocTypeFilter) {
        return false;
      }
      if (ui.materialsModFilter !== 'all' && item.moduleTag !== ui.materialsModFilter) {
        return false;
      }
      if (ui.materialsFormatFilter !== 'all' && item.format !== ui.materialsFormatFilter) {
        return false;
      }
      return true;
    });

    if (matState.loading && filtered.length === 0) {
      container.appendChild(
        el('div', {
          className: 'card materials-empty',
          text: pickLangText(lang, '正在同步文档工作台……', 'Loading documents...'),
        })
      );
      return;
    }

    if (filtered.length === 0) {
      if (this.lastRenderedRecordId !== null) {
        this.lastRenderedRecordId = null;
        this.resetRecordTransientState();
      }
      const hasActiveFilter =
        ui.materialsDocTypeFilter !== 'all' ||
        ui.materialsModFilter !== 'all' ||
        ui.materialsFormatFilter !== 'all';
      const isFilteredEmpty = matState.items.length > 0 && hasActiveFilter;
      container.appendChild(this.renderEmptyState(lang, matState.mode, isFilteredEmpty));
      return;
    }

    const selected =
      filtered.find((m) => m.id === ui.selectedMaterialId) ?? filtered[0];

    if (this.lastRenderedRecordId !== selected.id) {
      this.lastRenderedRecordId = selected.id;
      this.resetRecordTransientState();
      const selectedPlacement = resolveMaterialCatalog(selected);
      const selectedFolderKey = makeDirectoryFolderKey(
        selectedPlacement.section,
        selectedPlacement.group
      );
      this.dirCollapsedFolders.delete(selectedFolderKey);
      // If an external jump or new upload selected a document hidden by a stale directory query, clear the stale query
      if (this.dirQuery.trim()) {
        const probeTree = buildMaterialsDirectoryTree(filtered, {
          query: this.dirQuery,
          lang,
          selectedId: selected.id,
          sortMode: this.dirSortMode,
        });
        if (!findFolderKeyForMaterial(probeTree, selected.id)) {
          this.dirQuery = '';
          this.dirLastNormalizedQuery = '';
          this.dirSearchCollapsedFolders.clear();
        }
      }
    }

    // Apply deep-link originalViewMode & searchQuery intents AFTER record switch reset
    if (intent.originalViewMode) {
      this.originalViewMode = intent.originalViewMode;
      this.originalViewUserChosen = true;
    }
    if (intent.originalSearchQuery !== null) {
      this.originalSearchQuery = intent.originalSearchQuery;
      this.originalSearchActiveIdx = 0;
    }

    // Hydrate full rawText on demand for lightweight cloud or lazy built-in records
    if (
      (selected.source === 'cloud' || selected.source === 'builtin') &&
      !selected.rawTextLoaded &&
      this.loadingDetailForId !== selected.id &&
      this.failedDetailForId !== selected.id
    ) {
      const targetId = selected.id;
      const dSeq = ++this.detailLoadSeq;
      this.loadingDetailForId = targetId;
      void this.store
        .loadMaterialDetail(targetId)
        .then((detail) => {
          if (dSeq !== this.detailLoadSeq) return;
          if (!detail && this.lastRenderedRecordId === targetId) {
            this.failedDetailForId = targetId;
          }
        })
        .catch(() => {
          if (dSeq !== this.detailLoadSeq) return;
          if (this.lastRenderedRecordId === targetId) {
            this.failedDetailForId = targetId;
          }
        })
        .finally(() => {
          if (dSeq !== this.detailLoadSeq) return;
          if (this.loadingDetailForId === targetId) {
            this.loadingDetailForId = null;
          }
          if (this.lastRenderedRecordId === targetId && this.failedDetailForId === targetId) {
            this.rerender();
          }
        });
    }

    const workspace = el('div', { className: 'materials-workspace' });
    workspace.appendChild(this.renderCatalogList(lang, filtered, selected.id));
    workspace.appendChild(this.renderDetailReader(lang, selected));
    container.appendChild(workspace);

    if (this.fullscreenOriginal) {
      this.attachFullscreenEsc();
      const modalEl = renderFullscreenOriginalModal(this, lang, selected);
      container.appendChild(modalEl);
      if (this.focusModalOnOpen) {
        this.focusModalOnOpen = false;
        window.requestAnimationFrame(() => {
          const initialFocus =
            modalEl.querySelector<HTMLElement>('[data-action="toggle-fullscreen-original"]') ??
            modalEl.querySelector<HTMLElement>('input[data-search="original-doc"]') ??
            modalEl;
          initialFocus.focus();
        });
      }
    } else {
      this.detachFullscreenEsc();
    }

    if (this.pendingAnchorJump) {
      const targetId = this.pendingAnchorJump;
      const target = document.getElementById(targetId);
      const awaitingCloudText =
        (selected.source === 'cloud' || selected.source === 'builtin') &&
        !selected.rawTextLoaded &&
        this.loadingDetailForId === selected.id;
      const awaitingBinaryPreview =
        (selected.format === 'pptx' || selected.format === 'docx') &&
        selected.hasFileBlob &&
        this.loadedPreviewForId !== selected.id &&
        this.failedPreviewForId !== selected.id;
      if (target) {
        this.pendingAnchorJump = null;
        target.classList.remove('search-dimmed');
        target.classList.add('anchor-focused');
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        pulseHighlight(target);
      } else if (!awaitingCloudText && !awaitingBinaryPreview) {
        this.pendingAnchorJump = null;
      }
    }

    if (this.restoreFocusAfterModal && !this.fullscreenOriginal) {
      this.restoreFocusAfterModal = false;
      const trigger = container.querySelector<HTMLButtonElement>(
        '[data-action="toggle-fullscreen-original"]'
      );
      trigger?.focus();
    }
  }

  renderEmptyState(
    lang: LangMode,
    mode: 'cloud' | 'local',
    hasActiveFilter = true
  ): HTMLElement {
    const card = el('div', { className: 'card materials-empty' });
    card.appendChild(
      el('h3', {
        className: 'kp-title',
        text: hasActiveFilter
          ? pickLangText(lang, '当前筛选条件下暂无文档', 'No documents match the current filter')
          : pickLangText(lang, '暂无公开文档', 'No public documents yet'),
      })
    );
    card.appendChild(
      el('p', {
        className: 'view-subtitle',
        text: hasActiveFilter
          ? mode === 'cloud'
            ? pickLangText(
                lang,
                '可重置上方文体/格式筛选，输入私密口令，或点击「+ 导入文档 / 知识包」发布新资料。',
                'Reset filters, unlock private docs with a passcode, or import a new document / Agent pack.'
              )
            : pickLangText(
                lang,
                '点击上方「+ 导入文档 / 知识包」体验 .findeck.json 知识包或 Word (.docx/.doc) / PPT (.pptx/.ppt) / PDF / Markdown 即时导入。',
                'Click "+ Import Doc / Pack" to import .findeck.json packs or Word (.docx/.doc), PPT (.pptx/.ppt), PDF, or Markdown files.'
              )
          : mode === 'cloud'
            ? pickLangText(
                lang,
                '输入访问口令即可解锁私密原件，或点击「+ 导入文档 / 知识包」上传课程讲义与学校规章制度。',
                'Enter a passcode to unlock private originals, or click "+ Import" to upload course notes or policy handbooks.'
              )
            : pickLangText(
                lang,
                '输入访问口令可解锁私密资料，或点击「+ 导入文档 / 知识包」导入课程讲义、学校规章制度或 .findeck.json 知识包。',
                'Enter a passcode to unlock private materials, or click "+ Import" to import course materials, policy handbooks, or .findeck.json packs.'
              ),
      })
    );
    const row = el('div', { className: 'kp-actions' });
    if (hasActiveFilter) {
      const resetBtn = el('button', {
        className: 'btn btn-sm',
        text: pickLangText(lang, '查看全部文档', 'Show All'),
        attrs: { type: 'button' },
      });
      resetBtn.addEventListener('click', () => {
        this.store.setMaterialsFilter('all', 'all', 'all');
      });
      row.appendChild(resetBtn);
    } else {
      const unlockBtn = el('button', {
        className: 'btn btn-sm',
        text: pickUiText(lang, '口令解锁', 'Passcode'),
        attrs: { type: 'button', 'data-action': 'empty-open-passcode' },
      });
      unlockBtn.addEventListener('click', () => {
        const wasOpen = this.showPasscodePanel;
        this.showPasscodePanel = true;
        if (!wasOpen) {
          this.passcodeDraft = this.store.getMaterialsState().activePasscode;
        }
        this.showUploadPanel = false;
        this.showCloudPanel = false;
        this.rerender();
        window.requestAnimationFrame(() => {
          this.lastContainer
            ?.querySelector<HTMLInputElement>('[data-input="passcode-unlock"]')
            ?.focus();
        });
      });
      row.appendChild(unlockBtn);
    }

    const cta = el('button', {
      className: 'btn btn-primary btn-sm',
      text: pickLangText(lang, '+ 导入新文档 / 知识包', '+ Import Document / Pack'),
      attrs: { type: 'button' },
    });
    cta.addEventListener('click', () => {
      this.showUploadPanel = true;
      this.rerender();
    });
    row.appendChild(cta);
    card.appendChild(row);
    return card;
  }


  renderCatalogList(
    lang: LangMode,
    items: readonly MaterialRecord[],
    selectedId: string
  ): HTMLElement {
    return renderMaterialsDirectoryPanel(this, lang, items, selectedId);
  }

  renderDetailReader(lang: LangMode, record: MaterialRecord): HTMLElement {
    const wrap = el('div', { className: 'materials-reader-wrap' });
    const isBuiltin = record.source === 'builtin';
    const enPack = this.getActiveTranslationPack(lang, record);
    const isZhUserDoc = !isBuiltin && isChineseDominantMaterial(record);

    const topBar = el('div', { className: 'card materials-detail-head' });
    const metaCol = el('div');
    const tagRow = el('div', { className: 'material-card-badges' });
    tagRow.appendChild(
      el('span', {
        className: `doctype-badge doctype-${record.docType}`,
        text: getDocTypeLabel(record.docType, lang),
      })
    );
    const localizedDomain = formatLocalizedDomainLabel(record, lang);
    if (localizedDomain) {
      tagRow.appendChild(el('span', { className: 'kp-mod-tag', text: localizedDomain }));
    } else {
      tagRow.appendChild(
        el('span', { className: 'kp-mod-tag', text: getModuleTagLabel(record.moduleTag, lang) })
      );
    }
    tagRow.appendChild(
      el('span', {
        className: `vis-badge ${record.visibility === 'private' ? 'vis-private' : 'vis-public'}`,
        text:
          record.visibility === 'private'
            ? pickUiText(lang, '口令私密', 'Private')
            : pickUiText(lang, '公开可见', 'Public'),
      })
    );
    if (record.analysis.aiEnhanced) {
      tagRow.appendChild(
        el('span', { className: 'status-pill ok', text: pickUiText(lang, 'Agent 精读包', 'Agent Pack') })
      );
    }
    if (lang !== 'zh' && isZhUserDoc) {
      const isFullPrebaked =
        Boolean(record.analysis.i18nEn) && record.analysis.i18nEn?.engine !== 'static-pack';
      if (isFullPrebaked) {
        tagRow.appendChild(
          el('span', {
            className: 'status-pill ok',
            text: pickUiText(lang, '预置双语包 · 0ms', 'Bilingual Pack · 0ms'),
            attrs: { 'data-i18n-pack': 'prebaked' },
          })
        );
      } else if (enPack && enPack !== record.analysis.i18nEn) {
        tagRow.appendChild(
          el('span', {
            className: 'status-pill ok',
            text: pickUiText(lang, '端侧已译 · 本地缓存', 'Translated Locally'),
            attrs: { 'data-i18n-pack': 'live' },
          })
        );
      } else if (record.analysis.i18nEn) {
        tagRow.appendChild(
          el('span', {
            className: 'status-pill neutral',
            text: pickUiText(lang, '静态词典预译', 'Static Pack Partial'),
            attrs: { 'data-i18n-pack': 'static-partial' },
          })
        );
      } else if (lang === 'en') {
        tagRow.appendChild(
          el('span', {
            className: 'status-pill neutral',
            text: 'Source: ZH',
            attrs: {
              'data-source-lang': 'zh',
              title:
                'Uploaded document is Chinese-original; use local Translator API on desktop Chrome/Edge or import a pre-baked bilingual .findeck.json pack.',
            },
          })
        );
      }
    }
    metaCol.appendChild(tagRow);
    metaCol.appendChild(
      createBiBlock('h3', lang, record.title, enPack?.title, { className: 'kp-title' })
    );
    metaCol.appendChild(
      el('p', {
        className: 'kp-title-sub',
        text: isBuiltin
          ? pickLangText(
              lang,
              '内置通用脱敏旗舰示范 · 支持 10 秒判定、勾选清单与原文条款双向直跳',
              'Built-in de-identified flagship showcase · Interactive decision filter, checklist & clause jumps'
            )
          : `${record.fileName} · ${record.format.toUpperCase()} (${formatBytes(record.sizeBytes)}) · ${formatTimestamp(record.updatedAt, lang)} · ${record.source === 'cloud' ? 'Cloud' : 'Local'}`,
      })
    );
    topBar.appendChild(metaCol);

    const headControls = el('div', { className: 'materials-reader-controls' });

    const seg = el('div', { className: 'segmented', attrs: { role: 'group', 'aria-label': 'Reader layout' } });
    const modes: Array<{ key: ReaderLayoutMode; zh: string; en: string }> = [
      { key: 'split', zh: '双栏对照', en: 'Split' },
      { key: 'analysis', zh: '结构拆解', en: 'Analysis' },
      { key: 'original', zh: '原文件', en: 'Original' },
    ];
    for (const m of modes) {
      const b = el('button', {
        className: `seg-btn${this.readerMode === m.key ? ' active' : ''}`,
        text: pickUiText(lang, m.zh, m.en),
        attrs: { type: 'button', 'data-reader-mode': m.key },
      });
      b.addEventListener('click', () => {
        this.readerMode = m.key;
        this.readerModeUserChosen = true;
        this.rerender();
      });
      seg.appendChild(b);
    }
    headControls.appendChild(seg);

    const readerActions = el('div', { className: 'materials-reader-actions' });

    if (this.readerMode === 'analysis') {
      const openOrigQuickBtn = el('button', {
        className: 'btn btn-sm btn-primary',
        text: pickUiText(lang, '直接打开原格式 ↗', 'Open Original ↗'),
        attrs: { type: 'button', 'data-action': 'open-original-format' },
      });
      openOrigQuickBtn.addEventListener('click', () => {
        void this.openOriginalInNativeFormat(lang, record);
      });
      readerActions.appendChild(openOrigQuickBtn);
    }

    const dlBtn = el('button', {
      className: 'btn btn-sm btn-quant',
      text: isBuiltin
        ? pickUiText(lang, '导出原文', 'Export')
        : pickUiText(lang, '下载原件', 'Download'),
      attrs: { type: 'button', 'data-action': 'download-material' },
    });
    dlBtn.addEventListener('click', () => {
      void this.triggerDownload(record);
    });
    readerActions.appendChild(dlBtn);

    if (!isBuiltin) {
      const isEditing = this.editDraft?.recordId === record.id;
      const editBtn = el('button', {
        className: 'btn btn-sm',
        text: isEditing
          ? pickLangText(lang, '取消编辑', 'Cancel Edit')
          : pickLangText(lang, '编辑分析', 'Edit'),
        attrs: { type: 'button', 'data-action': 'edit-material' },
      });
      editBtn.addEventListener('click', () => {
        if (isEditing) {
          this.editDraft = null;
        } else {
          const resolved = resolveMaterialCatalog(record);
          this.editDraft = {
            recordId: record.id,
            title: record.title,
            docType: record.docType,
            catalogSection: resolved.section,
            catalogGroup: resolved.group ?? '',
            moduleTag: record.moduleTag,
            summary: record.analysis.summary,
            keyPointsText: record.analysis.keyPoints.join('\n'),
            pitfallsText: record.analysis.pitfalls.join('\n'),
          };
        }
        this.confirmDeleteId = null;
        this.rerender();
      });
      readerActions.appendChild(editBtn);

      if (this.confirmDeleteId === record.id) {
        const confirmBtn = el('button', {
          className: 'btn btn-sm btn-danger',
          text: pickLangText(lang, '确认永久删除', 'Confirm Delete'),
          attrs: { type: 'button', 'data-action': 'confirm-delete-material' },
        });
        confirmBtn.addEventListener('click', async () => {
          try {
            await this.store.deleteMaterial(record.id);
            for (const key of Array.from(this.flippedDraftCards)) {
              if (key.startsWith(`${record.id}#`)) this.flippedDraftCards.delete(key);
            }
            for (const key of Array.from(this.coursePackAnswers.keys())) {
              if (key.startsWith(`${record.id}::`)) this.coursePackAnswers.delete(key);
            }
            this.resetRecordTransientState();
            this.statusNotice = {
              kind: 'info',
              text: pickLangText(lang, `已删除资料《${record.title}》。`, `Deleted "${record.title}".`),
            };
          } catch (err) {
            this.confirmDeleteId = null;
            this.statusNotice = {
              kind: 'error',
              text: localizeErrorMessage(this.store.getLang(), err, '删除失败。', 'Delete failed.'),
            };
          }
          this.rerender();
        });
        readerActions.appendChild(confirmBtn);

        const cancelDelBtn = el('button', {
          className: 'btn btn-sm',
          text: pickLangText(lang, '取消', 'Cancel'),
          attrs: { type: 'button' },
        });
        cancelDelBtn.addEventListener('click', () => {
          this.confirmDeleteId = null;
          this.rerender();
        });
        readerActions.appendChild(cancelDelBtn);
      } else {
        const delBtn = el('button', {
          className: 'btn btn-sm btn-danger',
          text: pickLangText(lang, '删除', 'Delete'),
          attrs: { type: 'button', 'data-action': 'delete-material' },
        });
        delBtn.addEventListener('click', () => {
          this.confirmDeleteId = record.id;
          this.rerender();
        });
        readerActions.appendChild(delBtn);
      }
    }

    headControls.appendChild(readerActions);

    topBar.appendChild(headControls);
    wrap.appendChild(topBar);

    if (lang !== 'zh' && isZhUserDoc) {
      const liveBar = this.renderLiveTranslationBar(lang, record);
      if (liveBar) wrap.appendChild(liveBar);
    }

    if (isDynamicCourseMaterial(record)) {
      const dynId = dynamicCourseIdFromMaterial(record.id);
      const courseBanner = el('div', {
        className: 'info-banner pack-attach-row',
        attrs: { 'data-dynamic-course-banner': record.id },
      });
      const cp = record.analysis.coursePack;
      const statsText = cp
        ? pickUiText(
            lang,
            `${cp.modules.length} 模块 · ${cp.knowledgePoints.length} 考点 · ${cp.flashcards.length} SM-2 闪卡 · ${cp.quizzes.length} 道测验`,
            `${cp.modules.length} modules · ${cp.knowledgePoints.length} KPs · ${cp.flashcards.length} SM-2 cards · ${cp.quizzes.length} quizzes`
          )
        : pickUiText(
            lang,
            '支持完整「核心笔记 · SM-2 记忆卡 · 实战测验」课程工作台',
            'Full interactive Course Workbench (Notes · SM-2 Flashcards · Exam Quiz)'
          );
      const textWrap = el('div');
      textWrap.appendChild(
        el('strong', {
          text: pickUiText(
            lang,
            '结构化交互课程包（findeck-course/v2）',
            'Interactive Course Pack (findeck-course/v2)'
          ),
        })
      );
      textWrap.appendChild(el('span', { className: 'search-hit-meta', text: statsText }));
      courseBanner.appendChild(textWrap);

      const openWbBtn = el('button', {
        className: 'btn btn-sm btn-primary',
        text: pickUiText(lang, '进入课程工作台 →', 'Open Course Workbench →'),
        attrs: { type: 'button', 'data-action': 'open-dynamic-course-workbench' },
      });
      openWbBtn.addEventListener('click', () => this.store.openCourse(dynId, 'notes'));
      courseBanner.appendChild(openWbBtn);
      wrap.appendChild(courseBanner);
    }

    if (this.editDraft && this.editDraft.recordId === record.id) {
      wrap.appendChild(renderInlineEditCard(this, lang, record, this.editDraft));
    }

    const panes = el('div', {
      className: `materials-panes mode-${this.readerMode}`,
    });

    if (this.readerMode === 'split' || this.readerMode === 'analysis') {
      panes.appendChild(this.renderAnalysisPane(lang, record));
    }
    if ((this.readerMode === 'split' || this.readerMode === 'original') && !this.fullscreenOriginal) {
      panes.appendChild(this.renderOriginalPane(lang, record, false));
    }

    wrap.appendChild(panes);
    return wrap;
  }


  private renderLiveTranslationBar(
    lang: LangMode,
    record: MaterialRecord
  ): HTMLElement | null {
    this.isDisposed = false;
    // Full pre-baked `.findeck.json` with `i18nEn` already renders in 0ms; no extra bar needed.
    if (record.analysis.i18nEn && record.analysis.i18nEn.engine !== 'static-pack') return null;

    const bar = el('div', {
      className: 'live-i18n-bar',
      attrs: { 'data-live-i18n-bar': record.id },
    });
    const textCol = el('div', { className: 'live-i18n-text' });
    const actionsCol = el('div', { className: 'live-i18n-actions' });

    const cachedLive = this.liveTranslations.get(record.id);
    if (this.liveTranslatingForId === record.id) {
      const statusSpan = el('span', {
        className: 'live-i18n-msg',
        text: this.formatLiveProgressText(lang, this.liveTranslateProgress),
      });
      this.liveTranslateStatusEl = statusSpan;
      textCol.appendChild(statusSpan);
      const cancelBtn = el('button', {
        className: 'btn btn-sm',
        text: pickUiText(lang, '取消', 'Cancel'),
        attrs: { type: 'button', 'data-action': 'cancel-live-translate' },
      });
      cancelBtn.addEventListener('click', () => {
        this.cancelLiveTranslation();
        this.rerender();
      });
      actionsCol.appendChild(cancelBtn);
      bar.appendChild(textCol);
      bar.appendChild(actionsCol);
      return bar;
    }
    this.liveTranslateStatusEl = null;

    if (cachedLive) {
      const isHidden = this.liveTranslationHidden.has(record.id);
      textCol.appendChild(
        el('span', {
          className: 'live-i18n-msg',
          text: isHidden
            ? pickUiText(lang, '已暂停显示端侧译文（本地缓存已保留）。', 'On-device translation hidden (cached locally).')
            : pickUiText(
                lang,
                '已由浏览器端侧模型免费翻译并本地缓存（0ms 复用，未改动公式与代码）。可导出双语包供手机全端 0ms 离线阅读。',
                'Translated free on-device & cached locally (formulas/code preserved). Export a bilingual pack for 0ms mobile offline viewing.'
              ),
        })
      );
      const toggleBtn = el('button', {
        className: 'btn btn-sm',
        text: isHidden
          ? pickUiText(lang, '显示译文', 'Show Translation')
          : pickUiText(lang, '暂看原文', 'View Source'),
        attrs: { type: 'button', 'data-action': 'toggle-live-translate' },
      });
      toggleBtn.addEventListener('click', () => {
        if (this.liveTranslationHidden.has(record.id)) {
          this.liveTranslationHidden.delete(record.id);
        } else {
          this.liveTranslationHidden.add(record.id);
        }
        this.rerender();
      });
      actionsCol.appendChild(toggleBtn);

      if (!isDynamicCourseMaterial(record)) {
        const exportBtn = el('button', {
          className: 'btn btn-sm btn-primary',
          text: pickUiText(lang, '导出双语包 (.findeck.json)', 'Export Bilingual Pack'),
          attrs: { type: 'button', 'data-action': 'export-bilingual-pack' },
        });
        exportBtn.addEventListener('click', () => {
          void this.exportBilingualPackForRecord(record, cachedLive);
        });
        actionsCol.appendChild(exportBtn);
      }

      bar.appendChild(textCol);
      bar.appendChild(actionsCol);
      return bar;
    }

    // Lazily probe Chrome/Edge built-in Translator API on first encounter
    if (!this.liveTranslatorProbe) {
      this.ensureLiveTranslatorProbed();
      return null;
    }

    // Auto-translate seamlessly once when browser already has the on-device pack downloaded (`available`)
    if (
      this.liveTranslatorProbe.supported &&
      this.liveTranslatorProbe.status === 'available' &&
      !this.liveAutoAttemptedIds.has(record.id) &&
      !cachedLive
    ) {
      this.liveAutoAttemptedIds.add(record.id);
      const targetId = record.id;
      queueMicrotask(() => {
        if (
          this.isDisposed ||
          this.lastRenderedRecordId !== targetId ||
          this.store.getLang() === 'zh' ||
          this.liveTranslatingForId === targetId
        ) {
          return;
        }
        void this.runLiveTranslateForRecord(record);
      });
    }

    if (this.liveTranslatorProbe.supported) {
      textCol.appendChild(
        el('span', {
          className: 'live-i18n-msg',
          text: this.liveTranslateError
            ? this.liveTranslateError
            : pickUiText(
                lang,
                '此用户上传文档暂无预置英文包；检测到当前浏览器内置 Google 端侧翻译引擎（0 KB、¥0 本地运行）。',
                'No pre-baked EN pack in this upload. Built-in on-device browser Translator API detected (0 KB, free, local).'
              ),
        })
      );
      const runBtn = el('button', {
        className: 'btn btn-sm btn-primary',
        text: pickUiText(lang, '免费本地翻译文档', 'Translate Locally (Free)'),
        attrs: { type: 'button', 'data-action': 'run-live-translate' },
      });
      runBtn.addEventListener('click', () => {
        this.liveAutoAttemptedIds.add(record.id);
        void this.runLiveTranslateForRecord(record);
      });
      actionsCol.appendChild(runBtn);
    } else {
      textCol.appendChild(
        el('span', {
          className: 'live-i18n-msg',
          text: pickUiText(
            lang,
            '此上传原件不含预置双语包，且当前浏览器未开放本地端侧翻译接口（桌面 Chrome 138+/Edge 148+ 支持 0 流量本地翻译，或用 `npm run i18n:pack` 预生成双语 `.findeck.json` 供手机全端 0ms 离线双语）。',
            'This upload has no pre-baked bilingual pack and this browser lacks the on-device Translator API. Use desktop Chrome 138+/Edge 148+ for free local translation, or pre-generate a bilingual `.findeck.json` via `npm run i18n:pack` for 0ms offline mobile viewing.'
          ),
        })
      );
    }

    bar.appendChild(textCol);
    if (actionsCol.childNodes.length > 0) bar.appendChild(actionsCol);
    return bar;
  }

  renderAnalysisPane(lang: LangMode, record: MaterialRecord): HTMLElement {
    const a = record.analysis;
    const enPack = this.getActiveTranslationPack(lang, record);
    const pane = el('section', {
      className: 'card materials-pane',
      attrs: { 'data-pane': 'analysis', 'data-doc-type': record.docType },
    });

    const isPolicy = record.docType === 'policy' && Boolean(a.policy);

    pane.appendChild(
      el('div', {
        className: 'callout-label',
        text: isPolicy
          ? pickLangText(lang, '规章制度 6 维交互拆解', 'POLICY 6-PANEL ENGINE')
          : record.docType === 'course'
            ? pickLangText(lang, '学科课件结构化拆解', 'COURSE STRUCTURED ANALYSIS')
            : pickLangText(lang, '通用文档结构化分析', 'STRUCTURED ANALYSIS'),
      })
    );

    if (a.extractionWarning) {
      pane.appendChild(
        el('div', { className: 'callout-pitfall', text: localizeDualMessage(lang, a.extractionWarning) })
      );
    }

    // Polymorphic Branch A: Dedicated 6-Panel Policy Engine
    if (isPolicy && a.policy) {
      const quickJump = el('div', { className: 'hub-jump-strip policy-anchor-nav' });
      const anchors: Array<{ id: string; zh: string; en: string; show: boolean }> = [
        { id: 'policy-scope', zh: '01 适用口径', en: '01 Scope', show: true },
        { id: 'policy-redlines', zh: '02 红线禁区', en: '02 Red Lines', show: a.policy.redLines.length > 0 },
        { id: 'policy-decisions', zh: '03 判定矩阵', en: '03 Decisions', show: a.policy.decisionRules.length > 0 },
        {
          id: 'policy-procedures',
          zh: '04 流程清单',
          en: '04 Workflow',
          show: a.policy.procedures.length > 0 || a.policy.checklist.length > 0,
        },
        { id: 'policy-faq', zh: '05 FAQ', en: '05 FAQ', show: a.policy.faqs.length > 0 },
      ];
      for (const anc of anchors.filter((x) => x.show)) {
        const b = el('button', {
          className: 'pill-btn',
          text: pickUiText(lang, anc.zh, anc.en),
          attrs: { type: 'button' },
        });
        b.addEventListener('click', () => {
          const t = document.getElementById(anc.id);
          if (t) {
            t.scrollIntoView({ behavior: 'smooth', block: 'start' });
            pulseHighlight(t);
          }
        });
        quickJump.appendChild(b);
      }
      pane.appendChild(quickJump);

      const panels = renderPolicyAnalysisPanels({
        lang,
        record,
        policy: a.policy,
        enPolicy: enPack?.policy,
        store: this.store,
        uiState: this.policyUiState,
        onJumpClause: (anchor) => this.jumpToOriginalAnchor(anchor),
        onRerender: () => this.rerender(),
      });
      for (const sec of panels) {
        pane.appendChild(sec);
      }

      if (a.glossary.length > 0) {
        pane.appendChild(this.renderGlossaryBlock(lang, a, enPack));
      }
      return pane;
    }

    // Polymorphic Branch B: Course / General Analysis
    const metrics = el('div', { className: 'metrics-grid' });
    const statItems = [
      { label: pickLangText(lang, '词数', 'Words'), val: String(a.wordCount) },
      { label: pickLangText(lang, '预计阅读', 'Read Time'), val: `${a.estimatedReadMinutes} min` },
      { label: pickLangText(lang, '目录节点', 'Headings'), val: String(a.outline.length) },
      { label: pickLangText(lang, '提取公式', 'Formulas'), val: String(a.formulas.length) },
    ];
    for (const st of statItems) {
      const box = el('div', { className: 'metric-box' });
      box.appendChild(el('span', { className: 'metric-label', text: st.label }));
      box.appendChild(el('span', { className: 'metric-val', text: st.val }));
      metrics.appendChild(box);
    }
    pane.appendChild(metrics);

    const summaryBox = el('div', {
      className: 'callout-essence',
      attrs: { id: 'analysis-summary' },
    });
    summaryBox.appendChild(
      el('span', {
        className: 'callout-label',
        text: pickLangText(lang, '核心摘要', 'Executive Summary'),
      })
    );
    const summaryFallbackEn =
      enPack?.summary ?? (lang !== 'zh' ? localizeGeneratedBoilerplate(a.summary, 'en') : undefined);
    appendBilingualText(
      summaryBox,
      lang,
      a.summary,
      summaryFallbackEn && summaryFallbackEn !== a.summary ? summaryFallbackEn : enPack?.summary
    );
    pane.appendChild(summaryBox);

    if (a.outline.length > 0) {
      const sec = el('div', { className: 'analysis-block' });
      sec.appendChild(
        el('h4', {
          className: 'analysis-subhead',
          text: pickLangText(lang, '目录骨架', 'Outline'),
        })
      );
      const list = el('ul', { className: 'outline-list' });
      const supportsDomAnchor =
        record.format === 'md' ||
        record.format === 'docx' ||
        record.format === 'pptx' ||
        record.format === 'json';

      a.outline.forEach((h, hIdx) => {
        const li = el('li', { className: `outline-lv-${h.level}` });
        const enHeading = enPack?.outline?.[hIdx];
        if (supportsDomAnchor) {
          const jumpBtn = el('button', {
            className: 'outline-jump-btn',
            attrs: { type: 'button' },
          });
          appendBilingualText(jumpBtn, lang, h.text, enHeading);
          jumpBtn.addEventListener('click', () => this.jumpToOriginalAnchor(h.anchor));
          li.appendChild(jumpBtn);
        } else {
          const sp = el('span', { className: 'search-hit-meta' });
          const pair = resolveBilingualPair(lang, h.text, enHeading);
          sp.appendChild(document.createTextNode(`• ${pair.primary}`));
          if (pair.secondary) {
            sp.appendChild(el('span', { className: 'bilingual-secondary', text: pair.secondary }));
          }
          li.appendChild(sp);
        }
        list.appendChild(li);
      });
      sec.appendChild(list);
      pane.appendChild(sec);
    }

    if (a.keyPoints.length > 0) {
      const sec = el('div', {
        className: 'analysis-block',
        attrs: { id: 'analysis-keypoints' },
      });
      sec.appendChild(
        el('h4', {
          className: 'analysis-subhead',
          text: pickLangText(lang, '核心要点', 'Key Takeaways'),
        })
      );
      const ul = el('ul', { className: 'takeaway-list' });
      a.keyPoints.forEach((kp, idx) => {
        ul.appendChild(createBiBlock('li', lang, kp, enPack?.keyPoints?.[idx]));
      });
      sec.appendChild(ul);
      pane.appendChild(sec);
    }

    if (a.formulas.length > 0) {
      const sec = el('div', {
        className: 'analysis-block',
        attrs: { id: 'analysis-formulas' },
      });
      sec.appendChild(
        el('h4', {
          className: 'analysis-subhead',
          text: pickLangText(lang, '公式与关键量化指标', 'Formulas & Key Metrics'),
        })
      );
      sec.appendChild(el('div', { className: 'formula-box', text: a.formulas.join('\n') }));
      pane.appendChild(sec);
    }

    if (a.pitfalls.length > 0) {
      const sec = el('div', {
        className: 'callout-pitfall',
        attrs: { id: 'analysis-pitfalls' },
      });
      sec.appendChild(
        el('span', {
          className: 'callout-label',
          text: pickLangText(lang, '易错陷阱与边界提醒', 'Pitfalls & Caveats'),
        })
      );
      const ul = el('ul', { className: 'takeaway-list' });
      a.pitfalls.forEach((p, idx) => {
        ul.appendChild(createBiBlock('li', lang, p, enPack?.pitfalls?.[idx]));
      });
      sec.appendChild(ul);
      pane.appendChild(sec);
    }

    if (a.glossary.length > 0) {
      pane.appendChild(this.renderGlossaryBlock(lang, a, enPack));
    }

    if (a.flashcardDrafts.length > 0) {
      const sec = el('div', {
        className: 'analysis-block',
        attrs: { id: 'analysis-cards' },
      });
      sec.appendChild(
        el('h4', {
          className: 'analysis-subhead',
          text: pickLangText(
            lang,
            '自测闪卡草稿（点击翻转）',
            'Self-Check Cards (Click to flip)'
          ),
        })
      );
      const grid = el('div', { className: 'draft-cards-grid' });
      a.flashcardDrafts.forEach((fc, idx) => {
        const enFc = enPack?.flashcardDrafts?.[idx];
        const cardKey = `${record.id}#${idx}`;
        const flipped = this.flippedDraftCards.has(cardKey);
        const btn = el('button', {
          className: `draft-flashcard${flipped ? ' flipped' : ''}`,
          attrs: { type: 'button' },
        });
        btn.appendChild(el('span', { className: 'callout-label', text: flipped ? 'ANSWER' : `CARD #${idx + 1}` }));
        const bodySpan = el('span');
        if (flipped) {
          appendBilingualText(bodySpan, lang, fc.a, enFc?.a);
        } else {
          const qEn = enFc?.q ?? (lang !== 'zh' ? localizeGeneratedBoilerplate(fc.q, 'en') : undefined);
          appendBilingualText(bodySpan, lang, fc.q, qEn && qEn !== fc.q ? qEn : enFc?.q);
        }
        btn.appendChild(bodySpan);
        btn.addEventListener('click', () => {
          if (this.flippedDraftCards.has(cardKey)) {
            this.flippedDraftCards.delete(cardKey);
          } else {
            this.flippedDraftCards.add(cardKey);
          }
          this.rerender();
        });
        grid.appendChild(btn);
      });
      sec.appendChild(grid);
      pane.appendChild(sec);
    }

    if (a.courseQuizzes && a.courseQuizzes.length > 0) {
      pane.appendChild(
        renderCoursePackQuizzesSection({
          lang,
          recordId: record.id,
          quizzes: a.courseQuizzes,
          enQuizzes: enPack?.courseQuizzes,
          answersMap: this.coursePackAnswers,
          onRerender: () => this.rerender(),
        })
      );
    }

    return pane;
  }

  renderGlossaryBlock(
    lang: LangMode,
    a: MaterialAnalysis,
    enPack?: MaterialTranslationPack | null
  ): HTMLElement {
    const pureEnGlossary =
      lang === 'en' && a.glossary.every((g) => Boolean(g.termEn && g.termEn.trim()));
    const sec = el('div', { className: 'analysis-block' });
    sec.appendChild(
      el('h4', {
        className: 'analysis-subhead',
        text: pureEnGlossary
          ? 'Domain Glossary'
          : pickLangText(lang, '术语口径对照表', 'Bilingual & Domain Glossary'),
      })
    );
    const scroll = el('div', { className: 'table-scroll' });
    const table = el('table', { className: 'broadsheet-table' });
    const thead = el('thead');
    const hr = el('tr');
    if (pureEnGlossary) {
      hr.appendChild(el('th', { text: 'Term' }));
      hr.appendChild(el('th', { text: 'Definition' }));
    } else {
      hr.appendChild(el('th', { text: pickLangText(lang, '中文术语', 'ZH Term') }));
      hr.appendChild(el('th', { text: pickLangText(lang, '英文术语', 'EN Term') }));
      hr.appendChild(el('th', { text: pickLangText(lang, '口径释义', 'Definition') }));
    }
    thead.appendChild(hr);
    table.appendChild(thead);

    const tbody = el('tbody');
    a.glossary.forEach((g, idx) => {
      const tr = el('tr');
      const enDef = enPack?.glossaryDefinitions?.[idx];
      if (pureEnGlossary) {
        tr.appendChild(el('td', { className: 'mono', text: g.termEn }));
        tr.appendChild(createBiBlock('td', lang, g.definition, enDef));
      } else {
        tr.appendChild(el('td', { text: g.termZh }));
        tr.appendChild(el('td', { className: 'mono', text: g.termEn }));
        tr.appendChild(createBiBlock('td', lang, g.definition, enDef));
      }
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    scroll.appendChild(table);
    sec.appendChild(scroll);
    return sec;
  }


  registerSessionBlobUrl(blob: Blob): string {
    const url = URL.createObjectURL(blob);
    this.openTabBlobUrls.push(url);
    // Keep session-lived URLs (FIFO cap 24; browser auto-reclaims all on page unload)
    while (this.openTabBlobUrls.length > 24) {
      const oldest = this.openTabBlobUrls.shift();
      if (oldest) URL.revokeObjectURL(oldest);
    }
    return url;
  }

  deliverUrlToTab(
    lang: LangMode,
    url: string,
    preOpenedWin: Window | null,
    fragment = ''
  ): void {
    const fullUrl = fragment ? `${url}${fragment}` : url;
    if (preOpenedWin && !preOpenedWin.closed) {
      try {
        preOpenedWin.opener = null;
        preOpenedWin.location.replace(fullUrl);
        return;
      } catch {
        // Fall through to synchronous-link fallback banner
      }
    }
    // Popup blocked or closed during async read: surface an immediately clickable synchronous link
    this.statusNotice = {
      kind: 'info',
      text: pickUiText(
        lang,
        '原格式文件已准备就绪（如浏览器拦截了自动弹窗，请直接点击右侧链接打开）：',
        'Original document is ready (if your browser blocked the popup, click here to open):'
      ),
      actionHref: fullUrl,
      actionLabel: pickUiText(lang, '点此打开原格式 ↗', 'Open Original ↗'),
    };
    this.rerender();
  }

  deliverBlobToTab(
    lang: LangMode,
    blob: Blob,
    preOpenedWin: Window | null,
    fragment = ''
  ): void {
    const url = this.registerSessionBlobUrl(blob);
    this.deliverUrlToTab(lang, url, preOpenedWin, fragment);
  }


  renderOriginalPane(lang: LangMode, record: MaterialRecord, isFullscreen: boolean): HTMLElement {
    return buildOriginalPane(this, lang, record, isFullscreen);
  }

  async openOriginalInNativeFormat(lang: LangMode, record: MaterialRecord): Promise<void> {
    await runOpenOriginalInNativeFormat(this, lang, record);
  }

  async loadBinaryPreview(record: MaterialRecord): Promise<void> {
    await runLoadBinaryPreview(this, record);
  }

  async triggerDownload(record: MaterialRecord): Promise<void> {
    await runTriggerDownload(this, record);
  }
}
