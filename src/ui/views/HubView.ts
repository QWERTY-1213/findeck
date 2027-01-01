import {
  buildCatalogTreeOverview,
  CATALOG_SECTIONS,
  getCatalogSectionLabel,
  getCatalogSectionShortLabel,
  type HubCatalogFilter,
  type HubSortMode,
  isChineseDominantMaterial,
  localizeCatalogGroup,
  matchesCatalogFilter,
  resolveMaterialCatalog,
  sortByCatalogMode,
} from '../../core/catalog';
import {
  type AnyCourseId,
  dynamicCourseIdFromMaterial,
  formatCourseItemCode,
  isDynamicCourseId,
  isDynamicCourseMaterial,
} from '../../core/dynamicCourse';
import type {
  HubCourseSearchInput,
  HubCourseSearchMatch,
  HubDirectorySearchResult,
  HubMaterialSearchMatch,
} from '../../core/search';
import { buildSessionQueue } from '../../core/sm2';
import { BUILTIN_POLICY_GUIDE_ID } from '../../data/builtinCatalogIndex';
import {
  COURSES,
  getAllLoadedCourses,
  getLoadedCourseCorpus,
  loadAllCourseCorpora,
} from '../../data/courses/registry';
import {
  type CatalogSectionId,
  type MaterialRecord,
  MIN_PASSCODE_LENGTH,
} from '../../data/materialsTypes';
import type { KnowledgePoint, LangMode } from '../../data/types';
import {
  appendHighlightedText,
  clearEl,
  createChevronSvg,
  createSearchIconSvg,
  el,
  pickLangText,
  pickUiText,
} from '../dom';
import type { AppStore } from '../store';

interface CatalogIndexEntry {
  kind: 'course' | 'material';
  id: string;
  courseId?: AnyCourseId;
  title: string;
  section: CatalogSectionId;
  group?: string;
  visibility: 'public' | 'private';
  formatLabel: string;
  updatedAt: number;
  material?: MaterialRecord;
}

const EMPTY_COURSE_MATCH: HubCourseSearchMatch = {
  matched: false,
  kpIds: [],
  moduleIds: [],
  flashcardCount: 0,
  quizCount: 0,
  snippets: [],
};

function getCourseMatch(res: HubDirectorySearchResult, courseId: AnyCourseId | undefined): HubCourseSearchMatch {
  return (courseId && res.courses[courseId]) || EMPTY_COURSE_MATCH;
}

function toStubKp(k: { id: string; mod: KnowledgePoint['mod']; titleZh: string; titleEn: string }): KnowledgePoint {
  return {
    id: k.id,
    mod: k.mod,
    modLabelZh: '',
    modLabelEn: '',
    anchor: '',
    titleZh: k.titleZh,
    titleEn: k.titleEn,
    essenceZh: '',
    essenceEn: '',
    headersZh: [],
    headersEn: [],
    rows: [],
    formula: '',
    pitfallZh: '',
    pitfallEn: '',
  };
}

function getPolicyPrimaryAnchor(mat: MaterialRecord): string {
  const pol = mat.analysis.policy;
  if (!pol) return 'analysis-summary';
  if (mat.id === BUILTIN_POLICY_GUIDE_ID && mat.rawTextLoaded === false) return 'policy-redlines';
  if (pol.redLines.length > 0) return 'policy-redlines';
  if (pol.decisionRules.length > 0) return 'policy-decisions';
  if (pol.procedures.length > 0 || pol.checklist.length > 0) return 'policy-procedures';
  if (pol.faqs.length > 0) return 'policy-faq';
  return 'policy-scope';
}

function formatMaterialFormatLabel(mat: MaterialRecord, lang: LangMode): string {
  if (mat.parseStatus === 'legacy_binary') {
    return pickUiText(lang, '旧版归档', 'ARCHIVE');
  }
  if (mat.source === 'builtin') return 'MD';
  return mat.format.toUpperCase();
}

export class HubView {
  private directoryQuery = '';
  private lastNormalizedQuery = '';
  private expandedRowIds = new Set<string>();
  private searchCollapsedRowIds = new Set<string>();
  private collapsedGroupHeaders = new Set<string>();
  private lastScopeKey = '';
  private lastContainer: HTMLElement | null = null;
  private searchDebounceTimer: number | null = null;
  private fullCorpusLoading = false;
  private lastCorpusFailAt = 0;
  private searchFilterFn: typeof import('../../core/search').filterHubDirectory | null = null;

  // Live DOM refs so typing in the Hub directory search never destroys input focus
  private contextBarEl: HTMLElement | null = null;
  private dirMatchBadgeEl: HTMLElement | null = null;
  private dirClearBtnEl: HTMLButtonElement | null = null;
  private dirKbdHintEl: HTMLElement | null = null;
  private indexBodyEl: HTMLElement | null = null;

  constructor(private readonly store: AppStore) {}

  private ensureFullSearchCorpus(): void {
    if (this.fullCorpusLoading) return;
    if (this.lastCorpusFailAt > 0 && Date.now() - this.lastCorpusFailAt < 30_000) return;
    const hasSearch = Boolean(this.searchFilterFn);
    const hasCurr = Boolean(getAllLoadedCourses());
    const hasPolicy = this.store.getAllCatalogMaterials()[0]?.rawTextLoaded !== false;
    const hasUnhydratedDyn = this.store
      .getAllWorkbenchCourses()
      .some((c) => c.isDynamic && !c.hydrated);
    if (hasSearch && hasCurr && hasPolicy && !hasUnhydratedDyn) return;
    this.fullCorpusLoading = true;
    // Trigger remote/IndexedDB catalog + dynamic course hydration independently
    void this.store
      .ensureMaterialsLoaded(true)
      .then(() => this.store.ensureAllDynamicCoursesLoaded())
      .then(() => {
        if (this.directoryQuery.trim() && this.lastContainer?.isConnected) {
          this.updateSearchableRegions();
        }
      });
    void Promise.allSettled([
      hasSearch ? Promise.resolve(null) : import('../../core/search'),
      hasCurr ? Promise.resolve(null) : loadAllCourseCorpora(),
      hasPolicy ? Promise.resolve(null) : this.store.ensureFullPolicyGuideLoaded(true),
    ])
      .then(([searchRes, currRes, polRes]) => {
        if (searchRes.status === 'fulfilled' && searchRes.value) {
          this.searchFilterFn = searchRes.value.filterHubDirectory;
        }
        const anyRejected =
          searchRes.status === 'rejected' ||
          currRes.status === 'rejected' ||
          polRes.status === 'rejected';
        this.lastCorpusFailAt = anyRejected ? Date.now() : 0;
      })
      .finally(() => {
        this.fullCorpusLoading = false;
        if (this.directoryQuery.trim() && this.lastContainer?.isConnected) {
          this.updateSearchableRegions();
        }
      });
  }

  private rerender(): void {
    if (this.lastContainer) {
      this.render(this.lastContainer);
    }
  }

  private getCourseDueCount(courseId: AnyCourseId): number {
    const progress = this.store.getProgress();
    const meta = this.store.getCourseMetaById(courseId);
    return buildSessionQueue(
      meta.cardIndex,
      progress.cards,
      'all',
      'due',
      Date.now()
    ).length;
  }

  private runDirectorySearch(
    allMaterials: readonly MaterialRecord[],
    lang: LangMode
  ): HubDirectorySearchResult {
    const trimmed = this.directoryQuery.trim();
    if (!trimmed) {
      return {
        active: false,
        normalizedQuery: '',
        courses: Object.create(null) as Record<string, HubCourseSearchMatch>,
        materials: Object.create(null) as Record<string, HubMaterialSearchMatch>,
        totalMatchedDocs: 0,
        totalMatchedNodes: 0,
      };
    }
    const loadedAll = getAllLoadedCourses();
    const hasPolicy = allMaterials[0]?.rawTextLoaded !== false;
    if (!this.searchFilterFn || !loadedAll || !hasPolicy) {
      this.ensureFullSearchCorpus();
    }
    if (!this.searchFilterFn) {
      // Lightweight instant substring fallback while lazy search.ts chunk resolves (<10ms)
      const qLower = trimmed.toLowerCase();
      const qTokens = qLower.split(/\s+/).filter(Boolean);
      const matchTokens = (hay: string) => qTokens.length > 0 && qTokens.every((tok) => hay.includes(tok));
      const materialsMap: Record<string, HubMaterialSearchMatch> = Object.create(null);
      let totalDocs = 0;
      let totalNodes = 0;
      for (const mat of allMaterials) {
        const hay = `${mat.title}\n${mat.analysis.summary}\n${(mat.analysis.tags ?? []).join(' ')}`.toLowerCase();
        if (matchTokens(hay)) {
          materialsMap[mat.id] = {
            matched: true,
            score: 10,
            matchedClauseIds: [],
            matchedOutlineAnchors: [],
            matchLabels: [{ text: mat.title, readerMode: 'split' }],
            hitNodeCount: 1,
          };
          totalDocs += 1;
          totalNodes += 1;
        }
      }
      const coursesMap = Object.create(null) as Record<string, HubCourseSearchMatch>;
      for (const meta of this.store.getAllWorkbenchCourses()) {
        const kpIds = meta.kpIndex
          .filter((k) => matchTokens(`${k.titleZh} ${k.titleEn}`.toLowerCase()))
          .map((k) => k.id);
        const headerHay = `${meta.titleZh} ${meta.titleEn} ${meta.searchText}`.toLowerCase();
        const courseMatched = kpIds.length > 0 || matchTokens(headerHay);
        if (courseMatched && !meta.isDynamic) {
          totalDocs += 1;
          totalNodes += Math.max(1, kpIds.length);
        }
        coursesMap[meta.id] = {
          matched: courseMatched,
          kpIds,
          moduleIds: [],
          flashcardCount: 0,
          quizCount: 0,
          snippets: [],
        };
      }
      return {
        active: true,
        normalizedQuery: qLower,
        courses: coursesMap,
        materials: materialsMap,
        totalMatchedDocs: totalDocs,
        totalMatchedNodes: totalNodes,
      };
    }
    const allCourses = this.store.getAllWorkbenchCourses();
    const courseInputs: HubCourseSearchInput[] = allCourses.map((meta) => {
      const corpus = this.store.getLoadedCourseCorpusById(meta.id);
      return {
        id: meta.id,
        metaText: `${meta.titleZh} ${meta.titleEn} ${meta.groupZh} ${meta.groupEn} ${meta.searchText}`,
        modules: meta.modules,
        knowledgePoints: corpus ? corpus.knowledgePoints : meta.kpIndex.map(toStubKp),
        flashcards: corpus ? corpus.flashcards : [],
        quizzes: corpus ? corpus.quizzes : [],
      };
    });
    return this.searchFilterFn(
      this.directoryQuery,
      {
        courses: courseInputs,
        materials: allMaterials,
      },
      lang
    );
  }

  private buildAllEntries(
    allMaterials: readonly MaterialRecord[],
    lang: LangMode
  ): CatalogIndexEntry[] {
    const entries: CatalogIndexEntry[] = COURSES.map((meta) => ({
      kind: 'course' as const,
      id: meta.catalogId,
      courseId: meta.id,
      title: pickLangText(lang, meta.titleZh, meta.titleEn),
      section: 'course' as CatalogSectionId,
      group: lang === 'en' ? meta.groupEn : meta.groupZh,
      visibility: 'public' as const,
      formatLabel: pickUiText(lang, '课程', 'COURSE'),
      updatedAt: meta.updatedAt,
    }));

    for (let i = 0; i < allMaterials.length; i += 1) {
      const mat = allMaterials[i];
      const placement = resolveMaterialCatalog(mat);
      const localizedGroup = localizeCatalogGroup(placement.section, placement.group, lang);
      if (isDynamicCourseMaterial(mat)) {
        const dynId = dynamicCourseIdFromMaterial(mat.id);
        const dynMeta = this.store.getCourseMetaById(dynId);
        entries.push({
          kind: 'course',
          id: mat.id,
          courseId: dynId,
          title: pickLangText(lang, dynMeta.titleZh, dynMeta.titleEn),
          section: placement.section,
          group: localizedGroup || (lang === 'en' ? dynMeta.groupEn : dynMeta.groupZh),
          visibility: mat.visibility,
          formatLabel: pickUiText(lang, '课程', 'COURSE'),
          updatedAt: mat.updatedAt || mat.createdAt || 0,
          material: mat,
        });
        continue;
      }
      const pairedEnTitle =
        mat.source === 'builtin'
          ? this.store.getPairedPolicyGuideEn().title
          : mat.analysis.i18nEn?.title;
      const matTitle = pairedEnTitle
        ? pickLangText(lang, mat.title, pairedEnTitle)
        : mat.title;
      entries.push({
        kind: 'material',
        id: mat.id,
        title: matTitle,
        section: placement.section,
        group: localizedGroup,
        visibility: mat.visibility,
        formatLabel: formatMaterialFormatLabel(mat, lang),
        updatedAt: mat.updatedAt || mat.createdAt || 0,
        material: mat,
      });
    }

    return entries;
  }

  private updateSearchableRegions(): void {
    const lang = this.store.getLang();
    const ui = this.store.getUi();
    const allMaterials = this.store.getMaterialsState().items;
    const searchRes = this.runDirectorySearch(allMaterials, lang);
    if (searchRes.normalizedQuery !== this.lastNormalizedQuery) {
      this.lastNormalizedQuery = searchRes.normalizedQuery;
      this.searchCollapsedRowIds.clear();
    }

    const hasRawQuery = this.directoryQuery.length > 0;
    if (this.contextBarEl) {
      this.contextBarEl.classList.toggle('is-searching', searchRes.active);
    }
    if (this.dirClearBtnEl) {
      this.dirClearBtnEl.hidden = !hasRawQuery;
    }
    if (this.dirKbdHintEl) {
      this.dirKbdHintEl.hidden = hasRawQuery;
    }

    const allEntries = this.buildAllEntries(allMaterials, lang);
    const scopedEntries = allEntries.filter((entry) => {
      if (
        !matchesCatalogFilter(
          { section: entry.section, group: entry.group },
          entry.visibility,
          ui.hubDomainFilter,
          ui.hubGroupFilter
        )
      ) {
        return false;
      }
      if (!searchRes.active) return true;
      if (entry.kind === 'course') {
        return (
          getCourseMatch(searchRes, entry.courseId).matched ||
          (Boolean(entry.material) && Boolean(searchRes.materials[entry.id]?.matched))
        );
      }
      return Boolean(searchRes.materials[entry.id]?.matched);
    });

    const sortedEntries = sortByCatalogMode(scopedEntries, ui.hubSortMode, lang);

    if (this.dirMatchBadgeEl) {
      if (searchRes.active) {
        const scopedDocs = sortedEntries.length;
        let scopedHits = 0;
        for (const e of sortedEntries) {
          if (e.kind === 'course') {
            const cm = getCourseMatch(searchRes, e.courseId);
            scopedHits +=
              cm.kpIds.length +
              (cm.flashcardCount > 0 ? 1 : 0) +
              (cm.quizCount > 0 ? 1 : 0) || 1;
          } else {
            scopedHits += Math.max(1, searchRes.materials[e.id]?.hitNodeCount ?? 1);
          }
        }
        const isFilteredSubset =
          (ui.hubDomainFilter !== 'all' || Boolean(ui.hubGroupFilter)) &&
          scopedDocs !== searchRes.totalMatchedDocs;
        const loadingSuffix = this.fullCorpusLoading
          ? pickUiText(lang, ' · 载入全文索引…', ' · indexing…')
          : '';
        if (isFilteredSubset) {
          this.dirMatchBadgeEl.textContent =
            pickUiText(
              lang,
              `${scopedDocs} 份（全库 ${searchRes.totalMatchedDocs} 份）`,
              `${scopedDocs} here (${searchRes.totalMatchedDocs} total)`
            ) + loadingSuffix;
        } else {
          this.dirMatchBadgeEl.textContent =
            pickUiText(
              lang,
              `找到 ${scopedDocs} 份 · ${scopedHits} 处`,
              `${scopedDocs} docs · ${scopedHits} hits`
            ) + loadingSuffix;
        }
        this.dirMatchBadgeEl.className = `hub-index-stat mono${scopedDocs === 0 ? ' is-empty' : ' is-hit'}`;
      } else {
        this.dirMatchBadgeEl.textContent = pickUiText(
          lang,
          `${sortedEntries.length} 份`,
          `${sortedEntries.length} items`
        );
        this.dirMatchBadgeEl.className = 'hub-index-stat mono';
      }
    }

    if (this.indexBodyEl) {
      this.renderIndexBody(
        this.indexBodyEl,
        lang,
        ui.hubDomainFilter,
        ui.hubGroupFilter,
        ui.hubSortMode,
        sortedEntries,
        searchRes
      );
    }
  }

  render(container: HTMLElement): void {
    const prevInput = container.querySelector<HTMLInputElement>('input[data-search="hub-directory"]');
    const hadSearchFocus = Boolean(prevInput && document.activeElement === prevInput);
    const prevSelStart = prevInput?.selectionStart ?? null;
    const prevSelEnd = prevInput?.selectionEnd ?? null;

    this.lastContainer = container;
    clearEl(container);

    const lang = this.store.getLang();
    const ui = this.store.getUi();
    const scopeKey = `${ui.hubDomainFilter}::${ui.hubGroupFilter ?? ''}`;
    if (scopeKey !== this.lastScopeKey) {
      this.lastScopeKey = scopeKey;
      this.searchCollapsedRowIds.clear();
    }
    const matState = this.store.getMaterialsState();
    const overview = buildCatalogTreeOverview(matState.items, lang);

    const shell = el('div', {
      className: 'hub-catalog-shell',
      attrs: { 'data-hub-section': 'hero' },
    });

    // 1. Minimal Borderless-Feel Search Bar (strictly === 1 visible search input on Hub)
    const searchBar = el('section', {
      className: 'hub-search-strip',
      attrs: { 'data-hub-section': 'directory-search' },
    });
    const searchField = el('div', { className: 'hub-dir-search-field' });
    searchField.appendChild(createSearchIconSvg());

    const dirInput = el('input', {
      className: 'hub-dir-search-input',
      attrs: {
        type: 'search',
        value: this.directoryQuery,
        'data-search': 'hub-directory',
        placeholder: pickUiText(
          lang,
          '搜科目、制度、奖学金、第二课堂或条款号…',
          'Search courses, policies, scholarships, clauses…'
        ),
        'aria-label': pickUiText(lang, '检索资料架', 'Search library'),
      },
    }) as HTMLInputElement;

    const kbdHint = el('span', { className: 'hub-dir-kbd mono', text: '/' });
    kbdHint.hidden = this.directoryQuery.length > 0;
    this.dirKbdHintEl = kbdHint;

    const clearBtn = el('button', {
      className: 'hub-dir-clear-btn',
      text: '×',
      attrs: {
        type: 'button',
        'data-action': 'clear-hub-search',
        'aria-label': pickUiText(lang, '清空搜索', 'Clear search'),
      },
    }) as HTMLButtonElement;
    clearBtn.hidden = this.directoryQuery.length === 0;
    clearBtn.addEventListener('click', () => {
      this.directoryQuery = '';
      this.searchCollapsedRowIds.clear();
      dirInput.value = '';
      this.updateSearchableRegions();
      dirInput.focus();
    });
    this.dirClearBtnEl = clearBtn;

    dirInput.addEventListener('focus', () => {
      this.ensureFullSearchCorpus();
    });
    dirInput.addEventListener('input', () => {
      this.directoryQuery = dirInput.value;
      this.searchCollapsedRowIds.clear();
      if (this.directoryQuery.trim()) {
        this.ensureFullSearchCorpus();
      }
      if (this.searchDebounceTimer !== null) {
        window.clearTimeout(this.searchDebounceTimer);
      }
      this.searchDebounceTimer = window.setTimeout(() => {
        this.searchDebounceTimer = null;
        this.updateSearchableRegions();
      }, 45);
    });
    dirInput.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (this.directoryQuery) {
          this.directoryQuery = '';
          this.searchCollapsedRowIds.clear();
          dirInput.value = '';
          this.updateSearchableRegions();
        } else {
          dirInput.blur();
        }
      }
    });

    searchField.appendChild(dirInput);
    searchField.appendChild(kbdHint);
    searchField.appendChild(clearBtn);
    searchBar.appendChild(searchField);
    shell.appendChild(searchBar);

    // 2. Mobile-Only Horizontal Scrollable Category Rail (< 960px, zero wrapping, zero overlap)
    const mobileRailWrap = el('nav', {
      className: 'hub-mobile-rail-wrap',
      attrs: {
        'aria-label': pickUiText(lang, '移动端分类筛选', 'Mobile category filter'),
        'data-hub-nav': 'mobile',
      },
    });
    const mobileRail = el('div', { className: 'hub-mobile-rail' });

    const mobileItems: Array<{
      key: HubCatalogFilter;
      label: string;
      count: number;
    }> = [
      { key: 'all', label: pickUiText(lang, '全部', 'All'), count: overview.totalAllCount },
      ...overview.sections.map((s) => ({
        key: s.meta.id as HubCatalogFilter,
        label: pickUiText(lang, s.meta.labelZh, s.meta.shortEn),
        count: s.totalCount,
      })),
      { key: 'private', label: pickUiText(lang, '私密', 'Private'), count: overview.privateCount },
    ];

    for (const item of mobileItems) {
      const isActive = ui.hubDomainFilter === item.key && !ui.hubGroupFilter;
      const isParentActive = ui.hubDomainFilter === item.key;
      const btn = el('button', {
        className: `hub-mobile-tab${isParentActive ? ' active' : ''}${item.count === 0 ? ' is-empty' : ''}`,
        attrs: {
          type: 'button',
          'data-hub-mobile-filter': item.key,
          'aria-pressed': String(isActive),
        },
      });
      btn.appendChild(el('span', { text: item.label }));
      btn.appendChild(el('span', { className: 'hub-mobile-tab-count mono', text: String(item.count) }));
      btn.addEventListener('click', () => this.store.setHubCatalogScope(item.key, null));
      mobileRail.appendChild(btn);
    }
    mobileRailWrap.appendChild(mobileRail);

    // Optional Mobile 2nd-level subgroup bar when active section has subgroups
    if (ui.hubDomainFilter !== 'all' && ui.hubDomainFilter !== 'private') {
      const activeSec = overview.sections.find((s) => s.meta.id === ui.hubDomainFilter);
      if (activeSec && activeSec.groups.length > 0) {
        const subRail = el('div', { className: 'hub-mobile-subrail' });
        const allSubBtn = el('button', {
          className: `hub-mobile-subchip${!ui.hubGroupFilter ? ' active' : ''}`,
          text: pickUiText(lang, '全部分组', 'All'),
          attrs: { type: 'button', 'aria-pressed': String(!ui.hubGroupFilter) },
        });
        allSubBtn.addEventListener('click', () =>
          this.store.setHubCatalogScope(activeSec.meta.id, null)
        );
        subRail.appendChild(allSubBtn);

        for (const grp of activeSec.groups) {
          const isGrpActive = ui.hubGroupFilter === grp.name;
          const gBtn = el('button', {
            className: `hub-mobile-subchip${isGrpActive ? ' active' : ''}`,
            text: `${grp.name} ${grp.count}`,
            attrs: {
              type: 'button',
              'data-hub-mobile-group': grp.name,
              'aria-pressed': String(isGrpActive),
            },
          });
          gBtn.addEventListener('click', () =>
            this.store.setHubCatalogScope(activeSec.meta.id, grp.name)
          );
          subRail.appendChild(gBtn);
        }
        mobileRailWrap.appendChild(subRail);
      }
    }

    shell.appendChild(mobileRailWrap);

    // 3. Quiet Context Header & Inline Utilities (no marketing subtitle, no bloated hero)
    const contextBar = el('div', {
      className: `hub-context-bar${ui.hubGroupFilter ? ' has-subgroup' : ''}${this.directoryQuery.trim() ? ' is-searching' : ''}`,
    });
    this.contextBarEl = contextBar;
    const ctxLeft = el('div', { className: 'hub-context-left' });

    const scopeHeading = el('h1', { className: 'hub-context-title' });
    if (ui.hubDomainFilter === 'all') {
      scopeHeading.textContent = pickUiText(lang, '全部资料', 'All Library');
    } else if (ui.hubDomainFilter === 'private') {
      scopeHeading.textContent = pickUiText(lang, '口令私密', 'Private');
    } else {
      scopeHeading.textContent = getCatalogSectionLabel(ui.hubDomainFilter, lang);
    }
    ctxLeft.appendChild(scopeHeading);

    if (ui.hubGroupFilter) {
      ctxLeft.appendChild(el('span', { className: 'hub-context-sep', text: '/' }));
      ctxLeft.appendChild(el('span', { className: 'hub-context-group', text: ui.hubGroupFilter }));
      const clearGrpBtn = el('button', {
        className: 'hub-context-reset',
        text: '×',
        attrs: {
          type: 'button',
          'data-action': 'clear-hub-group',
          'aria-label': pickUiText(lang, '清除分组筛选', 'Clear subgroup filter'),
        },
      });
      clearGrpBtn.addEventListener('click', () =>
        this.store.setHubCatalogScope(ui.hubDomainFilter, null)
      );
      ctxLeft.appendChild(clearGrpBtn);
    }

    const statBadge = el('span', {
      className: 'hub-index-stat mono',
      attrs: { 'data-hub-search-stat': 'true' },
    });
    this.dirMatchBadgeEl = statBadge;
    ctxLeft.appendChild(statBadge);
    contextBar.appendChild(ctxLeft);

    const ctxRight = el('div', { className: 'hub-context-right' });

    // Subtle Sort Toggle (Grouped / Recent / Title — explicit, unambiguous semantics)
    const sortGroup = el('div', {
      className: 'hub-sort-group',
      attrs: { role: 'group', 'aria-label': pickUiText(lang, '排列方式', 'Sort order') },
    });
    const sortModes: Array<{ key: HubSortMode; label: string }> = [
      { key: 'grouped', label: pickUiText(lang, '分类', 'Grouped') },
      { key: 'updated', label: pickUiText(lang, '最新', 'Recent') },
      { key: 'title', label: pickUiText(lang, '标题', 'Title') },
    ];
    sortModes.forEach((m, idx) => {
      if (idx > 0) sortGroup.appendChild(el('span', { className: 'hub-sort-dot', text: '·' }));
      const sBtn = el('button', {
        className: `hub-sort-btn${ui.hubSortMode === m.key ? ' active' : ''}`,
        text: m.label,
        attrs: {
          type: 'button',
          'data-hub-sort': m.key,
          'aria-pressed': String(ui.hubSortMode === m.key),
        },
      });
      sBtn.addEventListener('click', () => this.store.setHubSortMode(m.key));
      sortGroup.appendChild(sBtn);
    });
    ctxRight.appendChild(sortGroup);

    const actionCluster = el('div', { className: 'hub-context-actions' });
    const passcodeBtn = el('button', {
      className: `hub-quiet-btn${matState.activePasscode ? ' is-unlocked' : ''}`,
      text: matState.activePasscode
        ? pickUiText(lang, '私密已开', 'Unlocked')
        : pickUiText(lang, '口令', 'Passcode'),
      attrs: { type: 'button', 'data-action': 'hub-open-passcode' },
    });
    passcodeBtn.addEventListener('click', () => this.store.openMaterialPasscodePanel());
    actionCluster.appendChild(passcodeBtn);

    const importBtn = el('button', {
      className: 'hub-quiet-btn is-accent',
      text: pickUiText(lang, '+ 导入', '+ Import'),
      attrs: { type: 'button', 'data-action': 'hub-open-upload' },
    });
    importBtn.addEventListener('click', () => {
      const preset =
        ui.hubDomainFilter !== 'all' && ui.hubDomainFilter !== 'private'
          ? { section: ui.hubDomainFilter, group: ui.hubGroupFilter }
          : undefined;
      this.store.openMaterialUploader(preset);
    });
    actionCluster.appendChild(importBtn);
    ctxRight.appendChild(actionCluster);

    contextBar.appendChild(ctxRight);
    shell.appendChild(contextBar);

    // 4. High-Density Warm-Paper Bibliographic Index Table
    const indexSec = el('section', {
      className: 'hub-index-section',
      attrs: { 'data-hub-section': 'index' },
    });
    const indexBody = el('div', { className: 'hub-index-body' });
    this.indexBodyEl = indexBody;
    indexSec.appendChild(indexBody);
    shell.appendChild(indexSec);

    // Populate search-bound rows
    this.updateSearchableRegions();

    // 5. Quiet Editorial Colophon
    const footer = el('footer', { className: 'compliance-footer hub-colophon' });
    footer.appendChild(
      el('span', {
        text: pickUiText(
          lang,
          'PolyForm 非商用 1.0.0 · 遵循协议的非商用学习免费，超出许可范围须另行授权 · 文档默认保存在本机浏览器。',
          'PolyForm Noncommercial 1.0.0 · Free within permitted noncommercial scope; other uses require authorization · Local-first storage.'
        ),
      })
    );
    shell.appendChild(footer);

    container.appendChild(shell);

    if (hadSearchFocus) {
      dirInput.focus();
      if (prevSelStart !== null && prevSelEnd !== null) {
        try {
          dirInput.setSelectionRange(prevSelStart, prevSelEnd);
        } catch {
          // ignore input types that disallow selectionRange
        }
      }
    }
  }

  private renderIndexBody(
    host: HTMLElement,
    lang: LangMode,
    domainFilter: HubCatalogFilter,
    groupFilter: string | null,
    sortMode: HubSortMode,
    entries: readonly CatalogIndexEntry[],
    searchRes: HubDirectorySearchResult
  ): void {
    clearEl(host);

    if (entries.length === 0) {
      this.renderEmptyState(host, lang, domainFilter, groupFilter, searchRes);
      return;
    }

    // Explicit grouping precedence:
    // - Only group by section/subgroup when sortMode === 'grouped' and not searching.
    // - When user explicitly picks 'updated' (最新) or 'title' (标题), render a global flat sorted list so newest/A-Z is never buried under fixed section buckets!
    const shouldGroupBySection =
      sortMode === 'grouped' && domainFilter === 'all' && !groupFilter && !searchRes.active;
    if (shouldGroupBySection) {
      const bySection = new Map<CatalogSectionId, CatalogIndexEntry[]>();
      for (const e of entries) {
        const list = bySection.get(e.section) ?? [];
        list.push(e);
        bySection.set(e.section, list);
      }
      const sectionCount = bySection.size;
      for (const secMeta of CATALOG_SECTIONS) {
        const secEntries = bySection.get(secMeta.id);
        if (!secEntries || secEntries.length === 0) continue;
        if (sectionCount > 1) {
          const secHead = el('div', {
            className: 'hub-list-divider',
            attrs: { 'data-section': secMeta.id },
          });
          const secLink = el('button', {
            className: 'hub-list-divider-btn',
            attrs: { type: 'button' },
          });
          secLink.appendChild(
            el('span', { text: pickUiText(lang, secMeta.labelZh, secMeta.labelEn) })
          );
          secLink.appendChild(
            el('span', { className: 'hub-list-divider-count mono', text: String(secEntries.length) })
          );
          secLink.addEventListener('click', () => this.store.setHubCatalogScope(secMeta.id, null));
          secHead.appendChild(secLink);
          host.appendChild(secHead);
        }
        const list = el('div', { className: 'hub-index-list' });
        for (const entry of secEntries) {
          list.appendChild(this.renderIndexEntry(lang, entry, searchRes, false));
        }
        host.appendChild(list);
      }
      return;
    }

    const distinctGroups = new Set<string>();
    for (const e of entries) {
      distinctGroups.add(e.group || '');
    }
    const shouldGroupBySubgroup =
      sortMode === 'grouped' &&
      domainFilter !== 'all' &&
      domainFilter !== 'private' &&
      !groupFilter &&
      !searchRes.active &&
      distinctGroups.size >= 2;

    if (shouldGroupBySubgroup) {
      const ungroupedLabel = pickUiText(lang, '未分组', 'Ungrouped');
      const byGroup = new Map<string, CatalogIndexEntry[]>();
      for (const e of entries) {
        const gKey = e.group || ungroupedLabel;
        const list = byGroup.get(gKey) ?? [];
        list.push(e);
        byGroup.set(gKey, list);
      }
      const groupKeys = Array.from(byGroup.keys()).sort((a, b) => {
        if (a === ungroupedLabel) return 1;
        if (b === ungroupedLabel) return -1;
        return a.localeCompare(b, lang === 'en' ? 'en' : 'zh-CN');
      });

      for (const gKey of groupKeys) {
        const grpEntries = byGroup.get(gKey)!;
        const collapseKey = `${domainFilter}::${gKey}`;
        const isCollapsed = this.collapsedGroupHeaders.has(collapseKey);

        const grpHead = el('div', { className: 'hub-list-divider' });
        const grpBtn = el('button', {
          className: 'hub-list-divider-btn',
          attrs: {
            type: 'button',
            'aria-expanded': String(!isCollapsed),
          },
        });
        grpBtn.appendChild(createChevronSvg(!isCollapsed));
        grpBtn.appendChild(el('span', { text: gKey }));
        grpBtn.appendChild(
          el('span', { className: 'hub-list-divider-count mono', text: String(grpEntries.length) })
        );
        grpBtn.addEventListener('click', () => {
          if (this.collapsedGroupHeaders.has(collapseKey)) {
            this.collapsedGroupHeaders.delete(collapseKey);
          } else {
            this.collapsedGroupHeaders.add(collapseKey);
          }
          this.updateSearchableRegions();
        });
        grpHead.appendChild(grpBtn);
        host.appendChild(grpHead);

        if (!isCollapsed) {
          const list = el('div', { className: 'hub-index-list' });
          for (const entry of grpEntries) {
            list.appendChild(this.renderIndexEntry(lang, entry, searchRes, true));
          }
          host.appendChild(list);
        }
      }
      return;
    }

    const autoExpandSearch = searchRes.active && entries.length <= 6;
    const list = el('div', { className: 'hub-index-list' });
    for (const entry of entries) {
      list.appendChild(
        this.renderIndexEntry(lang, entry, searchRes, Boolean(groupFilter), autoExpandSearch)
      );
    }
    host.appendChild(list);
  }

  private renderIndexEntry(
    lang: LangMode,
    entry: CatalogIndexEntry,
    searchRes: HubDirectorySearchResult,
    hideGroupMeta: boolean,
    autoExpandSearch = false
  ): HTMLElement {
    const q = this.directoryQuery.trim();
    const isExpanded = searchRes.active
      ? autoExpandSearch
        ? !this.searchCollapsedRowIds.has(entry.id)
        : this.expandedRowIds.has(entry.id)
      : this.expandedRowIds.has(entry.id);
    const wrap = el('div', {
      className: `hub-index-item${isExpanded ? ' is-expanded' : ''}`,
      attrs: {
        'data-hub-row': entry.id,
        'data-entry-section': entry.section,
        'data-entry-kind': entry.kind,
      },
    });

    const row = el('div', { className: 'hub-index-row' });

    // Col 1: On-demand inline disclosure toggle (crisp SVG chevron)
    const toggleBtn = el('button', {
      className: 'hub-row-toggle',
      attrs: {
        type: 'button',
        'data-row-toggle': entry.id,
        'aria-expanded': String(isExpanded),
        'aria-label': isExpanded
          ? pickUiText(lang, '收起子目录', 'Collapse contents')
          : pickUiText(lang, '展开子目录', 'Expand contents'),
      },
    });
    toggleBtn.appendChild(createChevronSvg(isExpanded));
    toggleBtn.addEventListener('click', () => {
      if (searchRes.active && autoExpandSearch) {
        if (this.searchCollapsedRowIds.has(entry.id)) {
          this.searchCollapsedRowIds.delete(entry.id);
        } else {
          this.searchCollapsedRowIds.add(entry.id);
        }
      } else if (this.expandedRowIds.has(entry.id)) {
        this.expandedRowIds.delete(entry.id);
      } else {
        this.expandedRowIds.add(entry.id);
        if (entry.id === BUILTIN_POLICY_GUIDE_ID) {
          void this.store.ensureFullPolicyGuideLoaded().catch(() => undefined);
        }
      }
      this.updateSearchableRegions();
    });
    row.appendChild(toggleBtn);

    // Col 2: Main Title button (clicking jumps straight into Notes / Split or Mobile Analysis)
    const openPrimary = () => {
      if (entry.kind === 'course') {
        this.store.openCourse(entry.courseId ?? 'frm', 'notes');
      } else if (entry.material) {
        const isPolicy = entry.material.docType === 'policy' && Boolean(entry.material.analysis.policy);
        this.store.jumpToMaterial(entry.material.id, {
          anchor: isPolicy ? getPolicyPrimaryAnchor(entry.material) : 'analysis-summary',
          readerMode: window.innerWidth >= 1180 ? 'split' : 'analysis',
          originalSearchQuery: q || undefined,
        });
      }
    };

    const primaryJumpAttr =
      entry.kind === 'course'
        ? `${entry.courseId ?? 'frm'}:notes`
        : `${entry.id}:${entry.material && entry.material.docType === 'policy' && entry.material.analysis.policy ? getPolicyPrimaryAnchor(entry.material) : 'analysis-summary'}`;

    const titleBtn = el('button', {
      className: 'hub-row-title-btn',
      attrs: {
        type: 'button',
        'data-hub-open': entry.id,
        'data-hub-jump': primaryJumpAttr,
        title: entry.title,
      },
    });
    const titleSpan = el('span', { className: 'hub-row-title-text' });
    appendHighlightedText(titleSpan, entry.title, q);
    titleBtn.appendChild(titleSpan);

    if (entry.visibility === 'private') {
      titleBtn.appendChild(
        el('span', {
          className: 'hub-row-priv-tag mono',
          text: pickUiText(lang, '私密', 'PRIV'),
        })
      );
    }
    const isZhOnlyCourse =
      entry.kind === 'course' &&
      Boolean(entry.courseId) &&
      !this.store.getCourseMetaById(entry.courseId!).bilingual;
    if (
      lang === 'en' &&
      (isZhOnlyCourse || (entry.material && isChineseDominantMaterial(entry.material)))
    ) {
      titleBtn.appendChild(
        el('span', {
          className: 'hub-row-priv-tag mono',
          text: 'ZH',
          attrs: {
            'data-source-lang': 'zh',
            title: isZhOnlyCourse
              ? 'Study content for this course is authored in Chinese'
              : 'Original content is in Chinese (offline mode does not machine-translate uploaded files)',
          },
        })
      );
    }
    titleBtn.addEventListener('click', openPrimary);
    row.appendChild(titleBtn);

    // Secondary Meta + Quiet Right Action (tabular columns on desktop; neat indented 2nd line on mobile — zero overlap!)
    const metaRail = el('div', { className: 'hub-row-meta-rail' });
    const metaLeft = el('div', { className: 'hub-row-meta-left' });

    const groupText = hideGroupMeta
      ? ''
      : entry.group || getCatalogSectionShortLabel(entry.section, lang);
    if (groupText) {
      const grpBtn = el('button', {
        className: 'hub-row-group-btn',
        text: groupText,
        attrs: {
          type: 'button',
          title: groupText,
        },
      });
      grpBtn.addEventListener('click', () => {
        this.store.setHubCatalogScope(entry.section, entry.group ?? null);
      });
      metaLeft.appendChild(grpBtn);
      metaLeft.appendChild(el('span', { className: 'hub-row-meta-dot', text: '·' }));
    }

    metaLeft.appendChild(el('span', { className: 'hub-row-fmt mono', text: entry.formatLabel }));
    metaRail.appendChild(metaLeft);

    if (entry.kind === 'course') {
      const courseId = entry.courseId ?? 'frm';
      const courseMeta = this.store.getCourseMetaById(courseId);
      const isUnhydratedDyn = Boolean(courseMeta.isDynamic && !courseMeta.hydrated);
      const due = isUnhydratedDyn ? 0 : this.getCourseDueCount(courseId);
      const cardsBtn = el('button', {
        className: 'hub-row-action-link',
        text: isUnhydratedDyn
          ? pickUiText(lang, '闪卡', 'Cards')
          : pickUiText(lang, `闪卡 (${due})`, `Cards (${due})`),
        attrs: { type: 'button', 'data-hub-jump': `${courseId}:cards` },
      });
      cardsBtn.addEventListener('click', () => this.store.openCourse(courseId, 'cards'));
      metaRail.appendChild(cardsBtn);
    } else if (entry.material) {
      const mat = entry.material;
      const origBtn = el('button', {
        className: 'hub-row-action-link',
        text:
          mat.parseStatus === 'legacy_binary'
            ? pickUiText(lang, '归档 ↗', 'Archive ↗')
            : mat.format === 'pptx'
              ? pickUiText(lang, '幻灯片 ↗', 'Slides ↗')
              : pickUiText(lang, '原文 ↗', 'Original ↗'),
        attrs: { type: 'button', 'data-hub-jump': `${mat.id}:original` },
      });
      origBtn.addEventListener('click', () =>
        this.store.jumpToMaterial(mat.id, {
          readerMode: 'original',
          originalViewMode: 'original',
          originalSearchQuery: q || undefined,
        })
      );
      metaRail.appendChild(origBtn);
    }

    row.appendChild(metaRail);
    wrap.appendChild(row);

    // Inline Expandable Sub-Items (only mounted when expanded or active search)
    if (isExpanded) {
      if (entry.kind === 'course') {
        wrap.appendChild(this.renderCourseChildren(lang, entry.courseId ?? 'frm', searchRes, q));
      } else if (entry.material) {
        wrap.appendChild(
          this.renderMaterialChildren(
            lang,
            entry.material,
            searchRes.active ? searchRes.materials[entry.id] : undefined,
            q
          )
        );
      }
    }

    return wrap;
  }

  private renderCourseChildren(
    lang: LangMode,
    courseId: AnyCourseId,
    searchRes: HubDirectorySearchResult,
    q: string
  ): HTMLElement {
    const meta = this.store.getCourseMetaById(courseId);
    const match = getCourseMatch(searchRes, courseId);
    const box = el('div', { className: 'hub-row-children', attrs: { 'data-row-children': meta.catalogId } });

    // Quiet inline workbench shortcuts
    const quickBar = el('div', { className: 'hub-child-quickbar' });
    const shortcuts: Array<{ label: string; tab: 'notes' | 'cards' | 'quiz' | 'tools' }> = [
      { label: pickUiText(lang, '核心笔记', 'Notes'), tab: 'notes' },
      { label: pickUiText(lang, '记忆卡', 'Flashcards'), tab: 'cards' },
      { label: pickUiText(lang, '实战测验', 'Quiz'), tab: 'quiz' },
    ];
    if (meta.hasTools) {
      shortcuts.push({ label: pickUiText(lang, '量化沙盒', 'Sandboxes'), tab: 'tools' });
    }
    shortcuts.forEach((sc, idx) => {
      if (idx > 0) quickBar.appendChild(el('span', { className: 'hub-child-sep', text: '·' }));
      const b = el('button', {
        className: 'hub-child-quicklink',
        text: sc.label,
        attrs: { type: 'button', 'data-hub-jump': `${courseId}:${sc.tab}` },
      });
      b.addEventListener('click', () => this.store.openCourse(courseId, sc.tab));
      quickBar.appendChild(b);
    });
    if (meta.isDynamic && meta.materialId) {
      quickBar.appendChild(el('span', { className: 'hub-child-sep', text: '·' }));
      const manageBtn = el('button', {
        className: 'hub-child-quicklink',
        text: pickUiText(lang, '管理课程包', 'Manage Pack'),
        attrs: { type: 'button', 'data-hub-jump': `${meta.materialId}:manage` },
      });
      manageBtn.addEventListener('click', () =>
        this.store.jumpToMaterial(meta.materialId!, { readerMode: 'analysis' })
      );
      quickBar.appendChild(manageBtn);
    }
    box.appendChild(quickBar);

    const kpSource =
      (isDynamicCourseId(courseId)
        ? this.store.getLoadedCourseCorpusById(courseId)?.knowledgePoints
        : getLoadedCourseCorpus(courseId)?.knowledgePoints) ?? meta.kpIndex;
    const kps = searchRes.active && match.kpIds.length > 0
      ? kpSource.filter((k) => match.kpIds.includes(k.id))
      : kpSource;

    if (kps.length > 0) {
      const ul = el('ul', { className: 'hub-child-list' });
      for (const kp of kps) {
        const li = el('li');
        const btn = el('button', {
          className: 'hub-child-leaf',
          attrs: { type: 'button', 'data-tree-kp': kp.id },
        });
        btn.appendChild(el('span', { className: 'hub-child-code mono', text: formatCourseItemCode(kp.id) }));
        const textSpan = el('span', { className: 'hub-child-text' });
        appendHighlightedText(textSpan, pickLangText(lang, kp.titleZh, kp.titleEn), q);
        btn.appendChild(textSpan);
        btn.addEventListener('click', () => {
          if (meta.isDynamic && !meta.hydrated) {
            this.store.openCourse(courseId, 'notes');
          } else {
            this.store.jumpToKp(kp.id, courseId);
          }
        });
        li.appendChild(btn);
        ul.appendChild(li);
      }
      box.appendChild(ul);
    } else if (searchRes.active && match.snippets.length > 0) {
      const ul = el('ul', { className: 'hub-child-list' });
      for (const sn of match.snippets) {
        const li = el('li');
        const btn = el('button', { className: 'hub-child-leaf', attrs: { type: 'button' } });
        const textSpan = el('span', { className: 'hub-child-text' });
        appendHighlightedText(textSpan, sn.label, q);
        btn.appendChild(textSpan);
        btn.addEventListener('click', () => {
          if (sn.kpId) this.store.jumpToKp(sn.kpId, courseId);
          else if (sn.targetTab === 'cards' && sn.mod) this.store.jumpToModuleCards(sn.mod, courseId);
          else if (sn.targetTab === 'quiz' && sn.mod) this.store.jumpToModuleQuiz(sn.mod, courseId);
          else this.store.openCourse(courseId, sn.targetTab);
        });
        li.appendChild(btn);
        ul.appendChild(li);
      }
      box.appendChild(ul);
    }

    return box;
  }

  private renderMaterialChildren(
    lang: LangMode,
    mat: MaterialRecord,
    match: HubMaterialSearchMatch | undefined,
    q: string
  ): HTMLElement {
    const box = el('div', { className: 'hub-row-children', attrs: { 'data-row-children': mat.id } });
    const isPolicy = mat.docType === 'policy' && Boolean(mat.analysis.policy);

    if (isPolicy && mat.analysis.policy) {
      const pol = mat.analysis.policy;

      // Quiet inline policy panel quick jumps
      const isStubPending = mat.rawTextLoaded === false && pol.redLines.length === 0;
      const quickBar = el('div', { className: 'hub-child-quickbar' });
      const panels: Array<{ label: string; anchor: string }> = isStubPending
        ? [
            { label: pickUiText(lang, '红线', 'Red Lines'), anchor: 'policy-redlines' },
            { label: pickUiText(lang, '判定', 'Rules'), anchor: 'policy-decisions' },
            { label: pickUiText(lang, '流程', 'Steps'), anchor: 'policy-procedures' },
            { label: pickUiText(lang, 'FAQ', 'FAQ'), anchor: 'policy-faq' },
          ]
        : [
            { label: pickUiText(lang, `红线 (${pol.redLines.length})`, `Red Lines (${pol.redLines.length})`), anchor: 'policy-redlines' },
            { label: pickUiText(lang, `判定 (${pol.decisionRules.length})`, `Rules (${pol.decisionRules.length})`), anchor: 'policy-decisions' },
            { label: pickUiText(lang, `流程 (${pol.procedures.length})`, `Steps (${pol.procedures.length})`), anchor: 'policy-procedures' },
            { label: pickUiText(lang, `FAQ (${pol.faqs.length})`, `FAQ (${pol.faqs.length})`), anchor: 'policy-faq' },
          ];
      panels.forEach((pn, idx) => {
        if (idx > 0) quickBar.appendChild(el('span', { className: 'hub-child-sep', text: '·' }));
        const b = el('button', {
          className: 'hub-child-quicklink',
          text: pn.label,
          attrs: { type: 'button' },
        });
        b.addEventListener('click', () =>
          this.store.jumpToMaterial(mat.id, {
            anchor: pn.anchor,
            readerMode: window.innerWidth >= 1180 ? 'split' : 'analysis',
            originalSearchQuery: q || undefined,
          })
        );
        quickBar.appendChild(b);
      });
      box.appendChild(quickBar);

      const allClauses = pol.clauses ?? [];
      const displayClauses =
        q && match
          ? allClauses.filter((c) => match.matchedClauseIds.includes(c.id))
          : allClauses.slice(0, 8);

      const ul = el('ul', { className: 'hub-child-list' });

      // When searching, surface matched Red Lines / Decisions / FAQs first if any
      if (q && match && match.matchLabels.length > 0) {
        for (const lbl of match.matchLabels) {
          const li = el('li');
          const btn = el('button', { className: 'hub-child-leaf', attrs: { type: 'button' } });
          const textSpan = el('span', { className: 'hub-child-text' });
          appendHighlightedText(textSpan, lbl.text, q);
          btn.appendChild(textSpan);
          btn.addEventListener('click', () =>
            this.store.jumpToMaterial(mat.id, {
              anchor: lbl.anchor,
              readerMode: lbl.readerMode,
              originalSearchQuery: q,
            })
          );
          li.appendChild(btn);
          ul.appendChild(li);
        }
      } else {
        for (const cl of displayClauses) {
          const li = el('li');
          const btn = el('button', {
            className: 'hub-child-leaf',
            attrs: { type: 'button', 'data-tree-clause': `${mat.id}:${cl.id}` },
          });
          btn.appendChild(el('span', { className: 'hub-child-code mono', text: cl.clauseNo }));
          const textSpan = el('span', { className: 'hub-child-text' });
          appendHighlightedText(textSpan, cl.title || cl.body.slice(0, 32), q);
          btn.appendChild(textSpan);
          btn.addEventListener('click', () =>
            this.store.jumpToMaterial(mat.id, {
              anchor: cl.id,
              readerMode: window.innerWidth >= 1180 ? 'split' : 'original',
              originalViewMode: 'clauses',
              originalSearchQuery: q || undefined,
            })
          );
          li.appendChild(btn);
          ul.appendChild(li);
        }
        if (!q && allClauses.length > 8) {
          const moreLi = el('li');
          const moreBtn = el('button', {
            className: 'hub-child-more',
            text: pickUiText(lang, `查看全部 ${allClauses.length} 条条款 →`, `View all ${allClauses.length} clauses →`),
            attrs: { type: 'button' },
          });
          moreBtn.addEventListener('click', () =>
            this.store.jumpToMaterial(mat.id, {
              anchor: 'policy-clauses',
              readerMode: window.innerWidth >= 1180 ? 'split' : 'original',
            })
          );
          moreLi.appendChild(moreBtn);
          ul.appendChild(moreLi);
        }
      }

      if (ul.childElementCount > 0) {
        box.appendChild(ul);
      }
      return box;
    }

    // General or imported Course document outline nodes
    const outlineItems =
      q && match && match.matchedOutlineAnchors.length > 0
        ? mat.analysis.outline.filter((h) => match.matchedOutlineAnchors.includes(h.anchor))
        : mat.analysis.outline.slice(0, 6);

    const supportsAnchor =
      mat.format === 'md' ||
      mat.format === 'docx' ||
      mat.format === 'pptx' ||
      mat.format === 'json';

    const ul = el('ul', { className: 'hub-child-list' });
    if (outlineItems.length > 0) {
      for (const h of outlineItems) {
        const li = el('li');
        const btn = el('button', { className: 'hub-child-leaf', attrs: { type: 'button' } });
        const textSpan = el('span', { className: 'hub-child-text' });
        appendHighlightedText(textSpan, h.text, q);
        btn.appendChild(textSpan);
        btn.addEventListener('click', () =>
          this.store.jumpToMaterial(mat.id, {
            anchor: supportsAnchor ? h.anchor : 'analysis-summary',
            readerMode: window.innerWidth >= 1180 ? 'split' : supportsAnchor ? 'original' : 'analysis',
            originalSearchQuery: q || undefined,
          })
        );
        li.appendChild(btn);
        ul.appendChild(li);
      }
      if (!q && mat.analysis.outline.length > 6) {
        const moreLi = el('li');
        const moreBtn = el('button', {
          className: 'hub-child-more',
          text: pickUiText(lang, `查看全部 ${mat.analysis.outline.length} 节目录 →`, `View all ${mat.analysis.outline.length} sections →`),
          attrs: { type: 'button' },
        });
        moreBtn.addEventListener('click', () =>
          this.store.jumpToMaterial(mat.id, {
            readerMode: window.innerWidth >= 1180 ? 'split' : 'analysis',
          })
        );
        moreLi.appendChild(moreBtn);
        ul.appendChild(moreLi);
      }
    } else {
      const li = el('li');
      const openBtn = el('button', {
        className: 'hub-child-more',
        text: pickUiText(lang, '打开查看要点拆解与原文 →', 'Open document analysis & original →'),
        attrs: { type: 'button' },
      });
      openBtn.addEventListener('click', () =>
        this.store.jumpToMaterial(mat.id, {
          readerMode: window.innerWidth >= 1180 ? 'split' : 'analysis',
          originalSearchQuery: q || undefined,
        })
      );
      li.appendChild(openBtn);
      ul.appendChild(li);
    }
    box.appendChild(ul);
    return box;
  }

  private renderEmptyState(
    host: HTMLElement,
    lang: LangMode,
    domainFilter: HubCatalogFilter,
    groupFilter: string | null,
    searchRes: HubDirectorySearchResult
  ): void {
    const empty = el('div', {
      className: 'hub-empty-row',
      attrs: { 'data-hub-empty': 'true' },
    });

    if (searchRes.active) {
      empty.appendChild(
        el('p', {
          className: 'hub-empty-text',
          text: pickUiText(
            lang,
            `当前范围内未找到包含「${this.directoryQuery.trim()}」的资料。`,
            `No items match "${this.directoryQuery.trim()}" in this scope.`
          ),
        })
      );
      const actions = el('div', { className: 'hub-empty-actions' });
      if ((domainFilter !== 'all' || groupFilter) && searchRes.totalMatchedDocs > 0) {
        const allBtn = el('button', {
          className: 'hub-quiet-btn is-accent',
          text: pickUiText(
            lang,
            `查看全库 ${searchRes.totalMatchedDocs} 份匹配`,
            `Show ${searchRes.totalMatchedDocs} across all`
          ),
          attrs: { type: 'button', 'data-action': 'hub-search-all-scope' },
        });
        allBtn.addEventListener('click', () => this.store.setHubCatalogScope('all', null));
        actions.appendChild(allBtn);
      }
      const clearBtn = el('button', {
        className: 'hub-quiet-btn',
        text: pickUiText(lang, '清空搜索', 'Clear Search'),
        attrs: { type: 'button' },
      });
      clearBtn.addEventListener('click', () => {
        this.directoryQuery = '';
        this.lastNormalizedQuery = '';
        this.searchCollapsedRowIds.clear();
        this.rerender();
        this.lastContainer?.querySelector<HTMLInputElement>('input[data-search="hub-directory"]')?.focus();
      });
      actions.appendChild(clearBtn);
      empty.appendChild(actions);
      host.appendChild(empty);
      return;
    }

    if (domainFilter === 'private') {
      empty.appendChild(
        el('p', {
          className: 'hub-empty-text',
          text: pickUiText(
            lang,
            `暂未解锁口令私密资料（需输入 >= ${MIN_PASSCODE_LENGTH} 位访问口令）。`,
            `No private documents unlocked (requires >= ${MIN_PASSCODE_LENGTH}-char passcode).`
          ),
        })
      );
      const actions = el('div', { className: 'hub-empty-actions' });
      const unlockBtn = el('button', {
        className: 'hub-quiet-btn is-accent',
        text: pickUiText(lang, '输入口令解锁', 'Enter Passcode'),
        attrs: { type: 'button', 'data-action': 'hub-empty-passcode' },
      });
      unlockBtn.addEventListener('click', () => this.store.openMaterialPasscodePanel());
      actions.appendChild(unlockBtn);
      empty.appendChild(actions);
      host.appendChild(empty);
      return;
    }

    const sectionName =
      domainFilter === 'all'
        ? pickUiText(lang, '资料架', 'Library')
        : getCatalogSectionLabel(domainFilter, lang);
    const scopeLabel = groupFilter ? `${sectionName} / ${groupFilter}` : sectionName;

    empty.appendChild(
      el('p', {
        className: 'hub-empty-text',
        text: pickUiText(lang, `「${scopeLabel}」暂未收录资料。`, `No documents in "${scopeLabel}" yet.`),
      })
    );
    const actions = el('div', { className: 'hub-empty-actions' });
    const importBtn = el('button', {
      className: 'hub-quiet-btn is-accent',
      text: pickUiText(lang, `+ 导入并归入「${scopeLabel}」`, `+ Import into "${scopeLabel}"`),
      attrs: { type: 'button', 'data-action': 'hub-import-section' },
    });
    importBtn.addEventListener('click', () => {
      const preset =
        domainFilter !== 'all'
          ? { section: domainFilter, group: groupFilter }
          : undefined;
      this.store.openMaterialUploader(preset);
    });
    actions.appendChild(importBtn);
    empty.appendChild(actions);
    host.appendChild(empty);
  }
}
