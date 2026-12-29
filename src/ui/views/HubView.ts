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

type TreeScopeFilter = 'all' | 'course' | 'policy' | 'imported';

function getDocTypeLabel(docType: DocumentType, lang: LangMode): string {
  if (docType === 'course') return pickUiText(lang, '学科课件', 'Course');
  if (docType === 'policy') return pickUiText(lang, '规章制度', 'Policy');
  return pickUiText(lang, '通用资料', 'General');
}

function getSourceLabel(source: MaterialRecord['source'], lang: LangMode): string {
  if (source === 'builtin') return pickUiText(lang, '内置示范', 'Built-In');
  if (source === 'cloud') return pickUiText(lang, '云端同步', 'Cloud');
  return pickUiText(lang, '本地离线', 'Local');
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
  private showFullTree = true;
  private directoryQuery = '';
  private treeScope: TreeScopeFilter = 'all';
  private collapsedTreeGroups = new Set<string>();
  private lastContainer: HTMLElement | null = null;

  // Live DOM refs so typing in the Hub directory search never destroys input focus
  private dirMatchBadgeEl: HTMLElement | null = null;
  private dirClearBtnEl: HTMLButtonElement | null = null;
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

  private runDirectorySearch(allMaterials: readonly MaterialRecord[]): HubDirectorySearchResult {
    return filterHubDirectory(this.directoryQuery, {
      modules: MODULES,
      knowledgePoints: KNOWLEDGE_POINTS,
      flashcards: FLASHCARDS,
      quizzes: QUIZZES,
      materials: allMaterials,
    });
  }

  private updateSearchableRegions(): void {
    const lang = this.store.getLang();
    const ui = this.store.getUi();
    const allMaterials = this.store.getMaterialsState().items;
    const metrics = this.getCourseMetrics();
    const searchRes = this.runDirectorySearch(allMaterials);

    if (this.dirClearBtnEl) {
      this.dirClearBtnEl.hidden = this.directoryQuery.trim().length === 0;
    }
    if (this.dirMatchBadgeEl) {
      if (searchRes.active) {
        const visibleCourse =
          (ui.hubDomainFilter === 'all' || ui.hubDomainFilter === 'course') &&
          searchRes.course.matched
            ? 1
            : 0;
        const visibleMatCount = allMaterials.filter((m) => {
          if (ui.hubDomainFilter === 'private' && m.visibility !== 'private') return false;
          if (
            ui.hubDomainFilter !== 'all' &&
            ui.hubDomainFilter !== 'private' &&
            m.docType !== ui.hubDomainFilter
          ) {
            return false;
          }
          return Boolean(searchRes.materials[m.id]?.matched);
        }).length;
        const visibleDocs = visibleCourse + visibleMatCount;

        if (ui.hubDomainFilter !== 'all' && visibleDocs !== searchRes.totalMatchedDocs) {
          this.dirMatchBadgeEl.textContent = pickUiText(
            lang,
            `当前区 ${visibleDocs} 份（全库 ${searchRes.totalMatchedDocs} 份 · ${searchRes.totalMatchedNodes} 节点）`,
            `${visibleDocs} in tab (${searchRes.totalMatchedDocs} total · ${searchRes.totalMatchedNodes} nodes)`
          );
        } else {
          this.dirMatchBadgeEl.textContent = pickUiText(
            lang,
            `命中 ${visibleDocs} 份文档 · ${searchRes.totalMatchedNodes} 个节点`,
            `${visibleDocs} docs · ${searchRes.totalMatchedNodes} nodes`
          );
        }
        this.dirMatchBadgeEl.className = `hub-search-stat${visibleDocs === 0 ? ' is-empty' : ' is-hit'}`;
      } else {
        this.dirMatchBadgeEl.textContent = pickUiText(
          lang,
          `共 ${1 + allMaterials.length} 份文档 · ${KNOWLEDGE_POINTS.length} 考点`,
          `${1 + allMaterials.length} docs · ${KNOWLEDGE_POINTS.length} KPs`
        );
        this.dirMatchBadgeEl.className = 'hub-search-stat';
      }
    }

    if (this.matrixBodyEl) {
      this.renderMatrixBody(this.matrixBodyEl, lang, ui.hubDomainFilter, allMaterials, metrics, searchRes);
    }
    if (this.treeBodyEl) {
      this.renderTreeBody(this.treeBodyEl, lang, allMaterials, searchRes);
    }
  }

  render(container: HTMLElement): void {
    this.lastContainer = container;
    clearEl(container);

    const lang = this.store.getLang();
    const ui = this.store.getUi();
    const matState = this.store.getMaterialsState();
    const allMaterials = matState.items;
    const metrics = this.getCourseMetrics();
    const searchRes = this.runDirectorySearch(allMaterials);

    const policyDocs = allMaterials.filter((m) => m.docType === 'policy');
    const extraCourseDocs = allMaterials.filter((m) => m.docType === 'course');
    const generalDocs = allMaterials.filter((m) => m.docType === 'general');
    const privateDocs = allMaterials.filter((m) => m.visibility === 'private');
    const totalDocsCount = 1 + allMaterials.length;

    let totalPolicyChecklistItems = 0;
    let donePolicyChecklistItems = 0;
    for (const pDoc of policyDocs) {
      const items = pDoc.analysis.policy?.checklist ?? [];
      if (items.length > 0) {
        const ckProg = this.store.getChecklistProgress(
          pDoc.id,
          items.length,
          items.map((c) => c.id)
        );
        totalPolicyChecklistItems += ckProg.total;
        donePolicyChecklistItems += ckProg.done;
      }
    }

    // 1. Compact Editorial Masthead
    const hero = el('section', {
      className: 'hub-masthead',
      attrs: { 'data-hub-section': 'hero' },
    });
    const heroCopy = el('div', { className: 'hub-masthead-copy' });
    heroCopy.appendChild(
      el('div', {
        className: 'hub-kicker mono',
        text: pickUiText(
          lang,
          'FINDECK v3.1 · 知识目录与文档工作台',
          'FINDECK v3.1 · KNOWLEDGE DIRECTORY'
        ),
      })
    );
    heroCopy.appendChild(
      el('h2', {
        className: 'hub-masthead-title',
        text: pickUiText(
          lang,
          '学科课件、规章制度与通用资料总目录',
          'Courses, Policy Handbooks & Document Directory'
        ),
      })
    );
    heroCopy.appendChild(
      el('p', {
        className: 'hub-masthead-sub',
        text: pickUiText(
          lang,
          '支持目录即时检索、结构化拆解直达，以及原文件按原格式直接打开与文内搜索；离线零密钥即用。',
          'Instant directory search, structured sub-section jumps, and direct original-format viewing with in-document search.'
        ),
      })
    );
    hero.appendChild(heroCopy);

    const heroActions = el('div', { className: 'hub-masthead-actions' });
    const uploadCta = el('button', {
      className: 'btn btn-primary btn-sm',
      text: pickUiText(lang, '+ 导入文档 / 知识包', '+ Import Doc / Pack'),
      attrs: { type: 'button', 'data-action': 'hub-open-upload' },
    });
    uploadCta.addEventListener('click', () => this.store.openMaterialUploader());
    heroActions.appendChild(uploadCta);

    const passcodeCta = el('button', {
      className: `btn btn-sm${matState.activePasscode ? ' btn-quant' : ''}`,
      text: matState.activePasscode
        ? pickUiText(lang, '私密区已解锁', 'Private Unlocked')
        : pickUiText(lang, '口令解锁', 'Passcode'),
      attrs: { type: 'button', 'data-action': 'hub-open-passcode' },
    });
    passcodeCta.addEventListener('click', () => this.store.openMaterialPasscodePanel());
    heroActions.appendChild(passcodeCta);

    const sampleBtn = el('button', {
      className: 'btn btn-sm',
      text: pickUiText(lang, '示范知识包', 'Sample Pack'),
      attrs: { type: 'button', 'data-action': 'hub-download-sample' },
    });
    sampleBtn.addEventListener('click', () => downloadSamplePack());
    heroActions.appendChild(sampleBtn);

    hero.appendChild(heroActions);
    container.appendChild(hero);

    // 2. Integrated Directory Search + Refined Editorial Domain Strip
    const dirBar = el('section', {
      className: 'card hub-directory-bar',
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
          '搜索首页目录：输入课程模块、考点、规章红线、条款号、FAQ 或文档标题...',
          'Filter homepage directory: course KPs, policy red lines, clauses, FAQs, or file names...'
        ),
        'aria-label': pickUiText(lang, '首页目录搜索', 'Search homepage directory'),
      },
    }) as HTMLInputElement;

    const clearBtn = el('button', {
      className: 'hub-dir-clear-btn',
      text: '×',
      attrs: {
        type: 'button',
        'data-action': 'clear-hub-search',
        'aria-label': pickUiText(lang, '清空目录搜索', 'Clear directory search'),
      },
    }) as HTMLButtonElement;
    clearBtn.hidden = this.directoryQuery.trim().length === 0;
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
      if (e.key === 'Escape' && this.directoryQuery) {
        e.preventDefault();
        this.directoryQuery = '';
        dirInput.value = '';
        this.updateSearchableRegions();
      }
    });

    searchField.appendChild(dirInput);
    searchField.appendChild(clearBtn);
    searchRow.appendChild(searchField);

    const matchBadge = el('span', {
      className: 'hub-search-stat',
      attrs: { 'data-hub-search-stat': 'true' },
    });
    this.dirMatchBadgeEl = matchBadge;
    searchRow.appendChild(matchBadge);
    dirBar.appendChild(searchRow);

    // Compact editorial domain filter tabs
    const tabRow = el('div', {
      className: 'hub-domain-tabs',
      attrs: { role: 'tablist', 'aria-label': 'Domain Partitions' },
    });

    const partitions: Array<{
      key: HubDomainFilter;
      label: string;
      count: number;
      meta: string;
      dotClass: string;
    }> = [
      {
        key: 'all',
        label: pickUiText(lang, '全部资料', 'All'),
        count: totalDocsCount,
        meta: matState.mode === 'cloud' ? pickUiText(lang, '云端+内置', 'Cloud') : pickUiText(lang, '本地+内置', 'Offline'),
        dotClass: 'dot-all',
      },
      {
        key: 'course',
        label: pickUiText(lang, '学科复习', 'Courses'),
        count: 1 + extraCourseDocs.length,
        meta: pickUiText(lang, `掌握 ${metrics.courseMasteryPct}%`, `${metrics.courseMasteryPct}%`),
        dotClass: 'dot-course',
      },
      {
        key: 'policy',
        label: pickUiText(lang, '规章制度', 'Policies'),
        count: policyDocs.length,
        meta: pickUiText(lang, `清单 ${donePolicyChecklistItems}/${totalPolicyChecklistItems}`, `${donePolicyChecklistItems}/${totalPolicyChecklistItems}`),
        dotClass: 'dot-policy',
      },
      {
        key: 'general',
        label: pickUiText(lang, '通用资料', 'General'),
        count: generalDocs.length,
        meta: pickUiText(lang, '研报与讲义', 'Notes'),
        dotClass: 'dot-general',
      },
      {
        key: 'private',
        label: pickUiText(lang, '私密专区', 'Private'),
        count: privateDocs.length,
        meta: matState.activePasscode
          ? pickUiText(lang, '已解锁', 'Unlocked')
          : pickUiText(lang, `≥${MIN_PASSCODE_LENGTH}位口令`, 'Locked'),
        dotClass: 'dot-private',
      },
    ];

    for (const part of partitions) {
      const isActive = ui.hubDomainFilter === part.key;
      const btn = el('button', {
        className: `hub-domain-tab${isActive ? ' active' : ''}`,
        attrs: {
          type: 'button',
          role: 'tab',
          'data-hub-filter': part.key,
          'aria-pressed': String(isActive),
          'aria-selected': String(isActive),
        },
      });
      btn.appendChild(el('span', { className: `hub-dot ${part.dotClass}` }));
      btn.appendChild(el('span', { className: 'hub-domain-tab-label', text: part.label }));
      btn.appendChild(el('span', { className: 'hub-domain-tab-count mono', text: String(part.count) }));
      btn.appendChild(el('span', { className: 'hub-domain-tab-meta mono', text: part.meta }));
      btn.addEventListener('click', () => {
        this.store.setHubDomainFilter(part.key);
      });
      tabRow.appendChild(btn);
    }

    dirBar.appendChild(tabRow);
    container.appendChild(dirBar);

    // 3. Documents x Sub-Section Direct-Jump Matrix
    const matrixSec = el('section', {
      className: 'hub-block',
      attrs: { 'data-hub-section': 'matrix' },
    });
    const matrixHead = el('div', { className: 'hub-sec-bar' });
    matrixHead.appendChild(
      el('h3', {
        className: 'hub-sec-title',
        text: pickUiText(lang, '文档工作台 · 板块直达', 'Documents & Direct Sub-Section Access'),
      })
    );
    matrixHead.appendChild(
      el('span', {
        className: 'hub-sec-hint',
        text: pickUiText(
          lang,
          '点击下方任意板块入口直达解析视图，或一键直开原格式原件',
          'Jump straight into structured panels or open any document in its original format'
        ),
      })
    );
    matrixSec.appendChild(matrixHead);

    const matrixBody = el('div', { className: 'hub-matrix-body' });
    this.matrixBodyEl = matrixBody;
    matrixSec.appendChild(matrixBody);
    container.appendChild(matrixSec);

    // 4. Beautified & Searchable Unified Cross-Library Directory Tree
    const treeSec = el('section', {
      className: 'card hub-block hub-tree-card',
      attrs: { 'data-hub-section': 'directory-tree' },
    });
    const treeHead = el('div', { className: 'hub-tree-header' });
    const thLeft = el('div', { className: 'hub-tree-title-group' });
    thLeft.appendChild(
      el('h3', {
        className: 'hub-sec-title',
        text: pickUiText(lang, '跨全库统一目录树', 'Unified Cross-Library Directory'),
      })
    );
    const treeCount = el('span', { className: 'hub-tree-count-pill mono' });
    this.treeCountBadgeEl = treeCount;
    thLeft.appendChild(treeCount);
    treeHead.appendChild(thLeft);

    const thRight = el('div', { className: 'hub-tree-controls' });
    const scopeSeg = el('div', { className: 'segmented', attrs: { role: 'group', 'aria-label': 'Directory Tree Scope' } });
    const scopes: Array<{ key: TreeScopeFilter; label: string }> = [
      { key: 'all', label: pickUiText(lang, '全部', 'All') },
      { key: 'course', label: pickUiText(lang, '课程考点', 'Course') },
      { key: 'policy', label: pickUiText(lang, '规章条款', 'Policy') },
      { key: 'imported', label: pickUiText(lang, '已导入', 'Imported') },
    ];
    for (const sc of scopes) {
      const b = el('button', {
        className: `seg-btn${this.treeScope === sc.key ? ' active' : ''}`,
        text: sc.label,
        attrs: { type: 'button', 'data-tree-scope': sc.key },
      });
      b.addEventListener('click', () => {
        this.treeScope = sc.key;
        this.rerender();
      });
      scopeSeg.appendChild(b);
    }
    thRight.appendChild(scopeSeg);

    const toggleBtn = el('button', {
      className: 'btn btn-sm',
      text: this.showFullTree
        ? pickUiText(lang, '收起目录', 'Collapse')
        : pickUiText(lang, '展开目录', 'Expand'),
      attrs: { type: 'button', 'data-action': 'toggle-hub-tree' },
    });
    toggleBtn.addEventListener('click', () => {
      this.showFullTree = !this.showFullTree;
      this.rerender();
    });
    thRight.appendChild(toggleBtn);
    treeHead.appendChild(thRight);
    treeSec.appendChild(treeHead);

    const treeBody = el('div', { className: 'hub-tree-body' });
    this.treeBodyEl = treeBody;
    treeSec.appendChild(treeBody);
    container.appendChild(treeSec);

    // Populate dynamic search-bound regions
    this.updateSearchableRegions();

    // 5. Minimal Open-Source Boundary Footer
    const footer = el('footer', { className: 'compliance-footer' });
    footer.appendChild(
      el('strong', {
        text: pickUiText(lang, '开源协议与使用边界', 'Open-Source License & Scope'),
      })
    );
    footer.appendChild(
      el('span', {
        text: pickUiText(
          lang,
          '本公开仓库采用 MIT 协议开源，个人学习与查规章永久免费自用；机构私有定制与专属部署在公开仓库之外另行对接。所有内置示范均为通用脱敏模板，不含任何特定高校名称或隐私数据。',
          'Open-source under the MIT License and free for individual learners. Institutional custom deployments are handled separately outside this public repository. All built-in demos are 100% generic and de-identified.'
        ),
      })
    );
    container.appendChild(footer);

    // Keep unused variable lint quiet if needed
    void searchRes;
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
                  '点击右上角「+ 导入文档 / 知识包」即可添加 .findeck.json 或 .pdf/.docx/.md/.html 文件。',
                  'Import a .findeck.json pack or raw .pdf/.docx/.md/.html file to populate this view.'
                ),
        })
      );
      const actionRow = el('div', { className: 'kp-actions' });
      if (searchRes.active) {
        const resetBtn = el('button', {
          className: 'btn btn-primary btn-sm',
          text: pickUiText(lang, '清空目录搜索', 'Clear Search'),
          attrs: { type: 'button' },
        });
        resetBtn.addEventListener('click', () => {
          this.directoryQuery = '';
          this.rerender();
        });
        actionRow.appendChild(resetBtn);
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
          className: 'btn btn-sm btn-quant',
          text: pickUiText(lang, '导入新文档', 'Import Document'),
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
    leftMeta.appendChild(el('span', { className: 'hub-dot dot-course' }));
    leftMeta.appendChild(el('span', { className: 'hub-meta-type', text: getDocTypeLabel('course', lang) }));
    leftMeta.appendChild(el('span', { className: 'hub-meta-sep', text: '·' }));
    leftMeta.appendChild(el('span', { className: 'hub-meta-fmt mono', text: 'WORKBENCH' }));
    metaRow.appendChild(leftMeta);

    const rightMeta = el('div', { className: 'hub-doc-meta-right' });
    rightMeta.appendChild(
      el('span', { className: 'hub-subtle-pill', text: pickUiText(lang, '内置示范', 'Flagship') })
    );
    metaRow.appendChild(rightMeta);
    card.appendChild(metaRow);

    const titleEl = el('h4', { className: 'hub-doc-title' });
    appendHighlightedText(
      titleEl,
      pickUiText(lang, '金融市场与金融产品 · 双语衍生品工作台', 'Financial Markets & Derivatives Workbench'),
      q
    );
    card.appendChild(titleEl);

    const sumEl = el('p', { className: 'hub-doc-summary' });
    appendHighlightedText(
      sumEl,
      pickUiText(
        lang,
        '4 阶宏观主线 × 6 大模块 12 考点与交互 SVG 图解、24 张 SM-2 记忆卡、24 道诊断测验与 5 套量化公式沙盒。',
        '4-stage macro spine, 6 modules / 12 bilingual KPs with interactive SVGs, 24 SM-2 cards, 24 MCQs, and 5 quant sandboxes.'
      ),
      q
    );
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

    const track = el('div', { className: 'hub-progress-track' });
    const fill = el('div', { className: 'hub-progress-fill fill-course' });
    fill.style.width = `${metrics.courseMasteryPct}%`;
    track.appendChild(fill);
    card.appendChild(track);

    const jumps = el('div', { className: 'hub-jump-strip' });
    const targets: Array<{ label: string; tab: 'notes' | 'cards' | 'quiz' | 'tools'; primary?: boolean }> = [
      { label: pickUiText(lang, '知识精讲 (12)', 'Notes (12)'), tab: 'notes', primary: true },
      { label: pickUiText(lang, `SM-2 闪卡 (${metrics.dueCards})`, `SM-2 (${metrics.dueCards})`), tab: 'cards' },
      { label: pickUiText(lang, '诊断测验', 'Quiz'), tab: 'quiz' },
      { label: pickUiText(lang, '量化沙盒', 'Sandboxes'), tab: 'tools' },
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
    leftMeta.appendChild(el('span', { className: `hub-dot dot-${mat.docType}` }));
    leftMeta.appendChild(el('span', { className: 'hub-meta-type', text: getDocTypeLabel(mat.docType, lang) }));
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

    const sumEl = el('p', { className: 'hub-doc-summary' });
    appendHighlightedText(sumEl, mat.analysis.summary || mat.fileName, q);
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
        `${p.redLines.length} Red Lines · ${p.decisionRules.length} Rules · ${p.procedures.length} Steps · ${ckProg.done}/${ckProg.total} Checked`
      );
      card.appendChild(statLine);

      if (ckProg.total > 0) {
        const pct = Math.round((ckProg.done / ckProg.total) * 100);
        const track = el('div', { className: 'hub-progress-track' });
        const fill = el('div', { className: 'hub-progress-fill fill-policy' });
        fill.style.width = `${pct}%`;
        track.appendChild(fill);
        card.appendChild(track);
      }
    } else {
      const quizCount = mat.analysis.courseQuizzes?.length ?? 0;
      statLine.textContent = pickUiText(
        lang,
        `${mat.analysis.wordCount} 词 · ${mat.analysis.outline.length} 目录 · ${mat.analysis.keyPoints.length} 要点${quizCount > 0 ? ` · ${quizCount} 测验` : ''}`,
        `${mat.analysis.wordCount} words · ${mat.analysis.outline.length} headings · ${mat.analysis.keyPoints.length} takeaways`
      );
      card.appendChild(statLine);
    }

    const jumps = el('div', { className: 'hub-jump-strip' });
    if (isPolicy && mat.analysis.policy) {
      const p = mat.analysis.policy;
      const pTargets: Array<{
        label: string;
        anchor?: string;
        readerMode: 'split' | 'original';
        originalViewMode?: 'original' | 'clauses';
        primary?: boolean;
        show: boolean;
        jumpKey: string;
      }> = [
        { label: pickUiText(lang, '核心红线', 'Red Lines'), anchor: 'policy-redlines', readerMode: 'split', primary: true, show: p.redLines.length > 0, jumpKey: 'policy-redlines' },
        { label: pickUiText(lang, '条件判定树', 'Decision Tree'), anchor: 'policy-decisions', readerMode: 'split', show: p.decisionRules.length > 0, jumpKey: 'policy-decisions' },
        { label: pickUiText(lang, '流程清单', 'Workflow'), anchor: 'policy-procedures', readerMode: 'split', show: p.procedures.length > 0 || p.checklist.length > 0, jumpKey: 'policy-procedures' },
        { label: pickUiText(lang, 'FAQ', 'FAQ'), anchor: 'policy-faq', readerMode: 'split', show: p.faqs.length > 0, jumpKey: 'policy-faq' },
        {
          label: pickUiText(lang, '原格式原件 ↗', 'Original Format ↗'),
          readerMode: 'original',
          originalViewMode: 'original',
          show: true,
          jumpKey: 'original',
        },
      ];
      for (const t of pTargets.filter((x) => x.show)) {
        const btn = el('button', {
          className: `hub-jump-btn${t.primary ? ' is-primary' : t.jumpKey === 'original' ? ' is-original' : ''}`,
          text: t.label,
          attrs: { type: 'button', 'data-hub-jump': `${mat.id}:${t.jumpKey}` },
        });
        btn.addEventListener('click', () =>
          this.store.jumpToMaterial(mat.id, {
            anchor: t.anchor,
            readerMode: t.readerMode,
            originalViewMode: t.originalViewMode,
            originalSearchQuery: q || undefined,
          })
        );
        jumps.appendChild(btn);
      }
    } else {
      const gTargets: Array<{
        label: string;
        anchor?: string;
        readerMode: 'split' | 'original';
        originalViewMode?: 'original';
        primary?: boolean;
        jumpKey: string;
      }> = [
        { label: pickUiText(lang, '结构拆解', 'Analysis'), anchor: 'analysis-summary', readerMode: 'split', primary: true, jumpKey: 'analysis-summary' },
        { label: pickUiText(lang, '核心要点', 'Takeaways'), anchor: 'analysis-keypoints', readerMode: 'split', jumpKey: 'analysis-keypoints' },
        { label: pickUiText(lang, '闪卡 / 测验', 'Cards / Quiz'), anchor: 'analysis-cards', readerMode: 'split', jumpKey: 'analysis-cards' },
        { label: pickUiText(lang, '原格式原件 ↗', 'Original Format ↗'), readerMode: 'original', originalViewMode: 'original', jumpKey: 'original' },
      ];
      for (const t of gTargets) {
        const btn = el('button', {
          className: `hub-jump-btn${t.primary ? ' is-primary' : t.jumpKey === 'original' ? ' is-original' : ''}`,
          text: t.label,
          attrs: { type: 'button', 'data-hub-jump': `${mat.id}:${t.jumpKey}` },
        });
        btn.addEventListener('click', () =>
          this.store.jumpToMaterial(mat.id, {
            anchor: t.anchor,
            readerMode: t.readerMode,
            originalViewMode: t.originalViewMode,
            originalSearchQuery: q || undefined,
          })
        );
        jumps.appendChild(btn);
      }
    }

    card.appendChild(jumps);
    return card;
  }

  private renderTreeBody(
    host: HTMLElement,
    lang: LangMode,
    allMaterials: readonly MaterialRecord[],
    searchRes: HubDirectorySearchResult
  ): void {
    clearEl(host);
    const q = this.directoryQuery.trim();

    // Calculate visible node count
    const visibleCourseKps = searchRes.active
      ? KNOWLEDGE_POINTS.filter((k) => searchRes.course.kpIds.includes(k.id))
      : KNOWLEDGE_POINTS;

    const policyDocs = allMaterials.filter((m) => m.docType === 'policy');
    const userDocs = allMaterials.filter((m) => m.id !== BUILTIN_POLICY_GUIDE_ID);

    let totalPolicyNodes = 0;
    for (const pDoc of policyDocs) {
      const clauses = pDoc.analysis.policy?.clauses ?? [];
      if (searchRes.active) {
        const mm = searchRes.materials[pDoc.id];
        if (!mm?.matched) continue;
        totalPolicyNodes += mm.matchedClauseIds.length > 0 ? mm.matchedClauseIds.length : 1;
      } else {
        totalPolicyNodes += clauses.length;
      }
    }

    let totalImportedNodes = 0;
    for (const uDoc of userDocs) {
      if (searchRes.active && !searchRes.materials[uDoc.id]?.matched) continue;
      totalImportedNodes += Math.max(1, uDoc.analysis.outline.length);
    }

    const activeNodeTotal =
      (this.treeScope === 'all' || this.treeScope === 'course' ? visibleCourseKps.length : 0) +
      (this.treeScope === 'all' || this.treeScope === 'policy' ? totalPolicyNodes : 0) +
      (this.treeScope === 'all' || this.treeScope === 'imported' ? totalImportedNodes : 0);

    if (this.treeCountBadgeEl) {
      this.treeCountBadgeEl.textContent = searchRes.active
        ? pickUiText(lang, `${activeNodeTotal} 命中节点`, `${activeNodeTotal} matches`)
        : pickUiText(lang, `${activeNodeTotal} 目录节点`, `${activeNodeTotal} nodes`);
    }

    if (!this.showFullTree) {
      return;
    }

    const columns: HTMLElement[] = [];

    // Branch 1: Built-in Course Modules & KPs
    if (this.treeScope === 'all' || this.treeScope === 'course') {
      const matchedMods = searchRes.active
        ? MODULES.filter((m) => searchRes.course.moduleIds.includes(m.id))
        : MODULES;

      if (!searchRes.active || matchedMods.length > 0 || searchRes.course.matched) {
        const courseCol = el('div', { className: 'hub-tree-panel' });
        const colHead = el('div', { className: 'hub-tree-panel-head' });
        colHead.appendChild(el('span', { className: 'hub-dot dot-course' }));
        colHead.appendChild(
          el('h4', {
            className: 'hub-tree-panel-title',
            text: pickUiText(lang, '学科复习 · 金融衍生品', 'Course · Derivatives'),
          })
        );
        colHead.appendChild(
          el('span', {
            className: 'hub-tree-panel-badge mono',
            text: `${visibleCourseKps.length}`,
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
            attrs: { type: 'button', 'aria-label': isCollapsed ? 'Expand' : 'Collapse' },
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
    if (this.treeScope === 'all' || this.treeScope === 'policy') {
      const visiblePolicies = searchRes.active
        ? policyDocs.filter((p) => searchRes.materials[p.id]?.matched)
        : policyDocs;

      if (!searchRes.active || visiblePolicies.length > 0) {
        const policyCol = el('div', { className: 'hub-tree-panel' });
        const colHead = el('div', { className: 'hub-tree-panel-head' });
        colHead.appendChild(el('span', { className: 'hub-dot dot-policy' }));
        colHead.appendChild(
          el('h4', {
            className: 'hub-tree-panel-title',
            text: pickUiText(lang, '规章制度 · 关键条款', 'Policies · Key Clauses'),
          })
        );
        colHead.appendChild(
          el('span', {
            className: 'hub-tree-panel-badge mono',
            text: `${totalPolicyNodes}`,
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
            attrs: { type: 'button', 'aria-label': isCollapsed ? 'Expand' : 'Collapse' },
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
              anchor: 'policy-redlines',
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
      const visibleUserDocs = searchRes.active
        ? userDocs.filter((u) => searchRes.materials[u.id]?.matched)
        : userDocs;

      if (!searchRes.active || visibleUserDocs.length > 0) {
        const userCol = el('div', { className: 'hub-tree-panel' });
        const colHead = el('div', { className: 'hub-tree-panel-head' });
        colHead.appendChild(el('span', { className: 'hub-dot dot-general' }));
        colHead.appendChild(
          el('h4', {
            className: 'hub-tree-panel-title',
            text: pickUiText(lang, '已导入与扩展文档', 'Imported & Cloud Library'),
          })
        );
        colHead.appendChild(
          el('span', {
            className: 'hub-tree-panel-badge mono',
            text: `${visibleUserDocs.length}`,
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
                '尚未导入自定义课件或规章。支持 .findeck.json 知识包及 .pdf / .docx / .md / .html 原件，导入后自动编入目录树并支持原格式打开。',
                'No custom documents yet. Import .findeck.json packs or .pdf / .docx / .md / .html files to index them here.'
              ),
            })
          );
          const quickImport = el('button', {
            className: 'btn btn-sm btn-quant',
            text: pickUiText(lang, '+ 立即导入文档', '+ Import Document'),
            attrs: { type: 'button' },
          });
          quickImport.addEventListener('click', () => this.store.openMaterialUploader());
          emptyBox.appendChild(quickImport);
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
                uDoc.format === 'md' || uDoc.format === 'docx' || uDoc.format === 'json';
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
      const emptyTree = el('div', { className: 'hub-tree-empty-global' });
      emptyTree.appendChild(
        el('span', {
          className: 'search-hit-meta',
          text: pickUiText(
            lang,
            `当前目录树未匹配到「${q}」相关节点，可点击清空搜索恢复完整目录。`,
            `No directory tree nodes match "${q}".`
          ),
        })
      );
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
