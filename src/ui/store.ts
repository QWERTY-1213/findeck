import {
  clearCloudConfig,
  loadCloudConfig,
  saveCloudConfig,
  validateCloudConfig,
} from '../adapters/cloudConfig';
import { WebLocalStorageAdapter } from '../adapters/storage';
import {
  BUILTIN_POLICY_CATALOG,
  type HubCatalogFilter,
  type HubSortMode,
  isEquivalentBuiltinCourseGroup,
  normalizeHubCatalogFilter,
} from '../core/catalog';
import {
  type AnyCourseId,
  buildDynamicCourseRuntime,
  buildDynamicCourseStubMeta,
  type DynamicCourseRuntime,
  dynamicCourseIdFromMaterial,
  extractMaterialIdFromDynamicItem,
  isDynamicCourseId,
  isDynamicCourseMaterial,
  materialIdFromDynamicCourseId,
  type WorkbenchCourseMeta,
} from '../core/dynamicCourse';
import {
  createDefaultProgress,
  exportProgressJson,
  importProgressJson,
  parseAndMigrateProgress,
  STORAGE_KEY,
} from '../core/progress';
import { gradeQuizAnswer } from '../core/quiz';
import { createInitialCardState, rateCard } from '../core/sm2';
import type { DeckQueueMode } from '../core/sm2';
import {
  BUILTIN_POLICY_GUIDE_ID,
  getBuiltinPolicyGuideStub,
  getLoadedBuiltinPolicyGuide,
  loadBuiltinPolicyGuide,
} from '../data/builtinCatalogIndex';
import {
  type CourseCorpus,
  COURSES,
  DEFAULT_COURSE_ID,
  getCourseMeta,
  getLoadedCourseCorpus,
  getMergedLoadedCorpus,
  isCourseId,
  moduleIdFromKpId,
  parseCourseIdStrict,
} from '../data/courses/registry';
import { getSandboxById, type SandboxId } from '../data/sandboxes';
import { localizeErrorMessage, pickUiText } from './dom';
import type {
  AdminVerifyResult,
  CatalogSectionId,
  CloudAiAnalyzeRequest,
  CloudAiAnalyzeResult,
  CloudBackendConfig,
  CloudHealthInfo,
  DocumentType,
  MaterialFilePayload,
  MaterialFormat,
  MaterialModuleTag,
  MaterialRecord,
  MaterialsRepository,
  MaterialUpdatePatch,
  MaterialUploadInput,
} from '../data/materialsTypes';
import type { SubmissionsRepository } from '../data/submissionsTypes';
import {
  FORBIDDEN_OBJECT_KEYS as FORBIDDEN_STORE_KEYS,
  type LangMode,
  type ModuleId,
  type QuizQuestion,
  type SM2Rating,
  type StorageAdapter,
  type ThemeMode,
  type UserProgressState,
} from '../data/types';

export type WorkspaceTab = 'hub' | 'notes' | 'cards' | 'quiz' | 'tools' | 'materials';
export type HubDomainFilter = HubCatalogFilter;
export type ReaderLayoutMode = 'split' | 'analysis' | 'original';
export type OriginalViewMode = 'original' | 'clauses' | 'source';

const POLICY_CHECKLIST_STORAGE_KEY = 'findeck_policy_checklist_v1';
const LOCAL_MATERIALS_HINT_KEY = 'findeck_has_local_materials_v1';
const ACTIVE_COURSE_STORAGE_KEY = 'findeck_active_course_v1';

export interface UiSessionState {
  activeTab: WorkspaceTab;
  /** Active course (built-in or uploaded dynamic course) shown in notes / cards / quiz / tools. */
  activeCourseId: AnyCourseId;
  hubDomainFilter: HubCatalogFilter;
  hubGroupFilter: string | null;
  hubSortMode: HubSortMode;
  notesModFilter: ModuleId | 'all';
  notesBookmarksOnly: boolean;
  notesSplitOpen: boolean;
  cardsModFilter: ModuleId | 'all';
  cardsQueueMode: DeckQueueMode;
  quizModFilter: ModuleId | 'all';
  quizWrongOnly: boolean;
  quizSplitOpen: boolean;
  activeSandboxId: SandboxId | 'backup' | null;
  searchQuery: string;
  highlightedKpId: string | null;
  materialsDocTypeFilter: DocumentType | 'all';
  materialsModFilter: MaterialModuleTag | 'all';
  materialsFormatFilter: MaterialFormat | 'all';
  selectedMaterialId: string | null;
}

export interface MaterialsRuntimeState {
  mode: 'cloud' | 'local';
  items: MaterialRecord[];
  userItems: MaterialRecord[];
  loading: boolean;
  error: string | null;
  activePasscode: string;
  unlockedPrivateCount: number;
  hasAdminToken: boolean;
  adminVerified: boolean;
  inboxEnabled: boolean;
  pendingInboxCount: number;
  cloudHealth: CloudHealthInfo | null;
  cloudConfig: CloudBackendConfig | null;
}

export interface PasscodeApplyResult {
  ok: boolean;
  cleared: boolean;
  superseded?: boolean;
  privateCount: number;
  unlockedItems: MaterialRecord[];
  error: string | null;
}

export interface PendingMaterialIntent {
  anchor: string | null;
  readerMode: ReaderLayoutMode | null;
  originalViewMode: OriginalViewMode | null;
  originalSearchQuery: string | null;
  openUploader: boolean;
  openPasscode: boolean;
  presetCatalogSection: CatalogSectionId | null;
  presetCatalogGroup: string | null;
}

export type StoreListener = () => void;

function readEnvCloudDefaults(): {
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  functionName?: string;
} {
  const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  if (!metaEnv) return {};
  return {
    supabaseUrl: metaEnv.VITE_SUPABASE_URL,
    supabaseAnonKey: metaEnv.VITE_SUPABASE_ANON_KEY,
    functionName: metaEnv.VITE_SUPABASE_FUNCTION_NAME || 'findeck-materials',
  };
}

function createEmptyChecklistMap(): Record<string, string[]> {
  return Object.create(null) as Record<string, string[]>;
}

function loadPolicyChecklist(storage: StorageAdapter): Record<string, string[]> {
  const out = createEmptyChecklistMap();
  const raw = storage.getItem(POLICY_CHECKLIST_STORAGE_KEY);
  if (!raw) return out;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return out;
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (!k || FORBIDDEN_STORE_KEYS.has(k)) continue;
      if (Array.isArray(v)) {
        out[k] = v.filter((x): x is string => typeof x === 'string' && x.length > 0).slice(0, 50);
      }
    }
    return out;
  } catch {
    return out;
  }
}

export class AppStore {
  private readonly storage: StorageAdapter;
  private progress: UserProgressState;
  private policyChecklist: Record<string, string[]>;
  private ui: UiSessionState;
  private readonly listeners = new Set<StoreListener>();
  private progressRevision = 0;
  private mutationRevision = 0;
  private jumpNonce = 0;

  private localMaterialsRepo: MaterialsRepository | null = null;
  private materialsRepo: MaterialsRepository | null = null;
  private localSubmissionsRepo: SubmissionsRepository | null = null;
  private submissionsRepo: SubmissionsRepository | null = null;
  private repoInitPromise: Promise<void> | null = null;
  private submissionsInitPromise: Promise<SubmissionsRepository> | null = null;
  private cloudConfig: CloudBackendConfig | null = null;
  private userMaterialsList: MaterialRecord[] = [];
  // Local-only records (e.g., Wave 0 .pptx/.doc/.ppt) retained seamlessly when connected to a v3.1 cloud backend
  private localOnlyMaterialsList: MaterialRecord[] = [];
  private materialsLoading = false;
  private materialsLoadedOnce = false;
  private lastRefreshFailedAt = 0;
  private materialsError: string | null = null;
  private materialsErrorRaw: unknown = null;
  // Kept strictly in JS memory (never written to localStorage or sessionStorage)
  private activePasscode = '';
  private adminToken = '';
  private adminVerified = false;
  private pendingInboxCount = 0;
  private cloudHealth: CloudHealthInfo | null = null;
  private adminVerifySeq = 0;
  private configSeq = 0;
  private refreshSeq = 0;
  private passcodeSeq = 0;
  private materialSelectSeq = 0;
  private detailSeq = 0;
  private dynamicCourseEpoch = 0;
  private dynamicCourses = new Map<string, DynamicCourseRuntime>();
  private dynamicCoursePending = new Map<string, Promise<DynamicCourseRuntime | null>>();
  private submissionsDialogListeners = new Set<(req: { mode: 'submit' | 'admin-inbox'; slug?: string }) => void>();
  private pendingMaterialIntent: PendingMaterialIntent = {
    anchor: null,
    readerMode: null,
    originalViewMode: null,
    originalSearchQuery: null,
    openUploader: false,
    openPasscode: false,
    presetCatalogSection: null,
    presetCatalogGroup: null,
  };

  constructor(
    storage: StorageAdapter = new WebLocalStorageAdapter(),
    customLocalMaterialsRepo?: MaterialsRepository
  ) {
    this.storage = storage;
    const rawV2 = this.storage.getItem(STORAGE_KEY);
    this.progress = parseAndMigrateProgress(rawV2);
    this.policyChecklist = loadPolicyChecklist(this.storage);
    const savedCourse = this.storage.getItem(ACTIVE_COURSE_STORAGE_KEY);

    this.ui = {
      activeTab: 'hub',
      activeCourseId: isCourseId(savedCourse) ? savedCourse : DEFAULT_COURSE_ID,
      hubDomainFilter: 'all',
      hubGroupFilter: null,
      hubSortMode: 'grouped',
      notesModFilter: 'm1',
      notesBookmarksOnly: false,
      notesSplitOpen: false,
      cardsModFilter: 'all',
      cardsQueueMode: 'due',
      quizModFilter: 'all',
      quizWrongOnly: false,
      quizSplitOpen: false,
      activeSandboxId: null,
      searchQuery: '',
      highlightedKpId: null,
      materialsDocTypeFilter: 'all',
      materialsModFilter: 'all',
      materialsFormatFilter: 'all',
      selectedMaterialId: null,
    };

    this.cloudConfig = loadCloudConfig(this.storage, readEnvCloudDefaults());
    if (customLocalMaterialsRepo) {
      this.localMaterialsRepo = customLocalMaterialsRepo;
      if (!this.cloudConfig) {
        this.materialsRepo = customLocalMaterialsRepo;
      }
    }

    this.applyThemeToDocument();
  }

  private getCurrentMode(): 'cloud' | 'local' {
    if (this.materialsRepo) return this.materialsRepo.mode;
    return this.cloudConfig ? 'cloud' : 'local';
  }

  private async ensureMaterialsRepoReady(): Promise<{
    active: MaterialsRepository;
    local: MaterialsRepository;
  }> {
    if (this.materialsRepo && this.localMaterialsRepo) {
      return { active: this.materialsRepo, local: this.localMaterialsRepo };
    }
    if (!this.repoInitPromise) {
      this.repoInitPromise = import('../adapters/materials')
        .then((mod) => {
          if (!this.localMaterialsRepo) {
            this.localMaterialsRepo = new mod.LocalIndexedDBMaterialsAdapter();
          }
          if (!this.materialsRepo) {
            if (this.cloudConfig) {
              try {
                this.materialsRepo = new mod.SupabaseMaterialsAdapter(this.cloudConfig);
              } catch {
                this.cloudConfig = null;
                this.materialsRepo = this.localMaterialsRepo;
              }
            } else {
              this.materialsRepo = this.localMaterialsRepo;
            }
          }
        })
        .catch((err) => {
          this.repoInitPromise = null;
          throw err;
        });
    }
    await this.repoInitPromise;
    return { active: this.materialsRepo!, local: this.localMaterialsRepo! };
  }

  async ensureSubmissionsRepo(): Promise<SubmissionsRepository> {
    if (this.submissionsRepo) return this.submissionsRepo;
    if (!this.submissionsInitPromise) {
      this.submissionsInitPromise = (async () => {
        const { local } = await this.ensureMaterialsRepoReady();
        const mod = await import('../adapters/submissions');
        if (!this.localSubmissionsRepo) {
          this.localSubmissionsRepo = new mod.LocalIndexedDBSubmissionsAdapter(local);
        }
        if (!this.submissionsRepo) {
          if (this.cloudConfig) {
            try {
              this.submissionsRepo = new mod.SupabaseSubmissionsAdapter(this.cloudConfig);
            } catch {
              this.submissionsRepo = this.localSubmissionsRepo;
            }
          } else {
            this.submissionsRepo = this.localSubmissionsRepo;
          }
        }
        return this.submissionsRepo;
      })().catch((err) => {
        this.submissionsInitPromise = null;
        throw err;
      });
    }
    return this.submissionsInitPromise;
  }

  async ensureFullPolicyGuideLoaded(silent = false): Promise<MaterialRecord> {
    const targetLang = this.progress.lang;
    if (targetLang === 'bi') {
      const existingZh = getLoadedBuiltinPolicyGuide('zh');
      const existingEn = getLoadedBuiltinPolicyGuide('en');
      if (existingZh && existingEn) return existingZh;
      const [zhRes, enRes] = await Promise.allSettled([
        existingZh ? Promise.resolve(existingZh) : loadBuiltinPolicyGuide('zh'),
        existingEn ? Promise.resolve(existingEn) : loadBuiltinPolicyGuide('en'),
      ]);
      const loadedZh = zhRes.status === 'fulfilled' ? zhRes.value : existingZh;
      const loadedEn = enRes.status === 'fulfilled' ? enRes.value : existingEn;
      const anyProgress =
        (Boolean(loadedZh) && !existingZh) || (Boolean(loadedEn) && !existingEn);
      if (anyProgress && !silent && this.progress.lang === targetLang) {
        this.mutationRevision += 1;
        this.notify();
      }
      if (loadedZh) return loadedZh;
      if (zhRes.status === 'rejected') throw zhRes.reason;
      throw new Error('Failed to load built-in policy guide.');
    }
    const existing = getLoadedBuiltinPolicyGuide(targetLang);
    if (existing) return existing;
    const full = await loadBuiltinPolicyGuide(targetLang);
    if (!silent && this.progress.lang === targetLang) {
      this.mutationRevision += 1;
      this.notify();
    }
    return full;
  }

  /**
   * Returns the paired English built-in policy guide (full record when loaded,
   * otherwise instant EN stub) so `'bi'` mode renders full bilingual policy panels with 0ms flicker.
   */
  getPairedPolicyGuideEn(): MaterialRecord {
    return getLoadedBuiltinPolicyGuide('en') ?? getBuiltinPolicyGuideStub('en');
  }

  subscribe(listener: StoreListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  private persist(): void {
    this.storage.setItem(STORAGE_KEY, JSON.stringify(this.progress));
  }

  private persistPolicyChecklist(): void {
    this.storage.setItem(POLICY_CHECKLIST_STORAGE_KEY, JSON.stringify(this.policyChecklist));
  }

  private applyThemeToDocument(): void {
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', this.progress.theme);
      document.documentElement.lang = this.progress.lang === 'en' ? 'en' : 'zh-CN';
      document.title =
        this.progress.lang === 'en'
          ? 'FinDeck · Document Decomposition & Study Workbench'
          : 'FinDeck · 文档拆解与复习手账';
    }
  }

  getProgress(): UserProgressState {
    return this.progress;
  }

  getUi(): UiSessionState {
    return this.ui;
  }

  getLang(): LangMode {
    return this.progress.lang;
  }

  getTheme(): ThemeMode {
    return this.progress.theme;
  }

  getProgressRevision(): number {
    return this.progressRevision;
  }

  getMutationRevision(): number {
    return this.mutationRevision;
  }

  getJumpNonce(): number {
    return this.jumpNonce;
  }

  private isLocalOnlyRecord(id: string): boolean {
    return (
      this.getCurrentMode() === 'cloud' &&
      !this.userMaterialsList.some((m) => m.id === id) &&
      this.localOnlyMaterialsList.some((m) => m.id === id)
    );
  }

  getAllCatalogMaterials(): MaterialRecord[] {
    if (this.getCurrentMode() === 'cloud' && this.localOnlyMaterialsList.length > 0) {
      const cloudIds = new Set(this.userMaterialsList.map((m) => m.id));
      const extraLocal = this.localOnlyMaterialsList.filter((m) => !cloudIds.has(m.id));
      return [...extraLocal, ...this.userMaterialsList];
    }
    return [...this.userMaterialsList];
  }

  getMaterialsState(): MaterialsRuntimeState {
    const mode = this.getCurrentMode();
    const combinedUser =
      mode === 'cloud' && this.localOnlyMaterialsList.length > 0
        ? [
            ...this.localOnlyMaterialsList.filter(
              (lm) => !this.userMaterialsList.some((cm) => cm.id === lm.id)
            ),
            ...this.userMaterialsList,
          ]
        : this.userMaterialsList;
    const allItems = this.getAllCatalogMaterials();
    let unlockedPrivateCount = 0;
    if (this.activePasscode.trim().length > 0) {
      for (let i = 0; i < allItems.length; i += 1) {
        if (allItems[i].visibility === 'private') unlockedPrivateCount += 1;
      }
    }
    return {
      mode,
      items: allItems,
      userItems: combinedUser,
      loading: this.materialsLoading,
      error:
        this.materialsError === null
          ? null
          : localizeErrorMessage(
              this.progress.lang,
              this.materialsErrorRaw,
              '加载资料列表失败。',
              'Failed to load documents.'
            ),
      activePasscode: this.activePasscode,
      unlockedPrivateCount,
      hasAdminToken: this.adminToken.trim().length > 0,
      adminVerified: this.adminVerified,
      inboxEnabled: this.isInboxEnabled(),
      pendingInboxCount: this.pendingInboxCount,
      cloudHealth: this.cloudHealth,
      cloudConfig: this.cloudConfig,
    };
  }

  getSubmissionsRepo(): SubmissionsRepository {
    if (!this.submissionsRepo) {
      throw new Error('Submissions repository not initialized. Call ensureSubmissionsRepo() first.');
    }
    return this.submissionsRepo;
  }

  onSubmissionsDialogRequest(
    fn: (req: { mode: 'submit' | 'admin-inbox'; slug?: string }) => void
  ): () => void {
    this.submissionsDialogListeners.add(fn);
    return () => {
      this.submissionsDialogListeners.delete(fn);
    };
  }

  openSubmissionPortal(slug?: string): void {
    for (const fn of this.submissionsDialogListeners) {
      fn({ mode: 'submit', slug });
    }
  }

  isInboxEnabled(): boolean {
    if (this.getCurrentMode() !== 'cloud') return true;
    return this.cloudHealth?.inboxEnabled === true;
  }

  openAdminInbox(): void {
    if (!this.adminVerified || !this.isInboxEnabled()) return;
    for (const fn of this.submissionsDialogListeners) {
      fn({ mode: 'admin-inbox' });
    }
  }

  async refreshPendingInboxCount(): Promise<void> {
    if (!this.adminVerified || !this.isInboxEnabled()) {
      this.pendingInboxCount = 0;
      return;
    }
    try {
      const repo = await this.ensureSubmissionsRepo();
      const page = await repo.listAdminSubmissions(
        { status: 'pending', limit: 1 },
        this.adminToken || undefined
      );
      this.pendingInboxCount = page.stats.logicalCount;
      this.mutationRevision += 1;
      this.notify();
    } catch {
      // non-fatal
    }
  }

  cloudSupportsFormat(format: MaterialFormat): boolean {
    if (this.getCurrentMode() !== 'cloud') return true;
    if (this.materialsRepo?.supportsFormat) {
      return this.materialsRepo.supportsFormat(format);
    }
    return format !== 'pptx' && format !== 'doc' && format !== 'ppt';
  }

  isAdminVerified(): boolean {
    return this.adminVerified;
  }

  getCloudHealth(): CloudHealthInfo | null {
    return this.cloudHealth;
  }

  private getOwnChecklistIds(materialId: string): string[] {
    if (!materialId || FORBIDDEN_STORE_KEYS.has(materialId)) return [];
    if (!Object.prototype.hasOwnProperty.call(this.policyChecklist, materialId)) return [];
    const list = this.policyChecklist[materialId];
    return Array.isArray(list) ? list : [];
  }

  isChecklistItemChecked(materialId: string, itemId: string): boolean {
    return this.getOwnChecklistIds(materialId).includes(itemId);
  }

  toggleChecklistItem(materialId: string, itemId: string): void {
    if (!materialId || !itemId || FORBIDDEN_STORE_KEYS.has(materialId)) return;
    const prev = new Set(this.getOwnChecklistIds(materialId));
    if (prev.has(itemId)) {
      prev.delete(itemId);
    } else if (prev.size < 50) {
      prev.add(itemId);
    }
    const nextMap = createEmptyChecklistMap();
    for (const [k, v] of Object.entries(this.policyChecklist)) {
      if (!FORBIDDEN_STORE_KEYS.has(k)) nextMap[k] = v;
    }
    nextMap[materialId] = Array.from(prev);
    this.policyChecklist = nextMap;
    this.mutationRevision += 1;
    this.persistPolicyChecklist();
    this.notify();
  }

  getChecklistProgress(
    materialId: string,
    total: number,
    validItemIds?: readonly string[]
  ): { done: number; total: number } {
    const checked = this.getOwnChecklistIds(materialId);
    const done = validItemIds
      ? validItemIds.filter((id) => checked.includes(id)).length
      : Math.min(total, checked.length);
    return { done, total };
  }

  consumePendingMaterialIntent(): PendingMaterialIntent {
    const snapshot = { ...this.pendingMaterialIntent };
    this.pendingMaterialIntent = {
      anchor: null,
      readerMode: null,
      originalViewMode: null,
      originalSearchQuery: null,
      openUploader: false,
      openPasscode: false,
      presetCatalogSection: null,
      presetCatalogGroup: null,
    };
    return snapshot;
  }

  getAdminToken(): string {
    return this.adminToken;
  }

  setAdminToken(token: string, silent = false): void {
    const next = token.trim();
    if (next !== this.adminToken) {
      this.adminToken = next;
      this.adminVerified = false;
    }
    if (!silent) {
      this.mutationRevision += 1;
      this.notify();
    }
  }

  async verifyAdminSession(overrideToken?: string): Promise<AdminVerifyResult> {
    if (overrideToken !== undefined) {
      const next = overrideToken.trim();
      if (next !== this.adminToken) {
        this.adminToken = next;
        this.adminVerified = false;
      }
    }
    const token = this.adminToken.trim();
    if (!token) {
      this.adminVerified = false;
      this.mutationRevision += 1;
      this.notify();
      return { ok: false, inboxEnabled: false, status: 401, error: 'Missing admin token.' };
    }
    const { active: targetRepo } = await this.ensureMaterialsRepoReady();
    const verifyFn = targetRepo.verifyAdminToken?.bind(targetRepo);
    if (targetRepo.mode !== 'cloud' || !verifyFn) {
      // Local offline demo mode allows local inbox testing when user explicitly switches to local review
      this.adminVerified = false;
      this.mutationRevision += 1;
      this.notify();
      return { ok: false, inboxEnabled: false, status: 400, error: 'Cloud backend not connected.' };
    }
    const seq = ++this.adminVerifySeq;
    const res = await verifyFn(token);
    if (seq !== this.adminVerifySeq || targetRepo !== this.materialsRepo) {
      return { ok: false, inboxEnabled: false, status: 409, error: 'Verification superseded.' };
    }
    this.adminVerified = res.ok === true && res.status === 200;
    if (this.cloudHealth && typeof res.inboxEnabled === 'boolean') {
      this.cloudHealth = { ...this.cloudHealth, inboxEnabled: res.inboxEnabled };
    }
    if (!this.adminVerified || !this.isInboxEnabled()) {
      this.pendingInboxCount = 0;
    }
    this.mutationRevision += 1;
    this.notify();
    if (this.adminVerified && this.isInboxEnabled()) {
      void this.refreshPendingInboxCount();
    }
    return res;
  }

  hasCloudOrSavedMaterialsHint(): boolean {
    if (this.cloudConfig) return true;
    try {
      return this.storage.getItem(LOCAL_MATERIALS_HINT_KEY) === '1';
    } catch {
      return false;
    }
  }

  private markLocalMaterialsHint(hasAny: boolean): void {
    try {
      if (hasAny) {
        this.storage.setItem(LOCAL_MATERIALS_HINT_KEY, '1');
      } else {
        this.storage.removeItem(LOCAL_MATERIALS_HINT_KEY);
      }
    } catch {
      // ignore storage quota errors
    }
  }

  async ensureMaterialsLoaded(silentIfEmpty = false, force = false): Promise<void> {
    if (!force) {
      if (this.materialsLoadedOnce || this.materialsLoading) return;
      if (this.lastRefreshFailedAt > 0 && Date.now() - this.lastRefreshFailedAt < 30_000) {
        return;
      }
    } else if (this.materialsLoading) {
      return;
    }
    await this.refreshMaterials(silentIfEmpty);
  }

  async setPasscode(passcode: string): Promise<PasscodeApplyResult> {
    const seq = ++this.passcodeSeq;
    const trimmed = passcode.trim();
    const prevSelectedId = this.ui.selectedMaterialId;
    const prevSelectSeq = this.materialSelectSeq;
    this.activePasscode = trimmed;
    this.detailSeq += 1;
    this.invalidateAllDynamicCourses();
    this.userMaterialsList = [];
    this.localOnlyMaterialsList = [];
    const expectedRefreshSeq = this.refreshSeq + 1;
    await this.refreshMaterials();

    if (seq !== this.passcodeSeq || this.refreshSeq !== expectedRefreshSeq) {
      return {
        ok: false,
        cleared: trimmed.length === 0,
        superseded: true,
        privateCount: 0,
        unlockedItems: [],
        error: null,
      };
    }

    const locale = this.progress.lang === 'en' ? 'en' : 'zh-CN';
    const allItemsNow = this.getAllCatalogMaterials();
    const unlockedItems = allItemsNow
      .filter((m) => m.visibility === 'private')
      .sort((a, b) =>
        a.fileName.localeCompare(b.fileName, locale, { numeric: true }) ||
        a.title.localeCompare(b.title, locale, { numeric: true })
      );

    if (this.materialsError === null && trimmed && unlockedItems.length > 0) {
      const userSelectedDuringRefresh =
        this.materialSelectSeq !== prevSelectSeq &&
        (this.ui.selectedMaterialId === null ||
          allItemsNow.some((m) => m.id === this.ui.selectedMaterialId));
      const hadPrivateSelected = Boolean(
        prevSelectedId && unlockedItems.some((m) => m.id === prevSelectedId)
      );
      const targetSelectedId = userSelectedDuringRefresh
        ? this.ui.selectedMaterialId
        : hadPrivateSelected
          ? prevSelectedId!
          : unlockedItems[0].id;
      const needsSelectChange = this.ui.selectedMaterialId !== targetSelectedId;
      const needsFilterReset =
        this.ui.materialsDocTypeFilter !== 'all' ||
        this.ui.materialsModFilter !== 'all' ||
        this.ui.materialsFormatFilter !== 'all';
      if (needsSelectChange || needsFilterReset) {
        this.ui = {
          ...this.ui,
          materialsDocTypeFilter: 'all',
          materialsModFilter: 'all',
          materialsFormatFilter: 'all',
          selectedMaterialId: targetSelectedId,
        };
        this.mutationRevision += 1;
        this.notify();
      }
    }

    return {
      ok: this.materialsError === null,
      cleared: trimmed.length === 0,
      privateCount: unlockedItems.length,
      unlockedItems,
      error: this.materialsError,
    };
  }

  async refreshMaterials(silentIfEmpty = false): Promise<void> {
    const seq = ++this.refreshSeq;
    const selectSeqAtStart = this.materialSelectSeq;
    this.detailSeq += 1;
    const prevUserCount = this.userMaterialsList.length;
    const prevLocalCount = this.localOnlyMaterialsList.length;
    const prevError = this.materialsError;
    const quietMode = silentIfEmpty && prevUserCount === 0 && prevLocalCount === 0 && !prevError;
    this.materialsLoading = true;
    this.materialsError = null;
    if (!quietMode) {
      this.mutationRevision += 1;
      this.notify();
    }

    let targetRepo: MaterialsRepository | null = null;
    let localRepo: MaterialsRepository | null = null;
    let didChange = false;
    try {
      const repos = await this.ensureMaterialsRepoReady();
      targetRepo = repos.active;
      localRepo = repos.local;
      if (seq !== this.refreshSeq || targetRepo !== this.materialsRepo) return;

      if (targetRepo.mode === 'cloud' && targetRepo.checkHealth && !this.cloudHealth) {
        const health = await targetRepo.checkHealth();
        if (seq !== this.refreshSeq || targetRepo !== this.materialsRepo) return;
        this.cloudHealth = health;
        didChange = true;
      }
      const items = await targetRepo.listMaterials({
        passcode: this.activePasscode || undefined,
        adminToken: targetRepo.mode === 'cloud' ? this.adminToken || undefined : undefined,
      });
      if (seq !== this.refreshSeq || targetRepo !== this.materialsRepo) return;

      let localSupplement: MaterialRecord[] = [];
      if (targetRepo.mode === 'cloud' && localRepo) {
        try {
          localSupplement = await localRepo.listMaterials({
            passcode: this.activePasscode || undefined,
          });
        } catch {
          localSupplement = [];
        }
        if (seq !== this.refreshSeq || targetRepo !== this.materialsRepo) return;
      }

      if (targetRepo.mode === 'local') {
        this.markLocalMaterialsHint(items.length > 0);
      } else if (localSupplement.length > 0) {
        this.markLocalMaterialsHint(true);
      }

      didChange =
        didChange ||
        items.length !== prevUserCount ||
        localSupplement.length !== prevLocalCount ||
        items.length > 0 ||
        localSupplement.length > 0;
      this.userMaterialsList = items;
      this.localOnlyMaterialsList = localSupplement;
      this.syncDynamicCourseCache();
      this.materialsLoadedOnce = true;
      this.lastRefreshFailedAt = 0;

      const allItems = this.getAllCatalogMaterials();
      const userExplicitlyCleared =
        this.materialSelectSeq !== selectSeqAtStart && this.ui.selectedMaterialId === null;
      if (
        this.ui.selectedMaterialId &&
        !allItems.some((m) => m.id === this.ui.selectedMaterialId)
      ) {
        this.ui = { ...this.ui, selectedMaterialId: allItems[0]?.id ?? null };
        didChange = true;
      } else if (!this.ui.selectedMaterialId && !userExplicitlyCleared && allItems.length > 0) {
        this.ui = { ...this.ui, selectedMaterialId: allItems[0].id };
        didChange = true;
      }
      this.materialsError = null;
    } catch (err) {
      if (seq !== this.refreshSeq || targetRepo !== this.materialsRepo) return;
      this.userMaterialsList = [];
      this.lastRefreshFailedAt = Date.now();
      const allFallback = this.getAllCatalogMaterials();
      if (
        !this.ui.selectedMaterialId ||
        !allFallback.some((m) => m.id === this.ui.selectedMaterialId)
      ) {
        this.ui = { ...this.ui, selectedMaterialId: allFallback[0]?.id ?? null };
      }
      this.materialsErrorRaw = err;
      this.materialsError = localizeErrorMessage(
        this.progress.lang,
        err,
        '加载资料列表失败。',
        'Failed to load documents.'
      );
      didChange = true;
    } finally {
      if (seq === this.refreshSeq) {
        this.materialsLoading = false;
        if (!quietMode || didChange) {
          this.mutationRevision += 1;
          this.notify();
        }
      }
    }
  }

  async loadMaterialDetail(id: string): Promise<MaterialRecord | null> {
    if (id === BUILTIN_POLICY_GUIDE_ID) return this.ensureFullPolicyGuideLoaded();
    if (this.isLocalOnlyRecord(id)) {
      return this.localOnlyMaterialsList.find((m) => m.id === id) ?? null;
    }
    const existing = this.userMaterialsList.find((m) => m.id === id);
    if (existing?.rawTextLoaded) return existing;
    const { active: targetRepo } = await this.ensureMaterialsRepoReady();
    if (!targetRepo.getMaterialDetail) return existing ?? null;

    const seq = ++this.detailSeq;
    const detail = await targetRepo.getMaterialDetail(id, {
      passcode: this.activePasscode || undefined,
      adminToken: targetRepo.mode === 'cloud' ? this.adminToken || undefined : undefined,
    });
    if (seq !== this.detailSeq || targetRepo !== this.materialsRepo || !detail) {
      return detail;
    }
    this.userMaterialsList = this.userMaterialsList.map((m) =>
      m.id === id && m.updatedAt === detail.updatedAt ? detail : m
    );
    this.mutationRevision += 1;
    this.notify();
    return detail;
  }

  async uploadMaterialLocalOnly(input: MaterialUploadInput): Promise<MaterialRecord> {
    const { active, local } = await this.ensureMaterialsRepoReady();
    const created = await local.uploadMaterial(input);
    this.markLocalMaterialsHint(true);
    if (active.mode === 'cloud') {
      this.localOnlyMaterialsList = [
        created,
        ...this.localOnlyMaterialsList.filter((m) => m.id !== created.id),
      ];
    } else {
      this.userMaterialsList = [
        created,
        ...this.userMaterialsList.filter((m) => m.id !== created.id),
      ];
    }
    this.syncDynamicCourseCache();
    if (input.visibility === 'private' && input.passcode?.trim()) {
      this.activePasscode = input.passcode.trim();
    }
    if (isDynamicCourseMaterial(created)) {
      const dynId = dynamicCourseIdFromMaterial(created.id);
      const dynMeta = this.getCourseMetaById(dynId);
      this.ui = {
        ...this.ui,
        activeCourseId: dynId,
        activeTab: 'notes',
        notesModFilter: dynMeta.modules[0]?.id ?? 'm1',
        notesBookmarksOnly: false,
        cardsModFilter: 'all',
        quizModFilter: 'all',
        quizWrongOnly: false,
        highlightedKpId: null,
        selectedMaterialId: created.id,
      };
    } else {
      this.ui = {
        ...this.ui,
        activeTab: 'materials',
        selectedMaterialId: created.id,
        materialsDocTypeFilter: 'all',
        materialsModFilter: 'all',
        materialsFormatFilter: 'all',
      };
    }
    this.mutationRevision += 1;
    this.notify();
    await this.refreshMaterials();
    return created;
  }

  async uploadMaterial(
    input: MaterialUploadInput,
    overrideAdminToken?: string
  ): Promise<MaterialRecord> {
    if (overrideAdminToken !== undefined) {
      const nextTok = overrideAdminToken.trim();
      if (nextTok !== this.adminToken) {
        this.adminToken = nextTok;
        this.adminVerified = false;
        this.pendingInboxCount = 0;
      }
    }
    const { active } = await this.ensureMaterialsRepoReady();
    const created = await active.uploadMaterial(input, {
      adminToken: active.mode === 'cloud' ? this.adminToken || undefined : undefined,
    });
    if (active.mode === 'local') {
      this.markLocalMaterialsHint(true);
    }
    if (active.mode === 'cloud' && this.adminToken && !this.adminVerified) {
      void this.verifyAdminSession();
    }
    // Insert created record immediately so transient refresh errors never make it vanish
    this.userMaterialsList = [
      created,
      ...this.userMaterialsList.filter((m) => m.id !== created.id),
    ];
    this.syncDynamicCourseCache();
    if (input.visibility === 'private' && input.passcode?.trim()) {
      this.activePasscode = input.passcode.trim();
    }
    if (isDynamicCourseMaterial(created)) {
      const dynId = dynamicCourseIdFromMaterial(created.id);
      const dynMeta = this.getCourseMetaById(dynId);
      this.ui = {
        ...this.ui,
        activeCourseId: dynId,
        activeTab: 'notes',
        notesModFilter: dynMeta.modules[0]?.id ?? 'm1',
        notesBookmarksOnly: false,
        cardsModFilter: 'all',
        quizModFilter: 'all',
        quizWrongOnly: false,
        highlightedKpId: null,
        selectedMaterialId: created.id,
      };
    } else {
      this.ui = {
        ...this.ui,
        activeTab: 'materials',
        selectedMaterialId: created.id,
        materialsDocTypeFilter: 'all',
        materialsModFilter: 'all',
        materialsFormatFilter: 'all',
      };
    }
    await this.refreshMaterials();
    return created;
  }

  async updateMaterial(id: string, patch: MaterialUpdatePatch): Promise<MaterialRecord> {
    if (id === BUILTIN_POLICY_GUIDE_ID) {
      throw new Error(
        pickUiText(
          this.progress.lang,
          '内置旗舰示范规章为只读，可导出示例包或导入自己的新规章文件。',
          'The built-in flagship policy showcase is read-only. Export the sample pack or import your own file.'
        )
      );
    }
    const { active, local } = await this.ensureMaterialsRepoReady();
    const localOnly = this.isLocalOnlyRecord(id);
    const repo = localOnly ? local : active;
    const updated = await repo.updateMaterial(id, patch, {
      adminToken: !localOnly && repo.mode === 'cloud' ? this.adminToken || undefined : undefined,
    });
    if (patch.visibility === 'private' && patch.passcode?.trim()) {
      this.activePasscode = patch.passcode.trim();
    }
    await this.refreshMaterials();
    return updated;
  }

  async deleteMaterial(id: string): Promise<void> {
    if (id === BUILTIN_POLICY_GUIDE_ID) {
      throw new Error(
        pickUiText(
          this.progress.lang,
          '内置旗舰示范规章不可删除。',
          'The built-in flagship policy showcase cannot be deleted.'
        )
      );
    }
    const { active, local } = await this.ensureMaterialsRepoReady();
    const localOnly = this.isLocalOnlyRecord(id);
    const repo = localOnly ? local : active;
    await repo.deleteMaterial(id, {
      adminToken: !localOnly && repo.mode === 'cloud' ? this.adminToken || undefined : undefined,
    });
    this.dynamicCourseEpoch += 1;
    this.dynamicCourses.delete(id);
    this.dynamicCoursePending.delete(id);
    const deletedDynId = dynamicCourseIdFromMaterial(id);
    if (this.ui.activeCourseId === deletedDynId) {
      this.ui = {
        ...this.ui,
        ...this.resetActiveCourseToDefault(),
      };
    }
    if (this.ui.selectedMaterialId === id) {
      this.ui = { ...this.ui, selectedMaterialId: null };
    }
    await this.refreshMaterials();
  }

  async getMaterialFileBytes(id: string): Promise<MaterialFilePayload | null> {
    if (id === BUILTIN_POLICY_GUIDE_ID) {
      // Capture language once so content and file name always agree even if the user toggles mid-load.
      const reqLang = this.progress.lang;
      const fullGuide = await loadBuiltinPolicyGuide(reqLang);
      const isEn = reqLang === 'en';
      return {
        bytes: new TextEncoder().encode(fullGuide.rawText),
        mimeType: 'text/markdown',
        fileName: isEn
          ? 'university-academic-policy-guide-en.md'
          : 'university-academic-policy-guide.md',
      };
    }
    const { active, local } = await this.ensureMaterialsRepoReady();
    const localOnly = this.isLocalOnlyRecord(id);
    const repo = localOnly ? local : active;
    return repo.getFileBytes(id, {
      passcode: this.activePasscode || undefined,
      adminToken: !localOnly && repo.mode === 'cloud' ? this.adminToken || undefined : undefined,
    });
  }

  async analyzeMaterialWithCloudAi(
    payload: CloudAiAnalyzeRequest,
    overrideAdminToken?: string
  ): Promise<CloudAiAnalyzeResult> {
    const { active } = await this.ensureMaterialsRepoReady();
    if (!active.analyzeWithCloudAi) {
      return {
        ok: false,
        aiAvailable: false,
        fallback: true,
        message: pickUiText(
          this.progress.lang,
          '当前为本地离线模式，已采用纯前端零费用确定性解析；接入云端后作者可按需启用云端 AI 深度拆解。',
          'Local offline mode uses zero-cost deterministic browser analysis. Connect a cloud backend with an Admin Token to enable optional Cloud AI analysis.'
        ),
      };
    }
    const token = (overrideAdminToken ?? this.adminToken).trim();
    return active.analyzeWithCloudAi(payload, { adminToken: token });
  }

  async configureCloudBackend(
    raw: Partial<CloudBackendConfig>,
    pendingAdminToken?: string
  ): Promise<{ ok: true } | { ok: false; error: string }> {
    const valid = validateCloudConfig(raw);
    if (!valid.ok) {
      return {
        ok: false,
        error: localizeErrorMessage(
          this.progress.lang,
          valid.error,
          '云端配置校验失败。',
          'Cloud configuration validation failed.'
        ),
      };
    }

    const cfgSeq = ++this.configSeq;
    try {
      const { local } = await this.ensureMaterialsRepoReady();
      const matMod = await import('../adapters/materials');
      const nextRepo = new matMod.SupabaseMaterialsAdapter(valid.config);
      // Probe connectivity & Wave 1A capabilities strictly WITHOUT sending activePasscode or adminToken
      const [items, health] = await Promise.all([
        nextRepo.listMaterials({}),
        nextRepo.checkHealth(),
      ]);
      if (cfgSeq !== this.configSeq) {
        return {
          ok: false,
          error: pickUiText(
            this.progress.lang,
            '云端连接请求已被更新或取消。',
            'Cloud connection request was superseded or cancelled.'
          ),
        };
      }

      this.refreshSeq += 1;
      this.passcodeSeq += 1;
      this.detailSeq += 1;
      this.adminVerifySeq += 1;
      this.cloudConfig = valid.config;
      this.cloudHealth = health;
      this.materialsRepo = nextRepo;
      this.submissionsRepo = null;
      this.submissionsInitPromise = null;
      saveCloudConfig(this.storage, valid.config);
      this.adminVerified = false;
      this.pendingInboxCount = 0;
      if (pendingAdminToken !== undefined) {
        this.adminToken = pendingAdminToken.trim();
      }
      if (this.adminToken) {
        const verifyRes = await nextRepo.verifyAdminToken(this.adminToken);
        if (cfgSeq !== this.configSeq) {
          return {
            ok: false,
            error: pickUiText(
              this.progress.lang,
              '云端连接请求已被更新或取消。',
              'Cloud connection request was superseded or cancelled.'
            ),
          };
        }
        this.adminVerified = verifyRes.ok === true && verifyRes.status === 200;
        if (this.adminVerified) {
          void this.refreshPendingInboxCount();
        }
      }
      this.userMaterialsList = items;
      try {
        this.localOnlyMaterialsList = await local.listMaterials({
          passcode: this.activePasscode || undefined,
        });
      } catch {
        this.localOnlyMaterialsList = [];
      }
      this.invalidateAllDynamicCourses();
      this.syncDynamicCourseCache();
      this.materialsLoadedOnce = true;
      this.lastRefreshFailedAt = 0;
      this.materialsError = null;
      this.ui = {
        ...this.ui,
        selectedMaterialId: items[0]?.id ?? null,
      };
      this.mutationRevision += 1;
      this.notify();

      if (this.adminToken || this.activePasscode) {
        await this.refreshMaterials();
      }
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: localizeErrorMessage(
          this.progress.lang,
          err,
          '无法连接 Supabase 云端接口，请检查配置。',
          'Unable to connect to the Supabase cloud endpoint. Check your configuration.'
        ),
      };
    }
  }

  async disconnectCloudBackend(): Promise<void> {
    this.configSeq += 1;
    this.passcodeSeq += 1;
    this.detailSeq += 1;
    this.adminVerifySeq += 1;
    clearCloudConfig(this.storage);
    this.cloudConfig = null;
    this.cloudHealth = null;
    this.adminToken = '';
    this.adminVerified = false;
    this.pendingInboxCount = 0;
    this.activePasscode = '';
    this.materialsLoadedOnce = false;
    this.lastRefreshFailedAt = 0;
    this.materialsRepo = this.localMaterialsRepo;
    this.submissionsRepo = this.localSubmissionsRepo;
    this.submissionsInitPromise = null;
    this.userMaterialsList = [];
    this.localOnlyMaterialsList = [];
    this.invalidateAllDynamicCourses();
    this.ui = { ...this.ui, selectedMaterialId: null };
    await this.refreshMaterials();
  }

  setHubDomainFilter(filter: HubCatalogFilter | 'policy', group: string | null = null): void {
    const normalized = normalizeHubCatalogFilter(filter);
    this.ui = {
      ...this.ui,
      hubDomainFilter: normalized,
      hubGroupFilter: group && group.trim() ? group.trim() : null,
    };
    this.mutationRevision += 1;
    this.notify();
  }

  setHubCatalogScope(section: HubCatalogFilter, group: string | null = null): void {
    this.setHubDomainFilter(section, group);
  }

  setHubSortMode(mode: HubSortMode): void {
    if (this.ui.hubSortMode === mode) return;
    this.ui = { ...this.ui, hubSortMode: mode };
    this.mutationRevision += 1;
    this.notify();
  }

  setMaterialsDocTypeFilter(docType: DocumentType | 'all'): void {
    this.ui = { ...this.ui, materialsDocTypeFilter: docType };
    this.mutationRevision += 1;
    this.notify();
  }

  setMaterialsFilter(
    mod: MaterialModuleTag | 'all',
    format: MaterialFormat | 'all' = this.ui.materialsFormatFilter,
    docType: DocumentType | 'all' = this.ui.materialsDocTypeFilter
  ): void {
    this.ui = {
      ...this.ui,
      materialsModFilter: mod,
      materialsFormatFilter: format,
      materialsDocTypeFilter: docType,
    };
    this.mutationRevision += 1;
    this.notify();
  }

  selectMaterial(id: string | null): void {
    this.materialSelectSeq += 1;
    if (this.ui.selectedMaterialId === id) return;
    this.ui = { ...this.ui, selectedMaterialId: id };
    this.mutationRevision += 1;
    this.notify();
  }

  jumpToHub(): void {
    this.ui = {
      ...this.ui,
      activeTab: 'hub',
      searchQuery: '',
    };
    this.mutationRevision += 1;
    this.notify();
    void this.ensureMaterialsLoaded();
  }

  jumpToMaterial(
    id: string,
    options?: {
      anchor?: string;
      readerMode?: ReaderLayoutMode;
      originalViewMode?: OriginalViewMode;
      originalSearchQuery?: string;
    }
  ): void {
    this.jumpNonce += 1;
    this.materialSelectSeq += 1;
    this.pendingMaterialIntent = {
      anchor: options?.anchor ?? null,
      readerMode: options?.readerMode ?? null,
      originalViewMode: options?.originalViewMode ?? null,
      originalSearchQuery: options?.originalSearchQuery ?? null,
      openUploader: false,
      openPasscode: false,
      presetCatalogSection: null,
      presetCatalogGroup: null,
    };
    this.ui = {
      ...this.ui,
      activeTab: 'materials',
      materialsDocTypeFilter: 'all',
      materialsModFilter: 'all',
      materialsFormatFilter: 'all',
      selectedMaterialId: id,
      searchQuery: '',
    };
    this.mutationRevision += 1;
    this.notify();
    void this.ensureMaterialsLoaded();
  }

  openMaterialUploader(preset?: { section?: CatalogSectionId; group?: string | null }): void {
    this.jumpNonce += 1;
    this.materialSelectSeq += 1;
    this.pendingMaterialIntent = {
      anchor: null,
      readerMode: null,
      originalViewMode: null,
      originalSearchQuery: null,
      openUploader: true,
      openPasscode: false,
      presetCatalogSection: preset?.section ?? null,
      presetCatalogGroup: preset?.group ?? null,
    };
    this.ui = {
      ...this.ui,
      activeTab: 'materials',
      searchQuery: '',
    };
    this.mutationRevision += 1;
    this.notify();
    void this.ensureMaterialsLoaded();
  }

  openMaterialPasscodePanel(): void {
    this.jumpNonce += 1;
    this.materialSelectSeq += 1;
    this.pendingMaterialIntent = {
      anchor: null,
      readerMode: null,
      originalViewMode: null,
      originalSearchQuery: null,
      openUploader: false,
      openPasscode: true,
      presetCatalogSection: null,
      presetCatalogGroup: null,
    };
    this.ui = {
      ...this.ui,
      activeTab: 'materials',
      searchQuery: '',
    };
    this.mutationRevision += 1;
    this.notify();
    void this.ensureMaterialsLoaded();
  }

  setTab(tab: WorkspaceTab): void {
    if (this.ui.activeTab === tab) {
      if (tab === 'tools' && this.ui.activeSandboxId !== null) {
        this.ui = { ...this.ui, activeSandboxId: null };
        this.mutationRevision += 1;
        this.notify();
      }
      return;
    }
    this.ui = {
      ...this.ui,
      activeTab: tab,
      ...(tab === 'hub' ? { searchQuery: '' } : {}),
      ...(tab === 'tools' ? { activeSandboxId: null } : {}),
    };
    this.mutationRevision += 1;
    this.notify();
    if (tab === 'materials' || tab === 'hub') {
      void this.ensureMaterialsLoaded();
    }
  }

  openSandbox(sandboxId: SandboxId | 'backup' | null): void {
    let nextCourseId = this.ui.activeCourseId;
    if (sandboxId && sandboxId !== 'backup') {
      const sb = getSandboxById(sandboxId);
      if (!sb) {
        return;
      }
      if (sb.courseId !== nextCourseId) {
        nextCourseId = sb.courseId;
        this.storage.setItem(ACTIVE_COURSE_STORAGE_KEY, sb.courseId);
      }
    }
    const courseChanged = nextCourseId !== this.ui.activeCourseId;
    if (
      !courseChanged &&
      this.ui.activeTab === 'tools' &&
      this.ui.activeSandboxId === sandboxId
    ) {
      return;
    }
    this.ui = {
      ...this.ui,
      activeTab: 'tools',
      activeCourseId: nextCourseId,
      activeSandboxId: sandboxId,
      searchQuery: '',
    };
    this.mutationRevision += 1;
    this.notify();
  }

  openBackupUtility(): void {
    this.openSandbox('backup');
  }

  setNotesSplitOpen(open: boolean): void {
    if (this.ui.notesSplitOpen === open) return;
    this.ui = { ...this.ui, notesSplitOpen: open };
    this.mutationRevision += 1;
    this.notify();
  }

  setQuizSplitOpen(open: boolean): void {
    if (this.ui.quizSplitOpen === open) return;
    this.ui = { ...this.ui, quizSplitOpen: open };
    this.mutationRevision += 1;
    this.notify();
  }

  getActiveCourseId(): AnyCourseId {
    return this.ui.activeCourseId;
  }

  private resetActiveCourseToDefault(): Partial<UiSessionState> {
    return {
      activeCourseId: DEFAULT_COURSE_ID,
      notesModFilter: 'm1',
      notesBookmarksOnly: false,
      cardsModFilter: 'all',
      quizModFilter: 'all',
      quizWrongOnly: false,
      highlightedKpId: null,
      ...(this.ui.activeTab === 'notes' ||
      this.ui.activeTab === 'cards' ||
      this.ui.activeTab === 'quiz'
        ? { activeTab: 'hub' as const }
        : {}),
    };
  }

  private invalidateAllDynamicCourses(): void {
    this.dynamicCourseEpoch += 1;
    this.dynamicCourses.clear();
    this.dynamicCoursePending.clear();
    if (isDynamicCourseId(this.ui.activeCourseId)) {
      const matId = materialIdFromDynamicCourseId(this.ui.activeCourseId);
      const stillVisible = this.getAllCatalogMaterials().some(
        (m) => m.id === matId && isDynamicCourseMaterial(m)
      );
      if (!stillVisible) {
        this.ui = {
          ...this.ui,
          ...this.resetActiveCourseToDefault(),
        };
      }
    }
  }

  private syncDynamicCourseCache(): void {
    const allUser = [...this.localOnlyMaterialsList, ...this.userMaterialsList];
    const activeIds = new Set<string>();
    for (const mat of allUser) {
      if (!isDynamicCourseMaterial(mat)) continue;
      activeIds.add(mat.id);
      const cached = this.dynamicCourses.get(mat.id);
      const ts = mat.updatedAt || mat.createdAt || 0;
      if (mat.analysis.coursePack) {
        if (!cached || cached.updatedAt !== ts || cached.meta.titleZh !== mat.title) {
          this.dynamicCourses.set(mat.id, buildDynamicCourseRuntime(mat, mat.analysis.coursePack));
        }
      } else if (cached && cached.updatedAt !== ts) {
        this.dynamicCourses.delete(mat.id);
      }
    }
    for (const cachedId of Array.from(this.dynamicCourses.keys())) {
      if (!activeIds.has(cachedId)) {
        this.dynamicCourses.delete(cachedId);
      }
    }
    if (isDynamicCourseId(this.ui.activeCourseId)) {
      const activeMatId = materialIdFromDynamicCourseId(this.ui.activeCourseId);
      if (!activeIds.has(activeMatId)) {
        this.ui = {
          ...this.ui,
          ...this.resetActiveCourseToDefault(),
        };
      }
    }
  }

  getDynamicCourseRuntime(materialId: string): DynamicCourseRuntime | null {
    const cached = this.dynamicCourses.get(materialId);
    if (cached) return cached;
    const mat = this.getAllCatalogMaterials().find((m) => m.id === materialId);
    if (mat?.analysis.coursePack) {
      const rt = buildDynamicCourseRuntime(mat, mat.analysis.coursePack);
      this.dynamicCourses.set(materialId, rt);
      return rt;
    }
    return null;
  }

  getCourseMetaById(courseId: AnyCourseId): WorkbenchCourseMeta {
    if (isDynamicCourseId(courseId)) {
      const matId = materialIdFromDynamicCourseId(courseId);
      const hydrated = this.getDynamicCourseRuntime(matId);
      if (hydrated) return hydrated.meta;
      const mat = this.getAllCatalogMaterials().find((m) => m.id === matId);
      if (mat && isDynamicCourseMaterial(mat)) {
        return buildDynamicCourseStubMeta(mat);
      }
      return getCourseMeta(DEFAULT_COURSE_ID);
    }
    return getCourseMeta(courseId);
  }

  getLoadedCourseCorpusById(courseId: AnyCourseId): CourseCorpus | null {
    if (isDynamicCourseId(courseId)) {
      return this.getDynamicCourseRuntime(materialIdFromDynamicCourseId(courseId))?.corpus ?? null;
    }
    return getLoadedCourseCorpus(courseId);
  }

  getAllWorkbenchCourses(): WorkbenchCourseMeta[] {
    const list: WorkbenchCourseMeta[] = [...COURSES];
    const mats = this.getAllCatalogMaterials();
    for (const mat of mats) {
      if (!isDynamicCourseMaterial(mat)) continue;
      const rt = this.getDynamicCourseRuntime(mat.id);
      list.push(rt ? rt.meta : buildDynamicCourseStubMeta(mat));
    }
    return list;
  }

  getMergedLoadedWorkbenchCorpus(): CourseCorpus | null {
    const builtin = getMergedLoadedCorpus();
    if (!builtin) return null;
    const dynList = Array.from(this.dynamicCourses.values());
    if (dynList.length === 0) return builtin;
    return {
      knowledgePoints: [
        ...builtin.knowledgePoints,
        ...dynList.flatMap((d) => d.corpus.knowledgePoints),
      ],
      flashcards: [...builtin.flashcards, ...dynList.flatMap((d) => d.corpus.flashcards)],
      quizzes: [...builtin.quizzes, ...dynList.flatMap((d) => d.corpus.quizzes)],
    };
  }

  findCourseIdForItem(itemId: string): AnyCourseId {
    const dynMatId = extractMaterialIdFromDynamicItem(itemId);
    if (dynMatId) {
      return dynamicCourseIdFromMaterial(dynMatId);
    }
    const strictBuiltin = parseCourseIdStrict(itemId);
    if (strictBuiltin) return strictBuiltin;
    for (const rt of this.dynamicCourses.values()) {
      if (
        rt.corpus.knowledgePoints.some((k) => k.id === itemId) ||
        rt.corpus.flashcards.some((c) => c.id === itemId) ||
        rt.corpus.quizzes.some((q) => q.id === itemId)
      ) {
        return rt.id;
      }
    }
    return DEFAULT_COURSE_ID;
  }

  /**
   * 3-tier lossless hydration for uploaded `findeck-course/v2` courses:
   *   L1: Inline `analysis.coursePack` (0ms on Local IndexedDB & updated Edge Function)
   *   L2: `loadMaterialDetail(id)` -> parse `rawText` (covers <=120 KB packs on legacy Edge)
   *   L3: `getMaterialFileBytes(id)` -> decode UTF-8 `.findeck.json` (up to 1.5 MB)
   *
   * Guarded by `dynamicCourseEpoch` + live record existence/updatedAt re-check so a
   * concurrent delete, update, passcode clear, or cloud disconnect can NEVER resurrect stale data.
   */
  async ensureDynamicCourseLoaded(materialId: string): Promise<DynamicCourseRuntime | null> {
    const existing = this.getDynamicCourseRuntime(materialId);
    if (existing) return existing;

    let pending = this.dynamicCoursePending.get(materialId);
    if (!pending) {
      const startEpoch = this.dynamicCourseEpoch;
      const commitIfValid = (
        expectedUpdatedAt: number,
        rt: DynamicCourseRuntime
      ): DynamicCourseRuntime | null => {
        if (this.dynamicCourseEpoch !== startEpoch) return null;
        const liveMat = this.getAllCatalogMaterials().find((m) => m.id === materialId);
        if (!liveMat || !isDynamicCourseMaterial(liveMat)) return null;
        const liveTs = liveMat.updatedAt || liveMat.createdAt || 0;
        if (liveTs !== expectedUpdatedAt) return null;

        this.dynamicCourses.set(materialId, rt);
        // Reconcile highlighted KP module and default notesModFilter once real modules arrive
        if (this.ui.activeCourseId === rt.id) {
          const hlKp = this.ui.highlightedKpId
            ? rt.corpus.knowledgePoints.find((k) => k.id === this.ui.highlightedKpId)
            : undefined;
          if (hlKp) {
            this.ui = { ...this.ui, notesModFilter: hlKp.mod };
          } else if (
            this.ui.notesModFilter !== 'all' &&
            !rt.meta.modules.some((m) => m.id === this.ui.notesModFilter)
          ) {
            this.ui = { ...this.ui, notesModFilter: rt.meta.modules[0]?.id ?? 'm1' };
          }
        }
        this.mutationRevision += 1;
        this.notify();
        return rt;
      };

      const task = (async (): Promise<DynamicCourseRuntime | null> => {
        if (!this.materialsLoadedOnce) {
          await this.ensureMaterialsLoaded(false, true);
        }
        if (this.dynamicCourseEpoch !== startEpoch) return null;
        const ready = this.getDynamicCourseRuntime(materialId);
        if (ready) {
          return commitIfValid(ready.updatedAt, ready);
        }

        const mat = this.getAllCatalogMaterials().find((m) => m.id === materialId);
        if (!mat || !isDynamicCourseMaterial(mat)) return null;
        const expectedTs = mat.updatedAt || mat.createdAt || 0;
        const { parseFinDeckCoursePackV2 } = await import('../core/documentPack');

        // L2: Material detail rawText
        try {
          const detail = await this.loadMaterialDetail(materialId);
          if (this.dynamicCourseEpoch !== startEpoch) return null;
          if (detail?.analysis.coursePack) {
            return commitIfValid(expectedTs, buildDynamicCourseRuntime(detail, detail.analysis.coursePack));
          }
          if (detail?.rawText && detail.rawText.trim().startsWith('{')) {
            const parsed = parseFinDeckCoursePackV2(detail.rawText);
            if (parsed.ok) {
              return commitIfValid(expectedTs, buildDynamicCourseRuntime(detail, parsed.course));
            }
          }
        } catch {
          // Fall through to L3 Storage file download
        }

        // L3: Original `.findeck.json` binary blob from Storage / IndexedDB
        try {
          const file = await this.getMaterialFileBytes(materialId);
          if (this.dynamicCourseEpoch !== startEpoch) return null;
          if (file && file.bytes.byteLength > 0) {
            const text = new TextDecoder('utf-8').decode(file.bytes);
            const parsed = parseFinDeckCoursePackV2(text);
            if (parsed.ok) {
              return commitIfValid(expectedTs, buildDynamicCourseRuntime(mat, parsed.course));
            }
          }
        } catch {
          // Fall through
        }

        return null;
      })();

      pending = task.finally(() => {
        if (this.dynamicCoursePending.get(materialId) === pending) {
          this.dynamicCoursePending.delete(materialId);
        }
      });
      this.dynamicCoursePending.set(materialId, pending);
    }
    return pending;
  }

  /**
   * Hydrates all currently visible dynamic courses so global & Hub directory search
   * return identical results on first boot vs after opening courses.
   */
  async ensureAllDynamicCoursesLoaded(): Promise<void> {
    await this.ensureMaterialsLoaded(true);
    const unhydrated = this.getAllCatalogMaterials()
      .filter((m) => isDynamicCourseMaterial(m) && !this.dynamicCourses.has(m.id))
      .slice(0, 24);
    if (unhydrated.length === 0) return;
    await Promise.allSettled(unhydrated.map((m) => this.ensureDynamicCourseLoaded(m.id)));
  }

  /**
   * Enters a built-in or uploaded dynamic course workbench (notes / cards / quiz / tools).
   * Switching courses resets per-course module filters so stale filters never leak.
   */
  openCourse(courseId: AnyCourseId, tab: 'notes' | 'cards' | 'quiz' | 'tools' = 'notes'): void {
    const meta = this.getCourseMetaById(courseId);
    const switching = this.ui.activeCourseId !== courseId;
    const nextTab = tab === 'tools' && !meta.hasTools ? 'notes' : tab;
    const resetSandbox = nextTab === 'tools' && this.ui.activeSandboxId !== null;
    if (!switching && this.ui.activeTab === nextTab && !resetSandbox) return;
    const firstMod = meta.modules[0]?.id ?? 'm1';
    this.ui = {
      ...this.ui,
      activeCourseId: courseId,
      activeTab: nextTab,
      searchQuery: '',
      ...(nextTab === 'tools' || switching ? { activeSandboxId: null } : {}),
      ...(switching
        ? {
            notesModFilter: firstMod,
            notesBookmarksOnly: false,
            cardsModFilter: 'all' as const,
            quizModFilter: 'all' as const,
            quizWrongOnly: false,
            highlightedKpId: null,
          }
        : {}),
    };
    if (switching && isCourseId(courseId)) {
      this.storage.setItem(ACTIVE_COURSE_STORAGE_KEY, courseId);
    }
    this.mutationRevision += 1;
    this.notify();
  }

  private withCourse(courseId: AnyCourseId | undefined): Partial<UiSessionState> {
    if (!courseId || courseId === this.ui.activeCourseId) return {};
    if (isCourseId(courseId)) {
      this.storage.setItem(ACTIVE_COURSE_STORAGE_KEY, courseId);
    }
    const firstMod = this.getCourseMetaById(courseId).modules[0]?.id ?? 'm1';
    return {
      activeCourseId: courseId,
      notesModFilter: firstMod,
      notesBookmarksOnly: false,
      cardsModFilter: 'all',
      quizModFilter: 'all',
      quizWrongOnly: false,
    };
  }

  setLang(lang: LangMode): void {
    if (this.progress.lang === lang) return;
    this.progress = { ...this.progress, lang, updatedAt: Date.now() };
    const builtinCourseGroup =
      this.ui.hubDomainFilter === 'course'
        ? COURSES.find((c) => isEquivalentBuiltinCourseGroup(this.ui.hubGroupFilter, c.groupZh))
        : undefined;
    if (builtinCourseGroup) {
      this.ui = {
        ...this.ui,
        hubGroupFilter: lang === 'en' ? builtinCourseGroup.groupEn : builtinCourseGroup.groupZh,
      };
    } else if (
      this.ui.hubDomainFilter === 'academics' &&
      (this.ui.hubGroupFilter === BUILTIN_POLICY_CATALOG.groupZh ||
        this.ui.hubGroupFilter === BUILTIN_POLICY_CATALOG.groupEn)
    ) {
      this.ui = {
        ...this.ui,
        hubGroupFilter:
          lang === 'en' ? BUILTIN_POLICY_CATALOG.groupEn : BUILTIN_POLICY_CATALOG.groupZh,
      };
    }
    this.mutationRevision += 1;
    this.applyThemeToDocument();
    this.persist();
    this.notify();
  }

  toggleTheme(): void {
    const next: ThemeMode = this.progress.theme === 'light' ? 'dark' : 'light';
    this.progress = { ...this.progress, theme: next, updatedAt: Date.now() };
    this.mutationRevision += 1;
    this.applyThemeToDocument();
    this.persist();
    this.notify();
  }

  setSearchQuery(query: string): void {
    this.ui = { ...this.ui, searchQuery: query };
    if (query.trim().length > 0) {
      void this.ensureMaterialsLoaded();
    }
    this.notify();
  }

  setNotesFilter(mod: ModuleId | 'all', bookmarksOnly: boolean = this.ui.notesBookmarksOnly): void {
    this.ui = { ...this.ui, notesModFilter: mod, notesBookmarksOnly: bookmarksOnly };
    this.mutationRevision += 1;
    this.notify();
  }

  toggleBookmarkKp(kpId: string): void {
    const set = new Set(this.progress.bookmarkedKpIds);
    if (set.has(kpId)) {
      set.delete(kpId);
    } else {
      set.add(kpId);
    }
    this.progress = {
      ...this.progress,
      bookmarkedKpIds: Array.from(set),
      updatedAt: Date.now(),
    };
    this.mutationRevision += 1;
    this.persist();
    this.notify();
  }

  setCardsFilter(mod: ModuleId | 'all', queueMode: DeckQueueMode = this.ui.cardsQueueMode): void {
    this.ui = { ...this.ui, cardsModFilter: mod, cardsQueueMode: queueMode };
    this.mutationRevision += 1;
    this.notify();
  }

  touchFlashcard(cardId: string): boolean {
    if (!cardId || FORBIDDEN_STORE_KEYS.has(cardId)) return false;
    const prev = Object.prototype.hasOwnProperty.call(this.progress.cards, cardId)
      ? this.progress.cards[cardId]
      : undefined;
    if (prev && prev.status !== 'new') {
      return false;
    }
    const now = Date.now();
    const nextState = {
      ...(prev ?? { ...createInitialCardState(now), dueAt: 0 }),
      status: 'learning' as const,
    };
    this.progress = {
      ...this.progress,
      cards: {
        ...this.progress.cards,
        [cardId]: nextState,
      },
      updatedAt: now,
    };
    this.mutationRevision += 1;
    this.persist();
    this.notify();
    return true;
  }

  rateFlashcard(cardId: string, rating: SM2Rating): void {
    if (!cardId || FORBIDDEN_STORE_KEYS.has(cardId)) return;
    const now = Date.now();
    const prev = Object.prototype.hasOwnProperty.call(this.progress.cards, cardId)
      ? this.progress.cards[cardId]
      : createInitialCardState(now);
    const nextState = rateCard(prev, rating, now);
    this.progress = {
      ...this.progress,
      cards: {
        ...this.progress.cards,
        [cardId]: nextState,
      },
      updatedAt: now,
    };
    this.mutationRevision += 1;
    this.persist();
    this.notify();
  }

  setQuizFilter(mod: ModuleId | 'all', wrongOnly: boolean = this.ui.quizWrongOnly): void {
    this.ui = { ...this.ui, quizModFilter: mod, quizWrongOnly: wrongOnly };
    this.mutationRevision += 1;
    this.notify();
  }

  answerQuiz(question: QuizQuestion, selectedIdx: number): void {
    this.progress = gradeQuizAnswer(question, selectedIdx, this.progress, Date.now());
    this.mutationRevision += 1;
    this.persist();
    this.notify();
  }

  jumpToKp(kpId: string, explicitCourseId?: AnyCourseId): void {
    const courseId = explicitCourseId ?? this.findCourseIdForItem(kpId);
    let mod: ModuleId = moduleIdFromKpId(kpId);
    if (isDynamicCourseId(courseId)) {
      const rt = this.getDynamicCourseRuntime(materialIdFromDynamicCourseId(courseId));
      const matched = rt?.corpus.knowledgePoints.find((k) => k.id === kpId);
      if (matched) mod = matched.mod;
    }
    this.jumpNonce += 1;
    this.mutationRevision += 1;
    this.ui = {
      ...this.ui,
      ...this.withCourse(courseId),
      activeTab: 'notes',
      notesModFilter: mod,
      notesBookmarksOnly: false,
      searchQuery: '',
      highlightedKpId: kpId,
    };
    this.notify();
  }

  clearHighlightedKp(): void {
    if (this.ui.highlightedKpId === null) return;
    this.ui = { ...this.ui, highlightedKpId: null };
  }

  jumpToModuleCards(mod: ModuleId, courseId?: AnyCourseId): void {
    this.mutationRevision += 1;
    this.ui = {
      ...this.ui,
      ...this.withCourse(courseId),
      activeTab: 'cards',
      cardsModFilter: mod,
      cardsQueueMode: 'all',
      searchQuery: '',
    };
    this.notify();
  }

  jumpToModuleQuiz(mod: ModuleId, courseId?: AnyCourseId): void {
    this.mutationRevision += 1;
    this.ui = {
      ...this.ui,
      ...this.withCourse(courseId),
      activeTab: 'quiz',
      quizModFilter: mod,
      quizWrongOnly: false,
      searchQuery: '',
    };
    this.notify();
  }

  exportJson(): string {
    return exportProgressJson(this.progress);
  }

  importJson(jsonText: string): { ok: true } | { ok: false; error: string } {
    const res = importProgressJson(jsonText, Date.now());
    if (!res.ok) {
      return { ok: false, error: res.error };
    }
    this.progress = res.state;
    this.progressRevision += 1;
    this.mutationRevision += 1;
    this.applyThemeToDocument();
    this.persist();
    this.notify();
    return { ok: true };
  }

  resetAllProgress(): void {
    const { lang, theme } = this.progress;
    this.progress = {
      ...createDefaultProgress(Date.now()),
      lang,
      theme,
    };
    this.policyChecklist = createEmptyChecklistMap();
    this.progressRevision += 1;
    this.mutationRevision += 1;
    this.persist();
    this.persistPolicyChecklist();
    this.notify();
  }
}
