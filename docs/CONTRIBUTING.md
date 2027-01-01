# Contributing to FinDeck

Thank you for helping improve **FinDeck**! This guide covers repository invariants, adding curriculum content or quantitative kernels, and running every verification gate before submitting a pull request.

---

## Architectural Invariants (Read First)

To keep FinDeck lightweight, deterministic, and portable to WeChat Mini Programs:

1. **Zero DOM / BOM in Core & Data**: `src/core/**` and `src/data/**` must **never** reference `window`, `document`, `HTMLElement`, `localStorage`, or CSS APIs.
2. **Plain Text Flashcard Answers**: `Flashcard.aZh` and `Flashcard.aEn` must contain plain text only (`\n` allowed; **zero HTML tags**).
3. **Referential Integrity**: Every `Flashcard.kpId` and `QuizQuestion.kpId` must point to an existing `KnowledgePoint.id`. Each module (`m1`–`m6`) should maintain balanced coverage (`>= 4` flashcards and `>= 4` quizzes).
4. **Zero External Runtime Dependencies & Zero CDNs**: All math, SM-2 scheduling, UI rendering, and SVG charts run locally with zero third-party runtime packages or external font/script CDNs.
5. **Typed Boundary Guards**: All functions in `src/core/finance.ts` must validate non-finite (`NaN`, `Infinity`) and domain-invalid inputs and return `{ ok: false, error }` rather than throwing or propagating `NaN`.

---

## Adding Curriculum Content

Curriculum data lives in `src/data/`:

- **Modules & Spine**: `src/data/modules.ts`
- **Knowledge Points**: `src/data/knowledgePoints.ts`
- **SM-2 Flashcards**: `src/data/flashcards.ts`
- **Diagnostic MCQs**: `src/data/quizzes.ts`

When adding a new Knowledge Point, Flashcard, or Quiz Question:
1. Author both Simplified Chinese (`*Zh`) and English (`*En`) fields completely—no placeholders (`TODO`, `TBD`).
2. For MCQs, include `trapNotesZh` / `trapNotesEn` explaining *why* common distractors mislead candidates.
3. Run `npx vitest run`—`tests/unit/curriculum.test.ts` automatically validates schema structure, foreign keys, module balance, and HTML-free flashcard answers.

---

## Adding or Extending Quantitative Kernels

1. Define input/output TypeScript interfaces and pure calculation functions in `src/core/finance.ts` returning `FinanceResult<T>`.
2. Add comprehensive boundary and mathematical invariant tests in `tests/unit/finance.test.ts` (e.g., Put-Call Parity identity, `T = 0` intrinsic boundary, `σ <= 0` error guard, `NaN` rejection, `MM` margin-call replenishment back to `IM`).
3. Wire the presentation panel in `src/ui/views/ToolsView.ts` (and optional SVG visualization in `src/ui/svgCharts.ts`) using safe DOM text updates (`textContent` / `escapeHtml`).

---

## Pre-PR Verification Checklist

Run all five checks from the repository root (`findeck/`):

```bash
# 1. Strict TypeScript check
npm run typecheck          # or: npx tsc --noEmit

# 2. Unit & curriculum integrity tests
npm test                   # or: npx vitest run

# 3. Production Vite build
npm run build

# 4. Static public-repo compliance & leak scan
npm run check:compliance   # or: node scripts/check-compliance.mjs

# 5. Headless Chromium/Edge Mobile 13-Invariant Layout Gate (360/390/640/768px)
npm run verify:mobile      # or: node scripts/mobile-layout-audit.mjs

# 6. Full Headless Chromium/Edge Desktop + Mobile E2E & Visual Smoke Suite
npm run verify:browser     # or: node scripts/verify-browser.mjs
```

All checks must pass with zero errors before opening a PR:
- [ ] `npx tsc --noEmit` exits `0`
- [ ] `npx vitest run` passes `100%` of test suites
- [ ] `npm run build` succeeds cleanly
- [ ] `node scripts/check-compliance.mjs` reports zero findings
- [ ] `npm run verify:mobile` passes all 13 mobile layout invariants at `360x780`, `390x844`, `640x360` & `768x1024` (zero placeholder truncation, zero banner collisions, zero orphan wraps, zero squished pills/headers/breadcrumbs, zero desktop shortcut clutter, zero internal button text clipping, valid touch target minimums)
- [ ] `node scripts/verify-browser.mjs` passes Desktop (`1440x900`) & Mobile (`390x844` / `360x780` / `640x360` / `768x1024`) checks across Light & Dark themes with zero console/runtime errors and zero horizontal overflow
- [ ] Public docs and UI remain free of institution-specific names, personal PII, secrets, or external CDNs

---

## License & Contributor Grant

FinDeck is distributed publicly under the [PolyForm Noncommercial License 1.0.0](../LICENSE) (see [NOTICE](../NOTICE)).

By submitting a pull request or contribution to this repository, you represent that it is your original work (or that you hold full legal authority to submit it without infringing employer or third-party rights) and grant the repository maintainer (`QWERTY-1213`) a perpetual, worldwide, non-exclusive, royalty-free, irrevocable, sublicensable copyright and patent license to use, modify, redistribute, and relicense your contribution under both the repository's public license and any separate private or commercial licenses. Do not submit third-party proprietary or incompatibly licensed materials. If you do not wish to grant these rights, please do not submit a pull request.
