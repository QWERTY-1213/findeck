# FinDeck — System Architecture & Engineering Blueprint

> **Design Philosophy**: Offline-first, zero-backend, strictly typed Hexagonal Core/Adapter architecture delivering a Precision Broadsheet web workbench today and effortless drop-in portability to WeChat Mini Programs tomorrow.

---

## 1. The Core Problem Being Solved

From first principles, mastering bilingual financial markets, derivatives, and risk management (e.g., FRM Part I Book 3, CFA Derivatives, Quantitative Finance courses) suffers from four compounding structural gaps in conventional study tools:

1. **Cognitive Fragmentation**: Traditional PDFs, slide decks, and textbooks separate conceptual taxonomies, mathematical derivations, exam distractor traps, and numerical intuition across disconnected pages. Learners recognize terminology passively but break down under multi-step exam conditions.
2. **Illusion of Competence vs. Active Recall**: Re-reading static notes creates fluency bias. Durable retention requires **SM-2 spaced repetition** tightly coupled with **bidirectional error-to-source linking** (Wrong Quiz Answer → Distractor Trap Analysis → Exact Knowledge Point → Targeted Flashcard).
3. **Symbolic Memorization Without Quantitative Intuition**: Learners memorize formulas (`N*`, `IRP`, `BSM`, `Put-Call Parity`, `CCP Waterfall`) as opaque symbols without seeing how changing convenience yield `y` flips Contango to Backwardation, how `r` and `σ` bend BSM option curvature (`Gamma`/`Vega`), or how daily mark-to-market (`VM`) triggers a `Margin Call` replenishment back to `IM` rather than `MM`.
4. **Deployment & Evolution Friction**: Classroom demonstrations and exam-prep tools must load instantaneously with **zero backend, zero API keys, and 100% offline reliability**, yet the codebase must be architected so the exact same domain math, SM-2 engine, and typed curriculum can be embedded inside a **WeChat Mini Program** (`wx.setStorageSync` / Taro / native WXML) without rewriting business logic.

---

## 2. Core Users & Personas

| Persona | Profile | Primary Context | Jobs-To-Be-Done (JTBD) |
| :--- | :--- | :--- | :--- |
| **P1. Bilingual Finance / FRM / CFA Learner** | Undergraduate/graduate finance students & FRM/CFA candidates | Desktop deep study + mobile commute | Switch smoothly between `中文` / `双语` / `EN Terms`; drill SM-2 cards; catch trap options in MCQs; verify hand calculations in sandboxes; backup/restore progress JSON. |
| **P2. Instructor & Academic Demonstrator** | Course lecturers, TAs, seminar presenters | Lecture hall projector (`>=1280px`) or tablet | Present a clean Precision Broadsheet desktop workbench; demonstrate interactive option payoff/Greek curves, Contango/Backwardation curves, and CCP waterfall mechanics with zero network failure risk. |
| **P3. Open-Source Contributor & Quant Educator** | GitHub developers, curriculum maintainers | Local IDE, PRs, Vitest/CI | Fork/extend typed curriculum data (`src/data/`), verify financial math invariants with unit tests, and build custom derivatives study decks. |
| **P4. Future Mini Program End-User** | Mobile-first self-study learners | WeChat Mini Program (`<480px`) | Consume the exact same flashcards, quizzes, and calculators with native storage persistence (`wx.*`) and optional cloud sync. |

---

## 3. MVP Feature Scope

FinDeck delivers four deeply integrated modules plus cross-cutting workbench capabilities:

1. **Module 1 — Logic Spine & Structured Knowledge Workbench (`notes`)**
   - Interactive **4-Stage Core Spine** (`01 No-Arbitrage Pricing` → `02 Risk Transfer` → `03 Credit Isolation` → `04 Extreme Governance`) with one-click deep linking.
   - **6 Curriculum Modules (`m1`–`m6`) expanded into 12 high-density Knowledge Points (`kp-m1-1` .. `kp-m6-2`)**: bilingual title, `Core Essence` callout, structured comparison matrix, formatted formula block, `Exam Pitfall` warning, bidirectional jumps (`→ Flashcards`, `→ Quiz`), and mastery/bookmark status.
   - Embedded **Interactive SVG Diagrams**:
     - *Commodity Term Structure Curve* (Contango vs Backwardation live slider for convenience yield `y` & storage `u`).
     - *CCP 4-Layer Default Waterfall* (interactive layer inspector showing why `VM` is excluded from the pre-funded default waterfall).
2. **Module 2 — True SM-2 Spaced Repetition Flashcard Engine (`cards`)**
   - **24 comprehensive bilingual flashcards** (`c01`–`c24`, 4 per module `m1`–`m6`), each anchored to an exact `kpId`.
   - True SM-2 scheduling (`easiness >= 1.3`, `intervalDays`, `repetitions`, `lapses`, `dueAt`) with 4 ratings: `Again` (re-queued `+3` cards in active session, resets repetitions), `Hard`, `Good`, `Easy`, displaying live next-interval previews.
   - Module filter (`all` / `m1`–`m6`), queue mode (`Due Today` / `All Cards` / `Unmastered`), keyboard shortcuts (`Space`/`Enter` flip, `1/2/3/4` rate, `←`/`→` navigate), and jump back to source KP.
3. **Module 3 — Interactive Quiz & Wrong-Answer Diagnostic Book (`quiz`)**
   - **24 rigorous bilingual MCQs** (`q01`–`q24`, 4 per module `m1`–`m6`).
   - Module filter + `Wrong Book` filter + per-module accuracy breakdown.
   - Instant grading with **distractor-by-distractor trap analysis** (`trapNotes`), visual option locking, and one-click jump back to exact `kpId` with highlight pulse.
4. **Module 4 — Quantitative Formula Sandboxes & Visualizers (`tools`)**
   - **5 interactive quantitative sandboxes** with explicit boundary/error validation (`T <= 0`, `σ <= 0`, `F·M <= 0`, `NaN`):
     1. **Index Futures Beta Adjustment & Cross-Hedge Sandbox**: `N* = (β* - β)·V_A / (F·M)` + minimum-variance hedge ratio `h* = ρ·(σ_S/σ_F)`.
     2. **FX Interest Rate Parity (IRP) & Covered Interest Arbitrage (CIA) Detector**: Annual vs Continuous compounding, forward points, plus optional market forward quote `F_mkt` to compute exact arbitrage direction & profit in bps.
     3. **Hedge Fund 2-and-20 + High-Water Mark (HWM) Simulator**: Management fee, hard/soft hurdle mode, prior HWM deficit recovery, itemized fee waterfall.
     4. **Black-Scholes-Merton (BSM) European Option Pricer + Full Greeks + Put-Call Parity Arbitrage Detector + Interactive SVG Payoff & Value Curve**: Computes `Call`, `Put`, `Delta`, `Gamma`, `Vega`, `Theta`, `Rho`, parity deviation against `c_mkt`/`p_mkt`, and renders a live 21-point SVG payoff vs BSM curve across `[0.5K, 1.5K]`.
     5. **Futures Margin Call Path Simulator (`IM / MM / VM`) + Interactive SVG Equity Path**: Multi-day settlement scenarios plotting daily equity against `IM` and `MM` lines and computing exact variation deposits required back to `IM`.
5. **Cross-Cutting Workbench Features**
   - **Global Instant Search** (`/`): filters KPs, flashcards, and quizzes in real time with direct jump.
   - **3-Mode Bilingual Switch** (`中文` / `双语` / `EN Terms`), persisted.
   - **Dual-Theme Precision Broadsheet** (`Archival Paper & Ink` Light / `Deep Slate Trading Desk` Dark), persisted.
   - **Responsive Desktop Workbench (`>=960px`) & Mobile App Shell (`<960px`)** + SVG Mastery Ring.
   - **Progress Export / Import (JSON) & Reset**: versioned schema (`schemaVersion: 2`) with strict runtime validation and automatic migration from legacy v1 state.

---

## 4. Explicit Non-Goals (What NOT to Build in v1)

1. **No Custom Backend / Auth / Database**: Eliminates server ops, login friction, latency, and PII exposure. Cloud sync is modeled strictly as an optional `SyncRepository` TypeScript port for v2.
2. **No Runtime LLM / External API Dependency**: Zero external network calls (not even CDN fonts or analytics). Guarantees classroom/offline determinism and zero token cost.
3. **No Heavy SPA Framework or Charting Megabundles**: Avoid Next.js, Redux, Tailwind runtime bloat, or Chart.js/ECharts (>200 KB). Vanilla TypeScript + modular CSS tokens + custom inline SVG delivers `<80 KB` gzipped bundles and full Mini Program core portability.
4. **No Monetization or Institutional Portals in Public Repo**: Public repository and site remain 100% open-source and free for personal study; private institutional deployments are handled separately by the author.
5. **No Social Feeds / Comments / Real-Time Market Tickers**: Out of scope for a deterministic exam & quantitative intuition workbench.
6. **No Compiled Mini Program Build Target (`dist/mp`) in v1**: Instead of maintaining dual WXML/Taro build pipelines prematurely, enforce strict DOM-free isolation in `src/core/`, `src/data/`, and `src/adapters/` plus a dedicated migration blueprint (`docs/MINI_PROGRAM_MIGRATION.md`).

---

## 5. Technical & Product Risks + Engineering Mitigations

| Risk | Severity | Exact Engineering Mitigation |
| :--- | :--- | :--- |
| **`localStorage` corruption, private-mode quota failure, or v1→v2 schema drift** | High | Wrap all reads/writes in `SafeStorage` / `WebLocalStorageAdapter`; version state with `schemaVersion: 2`; validate every parsed field via `parseAndMigrateProgress()` with automatic v1 migration and safe default fallback; provide JSON Export/Import backup. |
| **Floating-point & domain boundary errors (`T=0`, `σ<=0`, `F*M=0`, `NaN`, `Infinity`)** | High | Pure guards in `src/core/finance.ts` returning typed `{ ok: true, data } \| { ok: false, error }`; `T=0` in BSM evaluates exact intrinsic value `max(S-K, 0)` / `max(K-S, 0)`; normal CDF `Φ(x)` uses Abramowitz-Stegun (`|err| < 7.5e-8`); explicit division-by-zero guards in `N*` and `IRP`. |
| **XSS or DOM injection from search/import/template strings** | High | Never pass unescaped user input (`searchQuery`, imported JSON, calculator strings) to `innerHTML`; build dynamic text via `textContent` or strict `escapeHtml()`; zero inline `onclick` attributes. |
| **Mobile viewport horizontal overflow, `100dvh` jump, bottom-nav occlusion** | Medium | Use `min-height: 100dvh`, `padding-bottom: calc(88px + env(safe-area-inset-bottom))`, `min-width: 0` on CSS grid children, responsive SVG `viewBox` (`width: 100%; height: auto`), and automated headless browser assertions (`scrollWidth <= innerWidth`). |
| **SM-2 queue deadlocks (empty due list, rating boundary, filter mutation mid-session)** | Medium | Deterministic state transitions in `src/core/sm2.ts`; clamp `easiness >= 1.3`; handle empty queue with completion screen & "Review All" CTA; unit-test every rating path. |
| **Offline / restricted-network font & SVG failure** | Medium | Zero external CDNs; curated system CJK + serif + monospace stacks; 100% inline SVG icons and charts. |
| **Accidental secret, PII, or compliance leaks in OSS commits** | Critical | Dedicated `scripts/check-compliance.mjs` gate checking generic OSS hygiene rules (secrets/keys, private keys, emails/phones, local paths, external CDNs) plus runtime-only `FINDECK_COMPLIANCE_BLOCKLIST` / `FINDECK_COMPLIANCE_BLOCKLIST_FILE` support. |

---

## 6. System Decomposition

### 6.1 Hexagonal / Core-Adapter Directory Architecture

```text
findeck/
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
├── vitest.config.ts
├── LICENSE                          # MIT
├── README.md                        # Bilingual OSS showcase + setup + license boundary
├── docs/
│   ├── ARCHITECTURE.md              # This document
│   ├── MINI_PROGRAM_MIGRATION.md    # WeChat Mini Program / Taro adapter guide
│   └── CONTRIBUTING.md
├── scripts/
│   ├── check-compliance.mjs         # Automated OSS hygiene & leak scanner
│   └── verify-browser.mjs           # Headless Chromium/Edge desktop + mobile E2E check
├── src/
│   ├── core/                        # 100% DOM-FREE pure TypeScript domain kernels
│   │   ├── sm2.ts                   # True SM-2 scheduler + session queue engine
│   │   ├── finance.ts               # Beta hedge, IRP/CIA, 2-and-20 HWM, BSM + Greeks + Parity, Margin Path
│   │   ├── quiz.ts                  # Grading, wrong-book, per-module analytics
│   │   ├── search.ts                # Unified search across KPs, flashcards, quizzes
│   │   └── progress.ts              # Schema v2 validator, v1 migrator, JSON export/import
│   ├── data/                        # Typed bilingual curriculum repository (0 DOM refs)
│   │   ├── types.ts                 # Shared domain types
│   │   ├── modules.ts               # 6 module definitions + 4-stage macro spine
│   │   ├── knowledgePoints.ts       # 12 structured KPs (m1-m6)
│   │   ├── flashcards.ts            # 24 SM-2 flashcards (c01-c24)
│   │   └── quizzes.ts               # 24 MCQs with distractor trap notes (q01-q24)
│   ├── adapters/                    # Platform I/O ports & implementations
│   │   ├── storage.ts               # StorageAdapter + WebLocalStorageAdapter + MemoryStorageAdapter
│   │   └── sync.ts                  # Future v2 SyncRepository port (NoopSyncRepository in v1)
│   ├── ui/                          # Web presentation layer (only layer touching window/document)
│   │   ├── dom.ts                   # Safe DOM helpers, escapeHtml, pulse highlight
│   │   ├── store.ts                 # Reactive UI store backed by core + StorageAdapter
│   │   ├── svgCharts.ts             # Pure SVG generators: MasteryRing, TermStructure, Waterfall, BsmPayoff, MarginPath
│   │   ├── views/
│   │   │   ├── NotesView.ts         # Spine + module filter + 12 KPs + embedded diagrams
│   │   │   ├── FlashcardsView.ts    # SM-2 deck + keyboard controls + interval previews
│   │   │   ├── QuizView.ts          # 24 MCQs + wrong-book + module score breakdown
│   │   │   └── ToolsView.ts         # 5 quantitative sandboxes + JSON backup footer
│   │   └── App.ts                   # Desktop Workbench + Mobile App Shell + Global Search + Theme/Lang toggles
│   ├── styles/
│   │   ├── tokens.css               # Light/Dark editorial broadsheet design tokens
│   │   ├── layout.css               # Responsive Workbench (>=960px) & Mobile Shell (<960px)
│   │   └── components.css           # Cards, tables, SM-2 deck, quiz options, sandboxes, SVG charts
│   └── main.ts                      # Entrypoint wiring WebLocalStorageAdapter -> App
└── tests/
    └── unit/
        ├── sm2.test.ts
        ├── finance.test.ts
        ├── quiz.test.ts
        ├── progress.test.ts
        └── curriculum.test.ts
```

### 6.2 Core TypeScript Contracts & Ports

- **Domain Models (`src/data/types.ts`)**: `KnowledgePoint`, `Flashcard` (plain-text `aZh`/`aEn`), `SM2CardState`, `QuizQuestion`, `UserProgressState` (`schemaVersion: 2`), `StorageAdapter`, and `SyncRepository`.
- **Pure Kernels (`src/core/`)**:
  - `finance.ts`: `calcBetaHedge`, `calcIrp`, `calcHedgeFundFee`, `calcBsmOption`, `calcMarginPath` — every function returns `FinanceResult<T>`.
  - `sm2.ts`: `createInitialCardState`, `rateCard`, `previewIntervals`, `buildSessionQueue`.
  - `quiz.ts`: `gradeQuizAnswer`, `computeQuizAnalytics`.
  - `search.ts`: `searchCurriculum`.
  - `progress.ts`: `createDefaultProgress`, `parseAndMigrateProgress`, `exportProgressJson`, `importProgressJson`.
- **Platform Adapters (`src/adapters/`)**:
  - `WebLocalStorageAdapter` wraps `window.localStorage` safely for browsers.
  - `MemoryStorageAdapter` provides an in-memory map for deterministic unit testing and Mini Program mocks.
  - `NoopSyncRepository` implements `SyncRepository` in v1; v2 can plug in `HttpSyncRepository` (`GET/PUT /v1/progress`, `GET /v1/decks`) or WeChat CloudBase.

### 6.3 SM-2 Transition Equations & Legacy v1 Migration

- **Quality Mapping**: `again -> q=1`, `hard -> q=3`, `good -> q=4`, `easy -> q=5`.
- **Easiness Factor**:
  `ef' = max(1.3, round4(ef + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02))))`
- **Interval & Status Rules**:
  - `again`: `repetitions = 0`, `intervalDays = 0`, `lapses += 1`, `dueAt = now` (remains immediately due and re-queued `+3` in active session), `status = 'learning'`.
  - `hard`: `repetitions = state.repetitions === 0 ? 1 : state.repetitions + 1`, `intervalDays = state.repetitions === 0 ? 1 : (state.repetitions === 1 ? 3 : max(1, round(intervalDays * 1.2)))`, `status = intervalDays >= 6 ? 'mastered' : 'learning'`.
  - `good`: `repetitions += 1`, `intervalDays = repetitions === 1 ? 1 : (repetitions === 2 ? 6 : round(intervalDays * ef'))`, `status = 'mastered'`.
  - `easy`: `repetitions += 1`, `intervalDays = repetitions === 1 ? 4 : (repetitions === 2 ? 10 : round(intervalDays * ef' * 1.3))`, `status = 'mastered'`.
- **Legacy v1 Migration (`frm_bilingual_demo_v1`)**:
  - Valid card IDs (`c01`–`c24`): `mastered` → `{ ef: 2.5, intervalDays: 6, repetitions: 2, status: 'mastered' }`; `hard` → `{ ef: 2.36, intervalDays: 1, repetitions: 1, lapses: 1, status: 'learning' }`.
  - Valid quiz IDs (`q01`–`q24`): integer answers in `0..3` migrate to `quizAnswers`; wrong flags deduplicate into `wrongQuizIds`.

### 6.4 Frontend / Backend Split & Mini Program Portability

- **v1 (Client-First Static App)**: Persists `UserProgressState` via `WebLocalStorageAdapter` under `findeck_progress_v2` (with automatic migration from legacy v1 storage). Zero server required.
- **v2 (Optional Cloud Sync)**: Implement `SyncRepository` with two REST endpoints (`GET /v1/progress`, `PUT /v1/progress` using `updatedAt` / per-card `lastRatedAt` merge) and optional `GET /v1/decks`.
- **Mini Program Portability**: Because `src/core/` and `src/data/` are 100% DOM-free, embedding FinDeck into WeChat Mini Program or Taro requires only a ~20-line `MiniProgramStorageAdapter` wrapping `wx.getStorageSync` / `wx.setStorageSync` / `wx.removeStorageSync`. See [`MINI_PROGRAM_MIGRATION.md`](./MINI_PROGRAM_MIGRATION.md).

---

## 7. Three Implementation Options Evaluated

1. **Option 1 — Fastest Launch (Single-File Enhanced HTML/CSS/JS)**
   Expand a monolithic `.html` file in place with inline JS arrays, CSS media queries, and script tags.
2. **Option 2 — Stable & Extensible (Recommended: Vite + Vanilla TypeScript + Hexagonal Core/Adapter + Vitest + Inline SVG)**
   Pure TypeScript domain kernels (`src/core/`) + typed curriculum (`src/data/`) + platform ports (`src/adapters/`) + Precision Broadsheet Web UI (`src/ui/`, `src/styles/`) + full Vitest unit suite + headless browser smoke verification + tree-shaken `dist/` static build.
3. **Option 3 — Low-Cost Solo Dev (Zero-Bundler Native ESM + JSDoc + `node --test`)**
   Raw `.mjs` ES modules loaded via `<script type="module">` with JSDoc annotations and `node:test`, skipping bundlers.

---

## 8. Option Comparison & Recommended Solution

| Dimension | Option 1: Single HTML | Option 2: Vite + TS Core/Adapter | Option 3: Native ESM + JSDoc |
| :--- | :--- | :--- | :--- |
| **Pros** | Zero build config; opens via `file://`. | Strict TypeScript contracts; 100% pure-TS core reusable in Mini Programs; Vitest coverage on all math & SM-2 edges; `<80 KB` gz bundle; OSS-grade repo structure. | No bundler setup; zero `npm` build step; simple mental model. |
| **Cons** | 3,000+ line monolith; hard to unit-test; impossible to share cleanly with Mini Program; poor contributor ergonomics. | Requires Node/npm install & `vite build` for production bundle. | Weak compile-time safety (JSDoc only); no CSS bundling/minification; `file://` CORS blocks ES module imports without a local server anyway. |
| **Dev Cycle** | 1–2 days (steep maintenance debt) | 2–3 days (clean modular velocity) | 2 days |
| **Mini Program Readiness** | Low (DOM-coupled globals) | **Very High** (Drop-in `src/core` + `src/data` + `wx.*` adapter) | Medium (requires TS refactor later) |
| **OSS Showcase Polish** | Low (single-file demo feel) | **Very High** (CI-ready TS + tests + docs + broadsheet UI) | Medium |
| **Best-Fit Scenarios** | One-off throwaway prototype | **Production open-source project, classroom showcase & Mini Program foundation** | Quick internal script |

### Final Decision: **Option 2 (Vite + Vanilla TypeScript + Hexagonal Core/Adapter Architecture)**

Option 2 delivers the exact architectural balance required: zero heavy framework bloat (unlike React/Next.js), compile-time TypeScript & Vitest verification of every financial formula and SM-2 state transition, an editorial Precision Broadsheet interface built for desktop projectors and mobile commuters alike, and immediate drop-in portability to WeChat Mini Programs via `StorageAdapter`.
