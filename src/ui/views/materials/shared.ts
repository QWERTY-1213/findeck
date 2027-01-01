import type { ParsedFrontmatter } from '../../../core/documentPack';
import type { ParsedMaterialResult } from '../../../core/fileParsers';
import type { MaterialsDirSortMode } from '../../../core/materialsDirectory';
import { loadSamplePolicyPackJson } from '../../../data/builtinCatalogIndex';
import type {
  CatalogSectionId,
  DocumentType,
  MaterialAnalysis,
  MaterialModuleTag,
  MaterialRecord,
  MaterialTranslationPack,
  MaterialVisibility,
} from '../../../data/materialsTypes';
import { MODULES } from '../../../data/modules';
import type { LangMode } from '../../../data/types';
import { pickLangText, pickUiText, triggerBlobDownload } from '../../dom';
import type { AppStore, OriginalViewMode, ReaderLayoutMode } from '../../store';
import type { PolicyInteractiveState } from '../PolicyPanels';

export const MAX_INLINE_HTML_PREVIEW_BYTES = 2 * 1024 * 1024;

export interface UploadDraftState {
  isAgentPack: boolean;
  isCoursePack?: boolean;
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

export interface CloudFormDraft {
  supabaseUrl: string;
  functionName: string;
  supabaseAnonKey: string;
  adminToken: string;
}

export interface InlineEditDraft {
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

export function formatTimestamp(ts: number, lang: LangMode = 'zh'): string {
  try {
    return new Date(ts).toLocaleString(lang === 'en' ? 'en-US' : 'zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function getDocTypeLabel(docType: DocumentType, lang: LangMode): string {
  if (docType === 'course') return pickUiText(lang, '学科课件', 'Course');
  if (docType === 'policy') return pickUiText(lang, '规章制度', 'Policy');
  return pickUiText(lang, '通用资料', 'General');
}

export function getModuleTagLabel(tag: MaterialModuleTag, lang: LangMode): string {
  if (tag === 'general') {
    return pickLangText(lang, '跨模块 / 通用', 'General');
  }
  const mod = MODULES.find((m) => m.id === tag);
  if (!mod) return tag.toUpperCase();
  return `${mod.code} · ${pickLangText(lang, mod.titleZh, mod.titleEn)}`;
}

export async function downloadSamplePackFile(lang: LangMode = 'zh'): Promise<void> {
  const json = await loadSamplePolicyPackJson(lang);
  const fileName =
    lang === 'en' ? 'lab-safety-demo-en.findeck.json' : 'lab-safety-demo.findeck.json';
  triggerBlobDownload(json, 'application/octet-stream', fileName, 30_000);
}

export async function downloadSampleCoursePackFile(): Promise<void> {
  const mod = await import('../../../data/coursePackTemplates');
  triggerBlobDownload(
    mod.SAMPLE_COURSE_PACK_V2_JSON,
    'application/octet-stream',
    'micro-economics-demo.findeck.json',
    30_000
  );
}

export async function copyCoursePackPromptToClipboard(
  lang: LangMode = 'zh',
  rawNotesExcerpt?: string
): Promise<{ ok: boolean; promptText: string }> {
  const mod = await import('../../../data/coursePackTemplates');
  const promptText = mod.buildCoursePackAiPrompt(lang, rawNotesExcerpt);
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(promptText);
      return { ok: true, promptText };
    }
  } catch {
    // Fall through to execCommand fallback
  }
  try {
    if (typeof document !== 'undefined') {
      const ta = document.createElement('textarea');
      ta.value = promptText;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const copied = document.execCommand('copy');
      document.body.removeChild(ta);
      return { ok: copied, promptText };
    }
  } catch {
    // ignore
  }
  return { ok: false, promptText };
}

export interface MaterialsViewHost {
  readonly store: AppStore;
  readerMode: ReaderLayoutMode;
  readerModeUserChosen: boolean;
  originalViewMode: OriginalViewMode;
  originalViewUserChosen: boolean;
  originalSearchQuery: string;
  originalSearchActiveIdx: number;
  originalSearchHitCount: number;
  fullscreenOriginal: boolean;
  showUploadPanel: boolean;
  showPasteJsonBox: boolean;
  pasteJsonText: string;
  showCloudPanel: boolean;
  showPasscodePanel: boolean;
  passcodeBusy: boolean;
  passcodeOpSeq: number;
  passcodeDraft: string | null;
  passcodeReveal: boolean;
  presetCatalogSection: CatalogSectionId | null;
  presetCatalogGroup: string | null;
  confirmDeleteId: string | null;
  draft: UploadDraftState | null;
  cloudFormDraft: CloudFormDraft | null;
  editDraft: InlineEditDraft | null;
  statusNotice: { kind: 'info' | 'error'; text: string; actionHref?: string; actionLabel?: string } | null;
  busy: boolean;
  aiAnalyzing: boolean;
  flippedDraftCards: Set<string>;
  coursePackAnswers: Map<string, number>;
  policyUiState: PolicyInteractiveState;
  lastContainer: HTMLElement | null;
  lastRenderedRecordId: string | null;
  pendingAnchorJump: string | null;
  activeBlobUrl: string | null;
  openTabBlobUrls: string[];
  loadedPreviewForId: string | null;
  loadedRawHtml: string | null;
  loadedDocxHtml: string | null;
  loadedPptxHtml: string | null;
  loadedJsonSource: string | null;
  htmlTooLargeForId: string | null;
  loadingPreviewForId: string | null;
  failedPreviewForId: string | null;
  failedPreviewMessage: string | null;
  loadingDetailForId: string | null;
  failedDetailForId: string | null;
  previewSeq: number;
  fileParseSeq: number;
  prepareHtmlPreviewFn: ((rawHtml: string, searchQuery?: string) => { srcdoc: string; highlightCount: number }) | null;
  origBodyEl: HTMLElement | null;
  origSnippetHostEl: HTMLElement | null;
  origFrameEl: HTMLIFrameElement | null;
  origOpenLinkEl: HTMLAnchorElement | null;
  origCountEl: HTMLElement | null;
  origPrevBtnEl: HTMLButtonElement | null;
  origNextBtnEl: HTMLButtonElement | null;
  origClearBtnEl: HTMLButtonElement | null;
  htmlDebounceTimer: number | null;
  keydownHandler: ((e: KeyboardEvent) => void) | null;
  restoreFocusAfterModal: boolean;
  focusModalOnOpen: boolean;

  // Directory tree browser, search & collapse/expand state
  dirQuery: string;
  dirSortMode: MaterialsDirSortMode;
  dirPanelCollapsed: boolean;
  dirExpandedFolders: Set<string>;
  dirCollapsedFolders: Set<string>;
  dirSearchCollapsedFolders: Set<string>;
  dirLastNormalizedQuery: string;
  dirDownloadingIds: Set<string>;
  dirHydratingSearch: boolean;
  dirHydrateSeq: number;
  dirHydrateFailedIds: Set<string>;
  dirDebounceTimer: number | null;
  dirPanelEl: HTMLElement | null;
  dirTreeHostEl: HTMLElement | null;
  dirCollapsedBarEl: HTMLElement | null;
  dirPanelToggleBtnEl: HTMLButtonElement | null;
  dirCountEl: HTMLElement | null;
  dirClearBtnEl: HTMLButtonElement | null;
  dirToggleAllBtnEl: HTMLButtonElement | null;
  dirRenderedItems: readonly MaterialRecord[];
  dirRenderedSelectedId: string;
  dirRenderedLang: LangMode;

  clearHtmlDebounce(): void;
  clearDirDebounce(): void;
  detachFullscreenEsc(): void;
  attachFullscreenEsc(): void;
  revokeBlobUrl(): void;
  promoteActiveBlobForTab(): string | null;
  resetRecordTransientState(): void;
  getEffectiveOriginalViewMode(record: MaterialRecord): OriginalViewMode;
  rerender(): void;
  jumpToOriginalAnchor(anchorId: string): void;
  registerSessionBlobUrl(blob: Blob): string;
  deliverUrlToTab(lang: LangMode, url: string, preOpenedWin: Window | null, fragment?: string): void;
  deliverBlobToTab(lang: LangMode, blob: Blob, preOpenedWin: Window | null, fragment?: string): void;
  openOriginalInNativeFormat(lang: LangMode, record: MaterialRecord): Promise<void>;
  loadBinaryPreview(record: MaterialRecord): Promise<void>;
  triggerDownload(record: MaterialRecord): Promise<void>;
  getActiveTranslationPack(lang: LangMode, record: MaterialRecord): MaterialTranslationPack | null;
  invalidateLiveTranslation(recordId: string): void;
  renderOriginalPane(lang: LangMode, record: MaterialRecord, isFullscreen: boolean): HTMLElement;
}
