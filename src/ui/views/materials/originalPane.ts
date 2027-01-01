import { renderSafeMarkdown } from '../../../core/markdown';
import { formatPrettyJson, highlightSafeHtml } from '../../../core/originalHtmlView';
import { findTextMatches } from '../../../core/textHighlight';
import { type MaterialRecord, SANDBOX_HTML_CSP } from '../../../data/materialsTypes';
import type { LangMode } from '../../../data/types';
import {
  appendHighlightedText,
  clearEl,
  createSearchIconSvg,
  el,
  pickUiText,
} from '../../dom';
import type { OriginalViewMode } from '../../store';
import { renderPolicyClausesPane } from '../PolicyPanels';
import type { MaterialsViewHost } from './shared';

export function renderFullscreenOriginalModal(ctx: MaterialsViewHost, lang: LangMode, record: MaterialRecord): HTMLElement {
    const backdrop = el('div', {
      className: 'orig-modal-backdrop',
      attrs: {
        'data-modal': 'fullscreen-original',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': `${pickUiText(lang, '全屏原文件阅读器', 'Fullscreen Original Reader')} · ${record.title}`,
        tabindex: '-1',
      },
    });
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) {
        ctx.clearHtmlDebounce();
        ctx.fullscreenOriginal = false;
        ctx.focusModalOnOpen = false;
        ctx.restoreFocusAfterModal = true;
        ctx.detachFullscreenEsc();
        ctx.rerender();
      }
    });
    backdrop.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab') return;
      const focusables = Array.from(
        backdrop.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], summary, input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter((elNode) => !elNode.hidden && elNode.offsetParent !== null);
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey) {
        if (document.activeElement === first || !backdrop.contains(document.activeElement)) {
          e.preventDefault();
          last.focus();
        }
      } else if (document.activeElement === last || !backdrop.contains(document.activeElement)) {
        e.preventDefault();
        first.focus();
      }
    });

    const dialog = el('div', { className: 'orig-modal-dialog' });
    dialog.appendChild(ctx.renderOriginalPane(lang, record, true));
    backdrop.appendChild(dialog);
    return backdrop;
  }


export function renderOriginalPane(ctx: MaterialsViewHost, 
    lang: LangMode,
    record: MaterialRecord,
    isFullscreen: boolean
  ): HTMLElement {
    const pane = el('section', {
      className: `card materials-pane orig-pane${isFullscreen ? ' orig-pane-fullscreen' : ''}`,
      attrs: { 'data-pane': 'original', 'data-format': record.format },
    });

    const hasStructuredClauses =
      record.docType === 'policy' &&
      Boolean(record.analysis.policy?.clauses && record.analysis.policy.clauses.length > 0);
    const activeView = ctx.getEffectiveOriginalViewMode(record);
    const formatUpper = record.source === 'builtin' ? 'MD' : record.format.toUpperCase();

    // Row 1: Title + View Switcher + Direct Open Original Format + Fullscreen
    const topBar = el('div', { className: 'orig-pane-head' });
    const titleBox = el('div', { className: 'orig-pane-title-wrap' });
    titleBox.appendChild(
      el('span', {
        className: 'callout-label',
        text: isFullscreen
          ? `${pickUiText(lang, '全屏原文件阅读器', 'FULLSCREEN ORIGINAL')} · ${record.title}`
          : `${pickUiText(lang, '原文件与原文对照', 'ORIGINAL FILE')} · ${formatUpper}`,
      })
    );
    titleBox.appendChild(
      el('span', {
        className: 'search-hit-meta mono orig-filename-meta',
        text: record.fileName,
      })
    );
    topBar.appendChild(titleBox);

    const actions = el('div', { className: 'orig-pane-actions' });

    // View mode switcher: Original Format | Anchored Clauses (if policy) | Raw Source
    const viewSeg = el('div', {
      className: 'segmented',
      attrs: { role: 'group', 'aria-label': 'Original view mode' },
    });
    const viewChoices: Array<{ key: OriginalViewMode; label: string; show: boolean }> = [
      {
        key: 'original',
        label: pickUiText(lang, `原格式 (${formatUpper})`, `Original (${formatUpper})`),
        show: true,
      },
      {
        key: 'clauses',
        label: pickUiText(lang, '结构条款', 'Clauses'),
        show: hasStructuredClauses,
      },
      {
        key: 'source',
        label: pickUiText(lang, '纯文本', 'Source'),
        show: true,
      },
    ];
    for (const vc of viewChoices.filter((x) => x.show)) {
      const b = el('button', {
        className: `seg-btn${activeView === vc.key ? ' active' : ''}`,
        text: vc.label,
        attrs: { type: 'button', 'data-orig-view': vc.key },
      });
      b.addEventListener('click', () => {
        ctx.clearHtmlDebounce();
        ctx.originalViewMode = vc.key;
        ctx.originalViewUserChosen = true;
        ctx.originalSearchActiveIdx = 0;
        ctx.rerender();
      });
      viewSeg.appendChild(b);
    }
    actions.appendChild(viewSeg);

    // Direct open original format (native PDF link when ready, synced live with search query)
    ctx.origOpenLinkEl = null;
    if (record.format === 'pdf' && ctx.loadedPreviewForId === record.id && ctx.activeBlobUrl) {
      const pdfHref = ctx.originalSearchQuery.trim()
        ? `${ctx.activeBlobUrl}#search=${encodeURIComponent(ctx.originalSearchQuery.trim())}`
        : ctx.activeBlobUrl;
      const openLink = el('a', {
        className: 'btn btn-sm btn-primary',
        text: pickUiText(lang, '新标签开原格式 PDF ↗', 'Open Native PDF ↗'),
        attrs: {
          href: pdfHref,
          target: '_blank',
          rel: 'noopener noreferrer',
          'data-action': 'open-original-native',
        },
      }) as HTMLAnchorElement;
      openLink.addEventListener('click', () => {
        // Protect this Blob URL from revocation when user switches FinDeck tabs/documents
        ctx.promoteActiveBlobForTab();
        syncPdfOpenLinkHref(ctx, record);
      });
      ctx.origOpenLinkEl = openLink;
      actions.appendChild(openLink);
    } else {
      const openNativeBtn = el('button', {
        className: 'btn btn-sm btn-primary',
        text:
          record.format === 'html'
            ? pickUiText(lang, '安全全屏原格式', 'Safe Fullscreen HTML')
            : pickUiText(lang, `打开原格式 (${formatUpper}) ↗`, `Open ${formatUpper} ↗`),
        attrs: { type: 'button', 'data-action': 'open-original-native' },
      });
      openNativeBtn.addEventListener('click', () => {
        void ctx.openOriginalInNativeFormat(lang, record);
      });
      actions.appendChild(openNativeBtn);
    }

    const fsBtn = el('button', {
      className: 'btn btn-sm',
      text: isFullscreen
        ? pickUiText(lang, '退出全屏 ×', 'Close ×')
        : pickUiText(lang, '全屏', 'Fullscreen'),
      attrs: { type: 'button', 'data-action': 'toggle-fullscreen-original' },
    });
    fsBtn.addEventListener('click', () => {
      ctx.clearHtmlDebounce();
      if (ctx.fullscreenOriginal) {
        ctx.restoreFocusAfterModal = true;
        ctx.focusModalOnOpen = false;
      } else {
        ctx.focusModalOnOpen = true;
      }
      ctx.fullscreenOriginal = !ctx.fullscreenOriginal;
      ctx.rerender();
    });
    actions.appendChild(fsBtn);

    topBar.appendChild(actions);
    pane.appendChild(topBar);

    // Row 2: Pinned In-Document Original Search Bar (zero focus loss while typing)
    const searchBar = el('div', {
      className: 'orig-search-bar',
      attrs: { 'data-orig-search-bar': 'true' },
    });
    const searchField = el('div', { className: 'orig-search-field' });
    searchField.appendChild(createSearchIconSvg('orig-search-icon'));

    const searchInput = el('input', {
      className: 'orig-search-input',
      attrs: {
        type: 'search',
        value: ctx.originalSearchQuery,
        'data-search': 'original-doc',
        placeholder: pickUiText(
          lang,
          '在原件内搜索关键词…',
          'Search document…'
        ),
        title: pickUiText(
          lang,
          'Enter 下一处 / Shift+Enter 上一处',
          'Enter next / Shift+Enter previous'
        ),
        'aria-label': pickUiText(lang, '原文件内全文搜索', 'Search inside original file'),
      },
    }) as HTMLInputElement;

    const clearBtn = el('button', {
      className: 'orig-search-clear',
      text: '×',
      attrs: {
        type: 'button',
        'data-action': 'orig-search-clear',
        'aria-label': pickUiText(lang, '清空原文件搜索', 'Clear original search'),
      },
    }) as HTMLButtonElement;
    clearBtn.hidden = ctx.originalSearchQuery.trim().length === 0;
    ctx.origClearBtnEl = clearBtn;

    searchField.appendChild(searchInput);
    searchField.appendChild(clearBtn);
    searchBar.appendChild(searchField);

    const navCluster = el('div', { className: 'orig-search-nav' });
    const countPill = el('span', {
      className: 'orig-search-count mono',
      attrs: { 'data-orig-search-count': 'true' },
    });
    ctx.origCountEl = countPill;
    navCluster.appendChild(countPill);

    const prevBtn = el('button', {
      className: 'btn btn-sm orig-step-btn',
      text: '↑',
      attrs: {
        type: 'button',
        'data-action': 'orig-search-prev',
        title: pickUiText(lang, '上一处 (Shift+Enter)', 'Previous match'),
        'aria-label': pickUiText(lang, '上一处', 'Previous match'),
      },
    }) as HTMLButtonElement;
    ctx.origPrevBtnEl = prevBtn;

    const nextBtn = el('button', {
      className: 'btn btn-sm orig-step-btn',
      text: '↓',
      attrs: {
        type: 'button',
        'data-action': 'orig-search-next',
        title: pickUiText(lang, '下一处 (Enter)', 'Next match'),
        'aria-label': pickUiText(lang, '下一处', 'Next match'),
      },
    }) as HTMLButtonElement;
    ctx.origNextBtnEl = nextBtn;

    navCluster.appendChild(prevBtn);
    navCluster.appendChild(nextBtn);
    searchBar.appendChild(navCluster);
    pane.appendChild(searchBar);

    const bodyHost = el('div', {
      className: `orig-pane-body${isFullscreen ? ' is-fullscreen' : ''}`,
      attrs: { 'data-orig-body': 'true' },
    });
    ctx.origBodyEl = bodyHost;
    ctx.origSnippetHostEl = null;
    ctx.origFrameEl = null;
    pane.appendChild(bodyHost);

    // Wire zero-focus-loss handlers (keeps PDF/HTML iframes decoupled from keystrokes!)
    const handleSearchChange = (immediateFrameSync: boolean): void => {
      ctx.originalSearchActiveIdx = 0;
      syncPdfOpenLinkHref(ctx, record);
      if (activeView === 'original' && (record.format === 'pdf' || record.format === 'html')) {
        updateDecoupledIframeSearch(ctx, lang, record, immediateFrameSync);
      } else {
        renderOriginalBodyContent(ctx, lang, record, activeView, false);
      }
    };

    searchInput.addEventListener('input', () => {
      ctx.originalSearchQuery = searchInput.value;
      handleSearchChange(false);
    });
    searchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && ctx.originalSearchQuery.trim()) {
        e.preventDefault();
        if (activeView === 'original' && record.format === 'pdf') {
          syncPdfIframeFragment(ctx, record);
        }
        stepOriginalSearchHit(ctx, e.shiftKey ? -1 : 1);
      } else if (e.key === 'Escape' && ctx.originalSearchQuery) {
        e.preventDefault();
        ctx.originalSearchQuery = '';
        searchInput.value = '';
        handleSearchChange(true);
      }
    });
    clearBtn.addEventListener('click', () => {
      ctx.originalSearchQuery = '';
      searchInput.value = '';
      handleSearchChange(true);
      searchInput.focus();
    });
    prevBtn.addEventListener('click', () => stepOriginalSearchHit(ctx, -1));
    nextBtn.addEventListener('click', () => stepOriginalSearchHit(ctx, 1));

    // Initial body render
    renderOriginalBodyContent(ctx, lang, record, activeView, false);
    return pane;
  }


export function syncPdfOpenLinkHref(ctx: MaterialsViewHost, record: MaterialRecord): void {
    if (record.format !== 'pdf' || !ctx.origOpenLinkEl || !ctx.activeBlobUrl) return;
    const q = ctx.originalSearchQuery.trim();
    ctx.origOpenLinkEl.href = q
      ? `${ctx.activeBlobUrl}#search=${encodeURIComponent(q)}`
      : ctx.activeBlobUrl;
  }


export function syncPdfIframeFragment(ctx: MaterialsViewHost, record: MaterialRecord): void {
    if (record.format !== 'pdf' || !ctx.origFrameEl || !ctx.activeBlobUrl) return;
    const q = ctx.originalSearchQuery.trim();
    const targetSrc = q
      ? `${ctx.activeBlobUrl}#search=${encodeURIComponent(q)}`
      : ctx.activeBlobUrl;
    if (ctx.origFrameEl.src !== targetSrc) {
      ctx.origFrameEl.src = targetSrc;
    }
  }


export function updateDecoupledIframeSearch(ctx: MaterialsViewHost, 
    lang: LangMode,
    record: MaterialRecord,
    immediate: boolean
  ): void {
    const q = ctx.originalSearchQuery.trim();
    if (ctx.origSnippetHostEl) {
      clearEl(ctx.origSnippetHostEl);
      if (record.format === 'pdf') {
        const pdfSearchCorpus = [
          record.rawText,
          ...(record.analysis.policy?.clauses ?? []).map((c) => `${c.clauseNo} ${c.title} ${c.body}`),
        ]
          .filter(Boolean)
          .join('\n');
        const snipRes = renderSearchSnippetPanel(ctx, 
          lang,
          pdfSearchCorpus,
          q,
          pickUiText(
            lang,
            '点击上方「新标签开原格式 PDF」可使用阅读器页内查找',
            'Open Native PDF above to use the viewer built-in find'
          )
        );
        if (snipRes.element) ctx.origSnippetHostEl.appendChild(snipRes.element);
        ctx.originalSearchHitCount = snipRes.hitCount;
      } else if (record.format === 'html') {
        const snipRes = renderSearchSnippetPanel(ctx, 
          lang,
          record.rawText,
          q,
          pickUiText(lang, '下方沙盒页面同步黄色高亮', 'Highlighted inside sandbox below')
        );
        if (snipRes.element) ctx.origSnippetHostEl.appendChild(snipRes.element);
        ctx.originalSearchHitCount = snipRes.hitCount;

        // Debounce sandboxed HTML srcdoc rebuild to avoid per-keystroke jank on large HTML files
        ctx.clearHtmlDebounce();
        const applyHtmlSrcdoc = (): void => {
          if (
            ctx.origFrameEl &&
            ctx.loadedPreviewForId === record.id &&
            ctx.loadedRawHtml !== null
          ) {
            const prepared = ctx.prepareHtmlPreviewFn
              ? ctx.prepareHtmlPreviewFn(ctx.loadedRawHtml, ctx.originalSearchQuery.trim())
              : {
                  srcdoc: `<!doctype html><html><head>${SANDBOX_HTML_CSP}</head><body style="font-family:sans-serif;color:#666;padding:12px;">Preview unavailable.</body></html>`,
                  highlightCount: 0,
                };
            ctx.origFrameEl.srcdoc = prepared.srcdoc;
            if (ctx.originalSearchHitCount === 0 && prepared.highlightCount > 0) {
              ctx.originalSearchHitCount = prepared.highlightCount;
              updateOrigSearchControls(ctx, lang);
            }
          }
        };
        if (immediate) {
          applyHtmlSrcdoc();
        } else {
          ctx.htmlDebounceTimer = window.setTimeout(applyHtmlSrcdoc, 220);
        }
      }
    }
    updateOrigSearchControls(ctx, lang);
  }


export function updateOrigSearchControls(ctx: MaterialsViewHost, lang: LangMode): void {
    const q = ctx.originalSearchQuery.trim();
    if (ctx.origClearBtnEl) {
      ctx.origClearBtnEl.hidden = q.length === 0;
    }
    if (ctx.origCountEl) {
      if (!q) {
        ctx.origCountEl.textContent = '';
        ctx.origCountEl.hidden = true;
      } else {
        ctx.origCountEl.hidden = false;
        if (ctx.originalSearchHitCount === 0) {
          ctx.origCountEl.textContent = pickUiText(lang, '0 处', '0');
          ctx.origCountEl.className = 'orig-search-count mono is-empty';
        } else {
          const cur = Math.min(ctx.originalSearchHitCount, ctx.originalSearchActiveIdx + 1);
          ctx.origCountEl.textContent = `${cur} / ${ctx.originalSearchHitCount}`;
          ctx.origCountEl.className = 'orig-search-count mono is-hit';
        }
      }
    }
    const disabled = !q || ctx.originalSearchHitCount === 0;
    if (ctx.origPrevBtnEl) ctx.origPrevBtnEl.disabled = disabled;
    if (ctx.origNextBtnEl) ctx.origNextBtnEl.disabled = disabled;
  }


export function applyActiveOrigSearchMark(ctx: MaterialsViewHost, scrollIntoView: boolean): void {
    if (!ctx.origBodyEl) return;
    const domHits = Array.from(
      ctx.origBodyEl.querySelectorAll<HTMLElement>('mark.doc-search-hit[data-hit-idx]')
    );
    const snippetHits = Array.from(
      ctx.origBodyEl.querySelectorAll<HTMLElement>('.orig-snippet-item[data-snippet-idx]')
    );
    const targets = snippetHits.length > 0 ? snippetHits : domHits;
    if (targets.length === 0) return;

    const clamped =
      ((ctx.originalSearchActiveIdx % targets.length) + targets.length) % targets.length;
    ctx.originalSearchActiveIdx = clamped;

    for (let i = 0; i < targets.length; i += 1) {
      targets[i].classList.toggle('active', i === clamped);
    }

    if (scrollIntoView) {
      targets[clamped].scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }


export function stepOriginalSearchHit(ctx: MaterialsViewHost, delta: number): void {
    if (ctx.originalSearchHitCount <= 0) return;
    ctx.originalSearchActiveIdx =
      (ctx.originalSearchActiveIdx + delta + ctx.originalSearchHitCount) %
      ctx.originalSearchHitCount;
    applyActiveOrigSearchMark(ctx, true);
    updateOrigSearchControls(ctx, ctx.store.getLang());
  }


export function renderNumberedTextViewer(_ctx: MaterialsViewHost, text: string, query: string): { element: HTMLElement; hitCount: number } {
    const wrap = el('div', { className: 'orig-lines-viewer mono' });
    const lines = text.replace(/\r\n?/g, '\n').split('\n');
    let hitIdx = 0;

    for (let i = 0; i < lines.length; i += 1) {
      const row = el('div', { className: 'orig-line-row' });
      row.appendChild(el('span', { className: 'orig-line-num', text: String(i + 1) }));
      const codeEl = el('span', { className: 'orig-line-text' });
      const before = hitIdx;
      hitIdx = appendHighlightedText(codeEl, lines[i] || ' ', query, {
        markClass: 'doc-search-hit',
        startHitIndex: hitIdx,
      });
      if (query.trim() && hitIdx > before) {
        row.classList.add('has-hit');
      }
      row.appendChild(codeEl);
      wrap.appendChild(row);
    }
    return { element: wrap, hitCount: hitIdx };
  }


export function renderSearchSnippetPanel(ctx: MaterialsViewHost, 
    lang: LangMode,
    searchableText: string,
    query: string,
    noteText: string
  ): { element: HTMLElement | null; hitCount: number } {
    const q = query.trim();
    if (!q) return { element: null, hitCount: 0 };

    const summary = findTextMatches(searchableText, q, 120);
    const box = el('div', {
      className: 'orig-snippets-box',
      attrs: { 'data-orig-snippets': 'true' },
    });
    const head = el('div', { className: 'control-row' });
    head.appendChild(
      el('strong', {
        className: 'orig-snippets-title',
        text: pickUiText(
          lang,
          `原文件文本索引命中 ${summary.totalCount} 处${summary.truncated ? '（显示前 120 处）' : ''}`,
          `${summary.totalCount} text matches${summary.truncated ? ' (showing first 120)' : ''}`
        ),
      })
    );
    head.appendChild(el('span', { className: 'search-hit-meta', text: noteText }));
    box.appendChild(head);

    if (summary.matches.length === 0) {
      box.appendChild(
        el('p', {
          className: 'search-hit-meta',
          text: pickUiText(
            lang,
            '未在提取文本中命中该词（如为扫描版 PDF，请点上方「新标签开原格式 PDF」阅读）。',
            'No match in extracted text (for scanned PDFs, open the native PDF viewer above).'
          ),
        })
      );
      return { element: box, hitCount: 0 };
    }

    const list = el('div', { className: 'orig-snippets-list' });
    summary.matches.forEach((m, idx) => {
      const item = el('button', {
        className: `orig-snippet-item${idx === ctx.originalSearchActiveIdx ? ' active' : ''}`,
        attrs: { type: 'button', 'data-snippet-idx': String(idx) },
      });
      item.appendChild(el('span', { className: 'orig-snippet-line mono', text: `L${m.lineNo}` }));
      const txt = el('span', { className: 'orig-snippet-text' });
      txt.appendChild(document.createTextNode(m.prefix));
      txt.appendChild(el('mark', { className: 'doc-search-hit', text: m.matched }));
      txt.appendChild(document.createTextNode(m.suffix));
      item.appendChild(txt);
      item.addEventListener('click', () => {
        ctx.originalSearchActiveIdx = idx;
        applyActiveOrigSearchMark(ctx, false);
        updateOrigSearchControls(ctx, lang);
      });
      list.appendChild(item);
    });
    box.appendChild(list);
    return { element: box, hitCount: summary.matches.length };
  }


export function renderOriginalBodyContent(ctx: MaterialsViewHost, 
    lang: LangMode,
    record: MaterialRecord,
    activeView: OriginalViewMode,
    scrollToHit: boolean
  ): void {
    const host = ctx.origBodyEl;
    if (!host) return;
    clearEl(host);

    const q = ctx.originalSearchQuery.trim();
    const hasStructuredClauses =
      record.docType === 'policy' &&
      Boolean(record.analysis.policy?.clauses && record.analysis.policy.clauses.length > 0);

    // Waiting for cloud or lazy built-in rawText hydration
    if (
      (record.source === 'cloud' || record.source === 'builtin') &&
      !record.rawTextLoaded &&
      (record.format === 'md' || record.format === 'txt' || record.format === 'docx') &&
      activeView !== 'clauses'
    ) {
      ctx.originalSearchHitCount = 0;
      updateOrigSearchControls(ctx, lang);
      if (ctx.failedDetailForId === record.id) {
        host.appendChild(
          el('div', {
            className: 'error-banner',
            text: pickUiText(lang, '云端正文加载失败，请检查网络或重试。', 'Failed to load full text from cloud.'),
          })
        );
        const retryDetailBtn = el('button', {
          className: 'btn btn-sm',
          text: pickUiText(lang, '重试加载正文', 'Retry Loading Text'),
          attrs: { type: 'button' },
        });
        retryDetailBtn.addEventListener('click', () => {
          ctx.failedDetailForId = null;
          ctx.rerender();
        });
        host.appendChild(retryDetailBtn);
        return;
      }
      host.appendChild(
        el('div', {
          className: 'info-banner',
          text: pickUiText(lang, '正在从云端加载正文内容……', 'Loading full document text from cloud...'),
        })
      );
      return;
    }

    // Mode A: Structured Anchored Clauses (with in-place <mark> search + EN/Bilingual pairing!)
    if (activeView === 'clauses' && hasStructuredClauses && record.analysis.policy?.clauses) {
      const enPack = ctx.getActiveTranslationPack(lang, record);
      const rendered = renderPolicyClausesPane(
        lang,
        record.analysis.policy.clauses,
        q,
        enPack?.policy?.clauses
      );
      host.appendChild(rendered.element);
      ctx.originalSearchHitCount = rendered.hitCount;
      updateOrigSearchControls(ctx, lang);
      applyActiveOrigSearchMark(ctx, scrollToHit);
      return;
    }

    // Mode B: Raw Source (line-numbered text / JSON with <mark> search)
    if (activeView === 'source') {
      const sourceText =
        record.format === 'json' && ctx.loadedJsonSource
          ? ctx.loadedJsonSource
          : record.rawText || record.fileName;
      const rendered = renderNumberedTextViewer(ctx, sourceText, q);
      host.appendChild(rendered.element);
      ctx.originalSearchHitCount = rendered.hitCount;
      updateOrigSearchControls(ctx, lang);
      applyActiveOrigSearchMark(ctx, scrollToHit);
      return;
    }

    // Mode C: Native / Original / Slide Deck Content View
    // C0. Legacy Binary (.doc / .ppt OLE2) Archive-Only Card (never render binary inline)
    if (
      record.format === 'doc' ||
      record.format === 'ppt' ||
      record.parseStatus === 'legacy_binary'
    ) {
      const box = el('div', {
        className: 'legacy-archive-card',
        attrs: { 'data-legacy-archive': 'true' },
      });
      box.appendChild(
        el('strong', {
          text: pickUiText(
            lang,
            `旧版 Office 二进制原件归档（.${record.format.toUpperCase()} / OLE2）`,
            `Legacy Office Binary Archive (.${record.format.toUpperCase()} / OLE2)`
          ),
        })
      );
      box.appendChild(
        el('p', {
          className: 'view-subtitle',
          text: pickUiText(
            lang,
            '为保证纯前端零依赖与安全隔离，系统不对旧版私有二进制做在线渲染或自动入索引。建议在 WPS / Microsoft Office / LibreOffice 中另存为 .docx / .pptx / .pdf 后重新导入以解锁正文拆解与文内检索；当前原件已安全保存，随时可下载查看。',
            'Legacy OLE2 binaries are stored as download-only archives without inline rendering or indexing. Convert to .docx / .pptx / .pdf in Office, WPS, or LibreOffice to unlock decomposition and search.'
          ),
        })
      );
      const dlBtn = el('button', {
        className: 'btn btn-primary btn-sm',
        text: pickUiText(lang, `下载原件 (${record.fileName})`, `Download Original (${record.fileName})`),
        attrs: { type: 'button', 'data-action': 'download-legacy-archive' },
      });
      dlBtn.addEventListener('click', () => void ctx.triggerDownload(record));
      box.appendChild(dlBtn);
      host.appendChild(box);
      ctx.originalSearchHitCount = 0;
      updateOrigSearchControls(ctx, lang);
      return;
    }

    // C1b. PPTX Slide Deck Content Reconstruction Reader
    if (record.format === 'pptx') {
      if (ctx.failedPreviewForId === record.id) {
        renderBinaryPreviewError(ctx, lang, host);
        if (record.rawText) {
          const sheet = el('div', { className: 'pptx-paper-sheet material-rendered-body' });
          const mdHtml = renderSafeMarkdown(record.rawText).html;
          const hl = highlightSafeHtml(mdHtml, q);
          sheet.innerHTML = hl.html;
          host.appendChild(sheet);
          ctx.originalSearchHitCount = hl.count;
          updateOrigSearchControls(ctx, lang);
          applyActiveOrigSearchMark(ctx, scrollToHit);
        } else {
          ctx.originalSearchHitCount = 0;
          updateOrigSearchControls(ctx, lang);
        }
        return;
      }

      if (ctx.loadedPreviewForId !== record.id && record.hasFileBlob) {
        if (ctx.loadingPreviewForId !== record.id) {
          void ctx.loadBinaryPreview(record);
        }
      }

      if (ctx.loadedPreviewForId === record.id && ctx.loadedPptxHtml) {
        const deck = el('div', {
          className: 'pptx-paper-sheet material-rendered-body',
          attrs: { 'data-pptx-sheet': 'true' },
        });
        const hl = highlightSafeHtml(ctx.loadedPptxHtml, q);
        deck.innerHTML = hl.html;
        host.appendChild(deck);
        ctx.originalSearchHitCount = hl.count;
        updateOrigSearchControls(ctx, lang);
        applyActiveOrigSearchMark(ctx, scrollToHit);
        return;
      }

      if (record.rawText) {
        const sheet = el('div', { className: 'pptx-paper-sheet material-rendered-body' });
        const mdHtml = renderSafeMarkdown(record.rawText).html;
        const hl = highlightSafeHtml(mdHtml, q);
        sheet.innerHTML = hl.html;
        host.appendChild(sheet);
        ctx.originalSearchHitCount = hl.count;
        updateOrigSearchControls(ctx, lang);
        applyActiveOrigSearchMark(ctx, scrollToHit);
        return;
      }

      host.appendChild(
        el('div', {
          className: 'info-banner',
          text: record.hasFileBlob
            ? pickUiText(lang, '正在构建 PPTX 幻灯片内容视图……', 'Building PPTX slide deck reader...')
            : pickUiText(lang, '原文件二进制数据不可用且无提取文本。', 'Original PPTX binary and extracted text unavailable.'),
        })
      );
      ctx.originalSearchHitCount = 0;
      updateOrigSearchControls(ctx, lang);
      return;
    }

    // C1. DOCX High-Fidelity Word A4 Paper Sheet
    if (record.format === 'docx') {
      if (ctx.failedPreviewForId === record.id) {
        renderBinaryPreviewError(ctx, lang, host);
        if (record.rawText) {
          const sheet = el('div', { className: 'docx-paper-sheet material-rendered-body' });
          const mdHtml = renderSafeMarkdown(record.rawText).html;
          const hl = highlightSafeHtml(mdHtml, q);
          sheet.innerHTML = hl.html;
          host.appendChild(sheet);
          ctx.originalSearchHitCount = hl.count;
          updateOrigSearchControls(ctx, lang);
          applyActiveOrigSearchMark(ctx, scrollToHit);
        } else {
          ctx.originalSearchHitCount = 0;
          updateOrigSearchControls(ctx, lang);
        }
        return;
      }

      if (ctx.loadedPreviewForId !== record.id && record.hasFileBlob) {
        if (ctx.loadingPreviewForId !== record.id) {
          void ctx.loadBinaryPreview(record);
        }
      }

      if (ctx.loadedPreviewForId === record.id && ctx.loadedDocxHtml) {
        const sheet = el('div', {
          className: 'docx-paper-sheet material-rendered-body',
          attrs: { 'data-docx-sheet': 'true' },
        });
        const hl = highlightSafeHtml(ctx.loadedDocxHtml, q);
        sheet.innerHTML = hl.html;
        host.appendChild(sheet);
        ctx.originalSearchHitCount = hl.count;
        updateOrigSearchControls(ctx, lang);
        applyActiveOrigSearchMark(ctx, scrollToHit);
        return;
      }

      // Graceful fallback while loading or if binary blob is absent
      if (record.rawText) {
        const sheet = el('div', { className: 'docx-paper-sheet material-rendered-body' });
        const mdHtml = renderSafeMarkdown(record.rawText).html;
        const hl = highlightSafeHtml(mdHtml, q);
        sheet.innerHTML = hl.html;
        host.appendChild(sheet);
        ctx.originalSearchHitCount = hl.count;
        updateOrigSearchControls(ctx, lang);
        applyActiveOrigSearchMark(ctx, scrollToHit);
        return;
      }

      host.appendChild(
        el('div', {
          className: 'info-banner',
          text: record.hasFileBlob
            ? pickUiText(lang, '正在解析 DOCX 原格式版式……', 'Rendering DOCX original sheet...')
            : pickUiText(lang, '原文件二进制数据不可用且无提取文本。', 'Original DOCX binary and extracted text unavailable.'),
        })
      );
      ctx.originalSearchHitCount = 0;
      updateOrigSearchControls(ctx, lang);
      return;
    }

    // C2. Markdown & Built-In Policy Original Document Sheet
    if (record.format === 'md') {
      const sheet = el('div', { className: 'material-rendered-body orig-md-sheet' });
      const mdHtml = renderSafeMarkdown(record.rawText || '').html;
      const hl = highlightSafeHtml(mdHtml, q);
      sheet.innerHTML = hl.html;
      host.appendChild(sheet);
      ctx.originalSearchHitCount = hl.count;
      updateOrigSearchControls(ctx, lang);
      applyActiveOrigSearchMark(ctx, scrollToHit);
      return;
    }

    // C3. JSON (.findeck.json) & Plain TXT Original View
    if (record.format === 'json' || record.format === 'txt') {
      if (
        record.format === 'json' &&
        record.hasFileBlob &&
        ctx.loadedPreviewForId !== record.id &&
        ctx.failedPreviewForId !== record.id &&
        ctx.loadingPreviewForId !== record.id
      ) {
        void ctx.loadBinaryPreview(record);
      }
      const displayText =
        record.format === 'json'
          ? formatPrettyJson(ctx.loadedJsonSource ?? record.rawText)
          : record.rawText || record.fileName;
      const rendered = renderNumberedTextViewer(ctx, displayText, q);
      host.appendChild(rendered.element);
      ctx.originalSearchHitCount = rendered.hitCount;
      updateOrigSearchControls(ctx, lang);
      applyActiveOrigSearchMark(ctx, scrollToHit);
      return;
    }

    // C4. HTML Sandboxed Original Preview (decoupled snippet host + persistent iframe)
    if (record.format === 'html') {
      if (ctx.failedPreviewForId === record.id) {
        renderBinaryPreviewError(ctx, lang, host);
        ctx.originalSearchHitCount = 0;
        updateOrigSearchControls(ctx, lang);
        return;
      }

      const snippetHost = el('div', { className: 'orig-snippet-host' });
      ctx.origSnippetHostEl = snippetHost;
      host.appendChild(snippetHost);

      host.appendChild(
        el('p', {
          className: 'search-hit-meta',
          text: pickUiText(
            lang,
            'HTML 原件在零脚本 + 零外链 CSP 安全沙盒（sandbox=""）内原样渲染，确保安全隔离。',
            'HTML rendered in a zero-script, zero-network CSP sandbox (sandbox="").'
          ),
        })
      );

      if (ctx.htmlTooLargeForId === record.id) {
        host.appendChild(
          el('div', {
            className: 'info-banner',
            text: pickUiText(
              lang,
              '该 HTML 文件超过 2 MB，为避免移动设备卡顿已停用内嵌预览，请点击上方「下载原件」查看。',
              'HTML exceeds 2 MB inline preview limit; please click Download above.'
            ),
          })
        );
        ctx.origFrameEl = null;
        updateDecoupledIframeSearch(ctx, lang, record, true);
        return;
      }

      const frame = el('iframe', {
        className: 'material-iframe-preview',
        attrs: {
          sandbox: '',
          referrerpolicy: 'no-referrer',
          title: record.title,
        },
      }) as HTMLIFrameElement;
      ctx.origFrameEl = frame;

      if (ctx.loadedPreviewForId === record.id && ctx.loadedRawHtml !== null) {
        frame.srcdoc = ctx.prepareHtmlPreviewFn
          ? ctx.prepareHtmlPreviewFn(ctx.loadedRawHtml, q).srcdoc
          : `<!doctype html><html><head>${SANDBOX_HTML_CSP}</head><body style="font-family:sans-serif;color:#666;padding:12px;">Preview unavailable.</body></html>`;
      } else {
        frame.srcdoc =
          '<!doctype html><html><head>' +
          SANDBOX_HTML_CSP +
          '</head><body style="font-family:sans-serif;color:#666;padding:12px;">Loading preview...</body></html>';
        if (ctx.loadingPreviewForId !== record.id) {
          void ctx.loadBinaryPreview(record);
        }
      }
      host.appendChild(frame);
      updateDecoupledIframeSearch(ctx, lang, record, true);
      return;
    }

    // C5. PDF Native Viewer (decoupled snippet host + persistent iframe that never reloads per keystroke!)
    if (record.format === 'pdf') {
      if (ctx.failedPreviewForId === record.id) {
        renderBinaryPreviewError(ctx, lang, host);
        ctx.originalSearchHitCount = 0;
        updateOrigSearchControls(ctx, lang);
        return;
      }

      const snippetHost = el('div', { className: 'orig-snippet-host' });
      ctx.origSnippetHostEl = snippetHost;
      host.appendChild(snippetHost);

      host.appendChild(
        el('p', {
          className: 'search-hit-meta',
          text: pickUiText(
            lang,
            'iOS Safari / 微信内置浏览器如仅显示首页，请点「下载原件」用系统阅读器打开',
            'On iOS Safari / WeChat WebView, use Download if inline PDF shows only page 1'
          ),
        })
      );

      if (ctx.loadedPreviewForId === record.id && ctx.activeBlobUrl) {
        const pdfSrc = q
          ? `${ctx.activeBlobUrl}#search=${encodeURIComponent(q)}`
          : ctx.activeBlobUrl;
        const pdfFrame = el('iframe', {
          className: 'material-iframe-preview pdf-preview-frame',
          attrs: { src: pdfSrc, title: record.title },
        }) as HTMLIFrameElement;
        ctx.origFrameEl = pdfFrame;
        host.appendChild(pdfFrame);
      } else {
        ctx.origFrameEl = null;
        host.appendChild(
          el('div', {
            className: 'info-banner',
            text: pickUiText(lang, '正在载入 PDF 原文件预览……', 'Loading PDF preview...'),
          })
        );
        if (ctx.loadingPreviewForId !== record.id) {
          void ctx.loadBinaryPreview(record);
        }
      }

      syncPdfOpenLinkHref(ctx, record);
      updateDecoupledIframeSearch(ctx, lang, record, true);
      return;
    }

    const fallback = renderNumberedTextViewer(ctx, record.rawText || record.fileName, q);
    host.appendChild(fallback.element);
    ctx.originalSearchHitCount = fallback.hitCount;
    updateOrigSearchControls(ctx, lang);
    applyActiveOrigSearchMark(ctx, scrollToHit);
  }


export function renderBinaryPreviewError(ctx: MaterialsViewHost, lang: LangMode, host: HTMLElement): void {
    const errBox = el('div', { className: 'error-banner' });
    errBox.appendChild(
      document.createTextNode(
        ctx.failedPreviewMessage ||
          pickUiText(lang, '原文件加载失败。', 'Failed to load original file preview.')
      )
    );
    host.appendChild(errBox);

    const retryBtn = el('button', {
      className: 'btn btn-sm',
      text: pickUiText(lang, '重试加载预览', 'Retry Preview'),
      attrs: { type: 'button' },
    });
    retryBtn.addEventListener('click', () => {
      ctx.failedPreviewForId = null;
      ctx.failedPreviewMessage = null;
      ctx.rerender();
    });
    host.appendChild(retryBtn);
  }

