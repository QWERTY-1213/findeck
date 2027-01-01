import {
  generateRandomCampaignSlug,
  generateStrongIntakeCode,
} from '../../../core/submissionProtocol';
import type { BatchSubmissionPackInput } from '../../../core/zipBuilder';
import { MIN_PASSCODE_LENGTH } from '../../../data/materialsTypes';
import type {
  SubmissionInternalStatus,
  SubmissionRecordAdmin,
} from '../../../data/submissionsTypes';
import type { LangMode } from '../../../data/types';
import {
  el,
  formatBytes,
  pickUiText,
  toZeroCopyBlobPart,
  triggerBlobDownload,
  triggerBlobPartsDownload,
} from '../../dom';
import {
  isSubmissionDownloadable,
  resolveBatchFileName,
  type SubmissionsPanelHost,
} from './types';

export async function handleBatchZipDownload(ctx: SubmissionsPanelHost, targets: readonly SubmissionRecordAdmin[]): Promise<void> {
    if (ctx.batchDownloading || ctx.busy || ctx.loadingMoreAdmin) return;
    const lang = ctx.store.getLang();
    const downloadable = targets.filter((s) => isSubmissionDownloadable(s));
    if (downloadable.length === 0) {
      ctx.notice = {
        kind: 'error',
        text: pickUiText(lang, '当前没有可打包下载的原件（可能已隐私抹除）。', 'No downloadable original files in selection.'),
      };
      ctx.render();
      return;
    }
    let zipMod: typeof import('../../../core/zipBuilder');
    try {
      zipMod = await import('../../../core/zipBuilder');
    } catch {
      ctx.notice = {
        kind: 'error',
        text: pickUiText(
          lang,
          'ZIP 打包模块加载失败（可能网络中断或站点刚更新），请刷新页面后重试。',
          'Failed to load ZIP builder module (network error or new deployment). Refresh and retry.'
        ),
      };
      ctx.render();
      return;
    }
    const {
      buildBatchZipFileName,
      buildSubmissionsBatchZip,
      estimateBatchZipOverheadBytes,
      MAX_ZIP_BATCH_ENTRIES,
      MAX_ZIP_BATCH_TOTAL_BYTES,
    } = zipMod;

    if (downloadable.length > MAX_ZIP_BATCH_ENTRIES - 1) {
      ctx.notice = {
        kind: 'error',
        text: pickUiText(
          lang,
          `单次最多打包 ${MAX_ZIP_BATCH_ENTRIES - 1} 份原件，请分批勾选后再下载。`,
          `Up to ${MAX_ZIP_BATCH_ENTRIES - 1} files per ZIP batch; please download in smaller batches.`
        ),
      };
      ctx.render();
      return;
    }

    const overheadReserve = estimateBatchZipOverheadBytes(downloadable.length);
    const maxPayloadBudget = Math.max(0, MAX_ZIP_BATCH_TOTAL_BYTES - overheadReserve);
    const estimatedBytes = downloadable.reduce((sum, s) => sum + Math.max(0, s.sizeBytes), 0);
    if (estimatedBytes > maxPayloadBudget) {
      const capMb = Math.round(MAX_ZIP_BATCH_TOTAL_BYTES / (1024 * 1024));
      ctx.notice = {
        kind: 'error',
        text: pickUiText(
          lang,
          `所选文件预计约 ${formatBytes(estimatedBytes)}，超出浏览器单包安全上限（${capMb} MB），请分批勾选下载。`,
          `Estimated batch size (${formatBytes(estimatedBytes)}) exceeds the ${capMb} MB browser ZIP guardrail; please select fewer files per batch.`
        ),
      };
      ctx.render();
      return;
    }

    const seq = ++ctx.batchRunSeq;
    const abortCtrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    ctx.batchAbortCtrl = abortCtrl;
    ctx.batchDownloading = true;
    ctx.notice = null;
    ctx.batchProgressText = pickUiText(
      lang,
      `准备拉取 ${downloadable.length} 份隔离原件...`,
      `Preparing ${downloadable.length} quarantined files...`
    );
    // Single full render to enter batch-downloading UI (creates stable Cancel button & progress span)
    ctx.render();

    const repo = ctx.store.getSubmissionsRepo();
    const token = ctx.store.getAdminToken();
    const packInputs: BatchSubmissionPackInput[] = [];
    let accumulatedBytes = 0;

    try {
      for (let i = 0; i < downloadable.length; i += 1) {
        if (seq !== ctx.batchRunSeq) return;
        const sub = downloadable[i];

        // Preflight remaining budget BEFORE firing network fetch so we never waste bandwidth
        const estItemSize = Math.max(0, sub.sizeBytes);
        if (accumulatedBytes + estItemSize > maxPayloadBudget) {
          packInputs.push({
            submissionId: sub.id,
            title: sub.title,
            originalFileName: sub.fileName,
            fallbackFileName: `${sub.id}.${sub.format}`,
            status: sub.status,
            format: sub.format,
            sizeBytes: sub.sizeBytes,
            submitterAlias: sub.submitterAlias,
            submitterNote: sub.submitterNote,
            contentSha256: sub.contentSha256,
            createdAtMs: sub.createdAt,
            bytes: null,
            errorReason: pickUiText(
              lang,
              '超出单包安全体积上限，已跳过',
              'Skipped due to batch size guardrail'
            ),
          });
          continue;
        }

        // Update progress text in-place (zero DOM teardown -> Cancel button stays clickable & focus intact)
        ctx.updateBatchProgressText(
          pickUiText(
            lang,
            `正在拉取 ${i + 1}/${downloadable.length}：${sub.fileName}`,
            `Downloading ${i + 1}/${downloadable.length}: ${sub.fileName}`
          )
        );

        try {
          const payload = await repo.downloadAdminSubmissionFile(sub.id, token, {
            signal: abortCtrl?.signal,
          });
          if (seq !== ctx.batchRunSeq) return;
          if (!payload) {
            packInputs.push({
              submissionId: sub.id,
              title: sub.title,
              originalFileName: sub.fileName,
              fallbackFileName: `${sub.id}.${sub.format}`,
              status: sub.status,
              format: sub.format,
              sizeBytes: sub.sizeBytes,
              submitterAlias: sub.submitterAlias,
              submitterNote: sub.submitterNote,
              contentSha256: sub.contentSha256,
              createdAtMs: sub.createdAt,
              bytes: null,
              errorReason: pickUiText(
                lang,
                '原件已清理或不存在',
                'Original file missing or released'
              ),
            });
            continue;
          }

          if (accumulatedBytes + payload.bytes.byteLength > maxPayloadBudget) {
            packInputs.push({
              submissionId: sub.id,
              title: sub.title,
              originalFileName: resolveBatchFileName(payload.fileName, sub),
              fallbackFileName: `${sub.id}.${sub.format}`,
              status: sub.status,
              format: sub.format,
              sizeBytes: payload.bytes.byteLength,
              submitterAlias: sub.submitterAlias,
              submitterNote: sub.submitterNote,
              contentSha256: sub.contentSha256,
              createdAtMs: sub.createdAt,
              bytes: null,
              errorReason: pickUiText(
              lang,
              '超出单包安全体积上限，已跳过',
              'Skipped due to batch size guardrail'
            ),
            });
            continue;
          }

          accumulatedBytes += payload.bytes.byteLength;
          packInputs.push({
            submissionId: sub.id,
            title: sub.title,
            originalFileName: resolveBatchFileName(payload.fileName, sub),
            fallbackFileName: `${sub.id}.${sub.format}`,
            status: sub.status,
            format: sub.format,
            sizeBytes: payload.bytes.byteLength,
            submitterAlias: sub.submitterAlias,
            submitterNote: sub.submitterNote,
            contentSha256: sub.contentSha256,
            createdAtMs: sub.createdAt,
            bytes: payload.bytes,
          });
        } catch (err) {
          if (seq !== ctx.batchRunSeq) return;
          packInputs.push({
            submissionId: sub.id,
            title: sub.title,
            originalFileName: sub.fileName,
            fallbackFileName: `${sub.id}.${sub.format}`,
            status: sub.status,
            format: sub.format,
            sizeBytes: sub.sizeBytes,
            submitterAlias: sub.submitterAlias,
            submitterNote: sub.submitterNote,
            contentSha256: sub.contentSha256,
            createdAtMs: sub.createdAt,
            bytes: null,
            errorReason: ctx.formatError(err),
          });
        }
      }

      if (seq !== ctx.batchRunSeq) return;

      const downloadedCount = packInputs.filter((p) => p.bytes !== null).length;
      if (downloadedCount === 0) {
        const firstErr = packInputs.find((r) => r.errorReason)?.errorReason;
        ctx.notice = {
          kind: 'error',
          text: pickUiText(
            lang,
            `批量打包失败：0/${downloadable.length} 份原件下载成功${firstErr ? `（${firstErr}）` : ''}。`,
            `Batch download failed: 0/${downloadable.length} files succeeded${firstErr ? ` (${firstErr})` : ''}.`
          ),
        };
        return;
      }

      ctx.updateBatchProgressText(
        pickUiText(
          lang,
          `正在封装 ZIP（${downloadedCount} 份原件 + 清单）...`,
          `Packaging ZIP (${downloadedCount} files + manifest)...`
        )
      );
      // Yield one frame so the packaging progress text visibly paints before synchronous CRC-32 work
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      if (seq !== ctx.batchRunSeq) return;

      const nowMs = Date.now();
      const built = buildSubmissionsBatchZip(packInputs, { nowMs });
      if (seq !== ctx.batchRunSeq) return;

      const blobParts = built.chunks.map((c) => toZeroCopyBlobPart(c));
      // Release intermediate references immediately before triggering browser download
      packInputs.length = 0;
      built.chunks.length = 0;

      const zipFileName = buildBatchZipFileName(ctx.adminFilterStatus, nowMs);
      triggerBlobPartsDownload(blobParts, 'application/zip', zipFileName, 20_000);

      ctx.notice = {
        kind: 'info',
        text:
          built.failedCount > 0
            ? pickUiText(
                lang,
                `已打包下载 ${built.includedCount}/${downloadable.length} 份原件（${formatBytes(built.totalBytes)}），另有 ${built.failedCount} 份未能拉取，明细已写入压缩包内 ${built.manifestFileName}。`,
                `Exported ${built.includedCount}/${downloadable.length} files (${formatBytes(built.totalBytes)}); ${built.failedCount} skipped/failed (see ${built.manifestFileName}).`
              )
            : pickUiText(
                lang,
                `已一键打包下载 ${built.includedCount} 份原件（含 ${built.manifestFileName}，共 ${formatBytes(built.totalBytes)}）。请在隔离目录/受保护视图中核验原件。`,
                `Downloaded ${built.includedCount} files as ${zipFileName} (${formatBytes(built.totalBytes)}, manifest included). Open in Protected View.`
              ),
      };
    } catch (err) {
      if (seq !== ctx.batchRunSeq) return;
      ctx.notice = { kind: 'error', text: ctx.formatError(err) };
    } finally {
      packInputs.length = 0;
      if (seq === ctx.batchRunSeq) {
        ctx.batchAbortCtrl = null;
        ctx.batchDownloading = false;
        ctx.batchProgressText = '';
        ctx.batchProgressEl = null;
        if (ctx.mode === 'admin-inbox') {
          ctx.render();
        }
      }
    }
  }

export function renderAdminInbox(ctx: SubmissionsPanelHost, container: HTMLElement, lang: LangMode): void {
    // Stats & Sweep bar
    if (ctx.adminPage) {
      const st = ctx.adminPage.stats;
      const statsBar = el('div', { className: 'submissions-stats-bar' });
      statsBar.appendChild(
        el('span', {
          className: 'meta-pill',
          text: `${pickUiText(lang, '待审占用', 'Active')}: ${st.logicalCount} (${formatBytes(st.logicalBytes)})`,
        })
      );
      statsBar.appendChild(
        el('span', {
          className: 'meta-pill',
          text: `${pickUiText(lang, '隔离池物理占用', 'Quarantine Pool')}: ${formatBytes(st.physicalReservedBytes)} / ${formatBytes(st.physicalCapBytes)}`,
        })
      );
      statsBar.appendChild(
        el('span', {
          className: 'meta-pill',
          text: `${pickUiText(lang, '待删队列', 'Delete Queue')}: ${st.pendingDeleteQueueCount}`,
        })
      );
      statsBar.appendChild(
        el('span', {
          className: 'meta-pill',
          text:
            st.schedulingMode === 'cron_enabled'
              ? pickUiText(lang, '清理调度: Cron', 'Sweep: Cron')
              : pickUiText(lang, '清理调度: 手动/按需', 'Sweep: Manual/On-Demand'),
        })
      );
      const sweepBtn = el('button', {
        className: 'btn btn-sm',
        text: pickUiText(lang, '立即扫尾 (Sweep)', 'Run Sweep'),
        attrs: { type: 'button' },
      });
      sweepBtn.disabled = ctx.busy || ctx.batchDownloading || ctx.loadingMoreAdmin;
      sweepBtn.addEventListener('click', async () => {
        if (ctx.busy || ctx.batchDownloading || ctx.loadingMoreAdmin) return;
        ctx.busy = true;
        ctx.notice = null;
        ctx.render();
        try {
          const r = await ctx.store.getSubmissionsRepo().triggerSweep(ctx.store.getAdminToken());
          ctx.notice = {
            kind: 'info',
            text: pickUiText(
              lang,
              `扫尾完成：删队已清 ${r.deleteQueueDrained.deleted} 项（待重试 ${r.deleteQueueDrained.failed}）。`,
              `Sweep complete: drained ${r.deleteQueueDrained.deleted} queued deletions (${r.deleteQueueDrained.failed} pending retry).`
            ),
          };
          await ctx.refreshAdminData();
        } catch (err) {
          ctx.notice = { kind: 'error', text: ctx.formatError(err) };
          ctx.busy = false;
          ctx.render();
        }
      });
      statsBar.appendChild(sweepBtn);
      container.appendChild(statsBar);
    }

    // Honest local-app security notice
    container.appendChild(
      el('div', {
        className: 'callout-pitfall',
        text: pickUiText(
          lang,
          '安全提示：HTTP 响应头（octet-stream / sandbox CSP）仅防浏览器脚本执行，不保证下载原件对本机 Office/PDF 阅读器无害；请在受保护视图/隔离环境打开，喂给本地 Agent 时遵守最小权限。',
          'Security notice: HTTP download headers only protect the browser session, not local Office/PDF apps. Open downloads in Protected View or an isolated sandbox.'
        ),
      })
    );

    // Sub-tabs
    const seg = el('div', { className: 'segmented submissions-seg' });
    const qBtn = el('button', {
      className: `seg-btn${ctx.adminSubTab === 'queue' ? ' active' : ''}`,
      text: pickUiText(lang, '审核队列', 'Review Queue'),
      attrs: { type: 'button' },
    });
    qBtn.addEventListener('click', () => {
      ctx.adminSubTab = 'queue';
      ctx.render();
    });
    const cBtn = el('button', {
      className: `seg-btn${ctx.adminSubTab === 'campaigns' ? ' active' : ''}`,
      text: pickUiText(lang, '投稿箱活动管理', 'Campaigns'),
      attrs: { type: 'button' },
    });
    cBtn.disabled = ctx.batchDownloading;
    cBtn.addEventListener('click', () => {
      if (ctx.batchDownloading) return;
      ctx.adminSubTab = 'campaigns';
      ctx.render();
    });
    seg.appendChild(qBtn);
    seg.appendChild(cBtn);
    container.appendChild(seg);

    if (ctx.adminSubTab === 'campaigns') {
      renderAdminCampaigns(ctx, container, lang);
      return;
    }

    // Filter row
    const filterRow = el('div', { className: 'kp-actions' });
    const statuses: Array<SubmissionInternalStatus | 'all'> = [
      'pending',
      'approved',
      'archived_offline',
      'rejected',
      'withdrawn',
      'all',
    ];
    for (const st of statuses) {
      const fBtn = el('button', {
        className: `btn btn-sm${ctx.adminFilterStatus === st ? ' btn-primary' : ''}`,
        text: st,
        attrs: { type: 'button' },
      });
      fBtn.disabled = ctx.busy || ctx.batchDownloading || ctx.loadingMoreAdmin;
      fBtn.addEventListener('click', () => {
        if (ctx.busy || ctx.batchDownloading || ctx.loadingMoreAdmin) return;
        ctx.adminFilterStatus = st;
        ctx.approvingId = null;
        ctx.approvePasscode = '';
        ctx.selectedDownloadIds.clear();
        void ctx.refreshAdminData();
      });
      filterRow.appendChild(fBtn);
    }
    container.appendChild(filterRow);

    const list = ctx.adminPage?.submissions ?? [];
    if (list.length === 0) {
      ctx.batchProgressEl = null;
      container.appendChild(
        el('div', {
          className: 'empty-state',
          text: pickUiText(lang, '当前筛选下暂无投稿记录。', 'No submissions match this filter.'),
        })
      );
      return;
    }

    const downloadableList = list.filter((s) => isSubmissionDownloadable(s));
    const selectedDownloadable = downloadableList.filter((s) => ctx.selectedDownloadIds.has(s.id));
    const batchTargets = selectedDownloadable.length > 0 ? selectedDownloadable : downloadableList;
    const batchEstBytes = batchTargets.reduce((sum, s) => sum + Math.max(0, s.sizeBytes), 0);
    const hasMorePages = ctx.adminPage?.nextCursorCreatedAt != null;
    const adminLocked = ctx.busy || ctx.batchDownloading || ctx.loadingMoreAdmin;

    // Batch ZIP Download Toolbar
    const batchBar = el('div', {
      className: 'submissions-batch-bar',
      attrs: { 'data-inbox-batch-bar': 'true' },
    });
    const selectAllLbl = el('label', { className: 'submissions-checkbox-inline' });
    const selectAllCb = el('input', {
      attrs: {
        type: 'checkbox',
        'data-action': 'inbox-select-all-downloadable',
        'aria-label': pickUiText(lang, '全选当前列表可下载原件', 'Select all downloadable submissions'),
      },
    }) as HTMLInputElement;
    selectAllCb.disabled = downloadableList.length === 0 || adminLocked;
    selectAllCb.checked =
      downloadableList.length > 0 && selectedDownloadable.length === downloadableList.length;
    selectAllCb.indeterminate =
      selectedDownloadable.length > 0 && selectedDownloadable.length < downloadableList.length;
    selectAllCb.addEventListener('change', () => {
      if (adminLocked) return;
      if (selectAllCb.checked) {
        for (const s of downloadableList) ctx.selectedDownloadIds.add(s.id);
      } else {
        ctx.selectedDownloadIds.clear();
      }
      ctx.render();
    });
    selectAllLbl.appendChild(selectAllCb);
    selectAllLbl.appendChild(
      el('span', {
        text:
          selectedDownloadable.length > 0
            ? pickUiText(
                lang,
                `已选 ${selectedDownloadable.length}/${downloadableList.length} 份可下载原件`,
                `Selected ${selectedDownloadable.length}/${downloadableList.length} downloadable`
              )
            : hasMorePages
              ? pickUiText(
                  lang,
                  `已加载 ${downloadableList.length} 份可下载（底部可加载更多）`,
                  `${downloadableList.length} loaded downloadable (more below)`
                )
              : pickUiText(
                  lang,
                  `当前列表可下载 ${downloadableList.length} 份原件`,
                  `${downloadableList.length} downloadable in view`
                ),
      })
    );
    batchBar.appendChild(selectAllLbl);

    const batchActions = el('div', { className: 'submissions-batch-actions' });
    if (ctx.batchDownloading) {
      const progEl = el('span', {
        className: 'submissions-batch-progress mono',
        text: ctx.batchProgressText,
        attrs: { 'data-inbox-batch-progress': 'true' },
      });
      ctx.batchProgressEl = progEl;
      batchActions.appendChild(progEl);
      const cancelBtn = el('button', {
        className: 'btn btn-sm btn-danger',
        text: pickUiText(lang, '取消打包', 'Cancel'),
        attrs: { type: 'button', 'data-action': 'cancel-batch-zip' },
      });
      cancelBtn.addEventListener('click', () => ctx.cancelBatchDownload(false));
      batchActions.appendChild(cancelBtn);
    } else {
      ctx.batchProgressEl = null;
      const zipBtnLabel =
        selectedDownloadable.length > 0
          ? pickUiText(
              lang,
              `打包下载已选 (${selectedDownloadable.length} · ${formatBytes(batchEstBytes)})`,
              `Download Selected ZIP (${selectedDownloadable.length} · ${formatBytes(batchEstBytes)})`
            )
          : hasMorePages
            ? pickUiText(
                lang,
                `一键打包当前已加载 (${downloadableList.length} · ${formatBytes(batchEstBytes)})`,
                `Download Loaded as ZIP (${downloadableList.length} · ${formatBytes(batchEstBytes)})`
              )
            : pickUiText(
                lang,
                `一键打包下载当前全部 (${downloadableList.length} · ${formatBytes(batchEstBytes)})`,
                `Download All as ZIP (${downloadableList.length} · ${formatBytes(batchEstBytes)})`
              );
      const zipBtn = el('button', {
        className: 'btn btn-sm btn-primary',
        text: zipBtnLabel,
        attrs: { type: 'button', 'data-action': 'batch-download-zip' },
      });
      zipBtn.disabled = adminLocked || downloadableList.length === 0;
      zipBtn.addEventListener('click', () => {
        void ctx.handleBatchZipDownload(batchTargets);
      });
      batchActions.appendChild(zipBtn);
    }
    batchBar.appendChild(batchActions);
    container.appendChild(batchBar);

    for (const sub of list) {
      container.appendChild(renderAdminSubmissionCard(ctx, sub, lang));
    }

    if (hasMorePages) {
      const moreRow = el('div', { className: 'submissions-load-more-row' });
      const moreBtn = el('button', {
        className: 'btn btn-sm',
        text: ctx.loadingMoreAdmin
          ? pickUiText(lang, '正在加载更多稿件...', 'Loading more...')
          : pickUiText(lang, '加载更多历史稿件（便于一并打包）', 'Load More Submissions'),
        attrs: { type: 'button', 'data-action': 'load-more-admin-submissions' },
      });
      moreBtn.disabled = adminLocked;
      moreBtn.addEventListener('click', () => void ctx.loadMoreAdminSubmissions());
      moreRow.appendChild(moreBtn);
      container.appendChild(moreRow);
    }
  }

export function renderAdminSubmissionCard(ctx: SubmissionsPanelHost, sub: SubmissionRecordAdmin, lang: LangMode): HTMLElement {
    const card = el('div', { className: 'card submissions-item-card' });
    const top = el('div', { className: 'control-row' });
    const downloadable = isSubmissionDownloadable(sub);
    const adminLocked = ctx.busy || ctx.batchDownloading || ctx.loadingMoreAdmin;
    if (downloadable) {
      const titleWrap = el('label', { className: 'submissions-card-title-wrap' });
      const cb = el('input', {
        attrs: {
          type: 'checkbox',
          'data-select-submission': sub.id,
          'aria-label': pickUiText(lang, `选择打包 ${sub.title}`, `Select ${sub.title} for ZIP`),
        },
      }) as HTMLInputElement;
      cb.checked = ctx.selectedDownloadIds.has(sub.id);
      cb.disabled = adminLocked;
      cb.addEventListener('change', () => {
        if (adminLocked) return;
        if (cb.checked) ctx.selectedDownloadIds.add(sub.id);
        else ctx.selectedDownloadIds.delete(sub.id);
        ctx.render();
      });
      titleWrap.appendChild(cb);
      titleWrap.appendChild(el('strong', { text: `${sub.title} (${sub.fileName})` }));
      top.appendChild(titleWrap);
    } else {
      top.appendChild(el('strong', { text: `${sub.title} (${sub.fileName})` }));
    }
    top.appendChild(
      el('span', {
        className: 'meta-pill',
        text: `${sub.status} · .${sub.format} · ${formatBytes(sub.sizeBytes)}${sub.contentSha256Prefix ? ` · #${sub.contentSha256Prefix}` : ''}`,
      })
    );
    card.appendChild(top);

    if (sub.draftAnalysisTrust === 'untrusted_client_draft') {
      card.appendChild(
        el('div', {
          className: 'submissions-untrusted-tag',
          text: pickUiText(
            lang,
            'untrusted_client_draft · 客户端草稿未经核验（默认绝不自动发布；仅勾选采纳才会使用）',
            'untrusted_client_draft · Client draft is NOT auto-published unless explicitly opted in'
          ),
        })
      );
    }

    if (sub.draftAnalysis?.summary || sub.previewExcerpt) {
      const previewDetails = el('details', { className: 'submissions-draft-preview' });
      previewDetails.appendChild(
        el('summary', {
          text: pickUiText(lang, '展开审阅投稿草稿摘要与纯文本片段（只读文本）', 'Inspect Untrusted Draft & Excerpt (plain text)'),
        })
      );
      if (sub.draftAnalysis?.summary) {
        previewDetails.appendChild(
          el('div', {
            className: 'submissions-meta-line',
            text: `${pickUiText(lang, '草稿摘要', 'Draft Summary')}: ${sub.draftAnalysis.summary}`,
          })
        );
      }
      if (sub.previewExcerpt) {
        previewDetails.appendChild(
          el('pre', {
            className: 'submissions-receipt-pre',
            text: sub.previewExcerpt.slice(0, 1200),
          })
        );
      }
      card.appendChild(previewDetails);
    }

    if (sub.submitterAlias || sub.submitterNote) {
      card.appendChild(
        el('div', {
          className: 'submissions-meta-line',
          text: `${sub.submitterAlias ? `[${sub.submitterAlias}] ` : ''}${sub.submitterNote}`,
        })
      );
    }

    const actions = el('div', { className: 'kp-actions' });

    if (sub.status !== 'erased' && !sub.storageReleased) {
      const dlBtn = el('button', {
        className: 'btn btn-sm',
        text: pickUiText(lang, '隔离下载原件', 'Download Quarantined'),
        attrs: { type: 'button' },
      });
      dlBtn.disabled = adminLocked;
      dlBtn.addEventListener('click', async () => {
        if (ctx.busy || ctx.batchDownloading || ctx.loadingMoreAdmin) return;
        try {
          const payload = await ctx.store
            .getSubmissionsRepo()
            .downloadAdminSubmissionFile(sub.id, ctx.store.getAdminToken());
          if (!payload) {
            ctx.notice = {
              kind: 'error',
              text: pickUiText(lang, '原件已清理或不存在。', 'Original file missing or already released.'),
            };
            ctx.render();
            return;
          }
          triggerBlobDownload(
            payload.bytes,
            'application/octet-stream',
            resolveBatchFileName(payload.fileName, sub)
          );
        } catch (err) {
          ctx.notice = { kind: 'error', text: ctx.formatError(err) };
          ctx.render();
        }
      });
      actions.appendChild(dlBtn);
    }

    if (sub.status === 'pending') {
      const appBtn = el('button', {
        className: 'btn btn-sm btn-primary',
        text: pickUiText(lang, '转正发布', 'Approve & Publish'),
        attrs: { type: 'button' },
      });
      appBtn.disabled = adminLocked;
      appBtn.addEventListener('click', () => {
        if (ctx.busy || ctx.batchDownloading || ctx.loadingMoreAdmin) return;
        ctx.approvingId = ctx.approvingId === sub.id ? null : sub.id;
        ctx.approveVisibility = 'public';
        ctx.approvePasscode = '';
        ctx.approveReviewNote = '';
        ctx.approveUseDraftAnalysis = false;
        ctx.approveVerifiedRawText = '';
        ctx.render();
      });
      actions.appendChild(appBtn);

      const resBtn = el('button', {
        className: 'btn btn-sm',
        text: pickUiText(lang, '线下留档', 'Archive Offline'),
        attrs: { type: 'button' },
      });
      resBtn.disabled = adminLocked;
      resBtn.addEventListener('click', async () => {
        if (ctx.busy || ctx.batchDownloading || ctx.loadingMoreAdmin) return;
        ctx.busy = true;
        try {
          await ctx.store.getSubmissionsRepo().resolveSubmissionOffline(sub.id, 'Archived offline', ctx.store.getAdminToken());
          await ctx.refreshAdminData();
        } catch (err) {
          ctx.notice = { kind: 'error', text: ctx.formatError(err) };
          ctx.busy = false;
          ctx.render();
        }
      });
      actions.appendChild(resBtn);

      const rejBtn = el('button', {
        className: 'btn btn-sm btn-danger',
        text: pickUiText(lang, '驳回', 'Reject'),
        attrs: { type: 'button' },
      });
      rejBtn.disabled = adminLocked;
      rejBtn.addEventListener('click', async () => {
        if (ctx.busy || ctx.batchDownloading || ctx.loadingMoreAdmin) return;
        ctx.busy = true;
        try {
          await ctx.store.getSubmissionsRepo().rejectSubmission(sub.id, 'Rejected by reviewer', ctx.store.getAdminToken());
          await ctx.refreshAdminData();
        } catch (err) {
          ctx.notice = { kind: 'error', text: ctx.formatError(err) };
          ctx.busy = false;
          ctx.render();
        }
      });
      actions.appendChild(rejBtn);
    }

    if (sub.status !== 'approving' && sub.status !== 'erased') {
      if (sub.status === 'approved') {
        const alsoLabel = el('label', { className: 'submissions-checkbox-inline' });
        const cb = el('input', { attrs: { type: 'checkbox' } }) as HTMLInputElement;
        cb.checked = ctx.erasePublishedToggle.has(sub.id);
        cb.disabled = adminLocked;
        cb.addEventListener('change', () => {
          if (adminLocked) return;
          if (cb.checked) ctx.erasePublishedToggle.add(sub.id);
          else ctx.erasePublishedToggle.delete(sub.id);
        });
        alsoLabel.appendChild(cb);
        alsoLabel.appendChild(el('span', { text: pickUiText(lang, '连删正式副本', 'Also delete published') }));
        actions.appendChild(alsoLabel);
      }

      const eraseBtn = el('button', {
        className: 'btn btn-sm btn-danger',
        text: pickUiText(lang, '隐私硬擦除', 'Privacy Erase'),
        attrs: { type: 'button' },
      });
      eraseBtn.disabled = adminLocked;
      eraseBtn.addEventListener('click', async () => {
        if (ctx.busy || ctx.batchDownloading || ctx.loadingMoreAdmin) return;
        ctx.busy = true;
        ctx.notice = null;
        ctx.render();
        try {
          await ctx.store.getSubmissionsRepo().eraseSubmissionPrivacy(
            sub.id,
            { alsoDeletePublished: ctx.erasePublishedToggle.has(sub.id) },
            ctx.store.getAdminToken()
          );
          await ctx.store.refreshMaterials();
          await ctx.refreshAdminData();
        } catch (err) {
          ctx.notice = { kind: 'error', text: ctx.formatError(err) };
          ctx.busy = false;
          ctx.render();
        }
      });
      actions.appendChild(eraseBtn);
    }
    card.appendChild(actions);

    // Inline Approve panel
    if (ctx.approvingId === sub.id) {
      const box = el('div', { className: 'submissions-approve-box' });
      const visRow = el('div', { className: 'submissions-grid-2' });
      const visSelect = el('select', { className: 'field-input' }) as HTMLSelectElement;
      visSelect.appendChild(el('option', { text: pickUiText(lang, '公开可见', 'Public'), attrs: { value: 'public' } }));
      visSelect.appendChild(el('option', { text: pickUiText(lang, '口令私密', 'Private'), attrs: { value: 'private' } }));
      visSelect.value = ctx.approveVisibility;
      visSelect.disabled = adminLocked;
      visSelect.addEventListener('change', () => {
        if (adminLocked) return;
        ctx.approveVisibility = visSelect.value === 'private' ? 'private' : 'public';
        ctx.render();
      });
      visRow.appendChild(visSelect);

      if (ctx.approveVisibility === 'private') {
        const passIn = el('input', {
          className: 'field-input',
          attrs: { type: 'password', value: ctx.approvePasscode, placeholder: `>= ${MIN_PASSCODE_LENGTH} chars passcode` },
        }) as HTMLInputElement;
        passIn.disabled = adminLocked;
        passIn.addEventListener('input', () => {
          ctx.approvePasscode = passIn.value;
        });
        visRow.appendChild(passIn);
      }
      box.appendChild(visRow);

      const noteIn = el('input', {
        className: 'field-input',
        attrs: {
          type: 'text',
          value: ctx.approveReviewNote,
          maxlength: '200',
          placeholder: pickUiText(lang, '审核意见（可选，投稿者回执可见）', 'Review note (optional)'),
        },
      }) as HTMLInputElement;
      noteIn.disabled = adminLocked;
      noteIn.addEventListener('input', () => {
        ctx.approveReviewNote = noteIn.value;
      });
      box.appendChild(noteIn);

      if (sub.format === 'pdf') {
        const pdfText = el('textarea', {
          className: 'field-input',
          attrs: {
            rows: '2',
            placeholder: pickUiText(lang, 'PDF 人工核验文本（可选；留空则仅留原件）', 'Verified PDF plain text (optional)'),
          },
        }) as HTMLTextAreaElement;
        pdfText.value = ctx.approveVerifiedRawText;
        pdfText.disabled = adminLocked;
        pdfText.addEventListener('input', () => {
          ctx.approveVerifiedRawText = pdfText.value;
        });
        box.appendChild(pdfText);
      }

      if (sub.draftAnalysis) {
        const useDraftLbl = el('label', { className: 'submissions-checkbox-row' });
        const useDraftCb = el('input', { attrs: { type: 'checkbox' } }) as HTMLInputElement;
        useDraftCb.checked = ctx.approveUseDraftAnalysis;
        useDraftCb.disabled = adminLocked;
        useDraftCb.addEventListener('change', () => {
          ctx.approveUseDraftAnalysis = useDraftCb.checked;
        });
        useDraftLbl.appendChild(useDraftCb);
        useDraftLbl.appendChild(
          el('span', {
            text: pickUiText(
              lang,
              '采纳投稿者草稿分析（已核验无误；默认不采纳，防止未审文本直接上线）',
              'Adopt submitter draft analysis (verified clean; unchecked by default)'
            ),
          })
        );
        box.appendChild(useDraftLbl);
      }

      const confirmAppBtn = el('button', {
        className: 'btn btn-primary btn-sm',
        text: pickUiText(lang, '确认原子转正并入库', 'Confirm Atomic Approve'),
        attrs: { type: 'button', 'data-action': 'confirm-approve-submission' },
      });
      confirmAppBtn.disabled =
        adminLocked || (ctx.approveVisibility === 'private' && ctx.approvePasscode.trim().length < MIN_PASSCODE_LENGTH);
      confirmAppBtn.addEventListener('click', async () => {
        if (ctx.busy || ctx.batchDownloading || ctx.loadingMoreAdmin) return;
        ctx.busy = true;
        ctx.notice = null;
        ctx.render();
        try {
          await ctx.store.getSubmissionsRepo().approveSubmission(
            sub.id,
            {
              visibility: ctx.approveVisibility,
              passcode: ctx.approveVisibility === 'private' ? ctx.approvePasscode.trim() : undefined,
              useDraftAnalysis: ctx.approveUseDraftAnalysis,
              verifiedRawText: sub.format === 'pdf' && ctx.approveVerifiedRawText.trim() ? ctx.approveVerifiedRawText : undefined,
              reviewNote: ctx.approveReviewNote,
            },
            ctx.store.getAdminToken()
          );
          ctx.approvingId = null;
          ctx.approvePasscode = '';
          ctx.approveReviewNote = '';
          ctx.approveVerifiedRawText = '';
          ctx.notice = {
            kind: 'info',
            text: pickUiText(
              lang,
              '已原子转正并发布到正式资料库，旧隔离原件已触发清理。',
              'Atomically promoted and published to the library; quarantined file queued for cleanup.'
            ),
          };
          await ctx.store.refreshMaterials();
          await ctx.refreshAdminData();
        } catch (err) {
          ctx.notice = { kind: 'error', text: ctx.formatError(err) };
          ctx.busy = false;
          ctx.render();
        }
      });
      box.appendChild(confirmAppBtn);
      card.appendChild(box);
    }

    return card;
  }

export function renderAdminCampaigns(ctx: SubmissionsPanelHost, container: HTMLElement, lang: LangMode): void {
    const createCard = el('div', { className: 'card submissions-item-card' });
    createCard.appendChild(el('h4', { className: 'kp-title', text: pickUiText(lang, '新建投稿箱活动', 'Create Intake Campaign') }));

    // Passwordless open mode vs intake-code mode toggle
    const modeLabel = el('label', { className: 'submissions-checkbox-row' });
    const modeCb = el('input', {
      attrs: { type: 'checkbox', 'data-input': 'new-camp-passwordless' },
    }) as HTMLInputElement;
    modeCb.checked = !ctx.newCampRequireCode;
    modeCb.addEventListener('change', () => {
      const nextRequireCode = !modeCb.checked;
      ctx.newCampRequireCode = nextRequireCode;
      if (!nextRequireCode && ctx.newCampIpHourlyLimit === 60) {
        ctx.newCampIpHourlyLimit = 10;
      } else if (nextRequireCode && ctx.newCampIpHourlyLimit === 10) {
        ctx.newCampIpHourlyLimit = 60;
      }
      ctx.render();
    });
    modeLabel.appendChild(modeCb);
    modeLabel.appendChild(
      el('span', {
        text: pickUiText(
          lang,
          '免口令公开投稿（对方点开即传，无需输入投稿码；文件仍进私有隔离审核箱）',
          'Open Passwordless Mode (submitters upload without a code; files stay quarantined until reviewed)'
        ),
      })
    );
    createCard.appendChild(modeLabel);

    const g = el('div', { className: 'submissions-grid-2' });

    const slugIn = el('input', {
      className: 'field-input',
      attrs: { type: 'text', value: ctx.newCampSlug, placeholder: 'slug (e.g. inbox-a7x3k9m2)' },
    }) as HTMLInputElement;
    slugIn.addEventListener('input', () => {
      ctx.newCampSlug = slugIn.value;
    });
    const titleIn = el('input', {
      className: 'field-input',
      attrs: { type: 'text', value: ctx.newCampTitle, placeholder: pickUiText(lang, '活动标题（如：学习资料投递箱）', 'Campaign title') },
    }) as HTMLInputElement;
    const descIn = el('input', {
      className: 'field-input',
      attrs: { type: 'text', value: ctx.newCampDesc, placeholder: pickUiText(lang, '活动说明（可选）', 'Description (optional)') },
    }) as HTMLInputElement;
    descIn.addEventListener('input', () => {
      ctx.newCampDesc = descIn.value;
    });

    g.appendChild(slugIn);
    g.appendChild(titleIn);
    if (ctx.newCampRequireCode) {
      const codeIn = el('input', {
        className: 'field-input',
        attrs: { type: 'text', value: ctx.newCampCode, placeholder: 'Intake code (>= 8 random chars)' },
      }) as HTMLInputElement;
      codeIn.addEventListener('input', () => {
        ctx.newCampCode = codeIn.value;
      });
      g.appendChild(codeIn);
    }
    g.appendChild(descIn);

    // Guardrails row: expiry preset + per-IP hourly cap
    const expireSel = el('select', { className: 'field-input' }) as HTMLSelectElement;
    const expireOptions: Array<[number, string, string]> = [
      [0, '有效期：不限期（可随时手动关闭）', 'Expiry: No expiry (manual close)'],
      [1, '有效期：24 小时后自动关闭', 'Expiry: Auto-close in 24h'],
      [7, '有效期：7 天后自动关闭', 'Expiry: Auto-close in 7 days'],
      [30, '有效期：30 天后自动关闭', 'Expiry: Auto-close in 30 days'],
    ];
    for (const [days, zhLabel, enLabel] of expireOptions) {
      const opt = el('option', {
        text: pickUiText(lang, zhLabel, enLabel),
        attrs: { value: String(days) },
      }) as HTMLOptionElement;
      if (ctx.newCampExpireDays === days) opt.selected = true;
      expireSel.appendChild(opt);
    }
    expireSel.addEventListener('change', () => {
      ctx.newCampExpireDays = Number(expireSel.value) || 0;
    });
    g.appendChild(expireSel);

    const ipLimitSel = el('select', { className: 'field-input' }) as HTMLSelectElement;
    const ipOptions: Array<[number, string, string]> = [
      [5, '防刷限流：单 IP 每小时 5 份', 'Rate limit: 5 / IP / hour'],
      [10, '防刷限流：单 IP 每小时 10 份（免口令推荐）', 'Rate limit: 10 / IP / hour (open default)'],
      [30, '防刷限流：单 IP 每小时 30 份', 'Rate limit: 30 / IP / hour'],
      [60, '防刷限流：单 IP 每小时 60 份（教室共享 Wi-Fi）', 'Rate limit: 60 / IP / hour (shared Wi-Fi)'],
    ];
    for (const [lim, zhLabel, enLabel] of ipOptions) {
      const opt = el('option', {
        text: pickUiText(lang, zhLabel, enLabel),
        attrs: { value: String(lim) },
      }) as HTMLOptionElement;
      if (ctx.newCampIpHourlyLimit === lim) opt.selected = true;
      ipLimitSel.appendChild(opt);
    }
    ipLimitSel.addEventListener('change', () => {
      ctx.newCampIpHourlyLimit = Math.max(1, Math.min(1000, Number(ipLimitSel.value) || 10));
    });
    g.appendChild(ipLimitSel);

    createCard.appendChild(g);

    if (!ctx.newCampRequireCode) {
      createCard.appendChild(
        el('div', {
          className: 'submissions-meta-line',
          text: pickUiText(
            lang,
            '安全护栏：公开隔离桶写入（未审不公开）+ 同文件 SHA-256 去重 + 全局突发限流 + 单箱 30 份 / 100 MB 上限，可随时一键关闭。',
            'Guardrails: private quarantine bucket (hidden until reviewed) + SHA-256 dedup + global burst cap + 30 items / 100 MB quota.'
          ),
        })
      );
    }

    const createActions = el('div', { className: 'kp-actions' });
    const regenBtn = el('button', {
      className: 'btn btn-sm',
      text: ctx.newCampRequireCode
        ? pickUiText(lang, '重随 Slug/投稿码', 'Regenerate Code')
        : pickUiText(lang, '重随标识 (Slug)', 'Regenerate Slug'),
      attrs: { type: 'button' },
    });
    regenBtn.addEventListener('click', () => {
      ctx.newCampSlug = generateRandomCampaignSlug('inbox');
      if (ctx.newCampRequireCode) {
        ctx.newCampCode = generateStrongIntakeCode(10);
      }
      ctx.render();
    });
    const createBtn = el('button', {
      className: 'btn btn-primary btn-sm',
      text: pickUiText(lang, '创建投稿箱', 'Create Campaign'),
      attrs: { type: 'button' },
    }) as HTMLButtonElement;
    createBtn.disabled = ctx.busy || !ctx.newCampTitle.trim();
    titleIn.addEventListener('input', () => {
      ctx.newCampTitle = titleIn.value;
      createBtn.disabled = ctx.busy || !ctx.newCampTitle.trim();
    });
    createBtn.addEventListener('click', async () => {
      ctx.busy = true;
      ctx.notice = null;
      ctx.render();
      try {
        const requireCode = ctx.newCampRequireCode;
        const expiresAt =
          ctx.newCampExpireDays > 0
            ? Date.now() + ctx.newCampExpireDays * 24 * 60 * 60 * 1000
            : null;
        const created = await ctx.store.getSubmissionsRepo().createCampaign(
          {
            slug: ctx.newCampSlug.trim().toLowerCase(),
            title: ctx.newCampTitle.trim(),
            description: ctx.newCampDesc.trim(),
            requireIntakeCode: requireCode,
            intakeCode: requireCode ? ctx.newCampCode.trim() : undefined,
            expiresAt,
            maxFileBytes: ctx.newCampMaxMb * 1024 * 1024,
            ipHourlyLimit: ctx.newCampIpHourlyLimit,
          },
          ctx.store.getAdminToken()
        );
        ctx.notice = {
          kind: 'info',
          text: requireCode
            ? pickUiText(
                lang,
                `投稿箱已创建！直达链接参数：?submit=${created.slug}，投稿码：${ctx.newCampCode.trim()}`,
                `Campaign created! Direct link param: ?submit=${created.slug}, intake code: ${ctx.newCampCode.trim()}`
              )
            : pickUiText(
                lang,
                `免口令投稿箱已创建！直达链接参数：?submit=${created.slug}（对方点「投稿」也会自动显示该箱，无需输口令）`,
                `Open passwordless campaign created! Direct link: ?submit=${created.slug} (also listed automatically in the Submit portal)`
              ),
        };
        ctx.newCampSlug = generateRandomCampaignSlug('inbox');
        ctx.newCampCode = generateStrongIntakeCode(10);
        ctx.newCampTitle = '';
        ctx.newCampDesc = '';
        await ctx.refreshAdminData();
      } catch (err) {
        ctx.notice = { kind: 'error', text: ctx.formatError(err) };
        ctx.busy = false;
        ctx.render();
      }
    });
    createActions.appendChild(regenBtn);
    createActions.appendChild(createBtn);
    createCard.appendChild(createActions);
    container.appendChild(createCard);

    for (const c of ctx.adminCampaigns) {
      const card = el('div', { className: 'card submissions-item-card' });
      const top = el('div', { className: 'control-row' });
      const titleWrap = el('div', { className: 'submissions-camp-header' });
      titleWrap.appendChild(el('strong', { text: `${c.title} (?submit=${c.slug})` }));
      const isCodeRequired = c.requireIntakeCode !== false;
      titleWrap.appendChild(
        el('span', {
          className: `submissions-mode-badge ${isCodeRequired ? 'submissions-mode-code' : 'submissions-mode-open'}`,
          text: isCodeRequired
            ? pickUiText(lang, '需投稿码', 'CODE')
            : pickUiText(lang, '免口令公开', 'NO CODE'),
        })
      );
      top.appendChild(titleWrap);
      top.appendChild(
        el('span', {
          className: 'meta-pill',
          text: `${c.enabled ? 'OPEN' : 'CLOSED'} · ${c.usedItems}/${c.maxItems} · ${formatBytes(c.usedBytes)}/${formatBytes(c.quotaBytes)} · ${c.ipHourlyLimit}/h`,
        })
      );
      card.appendChild(top);

      const acts = el('div', { className: 'kp-actions' });
      const copyLink = el('button', {
        className: 'btn btn-sm',
        text: pickUiText(lang, '复制直达链接', 'Copy ?submit Link'),
        attrs: { type: 'button' },
      });
      copyLink.addEventListener('click', () => {
        const shareUrl = `${window.location.origin}${window.location.pathname}?submit=${c.slug}`;
        void navigator.clipboard?.writeText(shareUrl);
        ctx.notice = {
          kind: 'info',
          text: pickUiText(
            lang,
            `已复制投稿链接：${shareUrl}`,
            `Copied submission link: ${shareUrl}`
          ),
        };
        ctx.render();
      });
      const switchModeBtn = el('button', {
        className: 'btn btn-sm',
        text: isCodeRequired
          ? pickUiText(lang, '改为免口令', 'Make Passwordless')
          : pickUiText(lang, '改为需口令', 'Require Code'),
        attrs: { type: 'button' },
      });
      switchModeBtn.disabled = ctx.busy;
      switchModeBtn.addEventListener('click', async () => {
        ctx.busy = true;
        ctx.notice = null;
        ctx.render();
        try {
          if (isCodeRequired) {
            const tightenedLimit = Math.min(c.ipHourlyLimit, 10);
            await ctx.store
              .getSubmissionsRepo()
              .updateCampaign(
                c.id,
                { requireIntakeCode: false, ipHourlyLimit: tightenedLimit },
                ctx.store.getAdminToken()
              );
            ctx.notice = {
              kind: 'info',
              text: pickUiText(
                lang,
                `已将「${c.title}」切换为免口令公开投稿模式（单 IP 限流已自动收紧至 ${tightenedLimit}/h），对方点开即可直接传文件。`,
                `Switched "${c.title}" to open passwordless mode (per-IP rate tightened to ${tightenedLimit}/h).`
              ),
            };
          } else {
            const freshCode = generateStrongIntakeCode(10);
            await ctx.store
              .getSubmissionsRepo()
              .updateCampaign(
                c.id,
                { requireIntakeCode: true, intakeCode: freshCode },
                ctx.store.getAdminToken()
              );
            ctx.notice = {
              kind: 'info',
              text: pickUiText(
                lang,
                `已将「${c.title}」切换为需口令模式，新投稿码（仅显示一次）：${freshCode}`,
                `Switched "${c.title}" to code-protected mode. New intake code (shown once): ${freshCode}`
              ),
            };
          }
          await ctx.refreshAdminData();
        } catch (err) {
          ctx.notice = { kind: 'error', text: ctx.formatError(err) };
          ctx.busy = false;
          ctx.render();
        }
      });
      const toggleBtn = el('button', {
        className: 'btn btn-sm',
        text: c.enabled ? pickUiText(lang, '关闭收稿', 'Close') : pickUiText(lang, '重新开启', 'Reopen'),
        attrs: { type: 'button' },
      });
      toggleBtn.disabled = ctx.busy;
      toggleBtn.addEventListener('click', async () => {
        ctx.busy = true;
        ctx.notice = null;
        ctx.render();
        try {
          await ctx.store.getSubmissionsRepo().updateCampaign(c.id, { enabled: !c.enabled }, ctx.store.getAdminToken());
          await ctx.refreshAdminData();
        } catch (err) {
          ctx.notice = { kind: 'error', text: ctx.formatError(err) };
          ctx.busy = false;
          ctx.render();
        }
      });
      acts.appendChild(copyLink);
      acts.appendChild(switchModeBtn);
      acts.appendChild(toggleBtn);
      card.appendChild(acts);
      container.appendChild(card);
    }
  }
