import { computeQuizAnalytics } from '../core/quiz';
import { searchCurriculum, searchMaterials } from '../core/search';
import { buildSessionQueue } from '../core/sm2';
import { FLASHCARDS } from '../data/flashcards';
import { KNOWLEDGE_POINTS } from '../data/knowledgePoints';
import { QUIZZES } from '../data/quizzes';
import type { LangMode } from '../data/types';
import { clearEl, el, pickLangText } from './dom';
import type { AppStore, WorkspaceTab } from './store';
import { renderMasteryRingSvg } from './svgCharts';
import { FlashcardsView } from './views/FlashcardsView';
import { MaterialsView } from './views/MaterialsView';
import { NotesView } from './views/NotesView';
import { QuizView } from './views/QuizView';
import { ToolsView } from './views/ToolsView';

interface TabMeta {
  key: WorkspaceTab;
  zh: string;
  en: string;
  shortZh: string;
  shortEn: string;
}

const TABS: readonly TabMeta[] = [
  { key: 'notes', zh: '核心笔记', en: 'Notes', shortZh: '笔记', shortEn: 'Notes' },
  { key: 'cards', zh: '记忆卡', en: 'Flashcards', shortZh: '记忆卡', shortEn: 'Cards' },
  { key: 'quiz', zh: '实战测验', en: 'Quiz', shortZh: '测验', shortEn: 'Quiz' },
  { key: 'tools', zh: '量化沙盒', en: 'Tools', shortZh: '沙盒', shortEn: 'Tools' },
  { key: 'materials', zh: '资料分析', en: 'Materials', shortZh: '资料', shortEn: 'Docs' },
];

export class FinDeckApp {
  private readonly notesView: NotesView;
  private readonly cardsView: FlashcardsView;
  private readonly quizView: QuizView;
  private readonly toolsView: ToolsView;
  private readonly materialsView: MaterialsView;

  private sidebarEl!: HTMLElement;
  private mobileHeaderEl!: HTMLElement;
  private searchDropdownEl!: HTMLElement;
  private searchInputEl!: HTMLInputElement;
  private stageEl!: HTMLElement;
  private mobileBottomNavEl!: HTMLElement;
  private lastStageKey = '';

  constructor(
    private readonly root: HTMLElement,
    private readonly store: AppStore
  ) {
    this.notesView = new NotesView(store);
    this.cardsView = new FlashcardsView(store);
    this.quizView = new QuizView(store);
    this.toolsView = new ToolsView(store);
    this.materialsView = new MaterialsView(store);
  }

  mount(): void {
    this.buildShell();
    this.bindGlobalShortcuts();
    this.store.subscribe(() => this.render());
    this.render();
  }

  private buildShell(): void {
    clearEl(this.root);

    const shell = el('div', { className: 'app-shell' });
    this.sidebarEl = el('aside', {
      className: 'workbench-sidebar',
      attrs: { 'aria-label': 'Workbench Navigation' },
    });

    const mainCol = el('div', { className: 'main-column' });
    this.mobileHeaderEl = el('header', { className: 'mobile-header' });

    // Single shared global search bar (visible on both desktop & mobile, keeps focus across renders)
    const searchWrap = el('div', { className: 'global-search-bar' });
    searchWrap.style.padding = '12px 14px 0';
    const inputWrap = el('div', { className: 'search-input-wrap' });
    this.searchInputEl = el('input', {
      className: 'search-input',
      attrs: {
        type: 'search',
        'data-search': 'global',
        placeholder: '搜索知识点、公式、记忆卡或真题 (快捷键 /)...',
        'aria-label': 'Global search',
      },
    }) as HTMLInputElement;
    this.searchInputEl.addEventListener('input', () => {
      this.store.setSearchQuery(this.searchInputEl.value);
    });
    inputWrap.appendChild(this.searchInputEl);
    inputWrap.appendChild(el('span', { className: 'search-kbd', text: '/' }));
    searchWrap.appendChild(inputWrap);

    this.searchDropdownEl = el('div', { className: 'search-dropdown' });
    this.searchDropdownEl.hidden = true;
    searchWrap.appendChild(this.searchDropdownEl);

    this.stageEl = el('main', {
      className: 'stage-wrap',
      attrs: { id: 'main-stage' },
    });

    mainCol.appendChild(this.mobileHeaderEl);
    mainCol.appendChild(searchWrap);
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
        e.preventDefault();
        this.searchInputEl.focus();
      } else if (e.key === 'Escape' && this.store.getUi().searchQuery) {
        this.searchInputEl.value = '';
        this.store.setSearchQuery('');
      }
    });
  }

  private getTabCounts(): Record<WorkspaceTab, string> {
    const progress = this.store.getProgress();
    const dueCount = buildSessionQueue(
      FLASHCARDS,
      progress.cards,
      'all',
      'due',
      Date.now()
    ).length;
    const quizStats = computeQuizAnalytics(QUIZZES, progress.quizAnswers);
    const matCount = this.store.getMaterialsState().items.length;
    return {
      notes: String(KNOWLEDGE_POINTS.length),
      cards: `${dueCount}/${FLASHCARDS.length}`,
      quiz: `${quizStats.answered}/${quizStats.total}`,
      tools: '5',
      materials: String(matCount),
    };
  }

  private createLangSegmented(lang: LangMode): HTMLElement {
    const seg = el('div', { className: 'segmented', attrs: { role: 'group', 'aria-label': 'Language Mode' } });
    const modes: Array<{ key: LangMode; label: string }> = [
      { key: 'zh', label: '中文' },
      { key: 'bi', label: '双语' },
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

  private createThemeButton(lang: LangMode): HTMLElement {
    const theme = this.store.getTheme();
    const label =
      theme === 'light'
        ? `☾ ${pickLangText(lang, '夜间', 'Dark')}`
        : `☀ ${pickLangText(lang, '日间', 'Light')}`;
    const btn = el('button', {
      className: 'btn btn-sm',
      text: label,
      attrs: {
        type: 'button',
        'data-action': 'toggle-theme',
        'aria-label': pickLangText(lang, '切换深浅主题', 'Toggle theme'),
      },
    });
    btn.addEventListener('click', () => this.store.toggleTheme());
    return btn;
  }

  private renderSidebar(lang: LangMode, activeTab: WorkspaceTab, counts: Record<WorkspaceTab, string>): void {
    clearEl(this.sidebarEl);

    // Brand Masthead
    const brand = el('div');
    const title = el('h1', { className: 'masthead-title' });
    title.appendChild(document.createTextNode('FinDeck'));
    title.appendChild(el('span', { className: 'masthead-badge', text: 'v2.0' }));
    brand.appendChild(title);
    brand.appendChild(
      el('p', {
        className: 'masthead-sub',
        text: pickLangText(
          lang,
          '金融市场 · 衍生品 · 风险管理工作台',
          'Precision Finance & Derivatives Workbench'
        ),
      })
    );
    this.sidebarEl.appendChild(brand);

    // Mastery Ring Widget
    const progress = this.store.getProgress();
    const cardStates = Object.values(progress.cards);
    const masteredCards = cardStates.filter((c) => c.status === 'mastered').length;
    const learningCards = cardStates.filter((c) => c.status === 'learning').length;
    const quizStats = computeQuizAnalytics(QUIZZES, progress.quizAnswers);

    const masteryCard = el('div', { className: 'sidebar-card mastery-widget' });
    masteryCard.appendChild(
      renderMasteryRingSvg({
        masteredCards,
        learningCards,
        totalCards: FLASHCARDS.length,
        quizCorrect: quizStats.correct,
        quizTotal: quizStats.total,
      })
    );
    const stats = el('div', { className: 'mastery-stats' });
    stats.appendChild(
      el('strong', {
        text: pickLangText(lang, '学习掌握度', 'Mastery Index'),
      })
    );
    stats.appendChild(
      el('span', {
        className: 'mono',
        text: pickLangText(
          lang,
          `记忆卡: ${masteredCards}/${FLASHCARDS.length}`,
          `Cards: ${masteredCards}/${FLASHCARDS.length}`
        ),
      })
    );
    stats.appendChild(
      el('span', {
        className: 'mono',
        text: pickLangText(
          lang,
          `测验正确: ${quizStats.correct}/${quizStats.total}`,
          `Quiz: ${quizStats.correct}/${quizStats.total}`
        ),
      })
    );
    masteryCard.appendChild(stats);
    this.sidebarEl.appendChild(masteryCard);

    // Navigation Tabs
    const nav = el('nav', { className: 'sidebar-nav', attrs: { role: 'tablist' } });
    for (const tab of TABS) {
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
      btn.appendChild(
        el('span', { text: pickLangText(lang, tab.zh, tab.en) })
      );
      btn.appendChild(
        el('span', { className: 'tab-count-pill', text: counts[tab.key] })
      );
      btn.addEventListener('click', () => this.store.setTab(tab.key));
      nav.appendChild(btn);
    }
    this.sidebarEl.appendChild(nav);

    // Bottom Controls (Language, Theme, Quick Backup Jump)
    const controls = el('div', { className: 'sidebar-controls' });

    const langRow = el('div', { className: 'control-row' });
    langRow.appendChild(
      el('span', { className: 'field-label', text: pickLangText(lang, '语言', 'Lang') })
    );
    langRow.appendChild(this.createLangSegmented(lang));
    controls.appendChild(langRow);

    const themeRow = el('div', { className: 'control-row' });
    themeRow.appendChild(
      el('span', { className: 'field-label', text: pickLangText(lang, '主题', 'Theme') })
    );
    themeRow.appendChild(this.createThemeButton(lang));
    controls.appendChild(themeRow);

    const backupBtn = el('button', {
      className: 'btn btn-sm',
      text: pickLangText(lang, 'JSON 备份 / 导入', 'JSON Backup / Import'),
      attrs: { type: 'button' },
    });
    backupBtn.addEventListener('click', () => this.store.setTab('tools'));
    controls.appendChild(backupBtn);

    this.sidebarEl.appendChild(controls);
  }

  private renderMobileChrome(lang: LangMode, activeTab: WorkspaceTab): void {
    clearEl(this.mobileHeaderEl);
    const top = el('div', { className: 'mobile-header-top' });
    const brand = el('div');
    const title = el('h1', { className: 'masthead-title' });
    title.style.fontSize = '1.1rem';
    title.appendChild(document.createTextNode('FinDeck'));
    title.appendChild(el('span', { className: 'masthead-badge', text: 'v2' }));
    brand.appendChild(title);
    top.appendChild(brand);

    const controls = el('div', { className: 'mobile-header-controls' });
    controls.appendChild(this.createLangSegmented(lang));
    controls.appendChild(this.createThemeButton(lang));
    top.appendChild(controls);
    this.mobileHeaderEl.appendChild(top);

    clearEl(this.mobileBottomNavEl);
    for (const tab of TABS) {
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
      if (lang === 'bi') {
        btn.appendChild(el('span', { text: tab.shortZh }));
        btn.appendChild(el('span', { className: 'mobile-nav-sub', text: tab.shortEn }));
      } else {
        btn.appendChild(el('span', { text: lang === 'en' ? tab.shortEn : tab.shortZh }));
      }
      btn.addEventListener('click', () => this.store.setTab(tab.key));
      this.mobileBottomNavEl.appendChild(btn);
    }
  }

  private renderSearchDropdown(lang: LangMode, query: string): void {
    this.searchInputEl.placeholder = pickLangText(
      lang,
      '搜索知识点、公式、记忆卡或真题 (快捷键 /)...',
      'Search KPs, formulas, flashcards, or quizzes (shortcut /)...'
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
    const hits = searchCurriculum(query, {
      knowledgePoints: KNOWLEDGE_POINTS,
      flashcards: FLASHCARDS,
      quizzes: QUIZZES,
    });
    const materialHits = searchMaterials(query, this.store.getMaterialsState().items);

    const totalHits =
      hits.knowledgePoints.length +
      hits.flashcards.length +
      hits.quizzes.length +
      materialHits.length;

    if (totalHits === 0) {
      this.searchDropdownEl.appendChild(
        el('div', {
          className: 'search-hit-meta',
          text: pickLangText(lang, '未找到匹配内容。', 'No matching curriculum results.'),
        })
      );
      return;
    }

    if (hits.knowledgePoints.length > 0) {
      this.searchDropdownEl.appendChild(
        el('div', {
          className: 'search-group-title',
          text: pickLangText(lang, '知识点 Knowledge Points', 'Knowledge Points'),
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
        btn.appendChild(
          el('span', {
            className: 'search-hit-meta',
            text: `${h.item.id} · ${pickLangText(lang, h.item.modLabelZh, h.item.modLabelEn)}`,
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
      for (const h of hits.flashcards.slice(0, 5)) {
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
          this.store.jumpToModuleCards(h.item.mod);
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
      for (const h of hits.quizzes.slice(0, 5)) {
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
          this.store.jumpToModuleQuiz(h.item.mod);
        });
        this.searchDropdownEl.appendChild(btn);
      }
    }

    if (materialHits.length > 0) {
      this.searchDropdownEl.appendChild(
        el('div', {
          className: 'search-group-title',
          text: pickLangText(lang, '资料分析 Materials', 'Materials & Analysis'),
        })
      );
      for (const h of materialHits.slice(0, 5)) {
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
            text: `${h.item.format.toUpperCase()} · ${h.item.fileName}`,
          })
        );
        btn.addEventListener('click', () => {
          this.searchInputEl.value = '';
          this.store.jumpToMaterial(h.item.id);
        });
        this.searchDropdownEl.appendChild(btn);
      }
    }
  }

  render(): void {
    const ui = this.store.getUi();
    const progress = this.store.getProgress();
    const lang = progress.lang;
    const counts = this.getTabCounts();

    this.renderSidebar(lang, ui.activeTab, counts);
    this.renderMobileChrome(lang, ui.activeTab);
    this.renderSearchDropdown(lang, ui.searchQuery);

    const stageKey = JSON.stringify([
      ui.activeTab,
      ui.notesModFilter,
      ui.notesBookmarksOnly,
      ui.cardsModFilter,
      ui.cardsQueueMode,
      ui.quizModFilter,
      ui.quizWrongOnly,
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

    if (ui.activeTab !== 'materials') {
      this.materialsView.dispose();
    }

    if (ui.activeTab === 'notes') {
      this.notesView.render(this.stageEl);
    } else if (ui.activeTab === 'cards') {
      this.cardsView.render(this.stageEl);
    } else if (ui.activeTab === 'quiz') {
      this.quizView.render(this.stageEl);
    } else if (ui.activeTab === 'materials') {
      this.materialsView.render(this.stageEl);
    } else {
      this.toolsView.render(this.stageEl);
    }
  }
}
