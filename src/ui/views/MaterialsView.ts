import { browserInflate } from '../../adapters/inflate';
import {
  CATALOG_SECTIONS,
  collectGroupSuggestions,
  formatCatalogDomainLabel,
  getCatalogSectionLabel,
  getCatalogSectionMeta,
  getDefaultDocTypeForSection,
  inferCatalogSection,
  isCanonicalCatalogDomainLabel,
  resolveMaterialCatalog,
  sanitizeCatalogGroup,
} from '../../core/catalog';
import {
  extractPolicyAnalysis,
  type ParsedFrontmatter,
  parseFinDeckPackJson,
  parseMarkdownFrontmatter,
} from '../../core/documentPack';
import {
  decodeUtf8Bytes,
  MAX_MATERIAL_SIZE_BYTES,
  parseMaterialBytes,
  type ParsedMaterialResult,
  SANDBOX_HTML_CSP,
} from '../../core/fileParsers';
import { renderSafeMarkdown } from '../../core/markdown';
import { analyzeMaterialContent } from '../../core/materialsAnalyzer';
import {
  buildStandaloneOriginalHtml,
  findTextMatches,
  formatPrettyJson,
  highlightSafeHtml,
  prepareSandboxedHtmlPreview,
  renderRichDocxHtml,
  renderRichPptxHtml,
} from '../../core/originalViewer';
import { SAMPLE_FINDECK_POLICY_PACK_JSON } from '../../data/builtinPolicyGuide';
import {
  type CatalogSectionId,
  type DocumentType,
  type MaterialAnalysis,
  type MaterialFormat,
  type MaterialModuleTag,
  type MaterialRecord,
  type MaterialVisibility,
  MIN_PASSCODE_LENGTH,
} from '../../data/materialsTypes';
import { MODULES } from '../../data/modules';
import type { LangMode } from '../../data/types';
import { appendHighlightedText, clearEl, el, pickLangText, pickUiText, pulseHighlight, svgEl } from '../dom';
import type { AppStore, OriginalViewMode, ReaderLayoutMode } from '../store';
import {
  createPolicyInteractiveState,
  type PolicyInteractiveState,
  renderCoursePackQuizzesSection,
  renderPolicyAnalysisPanels,
  renderPolicyClausesPane,
} from './PolicyPanels';

const MAX_INLINE_HTML_PREVIEW_BYTES = 2 * 1024 * 1024;

interface UploadDraftState {
  isAgentPack: boolean;
  parsed: ParsedMaterialResult;
  frontmatter?: ParsedFrontmatter;
  bytes: Uint8Array;
  pairedAttachmentName?: string;
  title: string;
  docType: DocumentType;
  catalogSection: CatalogSectionId;
  catalogGroup: string;
  moduleTag: MaterialModuleTag;
  visibility: MaterialVisibility;
  passcode: string;
  adminTokenInput: string;
  analysis: MaterialAnalysis;
}

interface CloudFormDraft {
  supabaseUrl: string;
  functionName: string;
  supabaseAnonKey: string;
  adminToken: string;
}

interface InlineEditDraft {
  recordId: string;
  title: string;
  docType: DocumentType;
  catalogSection: CatalogSectionId;
  catalogGroup: string;
  moduleTag: MaterialModuleTag;
  summary: string;
  keyPointsText: string;
  pitfallsText: string;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatTimestamp(ts: number): string {
  try {
    return new Date(ts).toLocaleString('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function getDocTypeLabel(docType: DocumentType, lang: LangMode): string {
  if (docType === 'course') return pickUiText(lang, '学科课件', 'Course');
  if (docType === 'policy') return pickUiText(lang, '规章制度', 'Policy');
  return pickUiText(lang, '通用资料', 'General');
}

function createInlineSearchIcon(): SVGSVGElement {
  const svg = svgEl('svg', {
    class: 'orig-search-icon',
    viewBox: '0 0 20 20',
    width: 15,
    height: 15,
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': 1.8,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  });
  svg.appendChild(svgEl('circle', { cx: 9, cy: 9, r: 6 }));
  svg.appendChild(svgEl('line', { x1: 13.5, y1: 13.5, x2: 17.5, y2: 17.5 }));
  return svg;
}

function getModuleTagLabel(tag: MaterialModuleTag, lang: LangMode): string {
  if (tag === 'general') {
    return pickLangText(lang, '跨模块 / 通用', 'General');
  }
  const mod = MODULES.find((m) => m.id === tag);
  if (!mod) return tag.toUpperCase();
  return `${mod.code} · ${pickLangText(lang, mod.titleZh, mod.titleEn)}`;
}

function downloadSamplePackFile(): void {
  const blob = new Blob([SAMPLE_FINDECK_POLICY_PACK_JSON], {
    type: 'application/octet-stream',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'lab-safety-demo.findeck.json';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export class MaterialsView {
  private readerMode: ReaderLayoutMode = 'split';
  private originalViewMode: OriginalViewMode = 'original';
  private originalViewUserChosen = false;
  private originalSearchQuery = '';
  private originalSearchActiveIdx = 0;
  private originalSearchHitCount = 0;
  private fullscreenOriginal = false;
  private showUploadPanel = false;
  private showCloudPanel = false;
  private showPasscodePanel = false;
  private presetCatalogSection: CatalogSectionId | null = null;
  private presetCatalogGroup: string | null = null;
  private confirmDeleteId: string | null = null;
  private draft: UploadDraftState | null = null;
  private cloudFormDraft: CloudFormDraft | null = null;
  private editDraft: InlineEditDraft | null = null;
  private statusNotice: { kind: 'info' | 'error'; text: string; actionHref?: string; actionLabel?: string } | null = null;
  private busy = false;
  private aiAnalyzing = false;
  private flippedDraftCards = new Set<string>();
  private coursePackAnswers = new Map<string, number>();
  private policyUiState: PolicyInteractiveState = createPolicyInteractiveState();

  // Monotonic async guards & resource tracking
  private activeBlobUrl: string | null = null;
  private activeBlobSharedToTab = false;
  private openTabBlobUrls: string[] = [];
  private loadedPreviewForId: string | null = null;
  private loadingPreviewForId: string | null = null;
  private failedPreviewForId: string | null = null;
  private failedPreviewMessage: string | null = null;
  private loadedRawHtml: string | null = null;
  private loadedDocxHtml: string | null = null;
  private loadedPptxHtml: string | null = null;
  private loadedJsonSource: string | null = null;
  private htmlTooLargeForId: string | null = null;
  private loadingDetailForId: string | null = null;
  private failedDetailForId: string | null = null;
  private lastRenderedRecordId: string | null = null;
  private previewSeq = 0;
  private fileParseSeq = 0;
  private pendingAnchorJump: string | null = null;
  private lastContainer: HTMLElement | null = null;

  // Live DOM refs for zero-focus-loss Original Pane search & decoupled iframes
  private origBodyEl: HTMLElement | null = null;
  private origSnippetHostEl: HTMLElement | null = null;
  private origFrameEl: HTMLIFrameElement | null = null;
  private origOpenLinkEl: HTMLAnchorElement | null = null;
  private origCountEl: HTMLElement | null = null;
  private origPrevBtnEl: HTMLButtonElement | null = null;
  private origNextBtnEl: HTMLButtonElement | null = null;
  private origClearBtnEl: HTMLButtonElement | null = null;
  private htmlDebounceTimer: number | null = null;
  private keydownHandler: ((e: KeyboardEvent) => void) | null = null;
  private restoreFocusAfterModal = false;
  private focusModalOnOpen = false;

  constructor(private readonly store: AppStore) {}

  dispose(): void {
    this.previewSeq += 1;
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

  private clearHtmlDebounce(): void {
    if (this.htmlDebounceTimer !== null) {
      window.clearTimeout(this.htmlDebounceTimer);
      this.htmlDebounceTimer = null;
    }
  }

  private detachFullscreenEsc(): void {
    if (this.keydownHandler) {
      window.removeEventListener('keydown', this.keydownHandler);
      this.keydownHandler = null;
    }
  }

  private attachFullscreenEsc(): void {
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

  private revokeBlobUrl(): void {
    if (this.activeBlobUrl) {
      // If activeBlobUrl was shared to a new tab, keep it alive in openTabBlobUrls instead of revoking it
      if (!this.activeBlobSharedToTab) {
        URL.revokeObjectURL(this.activeBlobUrl);
      }
      this.activeBlobUrl = null;
      this.activeBlobSharedToTab = false;
    }
  }

  private promoteActiveBlobForTab(): string | null {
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

  private resetRecordTransientState(): void {
    this.previewSeq += 1;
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

  private getEffectiveOriginalViewMode(record: MaterialRecord): OriginalViewMode {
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

  private rerender(): void {
    if (this.lastContainer) {
      this.render(this.lastContainer);
    }
  }

  private jumpToOriginalAnchor(anchorId: string): void {
    const needSwitch =
      this.readerMode === 'analysis' || this.originalViewMode === 'source';
    if (needSwitch) {
      if (this.originalViewMode === 'source') {
        this.originalViewMode = 'clauses';
        this.originalViewUserChosen = false;
      }
      if (this.readerMode === 'analysis') {
        this.readerMode = window.innerWidth >= 1180 ? 'split' : 'original';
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
    }
    if (intent.anchor) {
      this.pendingAnchorJump = intent.anchor;
      const isAnalysisAnchor =
        intent.anchor.startsWith('analysis-') ||
        (intent.anchor.startsWith('policy-') && intent.anchor !== 'policy-clauses');
      if (isAnalysisAnchor && this.readerMode === 'original') {
        this.readerMode = window.innerWidth >= 1180 ? 'split' : 'analysis';
      } else if (!isAnalysisAnchor && this.readerMode === 'analysis') {
        this.readerMode = window.innerWidth >= 1180 ? 'split' : 'original';
      }
    }

    clearEl(container);

    const lang = this.store.getLang();
    const ui = this.store.getUi();
    const matState = this.store.getMaterialsState();

    // Header
    const header = el('div', { className: 'view-header' });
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
      container.appendChild(el('div', { className: 'error-banner', text: matState.error }));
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
      container.appendChild(this.renderPasscodePanel(lang, matState.activePasscode));
    }
    if (this.showCloudPanel) {
      container.appendChild(this.renderCloudPanel(lang));
    }
    if (this.showUploadPanel) {
      container.appendChild(this.renderUploadPanel(lang));
    }

    // Polymorphic Filters (DocType + Format)
    const filterWrap = el('div', { className: 'filter-strip' });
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

    // Hydrate full rawText on demand for lightweight cloud records
    if (
      selected.source === 'cloud' &&
      !selected.rawTextLoaded &&
      this.loadingDetailForId !== selected.id &&
      this.failedDetailForId !== selected.id
    ) {
      const targetId = selected.id;
      this.loadingDetailForId = targetId;
      void this.store
        .loadMaterialDetail(targetId)
        .then((detail) => {
          if (!detail && this.lastRenderedRecordId === targetId) {
            this.failedDetailForId = targetId;
          }
        })
        .catch(() => {
          if (this.lastRenderedRecordId === targetId) {
            this.failedDetailForId = targetId;
          }
        })
        .finally(() => {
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
      const modalEl = this.renderFullscreenOriginalModal(lang, selected);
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
        selected.source === 'cloud' &&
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

  private renderEmptyState(lang: LangMode, mode: 'cloud' | 'local'): HTMLElement {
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

  private renderPasscodePanel(lang: LangMode, currentPasscode: string): HTMLElement {
    const card = el('div', { className: 'card materials-drawer' });
    card.appendChild(
      el('h3', {
        className: 'kp-title',
        text: pickLangText(lang, '口令解锁私密资料区', 'Unlock Passcode-Protected Materials'),
      })
    );
    card.appendChild(
      el('p', {
        className: 'view-subtitle',
        text: pickLangText(
          lang,
          '输入作者私下授予的访问口令（至少 8 位）即可解锁对应私密规章或课程资料；口令仅驻留页面内存，刷新即清空。',
          'Enter a passcode shared by the author (min 8 chars). Kept strictly in volatile page memory.'
        ),
      })
    );

    const row = el('div', { className: 'materials-inline-form' });
    const input = el('input', {
      className: 'field-input',
      attrs: {
        type: 'password',
        value: currentPasscode,
        placeholder: pickLangText(lang, '输入访问口令...', 'Enter access passcode...'),
        'data-input': 'passcode-unlock',
      },
    }) as HTMLInputElement;
    row.appendChild(input);

    const applyBtn = el('button', {
      className: 'btn btn-primary',
      text: pickLangText(lang, '验证并刷新', 'Unlock & Refresh'),
      attrs: { type: 'button', 'data-action': 'apply-passcode' },
    });
    applyBtn.addEventListener('click', async () => {
      this.statusNotice = null;
      await this.store.setPasscode(input.value);
      this.showPasscodePanel = false;
      this.statusNotice = {
        kind: 'info',
        text: input.value.trim()
          ? pickLangText(lang, '已应用访问口令并刷新资料列表。', 'Passcode applied and catalog refreshed.')
          : pickLangText(lang, '已清除访问口令，仅显示公开资料。', 'Passcode cleared; showing public documents only.'),
      };
      this.rerender();
    });
    row.appendChild(applyBtn);

    if (currentPasscode) {
      const clearBtn = el('button', {
        className: 'btn btn-sm',
        text: pickLangText(lang, '清除口令', 'Clear'),
        attrs: { type: 'button' },
      });
      clearBtn.addEventListener('click', async () => {
        await this.store.setPasscode('');
        this.showPasscodePanel = false;
        this.rerender();
      });
      row.appendChild(clearBtn);
    }

    card.appendChild(row);
    return card;
  }

  private renderCloudPanel(lang: LangMode): HTMLElement {
    const matState = this.store.getMaterialsState();
    const formState: CloudFormDraft = this.cloudFormDraft ?? {
      supabaseUrl: matState.cloudConfig?.supabaseUrl ?? '',
      functionName: matState.cloudConfig?.functionName ?? 'findeck-materials',
      supabaseAnonKey: matState.cloudConfig?.supabaseAnonKey ?? '',
      adminToken: this.store.getAdminToken(),
    };
    this.cloudFormDraft = formState;

    const card = el('div', { className: 'card materials-drawer' });
    card.appendChild(
      el('h3', {
        className: 'kp-title',
        text: pickLangText(lang, 'Supabase 云端多端同步配置', 'Supabase Cloud Sync Configuration'),
      })
    );
    card.appendChild(
      el('p', {
        className: 'view-subtitle',
        text: pickLangText(
          lang,
          '填写 Supabase Project URL 与 Public Anon Key 即可启用多端同步与可选作者云端 AI 深度拆解；详见 docs/CLOUD_SETUP.md。',
          'Connect Supabase (URL + Public Anon Key) for multi-device sync and optional author-only Cloud AI analysis. See docs/CLOUD_SETUP.md.'
        ),
      })
    );

    const grid = el('div', { className: 'form-grid' });

    const urlGroup = el('div', { className: 'field-group' });
    urlGroup.appendChild(el('label', { className: 'field-label', text: 'Supabase Project URL' }));
    const urlInput = el('input', {
      className: 'field-input',
      attrs: {
        type: 'url',
        value: formState.supabaseUrl,
        placeholder: 'https://your-project-ref.supabase.co',
        'data-input': 'cloud-url',
      },
    }) as HTMLInputElement;
    urlInput.addEventListener('input', () => {
      formState.supabaseUrl = urlInput.value;
    });
    urlGroup.appendChild(urlInput);
    grid.appendChild(urlGroup);

    const fnGroup = el('div', { className: 'field-group' });
    fnGroup.appendChild(el('label', { className: 'field-label', text: 'Edge Function Name' }));
    const fnInput = el('input', {
      className: 'field-input',
      attrs: {
        type: 'text',
        value: formState.functionName,
        placeholder: 'findeck-materials',
      },
    }) as HTMLInputElement;
    fnInput.addEventListener('input', () => {
      formState.functionName = fnInput.value;
    });
    fnGroup.appendChild(fnInput);
    grid.appendChild(fnGroup);

    const keyGroup = el('div', { className: 'field-group tool-card-wide' });
    keyGroup.appendChild(el('label', { className: 'field-label', text: 'Supabase Public Anon Key' }));
    const keyInput = el('input', {
      className: 'field-input',
      attrs: {
        type: 'password',
        value: formState.supabaseAnonKey,
        placeholder: 'sb_publishable_... / your-public-anon-key',
        'data-input': 'cloud-anon-key',
      },
    }) as HTMLInputElement;
    keyInput.addEventListener('input', () => {
      formState.supabaseAnonKey = keyInput.value;
    });
    keyGroup.appendChild(keyInput);
    grid.appendChild(keyGroup);

    const adminGroup = el('div', { className: 'field-group tool-card-wide' });
    adminGroup.appendChild(
      el('label', {
        className: 'field-label',
        text: pickLangText(
          lang,
          '作者管理口令 Admin Token（仅驻留页面内存，绝不写入本地存储）',
          'Author Admin Token (memory-only, applied only after endpoint verification)'
        ),
      })
    );
    const adminInput = el('input', {
      className: 'field-input',
      attrs: {
        type: 'password',
        value: formState.adminToken,
        placeholder: pickLangText(lang, '对应 Supabase Secrets 中的 FINDECK_ADMIN_SECRET', 'Matches FINDECK_ADMIN_SECRET'),
      },
    }) as HTMLInputElement;
    adminInput.addEventListener('input', () => {
      formState.adminToken = adminInput.value;
    });
    adminGroup.appendChild(adminInput);
    grid.appendChild(adminGroup);

    card.appendChild(grid);

    const actions = el('div', { className: 'kp-actions' });
    const saveBtn = el('button', {
      className: 'btn btn-primary',
      text: this.busy
        ? pickLangText(lang, '正在测试连接...', 'Testing...')
        : pickLangText(lang, '保存并连接云端', 'Save & Connect Cloud'),
      attrs: { type: 'button' },
    });
    saveBtn.disabled = this.busy;
    saveBtn.addEventListener('click', async () => {
      this.busy = true;
      this.statusNotice = null;
      this.rerender();

      const res = await this.store.configureCloudBackend(
        {
          supabaseUrl: formState.supabaseUrl,
          supabaseAnonKey: formState.supabaseAnonKey,
          functionName: formState.functionName,
        },
        formState.adminToken
      );
      this.busy = false;
      if (res.ok) {
        this.showCloudPanel = false;
        this.cloudFormDraft = null;
        this.statusNotice = {
          kind: 'info',
          text: pickLangText(lang, '已成功连接 Supabase 云端资料库。', 'Connected to Supabase cloud repository.'),
        };
      } else {
        this.statusNotice = { kind: 'error', text: res.error };
      }
      this.rerender();
    });
    actions.appendChild(saveBtn);

    if (matState.mode === 'cloud') {
      const disconnectBtn = el('button', {
        className: 'btn btn-danger btn-sm',
        text: pickLangText(lang, '断开并切回本地离线模式', 'Disconnect -> Local Mode'),
        attrs: { type: 'button' },
      });
      disconnectBtn.addEventListener('click', async () => {
        await this.store.disconnectCloudBackend();
        this.showCloudPanel = false;
        this.cloudFormDraft = null;
        this.statusNotice = {
          kind: 'info',
          text: pickLangText(lang, '已清除会话口令并切回浏览器本地 IndexedDB 模式。', 'Switched back to Local IndexedDB.'),
        };
        this.rerender();
      });
      actions.appendChild(disconnectBtn);
    }

    card.appendChild(actions);
    return card;
  }

  private renderUploadPanel(lang: LangMode): HTMLElement {
    const matState = this.store.getMaterialsState();
    const card = el('div', { className: 'card materials-drawer' });

    const topRow = el('div', { className: 'control-row' });
    topRow.appendChild(
      el('h3', {
        className: 'kp-title',
        text: pickLangText(
          lang,
          '双通道导入：Agent 知识包（.findeck.json）或原文件直传',
          'Dual-Channel Import: Agent Pack (.findeck.json) or Raw Document'
        ),
      })
    );
    const dlSampleBtn = el('button', {
      className: 'btn btn-sm',
      text: pickLangText(lang, '下载示范 .findeck.json', 'Download Sample Pack'),
      attrs: { type: 'button' },
    });
    dlSampleBtn.addEventListener('click', () => downloadSamplePackFile());
    topRow.appendChild(dlSampleBtn);
    card.appendChild(topRow);

    const dropzone = el('label', {
      className: 'materials-dropzone',
      attrs: { 'data-dropzone': 'materials' },
    });
    const fileInput = el('input', {
      className: 'sr-only-input',
      attrs: {
        type: 'file',
        accept: '.json,.findeck.json,.md,.markdown,.pdf,.docx,.pptx,.doc,.ppt,.html,.htm,.txt',
        'data-input': 'material-file',
      },
    }) as HTMLInputElement;

    const handleFile = async (file: File): Promise<void> => {
      const seq = ++this.fileParseSeq;
      this.statusNotice = null;
      if (file.size > MAX_MATERIAL_SIZE_BYTES) {
        this.statusNotice = {
          kind: 'error',
          text: pickLangText(lang, '文件超过 15 MB 上限。', 'File exceeds 15 MB size limit.'),
        };
        this.rerender();
        return;
      }
      try {
        const buffer = await file.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        const lowerName = file.name.toLowerCase();

        if (lowerName.endsWith('.json')) {
          const decoded = decodeUtf8Bytes(bytes);
          const packRes = parseFinDeckPackJson(decoded);
          if (seq !== this.fileParseSeq) return;
          if (!packRes.ok) {
            this.draft = null;
            this.statusNotice = { kind: 'error', text: packRes.error };
            this.rerender();
            return;
          }
          const pack = packRes.pack;
          const inferredSec =
            pack.analysis.catalogSection ??
            this.presetCatalogSection ??
            inferCatalogSection({
              docType: pack.docType,
              title: pack.title,
              domainLabel: pack.analysis.domainLabel,
              tags: pack.analysis.tags,
              summary: pack.analysis.summary,
            });
          const inferredGrp =
            pack.analysis.catalogGroup ?? this.presetCatalogGroup ?? '';
          this.draft = {
            isAgentPack: true,
            parsed: {
              format: 'json',
              parseStatus: 'parsed',
              indexingPolicy: 'indexable',
              mimeType: 'application/json',
              cleanFileName: file.name,
              titleGuess: pack.title,
              rawText: pack.rawText,
              headings: pack.analysis.outline,
            },
            bytes,
            title: pack.title,
            docType: pack.docType,
            catalogSection: inferredSec,
            catalogGroup: inferredGrp,
            moduleTag: pack.moduleTag,
            visibility: pack.visibility,
            passcode: '',
            adminTokenInput: this.store.getAdminToken(),
            analysis: pack.analysis,
          };
          const policyCount = pack.analysis.policy
            ? `（${pack.analysis.policy.redLines.length} 红线 · ${pack.analysis.policy.decisionRules.length} 判定规则 · ${pack.analysis.policy.procedures.length} 步流程）`
            : '';
          this.statusNotice = {
            kind: 'info',
            text: pickLangText(
              lang,
              `已通过 Schema 校验并载入 Agent 知识包《${pack.title}》${policyCount}；可额外附挂原 PDF/DOCX 文件或直接发布。`,
              `Validated Agent pack "${pack.title}". You may attach an optional original PDF/DOCX or publish immediately.`
            ),
          };
          this.rerender();
          return;
        }

        const parsed = await parseMaterialBytes(
          file.name,
          file.type || '',
          bytes,
          browserInflate
        );
        if (seq !== this.fileParseSeq) return;
        const fm = parsed.format === 'md' ? parseMarkdownFrontmatter(parsed.rawText) : null;
        const presetDocHint =
          !fm?.docType && this.presetCatalogSection
            ? getDefaultDocTypeForSection(this.presetCatalogSection)
            : undefined;
        const analysis = analyzeMaterialContent({
          fileName: parsed.cleanFileName,
          format: parsed.format,
          text: parsed.rawText,
          headings: parsed.headings,
          warning: parsed.warning,
          docTypeHint: presetDocHint,
          pptxMeta: parsed.pptxMeta,
        });
        const draftSection =
          fm?.catalogSection ??
          this.presetCatalogSection ??
          analysis.catalogSection ??
          inferCatalogSection({
            docType: analysis.docType,
            title: fm?.title || parsed.titleGuess,
            domainLabel: analysis.domainLabel,
            tags: analysis.tags,
            summary: analysis.summary,
          });
        const draftGroup =
          fm?.catalogGroup ?? this.presetCatalogGroup ?? analysis.catalogGroup ?? '';
        this.draft = {
          isAgentPack: false,
          parsed,
          frontmatter: fm ?? undefined,
          bytes,
          title: fm?.title || parsed.titleGuess,
          docType: analysis.docType,
          catalogSection: draftSection,
          catalogGroup: draftGroup,
          moduleTag: analysis.suggestedModule,
          visibility: 'public',
          passcode: '',
          adminTokenInput: this.store.getAdminToken(),
          analysis,
        };
        this.statusNotice = {
          kind: 'info',
          text: pickLangText(
            lang,
            `已自动解析《${parsed.cleanFileName}》并识别文体为「${getDocTypeLabel(analysis.docType, lang)}」（${analysis.outline.length} 目录、${analysis.keyPoints.length} 要点），可自由切换文体或润色后发布。`,
            `Parsed "${parsed.cleanFileName}" as ${analysis.docType.toUpperCase()}. Review and publish below.`
          ),
        };
      } catch (err) {
        if (seq !== this.fileParseSeq) return;
        this.draft = null;
        this.statusNotice = {
          kind: 'error',
          text: err instanceof Error ? err.message : '解析文件失败。',
        };
      }
      this.rerender();
    };

    fileInput.addEventListener('change', () => {
      const f = fileInput.files?.[0];
      if (f) void handleFile(f);
    });
    dropzone.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropzone.classList.add('dragover');
    });
    dropzone.addEventListener('dragleave', () => {
      dropzone.classList.remove('dragover');
    });
    dropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropzone.classList.remove('dragover');
      const f = e.dataTransfer?.files?.[0];
      if (f) void handleFile(f);
    });

    dropzone.appendChild(fileInput);
    const presetHintSuffix = this.presetCatalogSection
      ? pickLangText(
          lang,
          `（将预设归入「${getCatalogSectionLabel(this.presetCatalogSection, lang)}${this.presetCatalogGroup ? ` / ${this.presetCatalogGroup}` : ''}」）`,
          ` (Preset: ${getCatalogSectionLabel(this.presetCatalogSection, lang)}${this.presetCatalogGroup ? ` / ${this.presetCatalogGroup}` : ''})`
        )
      : '';
    dropzone.appendChild(
      el('strong', {
        text: this.draft
          ? `${this.draft.parsed.cleanFileName} (${formatFileSize(this.draft.bytes.byteLength)})`
          : pickLangText(
              lang,
              `点击选择或拖拽文件到此处（支持 Word .docx/.doc · PPT .pptx/.ppt · PDF · Markdown · 知识包 .findeck.json，单文件上限 15 MB）${presetHintSuffix}`,
              `Click or drop Word (.docx/.doc), PPT (.pptx/.ppt), PDF, Markdown, or .findeck.json pack (max 15 MB)${presetHintSuffix}`
            ),
      })
    );
    dropzone.appendChild(
      el('span', {
        className: 'search-hit-meta',
        text: pickLangText(
          lang,
          '零费用纯本地解析与安全校验；图片密集型超大 PPT 建议先在 PowerPoint/WPS 压缩图片或导出精简 PDF；内部资料请设为「口令私密」',
          'Parsed locally at zero cost; compress heavy image PPTs or export PDF if > 15 MB; set restricted files to Private'
        ),
      })
    );
    card.appendChild(dropzone);

    if (!this.draft) {
      return card;
    }

    const d = this.draft;
    if (d.analysis.extractionWarning) {
      card.appendChild(
        el('div', { className: 'callout-pitfall', text: d.analysis.extractionWarning })
      );
    }

    // Optional original attachment slot for Agent .findeck.json packs
    if (d.isAgentPack) {
      const attachRow = el('div', { className: 'info-banner pack-attach-row' });
      const attachText = el('div');
      attachText.appendChild(
        el('strong', {
          text: d.pairedAttachmentName
            ? pickLangText(lang, `已附挂原文件：${d.pairedAttachmentName}`, `Paired original: ${d.pairedAttachmentName}`)
            : pickLangText(lang, '可选：为此 Agent 知识包附挂原文件（.pdf / .docx / .pptx / .md / .html）', 'Optional: Pair original file (.pdf / .docx / .pptx / .md / .html)'),
        })
      );
      attachText.appendChild(
        el('span', {
          className: 'search-hit-meta',
          text: pickLangText(
            lang,
            '附挂后右栏可直接预览/下载原文件，左栏完整保留 Agent 结构化拆解',
            'Keeps full Agent analysis on the left while enabling original binary preview/download on the right'
          ),
        })
      );
      attachRow.appendChild(attachText);

      const attachLabel = el('label', { className: 'btn btn-sm btn-quant' });
      attachLabel.appendChild(
        document.createTextNode(pickLangText(lang, '选择附挂原件', 'Attach Original'))
      );
      const attachInput = el('input', {
        className: 'sr-only-input',
        attrs: { type: 'file', accept: '.pdf,.docx,.pptx,.md,.html,.htm,.txt' },
      }) as HTMLInputElement;
      attachInput.addEventListener('change', async () => {
        const f = attachInput.files?.[0];
        if (!f) return;
        if (f.size > MAX_MATERIAL_SIZE_BYTES) {
          this.statusNotice = {
            kind: 'error',
            text: pickLangText(lang, '附挂原文件超过 15 MB 上限。', 'Attached file exceeds 15 MB limit.'),
          };
          this.rerender();
          return;
        }
        const seq = ++this.fileParseSeq;
        try {
          const buf = await f.arrayBuffer();
          const bytes = new Uint8Array(buf);
          const parsedOrig = await parseMaterialBytes(f.name, f.type || '', bytes, browserInflate);
          if (seq !== this.fileParseSeq || this.draft !== d) return;
          d.bytes = bytes;
          // Preserve clean Agent pack rawText when attaching binary/PDF/HTML originals
          d.parsed = {
            ...parsedOrig,
            rawText: d.isAgentPack && d.parsed.rawText ? d.parsed.rawText : parsedOrig.rawText,
          };
          d.pairedAttachmentName = parsedOrig.cleanFileName;
          this.statusNotice = {
            kind: 'info',
            text: pickLangText(lang, `已附挂原件《${parsedOrig.cleanFileName}》。`, `Attached "${parsedOrig.cleanFileName}".`),
          };
        } catch (err) {
          if (seq !== this.fileParseSeq) return;
          this.statusNotice = {
            kind: 'error',
            text: err instanceof Error ? err.message : '附挂原件校验失败。',
          };
        }
        this.rerender();
      });
      attachLabel.appendChild(attachInput);
      attachRow.appendChild(attachLabel);
      card.appendChild(attachRow);
    }

    const formGrid = el('div', { className: 'form-grid' });

    const titleGroup = el('div', { className: 'field-group' });
    titleGroup.appendChild(el('label', { className: 'field-label', text: pickLangText(lang, '资料标题', 'Title') }));
    const titleInput = el('input', {
      className: 'field-input',
      attrs: { type: 'text', value: d.title, 'data-input': 'draft-title' },
    }) as HTMLInputElement;
    titleInput.addEventListener('input', () => {
      d.title = titleInput.value;
    });
    titleGroup.appendChild(titleInput);
    formGrid.appendChild(titleGroup);

    // Document Type selector (polymorphic switch!)
    const dtGroup = el('div', { className: 'field-group' });
    dtGroup.appendChild(el('label', { className: 'field-label', text: pickLangText(lang, '文档类型（决定拆解模板）', 'Document Type') }));
    const dtSelect = el('select', {
      className: 'field-select',
      attrs: { 'data-input': 'draft-doctype' },
    }) as HTMLSelectElement;
    for (const opt of [
      { value: 'policy', label: pickLangText(lang, '规章制度 / 办事手册（6大合规板块）', 'Policy / Handbook (6 Panels)') },
      { value: 'course', label: pickLangText(lang, '学科课件 / 复习讲义（公式·避坑·闪卡）', 'Course / Study Deck') },
      { value: 'general', label: pickLangText(lang, '通用资料 / 研报指南', 'General Document') },
    ]) {
      const o = el('option', { text: opt.label, attrs: { value: opt.value } }) as HTMLOptionElement;
      if (opt.value === d.docType) o.selected = true;
      dtSelect.appendChild(o);
    }
    dtSelect.addEventListener('change', () => {
      const nextType = dtSelect.value as DocumentType;
      d.docType = nextType;
      if (nextType === 'policy' && !d.analysis.policy) {
        d.analysis = {
          ...d.analysis,
          docType: 'policy',
          policy: extractPolicyAnalysis({
            title: d.title,
            text: d.parsed.rawText,
            frontmatter: d.frontmatter,
            outline: d.analysis.outline,
          }),
        };
      } else {
        d.analysis = { ...d.analysis, docType: nextType };
      }
      this.rerender();
    });
    dtGroup.appendChild(dtSelect);
    formGrid.appendChild(dtGroup);

    // Catalog Section selector (5 university sections)
    const secGroup = el('div', { className: 'field-group' });
    secGroup.appendChild(
      el('label', { className: 'field-label', text: pickLangText(lang, '目录大类（左侧导航归属）', 'Catalog Section') })
    );
    const secSelect = el('select', {
      className: 'field-select',
      attrs: { 'data-input': 'draft-catalog-section' },
    }) as HTMLSelectElement;
    for (const sec of CATALOG_SECTIONS) {
      const o = el('option', {
        text: pickUiText(lang, sec.labelZh, sec.labelEn),
        attrs: { value: sec.id },
      }) as HTMLOptionElement;
      if (sec.id === d.catalogSection) o.selected = true;
      secSelect.appendChild(o);
    }
    secSelect.addEventListener('change', () => {
      const nextSec = secSelect.value as CatalogSectionId;
      d.catalogSection = nextSec;
      // Reconcile docType automatically for raw uploads when user switches university section
      if (!d.isAgentPack) {
        const recommendedType = getDefaultDocTypeForSection(nextSec);
        if (d.docType !== recommendedType) {
          d.docType = recommendedType;
          if (recommendedType === 'policy' && !d.analysis.policy) {
            d.analysis = {
              ...d.analysis,
              docType: 'policy',
              policy: extractPolicyAnalysis({
                title: d.title,
                text: d.parsed.rawText,
                frontmatter: d.frontmatter,
                outline: d.analysis.outline,
              }),
            };
          } else {
            d.analysis = { ...d.analysis, docType: recommendedType };
          }
        }
      }
      this.rerender();
    });
    secGroup.appendChild(secSelect);
    formGrid.appendChild(secGroup);

    // Catalog Subgroup / Subject input with autocomplete suggestions
    const grpGroup = el('div', { className: 'field-group' });
    grpGroup.appendChild(
      el('label', {
        className: 'field-label',
        text: pickLangText(lang, '二级分组 / 科目（可自建）', 'Subgroup / Subject (Optional)'),
      })
    );
    const grpListId = 'findeck-upload-group-datalist';
    const secMeta = getCatalogSectionMeta(d.catalogSection);
    const grpInput = el('input', {
      className: 'field-input',
      attrs: {
        type: 'text',
        value: d.catalogGroup,
        list: grpListId,
        maxlength: '32',
        placeholder: pickUiText(lang, secMeta.groupPlaceholderZh, secMeta.groupPlaceholderEn),
        'data-input': 'draft-catalog-group',
      },
    }) as HTMLInputElement;
    grpInput.addEventListener('input', () => {
      d.catalogGroup = grpInput.value;
    });
    const grpDatalist = el('datalist', { attrs: { id: grpListId } });
    for (const sug of collectGroupSuggestions(matState.items, d.catalogSection, lang)) {
      grpDatalist.appendChild(el('option', { attrs: { value: sug } }));
    }
    grpGroup.appendChild(grpInput);
    grpGroup.appendChild(grpDatalist);
    formGrid.appendChild(grpGroup);

    const modGroup = el('div', { className: 'field-group' });
    modGroup.appendChild(el('label', { className: 'field-label', text: pickLangText(lang, '归属模块（金融课关联）', 'Course Module Tag') }));
    const modSelect = el('select', { className: 'field-select' }) as HTMLSelectElement;
    const modChoices: Array<{ value: MaterialModuleTag; label: string }> = [
      { value: 'general', label: pickLangText(lang, '跨模块 / 独立资料', 'General / Independent') },
      ...MODULES.map((m) => ({
        value: m.id as MaterialModuleTag,
        label: `${m.code} · ${pickLangText(lang, m.titleZh, m.titleEn)}`,
      })),
    ];
    for (const c of modChoices) {
      const opt = el('option', { text: c.label, attrs: { value: c.value } }) as HTMLOptionElement;
      if (c.value === d.moduleTag) opt.selected = true;
      modSelect.appendChild(opt);
    }
    modSelect.addEventListener('change', () => {
      d.moduleTag = modSelect.value as MaterialModuleTag;
    });
    modGroup.appendChild(modSelect);
    formGrid.appendChild(modGroup);

    const visGroup = el('div', { className: 'field-group' });
    visGroup.appendChild(el('label', { className: 'field-label', text: pickLangText(lang, '可见范围', 'Visibility') }));
    const visSelect = el('select', {
      className: 'field-select',
      attrs: { 'data-input': 'draft-visibility' },
    }) as HTMLSelectElement;
    for (const v of [
      { value: 'public', label: pickLangText(lang, '公开可见（所有访问者可见）', 'Public (Visible to all)') },
      { value: 'private', label: pickLangText(lang, '口令私密（需输入口令才可见）', 'Private (Passcode required)') },
    ]) {
      const opt = el('option', { text: v.label, attrs: { value: v.value } }) as HTMLOptionElement;
      if (v.value === d.visibility) opt.selected = true;
      visSelect.appendChild(opt);
    }
    visSelect.addEventListener('change', () => {
      d.visibility = visSelect.value as MaterialVisibility;
      this.rerender();
    });
    visGroup.appendChild(visSelect);
    formGrid.appendChild(visGroup);

    if (d.visibility === 'private') {
      const passGroup = el('div', { className: 'field-group' });
      passGroup.appendChild(
        el('label', {
          className: 'field-label',
          text: pickLangText(
            lang,
            `访问口令（至少 ${MIN_PASSCODE_LENGTH} 位，私下发给授权人）`,
            `Access Passcode (min ${MIN_PASSCODE_LENGTH} chars)`
          ),
        })
      );
      const passInput = el('input', {
        className: 'field-input',
        attrs: {
          type: 'password',
          value: d.passcode,
          placeholder: pickLangText(lang, '例如：FinDeck#2026', 'e.g. FinDeck#2026'),
          'data-input': 'draft-passcode',
        },
      }) as HTMLInputElement;
      passInput.addEventListener('input', () => {
        d.passcode = passInput.value;
      });
      passGroup.appendChild(passInput);
      formGrid.appendChild(passGroup);
    }

    if (matState.mode === 'cloud') {
      const adminGroup = el('div', { className: 'field-group tool-card-wide' });
      adminGroup.appendChild(
        el('label', {
          className: 'field-label',
          text: pickLangText(lang, '云端作者管理口令（Admin Token）', 'Cloud Admin Token'),
        })
      );
      const adminInput = el('input', {
        className: 'field-input',
        attrs: {
          type: 'password',
          value: d.adminTokenInput,
          placeholder: 'FINDECK_ADMIN_SECRET',
        },
      }) as HTMLInputElement;
      adminInput.addEventListener('input', () => {
        d.adminTokenInput = adminInput.value;
      });
      adminGroup.appendChild(adminInput);
      formGrid.appendChild(adminGroup);
    }

    const summaryGroup = el('div', { className: 'field-group tool-card-wide' });
    summaryGroup.appendChild(
      el('label', {
        className: 'field-label',
        text: pickLangText(lang, '核心摘要（发布前可手改润色）', 'Executive Summary (editable)'),
      })
    );
    const summaryArea = el('textarea', {
      className: 'field-textarea',
      attrs: { rows: '3', 'data-input': 'draft-summary' },
    }) as HTMLTextAreaElement;
    summaryArea.value = d.analysis.summary;
    summaryArea.addEventListener('input', () => {
      d.analysis = { ...d.analysis, summary: summaryArea.value };
    });
    summaryGroup.appendChild(summaryArea);
    formGrid.appendChild(summaryGroup);

    const kpGroup = el('div', { className: 'field-group' });
    kpGroup.appendChild(
      el('label', {
        className: 'field-label',
        text: pickLangText(lang, '核心要点（每行一条）', 'Key Takeaways (one per line)'),
      })
    );
    const kpArea = el('textarea', {
      className: 'field-textarea',
      attrs: { rows: '3' },
    }) as HTMLTextAreaElement;
    kpArea.value = d.analysis.keyPoints.join('\n');
    kpArea.addEventListener('input', () => {
      d.analysis = {
        ...d.analysis,
        keyPoints: kpArea.value
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean),
      };
    });
    kpGroup.appendChild(kpArea);
    formGrid.appendChild(kpGroup);

    const pitGroup = el('div', { className: 'field-group' });
    pitGroup.appendChild(
      el('label', {
        className: 'field-label',
        text: pickLangText(lang, '避坑 / 警示提醒（每行一条）', 'Pitfalls / Warnings (one per line)'),
      })
    );
    const pitArea = el('textarea', {
      className: 'field-textarea',
      attrs: { rows: '3' },
    }) as HTMLTextAreaElement;
    pitArea.value = d.analysis.pitfalls.join('\n');
    pitArea.addEventListener('input', () => {
      d.analysis = {
        ...d.analysis,
        pitfalls: pitArea.value
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean),
      };
    });
    pitGroup.appendChild(pitArea);
    formGrid.appendChild(pitGroup);

    card.appendChild(formGrid);

    const cloudBlocksNewFmt =
      matState.mode === 'cloud' && !this.store.cloudSupportsFormat(d.parsed.format);

    if (cloudBlocksNewFmt) {
      const lockNotice = el('div', { className: 'callout-pitfall' });
      lockNotice.appendChild(
        el('span', {
          className: 'callout-label',
          text: pickLangText(lang, 'Wave 0 本地优先提示', 'Wave 0 Local-First Notice'),
        })
      );
      lockNotice.appendChild(
        document.createTextNode(
          pickLangText(
            lang,
            `当前连接的云端为 v3.1 后端，暂未开通 .${d.parsed.format} 云端同步（待 Wave 1A 云端迁移上线后解锁）。点击下方按钮可保留当前云端配置与会话口令，同时将此文件直接保存在本机 IndexedDB 离线库中阅读。`,
            `Connected v3.1 cloud backend does not yet accept .${d.parsed.format} (scheduled for Wave 1A). Save directly to your local IndexedDB library below without disconnecting your cloud configuration.`
          )
        )
      );
      card.appendChild(lockNotice);
    }

    const actions = el('div', { className: 'kp-actions' });

    if (cloudBlocksNewFmt) {
      const saveLocalOnlyBtn = el('button', {
        className: 'btn btn-primary',
        text: this.busy
          ? pickLangText(lang, '正在保存到本机...', 'Saving Locally...')
          : pickLangText(lang, '保留云端配置 · 仅保存至本机离线库', 'Keep Cloud · Save Locally Only'),
        attrs: { type: 'button', 'data-action': 'save-local-only-wave0' },
      });
      saveLocalOnlyBtn.disabled = this.busy || this.aiAnalyzing;
      saveLocalOnlyBtn.addEventListener('click', async () => {
        if (d.visibility === 'private' && d.passcode.trim().length < MIN_PASSCODE_LENGTH) {
          this.statusNotice = {
            kind: 'error',
            text: pickLangText(
              lang,
              `设为「口令私密」时访问口令至少需要 ${MIN_PASSCODE_LENGTH} 位字符。`,
              `Private passcode must be at least ${MIN_PASSCODE_LENGTH} characters.`
            ),
          };
          this.rerender();
          return;
        }
        this.busy = true;
        this.statusNotice = null;
        this.rerender();
        try {
          const cleanGrp = sanitizeCatalogGroup(d.catalogGroup);
          const preserveCustomDomain =
            d.isAgentPack &&
            d.analysis.domainLabel &&
            !isCanonicalCatalogDomainLabel(d.analysis.domainLabel) &&
            d.analysis.catalogSection === d.catalogSection &&
            (d.analysis.catalogGroup ?? '') === (cleanGrp ?? '');
          const nextDomainLabel = preserveCustomDomain
            ? d.analysis.domainLabel
            : formatCatalogDomainLabel(d.catalogSection, cleanGrp);
          await this.store.uploadMaterialLocalOnly({
            title: d.title.trim() || d.parsed.cleanFileName,
            fileName: d.parsed.cleanFileName,
            format: d.parsed.format,
            parseStatus: d.parsed.parseStatus,
            indexingPolicy: d.parsed.indexingPolicy,
            mimeType: d.parsed.mimeType,
            bytes: d.bytes,
            docType: d.docType,
            moduleTag: d.moduleTag,
            visibility: d.visibility,
            passcode: d.visibility === 'private' ? d.passcode.trim() : undefined,
            analysis: {
              ...d.analysis,
              docType: d.docType,
              catalogSection: d.catalogSection,
              catalogGroup: cleanGrp,
              domainLabel: nextDomainLabel,
            },
            rawText: d.parsed.rawText,
          });
          this.draft = null;
          this.presetCatalogSection = null;
          this.presetCatalogGroup = null;
          this.showUploadPanel = false;
          this.resetRecordTransientState();
          this.statusNotice = {
            kind: 'info',
            text: pickLangText(
              lang,
              '已保存至本机 IndexedDB 离线库并加入总览导航（原有云端配置与会话口令已完整保留）。',
              'Saved to Local IndexedDB and indexed in Hub while preserving your cloud connection.'
            ),
          };
        } catch (err) {
          this.statusNotice = {
            kind: 'error',
            text: err instanceof Error ? err.message : '本机保存失败。',
          };
        } finally {
          this.busy = false;
          this.rerender();
        }
      });
      actions.appendChild(saveLocalOnlyBtn);
    }

    // Optional Author-only Cloud AI Deep Decomposition button
    if (matState.mode === 'cloud' && !d.isAgentPack && !cloudBlocksNewFmt && d.parsed.parseStatus !== 'legacy_binary') {
      const aiBtn = el('button', {
        className: 'btn btn-sm btn-quant',
        text: this.aiAnalyzing
          ? pickLangText(lang, '云端 AI 深度拆解中...', 'Running Cloud AI...')
          : pickLangText(lang, '云端 AI 深度拆解（作者可选）', 'Cloud AI Enhance (Author Only)'),
        attrs: { type: 'button', 'data-action': 'cloud-ai-analyze' },
      });
      aiBtn.disabled = this.aiAnalyzing || this.busy;
      aiBtn.addEventListener('click', async () => {
        this.aiAnalyzing = true;
        this.statusNotice = null;
        this.rerender();
        const res = await this.store.analyzeMaterialWithCloudAi(
          { title: d.title, docType: d.docType, text: d.parsed.rawText },
          d.adminTokenInput
        );
        this.aiAnalyzing = false;
        if (res.ok && res.analysis) {
          d.analysis = {
            ...d.analysis,
            ...res.analysis,
            outline: res.analysis.outline.length > 0 ? res.analysis.outline : d.analysis.outline,
            charCount: d.analysis.charCount,
            wordCount: d.analysis.wordCount,
            estimatedReadMinutes: d.analysis.estimatedReadMinutes,
          };
          this.statusNotice = {
            kind: 'info',
            text: pickLangText(lang, '已完成云端 AI 深度拆解，请在上方复核后发布。', 'Cloud AI analysis applied. Review and publish.'),
          };
        } else {
          this.statusNotice = {
            kind: 'info',
            text: res.message || pickLangText(lang, '已保留本地零费用确定性解析，可直接发布。', 'Kept local deterministic analysis.'),
          };
        }
        this.rerender();
      });
      actions.appendChild(aiBtn);
    }

    if (!cloudBlocksNewFmt) {
      const publishBtn = el('button', {
        className: 'btn btn-primary',
        text: this.busy
          ? pickLangText(lang, '正在发布...', 'Publishing...')
          : matState.mode === 'cloud'
            ? pickLangText(lang, '确认发布到云端', 'Publish to Cloud')
            : pickLangText(lang, '保存到本地工作台', 'Save to Local Workbench'),
        attrs: { type: 'button', 'data-action': 'publish-material' },
      });
      publishBtn.disabled = this.busy || this.aiAnalyzing;
      publishBtn.addEventListener('click', async () => {
        if (d.visibility === 'private' && d.passcode.trim().length < MIN_PASSCODE_LENGTH) {
          this.statusNotice = {
            kind: 'error',
            text: pickLangText(
              lang,
              `设为「口令私密」时访问口令至少需要 ${MIN_PASSCODE_LENGTH} 位字符。`,
              `Private passcode must be at least ${MIN_PASSCODE_LENGTH} characters.`
            ),
          };
          this.rerender();
          return;
        }

        this.busy = true;
        this.statusNotice = null;
        this.rerender();
        try {
          const cleanGrp = sanitizeCatalogGroup(d.catalogGroup);
          const preserveCustomDomain =
            d.isAgentPack &&
            d.analysis.domainLabel &&
            !isCanonicalCatalogDomainLabel(d.analysis.domainLabel) &&
            d.analysis.catalogSection === d.catalogSection &&
            (d.analysis.catalogGroup ?? '') === (cleanGrp ?? '');
          const nextDomainLabel = preserveCustomDomain
            ? d.analysis.domainLabel
            : formatCatalogDomainLabel(d.catalogSection, cleanGrp);
          await this.store.uploadMaterial(
            {
              title: d.title.trim() || d.parsed.cleanFileName,
              fileName: d.parsed.cleanFileName,
              format: d.parsed.format,
              parseStatus: d.parsed.parseStatus,
              indexingPolicy: d.parsed.indexingPolicy,
              mimeType: d.parsed.mimeType,
              bytes: d.bytes,
              docType: d.docType,
              moduleTag: d.moduleTag,
              visibility: d.visibility,
              passcode: d.visibility === 'private' ? d.passcode.trim() : undefined,
              analysis: {
                ...d.analysis,
                docType: d.docType,
                catalogSection: d.catalogSection,
                catalogGroup: cleanGrp,
                domainLabel: nextDomainLabel,
              },
              rawText: d.parsed.rawText,
            },
            matState.mode === 'cloud' ? d.adminTokenInput : undefined
          );
          this.draft = null;
          this.presetCatalogSection = null;
          this.presetCatalogGroup = null;
          this.showUploadPanel = false;
          this.resetRecordTransientState();
          this.statusNotice = {
            kind: 'info',
            text: pickLangText(
              lang,
              matState.mode === 'cloud'
                ? '文档已发布到云端，已自动加入总览导航矩阵并支持多端查看。'
                : '文档已保存到本地 IndexedDB，并已同步加入「总览导航」目录。',
              matState.mode === 'cloud'
                ? 'Document published to cloud and indexed in Directory Hub.'
                : 'Document saved to Local IndexedDB and indexed in Directory Hub.'
            ),
          };
        } catch (err) {
          this.statusNotice = {
            kind: 'error',
            text: err instanceof Error ? err.message : '发布失败。',
          };
        } finally {
          this.busy = false;
          this.rerender();
        }
      });
      actions.appendChild(publishBtn);
    }

    const cancelBtn = el('button', {
      className: 'btn btn-sm',
      text: pickLangText(lang, '清空草稿', 'Clear Draft'),
      attrs: { type: 'button' },
    });
    cancelBtn.addEventListener('click', () => {
      this.fileParseSeq += 1;
      this.draft = null;
      this.statusNotice = null;
      this.rerender();
    });
    actions.appendChild(cancelBtn);

    card.appendChild(actions);
    return card;
  }

  private renderCatalogList(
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

  private renderDetailReader(lang: LangMode, record: MaterialRecord): HTMLElement {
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
    if (record.analysis.domainLabel) {
      tagRow.appendChild(el('span', { className: 'kp-mod-tag', text: record.analysis.domainLabel }));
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
          : `${record.fileName} · ${record.format.toUpperCase()} (${formatFileSize(record.sizeBytes)}) · ${formatTimestamp(record.updatedAt)} · ${record.source === 'cloud' ? 'Cloud' : 'Local'}`,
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
              text: err instanceof Error ? err.message : '删除失败。',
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

    if (this.editDraft && this.editDraft.recordId === record.id) {
      wrap.appendChild(this.renderInlineEditCard(lang, record, this.editDraft));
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

  private renderInlineEditCard(
    lang: LangMode,
    record: MaterialRecord,
    draft: InlineEditDraft
  ): HTMLElement {
    const card = el('div', { className: 'card materials-drawer' });
    const grid = el('div', { className: 'form-grid' });

    const tGroup = el('div', { className: 'field-group' });
    tGroup.appendChild(el('label', { className: 'field-label', text: pickLangText(lang, '标题', 'Title') }));
    const tInput = el('input', {
      className: 'field-input',
      attrs: { type: 'text', value: draft.title },
    }) as HTMLInputElement;
    tInput.addEventListener('input', () => {
      draft.title = tInput.value;
    });
    tGroup.appendChild(tInput);
    grid.appendChild(tGroup);

    const dtGroup = el('div', { className: 'field-group' });
    dtGroup.appendChild(el('label', { className: 'field-label', text: pickLangText(lang, '文档类型', 'Doc Type') }));
    const dtSelect = el('select', { className: 'field-select' }) as HTMLSelectElement;
    for (const c of [
      { value: 'policy', label: pickLangText(lang, '规章制度', 'Policy') },
      { value: 'course', label: pickLangText(lang, '学科课件', 'Course') },
      { value: 'general', label: pickLangText(lang, '通用资料', 'General') },
    ]) {
      const opt = el('option', { text: c.label, attrs: { value: c.value } }) as HTMLOptionElement;
      if (c.value === draft.docType) opt.selected = true;
      dtSelect.appendChild(opt);
    }
    dtSelect.addEventListener('change', () => {
      draft.docType = dtSelect.value as DocumentType;
    });
    dtGroup.appendChild(dtSelect);
    grid.appendChild(dtGroup);

    const secGroup = el('div', { className: 'field-group' });
    secGroup.appendChild(el('label', { className: 'field-label', text: pickLangText(lang, '目录大类', 'Catalog Section') }));
    const secSelect = el('select', { className: 'field-select' }) as HTMLSelectElement;
    for (const sec of CATALOG_SECTIONS) {
      const opt = el('option', {
        text: pickUiText(lang, sec.labelZh, sec.labelEn),
        attrs: { value: sec.id },
      }) as HTMLOptionElement;
      if (sec.id === draft.catalogSection) opt.selected = true;
      secSelect.appendChild(opt);
    }
    secSelect.addEventListener('change', () => {
      draft.catalogSection = secSelect.value as CatalogSectionId;
      this.rerender();
    });
    secGroup.appendChild(secSelect);
    grid.appendChild(secGroup);

    const grpGroup = el('div', { className: 'field-group' });
    grpGroup.appendChild(el('label', { className: 'field-label', text: pickLangText(lang, '二级分组 / 科目', 'Subgroup / Subject') }));
    const editListId = 'findeck-edit-group-datalist';
    const editSecMeta = getCatalogSectionMeta(draft.catalogSection);
    const grpInput = el('input', {
      className: 'field-input',
      attrs: {
        type: 'text',
        value: draft.catalogGroup,
        list: editListId,
        maxlength: '32',
        placeholder: pickUiText(lang, editSecMeta.groupPlaceholderZh, editSecMeta.groupPlaceholderEn),
      },
    }) as HTMLInputElement;
    grpInput.addEventListener('input', () => {
      draft.catalogGroup = grpInput.value;
    });
    const editDatalist = el('datalist', { attrs: { id: editListId } });
    for (const sug of collectGroupSuggestions(this.store.getMaterialsState().items, draft.catalogSection, lang)) {
      editDatalist.appendChild(el('option', { attrs: { value: sug } }));
    }
    grpGroup.appendChild(grpInput);
    grpGroup.appendChild(editDatalist);
    grid.appendChild(grpGroup);

    const sGroup = el('div', { className: 'field-group tool-card-wide' });
    sGroup.appendChild(el('label', { className: 'field-label', text: pickLangText(lang, '核心摘要', 'Summary') }));
    const sArea = el('textarea', { className: 'field-textarea', attrs: { rows: '3' } }) as HTMLTextAreaElement;
    sArea.value = draft.summary;
    sArea.addEventListener('input', () => {
      draft.summary = sArea.value;
    });
    sGroup.appendChild(sArea);
    grid.appendChild(sGroup);

    const kGroup = el('div', { className: 'field-group' });
    kGroup.appendChild(el('label', { className: 'field-label', text: pickLangText(lang, '核心要点（每行一条）', 'Key Takeaways') }));
    const kArea = el('textarea', { className: 'field-textarea', attrs: { rows: '4' } }) as HTMLTextAreaElement;
    kArea.value = draft.keyPointsText;
    kArea.addEventListener('input', () => {
      draft.keyPointsText = kArea.value;
    });
    kGroup.appendChild(kArea);
    grid.appendChild(kGroup);

    const pGroup = el('div', { className: 'field-group' });
    pGroup.appendChild(el('label', { className: 'field-label', text: pickLangText(lang, '避坑提示（每行一条）', 'Pitfalls') }));
    const pArea = el('textarea', { className: 'field-textarea', attrs: { rows: '4' } }) as HTMLTextAreaElement;
    pArea.value = draft.pitfallsText;
    pArea.addEventListener('input', () => {
      draft.pitfallsText = pArea.value;
    });
    pGroup.appendChild(pArea);
    grid.appendChild(pGroup);

    card.appendChild(grid);

    const actions = el('div', { className: 'kp-actions' });
    const saveBtn = el('button', {
      className: 'btn btn-primary btn-sm',
      text: pickLangText(lang, '保存修改', 'Save Changes'),
      attrs: { type: 'button' },
    });
    saveBtn.addEventListener('click', async () => {
      try {
        const nextPolicy =
          draft.docType === 'policy'
            ? (record.analysis.policy ??
              extractPolicyAnalysis({
                title: draft.title,
                text: record.rawText,
                outline: record.analysis.outline,
              }))
            : record.analysis.policy;
        const cleanGrp = sanitizeCatalogGroup(draft.catalogGroup);
        const origResolved = resolveMaterialCatalog(record);
        const catalogChanged =
          origResolved.section !== draft.catalogSection ||
          (origResolved.group ?? '') !== (cleanGrp ?? '');
        const nextDomainLabel =
          !catalogChanged &&
          record.analysis.domainLabel &&
          !isCanonicalCatalogDomainLabel(record.analysis.domainLabel)
            ? record.analysis.domainLabel
            : formatCatalogDomainLabel(draft.catalogSection, cleanGrp);
        await this.store.updateMaterial(record.id, {
          title: draft.title,
          docType: draft.docType,
          moduleTag: draft.moduleTag,
          analysis: {
            ...record.analysis,
            docType: draft.docType,
            catalogSection: draft.catalogSection,
            catalogGroup: cleanGrp,
            domainLabel: nextDomainLabel,
            policy: nextPolicy,
            summary: draft.summary.trim() || record.analysis.summary,
            keyPoints: draft.keyPointsText
              .split(/\r?\n/)
              .map((s) => s.trim())
              .filter(Boolean),
            pitfalls: draft.pitfallsText
              .split(/\r?\n/)
              .map((s) => s.trim())
              .filter(Boolean),
          },
        });
        this.editDraft = null;
        this.statusNotice = {
          kind: 'info',
          text: pickLangText(lang, '分析内容已更新。', 'Analysis updated.'),
        };
      } catch (err) {
        this.statusNotice = {
          kind: 'error',
          text: err instanceof Error ? err.message : '更新失败。',
        };
      }
      this.rerender();
    });
    actions.appendChild(saveBtn);
    card.appendChild(actions);
    return card;
  }

  private renderAnalysisPane(lang: LangMode, record: MaterialRecord): HTMLElement {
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
      pane.appendChild(el('div', { className: 'callout-pitfall', text: a.extractionWarning }));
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
    summaryBox.appendChild(document.createTextNode(a.summary));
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
        btn.appendChild(el('span', { text: flipped ? fc.a : fc.q }));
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

  private renderGlossaryBlock(lang: LangMode, a: MaterialAnalysis): HTMLElement {
    const sec = el('div', { className: 'analysis-block' });
    sec.appendChild(
      el('h4', {
        className: 'analysis-subhead',
        text: pickLangText(lang, '术语口径对照表', 'Bilingual & Domain Glossary'),
      })
    );
    const scroll = el('div', { className: 'table-scroll' });
    const table = el('table', { className: 'broadsheet-table' });
    const thead = el('thead');
    const hr = el('tr');
    hr.appendChild(el('th', { text: pickLangText(lang, '中文术语', 'ZH Term') }));
    hr.appendChild(el('th', { text: pickLangText(lang, '英文术语', 'EN Term') }));
    hr.appendChild(el('th', { text: pickLangText(lang, '口径释义', 'Definition') }));
    thead.appendChild(hr);
    table.appendChild(thead);

    const tbody = el('tbody');
    for (const g of a.glossary) {
      const tr = el('tr');
      tr.appendChild(el('td', { text: g.termZh }));
      tr.appendChild(el('td', { className: 'mono', text: g.termEn }));
      tr.appendChild(el('td', { text: g.definition }));
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    scroll.appendChild(table);
    sec.appendChild(scroll);
    return sec;
  }

  private renderFullscreenOriginalModal(lang: LangMode, record: MaterialRecord): HTMLElement {
    const backdrop = el('div', {
      className: 'orig-modal-backdrop',
      attrs: {
        'data-modal': 'fullscreen-original',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': `${pickUiText(lang, '全屏原文件阅读器', 'Fullscreen Original Reader')} · ${record.title}`,
        tabindex: '-1',
      },
    });
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) {
        this.clearHtmlDebounce();
        this.fullscreenOriginal = false;
        this.focusModalOnOpen = false;
        this.restoreFocusAfterModal = true;
        this.detachFullscreenEsc();
        this.rerender();
      }
    });
    backdrop.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab') return;
      const focusables = Array.from(
        backdrop.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], summary, input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter((elNode) => !elNode.hidden && elNode.offsetParent !== null);
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey) {
        if (document.activeElement === first || !backdrop.contains(document.activeElement)) {
          e.preventDefault();
          last.focus();
        }
      } else if (document.activeElement === last || !backdrop.contains(document.activeElement)) {
        e.preventDefault();
        first.focus();
      }
    });

    const dialog = el('div', { className: 'orig-modal-dialog' });
    dialog.appendChild(this.renderOriginalPane(lang, record, true));
    backdrop.appendChild(dialog);
    return backdrop;
  }

  private renderOriginalPane(
    lang: LangMode,
    record: MaterialRecord,
    isFullscreen: boolean
  ): HTMLElement {
    const pane = el('section', {
      className: `card materials-pane orig-pane${isFullscreen ? ' orig-pane-fullscreen' : ''}`,
      attrs: { 'data-pane': 'original', 'data-format': record.format },
    });

    const hasStructuredClauses =
      record.docType === 'policy' &&
      Boolean(record.analysis.policy?.clauses && record.analysis.policy.clauses.length > 0);
    const activeView = this.getEffectiveOriginalViewMode(record);
    const formatUpper = record.source === 'builtin' ? 'MD' : record.format.toUpperCase();

    // Row 1: Title + View Switcher + Direct Open Original Format + Fullscreen
    const topBar = el('div', { className: 'orig-pane-head' });
    const titleBox = el('div', { className: 'orig-pane-title-wrap' });
    titleBox.appendChild(
      el('span', {
        className: 'callout-label',
        text: isFullscreen
          ? `${pickUiText(lang, '全屏原文件阅读器', 'FULLSCREEN ORIGINAL')} · ${record.title}`
          : `${pickUiText(lang, '原文件与原文对照', 'ORIGINAL FILE')} · ${formatUpper}`,
      })
    );
    titleBox.appendChild(
      el('span', {
        className: 'search-hit-meta mono orig-filename-meta',
        text: record.fileName,
      })
    );
    topBar.appendChild(titleBox);

    const actions = el('div', { className: 'orig-pane-actions' });

    // View mode switcher: Original Format | Anchored Clauses (if policy) | Raw Source
    const viewSeg = el('div', {
      className: 'segmented',
      attrs: { role: 'group', 'aria-label': 'Original view mode' },
    });
    const viewChoices: Array<{ key: OriginalViewMode; label: string; show: boolean }> = [
      {
        key: 'original',
        label: pickUiText(lang, `原格式 (${formatUpper})`, `Original (${formatUpper})`),
        show: true,
      },
      {
        key: 'clauses',
        label: pickUiText(lang, '结构条款', 'Clauses'),
        show: hasStructuredClauses,
      },
      {
        key: 'source',
        label: pickUiText(lang, '纯文本', 'Source'),
        show: true,
      },
    ];
    for (const vc of viewChoices.filter((x) => x.show)) {
      const b = el('button', {
        className: `seg-btn${activeView === vc.key ? ' active' : ''}`,
        text: vc.label,
        attrs: { type: 'button', 'data-orig-view': vc.key },
      });
      b.addEventListener('click', () => {
        this.clearHtmlDebounce();
        this.originalViewMode = vc.key;
        this.originalViewUserChosen = true;
        this.originalSearchActiveIdx = 0;
        this.rerender();
      });
      viewSeg.appendChild(b);
    }
    actions.appendChild(viewSeg);

    // Direct open original format (native PDF link when ready, synced live with search query)
    this.origOpenLinkEl = null;
    if (record.format === 'pdf' && this.loadedPreviewForId === record.id && this.activeBlobUrl) {
      const pdfHref = this.originalSearchQuery.trim()
        ? `${this.activeBlobUrl}#search=${encodeURIComponent(this.originalSearchQuery.trim())}`
        : this.activeBlobUrl;
      const openLink = el('a', {
        className: 'btn btn-sm btn-primary',
        text: pickUiText(lang, '新标签开原格式 PDF ↗', 'Open Native PDF ↗'),
        attrs: {
          href: pdfHref,
          target: '_blank',
          rel: 'noopener noreferrer',
          'data-action': 'open-original-native',
        },
      }) as HTMLAnchorElement;
      openLink.addEventListener('click', () => {
        // Protect this Blob URL from revocation when user switches FinDeck tabs/documents
        this.promoteActiveBlobForTab();
        this.syncPdfOpenLinkHref(record);
      });
      this.origOpenLinkEl = openLink;
      actions.appendChild(openLink);
    } else {
      const openNativeBtn = el('button', {
        className: 'btn btn-sm btn-primary',
        text:
          record.format === 'html'
            ? pickUiText(lang, '安全全屏原格式', 'Safe Fullscreen HTML')
            : pickUiText(lang, `打开原格式 (${formatUpper}) ↗`, `Open ${formatUpper} ↗`),
        attrs: { type: 'button', 'data-action': 'open-original-native' },
      });
      openNativeBtn.addEventListener('click', () => {
        void this.openOriginalInNativeFormat(lang, record);
      });
      actions.appendChild(openNativeBtn);
    }

    const fsBtn = el('button', {
      className: 'btn btn-sm',
      text: isFullscreen
        ? pickUiText(lang, '退出全屏 ×', 'Close ×')
        : pickUiText(lang, '全屏', 'Fullscreen'),
      attrs: { type: 'button', 'data-action': 'toggle-fullscreen-original' },
    });
    fsBtn.addEventListener('click', () => {
      this.clearHtmlDebounce();
      if (this.fullscreenOriginal) {
        this.restoreFocusAfterModal = true;
        this.focusModalOnOpen = false;
      } else {
        this.focusModalOnOpen = true;
      }
      this.fullscreenOriginal = !this.fullscreenOriginal;
      this.rerender();
    });
    actions.appendChild(fsBtn);

    topBar.appendChild(actions);
    pane.appendChild(topBar);

    // Row 2: Pinned In-Document Original Search Bar (zero focus loss while typing)
    const searchBar = el('div', {
      className: 'orig-search-bar',
      attrs: { 'data-orig-search-bar': 'true' },
    });
    const searchField = el('div', { className: 'orig-search-field' });
    searchField.appendChild(createInlineSearchIcon());

    const searchInput = el('input', {
      className: 'orig-search-input',
      attrs: {
        type: 'search',
        value: this.originalSearchQuery,
        'data-search': 'original-doc',
        placeholder: pickUiText(
          lang,
          '在原文件内搜索关键词（Enter 下一处 / Shift+Enter 上一处）...',
          'Search inside this original document (Enter next / Shift+Enter prev)...'
        ),
        'aria-label': pickUiText(lang, '原文件内全文搜索', 'Search inside original file'),
      },
    }) as HTMLInputElement;

    const clearBtn = el('button', {
      className: 'orig-search-clear',
      text: '×',
      attrs: {
        type: 'button',
        'data-action': 'orig-search-clear',
        'aria-label': pickUiText(lang, '清空原文件搜索', 'Clear original search'),
      },
    }) as HTMLButtonElement;
    clearBtn.hidden = this.originalSearchQuery.trim().length === 0;
    this.origClearBtnEl = clearBtn;

    searchField.appendChild(searchInput);
    searchField.appendChild(clearBtn);
    searchBar.appendChild(searchField);

    const navCluster = el('div', { className: 'orig-search-nav' });
    const countPill = el('span', {
      className: 'orig-search-count mono',
      attrs: { 'data-orig-search-count': 'true' },
    });
    this.origCountEl = countPill;
    navCluster.appendChild(countPill);

    const prevBtn = el('button', {
      className: 'btn btn-sm orig-step-btn',
      text: '↑',
      attrs: {
        type: 'button',
        'data-action': 'orig-search-prev',
        title: pickUiText(lang, '上一处 (Shift+Enter)', 'Previous match'),
        'aria-label': pickUiText(lang, '上一处', 'Previous match'),
      },
    }) as HTMLButtonElement;
    this.origPrevBtnEl = prevBtn;

    const nextBtn = el('button', {
      className: 'btn btn-sm orig-step-btn',
      text: '↓',
      attrs: {
        type: 'button',
        'data-action': 'orig-search-next',
        title: pickUiText(lang, '下一处 (Enter)', 'Next match'),
        'aria-label': pickUiText(lang, '下一处', 'Next match'),
      },
    }) as HTMLButtonElement;
    this.origNextBtnEl = nextBtn;

    navCluster.appendChild(prevBtn);
    navCluster.appendChild(nextBtn);
    searchBar.appendChild(navCluster);
    pane.appendChild(searchBar);

    const bodyHost = el('div', {
      className: `orig-pane-body${isFullscreen ? ' is-fullscreen' : ''}`,
      attrs: { 'data-orig-body': 'true' },
    });
    this.origBodyEl = bodyHost;
    this.origSnippetHostEl = null;
    this.origFrameEl = null;
    pane.appendChild(bodyHost);

    // Wire zero-focus-loss handlers (keeps PDF/HTML iframes decoupled from keystrokes!)
    const handleSearchChange = (immediateFrameSync: boolean): void => {
      this.originalSearchActiveIdx = 0;
      this.syncPdfOpenLinkHref(record);
      if (activeView === 'original' && (record.format === 'pdf' || record.format === 'html')) {
        this.updateDecoupledIframeSearch(lang, record, immediateFrameSync);
      } else {
        this.renderOriginalBodyContent(lang, record, activeView, false);
      }
    };

    searchInput.addEventListener('input', () => {
      this.originalSearchQuery = searchInput.value;
      handleSearchChange(false);
    });
    searchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && this.originalSearchQuery.trim()) {
        e.preventDefault();
        if (activeView === 'original' && record.format === 'pdf') {
          this.syncPdfIframeFragment(record);
        }
        this.stepOriginalSearchHit(e.shiftKey ? -1 : 1);
      } else if (e.key === 'Escape' && this.originalSearchQuery) {
        e.preventDefault();
        this.originalSearchQuery = '';
        searchInput.value = '';
        handleSearchChange(true);
      }
    });
    clearBtn.addEventListener('click', () => {
      this.originalSearchQuery = '';
      searchInput.value = '';
      handleSearchChange(true);
      searchInput.focus();
    });
    prevBtn.addEventListener('click', () => this.stepOriginalSearchHit(-1));
    nextBtn.addEventListener('click', () => this.stepOriginalSearchHit(1));

    // Initial body render
    this.renderOriginalBodyContent(lang, record, activeView, false);
    return pane;
  }

  private syncPdfOpenLinkHref(record: MaterialRecord): void {
    if (record.format !== 'pdf' || !this.origOpenLinkEl || !this.activeBlobUrl) return;
    const q = this.originalSearchQuery.trim();
    this.origOpenLinkEl.href = q
      ? `${this.activeBlobUrl}#search=${encodeURIComponent(q)}`
      : this.activeBlobUrl;
  }

  private syncPdfIframeFragment(record: MaterialRecord): void {
    if (record.format !== 'pdf' || !this.origFrameEl || !this.activeBlobUrl) return;
    const q = this.originalSearchQuery.trim();
    const targetSrc = q
      ? `${this.activeBlobUrl}#search=${encodeURIComponent(q)}`
      : this.activeBlobUrl;
    if (this.origFrameEl.src !== targetSrc) {
      this.origFrameEl.src = targetSrc;
    }
  }

  private updateDecoupledIframeSearch(
    lang: LangMode,
    record: MaterialRecord,
    immediate: boolean
  ): void {
    const q = this.originalSearchQuery.trim();
    if (this.origSnippetHostEl) {
      clearEl(this.origSnippetHostEl);
      if (record.format === 'pdf') {
        const pdfSearchCorpus = [
          record.rawText,
          ...(record.analysis.policy?.clauses ?? []).map((c) => `${c.clauseNo} ${c.title} ${c.body}`),
        ]
          .filter(Boolean)
          .join('\n');
        const snipRes = this.renderSearchSnippetPanel(
          lang,
          pdfSearchCorpus,
          q,
          pickUiText(
            lang,
            '按 Enter 在下方 PDF 定位，或点「新标签开原格式 PDF」用原生 Ctrl+F',
            'Press Enter to locate in PDF or open Native PDF for Ctrl+F'
          )
        );
        if (snipRes.element) this.origSnippetHostEl.appendChild(snipRes.element);
        this.originalSearchHitCount = snipRes.hitCount;
      } else if (record.format === 'html') {
        const snipRes = this.renderSearchSnippetPanel(
          lang,
          record.rawText,
          q,
          pickUiText(lang, '下方沙盒页面同步黄色高亮', 'Highlighted inside sandbox below')
        );
        if (snipRes.element) this.origSnippetHostEl.appendChild(snipRes.element);
        this.originalSearchHitCount = snipRes.hitCount;

        // Debounce sandboxed HTML srcdoc rebuild to avoid per-keystroke jank on large HTML files
        this.clearHtmlDebounce();
        const applyHtmlSrcdoc = (): void => {
          if (
            this.origFrameEl &&
            this.loadedPreviewForId === record.id &&
            this.loadedRawHtml !== null
          ) {
            const prepared = prepareSandboxedHtmlPreview(this.loadedRawHtml, this.originalSearchQuery.trim());
            this.origFrameEl.srcdoc = prepared.srcdoc;
            if (this.originalSearchHitCount === 0 && prepared.highlightCount > 0) {
              this.originalSearchHitCount = prepared.highlightCount;
              this.updateOrigSearchControls(lang);
            }
          }
        };
        if (immediate) {
          applyHtmlSrcdoc();
        } else {
          this.htmlDebounceTimer = window.setTimeout(applyHtmlSrcdoc, 220);
        }
      }
    }
    this.updateOrigSearchControls(lang);
  }

  private updateOrigSearchControls(lang: LangMode): void {
    const q = this.originalSearchQuery.trim();
    if (this.origClearBtnEl) {
      this.origClearBtnEl.hidden = q.length === 0;
    }
    if (this.origCountEl) {
      if (!q) {
        this.origCountEl.textContent = '';
        this.origCountEl.hidden = true;
      } else {
        this.origCountEl.hidden = false;
        if (this.originalSearchHitCount === 0) {
          this.origCountEl.textContent = pickUiText(lang, '0 处', '0');
          this.origCountEl.className = 'orig-search-count mono is-empty';
        } else {
          const cur = Math.min(this.originalSearchHitCount, this.originalSearchActiveIdx + 1);
          this.origCountEl.textContent = `${cur} / ${this.originalSearchHitCount}`;
          this.origCountEl.className = 'orig-search-count mono is-hit';
        }
      }
    }
    const disabled = !q || this.originalSearchHitCount === 0;
    if (this.origPrevBtnEl) this.origPrevBtnEl.disabled = disabled;
    if (this.origNextBtnEl) this.origNextBtnEl.disabled = disabled;
  }

  private applyActiveOrigSearchMark(scrollIntoView: boolean): void {
    if (!this.origBodyEl) return;
    const domHits = Array.from(
      this.origBodyEl.querySelectorAll<HTMLElement>('mark.doc-search-hit[data-hit-idx]')
    );
    const snippetHits = Array.from(
      this.origBodyEl.querySelectorAll<HTMLElement>('.orig-snippet-item[data-snippet-idx]')
    );
    const targets = snippetHits.length > 0 ? snippetHits : domHits;
    if (targets.length === 0) return;

    const clamped =
      ((this.originalSearchActiveIdx % targets.length) + targets.length) % targets.length;
    this.originalSearchActiveIdx = clamped;

    for (let i = 0; i < targets.length; i += 1) {
      targets[i].classList.toggle('active', i === clamped);
    }

    if (scrollIntoView) {
      targets[clamped].scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }

  private stepOriginalSearchHit(delta: number): void {
    if (this.originalSearchHitCount <= 0) return;
    this.originalSearchActiveIdx =
      (this.originalSearchActiveIdx + delta + this.originalSearchHitCount) %
      this.originalSearchHitCount;
    this.applyActiveOrigSearchMark(true);
    this.updateOrigSearchControls(this.store.getLang());
  }

  private renderNumberedTextViewer(text: string, query: string): { element: HTMLElement; hitCount: number } {
    const wrap = el('div', { className: 'orig-lines-viewer mono' });
    const lines = text.replace(/\r\n?/g, '\n').split('\n');
    let hitIdx = 0;

    for (let i = 0; i < lines.length; i += 1) {
      const row = el('div', { className: 'orig-line-row' });
      row.appendChild(el('span', { className: 'orig-line-num', text: String(i + 1) }));
      const codeEl = el('span', { className: 'orig-line-text' });
      const before = hitIdx;
      hitIdx = appendHighlightedText(codeEl, lines[i] || ' ', query, {
        markClass: 'doc-search-hit',
        startHitIndex: hitIdx,
      });
      if (query.trim() && hitIdx > before) {
        row.classList.add('has-hit');
      }
      row.appendChild(codeEl);
      wrap.appendChild(row);
    }
    return { element: wrap, hitCount: hitIdx };
  }

  private renderSearchSnippetPanel(
    lang: LangMode,
    searchableText: string,
    query: string,
    noteText: string
  ): { element: HTMLElement | null; hitCount: number } {
    const q = query.trim();
    if (!q) return { element: null, hitCount: 0 };

    const summary = findTextMatches(searchableText, q, 120);
    const box = el('div', {
      className: 'orig-snippets-box',
      attrs: { 'data-orig-snippets': 'true' },
    });
    const head = el('div', { className: 'control-row' });
    head.appendChild(
      el('strong', {
        className: 'orig-snippets-title',
        text: pickUiText(
          lang,
          `原文件文本索引命中 ${summary.totalCount} 处${summary.truncated ? '（显示前 120 处）' : ''}`,
          `${summary.totalCount} text matches${summary.truncated ? ' (showing first 120)' : ''}`
        ),
      })
    );
    head.appendChild(el('span', { className: 'search-hit-meta', text: noteText }));
    box.appendChild(head);

    if (summary.matches.length === 0) {
      box.appendChild(
        el('p', {
          className: 'search-hit-meta',
          text: pickUiText(
            lang,
            '未在提取文本中命中该词（如为扫描版 PDF，请点上方「新标签开原格式 PDF」阅读）。',
            'No match in extracted text (for scanned PDFs, open the native PDF viewer above).'
          ),
        })
      );
      return { element: box, hitCount: 0 };
    }

    const list = el('div', { className: 'orig-snippets-list' });
    summary.matches.forEach((m, idx) => {
      const item = el('button', {
        className: `orig-snippet-item${idx === this.originalSearchActiveIdx ? ' active' : ''}`,
        attrs: { type: 'button', 'data-snippet-idx': String(idx) },
      });
      item.appendChild(el('span', { className: 'orig-snippet-line mono', text: `L${m.lineNo}` }));
      const txt = el('span', { className: 'orig-snippet-text' });
      txt.appendChild(document.createTextNode(m.prefix));
      txt.appendChild(el('mark', { className: 'doc-search-hit', text: m.matched }));
      txt.appendChild(document.createTextNode(m.suffix));
      item.appendChild(txt);
      item.addEventListener('click', () => {
        this.originalSearchActiveIdx = idx;
        this.applyActiveOrigSearchMark(false);
        this.updateOrigSearchControls(lang);
      });
      list.appendChild(item);
    });
    box.appendChild(list);
    return { element: box, hitCount: summary.matches.length };
  }

  private renderOriginalBodyContent(
    lang: LangMode,
    record: MaterialRecord,
    activeView: OriginalViewMode,
    scrollToHit: boolean
  ): void {
    const host = this.origBodyEl;
    if (!host) return;
    clearEl(host);

    const q = this.originalSearchQuery.trim();
    const hasStructuredClauses =
      record.docType === 'policy' &&
      Boolean(record.analysis.policy?.clauses && record.analysis.policy.clauses.length > 0);

    // Waiting for cloud rawText hydration
    if (
      record.source === 'cloud' &&
      !record.rawTextLoaded &&
      (record.format === 'md' || record.format === 'txt' || record.format === 'docx') &&
      activeView !== 'clauses'
    ) {
      this.originalSearchHitCount = 0;
      this.updateOrigSearchControls(lang);
      if (this.failedDetailForId === record.id) {
        host.appendChild(
          el('div', {
            className: 'error-banner',
            text: pickUiText(lang, '云端正文加载失败，请检查网络或重试。', 'Failed to load full text from cloud.'),
          })
        );
        const retryDetailBtn = el('button', {
          className: 'btn btn-sm',
          text: pickUiText(lang, '重试加载正文', 'Retry Loading Text'),
          attrs: { type: 'button' },
        });
        retryDetailBtn.addEventListener('click', () => {
          this.failedDetailForId = null;
          this.rerender();
        });
        host.appendChild(retryDetailBtn);
        return;
      }
      host.appendChild(
        el('div', {
          className: 'info-banner',
          text: pickUiText(lang, '正在从云端加载正文内容……', 'Loading full document text from cloud...'),
        })
      );
      return;
    }

    // Mode A: Structured Anchored Clauses (with in-place <mark> search!)
    if (activeView === 'clauses' && hasStructuredClauses && record.analysis.policy?.clauses) {
      const rendered = renderPolicyClausesPane(lang, record.analysis.policy.clauses, q);
      host.appendChild(rendered.element);
      this.originalSearchHitCount = rendered.hitCount;
      this.updateOrigSearchControls(lang);
      this.applyActiveOrigSearchMark(scrollToHit);
      return;
    }

    // Mode B: Raw Source (line-numbered text / JSON with <mark> search)
    if (activeView === 'source') {
      const sourceText =
        record.format === 'json' && this.loadedJsonSource
          ? this.loadedJsonSource
          : record.rawText || record.fileName;
      const rendered = this.renderNumberedTextViewer(sourceText, q);
      host.appendChild(rendered.element);
      this.originalSearchHitCount = rendered.hitCount;
      this.updateOrigSearchControls(lang);
      this.applyActiveOrigSearchMark(scrollToHit);
      return;
    }

    // Mode C: Native / Original / Slide Deck Content View
    // C0. Legacy Binary (.doc / .ppt OLE2) Archive-Only Card (never render binary inline)
    if (
      record.format === 'doc' ||
      record.format === 'ppt' ||
      record.parseStatus === 'legacy_binary'
    ) {
      const box = el('div', {
        className: 'legacy-archive-card',
        attrs: { 'data-legacy-archive': 'true' },
      });
      box.appendChild(
        el('strong', {
          text: pickUiText(
            lang,
            `旧版 Office 二进制原件归档（.${record.format.toUpperCase()} / OLE2）`,
            `Legacy Office Binary Archive (.${record.format.toUpperCase()} / OLE2)`
          ),
        })
      );
      box.appendChild(
        el('p', {
          className: 'view-subtitle',
          text: pickUiText(
            lang,
            '为保证纯前端零依赖与安全隔离，系统不对旧版私有二进制做在线渲染或自动入索引。建议在 WPS / Microsoft Office / LibreOffice 中另存为 .docx / .pptx / .pdf 后重新导入以解锁正文拆解与文内检索；当前原件已安全保存，随时可下载查看。',
            'Legacy OLE2 binaries are stored as download-only archives without inline rendering or indexing. Convert to .docx / .pptx / .pdf in Office, WPS, or LibreOffice to unlock decomposition and search.'
          ),
        })
      );
      const dlBtn = el('button', {
        className: 'btn btn-primary btn-sm',
        text: pickUiText(lang, `下载原件 (${record.fileName})`, `Download Original (${record.fileName})`),
        attrs: { type: 'button', 'data-action': 'download-legacy-archive' },
      });
      dlBtn.addEventListener('click', () => void this.triggerDownload(record));
      box.appendChild(dlBtn);
      host.appendChild(box);
      this.originalSearchHitCount = 0;
      this.updateOrigSearchControls(lang);
      return;
    }

    // C1b. PPTX Slide Deck Content Reconstruction Reader
    if (record.format === 'pptx') {
      if (this.failedPreviewForId === record.id) {
        this.renderBinaryPreviewError(lang, host);
        if (record.rawText) {
          const sheet = el('div', { className: 'pptx-paper-sheet material-rendered-body' });
          const mdHtml = renderSafeMarkdown(record.rawText).html;
          const hl = highlightSafeHtml(mdHtml, q);
          sheet.innerHTML = hl.html;
          host.appendChild(sheet);
          this.originalSearchHitCount = hl.count;
          this.updateOrigSearchControls(lang);
          this.applyActiveOrigSearchMark(scrollToHit);
        } else {
          this.originalSearchHitCount = 0;
          this.updateOrigSearchControls(lang);
        }
        return;
      }

      if (this.loadedPreviewForId !== record.id && record.hasFileBlob) {
        if (this.loadingPreviewForId !== record.id) {
          void this.loadBinaryPreview(record);
        }
      }

      if (this.loadedPreviewForId === record.id && this.loadedPptxHtml) {
        const deck = el('div', {
          className: 'pptx-paper-sheet material-rendered-body',
          attrs: { 'data-pptx-sheet': 'true' },
        });
        const hl = highlightSafeHtml(this.loadedPptxHtml, q);
        deck.innerHTML = hl.html;
        host.appendChild(deck);
        this.originalSearchHitCount = hl.count;
        this.updateOrigSearchControls(lang);
        this.applyActiveOrigSearchMark(scrollToHit);
        return;
      }

      if (record.rawText) {
        const sheet = el('div', { className: 'pptx-paper-sheet material-rendered-body' });
        const mdHtml = renderSafeMarkdown(record.rawText).html;
        const hl = highlightSafeHtml(mdHtml, q);
        sheet.innerHTML = hl.html;
        host.appendChild(sheet);
        this.originalSearchHitCount = hl.count;
        this.updateOrigSearchControls(lang);
        this.applyActiveOrigSearchMark(scrollToHit);
        return;
      }

      host.appendChild(
        el('div', {
          className: 'info-banner',
          text: record.hasFileBlob
            ? pickUiText(lang, '正在构建 PPTX 幻灯片内容视图……', 'Building PPTX slide deck reader...')
            : pickUiText(lang, '原文件二进制数据不可用且无提取文本。', 'Original PPTX binary and extracted text unavailable.'),
        })
      );
      this.originalSearchHitCount = 0;
      this.updateOrigSearchControls(lang);
      return;
    }

    // C1. DOCX High-Fidelity Word A4 Paper Sheet
    if (record.format === 'docx') {
      if (this.failedPreviewForId === record.id) {
        this.renderBinaryPreviewError(lang, host);
        if (record.rawText) {
          const sheet = el('div', { className: 'docx-paper-sheet material-rendered-body' });
          const mdHtml = renderSafeMarkdown(record.rawText).html;
          const hl = highlightSafeHtml(mdHtml, q);
          sheet.innerHTML = hl.html;
          host.appendChild(sheet);
          this.originalSearchHitCount = hl.count;
          this.updateOrigSearchControls(lang);
          this.applyActiveOrigSearchMark(scrollToHit);
        } else {
          this.originalSearchHitCount = 0;
          this.updateOrigSearchControls(lang);
        }
        return;
      }

      if (this.loadedPreviewForId !== record.id && record.hasFileBlob) {
        if (this.loadingPreviewForId !== record.id) {
          void this.loadBinaryPreview(record);
        }
      }

      if (this.loadedPreviewForId === record.id && this.loadedDocxHtml) {
        const sheet = el('div', {
          className: 'docx-paper-sheet material-rendered-body',
          attrs: { 'data-docx-sheet': 'true' },
        });
        const hl = highlightSafeHtml(this.loadedDocxHtml, q);
        sheet.innerHTML = hl.html;
        host.appendChild(sheet);
        this.originalSearchHitCount = hl.count;
        this.updateOrigSearchControls(lang);
        this.applyActiveOrigSearchMark(scrollToHit);
        return;
      }

      // Graceful fallback while loading or if binary blob is absent
      if (record.rawText) {
        const sheet = el('div', { className: 'docx-paper-sheet material-rendered-body' });
        const mdHtml = renderSafeMarkdown(record.rawText).html;
        const hl = highlightSafeHtml(mdHtml, q);
        sheet.innerHTML = hl.html;
        host.appendChild(sheet);
        this.originalSearchHitCount = hl.count;
        this.updateOrigSearchControls(lang);
        this.applyActiveOrigSearchMark(scrollToHit);
        return;
      }

      host.appendChild(
        el('div', {
          className: 'info-banner',
          text: record.hasFileBlob
            ? pickUiText(lang, '正在解析 DOCX 原格式版式……', 'Rendering DOCX original sheet...')
            : pickUiText(lang, '原文件二进制数据不可用且无提取文本。', 'Original DOCX binary and extracted text unavailable.'),
        })
      );
      this.originalSearchHitCount = 0;
      this.updateOrigSearchControls(lang);
      return;
    }

    // C2. Markdown & Built-In Policy Original Document Sheet
    if (record.format === 'md') {
      const sheet = el('div', { className: 'material-rendered-body orig-md-sheet' });
      const mdHtml = renderSafeMarkdown(record.rawText || '').html;
      const hl = highlightSafeHtml(mdHtml, q);
      sheet.innerHTML = hl.html;
      host.appendChild(sheet);
      this.originalSearchHitCount = hl.count;
      this.updateOrigSearchControls(lang);
      this.applyActiveOrigSearchMark(scrollToHit);
      return;
    }

    // C3. JSON (.findeck.json) & Plain TXT Original View
    if (record.format === 'json' || record.format === 'txt') {
      if (
        record.format === 'json' &&
        record.hasFileBlob &&
        this.loadedPreviewForId !== record.id &&
        this.failedPreviewForId !== record.id &&
        this.loadingPreviewForId !== record.id
      ) {
        void this.loadBinaryPreview(record);
      }
      const displayText =
        record.format === 'json'
          ? formatPrettyJson(this.loadedJsonSource ?? record.rawText)
          : record.rawText || record.fileName;
      const rendered = this.renderNumberedTextViewer(displayText, q);
      host.appendChild(rendered.element);
      this.originalSearchHitCount = rendered.hitCount;
      this.updateOrigSearchControls(lang);
      this.applyActiveOrigSearchMark(scrollToHit);
      return;
    }

    // C4. HTML Sandboxed Original Preview (decoupled snippet host + persistent iframe)
    if (record.format === 'html') {
      if (this.failedPreviewForId === record.id) {
        this.renderBinaryPreviewError(lang, host);
        this.originalSearchHitCount = 0;
        this.updateOrigSearchControls(lang);
        return;
      }

      const snippetHost = el('div', { className: 'orig-snippet-host' });
      this.origSnippetHostEl = snippetHost;
      host.appendChild(snippetHost);

      host.appendChild(
        el('p', {
          className: 'search-hit-meta',
          text: pickUiText(
            lang,
            'HTML 原件在零脚本 + 零外链 CSP 安全沙盒（sandbox=""）内原样渲染，确保安全隔离。',
            'HTML rendered in a zero-script, zero-network CSP sandbox (sandbox="").'
          ),
        })
      );

      if (this.htmlTooLargeForId === record.id) {
        host.appendChild(
          el('div', {
            className: 'info-banner',
            text: pickUiText(
              lang,
              '该 HTML 文件超过 2 MB，为避免移动设备卡顿已停用内嵌预览，请点击上方「下载原件」查看。',
              'HTML exceeds 2 MB inline preview limit; please click Download above.'
            ),
          })
        );
        this.origFrameEl = null;
        this.updateDecoupledIframeSearch(lang, record, true);
        return;
      }

      const frame = el('iframe', {
        className: 'material-iframe-preview',
        attrs: {
          sandbox: '',
          referrerpolicy: 'no-referrer',
          title: record.title,
        },
      }) as HTMLIFrameElement;
      this.origFrameEl = frame;

      if (this.loadedPreviewForId === record.id && this.loadedRawHtml !== null) {
        frame.srcdoc = prepareSandboxedHtmlPreview(this.loadedRawHtml, q).srcdoc;
      } else {
        frame.srcdoc =
          '<!doctype html><html><head>' +
          SANDBOX_HTML_CSP +
          '</head><body style="font-family:sans-serif;color:#666;padding:12px;">Loading preview...</body></html>';
        if (this.loadingPreviewForId !== record.id) {
          void this.loadBinaryPreview(record);
        }
      }
      host.appendChild(frame);
      this.updateDecoupledIframeSearch(lang, record, true);
      return;
    }

    // C5. PDF Native Viewer (decoupled snippet host + persistent iframe that never reloads per keystroke!)
    if (record.format === 'pdf') {
      if (this.failedPreviewForId === record.id) {
        this.renderBinaryPreviewError(lang, host);
        this.originalSearchHitCount = 0;
        this.updateOrigSearchControls(lang);
        return;
      }

      const snippetHost = el('div', { className: 'orig-snippet-host' });
      this.origSnippetHostEl = snippetHost;
      host.appendChild(snippetHost);

      host.appendChild(
        el('p', {
          className: 'search-hit-meta',
          text: pickUiText(
            lang,
            'iOS Safari / 微信内置浏览器如仅显示首页，请点「下载原件」用系统阅读器打开',
            'On iOS Safari / WeChat WebView, use Download if inline PDF shows only page 1'
          ),
        })
      );

      if (this.loadedPreviewForId === record.id && this.activeBlobUrl) {
        const pdfSrc = q
          ? `${this.activeBlobUrl}#search=${encodeURIComponent(q)}`
          : this.activeBlobUrl;
        const pdfFrame = el('iframe', {
          className: 'material-iframe-preview pdf-preview-frame',
          attrs: { src: pdfSrc, title: record.title },
        }) as HTMLIFrameElement;
        this.origFrameEl = pdfFrame;
        host.appendChild(pdfFrame);
      } else {
        this.origFrameEl = null;
        host.appendChild(
          el('div', {
            className: 'info-banner',
            text: pickUiText(lang, '正在载入 PDF 原文件预览……', 'Loading PDF preview...'),
          })
        );
        if (this.loadingPreviewForId !== record.id) {
          void this.loadBinaryPreview(record);
        }
      }

      this.syncPdfOpenLinkHref(record);
      this.updateDecoupledIframeSearch(lang, record, true);
      return;
    }

    const fallback = this.renderNumberedTextViewer(record.rawText || record.fileName, q);
    host.appendChild(fallback.element);
    this.originalSearchHitCount = fallback.hitCount;
    this.updateOrigSearchControls(lang);
    this.applyActiveOrigSearchMark(scrollToHit);
  }

  private renderBinaryPreviewError(lang: LangMode, host: HTMLElement): void {
    const errBox = el('div', { className: 'error-banner' });
    errBox.appendChild(
      document.createTextNode(
        this.failedPreviewMessage ||
          pickUiText(lang, '原文件加载失败。', 'Failed to load original file preview.')
      )
    );
    host.appendChild(errBox);

    const retryBtn = el('button', {
      className: 'btn btn-sm',
      text: pickUiText(lang, '重试加载预览', 'Retry Preview'),
      attrs: { type: 'button' },
    });
    retryBtn.addEventListener('click', () => {
      this.failedPreviewForId = null;
      this.failedPreviewMessage = null;
      this.rerender();
    });
    host.appendChild(retryBtn);
  }

  private registerSessionBlobUrl(blob: Blob): string {
    const url = URL.createObjectURL(blob);
    this.openTabBlobUrls.push(url);
    // Keep session-lived URLs (FIFO cap 24; browser auto-reclaims all on page unload)
    while (this.openTabBlobUrls.length > 24) {
      const oldest = this.openTabBlobUrls.shift();
      if (oldest) URL.revokeObjectURL(oldest);
    }
    return url;
  }

  private deliverUrlToTab(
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

  private deliverBlobToTab(
    lang: LangMode,
    blob: Blob,
    preOpenedWin: Window | null,
    fragment = ''
  ): void {
    const url = this.registerSessionBlobUrl(blob);
    this.deliverUrlToTab(lang, url, preOpenedWin, fragment);
  }

  /**
   * Opens the document in its original / highest-fidelity native format safely:
   * - Synchronously acquires a blank tab inside the user click gesture before async byte loading (prevents Safari/iOS popup blocking)
   * - PDF: native browser PDF tab (with #search= if active)
   * - HTML: strict zero-XSS fullscreen sandboxed modal (never runs untrusted scripts on host origin)
   * - DOCX: zero-script CSP-locked standalone A4 Word sheet in new tab (plus Download .docx for Word/WPS)
   * - MD / Built-in Policy: zero-script CSP-locked standalone rendered document in new tab
   * - TXT / JSON: native browser text/plain or application/json tab
   */
  private async openOriginalInNativeFormat(lang: LangMode, record: MaterialRecord): Promise<void> {
    if (record.format === 'doc' || record.format === 'ppt' || record.parseStatus === 'legacy_binary') {
      await this.triggerDownload(record);
      return;
    }

    if (record.format === 'html') {
      this.clearHtmlDebounce();
      this.originalViewMode = 'original';
      this.originalViewUserChosen = true;
      this.fullscreenOriginal = true;
      this.focusModalOnOpen = true;
      this.rerender();
      return;
    }

    // Synchronous popup allocation inside user click gesture (prevents Safari/iOS/Firefox popup blockers)
    let preWin: Window | null = null;
    try {
      preWin = window.open('', '_blank');
      if (preWin) {
        preWin.opener = null;
      }
    } catch {
      preWin = null;
    }

    try {
      if (record.format === 'pdf') {
        const frag = this.originalSearchQuery.trim()
          ? `#search=${encodeURIComponent(this.originalSearchQuery.trim())}`
          : '';
        if (this.loadedPreviewForId === record.id && this.activeBlobUrl) {
          const sharedUrl = this.promoteActiveBlobForTab()!;
          this.deliverUrlToTab(lang, sharedUrl, preWin, frag);
          return;
        }
        const payload = await this.store.getMaterialFileBytes(record.id);
        if (!payload) throw new Error('未找到 PDF 原文件数据。');
        const copy = new Uint8Array(payload.bytes.byteLength);
        copy.set(payload.bytes);
        this.deliverBlobToTab(lang, new Blob([copy.buffer], { type: 'application/pdf' }), preWin, frag);
        return;
      }

      if (record.format === 'txt') {
        const payload = record.hasFileBlob ? await this.store.getMaterialFileBytes(record.id) : null;
        const text = payload ? decodeUtf8Bytes(payload.bytes) : record.rawText;
        this.deliverBlobToTab(lang, new Blob([text], { type: 'text/plain;charset=utf-8' }), preWin);
        return;
      }

      if (record.format === 'json') {
        const payload = record.hasFileBlob ? await this.store.getMaterialFileBytes(record.id) : null;
        const text = payload ? formatPrettyJson(decodeUtf8Bytes(payload.bytes)) : formatPrettyJson(record.rawText);
        this.deliverBlobToTab(lang, new Blob([text], { type: 'application/json;charset=utf-8' }), preWin);
        return;
      }

      if (record.format === 'pptx') {
        let pptxHtml = this.loadedPreviewForId === record.id ? this.loadedPptxHtml : null;
        if (!pptxHtml && record.hasFileBlob) {
          const payload = await this.store.getMaterialFileBytes(record.id);
          if (payload) {
            const rendered = await renderRichPptxHtml(payload.bytes, browserInflate);
            if (rendered.html) pptxHtml = rendered.html;
          }
        }
        const bodyHtml = pptxHtml || renderSafeMarkdown(record.rawText || '').html;
        const standalone = buildStandaloneOriginalHtml({
          title: record.title,
          fileName: record.fileName,
          formatLabel: 'PPTX · SLIDE DECK',
          bodyHtml,
        });
        this.deliverBlobToTab(lang, new Blob([standalone], { type: 'text/html;charset=utf-8' }), preWin);
        return;
      }

      if (record.format === 'docx') {
        let docxHtml = this.loadedPreviewForId === record.id ? this.loadedDocxHtml : null;
        if (!docxHtml && record.hasFileBlob) {
          const payload = await this.store.getMaterialFileBytes(record.id);
          if (payload) {
            const rendered = await renderRichDocxHtml(payload.bytes, browserInflate);
            if (rendered.html) docxHtml = rendered.html;
          }
        }
        const bodyHtml = docxHtml || renderSafeMarkdown(record.rawText || '').html;
        const standalone = buildStandaloneOriginalHtml({
          title: record.title,
          fileName: record.fileName,
          formatLabel: 'DOCX · WORD ORIGINAL',
          bodyHtml,
          isDocxSheet: true,
        });
        this.deliverBlobToTab(lang, new Blob([standalone], { type: 'text/html;charset=utf-8' }), preWin);
        return;
      }

      // MD / Built-in Policy standalone zero-script rendered document
      const mdHtml = renderSafeMarkdown(record.rawText || '').html;
      const standalone = buildStandaloneOriginalHtml({
        title: record.title,
        fileName: record.fileName,
        formatLabel: 'MARKDOWN ORIGINAL',
        bodyHtml: mdHtml,
      });
      this.deliverBlobToTab(lang, new Blob([standalone], { type: 'text/html;charset=utf-8' }), preWin);
    } catch (err) {
      if (preWin && !preWin.closed) {
        try {
          preWin.close();
        } catch {
          // ignore
        }
      }
      this.statusNotice = {
        kind: 'error',
        text: err instanceof Error ? err.message : pickUiText(lang, '打开原格式失败。', 'Failed to open original format.'),
      };
      this.rerender();
    }
  }

  private async loadBinaryPreview(record: MaterialRecord): Promise<void> {
    const seq = ++this.previewSeq;
    this.loadingPreviewForId = record.id;
    this.failedPreviewForId = null;
    this.failedPreviewMessage = null;

    try {
      const payload = await this.store.getMaterialFileBytes(record.id);
      if (seq !== this.previewSeq || this.lastRenderedRecordId !== record.id) {
        return;
      }
      if (!payload) {
        this.failedPreviewForId = record.id;
        this.failedPreviewMessage = '未找到原文件二进制数据。 / Original binary not found.';
        return;
      }

      if (record.format === 'html') {
        if (payload.bytes.byteLength > MAX_INLINE_HTML_PREVIEW_BYTES) {
          this.htmlTooLargeForId = record.id;
          this.loadedPreviewForId = record.id;
        } else {
          this.loadedRawHtml = decodeUtf8Bytes(payload.bytes);
          this.loadedPreviewForId = record.id;
        }
      } else if (record.format === 'pdf') {
        this.revokeBlobUrl();
        const copy = new Uint8Array(payload.bytes.byteLength);
        copy.set(payload.bytes);
        const blob = new Blob([copy.buffer], { type: 'application/pdf' });
        this.activeBlobUrl = URL.createObjectURL(blob);
        this.loadedPreviewForId = record.id;
      } else if (record.format === 'docx') {
        const rendered = await renderRichDocxHtml(payload.bytes, browserInflate);
        if (seq !== this.previewSeq || this.lastRenderedRecordId !== record.id) return;
        this.loadedDocxHtml = rendered.html || null;
        this.loadedPreviewForId = record.id;
      } else if (record.format === 'pptx') {
        const rendered = await renderRichPptxHtml(payload.bytes, browserInflate);
        if (seq !== this.previewSeq || this.lastRenderedRecordId !== record.id) return;
        this.loadedPptxHtml = rendered.html || null;
        this.loadedPreviewForId = record.id;
      } else if (record.format === 'json') {
        this.loadedJsonSource = decodeUtf8Bytes(payload.bytes);
        this.loadedPreviewForId = record.id;
      }
    } catch (err) {
      if (seq !== this.previewSeq || this.lastRenderedRecordId !== record.id) {
        return;
      }
      this.failedPreviewForId = record.id;
      this.failedPreviewMessage = err instanceof Error ? err.message : '载入原文件预览失败。';
    } finally {
      if (this.loadingPreviewForId === record.id) {
        this.loadingPreviewForId = null;
      }
      if (seq === this.previewSeq && this.lastRenderedRecordId === record.id) {
        this.rerender();
      }
    }
  }

  private async triggerDownload(record: MaterialRecord): Promise<void> {
    try {
      const payload = await this.store.getMaterialFileBytes(record.id);
      if (!payload) {
        this.statusNotice = {
          kind: 'error',
          text: '未找到原文件二进制数据。 / Original file blob not found.',
        };
        this.rerender();
        return;
      }
      const copy = new Uint8Array(payload.bytes.byteLength);
      copy.set(payload.bytes);
      const blob = new Blob([copy.buffer], { type: 'application/octet-stream' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = payload.fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 45_000);
    } catch (err) {
      this.statusNotice = {
        kind: 'error',
        text: err instanceof Error ? err.message : '下载原文件失败。',
      };
      this.rerender();
    }
  }
}
