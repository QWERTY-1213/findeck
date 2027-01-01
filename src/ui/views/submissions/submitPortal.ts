import { computeBytesSha256Hex } from '../../../adapters/submissions';
import {
  rotateKeysOnFileChange,
  sanitizeSubmissionMetadataFields,
} from '../../../core/submissionProtocol';
import type { LangMode } from '../../../data/types';
import { el, formatBytes, localizeErrorMessage, pickLangText, pickUiText } from '../../dom';
import type { SubmissionsPanelHost } from './types';

export function renderSubmitPortal(ctx: SubmissionsPanelHost, container: HTMLElement, lang: LangMode): void {
    const seg = el('div', { className: 'segmented submissions-seg' });
    const uploadTabBtn = el('button', {
      className: `seg-btn${ctx.submitSubTab === 'upload' ? ' active' : ''}`,
      text: pickUiText(lang, '投递资料', 'Submit Material'),
      attrs: { type: 'button' },
    });
    uploadTabBtn.addEventListener('click', () => {
      ctx.submitSubTab = 'upload';
      ctx.render();
    });
    const receiptTabBtn = el('button', {
      className: `seg-btn${ctx.submitSubTab === 'receipt' ? ' active' : ''}`,
      text: pickUiText(lang, '回执查询 / 撤回 / 恢复', 'Receipt / Withdraw / Recover'),
      attrs: { type: 'button' },
    });
    receiptTabBtn.addEventListener('click', () => {
      ctx.submitSubTab = 'receipt';
      ctx.render();
    });
    seg.appendChild(uploadTabBtn);
    seg.appendChild(receiptTabBtn);
    container.appendChild(seg);

    if (ctx.submitSubTab === 'receipt') {
      renderReceiptTab(ctx, container, lang);
      return;
    }

    // Campaign loader row
    const campRow = el('div', { className: 'submissions-grid-2' });
    const slugGroup = el('div', { className: 'field-group' });
    slugGroup.appendChild(el('label', { className: 'field-label', text: pickUiText(lang, '投稿箱标识 (Slug)', 'Campaign Slug') }));
    const slugInline = el('div', { className: 'submissions-inline-row' });
    const slugInput = el('input', {
      className: 'field-input',
      attrs: { type: 'text', value: ctx.campaignSlug, placeholder: 'e.g. course-a7x3k9m2' },
    }) as HTMLInputElement;
    slugInput.addEventListener('input', () => {
      ctx.campaignSlug = slugInput.value;
    });
    const loadCampBtn = el('button', {
      className: 'btn btn-sm',
      text: pickUiText(lang, '加载活动', 'Load'),
      attrs: { type: 'button' },
    });
    loadCampBtn.disabled = ctx.busy;
    loadCampBtn.addEventListener('click', () => void ctx.loadPublicCampaign());
    slugInline.appendChild(slugInput);
    slugInline.appendChild(loadCampBtn);
    slugGroup.appendChild(slugInline);
    campRow.appendChild(slugGroup);

    const codeGroup = el('div', { className: 'field-group' });
    codeGroup.appendChild(el('label', { className: 'field-label', text: pickUiText(lang, '活动投稿码 (>= 8 位)', 'Intake Code (>= 8 chars)') }));
    const codeInput = el('input', {
      className: 'field-input',
      attrs: { type: 'password', value: ctx.intakeCode, placeholder: pickUiText(lang, '向老师或管理员获取投稿码', 'Enter campaign intake code') },
    }) as HTMLInputElement;
    codeInput.addEventListener('input', () => {
      ctx.intakeCode = codeInput.value;
    });
    codeGroup.appendChild(codeInput);
    campRow.appendChild(codeGroup);
    container.appendChild(campRow);

    if (ctx.loadedCampaign) {
      const info = el('div', { className: 'callout-note submissions-camp-banner' });
      info.appendChild(el('strong', { text: ctx.loadedCampaign.title }));
      if (ctx.loadedCampaign.description) {
        info.appendChild(el('div', { text: ctx.loadedCampaign.description }));
      }
      info.appendChild(
        el('div', {
          className: 'submissions-meta-line',
          text: `${pickUiText(lang, '单文件上限', 'Max size')}: ${formatBytes(ctx.loadedCampaign.maxFileBytes)} · ${pickUiText(lang, '允许格式', 'Formats')}: ${ctx.loadedCampaign.allowedFormats.join(', ')}`,
        })
      );
      container.appendChild(info);
    }

    // File input + zero-traffic client precheck
    const fileGroup = el('div', { className: 'field-group' });
    fileGroup.appendChild(
      el('label', {
        className: 'field-label',
        text: pickUiText(lang, '选择文件（前端零流量安全预检 + SHA-256 计算）', 'Select File (Zero-Traffic Client Pre-Check + SHA-256)'),
      })
    );
    const fileInput = el('input', {
      className: 'field-input',
      attrs: { type: 'file', accept: '.md,.pdf,.docx,.pptx,.doc,.ppt,.html,.htm,.txt,.json' },
    }) as HTMLInputElement;
    fileInput.addEventListener('change', async () => {
      const f = fileInput.files?.[0];
      if (!f) return;
      ctx.busy = true;
      ctx.notice = null;
      ctx.render();
      try {
        const bytes = new Uint8Array(await f.arrayBuffer());
        const [
          { parseMaterialBytes },
          { browserInflate },
          { analyzeMaterialContent },
        ] = await Promise.all([
          import('../../../core/fileParsers'),
          import('../../../adapters/inflate'),
          import('../../../core/materialsAnalyzer'),
        ]);
        const parsed = await parseMaterialBytes(f.name, f.type, bytes, browserInflate);
        const sha256 = await computeBytesSha256Hex(bytes);
        const analysis = analyzeMaterialContent({
          fileName: parsed.cleanFileName,
          format: parsed.format,
          text: parsed.rawText,
          headings: parsed.headings,
          warning: parsed.warning,
          lang,
        });
        ctx.draftFile = {
          fileName: parsed.cleanFileName,
          format: parsed.format,
          bytes,
          sha256,
          titleGuess: parsed.titleGuess,
          rawText: parsed.rawText,
          docType: analysis.docType,
          analysisSummary: analysis.summary,
          draftAnalysis: analysis,
        };
        if (!ctx.titleInput.trim()) ctx.titleInput = parsed.titleGuess;
        ctx.docType = ctx.loadedCampaign?.defaultDocType ?? analysis.docType;
        ctx.keyBundle = rotateKeysOnFileChange(
          ctx.keyBundle,
          parsed.cleanFileName,
          bytes.byteLength,
          sha256,
          ctx.campaignSlug
        );
        ctx.notice = {
          kind: 'info',
          text: pickLangText(
            lang,
            `预检通过：${parsed.cleanFileName}（${formatBytes(bytes.byteLength)}，SHA-256 前缀 ${sha256.slice(0, 12)}）。`,
            `Pre-check passed: ${parsed.cleanFileName} (${formatBytes(bytes.byteLength)}, SHA-256 ${sha256.slice(0, 12)}).`
          ),
        };
      } catch (err) {
        ctx.draftFile = null;
        ctx.notice = {
          kind: 'error',
          text: localizeErrorMessage(ctx.store.getLang(), err, '文件预检失败。', 'Pre-check failed.'),
        };
      } finally {
        ctx.busy = false;
        ctx.render();
      }
    });
    fileGroup.appendChild(fileInput);
    container.appendChild(fileGroup);

    // Metadata fields
    const metaGrid = el('div', { className: 'submissions-grid-2' });
    const titleGroup = el('div', { className: 'field-group' });
    titleGroup.appendChild(el('label', { className: 'field-label', text: pickUiText(lang, '资料标题', 'Document Title') }));
    const titleEl = el('input', {
      className: 'field-input',
      attrs: { type: 'text', value: ctx.titleInput, maxlength: '140', placeholder: pickUiText(lang, '例如：第 4 章 期权定价课堂笔记', 'e.g. Chapter 4 Option Pricing Notes') },
    }) as HTMLInputElement;
    titleEl.addEventListener('input', () => {
      ctx.titleInput = titleEl.value;
    });
    titleGroup.appendChild(titleEl);
    metaGrid.appendChild(titleGroup);

    const aliasGroup = el('div', { className: 'field-group' });
    aliasGroup.appendChild(el('label', { className: 'field-label', text: pickUiText(lang, '可选署名/昵称（勿填真实学号/手机号）', 'Optional Alias (No Student ID / Phone)') }));
    const aliasEl = el('input', {
      className: 'field-input',
      attrs: { type: 'text', value: ctx.submitterAlias, maxlength: '40', placeholder: pickUiText(lang, '可留空匿名', 'Optional') },
    }) as HTMLInputElement;
    aliasEl.addEventListener('input', () => {
      ctx.submitterAlias = aliasEl.value;
    });
    aliasGroup.appendChild(aliasEl);
    metaGrid.appendChild(aliasGroup);
    container.appendChild(metaGrid);

    const noteGroup = el('div', { className: 'field-group' });
    noteGroup.appendChild(el('label', { className: 'field-label', text: pickUiText(lang, '给审核者的备注（可选，<= 500 字）', 'Note to Reviewer (optional)') }));
    const noteEl = el('textarea', {
      className: 'field-input',
      attrs: { rows: '2', maxlength: '500', placeholder: pickUiText(lang, '补充来源、适用章节或注意事项', 'Source, chapter scope, or notes') },
    }) as HTMLTextAreaElement;
    noteEl.value = ctx.submitterNote;
    noteEl.addEventListener('input', () => {
      ctx.submitterNote = noteEl.value;
    });
    noteGroup.appendChild(noteEl);
    container.appendChild(noteGroup);

    // Explicit opt-in personal device receipt checkbox (default UNCHECKED to protect shared classroom PCs)
    const optInLabel = el('label', { className: 'submissions-checkbox-row' });
    const optInCb = el('input', { attrs: { type: 'checkbox' } }) as HTMLInputElement;
    optInCb.checked = ctx.rememberOnPersonalDevice;
    optInCb.addEventListener('change', () => {
      ctx.rememberOnPersonalDevice = optInCb.checked;
    });
    optInLabel.appendChild(optInCb);
    optInLabel.appendChild(
      el('span', {
        text: pickUiText(
          lang,
          '在个人设备记住回执（公共/教室电脑请勿勾选；默认仅一次性显示）',
          'Remember receipt on this personal device (leave unchecked on shared/classroom PCs)'
        ),
      })
    );
    container.appendChild(optInLabel);

    const submitActions = el('div', { className: 'kp-actions' });
    const submitBtn = el('button', {
      className: 'btn btn-primary',
      text: ctx.busy ? pickUiText(lang, '正在加密投递...', 'Submitting...') : pickUiText(lang, '安全单向投递', 'Submit Quarantined File'),
      attrs: { type: 'button', 'data-action': 'submit-quarantine-file' },
    });
    submitBtn.disabled = ctx.busy || !ctx.draftFile || !ctx.campaignSlug.trim() || ctx.intakeCode.trim().length < 8;
    submitBtn.addEventListener('click', () => void ctx.handleSubmit());
    submitActions.appendChild(submitBtn);
    container.appendChild(submitActions);

    // Disposable Receipt Card
    if (ctx.lastReceipt) {
      const card = el('div', { className: 'card submissions-receipt-card' });
      card.appendChild(
        el('h4', {
          className: 'kp-title',
          text: pickUiText(lang, '投递成功 · 请妥善保存一次性回执', 'Submission Received · Save Your One-Time Receipt'),
        })
      );
      const summaryText = `Submission ID: ${ctx.lastReceipt.submissionId}\nCampaign: ${ctx.lastReceiptCampaignSlug || ctx.campaignSlug}\nReceipt Token: ${ctx.lastReceiptToken}\nIdempotency Key: ${ctx.lastIdempotencyKey}\nSHA-256: ${ctx.lastReceipt.contentSha256}`;
      card.appendChild(el('pre', { className: 'submissions-receipt-pre', text: summaryText }));
      const copyBtn = el('button', {
        className: 'btn btn-sm btn-primary',
        text: pickUiText(lang, '复制完整回执', 'Copy Receipt'),
        attrs: { type: 'button' },
      });
      copyBtn.addEventListener('click', () => {
        if (!navigator.clipboard?.writeText) {
          ctx.notice = { kind: 'error', text: pickUiText(lang, '当前浏览器不支持剪贴板 API，请手动选中复制。', 'Clipboard API unavailable; please copy manually.') };
          ctx.render();
          return;
        }
        navigator.clipboard
          .writeText(summaryText)
          .then(() => {
            ctx.notice = { kind: 'info', text: pickUiText(lang, '回执已复制到剪贴板。', 'Receipt copied to clipboard.') };
            ctx.render();
          })
          .catch(() => {
            ctx.notice = { kind: 'error', text: pickUiText(lang, '剪贴板写入被拒绝，请手动选中上方回执复制。', 'Clipboard write denied; copy receipt manually.') };
            ctx.render();
          });
      });
      card.appendChild(copyBtn);
      container.appendChild(card);
    }
  }

export async function handleSubmit(ctx: SubmissionsPanelHost): Promise<void> {
    if (!ctx.draftFile) return;
    ctx.busy = true;
    ctx.notice = null;
    ctx.render();
    try {
      const targetSlug = ctx.campaignSlug.trim().toLowerCase();
      const keys = rotateKeysOnFileChange(
        ctx.keyBundle,
        ctx.draftFile.fileName,
        ctx.draftFile.bytes.byteLength,
        ctx.draftFile.sha256,
        targetSlug
      );
      ctx.keyBundle = keys;
      const fields = sanitizeSubmissionMetadataFields({
        title: ctx.titleInput || ctx.draftFile.titleGuess,
        submitterAlias: ctx.submitterAlias,
        submitterNote: ctx.submitterNote,
      });
      const repo = ctx.store.getSubmissionsRepo();
      const res = await repo.submitMaterial({
        campaignSlug: targetSlug,
        intakeCode: ctx.intakeCode.trim(),
        receiptToken: keys.receiptToken,
        idempotencyKey: keys.idempotencyKey,
        contentSha256: ctx.draftFile.sha256,
        title: fields.title || ctx.draftFile.fileName,
        fileName: ctx.draftFile.fileName,
        format: ctx.draftFile.format,
        docType: ctx.docType,
        moduleTag: ctx.moduleTag,
        submitterAlias: fields.submitterAlias,
        submitterNote: fields.submitterNote,
        bytes: ctx.draftFile.bytes,
        draftAnalysis: ctx.draftFile.draftAnalysis,
        previewExcerpt: ctx.draftFile.rawText.slice(0, 8000),
      });
      ctx.lastReceipt = res;
      ctx.lastReceiptCampaignSlug = targetSlug;
      ctx.lastReceiptToken = keys.receiptToken;
      ctx.lastIdempotencyKey = keys.idempotencyKey;
      ctx.lookupSubId = res.submissionId;
      ctx.lookupToken = keys.receiptToken;
      ctx.lookupIdemKey = keys.idempotencyKey;
      ctx.lookupSlug = ctx.campaignSlug.trim().toLowerCase();

      if (ctx.rememberOnPersonalDevice) {
        ctx.saveReceiptOptIn({
          submissionId: res.submissionId,
          campaignSlug: ctx.campaignSlug.trim().toLowerCase(),
          receiptToken: keys.receiptToken,
          idempotencyKey: keys.idempotencyKey,
          fileName: res.fileName,
          title: fields.title || res.fileName,
          contentSha256: res.contentSha256,
          submittedAt: Date.now(),
          expiresAt: res.expiresAt,
        });
      }
      ctx.notice = {
        kind: 'info',
        text: res.idempotentReplay
          ? pickUiText(ctx.store.getLang(), '已命中幂等重放，返回原投递回执（未重复扣配额）。', 'Idempotent replay matched existing receipt.')
          : pickUiText(ctx.store.getLang(), '已安全投递至隔离审核区，等待站长核验。', 'Submitted to quarantine review inbox.'),
      };
    } catch (err) {
      ctx.notice = { kind: 'error', text: ctx.formatError(err) };
    } finally {
      ctx.busy = false;
      ctx.render();
    }
  }

export function renderReceiptTab(ctx: SubmissionsPanelHost, container: HTMLElement, lang: LangMode): void {
    const saved = ctx.loadSavedReceipts();
    if (saved.length > 0) {
      const savedCard = el('div', { className: 'card submissions-saved-box' });
      const top = el('div', { className: 'control-row' });
      top.appendChild(el('strong', { text: pickUiText(lang, '本机已选记住的回执', 'Saved Personal Receipts') }));
      const clearBtn = el('button', {
        className: 'btn btn-sm btn-danger',
        text: pickUiText(lang, '清空本机回执', 'Clear Saved'),
        attrs: { type: 'button' },
      });
      clearBtn.addEventListener('click', () => {
        ctx.clearSavedReceipts();
        ctx.render();
      });
      top.appendChild(clearBtn);
      savedCard.appendChild(top);
      for (const item of saved) {
        const row = el('button', {
          className: 'btn btn-sm',
          text: `${item.title} (${item.submissionId})`,
          attrs: { type: 'button' },
        });
        row.addEventListener('click', () => {
          ctx.lookupSubId = item.submissionId;
          ctx.lookupToken = item.receiptToken;
          ctx.lookupIdemKey = item.idempotencyKey;
          ctx.lookupSlug = item.campaignSlug;
          ctx.render();
        });
        savedCard.appendChild(row);
      }
      container.appendChild(savedCard);
    }

    const grid = el('div', { className: 'submissions-grid-2' });
    const idGroup = el('div', { className: 'field-group' });
    idGroup.appendChild(el('label', { className: 'field-label', text: pickUiText(lang, '投稿编号 (Submission ID)', 'Submission ID') }));
    const idInput = el('input', {
      className: 'field-input',
      attrs: { type: 'text', value: ctx.lookupSubId, placeholder: 'sub_...' },
    }) as HTMLInputElement;
    idInput.addEventListener('input', () => {
      ctx.lookupSubId = idInput.value;
    });
    idGroup.appendChild(idInput);
    grid.appendChild(idGroup);

    const tokGroup = el('div', { className: 'field-group' });
    tokGroup.appendChild(el('label', { className: 'field-label', text: pickUiText(lang, '回执令牌 (64 位 hex)', 'Receipt Token (64-hex)') }));
    const tokInput = el('input', {
      className: 'field-input',
      attrs: { type: 'password', value: ctx.lookupToken },
    }) as HTMLInputElement;
    tokInput.addEventListener('input', () => {
      ctx.lookupToken = tokInput.value;
    });
    tokGroup.appendChild(tokInput);
    grid.appendChild(tokGroup);
    container.appendChild(grid);

    const actions = el('div', { className: 'kp-actions' });
    const queryBtn = el('button', {
      className: 'btn btn-primary btn-sm',
      text: pickUiText(lang, '查询审核状态', 'Check Status'),
      attrs: { type: 'button' },
    });
    queryBtn.disabled = ctx.busy || !ctx.lookupSubId.trim() || !ctx.lookupToken.trim();
    queryBtn.addEventListener('click', async () => {
      ctx.busy = true;
      ctx.notice = null;
      ctx.render();
      try {
        const res = await ctx.store
          .getSubmissionsRepo()
          .getSubmissionStatus(ctx.lookupSubId.trim(), ctx.lookupToken.trim());
        ctx.lookupStatusResult = res;
        if (!res) {
          ctx.notice = { kind: 'error', text: pickUiText(lang, '未找到对应回执或该稿件已擦除。', 'Receipt not found or erased.') };
        }
      } catch (err) {
        ctx.notice = { kind: 'error', text: ctx.formatError(err) };
      } finally {
        ctx.busy = false;
        ctx.render();
      }
    });
    actions.appendChild(queryBtn);

    const withdrawBtn = el('button', {
      className: 'btn btn-danger btn-sm',
      text: pickUiText(lang, '撤回待审投稿', 'Withdraw Pending'),
      attrs: { type: 'button' },
    });
    withdrawBtn.disabled = ctx.busy || !ctx.lookupSubId.trim() || !ctx.lookupToken.trim();
    withdrawBtn.addEventListener('click', async () => {
      ctx.busy = true;
      ctx.notice = null;
      ctx.render();
      try {
        await ctx.store
          .getSubmissionsRepo()
          .withdrawSubmission(ctx.lookupSubId.trim(), ctx.lookupToken.trim());
        ctx.lookupStatusResult = null;
        ctx.notice = { kind: 'info', text: pickUiText(lang, '已撤回投稿并触发隔离原件清理。', 'Submission withdrawn and queued for cleanup.') };
      } catch (err) {
        ctx.notice = { kind: 'error', text: ctx.formatError(err) };
      } finally {
        ctx.busy = false;
        ctx.render();
      }
    });
    actions.appendChild(withdrawBtn);
    container.appendChild(actions);

    if (ctx.lookupStatusResult) {
      const s = ctx.lookupStatusResult;
      const box = el('div', { className: 'callout-note' });
      box.appendChild(el('strong', { text: `${s.title} · [${s.status.toUpperCase()}]` }));
      if (s.reviewNote) {
        box.appendChild(el('div', { text: `${pickUiText(lang, '审核意见', 'Review Note')}: ${s.reviewNote}` }));
      }
      if (s.publishedMaterialId) {
        const jump = el('button', {
          className: 'btn btn-sm btn-primary',
          text: pickUiText(lang, '直达已发布资料', 'Open Published Material'),
          attrs: { type: 'button' },
        });
        jump.addEventListener('click', () => {
          ctx.close();
          ctx.store.jumpToMaterial(s.publishedMaterialId!);
        });
        box.appendChild(jump);
      }
      container.appendChild(box);
    }

    // Recovery by Idempotency Key (survives campaign close / code rotation)
    const recBox = el('div', { className: 'card submissions-recover-box' });
    recBox.appendChild(
      el('h4', {
        className: 'kp-title',
        text: pickUiText(lang, '断网/关箱回执恢复（凭幂等键 + 回执令牌）', 'Lost-Response Recovery (by Idempotency Key)'),
      })
    );
    const recGrid = el('div', { className: 'submissions-grid-2' });
    const recSlug = el('input', {
      className: 'field-input',
      attrs: { type: 'text', value: ctx.lookupSlug, placeholder: 'Campaign slug' },
    }) as HTMLInputElement;
    recSlug.addEventListener('input', () => {
      ctx.lookupSlug = recSlug.value;
    });
    const recKey = el('input', {
      className: 'field-input',
      attrs: { type: 'text', value: ctx.lookupIdemKey, placeholder: 'Idempotency UUID' },
    }) as HTMLInputElement;
    recKey.addEventListener('input', () => {
      ctx.lookupIdemKey = recKey.value;
    });
    recGrid.appendChild(recSlug);
    recGrid.appendChild(recKey);
    recBox.appendChild(recGrid);
    const recBtn = el('button', {
      className: 'btn btn-sm',
      text: pickUiText(lang, '恢复回执编号', 'Recover Receipt'),
      attrs: { type: 'button' },
    });
    recBtn.disabled = ctx.busy || !ctx.lookupSlug.trim() || !ctx.lookupIdemKey.trim() || !ctx.lookupToken.trim();
    recBtn.addEventListener('click', async () => {
      ctx.busy = true;
      ctx.notice = null;
      ctx.render();
      try {
        const res = await ctx.store
          .getSubmissionsRepo()
          .recoverByIdempotency(ctx.lookupSlug.trim(), ctx.lookupIdemKey.trim(), ctx.lookupToken.trim());
        if (res.kind === 'committed') {
          ctx.lookupSubId = res.receipt.submissionId;
          ctx.notice = {
            kind: 'info',
            text: pickUiText(
              lang,
              `已恢复投稿编号：${res.receipt.submissionId}（状态：${res.receipt.status}）`,
              `Recovered submission ID: ${res.receipt.submissionId} (status: ${res.receipt.status})`
            ),
          };
        } else if (res.kind === 'in_flight') {
          ctx.notice = {
            kind: 'info',
            text: pickUiText(
              lang,
              `投递仍在处理中，请 ${res.retryAfterSec} 秒后重试。`,
              `Submission is still processing; please retry in ${res.retryAfterSec}s.`
            ),
          };
        } else {
          ctx.notice = {
            kind: 'error',
            text: pickUiText(
              lang,
              '未匹配到该幂等键对应的投稿记录。',
              'No submission record matched that idempotency key.'
            ),
          };
        }
      } catch (err) {
        ctx.notice = { kind: 'error', text: ctx.formatError(err) };
      } finally {
        ctx.busy = false;
        ctx.render();
      }
    });
    recBox.appendChild(recBtn);
    container.appendChild(recBox);
  }
