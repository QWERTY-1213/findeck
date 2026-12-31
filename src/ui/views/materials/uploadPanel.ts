import {
  CATALOG_SECTIONS,
  collectGroupSuggestions,
  formatCatalogDomainLabel,
  getCatalogSectionLabel,
  getCatalogSectionMeta,
  getDefaultDocTypeForSection,
  inferCatalogSection,
  isCanonicalCatalogDomainLabel,
  sanitizeCatalogGroup,
} from '../../../core/catalog';
import {
  type CatalogSectionId,
  type DocumentType,
  MAX_MATERIAL_SIZE_BYTES,
  type MaterialModuleTag,
  type MaterialVisibility,
  MIN_PASSCODE_LENGTH,
} from '../../../data/materialsTypes';
import { MODULES } from '../../../data/modules';
import type { LangMode } from '../../../data/types';
import {
  el,
  formatBytes,
  localizeDualMessage,
  localizeErrorMessage,
  pickLangText,
  pickUiText,
} from '../../dom';
import {
  downloadSamplePackFile,
  getDocTypeLabel,
  type MaterialsViewHost,
} from './shared';

export function renderUploadPanel(ctx: MaterialsViewHost, lang: LangMode): HTMLElement {
    const matState = ctx.store.getMaterialsState();
    const card = el('div', { className: 'card materials-drawer' });

    const topRow = el('div', { className: 'control-row' });
    topRow.appendChild(
      el('h3', {
        className: 'kp-title',
        text: pickLangText(
          lang,
          '双通道导入：Agent 知识包（.findeck.json）或原文件直传',
          'Dual-Channel Import: Agent Pack (.findeck.json) or Raw Document'
        ),
      })
    );
    const dlSampleBtn = el('button', {
      className: 'btn btn-sm',
      text: pickLangText(lang, '下载示范 .findeck.json', 'Download Sample Pack'),
      attrs: { type: 'button' },
    });
    dlSampleBtn.addEventListener('click', () => { void downloadSamplePackFile(lang); });
    topRow.appendChild(dlSampleBtn);
    card.appendChild(topRow);

    const dropzone = el('label', {
      className: 'materials-dropzone',
      attrs: { 'data-dropzone': 'materials' },
    });
    const fileInput = el('input', {
      className: 'sr-only-input',
      attrs: {
        type: 'file',
        accept: '.json,.findeck.json,.md,.markdown,.pdf,.docx,.pptx,.doc,.ppt,.html,.htm,.txt',
        'data-input': 'material-file',
      },
    }) as HTMLInputElement;

    const handleFile = async (file: File): Promise<void> => {
      const seq = ++ctx.fileParseSeq;
      ctx.statusNotice = null;
      if (file.size > MAX_MATERIAL_SIZE_BYTES) {
        ctx.statusNotice = {
          kind: 'error',
          text: pickLangText(lang, '文件超过 15 MB 上限。', 'File exceeds 15 MB size limit.'),
        };
        ctx.rerender();
        return;
      }
      try {
        const buffer = await file.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        const lowerName = file.name.toLowerCase();

        if (lowerName.endsWith('.json')) {
          const [fpMod, dpMod] = await Promise.all([
            import('../../../core/fileParsers'),
            import('../../../core/documentPack'),
          ]);
          const decoded = fpMod.decodeUtf8Bytes(bytes);
          const packRes = dpMod.parseFinDeckPackJson(decoded);
          if (seq !== ctx.fileParseSeq) return;
          if (!packRes.ok) {
            ctx.draft = null;
            ctx.statusNotice = { kind: 'error', text: localizeDualMessage(lang, packRes.error) };
            ctx.rerender();
            return;
          }
          const pack = packRes.pack;
          const inferredSec =
            pack.analysis.catalogSection ??
            ctx.presetCatalogSection ??
            inferCatalogSection({
              docType: pack.docType,
              title: pack.title,
              domainLabel: pack.analysis.domainLabel,
              tags: pack.analysis.tags,
              summary: pack.analysis.summary,
            });
          const inferredGrp =
            pack.analysis.catalogGroup ?? ctx.presetCatalogGroup ?? '';
          ctx.draft = {
            isAgentPack: true,
            parsed: {
              format: 'json',
              parseStatus: 'parsed',
              indexingPolicy: 'indexable',
              mimeType: 'application/json',
              cleanFileName: file.name,
              titleGuess: pack.title,
              rawText: pack.rawText,
              headings: pack.analysis.outline,
            },
            bytes,
            title: pack.title,
            docType: pack.docType,
            catalogSection: inferredSec,
            catalogGroup: inferredGrp,
            moduleTag: pack.moduleTag,
            visibility: pack.visibility,
            passcode: '',
            adminTokenInput: ctx.store.getAdminToken(),
            analysis: pack.analysis,
          };
          const policyCountZh = pack.analysis.policy
            ? `（${pack.analysis.policy.redLines.length} 红线 · ${pack.analysis.policy.decisionRules.length} 判定规则 · ${pack.analysis.policy.procedures.length} 步流程）`
            : '';
          const policyCountEn = pack.analysis.policy
            ? ` (${pack.analysis.policy.redLines.length} red lines · ${pack.analysis.policy.decisionRules.length} rules · ${pack.analysis.policy.procedures.length} steps)`
            : '';
          ctx.statusNotice = {
            kind: 'info',
            text: pickLangText(
              lang,
              `已通过 Schema 校验并载入 Agent 知识包《${pack.title}》${policyCountZh}；可额外附挂原 PDF/DOCX 文件或直接发布。`,
              `Validated Agent pack "${pack.title}"${policyCountEn}. You may attach an optional original PDF/DOCX or publish immediately.`
            ),
          };
          ctx.rerender();
          return;
        }

        const [
          { parseMaterialBytes },
          { browserInflate },
          { parseMarkdownFrontmatter },
          { analyzeMaterialContent },
        ] = await Promise.all([
          import('../../../core/fileParsers'),
          import('../../../adapters/inflate'),
          import('../../../core/documentPack'),
          import('../../../core/materialsAnalyzer'),
        ]);
        const parsed = await parseMaterialBytes(
          file.name,
          file.type || '',
          bytes,
          browserInflate
        );
        if (seq !== ctx.fileParseSeq) return;
        const fm = parsed.format === 'md' ? parseMarkdownFrontmatter(parsed.rawText) : null;
        const presetDocHint =
          !fm?.docType && ctx.presetCatalogSection
            ? getDefaultDocTypeForSection(ctx.presetCatalogSection)
            : undefined;
        const analysis = analyzeMaterialContent({
          fileName: parsed.cleanFileName,
          format: parsed.format,
          text: parsed.rawText,
          headings: parsed.headings,
          warning: parsed.warning,
          docTypeHint: presetDocHint,
          pptxMeta: parsed.pptxMeta,
        });
        const draftSection =
          fm?.catalogSection ??
          ctx.presetCatalogSection ??
          analysis.catalogSection ??
          inferCatalogSection({
            docType: analysis.docType,
            title: fm?.title || parsed.titleGuess,
            domainLabel: analysis.domainLabel,
            tags: analysis.tags,
            summary: analysis.summary,
          });
        const draftGroup =
          fm?.catalogGroup ?? ctx.presetCatalogGroup ?? analysis.catalogGroup ?? '';
        ctx.draft = {
          isAgentPack: false,
          parsed,
          frontmatter: fm ?? undefined,
          bytes,
          title: fm?.title || parsed.titleGuess,
          docType: analysis.docType,
          catalogSection: draftSection,
          catalogGroup: draftGroup,
          moduleTag: analysis.suggestedModule,
          visibility: 'public',
          passcode: '',
          adminTokenInput: ctx.store.getAdminToken(),
          analysis,
        };
        ctx.statusNotice = {
          kind: 'info',
          text: pickLangText(
            lang,
            `已自动解析《${parsed.cleanFileName}》并识别文体为「${getDocTypeLabel(analysis.docType, lang)}」（${analysis.outline.length} 目录、${analysis.keyPoints.length} 要点），可自由切换文体或润色后发布。`,
            `Parsed "${parsed.cleanFileName}" as ${analysis.docType.toUpperCase()}. Review and publish below.`
          ),
        };
      } catch (err) {
        if (seq !== ctx.fileParseSeq) return;
        ctx.draft = null;
        ctx.statusNotice = {
          kind: 'error',
          text: localizeErrorMessage(ctx.store.getLang(), err, '解析文件失败。', 'Failed to parse file.'),
        };
      }
      ctx.rerender();
    };

    fileInput.addEventListener('change', () => {
      const f = fileInput.files?.[0];
      if (f) void handleFile(f);
    });
    dropzone.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropzone.classList.add('dragover');
    });
    dropzone.addEventListener('dragleave', () => {
      dropzone.classList.remove('dragover');
    });
    dropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropzone.classList.remove('dragover');
      const f = e.dataTransfer?.files?.[0];
      if (f) void handleFile(f);
    });

    dropzone.appendChild(fileInput);
    const presetHintSuffix = ctx.presetCatalogSection
      ? pickLangText(
          lang,
          `（将预设归入「${getCatalogSectionLabel(ctx.presetCatalogSection, lang)}${ctx.presetCatalogGroup ? ` / ${ctx.presetCatalogGroup}` : ''}」）`,
          ` (Preset: ${getCatalogSectionLabel(ctx.presetCatalogSection, lang)}${ctx.presetCatalogGroup ? ` / ${ctx.presetCatalogGroup}` : ''})`
        )
      : '';
    dropzone.appendChild(
      el('strong', {
        text: ctx.draft
          ? `${ctx.draft.parsed.cleanFileName} (${formatBytes(ctx.draft.bytes.byteLength)})`
          : pickLangText(
              lang,
              `点击选择或拖拽文件到此处（支持 Word .docx/.doc · PPT .pptx/.ppt · PDF · Markdown · 知识包 .findeck.json，单文件上限 15 MB）${presetHintSuffix}`,
              `Click or drop Word (.docx/.doc), PPT (.pptx/.ppt), PDF, Markdown, or .findeck.json pack (max 15 MB)${presetHintSuffix}`
            ),
      })
    );
    dropzone.appendChild(
      el('span', {
        className: 'search-hit-meta',
        text: pickLangText(
          lang,
          '零费用纯本地解析与安全校验；图片密集型超大 PPT 建议先在 PowerPoint/WPS 压缩图片或导出精简 PDF；内部资料请设为「口令私密」',
          'Parsed locally at zero cost; compress heavy image PPTs or export PDF if > 15 MB; set restricted files to Private'
        ),
      })
    );
    card.appendChild(dropzone);

    if (!ctx.draft) {
      return card;
    }

    const d = ctx.draft;
    if (d.analysis.extractionWarning) {
      card.appendChild(
        el('div', {
          className: 'callout-pitfall',
          text: localizeDualMessage(lang, d.analysis.extractionWarning),
        })
      );
    }

    // Optional original attachment slot for Agent .findeck.json packs
    if (d.isAgentPack) {
      const attachRow = el('div', { className: 'info-banner pack-attach-row' });
      const attachText = el('div');
      attachText.appendChild(
        el('strong', {
          text: d.pairedAttachmentName
            ? pickLangText(lang, `已附挂原文件：${d.pairedAttachmentName}`, `Paired original: ${d.pairedAttachmentName}`)
            : pickLangText(lang, '可选：为此 Agent 知识包附挂原文件（.pdf / .docx / .pptx / .md / .html）', 'Optional: Pair original file (.pdf / .docx / .pptx / .md / .html)'),
        })
      );
      attachText.appendChild(
        el('span', {
          className: 'search-hit-meta',
          text: pickLangText(
            lang,
            '附挂后右栏可直接预览/下载原文件，左栏完整保留 Agent 结构化拆解',
            'Keeps full Agent analysis on the left while enabling original binary preview/download on the right'
          ),
        })
      );
      attachRow.appendChild(attachText);

      const attachLabel = el('label', { className: 'btn btn-sm btn-quant' });
      attachLabel.appendChild(
        document.createTextNode(pickLangText(lang, '选择附挂原件', 'Attach Original'))
      );
      const attachInput = el('input', {
        className: 'sr-only-input',
        attrs: { type: 'file', accept: '.pdf,.docx,.pptx,.md,.html,.htm,.txt' },
      }) as HTMLInputElement;
      attachInput.addEventListener('change', async () => {
        const f = attachInput.files?.[0];
        if (!f) return;
        if (f.size > MAX_MATERIAL_SIZE_BYTES) {
          ctx.statusNotice = {
            kind: 'error',
            text: pickLangText(lang, '附挂原文件超过 15 MB 上限。', 'Attached file exceeds 15 MB limit.'),
          };
          ctx.rerender();
          return;
        }
        const seq = ++ctx.fileParseSeq;
        try {
          const buf = await f.arrayBuffer();
          const bytes = new Uint8Array(buf);
          const [fpMod, infMod] = await Promise.all([import('../../../core/fileParsers'), import('../../../adapters/inflate')]);
          const parsedOrig = await fpMod.parseMaterialBytes(f.name, f.type || '', bytes, infMod.browserInflate);
          if (seq !== ctx.fileParseSeq || ctx.draft !== d) return;
          d.bytes = bytes;
          // Preserve clean Agent pack rawText when attaching binary/PDF/HTML originals
          d.parsed = {
            ...parsedOrig,
            rawText: d.isAgentPack && d.parsed.rawText ? d.parsed.rawText : parsedOrig.rawText,
          };
          d.pairedAttachmentName = parsedOrig.cleanFileName;
          ctx.statusNotice = {
            kind: 'info',
            text: pickLangText(lang, `已附挂原件《${parsedOrig.cleanFileName}》。`, `Attached "${parsedOrig.cleanFileName}".`),
          };
        } catch (err) {
          if (seq !== ctx.fileParseSeq) return;
          ctx.statusNotice = {
            kind: 'error',
            text: localizeErrorMessage(ctx.store.getLang(), err, '附挂原件校验失败。', 'Attachment validation failed.'),
          };
        }
        ctx.rerender();
      });
      attachLabel.appendChild(attachInput);
      attachRow.appendChild(attachLabel);
      card.appendChild(attachRow);
    }

    const formGrid = el('div', { className: 'form-grid' });

    const titleGroup = el('div', { className: 'field-group' });
    titleGroup.appendChild(el('label', { className: 'field-label', text: pickLangText(lang, '资料标题', 'Title') }));
    const titleInput = el('input', {
      className: 'field-input',
      attrs: { type: 'text', value: d.title, 'data-input': 'draft-title' },
    }) as HTMLInputElement;
    titleInput.addEventListener('input', () => {
      d.title = titleInput.value;
    });
    titleGroup.appendChild(titleInput);
    formGrid.appendChild(titleGroup);

    // Document Type selector (polymorphic switch!)
    const dtGroup = el('div', { className: 'field-group' });
    dtGroup.appendChild(el('label', { className: 'field-label', text: pickLangText(lang, '文档类型（决定拆解模板）', 'Document Type') }));
    const dtSelect = el('select', {
      className: 'field-select',
      attrs: { 'data-input': 'draft-doctype' },
    }) as HTMLSelectElement;
    for (const opt of [
      { value: 'policy', label: pickLangText(lang, '规章制度 / 办事手册（6大合规板块）', 'Policy / Handbook (6 Panels)') },
      { value: 'course', label: pickLangText(lang, '学科课件 / 复习讲义（公式·避坑·闪卡）', 'Course / Study Deck') },
      { value: 'general', label: pickLangText(lang, '通用资料 / 研报指南', 'General Document') },
    ]) {
      const o = el('option', { text: opt.label, attrs: { value: opt.value } }) as HTMLOptionElement;
      if (opt.value === d.docType) o.selected = true;
      dtSelect.appendChild(o);
    }
    dtSelect.addEventListener('change', async () => {
      const nextType = dtSelect.value as DocumentType;
      d.docType = nextType;
      if (nextType === 'policy' && !d.analysis.policy) {
        const { extractPolicyAnalysis } = await import('../../../core/documentPack');
        d.analysis = {
          ...d.analysis,
          docType: 'policy',
          policy: extractPolicyAnalysis({
            title: d.title,
            text: d.parsed.rawText,
            frontmatter: d.frontmatter,
            outline: d.analysis.outline,
          }),
        };
      } else {
        d.analysis = { ...d.analysis, docType: nextType };
      }
      ctx.rerender();
    });
    dtGroup.appendChild(dtSelect);
    formGrid.appendChild(dtGroup);

    // Catalog Section selector (5 university sections)
    const secGroup = el('div', { className: 'field-group' });
    secGroup.appendChild(
      el('label', { className: 'field-label', text: pickLangText(lang, '目录大类（左侧导航归属）', 'Catalog Section') })
    );
    const secSelect = el('select', {
      className: 'field-select',
      attrs: { 'data-input': 'draft-catalog-section' },
    }) as HTMLSelectElement;
    for (const sec of CATALOG_SECTIONS) {
      const o = el('option', {
        text: pickUiText(lang, sec.labelZh, sec.labelEn),
        attrs: { value: sec.id },
      }) as HTMLOptionElement;
      if (sec.id === d.catalogSection) o.selected = true;
      secSelect.appendChild(o);
    }
    secSelect.addEventListener('change', async () => {
      const nextSec = secSelect.value as CatalogSectionId;
      d.catalogSection = nextSec;
      // Reconcile docType automatically for raw uploads when user switches university section
      if (!d.isAgentPack) {
        const recommendedType = getDefaultDocTypeForSection(nextSec);
        if (d.docType !== recommendedType) {
          d.docType = recommendedType;
          if (recommendedType === 'policy' && !d.analysis.policy) {
            const { extractPolicyAnalysis } = await import('../../../core/documentPack');
            d.analysis = {
              ...d.analysis,
              docType: 'policy',
              policy: extractPolicyAnalysis({
                title: d.title,
                text: d.parsed.rawText,
                frontmatter: d.frontmatter,
                outline: d.analysis.outline,
              }),
            };
          } else {
            d.analysis = { ...d.analysis, docType: recommendedType };
          }
        }
      }
      ctx.rerender();
    });
    secGroup.appendChild(secSelect);
    formGrid.appendChild(secGroup);

    // Catalog Subgroup / Subject input with autocomplete suggestions
    const grpGroup = el('div', { className: 'field-group' });
    grpGroup.appendChild(
      el('label', {
        className: 'field-label',
        text: pickLangText(lang, '二级分组 / 科目（可自建）', 'Subgroup / Subject (Optional)'),
      })
    );
    const grpListId = 'findeck-upload-group-datalist';
    const secMeta = getCatalogSectionMeta(d.catalogSection);
    const grpInput = el('input', {
      className: 'field-input',
      attrs: {
        type: 'text',
        value: d.catalogGroup,
        list: grpListId,
        maxlength: '32',
        placeholder: pickUiText(lang, secMeta.groupPlaceholderZh, secMeta.groupPlaceholderEn),
        'data-input': 'draft-catalog-group',
      },
    }) as HTMLInputElement;
    grpInput.addEventListener('input', () => {
      d.catalogGroup = grpInput.value;
    });
    const grpDatalist = el('datalist', { attrs: { id: grpListId } });
    for (const sug of collectGroupSuggestions(matState.items, d.catalogSection, lang)) {
      grpDatalist.appendChild(el('option', { attrs: { value: sug } }));
    }
    grpGroup.appendChild(grpInput);
    grpGroup.appendChild(grpDatalist);
    formGrid.appendChild(grpGroup);

    const modGroup = el('div', { className: 'field-group' });
    modGroup.appendChild(el('label', { className: 'field-label', text: pickLangText(lang, '归属模块（内置课程关联）', 'Course Module Tag') }));
    const modSelect = el('select', { className: 'field-select' }) as HTMLSelectElement;
    const modChoices: Array<{ value: MaterialModuleTag; label: string }> = [
      { value: 'general', label: pickLangText(lang, '跨模块 / 独立资料', 'General / Independent') },
      ...MODULES.map((m) => ({
        value: m.id as MaterialModuleTag,
        label: `${m.code} · ${pickLangText(lang, m.titleZh, m.titleEn)}`,
      })),
    ];
    for (const c of modChoices) {
      const opt = el('option', { text: c.label, attrs: { value: c.value } }) as HTMLOptionElement;
      if (c.value === d.moduleTag) opt.selected = true;
      modSelect.appendChild(opt);
    }
    modSelect.addEventListener('change', () => {
      d.moduleTag = modSelect.value as MaterialModuleTag;
    });
    modGroup.appendChild(modSelect);
    formGrid.appendChild(modGroup);

    const visGroup = el('div', { className: 'field-group' });
    visGroup.appendChild(el('label', { className: 'field-label', text: pickLangText(lang, '可见范围', 'Visibility') }));
    const visSelect = el('select', {
      className: 'field-select',
      attrs: { 'data-input': 'draft-visibility' },
    }) as HTMLSelectElement;
    for (const v of [
      { value: 'public', label: pickLangText(lang, '公开可见（所有访问者可见）', 'Public (Visible to all)') },
      { value: 'private', label: pickLangText(lang, '口令私密（需输入口令才可见）', 'Private (Passcode required)') },
    ]) {
      const opt = el('option', { text: v.label, attrs: { value: v.value } }) as HTMLOptionElement;
      if (v.value === d.visibility) opt.selected = true;
      visSelect.appendChild(opt);
    }
    visSelect.addEventListener('change', () => {
      d.visibility = visSelect.value as MaterialVisibility;
      ctx.rerender();
    });
    visGroup.appendChild(visSelect);
    formGrid.appendChild(visGroup);

    if (d.visibility === 'private') {
      const passGroup = el('div', { className: 'field-group' });
      passGroup.appendChild(
        el('label', {
          className: 'field-label',
          text: pickLangText(
            lang,
            `访问口令（至少 ${MIN_PASSCODE_LENGTH} 位，私下发给授权人）`,
            `Access Passcode (min ${MIN_PASSCODE_LENGTH} chars)`
          ),
        })
      );
      const passInput = el('input', {
        className: 'field-input',
        attrs: {
          type: 'password',
          value: d.passcode,
          placeholder: pickLangText(lang, '例如：FinDeck#2026', 'e.g. FinDeck#2026'),
          'data-input': 'draft-passcode',
        },
      }) as HTMLInputElement;
      passInput.addEventListener('input', () => {
        d.passcode = passInput.value;
      });
      passGroup.appendChild(passInput);
      formGrid.appendChild(passGroup);
    }

    if (matState.mode === 'cloud') {
      const adminGroup = el('div', { className: 'field-group tool-card-wide' });
      adminGroup.appendChild(
        el('label', {
          className: 'field-label',
          text: pickLangText(lang, '云端作者管理口令（Admin Token）', 'Cloud Admin Token'),
        })
      );
      const adminInput = el('input', {
        className: 'field-input',
        attrs: {
          type: 'password',
          value: d.adminTokenInput,
          placeholder: 'FINDECK_ADMIN_SECRET',
        },
      }) as HTMLInputElement;
      adminInput.addEventListener('input', () => {
        d.adminTokenInput = adminInput.value;
      });
      adminGroup.appendChild(adminInput);
      formGrid.appendChild(adminGroup);
    }

    const summaryGroup = el('div', { className: 'field-group tool-card-wide' });
    summaryGroup.appendChild(
      el('label', {
        className: 'field-label',
        text: pickLangText(lang, '核心摘要（发布前可手改润色）', 'Executive Summary (editable)'),
      })
    );
    const summaryArea = el('textarea', {
      className: 'field-textarea',
      attrs: { rows: '3', 'data-input': 'draft-summary' },
    }) as HTMLTextAreaElement;
    summaryArea.value = d.analysis.summary;
    summaryArea.addEventListener('input', () => {
      d.analysis = { ...d.analysis, summary: summaryArea.value };
    });
    summaryGroup.appendChild(summaryArea);
    formGrid.appendChild(summaryGroup);

    const kpGroup = el('div', { className: 'field-group' });
    kpGroup.appendChild(
      el('label', {
        className: 'field-label',
        text: pickLangText(lang, '核心要点（每行一条）', 'Key Takeaways (one per line)'),
      })
    );
    const kpArea = el('textarea', {
      className: 'field-textarea',
      attrs: { rows: '3' },
    }) as HTMLTextAreaElement;
    kpArea.value = d.analysis.keyPoints.join('\n');
    kpArea.addEventListener('input', () => {
      d.analysis = {
        ...d.analysis,
        keyPoints: kpArea.value
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean),
      };
    });
    kpGroup.appendChild(kpArea);
    formGrid.appendChild(kpGroup);

    const pitGroup = el('div', { className: 'field-group' });
    pitGroup.appendChild(
      el('label', {
        className: 'field-label',
        text: pickLangText(lang, '避坑 / 警示提醒（每行一条）', 'Pitfalls / Warnings (one per line)'),
      })
    );
    const pitArea = el('textarea', {
      className: 'field-textarea',
      attrs: { rows: '3' },
    }) as HTMLTextAreaElement;
    pitArea.value = d.analysis.pitfalls.join('\n');
    pitArea.addEventListener('input', () => {
      d.analysis = {
        ...d.analysis,
        pitfalls: pitArea.value
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean),
      };
    });
    pitGroup.appendChild(pitArea);
    formGrid.appendChild(pitGroup);

    card.appendChild(formGrid);

    const cloudBlocksNewFmt =
      matState.mode === 'cloud' && !ctx.store.cloudSupportsFormat(d.parsed.format);

    if (cloudBlocksNewFmt) {
      const lockNotice = el('div', { className: 'callout-pitfall' });
      lockNotice.appendChild(
        el('span', {
          className: 'callout-label',
          text: pickLangText(lang, 'Wave 0 本地优先提示', 'Wave 0 Local-First Notice'),
        })
      );
      lockNotice.appendChild(
        document.createTextNode(
          pickLangText(
            lang,
            `当前连接的云端为 v3.1 后端，暂未开通 .${d.parsed.format} 云端同步（待 Wave 1A 云端迁移上线后解锁）。点击下方按钮可保留当前云端配置与会话口令，同时将此文件直接保存在本机 IndexedDB 离线库中阅读。`,
            `Connected v3.1 cloud backend does not yet accept .${d.parsed.format} (scheduled for Wave 1A). Save directly to your local IndexedDB library below without disconnecting your cloud configuration.`
          )
        )
      );
      card.appendChild(lockNotice);
    }

    const actions = el('div', { className: 'kp-actions' });

    if (cloudBlocksNewFmt) {
      const saveLocalOnlyBtn = el('button', {
        className: 'btn btn-primary',
        text: ctx.busy
          ? pickLangText(lang, '正在保存到本机...', 'Saving Locally...')
          : pickLangText(lang, '保留云端配置 · 仅保存至本机离线库', 'Keep Cloud · Save Locally Only'),
        attrs: { type: 'button', 'data-action': 'save-local-only-wave0' },
      });
      saveLocalOnlyBtn.disabled = ctx.busy || ctx.aiAnalyzing;
      saveLocalOnlyBtn.addEventListener('click', async () => {
        if (d.visibility === 'private' && d.passcode.trim().length < MIN_PASSCODE_LENGTH) {
          ctx.statusNotice = {
            kind: 'error',
            text: pickLangText(
              lang,
              `设为「口令私密」时访问口令至少需要 ${MIN_PASSCODE_LENGTH} 位字符。`,
              `Private passcode must be at least ${MIN_PASSCODE_LENGTH} characters.`
            ),
          };
          ctx.rerender();
          return;
        }
        ctx.busy = true;
        ctx.statusNotice = null;
        ctx.rerender();
        try {
          const cleanGrp = sanitizeCatalogGroup(d.catalogGroup);
          const preserveCustomDomain =
            d.isAgentPack &&
            d.analysis.domainLabel &&
            !isCanonicalCatalogDomainLabel(d.analysis.domainLabel) &&
            d.analysis.catalogSection === d.catalogSection &&
            (d.analysis.catalogGroup ?? '') === (cleanGrp ?? '');
          const nextDomainLabel = preserveCustomDomain
            ? d.analysis.domainLabel
            : formatCatalogDomainLabel(d.catalogSection, cleanGrp);
          await ctx.store.uploadMaterialLocalOnly({
            title: d.title.trim() || d.parsed.cleanFileName,
            fileName: d.parsed.cleanFileName,
            format: d.parsed.format,
            parseStatus: d.parsed.parseStatus,
            indexingPolicy: d.parsed.indexingPolicy,
            mimeType: d.parsed.mimeType,
            bytes: d.bytes,
            docType: d.docType,
            moduleTag: d.moduleTag,
            visibility: d.visibility,
            passcode: d.visibility === 'private' ? d.passcode.trim() : undefined,
            analysis: {
              ...d.analysis,
              docType: d.docType,
              catalogSection: d.catalogSection,
              catalogGroup: cleanGrp,
              domainLabel: nextDomainLabel,
            },
            rawText: d.parsed.rawText,
          });
          ctx.draft = null;
          ctx.presetCatalogSection = null;
          ctx.presetCatalogGroup = null;
          ctx.showUploadPanel = false;
          ctx.resetRecordTransientState();
          ctx.statusNotice = {
            kind: 'info',
            text: pickLangText(
              lang,
              '已保存至本机 IndexedDB 离线库并加入总览导航（原有云端配置与会话口令已完整保留）。',
              'Saved to Local IndexedDB and indexed in Hub while preserving your cloud connection.'
            ),
          };
        } catch (err) {
          ctx.statusNotice = {
            kind: 'error',
            text: localizeErrorMessage(ctx.store.getLang(), err, '本机保存失败。', 'Failed to save locally.'),
          };
        } finally {
          ctx.busy = false;
          ctx.rerender();
        }
      });
      actions.appendChild(saveLocalOnlyBtn);
    }

    // Optional Author-only Cloud AI Deep Decomposition button
    if (matState.mode === 'cloud' && !d.isAgentPack && !cloudBlocksNewFmt && d.parsed.parseStatus !== 'legacy_binary') {
      const aiBtn = el('button', {
        className: 'btn btn-sm btn-quant',
        text: ctx.aiAnalyzing
          ? pickLangText(lang, '云端 AI 深度拆解中...', 'Running Cloud AI...')
          : pickLangText(lang, '云端 AI 深度拆解（作者可选）', 'Cloud AI Enhance (Author Only)'),
        attrs: { type: 'button', 'data-action': 'cloud-ai-analyze' },
      });
      aiBtn.disabled = ctx.aiAnalyzing || ctx.busy;
      aiBtn.addEventListener('click', async () => {
        ctx.aiAnalyzing = true;
        ctx.statusNotice = null;
        ctx.rerender();
        const res = await ctx.store.analyzeMaterialWithCloudAi(
          { title: d.title, docType: d.docType, text: d.parsed.rawText },
          d.adminTokenInput
        );
        ctx.aiAnalyzing = false;
        if (res.ok && res.analysis) {
          d.analysis = {
            ...d.analysis,
            ...res.analysis,
            outline: res.analysis.outline.length > 0 ? res.analysis.outline : d.analysis.outline,
            charCount: d.analysis.charCount,
            wordCount: d.analysis.wordCount,
            estimatedReadMinutes: d.analysis.estimatedReadMinutes,
          };
          ctx.statusNotice = {
            kind: 'info',
            text: pickLangText(lang, '已完成云端 AI 深度拆解，请在上方复核后发布。', 'Cloud AI analysis applied. Review and publish.'),
          };
        } else {
          ctx.statusNotice = {
            kind: 'info',
            text: res.message
              ? localizeDualMessage(lang, res.message)
              : pickLangText(lang, '已保留本地零费用确定性解析，可直接发布。', 'Kept local deterministic analysis.'),
          };
        }
        ctx.rerender();
      });
      actions.appendChild(aiBtn);
    }

    if (!cloudBlocksNewFmt) {
      const publishBtn = el('button', {
        className: 'btn btn-primary',
        text: ctx.busy
          ? pickLangText(lang, '正在发布...', 'Publishing...')
          : matState.mode === 'cloud'
            ? pickLangText(lang, '确认发布到云端', 'Publish to Cloud')
            : pickLangText(lang, '保存到本地工作台', 'Save to Local Workbench'),
        attrs: { type: 'button', 'data-action': 'publish-material' },
      });
      publishBtn.disabled = ctx.busy || ctx.aiAnalyzing;
      publishBtn.addEventListener('click', async () => {
        if (d.visibility === 'private' && d.passcode.trim().length < MIN_PASSCODE_LENGTH) {
          ctx.statusNotice = {
            kind: 'error',
            text: pickLangText(
              lang,
              `设为「口令私密」时访问口令至少需要 ${MIN_PASSCODE_LENGTH} 位字符。`,
              `Private passcode must be at least ${MIN_PASSCODE_LENGTH} characters.`
            ),
          };
          ctx.rerender();
          return;
        }

        ctx.busy = true;
        ctx.statusNotice = null;
        ctx.rerender();
        try {
          const cleanGrp = sanitizeCatalogGroup(d.catalogGroup);
          const preserveCustomDomain =
            d.isAgentPack &&
            d.analysis.domainLabel &&
            !isCanonicalCatalogDomainLabel(d.analysis.domainLabel) &&
            d.analysis.catalogSection === d.catalogSection &&
            (d.analysis.catalogGroup ?? '') === (cleanGrp ?? '');
          const nextDomainLabel = preserveCustomDomain
            ? d.analysis.domainLabel
            : formatCatalogDomainLabel(d.catalogSection, cleanGrp);
          await ctx.store.uploadMaterial(
            {
              title: d.title.trim() || d.parsed.cleanFileName,
              fileName: d.parsed.cleanFileName,
              format: d.parsed.format,
              parseStatus: d.parsed.parseStatus,
              indexingPolicy: d.parsed.indexingPolicy,
              mimeType: d.parsed.mimeType,
              bytes: d.bytes,
              docType: d.docType,
              moduleTag: d.moduleTag,
              visibility: d.visibility,
              passcode: d.visibility === 'private' ? d.passcode.trim() : undefined,
              analysis: {
                ...d.analysis,
                docType: d.docType,
                catalogSection: d.catalogSection,
                catalogGroup: cleanGrp,
                domainLabel: nextDomainLabel,
              },
              rawText: d.parsed.rawText,
            },
            matState.mode === 'cloud' ? d.adminTokenInput : undefined
          );
          ctx.draft = null;
          ctx.presetCatalogSection = null;
          ctx.presetCatalogGroup = null;
          ctx.showUploadPanel = false;
          ctx.resetRecordTransientState();
          ctx.statusNotice = {
            kind: 'info',
            text: pickLangText(
              lang,
              matState.mode === 'cloud'
                ? '文档已发布到云端，已自动加入总览导航矩阵并支持多端查看。'
                : '文档已保存到本地 IndexedDB，并已同步加入「总览导航」目录。',
              matState.mode === 'cloud'
                ? 'Document published to cloud and indexed in Directory Hub.'
                : 'Document saved to Local IndexedDB and indexed in Directory Hub.'
            ),
          };
        } catch (err) {
          ctx.statusNotice = {
            kind: 'error',
            text: localizeErrorMessage(ctx.store.getLang(), err, '发布失败。', 'Publish failed.'),
          };
        } finally {
          ctx.busy = false;
          ctx.rerender();
        }
      });
      actions.appendChild(publishBtn);
    }

    const cancelBtn = el('button', {
      className: 'btn btn-sm',
      text: pickLangText(lang, '清空草稿', 'Clear Draft'),
      attrs: { type: 'button' },
    });
    cancelBtn.addEventListener('click', () => {
      ctx.fileParseSeq += 1;
      ctx.draft = null;
      ctx.statusNotice = null;
      ctx.rerender();
    });
    actions.appendChild(cancelBtn);

    card.appendChild(actions);
    return card;
  }

