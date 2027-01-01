import { describe, expect, it } from 'vitest';
import { buildCatalogTreeOverview } from '../../src/core/catalog';
import { filterHubDirectory } from '../../src/core/search';
import {
  COURSES,
  courseIdFromItemId,
  findCourseByCatalogId,
  getCourseMeta,
  loadAllCourseCorpora,
  loadCourseCorpus,
  moduleIdFromKpId,
  parseCourseIdStrict,
} from '../../src/data/courses/registry';
import { BUILTIN_POLICY_GUIDE } from '../../src/data/builtinPolicyGuide';
import {
  applyAccountingTransaction,
  commitAccountingTransaction,
  createAccountingEquationSession,
  INITIAL_EQUATION_STATE,
  resetAccountingEquationSession,
  updateAccountingSliderAmount,
} from '../../src/ui/accountingEquation';
import { computeSliderBounds } from '../../src/ui/sandboxWidgets';
import { AppStore } from '../../src/ui/store';
import type { StorageAdapter } from '../../src/data/types';

function makeMemoryStorage(): StorageAdapter {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
      return true;
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

describe('Multi-Course Built-in Registry & Course Corpora (FRM + Acct + Marx)', () => {
  it('registers FRM, Accounting, and Marxism as peer courses with unique catalog & item IDs', async () => {
    expect(COURSES.map((c) => c.id)).toEqual(['frm', 'acct', 'marx']);
    expect(new Set(COURSES.map((c) => c.catalogId)).size).toBe(3);
    expect(findCourseByCatalogId('builtin-course-acct')?.id).toBe('acct');
    expect(findCourseByCatalogId('builtin-course-marx')?.id).toBe('marx');

    const corpora = await loadAllCourseCorpora();
    const seenIds = new Set<string>();

    for (let i = 0; i < COURSES.length; i += 1) {
      const meta = COURSES[i];
      const corpus = corpora[i];
      expect(meta.modules).toHaveLength(6);
      expect(meta.spine).toHaveLength(4);
      expect(corpus.knowledgePoints.length).toBe(meta.kpIndex.length);
      expect(corpus.flashcards.length).toBe(meta.cardIndex.length);
      expect(corpus.quizzes.length).toBe(meta.quizIds.length);

      const kpById = new Map(corpus.knowledgePoints.map((k) => [k.id, k]));

      for (const kp of corpus.knowledgePoints) {
        expect(seenIds.has(kp.id)).toBe(false);
        seenIds.add(kp.id);
        expect(courseIdFromItemId(kp.id)).toBe(meta.id);
        expect(moduleIdFromKpId(kp.id)).toBe(kp.mod);
        expect(kp.rows.length).toBeGreaterThanOrEqual(2);
      }

      for (const card of corpus.flashcards) {
        expect(seenIds.has(card.id)).toBe(false);
        seenIds.add(card.id);
        expect(courseIdFromItemId(card.id)).toBe(meta.id);
        const target = kpById.get(card.kpId);
        expect(target).toBeDefined();
        expect(target?.mod).toBe(card.mod);
        expect(card.aZh).not.toMatch(/<[a-z/]/i);
        expect(card.aZh).not.toContain('**');
      }

      const ansDist = [0, 0, 0, 0];
      for (const q of corpus.quizzes) {
        expect(seenIds.has(q.id)).toBe(false);
        seenIds.add(q.id);
        expect(courseIdFromItemId(q.id)).toBe(meta.id);
        const target = kpById.get(q.kpId);
        expect(target).toBeDefined();
        expect(target?.mod).toBe(q.mod);
        expect(q.optsZh).toHaveLength(4);
        expect(q.ans).toBeGreaterThanOrEqual(0);
        expect(q.ans).toBeLessThanOrEqual(3);
        ansDist[q.ans] += 1;
      }
      // New courses must keep A/B/C/D answer distribution balanced (FRM preserves legacy indices for saved progress)
      if (meta.id !== 'frm') {
        for (const count of ansDist) {
          expect(count).toBeGreaterThanOrEqual(4);
        }
      }
    }

    // Accounting and Marxism carry rich figure-beside-data metadata
    const acct = await loadCourseCorpus('acct');
    const marx = await loadCourseCorpus('marx');
    expect(acct.knowledgePoints.filter((k) => Boolean(k.figure)).length).toBeGreaterThanOrEqual(8);
    expect(acct.knowledgePoints.some((k) => k.diagram === 'accounting-equation')).toBe(true);
    expect(marx.knowledgePoints.filter((k) => Boolean(k.figure)).length).toBeGreaterThanOrEqual(9);
  });

  it('switches courses cleanly in AppStore, persists active course, and routes cross-course KP jumps', () => {
    const storage = makeMemoryStorage();
    const store = new AppStore(storage);
    expect(store.getActiveCourseId()).toBe('frm');

    store.openCourse('acct', 'cards');
    expect(store.getActiveCourseId()).toBe('acct');
    expect(store.getUi().activeTab).toBe('cards');

    // Requesting tools on a non-tools course falls back cleanly to notes
    store.openCourse('marx', 'tools');
    expect(store.getActiveCourseId()).toBe('marx');
    expect(store.getUi().activeTab).toBe('notes');

    // Jumping directly to a KP in Accounting switches active course & module automatically
    store.jumpToKp('kp-acct-m5-2');
    expect(store.getActiveCourseId()).toBe('acct');
    expect(store.getUi().notesModFilter).toBe('m5');
    expect(store.getUi().highlightedKpId).toBe('kp-acct-m5-2');

    // Persisted activeCourseId restores on fresh AppStore boot
    const reloaded = new AppStore(storage);
    expect(reloaded.getActiveCourseId()).toBe('acct');
  });

  it('searches across all 3 built-in courses independently in filterHubDirectory', async () => {
    const corpora = await loadAllCourseCorpora();
    const courseInputs = COURSES.map((meta, idx) => ({
      id: meta.id,
      metaText: `${meta.titleZh} ${meta.titleEn} ${meta.groupZh} ${meta.groupEn} ${meta.searchText}`,
      modules: meta.modules,
      knowledgePoints: corpora[idx].knowledgePoints,
      flashcards: corpora[idx].flashcards,
      quizzes: corpora[idx].quizzes,
    }));

    const vat = filterHubDirectory('坏账准备', { courses: courseInputs, materials: [] });
    expect(vat.courses.acct.matched).toBe(true);
    expect(vat.courses.frm.matched).toBe(false);
    expect(vat.courses.marx.matched).toBe(false);

    const surplus = filterHubDirectory('剩余价值', { courses: courseInputs, materials: [] });
    expect(surplus.courses.marx.matched).toBe(true);
    expect(surplus.courses.acct.matched).toBe(false);
    expect(surplus.courses.frm.matched).toBe(false);

    const ccp = filterHubDirectory('违约瀑布', { courses: courseInputs, materials: [] });
    expect(ccp.courses.frm.matched).toBe(true);
    expect(ccp.courses.acct.matched).toBe(false);
    expect(ccp.courses.marx.matched).toBe(false);
  });

  it('preserves Assets = Liabilities + Equity across all 4 interactive accounting transactions and guards boundaries', () => {
    let state = { ...INITIAL_EQUATION_STATE };
    const assertBalanced = () => {
      expect(state.cash + state.otherAssets).toBe(state.liabilities + state.equity);
      expect(state.cash).toBeGreaterThanOrEqual(0);
      expect(state.liabilities).toBeGreaterThanOrEqual(0);
    };
    assertBalanced();

    const r1 = applyAccountingTransaction(state, 'asset-swap', 15);
    expect(r1.ok).toBe(true);
    state = r1.next;
    expect(state.cash).toBe(45);
    expect(state.otherAssets).toBe(55);
    assertBalanced();

    const r2 = applyAccountingTransaction(state, 'claim-swap', 10);
    expect(r2.ok).toBe(true);
    state = r2.next;
    expect(state.liabilities).toBe(20);
    expect(state.equity).toBe(80);
    assertBalanced();

    const r3 = applyAccountingTransaction(state, 'both-increase', 20);
    expect(r3.ok).toBe(true);
    state = r3.next;
    expect(state.cash + state.otherAssets).toBe(120);
    assertBalanced();

    const r4 = applyAccountingTransaction(state, 'both-decrease', 25);
    expect(r4.ok).toBe(true);
    state = r4.next;
    expect(state.cash + state.otherAssets).toBe(95);
    assertBalanced();

    // Over-repayment guard & NaN/zero guard reject cleanly without mutating balance
    const over = applyAccountingTransaction(state, 'both-decrease', 999);
    expect(over.ok).toBe(false);
    expect(over.next).toEqual(state);
    const nanTx = applyAccountingTransaction(state, 'asset-swap', Number.NaN);
    expect(nanTx.ok).toBe(false);
    expect(nanTx.next).toEqual(state);
    expect(getCourseMeta('acct').hasTools).toBe(true);
    expect(getCourseMeta('marx').hasTools).toBe(false);
  });

  it('live-links the accounting equation slider reversibly without auto-preview double-apply or runaway compounding', () => {
    const CJK_RE =
      /[\p{Script=Han}\u3000-\u303f\ufe30-\ufe4f\uff01-\uff0f\uff1a-\uff20\uff3b-\uff40\uff5b-\uff65]/u;
    const session = createAccountingEquationSession();
    expect(session.activeTx).toBeNull();
    expect(session.isAutoPreview).toBe(false);
    expect(session.balance).toEqual(INITIAL_EQUATION_STATE);

    // 0. Non-finite slider input is rejected without activating auto-preview or mutating state
    const badDrag = updateAccountingSliderAmount(session, Number.NaN);
    expect(badDrag.ok).toBe(false);
    expect(session.activeTx).toBeNull();
    expect(session.isAutoPreview).toBe(false);
    expect(session.balance).toEqual(INITIAL_EQUATION_STATE);

    // 1. Dragging slider from fresh state enters uncommitted auto-preview on both-increase
    const drag1 = updateAccountingSliderAmount(session, 25);
    expect(drag1.ok).toBe(true);
    expect(session.activeTx).toBe('both-increase');
    expect(session.isAutoPreview).toBe(true);
    expect(session.balance).toEqual({ cash: 85, otherAssets: 40, liabilities: 55, equity: 70 });

    // 2. Clicking the SAME auto-previewed button confirms it WITHOUT double-applying (+25 stays 125, not 150)
    const confirmSame = commitAccountingTransaction(session, 'both-increase');
    expect(confirmSame.ok).toBe(true);
    expect(session.isAutoPreview).toBe(false);
    expect(session.balance).toEqual({ cash: 85, otherAssets: 40, liabilities: 55, equity: 70 });

    // 3. Dragging slider back down adjusts the SAME transaction from baseBalance (zero runaway compounding)
    const drag2 = updateAccountingSliderAmount(session, 15);
    expect(drag2.ok).toBe(true);
    expect(session.balance).toEqual({ cash: 75, otherAssets: 40, liabilities: 45, equity: 70 });

    // 4. Clicking another button after confirmation commits current balance as new base and stacks next entry
    const swap = commitAccountingTransaction(session, 'asset-swap');
    expect(swap.ok).toBe(true);
    expect(session.baseBalance).toEqual({ cash: 75, otherAssets: 40, liabilities: 45, equity: 70 });
    expect(session.balance).toEqual({ cash: 60, otherAssets: 55, liabilities: 45, equity: 70 });
    expect(session.activeTx).toBe('asset-swap');

    // 5. Fresh state -> drag to 20 -> click DIFFERENT button (asset-swap) replaces preview cleanly (no ghost loan!)
    resetAccountingEquationSession(session);
    updateAccountingSliderAmount(session, 20);
    expect(session.isAutoPreview).toBe(true);
    expect(session.balance.cash + session.balance.otherAssets).toBe(120);
    const switchPreview = commitAccountingTransaction(session, 'asset-swap');
    expect(switchPreview.ok).toBe(true);
    expect(session.isAutoPreview).toBe(false);
    expect(session.balance).toEqual({ cash: 40, otherAssets: 60, liabilities: 30, equity: 70 });

    // 5b. Auto-preview -> click insufficient-balance tx (claim-swap at 40 > initial liab 30) -> reverts preview cleanly, then drag down recovers!
    resetAccountingEquationSession(session);
    updateAccountingSliderAmount(session, 40);
    expect(session.isAutoPreview).toBe(true);
    expect(session.balance.cash + session.balance.otherAssets).toBe(140);
    const failFromPreview = commitAccountingTransaction(session, 'claim-swap');
    expect(failFromPreview.ok).toBe(false);
    expect(session.isAutoPreview).toBe(false);
    expect(session.activeTx).toBe('claim-swap');
    expect(session.balance).toEqual(INITIAL_EQUATION_STATE);
    const recoverFromPreviewFail = updateAccountingSliderAmount(session, 25);
    expect(recoverFromPreviewFail.ok).toBe(true);
    expect(session.balance).toEqual({ cash: 60, otherAssets: 40, liabilities: 5, equity: 95 });

    // 6. Low cash (10) -> click asset-swap at 20 (fails) -> click self again (stays consistent) -> drag down to 10 (auto-recovers!)
    session.balance = { cash: 10, otherAssets: 140, liabilities: 10, equity: 140 };
    session.baseBalance = { cash: 10, otherAssets: 140, liabilities: 10, equity: 140 };
    session.amount = 20;
    const blocked = commitAccountingTransaction(session, 'asset-swap');
    expect(blocked.ok).toBe(false);
    expect(blocked.errorEn).not.toMatch(CJK_RE);
    expect(session.balance).toEqual({ cash: 10, otherAssets: 140, liabilities: 10, equity: 140 });
    expect(session.activeTx).toBe('asset-swap');

    // Clicking another valid tx (both-increase) right after a failed tx succeeds cleanly from current balance
    const borrowAfterFail = commitAccountingTransaction(session, 'both-increase');
    expect(borrowAfterFail.ok).toBe(true);
    expect(borrowAfterFail.entryEn).not.toMatch(CJK_RE);
    expect(borrowAfterFail.summaryEn).not.toMatch(CJK_RE);
    expect(session.balance).toEqual({ cash: 30, otherAssets: 140, liabilities: 30, equity: 140 });

    // Re-test failed asset-swap -> drag down -> auto-recovers -> drag above base -> reverts to baseBalance
    session.balance = { cash: 10, otherAssets: 140, liabilities: 10, equity: 140 };
    session.amount = 20;
    commitAccountingTransaction(session, 'asset-swap');
    const recovered = updateAccountingSliderAmount(session, 10);
    expect(recovered.ok).toBe(true);
    expect(session.balance).toEqual({ cash: 0, otherAssets: 150, liabilities: 10, equity: 140 });

    const overDrag = updateAccountingSliderAmount(session, 25);
    expect(overDrag.ok).toBe(false);
    expect(session.balance).toEqual({ cash: 10, otherAssets: 140, liabilities: 10, equity: 140 });

    // 7. Reset restores initial 100=30+70, default amount 10, and clears activeTx & isAutoPreview
    resetAccountingEquationSession(session);
    expect(session.balance).toEqual(INITIAL_EQUATION_STATE);
    expect(session.baseBalance).toEqual(INITIAL_EQUATION_STATE);
    expect(session.activeTx).toBeNull();
    expect(session.isAutoPreview).toBe(false);
    expect(session.amount).toBe(10);
    expect(session.lastResult).toBeNull();
  });

  it('computes safe step-aligned slider bounds without empty-string zeroing or runaway expansion', () => {
    const bsmSpot = { min: 50, max: 160, step: 1 };
    // Empty string must NOT treat Number('') === 0 as min=0
    expect(computeSliderBounds('', bsmSpot)).toEqual({ min: 50, max: 160, syncValue: null });
    // Negative / zero invalid for positive-only slider
    expect(computeSliderBounds('0', bsmSpot)).toEqual({ min: 50, max: 160, syncValue: null });
    expect(computeSliderBounds('-50', bsmSpot)).toEqual({ min: 50, max: 160, syncValue: null });
    // Extreme huge input capped (ignored for slider range expansion)
    expect(computeSliderBounds('1e20', bsmSpot)).toEqual({ min: 50, max: 160, syncValue: null });
    // Reasonable out-of-range value expands cleanly and shrinks back when returned inside range
    expect(computeSliderBounds('200', bsmSpot)).toEqual({ min: 50, max: 200, syncValue: 200 });
    expect(computeSliderBounds('105', bsmSpot)).toEqual({ min: 50, max: 160, syncValue: 105 });
    // Step-lattice preservation for fractional step specs (including IEEE-754 exact multiple 3.1)
    const tenorSpec = { min: 0, max: 3, step: 0.05 };
    expect(computeSliderBounds('0', tenorSpec)).toEqual({ min: 0, max: 3, syncValue: 0 });
    expect(computeSliderBounds('3.1', tenorSpec)).toEqual({ min: 0, max: 3.1, syncValue: 3.1 });
    expect(computeSliderBounds('3.12', tenorSpec)).toEqual({ min: 0, max: 3.15, syncValue: 3.12 });
    const shiftedSpec = { min: 0.03, max: 1.03, step: 0.05 };
    expect(computeSliderBounds('0.02', shiftedSpec)).toEqual({ min: 0.03, max: 1.03, syncValue: null });
    expect(computeSliderBounds('1.06', shiftedSpec)).toEqual({ min: 0.03, max: 1.08, syncValue: 1.06 });
    const shiftedPositive = { min: 0.08, max: 1.08, step: 0.05 };
    expect(computeSliderBounds('0.06', shiftedPositive)).toEqual({ min: 0.03, max: 1.08, syncValue: 0.06 });
  });

  it('round-trips strict V2 progress export/import across all 3 courses and normalizes EN catalog groups', async () => {
    const storage = makeMemoryStorage();
    const store = new AppStore(storage);
    const [frm, acct, marx] = await loadAllCourseCorpora();

    store.rateFlashcard(frm.flashcards[0].id, 'good');
    store.rateFlashcard(acct.flashcards[0].id, 'easy');
    store.rateFlashcard(marx.flashcards[0].id, 'hard');
    store.answerQuiz(frm.quizzes[0], frm.quizzes[0].ans);
    store.answerQuiz(acct.quizzes[0], (acct.quizzes[0].ans + 1) % 4); // wrong
    store.answerQuiz(marx.quizzes[0], marx.quizzes[0].ans);
    store.toggleBookmarkKp('kp-acct-m2-2');
    store.toggleBookmarkKp('kp-marx-m2-1');

    const exported = store.exportJson();
    store.resetAllProgress();
    expect(Object.keys(store.getProgress().cards)).toHaveLength(0);

    const imported = store.importJson(exported);
    expect(imported.ok).toBe(true);
    const p = store.getProgress();
    expect(p.cards['c01']).toBeDefined();
    expect(p.cards['acct-c01']).toBeDefined();
    expect(p.cards['marx-c01']).toBeDefined();
    expect(p.quizAnswers['acct-q01']).toBe((acct.quizzes[0].ans + 1) % 4);
    expect(p.wrongQuizIds).toContain('acct-q01');
    expect(p.bookmarkedKpIds).toEqual(expect.arrayContaining(['kp-acct-m2-2', 'kp-marx-m2-1']));

    // Strict ID parser rejects unknown prefixes rather than silently routing to frm
    expect(parseCourseIdStrict('kp-acct-m2-2')).toBe('acct');
    expect(parseCourseIdStrict('marx-q01')).toBe('marx');
    expect(parseCourseIdStrict('c01')).toBe('frm');
    expect(parseCourseIdStrict('unknown-999')).toBeUndefined();

    // EN catalog overview merges legacy Chinese-labeled cloud course group cleanly into built-in EN group
    const legacyCloudAcct = {
      ...BUILTIN_POLICY_GUIDE,
      id: 'cloud-legacy-acct',
      title: '旧散装会计笔记',
      docType: 'course' as const,
      source: 'cloud' as const,
      analysis: {
        ...BUILTIN_POLICY_GUIDE.analysis,
        docType: 'course' as const,
        catalogSection: 'course' as const,
        catalogGroup: '会计学原理',
        domainLabel: '学科课程 · 会计学原理',
        policy: undefined,
      },
    };
    const enTree = buildCatalogTreeOverview([legacyCloudAcct], 'en');
    const courseSec = enTree.sections.find((s) => s.meta.id === 'course')!;
    const acctGroups = courseSec.groups.filter(
      (g) => g.name === 'Principles of Accounting' || g.name === '会计学原理'
    );
    expect(acctGroups).toEqual([{ name: 'Principles of Accounting', count: 2 }]);
  });
});
