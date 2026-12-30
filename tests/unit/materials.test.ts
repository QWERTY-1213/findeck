// @ts-expect-error Node built-in module for Vitest
import zlib from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  buildSupabaseApiHeaders,
  clearCloudConfig,
  isLegacyJwtKey,
  isServiceRoleJwt,
  loadCloudConfig,
  MemoryMaterialsAdapter,
  saveCloudConfig,
  SupabaseMaterialsAdapter,
  validateCloudConfig,
} from '../../src/adapters/materials';
import { SupabaseSubmissionsAdapter } from '../../src/adapters/submissions';
import { MemoryStorageAdapter } from '../../src/adapters/storage';
import {
  detectMaterialFormat,
  extractTextFromHtml,
  type InflateFn,
  injectSandboxCspIntoHtml,
  MAX_DECOMPRESSED_BYTES,
  MAX_MATERIAL_SIZE_BYTES,
  parseMaterialBytes,
  SANDBOX_HTML_CSP,
  sanitizeFileName,
} from '../../src/core/fileParsers';
import { renderSafeMarkdown } from '../../src/core/markdown';
import { analyzeMaterialContent, normalizeMaterialAnalysis } from '../../src/core/materialsAnalyzer';
import { computeCrc32 } from '../../src/core/ooxmlSecurity';
import { searchMaterials } from '../../src/core/search';

const nodeInflate: InflateFn = async (
  compressed: Uint8Array,
  rawDeflate: boolean,
  maxOutputBytes: number = MAX_DECOMPRESSED_BYTES
) => {
  const buf = rawDeflate
    ? zlib.inflateRawSync(compressed, { maxOutputLength: maxOutputBytes })
    : zlib.inflateSync(compressed, { maxOutputLength: maxOutputBytes });
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
};

function buildSingleEntryZip(entryName: string, payload: Uint8Array, deflate: boolean): Uint8Array {
  const nameBytes = new TextEncoder().encode(entryName);
  const body = deflate ? new Uint8Array(zlib.deflateRawSync(payload)) : payload;
  const method = deflate ? 8 : 0;
  const crc = computeCrc32(payload);

  const localHeader = new Uint8Array(30 + nameBytes.length);
  const ldv = new DataView(localHeader.buffer);
  ldv.setUint32(0, 0x04034b50, true);
  ldv.setUint16(4, 20, true);
  ldv.setUint16(8, method, true);
  ldv.setUint32(14, crc, true);
  ldv.setUint32(18, body.length, true);
  ldv.setUint32(22, payload.length, true);
  ldv.setUint16(26, nameBytes.length, true);
  localHeader.set(nameBytes, 30);

  const cdOffset = localHeader.length + body.length;
  const cdHeader = new Uint8Array(46 + nameBytes.length);
  const cdv = new DataView(cdHeader.buffer);
  cdv.setUint32(0, 0x02014b50, true);
  cdv.setUint16(4, 20, true);
  cdv.setUint16(6, 20, true);
  cdv.setUint16(10, method, true);
  cdv.setUint32(16, crc, true);
  cdv.setUint32(20, body.length, true);
  cdv.setUint32(24, payload.length, true);
  cdv.setUint16(28, nameBytes.length, true);
  cdv.setUint32(42, 0, true);
  cdHeader.set(nameBytes, 46);

  const eocd = new Uint8Array(22);
  const edv = new DataView(eocd.buffer);
  edv.setUint32(0, 0x06054b50, true);
  edv.setUint16(8, 1, true);
  edv.setUint16(10, 1, true);
  edv.setUint32(12, cdHeader.length, true);
  edv.setUint32(16, cdOffset, true);

  const total = new Uint8Array(localHeader.length + body.length + cdHeader.length + eocd.length);
  let pos = 0;
  total.set(localHeader, pos);
  pos += localHeader.length;
  total.set(body, pos);
  pos += body.length;
  total.set(cdHeader, pos);
  pos += cdHeader.length;
  total.set(eocd, pos);
  return total;
}

function buildMinimalPdf(streamBody: string, compress: boolean): Uint8Array {
  const rawBytes = new TextEncoder().encode(streamBody);
  const dataBytes = compress ? new Uint8Array(zlib.deflateSync(rawBytes)) : rawBytes;
  const filter = compress ? '/Filter /FlateDecode ' : '';
  const prefix = new TextEncoder().encode(
    `%PDF-1.4\n1 0 obj\n<< /Type /Page /Length ${dataBytes.length} ${filter}>>\nstream\n`
  );
  const suffix = new TextEncoder().encode('\nendstream\nendobj\n%%EOF\n');
  const out = new Uint8Array(prefix.length + dataBytes.length + suffix.length);
  out.set(prefix, 0);
  out.set(dataBytes, prefix.length);
  out.set(suffix, prefix.length + dataBytes.length);
  return out;
}

describe('Materials Parser, Safe Markdown & Structured Analyzer', () => {
  it('renders Markdown safely, blocks XSS & javascript: URIs, and preserves underscores/asterisks inside URLs', () => {
    const md = [
      '# 期权定价与平价',
      '',
      '正常文本 **加粗** 与 *斜体* 与 `c + K*e^(-rT) = p + S`',
      '',
      '<script>alert(1)</script>',
      '[bad](javascript:alert(2)) [good](https://example.com/a__b__c/*star*/doc)',
      'sentinel test: \u0000SLOT0\u0000',
      '',
      '| 维度 | 交易所 | OTC |',
      '| --- | --- | --- |',
      '| 信用风险 | CCP 隔离 | 双边暴露 |',
    ].join('\n');

    const res = renderSafeMarkdown(md);
    expect(res.headings).toHaveLength(1);
    expect(res.headings[0].text).toBe('期权定价与平价');
    expect(res.html).not.toContain('<script>');
    expect(res.html).not.toContain('javascript:');
    expect(res.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(res.html).toContain('href="https://example.com/a__b__c/*star*/doc"');
    expect(res.html).not.toContain('href="https://example.com/a<strong>');
    expect(res.html).toContain('<em>斜体</em>');
    expect(res.html).toContain('<table class="broadsheet-table">');
  });

  it('extracts text and headings from HTML safely even with unclosed script tags', () => {
    const html = `<!doctype html><html><head><title>IRP 精讲</title><style>body{color:red}</style></head>
      <body><h1>利率平价 (Interest Rate Parity)</h1><p>核心公式：F = S * e^((r_q - r_b) * T)</p><script>evil_unclosed()`;
    const res = extractTextFromHtml(html);
    expect(res.title).toBe('IRP 精讲');
    expect(res.headings).toHaveLength(1);
    expect(res.text).toContain('利率平价');
    expect(res.text).not.toContain('evil_unclosed');
    expect(res.text).not.toContain('color:red');
  });

  it('injectSandboxCspIntoHtml enforces strict prologue-only <head> matching and blocks comment/RCDATA/attribute bypasses', () => {
    // 1. Standard HTML injects CSP right inside prologue <head>
    const normal = '<!doctype html><!-- c --><html><head><title>OK</title></head><body>Hi</body></html>';
    const normalOut = injectSandboxCspIntoHtml(normal);
    expect(normalOut).toContain(`<head>${SANDBOX_HTML_CSP}<title>OK</title>`);

    // 2. Leading text + comment <head> bypass must wrap cleanly at top
    const commentBypass = 'a <!-- <head> --> <img src="https://evil.example/p">';
    const commentOut = injectSandboxCspIntoHtml(commentBypass);
    expect(commentOut.startsWith(`<!doctype html><html><head><meta charset="utf-8">${SANDBOX_HTML_CSP}</head><body>`)).toBe(true);

    // 3. RCDATA <title><head></title> bypass must wrap cleanly at top
    const rcdataBypass = '<title><head></title><img src="https://evil.example/p">';
    const rcdataOut = injectSandboxCspIntoHtml(rcdataBypass);
    expect(rcdataOut.startsWith(`<!doctype html><html><head><meta charset="utf-8">${SANDBOX_HTML_CSP}</head><body>`)).toBe(true);

    // 4. Attribute <div data-x="<head>"> bypass must wrap cleanly at top
    const attrBypass = '<div data-x="<head>">x</div>';
    const attrOut = injectSandboxCspIntoHtml(attrBypass);
    expect(attrOut.startsWith(`<!doctype html><html><head><meta charset="utf-8">${SANDBOX_HTML_CSP}</head><body>`)).toBe(true);
  });

  it('parses deflated DOCX archives and derives canonical MIME (ignoring spoofed MIME)', async () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body>
          <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>期货保证金与追保机制</w:t></w:r></w:p>
          <w:p><w:r><w:t/><w:t>核心结论：账户权益跌破维持保证金（Maintenance Margin）时必须补足至初始保证金（Initial Margin）。</w:t></w:r></w:p>
          <w:tbl>
            <w:tr><w:tc><w:p><w:r><w:t>层级</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>作用</w:t></w:r></w:p></w:tc></w:tr>
            <w:tr><w:tc><w:p><w:r><w:t>IM</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>开仓押金</w:t></w:r></w:p></w:tc></w:tr>
          </w:tbl>
        </w:body>
      </w:document>`;
    const zipBytes = buildSingleEntryZip('word/document.xml', new TextEncoder().encode(xml), true);

    const parsed = await parseMaterialBytes('margin_notes.docx', 'text/html', zipBytes, nodeInflate);
    expect(parsed.format).toBe('docx');
    expect(parsed.mimeType).toContain('wordprocessingml');
    expect(parsed.mimeType).not.toBe('text/html');
    expect(parsed.titleGuess).toBe('期货保证金与追保机制');
    expect(parsed.headings).toHaveLength(1);
    expect(parsed.rawText).toContain('Maintenance Margin');
    expect(parsed.rawText).toContain('| 层级 | 作用 |');
    expect(parsed.warning).toBeUndefined();
  });

  it('rejects fake PDFs without %PDF- magic bytes and parses real FlateDecode PDF streams', async () => {
    await expect(
      parseMaterialBytes('spoofed.pdf', 'text/html', new TextEncoder().encode('<script>x</script>'))
    ).rejects.toThrow(/PDF/i);

    const stream =
      'BT /F1 12 Tf (Put-Call Parity core formula: c + K*e^-rT = p + S. Common trap: never use expected stock return mu in BSM pricing.) Tj ET';
    const pdfBytes = buildMinimalPdf(stream, true);
    const parsed = await parseMaterialBytes('bsm_notes.pdf', 'text/html', pdfBytes, nodeInflate);
    expect(parsed.format).toBe('pdf');
    expect(parsed.mimeType).toBe('application/pdf');
    expect(parsed.rawText).toContain('Put-Call Parity');

    const analysis = analyzeMaterialContent({
      fileName: parsed.cleanFileName,
      format: parsed.format,
      text: parsed.rawText,
      warning: parsed.warning,
    });
    expect(analysis.suggestedModule).toBe('m4');
    expect(analysis.formulas.length).toBeGreaterThanOrEqual(1);
    expect(analysis.pitfalls.length).toBeGreaterThanOrEqual(1);
  });

  it('normalizes malformed/empty analysis objects safely without throwing', () => {
    const safe = normalizeMaterialAnalysis({ summary: 123, outline: 'bad', glossary: null });
    expect(safe.summary).toBe('');
    expect(safe.outline).toEqual([]);
    expect(safe.keyPoints).toEqual([]);
    expect(safe.formulas).toEqual([]);
    expect(safe.pitfalls).toEqual([]);
    expect(safe.glossary).toEqual([]);
    expect(safe.flashcardDrafts).toEqual([]);
    expect(safe.estimatedReadMinutes).toBe(1);
  });

  it('analyzes bilingual finance markdown into outline, keyPoints, formulas, pitfalls, glossary, and flashcard drafts', async () => {
    const md = [
      '# 期货持有成本与便利收益',
      '',
      '## 一、定价核心逻辑',
      '核心本质：商品远期价格由现货价格、无风险利率、仓储成本与便利收益（Convenience Yield）共同决定。',
      'F0 = S0 * e^((r + u - y) * T)',
      '',
      '## 二、考场常见陷阱',
      '注意误区：绝不能混淆现货溢价（Backwardation）与期货升水（Contango），便利收益高时远期贴水。',
    ].join('\n');

    const parsed = await parseMaterialBytes('commodities.md', 'text/markdown', new TextEncoder().encode(md));
    const analysis = analyzeMaterialContent({
      fileName: parsed.cleanFileName,
      format: parsed.format,
      text: parsed.rawText,
      headings: parsed.headings,
    });

    expect(analysis.suggestedModule).toBe('m3');
    expect(analysis.outline.length).toBeGreaterThanOrEqual(3);
    expect(analysis.keyPoints.length).toBeGreaterThanOrEqual(1);
    expect(analysis.formulas.some((f) => f.includes('F0 = S0'))).toBe(true);
    expect(analysis.pitfalls.length).toBeGreaterThanOrEqual(1);
    expect(analysis.glossary.length).toBeGreaterThanOrEqual(2);
    expect(analysis.flashcardDrafts.length).toBeGreaterThanOrEqual(2);
  });

  it('rejects unsupported formats, empty files, and oversized payloads', async () => {
    expect(detectMaterialFormat('malware.exe')).toBeNull();
    expect(sanitizeFileName('../../evil<>file.md')).toBe('evil__file.md');

    await expect(
      parseMaterialBytes('empty.md', 'text/markdown', new Uint8Array(0))
    ).rejects.toThrow();

    const oversized = new Uint8Array(MAX_MATERIAL_SIZE_BYTES + 1);
    await expect(
      parseMaterialBytes('big.txt', 'text/plain', oversized)
    ).rejects.toThrow(/15 MB/);
  });
});

describe('Materials Adapters (Memory + Supabase) & Hardened Auth Invariants', () => {
  it('enforces >= 8 char passcodes, rejects public->private without passcode, and blocks adminToken bypass in MemoryMaterialsAdapter', async () => {
    const repo = new MemoryMaterialsAdapter();
    const analysis = analyzeMaterialContent({
      fileName: 'ccp.md',
      format: 'md',
      text: '# CCP 违约瀑布\n核心结论：变动保证金 VM 不进入事前违约瀑布。',
    });

    // Rejects short passcode (< 8 chars)
    await expect(
      repo.uploadMaterial({
        title: '短口令失败',
        fileName: 'short.md',
        format: 'md',
        mimeType: 'text/markdown',
        bytes: new TextEncoder().encode('# x'),
        moduleTag: 'm6',
        visibility: 'private',
        passcode: '1234',
        analysis,
        rawText: '# x',
      })
    ).rejects.toThrow(/8/);

    const pub = await repo.uploadMaterial({
      title: '公开 CCP 笔记',
      fileName: 'ccp-public.md',
      format: 'md',
      mimeType: 'text/markdown',
      bytes: new TextEncoder().encode('# Public'),
      moduleTag: 'm6',
      visibility: 'public',
      analysis,
      rawText: '# Public',
    });

    // Rejects switching public -> private without providing a passcode (never silently downgrades)
    await expect(repo.updateMaterial(pub.id, { visibility: 'private' })).rejects.toThrow(/passcode|口令/i);

    const priv = await repo.uploadMaterial({
      title: '私密班内复习包',
      fileName: 'ccp-private.md',
      format: 'md',
      mimeType: 'text/markdown',
      bytes: new TextEncoder().encode('# Secret Private'),
      moduleTag: 'm6',
      visibility: 'private',
      passcode: 'CLASS#2026',
      analysis,
      rawText: '# Secret Private',
    });

    // Arbitrary adminToken MUST NOT bypass local passcode protection
    const adminBypassAttempt = await repo.listMaterials({ adminToken: 'any-random-string' });
    expect(adminBypassAttempt.map((m) => m.id)).toEqual([pub.id]);
    await expect(repo.getFileBytes(priv.id, { adminToken: 'any-random-string' })).rejects.toThrow(
      /passcode|口令/i
    );

    // Correct passcode unlocks private material & file
    const unlocked = await repo.listMaterials({ passcode: 'CLASS#2026' });
    expect(unlocked).toHaveLength(2);
    const payload = await repo.getFileBytes(priv.id, { passcode: 'CLASS#2026' });
    expect(payload).not.toBeNull();
    expect(new TextDecoder().decode(payload!.bytes)).toBe('# Secret Private');

    const materialHits = searchMaterials('违约瀑布', unlocked);
    expect(materialHits.length).toBeGreaterThanOrEqual(1);

    await repo.deleteMaterial(priv.id);
    expect((await repo.listMaterials({ passcode: 'CLASS#2026' })).map((m) => m.id)).toEqual([pub.id]);
  });

  it('validates CloudBackendConfig strictly (blocks http, embedded creds, sb_secret_) and supports lightweight list + on-demand detail', async () => {
    expect(validateCloudConfig({ supabaseUrl: 'http://evil.example.com', supabaseAnonKey: 'abc' }).ok).toBe(false);
    expect(validateCloudConfig({ supabaseUrl: 'https://user:pass@example.com', supabaseAnonKey: 'abc' }).ok).toBe(false);
    const fakeSecretKey = ['sb_secret_', 'test_only_0123456789'].join('');
    expect(validateCloudConfig({ supabaseUrl: 'https://demo.supabase.co', supabaseAnonKey: fakeSecretKey }).ok).toBe(false);
    expect(validateCloudConfig({ supabaseUrl: 'https://demo.supabase.co', supabaseAnonKey: 'public-anon' }).ok).toBe(true);

    const storage = new MemoryStorageAdapter();
    const cfg = {
      supabaseUrl: 'https://demo.supabase.co',
      supabaseAnonKey: 'public-anon-token',
      functionName: 'findeck-materials',
    };
    saveCloudConfig(storage, cfg);
    expect(loadCloudConfig(storage)).toEqual(cfg);
    clearCloudConfig(storage);
    expect(loadCloudConfig(storage)).toBeNull();

    const calls: Array<{ url: string; method: string; headers: Record<string, string> }> = [];
    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      const headers = (init?.headers ?? {}) as Record<string, string>;
      calls.push({ url, method, headers });

      if (method === 'GET' && url.includes('/materials?limit=50')) {
        return new Response(
          JSON.stringify({
            materials: [
              {
                id: 'mat_cloud_1',
                title: 'Cloud Deck',
                fileName: 'cloud.md',
                format: 'md',
                mimeType: 'text/html', // malicious/stale mime should be normalized to text/markdown
                sizeBytes: 12,
                moduleTag: 'm4',
                visibility: 'private',
                analysis: {}, // partial analysis should normalize safely
                rawText: '',
                createdAt: 1,
                updatedAt: 1,
                source: 'cloud',
                hasFileBlob: true,
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (method === 'GET' && url.endsWith('/materials/mat_cloud_1')) {
        return new Response(
          JSON.stringify({
            material: {
              id: 'mat_cloud_1',
              title: 'Cloud Deck',
              fileName: 'cloud.md',
              format: 'md',
              mimeType: 'text/markdown',
              sizeBytes: 12,
              moduleTag: 'm4',
              visibility: 'private',
              analysis: analyzeMaterialContent({ fileName: 'cloud.md', format: 'md', text: '# Full Body' }),
              rawText: '# Full Body',
              createdAt: 1,
              updatedAt: 1,
              source: 'cloud',
              hasFileBlob: true,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (method === 'POST' && url.endsWith('/materials')) {
        return new Response(
          JSON.stringify({
            material: {
              id: 'mat_cloud_2',
              title: 'Uploaded Deck',
              fileName: 'up.md',
              format: 'md',
              mimeType: 'text/markdown',
              sizeBytes: 12,
              moduleTag: 'm4',
              visibility: 'private',
              analysis: analyzeMaterialContent({ fileName: 'up.md', format: 'md', text: 'BSM' }),
              rawText: 'BSM',
              createdAt: 2,
              updatedAt: 2,
              source: 'cloud',
              hasFileBlob: true,
            },
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ deleted: true }), { status: 200 });
    };

    const adapter = new SupabaseMaterialsAdapter(cfg, mockFetch);
    const list = await adapter.listMaterials({ passcode: 'KEY#2026' });
    expect(calls[0].url).toBe('https://demo.supabase.co/functions/v1/findeck-materials/materials?limit=50');
    expect(calls[0].headers['x-passcode']).toBe('KEY#2026');
    expect(list[0].mimeType).toBe('text/markdown');
    expect(list[0].rawTextLoaded).toBe(false);
    expect(list[0].analysis.outline).toEqual([]);

    const detail = await adapter.getMaterialDetail('mat_cloud_1', { passcode: 'KEY#2026' });
    expect(detail?.rawText).toBe('# Full Body');
    expect(detail?.rawTextLoaded).toBe(true);

    await expect(
      adapter.uploadMaterial({
        title: 'No Auth',
        fileName: 'a.md',
        format: 'md',
        mimeType: 'text/markdown',
        bytes: new TextEncoder().encode('# hi'),
        moduleTag: 'general',
        visibility: 'public',
        analysis: analyzeMaterialContent({ fileName: 'a.md', format: 'md', text: '# hi' }),
        rawText: '# hi',
      })
    ).rejects.toThrow(/Admin Token|管理口令/i);

    const created = await adapter.uploadMaterial(
      {
        title: 'Uploaded Deck',
        fileName: 'up.md',
        format: 'md',
        mimeType: 'text/markdown',
        bytes: new TextEncoder().encode('# BSM'),
        moduleTag: 'm4',
        visibility: 'private',
        passcode: 'KEY#2026',
        analysis: analyzeMaterialContent({ fileName: 'up.md', format: 'md', text: '# BSM' }),
        rawText: '# BSM',
      },
      { adminToken: 'SUPER_SECRET_1234' }
    );
    expect(created.id).toBe('mat_cloud_2');
  });

  it('handles Supabase publishable keys without Bearer Authorization, keeps legacy anon JWT Bearer, and blocks service_role JWT', async () => {
    const b64u = (obj: Record<string, unknown>) =>
      btoa(JSON.stringify(obj)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const fakeServiceJwt = `${b64u({ alg: 'HS256', typ: 'JWT' })}.${b64u({ role: 'service_role' })}.sig_test_only`;
    const fakeUpperServiceJwt = `${b64u({ alg: 'HS256', typ: 'JWT' })}.${b64u({ role: ' SERVICE_ROLE ' })}.sig_test_only`;
    const fakeAnonJwt = `${b64u({ alg: 'HS256', typ: 'JWT' })}.${b64u({ role: 'anon' })}.sig_test_only`;
    const fakeMalformedJwt = `${b64u({ alg: 'HS256', typ: 'JWT' })}.a.sig_test_only`;
    const fakePublishable = ['sb_publishable_', 'demo_key_2026'].join('');

    expect(isLegacyJwtKey(`  ${fakeAnonJwt}  `)).toBe(true);
    expect(isLegacyJwtKey(fakePublishable)).toBe(false);
    expect(isServiceRoleJwt(fakeServiceJwt)).toBe(true);
    expect(isServiceRoleJwt(fakeUpperServiceJwt)).toBe(true);
    expect(isServiceRoleJwt(fakeMalformedJwt)).toBe(false);
    expect(isServiceRoleJwt(fakeAnonJwt)).toBe(false);

    expect(
      validateCloudConfig({ supabaseUrl: 'https://demo.supabase.co', supabaseAnonKey: fakeServiceJwt }).ok
    ).toBe(false);
    expect(
      validateCloudConfig({ supabaseUrl: 'https://demo.supabase.co', supabaseAnonKey: fakeUpperServiceJwt }).ok
    ).toBe(false);
    expect(
      validateCloudConfig({ supabaseUrl: 'https://demo.supabase.co', supabaseAnonKey: fakeAnonJwt }).ok
    ).toBe(true);
    expect(
      validateCloudConfig({ supabaseUrl: 'https://demo.supabase.co', supabaseAnonKey: fakePublishable }).ok
    ).toBe(true);

    // Trims apiKey and blocks extra from overriding apikey/Authorization or prototype keys
    const poisonedExtra = JSON.parse(
      '{"apikey":"evil","authorization":"Bearer evil","Authorization":"Bearer evil2","x-passcode":"PASS#2026","__proto__":{"polluted":"yes"}}'
    ) as Record<string, string>;
    const pubHeaders = buildSupabaseApiHeaders(`  ${fakePublishable}  `, poisonedExtra);
    expect(pubHeaders).toEqual({ apikey: fakePublishable, 'x-passcode': 'PASS#2026' });
    expect(pubHeaders.Authorization).toBeUndefined();
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();

    const jwtHeaders = buildSupabaseApiHeaders(`  ${fakeAnonJwt}  `, poisonedExtra);
    expect(jwtHeaders).toEqual({
      apikey: fakeAnonJwt,
      Authorization: `Bearer ${fakeAnonJwt}`,
      'x-passcode': 'PASS#2026',
    });

    const seenHeaders: Array<Record<string, string>> = [];
    const mockFetch: typeof fetch = async (input, init) => {
      seenHeaders.push((init?.headers ?? {}) as Record<string, string>);
      const url = String(input);
      if (url.endsWith('/admin/verify')) {
        return new Response(JSON.stringify({ ok: true, inboxEnabled: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (init?.method === 'POST' || init?.method === 'PATCH') {
        return new Response(
          JSON.stringify({
            material: {
              id: 'mat_pub_1',
              title: 'Pub Test',
              fileName: 'p.md',
              format: 'md',
              mimeType: 'text/markdown',
              sizeBytes: 4,
              moduleTag: 'general',
              visibility: 'public',
              analysis: analyzeMaterialContent({ fileName: 'p.md', format: 'md', text: '# hi' }),
              rawText: '# hi',
              createdAt: 1,
              updatedAt: 2,
              source: 'cloud',
              hasFileBlob: true,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ materials: [], campaign: null, deleted: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const pubMat = new SupabaseMaterialsAdapter(
      { supabaseUrl: 'https://demo.supabase.co', supabaseAnonKey: fakePublishable, functionName: 'findeck-materials' },
      mockFetch
    );
    const pubSub = new SupabaseSubmissionsAdapter(
      { supabaseUrl: 'https://demo.supabase.co', supabaseAnonKey: fakePublishable, functionName: 'findeck-materials' },
      mockFetch
    );
    await pubMat.listMaterials();
    await pubMat.verifyAdminToken('ADMIN_SECRET_1234');
    await pubMat.uploadMaterial(
      {
        title: 'Pub Test',
        fileName: 'p.md',
        format: 'md',
        mimeType: 'text/markdown',
        bytes: new TextEncoder().encode('# hi'),
        moduleTag: 'general',
        visibility: 'public',
        analysis: analyzeMaterialContent({ fileName: 'p.md', format: 'md', text: '# hi' }),
        rawText: '# hi',
      },
      { adminToken: 'ADMIN_SECRET_1234' }
    );
    await pubMat.updateMaterial('mat_pub_1', { title: 'Pub Updated' }, { adminToken: 'ADMIN_SECRET_1234' });
    await pubMat.deleteMaterial('mat_pub_1', { adminToken: 'ADMIN_SECRET_1234' });
    await pubSub.getPublicCampaign('demo-camp');

    expect(seenHeaders).toHaveLength(6);
    for (const h of seenHeaders) {
      expect(h.apikey).toBe(fakePublishable);
      expect(h.Authorization).toBeUndefined();
    }

    const jwtMat = new SupabaseMaterialsAdapter(
      { supabaseUrl: 'https://demo.supabase.co', supabaseAnonKey: fakeAnonJwt, functionName: 'findeck-materials' },
      mockFetch
    );
    await jwtMat.listMaterials();
    expect(seenHeaders[6].apikey).toBe(fakeAnonJwt);
    expect(seenHeaders[6].Authorization).toBe(`Bearer ${fakeAnonJwt}`);
  });
});
