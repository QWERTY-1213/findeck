import { isChineseDominantMaterial } from '../../../core/catalog';
import {
  buildMaterialsDirectoryTree,
  type MaterialsDirectoryTree,
  type MaterialsDirFileEntry,
  type MaterialsDirFolder,
  type MaterialsDirSortMode,
} from '../../../core/materialsDirectory';
import type { MaterialRecord } from '../../../data/materialsTypes';
import type { LangMode } from '../../../data/types';
import {
  appendHighlightedText,
  clearEl,
  createChevronSvg,
  createSearchIconSvg,
  el,
  formatBytes,
  pickLangText,
  pickUiText,
  svgEl,
} from '../../dom';
import type { MaterialsViewHost } from './shared';

const HYDRATE_CONCURRENCY = 3;
const HYDRATE_PROGRESS_BATCH = 6;

function createFolderIconSvg(open: boolean): SVGSVGElement {
  const svg = svgEl('svg', {
    class: `dir-folder-icon${open ? ' is-open' : ''}`,
    viewBox: '0 0 18 18',
    width: 15,
    height: 15,
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': 1.5,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  });
  if (open) {
    svg.appendChild(
      svgEl('path', {
        d: 'M2.2 5.2A1.4 1.4 0 0 1 3.6 3.8h3.4l1.5 1.5h5.9a1.4 1.4 0 0 1 1.4 1.4v1H3.6L2.2 14V5.2Z',
      })
    );
    svg.appendChild(
      svgEl('path', {
        d: 'M2.2 14l1.6-6.2h12.2l-1.5 5.4a1.3 1.3 0 0 1-1.25.95H2.2Z',
      })
    );
  } else {
    svg.appendChild(
      svgEl('path', {
        d: 'M2.2 5.2A1.4 1.4 0 0 1 3.6 3.8h3.4l1.5 1.5h5.9a1.4 1.4 0 0 1 1.4 1.4v6.1a1.4 1.4 0 0 1-1.4 1.4H3.6a1.4 1.4 0 0 1-1.4-1.4V5.2Z',
      })
    );
  }
  return svg;
}

function createDownloadIconSvg(): SVGSVGElement {
  const svg = svgEl('svg', {
    class: 'dir-dl-icon',
    viewBox: '0 0 16 16',
    width: 13,
    height: 13,
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': 1.6,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  });
  svg.appendChild(svgEl('path', { d: 'M8 2.5v7.5' }));
  svg.appendChild(svgEl('polyline', { points: '5 7.2 8 10.2 11 7.2' }));
  svg.appendChild(svgEl('path', { d: 'M3 13h10' }));
  return svg;
}

function isFolderExpanded(
  ctx: MaterialsViewHost,
  folder: MaterialsDirFolder,
  activeSearch: boolean
): boolean {
  if (activeSearch) {
    return !ctx.dirSearchCollapsedFolders.has(folder.key);
  }
  if (ctx.dirExpandedFolders.has(folder.key)) return true;
  if (ctx.dirCollapsedFolders.has(folder.key)) return false;
  return folder.containsSelected;
}

function collectAllFolderKeys(tree: MaterialsDirectoryTree): string[] {
  const keys: string[] = [];
  for (const sec of tree.sections) {
    for (const f of sec.folders) {
      keys.push(f.key);
    }
  }
  return keys;
}

function areAllFoldersExpanded(ctx: MaterialsViewHost, tree: MaterialsDirectoryTree): boolean {
  let hasAny = false;
  for (const sec of tree.sections) {
    for (const f of sec.folders) {
      hasAny = true;
      if (!isFolderExpanded(ctx, f, tree.activeSearch)) return false;
    }
  }
  return hasAny;
}

function applyPanelCollapseDom(ctx: MaterialsViewHost): void {
  const collapsed = ctx.dirPanelCollapsed;
  const lang = ctx.dirRenderedLang;
  if (ctx.dirPanelEl) {
    ctx.dirPanelEl.classList.toggle('is-collapsed', collapsed);
  }
  if (ctx.dirTreeHostEl) {
    ctx.dirTreeHostEl.hidden = collapsed;
  }
  if (ctx.dirCollapsedBarEl) {
    ctx.dirCollapsedBarEl.hidden = !collapsed;
  }
  if (ctx.dirPanelToggleBtnEl) {
    ctx.dirPanelToggleBtnEl.textContent = collapsed
      ? pickUiText(lang, '展开目录', 'Show Folders')
      : pickUiText(lang, '收起目录', 'Hide Folders');
    ctx.dirPanelToggleBtnEl.setAttribute('aria-expanded', String(!collapsed));
  }
}

/**
 * Lazily hydrates ALL unloaded cloud/built-in rawText in bounded concurrency-3 batches
 * when the user focuses or types in the directory search box so body-only keywords
 * inside ANY unselected document (even >16 items) become searchable. Progressively
 * refreshes the directory DOM as batches complete and discloses partial indexing if
 * any item fails to load.
 */
function ensureDirectorySearchBodyHydrated(ctx: MaterialsViewHost): void {
  if (ctx.dirHydratingSearch) return;
  const pendingIds = ctx.dirRenderedItems
    .filter(
      (m) =>
        (m.source === 'cloud' || m.source === 'builtin') &&
        !m.rawTextLoaded &&
        !ctx.dirHydrateFailedIds.has(m.id)
    )
    .map((m) => m.id);
  if (pendingIds.length === 0) return;

  const seq = ++ctx.dirHydrateSeq;
  ctx.dirHydratingSearch = true;
  updateMaterialsDirectoryTreeDom(ctx);

  const syncRenderedItemsFromStore = () => {
    const matItems = ctx.store.getMaterialsState().items;
    const byId = new Map(matItems.map((m) => [m.id, m]));
    ctx.dirRenderedItems = ctx.dirRenderedItems.map((old) => byId.get(old.id) ?? old);
  };

  let cursor = 0;
  let completed = 0;
  const worker = async () => {
    while (cursor < pendingIds.length) {
      if (seq !== ctx.dirHydrateSeq) return;
      const id = pendingIds[cursor++];
      try {
        const detail = await ctx.store.loadMaterialDetail(id);
        if (!detail) {
          ctx.dirHydrateFailedIds.add(id);
        }
      } catch {
        ctx.dirHydrateFailedIds.add(id);
      }
      if (seq !== ctx.dirHydrateSeq) return;
      completed += 1;
      if (completed % HYDRATE_PROGRESS_BATCH === 0) {
        syncRenderedItemsFromStore();
        updateMaterialsDirectoryTreeDom(ctx);
      }
    }
  };

  const workers = Array.from({ length: Math.min(HYDRATE_CONCURRENCY, pendingIds.length) }, () =>
    worker()
  );
  void Promise.all(workers).finally(() => {
    if (seq !== ctx.dirHydrateSeq) return;
    ctx.dirHydratingSearch = false;
    syncRenderedItemsFromStore();
    updateMaterialsDirectoryTreeDom(ctx);
  });
}

function renderFileRow(
  ctx: MaterialsViewHost,
  entry: MaterialsDirFileEntry,
  selectedId: string,
  query: string,
  lang: LangMode
): HTMLElement {
  const item = entry.record;
  const isSelected = item.id === selectedId;
  const isBuiltin = item.source === 'builtin';
  const isDownloading = ctx.dirDownloadingIds.has(item.id);

  const row = el('div', {
    className: `materials-dir-file-row${isSelected ? ' is-selected' : ''}`,
    attrs: { role: 'listitem' },
  });

  const mainBtn = el('button', {
    className: 'materials-dir-file-main',
    attrs: {
      type: 'button',
      'data-material-id': item.id,
      ...(isSelected ? { 'aria-current': 'true' } : {}),
    },
  });

  const topLine = el('div', { className: 'materials-dir-file-top' });
  topLine.appendChild(el('span', { className: `hub-dot dot-${item.docType}` }));

  const titleWrap = el('div', { className: 'materials-dir-file-title-wrap' });
  const titleSpan = el('span', { className: 'materials-dir-file-title' });
  const localizedTitle =
    item.source === 'builtin'
      ? pickLangText(lang, item.title, ctx.store.getPairedPolicyGuideEn().title)
      : item.analysis.i18nEn?.title
        ? pickLangText(lang, item.title, item.analysis.i18nEn.title)
        : item.title;
  appendHighlightedText(titleSpan, localizedTitle, query);
  titleWrap.appendChild(titleSpan);

  if (item.visibility === 'private') {
    titleWrap.appendChild(
      el('span', {
        className: 'vis-badge vis-private',
        text: pickUiText(lang, '私密', 'Private'),
      })
    );
  }
  const hasFullI18nPack =
    Boolean(item.analysis.i18nEn) && item.analysis.i18nEn?.engine !== 'static-pack';
  if (lang === 'en' && !isBuiltin && !hasFullI18nPack && isChineseDominantMaterial(item)) {
    titleWrap.appendChild(
      el('span', {
        className: 'vis-badge dir-zh-badge',
        text: 'ZH',
        attrs: {
          'data-source-lang': 'zh',
          title: 'Original content is in Chinese',
        },
      })
    );
  }
  topLine.appendChild(titleWrap);
  mainBtn.appendChild(topLine);

  const metaLine = el('div', { className: 'materials-dir-file-meta' });
  const fileNameSpan = el('span', { className: 'materials-dir-file-name mono' });
  appendHighlightedText(fileNameSpan, item.fileName, query);
  metaLine.appendChild(fileNameSpan);
  metaLine.appendChild(
    el('span', {
      className: 'material-switcher-fmt mono',
      text: isBuiltin ? 'MD' : item.format.toUpperCase(),
    })
  );
  if (!isBuiltin && item.sizeBytes > 0) {
    metaLine.appendChild(
      el('span', {
        className: 'materials-dir-file-size mono',
        text: formatBytes(item.sizeBytes),
      })
    );
  }
  mainBtn.appendChild(metaLine);

  mainBtn.addEventListener('click', () => {
    ctx.dirCollapsedFolders.delete(entry.folderKey);
    ctx.store.selectMaterial(item.id);
  });

  const leftCol = el('div', { className: 'materials-dir-file-left' });
  leftCol.appendChild(mainBtn);

  if (query.trim() && entry.hits.length > 0) {
    const hitsWrap = el('div', { className: 'materials-dir-hits' });
    for (const hit of entry.hits) {
      const chip = el('button', {
        className: 'materials-dir-hit-chip',
        attrs: {
          type: 'button',
          'data-dir-hit-kind': hit.kind,
        },
      });
      chip.appendChild(el('span', { className: 'materials-dir-hit-label', text: hit.label }));
      const txtSpan = el('span', { className: 'materials-dir-hit-text' });
      appendHighlightedText(txtSpan, hit.text, query);
      chip.appendChild(txtSpan);
      chip.addEventListener('click', (e) => {
        e.stopPropagation();
        ctx.dirCollapsedFolders.delete(entry.folderKey);
        ctx.store.jumpToMaterial(item.id, {
          anchor: hit.anchor,
          readerMode: window.innerWidth >= 1180 ? 'split' : 'analysis',
          originalSearchQuery: hit.kind === 'body' ? query.trim() : undefined,
        });
      });
      hitsWrap.appendChild(chip);
    }
    leftCol.appendChild(hitsWrap);
  }

  row.appendChild(leftCol);

  const actions = el('div', { className: 'materials-dir-file-actions' });
  if (isSelected) {
    actions.appendChild(
      el('span', {
        className: 'materials-dir-viewing-tag',
        text: pickUiText(lang, '当前', 'Open'),
      })
    );
  }

  const dlBtn = el('button', {
    className: 'btn btn-xs materials-dir-dl-btn',
    attrs: {
      type: 'button',
      'data-action': 'dir-download-material',
      'data-download-id': item.id,
      title: isBuiltin
        ? pickUiText(lang, '导出此文档原文', 'Export original text')
        : pickUiText(lang, `直接下载 ${item.fileName}`, `Download ${item.fileName}`),
      ...(isDownloading ? { disabled: 'true' } : {}),
    },
  });
  dlBtn.appendChild(createDownloadIconSvg());
  dlBtn.appendChild(
    el('span', {
      text: isDownloading
        ? pickUiText(lang, '下载中…', 'Saving…')
        : isBuiltin
          ? pickUiText(lang, '导出', 'Export')
          : pickUiText(lang, '下载', 'Download'),
    })
  );
  dlBtn.addEventListener('click', async (e) => {
    e.stopPropagation();
    if (ctx.dirDownloadingIds.has(item.id)) return;
    ctx.dirDownloadingIds.add(item.id);
    updateMaterialsDirectoryTreeDom(ctx);
    try {
      await ctx.triggerDownload(item);
    } finally {
      ctx.dirDownloadingIds.delete(item.id);
      updateMaterialsDirectoryTreeDom(ctx);
    }
  });
  actions.appendChild(dlBtn);
  row.appendChild(actions);

  return row;
}

function renderFolderBlock(
  ctx: MaterialsViewHost,
  folder: MaterialsDirFolder,
  activeSearch: boolean,
  selectedId: string,
  query: string,
  lang: LangMode
): HTMLElement {
  const expanded = isFolderExpanded(ctx, folder, activeSearch);
  const block = el('div', {
    className: `materials-dir-folder${expanded ? ' is-open' : ''}${folder.containsSelected ? ' has-selected' : ''}`,
    attrs: {
      'data-dir-folder': folder.key,
      'data-dir-section': folder.section,
    },
  });

  const headBtn = el('button', {
    className: 'materials-dir-folder-head',
    attrs: {
      type: 'button',
      'aria-expanded': String(expanded),
      'data-action': 'toggle-dir-folder',
      'data-folder-key': folder.key,
    },
  });

  const headLeft = el('span', { className: 'materials-dir-folder-left' });
  headLeft.appendChild(createChevronSvg(expanded));
  headLeft.appendChild(createFolderIconSvg(expanded));

  const nameSpan = el('span', { className: 'materials-dir-folder-name' });
  if (query.trim()) {
    appendHighlightedText(nameSpan, folder.label, query);
  } else {
    nameSpan.textContent = folder.label;
  }
  headLeft.appendChild(nameSpan);

  headLeft.appendChild(
    el('span', {
      className: 'materials-dir-folder-count mono',
      text: pickUiText(lang, `${folder.items.length} 份`, `${folder.items.length}`),
    })
  );
  headBtn.appendChild(headLeft);

  const headRight = el('span', { className: 'materials-dir-folder-meta mono' });
  if (folder.formats.length > 0) {
    headRight.appendChild(
      el('span', {
        className: 'materials-dir-folder-fmts',
        text: folder.formats.map((f) => f.toUpperCase()).join(' · '),
      })
    );
  }
  if (folder.totalSizeBytes > 0) {
    headRight.appendChild(
      el('span', {
        className: 'materials-dir-folder-size',
        text: formatBytes(folder.totalSizeBytes),
      })
    );
  }
  headBtn.appendChild(headRight);

  headBtn.addEventListener('click', () => {
    if (activeSearch) {
      if (ctx.dirSearchCollapsedFolders.has(folder.key)) {
        ctx.dirSearchCollapsedFolders.delete(folder.key);
      } else {
        ctx.dirSearchCollapsedFolders.add(folder.key);
      }
    } else if (expanded) {
      ctx.dirExpandedFolders.delete(folder.key);
      ctx.dirCollapsedFolders.add(folder.key);
    } else {
      ctx.dirCollapsedFolders.delete(folder.key);
      ctx.dirExpandedFolders.add(folder.key);
    }
    updateMaterialsDirectoryTreeDom(ctx);
  });

  block.appendChild(headBtn);

  if (expanded) {
    const list = el('div', {
      className: 'materials-dir-file-list',
      attrs: { role: 'list', 'aria-label': folder.label },
    });
    for (const entry of folder.items) {
      list.appendChild(renderFileRow(ctx, entry, selectedId, query, lang));
    }
    block.appendChild(list);
  }

  return block;
}

/**
 * Incrementally updates ONLY the directory tree body + count + toggle button
 * without tearing down the search `<input>`, preserving IME composition & focus.
 */
export function updateMaterialsDirectoryTreeDom(ctx: MaterialsViewHost): void {
  const host = ctx.dirTreeHostEl;
  const lang = ctx.dirRenderedLang;
  const items = ctx.dirRenderedItems;
  const selectedId = ctx.dirRenderedSelectedId;
  const query = ctx.dirQuery;

  const tree = buildMaterialsDirectoryTree(items, {
    query,
    lang,
    selectedId,
    sortMode: ctx.dirSortMode,
  });

  if (tree.normalizedQuery !== ctx.dirLastNormalizedQuery) {
    ctx.dirLastNormalizedQuery = tree.normalizedQuery;
    ctx.dirSearchCollapsedFolders.clear();
  }

  if (ctx.dirClearBtnEl) {
    ctx.dirClearBtnEl.hidden = query.length === 0;
  }

  if (ctx.dirCountEl) {
    const failedVisibleCount = items.filter((m) => ctx.dirHydrateFailedIds.has(m.id)).length;
    const indexingSuffix = ctx.dirHydratingSearch
      ? pickUiText(lang, ' · 载入全文…', ' · indexing…')
      : tree.activeSearch && (failedVisibleCount > 0 || tree.unloadedBodyCount > 0)
        ? pickUiText(
            lang,
            ` · ${Math.max(failedVisibleCount, tree.unloadedBodyCount)} 份正文未载入`,
            ` · ${Math.max(failedVisibleCount, tree.unloadedBodyCount)} bodies unloaded`
          )
        : '';
    if (tree.activeSearch) {
      ctx.dirCountEl.textContent =
        pickUiText(
          lang,
          `找到 ${tree.matchedFiles} 份 · ${tree.totalFolders} 目录`,
          `${tree.matchedFiles} files · ${tree.totalFolders} folders`
        ) + indexingSuffix;
      ctx.dirCountEl.className = `materials-dir-count mono${tree.matchedFiles === 0 ? ' is-empty' : ' is-hit'}`;
    } else {
      ctx.dirCountEl.textContent =
        pickUiText(
          lang,
          `共 ${tree.totalInputFiles} 份 · ${tree.totalFolders} 目录`,
          `${tree.totalInputFiles} files · ${tree.totalFolders} folders`
        ) + indexingSuffix;
      ctx.dirCountEl.className = 'materials-dir-count mono';
    }
  }

  if (ctx.dirToggleAllBtnEl) {
    const allOpen = areAllFoldersExpanded(ctx, tree);
    ctx.dirToggleAllBtnEl.textContent = allOpen
      ? pickUiText(lang, '全部收起', 'Collapse All')
      : pickUiText(lang, '展开全部', 'Expand All');
    ctx.dirToggleAllBtnEl.disabled = tree.totalFolders === 0;
  }

  if (!host) return;
  clearEl(host);

  if (tree.matchedFiles === 0) {
    const empty = el('div', { className: 'materials-dir-no-match' });
    empty.appendChild(
      el('span', {
        text: pickUiText(
          lang,
          `未找到包含「${query.trim()}」的目录、文件名或文档细节。`,
          `No folders, filenames, or document details match "${query.trim()}".`
        ),
      })
    );
    const clearBtn = el('button', {
      className: 'btn btn-xs',
      text: pickUiText(lang, '清空检索', 'Clear Search'),
      attrs: { type: 'button', 'data-action': 'reset-dir-search' },
    });
    clearBtn.addEventListener('click', () => {
      ctx.dirQuery = '';
      const input = ctx.lastContainer?.querySelector<HTMLInputElement>(
        'input[data-search="materials-directory"]'
      );
      if (input) {
        input.value = '';
        input.focus();
      }
      updateMaterialsDirectoryTreeDom(ctx);
    });
    empty.appendChild(clearBtn);
    host.appendChild(empty);
    return;
  }

  const showSectionHead = tree.sections.length > 1 || tree.activeSearch;
  for (const sec of tree.sections) {
    const secWrap = el('div', {
      className: 'materials-dir-section',
      attrs: { 'data-dir-section-block': sec.section },
    });
    if (showSectionHead) {
      const secHead = el('div', { className: 'materials-dir-section-head' });
      secHead.appendChild(el('span', { className: 'materials-dir-section-label', text: sec.label }));
      secHead.appendChild(
        el('span', {
          className: 'materials-dir-section-count mono',
          text: pickUiText(lang, `${sec.totalFiles} 份`, `${sec.totalFiles}`),
        })
      );
      secWrap.appendChild(secHead);
    }

    const folderGrid = el('div', { className: 'materials-dir-folder-list' });
    for (const folder of sec.folders) {
      folderGrid.appendChild(
        renderFolderBlock(ctx, folder, tree.activeSearch, selectedId, query, lang)
      );
    }
    secWrap.appendChild(folderGrid);
    host.appendChild(secWrap);
  }
}

export function renderMaterialsDirectoryPanel(
  ctx: MaterialsViewHost,
  lang: LangMode,
  items: readonly MaterialRecord[],
  selectedId: string
): HTMLElement {
  ctx.dirRenderedItems = items;
  ctx.dirRenderedSelectedId = selectedId;
  ctx.dirRenderedLang = lang;

  const panel = el('section', {
    className: `card materials-dir-panel${ctx.dirPanelCollapsed ? ' is-collapsed' : ''}`,
    attrs: {
      role: 'region',
      'data-materials-directory': 'panel',
      'aria-label': pickUiText(lang, '资料目录与检索', 'Document Directory & Search'),
    },
  });

  const toolbar = el('div', { className: 'materials-dir-toolbar' });

  const searchWrap = el('div', { className: 'materials-dir-search-field' });
  searchWrap.appendChild(createSearchIconSvg('materials-dir-search-icon'));
  const searchInput = el('input', {
    className: 'materials-dir-search-input',
    attrs: {
      type: 'search',
      value: ctx.dirQuery,
      'data-search': 'materials-directory',
      autocomplete: 'off',
      spellcheck: 'false',
      placeholder: pickUiText(
        lang,
        '搜目录、科目、文件名或正文…',
        'Search folders, files, or content…'
      ),
      'aria-label': pickUiText(lang, '检索资料目录与文件细节', 'Search directory and file details'),
    },
  }) as HTMLInputElement;

  const clearBtn = el('button', {
    className: 'materials-dir-search-clear',
    text: '×',
    attrs: {
      type: 'button',
      'data-action': 'clear-dir-search',
      'aria-label': pickUiText(lang, '清空检索', 'Clear search'),
    },
  }) as HTMLButtonElement;
  clearBtn.hidden = ctx.dirQuery.length === 0;
  clearBtn.addEventListener('click', () => {
    ctx.dirQuery = '';
    searchInput.value = '';
    ctx.clearDirDebounce();
    if (ctx.dirPanelCollapsed) {
      ctx.dirPanelCollapsed = false;
      applyPanelCollapseDom(ctx);
    }
    updateMaterialsDirectoryTreeDom(ctx);
    searchInput.focus();
  });

  let isComposing = false;
  const scheduleTreeUpdate = () => {
    if (ctx.dirPanelCollapsed && ctx.dirQuery.trim()) {
      ctx.dirPanelCollapsed = false;
      applyPanelCollapseDom(ctx);
    }
    ctx.clearDirDebounce();
    ctx.dirDebounceTimer = window.setTimeout(() => {
      ctx.dirDebounceTimer = null;
      updateMaterialsDirectoryTreeDom(ctx);
    }, 45);
  };

  const expandIfCollapsed = () => {
    ensureDirectorySearchBodyHydrated(ctx);
    if (ctx.dirPanelCollapsed) {
      ctx.dirPanelCollapsed = false;
      applyPanelCollapseDom(ctx);
    }
  };
  searchInput.addEventListener('focus', expandIfCollapsed);
  searchInput.addEventListener('click', expandIfCollapsed);
  searchInput.addEventListener('compositionstart', () => {
    isComposing = true;
  });
  searchInput.addEventListener('compositionend', () => {
    isComposing = false;
    ctx.dirQuery = searchInput.value;
    clearBtn.hidden = ctx.dirQuery.length === 0;
    if (ctx.dirQuery.trim()) {
      ensureDirectorySearchBodyHydrated(ctx);
    }
    scheduleTreeUpdate();
  });
  searchInput.addEventListener('input', () => {
    ctx.dirQuery = searchInput.value;
    clearBtn.hidden = ctx.dirQuery.length === 0;
    if (isComposing) return;
    if (ctx.dirQuery.trim()) {
      ensureDirectorySearchBodyHydrated(ctx);
    }
    scheduleTreeUpdate();
  });

  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      if (ctx.dirQuery) {
        ctx.dirQuery = '';
        searchInput.value = '';
        ctx.clearDirDebounce();
        updateMaterialsDirectoryTreeDom(ctx);
      } else {
        searchInput.blur();
      }
    }
  });

  searchWrap.appendChild(searchInput);
  searchWrap.appendChild(clearBtn);
  toolbar.appendChild(searchWrap);

  const controls = el('div', { className: 'materials-dir-controls' });
  const primaryControls = el('div', { className: 'materials-dir-controls-primary' });

  const countEl = el('span', { className: 'materials-dir-count mono' });
  primaryControls.appendChild(countEl);

  const sortSeg = el('div', {
    className: 'segmented segmented-compact materials-dir-sort',
    attrs: { role: 'group', 'aria-label': pickUiText(lang, '目录排序', 'Sort files') },
  });
  const sortOptions: Array<{ key: MaterialsDirSortMode; zh: string; en: string }> = [
    { key: 'order', zh: '序号', en: 'Order' },
    { key: 'updated', zh: '最新', en: 'Recent' },
    { key: 'title', zh: '名称', en: 'Name' },
  ];
  for (const sOpt of sortOptions) {
    const sBtn = el('button', {
      className: `seg-btn${ctx.dirSortMode === sOpt.key ? ' active' : ''}`,
      text: pickUiText(lang, sOpt.zh, sOpt.en),
      attrs: { type: 'button', 'data-dir-sort': sOpt.key },
    });
    sBtn.addEventListener('click', () => {
      if (ctx.dirSortMode === sOpt.key) return;
      ctx.dirSortMode = sOpt.key;
      sortSeg.querySelectorAll<HTMLButtonElement>('.seg-btn').forEach((b) => {
        b.classList.toggle('active', b.getAttribute('data-dir-sort') === sOpt.key);
      });
      updateMaterialsDirectoryTreeDom(ctx);
    });
    sortSeg.appendChild(sBtn);
  }
  primaryControls.appendChild(sortSeg);
  controls.appendChild(primaryControls);

  const secondaryControls = el('div', { className: 'materials-dir-controls-secondary' });
  const toggleAllBtn = el('button', {
    className: 'btn btn-xs',
    attrs: { type: 'button', 'data-action': 'toggle-all-dir-folders' },
  }) as HTMLButtonElement;
  toggleAllBtn.addEventListener('click', () => {
    const tree = buildMaterialsDirectoryTree(ctx.dirRenderedItems, {
      query: ctx.dirQuery,
      lang: ctx.dirRenderedLang,
      selectedId: ctx.dirRenderedSelectedId,
      sortMode: ctx.dirSortMode,
    });
    const allKeys = collectAllFolderKeys(tree);
    const allOpen = areAllFoldersExpanded(ctx, tree);
    if (tree.activeSearch) {
      if (allOpen) {
        for (const k of allKeys) ctx.dirSearchCollapsedFolders.add(k);
      } else {
        ctx.dirSearchCollapsedFolders.clear();
      }
    } else if (allOpen) {
      ctx.dirExpandedFolders.clear();
      for (const k of allKeys) ctx.dirCollapsedFolders.add(k);
    } else {
      ctx.dirCollapsedFolders.clear();
      for (const k of allKeys) ctx.dirExpandedFolders.add(k);
    }
    if (ctx.dirPanelCollapsed) {
      ctx.dirPanelCollapsed = false;
      applyPanelCollapseDom(ctx);
    }
    updateMaterialsDirectoryTreeDom(ctx);
  });
  secondaryControls.appendChild(toggleAllBtn);

  const collapsePanelBtn = el('button', {
    className: 'btn btn-xs',
    text: ctx.dirPanelCollapsed
      ? pickUiText(lang, '展开目录', 'Show Folders')
      : pickUiText(lang, '收起目录', 'Hide Folders'),
    attrs: {
      type: 'button',
      'data-action': 'toggle-dir-panel',
      'aria-expanded': String(!ctx.dirPanelCollapsed),
    },
  }) as HTMLButtonElement;
  collapsePanelBtn.addEventListener('click', () => {
    ctx.dirPanelCollapsed = !ctx.dirPanelCollapsed;
    applyPanelCollapseDom(ctx);
  });
  secondaryControls.appendChild(collapsePanelBtn);
  controls.appendChild(secondaryControls);

  toolbar.appendChild(controls);
  panel.appendChild(toolbar);

  const selectedItem = items.find((m) => m.id === selectedId) ?? items[0];
  const collapsedBar = el('div', { className: 'materials-dir-collapsed-bar' });
  collapsedBar.hidden = !ctx.dirPanelCollapsed;
  if (selectedItem) {
    collapsedBar.appendChild(
      el('span', {
        className: 'materials-dir-collapsed-text',
        text: pickUiText(
          lang,
          `当前打开：${selectedItem.title}（点击「展开目录」或点搜索框可切换/直接下载其他文件）`,
          `Viewing: ${selectedItem.title} (click "Show Folders" or focus search to switch or download files)`
        ),
      })
    );
  }
  panel.appendChild(collapsedBar);

  const treeHost = el('div', {
    className: 'materials-dir-tree',
    attrs: {
      'aria-label': pickUiText(lang, '按科目分组的文件目录', 'Grouped Document Directory'),
    },
  });
  treeHost.hidden = ctx.dirPanelCollapsed;
  panel.appendChild(treeHost);

  ctx.dirPanelEl = panel;
  ctx.dirTreeHostEl = treeHost;
  ctx.dirCollapsedBarEl = collapsedBar;
  ctx.dirPanelToggleBtnEl = collapsePanelBtn;
  ctx.dirCountEl = countEl;
  ctx.dirClearBtnEl = clearBtn;
  ctx.dirToggleAllBtnEl = toggleAllBtn;

  updateMaterialsDirectoryTreeDom(ctx);
  return panel;
}
