import { renderSafeMarkdown } from '../../../core/markdown';
import { buildStandaloneOriginalHtml, formatPrettyJson } from '../../../core/originalHtmlView';
import type { MaterialRecord } from '../../../data/materialsTypes';
import type { LangMode } from '../../../data/types';
import { localizeErrorMessage, pickUiText, triggerBlobDownload } from '../../dom';
import { MAX_INLINE_HTML_PREVIEW_BYTES, type MaterialsViewHost } from './shared';

export async function openOriginalInNativeFormat(ctx: MaterialsViewHost, lang: LangMode, record: MaterialRecord): Promise<void> {
    if (record.format === 'doc' || record.format === 'ppt' || record.parseStatus === 'legacy_binary') {
      await ctx.triggerDownload(record);
      return;
    }

    if (record.format === 'html') {
      ctx.clearHtmlDebounce();
      ctx.originalViewMode = 'original';
      ctx.originalViewUserChosen = true;
      ctx.fullscreenOriginal = true;
      ctx.focusModalOnOpen = true;
      ctx.rerender();
      return;
    }

    // Synchronous popup allocation inside user click gesture (prevents Safari/iOS/Firefox popup blockers)
    let preWin: Window | null = null;
    try {
      preWin = window.open('', '_blank');
      if (preWin) {
        preWin.opener = null;
      }
    } catch {
      preWin = null;
    }

    try {
      if (record.format === 'pdf') {
        const frag = ctx.originalSearchQuery.trim()
          ? `#search=${encodeURIComponent(ctx.originalSearchQuery.trim())}`
          : '';
        if (ctx.loadedPreviewForId === record.id && ctx.activeBlobUrl) {
          const sharedUrl = ctx.promoteActiveBlobForTab()!;
          ctx.deliverUrlToTab(lang, sharedUrl, preWin, frag);
          return;
        }
        const payload = await ctx.store.getMaterialFileBytes(record.id);
        if (!payload) {
          throw new Error(pickUiText(lang, '未找到 PDF 原文件数据。', 'PDF original binary not found.'));
        }
        const copy = new Uint8Array(payload.bytes.byteLength);
        copy.set(payload.bytes);
        ctx.deliverBlobToTab(lang, new Blob([copy.buffer], { type: 'application/pdf' }), preWin, frag);
        return;
      }

      if (record.format === 'txt') {
        const payload = record.hasFileBlob ? await ctx.store.getMaterialFileBytes(record.id) : null;
        const { decodeUtf8Bytes } = await import('../../../core/fileParsers');
        const text = payload ? decodeUtf8Bytes(payload.bytes) : record.rawText;
        ctx.deliverBlobToTab(lang, new Blob([text], { type: 'text/plain;charset=utf-8' }), preWin);
        return;
      }

      if (record.format === 'json') {
        const payload = record.hasFileBlob ? await ctx.store.getMaterialFileBytes(record.id) : null;
        const { decodeUtf8Bytes } = await import('../../../core/fileParsers');
        const text = payload ? formatPrettyJson(decodeUtf8Bytes(payload.bytes)) : formatPrettyJson(record.rawText);
        ctx.deliverBlobToTab(lang, new Blob([text], { type: 'application/json;charset=utf-8' }), preWin);
        return;
      }

      if (record.format === 'pptx') {
        let pptxHtml = ctx.loadedPreviewForId === record.id ? ctx.loadedPptxHtml : null;
        if (!pptxHtml && record.hasFileBlob) {
          const payload = await ctx.store.getMaterialFileBytes(record.id);
          if (payload) {
            const [{ renderRichPptxHtml }, { browserInflate }] = await Promise.all([
              import('../../../core/originalViewer'),
              import('../../../adapters/inflate'),
            ]);
            const rendered = await renderRichPptxHtml(payload.bytes, browserInflate, lang);
            if (rendered.html) pptxHtml = rendered.html;
          }
        }
        const bodyHtml = pptxHtml || renderSafeMarkdown(record.rawText || '').html;
        const standalone = buildStandaloneOriginalHtml({
          title: record.title,
          fileName: record.fileName,
          formatLabel: 'PPTX · SLIDE DECK',
          bodyHtml,
          lang,
        });
        ctx.deliverBlobToTab(lang, new Blob([standalone], { type: 'text/html;charset=utf-8' }), preWin);
        return;
      }

      if (record.format === 'docx') {
        let docxHtml = ctx.loadedPreviewForId === record.id ? ctx.loadedDocxHtml : null;
        if (!docxHtml && record.hasFileBlob) {
          const payload = await ctx.store.getMaterialFileBytes(record.id);
          if (payload) {
            const [{ renderRichDocxHtml }, { browserInflate }] = await Promise.all([
              import('../../../core/originalViewer'),
              import('../../../adapters/inflate'),
            ]);
            const rendered = await renderRichDocxHtml(payload.bytes, browserInflate, lang);
            if (rendered.html) docxHtml = rendered.html;
          }
        }
        const bodyHtml = docxHtml || renderSafeMarkdown(record.rawText || '').html;
        const standalone = buildStandaloneOriginalHtml({
          title: record.title,
          fileName: record.fileName,
          formatLabel: 'DOCX · WORD ORIGINAL',
          bodyHtml,
          isDocxSheet: true,
          lang,
        });
        ctx.deliverBlobToTab(lang, new Blob([standalone], { type: 'text/html;charset=utf-8' }), preWin);
        return;
      }

      // MD / Built-in Policy standalone zero-script rendered document
      const mdHtml = renderSafeMarkdown(record.rawText || '').html;
      const standalone = buildStandaloneOriginalHtml({
        title: record.title,
        fileName: record.fileName,
        formatLabel: 'MARKDOWN ORIGINAL',
        bodyHtml: mdHtml,
        lang,
      });
      ctx.deliverBlobToTab(lang, new Blob([standalone], { type: 'text/html;charset=utf-8' }), preWin);
    } catch (err) {
      if (preWin && !preWin.closed) {
        try {
          preWin.close();
        } catch {
          // ignore
        }
      }
      ctx.statusNotice = {
        kind: 'error',
        text: localizeErrorMessage(lang, err, '打开原格式失败。', 'Failed to open original format.'),
      };
      ctx.rerender();
    }
  }


export async function loadBinaryPreview(ctx: MaterialsViewHost, record: MaterialRecord): Promise<void> {
    const seq = ++ctx.previewSeq;
    const lang = ctx.store.getLang();
    ctx.loadingPreviewForId = record.id;
    ctx.failedPreviewForId = null;
    ctx.failedPreviewMessage = null;

    try {
      const payload = await ctx.store.getMaterialFileBytes(record.id);
      if (seq !== ctx.previewSeq || ctx.lastRenderedRecordId !== record.id) {
        return;
      }
      if (!payload) {
        ctx.failedPreviewForId = record.id;
        ctx.failedPreviewMessage = pickUiText(
          lang,
          '未找到原文件二进制数据。',
          'Original binary data not found.'
        );
        return;
      }

      if (record.format === 'html') {
        if (payload.bytes.byteLength > MAX_INLINE_HTML_PREVIEW_BYTES) {
          ctx.htmlTooLargeForId = record.id;
          ctx.loadedPreviewForId = record.id;
        } else {
          const [{ decodeUtf8Bytes }, { prepareSandboxedHtmlPreview }] = await Promise.all([import('../../../core/fileParsers'), import('../../../core/originalViewer')]);
          ctx.prepareHtmlPreviewFn = prepareSandboxedHtmlPreview;
          ctx.loadedRawHtml = decodeUtf8Bytes(payload.bytes);
          ctx.loadedPreviewForId = record.id;
        }
      } else if (record.format === 'pdf') {
        ctx.revokeBlobUrl();
        const copy = new Uint8Array(payload.bytes.byteLength);
        copy.set(payload.bytes);
        const blob = new Blob([copy.buffer], { type: 'application/pdf' });
        ctx.activeBlobUrl = URL.createObjectURL(blob);
        ctx.loadedPreviewForId = record.id;
      } else if (record.format === 'docx') {
        const [{ renderRichDocxHtml }, { browserInflate }] = await Promise.all([
          import('../../../core/originalViewer'),
          import('../../../adapters/inflate'),
        ]);
        const rendered = await renderRichDocxHtml(payload.bytes, browserInflate, lang);
        if (seq !== ctx.previewSeq || ctx.lastRenderedRecordId !== record.id) return;
        ctx.loadedDocxHtml = rendered.html || null;
        ctx.loadedPreviewForId = record.id;
      } else if (record.format === 'pptx') {
        const [{ renderRichPptxHtml }, { browserInflate }] = await Promise.all([
          import('../../../core/originalViewer'),
          import('../../../adapters/inflate'),
        ]);
        const rendered = await renderRichPptxHtml(payload.bytes, browserInflate, lang);
        if (seq !== ctx.previewSeq || ctx.lastRenderedRecordId !== record.id) return;
        ctx.loadedPptxHtml = rendered.html || null;
        ctx.loadedPreviewForId = record.id;
      } else if (record.format === 'json') {
        const { decodeUtf8Bytes } = await import('../../../core/fileParsers');
        ctx.loadedJsonSource = decodeUtf8Bytes(payload.bytes);
        ctx.loadedPreviewForId = record.id;
      }
    } catch (err) {
      if (seq !== ctx.previewSeq || ctx.lastRenderedRecordId !== record.id) {
        return;
      }
      ctx.failedPreviewForId = record.id;
      ctx.failedPreviewMessage = localizeErrorMessage(
        ctx.store.getLang(),
        err,
        '载入原文件预览失败。',
        'Failed to load original file preview.'
      );
    } finally {
      if (ctx.loadingPreviewForId === record.id) {
        ctx.loadingPreviewForId = null;
      }
      if (seq === ctx.previewSeq && ctx.lastRenderedRecordId === record.id) {
        ctx.rerender();
      }
    }
  }


export async function triggerDownload(ctx: MaterialsViewHost, record: MaterialRecord): Promise<void> {
    const lang = ctx.store.getLang();
    try {
      const payload = await ctx.store.getMaterialFileBytes(record.id);
      if (!payload) {
        ctx.statusNotice = {
          kind: 'error',
          text: pickUiText(lang, '未找到原文件二进制数据。', 'Original file blob not found.'),
        };
        ctx.rerender();
        return;
      }
      triggerBlobDownload(payload.bytes, 'application/octet-stream', payload.fileName, 45_000);
    } catch (err) {
      ctx.statusNotice = {
        kind: 'error',
        text: localizeErrorMessage(lang, err, '下载原文件失败。', 'Failed to download original file.'),
      };
      ctx.rerender();
    }
  }
