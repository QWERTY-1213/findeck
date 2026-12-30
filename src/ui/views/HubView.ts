import { computeQuizAnalytics } from '../../core/quiz';
import {
  filterHubDirectory,
  type HubDirectorySearchResult,
  type HubMaterialSearchMatch,
} from '../../core/search';
import { buildSessionQueue } from '../../core/sm2';
import {
  BUILTIN_POLICY_GUIDE_ID,
  SAMPLE_FINDECK_POLICY_PACK_JSON,
} from '../../data/builtinPolicyGuide';
import { FLASHCARDS } from '../../data/flashcards';
import { KNOWLEDGE_POINTS } from '../../data/knowledgePoints';
import {
  type DocumentType,
  type MaterialRecord,
  MIN_PASSCODE_LENGTH,
} from '../../data/materialsTypes';
import { MODULES } from '../../data/modules';
import { QUIZZES } from '../../data/quizzes';
import type { LangMode } from '../../data/types';
import { appendHighlightedText, clearEl, el, pickUiText, svgEl } from '../dom';
import type { AppStore, HubDomainFilter } from '../store';

type HubViewMode = 'cards' | 'tree';
type TreeScopeFilter = 'all' | 'course' | 'policy' | 'imported';

const HUB_VIEW_MODE_KEY = 'findeck_hub_view_mode_v1';

function loadHubViewMode(): HubViewMode {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const saved = window.localStorage.getItem(HUB_VIEW_MODE_KEY);
      if (saved === 'cards' || saved === 'tree') return saved;
    }
  } catch {
    // ignore private-mode storage errors
  }
  return 'cards';
}

function saveHubViewMode(mode: HubViewMode): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(HUB_VIEW_MODE_KEY, mode);
    }
  } catch {
    // ignore storage errors
  }
}

function getDocTypeLabel(docType: DocumentType, lang: LangMode): string {
  if (docType === 'course') return pickUiText(lang, '学科课件', 'Course');
  if (docType === 'policy') return pickUiText(lang, '规章制度', 'Policy');
  return pickUiText(lang, '通用资料', 'General');
}

function getSourceLabel(source: MaterialRecord['source'], lang: LangMode): string {
  if (source === 'builtin') return pickUiText(lang, '内置示例', 'Sample');
  if (source === 'cloud') return pickUiText(lang, '云端', 'Cloud');
  return pickUiText(lang, '本地', 'Local');
}

function getPolicyPrimaryAnchor(mat: MaterialRecord): string {
  const pol = mat.analysis.policy;
  if (!pol) return 'analysis-summary';
  if (pol.redLines.length > 0) return 'policy-redlines';
  if (pol.decisionRules.length > 0) return 'policy-decisions';
  if (pol.procedures.length > 0 || pol.checklist.length > 0) return 'policy-procedures';
  if (pol.faqs.length > 0) return 'policy-faq';
  return 'policy-scope';
}

function createSearchIconSvg(): SVGSVGElement {
  const svg = svgEl('svg', {
    class: 'hub-search-icon',
    viewBox: '0 0 20 20',
    width: 16,
    height: 16,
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

function downloadSamplePack(): void {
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

export class HubView {
  private viewMode: HubViewMode = loadHubViewMode();
  private directoryQuery = '';
  private treeScope: TreeScopeFilter = 'all';
  private collapsedTreeGroups = new Set<string>();
  private lastContainer: HTMLElement | null = null;

  // Live DOM refs so typing in the Hub directory search never destroys input focus
  private dirMatchBadgeEl: HTMLElement | null = null;
  private dirClearBtnEl: HTMLButtonElement | null = null;
  private dirKbdHintEl: HTMLElement | null = null;
  private viewCardsCountEl: HTMLElement | null = null;
  private viewTreeCountEl: HTMLElement | null = null;
  private matrixBodyEl: HTMLElement | null = null;
  private treeBodyEl: HTMLElement | null = null;
  private treeCountBadgeEl: HTMLElement | null = null;

  constructor(private readonly store: AppStore) {}

  private rerender(): void {
    if (this.lastContainer) {
      this.render(this.lastContainer);
    }
  }

  private getCourseMetrics(): {
    masteredCards: number;
    dueCards: number;
    quizCorrect: number;
    quizTotal: number;
    courseMasteryPct: number;
  } {
    const progress = this.store.getProgress();
    const cardStates = Object.values(progress.cards);
    const masteredCards = cardStates.filter((c) => c.status === 'mastered').length;
    const dueCards = buildSessionQueue(
      FLASHCARDS,
      progress.cards,
      'all',
      'due',
      Date.now()
    ).length;
    const quizStats = computeQuizAnalytics(QUIZZES, progress.quizAnswers);
    const courseMasteryPct = Math.min(
      100,
      Math.max(
        0,
        Math.round(
          ((Math.min(FLASHCARDS.length, masteredCards) + quizStats.correct) /
            (FLASHCARDS.length + QUIZZES.length)) *
            100
        )
      )
    );
    return {
      masteredCards,
      dueCards,
      quizCorrect: quizStats.correct,
      quizTotal: quizStats.total,
      courseMasteryPct,
    };
  }

  private runDirectorySearch(
    allMaterials: readonly MaterialRecord[],
    lang: LangMode
  ): HubDirectorySearchResult {
    return filterHubDirectory(
      this.directoryQuery,
      {
        modules: MODULES,
        knowledgePoints: KNOWLEDGE_POINTS,
        flashcards: FLASHCARDS,
        quizzes: QUIZZES,
        materials: allMaterials,
      },
      lang
    );
  }

  private matchesDomainFilter(mat: MaterialRecord, domainFilter: HubDomainFilter): boolean {
    if (domainFilter === 'all') return true;
    if (domainFilter === 'private') return mat.visibility === 'private';
    return mat.docType === domainFilter;
  }

  private computeTreeModel(
    domainFilter: HubDomainFilter,
    allMaterials: readonly MaterialRecord[],
    searchRes: HubDirectorySearchResult,
    scope: TreeScopeFilter
  ): {
    courseAllowed: boolean;
    visibleCourseKps: typeof KNOWLEDGE_POINTS;
    policyDocs: MaterialRecord[];
    visiblePolicies: MaterialRecord[];
    userDocs: MaterialRecord[];
    visibleUserDocs: MaterialRecord[];
    courseNodeCount: number;
    policyNodeCount: number;
    importedNodeCount: number;
    visibleDocCount: number;
    activeNodeTotal: number;
  } {
    const courseAllowed = domainFilter === 'all' || domainFilter === 'course';
    const domainMaterials = allMaterials.filter((m) => this.matchesDomainFilter(m, domainFilter));

    const visibleCourseKps = !courseAllowed
      ? []
      : searchRes.active
        ? KNOWLEDGE_POINTS.filter((k) => searchRes.course.kpIds.includes(k.id))
        : KNOWLEDGE_POINTS;

    const courseMatchedOther =
      courseAllowed &&
      searchRes.active &&
      visibleCourseKps.length === 0 &&
      searchRes.course.matched;
    const courseNodeCount =
      courseAllowed && (scope === 'all' || scope === 'course')
        ? visibleCourseKps.length + (courseMatchedOther ? 1 : 0)
        : 0;

    const policyDocs = domainMaterials.filter((m) => m.docType === 'policy');
    const visiblePolicies = searchRes.active
      ? policyDocs.filter((p) => searchRes.materials[p.id]?.matched)
      : policyDocs;

    let policyNodeCount = 0;
    if (scope === 'all' || scope === 'policy') {
      for (const pDoc of visiblePolicies) {
        const clauses = pDoc.analysis.policy?.clauses ?? [];
        if (searchRes.active) {
          const mm = searchRes.materials[pDoc.id];
          policyNodeCount += mm && mm.matchedClauseIds.length > 0 ? mm.matchedClauseIds.length : 1;
        } else {
          policyNodeCount += Math.max(1, clauses.length);
        }
      }
    }

    const allUserDocs = domainMaterials.filter((m) => m.id !== BUILTIN_POLICY_GUIDE_ID);
    const userDocs =
      scope === 'imported'
        ? allUserDocs
        : allUserDocs.filter((m) => m.docType !== 'policy');
    const visibleUserDocs = searchRes.active
      ? userDocs.filter((u) => searchRes.materials[u.id]?.matched)
      : userDocs;

    let importedNodeCount = 0;
    if (scope === 'all' || scope === 'imported') {
      for (const uDoc of visibleUserDocs) {
        if (searchRes.active) {
          const mm = searchRes.materials[uDoc.id];
          importedNodeCount +=
            mm && mm.matchedOutlineAnchors.length > 0 ? mm.matchedOutlineAnchors.length : 1;
        } else {
          importedNodeCount += Math.max(1, uDoc.analysis.outline.length);
        }
      }
    }

    const visibleDocCount =
      (courseNodeCount > 0 ? 1 : 0) +
      (scope === 'all' || scope === 'policy' ? visiblePolicies.length : 0) +
      (scope === 'all' || scope === 'imported' ? visibleUserDocs.length : 0);

    return {
      courseAllowed,
      visibleCourseKps,
      policyDocs,
      visiblePolicies,
      userDocs,
      visibleUserDocs,
      courseNodeCount,
      policyNodeCount,
      importedNodeCount,
      visibleDocCount,
      activeNodeTotal: courseNodeCount + policyNodeCount + importedNodeCount,
    };
  }

  private updateSearchableRegions(): void {
    const lang = this.store.getLang();
    const ui = this.store.getUi();
    const allMaterials = this.store.getMaterialsState().items;
    const metrics = this.getCourseMetrics();
    const searchRes = this.runDirectorySearch(allMaterials, lang);

    const hasRawQuery = this.directoryQuery.length > 0;
    if (this.dirClearBtnEl) {
      this.dirClearBtnEl.hidden = !hasRawQuery;
    }
    if (this.dirKbdHintEl) {
      this.dirKbdHintEl.hidden = hasRawQuery;
    }
    const visibleCourse =
      (ui.hubDomainFilter === 'all' || ui.hubDomainFilter === 'course') &&
      (!searchRes.active || searchRes.course.matched)
        ? 1
        : 0;
    const visibleMatCount = allMaterials.filter((m) => {
      if (!this.matchesDomainFilter(m, ui.hubDomainFilter)) return false;
      return !searchRes.active || Boolean(searchRes.materials[m.id]?.matched);
    }).length;
    const visibleDocs = visibleCourse + visibleMatCount;
    const totalAllDocs = 1 + allMaterials.length;

    if (this.viewCardsCountEl) {
      this.viewCardsCountEl.textContent = String(visibleDocs);
    }

    const effectiveScope: TreeScopeFilter = this.viewMode === 'tree' ? this.treeScope : 'all';
    const treeModel = this.computeTreeModel(
      ui.hubDomainFilter,
      allMaterials,
      searchRes,
      effectiveScope
    );
    if (this.viewTreeCountEl) {
      this.viewTreeCountEl.textContent = String(treeModel.activeNodeTotal);
    }

    if (this.dirMatchBadgeEl) {
      if (searchRes.active) {
        const scopedDocs =
          this.viewMode === 'tree' && this.treeScope !== 'all'
            ? treeModel.visibleDocCount
            : visibleDocs;
        const scopedHits = treeModel.activeNodeTotal;
        const isFilteredSubset =
          (ui.hubDomainFilter !== 'all' || (this.viewMode === 'tree' && this.treeScope !== 'all')) &&
          scopedDocs !== searchRes.totalMatchedDocs;
        if (isFilteredSubset) {
          this.dirMatchBadgeEl.textContent = pickUiText(
            lang,
            `当前 ${scopedDocs} 份（全库 ${searchRes.totalMatchedDocs} 份）`,
            `${scopedDocs} here (${searchRes.totalMatchedDocs} total)`
          );
        } else {
          this.dirMatchBadgeEl.textContent = pickUiText(
            lang,
            `找到 ${scopedDocs} 份 · ${scopedHits} 处`,
            `${scopedDocs} docs · ${scopedHits} hits`
          );
        }
        this.dirMatchBadgeEl.className = `hub-search-stat${scopedDocs === 0 ? ' is-empty' : ' is-hit'}`;
      } else if (ui.hubDomainFilter !== 'all' || (this.viewMode === 'tree' && this.treeScope !== 'all')) {
        const shownDocs =
          this.viewMode === 'tree' && this.treeScope !== 'all'
            ? treeModel.visibleDocCount
            : visibleDocs;
        this.dirMatchBadgeEl.textContent = pickUiText(
          lang,
          `${shownDocs} / ${totalAllDocs} 份`,
          `${shownDocs} of ${totalAllDocs}`
        );
        this.dirMatchBadgeEl.className = 'hub-search-stat';
      } else {
        this.dirMatchBadgeEl.textContent = pickUiText(
          lang,
          `${totalAllDocs} 份资料`,
          `${totalAllDocs} items`
        );
        this.dirMatchBadgeEl.className = 'hub-search-stat';
      }
    }

    if (this.viewMode === 'cards' && this.matrixBodyEl) {
      this.renderMatrixBody(this.matrixBodyEl, lang, ui.hubDomainFilter, allMaterials, metrics, searchRes);
    } else if (this.viewMode === 'tree' && this.treeBodyEl) {
      this.renderTreeBody(this.treeBodyEl, lang, ui.hubDomainFilter, allMaterials, searchRes, treeModel);
    }
  }

  render(container: HTMLElement): void {
    this.lastContainer = container;
    clearEl(container);

    const lang = this.store.getLang();
    const ui = this.store.getUi();
    const matState = this.store.getMaterialsState();
    const allMaterials = matState.items;

    const policyDocs = allMaterials.filter((m) => m.docType === 'policy');
    const extraCourseDocs = allMaterials.filter((m) => m.docType === 'course');
    const generalDocs = allMaterials.filter((m) => m.docType === 'general');
    const privateDocs = allMaterials.filter((m) => m.visibility === 'private');
    const totalDocsCount = 1 + allMaterials.length;

    // 1. Quiet Editorial Masthead (no AI uppercase kicker, single clear focal action)
    const hero = el('section', {
      className: 'hub-masthead',
      attrs: { 'data-hub-section': 'hero' },
    });
    const heroCopy = el('div', { className: 'hub-masthead-copy' });
    heroCopy.appendChild(
      el('h2', {
        className: 'hub-masthead-title',
        text: pickUiText(lang, '资料架', 'Library'),
      })
    );
    heroCopy.appendChild(
      el('p', {
        className: 'hub-masthead-sub',
        text: pickUiText(
          lang,
          '课程笔记、规章条款与个人文档。',
          'Course notes, policy handbooks, and personal documents.'
        ),
      })
    );
    hero.appendChild(heroCopy);

    const heroActions = el('div', { className: 'hub-masthead-actions' });
    const uploadCta = el('button', {
      className: 'btn btn-primary btn-sm',
      text: pickUiText(lang, '+ 导入文档', '+ Import'),
      attrs: { type: 'button', 'data-action': 'hub-open-upload' },
    });
    uploadCta.addEventListener('click', () => this.store.openMaterialUploader());
    heroActions.appendChild(uploadCta);

    const passcodeCta = el('button', {
      className: `btn btn-sm hub-ghost-btn${matState.activePasscode ? ' is-unlocked' : ''}`,
      text: matState.activePasscode
        ? pickUiText(lang, '私密已解锁', 'Unlocked')
        : pickUiText(lang, '口令解锁', 'Passcode'),
      attrs: { type: 'button', 'data-action': 'hub-open-passcode' },
    });
    passcodeCta.addEventListener('click', () => this.store.openMaterialPasscodePanel());
    heroActions.appendChild(passcodeCta);

    const sampleBtn = el('button', {
      className: 'btn btn-sm hub-ghost-btn',
      text: pickUiText(lang, '示例包', 'Sample Pack'),
      attrs: { type: 'button', 'data-action': 'hub-download-sample' },
    });
    sampleBtn.addEventListener('click', () => downloadSamplePack());
    heroActions.appendChild(sampleBtn);

    hero.appendChild(heroActions);
    container.appendChild(hero);

    // 2. Borderless Search + Single-Line Editorial Underline Filter & View Bar
    const dirBar = el('section', {
      className: 'hub-directory-bar',
      attrs: { 'data-hub-section': 'directory-search' },
    });

    const searchRow = el('div', { className: 'hub-dir-search-row' });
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
          '搜文档、考点、条款号或关键词…',
          'Search documents, clauses, or topics…'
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
      dirInput.value = '';
      this.updateSearchableRegions();
      dirInput.focus();
    });
    this.dirClearBtnEl = clearBtn;

    dirInput.addEventListener('input', () => {
      this.directoryQuery = dirInput.value;
      this.updateSearchableRegions();
    });
    dirInput.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (this.directoryQuery) {
          this.directoryQuery = '';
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
    searchRow.appendChild(searchField);
    dirBar.appendChild(searchRow);

    // Unified Editorial Toolbar Row: Underline Domain Tabs (left) + Status & View Switch (right)
    const toolbarRow = el('div', { className: 'hub-toolbar-row' });

    const tabRow = el('div', {
      className: 'hub-domain-tabs',
      attrs: {
        role: 'group',
        'aria-label': pickUiText(lang, '资料分类', 'Library categories'),
      },
    });

    const partitions: Array<{
      key: HubDomainFilter;
      label: string;
      count: number;
    }> = [
      { key: 'all', label: pickUiText(lang, '全部', 'All'), count: totalDocsCount },
      { key: 'course', label: pickUiText(lang, '学科', 'Courses'), count: 1 + extraCourseDocs.length },
      { key: 'policy', label: pickUiText(lang, '规章', 'Policies'), count: policyDocs.length },
      { key: 'general', label: pickUiText(lang, '通用', 'General'), count: generalDocs.length },
      { key: 'private', label: pickUiText(lang, '私密', 'Private'), count: privateDocs.length },
    ];

    for (const part of partitions) {
      const isActive = ui.hubDomainFilter === part.key;
      const btn = el('button', {
        className: `hub-domain-tab${isActive ? ' active' : ''}`,
        attrs: {
          type: 'button',
          'data-hub-filter': part.key,
          'aria-pressed': String(isActive),
        },
      });
      btn.appendChild(el('span', { className: 'hub-domain-tab-label', text: part.label }));
      btn.appendChild(el('span', { className: 'hub-domain-tab-count mono', text: String(part.count) }));
      btn.addEventListener('click', () => {
        this.store.setHubDomainFilter(part.key);
      });
      tabRow.appendChild(btn);
    }

    toolbarRow.appendChild(tabRow);

    const viewSwitchRow = el('div', { className: 'hub-view-switch-row' });
    const matchBadge = el('span', {
      className: 'hub-search-stat',
      attrs: { 'data-hub-search-stat': 'true' },
    });
    this.dirMatchBadgeEl = matchBadge;
    viewSwitchRow.appendChild(matchBadge);

    const viewSeg = el('div', {
      className: 'segmented hub-view-seg',
      attrs: { role: 'group', 'aria-label': pickUiText(lang, '视图切换', 'View mode') },
    });

    const cardsModeBtn = el('button', {
      className: `seg-btn${this.viewMode === 'cards' ? ' active' : ''}`,
      attrs: {
        type: 'button',
        'data-hub-view-mode': 'cards',
        'aria-pressed': String(this.viewMode === 'cards'),
      },
    });
    cardsModeBtn.appendChild(el('span', { text: pickUiText(lang, '卡片', 'Cards') }));
    const cardsCnt = el('span', { className: 'hub-seg-count mono', text: String(totalDocsCount) });
    this.viewCardsCountEl = cardsCnt;
    cardsModeBtn.appendChild(cardsCnt);
    cardsModeBtn.addEventListener('click', () => {
      if (this.viewMode === 'cards') return;
      this.viewMode = 'cards';
      this.treeScope = 'all';
      saveHubViewMode('cards');
      this.rerender();
    });

    const treeModeBtn = el('button', {
      className: `seg-btn${this.viewMode === 'tree' ? ' active' : ''}`,
      attrs: {
        type: 'button',
        'data-hub-view-mode': 'tree',
        'aria-pressed': String(this.viewMode === 'tree'),
      },
    });
    treeModeBtn.appendChild(el('span', { text: pickUiText(lang, '目录树', 'Tree') }));
    const treeCnt = el('span', { className: 'hub-seg-count mono', text: '0' });
    this.viewTreeCountEl = treeCnt;
    treeModeBtn.appendChild(treeCnt);
    treeModeBtn.addEventListener('click', () => {
      if (this.viewMode === 'tree') return;
      this.viewMode = 'tree';
      saveHubViewMode('tree');
      this.rerender();
    });

    viewSeg.appendChild(cardsModeBtn);
    viewSeg.appendChild(treeModeBtn);
    viewSwitchRow.appendChild(viewSeg);

    toolbarRow.appendChild(viewSwitchRow);
    dirBar.appendChild(toolbarRow);
    container.appendChild(dirBar);

    this.matrixBodyEl = null;
    this.treeBodyEl = null;
    this.treeCountBadgeEl = null;

    if (this.viewMode === 'cards') {
      // 3. Compact Document Cards Matrix (mutually exclusive with Tree)
      const matrixSec = el('section', {
        className: 'hub-block',
        attrs: { 'data-hub-section': 'matrix' },
      });
      const matrixBody = el('div', { className: 'hub-matrix-body' });
      this.matrixBodyEl = matrixBody;
      matrixSec.appendChild(matrixBody);
      container.appendChild(matrixSec);
    } else {
      // 4. Unified Cross-Library Directory Tree (mutually exclusive with Cards Matrix)
      const treeSec = el('section', {
        className: 'card hub-block hub-tree-card',
        attrs: { 'data-hub-section': 'directory-tree' },
      });
      const treeHead = el('div', { className: 'hub-tree-header' });
      const thLeft = el('div', { className: 'hub-tree-title-group' });
      thLeft.appendChild(
        el('h3', {
          className: 'hub-sec-title',
          text: pickUiText(lang, '目录索引', 'Directory Index'),
        })
      );
      const treeCount = el('span', { className: 'hub-tree-count-pill mono' });
      this.treeCountBadgeEl = treeCount;
      thLeft.appendChild(treeCount);
      treeHead.appendChild(thLeft);

      const thRight = el('div', { className: 'hub-tree-controls' });
      const scopeSeg = el('div', {
        className: 'segmented',
        attrs: {
          role: 'group',
          'aria-label': pickUiText(lang, '目录范围', 'Directory scope'),
        },
      });
      const scopes: Array<{ key: TreeScopeFilter; label: string }> = [
        { key: 'all', label: pickUiText(lang, '全部', 'All') },
        { key: 'course', label: pickUiText(lang, '课程考点', 'Course') },
        { key: 'policy', label: pickUiText(lang, '规章条款', 'Policy') },
        { key: 'imported', label: pickUiText(lang, '已导入', 'Imported') },
      ];
      for (const sc of scopes) {
        const isActive = this.treeScope === sc.key;
        const b = el('button', {
          className: `seg-btn${isActive ? ' active' : ''}`,
          text: sc.label,
          attrs: {
            type: 'button',
            'data-tree-scope': sc.key,
            'aria-pressed': String(isActive),
          },
        });
        b.addEventListener('click', () => {
          this.treeScope = sc.key;
          this.rerender();
        });
        scopeSeg.appendChild(b);
      }
      thRight.appendChild(scopeSeg);
      treeHead.appendChild(thRight);
      treeSec.appendChild(treeHead);

      const treeBody = el('div', { className: 'hub-tree-body' });
      this.treeBodyEl = treeBody;
      treeSec.appendChild(treeBody);
      container.appendChild(treeSec);
    }

    // Populate dynamic search-bound regions
    this.updateSearchableRegions();

    // 5. Quiet Editorial Colophon (borderless hairline footer)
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
    container.appendChild(footer);
  }

  private renderMatrixBody(
    host: HTMLElement,
    lang: LangMode,
    domainFilter: HubDomainFilter,
    allMaterials: readonly MaterialRecord[],
    metrics: {
      masteredCards: number;
      dueCards: number;
      quizCorrect: number;
      quizTotal: number;
      courseMasteryPct: number;
    },
    searchRes: HubDirectorySearchResult
  ): void {
    clearEl(host);

    const showFlagshipCourse =
      (domainFilter === 'all' || domainFilter === 'course') &&
      (!searchRes.active || searchRes.course.matched);

    const filteredMaterials = allMaterials.filter((m) => {
      if (domainFilter === 'private' && m.visibility !== 'private') return false;
      if (domainFilter !== 'all' && domainFilter !== 'private' && m.docType !== domainFilter) {
        return false;
      }
      if (searchRes.active && !searchRes.materials[m.id]?.matched) {
        return false;
      }
      return true;
    });

    if (!showFlagshipCourse && filteredMaterials.length === 0) {
      const empty = el('div', { className: 'card materials-empty' });
      empty.appendChild(
        el('strong', {
          text: searchRes.active
            ? pickUiText(
                lang,
                `首页目录未找到包含「${this.directoryQuery.trim()}」的文档`,
                `No directory documents match "${this.directoryQuery.trim()}"`
              )
            : domainFilter === 'private'
              ? pickUiText(lang, '当前未加载口令私密资料', 'No private documents unlocked')
              : pickUiText(lang, '当前分类下暂无文档', 'No documents in this category yet'),
        })
      );
      empty.appendChild(
        el('p', {
          className: 'view-subtitle',
          text: searchRes.active
            ? pickUiText(
                lang,
                '可尝试更换更简短的关键词，或清空搜索查看全部课程、规章与已导入原件。',
                'Try a shorter keyword or clear the directory filter to view all documents.'
              )
            : domainFilter === 'private'
              ? pickUiText(
                  lang,
                  `输入作者授权访问口令（>= ${MIN_PASSCODE_LENGTH} 位）即可解锁私密专区。`,
                  `Enter a passcode (>= ${MIN_PASSCODE_LENGTH} chars) to unlock restricted materials.`
                )
              : pickUiText(
                  lang,
                  '点击右上角「+ 导入文档」即可添加 .findeck.json 或 .pdf/.docx/.pptx/.md/.html 文件。',
                  'Click "+ Import" above to add a .findeck.json pack or a .pdf/.docx/.pptx/.md/.html file.'
                ),
        })
      );
      const actionRow = el('div', { className: 'kp-actions' });
      if (searchRes.active) {
        const resetBtn = el('button', {
          className: 'btn btn-primary btn-sm',
          text: pickUiText(lang, '清空搜索', 'Clear Search'),
          attrs: { type: 'button' },
        });
        resetBtn.addEventListener('click', () => {
          this.directoryQuery = '';
          this.rerender();
          this.lastContainer?.querySelector<HTMLInputElement>('input[data-search="hub-directory"]')?.focus();
        });
        actionRow.appendChild(resetBtn);
        if (domainFilter !== 'all') {
          const showAllBtn = el('button', {
            className: 'btn btn-sm',
            text: pickUiText(lang, '切回全部分类', 'Show All Categories'),
            attrs: { type: 'button' },
          });
          showAllBtn.addEventListener('click', () => this.store.setHubDomainFilter('all'));
          actionRow.appendChild(showAllBtn);
        }
      } else if (domainFilter === 'private') {
        const unlockBtn = el('button', {
          className: 'btn btn-primary btn-sm',
          text: pickUiText(lang, '输入口令解锁', 'Enter Passcode'),
          attrs: { type: 'button' },
        });
        unlockBtn.addEventListener('click', () => this.store.openMaterialPasscodePanel());
        actionRow.appendChild(unlockBtn);
      } else {
        const addBtn = el('button', {
          className: 'btn btn-sm',
          text: pickUiText(lang, '+ 导入文档', '+ Import'),
          attrs: { type: 'button' },
        });
        addBtn.addEventListener('click', () => this.store.openMaterialUploader());
        actionRow.appendChild(addBtn);
      }
      empty.appendChild(actionRow);
      host.appendChild(empty);
      return;
    }

    const grid = el('div', { className: 'hub-matrix-grid' });
    if (showFlagshipCourse) {
      grid.appendChild(this.renderFlagshipCourseCard(lang, metrics, searchRes));
    }
    for (const mat of filteredMaterials) {
      grid.appendChild(
        this.renderMaterialMatrixCard(lang, mat, searchRes.active ? searchRes.materials[mat.id] : undefined)
      );
    }
    host.appendChild(grid);
  }

  private renderFlagshipCourseCard(
    lang: LangMode,
    metrics: {
      masteredCards: number;
      dueCards: number;
      quizCorrect: number;
      quizTotal: number;
      courseMasteryPct: number;
    },
    searchRes: HubDirectorySearchResult
  ): HTMLElement {
    const q = this.directoryQuery.trim();
    const card = el('article', {
      className: 'card hub-doc-card hub-doc-accent-course',
      attrs: { 'data-hub-card': 'builtin-course-finance' },
    });

    const metaRow = el('div', { className: 'hub-doc-meta-row' });
    const leftMeta = el('div', { className: 'hub-doc-meta-left' });
    leftMeta.appendChild(el('span', { className: 'hub-meta-type is-course', text: getDocTypeLabel('course', lang) }));
    leftMeta.appendChild(el('span', { className: 'hub-meta-sep', text: '·' }));
    leftMeta.appendChild(
      el('span', {
        className: 'hub-meta-fmt mono',
        text: pickUiText(lang, `${MODULES.length} 个模块`, `${MODULES.length} MODULES`),
      })
    );
    metaRow.appendChild(leftMeta);

    const rightMeta = el('div', { className: 'hub-doc-meta-right' });
    rightMeta.appendChild(
      el('span', { className: 'hub-subtle-pill', text: pickUiText(lang, '内置示例', 'Sample') })
    );
    metaRow.appendChild(rightMeta);
    card.appendChild(metaRow);

    const titleEl = el('h4', { className: 'hub-doc-title' });
    appendHighlightedText(
      titleEl,
      pickUiText(lang, '金融市场与衍生品', 'Financial Markets & Derivatives'),
      q
    );
    card.appendChild(titleEl);

    const courseSummaryText = pickUiText(
      lang,
      '期货、远期、期权定价与风险对冲，含交互图解、记忆卡与公式演算。',
      'Futures, forwards, option pricing & hedging with diagrams, flashcards, and calculators.'
    );
    const sumEl = el('p', { className: 'hub-doc-summary', attrs: { title: courseSummaryText } });
    appendHighlightedText(sumEl, courseSummaryText, q);
    card.appendChild(sumEl);

    // Search match snippets inside card
    if (searchRes.active && searchRes.course.snippets.length > 0) {
      const hitStrip = el('div', { className: 'hub-card-hits' });
      for (const sn of searchRes.course.snippets) {
        const hitBtn = el('button', {
          className: 'hub-card-hit-chip',
          attrs: { type: 'button' },
        });
        appendHighlightedText(hitBtn, sn.label, q);
        hitBtn.addEventListener('click', () => {
          if (sn.kpId) {
            this.store.jumpToKp(sn.kpId);
          } else if (sn.targetTab === 'cards' && sn.mod) {
            this.store.jumpToModuleCards(sn.mod);
          } else if (sn.targetTab === 'quiz' && sn.mod) {
            this.store.jumpToModuleQuiz(sn.mod);
          } else {
            this.store.setTab(sn.targetTab);
          }
        });
        hitStrip.appendChild(hitBtn);
      }
      card.appendChild(hitStrip);
    }

    const statLine = el('div', { className: 'hub-doc-stats mono' });
    statLine.textContent = pickUiText(
      lang,
      `掌握度 ${metrics.courseMasteryPct}% · 闪卡 ${metrics.masteredCards}/${FLASHCARDS.length} · 测验 ${metrics.quizCorrect}/${metrics.quizTotal} · 5 沙盒`,
      `Mastery ${metrics.courseMasteryPct}% · Cards ${metrics.masteredCards}/${FLASHCARDS.length} · Quiz ${metrics.quizCorrect}/${metrics.quizTotal} · 5 Sandboxes`
    );
    card.appendChild(statLine);

    if (metrics.courseMasteryPct > 0) {
      const track = el('div', { className: 'hub-progress-track' });
      const fill = el('div', { className: 'hub-progress-fill fill-course' });
      fill.style.width = `${metrics.courseMasteryPct}%`;
      track.appendChild(fill);
      card.appendChild(track);
    }

    const jumps = el('div', { className: 'hub-jump-strip' });
    const targets: Array<{ label: string; tab: 'notes' | 'cards'; primary?: boolean }> = [
      { label: pickUiText(lang, '阅读笔记', 'Read Notes'), tab: 'notes', primary: true },
      { label: pickUiText(lang, `记忆卡 (${metrics.dueCards})`, `Flashcards (${metrics.dueCards})`), tab: 'cards' },
    ];
    for (const t of targets) {
      const btn = el('button', {
        className: `hub-jump-btn${t.primary ? ' is-primary' : ''}`,
        text: t.label,
        attrs: { type: 'button', 'data-hub-jump': `course:${t.tab}` },
      });
      btn.addEventListener('click', () => this.store.setTab(t.tab));
      jumps.appendChild(btn);
    }
    card.appendChild(jumps);
    return card;
  }

  private renderMaterialMatrixCard(
    lang: LangMode,
    mat: MaterialRecord,
    match?: HubMaterialSearchMatch
  ): HTMLElement {
    const q = this.directoryQuery.trim();
    const isPolicy = mat.docType === 'policy' && Boolean(mat.analysis.policy);
    const card = el('article', {
      className: `card hub-doc-card hub-doc-accent-${mat.docType}`,
      attrs: { 'data-hub-card': mat.id },
    });

    const metaRow = el('div', { className: 'hub-doc-meta-row' });
    const leftMeta = el('div', { className: 'hub-doc-meta-left' });
    leftMeta.appendChild(el('span', { className: `hub-meta-type is-${mat.docType}`, text: getDocTypeLabel(mat.docType, lang) }));
    leftMeta.appendChild(el('span', { className: 'hub-meta-sep', text: '·' }));
    leftMeta.appendChild(
      el('span', {
        className: 'hub-meta-fmt mono',
        text: mat.source === 'builtin' ? 'MD' : mat.format.toUpperCase(),
      })
    );
    metaRow.appendChild(leftMeta);

    const rightMeta = el('div', { className: 'hub-doc-meta-right' });
    rightMeta.appendChild(el('span', { className: 'hub-subtle-pill', text: getSourceLabel(mat.source, lang) }));
    if (mat.visibility === 'private') {
      rightMeta.appendChild(
        el('span', { className: 'hub-subtle-pill is-warn', text: pickUiText(lang, '口令私密', 'Private') })
      );
    } else if (mat.parseStatus === 'legacy_binary') {
      rightMeta.appendChild(
        el('span', { className: 'hub-subtle-pill is-warn', text: pickUiText(lang, '旧版归档', 'Archive') })
      );
    } else if (mat.analysis.aiEnhanced) {
      rightMeta.appendChild(
        el('span', { className: 'hub-subtle-pill is-ok', text: pickUiText(lang, 'Agent 包', 'Agent Pack') })
      );
    }
    metaRow.appendChild(rightMeta);
    card.appendChild(metaRow);

    const titleEl = el('h4', { className: 'hub-doc-title' });
    appendHighlightedText(titleEl, mat.title, q);
    card.appendChild(titleEl);

    const summaryText = mat.analysis.summary || mat.fileName;
    const sumEl = el('p', { className: 'hub-doc-summary', attrs: { title: summaryText } });
    appendHighlightedText(sumEl, summaryText, q);
    card.appendChild(sumEl);

    // Search match snippets inside card
    if (q && match && match.matchLabels.length > 0) {
      const hitStrip = el('div', { className: 'hub-card-hits' });
      for (const lbl of match.matchLabels) {
        const hitBtn = el('button', {
          className: 'hub-card-hit-chip',
          attrs: { type: 'button' },
        });
        appendHighlightedText(hitBtn, lbl.text, q);
        hitBtn.addEventListener('click', () => {
          this.store.jumpToMaterial(mat.id, {
            anchor: lbl.anchor,
            readerMode: lbl.readerMode,
            originalSearchQuery: q,
          });
        });
        hitStrip.appendChild(hitBtn);
      }
      card.appendChild(hitStrip);
    }

    const statLine = el('div', { className: 'hub-doc-stats mono' });
    if (isPolicy && mat.analysis.policy) {
      const p = mat.analysis.policy;
      const ckProg = this.store.getChecklistProgress(
        mat.id,
        p.checklist.length,
        p.checklist.map((c) => c.id)
      );
      statLine.textContent = pickUiText(
        lang,
        `${p.redLines.length} 红线 · ${p.decisionRules.length} 判定 · ${p.procedures.length} 步流程 · 清单 ${ckProg.done}/${ckProg.total} · ${p.faqs.length} FAQ`,
        `${p.redLines.length} Red Lines · ${p.decisionRules.length} Rules · ${p.procedures.length} Steps · ${ckProg.done}/${ckProg.total} Checked · ${p.faqs.length} FAQs`
      );
      card.appendChild(statLine);

      if (ckProg.total > 0 && ckProg.done > 0) {
        const pct = Math.round((ckProg.done / ckProg.total) * 100);
        const track = el('div', { className: 'hub-progress-track' });
        const fill = el('div', { className: 'hub-progress-fill fill-policy' });
        fill.style.width = `${pct}%`;
        track.appendChild(fill);
        card.appendChild(track);
      }
    } else {
      const quizCount = mat.analysis.courseQuizzes?.length ?? 0;
      const legacyCue =
        mat.visibility === 'private' && mat.parseStatus === 'legacy_binary'
          ? pickUiText(lang, ' · 旧版归档', ' · Legacy Archive')
          : '';
      statLine.textContent = pickUiText(
        lang,
        `${mat.analysis.wordCount} 词 · ${mat.analysis.outline.length} 目录 · ${mat.analysis.keyPoints.length} 要点${quizCount > 0 ? ` · ${quizCount} 测验` : ''}${legacyCue}`,
        `${mat.analysis.wordCount} words · ${mat.analysis.outline.length} headings · ${mat.analysis.keyPoints.length} takeaways${legacyCue}`
      );
      card.appendChild(statLine);
    }

    const jumps = el('div', { className: 'hub-jump-strip' });
    const policyAnchor = isPolicy ? getPolicyPrimaryAnchor(mat) : 'analysis-summary';
    const primaryTarget = isPolicy
      ? {
          label: pickUiText(lang, '要点拆解', 'Key Rules'),
          anchor: policyAnchor,
          jumpKey: policyAnchor,
        }
      : {
          label: pickUiText(lang, '要点拆解', 'Overview'),
          anchor: 'analysis-summary',
          jumpKey: 'analysis-summary',
        };

    const primaryBtn = el('button', {
      className: 'hub-jump-btn is-primary',
      text: primaryTarget.label,
      attrs: { type: 'button', 'data-hub-jump': `${mat.id}:${primaryTarget.jumpKey}` },
    });
    primaryBtn.addEventListener('click', () =>
      this.store.jumpToMaterial(mat.id, {
        anchor: primaryTarget.anchor,
        readerMode: 'split',
        originalSearchQuery: q || undefined,
      })
    );
    jumps.appendChild(primaryBtn);

    const origBtn = el('button', {
      className: 'hub-jump-btn is-original',
      text:
        mat.parseStatus === 'legacy_binary'
          ? pickUiText(lang, '原件归档 ↗', 'Archive ↗')
          : mat.format === 'pptx'
            ? pickUiText(lang, '幻灯片 ↗', 'Slides ↗')
            : pickUiText(lang, '查看原文 ↗', 'Original ↗'),
      attrs: { type: 'button', 'data-hub-jump': `${mat.id}:original` },
    });
    origBtn.addEventListener('click', () =>
      this.store.jumpToMaterial(mat.id, {
        readerMode: 'original',
        originalViewMode: 'original',
        originalSearchQuery: q || undefined,
      })
    );
    jumps.appendChild(origBtn);

    card.appendChild(jumps);
    return card;
  }

  private renderTreeBody(
    host: HTMLElement,
    lang: LangMode,
    domainFilter: HubDomainFilter,
    allMaterials: readonly MaterialRecord[],
    searchRes: HubDirectorySearchResult,
    treeModel: ReturnType<HubView['computeTreeModel']>
  ): void {
    clearEl(host);
    const q = this.directoryQuery.trim();
    const {
      courseAllowed,
      policyDocs,
      visiblePolicies,
      visibleUserDocs,
      courseNodeCount,
      policyNodeCount,
      importedNodeCount,
      activeNodeTotal,
    } = treeModel;

    if (this.treeCountBadgeEl) {
      this.treeCountBadgeEl.textContent = searchRes.active
        ? pickUiText(lang, `${activeNodeTotal} 命中节点`, `${activeNodeTotal} matches`)
        : pickUiText(lang, `${activeNodeTotal} 目录节点`, `${activeNodeTotal} nodes`);
    }

    const columns: HTMLElement[] = [];

    // Branch 1: Built-in Course Modules & KPs
    if (courseAllowed && (this.treeScope === 'all' || this.treeScope === 'course')) {
      const matchedMods = searchRes.active
        ? MODULES.filter((m) => searchRes.course.moduleIds.includes(m.id))
        : MODULES;

      if (!searchRes.active || matchedMods.length > 0 || searchRes.course.matched) {
        const courseCol = el('div', { className: 'hub-tree-panel' });
        const colHead = el('div', { className: 'hub-tree-panel-head' });
        colHead.appendChild(
          el('h4', {
            className: 'hub-tree-panel-title',
            text: pickUiText(lang, '金融市场与衍生品', 'Financial Markets & Derivatives'),
          })
        );
        colHead.appendChild(
          el('span', {
            className: 'hub-tree-panel-badge mono',
            text: `${courseNodeCount}`,
          })
        );
        courseCol.appendChild(colHead);

        const branchList = el('div', { className: 'hub-tree-groups' });
        const displayMods = matchedMods.length > 0 ? matchedMods : MODULES;

        for (const mod of displayMods) {
          const modKps = KNOWLEDGE_POINTS.filter(
            (k) => k.mod === mod.id && (!searchRes.active || searchRes.course.kpIds.includes(k.id))
          );
          if (searchRes.active && modKps.length === 0 && !searchRes.course.moduleIds.includes(mod.id)) {
            continue;
          }

          const groupKey = `course:${mod.id}`;
          const isCollapsed = !searchRes.active && this.collapsedTreeGroups.has(groupKey);
          const groupEl = el('div', { className: 'hub-tree-group' });

          const gRow = el('div', { className: 'hub-tree-group-row' });
          const caretBtn = el('button', {
            className: 'hub-tree-caret',
            text: isCollapsed ? '▸' : '▾',
            attrs: {
              type: 'button',
              'aria-expanded': String(!isCollapsed),
              'aria-label': isCollapsed
                ? pickUiText(lang, '展开分组', 'Expand section')
                : pickUiText(lang, '收起分组', 'Collapse section'),
            },
          });
          caretBtn.addEventListener('click', () => {
            if (this.collapsedTreeGroups.has(groupKey)) this.collapsedTreeGroups.delete(groupKey);
            else this.collapsedTreeGroups.add(groupKey);
            this.updateSearchableRegions();
          });
          gRow.appendChild(caretBtn);

          const modBtn = el('button', {
            className: 'hub-tree-parent-btn',
            attrs: { type: 'button' },
          });
          modBtn.appendChild(el('span', { className: 'hub-tree-code mono', text: mod.code }));
          const modNameSpan = el('span', { className: 'hub-tree-label' });
          appendHighlightedText(modNameSpan, pickUiText(lang, mod.titleZh, mod.titleEn), q);
          modBtn.appendChild(modNameSpan);
          modBtn.addEventListener('click', () => {
            this.store.setNotesFilter(mod.id, false);
            this.store.setTab('notes');
          });
          gRow.appendChild(modBtn);
          groupEl.appendChild(gRow);

          if (!isCollapsed && modKps.length > 0) {
            const subList = el('ul', { className: 'hub-tree-children' });
            for (const kp of modKps) {
              const li = el('li');
              const kpBtn = el('button', {
                className: 'hub-tree-leaf-btn',
                attrs: { type: 'button', 'data-tree-kp': kp.id },
              });
              kpBtn.appendChild(el('span', { className: 'hub-tree-leaf-code mono', text: kp.id }));
              const kpText = el('span', { className: 'hub-tree-leaf-text' });
              appendHighlightedText(kpText, pickUiText(lang, kp.titleZh, kp.titleEn), q);
              kpBtn.appendChild(kpText);
              kpBtn.addEventListener('click', () => this.store.jumpToKp(kp.id));
              li.appendChild(kpBtn);
              subList.appendChild(li);
            }
            groupEl.appendChild(subList);
          }

          branchList.appendChild(groupEl);
        }

        courseCol.appendChild(branchList);
        if (searchRes.active && branchList.childElementCount === 0) {
          const fallbackList = el('ul', { className: 'hub-tree-children' });
          const fbLi = el('li');
          const fbBtn = el('button', {
            className: 'hub-tree-more-btn',
            text: pickUiText(
              lang,
              `命中课程闪卡 / 测验 / 沙盒（点击进入工作台）→`,
              `Matched course flashcards / quizzes / sandboxes →`
            ),
            attrs: { type: 'button' },
          });
          fbBtn.addEventListener('click', () => {
            if (searchRes.course.flashcardCount > 0) this.store.setTab('cards');
            else if (searchRes.course.quizCount > 0) this.store.setTab('quiz');
            else this.store.setTab('notes');
          });
          fbLi.appendChild(fbBtn);
          fallbackList.appendChild(fbLi);
          courseCol.appendChild(fallbackList);
        }
        columns.push(courseCol);
      }
    }

    // Branch 2: Policy Clauses & Key Sections
    if (
      (this.treeScope === 'all' || this.treeScope === 'policy') &&
      (domainFilter === 'all' || domainFilter === 'policy' || policyDocs.length > 0)
    ) {
      if (visiblePolicies.length > 0) {
        const policyCol = el('div', { className: 'hub-tree-panel' });
        const colHead = el('div', { className: 'hub-tree-panel-head' });
        colHead.appendChild(
          el('h4', {
            className: 'hub-tree-panel-title',
            text: pickUiText(lang, '规章条款', 'Policy Clauses'),
          })
        );
        colHead.appendChild(
          el('span', {
            className: 'hub-tree-panel-badge mono',
            text: `${policyNodeCount}`,
          })
        );
        policyCol.appendChild(colHead);

        const branchList = el('div', { className: 'hub-tree-groups' });
        for (const pDoc of visiblePolicies) {
          const allClauses = pDoc.analysis.policy?.clauses ?? [];
          const mm = searchRes.materials[pDoc.id];
          const displayClauses = searchRes.active
            ? allClauses.filter((c) => mm?.matchedClauseIds.includes(c.id))
            : allClauses.slice(0, 8);

          const groupKey = `policy:${pDoc.id}`;
          const isCollapsed = !searchRes.active && this.collapsedTreeGroups.has(groupKey);
          const groupEl = el('div', { className: 'hub-tree-group' });

          const gRow = el('div', { className: 'hub-tree-group-row' });
          const caretBtn = el('button', {
            className: 'hub-tree-caret',
            text: isCollapsed ? '▸' : '▾',
            attrs: {
              type: 'button',
              'aria-expanded': String(!isCollapsed),
              'aria-label': isCollapsed
                ? pickUiText(lang, '展开条款', 'Expand clauses')
                : pickUiText(lang, '收起条款', 'Collapse clauses'),
            },
          });
          caretBtn.addEventListener('click', () => {
            if (this.collapsedTreeGroups.has(groupKey)) this.collapsedTreeGroups.delete(groupKey);
            else this.collapsedTreeGroups.add(groupKey);
            this.updateSearchableRegions();
          });
          gRow.appendChild(caretBtn);

          const pBtn = el('button', {
            className: 'hub-tree-parent-btn',
            attrs: { type: 'button' },
          });
          const pName = el('span', { className: 'hub-tree-label' });
          appendHighlightedText(pName, pDoc.title, q);
          pBtn.appendChild(pName);
          pBtn.addEventListener('click', () =>
            this.store.jumpToMaterial(pDoc.id, {
              anchor: getPolicyPrimaryAnchor(pDoc),
              readerMode: 'split',
              originalSearchQuery: q || undefined,
            })
          );
          gRow.appendChild(pBtn);

          const origMiniBtn = el('button', {
            className: 'hub-tree-orig-btn mono',
            text: pickUiText(lang, '原件', 'Raw'),
            attrs: {
              type: 'button',
              title: pickUiText(lang, '直接打开原格式', 'Open original format'),
            },
          });
          origMiniBtn.addEventListener('click', () =>
            this.store.jumpToMaterial(pDoc.id, {
              readerMode: 'original',
              originalViewMode: 'original',
              originalSearchQuery: q || undefined,
            })
          );
          gRow.appendChild(origMiniBtn);
          groupEl.appendChild(gRow);

          if (!isCollapsed && displayClauses.length > 0) {
            const subList = el('ul', { className: 'hub-tree-children' });
            for (const cl of displayClauses) {
              const li = el('li');
              const cBtn = el('button', {
                className: 'hub-tree-leaf-btn',
                attrs: { type: 'button', 'data-tree-clause': `${pDoc.id}:${cl.id}` },
              });
              cBtn.appendChild(el('span', { className: 'hub-tree-leaf-code mono', text: cl.clauseNo }));
              const cText = el('span', { className: 'hub-tree-leaf-text' });
              appendHighlightedText(cText, cl.title || cl.body.slice(0, 26), q);
              cBtn.appendChild(cText);
              cBtn.addEventListener('click', () =>
                this.store.jumpToMaterial(pDoc.id, {
                  anchor: cl.id,
                  readerMode: 'split',
                  originalViewMode: 'clauses',
                  originalSearchQuery: q || undefined,
                })
              );
              li.appendChild(cBtn);
              subList.appendChild(li);
            }

            if (!searchRes.active && allClauses.length > 8) {
              const moreLi = el('li');
              const moreBtn = el('button', {
                className: 'hub-tree-more-btn',
                text: pickUiText(
                  lang,
                  `查看全部 ${allClauses.length} 条原文条款 →`,
                  `View all ${allClauses.length} clauses →`
                ),
                attrs: { type: 'button' },
              });
              moreBtn.addEventListener('click', () =>
                this.store.jumpToMaterial(pDoc.id, { anchor: 'policy-clauses', readerMode: 'split' })
              );
              moreLi.appendChild(moreBtn);
              subList.appendChild(moreLi);
            }
            groupEl.appendChild(subList);
          } else if (!isCollapsed && searchRes.active) {
            const subList = el('ul', { className: 'hub-tree-children' });
            const noteLi = el('li');
            const noteBtn = el('button', {
              className: 'hub-tree-more-btn',
              text: pickUiText(
                lang,
                '命中正文 / 摘要 / 红线（点击直达原文件定位）→',
                'Matched in body / summary (open original to locate) →'
              ),
              attrs: { type: 'button' },
            });
            noteBtn.addEventListener('click', () =>
              this.store.jumpToMaterial(pDoc.id, {
                readerMode: 'split',
                originalViewMode: 'original',
                originalSearchQuery: q || undefined,
              })
            );
            noteLi.appendChild(noteBtn);
            subList.appendChild(noteLi);
            groupEl.appendChild(subList);
          }

          branchList.appendChild(groupEl);
        }

        policyCol.appendChild(branchList);
        columns.push(policyCol);
      }
    }

    // Branch 3: Imported / Cloud Documents & Outline Nodes
    if (this.treeScope === 'all' || this.treeScope === 'imported') {
      if (
        (!searchRes.active && (domainFilter === 'all' || visibleUserDocs.length > 0)) ||
        (searchRes.active && visibleUserDocs.length > 0)
      ) {
        const userCol = el('div', { className: 'hub-tree-panel' });
        const colHead = el('div', { className: 'hub-tree-panel-head' });
        colHead.appendChild(
          el('h4', {
            className: 'hub-tree-panel-title',
            text: pickUiText(lang, '导入资料', 'Imported'),
          })
        );
        colHead.appendChild(
          el('span', {
            className: 'hub-tree-panel-badge mono',
            text: `${importedNodeCount}`,
          })
        );
        userCol.appendChild(colHead);

        if (visibleUserDocs.length === 0) {
          const emptyBox = el('div', { className: 'hub-tree-empty' });
          emptyBox.appendChild(
            el('p', {
              className: 'search-hit-meta',
              text: pickUiText(
                lang,
                '还没有导入文件。支持 Word / PPT / PDF / Markdown 与 .findeck.json，导入后会自动编入目录。',
                'No imported files yet. Supports Word, PPT, PDF, Markdown, and .findeck.json packs.'
              ),
            })
          );
          const emptyActions = el('div', { className: 'kp-actions' });
          const quickImport = el('button', {
            className: 'btn btn-sm',
            text: pickUiText(lang, '+ 导入文档', '+ Import'),
            attrs: { type: 'button' },
          });
          quickImport.addEventListener('click', () => this.store.openMaterialUploader());
          emptyActions.appendChild(quickImport);
          if (this.treeScope === 'imported' || domainFilter !== 'all') {
            const resetBtn = el('button', {
              className: 'btn btn-sm',
              text: pickUiText(lang, '重置全部筛选', 'Reset Filters'),
              attrs: { type: 'button' },
            });
            resetBtn.addEventListener('click', () => {
              this.treeScope = 'all';
              if (domainFilter !== 'all') {
                this.store.setHubDomainFilter('all');
              } else {
                this.rerender();
              }
            });
            emptyActions.appendChild(resetBtn);
          }
          emptyBox.appendChild(emptyActions);
          userCol.appendChild(emptyBox);
        } else {
          const branchList = el('div', { className: 'hub-tree-groups' });
          for (const uDoc of visibleUserDocs) {
            const mm = searchRes.materials[uDoc.id];
            const groupEl = el('div', { className: 'hub-tree-group' });
            const gRow = el('div', { className: 'hub-tree-group-row' });

            const uBtn = el('button', {
              className: 'hub-tree-parent-btn',
              attrs: { type: 'button' },
            });
            uBtn.appendChild(
              el('span', { className: 'hub-tree-code mono', text: uDoc.format.toUpperCase() })
            );
            const uLabel = el('span', { className: 'hub-tree-label' });
            appendHighlightedText(uLabel, uDoc.title, q);
            uBtn.appendChild(uLabel);
            uBtn.addEventListener('click', () =>
              this.store.jumpToMaterial(uDoc.id, {
                readerMode: 'split',
                originalSearchQuery: q || undefined,
              })
            );
            gRow.appendChild(uBtn);

            const origBtn = el('button', {
              className: 'hub-tree-orig-btn mono',
              text: pickUiText(lang, '原格式', 'Open'),
              attrs: { type: 'button' },
            });
            origBtn.addEventListener('click', () =>
              this.store.jumpToMaterial(uDoc.id, {
                readerMode: 'original',
                originalViewMode: 'original',
                originalSearchQuery: q || undefined,
              })
            );
            gRow.appendChild(origBtn);
            groupEl.appendChild(gRow);

            const outlineItems =
              searchRes.active && mm && mm.matchedOutlineAnchors.length > 0
                ? uDoc.analysis.outline.filter((h) => mm.matchedOutlineAnchors.includes(h.anchor))
                : uDoc.analysis.outline.slice(0, 5);

            if (outlineItems.length > 0) {
              const supportsAnchor =
                uDoc.format === 'md' ||
                uDoc.format === 'docx' ||
                uDoc.format === 'pptx' ||
                uDoc.format === 'json';
              const subList = el('ul', { className: 'hub-tree-children' });
              for (const h of outlineItems) {
                const li = el('li');
                const hBtn = el('button', {
                  className: 'hub-tree-leaf-btn',
                  attrs: { type: 'button' },
                });
                const hText = el('span', { className: 'hub-tree-leaf-text' });
                appendHighlightedText(hText, h.text, q);
                hBtn.appendChild(hText);
                hBtn.addEventListener('click', () =>
                  this.store.jumpToMaterial(uDoc.id, {
                    anchor: supportsAnchor ? h.anchor : 'analysis-summary',
                    readerMode: 'split',
                    originalSearchQuery: q || undefined,
                  })
                );
                li.appendChild(hBtn);
                subList.appendChild(li);
              }
              if (!searchRes.active && uDoc.analysis.outline.length > 5) {
                const moreLi = el('li');
                const moreBtn = el('button', {
                  className: 'hub-tree-more-btn',
                  text: pickUiText(
                    lang,
                    `查看全部 ${uDoc.analysis.outline.length} 节目录 →`,
                    `View all ${uDoc.analysis.outline.length} sections →`
                  ),
                  attrs: { type: 'button' },
                });
                moreBtn.addEventListener('click', () =>
                  this.store.jumpToMaterial(uDoc.id, { readerMode: 'split' })
                );
                moreLi.appendChild(moreBtn);
                subList.appendChild(moreLi);
              }
              groupEl.appendChild(subList);
            }

            branchList.appendChild(groupEl);
          }
          userCol.appendChild(branchList);
        }
        columns.push(userCol);
      }
    }

    if (columns.length === 0) {
      const matState = this.store.getMaterialsState();
      const hasPrivateDocs = allMaterials.some((m) => m.visibility === 'private');
      const privateLockedEmpty =
        domainFilter === 'private' && !matState.activePasscode && !hasPrivateDocs;
      const hasActiveFilters = domainFilter !== 'all' || this.treeScope !== 'all';

      const emptyTree = el('div', { className: 'hub-tree-empty-global' });
      emptyTree.appendChild(
        el('span', {
          className: 'search-hit-meta',
          text: searchRes.active
            ? pickUiText(
                lang,
                `当前目录筛选下未匹配到「${q}」相关节点。`,
                `No directory nodes match "${q}" under the active filters.`
              )
            : privateLockedEmpty
              ? pickUiText(
                  lang,
                  `当前未加载私密资料，如有访问口令可输入 >= ${MIN_PASSCODE_LENGTH} 位口令解锁。`,
                  `No private items loaded. Enter a passcode (>= ${MIN_PASSCODE_LENGTH} chars) if you have access.`
                )
              : pickUiText(
                  lang,
                  '当前分类与目录范围组合下暂无节点，可重置筛选查看全部目录。',
                  'No directory nodes match the active category and scope combination.'
                ),
        })
      );

      const recoveryRow = el('div', { className: 'hub-tree-empty-actions' });
      if (searchRes.active) {
        const clearSearchBtn = el('button', {
          className: 'btn btn-primary btn-sm',
          text: pickUiText(lang, '清空搜索', 'Clear Search'),
          attrs: { type: 'button' },
        });
        clearSearchBtn.addEventListener('click', () => {
          this.directoryQuery = '';
          this.rerender();
          this.lastContainer?.querySelector<HTMLInputElement>('input[data-search="hub-directory"]')?.focus();
        });
        recoveryRow.appendChild(clearSearchBtn);
      }
      if (privateLockedEmpty && !searchRes.active) {
        const unlockBtn = el('button', {
          className: 'btn btn-primary btn-sm',
          text: pickUiText(lang, '输入口令解锁', 'Enter Passcode'),
          attrs: { type: 'button' },
        });
        unlockBtn.addEventListener('click', () => this.store.openMaterialPasscodePanel());
        recoveryRow.appendChild(unlockBtn);
      }
      if (hasActiveFilters) {
        const resetFiltersBtn = el('button', {
          className: 'btn btn-sm',
          text: pickUiText(lang, '重置全部筛选', 'Reset Filters'),
          attrs: { type: 'button' },
        });
        resetFiltersBtn.addEventListener('click', () => {
          this.treeScope = 'all';
          if (domainFilter !== 'all') {
            this.store.setHubDomainFilter('all');
          } else {
            this.rerender();
          }
        });
        recoveryRow.appendChild(resetFiltersBtn);
      }
      if (recoveryRow.childElementCount > 0) {
        emptyTree.appendChild(recoveryRow);
      }
      host.appendChild(emptyTree);
      return;
    }

    const grid = el('div', {
      className: `hub-tree-grid cols-${Math.min(3, columns.length)}`,
    });
    for (const col of columns) {
      grid.appendChild(col);
    }
    host.appendChild(grid);
  }
}
