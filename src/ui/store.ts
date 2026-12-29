import {
  clearCloudConfig,
  loadCloudConfig,
  LocalIndexedDBMaterialsAdapter,
  saveCloudConfig,
  SupabaseMaterialsAdapter,
  validateCloudConfig,
} from '../adapters/materials';
import { WebLocalStorageAdapter } from '../adapters/storage';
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
import type {
  CloudBackendConfig,
  MaterialFilePayload,
  MaterialFormat,
  MaterialModuleTag,
  MaterialRecord,
  MaterialsRepository,
  MaterialUpdatePatch,
  MaterialUploadInput,
} from '../data/materialsTypes';
import type {
  LangMode,
  ModuleId,
  QuizQuestion,
  SM2Rating,
  StorageAdapter,
  ThemeMode,
  UserProgressState,
} from '../data/types';

export type WorkspaceTab = 'notes' | 'cards' | 'quiz' | 'tools' | 'materials';

export interface UiSessionState {
  activeTab: WorkspaceTab;
  notesModFilter: ModuleId | 'all';
  notesBookmarksOnly: boolean;
  cardsModFilter: ModuleId | 'all';
  cardsQueueMode: DeckQueueMode;
  quizModFilter: ModuleId | 'all';
  quizWrongOnly: boolean;
  searchQuery: string;
  highlightedKpId: string | null;
  materialsModFilter: MaterialModuleTag | 'all';
  materialsFormatFilter: MaterialFormat | 'all';
  selectedMaterialId: string | null;
}

export interface MaterialsRuntimeState {
  mode: 'cloud' | 'local';
  items: MaterialRecord[];
  loading: boolean;
  error: string | null;
  activePasscode: string;
  hasAdminToken: boolean;
  cloudConfig: CloudBackendConfig | null;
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

export class AppStore {
  private readonly storage: StorageAdapter;
  private progress: UserProgressState;
  private ui: UiSessionState;
  private readonly listeners = new Set<StoreListener>();
  private progressRevision = 0;
  private mutationRevision = 0;
  private jumpNonce = 0;

  private readonly localMaterialsRepo: MaterialsRepository;
  private materialsRepo: MaterialsRepository;
  private cloudConfig: CloudBackendConfig | null = null;
  private materialsList: MaterialRecord[] = [];
  private materialsLoading = false;
  private materialsLoadedOnce = false;
  private lastRefreshFailedAt = 0;
  private materialsError: string | null = null;
  // Kept strictly in JS memory (never written to localStorage or sessionStorage)
  private activePasscode = '';
  private adminToken = '';
  private refreshSeq = 0;
  private detailSeq = 0;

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
    this.ui = {
      activeTab: 'notes',
      notesModFilter: 'all',
      notesBookmarksOnly: false,
      cardsModFilter: 'all',
      cardsQueueMode: 'due',
      quizModFilter: 'all',
      quizWrongOnly: false,
      searchQuery: '',
      highlightedKpId: null,
      materialsModFilter: 'all',
      materialsFormatFilter: 'all',
      selectedMaterialId: null,
    };

    this.localMaterialsRepo = customLocalMaterialsRepo ?? new LocalIndexedDBMaterialsAdapter();
    this.cloudConfig = loadCloudConfig(this.storage, readEnvCloudDefaults());
    if (this.cloudConfig) {
      try {
        this.materialsRepo = new SupabaseMaterialsAdapter(this.cloudConfig);
      } catch {
        this.cloudConfig = null;
        this.materialsRepo = this.localMaterialsRepo;
      }
    } else {
      this.materialsRepo = this.localMaterialsRepo;
    }

    this.applyThemeToDocument();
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

  private applyThemeToDocument(): void {
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', this.progress.theme);
      document.documentElement.lang = this.progress.lang === 'en' ? 'en' : 'zh-CN';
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

  getMaterialsState(): MaterialsRuntimeState {
    return {
      mode: this.materialsRepo.mode,
      items: this.materialsList,
      loading: this.materialsLoading,
      error: this.materialsError,
      activePasscode: this.activePasscode,
      hasAdminToken: this.adminToken.trim().length > 0,
      cloudConfig: this.cloudConfig,
    };
  }

  getAdminToken(): string {
    return this.adminToken;
  }

  setAdminToken(token: string, silent = false): void {
    this.adminToken = token.trim();
    if (!silent) {
      this.mutationRevision += 1;
      this.notify();
    }
  }

  async ensureMaterialsLoaded(): Promise<void> {
    if (this.materialsLoadedOnce || this.materialsLoading) return;
    if (this.lastRefreshFailedAt > 0 && Date.now() - this.lastRefreshFailedAt < 30_000) {
      return;
    }
    await this.refreshMaterials();
  }

  async setPasscode(passcode: string): Promise<void> {
    this.activePasscode = passcode.trim();
    this.materialsList = [];
    this.ui = { ...this.ui, selectedMaterialId: null };
    await this.refreshMaterials();
  }

  async refreshMaterials(): Promise<void> {
    const seq = ++this.refreshSeq;
    const targetRepo = this.materialsRepo;
    this.materialsLoading = true;
    this.materialsError = null;
    this.mutationRevision += 1;
    this.notify();

    try {
      const items = await targetRepo.listMaterials({
        passcode: this.activePasscode || undefined,
        adminToken: targetRepo.mode === 'cloud' ? this.adminToken || undefined : undefined,
      });
      if (seq !== this.refreshSeq || targetRepo !== this.materialsRepo) return;

      this.materialsList = items;
      this.materialsLoadedOnce = true;
      this.lastRefreshFailedAt = 0;
      if (
        this.ui.selectedMaterialId &&
        !items.some((m) => m.id === this.ui.selectedMaterialId)
      ) {
        this.ui = { ...this.ui, selectedMaterialId: items[0]?.id ?? null };
      } else if (!this.ui.selectedMaterialId && items.length > 0) {
        this.ui = { ...this.ui, selectedMaterialId: items[0].id };
      }
      this.materialsError = null;
    } catch (err) {
      if (seq !== this.refreshSeq || targetRepo !== this.materialsRepo) return;
      this.materialsList = [];
      this.lastRefreshFailedAt = Date.now();
      this.ui = { ...this.ui, selectedMaterialId: null };
      this.materialsError = err instanceof Error ? err.message : '加载资料列表失败。';
    } finally {
      if (seq === this.refreshSeq) {
        this.materialsLoading = false;
        this.mutationRevision += 1;
        this.notify();
      }
    }
  }

  async loadMaterialDetail(id: string): Promise<MaterialRecord | null> {
    const existing = this.materialsList.find((m) => m.id === id);
    if (existing?.rawTextLoaded) return existing;
    const targetRepo = this.materialsRepo;
    if (!targetRepo.getMaterialDetail) return existing ?? null;

    const seq = ++this.detailSeq;
    const detail = await targetRepo.getMaterialDetail(id, {
      passcode: this.activePasscode || undefined,
      adminToken: targetRepo.mode === 'cloud' ? this.adminToken || undefined : undefined,
    });
    if (seq !== this.detailSeq || targetRepo !== this.materialsRepo || !detail) {
      return detail;
    }
    this.materialsList = this.materialsList.map((m) => (m.id === id ? detail : m));
    this.mutationRevision += 1;
    this.notify();
    return detail;
  }

  async uploadMaterial(
    input: MaterialUploadInput,
    overrideAdminToken?: string
  ): Promise<MaterialRecord> {
    if (overrideAdminToken !== undefined) {
      this.adminToken = overrideAdminToken.trim();
    }
    const created = await this.materialsRepo.uploadMaterial(input, {
      adminToken: this.materialsRepo.mode === 'cloud' ? this.adminToken || undefined : undefined,
    });
    // Ensure newly published private material remains visible immediately
    if (input.visibility === 'private' && input.passcode?.trim()) {
      this.activePasscode = input.passcode.trim();
    }
    this.ui = {
      ...this.ui,
      activeTab: 'materials',
      selectedMaterialId: created.id,
      materialsModFilter: 'all',
      materialsFormatFilter: 'all',
    };
    await this.refreshMaterials();
    return created;
  }

  async updateMaterial(id: string, patch: MaterialUpdatePatch): Promise<MaterialRecord> {
    const updated = await this.materialsRepo.updateMaterial(id, patch, {
      adminToken: this.materialsRepo.mode === 'cloud' ? this.adminToken || undefined : undefined,
    });
    if (patch.visibility === 'private' && patch.passcode?.trim()) {
      this.activePasscode = patch.passcode.trim();
    }
    await this.refreshMaterials();
    return updated;
  }

  async deleteMaterial(id: string): Promise<void> {
    await this.materialsRepo.deleteMaterial(id, {
      adminToken: this.materialsRepo.mode === 'cloud' ? this.adminToken || undefined : undefined,
    });
    if (this.ui.selectedMaterialId === id) {
      this.ui = { ...this.ui, selectedMaterialId: null };
    }
    await this.refreshMaterials();
  }

  async getMaterialFileBytes(id: string): Promise<MaterialFilePayload | null> {
    return this.materialsRepo.getFileBytes(id, {
      passcode: this.activePasscode || undefined,
      adminToken: this.materialsRepo.mode === 'cloud' ? this.adminToken || undefined : undefined,
    });
  }

  async configureCloudBackend(
    raw: Partial<CloudBackendConfig>,
    pendingAdminToken?: string
  ): Promise<{ ok: true } | { ok: false; error: string }> {
    const valid = validateCloudConfig(raw);
    if (!valid.ok) return valid;

    try {
      const nextRepo = new SupabaseMaterialsAdapter(valid.config);
      // Verify connectivity WITHOUT transmitting adminToken to an unverified URL
      const items = await nextRepo.listMaterials({
        passcode: this.activePasscode || undefined,
      });

      this.refreshSeq += 1;
      this.cloudConfig = valid.config;
      this.materialsRepo = nextRepo;
      saveCloudConfig(this.storage, valid.config);
      if (pendingAdminToken !== undefined) {
        this.adminToken = pendingAdminToken.trim();
      }
      this.materialsList = items;
      this.materialsLoadedOnce = true;
      this.lastRefreshFailedAt = 0;
      this.materialsError = null;
      this.ui = { ...this.ui, selectedMaterialId: items[0]?.id ?? null };
      this.mutationRevision += 1;
      this.notify();

      // If author supplied an adminToken, refresh once with admin view after URL is verified
      if (this.adminToken) {
        await this.refreshMaterials();
      }
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : '无法连接 Supabase 云端接口，请检查配置。',
      };
    }
  }

  async disconnectCloudBackend(): Promise<void> {
    clearCloudConfig(this.storage);
    this.cloudConfig = null;
    this.adminToken = '';
    this.activePasscode = '';
    this.materialsLoadedOnce = false;
    this.lastRefreshFailedAt = 0;
    this.materialsRepo = this.localMaterialsRepo;
    this.materialsList = [];
    this.ui = { ...this.ui, selectedMaterialId: null };
    await this.refreshMaterials();
  }

  setMaterialsFilter(
    mod: MaterialModuleTag | 'all',
    format: MaterialFormat | 'all' = this.ui.materialsFormatFilter
  ): void {
    this.ui = {
      ...this.ui,
      materialsModFilter: mod,
      materialsFormatFilter: format,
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

  jumpToMaterial(id: string): void {
    this.ui = {
      ...this.ui,
      activeTab: 'materials',
      materialsModFilter: 'all',
      materialsFormatFilter: 'all',
      selectedMaterialId: id,
      searchQuery: '',
    };
    this.mutationRevision += 1;
    this.notify();
  }

  setTab(tab: WorkspaceTab): void {
    if (this.ui.activeTab === tab) return;
    this.ui = { ...this.ui, activeTab: tab };
    this.mutationRevision += 1;
    this.notify();
    if (tab === 'materials') {
      void this.ensureMaterialsLoaded();
    }
  }

  setLang(lang: LangMode): void {
    if (this.progress.lang === lang) return;
    this.progress = { ...this.progress, lang, updatedAt: Date.now() };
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
    this.jumpNonce += 1;
    this.mutationRevision += 1;
    this.ui = {
      ...this.ui,
      activeTab: 'notes',
      notesModFilter: 'all',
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

  jumpToModuleCards(mod: ModuleId): void {
    this.mutationRevision += 1;
    this.ui = {
      ...this.ui,
      activeTab: 'cards',
      cardsModFilter: mod,
      cardsQueueMode: 'all',
      searchQuery: '',
    };
    this.notify();
  }

  jumpToModuleQuiz(mod: ModuleId): void {
    this.mutationRevision += 1;
    this.ui = {
      ...this.ui,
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
    this.progressRevision += 1;
    this.mutationRevision += 1;
    this.persist();
    this.notify();
  }
}
