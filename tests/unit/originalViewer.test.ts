// @ts-expect-error Node built-in module for Vitest
import zlib from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { browserInflate } from '../../src/adapters/inflate';
import {
  type InflateFn,
  MAX_DECOMPRESSED_BYTES,
  SANDBOX_HTML_CSP,
} from '../../src/core/fileParsers';
import { computeCrc32 } from '../../src/core/ooxmlSecurity';
import {
  buildStandaloneOriginalHtml,
  findTextMatches,
  formatPrettyJson,
  highlightSafeHtml,
  prepareSandboxedHtmlPreview,
  renderRichDocxHtml,
  splitTextByQuery,
  STANDALONE_STATIC_CSP,
} from '../../src/core/originalViewer';
import { filterHubDirectory } from '../../src/core/search';
import {
  BUILTIN_POLICY_GUIDE,
  BUILTIN_POLICY_GUIDE_ID,
} from '../../src/data/builtinPolicyGuide';
import { FLASHCARDS } from '../../src/data/flashcards';
import { KNOWLEDGE_POINTS } from '../../src/data/knowledgePoints';
import { MODULES } from '../../src/data/modules';
import { QUIZZES } from '../../src/data/quizzes';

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

describe('v3.1 Homepage Directory Search, Original-Format Viewer & In-Document Search', () => {
  it('filters Hub directory cleanly across both flagship Course KPs/Modules and Policy Clauses/RedLines', () => {
    const empty = filterHubDirectory('', {
      modules: MODULES,
      knowledgePoints: KNOWLEDGE_POINTS,
      flashcards: FLASHCARDS,
      quizzes: QUIZZES,
      materials: [BUILTIN_POLICY_GUIDE],
    });
    expect(empty.active).toBe(false);
    expect(empty.totalMatchedDocs).toBe(2);

    const bsm = filterHubDirectory('BSM', {
      modules: MODULES,
      knowledgePoints: KNOWLEDGE_POINTS,
      flashcards: FLASHCARDS,
      quizzes: QUIZZES,
      materials: [BUILTIN_POLICY_GUIDE],
    });
    expect(bsm.active).toBe(true);
    expect(bsm.course.matched).toBe(true);
    expect(bsm.course.kpIds.length).toBeGreaterThanOrEqual(1);
    expect(bsm.course.snippets.length).toBeGreaterThanOrEqual(1);
    expect(bsm.materials[BUILTIN_POLICY_GUIDE_ID].matched).toBe(false);

    const defer = filterHubDirectory('缓考', {
      modules: MODULES,
      knowledgePoints: KNOWLEDGE_POINTS,
      flashcards: FLASHCARDS,
      quizzes: QUIZZES,
      materials: [BUILTIN_POLICY_GUIDE],
    });
    expect(defer.course.matched).toBe(false);
    expect(defer.materials[BUILTIN_POLICY_GUIDE_ID].matched).toBe(true);
    expect(defer.materials[BUILTIN_POLICY_GUIDE_ID].matchedClauseIds).toContain('clause-15');
    expect(defer.materials[BUILTIN_POLICY_GUIDE_ID].matchLabels.length).toBeGreaterThanOrEqual(1);
    expect(defer.totalMatchedDocs).toBe(1);
    expect(defer.totalMatchedNodes).toBeGreaterThanOrEqual(1);

    // Regression: searching the visible Hub course title & Actuarial Science (FRM) subgroup aliases must match
    for (const q of ['金融市场与衍生品', '精算学（FRM）', '精算学(FRM)', 'FRM', 'Actuarial Science (FRM)']) {
      const courseByMeta = filterHubDirectory(
        q,
        {
          modules: MODULES,
          knowledgePoints: KNOWLEDGE_POINTS,
          flashcards: FLASHCARDS,
          quizzes: QUIZZES,
          materials: [BUILTIN_POLICY_GUIDE],
        },
        q.startsWith('Actuarial') ? 'en' : 'zh'
      );
      expect(courseByMeta.course.matched).toBe(true);
      expect(courseByMeta.totalMatchedDocs).toBe(1);
    }

    // Regression: EN mode search snippets must not leak Chinese prefixes
    const bsmEn = filterHubDirectory(
      'BSM',
      {
        modules: MODULES,
        knowledgePoints: KNOWLEDGE_POINTS,
        flashcards: FLASHCARDS,
        quizzes: QUIZZES,
        materials: [BUILTIN_POLICY_GUIDE],
      },
      'en'
    );
    expect(bsmEn.course.snippets.length).toBeGreaterThanOrEqual(1);
    expect(bsmEn.course.snippets.every((s) => !/[闪卡测验]/.test(s.label))).toBe(true);

    const deferEn = filterHubDirectory(
      '缓考',
      {
        modules: MODULES,
        knowledgePoints: KNOWLEDGE_POINTS,
        flashcards: FLASHCARDS,
        quizzes: QUIZZES,
        materials: [BUILTIN_POLICY_GUIDE],
      },
      'en'
    );
    expect(
      deferEn.materials[BUILTIN_POLICY_GUIDE_ID].matchLabels.every(
        (m) => !/^(红线|判定|目录)\s*·/.test(m.text)
      )
    ).toBe(true);
  });

  it('finds text matches with accurate 1-based line numbers and context snippets in linear O(n) time', () => {
    const sample = '第一行介绍\n第二行包含 缓考 申请规则\n第三行再次提到缓考截止节点';
    const res = findTextMatches(sample, '缓考');
    expect(res.totalCount).toBe(2);
    expect(res.truncated).toBe(false);
    expect(res.matches[0].lineNo).toBe(2);
    expect(res.matches[1].lineNo).toBe(3);
    expect(res.matches[0].matched).toBe('缓考');

    const split = splitTextByQuery('缓考与补考区别：缓考按正考计分', '缓考');
    expect(split.parts.filter((p) => p.hit)).toHaveLength(2);
    expect(split.nextHitIndex).toBe(2);
  });

  it('highlights safe HTML without corrupting HTML entities, skipping <script>/<style> blocks and resisting ReDoS', () => {
    const safeHtml =
      '<p data-x="lt amp">Escaped &lt;script&gt;alert(1)&lt;/script&gt; and normal lt text.</p><style>.lt{color:red}</style>';

    // Searching "lt" must match ONLY the plain word "lt", NEVER corrupt "&lt;" or attribute "data-x" or <style>
    const ltRes = highlightSafeHtml(safeHtml, 'lt');
    expect(ltRes.count).toBe(1);
    expect(ltRes.html).toContain('&lt;script&gt;');
    expect(ltRes.html).toContain('<mark class="doc-search-hit" data-hit-idx="0">lt</mark>');
    expect(ltRes.html).toContain('<style>.lt{color:red}</style>');
    expect(ltRes.html).toContain('data-x="lt amp"');

    // Searching "<script>" matches the literal escaped text and keeps output strictly escaped (0 XSS!)
    const xssRes = highlightSafeHtml(safeHtml, '<script>');
    expect(xssRes.count).toBe(1);
    expect(xssRes.html).not.toContain('<script>');
    expect(xssRes.html).toContain('<mark class="doc-search-hit" data-hit-idx="0">&lt;script&gt;</mark>');

    // Adversarial linear-time test
    const start = Date.now();
    const evil = `<p>${'<div data-a=">>>">'.repeat(2000)}target${'</p>'.repeat(2000)}`;
    const perfRes = highlightSafeHtml(evil, 'target');
    expect(perfRes.count).toBe(1);
    expect(Date.now() - start).toBeLessThan(300);
  });

  it('prepares sandboxed HTML preview with prologue-first CSP and script-free search highlighting', () => {
    const raw = '<!doctype html><html><head><title>Demo</title></head><body><h1>缓考说明</h1><p>开考前申请缓考</p></body></html>';
    const out = prepareSandboxedHtmlPreview(raw, '缓考');
    expect(out.highlightCount).toBe(2);
    expect(out.srcdoc).toContain(SANDBOX_HTML_CSP);
    expect(out.srcdoc).toContain('mark.doc-search-hit');
    expect(out.srcdoc.indexOf(SANDBOX_HTML_CSP)).toBeLessThan(out.srcdoc.indexOf('mark.doc-search-hit'));
  });

  it('renders rich DOCX original-format HTML preserving bold, italic, underline, alignment, headings, tables, and escaping XSS', async () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body>
          <w:p>
            <w:pPr><w:pStyle w:val="Heading1"/><w:jc w:val="center"/></w:pPr>
            <w:r><w:t>第十五条 缓考与考核说明</w:t></w:r>
          </w:p>
          <w:p>
            <w:pPr><w:jc w:val="both"/></w:pPr>
            <w:r><w:rPr><w:b/></w:rPr><w:t>重点加粗</w:t></w:r>
            <w:r><w:rPr><w:i/><w:u w:val="single"/></w:rPr><w:t>斜体下划线</w:t></w:r>
            <w:r><w:t>&lt;script&gt;alert(9)&lt;/script&gt;</w:t></w:r>
          </w:p>
          <w:tbl>
            <w:tr><w:tc><w:p><w:r><w:t>情形</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>口径</w:t></w:r></w:p></w:tc></w:tr>
            <w:tr><w:tc><w:p><w:r><w:t>急诊缓考</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>按正考计分</w:t></w:r></w:p></w:tc></w:tr>
          </w:tbl>
        </w:body>
      </w:document>`;
    const zipBytes = buildSingleEntryZip('word/document.xml', new TextEncoder().encode(xml), true);

    const rendered = await renderRichDocxHtml(zipBytes, nodeInflate);
    expect(rendered.warning).toBeUndefined();
    expect(rendered.headings).toHaveLength(1);
    expect(rendered.headings[0].anchor).toBe('clause-15');
    expect(rendered.html).toContain('docx-align-center');
    expect(rendered.html).toContain('<strong>重点加粗</strong>');
    expect(rendered.html).toContain('<u><em>斜体下划线</em></u>');
    expect(rendered.html).toContain('<table class="broadsheet-table docx-table">');
    expect(rendered.html).not.toContain('<script>');
    expect(rendered.html).toContain('&lt;script&gt;alert(9)&lt;/script&gt;');
  });

  it('builds CSP-locked standalone original HTML and pretty-prints JSON safely', () => {
    const html = buildStandaloneOriginalHtml({
      title: 'Test <Doc>',
      fileName: 'a.docx',
      formatLabel: 'DOCX',
      bodyHtml: '<p>Clean body</p>',
      isDocxSheet: true,
    });
    expect(html).toContain(STANDALONE_STATIC_CSP);
    expect(html).toContain("img-src 'none'");
    expect(html).toContain('Test &lt;Doc&gt;');
    expect(html).toContain('sheet-docx');

    expect(formatPrettyJson('{"a":1,"b":[2]}')).toContain('\n  "a": 1');
    expect(formatPrettyJson('not-json')).toBe('not-json');
  });

  it('Round-1 Red Team regressions: multi-token highlight, NBSP preservation, uppercase raw-text/SVG skip, unclosed quote bailout, meta-refresh strip, nested DOCX tables & <w:bCs> isolation', async () => {
    // 1. Multi-token highlight parity with space-separated AND search
    const multi = splitTextByQuery('先讲缓考规则，再讲旷考后果', '旷考 缓考');
    expect(multi.parts.filter((p) => p.hit).map((p) => p.text)).toEqual(['缓考', '旷考']);
    const multiHtml = highlightSafeHtml('<p>先讲缓考，再讲旷考</p>', '旷考 缓考');
    expect(multiHtml.count).toBe(2);

    // 2. Preserves NBSP (\u00A0) while matching space queries cleanly
    const nbspRes = highlightSafeHtml('<p>缓考&nbsp;说明</p>', '缓考 说明');
    expect(nbspRes.count).toBe(2);
    expect(nbspRes.html).toContain('\u00a0');

    // 3. Uppercase raw-text close with whitespace, <svg>, <xmp>, <iframe> skipped untouched + O(n) scaling
    const rawHtml =
      '<SCRIPT>缓考</SCRIPT ><svg><text>缓考</text></svg><xmp>缓考</xmp><p>正文缓考</p>';
    const rawRes = highlightSafeHtml(rawHtml, '缓考');
    expect(rawRes.count).toBe(1);
    expect(rawRes.html).toContain('<SCRIPT>缓考</SCRIPT >');
    expect(rawRes.html).toContain('<svg><text>缓考</text></svg>');
    expect(rawRes.html).toContain('<p>正文<mark class="doc-search-hit" data-hit-idx="0">缓考</mark></p>');

    // 4. Unclosed attribute quote bails out cleanly without swallowing following paragraph
    const unclosed = '<div title="abc>broken\n<p>正常缓考条款</p>';
    const unclosedRes = highlightSafeHtml(unclosed, '缓考');
    expect(unclosedRes.count).toBe(1);

    // 5. Meta-refresh stripped before sandboxed HTML preview
    const metaEvil =
      '<!doctype html><html><head><meta http-equiv="refresh" content="0;url=https://evil.example"></head><body><p>缓考</p></body></html>';
    const safePreview = prepareSandboxedHtmlPreview(metaEvil, '缓考');
    expect(safePreview.srcdoc.toLowerCase()).not.toContain('http-equiv="refresh"');
    expect(safePreview.srcdoc).toContain(SANDBOX_HTML_CSP);
    expect(safePreview.highlightCount).toBe(1);

    // 6. Nested DOCX tables, self-closing <w:r/>, and <w:bCs> vs <w:b> isolation
    const nestedXml = `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body>
          <w:p>
            <w:r/>
            <w:r><w:rPr><w:bCs/></w:rPr><w:t>非粗体CS属性</w:t></w:r>
            <w:r><w:rPr><w:b w:val="true"/></w:rPr><w:t>真正加粗</w:t></w:r>
          </w:p>
          <w:tbl>
            <w:tr>
              <w:tc>
                <w:p><w:r><w:t>外层单元格</w:t></w:r></w:p>
                <w:tbl>
                  <w:tr><w:tc><w:p><w:r><w:t>内嵌子表格内容</w:t></w:r></w:p></w:tc></w:tr>
                </w:tbl>
              </w:tc>
              <w:tc><w:p><w:r><w:t>外层右侧单元格</w:t></w:r></w:p></w:tc>
            </w:tr>
          </w:tbl>
          <w:p><w:r><w:t>表格后段落完整保留</w:t></w:r></w:p>
        </w:body>
      </w:document>`;
    const nestedZip = buildSingleEntryZip('word/document.xml', new TextEncoder().encode(nestedXml), true);
    const docxRes = await renderRichDocxHtml(nestedZip, nodeInflate);
    expect(docxRes.html).not.toContain('<strong>非粗体CS属性</strong>');
    expect(docxRes.html).toContain('非粗体CS属性');
    expect(docxRes.html).toContain('<strong>真正加粗</strong>');
    expect(docxRes.html).toContain('docx-nested-table');
    expect(docxRes.html).toContain('内嵌子表格内容');
    expect(docxRes.html).toContain('外层右侧单元格');
    expect(docxRes.html).toContain('表格后段落完整保留');
  });

  it('Round-2 Red Team regressions: adversarial CSP head variants, entity-obfuscated meta-refresh, cross-tag multi-token safety, cross-engine parity & streaming browserInflate cap', async () => {
    // 1. Adversarial HTML prologue cases: no <head>, uppercase <HEAD>, multiline <head attr>, BOM + comment
    const noHead = prepareSandboxedHtmlPreview('<div>纯片段</div>', '片段');
    expect(noHead.srcdoc.startsWith(`<!doctype html><html><head><meta charset="utf-8">${SANDBOX_HTML_CSP}`)).toBe(true);
    expect(noHead.highlightCount).toBe(1);

    const upperHead = prepareSandboxedHtmlPreview('\uFEFF<!-- lead --><HTML><HEAD\n data-x="1"><title>T</title></HEAD><body>缓考</body></HTML>', '缓考');
    expect(upperHead.srcdoc).toContain(`<HEAD\n data-x="1">${SANDBOX_HTML_CSP}`);
    expect(upperHead.highlightCount).toBe(1);

    // 2. Reversed-attr, unquoted, uppercase, multiline & entity-obfuscated meta refresh ALL stripped
    const evilRefresh = [
      '<html><head>',
      '<meta content="0;url=https://evil.example" http-equiv="refresh">',
      '<META HTTP-EQUIV=refresh CONTENT="0;url=https://evil2.example">',
      '<meta\n http-equiv="&#114;efresh"\n content="0;url=https://evil3.example">',
      '</head><body><p>正文</p></body></html>',
    ].join('\n');
    const cleaned = prepareSandboxedHtmlPreview(evilRefresh);
    expect(cleaned.srcdoc).not.toContain('evil.example');
    expect(cleaned.srcdoc).not.toContain('evil2.example');
    expect(cleaned.srcdoc).not.toContain('evil3.example');
    expect(cleaned.srcdoc).toContain(SANDBOX_HTML_CSP);

    // 3. Cross-tag multi-token highlight NEVER merges across HTML tags
    const crossTag = highlightSafeHtml('<p>缓考</p><p>旷考</p>', '缓考 旷考');
    expect(crossTag.count).toBe(2);
    expect(crossTag.html).toBe(
      '<p><mark class="doc-search-hit" data-hit-idx="0">缓考</mark></p><p><mark class="doc-search-hit" data-hit-idx="1">旷考</mark></p>'
    );

    // 4. Unified multi-token + NBSP parity across findTextMatches, splitTextByQuery, and highlightSafeHtml
    const textSample = '缓考\u00a0与\u00a0旷考 规则';
    const htmlSample = '<p>缓考&nbsp;与&nbsp;旷考 规则</p>';
    expect(findTextMatches(textSample, '旷考 缓考').totalCount).toBe(2);
    expect(splitTextByQuery(textSample, '旷考 缓考').parts.filter((p) => p.hit)).toHaveLength(2);
    expect(highlightSafeHtml(htmlSample, '旷考 缓考').count).toBe(2);

    // 5. Real streaming browserInflate enforces maxOutputBytes hard stop & cleans up corrupt streams cleanly
    if (typeof DecompressionStream !== 'undefined') {
      const payload = new Uint8Array(64 * 1024).fill(65); // 64 KB of 'A'
      const compressed = new Uint8Array(zlib.deflateRawSync(payload));
      const okBuf = await browserInflate(compressed, true, 128 * 1024);
      expect(okBuf.byteLength).toBe(64 * 1024);

      await expect(browserInflate(compressed, true, 1024)).rejects.toThrow(/safety size limit/i);
      await expect(browserInflate(new Uint8Array([0xff, 0x00, 0xab, 0xcd]), true, 1024)).rejects.toThrow();
    }
  });

  it('Round-3 Red Team regressions: <head data-x=">"> quote-aware CSP injection, multiline quoted <meta> before refresh, multiline HTML attributes & named entity preservation', () => {
    // 1. `<head data-x=">">` must NOT split CSP inside attribute value
    const headAttrBypass =
      '<!doctype html><html><head data-x=">"><img src="https://evil.example/track"></head><body>缓考</body></html>';
    const safeHead = prepareSandboxedHtmlPreview(headAttrBypass, '缓考');
    expect(safeHead.srcdoc).toContain(`<head data-x=">">${SANDBOX_HTML_CSP}`);
    expect(safeHead.srcdoc).not.toContain(`data-x=">${SANDBOX_HTML_CSP}`);

    // 2. Multiline quoted attribute inside an earlier <meta> must NOT disable stripping a subsequent <meta http-equiv="refresh">
    const multiMeta =
      '<html><head><meta name="desc" content="line1\nline2"><meta http-equiv="refresh" content="0;url=https://evil.example"></head><body>OK</body></html>';
    const strippedMulti = prepareSandboxedHtmlPreview(multiMeta);
    expect(strippedMulti.srcdoc).not.toContain('evil.example');
    expect(strippedMulti.srcdoc).toContain('name="desc"');

    // 3. Valid multiline quoted HTML attribute does NOT break highlighting of subsequent body text
    const multiAttrHtml = '<div title="line1\nline2"><p>缓考规则 &mdash; 详情</p></div>';
    const hlMulti = highlightSafeHtml(multiAttrHtml, '缓考');
    expect(hlMulti.count).toBe(1);
    expect(hlMulti.html).toContain('<div title="line1\nline2"><p><mark class="doc-search-hit" data-hit-idx="0">缓考</mark>规则 &mdash; 详情</p></div>');
    expect(hlMulti.html).not.toContain('&amp;mdash;');
  });
});
