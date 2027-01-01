import {
  buildCatalogTreeOverview,
  type HubCatalogFilter,
} from '../core/catalog';
import {
  type AnyCourseId,
  dynamicCourseIdFromMaterial,
  isDynamicCourseId,
  isDynamicCourseMaterial,
  materialIdFromDynamicCourseId,
} from '../core/dynamicCourse';
import { computeCourseProgress } from '../core/progress';
import { buildSessionQueue } from '../core/sm2';
import { loadSamplePolicyPackJson } from '../data/builtinCatalogIndex';
import {
  COURSES,
  loadAllCourseCorpora,
  loadCourseCorpus,
} from '../data/courses/registry';
import { getSandboxById, getSandboxCountForCourse } from '../data/sandboxes';
import type { CatalogSectionId } from '../data/materialsTypes';
import type { LangMode } from '../data/types';
import { isRunningInNativeAppShell } from './appInstallRuntime';
import { appUpdateController } from './appUpdateRuntime';
import {
  clearEl,
  createChevronSvg,
  el,
  pickLangText,
  pickUiText,
  svgEl,
  triggerBlobDownload,
} from './dom';
import {
  computeScopeCachePrefix,
  decideAutoChunkRecovery,
  extractErrorMessage,
  isDeployChunkError,
  parseRecoveryLedger,
  requireModuleExport,
  serializeRecoveryLedger,
} from './chunkRecovery';
import type { AppStore, WorkspaceTab } from './store';
import type { FlashcardsView } from './views/FlashcardsView';
import { HubView } from './views/HubView';
import type { InstallAppModal } from './views/InstallAppModal';
import type { MaterialsView } from './views/MaterialsView';
import type { NotesView } from './views/NotesView';
import type { QuizView } from './views/QuizView';
import type { SubmissionsPanel } from './views/SubmissionsPanel';
import type { ToolsView } from './views/ToolsView';

interface TabMeta {
  key: WorkspaceTab;
  zh: string;
  en: string;
  shortZh: string;
  shortEn: string;
  group: 'hub' | 'course' | 'docs';
}

const TABS: readonly TabMeta[] = [
  { key: 'hub', zh: '资料架', en: 'Library', shortZh: '资料架', shortEn: 'Library', group: 'hub' },
  { key: 'notes', zh: '核心笔记', en: 'Notes', shortZh: '笔记', shortEn: 'Notes', group: 'course' },
  { key: 'cards', zh: '记忆卡', en: 'Flashcards', shortZh: '闪卡', shortEn: 'Cards', group: 'course' },
  { key: 'quiz', zh: '实战测验', en: 'Quiz', shortZh: '测验', shortEn: 'Quiz', group: 'course' },
  { key: 'tools', zh: '量化沙盒', en: 'Tools', shortZh: '沙盒', shortEn: 'Tools', group: 'course' },
  { key: 'materials', zh: '文档与规章', en: 'Docs & Policy', shortZh: '文档', shortEn: 'Docs', group: 'docs' },
];

async function downloadSamplePack(lang: LangMode): Promise<void> {
  const json = await loadSamplePolicyPackJson(lang);
  const fileName =
    lang === 'en' ? 'lab-safety-demo-en.findeck.json' : 'lab-safety-demo.findeck.json';
  triggerBlobDownload(json, 'application/octet-stream', fileName, 30_000);
}

type LazyStageTab = Exclude<WorkspaceTab, 'hub'>;

export class FinDeckApp {
  private readonly hubView: HubView;
  private notesView: NotesView | null = null;
  private cardsView: FlashcardsView | null = null;
  private quizView: QuizView | null = null;
  private toolsView: ToolsView | null = null;
  private materialsView: MaterialsView | null = null;
  private submissionsPanel: SubmissionsPanel | null = null;
  private installAppModal: InstallAppModal | null = null;
  private searchMod: typeof import('../core/search') | null = null;
  private renderMasteryRingFn: typeof import('./svgCharts').renderMasteryRingSvg | null = null;

  private skipLinkEl!: HTMLAnchorElement;
  private sidebarEl!: HTMLElement;
  private mobileHeaderEl!: HTMLElement;
  private breadcrumbEl!: HTMLElement;
  private searchWrapEl!: HTMLElement;
  private searchDropdownEl!: HTMLElement;
  private searchInputEl!: HTMLInputElement;
  private updateBannerWrapEl!: HTMLElement;
  private stageEl!: HTMLElement;
  private mobileBottomNavEl!: HTMLElement;
  private mobileHeaderObserver: ResizeObserver | null = null;
  private desktopMediaQuery: MediaQueryList | null = null;
  private lastMobileHeaderH = 49;
  private collapsedSidebarSections = new Set<string>();
  private lastChromeKey = '';
  private lastStageKey = '';
  private lastActiveTab: WorkspaceTab | null = null;
  private lastActiveCourseId: AnyCourseId | null = null;
  private stageLoadSeq = 0;
  private modalLoadSeq = 0;
  private searchLoadSeq = 0;
  private prefetchedTabs = new Set<string>();
  private chunkRecoveryInFlight = false;

  constructor(
    private readonly root: HTMLElement,
    private readonly store: AppStore
  ) {
    this.hubView = new HubView(store);
  }

  private prefetchTab(tab: WorkspaceTab): void {
    if (tab === 'hub' || this.prefetchedTabs.has(tab)) return;
    this.prefetchedTabs.add(tab);
    let req: Promise<unknown> | null = null;
    if (tab === 'notes') req = import('./views/NotesView');
    else if (tab === 'cards') req = import('./views/FlashcardsView');
    else if (tab === 'quiz') req = import('./views/QuizView');
    else if (tab === 'tools') req = import('./views/ToolsView');
    else if (tab === 'materials') req = import('./views/MaterialsView');
    void req?.catch(() => {
      this.prefetchedTabs.delete(tab);
    });
  }

  private async ensureViewForTab(
    tab: LazyStageTab,
    courseId: AnyCourseId
  ): Promise<{ render(container: HTMLElement): void }> {
    if (tab !== 'materials' && tab !== 'tools') {
      // Course workbench tabs (notes/cards/quiz) always need the target course corpus before rendering
      if (isDynamicCourseId(courseId)) {
        const rt = await this.store.ensureDynamicCourseLoaded(
          materialIdFromDynamicCourseId(courseId)
        );
        if (!rt) {
          throw new Error('Failed to load uploaded course pack.');
        }
      } else {
        await loadCourseCorpus(courseId);
      }
    }
    if (tab === 'notes') {
      if (!this.notesView) {
        const m = await import('./views/NotesView');
        const NotesViewCtor = requireModuleExport<typeof import('./views/NotesView').NotesView>(
          m,
          'NotesView'
        );
        this.notesView = new NotesViewCtor(this.store);
      }
      return this.notesView;
    }
    if (tab === 'cards') {
      if (!this.cardsView) {
        const m = await import('./views/FlashcardsView');
        const FlashcardsViewCtor = requireModuleExport<
          typeof import('./views/FlashcardsView').FlashcardsView
        >(m, 'FlashcardsView');
        this.cardsView = new FlashcardsViewCtor(this.store);
      }
      return this.cardsView;
    }
    if (tab === 'quiz') {
      if (!this.quizView) {
        const m = await import('./views/QuizView');
        const QuizViewCtor = requireModuleExport<typeof import('./views/QuizView').QuizView>(
          m,
          'QuizView'
        );
        this.quizView = new QuizViewCtor(this.store);
      }
      return this.quizView;
    }
    if (tab === 'tools') {
      if (!this.toolsView) {
        const m = await import('./views/ToolsView');
        const ToolsViewCtor = requireModuleExport<typeof import('./views/ToolsView').ToolsView>(
          m,
          'ToolsView'
        );
        this.toolsView = new ToolsViewCtor(this.store);
      }
      return this.toolsView;
    }
    if (!this.materialsView) {
      const m = await import('./views/MaterialsView');
      const MaterialsViewCtor = requireModuleExport<
        typeof import('./views/MaterialsView').MaterialsView
      >(m, 'MaterialsView');
      this.materialsView = new MaterialsViewCtor(this.store);
    }
    return this.materialsView;
  }

  private restoreStageIfShowingChunkBanner(): void {
    if (this.stageEl.querySelector('[data-chunk-error], [data-view-loading]')) {
      this.lastStageKey = '';
      this.render();
    }
  }

  private async openSubmissionsModal(req: { mode: 'submit' | 'admin-inbox'; slug?: string }): Promise<void> {
    const seq = ++this.modalLoadSeq;
    try {
      const [mod] = await Promise.all([
        import('./views/SubmissionsPanel'),
        this.store.ensureSubmissionsRepo(),
      ]);
      if (seq !== this.modalLoadSeq) return;
      if (!this.submissionsPanel) {
        const SubmissionsPanelCtor = requireModuleExport<
          typeof import('./views/SubmissionsPanel').SubmissionsPanel
        >(mod, 'SubmissionsPanel');
        this.submissionsPanel = new SubmissionsPanelCtor(this.store);
      }
      this.restoreStageIfShowingChunkBanner();
      if (req.mode === 'admin-inbox') {
        this.submissionsPanel.openAdminInbox();
      } else {
        this.submissionsPanel.openSubmit(req.slug);
      }
    } catch (err) {
      if (seq !== this.modalLoadSeq) return;
      this.renderChunkErrorBanner(err, () => void this.openSubmissionsModal(req));
    }
  }

  private async openInstallModal(triggerEl?: HTMLElement | null): Promise<void> {
    const seq = ++this.modalLoadSeq;
    try {
      const mod = await import('./views/InstallAppModal');
      if (seq !== this.modalLoadSeq) return;
      if (!this.installAppModal) {
        const InstallAppModalCtor = requireModuleExport<
          typeof import('./views/InstallAppModal').InstallAppModal
        >(mod, 'InstallAppModal');
        this.installAppModal = new InstallAppModalCtor(this.store);
      }
      this.restoreStageIfShowingChunkBanner();
      this.installAppModal.open(triggerEl);
    } catch (err) {
      if (seq !== this.modalLoadSeq) return;
      this.renderChunkErrorBanner(err, () => void this.openInstallModal(triggerEl));
    }
  }

  private handleNativeBackAction(): boolean {
    if (this.installAppModal?.isOpen()) {
      this.installAppModal.close();
      return true;
    }
    if (document.querySelector('.orig-modal-backdrop, [role="dialog"][aria-modal="true"]')) {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      return true;
    }
    const ui = this.store.getUi();
    if (ui.activeTab === 'tools' && ui.activeSandboxId) {
      this.store.openSandbox(null);
      return true;
    }
    if (ui.activeTab !== 'hub') {
      this.store.jumpToHub();
      return true;
    }
    return false;
  }

  private async purgeShellCachesAndReload(onReloadBlocked?: () => void): Promise<void> {
    if (this.chunkRecoveryInFlight) return;
    this.chunkRecoveryInFlight = true;
    let timedOut = false;
    const httpFetchCtrl = typeof AbortController !== 'undefined' ? new AbortController() : null;

    const cleanup = (async () => {
      let reg: ServiceWorkerRegistration | undefined;
      let scopePath = new URL('./', window.location.href).pathname;
      try {
        if ('serviceWorker' in navigator) {
          reg = await navigator.serviceWorker.getRegistration('./');
          if (reg) {
            scopePath = new URL(reg.scope).pathname;
          }
        }
      } catch {
        // ignore restricted WebViews
      }
      if (timedOut) return;

      const isOnline = typeof navigator === 'undefined' || navigator.onLine !== false;

      // Step 1 (fast local ~1ms): purge ONLY this scope's stale shell caches when online,
      // BEFORE network SW update so slow networks cannot prevent stale cache cleanup.
      if (isOnline) {
        try {
          if ('caches' in window) {
            const scopedPrefix = computeScopeCachePrefix(scopePath);
            const keys = await window.caches.keys();
            if (timedOut) return;
            await Promise.all(
              keys
                .filter((k) => k.startsWith(scopedPrefix))
                .map((k) => window.caches.delete(k))
            );
          }
        } catch {
          // ignore CacheStorage restrictions in private browsing
        }
      }
      if (timedOut) return;

      // Step 2 (network, bounded by 2.5s outer race): trigger SW update & promote waiting worker
      if (reg) {
        try {
          const waitActivation = (worker: ServiceWorker) =>
            new Promise<void>((resolve) => {
              if (worker.state === 'activated' || worker.state === 'redundant') {
                resolve();
                return;
              }
              worker.addEventListener('statechange', () => {
                if (worker.state === 'installed' && reg?.waiting === worker) {
                  worker.postMessage({ type: 'SKIP_WAITING' });
                }
                if (worker.state === 'activated' || worker.state === 'redundant') {
                  resolve();
                }
              });
            });
          if (reg.waiting) {
            const done = waitActivation(reg.waiting);
            reg.waiting.postMessage({ type: 'SKIP_WAITING' });
            await done;
          }
          if (timedOut) return;
          await reg.update().catch(() => undefined);
          if (timedOut) return;
          const nextWorker = reg.waiting ?? reg.installing;
          if (nextWorker) {
            const done = waitActivation(nextWorker);
            if (reg.waiting) reg.waiting.postMessage({ type: 'SKIP_WAITING' });
            await done;
          }
        } catch {
          // ignore restricted WebViews
        }
      }
      if (timedOut) return;

      // Step 3 (best-effort HTTP disk cache refresh when NO Service Worker is controlling):
      // Strips query/hash so one-shot params like ?submit=... are never re-sent; when a SW
      // IS controlling, its Network-First fetch handler already bypasses HTTP cache on reload.
      const hasSwController =
        typeof navigator !== 'undefined' &&
        'serviceWorker' in navigator &&
        Boolean(navigator.serviceWorker.controller);
      if (
        !hasSwController &&
        isOnline &&
        (window.location.protocol === 'http:' || window.location.protocol === 'https:')
      ) {
        try {
          const cleanDocUrl = `${window.location.origin}${window.location.pathname}`;
          const fetchOpts: RequestInit = {
            cache: 'reload',
            credentials: 'same-origin',
          };
          if (httpFetchCtrl) fetchOpts.signal = httpFetchCtrl.signal;
          const resp = await fetch(cleanDocUrl, fetchOpts);
          if (!resp.ok) {
            // non-2xx ignored; reload proceeds regardless
          }
        } catch {
          // ignore network / abort errors
        }
      }
    })();

    // Bound SW update + cache purge so reload() is guaranteed to execute even on hung networks
    await Promise.race([
      cleanup,
      new Promise<void>((resolve) => {
        window.setTimeout(() => {
          timedOut = true;
          httpFetchCtrl?.abort();
          resolve();
        }, 2500);
      }),
    ]);

    // If a restricted WebView suppresses window.location.reload(), unlock state and surface
    // the actionable error banner instead of staying stuck on "refreshing...".
    const fallbackTimer = window.setTimeout(() => {
      this.chunkRecoveryInFlight = false;
      onReloadBlocked?.();
    }, 3500);
    try {
      window.location.reload();
    } catch {
      window.clearTimeout(fallbackTimer);
      this.chunkRecoveryInFlight = false;
      onReloadBlocked?.();
    }
  }

  private renderActionableChunkErrorBanner(err: unknown, onRetry: () => void): void {
    const lang = this.store.getLang();
    const banner = el('div', {
      className: 'error-banner chunk-error-banner',
      attrs: { role: 'alert', 'data-chunk-error': 'true' },
    });
    const detail = extractErrorMessage(err);
    const isDeployMismatch = isDeployChunkError(err);
    banner.appendChild(
      el('p', {
        text: isDeployMismatch
          ? pickUiText(
              lang,
              '模块加载失败（可能网络中断或站点刚更新发版）。请点击「清缓存刷新」加载最新版本。',
              'Module failed to load (network error or new deployment). Tap "Refresh Latest" to clear stale cache.'
            )
          : pickUiText(lang, `视图模块加载失败：${detail}`, `Failed to load view module: ${detail}`),
      })
    );
    const acts = el('div', { className: 'kp-actions' });
    const retryBtn = el('button', {
      className: 'btn btn-sm btn-primary',
      text: pickUiText(lang, '重试加载', 'Retry'),
      attrs: { type: 'button', 'data-action': 'retry-chunk-load' },
    });
    retryBtn.addEventListener('click', () => {
      onRetry();
    });
    const reloadBtn = el('button', {
      className: 'btn btn-sm',
      text: pickUiText(lang, '清缓存刷新', 'Refresh Latest'),
      attrs: { type: 'button', 'data-action': 'reload-page' },
    });
    reloadBtn.addEventListener('click', () => {
      if (this.chunkRecoveryInFlight) return;
      reloadBtn.disabled = true;
      void this.purgeShellCachesAndReload(() => {
        this.renderActionableChunkErrorBanner(err, onRetry);
      });
    });
    acts.appendChild(retryBtn);
    acts.appendChild(reloadBtn);
    banner.appendChild(acts);
    clearEl(this.stageEl);
    this.stageEl.appendChild(banner);
  }

  private renderChunkErrorBanner(err: unknown, onRetry: () => void): void {
    const KEY = 'findeck_chunk_recover_ts';
    const decision = decideAutoChunkRecovery({
      err,
      inFlight: this.chunkRecoveryInFlight,
      isOnline: typeof navigator === 'undefined' || navigator.onLine !== false,
      nowMs: Date.now(),
      readLedger: () => parseRecoveryLedger(window.sessionStorage.getItem(KEY)),
      writeLedger: (ledger) => {
        window.sessionStorage.setItem(KEY, serializeRecoveryLedger(ledger));
        return true;
      },
    });
    if (decision === 'recover' || decision === 'already-in-flight') {
      if (decision === 'recover') {
        void this.purgeShellCachesAndReload(() => {
          this.renderActionableChunkErrorBanner(err, onRetry);
        });
      }
      const lang = this.store.getLang();
      clearEl(this.stageEl);
      this.stageEl.appendChild(
        el('div', {
          className: 'view-loading-shell',
          text: pickUiText(
            lang,
            '检测到站点已更新，正在刷新至最新版本…',
            'New version detected, refreshing to latest build…'
          ),
          attrs: { 'data-view-loading': 'true', role: 'status', 'aria-live': 'polite' },
        })
      );
      return;
    }
    this.renderActionableChunkErrorBanner(err, onRetry);
  }

  mount(): void {
    this.buildShell();
    this.bindGlobalShortcuts();
    (window as unknown as { __findeckHandleBack?: () => boolean }).__findeckHandleBack = () =>
      this.handleNativeBackAction();
    // Intentionally do NOT call ev.preventDefault() on `vite:preloadError`:
    // Vite's __vitePreload skips rethrowing when defaultPrevented is true, which makes
    // `await import(...)` resolve to `undefined` and crash callers with
    // `Cannot read properties of undefined (reading 'NotesView')`. Letting imports reject
    // naturally preserves the real deploy/CSS chunk error for per-caller recovery.
    this.store.onSubmissionsDialogRequest((req) => {
      void this.openSubmissionsModal(req);
    });
    this.store.subscribe(() => this.render());
    appUpdateController.subscribe(() => {
      this.renderUpdateBanner(this.store.getLang());
      this.syncCheckUpdateButtonsBusyState();
    });
    if (typeof window.matchMedia === 'function') {
      this.desktopMediaQuery = window.matchMedia('(min-width: 960px)');
      const onViewportChange = () => {
        this.lastChromeKey = '';
        this.render();
      };
      if (typeof this.desktopMediaQuery.addEventListener === 'function') {
        this.desktopMediaQuery.addEventListener('change', onViewportChange);
      } else if (typeof this.desktopMediaQuery.addListener === 'function') {
        this.desktopMediaQuery.addListener(onViewportChange);
      }
    }
    this.render();
    this.observeMobileHeaderHeight();
    appUpdateController.scheduleStartupCheck();
    // Zero-chunk startup probe:
    // - If cloud config or saved-materials hint exists, hydrate right after first paint.
    // - Else probe native indexedDB.databases() (zero JS chunks, ~1ms) so returning users
    //   with legacy IndexedDB data hydrate immediately while clean cold visits load 0 extra chunks.
    const scheduleBgHydration = () => {
      if (this.store.hasCloudOrSavedMaterialsHint()) {
        window.requestAnimationFrame(() => {
          void this.store.ensureMaterialsLoaded(true);
        });
        return;
      }
      if (typeof indexedDB !== 'undefined' && typeof indexedDB.databases === 'function') {
        void indexedDB
          .databases()
          .then((dbs) => {
            if (dbs.some((d) => d.name === 'findeck_materials_db_v1')) {
              void this.store.ensureMaterialsLoaded(true);
            }
          })
          .catch(() => {
            // Restricted privacy context where databases() throws: treat uncertainty safely
            window.setTimeout(() => {
              void this.store.ensureMaterialsLoaded(true);
            }, 2500);
          });
        return;
      }
      window.setTimeout(() => {
        void this.store.ensureMaterialsLoaded(true);
      }, 2500);
    };
    if (document.readyState === 'complete') {
      scheduleBgHydration();
    } else {
      window.addEventListener('load', scheduleBgHydration, { once: true });
    }

    if (window.location.search.includes('submit=')) {
      const openFromQuery = () => {
        void import('../core/submissionProtocol')
          .then((mod) => {
            const parseSubmitSlugFromQuery = requireModuleExport<
              typeof import('../core/submissionProtocol').parseSubmitSlugFromQuery
            >(mod, 'parseSubmitSlugFromQuery');
            this.restoreStageIfShowingChunkBanner();
            const submitSlug = parseSubmitSlugFromQuery(window.location.search);
            if (submitSlug) {
              void this.openSubmissionsModal({ mode: 'submit', slug: submitSlug });
            }
          })
          .catch((err) => {
            this.renderChunkErrorBanner(err, openFromQuery);
          });
      };
      openFromQuery();
    }
  }

  private observeMobileHeaderHeight(): void {
    if (typeof ResizeObserver !== 'undefined') {
      this.mobileHeaderObserver?.disconnect();
      this.mobileHeaderObserver = new ResizeObserver((entries) => {
        const entry = entries[0];
        const rawH = entry?.borderBoxSize?.[0]?.blockSize ?? entry?.contentRect?.height ?? 0;
        const h = Math.round(rawH);
        if (h > 0 && Math.abs(h - this.lastMobileHeaderH) > 1) {
          this.lastMobileHeaderH = h;
          document.documentElement.style.setProperty('--mobile-header-h', `${h}px`);
        }
      });
      this.mobileHeaderObserver.observe(this.mobileHeaderEl);
    }
  }

  private buildShell(): void {
    clearEl(this.root);

    const initLang = this.store.getLang();
    this.skipLinkEl = el('a', {
      className: 'skip-link',
      text: pickUiText(initLang, '跳到主内容', 'Skip to main content'),
      attrs: { href: '#main-stage' },
    }) as HTMLAnchorElement;
    this.root.appendChild(this.skipLinkEl);

    const shell = el('div', { className: 'app-shell' });
    this.sidebarEl = el('aside', {
      className: 'workbench-sidebar',
      attrs: { 'aria-label': 'Workbench Navigation' },
    });

    const mainCol = el('div', { className: 'main-column' });
    this.mobileHeaderEl = el('header', { className: 'mobile-header' });

    const searchWrap = el('div', { className: 'global-search-bar' });
    this.searchWrapEl = searchWrap;
    const inputWrap = el('div', { className: 'search-input-wrap' });
    this.searchInputEl = el('input', {
      className: 'search-input',
      attrs: {
        type: 'search',
        'data-search': 'global',
        placeholder: pickUiText(
          initLang,
          '搜知识点、公式、规章与条款…',
          'Search notes, formulas, policies…'
        ),
        'aria-label': 'Global search',
      },
    }) as HTMLInputElement;
    this.searchInputEl.addEventListener('input', () => {
      this.store.setSearchQuery(this.searchInputEl.value);
    });
    this.searchInputEl.addEventListener('focus', () => {
      void this.ensureGlobalSearchReady();
      if (this.searchInputEl.value.trim()) {
        this.searchDropdownEl.hidden = false;
      }
    });
    inputWrap.appendChild(this.searchInputEl);
    inputWrap.appendChild(el('span', { className: 'search-kbd', text: '/' }));
    searchWrap.appendChild(inputWrap);

    this.searchDropdownEl = el('div', { className: 'search-dropdown' });
    this.searchDropdownEl.hidden = true;
    searchWrap.appendChild(this.searchDropdownEl);

    this.breadcrumbEl = el('nav', {
      className: 'breadcrumb-bar',
      attrs: { 'aria-label': 'Breadcrumb' },
    });
    this.breadcrumbEl.hidden = true;

    this.updateBannerWrapEl = el('div', {
      className: 'app-update-banner-wrap',
      attrs: { 'data-update-region': 'true' },
    });
    this.updateBannerWrapEl.hidden = true;

    this.stageEl = el('main', {
      className: 'stage-wrap',
      attrs: { id: 'main-stage' },
    });

    mainCol.appendChild(this.mobileHeaderEl);
    mainCol.appendChild(searchWrap);
    mainCol.appendChild(this.breadcrumbEl);
    mainCol.appendChild(this.updateBannerWrapEl);
    mainCol.appendChild(this.stageEl);

    this.mobileBottomNavEl = el('nav', {
      className: 'mobile-bottom-nav',
      attrs: { role: 'tablist', 'aria-label': 'Mobile Navigation' },
    });

    shell.appendChild(this.sidebarEl);
    shell.appendChild(mainCol);
    shell.appendChild(this.mobileBottomNavEl);
    this.root.appendChild(shell);
  }

  private bindGlobalShortcuts(): void {
    window.addEventListener('keydown', (e) => {
      if (e.key === '/') {
        const target = e.target as HTMLElement | null;
        if (
          target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable)
        ) {
          return;
        }
        if (document.querySelector('.orig-modal-backdrop, [role="dialog"][aria-modal="true"]')) {
          return;
        }
        const canFocus = (input: HTMLInputElement | null): input is HTMLInputElement =>
          Boolean(input && !input.disabled && input.getClientRects().length > 0);
        if (this.store.getUi().activeTab === 'hub') {
          const hubInput = document.querySelector<HTMLInputElement>(
            'input[data-search="hub-directory"]'
          );
          if (canFocus(hubInput)) {
            e.preventDefault();
            hubInput.focus();
            return;
          }
        }
        if (!this.searchWrapEl.hidden && canFocus(this.searchInputEl)) {
          e.preventDefault();
          this.searchInputEl.focus();
        }
      } else if (e.key === 'Escape') {
        if (
          e.defaultPrevented ||
          document.querySelector('.orig-modal-backdrop, [role="dialog"][aria-modal="true"]')
        ) {
          return;
        }
        if (this.store.getUi().searchQuery) {
          this.searchInputEl.value = '';
          this.store.setSearchQuery('');
          this.searchDropdownEl.hidden = true;
          this.searchInputEl.blur();
        } else if (document.activeElement === this.searchInputEl) {
          this.searchInputEl.blur();
        }
      }
    });

    document.addEventListener('click', (e) => {
      if (!this.store.getUi().searchQuery) return;
      const target = e.target as Node | null;
      if (target && this.searchWrapEl && !this.searchWrapEl.contains(target)) {
        this.searchDropdownEl.hidden = true;
      }
    });
  }

  private getTabCounts(): Record<WorkspaceTab, string> {
    const progress = this.store.getProgress();
    const course = this.store.getCourseMetaById(this.store.getActiveCourseId());
    const dueCount = buildSessionQueue(
      course.cardIndex,
      progress.cards,
      'all',
      'due',
      Date.now()
    ).length;
    const quizAnswered = computeCourseProgress([], course.quizIds, progress).quizAnswered;
    const matCount = this.store.getMaterialsState().items.length;
    return {
      hub: String(COURSES.length + matCount),
      notes: String(course.kpIndex.length),
      cards: `${dueCount}/${course.cardIndex.length}`,
      quiz: `${quizAnswered}/${course.quizIds.length}`,
      tools: course.hasTools ? String(getSandboxCountForCourse(course.id)) : '—',
      materials: String(matCount),
    };
  }

  private createLangSegmented(lang: LangMode, compact = false): HTMLElement {
    const seg = el('div', {
      className: `segmented${compact ? ' segmented-compact' : ''}`,
      attrs: { role: 'group', 'aria-label': 'Language Mode' },
    });
    const modes: Array<{ key: LangMode; label: string }> = compact
      ? [
          { key: 'zh', label: '中' },
          { key: 'bi', label: lang === 'en' ? 'Bi' : '双' },
          { key: 'en', label: 'EN' },
        ]
      : [
          { key: 'zh', label: '中文' },
          { key: 'bi', label: lang === 'en' ? 'Bi' : '双语' },
          { key: 'en', label: 'EN' },
        ];
    for (const m of modes) {
      const btn = el('button', {
        className: `seg-btn${lang === m.key ? ' active' : ''}`,
        text: m.label,
        attrs: { type: 'button', 'data-lang': m.key, 'aria-pressed': String(lang === m.key) },
      });
      btn.addEventListener('click', () => this.store.setLang(m.key));
      seg.appendChild(btn);
    }
    return seg;
  }

  private createThemeButton(lang: LangMode, iconOnly = false): HTMLElement {
    const theme = this.store.getTheme();
    const label = iconOnly
      ? theme === 'light'
        ? '☾'
        : '☀'
      : theme === 'light'
        ? `☾ ${pickUiText(lang, '夜间', 'Dark')}`
        : `☀ ${pickUiText(lang, '日间', 'Light')}`;
    const attrs: Record<string, string> = {
      type: 'button',
      'data-action': 'toggle-theme',
      title: pickUiText(lang, '切换深浅主题', 'Toggle theme'),
    };
    if (iconOnly) {
      attrs['aria-label'] = pickUiText(lang, '切换深浅主题', 'Toggle theme');
    }
    const btn = el('button', {
      className: iconOnly ? 'btn btn-sm theme-icon-btn' : 'btn btn-sm',
      text: label,
      attrs,
    });
    btn.addEventListener('click', () => this.store.toggleTheme());
    return btn;
  }

  private createInstallAppButton(lang: LangMode, compact = false): HTMLElement {
    const btn = el('button', {
      className: compact ? 'btn btn-sm mobile-install-btn' : 'sidebar-install-btn',
      attrs: {
        type: 'button',
        'data-action': 'open-install-modal',
        title: pickUiText(
          lang,
          '安装 FinDeck 应用（Android / iOS / Windows）',
          'Install FinDeck App (Android / iOS / Windows)'
        ),
        'aria-label': pickUiText(lang, '安装 FinDeck 应用', 'Install FinDeck App'),
      },
    });
    const icon = svgEl('svg', {
      class: 'install-btn-icon',
      viewBox: '0 0 16 16',
      width: compact ? 12 : 14,
      height: compact ? 12 : 14,
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 1.8,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
    });
    icon.appendChild(svgEl('path', { d: 'M8 2.5v7.5' }));
    icon.appendChild(svgEl('polyline', { points: '5 7.2 8 10.2 11 7.2' }));
    icon.appendChild(svgEl('path', { d: 'M3 12.8h10' }));
    btn.appendChild(icon);
    btn.appendChild(
      el('span', {
        text: compact ? 'App' : pickUiText(lang, '安装应用', 'Install App'),
      })
    );
    btn.addEventListener('click', () => {
      void this.openInstallModal(btn);
    });
    return btn;
  }

  private triggerManualAppUpdateCheck(): void {
    void appUpdateController.checkNow();
    if (this.updateBannerWrapEl && !this.updateBannerWrapEl.hidden) {
      try {
        this.updateBannerWrapEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      } catch {
        window.scrollTo({ top: 0 });
      }
    } else if (window.scrollY > 40) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  private syncCheckUpdateButtonsBusyState(): void {
    const checking = appUpdateController.getSnapshot().manualStatus === 'checking';
    for (const btn of this.root.querySelectorAll<HTMLButtonElement>('[data-action="check-app-update"]')) {
      btn.disabled = checking;
      btn.setAttribute('aria-busy', String(checking));
    }
  }

  private createCheckUpdateButton(lang: LangMode): HTMLElement {
    const checking = appUpdateController.getSnapshot().manualStatus === 'checking';
    const btn = el('button', {
      className: 'btn btn-sm mobile-update-btn',
      text: pickUiText(lang, '更新', 'Update'),
      attrs: {
        type: 'button',
        'data-action': 'check-app-update',
        'aria-busy': String(checking),
        title: pickUiText(lang, '检查应用新版本', 'Check for app updates'),
        'aria-label': pickUiText(lang, '检查应用新版本', 'Check for app updates'),
      },
    }) as HTMLButtonElement;
    btn.disabled = checking;
    btn.addEventListener('click', () => {
      this.triggerManualAppUpdateCheck();
    });
    return btn;
  }

  private renderUpdateBanner(lang: LangMode): void {
    if (!this.updateBannerWrapEl) return;
    const snap = appUpdateController.getSnapshot();
    clearEl(this.updateBannerWrapEl);

    if (!snap.nativeShell) {
      this.updateBannerWrapEl.hidden = true;
      return;
    }

    const hasUpdate = Boolean(snap.availableUpdate);
    const hasStatus = snap.manualStatus !== 'idle';
    if (!hasUpdate && !hasStatus) {
      this.updateBannerWrapEl.hidden = true;
      return;
    }

    if (snap.availableUpdate) {
      const update = snap.availableUpdate;
      const isAndroid = snap.nativeShell === 'capacitor-android';
      const isWindows = snap.nativeShell === 'tauri-desktop';

      const card = el('section', {
        className: 'app-update-banner',
        attrs: {
          role: 'region',
          'aria-label': pickUiText(lang, '应用更新提示', 'App update notice'),
          'data-app-update-banner': 'available',
        },
      });

      const head = el('div', { className: 'app-update-head' });
      const titleGroup = el('div', { className: 'app-update-title-group' });
      titleGroup.appendChild(
        el('span', {
          className: 'app-update-badge mono',
          text: update.releaseTag.startsWith('v') || update.releaseTag.startsWith('V')
            ? update.releaseTag
            : `v${update.releaseTag}`,
        })
      );
      titleGroup.appendChild(
        el('strong', {
          className: 'app-update-title',
          text: pickUiText(
            lang,
            `发现 FinDeck 新版本（当前 v${update.currentVersion}）`,
            `FinDeck update available (v${update.currentVersion})`
          ),
        })
      );
      head.appendChild(titleGroup);

      const closeBtn = el('button', {
        className: 'app-update-close',
        text: '×',
        attrs: {
          type: 'button',
          'data-action': 'dismiss-app-update',
          'aria-label': pickUiText(lang, '暂不提示此版本', 'Dismiss this update'),
          title: pickUiText(lang, '暂不提示此版本', 'Dismiss this update'),
        },
      });
      closeBtn.addEventListener('click', () => {
        appUpdateController.dismissCurrentUpdate();
      });
      head.appendChild(closeBtn);
      card.appendChild(head);

      const hasDirectAsset = Boolean(update.assetName && update.downloadUrl !== update.releasePageUrl);
      const hasWinDual = Boolean(isWindows && hasDirectAsset && update.secondaryDownloadUrl);
      const bodyRow = el('div', { className: 'app-update-body' });
      bodyRow.appendChild(
        el('p', {
          className: 'app-update-desc',
          text: isAndroid
            ? pickUiText(
                lang,
                '支持直接覆盖安装，保留本地学习进度与文档。',
                'Install over your current APK to keep local study progress.'
              )
            : hasWinDual
              ? pickUiText(
                  lang,
                  '支持下载新版安装版或免安装绿色版（均在浏览器中打开下载）。',
                  'Download the latest Setup installer or Portable build in your browser.'
                )
              : isWindows
                ? pickUiText(
                    lang,
                    '点击前往浏览器下载新版桌面安装包。',
                    'Open in browser to download the latest Windows installer.'
                  )
                : pickUiText(
                    lang,
                    '点击前往发布页查看最新客户端版本。',
                    'Open the release page to view the latest version.'
                  ),
        })
      );

      const actions = el('div', { className: 'app-update-actions' });
      actions.appendChild(
        el('a', {
          className: 'btn btn-sm btn-primary app-update-cta',
          text:
            hasDirectAsset && isAndroid
              ? pickUiText(lang, '下载新版 APK', 'Download APK')
              : hasWinDual
                ? pickUiText(lang, '下载安装版', 'Setup (.exe)')
                : hasDirectAsset && isWindows
                  ? pickUiText(lang, '下载新版', 'Download')
                  : pickUiText(lang, '前往更新', 'Get Update'),
          attrs: {
            href: update.downloadUrl,
            target: '_blank',
            rel: 'noopener noreferrer',
            'data-action': 'download-app-update',
          },
        })
      );
      if (hasWinDual && update.secondaryDownloadUrl) {
        actions.appendChild(
          el('a', {
            className: 'btn btn-sm app-update-cta',
            text: pickUiText(lang, '绿色版', 'Portable'),
            attrs: {
              href: update.secondaryDownloadUrl,
              target: '_blank',
              rel: 'noopener noreferrer',
              'data-action': 'download-app-update-portable',
            },
          })
        );
      }
      if (hasDirectAsset) {
        actions.appendChild(
          el('a', {
            className: 'btn btn-sm app-update-cta',
            text: pickUiText(lang, '发布页', 'Release'),
            attrs: {
              href: update.releasePageUrl,
              target: '_blank',
              rel: 'noopener noreferrer',
              'data-action': 'open-app-update-release',
            },
          })
        );
      } else {
        const laterBtn = el('button', {
          className: 'btn btn-sm app-update-cta',
          text: pickUiText(lang, '暂不提示', 'Later'),
          attrs: {
            type: 'button',
            'data-action': 'dismiss-app-update-later',
          },
        });
        laterBtn.addEventListener('click', () => {
          appUpdateController.dismissCurrentUpdate();
        });
        actions.appendChild(laterBtn);
      }
      bodyRow.appendChild(actions);
      card.appendChild(bodyRow);

      this.updateBannerWrapEl.appendChild(card);
    }

    if (hasStatus) {
      const statusText =
        snap.manualStatus === 'checking'
          ? pickUiText(lang, '正在检查 FinDeck 新版本…', 'Checking for FinDeck updates…')
          : snap.manualStatus === 'up-to-date'
            ? pickUiText(
                lang,
                `当前已是最新版本 v${snap.currentVersion}。`,
                `You are already on the latest version (v${snap.currentVersion}).`
              )
            : snap.manualStatus === 'offline'
              ? pickUiText(
                  lang,
                  '当前处于离线状态，联网后再检查更新。',
                  'Currently offline. Connect to the internet to check for updates.'
                )
              : pickUiText(
                  lang,
                  '暂时无法连接 GitHub 检查更新，请稍后再试。',
                  'Unable to reach GitHub right now. Please try again later.'
                );

      const bar = el('div', {
        className: 'app-update-status',
        attrs: {
          role: 'status',
          'aria-live': 'polite',
          'data-app-update-banner': snap.manualStatus,
        },
      });
      bar.appendChild(el('span', { className: 'app-update-status-text', text: statusText }));
      if (snap.manualStatus !== 'checking') {
        const closeBtn = el('button', {
          className: 'app-update-close',
          text: '×',
          attrs: {
            type: 'button',
            'data-action': 'dismiss-app-update-status',
            'aria-label': pickUiText(lang, '关闭提示', 'Dismiss notice'),
          },
        });
        closeBtn.addEventListener('click', () => {
          appUpdateController.dismissManualStatus();
        });
        bar.appendChild(closeBtn);
      }
      this.updateBannerWrapEl.appendChild(bar);
    }

    this.updateBannerWrapEl.hidden = false;
  }

  private getActiveImportPreset(): { section?: CatalogSectionId; group?: string | null } | undefined {
    const ui = this.store.getUi();
    if (ui.hubDomainFilter !== 'all' && ui.hubDomainFilter !== 'private') {
      return { section: ui.hubDomainFilter, group: ui.hubGroupFilter };
    }
    return undefined;
  }

  private renderSidebar(
    lang: LangMode,
    activeTab: WorkspaceTab,
    counts: Record<WorkspaceTab, string>
  ): void {
    clearEl(this.sidebarEl);
    const ui = this.store.getUi();
    const matState = this.store.getMaterialsState();

    // Quiet Editorial Wordmark
    const brand = el('div', { className: 'sidebar-brand' });
    const brandBtn = el('button', {
      className: 'sidebar-brand-btn',
      attrs: { type: 'button', title: pickUiText(lang, '返回资料架', 'Return to Library') },
    });
    brandBtn.appendChild(el('span', { className: 'masthead-title-text', text: 'FinDeck' }));
    brandBtn.appendChild(el('span', { className: 'masthead-ver mono', text: '3.3' }));
    brandBtn.addEventListener('click', () => this.store.jumpToHub());
    brand.appendChild(brandBtn);
    this.sidebarEl.appendChild(brand);

    // Unified Context-Switching Body:
    // On Hub -> Single University Catalog Tree (zero double-sidebar!)
    // On Course/Materials -> Contextual Workspace Navigation with clear return to Catalog
    if (activeTab === 'hub') {
      this.renderSidebarCatalogTree(lang, ui.hubDomainFilter, ui.hubGroupFilter, matState);
    } else if (activeTab === 'materials') {
      this.renderSidebarMaterialsNav(lang, counts);
    } else {
      this.renderSidebarCourseNav(lang, activeTab, counts);
    }

    // Bottom Quiet Utility Footer
    const controls = el('div', { className: 'sidebar-controls' });

    const quickActions = el('div', { className: 'sidebar-quick-actions' });
    const importQuickBtn = el('button', {
      className: 'sidebar-import-link',
      text: pickUiText(lang, '+ 导入', '+ Import'),
      attrs: {
        type: 'button',
        'data-action': 'sidebar-import',
        title: pickUiText(lang, '导入文档或知识包', 'Import document or pack'),
      },
    });
    importQuickBtn.addEventListener('click', () =>
      this.store.openMaterialUploader(activeTab === 'hub' ? this.getActiveImportPreset() : undefined)
    );
    quickActions.appendChild(importQuickBtn);

    const submitQuickBtn = el('button', {
      className: 'sidebar-submit-link',
      text: pickUiText(lang, '投稿', 'Submit'),
      attrs: {
        type: 'button',
        'data-action': 'sidebar-submit',
        title: pickUiText(lang, '单向投稿箱（免登录投递文件）', 'Write-only submission portal'),
      },
    });
    submitQuickBtn.addEventListener('click', () => this.store.openSubmissionPortal());
    quickActions.appendChild(submitQuickBtn);
    controls.appendChild(quickActions);

    if (!isRunningInNativeAppShell()) {
      controls.appendChild(this.createInstallAppButton(lang, false));
    }

    const compactRow = el('div', { className: 'sidebar-compact-controls' });
    compactRow.appendChild(this.createLangSegmented(lang, true));
    compactRow.appendChild(this.createThemeButton(lang, true));
    controls.appendChild(compactRow);

    const utilRow = el('div', { className: 'sidebar-util-links' });
    const backupLink = el('button', {
      className: 'sidebar-text-link',
      text: pickUiText(lang, '数据备份', 'Backup'),
      attrs: { type: 'button', 'data-action': 'sidebar-backup' },
    });
    backupLink.addEventListener('click', () => this.store.openBackupUtility());
    utilRow.appendChild(backupLink);
    utilRow.appendChild(el('span', { className: 'sidebar-util-dot', text: '·' }));
    const sampleLink = el('button', {
      className: 'sidebar-text-link',
      text: pickUiText(lang, '示例包', 'Sample'),
      attrs: { type: 'button', 'data-action': 'hub-download-sample' },
    });
    sampleLink.addEventListener('click', () => {
      const runSampleDownload = () => {
        void downloadSamplePack(this.store.getLang())
          .then(() => {
            this.restoreStageIfShowingChunkBanner();
          })
          .catch((err) => {
            this.renderChunkErrorBanner(err, runSampleDownload);
          });
      };
      runSampleDownload();
    });
    utilRow.appendChild(sampleLink);
    if (isRunningInNativeAppShell()) {
      utilRow.appendChild(el('span', { className: 'sidebar-util-dot', text: '·' }));
      const checking = appUpdateController.getSnapshot().manualStatus === 'checking';
      const checkUpdateLink = el('button', {
        className: 'sidebar-text-link',
        text: pickUiText(lang, '检查更新', 'Updates'),
        attrs: {
          type: 'button',
          'data-action': 'check-app-update',
          'aria-busy': String(checking),
          title: pickUiText(lang, '检查应用新版本', 'Check for app updates'),
        },
      }) as HTMLButtonElement;
      checkUpdateLink.disabled = checking;
      checkUpdateLink.addEventListener('click', () => {
        this.triggerManualAppUpdateCheck();
      });
      utilRow.appendChild(checkUpdateLink);
    }
    controls.appendChild(utilRow);

    this.sidebarEl.appendChild(controls);
  }

  private renderSidebarCatalogTree(
    lang: LangMode,
    activeFilter: HubCatalogFilter,
    activeGroup: string | null,
    matState: ReturnType<AppStore['getMaterialsState']>
  ): void {
    const overview = buildCatalogTreeOverview(matState.items, lang);
    const nav = el('nav', {
      className: 'sidebar-catalog-tree',
      attrs: {
        role: 'navigation',
        'aria-label': pickUiText(lang, '大学事项目录', 'Library catalog'),
        'data-hub-nav': 'sidebar',
      },
    });

    // All Documents entry
    const allActive = activeFilter === 'all' && !activeGroup;
    const allBtn = el('button', {
      className: `sidebar-tree-btn sidebar-tree-all${allActive ? ' active' : ''}`,
      attrs: {
        type: 'button',
        'data-hub-filter': 'all',
        'aria-pressed': String(allActive),
      },
    });
    allBtn.appendChild(
      el('span', {
        className: 'sidebar-tree-label',
        text: pickUiText(lang, '全部资料', 'All Library'),
      })
    );
    allBtn.appendChild(
      el('span', { className: 'sidebar-tree-count mono', text: String(overview.totalAllCount) })
    );
    allBtn.addEventListener('click', () => this.store.setHubCatalogScope('all', null));
    nav.appendChild(allBtn);

    nav.appendChild(
      el('div', {
        className: 'sidebar-group-label',
        text: pickUiText(lang, '分类目录', 'SECTIONS'),
      })
    );

    // 5 University Top-Level Sections + Collapsible 2nd-Level Subgroups
    for (const sec of overview.sections) {
      const secId = sec.meta.id;
      const hasGroups = sec.groups.length > 0;
      const isCollapsed = this.collapsedSidebarSections.has(secId);
      const isSectionActive = activeFilter === secId && !activeGroup;

      const row = el('div', { className: 'sidebar-tree-row' });
      if (hasGroups) {
        const caret = el('button', {
          className: 'sidebar-tree-caret',
          attrs: {
            type: 'button',
            'data-sidebar-toggle': secId,
            'aria-expanded': String(!isCollapsed),
            'aria-label': isCollapsed
              ? pickUiText(lang, '展开二级分组', 'Expand subgroups')
              : pickUiText(lang, '收起二级分组', 'Collapse subgroups'),
          },
        });
        caret.appendChild(createChevronSvg(!isCollapsed));
        caret.addEventListener('click', () => {
          if (this.collapsedSidebarSections.has(secId)) {
            this.collapsedSidebarSections.delete(secId);
          } else {
            this.collapsedSidebarSections.add(secId);
          }
          this.lastChromeKey = '';
          this.render();
        });
        row.appendChild(caret);
      } else {
        row.appendChild(el('span', { className: 'sidebar-tree-spacer', attrs: { 'aria-hidden': 'true' } }));
      }

      const secBtn = el('button', {
        className: `sidebar-tree-btn${isSectionActive ? ' active' : ''}${sec.totalCount === 0 ? ' is-empty' : ''}`,
        attrs: {
          type: 'button',
          'data-hub-filter': secId,
          'aria-pressed': String(isSectionActive),
        },
      });
      secBtn.appendChild(
        el('span', {
          className: 'sidebar-tree-label',
          text: pickUiText(lang, sec.meta.labelZh, sec.meta.labelEn),
        })
      );
      secBtn.appendChild(
        el('span', {
          className: `sidebar-tree-count mono${sec.totalCount === 0 ? ' is-zero' : ''}`,
          text: String(sec.totalCount),
        })
      );
      secBtn.addEventListener('click', () => {
        if (hasGroups && this.collapsedSidebarSections.has(secId)) {
          this.collapsedSidebarSections.delete(secId);
        }
        this.store.setHubCatalogScope(secId, null);
      });
      row.appendChild(secBtn);
      nav.appendChild(row);

      if (hasGroups && !isCollapsed) {
        const subList = el('ul', { className: 'sidebar-tree-sublist' });
        for (const grp of sec.groups) {
          const isGrpActive = activeFilter === secId && activeGroup === grp.name;
          const li = el('li');
          const subBtn = el('button', {
            className: `sidebar-tree-subbtn${isGrpActive ? ' active' : ''}`,
            attrs: {
              type: 'button',
              'data-hub-section': secId,
              'data-hub-group': grp.name,
              'aria-pressed': String(isGrpActive),
              title: grp.name,
            },
          });
          subBtn.appendChild(el('span', { className: 'sidebar-tree-label', text: grp.name }));
          subBtn.appendChild(
            el('span', { className: 'sidebar-tree-count mono', text: String(grp.count) })
          );
          subBtn.addEventListener('click', () => this.store.setHubCatalogScope(secId, grp.name));
          li.appendChild(subBtn);
          subList.appendChild(li);
        }
        nav.appendChild(subList);
      }
    }

    nav.appendChild(el('div', { className: 'sidebar-divider' }));

    // Private Passcode Zone below hairline divider
    const privActive = activeFilter === 'private';
    const privBtn = el('button', {
      className: `sidebar-tree-btn sidebar-tree-private${privActive ? ' active' : ''}${overview.privateCount === 0 ? ' is-empty' : ''}`,
      attrs: {
        type: 'button',
        'data-hub-filter': 'private',
        'aria-pressed': String(privActive),
      },
    });
    const privLabelWrap = el('span', { className: 'sidebar-tree-label' });
    privLabelWrap.textContent = matState.unlockedPrivateCount > 0
      ? pickUiText(lang, '口令私密 · 已解锁', 'Private · Unlocked')
      : pickUiText(lang, '口令私密', 'Private');
    privBtn.appendChild(privLabelWrap);
    privBtn.appendChild(
      el('span', {
        className: `sidebar-tree-count mono${overview.privateCount === 0 ? ' is-zero' : ''}`,
        text: String(overview.privateCount),
      })
    );
    privBtn.addEventListener('click', () => this.store.setHubCatalogScope('private', null));
    nav.appendChild(privBtn);

    // Direct entry to Documents & Policy workbench even when Hub has 0 documents
    const docsHubBtn = el('button', {
      className: `sidebar-tree-btn sidebar-tree-docs${matState.items.length === 0 ? ' is-empty' : ''}`,
      attrs: {
        type: 'button',
        'data-tab': 'materials',
      },
    });
    docsHubBtn.appendChild(
      el('span', {
        className: 'sidebar-tree-label',
        text: pickUiText(lang, '文档与规章', 'Docs & Policy'),
      })
    );
    docsHubBtn.appendChild(
      el('span', {
        className: `sidebar-tree-count mono${matState.items.length === 0 ? ' is-zero' : ''}`,
        text: String(matState.items.length),
      })
    );
    docsHubBtn.addEventListener('pointerenter', () => this.prefetchTab('materials'), { passive: true });
    docsHubBtn.addEventListener('click', () => this.store.setTab('materials'));
    nav.appendChild(docsHubBtn);

    this.sidebarEl.appendChild(nav);
  }

  private renderSidebarCourseNav(
    lang: LangMode,
    activeTab: WorkspaceTab,
    counts: Record<WorkspaceTab, string>
  ): void {
    const backBtn = el('button', {
      className: 'sidebar-back-btn',
      text: `← ${pickUiText(lang, '返回资料架', 'All Library')}`,
      attrs: { type: 'button', 'data-tab': 'hub', 'data-action': 'sidebar-back-hub' },
    });
    backBtn.addEventListener('click', () => this.store.jumpToHub());
    this.sidebarEl.appendChild(backBtn);

    // Course Mastery Widget (strictly scoped to the active course's own cards & quizzes)
    const progress = this.store.getProgress();
    const course = this.store.getCourseMetaById(this.store.getActiveCourseId());
    const summary = computeCourseProgress(
      course.cardIndex.map((c) => c.id),
      course.quizIds,
      progress
    );

    const masteryCard = el('div', {
      className: 'sidebar-card mastery-widget',
      attrs: {
        'data-mastery-pct': String(summary.completedPct),
        title: pickUiText(
          lang,
          `学习进度 ${summary.completedPct}%（已练 ${summary.completedUnits}/${summary.totalUnits} · 掌握/答对 ${summary.masteredUnits}/${summary.totalUnits}）｜绿=掌握/答对，琥珀=学习中/待复盘`,
          `Progress ${summary.completedPct}% (${summary.completedUnits}/${summary.totalUnits} studied · ${summary.masteredUnits}/${summary.totalUnits} mastered) | Green: mastered/correct, Amber: learning/wrong`
        ),
      },
    });
    const ringHost = el('div', { className: 'mastery-ring-slot' });
    const ringData = {
      masteredCards: summary.masteredCards,
      learningCards: summary.learningCards,
      totalCards: summary.totalCards,
      quizCorrect: summary.quizCorrect,
      quizWrong: summary.quizWrong,
      quizTotal: summary.quizTotal,
      lang,
    };
    if (this.renderMasteryRingFn) {
      ringHost.appendChild(this.renderMasteryRingFn(ringData));
    } else {
      void import('./svgCharts')
        .then((m) => {
          const renderRing = requireModuleExport<
            typeof import('./svgCharts').renderMasteryRingSvg
          >(m, 'renderMasteryRingSvg');
          this.renderMasteryRingFn = renderRing;
          if (ringHost.isConnected && ringHost.childElementCount === 0) {
            ringHost.appendChild(renderRing(ringData));
          }
        })
        .catch(() => undefined);
    }
    masteryCard.appendChild(ringHost);
    const stats = el('div', { className: 'mastery-stats' });
    stats.appendChild(
      el('strong', {
        text: pickUiText(lang, course.titleZh, course.titleEn),
      })
    );
    stats.appendChild(
      el('span', {
        className: 'mono',
        attrs: { 'data-mastery-cards': `${summary.studiedCards}/${summary.totalCards}` },
        text:
          summary.studiedCards > 0
            ? pickUiText(
                lang,
                `闪卡 ${summary.studiedCards}/${summary.totalCards} · 熟${summary.masteredCards}`,
                `Cards ${summary.studiedCards}/${summary.totalCards} · ✓${summary.masteredCards}`
              )
            : pickUiText(
                lang,
                `闪卡 0/${summary.totalCards}`,
                `Cards 0/${summary.totalCards}`
              ),
      })
    );
    stats.appendChild(
      el('span', {
        className: 'mono',
        attrs: { 'data-mastery-quiz': `${summary.quizAnswered}/${summary.quizTotal}` },
        text:
          summary.quizAnswered > 0
            ? pickUiText(
                lang,
                `测验 ${summary.quizAnswered}/${summary.quizTotal} · 对${summary.quizCorrect}`,
                `Quiz ${summary.quizAnswered}/${summary.quizTotal} · ✓${summary.quizCorrect}`
              )
            : pickUiText(
                lang,
                `测验 0/${summary.quizTotal}`,
                `Quiz 0/${summary.quizTotal}`
              ),
      })
    );
    masteryCard.appendChild(stats);
    this.sidebarEl.appendChild(masteryCard);

    const nav = el('nav', { className: 'sidebar-nav', attrs: { role: 'tablist' } });
    nav.appendChild(
      el('div', {
        className: 'sidebar-group-label',
        text: pickUiText(lang, '课程工作台', 'COURSE WORKBENCH'),
      })
    );

    const renderTabBtn = (tab: TabMeta) => {
      const isActive = activeTab === tab.key;
      const btn = el('button', {
        className: `sidebar-tab-btn${isActive ? ' active' : ''}`,
        attrs: {
          type: 'button',
          role: 'tab',
          'data-tab': tab.key,
          'aria-selected': String(isActive),
        },
      });
      btn.appendChild(el('span', { text: pickUiText(lang, tab.zh, tab.en) }));
      btn.appendChild(el('span', { className: 'tab-count-pill', text: counts[tab.key] }));
      btn.addEventListener('pointerenter', () => this.prefetchTab(tab.key), { passive: true });
      btn.addEventListener('click', () => this.store.setTab(tab.key));
      nav.appendChild(btn);
    };

    for (const tab of TABS.filter(
      (t) => t.group === 'course' && (t.key !== 'tools' || course.hasTools || activeTab === 'tools')
    )) {
      renderTabBtn(tab);
    }

    // Course switcher: built-in courses + uploaded dynamic courses share the same workbench shape
    const allCourses = this.store.getAllWorkbenchCourses();
    nav.appendChild(
      el('div', {
        className: 'sidebar-group-label',
        text: pickUiText(lang, '切换课程', 'SWITCH COURSE'),
      })
    );
    for (const other of allCourses) {
      const isCurrent = other.id === course.id;
      const cBtn = el('button', {
        className: `sidebar-tab-btn${isCurrent ? ' active' : ''}`,
        attrs: {
          type: 'button',
          'data-course-switch': other.id,
          'aria-pressed': String(isCurrent),
        },
      });
      cBtn.appendChild(el('span', { text: pickUiText(lang, other.titleZh, other.titleEn) }));
      cBtn.appendChild(
        el('span', {
          className: 'tab-count-pill',
          text: other.kpIndex.length > 0 ? String(other.kpIndex.length) : 'PACK',
        })
      );
      cBtn.addEventListener('click', () => {
        const keepTab =
          activeTab === 'cards' || activeTab === 'quiz'
            ? activeTab
            : activeTab === 'tools' && other.hasTools
              ? 'tools'
              : 'notes';
        this.store.openCourse(other.id, keepTab);
      });
      nav.appendChild(cBtn);
    }

    if (course.isDynamic && course.materialId) {
      const manageBtn = el('button', {
        className: 'sidebar-tab-btn',
        attrs: { type: 'button', 'data-action': 'manage-dynamic-course' },
      });
      manageBtn.appendChild(
        el('span', { text: pickUiText(lang, '管理 / 导出本课程包', 'Manage / Export Pack') })
      );
      manageBtn.appendChild(el('span', { className: 'tab-count-pill', text: 'JSON' }));
      manageBtn.addEventListener('click', () =>
        this.store.jumpToMaterial(course.materialId!, { readerMode: 'analysis' })
      );
      nav.appendChild(manageBtn);
    }

    nav.appendChild(el('div', { className: 'sidebar-divider' }));
    for (const tab of TABS.filter((t) => t.group === 'docs')) {
      renderTabBtn(tab);
    }

    this.sidebarEl.appendChild(nav);
  }

  private renderSidebarMaterialsNav(
    lang: LangMode,
    counts: Record<WorkspaceTab, string>
  ): void {
    const backBtn = el('button', {
      className: 'sidebar-back-btn',
      text: `← ${pickUiText(lang, '返回资料架', 'All Library')}`,
      attrs: { type: 'button', 'data-tab': 'hub', 'data-action': 'sidebar-back-hub' },
    });
    backBtn.addEventListener('click', () => this.store.jumpToHub());
    this.sidebarEl.appendChild(backBtn);

    const nav = el('nav', { className: 'sidebar-nav', attrs: { role: 'tablist' } });
    nav.appendChild(
      el('div', {
        className: 'sidebar-group-label',
        text: pickUiText(lang, '文档工作台', 'DOCUMENT READER'),
      })
    );

    const docsTab = TABS.find((t) => t.key === 'materials')!;
    const activeDocBtn = el('button', {
      className: 'sidebar-tab-btn active',
      attrs: {
        type: 'button',
        role: 'tab',
        'data-tab': 'materials',
        'aria-selected': 'true',
      },
    });
    activeDocBtn.appendChild(el('span', { text: pickUiText(lang, docsTab.zh, docsTab.en) }));
    activeDocBtn.appendChild(el('span', { className: 'tab-count-pill', text: counts.materials }));
    nav.appendChild(activeDocBtn);

    // Quick section directory links back into Hub
    const overview = buildCatalogTreeOverview(this.store.getMaterialsState().items, lang);
    nav.appendChild(
      el('div', {
        className: 'sidebar-group-label',
        text: pickUiText(lang, '快速切回分类', 'JUMP TO SECTION'),
      })
    );
    for (const sec of overview.sections) {
      const sBtn = el('button', {
        className: `sidebar-tree-btn${sec.totalCount === 0 ? ' is-empty' : ''}`,
        attrs: { type: 'button' },
      });
      sBtn.appendChild(
        el('span', {
          className: 'sidebar-tree-label',
          text: pickUiText(lang, sec.meta.labelZh, sec.meta.labelEn),
        })
      );
      sBtn.appendChild(
        el('span', {
          className: `sidebar-tree-count mono${sec.totalCount === 0 ? ' is-zero' : ''}`,
          text: String(sec.totalCount),
        })
      );
      sBtn.addEventListener('click', () => {
        this.store.setHubCatalogScope(sec.meta.id, null);
        this.store.jumpToHub();
      });
      nav.appendChild(sBtn);
    }

    nav.appendChild(el('div', { className: 'sidebar-divider' }));
    for (const course of this.store.getAllWorkbenchCourses()) {
      const courseJump = el('button', {
        className: 'sidebar-tab-btn',
        attrs: { type: 'button', 'data-tab': 'notes', 'data-course-switch': course.id },
      });
      courseJump.appendChild(
        el('span', { text: pickUiText(lang, course.titleZh, course.titleEn) })
      );
      courseJump.appendChild(
        el('span', {
          className: 'tab-count-pill',
          text: course.kpIndex.length > 0 ? String(course.kpIndex.length) : 'PACK',
        })
      );
      courseJump.addEventListener('click', () => this.store.openCourse(course.id, 'notes'));
      nav.appendChild(courseJump);
    }

    this.sidebarEl.appendChild(nav);
  }

  private renderBreadcrumb(lang: LangMode, activeTab: WorkspaceTab): void {
    clearEl(this.breadcrumbEl);
    if (activeTab === 'hub') {
      this.breadcrumbEl.hidden = true;
      return;
    }

    this.breadcrumbEl.hidden = false;
    const homeBtn = el('button', {
      className: 'breadcrumb-btn',
      text: `← ${pickUiText(lang, '资料架', 'Library')}`,
      attrs: { type: 'button', 'data-action': 'breadcrumb-home' },
    });
    homeBtn.addEventListener('click', () => this.store.jumpToHub());
    this.breadcrumbEl.appendChild(homeBtn);
    this.breadcrumbEl.appendChild(el('span', { className: 'breadcrumb-sep', text: '/' }));

    if (activeTab === 'materials') {
      const ui = this.store.getUi();
      const mat = this.store
        .getMaterialsState()
        .items.find((m) => m.id === ui.selectedMaterialId);
      const docTag = mat
        ? mat.docType === 'policy'
          ? pickUiText(lang, '规章制度', 'POLICY')
          : mat.docType === 'course'
            ? pickUiText(lang, '学科课件', 'COURSE')
            : pickUiText(lang, '通用资料', 'GENERAL')
        : '';
      const label = mat
        ? `${docTag} · ${mat.title}`
        : pickUiText(lang, '多文体文档与规章', 'Documents & Policies');
      this.breadcrumbEl.appendChild(
        el('span', { className: 'breadcrumb-current', text: label })
      );
      return;
    }

    const tabMeta = TABS.find((t) => t.key === activeTab);
    const activeCourse = this.store.getCourseMetaById(this.store.getActiveCourseId());
    if (activeTab === 'tools') {
      const sbId = this.store.getUi().activeSandboxId;
      if (!activeCourse.hasTools || sbId === 'backup') {
        if (sbId === 'backup') {
          const dirBtn = el('button', {
            className: 'breadcrumb-link',
            text: pickUiText(lang, '课程工具沙盒', 'Course Sandboxes'),
            attrs: { type: 'button' },
          });
          dirBtn.addEventListener('click', () => this.store.openSandbox(null));
          this.breadcrumbEl.appendChild(dirBtn);
          this.breadcrumbEl.appendChild(el('span', { className: 'breadcrumb-sep', text: '/' }));
          this.breadcrumbEl.appendChild(
            el('span', {
              className: 'breadcrumb-current',
              text: pickUiText(lang, '数据备份与迁移', 'Progress Backup'),
            })
          );
          return;
        }
        this.breadcrumbEl.appendChild(
          el('span', {
            className: 'breadcrumb-current',
            text: pickUiText(lang, '课程工具沙盒', 'Course Sandboxes'),
          })
        );
        return;
      }
      this.breadcrumbEl.appendChild(
        el('span', {
          className: 'breadcrumb-mid',
          text: pickUiText(lang, activeCourse.titleZh, activeCourse.titleEn),
        })
      );
      this.breadcrumbEl.appendChild(el('span', { className: 'breadcrumb-sep', text: '/' }));
      if (sbId) {
        const sb = getSandboxById(sbId);
        const dirBtn = el('button', {
          className: 'breadcrumb-link',
          text: tabMeta ? pickUiText(lang, tabMeta.zh, tabMeta.en) : activeTab,
          attrs: { type: 'button' },
        });
        dirBtn.addEventListener('click', () => this.store.openSandbox(null));
        this.breadcrumbEl.appendChild(dirBtn);
        if (sb) {
          this.breadcrumbEl.appendChild(el('span', { className: 'breadcrumb-sep', text: '/' }));
          this.breadcrumbEl.appendChild(
            el('span', {
              className: 'breadcrumb-current',
              text: `${sb.code} · ${pickUiText(lang, sb.titleZh, sb.titleEn)}`,
            })
          );
        }
        return;
      }
      this.breadcrumbEl.appendChild(
        el('span', {
          className: 'breadcrumb-current',
          text: tabMeta ? pickUiText(lang, tabMeta.zh, tabMeta.en) : activeTab,
        })
      );
      return;
    }
    this.breadcrumbEl.appendChild(
      el('span', {
        className: 'breadcrumb-mid',
        text: pickUiText(lang, activeCourse.titleZh, activeCourse.titleEn),
      })
    );
    this.breadcrumbEl.appendChild(el('span', { className: 'breadcrumb-sep', text: '/' }));
    this.breadcrumbEl.appendChild(
      el('span', {
        className: 'breadcrumb-current',
        text: tabMeta ? pickUiText(lang, tabMeta.zh, tabMeta.en) : activeTab,
      })
    );
  }

  private renderMobileChrome(lang: LangMode, activeTab: WorkspaceTab): void {
    clearEl(this.mobileHeaderEl);
    const top = el('div', { className: 'mobile-header-top' });
    const brandBtn = el('button', {
      className: 'mobile-brand-btn',
      attrs: { type: 'button', title: pickUiText(lang, '返回资料架', 'Return to Library') },
    });
    brandBtn.appendChild(el('span', { className: 'mobile-brand-word', text: 'FinDeck' }));
    brandBtn.appendChild(el('span', { className: 'masthead-ver mono', text: '3.3' }));
    brandBtn.addEventListener('click', () => this.store.jumpToHub());
    top.appendChild(brandBtn);

    const controls = el('div', { className: 'mobile-header-controls' });
    if (isRunningInNativeAppShell()) {
      controls.appendChild(this.createCheckUpdateButton(lang));
    } else {
      controls.appendChild(this.createInstallAppButton(lang, true));
    }
    controls.appendChild(this.createLangSegmented(lang, true));
    controls.appendChild(this.createThemeButton(lang, true));
    top.appendChild(controls);
    this.mobileHeaderEl.appendChild(top);

    // Context-Aware Mobile Bottom Nav (Zero crowding & zero overlap at 360px/390px!)
    clearEl(this.mobileBottomNavEl);
    const isCourseWorkspace =
      activeTab === 'notes' ||
      activeTab === 'cards' ||
      activeTab === 'quiz' ||
      activeTab === 'tools';

    const activeCourseMeta = this.store.getCourseMetaById(this.store.getActiveCourseId());
    const mobileTabs: Array<{
      key: WorkspaceTab;
      zh: string;
      en: string;
    }> = isCourseWorkspace
      ? [
          { key: 'hub', zh: '目录', en: 'Index' },
          { key: 'notes', zh: '笔记', en: 'Notes' },
          { key: 'cards', zh: '闪卡', en: 'Cards' },
          { key: 'quiz', zh: '测验', en: 'Quiz' },
          ...(activeCourseMeta.hasTools || activeTab === 'tools'
            ? [{ key: 'tools' as WorkspaceTab, zh: activeCourseMeta.hasTools ? '沙盒' : '工具', en: 'Tools' }]
            : []),
        ]
      : [
          { key: 'hub', zh: '资料架', en: 'Library' },
          { key: 'materials', zh: '文档', en: 'Docs' },
          { key: 'notes', zh: '课程', en: 'Course' },
          { key: 'tools', zh: '工具', en: 'Tools' },
        ];

    this.mobileBottomNavEl.className = `mobile-bottom-nav ${mobileTabs.length === 5 ? 'cols-5' : 'cols-4'}`;

    for (const tab of mobileTabs) {
      const isActive = activeTab === tab.key;
      const btn = el('button', {
        className: `mobile-nav-btn${isActive ? ' active' : ''}`,
        attrs: {
          type: 'button',
          role: 'tab',
          'data-tab': tab.key,
          'aria-selected': String(isActive),
        },
      });
      btn.appendChild(
        el('span', {
          className: 'mobile-nav-label',
          text: lang === 'en' ? tab.en : tab.zh,
        })
      );
      btn.addEventListener('pointerenter', () => this.prefetchTab(tab.key), { passive: true });
      btn.addEventListener('click', () => this.store.setTab(tab.key));
      this.mobileBottomNavEl.appendChild(btn);
    }
  }

  private async ensureGlobalSearchReady(): Promise<void> {
    const hasUnhydratedDyn = this.store
      .getAllWorkbenchCourses()
      .some((c) => c.isDynamic && !c.hydrated);
    if (this.searchMod && this.store.getMergedLoadedWorkbenchCorpus() && !hasUnhydratedDyn) {
      return;
    }
    const seq = ++this.searchLoadSeq;
    try {
      const [mod] = await Promise.all([
        import('../core/search'),
        loadAllCourseCorpora(),
        this.store.ensureMaterialsLoaded(true).then(() => this.store.ensureAllDynamicCoursesLoaded()),
      ]);
      this.searchMod = mod;
      if (seq === this.searchLoadSeq) {
        const ui = this.store.getUi();
        if (ui.activeTab !== 'hub' && ui.searchQuery.trim()) {
          this.renderSearchDropdown(this.store.getLang(), ui.searchQuery);
        }
      }
    } catch {
      // ignore transient search preload failure; renderSearchDropdown displays fallback
    }
  }

  private renderSearchDropdown(lang: LangMode, query: string): void {
    this.searchInputEl.placeholder = pickUiText(
      lang,
      '搜知识点、公式、规章与条款…',
      'Search notes, formulas, policies…'
    );
    if (this.searchInputEl.value !== query) {
      this.searchInputEl.value = query;
    }

    clearEl(this.searchDropdownEl);
    if (!query.trim()) {
      this.searchDropdownEl.hidden = true;
      return;
    }

    this.searchDropdownEl.hidden = false;
    const corpus = this.store.getMergedLoadedWorkbenchCorpus();
    if (!this.searchMod || !corpus) {
      this.searchDropdownEl.appendChild(
        el('div', {
          className: 'search-hit-meta',
          text: pickUiText(lang, '正在载入全库索引…', 'Loading library index…'),
        })
      );
      void this.ensureGlobalSearchReady();
      return;
    }

    const hits = this.searchMod.searchCurriculum(query, {
      knowledgePoints: corpus.knowledgePoints,
      flashcards: corpus.flashcards,
      quizzes: corpus.quizzes,
    });
    const materialHits = this.searchMod.searchMaterials(
      query,
      this.store.getMaterialsState().items,
      lang
    );

    const totalHits =
      hits.knowledgePoints.length +
      hits.flashcards.length +
      hits.quizzes.length +
      materialHits.length;

    if (totalHits === 0) {
      this.searchDropdownEl.appendChild(
        el('div', {
          className: 'search-hit-meta',
          text: pickLangText(lang, '未找到匹配内容。', 'No matching results across courses or policies.'),
        })
      );
      return;
    }

    if (materialHits.length > 0) {
      this.searchDropdownEl.appendChild(
        el('div', {
          className: 'search-group-title',
          text: pickUiText(lang, '文档与规章', 'Documents & Policies'),
        })
      );
      for (const h of materialHits.slice(0, 6)) {
        const typeLabel =
          h.item.docType === 'policy'
            ? pickUiText(lang, '规章', 'POLICY')
            : h.item.docType === 'course'
              ? pickUiText(lang, '课程', 'COURSE')
              : pickUiText(lang, '资料', 'GENERAL');
        const btn = el('button', { className: 'search-hit-btn', attrs: { type: 'button' } });
        btn.appendChild(
          el('span', {
            className: 'search-hit-title',
            text: h.item.title,
          })
        );
        btn.appendChild(
          el('span', {
            className: 'search-hit-meta',
            text: h.matchLabel
              ? `[${typeLabel}] ${h.matchLabel}`
              : `[${typeLabel}] ${h.item.fileName}`,
          })
        );
        btn.addEventListener('click', () => {
          this.searchInputEl.value = '';
          if (isDynamicCourseMaterial(h.item)) {
            this.store.openCourse(dynamicCourseIdFromMaterial(h.item.id), 'notes');
          } else {
            this.store.jumpToMaterial(h.item.id, {
              anchor: h.matchAnchor,
              readerMode: 'split',
            });
          }
        });
        this.searchDropdownEl.appendChild(btn);
      }
    }

    if (hits.knowledgePoints.length > 0) {
      this.searchDropdownEl.appendChild(
        el('div', {
          className: 'search-group-title',
          text: pickUiText(lang, '课程知识点', 'Knowledge Points'),
        })
      );
      for (const h of hits.knowledgePoints.slice(0, 5)) {
        const btn = el('button', { className: 'search-hit-btn', attrs: { type: 'button' } });
        btn.appendChild(
          el('span', {
            className: 'search-hit-title',
            text: pickLangText(lang, h.item.titleZh, h.item.titleEn),
          })
        );
        const kpFormula = lang === 'en' ? (h.item.formulaEn ?? h.item.formula) : h.item.formula;
        const formulaHint =
          kpFormula &&
          kpFormula.toLowerCase().includes(query.trim().toLowerCase())
            ? ` · ${kpFormula.split('\n')[0].slice(0, 64)}`
            : '';
        const owningCourse = this.store.getCourseMetaById(
          this.store.findCourseIdForItem(h.item.id)
        );
        btn.appendChild(
          el('span', {
            className: 'search-hit-meta',
            text: `${pickUiText(lang, owningCourse.titleZh, owningCourse.titleEn)} · ${pickLangText(lang, h.item.modLabelZh, h.item.modLabelEn)}${formulaHint}`,
          })
        );
        btn.addEventListener('click', () => {
          this.searchInputEl.value = '';
          this.store.jumpToKp(h.item.id);
        });
        this.searchDropdownEl.appendChild(btn);
      }
    }

    if (hits.flashcards.length > 0) {
      this.searchDropdownEl.appendChild(
        el('div', {
          className: 'search-group-title',
          text: pickLangText(lang, '记忆卡 Flashcards', 'Flashcards'),
        })
      );
      for (const h of hits.flashcards.slice(0, 4)) {
        const btn = el('button', { className: 'search-hit-btn', attrs: { type: 'button' } });
        btn.appendChild(
          el('span', {
            className: 'search-hit-title',
            text: pickLangText(lang, h.item.qZh, h.item.qEn),
          })
        );
        btn.appendChild(
          el('span', {
            className: 'search-hit-meta',
            text: `${h.item.id.toUpperCase()} · ${h.item.mod.toUpperCase()} → ${h.item.kpId}`,
          })
        );
        btn.addEventListener('click', () => {
          this.searchInputEl.value = '';
          this.store.jumpToModuleCards(h.item.mod, this.store.findCourseIdForItem(h.item.id));
        });
        this.searchDropdownEl.appendChild(btn);
      }
    }

    if (hits.quizzes.length > 0) {
      this.searchDropdownEl.appendChild(
        el('div', {
          className: 'search-group-title',
          text: pickLangText(lang, '测验题 Quizzes', 'Quizzes'),
        })
      );
      for (const h of hits.quizzes.slice(0, 4)) {
        const btn = el('button', { className: 'search-hit-btn', attrs: { type: 'button' } });
        btn.appendChild(
          el('span', {
            className: 'search-hit-title',
            text: pickLangText(lang, h.item.qZh, h.item.qEn),
          })
        );
        btn.appendChild(
          el('span', {
            className: 'search-hit-meta',
            text: `${h.item.id.toUpperCase()} · ${pickLangText(lang, h.item.topicZh, h.item.topicEn)}`,
          })
        );
        btn.addEventListener('click', () => {
          this.searchInputEl.value = '';
          this.store.jumpToModuleQuiz(h.item.mod, this.store.findCourseIdForItem(h.item.id));
        });
        this.searchDropdownEl.appendChild(btn);
      }
    }
  }

  render(): void {
    const ui = this.store.getUi();
    const progress = this.store.getProgress();
    const lang = progress.lang;
    this.skipLinkEl.textContent = pickUiText(lang, '跳到主内容', 'Skip to main content');
    this.renderUpdateBanner(lang);

    // Hide top global search on Hub so only the dedicated homepage search bar is visible (strictly === 1)
    const isHub = ui.activeTab === 'hub';
    this.searchWrapEl.hidden = isHub;
    if (isHub) {
      this.searchDropdownEl.hidden = true;
    } else {
      this.renderSearchDropdown(lang, ui.searchQuery);
    }

    const isDesktop =
      this.desktopMediaQuery?.matches ??
      (typeof window !== 'undefined' ? window.innerWidth >= 960 : true);

    const chromeKey = JSON.stringify([
      isDesktop,
      ui.activeTab,
      ui.activeCourseId,
      ui.activeSandboxId,
      ui.hubDomainFilter,
      ui.hubGroupFilter,
      ui.selectedMaterialId,
      this.store.getMutationRevision(),
      progress.lang,
      progress.theme,
    ]);
    if (chromeKey !== this.lastChromeKey) {
      this.lastChromeKey = chromeKey;
      if (isDesktop) {
        clearEl(this.mobileHeaderEl);
        clearEl(this.mobileBottomNavEl);
        const counts = this.getTabCounts();
        this.renderSidebar(lang, ui.activeTab, counts);
      } else {
        clearEl(this.sidebarEl);
        this.renderMobileChrome(lang, ui.activeTab);
      }
      this.renderBreadcrumb(lang, ui.activeTab);
    }

    const stageKey = JSON.stringify([
      ui.activeTab,
      ui.activeCourseId,
      ui.activeSandboxId,
      ui.hubDomainFilter,
      ui.hubGroupFilter,
      ui.hubSortMode,
      ui.notesModFilter,
      ui.notesBookmarksOnly,
      ui.notesSplitOpen,
      ui.cardsModFilter,
      ui.cardsQueueMode,
      ui.quizModFilter,
      ui.quizWrongOnly,
      ui.quizSplitOpen,
      ui.materialsDocTypeFilter,
      ui.materialsModFilter,
      ui.materialsFormatFilter,
      ui.selectedMaterialId,
      ui.highlightedKpId,
      this.store.getJumpNonce(),
      this.store.getMutationRevision(),
      progress.lang,
      progress.theme,
    ]);
    if (stageKey === this.lastStageKey) {
      return;
    }
    this.lastStageKey = stageKey;

    const tabChanged = this.lastActiveTab !== null && this.lastActiveTab !== ui.activeTab;
    const courseChanged =
      this.lastActiveCourseId !== null && this.lastActiveCourseId !== ui.activeCourseId;
    this.lastActiveTab = ui.activeTab;
    this.lastActiveCourseId = ui.activeCourseId;

    if (ui.activeTab !== 'materials') {
      this.materialsView?.dispose();
    }
    if (ui.activeTab !== 'notes') {
      this.notesView?.dispose();
    }
    if (ui.activeTab !== 'tools') {
      this.toolsView?.dispose();
    }

    if (ui.activeTab === 'hub') {
      this.stageLoadSeq += 1;
      this.hubView.render(this.stageEl);
    } else {
      const targetTab: LazyStageTab = ui.activeTab;
      const syncView =
        targetTab === 'notes'
          ? this.notesView
          : targetTab === 'cards'
            ? this.cardsView
            : targetTab === 'quiz'
              ? this.quizView
              : targetTab === 'materials'
                ? this.materialsView
                : this.toolsView;

      const targetCourseId = ui.activeCourseId;
      const courseReady =
        targetTab === 'materials' ||
        targetTab === 'tools' ||
        Boolean(this.store.getLoadedCourseCorpusById(targetCourseId));
      if (syncView && courseReady) {
        this.stageLoadSeq += 1;
        syncView.render(this.stageEl);
      } else {
        const seq = ++this.stageLoadSeq;
        clearEl(this.stageEl);
        this.stageEl.appendChild(
          el('div', {
            className: 'view-loading-shell',
            text: pickUiText(lang, '正在载入工作台模块…', 'Loading workspace module…'),
            attrs: { 'data-view-loading': 'true', role: 'status', 'aria-live': 'polite' },
          })
        );
        void this.ensureViewForTab(targetTab, targetCourseId)
          .then((view) => {
            const cur = this.store.getUi();
            if (
              seq !== this.stageLoadSeq ||
              cur.activeTab !== targetTab ||
              (targetTab !== 'materials' && targetTab !== 'tools' && cur.activeCourseId !== targetCourseId)
            ) {
              return;
            }
            view.render(this.stageEl);
          })
          .catch((err) => {
            const cur = this.store.getUi();
            if (
              seq !== this.stageLoadSeq ||
              cur.activeTab !== targetTab ||
              (targetTab !== 'materials' && targetTab !== 'tools' && cur.activeCourseId !== targetCourseId)
            ) {
              return;
            }
            this.renderChunkErrorBanner(err, () => {
              this.lastStageKey = '';
              this.render();
            });
          });
      }
    }

    if ((tabChanged || courseChanged) && !ui.highlightedKpId && ui.activeTab !== 'materials') {
      window.scrollTo({ top: 0 });
    }
  }
}
