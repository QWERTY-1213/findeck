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
  LangMode,
  ModuleId,
  QuizQuestion,
  SM2Rating,
  StorageAdapter,
  ThemeMode,
  UserProgressState,
} from '../data/types';

export type WorkspaceTab = 'notes' | 'cards' | 'quiz' | 'tools';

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
}

export type StoreListener = () => void;

export class AppStore {
  private readonly storage: StorageAdapter;
  private progress: UserProgressState;
  private ui: UiSessionState;
  private readonly listeners = new Set<StoreListener>();
  private progressRevision = 0;
  private mutationRevision = 0;
  private jumpNonce = 0;

  constructor(storage: StorageAdapter = new WebLocalStorageAdapter()) {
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
    };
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

  setTab(tab: WorkspaceTab): void {
    if (this.ui.activeTab === tab) return;
    this.ui = { ...this.ui, activeTab: tab };
    this.mutationRevision += 1;
    this.notify();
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
