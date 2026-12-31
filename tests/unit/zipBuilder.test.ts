import { describe, expect, it } from 'vitest';
import { MemoryMaterialsAdapter } from '../../src/adapters/materials';
import {
  computeBytesSha256Hex,
  LocalIndexedDBSubmissionsAdapter,
} from '../../src/adapters/submissions';
import { computeCrc32, parseSafeZipArchive } from '../../src/core/ooxmlSecurity';
import { generateIdempotencyKey, generateReceiptToken } from '../../src/core/submissionProtocol';
import {
  buildBatchZipFileName,
  buildStoreZipArchive,
  buildStoreZipChunks,
  buildSubmissionsBatchZip,
  buildSubmissionsManifestText,
  deduplicateZipEntryName,
  encodeUtf8Bytes,
  encodeUtf8Fallback,
  estimateBatchZipOverheadBytes,
  MAX_ZIP32_ENTRIES,
  sanitizeManifestLine,
  sanitizeZipEntryFileName,
  SUBMISSIONS_MANIFEST_FILENAME,
  toDosDateTime,
} from '../../src/core/zipBuilder';

function concatChunks(chunks: readonly Uint8Array[]): Uint8Array {
  const total = chunks.reduce((s, c) => s + c.byteLength, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.byteLength;
  }
  return out;
}

describe('zipBuilder (zero-dependency UTF-8 ZIP32 STORE packer)', () => {
  it('sanitizes path traversal, C0/C1/Bidi/zero-width chars, multi-dot Windows reserved names, and untrusted fallbacks', () => {
    expect(sanitizeZipEntryFileName('../../evil/secret.pdf')).toBe('secret.pdf');
    expect(sanitizeZipEntryFileName('D:\\Courses\\Sub\\期中作业.docx')).toBe('期中作业.docx');
    expect(sanitizeZipEntryFileName('a\u202Efdp.exe')).toBe('afdp.exe');
    expect(sanitizeZipEntryFileName('a\u0085\u009B\u061C\u200B\u200F\uFEFFb.pdf')).toBe('ab.pdf');
    expect(sanitizeZipEntryFileName('CON.txt')).toBe('_CON.txt');
    expect(sanitizeZipEntryFileName('CON.tar.gz')).toBe('_CON.tar.gz');
    expect(sanitizeZipEntryFileName('nul.pdf.bak')).toBe('_nul.pdf.bak');
    expect(sanitizeZipEntryFileName('com\u00b9.txt')).toBe('_com\u00b9.txt');
    expect(sanitizeZipEntryFileName('nul')).toBe('_nul');
    expect(sanitizeZipEntryFileName('bad<>:"|?*name.md')).toBe('bad_______name.md');
    expect(sanitizeZipEntryFileName('   ...   ', '../../CON.txt')).toBe('_CON.txt');
  });

  it('truncates long UTF-8 and 4-byte emoji filenames cleanly without breaking surrogate pairs', () => {
    const longCn = `${'金融市场与衍生品复习笔记'.repeat(12)}.pdf`;
    const safeCn = sanitizeZipEntryFileName(longCn);
    expect(safeCn.endsWith('.pdf')).toBe(true);
    expect(encodeUtf8Bytes(safeCn).byteLength).toBeLessThanOrEqual(180);

    const longEmoji = `${'📘🚀'.repeat(40)}.pdf`;
    const safeEmoji = sanitizeZipEntryFileName(longEmoji);
    expect(safeEmoji.endsWith('.pdf')).toBe(true);
    expect(encodeUtf8Bytes(safeEmoji).byteLength).toBeLessThanOrEqual(180);
    // Re-encoding and decoding confirms zero lone surrogates
    expect(new TextDecoder('utf-8', { fatal: true }).decode(encodeUtf8Bytes(safeEmoji))).toBe(safeEmoji);
  });

  it('deduplicates filenames NFC-normalized and case-insensitively without overwriting', () => {
    const used = new Set<string>();
    expect(deduplicateZipEntryName('Report.pdf', used)).toBe('Report.pdf');
    expect(deduplicateZipEntryName('report.pdf', used)).toBe('report (2).pdf');
    expect(deduplicateZipEntryName('REPORT.PDF', used)).toBe('REPORT (3).PDF');
    expect(deduplicateZipEntryName('report (2).pdf', used)).toBe('report (2) (2).pdf');

    // macOS APFS NFC vs NFD equivalence
    const nfc = 'caf\u00e9.pdf';
    const nfd = 'cafe\u0301.pdf';
    expect(deduplicateZipEntryName(nfc, used)).toBe(nfc);
    expect(deduplicateZipEntryName(nfd, used)).toBe('cafe\u0301 (2).pdf');
  });

  it('matches TextEncoder byte-for-byte in pure ES2015 UTF-8 fallback (ASCII, 2-byte, 3-byte CJK, 4-byte emoji, lone surrogate)', () => {
    const sample = 'Hello café 广金金融衍生品 📘🚀';
    expect(encodeUtf8Fallback(sample)).toEqual(new TextEncoder().encode(sample));
    // Lone high surrogate replaced with U+FFFD (EF BF BD)
    expect(encodeUtf8Fallback('A\uD800B')).toEqual(new Uint8Array([0x41, 0xef, 0xbf, 0xbd, 0x42]));
  });

  it('produces zero-copy payload chunks matching buildStoreZipArchive byte-for-byte and round-trips through parseSafeZipArchive', async () => {
    const pdfSample = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0a, 0x00, 0xff]);
    const cnText = encodeUtf8Bytes('第一章 衍生品与无套利定价\n测试内容 12345');
    const emptyBuf = new Uint8Array(0);
    const dupText = encodeUtf8Bytes('第二份同名文件');

    const sources = [
      { name: SUBMISSIONS_MANIFEST_FILENAME, bytes: cnText, modifiedAtMs: Date.UTC(2026, 4, 15, 10, 30, 0) },
      { name: '作业.pdf', bytes: pdfSample, modifiedAtMs: Date.UTC(2026, 4, 15, 10, 31, 0) },
      { name: '作业.pdf', bytes: dupText, modifiedAtMs: Date.UTC(2026, 4, 15, 10, 32, 0) },
      { name: 'empty.txt', bytes: emptyBuf },
    ];
    const opts = { nowMs: Date.UTC(2026, 4, 15, 10, 35, 0) };

    const chunked = buildStoreZipChunks(sources, opts);
    const contiguous = buildStoreZipArchive(sources, opts);

    // Zero-copy guarantee: payload Uint8Array references are preserved directly inside chunks
    expect(chunked.chunks.includes(pdfSample)).toBe(true);
    expect(chunked.chunks.includes(cnText)).toBe(true);
    expect(chunked.totalBytes).toBe(contiguous.bytes.byteLength);
    expect(concatChunks(chunked.chunks)).toEqual(contiguous.bytes);

    expect(contiguous.entries.map((e) => e.entryName)).toEqual([
      SUBMISSIONS_MANIFEST_FILENAME,
      '作业.pdf',
      '作业 (2).pdf',
      'empty.txt',
    ]);

    const parsed = parseSafeZipArchive(contiguous.bytes);
    expect(parsed.entryList.length).toBe(4);
    for (const meta of parsed.entryList) {
      expect(meta.method).toBe(0);
      expect((meta.flags & 0x0800) !== 0).toBe(true);
    }

    expect(await parsed.extractEntry(SUBMISSIONS_MANIFEST_FILENAME, 1024 * 1024)).toEqual(cnText);
    expect(await parsed.extractEntry('作业.pdf', 1024 * 1024)).toEqual(pdfSample);
    expect(await parsed.extractEntry('作业 (2).pdf', 1024 * 1024)).toEqual(dupText);
    expect(await parsed.extractEntry('empty.txt', 1024 * 1024)).toEqual(emptyBuf);
    expect(computeCrc32(pdfSample)).toBe(contiguous.entries[1].crc32);
  });

  it('enforces empty, entry count, NaN option fallback, 65534 ZIP32 cap, and total size guardrails', () => {
    expect(MAX_ZIP32_ENTRIES).toBe(65534);
    expect(() => buildStoreZipArchive([])).toThrow(/No files provided/);
    expect(() =>
      buildStoreZipArchive(
        [
          { name: 'a.txt', bytes: new Uint8Array(10) },
          { name: 'b.txt', bytes: new Uint8Array(10) },
        ],
        { maxEntries: 1 }
      )
    ).toThrow(/max batch ZIP entry cap/);
    expect(() =>
      buildStoreZipArchive([{ name: 'big.bin', bytes: new Uint8Array(2048) }], {
        maxTotalBytes: 1024,
      })
    ).toThrow(/ZIP size limit|size exceeds/);

    // NaN options must safely fall back instead of bypassing guardrails
    const resWithNaN = buildStoreZipArchive([{ name: 'ok.txt', bytes: new Uint8Array([1, 2, 3]) }], {
      maxEntries: Number.NaN,
      maxTotalBytes: Number.NaN,
      nowMs: Number.NaN,
    });
    expect(resWithNaN.entries.length).toBe(1);
    expect(estimateBatchZipOverheadBytes(499)).toBeGreaterThan(1_500_000);
  });

  it('encodes DOS date/time accurately and guards pre-1980 & out-of-range Invalid Date timestamps', () => {
    const oldDos = toDosDateTime(Date.UTC(1970, 0, 1, 0, 0, 0));
    expect(oldDos.dosDate).toBe((0 << 9) | (1 << 5) | 1);
    expect(oldDos.dosTime).toBe(0);

    const sample = new Date(2026, 5, 18, 14, 22, 10);
    const recentDos = toDosDateTime(sample.getTime());
    expect((recentDos.dosDate >> 9) + 1980).toBe(2026);
    expect((recentDos.dosDate >> 5) & 0x0f).toBe(6);
    expect(recentDos.dosDate & 0x1f).toBe(18);
    expect((recentDos.dosTime >> 11) & 0x1f).toBe(14);
    expect((recentDos.dosTime >> 5) & 0x3f).toBe(22);
    expect((recentDos.dosTime & 0x1f) * 2).toBe(10);

    // Finite-but-overflowing JS timestamp (1e20) must NEVER emit NaN or month=0/day=0
    const overflowDos = toDosDateTime(1e20);
    expect((overflowDos.dosDate >> 5) & 0x0f).toBeGreaterThanOrEqual(1);
    expect(overflowDos.dosDate & 0x1f).toBeGreaterThanOrEqual(1);
    const zipName = buildBatchZipFileName('pending', 1e20);
    expect(zipName).not.toContain('NaN');
  });

  it('strips Unicode LS/PS/NEL/C1/Bidi injection from manifest lines including zipEntryName', () => {
    const evil = '正常标题\u2028[99] 伪造条目\u2029\u0085\u009B31m\u202Egpj.exe';
    const cleaned = sanitizeManifestLine(evil, 200);
    expect(cleaned).not.toMatch(/[\r\n\u0085\u009B\u2028\u2029\u202E]/);

    const manifest = buildSubmissionsManifestText(
      [
        {
          submissionId: 'sub_001',
          title: evil,
          originalFileName: 'options.pdf',
          zipEntryName: 'options.pdf\r\nFAKE_INJECTION',
          status: 'pending',
          format: 'pdf',
          sizeBytes: 4096,
          submitterAlias: '同学A\u200F',
          submitterNote: '含第 4 章例题\n已校对',
          contentSha256: 'a'.repeat(64),
          createdAtMs: Date.UTC(2026, 5, 18, 8, 0, 0),
          outcome: 'included',
        },
        {
          submissionId: 'sub_002',
          title: '已撤回稿件',
          originalFileName: 'old.docx',
          zipEntryName: null,
          status: 'withdrawn',
          format: 'docx',
          sizeBytes: 1024,
          submitterAlias: '',
          submitterNote: '',
          contentSha256: null,
          createdAtMs: Date.UTC(2026, 5, 18, 8, 5, 0),
          outcome: 'failed',
          errorReason: '原件已清理',
        },
      ],
      Date.UTC(2026, 5, 18, 9, 0, 0)
    );

    expect(manifest.startsWith('\uFEFF')).toBe(true);
    expect(manifest).toContain('总计 / Total: 2 | 成功打包 / Included: 1 | 失败跳过 / Failed: 1');
    expect(manifest).toContain('包内文件名 / In ZIP : options.pdf FAKE_INJECTION');
    expect(manifest).toContain('FAILED (原件已清理)');
    expect(manifest).not.toContain('\u2028');
    expect(manifest).not.toContain('\u202E');
    expect(buildBatchZipFileName('pending', new Date(2026, 5, 18, 9, 7, 0).getTime())).toBe(
      'findeck-inbox-pending-20260618-0907.zip'
    );
  });

  it('packages submissions via single-source buildSubmissionsBatchZip with manifest collision safety and tail spill', async () => {
    const f1 = encodeUtf8Bytes('user-uploaded-manifest-collision');
    const f2 = new Uint8Array(600).fill(0x41);
    const f3 = new Uint8Array(600).fill(0x42);

    // 1) Submission named identically to `00_投稿清单.txt` must be deduplicated to `00_投稿清单 (2).txt`
    // 2) Tight maxTotalBytes spills trailing item gracefully into manifest `failed` instead of throwing
    const built = buildSubmissionsBatchZip(
      [
        {
          submissionId: 'sub_a',
          title: '撞名测试',
          originalFileName: SUBMISSIONS_MANIFEST_FILENAME,
          status: 'pending',
          format: 'txt',
          sizeBytes: f1.byteLength,
          submitterAlias: 'A',
          submitterNote: '',
          contentSha256: null,
          createdAtMs: Date.UTC(2026, 5, 18, 9, 0, 0),
          bytes: f1,
        },
        {
          submissionId: 'sub_b',
          title: '文件B',
          originalFileName: 'b.bin',
          status: 'pending',
          format: 'txt',
          sizeBytes: f2.byteLength,
          submitterAlias: '',
          submitterNote: '',
          contentSha256: null,
          createdAtMs: Date.UTC(2026, 5, 18, 9, 1, 0),
          bytes: f2,
        },
        {
          submissionId: 'sub_c',
          title: '文件C（溢出降级）',
          originalFileName: 'c.bin',
          status: 'pending',
          format: 'txt',
          sizeBytes: f3.byteLength,
          submitterAlias: '',
          submitterNote: '',
          contentSha256: null,
          createdAtMs: Date.UTC(2026, 5, 18, 9, 2, 0),
          bytes: f3,
        },
      ],
      { maxTotalBytes: 2900, nowMs: Date.UTC(2026, 5, 18, 9, 5, 0) }
    );

    expect(built.includedCount).toBe(2);
    expect(built.failedCount).toBe(1);
    expect(built.totalBytes).toBeLessThanOrEqual(2900);
    expect(built.rows[0].zipEntryName).toBe('00_投稿清单 (2).txt');
    expect(built.rows[2].outcome).toBe('failed');
    expect(built.rows[2].zipEntryName).toBeNull();

    const parsed = parseSafeZipArchive(concatChunks(built.chunks));
    expect(parsed.entryList.map((e) => e.rawName)).toEqual([
      SUBMISSIONS_MANIFEST_FILENAME,
      '00_投稿清单 (2).txt',
      'b.bin',
    ]);
    expect(await parsed.extractEntry('00_投稿清单 (2).txt', 1024 * 1024)).toEqual(f1);
  });

  it('paginates LocalIndexedDBSubmissionsAdapter with compound (createdAt, id) cursor without dropping same-millisecond items and round-trips batch ZIP', async () => {
    const matRepo = new MemoryMaterialsAdapter();
    const subRepo = new LocalIndexedDBSubmissionsAdapter(matRepo);
    const camp = await subRepo.createCampaign({
      slug: 'batch-e2e-test',
      title: '期中资料征集',
      intakeCode: 'BatchTest#2026',
      maxItems: 50,
    });

    const totalItems = 35;
    for (let i = 0; i < totalItems; i += 1) {
      const content = encodeUtf8Bytes(`第 ${i + 1} 份投稿正文`);
      const sha = await computeBytesSha256Hex(content);
      await subRepo.submitMaterial({
        campaignSlug: camp.slug,
        intakeCode: 'BatchTest#2026',
        receiptToken: generateReceiptToken(),
        idempotencyKey: generateIdempotencyKey(),
        contentSha256: sha,
        title: `资料 #${i + 1}`,
        fileName: `笔记_${(i % 5) + 1}.txt`,
        format: 'txt',
        docType: 'general',
        moduleTag: 'general',
        bytes: content,
      });
    }

    const page1 = await subRepo.listAdminSubmissions({ status: 'pending', limit: 20 });
    expect(page1.submissions.length).toBe(20);
    expect(page1.nextCursorCreatedAt).not.toBeNull();
    expect(page1.nextCursorId).not.toBeNull();

    const page2 = await subRepo.listAdminSubmissions({
      status: 'pending',
      cursorCreatedAt: page1.nextCursorCreatedAt!,
      cursorId: page1.nextCursorId!,
      limit: 20,
    });
    expect(page2.submissions.length).toBe(15);
    expect(page2.nextCursorCreatedAt).toBeNull();

    const allIds = new Set([...page1.submissions, ...page2.submissions].map((s) => s.id));
    expect(allIds.size).toBe(totalItems);

    // Download via adapter (respecting AbortSignal) and package via buildSubmissionsBatchZip
    const abortedCtrl = new AbortController();
    abortedCtrl.abort();
    await expect(
      subRepo.downloadAdminSubmissionFile(page1.submissions[0].id, undefined, {
        signal: abortedCtrl.signal,
      })
    ).rejects.toThrow(/aborted/i);

    const inputs = await Promise.all(
      page1.submissions.slice(0, 6).map(async (sub) => {
        const dl = await subRepo.downloadAdminSubmissionFile(sub.id);
        return {
          submissionId: sub.id,
          title: sub.title,
          originalFileName: dl?.fileName || sub.fileName,
          status: sub.status,
          format: sub.format,
          sizeBytes: dl?.bytes.byteLength ?? sub.sizeBytes,
          submitterAlias: sub.submitterAlias,
          submitterNote: sub.submitterNote,
          contentSha256: sub.contentSha256,
          createdAtMs: sub.createdAt,
          bytes: dl?.bytes ?? null,
        };
      })
    );

    const batch = buildSubmissionsBatchZip(inputs);
    expect(batch.includedCount).toBe(6);
    expect(batch.failedCount).toBe(0);
    const parsed = parseSafeZipArchive(concatChunks(batch.chunks));
    expect(parsed.entryList.length).toBe(7); // 1 manifest + 6 files
  });
});
