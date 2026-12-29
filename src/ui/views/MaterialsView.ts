import { browserInflate } from '../../adapters/inflate';
import {
  MAX_MATERIAL_SIZE_BYTES,
  parseMaterialBytes,
  type ParsedMaterialResult,
} from '../../core/fileParsers';
import { renderSafeMarkdown } from '../../core/markdown';
import { analyzeMaterialContent } from '../../core/materialsAnalyzer';
import {
  type MaterialAnalysis,
  type MaterialFormat,
  type MaterialModuleTag,
  type MaterialRecord,
  type MaterialVisibility,
  MIN_PASSCODE_LENGTH,
} from '../../data/materialsTypes';
import { MODULES } from '../../data/modules';
import type { LangMode } from '../../data/types';
import { clearEl, el, pickLangText } from '../dom';
import type { AppStore } from '../store';

type ReaderMode = 'split' | 'analysis' | 'original';

const MAX_INLINE_HTML_PREVIEW_BYTES = 2 * 1024 * 1024;
const SANDBOX_HTML_CSP =
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:; base-uri \'none\'; form-action \'none\';">';

interface UploadDraftState {
  parsed: ParsedMaterialResult;
  bytes: Uint8Array;
  title: string;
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

function getModuleTagLabel(tag: MaterialModuleTag, lang: LangMode): string {
  if (tag === 'general') {
    return pickLangText(lang, '通用资料', 'General');
  }
  const mod = MODULES.find((m) => m.id === tag);
  if (!mod) return tag.toUpperCase();
  return `${mod.code} · ${pickLangText(lang, mod.titleZh, mod.titleEn)}`;
}

function injectSandboxCspIntoHtml(rawHtml: string): string {
  // Strip leading comments so `<head>` inside a comment cannot hijack CSP placement
  const withoutLeadingComments = rawHtml.replace(/^(?:\s|<!--[\s\S]*?-->)+/, '');
  const headMatch = /<head\b[^>]*>/i.exec(withoutLeadingComments);
  if (headMatch) {
    const idx = headMatch.index + headMatch[0].length;
    return `${withoutLeadingComments.slice(0, idx)}${SANDBOX_HTML_CSP}${withoutLeadingComments.slice(idx)}`;
  }
  return `<!doctype html><html><head><meta charset="utf-8">${SANDBOX_HTML_CSP}</head><body>${rawHtml}</body></html>`;
}

export class MaterialsView {
  private readerMode: ReaderMode = 'split';
  private showMarkdownSource = false;
  private showUploadPanel = false;
  private showCloudPanel = false;
  private showPasscodePanel = false;
  private confirmDeleteId: string | null = null;
  private draft: UploadDraftState | null = null;
  private cloudFormDraft: CloudFormDraft | null = null;
  private editDraft: InlineEditDraft | null = null;
  private statusNotice: { kind: 'info' | 'error'; text: string } | null = null;
  private busy = false;
  private flippedDraftCards = new Set<string>();

  // Monotonic async guards & resource tracking
  private activeBlobUrl: string | null = null;
  private loadedPreviewForId: string | null = null;
  private loadingPreviewForId: string | null = null;
  private failedPreviewForId: string | null = null;
  private failedPreviewMessage: string | null = null;
  private loadedHtmlSource: string | null = null;
  private htmlTooLargeForId: string | null = null;
  private loadingDetailForId: string | null = null;
  private failedDetailForId: string | null = null;
  private lastRenderedRecordId: string | null = null;
  private previewSeq = 0;
  private fileParseSeq = 0;
  private pendingAnchorJump: string | null = null;
  private lastContainer: HTMLElement | null = null;

  constructor(private readonly store: AppStore) {}

  dispose(): void {
    this.previewSeq += 1;
    this.revokeBlobUrl();
    this.loadedPreviewForId = null;
    this.loadingPreviewForId = null;
    this.failedPreviewForId = null;
    this.failedPreviewMessage = null;
    this.loadedHtmlSource = null;
    this.htmlTooLargeForId = null;
    this.loadingDetailForId = null;
    this.confirmDeleteId = null;
  }

  private revokeBlobUrl(): void {
    if (this.activeBlobUrl) {
      URL.revokeObjectURL(this.activeBlobUrl);
      this.activeBlobUrl = null;
    }
  }

  private resetRecordTransientState(): void {
    this.previewSeq += 1;
    this.revokeBlobUrl();
    this.loadedPreviewForId = null;
    this.loadingPreviewForId = null;
    this.failedPreviewForId = null;
    this.failedPreviewMessage = null;
    this.loadedHtmlSource = null;
    this.htmlTooLargeForId = null;
    this.loadingDetailForId = null;
    this.failedDetailForId = null;
    this.confirmDeleteId = null;
    this.editDraft = null;
  }

  private rerender(): void {
    if (this.lastContainer) {
      this.render(this.lastContainer);
    }
  }

  render(container: HTMLElement): void {
    this.lastContainer = container;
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
        text: pickLangText(lang, '资料库与智能结构分析', 'Materials & Structured Analysis'),
      })
    );
    titleWrap.appendChild(
      el('p', {
        className: 'view-subtitle',
        text: pickLangText(
          lang,
          '支持 .md / .pdf / .docx / .html / .txt 上传：同步呈现原文件在线预览与零费用结构化提炼，接入 Supabase 后多端手机实时可见',
          'Upload .md / .pdf / .docx / .html / .txt: inspect original files alongside deterministic structured analysis, with optional Supabase cloud sync'
        ),
      })
    );
    header.appendChild(titleWrap);

    const actionBar = el('div', { className: 'materials-action-bar' });

    const modeBadge = el('span', {
      className: `mode-badge ${matState.mode === 'cloud' ? 'mode-cloud' : 'mode-local'}`,
      text:
        matState.mode === 'cloud'
          ? `☁ ${pickLangText(lang, '云端同步模式', 'Cloud Sync')}`
          : `💾 ${pickLangText(lang, '本地离线模式', 'Local IndexedDB')}`,
      attrs: { 'data-materials-mode': matState.mode },
    });
    actionBar.appendChild(modeBadge);

    const passcodeBtn = el('button', {
      className: `btn btn-sm${matState.activePasscode ? ' btn-quant' : ''}`,
      text: matState.activePasscode
        ? `🔓 ${pickLangText(lang, '已输入口令', 'Passcode Active')}`
        : `🔒 ${pickLangText(lang, '口令解锁', 'Unlock Passcode')}`,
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
      text: `☁ ${pickLangText(lang, '云端配置', 'Cloud Setup')}`,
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

    const uploadBtn = el('button', {
      className: 'btn btn-sm btn-primary',
      text: this.showUploadPanel
        ? pickLangText(lang, '收起上传台', 'Close Uploader')
        : `⬆ ${pickLangText(lang, '上传原材料', 'Upload Material')}`,
      attrs: { type: 'button', 'data-action': 'toggle-upload-panel' },
    });
    uploadBtn.addEventListener('click', () => {
      this.showUploadPanel = !this.showUploadPanel;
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
      container.appendChild(
        el('div', {
          className: this.statusNotice.kind === 'error' ? 'error-banner' : 'info-banner',
          text: this.statusNotice.text,
        })
      );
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

    // Filters
    const filterWrap = el('div', { className: 'filter-strip' });
    const modOptions: Array<{ key: MaterialModuleTag | 'all'; label: string }> = [
      { key: 'all', label: pickLangText(lang, '全部模块', 'All Modules') },
      ...MODULES.map((m) => ({ key: m.id as MaterialModuleTag, label: m.code })),
      { key: 'general', label: pickLangText(lang, '通用', 'General') },
    ];
    for (const opt of modOptions) {
      const pill = el('button', {
        className: `pill-btn${ui.materialsModFilter === opt.key ? ' active' : ''}`,
        text: opt.label,
        attrs: { type: 'button', 'data-mat-mod': opt.key },
      });
      pill.addEventListener('click', () => {
        this.store.setMaterialsFilter(opt.key, ui.materialsFormatFilter);
      });
      filterWrap.appendChild(pill);
    }

    const fmtOptions: Array<{ key: MaterialFormat | 'all'; label: string }> = [
      { key: 'all', label: pickLangText(lang, '全部格式', 'All Formats') },
      { key: 'md', label: 'MD' },
      { key: 'pdf', label: 'PDF' },
      { key: 'docx', label: 'DOCX' },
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
        this.store.setMaterialsFilter(ui.materialsModFilter, fmt.key);
      });
      filterWrap.appendChild(pill);
    }
    container.appendChild(filterWrap);

    const filtered = matState.items.filter((item) => {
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
          text: pickLangText(lang, '正在同步资料库……', 'Loading materials...'),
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

    // Automatically reset transient preview/editor state whenever selected record changes
    if (this.lastRenderedRecordId !== selected.id) {
      this.lastRenderedRecordId = selected.id;
      this.resetRecordTransientState();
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

    if (this.pendingAnchorJump) {
      const targetId = this.pendingAnchorJump;
      this.pendingAnchorJump = null;
      const target = document.getElementById(targetId);
      target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  private renderEmptyState(lang: LangMode, mode: 'cloud' | 'local'): HTMLElement {
    const card = el('div', { className: 'card materials-empty' });
    card.appendChild(
      el('h3', {
        className: 'kp-title',
        text: pickLangText(lang, '暂无已收录的资料文件', 'No study materials uploaded yet'),
      })
    );
    card.appendChild(
      el('p', {
        className: 'view-subtitle',
        text:
          mode === 'cloud'
            ? pickLangText(
                lang,
                '当前已连接云端：若寻找私密资料请点击上方「口令解锁」；作者可点击「上传原材料」直接发布给所有手机端查看。',
                'Connected to cloud backend: enter a passcode to unlock private decks, or upload a material as author.'
              )
            : pickLangText(
                lang,
                '点击上方「上传原材料」体验 .md / .pdf / .docx / .html 即时解析与原件预览；配置 Supabase 后可实现一处上传、所有手机端实时同步查看。',
                'Click "Upload Material" to parse .md / .pdf / .docx / .html locally, or open "Cloud Setup" to connect Supabase for multi-device sharing.'
              ),
      })
    );
    const cta = el('button', {
      className: 'btn btn-primary',
      text: `⬆ ${pickLangText(lang, '上传第一份资料', 'Upload First Material')}`,
      attrs: { type: 'button' },
    });
    cta.addEventListener('click', () => {
      this.showUploadPanel = true;
      this.rerender();
    });
    card.appendChild(cta);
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
          '输入作者私下授予的访问口令（至少 8 位）即可查看对应受限资料；口令仅驻留当前页面内存，刷新或关闭即清空。',
          'Enter an access passcode shared by the author (min 8 chars). Kept strictly in page memory only.'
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
          : pickLangText(lang, '已清除访问口令，仅显示公开资料。', 'Passcode cleared; showing public materials only.'),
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
          '填写 Supabase Project URL 与 Public Anon Key 后，即可启用多端同步（作者上传 → 任何手机实时查看）。详细 3 分钟部署步骤见仓库 docs/CLOUD_SETUP.md。',
          'Connect a Supabase project (URL + Public Anon Key) to sync materials across phones in real time. See docs/CLOUD_SETUP.md for the 3-minute setup.'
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
          '作者管理口令 Admin Token（仅驻留页面内存，绝不写入本地存储，仅在连接验证成功后生效）',
          'Author Admin Token (memory-only, applied only after endpoint verification)'
        ),
      })
    );
    const adminInput = el('input', {
      className: 'field-input',
      attrs: {
        type: 'password',
        value: formState.adminToken,
        placeholder: pickLangText(lang, '对应 Supabase Secrets 中的 FINDECK_ADMIN_SECRET', 'Matches FINDECK_ADMIN_SECRET in Supabase'),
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
          text: pickLangText(lang, '已清除会话口令并切换回浏览器本地 IndexedDB 模式。', 'Cleared session credentials and switched back to Local IndexedDB.'),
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
    card.appendChild(
      el('h3', {
        className: 'kp-title',
        text: pickLangText(
          lang,
          '上传原材料并预览自动结构化分析（发布前可手改）',
          'Upload Material & Review Auto-Analysis Before Publishing'
        ),
      })
    );

    const dropzone = el('label', {
      className: 'materials-dropzone',
      attrs: { 'data-dropzone': 'materials' },
    });
    const fileInput = el('input', {
      className: 'sr-only-input',
      attrs: {
        type: 'file',
        accept: '.md,.markdown,.pdf,.docx,.html,.htm,.txt',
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
        const parsed = await parseMaterialBytes(
          file.name,
          file.type || '',
          bytes,
          browserInflate
        );
        if (seq !== this.fileParseSeq) return;
        const analysis = analyzeMaterialContent({
          fileName: parsed.cleanFileName,
          format: parsed.format,
          text: parsed.rawText,
          headings: parsed.headings,
          warning: parsed.warning,
        });
        this.draft = {
          parsed,
          bytes,
          title: parsed.titleGuess,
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
            `已自动解析《${parsed.cleanFileName}》（提取 ${analysis.outline.length} 个目录节点、${analysis.keyPoints.length} 条要点、${analysis.formulas.length} 条公式），核对微调后点击确认发布。`,
            `Parsed "${parsed.cleanFileName}" (${analysis.outline.length} headings, ${analysis.keyPoints.length} takeaways, ${analysis.formulas.length} formulas). Review and publish below.`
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
    dropzone.appendChild(
      el('strong', {
        text: this.draft
          ? `📄 ${this.draft.parsed.cleanFileName} (${formatFileSize(this.draft.bytes.byteLength)})`
          : pickLangText(
              lang,
              '点击选择或拖拽文件到此处（支持 .md / .pdf / .docx / .html / .txt，最大 15 MB）',
              'Click or drop a file here (.md / .pdf / .docx / .html / .txt, max 15 MB)'
            ),
      })
    );
    dropzone.appendChild(
      el('span', {
        className: 'search-hit-meta',
        text: pickLangText(
          lang,
          '零费用纯本地解析，发布前绝不自动上传；私密课件请务必设为「口令私密」',
          'Parsed locally at zero cost before upload; set private materials to Passcode-Protected'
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

    const modGroup = el('div', { className: 'field-group' });
    modGroup.appendChild(el('label', { className: 'field-label', text: pickLangText(lang, '归属模块', 'Module') }));
    const modSelect = el('select', { className: 'field-select' }) as HTMLSelectElement;
    const modChoices: Array<{ value: MaterialModuleTag; label: string }> = [
      { value: 'general', label: pickLangText(lang, '通用 / 跨模块资料', 'General / Cross-Module') },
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
      // Keep locally on draft so typing NEVER triggers full App rerender / focus loss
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
        text: pickLangText(lang, '核心摘要（已自动生成，发布前可手动润色）', 'Executive Summary (editable)'),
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
        text: pickLangText(lang, '核心要点（每行一条，可删改增补）', 'Key Takeaways (one per line)'),
      })
    );
    const kpArea = el('textarea', {
      className: 'field-textarea',
      attrs: { rows: '4' },
    }) as HTMLTextAreaElement;
    kpArea.value = d.analysis.keyPoints.join('\n');
    kpArea.addEventListener('input', () => {
      const lines = kpArea.value
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      d.analysis = { ...d.analysis, keyPoints: lines };
    });
    kpGroup.appendChild(kpArea);
    formGrid.appendChild(kpGroup);

    const pitGroup = el('div', { className: 'field-group' });
    pitGroup.appendChild(
      el('label', {
        className: 'field-label',
        text: pickLangText(lang, '考场易错与避坑提示（每行一条）', 'Exam Pitfalls (one per line)'),
      })
    );
    const pitArea = el('textarea', {
      className: 'field-textarea',
      attrs: { rows: '4' },
    }) as HTMLTextAreaElement;
    pitArea.value = d.analysis.pitfalls.join('\n');
    pitArea.addEventListener('input', () => {
      const lines = pitArea.value
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      d.analysis = { ...d.analysis, pitfalls: lines };
    });
    pitGroup.appendChild(pitArea);
    formGrid.appendChild(pitGroup);

    card.appendChild(formGrid);

    const actions = el('div', { className: 'kp-actions' });
    const publishBtn = el('button', {
      className: 'btn btn-primary',
      text: this.busy
        ? pickLangText(lang, '正在发布...', 'Publishing...')
        : matState.mode === 'cloud'
          ? `☁ ${pickLangText(lang, '确认发布到云端', 'Publish to Cloud')}`
          : `💾 ${pickLangText(lang, '保存到本地资料库', 'Save to Local Library')}`,
      attrs: { type: 'button', 'data-action': 'publish-material' },
    });
    publishBtn.disabled = this.busy;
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
        await this.store.uploadMaterial(
          {
            title: d.title.trim() || d.parsed.cleanFileName,
            fileName: d.parsed.cleanFileName,
            format: d.parsed.format,
            mimeType: d.parsed.mimeType,
            bytes: d.bytes,
            moduleTag: d.moduleTag,
            visibility: d.visibility,
            passcode: d.visibility === 'private' ? d.passcode.trim() : undefined,
            analysis: d.analysis,
            rawText: d.parsed.rawText,
          },
          matState.mode === 'cloud' ? d.adminTokenInput : undefined
        );
        this.draft = null;
        this.showUploadPanel = false;
        this.resetRecordTransientState();
        this.statusNotice = {
          kind: 'info',
          text: pickLangText(
            lang,
            matState.mode === 'cloud'
              ? '资料已发布到云端，所有手机端刷新即可在分析区看到。'
              : '资料已保存到本地 IndexedDB，可立即在下方查阅结构化分析与原文件。',
            matState.mode === 'cloud'
              ? 'Material published to cloud and immediately visible across devices.'
              : 'Material saved to local IndexedDB.'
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

    const cancelBtn = el('button', {
      className: 'btn btn-sm',
      text: pickLangText(lang, '清空草稿', 'Clear Draft'),
      attrs: { type: 'button' },
    });
    cancelBtn.addEventListener('click', () => {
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
    const rail = el('div', { className: 'materials-catalog' });
    for (const item of items) {
      const isSelected = item.id === selectedId;
      const btn = el('button', {
        className: `material-list-card${isSelected ? ' active' : ''}`,
        attrs: { type: 'button', 'data-material-id': item.id },
      });

      const topRow = el('div', { className: 'material-card-badges' });
      topRow.appendChild(el('span', { className: 'kp-mod-tag', text: item.format.toUpperCase() }));
      topRow.appendChild(
        el('span', {
          className: `vis-badge ${item.visibility === 'private' ? 'vis-private' : 'vis-public'}`,
          text:
            item.visibility === 'private'
              ? `🔒 ${pickLangText(lang, '口令私密', 'Private')}`
              : pickLangText(lang, '公开', 'Public'),
        })
      );
      topRow.appendChild(
        el('span', { className: 'search-hit-meta', text: formatFileSize(item.sizeBytes) })
      );
      btn.appendChild(topRow);

      btn.appendChild(el('strong', { className: 'material-card-title', text: item.title }));
      btn.appendChild(
        el('span', {
          className: 'search-hit-meta',
          text: `${getModuleTagLabel(item.moduleTag, lang)} · ${formatTimestamp(item.updatedAt)}`,
        })
      );

      btn.addEventListener('click', () => {
        this.store.selectMaterial(item.id);
      });
      rail.appendChild(btn);
    }
    return rail;
  }

  private renderDetailReader(lang: LangMode, record: MaterialRecord): HTMLElement {
    const wrap = el('div', { className: 'materials-reader-wrap' });

    const topBar = el('div', { className: 'card materials-detail-head' });
    const metaCol = el('div');
    const tagRow = el('div', { className: 'material-card-badges' });
    tagRow.appendChild(
      el('span', { className: 'kp-mod-tag', text: getModuleTagLabel(record.moduleTag, lang) })
    );
    tagRow.appendChild(
      el('span', { className: 'kp-mod-tag', text: `${record.format.toUpperCase()} · ${formatFileSize(record.sizeBytes)}` })
    );
    tagRow.appendChild(
      el('span', {
        className: `vis-badge ${record.visibility === 'private' ? 'vis-private' : 'vis-public'}`,
        text:
          record.visibility === 'private'
            ? `🔒 ${pickLangText(lang, '口令私密', 'Private')}`
            : pickLangText(lang, '公开可见', 'Public'),
      })
    );
    metaCol.appendChild(tagRow);
    metaCol.appendChild(el('h3', { className: 'kp-title', text: record.title }));
    metaCol.appendChild(
      el('p', {
        className: 'kp-title-sub',
        text: `${record.fileName} · ${record.source === 'cloud' ? 'Cloud' : 'Local'} · ${formatTimestamp(record.updatedAt)}`,
      })
    );
    topBar.appendChild(metaCol);

    const headControls = el('div', { className: 'materials-reader-controls' });

    const seg = el('div', { className: 'segmented', attrs: { role: 'group', 'aria-label': 'Reader layout' } });
    const modes: Array<{ key: ReaderMode; zh: string; en: string }> = [
      { key: 'split', zh: '双栏对照', en: 'Split' },
      { key: 'analysis', zh: '结构分析', en: 'Analysis' },
      { key: 'original', zh: '原文件', en: 'Original' },
    ];
    for (const m of modes) {
      const b = el('button', {
        className: `seg-btn${this.readerMode === m.key ? ' active' : ''}`,
        text: pickLangText(lang, m.zh, m.en),
        attrs: { type: 'button', 'data-reader-mode': m.key },
      });
      b.addEventListener('click', () => {
        this.readerMode = m.key;
        this.rerender();
      });
      seg.appendChild(b);
    }
    headControls.appendChild(seg);

    const dlBtn = el('button', {
      className: 'btn btn-sm btn-quant',
      text: `⬇ ${pickLangText(lang, '下载原件', 'Download')}`,
      attrs: { type: 'button', 'data-action': 'download-material' },
    });
    dlBtn.addEventListener('click', () => {
      void this.triggerDownload(record);
    });
    headControls.appendChild(dlBtn);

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
        this.editDraft = {
          recordId: record.id,
          title: record.title,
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
    if (this.readerMode === 'split' || this.readerMode === 'original') {
      panes.appendChild(this.renderOriginalPane(lang, record));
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

    const mGroup = el('div', { className: 'field-group' });
    mGroup.appendChild(el('label', { className: 'field-label', text: pickLangText(lang, '归属模块', 'Module') }));
    const mSelect = el('select', { className: 'field-select' }) as HTMLSelectElement;
    for (const c of [
      { value: 'general', label: pickLangText(lang, '通用', 'General') },
      ...MODULES.map((m) => ({ value: m.id, label: `${m.code} · ${m.titleZh}` })),
    ]) {
      const opt = el('option', { text: c.label, attrs: { value: c.value } }) as HTMLOptionElement;
      if (c.value === draft.moduleTag) opt.selected = true;
      mSelect.appendChild(opt);
    }
    mSelect.addEventListener('change', () => {
      draft.moduleTag = mSelect.value as MaterialModuleTag;
    });
    mGroup.appendChild(mSelect);
    grid.appendChild(mGroup);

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
    pGroup.appendChild(el('label', { className: 'field-label', text: pickLangText(lang, '避坑提示（每行一条）', 'Exam Pitfalls') }));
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
        await this.store.updateMaterial(record.id, {
          title: draft.title,
          moduleTag: draft.moduleTag,
          analysis: {
            ...record.analysis,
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
      attrs: { 'data-pane': 'analysis' },
    });

    pane.appendChild(
      el('div', {
        className: 'callout-label',
        text: pickLangText(lang, '结构化分析', 'STRUCTURED ANALYSIS'),
      })
    );

    if (a.extractionWarning) {
      pane.appendChild(el('div', { className: 'callout-pitfall', text: a.extractionWarning }));
    }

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

    const summaryBox = el('div', { className: 'callout-essence' });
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
      const supportsDomAnchor = record.format === 'md' || record.format === 'docx';

      for (const h of a.outline) {
        const li = el('li', { className: `outline-lv-${h.level}` });
        if (supportsDomAnchor) {
          const jumpBtn = el('button', {
            className: 'outline-jump-btn',
            text: h.text,
            attrs: { type: 'button' },
          });
          jumpBtn.addEventListener('click', () => {
            if (this.readerMode === 'analysis' || this.showMarkdownSource) {
              this.showMarkdownSource = false;
              this.readerMode = window.innerWidth >= 1180 ? 'split' : 'original';
              this.pendingAnchorJump = h.anchor;
              this.rerender();
              return;
            }
            const target = document.getElementById(h.anchor);
            target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          });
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
      const sec = el('div', { className: 'analysis-block' });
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
      const sec = el('div', { className: 'analysis-block' });
      sec.appendChild(
        el('h4', {
          className: 'analysis-subhead',
          text: pickLangText(lang, '公式与量化表达', 'Formulas & Quantitative Expressions'),
        })
      );
      sec.appendChild(el('div', { className: 'formula-box', text: a.formulas.join('\n') }));
      pane.appendChild(sec);
    }

    if (a.pitfalls.length > 0) {
      const sec = el('div', { className: 'callout-pitfall' });
      sec.appendChild(
        el('span', {
          className: 'callout-label',
          text: pickLangText(lang, '考场易错与避坑', 'Exam Pitfalls'),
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
      const sec = el('div', { className: 'analysis-block' });
      sec.appendChild(
        el('h4', {
          className: 'analysis-subhead',
          text: pickLangText(lang, '双语术语对照', 'Bilingual Glossary'),
        })
      );
      const scroll = el('div', { className: 'table-scroll' });
      const table = el('table', { className: 'broadsheet-table' });
      const thead = el('thead');
      const hr = el('tr');
      hr.appendChild(el('th', { text: pickLangText(lang, '中文术语', 'ZH Term') }));
      hr.appendChild(el('th', { text: pickLangText(lang, '英文术语', 'EN Term') }));
      hr.appendChild(el('th', { text: pickLangText(lang, '上下文释义', 'Context') }));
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
      pane.appendChild(sec);
    }

    if (a.flashcardDrafts.length > 0) {
      const sec = el('div', { className: 'analysis-block' });
      sec.appendChild(
        el('h4', {
          className: 'analysis-subhead',
          text: pickLangText(
            lang,
            '自动生成自测闪卡草稿（点击翻转）',
            'Auto-Drafted Self-Check Cards (Click to flip)'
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

    return pane;
  }

  private renderOriginalPane(lang: LangMode, record: MaterialRecord): HTMLElement {
    const pane = el('section', {
      className: 'card materials-pane',
      attrs: { 'data-pane': 'original' },
    });

    const head = el('div', { className: 'control-row' });
    head.appendChild(
      el('div', {
        className: 'callout-label',
        text: `${pickLangText(lang, '原文件预览', 'ORIGINAL FILE')} · ${record.fileName}`,
      })
    );

    if (record.format === 'md' || record.format === 'txt') {
      const toggleSrcBtn = el('button', {
        className: 'btn btn-sm',
        text: this.showMarkdownSource
          ? pickLangText(lang, '切回排版视图', 'Formatted View')
          : pickLangText(lang, '查看原文', 'Raw Source'),
        attrs: { type: 'button' },
      });
      toggleSrcBtn.addEventListener('click', () => {
        this.showMarkdownSource = !this.showMarkdownSource;
        this.rerender();
      });
      head.appendChild(toggleSrcBtn);
    }
    pane.appendChild(head);

    if (record.source === 'cloud' && !record.rawTextLoaded && (record.format === 'md' || record.format === 'txt' || record.format === 'docx')) {
      if (this.failedDetailForId === record.id) {
        pane.appendChild(
          el('div', {
            className: 'error-banner',
            text: pickLangText(lang, '云端正文加载失败，请检查网络或重试。', 'Failed to load full text from cloud.'),
          })
        );
        const retryDetailBtn = el('button', {
          className: 'btn btn-sm',
          text: pickLangText(lang, '重试加载正文', 'Retry Loading Text'),
          attrs: { type: 'button' },
        });
        retryDetailBtn.addEventListener('click', () => {
          this.failedDetailForId = null;
          this.rerender();
        });
        pane.appendChild(retryDetailBtn);
        return pane;
      }
      pane.appendChild(
        el('div', {
          className: 'info-banner',
          text: pickLangText(lang, '正在从云端加载正文内容……', 'Loading full document text from cloud...'),
        })
      );
      return pane;
    }

    if ((record.format === 'md' || record.format === 'docx') && record.rawText && !this.showMarkdownSource) {
      const rendered = el('div', { className: 'material-rendered-body' });
      // Always re-render through local XSS-safe Markdown renderer
      rendered.innerHTML = renderSafeMarkdown(record.rawText).html;
      pane.appendChild(rendered);
      return pane;
    }

    if (record.format === 'md' || record.format === 'txt') {
      pane.appendChild(el('pre', { className: 'md-plain-text', text: record.rawText }));
      return pane;
    }

    if (record.format === 'html' || record.format === 'pdf') {
      if (this.failedPreviewForId === record.id) {
        const errBox = el('div', { className: 'error-banner' });
        errBox.appendChild(
          document.createTextNode(
            this.failedPreviewMessage ||
              pickLangText(lang, '原文件加载失败。', 'Failed to load original file preview.')
          )
        );
        pane.appendChild(errBox);

        const retryBtn = el('button', {
          className: 'btn btn-sm',
          text: pickLangText(lang, '重试加载预览', 'Retry Preview'),
          attrs: { type: 'button' },
        });
        retryBtn.addEventListener('click', () => {
          this.failedPreviewForId = null;
          this.failedPreviewMessage = null;
          this.rerender();
        });
        pane.appendChild(retryBtn);
        return pane;
      }

      if (record.format === 'html') {
        const note = el('p', {
          className: 'search-hit-meta',
          text: pickLangText(
            lang,
            'HTML 原文件在零脚本 + 零外链 CSP 安全沙盒（sandbox=""）内隔离预览。',
            'HTML rendered inside a zero-script, zero-network CSP sandbox (sandbox="").'
          ),
        });
        pane.appendChild(note);

        if (this.htmlTooLargeForId === record.id) {
          pane.appendChild(
            el('div', {
              className: 'info-banner',
              text: pickLangText(
                lang,
                '该 HTML 文件超过 2 MB，为避免移动设备卡顿已停用内嵌预览，请点击上方「下载原件」查看。',
                'HTML exceeds 2 MB inline preview limit; please click Download above.'
              ),
            })
          );
          return pane;
        }

        const frame = el('iframe', {
          className: 'material-iframe-preview',
          attrs: {
            sandbox: '',
            referrerpolicy: 'no-referrer',
            title: record.title,
          },
        }) as HTMLIFrameElement;

        if (this.loadedPreviewForId === record.id && this.loadedHtmlSource !== null) {
          frame.srcdoc = this.loadedHtmlSource;
        } else {
          frame.srcdoc =
            '<!doctype html><html><head>' +
            SANDBOX_HTML_CSP +
            '</head><body style="font-family:sans-serif;color:#666;padding:12px;">Loading preview...</body></html>';
          if (this.loadingPreviewForId !== record.id) {
            void this.loadBinaryPreview(record);
          }
        }
        pane.appendChild(frame);
        return pane;
      }

      // PDF Preview
      const pdfActions = el('div', { className: 'kp-actions' });
      if (this.loadedPreviewForId === record.id && this.activeBlobUrl) {
        // Synchronous <a> avoids iOS Safari blocking window.open() after async await
        const openLink = el('a', {
          className: 'btn btn-sm btn-primary',
          text: `↗ ${pickLangText(lang, '新标签页全屏看 PDF', 'Open PDF Fullscreen')}`,
          attrs: {
            href: this.activeBlobUrl,
            target: '_blank',
            rel: 'noopener noreferrer',
          },
        });
        pdfActions.appendChild(openLink);
      }
      pdfActions.appendChild(
        el('span', {
          className: 'search-hit-meta',
          text: pickLangText(
            lang,
            'iOS Safari / 微信内置浏览器如仅显示首页，请点「下载原件」用系统阅读器打开',
            'On iOS Safari / WeChat WebView, use Download if inline PDF shows only page 1'
          ),
        })
      );
      pane.appendChild(pdfActions);

      if (this.loadedPreviewForId === record.id && this.activeBlobUrl) {
        const frame = el('iframe', {
          className: 'material-iframe-preview pdf-preview-frame',
          attrs: {
            src: this.activeBlobUrl,
            title: record.title,
          },
        });
        pane.appendChild(frame);
      } else {
        pane.appendChild(
          el('div', {
            className: 'info-banner',
            text: pickLangText(lang, '正在载入 PDF 原文件预览……', 'Loading PDF preview...'),
          })
        );
        if (this.loadingPreviewForId !== record.id) {
          void this.loadBinaryPreview(record);
        }
      }
      return pane;
    }

    pane.appendChild(el('pre', { className: 'md-plain-text', text: record.rawText || record.fileName }));
    return pane;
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
          const rawHtml = new TextDecoder('utf-8').decode(payload.bytes);
          this.loadedHtmlSource = injectSandboxCspIntoHtml(rawHtml);
          this.loadedPreviewForId = record.id;
        }
      } else if (record.format === 'pdf') {
        this.revokeBlobUrl();
        const copy = new Uint8Array(payload.bytes.byteLength);
        copy.set(payload.bytes);
        // Strictly force application/pdf — never trust untrusted MIME for blob: URLs
        const blob = new Blob([copy.buffer], { type: 'application/pdf' });
        this.activeBlobUrl = URL.createObjectURL(blob);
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
      // Force application/octet-stream so downloaded HTML/SVG is never executed by browser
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
