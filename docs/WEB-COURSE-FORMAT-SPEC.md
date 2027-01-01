# FinDeck Web Course & Note Publishing Specification

> Permanent format specification for publishing university courses and study materials to the FinDeck web workbench.

## 1. One Course = One Unified Course Workbench Entry (Never Split into Scattered MD Rows)

Any subject course (such as Financial Markets & Derivatives, Principles of Accounting, Basic Principles of Marxism, or any newly uploaded university course) MUST be packaged as **one unified Course Workbench entry** (`kind: 'course'`), NOT uploaded to cloud `materials` as 3–6 separate raw `.md` rows (e.g., separate Notes + Speed Cards + Mock Exam files).

FinDeck supports **two fully isomorphic course channels** sharing the exact same `核心笔记 · 记忆卡 · 实战测验` workbench, SM-2 scheduler, wrong-answer book, and figure-beside-data layout:

| Material Kind | Where It Lives | Hub Representation |
| :--- | :--- | :--- |
| **Core built-in course** (bundled with site) | `src/data/courses/<slug>Meta.ts` + `src/data/courses/<slug>.ts`, registered in `src/data/courses/registry.ts` | Single `课程 / COURSE` row under `学科课程`, with direct `闪卡 (N)` entry and 3–4 workbench tabs |
| **Dynamic uploaded course** (zero-code web upload / paste) | Imported via `+ 导入文档` as `*.findeck.json` (`schema: "findeck-course/v2"`) or direct pasted JSON; stored in Local IndexedDB or Supabase Cloud with 3-tier lossless hydration (L1 inline / L2 rawText / L3 Storage blob) | Identical `课程 / COURSE` row under `学科课程`, with direct `闪卡 (N)` entry, full Notes/Flashcards/Quiz workbench, SM-2 progress persistence & `管理课程包` entry |
| Standalone policy / handbook / notice / single reference attachment | Cloud/Local `materials` (`findeck-pack/v1` + attached original `.md`/`.docx`/`.pdf`/`.pptx`) | Single document row under `学籍教务 / 奖助评优 / 第二课堂 / 通用资料` |

> **AI Conversion Workflow (`3A`)**: Whenever converting web-copied raw study notes into a new FinDeck course, use `docs/COURSE-PACK-PROMPT-TEMPLATE.md` (or click **「复制 AI 转课提示词」** inside `+ 导入文档`) to generate a `findeck-course/v2` JSON pack, optionally pre-check with `npm run validate:pack -- <file>`, and paste or drop directly into FinDeck Web Workbench. Uploading raw `.md` into `学科课程` triggers an automatic guardrail banner prompting conversion.

## 2. Canonical Built-in Course Data Contract

Each built-in course MUST obey the following structure (enforced by `npm run check:courses`):

1. **Metadata (`src/data/courses/<slug>Meta.ts`)**
   - Exactly **6 modules** (`id: 'm1'..'m6'`, distinct short code e.g. `M1..M6` / `A1..A6` / `X1..X6`).
   - Exactly **4 spine nodes** (`step: '01'..'04'`) mapping the course's core logic chain.
2. **Corpus (`src/data/courses/<slug>.ts`, lazy-loaded per course)**
   - **Knowledge Points** (`12–18` KPs, 2–3 per module):
     - Namespaced ID: `kp-<slug>-m<1..6>-<n>` (never collides with another course).
     - Each KP contains: `essenceZh`, comparison matrix (`headersZh` + `rows` with `>= 2` rows and matching column count), optional `formula`, `pitfallZh`, and visual aid (`diagram` or `figure`, covering `>= 50%` of KPs in every new course).
   - **SM-2 Flashcards** (`24–36` cards, 4–6 per module):
     - Namespaced ID: `<slug>-c01`..`<slug>-cNN`, `kpId` pointing to an existing KP in the same `mod`.
     - `aZh` strictly plain text (`\n` allowed; **zero** HTML tags and **zero** Markdown `**` bold markers).
   - **Interactive Quizzes** (`24–40` questions, 4–8 per module):
     - Namespaced ID: `<slug>-q01`..`<slug>-qNN`, `kpId` pointing to an existing KP in the same `mod`.
     - Exactly 4 options (`optsZh`), `ans` in `0..3` with balanced `A/B/C/D` distribution (`maxShare <= 42%`), `expZh` opening with `正确选 X。`, and `trapNotesZh` opening with `排雷：`.
3. **Lightweight Hub Index**
   - Run `npm run gen:course-index` after editing any course corpus so `src/data/courses/courseIndex.generated.ts` stays in sync without bloating the initial Hub JS chunk.

## 3. Figure-Beside-Data ("图随数动") Layout Standard

Charts, curves, balance diagrams, and logic figures MUST NEVER be pushed far off-screen by long input forms, metric grids, or multi-row comparison tables.

- **Desktop (`>= 1024px` in Sandboxes; `>= 1360px` in Notes)**:
  - Mandatory **2-column split**: Data / parameter inputs / comparison table on the left; **sticky live visual dock** (`position: sticky; top: 16px`) on the right, level with the data being edited or read.
- **Mobile & Narrow Viewports (`< 1024px` in Sandboxes; `< 1360px` in Notes)**:
  - Mandatory **Visual-First Sticky Top Dock**: Interactive SVG chart + compact live KPI strip (`Call/Put/Δ/Γ/Vega` or `追保/补缴/权益` or `恒等验证`) sit at the top of the card with `position: sticky` (clamped compact height `<= 200px` / `168px` on phone) + a 1-tap `已固定随数动 / 固定图随数动` toggle, while inputs, sliders, metrics, and tables scroll directly beneath it.
  - Any card hosting a sticky visual (`.kp-card.has-media`, `.tool-card-wide.has-live-visual`) MUST keep `content-visibility: visible; overflow: visible;` (never apply `content-visibility: auto` or `overflow: hidden` on a sticky ancestor).
- **Real-Time Responsiveness**:
  - Key interactive parameters expose synchronized numeric inputs + range sliders; presets update inputs in place without full-view re-render or scroll jumps.

## 4. Mandatory Pre-Publish Verification Gates

Before pushing or deploying any course update to GitHub Pages:

```bash
npm run gen:course-index
npm run check:courses
npm run check:edge-shared
npm run typecheck
npm test
npm run check:compliance
npm run build
npm run verify:browser
```
