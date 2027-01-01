import { describe, expect, it } from 'vitest';
import { MemoryMaterialsAdapter } from '../../src/adapters/materials';
import { MemoryStorageAdapter } from '../../src/adapters/storage';
import {
  parseAnyFinDeckPackJson,
  parseFinDeckCoursePackV2,
  stripMarkdownJsonFence,
} from '../../src/core/documentPack';
import {
  dynamicCourseIdFromMaterial,
  extractMaterialIdFromDynamicItem,
  formatCourseItemCode,
  isDynamicCourseMaterial,
  namespaceDynamicItemId,
} from '../../src/core/dynamicCourse';
import {
  buildCoursePackAiPrompt,
  SAMPLE_COURSE_PACK_V2_JSON,
  SAMPLE_COURSE_PACK_V2_OBJ,
} from '../../src/data/coursePackTemplates';
import {
  COURSE_PACK_V2_TAG,
  type MaterialRecord,
  type MaterialsRepository,
} from '../../src/data/materialsTypes';
import { AppStore } from '../../src/ui/store';
import { getActiveCourseContext } from '../../src/ui/views/courseContext';
import { validateAndExtractUploadedFile } from '../../cloud/supabase/functions/findeck-materials/fileValidator.ts';
import { sanitizeAnalysisPayload } from '../../cloud/supabase/functions/findeck-materials/security.ts';

describe('Dynamic Course Pack (findeck-course/v2) Protocol, Hydration & Workbench Lifecycle', () => {
  it('validates canonical sample course pack, strips markdown json fences, and builds compatible analysis metadata', () => {
    const fenced = '```json\n' + SAMPLE_COURSE_PACK_V2_JSON + '\n```';
    expect(stripMarkdownJsonFence(fenced).startsWith('{')).toBe(true);

    const parsed = parseAnyFinDeckPackJson(fenced);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.pack.isCoursePack).toBe(true);
    expect(parsed.pack.docType).toBe('course');
    expect(parsed.pack.analysis.catalogSection).toBe('course');
    expect(parsed.pack.analysis.tags?.[0]).toBe(COURSE_PACK_V2_TAG);
    expect(parsed.pack.analysis.coursePack?.slug).toBe('micro-demo');
    expect(parsed.course?.knowledgePoints).toHaveLength(3);
    expect(parsed.course?.flashcards).toHaveLength(4);
    expect(parsed.course?.quizzes).toHaveLength(4);
    expect(parsed.pack.analysis.flashcardDrafts.length).toBeGreaterThanOrEqual(4);
    expect(parsed.pack.analysis.courseQuizzes?.length).toBe(4);
  });

  it('rejects prototype pollution, reserved slugs, missing namespaces, HTML/bold in cards, and broken kpId/mod links', () => {
    const base = structuredClone(SAMPLE_COURSE_PACK_V2_OBJ);

    // 1. Prototype pollution
    const polluted = '{"schema":"findeck-course/v2","slug":"bad","__proto__":{"pwn":1}}';
    expect(parseFinDeckCoursePackV2(polluted).ok).toBe(false);
    expect(({} as Record<string, unknown>).pwn).toBeUndefined();

    // 2. Reserved built-in slug
    for (const reserved of ['frm', 'acct', 'marx', 'builtin']) {
      const copy = structuredClone(base);
      copy.slug = reserved;
      expect(parseFinDeckCoursePackV2(JSON.stringify(copy)).ok).toBe(false);
    }

    // 3. KP id missing slug namespace prefix
    const badKpId = structuredClone(base);
    badKpId.knowledgePoints[0].id = 'kp-other-m1-1';
    expect(parseFinDeckCoursePackV2(JSON.stringify(badKpId)).ok).toBe(false);

    // 4. Flashcard with HTML tag or markdown ** bold
    const htmlCard = structuredClone(base);
    htmlCard.flashcards[0].aZh = '<b>禁止HTML</b>';
    expect(parseFinDeckCoursePackV2(JSON.stringify(htmlCard)).ok).toBe(false);

    const boldCard = structuredClone(base);
    boldCard.flashcards[0].aZh = '不能包含 **Markdown粗体** 标记';
    expect(parseFinDeckCoursePackV2(JSON.stringify(boldCard)).ok).toBe(false);

    // 5. Quiz referencing nonexistent KP or mismatched mod
    const badQuizKp = structuredClone(base);
    badQuizKp.quizzes[0].kpId = 'kp-micro-demo-m9-9';
    expect(parseFinDeckCoursePackV2(JSON.stringify(badQuizKp)).ok).toBe(false);

    const badQuizMod = structuredClone(base);
    badQuizMod.quizzes[0].mod = 'm2'; // target KP is m1
    expect(parseFinDeckCoursePackV2(JSON.stringify(badQuizMod)).ok).toBe(false);

    // 6. Duplicate quiz options
    const dupOpts = structuredClone(base);
    dupOpts.quizzes[0].optsZh[1] = dupOpts.quizzes[0].optsZh[0];
    expect(parseFinDeckCoursePackV2(JSON.stringify(dupOpts)).ok).toBe(false);

    // 7. Invalid visibility
    const badVis = { ...structuredClone(base), visibility: 'secret-leak' };
    expect(parseFinDeckCoursePackV2(JSON.stringify(badVis)).ok).toBe(false);

    // 8. Non-number q.ans coercion traps (null / false / true / "" / "0") MUST fail
    for (const badAns of [null, false, true, '', '0', '1']) {
      const coerced = structuredClone(base) as unknown as Record<string, unknown>;
      const qs = structuredClone(base.quizzes) as unknown as Array<Record<string, unknown>>;
      qs[0].ans = badAns;
      coerced.quizzes = qs;
      expect(parseFinDeckCoursePackV2(JSON.stringify(coerced)).ok).toBe(false);
    }

    // 9. Oversized (>1.5 MB) paste rejected early before JSON.parse
    const hugeMalformed = '{' + 'x'.repeat(1_550_000);
    const hugeRes = parseAnyFinDeckPackJson(hugeMalformed);
    expect(hugeRes.ok).toBe(false);
    if (!hugeRes.ok) {
      expect(hugeRes.error).toContain('1.5 MB');
    }
  });

  it('auto-opens uploaded dynamic course workbench, persists SM-2 / Quiz / Bookmark progress, and exits cleanly on delete', async () => {
    const storage = new MemoryStorageAdapter();
    const repo = new MemoryMaterialsAdapter();
    const store = new AppStore(storage, repo);

    const parsed = parseFinDeckCoursePackV2(SAMPLE_COURSE_PACK_V2_JSON);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const bytes = new TextEncoder().encode(SAMPLE_COURSE_PACK_V2_JSON);
    const created = await store.uploadMaterial({
      title: parsed.pack.title,
      fileName: 'micro-demo.findeck.json',
      format: 'json',
      mimeType: 'application/json',
      bytes,
      docType: 'course',
      moduleTag: 'general',
      visibility: 'public',
      analysis: parsed.pack.analysis,
      rawText: parsed.pack.rawText,
    });

    expect(isDynamicCourseMaterial(created)).toBe(true);
    const dynId = dynamicCourseIdFromMaterial(created.id);

    // Uploading a course pack lands directly inside the full Course Workbench (notes tab)
    expect(store.getUi().activeTab).toBe('notes');
    expect(store.getActiveCourseId()).toBe(dynId);

    const ctx = getActiveCourseContext(store);
    expect(ctx.meta.isDynamic).toBe(true);
    expect(ctx.meta.titleZh).toBe(SAMPLE_COURSE_PACK_V2_OBJ.titleZh);
    expect(ctx.corpus.knowledgePoints).toHaveLength(3);
    expect(ctx.corpus.flashcards).toHaveLength(4);
    expect(ctx.corpus.quizzes).toHaveLength(4);

    // SM-2 rating + quiz wrong book + KP jump + export/import persistence
    const card0 = ctx.corpus.flashcards[0];
    const quiz0 = ctx.corpus.quizzes[0];
    const kpM2 = ctx.corpus.knowledgePoints.find((k) => k.mod === 'm2')!;
    expect(formatCourseItemCode(kpM2.id)).toBe('kp-micro-demo-m2-1');
    store.rateFlashcard(card0.id, 'good');
    store.answerQuiz(quiz0, (quiz0.ans + 1) % 4); // wrong
    store.toggleBookmarkKp(kpM2.id);

    // Switch to built-in FRM, then jump back to dynamic KP by ID
    store.openCourse('frm', 'notes');
    expect(store.getActiveCourseId()).toBe('frm');
    store.jumpToKp(kpM2.id);
    expect(store.getActiveCourseId()).toBe(dynId);
    expect(store.getUi().notesModFilter).toBe('m2');
    expect(store.getUi().highlightedKpId).toBe(kpM2.id);

    // Export & import progress keeps dynamic course SM-2 and quiz state intact
    const exported = store.exportJson();
    store.resetAllProgress();
    expect(store.importJson(exported).ok).toBe(true);
    expect(store.getProgress().cards[card0.id]).toBeDefined();
    expect(store.getProgress().wrongQuizIds).toContain(quiz0.id);
    expect(store.getProgress().bookmarkedKpIds).toContain(kpM2.id);

    // Duplicate-slug isolation: uploading a SECOND course with identical slug MUST NOT collide in SM-2/Quiz/routing
    const created2 = await store.uploadMaterial({
      title: '第二份同 slug 课程',
      fileName: 'micro-demo-v2.findeck.json',
      format: 'json',
      mimeType: 'application/json',
      bytes,
      docType: 'course',
      moduleTag: 'general',
      visibility: 'public',
      analysis: parsed.pack.analysis,
      rawText: parsed.pack.rawText,
    });
    const dynId2 = dynamicCourseIdFromMaterial(created2.id);
    const rt2 = store.getDynamicCourseRuntime(created2.id)!;
    expect(rt2.corpus.flashcards[0].id).not.toBe(card0.id);
    expect(store.getProgress().cards[rt2.corpus.flashcards[0].id]).toBeUndefined();
    expect(store.findCourseIdForItem(card0.id)).toBe(dynId);
    expect(store.findCourseIdForItem(rt2.corpus.flashcards[0].id)).toBe(dynId2);

    // Deleting the active dynamic course falls back safely to Hub and built-in default course
    await store.deleteMaterial(created2.id);
    expect(store.getUi().activeTab).toBe('hub');
    expect(store.getActiveCourseId()).toBe('frm');
    expect(store.getDynamicCourseRuntime(created2.id)).toBeNull();
    // Original course A remains intact
    expect(store.getDynamicCourseRuntime(created.id)).not.toBeNull();
  });

  it('hydrates cloud dynamic courses losslessly via L2 (rawText) and L3 (Storage file bytes) even when legacy Edge strips analysis.coursePack', async () => {
    const parsed = parseFinDeckCoursePackV2(SAMPLE_COURSE_PACK_V2_JSON);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    // Simulate legacy Edge Function stripping `coursePack` from `analysis_json`
    const strippedAnalysis = { ...parsed.pack.analysis };
    delete strippedAnalysis.coursePack;

    const makeCloudRecord = (id: string, rawText: string, rawTextLoaded: boolean): MaterialRecord => ({
      id,
      title: parsed.pack.title,
      fileName: 'micro-demo.findeck.json',
      format: 'json',
      parseStatus: 'parsed',
      indexingPolicy: 'indexable',
      mimeType: 'application/json',
      sizeBytes: SAMPLE_COURSE_PACK_V2_JSON.length,
      docType: 'course',
      moduleTag: 'general',
      visibility: 'public',
      analysis: strippedAnalysis,
      rawText,
      rawTextLoaded,
      createdAt: 1_798_800_000_000,
      updatedAt: 1_798_800_000_000,
      source: 'cloud',
      hasFileBlob: true,
    });

    const l2Record = makeCloudRecord('mat_l2_cloud', '', false);
    const l3Record = makeCloudRecord('mat_l3_giant', '', false);

    const mockRepo: MaterialsRepository = {
      mode: 'local',
      listMaterials: async () => [l2Record, l3Record],
      getMaterialDetail: async (id) => {
        if (id === 'mat_l2_cloud') {
          return makeCloudRecord(id, SAMPLE_COURSE_PACK_V2_JSON, true);
        }
        // Simulate >120 KB truncation in rawText so L3 file download kicks in
        return makeCloudRecord(id, SAMPLE_COURSE_PACK_V2_JSON.slice(0, 200), true);
      },
      getFileBytes: async (id) => ({
        bytes: new TextEncoder().encode(SAMPLE_COURSE_PACK_V2_JSON),
        mimeType: 'application/json',
        fileName: `${id}.findeck.json`,
      }),
      uploadMaterial: async () => l2Record,
      updateMaterial: async () => l2Record,
      deleteMaterial: async () => undefined,
    };

    const store = new AppStore(new MemoryStorageAdapter(), mockRepo);
    await store.refreshMaterials();

    // Both records are detected as dynamic courses even without `analysis.coursePack`
    expect(isDynamicCourseMaterial(l2Record)).toBe(true);
    expect(store.getAllWorkbenchCourses().some((c) => c.id === 'dyn:mat_l2_cloud')).toBe(true);
    expect(store.getAllWorkbenchCourses().some((c) => c.id === 'dyn:mat_l3_giant')).toBe(true);

    // L2 hydration via detail.rawText
    const rt2 = await store.ensureDynamicCourseLoaded('mat_l2_cloud');
    expect(rt2).not.toBeNull();
    expect(rt2?.corpus.knowledgePoints).toHaveLength(3);
    expect(rt2?.corpus.flashcards).toHaveLength(4);

    // L3 hydration via Storage file bytes after truncated rawText
    const rt3 = await store.ensureDynamicCourseLoaded('mat_l3_giant');
    expect(rt3).not.toBeNull();
    expect(rt3?.corpus.quizzes).toHaveLength(4);
  });

  it('maintains Edge Function parity in fileValidator & security.ts and generates clean AI conversion prompts', async () => {
    const bytes = new TextEncoder().encode(SAMPLE_COURSE_PACK_V2_JSON);
    const valRes = await validateAndExtractUploadedFile(
      'json',
      'micro-demo.findeck.json',
      bytes,
      { extractTrustedText: true }
    );
    expect(valRes.ok).toBe(true);
    if (!valRes.ok) return;
    expect(valRes.value.packParsed?.isCoursePack).toBe(true);

    const sanitized = sanitizeAnalysisPayload(valRes.value.packParsed?.analysis);
    expect(sanitized.ok).toBe(true);
    if (sanitized.ok) {
      expect(sanitized.value.coursePack).toBeDefined();
      expect(sanitized.value.tags).toContain(COURSE_PACK_V2_TAG);
    }

    // Invalid course pack is rejected at Edge upload boundary
    const badBytes = new TextEncoder().encode(
      JSON.stringify({ schema: 'findeck-course/v2', slug: 'frm', titleZh: 'bad' })
    );
    const badVal = await validateAndExtractUploadedFile('json', 'bad.findeck.json', badBytes);
    expect(badVal.ok).toBe(false);

    // Prompt template bundles raw source text cleanly
    const prompt = buildCoursePackAiPrompt('zh', '测试原始网页笔记内容');
    expect(prompt).toContain('findeck-course/v2');
    expect(prompt).toContain('测试原始网页笔记内容');
  });

  it('Round-1 Red Team regressions: >112KB L3 pack, m2-only module reconciliation, delete/passcode race guard, global search hydration, and private passcode boundary', async () => {
    // 1. Oversized (>112 KB) course pack omits inline `coursePack` from analysis, keeps canonicalJson untruncated, and hydrates via L3
    const bigCourse = structuredClone(SAMPLE_COURSE_PACK_V2_OBJ);
    bigCourse.slug = 'big-pack';
    bigCourse.modules = [
      { id: 'm2', code: 'M2', titleZh: '仅第二模块课程', titleEn: 'M2 Only', summaryZh: '测试非 m1 起步模块', summaryEn: '' },
    ];
    bigCourse.spine = [
      { step: '01', mod: 'm2', titleZh: '起步节点', titleEn: 'Start', subtitleZh: '唯一模块 m2', subtitleEn: '' },
    ];
    bigCourse.knowledgePoints = Array.from({ length: 45 }, (_, i) => ({
      id: `kp-big-pack-m2-${i + 1}`,
      mod: 'm2' as const,
      modLabelZh: 'M2 · 仅第二模块课程',
      modLabelEn: '',
      anchor: `M2-${i + 1}`,
      titleZh: `大容量核心知识点 #${i + 1}`,
      titleEn: '',
      essenceZh: `核心本质说明 ${i + 1}：${'详述底层经济逻辑与边界条件。'.repeat(24)}`,
      essenceEn: '',
      headersZh: ['维度', '结论', '考场辨析'],
      headersEn: [],
      rows: Array.from({ length: 6 }, (_, r) => ({
        zh: [`维度${r + 1}`, `结论${r + 1}：${'核心推导步骤说明。'.repeat(16)}`, `辨析${r + 1}：${'考场反直觉误区对照。'.repeat(16)}`],
        en: [],
      })),
      formula: 'Y = C + I + G + NX',
      pitfallZh: `易错点 ${i + 1}：${'注意区分短期与长期条件边界。'.repeat(20)}`,
      pitfallEn: '',
    }));
    bigCourse.flashcards = [
      {
        id: 'big-pack-c01',
        kpId: 'kp-big-pack-m2-1',
        mod: 'm2',
        qZh: '大容量 m2 课程测试闪卡',
        qEn: '',
        aZh: '严格纯文本回答，验证 L3 存储层无损水合与非 m1 默认模块自动切换。',
        aEn: '',
      },
    ];
    bigCourse.quizzes = [
      {
        id: 'big-pack-q01',
        kpId: 'kp-big-pack-m2-1',
        mod: 'm2',
        topicZh: '大包测试',
        topicEn: '',
        qZh: '大包测验题目',
        qEn: '',
        optsZh: ['选项A', '选项B', '选项C', '选项D'],
        optsEn: ['', '', '', ''],
        ans: 2,
        expZh: '正确选 C。',
        expEn: '',
        trapNotesZh: '排雷：其余选项均不符合题意。',
        trapNotesEn: '',
      },
    ];

    const bigJson = JSON.stringify(bigCourse);
    const bigParsed = parseFinDeckCoursePackV2(bigJson);
    expect(bigParsed.ok).toBe(true);
    if (!bigParsed.ok) return;
    expect(bigParsed.pack.analysis.coursePack).toBeUndefined(); // safely kept under 128 KB cloud cap
    expect(bigParsed.canonicalJson.length).toBeGreaterThan(120_000);
    expect(bigParsed.pack.rawText.length).toBe(120_000); // truncated in DB raw_text column

    // 2. Simulate legacy cloud record with truncated rawText + delayed hydration vs m2-only module reconciliation
    let releaseSlowFile!: () => void;
    const slowGate = new Promise<void>((r) => {
      releaseSlowFile = r;
    });
    const bigCloudRec: MaterialRecord = {
      id: 'mat_big_m2',
      title: bigCourse.titleZh,
      fileName: 'big-pack.findeck.json',
      format: 'json',
      parseStatus: 'parsed',
      indexingPolicy: 'indexable',
      mimeType: 'application/json',
      sizeBytes: new TextEncoder().encode(bigParsed.canonicalJson).byteLength,
      docType: 'course',
      moduleTag: 'general',
      visibility: 'public',
      analysis: bigParsed.pack.analysis,
      rawText: '',
      rawTextLoaded: false,
      createdAt: 1_798_900_000_000,
      updatedAt: 1_798_900_000_000,
      source: 'cloud',
      hasFileBlob: true,
    };

    let deletedOnServer = false;
    const raceRepo: MaterialsRepository = {
      mode: 'local',
      listMaterials: async () => (deletedOnServer ? [] : [bigCloudRec]),
      getMaterialDetail: async () =>
        deletedOnServer ? null : { ...bigCloudRec, rawText: bigParsed.pack.rawText, rawTextLoaded: true },
      getFileBytes: async () => {
        await slowGate;
        return {
          bytes: new TextEncoder().encode(bigParsed.canonicalJson),
          mimeType: 'application/json',
          fileName: 'big-pack.findeck.json',
        };
      },
      uploadMaterial: async () => bigCloudRec,
      updateMaterial: async () => bigCloudRec,
      deleteMaterial: async () => {
        deletedOnServer = true;
      },
    };

    const store = new AppStore(new MemoryStorageAdapter(), raceRepo);
    await store.refreshMaterials();

    // Opening stub sets notesModFilter to stub's m1; hydrating m2-only course must reconcile notesModFilter to 'm2'
    store.openCourse('dyn:mat_big_m2', 'notes');
    expect(store.getUi().notesModFilter).toBe('m1');
    const hydratePromise = store.ensureDynamicCourseLoaded('mat_big_m2');
    releaseSlowFile();
    const rt = await hydratePromise;
    expect(rt).not.toBeNull();
    expect(rt?.corpus.knowledgePoints).toHaveLength(45);
    expect(store.getUi().notesModFilter).toBe('m2');

    // 3. Global search helper hydrates cloud dynamic courses on first boot without prior manual open
    const searchStore = new AppStore(new MemoryStorageAdapter(), {
      ...raceRepo,
      getFileBytes: async () => ({
        bytes: new TextEncoder().encode(bigParsed.canonicalJson),
        mimeType: 'application/json',
        fileName: 'big-pack.findeck.json',
      }),
    });
    await searchStore.ensureAllDynamicCoursesLoaded();
    expect(searchStore.getDynamicCourseRuntime('mat_big_m2')?.corpus.knowledgePoints).toHaveLength(45);

    // 4. Delete during in-flight hydration MUST NOT resurrect deleted dynamic course in cache
    let releaseRaceDelete!: () => void;
    const raceDeleteGate = new Promise<void>((r) => {
      releaseRaceDelete = r;
    });
    let isDeleted2 = false;
    const raceDeleteStore = new AppStore(new MemoryStorageAdapter(), {
      ...raceRepo,
      listMaterials: async () => (isDeleted2 ? [] : [bigCloudRec]),
      getMaterialDetail: async () => ({ ...bigCloudRec, rawText: '{truncated', rawTextLoaded: true }),
      getFileBytes: async () => {
        await raceDeleteGate;
        return {
          bytes: new TextEncoder().encode(bigParsed.canonicalJson),
          mimeType: 'application/json',
          fileName: 'big-pack.findeck.json',
        };
      },
      deleteMaterial: async () => {
        isDeleted2 = true;
      },
    });
    await raceDeleteStore.refreshMaterials();
    const inflight = raceDeleteStore.ensureDynamicCourseLoaded('mat_big_m2');
    await raceDeleteStore.deleteMaterial('mat_big_m2');
    releaseRaceDelete();
    const staleResult = await inflight;
    expect(staleResult).toBeNull();
    expect(raceDeleteStore.getDynamicCourseRuntime('mat_big_m2')).toBeNull();

    // 5. Private dynamic course passcode isolation: clearing passcode clears cache & exits course workbench
    const privRepo = new MemoryMaterialsAdapter();
    const privStore = new AppStore(new MemoryStorageAdapter(), privRepo);
    const parsedSample = parseFinDeckCoursePackV2(SAMPLE_COURSE_PACK_V2_JSON);
    expect(parsedSample.ok).toBe(true);
    if (!parsedSample.ok) return;
    const privCreated = await privStore.uploadMaterial({
      title: '私密动态课',
      fileName: 'priv-course.findeck.json',
      format: 'json',
      mimeType: 'application/json',
      bytes: new TextEncoder().encode(parsedSample.canonicalJson),
      docType: 'course',
      moduleTag: 'general',
      visibility: 'private',
      passcode: 'CoursePass#2027',
      analysis: parsedSample.pack.analysis,
      rawText: parsedSample.pack.rawText,
    });
    expect(privStore.getActiveCourseId()).toBe(`dyn:${privCreated.id}`);
    // Clearing passcode must immediately evict private dynamic course and exit to Hub
    await privStore.setPasscode('');
    expect(privStore.getDynamicCourseRuntime(privCreated.id)).toBeNull();
    expect(privStore.getUi().activeTab).toBe('hub');
    expect(privStore.getActiveCourseId()).toBe('frm');
    // Direct repository access without valid passcode fails closed
    await expect(privRepo.getFileBytes(privCreated.id, { passcode: 'wrong-pass' })).rejects.toThrow();
    const unlockedBytes = await privRepo.getFileBytes(privCreated.id, { passcode: 'CoursePass#2027' });
    expect(unlockedBytes?.bytes.byteLength).toBeGreaterThan(100);

    // 6. Round-2 Red Team regressions:
    // (a) Bijective length-prefixed ID encoding survives adversarial materialId containing `--` and `_`
    const trickyMatId = 'mat--a__d3_b--c';
    const encoded = namespaceDynamicItemId(trickyMatId, 'kp-macro-m1-1');
    expect(extractMaterialIdFromDynamicItem(encoded)).toBe(trickyMatId);
    expect(formatCourseItemCode(encoded)).toBe('kp-macro-m1-1');
    expect(namespaceDynamicItemId('a_b', 'c')).not.toBe(namespaceDynamicItemId('a', 'b_c'));

    // (b) Short rowObj.en arrays are padded to headersZh.length instead of drifting
    const partialEnCourse = structuredClone(SAMPLE_COURSE_PACK_V2_OBJ);
    partialEnCourse.knowledgePoints[0].rows[0].en = ['Elastic']; // only 1 cell vs 4 headers
    const partialEnRes = parseFinDeckCoursePackV2(JSON.stringify(partialEnCourse));
    expect(partialEnRes.ok).toBe(true);
    if (partialEnRes.ok) {
      expect(partialEnRes.course.knowledgePoints[0].rows[0].en).toEqual(['Elastic', '', '', '']);
    }

    // (c) Edge fileValidator enforces 1.5 MB pre-parse cap for JSON packs and single-parse validates v2
    const over15Mb = new Uint8Array(1_500_001);
    over15Mb.fill(0x20);
    const edgeTooBig = await validateAndExtractUploadedFile('json', 'huge.findeck.json', over15Mb);
    expect(edgeTooBig.ok).toBe(false);
    if (!edgeTooBig.ok) {
      expect(edgeTooBig.code).toBe('JSON_PACK_TOO_LARGE');
    }
  });
});
