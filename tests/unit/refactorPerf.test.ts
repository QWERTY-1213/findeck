import { describe, expect, it } from 'vitest';
import { MemoryStorageAdapter } from '../../src/adapters/storage';
import {
  findTextMatches,
  splitTextByQuery,
  tokenizeQuery,
} from '../../src/core/textHighlight';
import { AppStore } from '../../src/ui/store';
import {
  BUILTIN_FLASHCARD_COUNT,
  BUILTIN_FLASHCARD_INDEX,
  BUILTIN_KP_COUNT,
  BUILTIN_KP_INDEX,
  BUILTIN_POLICY_GUIDE_ID,
  BUILTIN_POLICY_GUIDE_STUB,
  BUILTIN_QUIZ_COUNT,
  loadBuiltinCurriculum,
  loadBuiltinPolicyGuide,
  loadSamplePolicyPackJson,
} from '../../src/data/builtinCatalogIndex';
import { BUILTIN_POLICY_GUIDE } from '../../src/data/builtinPolicyGuide';
import { FLASHCARDS } from '../../src/data/flashcards';
import { KNOWLEDGE_POINTS } from '../../src/data/knowledgePoints';
import { QUIZZES } from '../../src/data/quizzes';

describe('Perf Refactor Parity & Pure TextHighlight Invariants', () => {
  it('keeps lightweight catalog index 100% aligned with lazy full curriculum corpora', async () => {
    expect(BUILTIN_KP_COUNT).toBe(KNOWLEDGE_POINTS.length);
    expect(BUILTIN_KP_INDEX.length).toBe(KNOWLEDGE_POINTS.length);
    for (let i = 0; i < KNOWLEDGE_POINTS.length; i += 1) {
      expect(BUILTIN_KP_INDEX[i].id).toBe(KNOWLEDGE_POINTS[i].id);
      expect(BUILTIN_KP_INDEX[i].mod).toBe(KNOWLEDGE_POINTS[i].mod);
      expect(BUILTIN_KP_INDEX[i].titleZh).toBe(KNOWLEDGE_POINTS[i].titleZh);
      expect(BUILTIN_KP_INDEX[i].titleEn).toBe(KNOWLEDGE_POINTS[i].titleEn);
    }

    expect(BUILTIN_FLASHCARD_COUNT).toBe(FLASHCARDS.length);
    expect(BUILTIN_FLASHCARD_INDEX.length).toBe(FLASHCARDS.length);
    for (let i = 0; i < FLASHCARDS.length; i += 1) {
      expect(BUILTIN_FLASHCARD_INDEX[i].id).toBe(FLASHCARDS[i].id);
      expect(BUILTIN_FLASHCARD_INDEX[i].mod).toBe(FLASHCARDS[i].mod);
    }

    expect(BUILTIN_QUIZ_COUNT).toBe(QUIZZES.length);

    const corpus = await loadBuiltinCurriculum();
    expect(corpus.knowledgePoints.length).toBe(KNOWLEDGE_POINTS.length);
    expect(corpus.flashcards.length).toBe(FLASHCARDS.length);
    expect(corpus.quizzes.length).toBe(QUIZZES.length);
  });

  it('keeps lightweight policy stub metadata aligned and defers heavy arrays until lazy load', async () => {
    expect(BUILTIN_POLICY_GUIDE_STUB.id).toBe(BUILTIN_POLICY_GUIDE_ID);
    expect(BUILTIN_POLICY_GUIDE_STUB.id).toBe(BUILTIN_POLICY_GUIDE.id);
    expect(BUILTIN_POLICY_GUIDE_STUB.title).toBe(BUILTIN_POLICY_GUIDE.title);
    expect(BUILTIN_POLICY_GUIDE_STUB.rawTextLoaded).toBe(false);

    const stubPolicy = BUILTIN_POLICY_GUIDE_STUB.analysis.policy!;
    const fullPolicy = BUILTIN_POLICY_GUIDE.analysis.policy!;
    const fullClauses = fullPolicy.clauses ?? [];
    const fullClauseIds = new Set(fullClauses.map((c) => c.id));

    // Stub defers heavy policy arrays to keep the initial bundle lean, while outline anchors stay valid
    expect(stubPolicy.clauses ?? []).toEqual([]);
    expect(stubPolicy.redLines).toEqual([]);
    expect(stubPolicy.decisionRules).toEqual([]);
    expect(stubPolicy.procedures).toEqual([]);
    expect(stubPolicy.checklist).toEqual([]);
    expect(stubPolicy.faqs).toEqual([]);
    expect(BUILTIN_POLICY_GUIDE_STUB.analysis.outline.length).toBeGreaterThanOrEqual(5);
    for (const item of BUILTIN_POLICY_GUIDE_STUB.analysis.outline) {
      expect(fullClauseIds.has(item.anchor)).toBe(true);
    }

    // Cold-start AppStore verification BEFORE direct loadBuiltinPolicyGuide() warms the cache:
    // starts on slim stub, triggers lazy load, notifies subscribers, and transitions to full guide
    const store = new AppStore(new MemoryStorageAdapter());
    const beforeLoad = store.getAllCatalogMaterials().find((m) => m.id === BUILTIN_POLICY_GUIDE_ID);
    expect(beforeLoad?.rawTextLoaded).toBe(false);
    expect(beforeLoad?.analysis.policy?.clauses ?? []).toEqual([]);

    let notifications = 0;
    const unsub = store.subscribe(() => {
      notifications += 1;
    });
    const fullFromStore = await store.ensureFullPolicyGuideLoaded(false);
    expect(notifications).toBe(1);
    expect(fullFromStore.rawTextLoaded).not.toBe(false);
    expect(fullFromStore.analysis.policy?.clauses?.length).toBe(fullClauses.length);
    const afterLoad = store.getAllCatalogMaterials().find((m) => m.id === BUILTIN_POLICY_GUIDE_ID);
    expect(afterLoad?.analysis.policy?.clauses?.length).toBe(fullClauses.length);

    // Invalid runtime sandbox ID must leave activeSandboxId, activeCourseId, and listeners untouched
    store.openSandbox('acct-equation');
    expect(store.getUi().activeSandboxId).toBe('acct-equation');
    expect(store.getActiveCourseId()).toBe('acct');
    const callsBeforeInvalid = notifications;
    store.openSandbox('non-existent-sandbox-id' as never);
    expect(store.getUi().activeSandboxId).toBe('acct-equation');
    expect(store.getActiveCourseId()).toBe('acct');
    expect(notifications).toBe(callsBeforeInvalid);
    unsub();

    const loaded = await loadBuiltinPolicyGuide();
    expect(loaded.id).toBe(BUILTIN_POLICY_GUIDE.id);
    expect(loaded.rawText.length).toBeGreaterThan(1000);
    expect((loaded.analysis.policy?.clauses ?? []).map((c) => c.id)).toEqual(
      fullClauses.map((c) => c.id)
    );
    expect(loaded.analysis.policy?.redLines.length).toBe(fullPolicy.redLines.length);
    expect(loaded.analysis.policy?.decisionRules.length).toBe(fullPolicy.decisionRules.length);
    expect(loaded.analysis.policy?.procedures.length).toBe(fullPolicy.procedures.length);
    expect(loaded.analysis.policy?.checklist.length).toBe(fullPolicy.checklist.length);
    expect(loaded.analysis.policy?.faqs.length).toBe(fullPolicy.faqs.length);

    const sampleJson = await loadSamplePolicyPackJson();
    expect(() => JSON.parse(sampleJson)).not.toThrow();
  });

  it('highlights multi-token & case-expanding Unicode strings without offset drift', () => {
    expect(tokenizeQuery('  Alpha   beta ALPHA ')).toEqual(['alpha', 'beta']);

    const res = splitTextByQuery('Alpha beta ALPHA', 'beta alpha');
    const hits = res.parts.filter((p) => p.hit).map((p) => p.text);
    expect(hits).toEqual(['Alpha', 'beta', 'ALPHA']);
    expect(res.nextHitIndex).toBe(3);

    // Turkish dotted capital I (U+0130) expands on lowercase; map must preserve exact UTF-16 slices
    const uni = 'İstanbul Alpha';
    const uniRes = splitTextByQuery(uni, 'alpha');
    expect(uniRes.parts.filter((p) => p.hit).map((p) => p.text)).toEqual(['Alpha']);
    expect(uniRes.parts.map((p) => p.text).join('')).toBe(uni);

    const summary = findTextMatches('Line 1 alpha\nLine 2 beta\nLine 3 alpha', 'alpha', 1);
    expect(summary.totalCount).toBe(1);
    expect(summary.truncated).toBe(true);
    expect(summary.matches[0].lineNo).toBe(1);
  });
});
