import {
  CATALOG_SECTIONS,
  collectGroupSuggestions,
  formatCatalogDomainLabel,
  getCatalogSectionMeta,
  isCanonicalCatalogDomainLabel,
  localizeCatalogGroup,
  resolveMaterialCatalog,
  sanitizeCatalogGroup,
} from '../../../core/catalog';
import { isDynamicCourseMaterial } from '../../../core/dynamicCourse';
import { makeDirectoryFolderKey } from '../../../core/materialsDirectory';
import {
  type CatalogSectionId,
  type DocumentType,
  type MaterialRecord,
  MIN_PASSCODE_LENGTH,
} from '../../../data/materialsTypes';
import type { LangMode } from '../../../data/types';
import { el, localizeDualMessage, localizeErrorMessage, pickLangText, pickUiText } from '../../dom';
import type { CloudFormDraft, InlineEditDraft, MaterialsViewHost } from './shared';

export function renderPasscodePanel(ctx: MaterialsViewHost, lang: LangMode, currentPasscode: string): HTMLElement {
    const draftValue = ctx.passcodeDraft ?? currentPasscode;
    ctx.passcodeDraft = draftValue;
    const isBusy = ctx.passcodeBusy;

    const card = el('div', { className: 'card materials-drawer' });
    card.appendChild(
      el('h3', {
        className: 'kp-title',
        text: pickLangText(lang, '口令解锁私密资料区', 'Unlock Passcode-Protected Materials'),
      })
    );
    card.appendChild(
      el('p', {
        className: 'view-subtitle',
        text: pickLangText(
          lang,
          '输入作者私下授予的访问口令（至少 8 位）即可解锁对应私密规章或课程原件；口令仅驻留页面内存，刷新即清空。',
          'Enter a passcode shared by the author (min 8 chars) to unlock private policies or course originals. Kept strictly in volatile page memory.'
        ),
      })
    );

    const row = el('div', { className: 'materials-inline-form' });
    const inputWrap = el('div', { className: 'passcode-input-wrap' });
    const input = el('input', {
      className: 'field-input passcode-field-input',
      attrs: {
        type: ctx.passcodeReveal ? 'text' : 'password',
        value: draftValue,
        autocomplete: 'off',
        spellcheck: 'false',
        placeholder: pickUiText(lang, '输入访问口令…', 'Enter access passcode…'),
        'data-input': 'passcode-unlock',
      },
    }) as HTMLInputElement;
    input.disabled = isBusy;
    input.addEventListener('input', () => {
      ctx.passcodeDraft = input.value;
    });
    inputWrap.appendChild(input);

    const revealBtn = el('button', {
      className: 'passcode-reveal-btn',
      text: ctx.passcodeReveal
        ? pickUiText(lang, '隐藏', 'Hide')
        : pickUiText(lang, '显示', 'Show'),
      attrs: {
        type: 'button',
        'data-action': 'toggle-passcode-reveal',
        'aria-pressed': String(ctx.passcodeReveal),
        'aria-label': ctx.passcodeReveal
          ? pickUiText(lang, '隐藏口令', 'Hide passcode')
          : pickUiText(lang, '显示口令', 'Show passcode'),
      },
    }) as HTMLButtonElement;
    revealBtn.disabled = isBusy;
    revealBtn.addEventListener('click', () => {
      ctx.passcodeReveal = !ctx.passcodeReveal;
      ctx.rerender();
    });
    inputWrap.appendChild(revealBtn);
    row.appendChild(inputWrap);

    const submitPasscode = async () => {
      if (ctx.passcodeBusy) return;
      const trimmed = (ctx.passcodeDraft ?? input.value).trim();
      const activeLang = ctx.store.getLang();
      if (trimmed.length > 0 && trimmed.length < MIN_PASSCODE_LENGTH) {
        ctx.statusNotice = {
          kind: 'error',
          text: pickUiText(
            activeLang,
            `访问口令至少需要 ${MIN_PASSCODE_LENGTH} 位字符，请核对后重试。`,
            `Passcode must be at least ${MIN_PASSCODE_LENGTH} characters.`
          ),
        };
        ctx.rerender();
        return;
      }

      const opSeq = ++ctx.passcodeOpSeq;
      ctx.passcodeBusy = true;
      ctx.statusNotice = null;
      ctx.rerender();

      try {
        const res = await ctx.store.setPasscode(trimmed);
        if (opSeq !== ctx.passcodeOpSeq || !ctx.lastContainer?.isConnected) return;
        if (res.superseded) return;
        const nowLang = ctx.store.getLang();
        if (res.cleared) {
          ctx.passcodeDraft = null;
          ctx.passcodeReveal = false;
          if (res.ok) {
            ctx.showPasscodePanel = false;
            ctx.statusNotice = {
              kind: 'info',
              text: pickUiText(
                nowLang,
                '已清除访问口令，仅显示公开资料。',
                'Passcode cleared; showing public documents only.'
              ),
            };
          } else {
            ctx.showPasscodePanel = true;
            ctx.statusNotice = {
              kind: 'error',
              text: pickUiText(
                nowLang,
                '已清除本机内存中的访问口令，但刷新公开列表失败，请检查网络后重试。',
                'Passcode cleared from memory, but refreshing public documents failed. Check network and retry.'
              ),
            };
          }
        } else if (!res.ok) {
          // Keep drawer open on network / rate-limit error; matState.error displays the exact failure banner
          ctx.showPasscodePanel = true;
        } else if (res.privateCount > 0) {
          ctx.showPasscodePanel = false;
          ctx.passcodeDraft = null;
          ctx.passcodeReveal = false;
          // Auto-expand the directory panel and EVERY folder holding newly unlocked private files
          ctx.dirPanelCollapsed = false;
          ctx.dirQuery = '';
          ctx.dirLastNormalizedQuery = '';
          ctx.dirSearchCollapsedFolders.clear();
          const groupCounts = new Map<string, number>();
          for (const item of res.unlockedItems) {
            const placement = resolveMaterialCatalog(item);
            const folderKey = makeDirectoryFolderKey(placement.section, placement.group);
            ctx.dirCollapsedFolders.delete(folderKey);
            ctx.dirExpandedFolders.add(folderKey);
            const grpLabel =
              localizeCatalogGroup(placement.section, placement.group, nowLang) ||
              pickUiText(
                nowLang,
                getCatalogSectionMeta(placement.section).labelZh,
                getCatalogSectionMeta(placement.section).labelEn
              );
            groupCounts.set(grpLabel, (groupCounts.get(grpLabel) ?? 0) + 1);
          }
          const breakdown = Array.from(groupCounts.entries())
            .map(([name, cnt]) =>
              pickUiText(nowLang, `${name} ${cnt} 份`, `${name} (${cnt})`)
            )
            .join(' · ');
          ctx.statusNotice = {
            kind: 'info',
            text: pickUiText(
              nowLang,
              `已解锁 ${res.privateCount} 份私密原件（${breakdown}），下方目录已自动展开，可直接点击查看或下载。`,
              `Unlocked ${res.privateCount} private files (${breakdown}). Folders are expanded below — select any file to view or download.`
            ),
          };
        } else {
          // Valid request, 0 private files matched -> warn honestly & keep drawer open for instant correction
          ctx.showPasscodePanel = true;
          ctx.statusNotice = {
            kind: 'error',
            text: pickUiText(
              nowLang,
              '未匹配到该口令对应的私密原件（请核对拼写、大小写，并确认无多余空格）。',
              'No private files matched this passcode (check spelling, letter case, and extra spaces).'
            ),
          };
        }
      } catch (err) {
        if (opSeq !== ctx.passcodeOpSeq || !ctx.lastContainer?.isConnected) return;
        ctx.showPasscodePanel = true;
        ctx.statusNotice = {
          kind: 'error',
          text: localizeErrorMessage(
            ctx.store.getLang(),
            err,
            '口令验证请求异常，请检查网络后重试。',
            'Passcode verification failed unexpectedly. Please check your connection and retry.'
          ),
        };
      } finally {
        if (opSeq === ctx.passcodeOpSeq) {
          ctx.passcodeBusy = false;
          if (ctx.lastContainer?.isConnected) {
            ctx.rerender();
            if (!ctx.showPasscodePanel) {
              window.requestAnimationFrame(() => {
                const anchorEl =
                  ctx.lastContainer?.querySelector<HTMLElement>('.materials-notice-banner') ??
                  ctx.dirPanelEl;
                anchorEl?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
              });
            }
          }
        }
      }
    };

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        void submitPasscode();
      }
    });

    const actionsWrap = el('div', { className: 'passcode-actions-row' });
    const applyBtn = el('button', {
      className: 'btn btn-primary',
      text: isBusy
        ? pickUiText(lang, '验证中…', 'Verifying…')
        : pickUiText(lang, '验证并刷新', 'Unlock & Refresh'),
      attrs: { type: 'button', 'data-action': 'apply-passcode' },
    }) as HTMLButtonElement;
    applyBtn.disabled = isBusy;
    applyBtn.addEventListener('click', () => {
      void submitPasscode();
    });
    actionsWrap.appendChild(applyBtn);

    if (currentPasscode && !isBusy) {
      const clearBtn = el('button', {
        className: 'btn btn-sm',
        text: pickUiText(lang, '清除口令', 'Clear'),
        attrs: { type: 'button', 'data-action': 'clear-passcode' },
      }) as HTMLButtonElement;
      clearBtn.addEventListener('click', async () => {
        if (ctx.passcodeBusy) return;
        const opSeq = ++ctx.passcodeOpSeq;
        ctx.passcodeBusy = true;
        ctx.statusNotice = null;
        ctx.rerender();
        try {
          const res = await ctx.store.setPasscode('');
          if (opSeq !== ctx.passcodeOpSeq || !ctx.lastContainer?.isConnected) return;
          if (res.superseded) return;
          ctx.passcodeDraft = null;
          ctx.passcodeReveal = false;
          const nowLang = ctx.store.getLang();
          if (res.ok) {
            ctx.showPasscodePanel = false;
            ctx.statusNotice = {
              kind: 'info',
              text: pickUiText(
                nowLang,
                '已清除访问口令，仅显示公开资料。',
                'Passcode cleared; showing public documents only.'
              ),
            };
          } else {
            ctx.showPasscodePanel = true;
            ctx.statusNotice = {
              kind: 'error',
              text: pickUiText(
                nowLang,
                '已清除本机内存中的访问口令，但刷新公开列表失败，请检查网络后重试。',
                'Passcode cleared from memory, but refreshing public documents failed. Check network and retry.'
              ),
            };
          }
        } catch (err) {
          if (opSeq !== ctx.passcodeOpSeq || !ctx.lastContainer?.isConnected) return;
          ctx.showPasscodePanel = true;
          ctx.statusNotice = {
            kind: 'error',
            text: localizeErrorMessage(
              ctx.store.getLang(),
              err,
              '清除口令后刷新失败，请重试。',
              'Failed to refresh after clearing passcode.'
            ),
          };
        } finally {
          if (opSeq === ctx.passcodeOpSeq) {
            ctx.passcodeBusy = false;
            if (ctx.lastContainer?.isConnected) {
              ctx.rerender();
            }
          }
        }
      });
      actionsWrap.appendChild(clearBtn);
    }

    row.appendChild(actionsWrap);
    card.appendChild(row);
    return card;
  }


export function renderCloudPanel(ctx: MaterialsViewHost, lang: LangMode): HTMLElement {
    const matState = ctx.store.getMaterialsState();
    const formState: CloudFormDraft = ctx.cloudFormDraft ?? {
      supabaseUrl: matState.cloudConfig?.supabaseUrl ?? '',
      functionName: matState.cloudConfig?.functionName ?? 'findeck-materials',
      supabaseAnonKey: matState.cloudConfig?.supabaseAnonKey ?? '',
      adminToken: ctx.store.getAdminToken(),
    };
    ctx.cloudFormDraft = formState;

    const card = el('div', { className: 'card materials-drawer' });
    card.appendChild(
      el('h3', {
        className: 'kp-title',
        text: pickLangText(lang, 'Supabase 云端多端同步配置', 'Supabase Cloud Sync Configuration'),
      })
    );
    card.appendChild(
      el('p', {
        className: 'view-subtitle',
        text: pickLangText(
          lang,
          '填写 Supabase Project URL 与 Public Anon Key 即可启用多端同步与可选作者云端 AI 深度拆解；详见 docs/CLOUD_SETUP.md。',
          'Connect Supabase (URL + Public Anon Key) for multi-device sync and optional author-only Cloud AI analysis. See docs/CLOUD_SETUP.md.'
        ),
      })
    );

    const grid = el('div', { className: 'form-grid' });

    const urlGroup = el('div', { className: 'field-group' });
    urlGroup.appendChild(el('label', { className: 'field-label', text: 'Supabase Project URL' }));
    const urlInput = el('input', {
      className: 'field-input',
      attrs: {
        type: 'url',
        value: formState.supabaseUrl,
        placeholder: 'https://your-project-ref.supabase.co',
        'data-input': 'cloud-url',
      },
    }) as HTMLInputElement;
    urlInput.addEventListener('input', () => {
      formState.supabaseUrl = urlInput.value;
    });
    urlGroup.appendChild(urlInput);
    grid.appendChild(urlGroup);

    const fnGroup = el('div', { className: 'field-group' });
    fnGroup.appendChild(el('label', { className: 'field-label', text: 'Edge Function Name' }));
    const fnInput = el('input', {
      className: 'field-input',
      attrs: {
        type: 'text',
        value: formState.functionName,
        placeholder: 'findeck-materials',
      },
    }) as HTMLInputElement;
    fnInput.addEventListener('input', () => {
      formState.functionName = fnInput.value;
    });
    fnGroup.appendChild(fnInput);
    grid.appendChild(fnGroup);

    const keyGroup = el('div', { className: 'field-group tool-card-wide' });
    keyGroup.appendChild(el('label', { className: 'field-label', text: 'Supabase Public Anon Key' }));
    const keyInput = el('input', {
      className: 'field-input',
      attrs: {
        type: 'password',
        value: formState.supabaseAnonKey,
        placeholder: 'sb_publishable_... / your-public-anon-key',
        'data-input': 'cloud-anon-key',
      },
    }) as HTMLInputElement;
    keyInput.addEventListener('input', () => {
      formState.supabaseAnonKey = keyInput.value;
    });
    keyGroup.appendChild(keyInput);
    grid.appendChild(keyGroup);

    const adminGroup = el('div', { className: 'field-group tool-card-wide' });
    adminGroup.appendChild(
      el('label', {
        className: 'field-label',
        text: pickLangText(
          lang,
          '作者管理口令 Admin Token（仅驻留页面内存，绝不写入本地存储）',
          'Author Admin Token (memory-only, applied only after endpoint verification)'
        ),
      })
    );
    const adminInput = el('input', {
      className: 'field-input',
      attrs: {
        type: 'password',
        value: formState.adminToken,
        placeholder: pickLangText(lang, '对应 Supabase Secrets 中的 FINDECK_ADMIN_SECRET', 'Matches FINDECK_ADMIN_SECRET'),
      },
    }) as HTMLInputElement;
    adminInput.addEventListener('input', () => {
      formState.adminToken = adminInput.value;
    });
    adminGroup.appendChild(adminInput);
    grid.appendChild(adminGroup);

    card.appendChild(grid);

    const actions = el('div', { className: 'kp-actions' });
    const saveBtn = el('button', {
      className: 'btn btn-primary',
      text: ctx.busy
        ? pickLangText(lang, '正在测试连接...', 'Testing...')
        : pickLangText(lang, '保存并连接云端', 'Save & Connect Cloud'),
      attrs: { type: 'button' },
    });
    saveBtn.disabled = ctx.busy;
    saveBtn.addEventListener('click', async () => {
      ctx.busy = true;
      ctx.statusNotice = null;
      ctx.rerender();

      const res = await ctx.store.configureCloudBackend(
        {
          supabaseUrl: formState.supabaseUrl,
          supabaseAnonKey: formState.supabaseAnonKey,
          functionName: formState.functionName,
        },
        formState.adminToken
      );
      ctx.busy = false;
      if (res.ok) {
        ctx.showCloudPanel = false;
        ctx.cloudFormDraft = null;
        ctx.statusNotice = {
          kind: 'info',
          text: pickLangText(lang, '已成功连接 Supabase 云端资料库。', 'Connected to Supabase cloud repository.'),
        };
      } else {
        ctx.statusNotice = { kind: 'error', text: localizeDualMessage(ctx.store.getLang(), res.error) };
      }
      ctx.rerender();
    });
    actions.appendChild(saveBtn);

    if (matState.mode === 'cloud') {
      const disconnectBtn = el('button', {
        className: 'btn btn-danger btn-sm',
        text: pickLangText(lang, '断开并切回本地离线模式', 'Disconnect -> Local Mode'),
        attrs: { type: 'button' },
      });
      disconnectBtn.addEventListener('click', async () => {
        await ctx.store.disconnectCloudBackend();
        ctx.showCloudPanel = false;
        ctx.cloudFormDraft = null;
        ctx.statusNotice = {
          kind: 'info',
          text: pickLangText(lang, '已清除会话口令并切回浏览器本地 IndexedDB 模式。', 'Switched back to Local IndexedDB.'),
        };
        ctx.rerender();
      });
      actions.appendChild(disconnectBtn);
    }

    card.appendChild(actions);
    return card;
  }


export function renderInlineEditCard(ctx: MaterialsViewHost, 
    lang: LangMode,
    record: MaterialRecord,
    draft: InlineEditDraft
  ): HTMLElement {
    const card = el('div', { className: 'card materials-drawer' });
    const grid = el('div', { className: 'form-grid' });

    const tGroup = el('div', { className: 'field-group' });
    tGroup.appendChild(el('label', { className: 'field-label', text: pickLangText(lang, '标题', 'Title') }));
    const tInput = el('input', {
      className: 'field-input',
      attrs: { type: 'text', value: draft.title },
    }) as HTMLInputElement;
    tInput.addEventListener('input', () => {
      draft.title = tInput.value;
    });
    tGroup.appendChild(tInput);
    grid.appendChild(tGroup);

    const isDynCourse = isDynamicCourseMaterial(record);
    const dtGroup = el('div', { className: 'field-group' });
    dtGroup.appendChild(el('label', { className: 'field-label', text: pickLangText(lang, '文档类型', 'Doc Type') }));
    const dtSelect = el('select', { className: 'field-select' }) as HTMLSelectElement;
    if (isDynCourse) {
      dtSelect.disabled = true;
      draft.docType = 'course';
    }
    for (const c of [
      { value: 'policy', label: pickLangText(lang, '规章制度', 'Policy') },
      { value: 'course', label: pickLangText(lang, '学科课件', 'Course') },
      { value: 'general', label: pickLangText(lang, '通用资料', 'General') },
    ]) {
      const opt = el('option', { text: c.label, attrs: { value: c.value } }) as HTMLOptionElement;
      if (c.value === draft.docType) opt.selected = true;
      dtSelect.appendChild(opt);
    }
    dtSelect.addEventListener('change', () => {
      draft.docType = dtSelect.value as DocumentType;
    });
    dtGroup.appendChild(dtSelect);
    grid.appendChild(dtGroup);

    const secGroup = el('div', { className: 'field-group' });
    secGroup.appendChild(el('label', { className: 'field-label', text: pickLangText(lang, '目录大类', 'Catalog Section') }));
    const secSelect = el('select', { className: 'field-select' }) as HTMLSelectElement;
    if (isDynCourse) {
      secSelect.disabled = true;
      draft.catalogSection = 'course';
    }
    for (const sec of CATALOG_SECTIONS) {
      const opt = el('option', {
        text: pickUiText(lang, sec.labelZh, sec.labelEn),
        attrs: { value: sec.id },
      }) as HTMLOptionElement;
      if (sec.id === draft.catalogSection) opt.selected = true;
      secSelect.appendChild(opt);
    }
    secSelect.addEventListener('change', () => {
      draft.catalogSection = secSelect.value as CatalogSectionId;
      ctx.rerender();
    });
    secGroup.appendChild(secSelect);
    grid.appendChild(secGroup);

    const grpGroup = el('div', { className: 'field-group' });
    grpGroup.appendChild(el('label', { className: 'field-label', text: pickLangText(lang, '二级分组 / 科目', 'Subgroup / Subject') }));
    const editListId = 'findeck-edit-group-datalist';
    const editSecMeta = getCatalogSectionMeta(draft.catalogSection);
    const grpInput = el('input', {
      className: 'field-input',
      attrs: {
        type: 'text',
        value: draft.catalogGroup,
        list: editListId,
        maxlength: '32',
        placeholder: pickUiText(lang, editSecMeta.groupPlaceholderZh, editSecMeta.groupPlaceholderEn),
      },
    }) as HTMLInputElement;
    grpInput.addEventListener('input', () => {
      draft.catalogGroup = grpInput.value;
    });
    const editDatalist = el('datalist', { attrs: { id: editListId } });
    for (const sug of collectGroupSuggestions(ctx.store.getMaterialsState().items, draft.catalogSection, lang)) {
      editDatalist.appendChild(el('option', { attrs: { value: sug } }));
    }
    grpGroup.appendChild(grpInput);
    grpGroup.appendChild(editDatalist);
    grid.appendChild(grpGroup);

    const sGroup = el('div', { className: 'field-group tool-card-wide' });
    sGroup.appendChild(el('label', { className: 'field-label', text: pickLangText(lang, '核心摘要', 'Summary') }));
    const sArea = el('textarea', { className: 'field-textarea', attrs: { rows: '3' } }) as HTMLTextAreaElement;
    sArea.value = draft.summary;
    sArea.addEventListener('input', () => {
      draft.summary = sArea.value;
    });
    sGroup.appendChild(sArea);
    grid.appendChild(sGroup);

    const kGroup = el('div', { className: 'field-group' });
    kGroup.appendChild(el('label', { className: 'field-label', text: pickLangText(lang, '核心要点（每行一条）', 'Key Takeaways') }));
    const kArea = el('textarea', { className: 'field-textarea', attrs: { rows: '4' } }) as HTMLTextAreaElement;
    kArea.value = draft.keyPointsText;
    kArea.addEventListener('input', () => {
      draft.keyPointsText = kArea.value;
    });
    kGroup.appendChild(kArea);
    grid.appendChild(kGroup);

    const pGroup = el('div', { className: 'field-group' });
    pGroup.appendChild(el('label', { className: 'field-label', text: pickLangText(lang, '避坑提示（每行一条）', 'Pitfalls') }));
    const pArea = el('textarea', { className: 'field-textarea', attrs: { rows: '4' } }) as HTMLTextAreaElement;
    pArea.value = draft.pitfallsText;
    pArea.addEventListener('input', () => {
      draft.pitfallsText = pArea.value;
    });
    pGroup.appendChild(pArea);
    grid.appendChild(pGroup);

    card.appendChild(grid);

    const actions = el('div', { className: 'kp-actions' });
    const saveBtn = el('button', {
      className: 'btn btn-primary btn-sm',
      text: pickLangText(lang, '保存修改', 'Save Changes'),
      attrs: { type: 'button' },
    });
    saveBtn.addEventListener('click', async () => {
      try {
        let nextPolicy = record.analysis.policy;
        if (draft.docType === 'policy' && !nextPolicy) {
          const { extractPolicyAnalysis } = await import('../../../core/documentPack');
          nextPolicy = extractPolicyAnalysis({
            title: draft.title,
            text: record.rawText,
            outline: record.analysis.outline,
            lang,
          });
        }
        const cleanGrp = sanitizeCatalogGroup(draft.catalogGroup);
        const origResolved = resolveMaterialCatalog(record);
        const catalogChanged =
          origResolved.section !== draft.catalogSection ||
          (origResolved.group ?? '') !== (cleanGrp ?? '');
        const nextDomainLabel =
          !catalogChanged &&
          record.analysis.domainLabel &&
          !isCanonicalCatalogDomainLabel(record.analysis.domainLabel)
            ? record.analysis.domainLabel
            : formatCatalogDomainLabel(draft.catalogSection, cleanGrp);
        // Strip stale pre-baked `i18nEn` & invalidate live cache when source Chinese content is edited
        const { i18nEn: _droppedStaleI18n, ...baseAnalysis } = record.analysis;
        await ctx.store.updateMaterial(record.id, {
          title: draft.title,
          docType: draft.docType,
          moduleTag: draft.moduleTag,
          analysis: {
            ...baseAnalysis,
            docType: draft.docType,
            catalogSection: draft.catalogSection,
            catalogGroup: cleanGrp,
            domainLabel: nextDomainLabel,
            policy: nextPolicy,
            summary: draft.summary.trim() || record.analysis.summary,
            keyPoints: draft.keyPointsText
              .split(/\r?\n/)
              .map((s) => s.trim())
              .filter(Boolean),
            pitfalls: draft.pitfallsText
              .split(/\r?\n/)
              .map((s) => s.trim())
              .filter(Boolean),
          },
        });
        ctx.invalidateLiveTranslation(record.id);
        ctx.editDraft = null;
        ctx.statusNotice = {
          kind: 'info',
          text: pickLangText(lang, '分析内容已更新。', 'Analysis updated.'),
        };
      } catch (err) {
        ctx.statusNotice = {
          kind: 'error',
          text: localizeErrorMessage(ctx.store.getLang(), err, '更新失败。', 'Update failed.'),
        };
      }
      ctx.rerender();
    });
    actions.appendChild(saveBtn);
    card.appendChild(actions);
    return card;
  }

