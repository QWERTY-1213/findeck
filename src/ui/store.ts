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
  normalizeHubCatalogFilter,
} from '../core/catalog';
import {
  createDefaultProgress,
  exportProgressJson,
  importProgressJson,
  LEGACY_STORAGE_KEY,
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
  COURSES,
  courseIdFromItemId,
  DEFAULT_COURSE_ID,
  getCourseMeta,
  isCourseId,
  moduleIdFromKpId,
} from '../data/courses/registry';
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
  type CourseId,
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
  /** Built-in course whose notes / cards / quiz / tools tabs are currently shown. */
  activeCourseId: CourseId;
  hubDomainFilter: HubCatalogFilter;
  hubGroupFilter: string | null;
  hubSortMode: HubSortMode;
  notesModFilter: ModuleId | 'all';
  notesBookmarksOnly: boolean;
  cardsModFilter: ModuleId | 'all';
  cardsQueueMode: DeckQueueMode;
  quizModFilter: ModuleId | 'all';
  quizWrongOnly: boolean;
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
  hasAdminToken: boolean;
  adminVerified: boolean;
  inboxEnabled: boolean;
  pendingInboxCount: number;
  cloudHealth: CloudHealthInfo | null;
  cloudConfig: CloudBackendConfig | null;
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
  private detailSeq = 0;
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
    const rawLegacy = rawV2 ? null : this.storage.getItem(LEGACY_STORAGE_KEY);
    this.progress = parseAndMigrateProgress(rawV2, rawLegacy);
    if (!rawV2 && rawLegacy) {
      this.persist();
    }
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
      cardsModFilter: 'all',
      cardsQueueMode: 'due',
      quizModFilter: 'all',
      quizWrongOnly: false,
      searchQuery: '',
      highlightedKpId: null,
      materialsDocTypeFilter: 'all',
      materialsModFilter: 'all',
      materialsFormatFilter: 'all',
      selectedMaterialId: BUILTIN_POLICY_GUIDE_ID,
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
    const existing = getLoadedBuiltinPolicyGuide(targetLang);
    if (existing) return existing;
    const full = await loadBuiltinPolicyGuide(targetLang);
    if (!silent && this.progress.lang === targetLang) {
      this.mutationRevision += 1;
      this.notify();
    }
    return full;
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
    const lang = this.progress.lang;
    const builtinPolicy = getLoadedBuiltinPolicyGuide(lang) ?? getBuiltinPolicyGuideStub(lang);
    if (this.getCurrentMode() === 'cloud' && this.localOnlyMaterialsList.length > 0) {
      const cloudIds = new Set(this.userMaterialsList.map((m) => m.id));
      const extraLocal = this.localOnlyMaterialsList.filter((m) => !cloudIds.has(m.id));
      return [builtinPolicy, ...extraLocal, ...this.userMaterialsList];
    }
    return [builtinPolicy, ...this.userMaterialsList];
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
    return {
      mode,
      items: this.getAllCatalogMaterials(),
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

  async ensureMaterialsLoaded(silentIfEmpty = false): Promise<void> {
    if (this.materialsLoadedOnce || this.materialsLoading) return;
    if (this.lastRefreshFailedAt > 0 && Date.now() - this.lastRefreshFailedAt < 30_000) {
      return;
    }
    await this.refreshMaterials(silentIfEmpty);
  }

  async setPasscode(passcode: string): Promise<void> {
    this.activePasscode = passcode.trim();
    this.detailSeq += 1;
    this.userMaterialsList = [];
    this.localOnlyMaterialsList = [];
    await this.refreshMaterials();
  }

  async refreshMaterials(silentIfEmpty = false): Promise<void> {
    const seq = ++this.refreshSeq;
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
      this.materialsLoadedOnce = true;
      this.lastRefreshFailedAt = 0;

      const allItems = this.getAllCatalogMaterials();
      if (
        this.ui.selectedMaterialId &&
        !allItems.some((m) => m.id === this.ui.selectedMaterialId)
      ) {
        this.ui = { ...this.ui, selectedMaterialId: allItems[0]?.id ?? null };
        didChange = true;
      } else if (!this.ui.selectedMaterialId && allItems.length > 0) {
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
        this.ui = { ...this.ui, selectedMaterialId: BUILTIN_POLICY_GUIDE_ID };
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
    if (input.visibility === 'private' && input.passcode?.trim() && !this.activePasscode) {
      this.activePasscode = input.passcode.trim();
    }
    this.ui = {
      ...this.ui,
      activeTab: 'materials',
      selectedMaterialId: created.id,
      materialsDocTypeFilter: 'all',
      materialsModFilter: 'all',
      materialsFormatFilter: 'all',
    };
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
    if (input.visibility === 'private' && input.passcode?.trim() && !this.activePasscode) {
      this.activePasscode = input.passcode.trim();
    }
    this.ui = {
      ...this.ui,
      activeTab: 'materials',
      selectedMaterialId: created.id,
      materialsDocTypeFilter: 'all',
      materialsModFilter: 'all',
      materialsFormatFilter: 'all',
    };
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
    if (this.ui.selectedMaterialId === id) {
      this.ui = { ...this.ui, selectedMaterialId: BUILTIN_POLICY_GUIDE_ID };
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
      this.materialsLoadedOnce = true;
      this.lastRefreshFailedAt = 0;
      this.materialsError = null;
      this.ui = {
        ...this.ui,
        selectedMaterialId: items[0]?.id ?? BUILTIN_POLICY_GUIDE_ID,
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
    this.ui = { ...this.ui, selectedMaterialId: BUILTIN_POLICY_GUIDE_ID };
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
    if (id === BUILTIN_POLICY_GUIDE_ID) {
      void this.ensureFullPolicyGuideLoaded();
    }
  }

  openMaterialUploader(preset?: { section?: CatalogSectionId; group?: string | null }): void {
    this.jumpNonce += 1;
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
    if (this.ui.activeTab === tab) return;
    this.ui = {
      ...this.ui,
      activeTab: tab,
      ...(tab === 'hub' ? { searchQuery: '' } : {}),
    };
    this.mutationRevision += 1;
    this.notify();
    if (tab === 'materials' || tab === 'hub') {
      void this.ensureMaterialsLoaded();
    }
    if (tab === 'materials') {
      void this.ensureFullPolicyGuideLoaded();
    }
  }

  getActiveCourseId(): CourseId {
    return this.ui.activeCourseId;
  }

  /**
   * Enters a built-in course workbench (notes / cards / quiz / tools). Switching to a
   * different course resets the per-course module filters so stale filters never leak.
   */
  openCourse(courseId: CourseId, tab: 'notes' | 'cards' | 'quiz' | 'tools' = 'notes'): void {
    const switching = this.ui.activeCourseId !== courseId;
    const nextTab = tab === 'tools' && !getCourseMeta(courseId).hasTools ? 'notes' : tab;
    if (!switching && this.ui.activeTab === nextTab) return;
    this.ui = {
      ...this.ui,
      activeCourseId: courseId,
      activeTab: nextTab,
      searchQuery: '',
      ...(switching
        ? {
            notesModFilter: 'm1' as const,
            notesBookmarksOnly: false,
            cardsModFilter: 'all' as const,
            quizModFilter: 'all' as const,
            quizWrongOnly: false,
            highlightedKpId: null,
          }
        : {}),
    };
    if (switching) this.storage.setItem(ACTIVE_COURSE_STORAGE_KEY, courseId);
    this.mutationRevision += 1;
    this.notify();
  }

  private withCourse(courseId: CourseId | undefined): Partial<UiSessionState> {
    if (!courseId || courseId === this.ui.activeCourseId) return {};
    this.storage.setItem(ACTIVE_COURSE_STORAGE_KEY, courseId);
    return {
      activeCourseId: courseId,
      notesModFilter: 'm1',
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
        ? COURSES.find(
            (c) => this.ui.hubGroupFilter === c.groupZh || this.ui.hubGroupFilter === c.groupEn
          )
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
    if (
      !getLoadedBuiltinPolicyGuide(lang) &&
      (Boolean(getLoadedBuiltinPolicyGuide(lang === 'en' ? 'zh' : 'en')) ||
        (this.ui.activeTab === 'materials' &&
          (!this.ui.selectedMaterialId || this.ui.selectedMaterialId === BUILTIN_POLICY_GUIDE_ID)))
    ) {
      void this.ensureFullPolicyGuideLoaded().catch(() => undefined);
    }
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

  rateFlashcard(cardId: string, rating: SM2Rating): void {
    const now = Date.now();
    const prev = this.progress.cards[cardId] ?? createInitialCardState(now);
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

  jumpToKp(kpId: string): void {
    const courseId = courseIdFromItemId(kpId);
    this.jumpNonce += 1;
    this.mutationRevision += 1;
    this.ui = {
      ...this.ui,
      ...this.withCourse(courseId),
      activeTab: 'notes',
      notesModFilter: moduleIdFromKpId(kpId),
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

  jumpToModuleCards(mod: ModuleId, courseId?: CourseId): void {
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

  jumpToModuleQuiz(mod: ModuleId, courseId?: CourseId): void {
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
