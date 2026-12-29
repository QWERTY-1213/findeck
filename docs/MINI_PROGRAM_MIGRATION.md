# WeChat Mini Program Migration Guide

FinDeck is architected using a **Hexagonal (Core / Port / Adapter)** pattern specifically so the entire domain engine (`src/core/`) and bilingual curriculum (`src/data/`) can be embedded inside a **WeChat Mini Program** (native TypeScript Mini Program or Taro 3/4) with **zero business-logic rewrites**.

---

## 1. Why FinDeck Ports Directly

| Layer | Directory | Browser Dependencies | Mini Program Compatibility |
| :--- | :--- | :--- | :--- |
| **Domain Kernels** | `src/core/` (`sm2.ts`, `finance.ts`, `quiz.ts`, `search.ts`, `progress.ts`) | **None** | 100% Drop-in |
| **Curriculum Data** | `src/data/` (`types.ts`, `modules.ts`, `knowledgePoints.ts`, `flashcards.ts`, `quizzes.ts`) | **None** | 100% Drop-in |
| **Platform Ports** | `src/adapters/` (`storage.ts`, `sync.ts`) | Interface only | Implement `MiniProgramStorageAdapter` |
| **Web Presentation** | `src/ui/`, `src/styles/` | `window`, `document`, DOM | Replace with WXML/WXSS or Taro JSX |

Every formula calculator, SM-2 scheduler transition, quiz grader, search ranker, and JSON v1→v2 progress migrator operates purely on TypeScript objects and `StorageAdapter`.

---

## 2. Step 1: Implement `MiniProgramStorageAdapter`

Create `src/adapters/mpStorage.ts` inside your Mini Program (or Taro) project implementing FinDeck's `StorageAdapter` interface from `src/data/types.ts`:

```ts
import type { StorageAdapter } from '../data/types';

declare const wx: {
  getStorageSync(key: string): unknown;
  setStorageSync(key: string, data: unknown): void;
  removeStorageSync(key: string): void;
};

/**
 * Native WeChat Mini Program StorageAdapter backed by synchronous wx storage.
 * Note: WeChat enforces a 1 MB per-key limit and 10 MB total local storage quota;
 * FinDeck's UserProgressState typically occupies < 15 KB.
 */
export class MiniProgramStorageAdapter implements StorageAdapter {
  getItem(key: string): string | null {
    try {
      const value = wx.getStorageSync(key);
      if (typeof value === 'string') {
        return value.length > 0 ? value : null;
      }
      if (value !== undefined && value !== null && value !== '') {
        return JSON.stringify(value);
      }
      return null;
    } catch {
      return null;
    }
  }

  setItem(key: string, value: string): boolean {
    try {
      wx.setStorageSync(key, value);
      return true;
    } catch {
      return false;
    }
  }

  removeItem(key: string): void {
    try {
      wx.removeStorageSync(key);
    } catch {
      // Ignore cleanup errors on constrained devices
    }
  }
}
```

### Taro Alternative (`@tarojs/taro`)

If using Taro, swap `wx.*` with `Taro.*`:

```ts
import Taro from '@tarojs/taro';
import type { StorageAdapter } from '../data/types';

export class TaroStorageAdapter implements StorageAdapter {
  getItem(key: string): string | null {
    try {
      const raw = Taro.getStorageSync(key);
      return typeof raw === 'string' && raw.length > 0 ? raw : null;
    } catch {
      return null;
    }
  }

  setItem(key: string, value: string): boolean {
    try {
      Taro.setStorageSync(key, value);
      return true;
    } catch {
      return false;
    }
  }

  removeItem(key: string): void {
    try {
      Taro.removeStorageSync(key);
    } catch {
      // No-op
    }
  }
}
```

---

## 3. Step 2: Wire Core Engines in Mini Program Pages

Import `src/core/` and `src/data/` directly into your Mini Program store or page lifecycle:

```ts
import {
  STORAGE_KEY,
  parseAndMigrateProgress,
} from '../core/progress';
import {
  buildSessionQueue,
  createInitialCardState,
  previewIntervals,
  rateCard,
} from '../core/sm2';
import { calcBsmOption } from '../core/finance';
import { gradeQuizAnswer, computeQuizAnalytics } from '../core/quiz';
import { searchCurriculum } from '../core/search';
import { FLASHCARDS } from '../data/flashcards';
import { KNOWLEDGE_POINTS } from '../data/knowledgePoints';
import { QUIZZES } from '../data/quizzes';
import { MiniProgramStorageAdapter } from '../adapters/mpStorage';

const storage = new MiniProgramStorageAdapter();

// 1. Load & validate persisted progress
let progress = parseAndMigrateProgress(storage.getItem(STORAGE_KEY));

// 2. Build today's SM-2 queue
const queue = buildSessionQueue(FLASHCARDS, progress.cards, 'all', 'due');

// 3. Rate a card & persist
function onRateCard(cardId: string, rating: 'again' | 'hard' | 'good' | 'easy') {
  const current = progress.cards[cardId] ?? createInitialCardState();
  const nextCard = rateCard(current, rating);
  progress = {
    ...progress,
    cards: { ...progress.cards, [cardId]: nextCard },
    updatedAt: Date.now(),
  };
  storage.setItem(STORAGE_KEY, JSON.stringify(progress));
  return previewIntervals(nextCard);
}

// 4. Run quantitative kernels with zero changes
const bsmResult = calcBsmOption({
  S: 100,
  K: 100,
  rPct: 3.5,
  qPct: 1.0,
  sigmaPct: 22,
  T: 0.5,
});

// 5. Grade MCQ & update wrong-answer book
function onAnswerQuiz(questionId: string, selectedIdx: number) {
  const q = QUIZZES.find((item) => item.id === questionId);
  if (!q) return;
  progress = gradeQuizAnswer(q, selectedIdx, progress);
  storage.setItem(STORAGE_KEY, JSON.stringify(progress));
  return computeQuizAnalytics(QUIZZES, progress.quizAnswers);
}

// 6. Search across all KPs, cards, and quizzes
const hits = searchCurriculum('Put-Call Parity', {
  knowledgePoints: KNOWLEDGE_POINTS,
  flashcards: FLASHCARDS,
  quizzes: QUIZZES,
});
```

---

## 4. Step 3: Adapting SVG Charts & Plain-Text Cards

1. **Flashcard Answers Already WXML-Safe**: `Flashcard.aZh` and `Flashcard.aEn` strictly contain plain text (`\n` line breaks, zero HTML tags), so they bind cleanly into WXML `<text>` nodes without `rich-text` overhead.
2. **Chart Data Reuse**: `calcBsmOption()` returns `curve: BsmCurvePoint[]` (21 sampled spot/intrinsic/BSM points) and `calcMarginPath()` returns `rows: MarginDayRow[]`. In a Mini Program, feed those exact arrays into a `<canvas type="2d">` renderer or an SVG-to-data-URI `<image>` component.
3. **Optional Cloud Sync (`SyncRepository`)**: Implement `src/adapters/sync.ts`'s `SyncRepository` interface using `wx.cloud.database()` or `wx.request` to sync `UserProgressState` across devices while keeping `MiniProgramStorageAdapter` as the offline-first cache.

---

## 5. Step 4: Verify Adapter Behavior in Vitest

Before building in WeChat DevTools, unit-test `MiniProgramStorageAdapter` inside `tests/unit/` by stubbing `globalThis.wx` in Node/Vitest to confirm quota failures, missing keys, and legacy JSON parsing behave identically to `WebLocalStorageAdapter`.


---

## 6. Reusing Polymorphic Document Packs, Policy Checklists & Cloud Materials

Because `src/core/documentPack.ts`, `src/core/fileParsers.ts`, `src/core/materialsAnalyzer.ts`, `src/core/markdown.ts`, and `src/data/builtinPolicyGuide.ts` are **100% DOM-free and ES2015-safe**, and `src/data/materialsTypes.ts` defines the platform-agnostic `MaterialsRepository` port:

- **Polymorphic Engine Drop-In**: Import `parseFinDeckPackJson`, `extractPolicyAnalysis`, `detectDocumentType`, and `BUILTIN_POLICY_GUIDE` directly in Mini Program pages to power both Course review decks and Policy 6-panel lookup (red lines, 10-second If-Then filters, workflow timelines, and checklists).
- **Shared Checklist Persistence**: Policy checklist state persists via the exact same `StorageAdapter` port (`findeck_policy_checklist_v1`), so `MiniProgramStorageAdapter` (`wx.setStorageSync`) persists both SM-2 course mastery and policy preparation checklists seamlessly.
- **Shared Cloud Backend**: The Supabase Edge Function (`cloud/supabase/functions/findeck-materials/index.ts`) works identically from a WeChat Mini Program via `wx.request` (`GET /materials` with `x-passcode`) and `wx.downloadFile` + `wx.openDocument` (native WeChat preview for `.pdf` and `.docx` files!).
- **Swap to WeChat CloudBase Anytime**: Alternatively, implement `MaterialsRepository` against `wx.cloud.database()` and `wx.cloud.uploadFile()` without touching any parsing, pack validation, or analysis code.
