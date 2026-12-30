// @ts-expect-error Node built-in zlib used strictly inside Vitest Node harness
import { deflateRawSync, deflateSync, inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { browserInflate } from '../../src/adapters/inflate';
import { MemoryMaterialsAdapter, SupabaseMaterialsAdapter } from '../../src/adapters/materials';
import { MemoryStorageAdapter } from '../../src/adapters/storage';
import {
  extractDocxMainXml,
  type InflateFn,
  parseDocxBytes,
  parseMaterialBytes,
  parsePdfBytes,
  parsePptxBytes,
} from '../../src/core/fileParsers';
import {
  computeCrc32,
  inspectLegacyOfficeBinary,
  parseBoundedXml,
  parseOpcRelationships,
  parseSafeZipArchive,
  resolveOpcTargetPath,
} from '../../src/core/ooxmlSecurity';
import {
  buildStandaloneOriginalHtml,
  highlightSafeHtml,
  renderRichDocxHtml,
  renderRichPptxHtml,
  STANDALONE_STATIC_CSP,
} from '../../src/core/originalViewer';
import { AppStore } from '../../src/ui/store';

function buildMinimalValidOle2CfbHeader(): Uint8Array {
  const buf = new Uint8Array(512);
  buf.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1], 0);
  const view = new DataView(buf.buffer);
  view.setUint16(24, 0x003e, true); // minor version
  view.setUint16(26, 0x0003, true); // major version 3
  view.setUint16(28, 0xfffe, true); // little-endian BOM
  view.setUint16(30, 0x0009, true); // sector shift 512 bytes
  view.setUint16(32, 0x0006, true); // mini sector shift 64 bytes
  return buf;
}

const nodeInflate: InflateFn = async (compressed, rawDeflate, maxOutputBytes) => {
  const out = rawDeflate ? inflateRawSync(compressed) : inflateRawSync(compressed);
  const u8 = new Uint8Array(out);
  if (maxOutputBytes !== undefined && u8.byteLength > maxOutputBytes) {
    throw new Error('Decompressed output exceeds safety cap');
  }
  return u8;
};

interface ZipInputEntry {
  name: string;
  localNameOverride?: string;
  content: string | Uint8Array;
  deflate?: boolean;
  flags?: number;
  methodOverride?: number;
  crcOverride?: number;
  uncompSizeOverride?: number;
}

function buildMultiEntryZip(entries: ZipInputEntry[]): Uint8Array {
  const enc = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const cdParts: Uint8Array[] = [];
  let offset = 0;

  for (const item of entries) {
    const nameBytes = enc.encode(item.name);
    const localNameBytes = enc.encode(item.localNameOverride ?? item.name);
    const rawBytes =
      typeof item.content === 'string' ? enc.encode(item.content) : item.content;
    const compBytes = item.deflate ? new Uint8Array(deflateRawSync(rawBytes)) : rawBytes;
    const method = item.methodOverride ?? (item.deflate ? 8 : 0);
    const flags = item.flags ?? 0;
    const crc = item.crcOverride ?? computeCrc32(rawBytes);
    const uncompSize = item.uncompSizeOverride ?? rawBytes.byteLength;

    const lfh = new Uint8Array(30 + localNameBytes.length);
    const lv = new DataView(lfh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, flags, true);
    lv.setUint16(8, method, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, compBytes.byteLength, true);
    lv.setUint32(22, uncompSize, true);
    lv.setUint16(26, localNameBytes.length, true);
    lfh.set(localNameBytes, 30);

    const cdh = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cdh.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, flags, true);
    cv.setUint16(10, method, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, compBytes.byteLength, true);
    cv.setUint32(24, uncompSize, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    cdh.set(nameBytes, 46);

    localParts.push(lfh, compBytes);
    cdParts.push(cdh);
    offset += lfh.byteLength + compBytes.byteLength;
  }

  const cdOffset = offset;
  const cdSize = cdParts.reduce((s, p) => s + p.byteLength, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, cdOffset, true);

  const total = cdOffset + cdSize + eocd.byteLength;
  const out = new Uint8Array(total);
  let cursor = 0;
  for (const p of localParts) {
    out.set(p, cursor);
    cursor += p.byteLength;
  }
  for (const p of cdParts) {
    out.set(p, cursor);
    cursor += p.byteLength;
  }
  out.set(eocd, cursor);
  return out;
}

describe('Wave 0 Shared Pure-TS OOXML Security, WPS DOCX, PPTX Slide Deck & OLE2 Branching', () => {
  it('resolves WPS DOCX variants (word/document2.xml) dynamically via _rels/.rels and [Content_Types].xml', async () => {
    const wpsDocXml = `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body>
          <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>WPS 动态主文档测试</w:t></w:r></w:p>
          <w:p><w:r><w:t>这是由 WPS 保存在 document2.xml 的正文内容。</w:t></w:r></w:p>
        </w:body>
      </w:document>`;

    const rootRels = `<?xml version="1.0" encoding="UTF-8"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document2.xml"/>
      </Relationships>`;

    const wpsZip = buildMultiEntryZip([
      { name: '_rels/.rels', content: rootRels, deflate: true },
      { name: 'word/document2.xml', content: wpsDocXml, deflate: true },
    ]);

    const parsed = await parseMaterialBytes('wps_syllabus.docx', 'application/octet-stream', wpsZip, nodeInflate);
    expect(parsed.format).toBe('docx');
    expect(parsed.parseStatus).toBe('parsed');
    expect(parsed.indexingPolicy).toBe('indexable');
    expect(parsed.titleGuess).toBe('WPS 动态主文档测试');
    expect(parsed.rawText).toContain('document2.xml');

    const rich = await renderRichDocxHtml(wpsZip, nodeInflate);
    expect(rich.html).toContain('WPS 动态主文档测试');

    // Also test fallback via [Content_Types].xml when _rels/.rels has no officeDocument
    const ctXml = `<?xml version="1.0" encoding="UTF-8"?>
      <Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
        <Override PartName="/word/customMain.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
      </Types>`;
    const ctZip = buildMultiEntryZip([
      { name: '[Content_Types].xml', content: ctXml, deflate: true },
      { name: 'word/customMain.xml', content: wpsDocXml, deflate: true },
    ]);
    const extractedCt = await extractDocxMainXml(ctZip, nodeInflate);
    expect(extractedCt.xml).toContain('WPS 动态主文档测试');
  });

  it('parses PPTX in real <sldIdLst> order with custom XML prefixes, 4:3 ratio, grouped shapes, tables, valid ../notesSlides relative URI, hidden/empty slides, and zero XSS', async () => {
    const rootRels = `<?xml version="1.0" encoding="UTF-8"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
      </Relationships>`;

    // Custom namespace prefixes (pres:, rel:) to verify namespace-URI resolution (never hardcoded p:)
    // Deliberately put slide2 BEFORE slide1 in sldIdLst to verify real presentation order!
    const presXml = `<?xml version="1.0" encoding="UTF-8"?>
      <pres:presentation xmlns:pres="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:rel="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
        <pres:sldSz cx="9144000" cy="6858000" type="screen4x3"/>
        <pres:sldIdLst>
          <pres:sldId id="256" rel:id="rIdSlideFirst"/>
          <pres:sldId id="257" rel:id="rIdSlideSecond"/>
          <pres:sldId id="258" rel:id="rIdSlideThird"/>
        </pres:sldIdLst>
      </pres:presentation>`;

    const presRels = `<?xml version="1.0" encoding="UTF-8"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rIdSlideFirst" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide2.xml"/>
        <Relationship Id="rIdSlideSecond" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>
        <Relationship Id="rIdSlideThird" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide3.xml"/>
      </Relationships>`;

    // Slide 2 (rendered FIRST): includes title with XSS payload, grouped shape text, and a DrawingML table
    const slide2Xml = `<?xml version="1.0" encoding="UTF-8"?>
      <p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
        <p:cSld><p:spTree>
          <p:sp>
            <p:nvSpPr><p:nvPr><p:ph type="ctrTitle"/></p:nvPr></p:nvSpPr>
            <p:txBody><a:p><a:r><a:t>期权定价 &lt;script&gt;alert(1)&lt;/script&gt;</a:t></a:r></a:p></p:txBody>
          </p:sp>
          <p:grpSp>
            <p:sp>
              <p:txBody>
                <a:p><a:pPr lvl="0"/><a:r><a:t>看涨看跌平价核心要点</a:t></a:r></a:p>
                <a:p><a:pPr lvl="1"/><a:r><a:t>无套利边界推导</a:t></a:r></a:p>
              </p:txBody>
            </p:sp>
          </p:grpSp>
          <p:graphicFrame>
            <a:tbl>
              <a:tr><a:tc><a:txBody><a:p><a:r><a:t>希腊字母</a:t></a:r></a:p></a:txBody></a:tc><a:tc><a:txBody><a:p><a:r><a:t>含义</a:t></a:r></a:p></a:txBody></a:tc></a:tr>
              <a:tr><a:tc><a:txBody><a:p><a:r><a:t>Delta</a:t></a:r></a:p></a:txBody></a:tc><a:tc><a:txBody><a:p><a:r><a:t>标的敏感度</a:t></a:r></a:p></a:txBody></a:tc></a:tr>
            </a:tbl>
          </p:graphicFrame>
        </p:spTree></p:cSld>
      </p:sld>`;

    // Per-slide rels with standard PowerPoint relative `../notesSlides/notesSlide1.xml`!
    const slide2Rels = `<?xml version="1.0" encoding="UTF-8"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rIdN1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide1.xml"/>
      </Relationships>`;

    const notes1Xml = `<?xml version="1.0" encoding="UTF-8"?>
      <p:notes xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
        <p:cSld><p:spTree>
          <p:sp><p:txBody><a:p><a:r><a:t>讲者重点提示：&lt;img src=x onerror=alert(2)&gt; 考试必考。</a:t></a:r></a:p></p:txBody></p:sp>
        </p:spTree></p:cSld>
      </p:notes>`;

    // Slide 1 (rendered SECOND): marked hidden (show="0")
    const slide1Xml = `<?xml version="1.0" encoding="UTF-8"?>
      <p:sld show="0" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
        <p:cSld><p:spTree>
          <p:sp><p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>备用隐藏页</a:t></a:r></a:p></p:txBody></p:sp>
        </p:spTree></p:cSld>
      </p:sld>`;

    // Slide 3 (rendered THIRD): empty image-only slide
    const slide3Xml = `<?xml version="1.0" encoding="UTF-8"?>
      <p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
        <p:cSld><p:spTree/></p:cSld>
      </p:sld>`;

    const pptxZip = buildMultiEntryZip([
      { name: '_rels/.rels', content: rootRels, deflate: true },
      { name: 'ppt/presentation.xml', content: presXml, deflate: true },
      { name: 'ppt/_rels/presentation.xml.rels', content: presRels, deflate: true },
      { name: 'ppt/slides/slide2.xml', content: slide2Xml, deflate: true },
      { name: 'ppt/slides/_rels/slide2.xml.rels', content: slide2Rels, deflate: true },
      { name: 'ppt/notesSlides/notesSlide1.xml', content: notes1Xml, deflate: true },
      { name: 'ppt/slides/slide1.xml', content: slide1Xml, deflate: true },
      { name: 'ppt/slides/slide3.xml', content: slide3Xml, deflate: true },
      { name: 'ppt/media/image1.png', content: new Uint8Array([0x89, 0x50, 0x4e, 0x47]) },
    ]);

    const parsed = await parsePptxBytes(pptxZip, nodeInflate);
    expect(parsed.meta.slideCount).toBe(3);
    expect(parsed.meta.aspectLabel).toBe('4:3');
    expect(parsed.meta.hasMedia).toBe(true);
    expect(parsed.meta.hiddenCount).toBe(1);
    expect(parsed.slides[0].anchor).toBe('slide-1');
    expect(parsed.slides[0].title).toContain('期权定价');
    expect(parsed.slides[0].bullets.map((b) => b.text)).toContain('看涨看跌平价核心要点');
    expect(parsed.slides[0].tables).toHaveLength(1);
    expect(parsed.slides[0].notes).toContain('考试必考');
    expect(parsed.slides[1].hidden).toBe(true);
    expect(parsed.slides[2].hasText).toBe(false);

    // Render Slide Deck Reader + highlight XSS search query + standalone page
    const rendered = await renderRichPptxHtml(pptxZip, nodeInflate);
    expect(rendered.html).toContain('id="slide-1"');
    expect(rendered.html).toContain('已隐藏');
    expect(rendered.html).toContain('本页无提取文本');
    expect(rendered.html).toContain('不含图片 OCR');
    expect(rendered.html).not.toContain('<script>');
    expect(rendered.html).not.toContain('<img src=x');
    expect(rendered.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');

    const hl = highlightSafeHtml(rendered.html, '<script>');
    expect(hl.count).toBeGreaterThanOrEqual(1);
    expect(hl.html).not.toContain('<script>');

    const standalone = buildStandaloneOriginalHtml({
      title: 'PPTX <Evil>',
      fileName: 'deck<x>.pptx',
      formatLabel: 'PPTX · SLIDE DECK',
      bodyHtml: rendered.html,
    });
    expect(standalone).toContain(STANDALONE_STATIC_CSP);
    expect(standalone).toContain("img-src 'none'");
    expect(standalone).not.toContain('<script>');
  });

  it('rejects hostile ZIP, OPC traversal/external/percent-encoding, DTD/ENTITY, deep nesting, duplicate attrs, and mismatched root formats', async () => {
    // 1. Raw ZIP path traversal
    const zipTraversal = buildMultiEntryZip([{ name: '../evil.xml', content: '<a/>' }]);
    expect(() => parseSafeZipArchive(zipTraversal)).toThrow(/路径穿越|traversal/i);

    // 2. Duplicate normalized ZIP entry
    const dupZip = buildMultiEntryZip([
      { name: 'word/document.xml', content: '<a/>' },
      { name: 'WORD/DOCUMENT.XML', content: '<b/>' },
    ]);
    expect(() => parseSafeZipArchive(dupZip)).toThrow(/重复|Duplicate/i);

    // 3. Encrypted ZIP entry
    const encZip = buildMultiEntryZip([
      { name: 'word/document.xml', content: '<a/>', flags: 0x0001 },
    ]);
    expect(() => parseSafeZipArchive(encZip)).toThrow(/加密|Encrypted/i);

    // 4. Unsupported compression method (e.g. 9 = Deflate64)
    const badMethodZip = buildMultiEntryZip([
      { name: 'word/document.xml', content: '<a/>', methodOverride: 9 },
    ]);
    expect(() => parseSafeZipArchive(badMethodZip)).toThrow(/压缩算法|compression method/i);

    // 5. OPC relative URI security
    expect(resolveOpcTargetPath('ppt/slides/slide1.xml', '../notesSlides/notesSlide1.xml')).toBe(
      'ppt/notesslides/notesSlide1.xml'.toLowerCase()
    );
    expect(() => resolveOpcTargetPath('ppt/slides/slide1.xml', '../../../etc/passwd')).toThrow(
      /越出|escapes/i
    );
    expect(() => resolveOpcTargetPath('ppt/slides/slide1.xml', 'https://evil.example/x.xml')).toThrow(
      /外部协议|External URI/i
    );
    expect(() => resolveOpcTargetPath('ppt/slides/slide1.xml', 'notes.xml', 'External')).toThrow(
      /外部关系|External OPC/i
    );
    expect(() => resolveOpcTargetPath('ppt/slides/slide1.xml', '%2e%2e/notesSlides/n1.xml')).toThrow(
      /歧义编码|Ambiguous/i
    );

    // 6. Bounded XML scanner: case-insensitive <!doctype / <!entity, duplicate attrs, deep nesting >64
    expect(() => parseBoundedXml('<!doctype x [<!entity a "b">]><root/>')).toThrow(/DOCTYPE|ENTITY/i);
    expect(() => parseBoundedXml('<root a="1" a="2"/>')).toThrow(/重复属性|Duplicate/i);
    const deepXml = `${'<a>'.repeat(70)}x${'</a>'.repeat(70)}`;
    expect(() => parseBoundedXml(deepXml)).toThrow(/嵌套深度|depth/i);

    // 7. Format mismatch: PPTX XML disguised with .docx extension rejected
    const fakeDocxZip = buildMultiEntryZip([
      {
        name: 'word/document.xml',
        content:
          '<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"/>',
      },
    ]);
    await expect(parseMaterialBytes('fake.docx', '', fakeDocxZip, nodeInflate)).rejects.toThrow(
      /WordprocessingML/i
    );
  });

  it('strictly branches legacy .doc/.ppt: accepts genuine 512-byte OLE2 CFB v3/v4 as legacy_binary/skip and rejects truncated stubs & disguised HTML/RTF/ZIP with ERR_LEGACY_FORMAT_MISMATCH', async () => {
    const ole2Bytes = buildMinimalValidOle2CfbHeader();
    expect(inspectLegacyOfficeBinary(ole2Bytes)).toEqual({
      kind: 'ole2',
      versionLabel: 'CFB v3',
    });

    // Truncated 10-byte OLE2 magic stub (without valid 512-byte CFB header) must be rejected
    const truncatedOle2 = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0x00, 0x01]);
    expect(inspectLegacyOfficeBinary(truncatedOle2).kind).toBe('unknown_binary');
    await expect(parseMaterialBytes('truncated.doc', '', truncatedOle2, nodeInflate)).rejects.toThrow(
      /ERR_LEGACY_FORMAT_MISMATCH/
    );

    const parsedDoc = await parseMaterialBytes('old_handbook.doc', '', ole2Bytes, nodeInflate);
    expect(parsedDoc.format).toBe('doc');
    expect(parsedDoc.parseStatus).toBe('legacy_binary');
    expect(parsedDoc.indexingPolicy).toBe('skip');
    expect(parsedDoc.rawText).toBe('');
    expect(parsedDoc.warning).toContain('.docx');

    const parsedPpt = await parseMaterialBytes('old_lecture.ppt', '', ole2Bytes, nodeInflate);
    expect(parsedPpt.format).toBe('ppt');
    expect(parsedPpt.parseStatus).toBe('legacy_binary');
    expect(parsedPpt.indexingPolicy).toBe('skip');

    // Disguised HTML masquerading as .doc -> rejected consistently
    const htmlSpoof = new TextEncoder().encode('<!DOCTYPE html><html><body><script>alert(1)</script></body></html>');
    await expect(parseMaterialBytes('export.doc', '', htmlSpoof, nodeInflate)).rejects.toThrow(
      /ERR_LEGACY_FORMAT_MISMATCH/
    );

    // Disguised RTF masquerading as .doc -> rejected consistently
    const rtfSpoof = new TextEncoder().encode('{\\rtf1\\ansi Hello}');
    await expect(parseMaterialBytes('export.doc', '', rtfSpoof, nodeInflate)).rejects.toThrow(
      /ERR_LEGACY_FORMAT_MISMATCH/
    );

    // Disguised ZIP (.docx renamed to .doc) -> rejected with rename guidance
    const zipSpoof = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00]);
    await expect(parseMaterialBytes('renamed.doc', '', zipSpoof, nodeInflate)).rejects.toThrow(
      /ERR_LEGACY_FORMAT_MISMATCH/
    );

    // Wave 0 Cloud Guard: v3.1 SupabaseMaterialsAdapter refuses .pptx/.doc/.ppt before hitting old Edge
    const cloud = new SupabaseMaterialsAdapter({
      supabaseUrl: 'https://demo.supabase.co',
      supabaseAnonKey: 'demo-anon-key-1234567890',
      functionName: 'findeck-materials',
    });
    await expect(
      cloud.uploadMaterial(
        {
          title: 'Lecture',
          fileName: 'lecture.pptx',
          format: 'pptx',
          mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
          bytes: ole2Bytes,
          moduleTag: 'general',
          visibility: 'public',
          analysis: {
            docType: 'course',
            summary: 's',
            charCount: 1,
            wordCount: 1,
            estimatedReadMinutes: 1,
            bilingualRatio: 0,
            suggestedModule: 'general',
            outline: [],
            keyPoints: [],
            formulas: [],
            pitfalls: [],
            glossary: [],
            flashcardDrafts: [],
          },
          rawText: '',
        },
        { adminToken: 'secret' }
      )
    ).rejects.toThrow(/Wave 1A|v3\.1/);
  });

  it('parses custom-prefix DOCX (<wp:document>) with nested tables & <wp:bCs/> isolation in both parseDocxBytes and renderRichDocxHtml', async () => {
    const customDocXml = `<?xml version="1.0" encoding="UTF-8"?>
      <wp:document xmlns:wp="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <wp:body>
          <wp:p>
            <wp:pPr><wp:pStyle wp:val="Heading1"/></wp:pPr>
            <wp:r><wp:t>自定义前缀 Word 标题</wp:t></wp:r>
          </wp:p>
          <wp:p>
            <wp:r><wp:rPr><wp:bCs/></wp:rPr><wp:t>仅复杂脚本加粗不应变粗</wp:t></wp:r>
            <wp:r><wp:rPr><wp:b/><wp:i/></wp:rPr><wp:t>真正粗斜体</wp:t></wp:r>
          </wp:p>
          <wp:tbl>
            <wp:tr>
              <wp:tc><wp:p><wp:r><wp:t>外层表头</wp:t></wp:r></wp:p></wp:tc>
              <wp:tc>
                <wp:p><wp:r><wp:t>含嵌套表单元格</wp:t></wp:r></wp:p>
                <wp:tbl>
                  <wp:tr><wp:tc><wp:p><wp:r><wp:t>内层嵌套值</wp:t></wp:r></wp:p></wp:tc></wp:tr>
                </wp:tbl>
              </wp:tc>
            </wp:tr>
          </wp:tbl>
        </wp:body>
      </wp:document>`;
    const zip = buildMultiEntryZip([{ name: 'word/document.xml', content: customDocXml, deflate: true }]);

    const parsed = await parseDocxBytes(zip, nodeInflate);
    expect(parsed.headings[0]?.text).toBe('自定义前缀 Word 标题');
    expect(parsed.text).toContain('真正粗斜体');
    expect(parsed.text).toContain('内层嵌套值');

    const rich = await renderRichDocxHtml(zip, nodeInflate);
    expect(rich.html).toContain('<h1');
    expect(rich.html).toContain('自定义前缀 Word 标题');
    expect(rich.html).toContain('仅复杂脚本加粗不应变粗');
    expect(rich.html).not.toContain('<strong>仅复杂脚本加粗不应变粗</strong>');
    expect(rich.html).toContain('<em><strong>真正粗斜体</strong></em>');
    expect(rich.html).toContain('docx-nested-table');
    expect(rich.html).toContain('内层嵌套值');
  });

  it('enforces R1 security hardening: ZIP local-vs-central mismatch, OPC wrong-NS & dup Id, UTF-8 percent-encoding, XML attr/NS/charRef caps, PPTX strict slide path & irregular tables', async () => {
    // 1. ZIP local-vs-central filename mismatch rejected
    const mismatchZip = buildMultiEntryZip([
      { name: 'word/document.xml', localNameOverride: 'word/spoof.xml', content: '<a/>' },
    ]);
    expect(() => parseSafeZipArchive(mismatchZip)).toThrow(/不一致|mismatch/i);

    // 2. OPC Relationships rejects wrong namespace & duplicate Relationship Id
    const wrongNsRelsZip = buildMultiEntryZip([
      {
        name: '_rels/.rels',
        content:
          '<evil:Relationships xmlns:evil="urn:evil"><evil:Relationship Id="rId1" Type="x" Target="y.xml"/></evil:Relationships>',
      },
    ]);
    await expect(parseOpcRelationships(parseSafeZipArchive(wrongNsRelsZip), '_rels/.rels', nodeInflate)).rejects.toThrow(
      /OPC/i
    );

    const dupIdRelsZip = buildMultiEntryZip([
      {
        name: '_rels/.rels',
        content: `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
          <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/a.xml"/>
          <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/b.xml"/>
        </Relationships>`,
      },
    ]);
    await expect(parseOpcRelationships(parseSafeZipArchive(dupIdRelsZip), '_rels/.rels', nodeInflate)).rejects.toThrow(
      /重复|Duplicate/i
    );

    // 3. UTF-8 percent-encoded OPC target & fragment/query stripping
    expect(resolveOpcTargetPath('ppt/presentation.xml', 'slides/%E4%B8%AD.xml#frag?x=1')).toBe(
      'ppt/slides/中.xml'
    );

    // 4. XML scanner hardening: missing attr whitespace, reserved xml/xmlns rebind, illegal char ref &#0;, attr count cap, O(1) rollback with many xmlns + siblings
    expect(() => parseBoundedXml('<root a="1"b="2"/>')).toThrow(/空白分隔|whitespace/i);
    expect(() => parseBoundedXml('<root xmlns:xml="http://evil.example"/>')).toThrow(/xml|xmlns/i);
    expect(() => parseBoundedXml('<root>&#0;</root>')).toThrow(/字符引用|character reference/i);
    const tooManyAttrs = Array.from({ length: 130 }, (_, i) => `a${i}="1"`).join(' ');
    expect(() => parseBoundedXml(`<root ${tooManyAttrs}/>`)).toThrow(/属性数量|attribute/i);

    const nsDecls = Array.from({ length: 20 }, (_, i) => `xmlns:n${i}="urn:ns:${i}"`).join(' ');
    const manyNodes = Array.from({ length: 1500 }, () => '<n0:item/>').join('');
    const rootParsed = parseBoundedXml(`<n0:root ${nsDecls}>${manyNodes}</n0:root>`);
    expect(rootParsed.children.length).toBe(1500);

    // 5. PPTX rejects slide relationship outside ppt/slides/ and preserves irregular wider table rows
    const badSlidePathZip = buildMultiEntryZip([
      {
        name: '_rels/.rels',
        content: `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
          <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
        </Relationships>`,
      },
      {
        name: 'ppt/presentation.xml',
        content: `<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
          <p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst>
        </p:presentation>`,
      },
      {
        name: 'ppt/_rels/presentation.xml.rels',
        content: `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
          <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="evil/slide1.xml"/>
        </Relationships>`,
      },
      {
        name: 'ppt/evil/slide1.xml',
        content: `<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree/></p:cSld></p:sld>`,
      },
    ]);
    await expect(parsePptxBytes(badSlidePathZip, nodeInflate)).rejects.toThrow(/ppt\/slides\//i);

    const wideRowPptxZip = buildMultiEntryZip([
      {
        name: '_rels/.rels',
        content: `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
          <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
        </Relationships>`,
      },
      {
        name: 'ppt/presentation.xml',
        content: `<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
          <p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst>
        </p:presentation>`,
      },
      {
        name: 'ppt/_rels/presentation.xml.rels',
        content: `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
          <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>
        </Relationships>`,
      },
      {
        name: 'ppt/slides/slide1.xml',
        content: `<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
          <p:cSld><p:spTree><p:graphicFrame><a:tbl>
            <a:tr><a:tc><a:txBody><a:p><a:r><a:t>列1</a:t></a:r></a:p></a:txBody></a:tc></a:tr>
            <a:tr>
              <a:tc><a:txBody><a:p><a:r><a:t>A</a:t></a:r></a:p></a:txBody></a:tc>
              <a:tc><a:txBody><a:p><a:r><a:t>B</a:t></a:r></a:p></a:txBody></a:tc>
              <a:tc><a:txBody><a:p><a:r><a:t>第三列不丢失</a:t></a:r></a:p></a:txBody></a:tc>
            </a:tr>
          </a:tbl></p:graphicFrame></p:spTree></p:cSld>
        </p:sld>`,
      },
    ]);
    const wideParsed = await parsePptxBytes(wideRowPptxZip, nodeInflate);
    expect(wideParsed.text).toContain('第三列不丢失');
    const wideRendered = await renderRichPptxHtml(wideRowPptxZip, nodeInflate);
    expect(wideRendered.html).toContain('第三列不丢失');
  });

  it('AppStore.uploadMaterialLocalOnly saves Wave 0 .pptx locally without wiping active cloudConfig or adminToken', async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })) as typeof fetch;

    try {
      const storage = new MemoryStorageAdapter();
      const localRepo = new MemoryMaterialsAdapter();
      const store = new AppStore(storage, localRepo);

      const cfgRes = await store.configureCloudBackend(
        {
          supabaseUrl: 'https://demo.supabase.co',
          supabaseAnonKey: 'demo-anon-key-1234567890',
          functionName: 'findeck-materials',
        },
        'admin-secret-token'
      );
      expect(cfgRes).toEqual({ ok: true });
      expect(store.getMaterialsState().mode).toBe('cloud');

      const rawPptx = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]);
      const created = await store.uploadMaterialLocalOnly({
        title: '本地暂存 PPTX',
        fileName: 'deck.pptx',
        format: 'pptx',
        parseStatus: 'parsed',
        indexingPolicy: 'indexable',
        mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        bytes: rawPptx,
        moduleTag: 'general',
        visibility: 'public',
        analysis: {
          docType: 'course',
          summary: 's',
          charCount: 1,
          wordCount: 1,
          estimatedReadMinutes: 1,
          bilingualRatio: 0,
          suggestedModule: 'general',
          outline: [],
          keyPoints: [],
          formulas: [],
          pitfalls: [],
          glossary: [],
          flashcardDrafts: [],
        },
        rawText: 'Slide 1',
      });

      // Cloud backend config & admin token remain completely intact!
      expect(store.getMaterialsState().mode).toBe('cloud');
      expect(store.getMaterialsState().cloudConfig?.supabaseUrl).toBe('https://demo.supabase.co');
      expect(store.getAdminToken()).toBe('admin-secret-token');
      expect(store.getMaterialsState().items.some((m) => m.id === created.id)).toBe(true);

      // File bytes & deletion route seamlessly to local repo
      const payload = await store.getMaterialFileBytes(created.id);
      expect(payload?.bytes).toEqual(rawPptx);
      await store.deleteMaterial(created.id);
      expect(store.getMaterialsState().items.some((m) => m.id === created.id)).toBe(false);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('enforces R2 security hardening: real ZIP CRC-32 verification, browserInflate streaming cap, PDF cumulative budget, XML 1.0 strict chars/NameStart/attr, DOCX <w:sdt>/<w:del> parity, and PPTX notesSlide strictness', async () => {
    // 1. Real CRC-32 verification catches tampered stored payload even when headers agree
    const tamperedZip = buildMultiEntryZip([
      {
        name: 'word/document.xml',
        content: '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body/></w:document>',
        crcOverride: 0xdeadbeef,
      },
    ]);
    const zip = parseSafeZipArchive(tamperedZip);
    await expect(zip.extractEntry('word/document.xml', 1024 * 1024, nodeInflate)).rejects.toThrow(/CRC-32/i);

    // 2. Real streaming browserInflate (Web DecompressionStream) cancels mid-stream when output exceeds cap
    const bigZeros = new Uint8Array(256 * 1024);
    const tinyDeflated = new Uint8Array(deflateRawSync(bigZeros));
    expect(tinyDeflated.byteLength).toBeLessThan(2048);
    await expect(browserInflate(tinyDeflated, true, 32 * 1024)).rejects.toThrow(/上限|limit/i);
    const okInflated = await browserInflate(tinyDeflated, true, 512 * 1024);
    expect(okInflated.byteLength).toBe(bigZeros.byteLength);

    // 3. PDF multi-stream cumulative decompression cap stops before memory exhaustion
    const enc = new TextEncoder();
    const bigStreamPayload = enc.encode(`BT (${'A'.repeat(6000)}) Tj ET\n`.repeat(1200)); // ~7.2 MB uncompressed each
    const flateChunk = new Uint8Array(deflateSync(bigStreamPayload));
    const pdfPieces: Uint8Array[] = [enc.encode('%PDF-1.4\n1 0 obj << /Type /Page >> endobj\n')];
    for (let s = 0; s < 5; s += 1) {
      pdfPieces.push(
        enc.encode(`${s + 2} 0 obj << /Filter /FlateDecode /Length ${flateChunk.byteLength} >>\nstream\n`),
        flateChunk,
        enc.encode('\nendstream\nendobj\n')
      );
    }
    const totalPdfLen = pdfPieces.reduce((sum, p) => sum + p.byteLength, 0);
    const pdfBytes = new Uint8Array(totalPdfLen);
    let pCur = 0;
    for (const part of pdfPieces) {
      pdfBytes.set(part, pCur);
      pCur += part.byteLength;
    }
    let pdfInflateCalls = 0;
    const trackedInflate: InflateFn = async (comp, raw, maxOut) => {
      pdfInflateCalls += 1;
      return browserInflate(comp, raw, maxOut);
    };
    const pdfRes = await parsePdfBytes(pdfBytes, trackedInflate);
    expect(pdfRes.warning).toMatch(/安全上限/);
    expect(pdfInflateCalls).toBeLessThan(5);

    // 3b. Single giant BT...ET block & massive whitespace-padded hex `<41 41 ...>` TJ/Tj bounded incrementally
    const singleBigBtBody = `BT [${'('.concat('B'.repeat(2000), ') -10 ').repeat(160)}] TJ ET`;
    const singleBigBt = enc.encode(
      `%PDF-1.4\n1 0 obj << /Type /Page >> endobj\n2 0 obj << /Length ${singleBigBtBody.length} >>\nstream\n${singleBigBtBody}\nendstream\nendobj\n`
    );
    const singleBtRes = await parsePdfBytes(singleBigBt, browserInflate);
    expect(singleBtRes.warning).toMatch(/安全上限/);
    expect(singleBtRes.text.length).toBeLessThanOrEqual(124_100);

    const giantHexTjBody = `BT <${'41 '.repeat(260_000)}> Tj ET`;
    const giantHexTj = enc.encode(
      `%PDF-1.4\n1 0 obj << /Type /Page >> endobj\n2 0 obj << /Length ${giantHexTjBody.length} >>\nstream\n${giantHexTjBody}\nendstream\nendobj\n`
    );
    const giantHexRes = await parsePdfBytes(giantHexTj, browserInflate);
    expect(giantHexRes.warning).toMatch(/安全上限/);
    expect(giantHexRes.text.length).toBeLessThanOrEqual(124_100);

    const giantHexArrBody = `BT [<${'42 '.repeat(260_000)}>] TJ ET`;
    const giantHexArray = enc.encode(
      `%PDF-1.4\n1 0 obj << /Type /Page >> endobj\n2 0 obj << /Length ${giantHexArrBody.length} >>\nstream\n${giantHexArrBody}\nendstream\nendobj\n`
    );
    const giantHexArrRes = await parsePdfBytes(giantHexArray, browserInflate);
    expect(giantHexArrRes.warning).toMatch(/安全上限/);
    expect(giantHexArrRes.text.length).toBeLessThanOrEqual(124_100);

    // 3c. Oversized non-display literal/hex/array tokens, PDF `%` comments, dicts, and `ET` inside literal strings
    const nonDisplayBody = `BT\n% (${'C'.repeat(150_000)}) Tj\n/ActualText (${'X'.repeat(150_000)}) % Tj\nBDC\n/DictTag << /Meta (${'D'.repeat(150_000)}) >> BDC\n/HexMeta <${'59 '.repeat(150_000)}> BDC\n[(${'Z'.repeat(150_000)})] NON_TJ\n(Visible ET Inside Literal And Real Syllabus Content) Tj\nEMC\nET`;
    const nonDisplayPdf = enc.encode(
      `%PDF-1.4\n1 0 obj << /Type /Page >> endobj\n2 0 obj << /Length ${nonDisplayBody.length} >>\nstream\n${nonDisplayBody}\nendstream\nendobj\n`
    );
    const nonDisplayRes = await parsePdfBytes(nonDisplayPdf, browserInflate);
    expect(nonDisplayRes.text).toBe('Visible ET Inside Literal And Real Syllabus Content');
    expect(nonDisplayRes.warning).toBeUndefined();

    // 3d. Forward lexical object/dict parser rejects fake `(2 0 obj)` / `% 2 0 obj`, nested `/Meta << /Length PREFIX >>`, and unframed streams
    const fakePrefix = 'BT (Before Inline Image Heading) Tj ET\nBI /W 200 /H 1 /BPC 8 /CS /G ID\n';
    const inlineStream1Body = `${fakePrefix}endstream\n9 0 obj << >>\nstream\nBT (SPOOFED_INLINE_IMG_TEXT) Tj ET\nendstream\nEI`;
    const spoofedObjHeaderPdf = enc.encode(
      `%PDF-1.4\n1 0 obj << /Type /Page >> endobj\n2 0 obj << /Length ${inlineStream1Body.length} /Meta << /Length ${fakePrefix.length} >> /Note (3 0 obj /Length 5) % 4 0 obj /Length 3\n >>\nstream\n${inlineStream1Body}\nendstream\nendobj\n`
    );
    const spoofedObjRes = await parsePdfBytes(spoofedObjHeaderPdf, browserInflate);
    expect(spoofedObjRes.text).toContain('Before Inline Image Heading');
    expect(spoofedObjRes.text).not.toContain('SPOOFED_INLINE_IMG_TEXT');
    expect(spoofedObjRes.warning).toMatch(/内联图像/);

    // Unframed stream (missing direct /Length) fails closed immediately with explicit warning
    const unframedPdf = enc.encode(
      `%PDF-1.4\n1 0 obj << /Type /Page >> endobj\n2 0 obj << >>\nstream\n${inlineStream1Body}\nendstream\nendobj\n`
    );
    const unframedRes = await parsePdfBytes(unframedPdf, browserInflate);
    expect(unframedRes.text).not.toContain('SPOOFED_INLINE_IMG_TEXT');
    expect(unframedRes.warning).toMatch(/未定界流长度/);

    // Verify nested dict `/Meta << /Length 1 >>` does NOT corrupt a normal multi-stream PDF without BI
    const normalS1 = 'BT (First Stream Clean Text) Tj ET';
    const normalS2 = 'BT (Second Stream Clean Text) Tj ET';
    const nestedNormalPdf = enc.encode(
      `%PDF-1.4\n1 0 obj << /Type /Page >> endobj\n2 0 obj << /Length ${normalS1.length} /Meta << /Length 1 >> >>\nstream\n${normalS1}\nendstream\nendobj\n3 0 obj << /Length ${normalS2.length} >>\nstream\n${normalS2}\nendstream\nendobj\n`
    );
    const nestedNormalRes = await parsePdfBytes(nestedNormalPdf, browserInflate);
    expect(nestedNormalRes.text).toContain('First Stream Clean Text');
    expect(nestedNormalRes.text).toContain('Second Stream Clean Text');

    // 4. XML 1.0 strictness: NameStartChar, raw `<` in attribute, control char U+0001, uppercase &#X, -- in comment, ]]> in text, empty non-default xmlns
    expect(() => parseBoundedXml('<1root/>')).toThrow(/畸形|Malformed/i);
    expect(() => parseBoundedXml('<root a="<"/>')).toThrow(/未转义|Raw </i);
    expect(() => parseBoundedXml('<root>\u0001</root>')).toThrow(/非法控制字符|Invalid XML 1\.0/i);
    expect(() => parseBoundedXml('<root>&#X41;</root>')).toThrow(/字符引用|character reference/i);
    expect(() => parseBoundedXml('<root><!-- a--b --></root>')).toThrow(/--/i);
    expect(() => parseBoundedXml('<root>abc]]>def</root>')).toThrow(/\]\]>/i);
    expect(() => parseBoundedXml('<root xmlns:p=""><p:x/></root>')).toThrow(/空 URI|empty URI/i);

    // 4b. Unicode length-changing lowercase highlight (İx searching x) preserves exact slice
    const hlUnicode = highlightSafeHtml('<p>\u0130x</p>', 'x');
    expect(hlUnicode.count).toBe(1);
    expect(hlUnicode.html).toContain('<mark class="doc-search-hit" data-hit-idx="0">x</mark>');

    // 5. DOCX <w:sdt>/<w:sdtContent> & <w:del> parity (including inside table cells) across parseDocxBytes and renderRichDocxHtml
    const sdtDocXml = `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body>
          <w:sdt><w:sdtContent>
            <w:p>
              <w:r><w:t>内容控件可见正文</w:t></w:r>
              <w:del><w:r><w:t>已删除修订不应出现</w:t></w:r></w:del>
            </w:p>
          </w:sdtContent></w:sdt>
          <w:tbl><w:tr><w:tc>
            <w:p><w:r><w:t>表格可见值</w:t></w:r></w:p>
            <w:del><w:p><w:r><w:t>表格整段删除修订</w:t></w:r></w:p></w:del>
          </w:tc></w:tr></w:tbl>
        </w:body>
      </w:document>`;
    const sdtZip = buildMultiEntryZip([{ name: 'word/document.xml', content: sdtDocXml, deflate: true }]);
    const sdtParsed = await parseDocxBytes(sdtZip, nodeInflate);
    const sdtRendered = await renderRichDocxHtml(sdtZip, nodeInflate);
    expect(sdtParsed.text).toContain('内容控件可见正文');
    expect(sdtParsed.text).toContain('表格可见值');
    expect(sdtParsed.text).not.toContain('已删除修订不应出现');
    expect(sdtParsed.text).not.toContain('表格整段删除修订');
    expect(sdtRendered.html).toContain('内容控件可见正文');
    expect(sdtRendered.html).toContain('表格可见值');
    expect(sdtRendered.html).not.toContain('已删除修订不应出现');
    expect(sdtRendered.html).not.toContain('表格整段删除修订');

    // 6. PPTX missing or duplicate notesSlide relationship rejected
    const missingNotesZip = buildMultiEntryZip([
      {
        name: '_rels/.rels',
        content: `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
          <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
        </Relationships>`,
      },
      {
        name: 'ppt/presentation.xml',
        content: `<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
          <p:sldIdLst><p:sldId id="256" r:id="rIdS1"/></p:sldIdLst>
        </p:presentation>`,
      },
      {
        name: 'ppt/_rels/presentation.xml.rels',
        content: `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
          <Relationship Id="rIdS1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>
        </Relationships>`,
      },
      {
        name: 'ppt/slides/slide1.xml',
        content: `<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree/></p:cSld></p:sld>`,
      },
      {
        name: 'ppt/slides/_rels/slide1.xml.rels',
        content: `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
          <Relationship Id="rIdN1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/missing.xml"/>
        </Relationships>`,
      },
    ]);
    await expect(parsePptxBytes(missingNotesZip, nodeInflate)).rejects.toThrow(/讲者备注目标缺失|Missing PPTX notesSlide/i);
  });
});
