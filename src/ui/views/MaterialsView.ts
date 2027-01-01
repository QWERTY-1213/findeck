import '../../styles/content-blocks.css';
import '../../styles/materials.css';
import {
  formatLocalizedDomainLabel,
  isChineseDominantMaterial,
  localizeGeneratedBoilerplate,
  resolveMaterialCatalog,
} from '../../core/catalog';
import {
  dynamicCourseIdFromMaterial,
  isDynamicCourseMaterial,
} from '../../core/dynamicCourse';
import type {
  CatalogSectionId,
  DocumentType,
  MaterialAnalysis,
  MaterialFormat,
  MaterialRecord,
} from '../../data/materialsTypes';
import type { LangMode } from '../../data/types';
import {
  clearEl,
  el,
  formatBytes,
  localizeDualMessage,
  localizeErrorMessage,
  pickLangText,
  pickUiText,
  pulseHighlight,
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

  constructor(readonly store: AppStore) {}

  dispose(): void {
    this.previewSeq += 1;
    this.detailLoadSeq += 1;
    this.fileParseSeq += 1;
    this.clearHtmlDebounce();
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
  }

  clearHtmlDebounce(): void {
    if (this.htmlDebounceTimer !== null) {
      window.clearTimeout(this.htmlDebounceTimer);
      this.htmlDebounceTimer = null;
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
      this.showPasscodePanel = true;
      this.showUploadPanel = false;
      this.showCloudPanel = false;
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
    const titleWrap = el('div');
    titleWrap.appendChild(
      el('h2', {
        className: 'view-title',
        text: pickUiText(lang, '文档拆解与原件工作台', 'Documents & Policy Workbench'),
      })
    );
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

    const modeBadge = el('span', {
      className: `mode-badge ${matState.mode === 'cloud' ? 'mode-cloud' : 'mode-local'}`,
      text:
        matState.mode === 'cloud'
          ? pickUiText(lang, '云端同步', 'Cloud Sync')
          : pickUiText(lang, '本地离线', 'Local Offline'),
      attrs: { 'data-materials-mode': matState.mode },
    });
    actionBar.appendChild(modeBadge);

    const passcodeBtn = el('button', {
      className: `btn btn-sm${matState.activePasscode ? ' btn-quant' : ''}`,
      text: matState.activePasscode
        ? pickUiText(lang, '已输口令', 'Unlocked')
        : pickUiText(lang, '口令解锁', 'Passcode'),
      attrs: { type: 'button', 'data-action': 'toggle-passcode-panel' },
    });
    passcodeBtn.addEventListener('click', () => {
      this.showPasscodePanel = !this.showPasscodePanel;
      this.showCloudPanel = false;
      this.rerender();
    });
    actionBar.appendChild(passcodeBtn);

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
    actionBar.appendChild(cloudBtn);

    const submitBtn = el('button', {
      className: 'btn btn-sm',
      text: pickUiText(lang, '投稿', 'Submit'),
      attrs: { type: 'button', 'data-action': 'open-submit-portal' },
    });
    submitBtn.addEventListener('click', () => {
      this.store.openSubmissionPortal();
    });
    actionBar.appendChild(submitBtn);

    if (matState.adminVerified && matState.inboxEnabled) {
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
      actionBar.appendChild(inboxBtn);
    }

    const uploadBtn = el('button', {
      className: 'btn btn-sm btn-primary',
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
        el('div', { className: 'error-banner', text: localizeDualMessage(lang, matState.error) })
      );
    }
    if (this.statusNotice) {
      const noticeEl = el('div', {
        className: this.statusNotice.kind === 'error' ? 'error-banner' : 'info-banner',
      });
      noticeEl.appendChild(document.createTextNode(this.statusNotice.text));
      if (this.statusNotice.actionHref && this.statusNotice.actionLabel) {
        noticeEl.appendChild(document.createTextNode(' '));
        noticeEl.appendChild(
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

    // Polymorphic Filters (DocType + Format)
    const filterWrap = el('div', { className: 'filter-strip materials-filter-strip' });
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
      filterWrap.appendChild(pill);
    }

    const fmtOptions: Array<{ key: MaterialFormat | 'all'; label: string }> = [
      { key: 'all', label: pickUiText(lang, '全部格式', 'All Formats') },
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
      filterWrap.appendChild(pill);
    }
    container.appendChild(filterWrap);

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
      container.appendChild(this.renderEmptyState(lang, matState.mode));
      return;
    }

    const selected =
      filtered.find((m) => m.id === ui.selectedMaterialId) ?? filtered[0];

    if (this.lastRenderedRecordId !== selected.id) {
      this.lastRenderedRecordId = selected.id;
      this.resetRecordTransientState();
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

  renderEmptyState(lang: LangMode, mode: 'cloud' | 'local'): HTMLElement {
    const card = el('div', { className: 'card materials-empty' });
    card.appendChild(
      el('h3', {
        className: 'kp-title',
        text: pickLangText(lang, '当前筛选条件下暂无文档', 'No documents match the current filter'),
      })
    );
    card.appendChild(
      el('p', {
        className: 'view-subtitle',
        text:
          mode === 'cloud'
            ? pickLangText(
                lang,
                '可重置上方文体/格式筛选，输入私密口令，或点击「+ 导入文档 / 知识包」发布新资料。',
                'Reset filters, unlock private docs with a passcode, or import a new document / Agent pack.'
              )
            : pickLangText(
                lang,
                '点击上方「+ 导入文档 / 知识包」体验 .findeck.json 知识包或 Word (.docx/.doc) / PPT (.pptx/.ppt) / PDF / Markdown 即时导入。',
                'Click "+ Import Doc / Pack" to import .findeck.json packs or Word (.docx/.doc), PPT (.pptx/.ppt), PDF, or Markdown files.'
              ),
      })
    );
    const row = el('div', { className: 'kp-actions' });
    const resetBtn = el('button', {
      className: 'btn btn-sm',
      text: pickLangText(lang, '查看全部文档', 'Show All'),
      attrs: { type: 'button' },
    });
    resetBtn.addEventListener('click', () => {
      this.store.setMaterialsFilter('all', 'all', 'all');
    });
    row.appendChild(resetBtn);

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
    const strip = el('div', {
      className: 'materials-switcher-strip',
      attrs: { role: 'tablist', 'aria-label': 'Documents Switcher' },
    });
    for (const item of items) {
      const isSelected = item.id === selectedId;
      const btn = el('button', {
        className: `material-switcher-chip${isSelected ? ' active' : ''}`,
        attrs: {
          type: 'button',
          role: 'tab',
          'aria-selected': String(isSelected),
          'data-material-id': item.id,
        },
      });
      btn.appendChild(el('span', { className: `hub-dot dot-${item.docType}` }));
      btn.appendChild(el('span', { className: 'material-switcher-title', text: item.title }));
      btn.appendChild(
        el('span', {
          className: 'material-switcher-fmt mono',
          text: item.source === 'builtin' ? 'MD' : item.format.toUpperCase(),
        })
      );
      if (item.visibility === 'private') {
        btn.appendChild(
          el('span', {
            className: 'vis-badge vis-private',
            text: pickUiText(lang, '私密', 'Private'),
          })
        );
      }
      btn.addEventListener('click', () => {
        this.store.selectMaterial(item.id);
      });
      strip.appendChild(btn);
    }
    return strip;
  }

  renderDetailReader(lang: LangMode, record: MaterialRecord): HTMLElement {
    const wrap = el('div', { className: 'materials-reader-wrap' });
    const isBuiltin = record.source === 'builtin';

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
    if (lang === 'en' && isChineseDominantMaterial(record)) {
      tagRow.appendChild(
        el('span', {
          className: 'status-pill neutral',
          text: 'Source: ZH',
          attrs: {
            'data-source-lang': 'zh',
            title:
              'Uploaded document content is in Chinese (offline app does not machine-translate user files)',
          },
        })
      );
    }
    metaCol.appendChild(tagRow);
    metaCol.appendChild(el('h3', { className: 'kp-title', text: record.title }));
    metaCol.appendChild(
      el('p', {
        className: 'kp-title-sub',
        text: isBuiltin
          ? pickUiText(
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

    if (this.readerMode === 'analysis') {
      const openOrigQuickBtn = el('button', {
        className: 'btn btn-sm btn-primary',
        text: pickUiText(lang, '直接打开原格式 ↗', 'Open Original ↗'),
        attrs: { type: 'button', 'data-action': 'open-original-format' },
      });
      openOrigQuickBtn.addEventListener('click', () => {
        void this.openOriginalInNativeFormat(lang, record);
      });
      headControls.appendChild(openOrigQuickBtn);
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
    headControls.appendChild(dlBtn);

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
      headControls.appendChild(editBtn);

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
        headControls.appendChild(confirmBtn);

        const cancelDelBtn = el('button', {
          className: 'btn btn-sm',
          text: pickLangText(lang, '取消', 'Cancel'),
          attrs: { type: 'button' },
        });
        cancelDelBtn.addEventListener('click', () => {
          this.confirmDeleteId = null;
          this.rerender();
        });
        headControls.appendChild(cancelDelBtn);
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
        headControls.appendChild(delBtn);
      }
    }

    topBar.appendChild(headControls);
    wrap.appendChild(topBar);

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


  renderAnalysisPane(lang: LangMode, record: MaterialRecord): HTMLElement {
    const a = record.analysis;
    const pane = el('section', {
      className: 'card materials-pane',
      attrs: { 'data-pane': 'analysis', 'data-doc-type': record.docType },
    });

    const isPolicy = record.docType === 'policy' && Boolean(a.policy);

    pane.appendChild(
      el('div', {
        className: 'callout-label',
        text: isPolicy
          ? pickUiText(lang, '规章制度 6 维交互拆解', 'POLICY 6-PANEL ENGINE')
          : record.docType === 'course'
            ? pickUiText(lang, '学科课件结构化拆解', 'COURSE STRUCTURED ANALYSIS')
            : pickUiText(lang, '通用文档结构化分析', 'STRUCTURED ANALYSIS'),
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
        store: this.store,
        uiState: this.policyUiState,
        onJumpClause: (anchor) => this.jumpToOriginalAnchor(anchor),
        onRerender: () => this.rerender(),
      });
      for (const sec of panels) {
        pane.appendChild(sec);
      }

      if (a.glossary.length > 0) {
        pane.appendChild(this.renderGlossaryBlock(lang, a));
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
    summaryBox.appendChild(
      document.createTextNode(localizeGeneratedBoilerplate(a.summary, lang))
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

      for (const h of a.outline) {
        const li = el('li', { className: `outline-lv-${h.level}` });
        if (supportsDomAnchor) {
          const jumpBtn = el('button', {
            className: 'outline-jump-btn',
            text: h.text,
            attrs: { type: 'button' },
          });
          jumpBtn.addEventListener('click', () => this.jumpToOriginalAnchor(h.anchor));
          li.appendChild(jumpBtn);
        } else {
          li.appendChild(el('span', { className: 'search-hit-meta', text: `• ${h.text}` }));
        }
        list.appendChild(li);
      }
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
      for (const kp of a.keyPoints) {
        ul.appendChild(el('li', { text: kp }));
      }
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
      for (const p of a.pitfalls) {
        ul.appendChild(el('li', { text: p }));
      }
      sec.appendChild(ul);
      pane.appendChild(sec);
    }

    if (a.glossary.length > 0) {
      pane.appendChild(this.renderGlossaryBlock(lang, a));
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
        const cardKey = `${record.id}#${idx}`;
        const flipped = this.flippedDraftCards.has(cardKey);
        const btn = el('button', {
          className: `draft-flashcard${flipped ? ' flipped' : ''}`,
          attrs: { type: 'button' },
        });
        btn.appendChild(el('span', { className: 'callout-label', text: flipped ? 'ANSWER' : `CARD #${idx + 1}` }));
        btn.appendChild(
          el('span', { text: flipped ? fc.a : localizeGeneratedBoilerplate(fc.q, lang) })
        );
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
          answersMap: this.coursePackAnswers,
          onRerender: () => this.rerender(),
        })
      );
    }

    return pane;
  }

  renderGlossaryBlock(lang: LangMode, a: MaterialAnalysis): HTMLElement {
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
    for (const g of a.glossary) {
      const tr = el('tr');
      if (pureEnGlossary) {
        tr.appendChild(el('td', { className: 'mono', text: g.termEn }));
        tr.appendChild(el('td', { text: g.definition }));
      } else {
        tr.appendChild(el('td', { text: g.termZh }));
        tr.appendChild(el('td', { className: 'mono', text: g.termEn }));
        tr.appendChild(el('td', { text: g.definition }));
      }
      tbody.appendChild(tr);
    }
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
