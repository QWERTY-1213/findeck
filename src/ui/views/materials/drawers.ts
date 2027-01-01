import {
  CATALOG_SECTIONS,
  collectGroupSuggestions,
  formatCatalogDomainLabel,
  getCatalogSectionMeta,
  isCanonicalCatalogDomainLabel,
  resolveMaterialCatalog,
  sanitizeCatalogGroup,
} from '../../../core/catalog';
import { isDynamicCourseMaterial } from '../../../core/dynamicCourse';
import {
  type CatalogSectionId,
  type DocumentType,
  type MaterialRecord,
} from '../../../data/materialsTypes';
import type { LangMode } from '../../../data/types';
import { el, localizeDualMessage, localizeErrorMessage, pickLangText, pickUiText } from '../../dom';
import type { CloudFormDraft, InlineEditDraft, MaterialsViewHost } from './shared';

export function renderPasscodePanel(ctx: MaterialsViewHost, lang: LangMode, currentPasscode: string): HTMLElement {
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
          '输入作者私下授予的访问口令（至少 8 位）即可解锁对应私密规章或课程资料；口令仅驻留页面内存，刷新即清空。',
          'Enter a passcode shared by the author (min 8 chars). Kept strictly in volatile page memory.'
        ),
      })
    );

    const row = el('div', { className: 'materials-inline-form' });
    const input = el('input', {
      className: 'field-input',
      attrs: {
        type: 'password',
        value: currentPasscode,
        placeholder: pickLangText(lang, '输入访问口令...', 'Enter access passcode...'),
        'data-input': 'passcode-unlock',
      },
    }) as HTMLInputElement;
    row.appendChild(input);

    const applyBtn = el('button', {
      className: 'btn btn-primary',
      text: pickLangText(lang, '验证并刷新', 'Unlock & Refresh'),
      attrs: { type: 'button', 'data-action': 'apply-passcode' },
    });
    applyBtn.addEventListener('click', async () => {
      ctx.statusNotice = null;
      await ctx.store.setPasscode(input.value);
      ctx.showPasscodePanel = false;
      ctx.statusNotice = {
        kind: 'info',
        text: input.value.trim()
          ? pickLangText(lang, '已应用访问口令并刷新资料列表。', 'Passcode applied and catalog refreshed.')
          : pickLangText(lang, '已清除访问口令，仅显示公开资料。', 'Passcode cleared; showing public documents only.'),
      };
      ctx.rerender();
    });
    row.appendChild(applyBtn);

    if (currentPasscode) {
      const clearBtn = el('button', {
        className: 'btn btn-sm',
        text: pickLangText(lang, '清除口令', 'Clear'),
        attrs: { type: 'button' },
      });
      clearBtn.addEventListener('click', async () => {
        await ctx.store.setPasscode('');
        ctx.showPasscodePanel = false;
        ctx.rerender();
      });
      row.appendChild(clearBtn);
    }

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

