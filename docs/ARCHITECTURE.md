# FinDeck v3.2 / v4.0 — System Architecture & Evolution Blueprint

> **Authoritative Source of Truth**: This document (`docs/ARCHITECTURE.md`) is the single authoritative architecture specification for FinDeck. Any implementation prompt or backlog memo (including `docs/REDESIGN_PROMPT.md`) defers to this document whenever a conflict exists.  
> **Architecture Thesis**: Evolve FinDeck from a single-course bilingual derivatives workbench into a **Polymorphic Academic Document Decomposition & Interactive Knowledge Workbench** (`course` · `policy` · `general`) grounded in four first-principles invariants: **Separation of Read/Write & Intelligence**, **Polymorphic Document Model**, **Navigation Hub First**, and **Public Shell vs. Private Content Isolation** — extended in **v3.1** with In-Hub Directory Search & Original-Format Viewing, in **v3.2 (Wave 0)** with **UI Information Decluttering, Sticky Notes TOC & Pure-TS PPT/Word Ingestion**, and in **v4.0 (Waves 1A–3)** with **Cloud Multi-User Sync, Hundred-Document Hybrid Search & Grounded Citation Agent** — while preserving a **100% DOM-free, `DOMParser`-free, browser-global-free, ES2015-compatible pure TypeScript core** for zero-rewrite WeChat Mini Program / Taro portability.

---

## 0. First-Principles Foundation

Before touching code, every architectural boundary in FinDeck v3.0 is derived from four irreducible constraints of university knowledge workflows:

1. **Separation of Read/Write & Intelligence（读写与智能分离）**
   - *Reading and querying* are high-frequency, latency-sensitive, zero-cost, offline-first operations performed by hundreds of students on mobile devices and classroom projectors.
   - *Deep semantic decomposition* (turning a 40-page PDF regulation, scanned syllabus, or slide deck into red-line warnings, If-Then eligibility matrices, workflows, flashcards, and distractor-analyzed quizzes) is a low-frequency, compute-intensive operation best performed once at **ingest time** — either by a local AI Agent producing a deterministic `FinDeck Document Pack` (`.findeck.json` / YAML-frontmatter `.md`), by deterministic zero-cost client parsers, or by an optional author-gated cloud AI endpoint.
   - **Consequence**: Students never pay token costs, never wait for streaming LLM hallucinations during exam crunch or deadline checks, and never expose API keys in the frontend.

2. **Polymorphic Document Model（多态文档模型）**
   - University documents do not share one cognitive geometry:
     - A **Course Deck (`course`)** demands conceptual synthesis, formula intuition, active recall (SM-2), and distractor diagnostics.
     - A **Policy / Handbook (`policy`)** demands zero-ambiguity compliance: *Who does this apply to? What gets me disqualified (Red Lines)? Do I qualify right now (If-Then Decision Matrix)? What are the exact steps, deadlines, and paperwork (Workflow + Checklist)? Which article proves this (Clause Anchor Jump)?*
     - A **General Material (`general`)** demands executive framing, structural outline, glossary, key facts, and original file fidelity.
   - **Consequence**: Hardcoding a single `M1–M6` syllabus taxonomy is an architectural dead end. `docType: 'course' | 'policy' | 'general'` must drive polymorphic analysis, validation, search indexing, and UI rendering on top of one shared `DocumentRecord` / `DocumentPack` envelope.

3. **Navigation Hub First（导航总台优先）**
   - Once a workbench holds multiple disciplines, policy handbooks, local uploads, and passcode-locked private packs, dropping users directly into one course's notes creates blind spots and navigation friction.
   - **Consequence**: The top-level entry must be a **Global Navigation Hub (`Directory Hub`)** that provides domain partitions, a `Document × Sub-Section` direct-jump matrix, a unified cross-library directory tree, live progress indicators, and `/` instant search that lands directly on the exact clause, knowledge point, flashcard, or quiz.

4. **Public Shell vs. Private Content Isolation（公开壳与私有内容隔离）**
   - A source-available public shell (PolyForm Noncommercial 1.0.0 licensed, hosted on GitHub Pages) must remain 100% free for individual learners and noncommercial use, completely free of institution-specific names, proprietary slide decks, internal administrative files, personal PII, or secrets.
   - Private institutional policies, class-restricted handouts, or custom decks live strictly outside the public repo — either in local browser IndexedDB or in an author-deployed Supabase private bucket protected by RLS deny-all, constant-time admin auth, salted+peppered `>= 8`-char passcodes, and atomic per-IP brute-force lockouts.

---

## 1. What Essential Problem Does the v3.0 Upgrade Solve?

Upgrading from a single-course derivatives review tool to a **Multi-Type Academic Document Workbench (`course` + `policy` + `general`) + Agent Ingestion + Global Navigation Hub** solves four structural failures in campus and self-study information delivery:

1. **The "Dead PDF / Wall-of-Text" Failure Across Campus Life**
   Students face two equally painful document traps: dense exam courses (formulas + edge cases) and dense institutional handbooks (academic status, exam deferrals, scholarships, credit transfers, competition procedures). Both are distributed as static 20–80 page PDFs or Word docs where the single critical rule ("missed exam without pre-approval = zero credit and no makeup") is buried on page 19 in Article 15.
2. **Cognitive Mismatch Between Document Types**
   Forcing a policy handbook into flashcards fails (students do not memorize bureaucratic articles with SM-2; they need a **10-second eligibility check**, **red-line alarms**, and a **checkable paperwork list**). Conversely, forcing a quantitative course into a flat outline fails (students need SM-2 active recall, distractor traps, and live mathematical curves). Polymorphic decomposition matches the interaction model to the document's decision task.
3. **The "AI Demo Cost & Hallucination" Trap**
   Calling an LLM on every student page view burns quota, breaks offline/weak-network access, leaks prompts/keys, and risks hallucinating a policy deadline that costs a student a scholarship. Moving intelligence to **Agent-authored, schema-validated `FinDeck Document Packs`** (`.findeck.json` / Frontmatter `.md`) with side-by-side original clause verification turns AI into a deterministic compiler rather than an unpredictable chatbot.
4. **Fragmented Knowledge Discovery**
   Without a global Navigation Hub and cross-library `/` search, every new course or handbook becomes a silo. A unified index lets any learner, teacher, or counselor scan all available domains in 3 seconds and jump directly into a specific red line, decision rule, quantitative sandbox, or original paragraph.

---

## 2. Core Users & Personas

| Persona | Context & Device | Core Jobs-To-Be-Done (JTBD) | Success Signal |
| :--- | :--- | :--- | :--- |
| **P1. University Student (Daily Study & Regulation Lookup)** | Mobile (`390×844` WeChat / Safari / Chrome) & Desktop library study | Drill course KPs/SM-2/quizzes before exams; check in 10 seconds whether they qualify for a scholarship, makeup exam, or major transfer; tick off required application documents; search `/` across all courses and rules at once. | Finds exact rule + proves it against original clause in `< 15s`; zero mobile overflow or login barrier. |
| **P2. Educator / Counselor / Demo Presenter** | Desktop projector (`>=1280px`) or tablet in meetings & classrooms | Demonstrate how static course slides and student handbooks transform into interactive visual workbenches; upload a `.docx`/`.pdf` or Agent `.findeck.json` pack live; switch Light/Dark themes and `中文/双语/EN` cleanly; keep internal materials locked behind an 8+ char passcode. | Zero network crash during live demo; immediate broadsheet credibility; clear separation of public demo vs. private docs. |
| **P3. Community Contributor & AI-Agent Power User** | GitHub / Local IDE + AI Agent (`pdf2md`, Gemini, Claude, etc.) | Feed local PDFs/handbooks to an AI Agent using `docs/AGENT_INGEST_SPEC.md`, generate a `.findeck.json` pack, drop it into FinDeck with optional original PDF attachment, or fork the zero-dependency hexagonal codebase for noncommercial study hubs. | Passes `typecheck`, `vitest`, `check:compliance`, and strict pack schema validation on first try. |
| **P4. Future WeChat Mini Program / Taro User** | WeChat Mini Program (`<480px`, restricted JS runtime, 1 MB/key storage) | Reuse the exact same SM-2 scheduler, quantitative kernels, polymorphic analyzers, pack validator, policy checklist state, and unified search engine natively inside WeChat without rewriting business logic. | `src/core/` & `src/data/` import directly with 0 DOM/BOM errors and ES2015 syntax compatibility. |

---

## 3. MVP Core Capabilities & Module Scope

The v3.0 production MVP comprises six cohesive subsystems:

1. **Global Navigation Hub & Breadcrumb Shell (`HubView` + `FinDeckApp`)**
   - Default landing view (`hub`) placed first in desktop sidebar and mobile bottom navigation, paired with a persistent top breadcrumb bar on all sub-views for one-tap return.
   - **Multi-Dimensional Domain Partitions**: `All`, `Courses (学科复习)`, `Policies (规章制度与办事指南)`, `General (通用资料)`, `Private Passcode Zone (口令私密专区)` with live counts, mastery metrics, and checklist progress.
   - **Document × Sub-Section Direct-Jump Matrix**: Every document card displays type/format/source/visibility badges, summary preview, and direct-jump buttons to its exact analytical sections (`知识精讲 / SM-2 / 测验 / 沙盒` for courses; `核心红线 / 条件判定树 / 流程清单 / FAQ / 原文条款` for policies).
   - **Cross-Library Unified Directory Tree & Instant Search (`/`)**: Indexes built-in course KPs/flashcards/quizzes, flagship policy red lines/rules/FAQs/clauses, and all local/cloud documents with deep anchor highlighting.
2. **Polymorphic Document Decomposition Engine (`src/core/documentPack.ts`, `src/core/materialsAnalyzer.ts`)**
   - Supports three first-class `docType` profiles:
     - `course`: Retains the full flagship Bilingual Financial Markets & Derivatives workbench (4-stage spine, 6 modules / 12 KPs + interactive SVGs, 24 SM-2 flashcards, 24 diagnostic MCQs with distractor trap analysis, 5 boundary-guarded quantitative sandboxes) AND supports importing new `course` packs (with custom takeaways, formulas, flashcards, and interactive MCQs).
     - `policy`: Renders 6 specialized sections — ① Scope & Eligibility, ② Red Lines & Mandatory Rules (`must-not` / `must`), ③ Interactive 10-Second Condition Decision Matrix (`If-Then` filterable by scenario, eligibility, and keyword), ④ Step-by-Step Procedure Timeline + Persistent Interactive Checklist, ⑤ Practical FAQ with Counter-Intuitive Trap Warnings, ⑥ Dual-Pane Original Clause Reader with one-click `clauseAnchor` scroll + pulse highlight.
     - `general`: Executive summary, clickable outline, key takeaways, extracted formulas/metrics, bilingual glossary, flip-to-test flashcard drafts, and original preview/download.
3. **Dual Flagship Built-In Showcases (Zero Setup, Zero Institution Leakage)**
   - **Flagship `course`**: Bilingual Financial Markets, Derivatives & Risk Management (`m1`–`m6`, 12 KPs, 24 SM-2 cards, 24 MCQs, 5 quantitative sandboxes).
   - **Flagship `policy`**: 100% generic, institution-free *University Academic Status & Scholarship Policy Handbook* (`大学生学籍管理与评奖评优通用规章指南`) featuring 6 red lines, 8 If-Then decision rules, 5 workflow steps, 6 checkable preparation items, 6 practical FAQs, and 12 core anchored original articles (spanning Articles 1–22 across 5 chapters).
4. **Dual-Channel Ingestion & Agent Collaboration Pipeline**
   - **Channel A — Agent Document Pack (`.findeck.json` & YAML-Frontmatter `.md`)**: Schema-validated import with prototype-pollution rejection, field caps, optional original file attachment (`.pdf`/`.docx`/`.md`/`.html`/`.txt`), downloadable `.findeck.json` template, and full prompt specification in `docs/AGENT_INGEST_SPEC.md`.
   - **Channel B — Direct Raw File Upload (`.md` / `.pdf` / `.docx` / `.html` / `.txt`, `<= 15 MB`)**: Zero-cost deterministic client parsing + automatic `docType` classification + editable draft preview before publish.
   - **Optional Author-Only Cloud AI Assist (`POST /materials/analyze-ai`)**: Strictly gated by `x-admin-token` + rate-limiting inside Supabase Edge Function; gracefully falls back to deterministic local parsing when no server AI key is configured.
5. **Security-Hardened Dual-Pane Reader & Storage Layer**
   - Local offline IndexedDB (`LocalIndexedDBMaterialsAdapter`) + deterministic `MemoryMaterialsAdapter` + optional Supabase Free Tier (`SupabaseMaterialsAdapter` + Edge Function v3).
   - Strict canonical MIME derivation, magic-byte validation, linear-time XSS-safe Markdown renderer, zero-script/zero-network `sandbox=""` HTML CSP preview, and iOS/WeChat PDF fallback controls.
6. **Precision Broadsheet Dual-Theme UI (`tokens.css` / `layout.css` / `components.css`)**
   - Warm Archival Paper (Light) and Deep Slate Trading Desk (Dark), zero external CDN fonts, zero horizontal overflow across Desktop (`1440×900`) and Mobile (`390×844`).

---

## 4. Explicit Non-Goals (What NOT to Build Now)

| Excluded Feature | Why Building It Now Hurts the Product |
| :--- | :--- |
| **Public Unauthenticated "Ask AI" Chatbot on Every Page** | Invites instant quota exhaustion/DDoS, introduces non-deterministic policy hallucinations (high liability for student deadlines), requires mandatory server billing, and breaks offline classroom demos. |
| **Multi-Tenant User Accounts, OAuth, Roles & RBAC Dashboard** | Massive auth/session maintenance overhead and GDPR/PII compliance liability for individual learners who only need instant read access or a simple passcode for private class materials. |
| **Heavy Frontend Frameworks / Rich Text WYSIWYG / PDF.js Mega-Bundles** | Bloats bundle size from `<100 KB` gzipped to `>1.5 MB`, degrades mobile cold start on campus networks, and destroys clean Hexagonal isolation needed for WeChat Mini Program porting. |
| **In-Browser OCR / Tesseract.wasm for Scanned PDFs** | Downloads 15–30 MB WASM + CJK language weights on mobile data, freezes low-end phones, and delivers inferior accuracy compared to local Agent preprocessing (`pdf2md` / multimodal LLM → `.findeck.json`). |
| **Real-Time Collaborative Editing, Comments, or Social Feeds** | Distracts from authoritative curriculum/policy reference fidelity, requires moderation/anti-spam infrastructure, and forces persistent WebSocket servers. |
| **Commercial Paywalls, License Servers, or Institution-Specific Branding in Public Repo** | Violates the public noncommercial free-for-individuals boundary; commercial licensing and institutional customization belong strictly in private deployments outside the public repository. |

---

## 5. Comprehensive Technical, Security & UX Risk Matrix

| Risk Domain | Threat / Failure Mode | Severity | Concrete Engineering Mitigation |
| :--- | :--- | :--- | :--- |
| **Multi-Format Parsing XSS & Script Execution** | Malicious `<script>`, `javascript:`, SVG event handlers, or active HTML uploaded as `.md`, `.html`, or `.findeck.json` executes on the GitHub Pages or Supabase origin. | **Critical** | Pure-TS `renderSafeMarkdown()` escapes all raw HTML and whitelists only `http(s):` / `#anchor` hrefs; HTML previews render strictly inside `<iframe sandbox="" referrerpolicy="no-referrer">` with injected `CSP: default-src 'none'; style-src 'unsafe-inline'; img-src data:;`; cloud `/file` serves HTML as `text/plain` + `Content-Disposition: attachment` + `CSP: default-src 'none'; sandbox`; downloads force `application/octet-stream`. |
| **DOCX / PDF Decompression & Zip-Bomb DoS** | Crafted `.docx` (ZIP) or `.pdf` (`/FlateDecode`) expands 50 KB into 2 GB, crashing browser tab or draining Edge Function memory; ZIP64 sentinels or regex ReDoS freeze UI thread. | **Critical** | Hard `15 MB` upload cap + `20 MB` `MAX_DECOMPRESSED_BYTES` streaming cap enforced inside `inflate` and ZIP Central Directory header checks; ZIP64 sentinels rejected cleanly; linear-time HTML comment/tag strippers (zero catastrophic backtracking); PDF object stream lookback bounded to `480` bytes & max `160` content streams. |
| **Prototype Pollution via `.findeck.json` or Progress Import** | Crafted JSON containing `__proto__`, `constructor`, or `prototype` keys pollutes `Object.prototype` during pack ingestion or backup restore. | **High** | Explicit `FORBIDDEN_KEYS` guards in both `src/core/documentPack.ts` and `src/core/progress.ts`; strict allowlist reconstruction of every nested object (never `Object.assign` untrusted JSON onto prototypes). |
| **Cloud AI Endpoint Quota Drain & API Key Leakage** | Attackers discover `/materials/analyze-ai` and drain author's LLM budget, or client bundle leaks API keys, or SSRF targets internal metadata IPs via config URL. | **Critical** | `POST /materials/analyze-ai` requires constant-time verified `FINDECK_ADMIN_SECRET` (`x-admin-token`) + atomic Postgres quota RPC (`findeck_consume_rate_limit`) enforced both per-IP and globally (fail-closed on DB error); LLM keys exist **only** in Supabase Server Secrets (`FINDECK_AI_API_KEY`, never `VITE_*`); server validates HTTPS public hostnames, disables redirects (`redirect: 'error'`), caps input (`24,000` chars) & upstream stream response (`256 KB`), and returns graceful `{ aiAvailable: false, fallback: true }` when unconfigured. |
| **Private Policy / Handout Unauthorized Leakage & Brute-Force** | Weak 4-digit passcodes guessed via automated script; direct Supabase REST/Storage URL bypasses Edge Function; stale `adminToken` leaked via `localStorage` or unverified URL. | **Critical** | Private Storage bucket (`public = false`) + forced Postgres RLS deny-all (drops any stale policies + `REVOKE ALL` from `anon`/`authenticated`); `>= 8`-char passcodes hashed with PBKDF2-SHA256 (`100,000` iterations, random 16B salt + required server pepper, fail-closed if unconfigured); atomic Postgres RPC locks offending IPs for 15 min after 10 failures; `adminToken` and `activePasscode` stay strictly in volatile JS memory and neither is sent during initial unverified URL probe. |
| **Mobile Performance & Large Payload Jank** | Fetching 50 documents with full `120 KB` raw text on mobile cellular stalls rendering; >2 MB inline HTML iframe freezes WebView; unbounded blob URLs leak memory. | **High** | Cloud list `GET /materials?limit=50` omits `raw_text` and hydrates on demand via `GET /materials/:id`; inline HTML preview capped at `2 MB`; monotonic sequence guards (`refreshSeq`, `previewSeq`, `detailSeq`) cancel stale async renders; `URL.revokeObjectURL()` runs on view switch and `dispose()`. |
| **iOS Safari & WeChat WebView Compatibility** | Inline PDF `<iframe>` shows only page 1 on iOS Safari; `window.open()` after `await` gets popup-blocked; `100dvh` toolbar resize causes bottom-nav overlap; older WebViews lack ES2018 lookbehind/Unicode property regexes. | **Medium** | Synchronous `<a target="_blank" rel="noopener noreferrer">` fullscreen PDF link + explicit Download CTA + iOS/WeChat notice; `padding-bottom: calc(88px + env(safe-area-inset-bottom))`; `src/core/` & `src/data/` strictly avoid ES2018 regex lookbehind (`(?<=)`) and `\p{}` escapes. |
| **Mini Program Portability Drift** | A contributor accidentally references `window`, `document`, `HTMLElement`, or `localStorage` inside `src/core/` or `src/data/`. | **Medium** | Automated Vitest portability invariant (`tests/integration/acceptance.test.ts`) statically scans every file under `src/core/`, `src/data/`, and `src/adapters/sync.ts` and fails CI on any browser-global reference. |

---

## 6. System Decomposition & Interface Architecture

### 6.1 Hexagonal Architecture Diagram

```mermaid
flowchart TB
  subgraph Ingestion["Intelligence & Authoring Producers (Write-Time)"]
    AGENT["Local AI Agent (pdf2md / LLM)<br/>Outputs .findeck.json or YAML .md"]
    RAW["Direct File Upload<br/>.md · .pdf · .docx · .html · .txt"]
    CLOUDAI["Optional Cloud AI Endpoint<br/>POST /materials/analyze-ai (Admin-Only)"]
  end

  subgraph Core["100% Pure TypeScript Core (0 DOM · 0 BOM · ES2015-Safe)"]
    DATA["src/data/<br/>types · materialsTypes · modules · knowledgePoints<br/>flashcards · quizzes · builtinPolicyGuide"]
    PACK["src/core/documentPack.ts<br/>Pack Schema Validator · Frontmatter Parser · Policy Extractor"]
    PARSERS["src/core/fileParsers.ts · markdown.ts · materialsAnalyzer.ts<br/>Zip/PDF/HTML/MD Hardened Parsers · DocType Classifier"]
    ENGINES["src/core/sm2.ts · finance.ts · quiz.ts · search.ts · progress.ts<br/>SM-2 · 5 Quant Kernels · Cross-Library Search · Schema v2"]
  end

  subgraph Ports["Platform Adapters (src/adapters/)"]
    STORAGE["StorageAdapter<br/>WebLocalStorage · Memory · Future wx.setStorageSync"]
    MATREPO["MaterialsRepository<br/>LocalIndexedDB · Memory · SupabaseMaterialsAdapter"]
    INFLATE["InflateFn<br/>DecompressionStream (Web) · zlib (Node) · Mini Program"]
  end

  subgraph WebUI["Precision Broadsheet Web UI (src/ui/ + src/styles/)"]
    HUB["HubView (Navigation Hub)<br/>Domain Partitions · File×Section Matrix · Unified Tree"]
    COURSEUI["Course Workbench<br/>NotesView · FlashcardsView · QuizView · ToolsView"]
    DOCUI["Polymorphic Document Reader (MaterialsView)<br/>Policy 6-Panel Engine · Course Pack Quizzes · Dual-Pane Split"]
    SHELL["FinDeckApp Shell<br/>Sidebar · Top Breadcrumbs · Global Search (/) · Dual Theme"]
  end

  subgraph Cloud["Optional Supabase Free Tier (cloud/supabase/)"]
    EDGE["Edge Function: findeck-materials v3<br/>Admin Auth · Salted Passcodes · Atomic Rate-Limit · Optional AI"]
    DB["Postgres (RLS Deny-All)<br/>findeck_materials · findeck_auth_attempts"]
    BUCKET["Private Storage Bucket<br/>findeck-materials (<=15MB, Canonical MIME)"]
  end

  AGENT --> PACK
  RAW --> PARSERS
  PARSERS --> PACK
  CLOUDAI -.-> EDGE

  DATA --> PACK
  DATA --> ENGINES
  PACK --> ENGINES
  ENGINES --> STORAGE
  ENGINES --> MATREPO
  PARSERS --> INFLATE

  STORAGE --> SHELL
  MATREPO --> SHELL
  SHELL --> HUB
  SHELL --> COURSEUI
  SHELL --> DOCUI

  MATREPO -.HTTPS.-> EDGE
  EDGE --> DB
  EDGE --> BUCKET
```

### 6.2 Polymorphic Data Model (`DocumentPack` & `MaterialRecord`)

- **Shared Discriminator**: `DocumentType = 'course' | 'policy' | 'general'`
- **Built-in vs. User Sources**: `source: 'builtin' | 'local' | 'cloud'`
- **Unified `MaterialAnalysis` Envelope**:
  - Common metadata: `docType`, `domainLabel`, `tags`, `summary`, `charCount`, `wordCount`, `estimatedReadMinutes`, `bilingualRatio`, `suggestedModule`, `outline`, `keyPoints`, `formulas`, `pitfalls`, `glossary`, `flashcardDrafts`, `extractionWarning`, `aiEnhanced`.
  - **`policy` Extension (`PolicyAnalysis`)**:
    - `scope`: `{ audience, effectiveDate, issuingBody, summary }`
    - `redLines`: `PolicyRedLine[]` (`severity: 'must-not' | 'must'`, `title`, `detail`, `consequence`, `clauseRef`, `clauseAnchor`)
    - `decisionRules`: `PolicyDecisionRule[]` (`scenario`, `condition`, `outcome`, `eligibilityTag: 'eligible' | 'conditional' | 'ineligible'`, `exceptions`, `clauseRef`, `clauseAnchor`)
    - `procedures`: `PolicyProcedureStep[]` (`step`, `title`, `actor`, `deadline`, `action`, `clauseRef`, `clauseAnchor`)
    - `checklist`: `PolicyChecklistItem[]` (`id`, `label`, `required`, `note`, `clauseRef`)
    - `faqs`: `PolicyFaqItem[]` (`id`, `question`, `answer`, `trapWarning`, `clauseRef`, `clauseAnchor`)
    - `clauses`: `PolicyClauseItem[]` (`id`, `clauseNo`, `chapter`, `title`, `body`)
  - **`course` Extension (`CoursePackQuizItem[]`)**:
    - Enables imported non-finance course packs to deliver interactive MCQs with instant grading and distractor trap notes alongside takeaways, formulas, and flashcards.
- **Canonical Agent Exchange Protocol (`FinDeckDocumentPackV1`, `.findeck.json`)**:
  - Fully specified in [`docs/AGENT_INGEST_SPEC.md`](./AGENT_INGEST_SPEC.md), validated by `parseFinDeckPackJson()` in `src/core/documentPack.ts`.

### 6.3 Frontend Navigation & View Topology

| Tab / Route | View Class | Purpose | Breadcrumb Context |
| :--- | :--- | :--- | :--- |
| `hub` *(Default)* | `HubView` | Global Navigation Hub: domain partitions, `Document × Section` direct-jump matrix, unified cross-library directory tree, Agent pack quick-import. | Root (Hidden) |
| `notes` | `NotesView` | Flagship Course: 4-stage macro spine, 6 modules / 12 KPs, comparison matrices, interactive SVG diagrams. | `总览导航 / 金融市场与金融产品 / 核心笔记` |
| `cards` | `FlashcardsView` | Flagship Course: 24 bilingual SM-2 flashcards with live interval previews and keyboard shortcuts. | `总览导航 / 金融市场与金融产品 / SM-2 闪卡` |
| `quiz` | `QuizView` | Flagship Course: 24 diagnostic MCQs, per-module accuracy, wrong-answer book, jump-to-KP. | `总览导航 / 金融市场与金融产品 / 实战测验` |
| `tools` | `ToolsView` | Flagship Course: 5 boundary-guarded quantitative sandboxes with SVG curves + JSON progress backup. | `总览导航 / 金融市场与金融产品 / 量化沙盒` |
| `materials` | `MaterialsView` | Polymorphic Document & Policy Workbench: Flagship Policy Guide + all uploaded/imported `policy` / `course` / `general` docs, 6-panel Policy Engine, interactive decision filter, checklist, dual-pane clause jump, dual-channel uploader, Cloud/Passcode drawers. | `总览导航 / [文体标签] · [当前文档标题]` |

### 6.4 Optional Cloud Backend API Contract (`cloud/supabase/functions/findeck-materials/index.ts`)

| Endpoint | Auth | Behavior |
| :--- | :--- | :--- |
| `GET /materials?limit=50&offset=0` | Public / Optional `x-passcode` / Optional `x-admin-token` | Lightweight catalog list (omits `raw_text`, returns `docType` + `analysis_json`); pushes `visibility = 'public'` filter into SQL when unauthenticated. |
| `GET /materials/:id` | Public / Verified `x-passcode` / `x-admin-token` | Returns full document detail including `raw_text`. |
| `GET /materials/:id/file` | Public / Verified `x-passcode` / `x-admin-token` | Streams original binary from private bucket with `CSP: default-src 'none'; sandbox`, `nosniff`, and neutral `text/plain` + `attachment` for HTML. |
| `POST /materials` | **Admin Only** (`x-admin-token`) | Validates file size (`<=15 MB`), canonical MIME, magic bytes (`.pdf`/`.docx`/`.json`), sanitized analysis JSON (`<=128 KB`), and salted+peppered `>=8`-char passcode for private docs. |
| `PATCH /materials/:id` | **Admin Only** (`x-admin-token`) | Updates title, `docType`, `moduleTag`, `visibility`/passcode, and `analysis_json`. |
| `DELETE /materials/:id` | **Admin Only** (`x-admin-token`) | Deletes DB row first (returns `404` if missing), then removes storage blob. |
| `POST /materials/analyze-ai` | **Admin Only** (`x-admin-token` + dedicated rate-limit) | Optional server-side LLM deep decomposition using server-only secrets (`FINDECK_AI_API_URL`, `FINDECK_AI_API_KEY`, `FINDECK_AI_MODEL`); returns `{ ok: false, aiAvailable: false, fallback: true }` gracefully when unconfigured. |

### 6.5 Mini Program Portability Invariant

Every file under `src/core/` and `src/data/` strictly guarantees:
- **0 DOM references** (`window`, `document`, `HTMLElement`, `localStorage` forbidden and enforced by Vitest).
- **0 runtime npm dependencies** (`dependencies` absent from `package.json`).
- **ES2015-safe syntax** (no ES2018 regex lookbehind or Unicode property escapes; portable UTF-8 decoder fallback).
- Policy checklist persistence flows through the same `StorageAdapter` port (`findeck_policy_checklist_v1`), meaning `wx.getStorageSync` / `wx.setStorageSync` powers both course progress and policy checklists identically.

---

## 7. Three Implementation Options Evaluated

### Option A — Fastest Launch (Static Markdown Catalog + Simple Link Cards)
Keep the existing 5-tab layout, add a static HTML/Markdown landing page linking to pre-rendered `.md` policy articles, and rely only on raw Markdown rendering inside `MaterialsView` without a polymorphic `PolicyAnalysis` schema, interactive decision matrix, or `.findeck.json` Agent ingestion protocol.

### Option B — Stable & Extensible (Recommended: Hexagonal Polymorphic Core + Navigation Hub + Agent Pack Protocol + Optional Supabase Cloud & Gated AI)
Upgrade `src/data/` and `src/core/` into a pure-TS polymorphic engine (`course` / `policy` / `general`) with a strict `.findeck.json` + YAML-frontmatter `.md` Agent ingestion specification, introduce a top-level `HubView` (domain partitions + `Document × Section` direct-jump matrix + unified directory tree + cross-library `/` search), ship dual flagship showcases (Finance Course + Generic Policy Handbook) with interactive 6-panel Policy UX (red lines, 10-second If-Then filter, timeline + persistent checklist, FAQ, dual-pane clause anchor jump), and harden Supabase Edge Function v3 with optional admin-only `POST /materials/analyze-ai` and graceful zero-cost fallback.

### Option C — Low-Cost Solo Dev (Pure Local Static JSON Bundle, Zero Cloud Backend, Zero Uploader)
Compile all courses and policies as hand-authored TypeScript files checked directly into `src/data/` and deploy purely on GitHub Pages with no runtime file uploader, no IndexedDB storage, and no Supabase private passcode zone. Updates require a git commit and rebuild every time.

---

## 8. Option Comparison Matrix & Final Recommendation

| Dimension | Option A: Fastest Launch | Option B: Hexagonal Polymorphic + Hub + Agent Pack *(Recommended)* | Option C: Static-Only Repo |
| :--- | :--- | :--- | :--- |
| **Pros** | Minimal code churn; fastest initial prototype; low cognitive complexity. | Unifies courses, policies, and general docs under one clean schema; Agent `.findeck.json` gives 100x extraction quality at $0 student cost; Navigation Hub & 10s Policy Decision Matrix wow both students and teachers; 100% offline-first + optional Supabase private zone; 100% Mini Program core portability. | Absolute zero cloud setup; tiny attack surface; simple git workflow. |
| **Cons** | Policies remain flat walls of text (no 10s eligibility tree, no red-line cards, no clause jump); no Agent pack protocol; weak public-repo differentiation. | Higher upfront engineering rigor (polymorphic types, schema validators, dual-channel importer, E2E verification across 6 views). | Non-technical teachers/counselors cannot upload new files or lock private handouts without git; fails live upload demos. |
| **Estimated Dev Cycle** | 1 day | **2–4 days** (cleanly staged, fully tested) | 1.5 days |
| **Ops & Cost Burden** | Very Low ($0) | **Very Low ($0 on GitHub Pages + Supabase Free Tier)** | Zero ($0) |
| **Demo & Community Star Potential** | Low–Medium | **Very High (Flagship dual showcase + Agent protocol + Precision Broadsheet UX)** | Medium |
| **Mini Program Portability** | Medium | **Very High (100% pure-TS `src/core/` & `src/data/`)** | High |
| **Best-Fit Scenario** | Temporary internal wiki | **Production daily study/policy tool, live teacher/counselor demo, flagship source-available showcase & Mini Program core** | Personal static blog |

### Final Architectural Decision: **Option B**

Option B directly fulfills all four first-principles invariants simultaneously:
- **Students** get zero-latency offline access to both rigorous course review (SM-2 + quantitative curves) and 10-second policy verification (red lines + If-Then matrix + checkable paperwork + clause proof).
- **Teachers & Presenters** get a cohesive Navigation Hub and live file/pack upload with optional private passcode protection.
- **AI Agents & Community Contributors** get an open, deterministic `.findeck.json` & Frontmatter ingestion specification (`docs/AGENT_INGEST_SPEC.md`) that turns any local document pipeline into an interactive workbench without exposing API keys or burning runtime tokens.
- **Future Mini Program Engineering** inherits a statically verified, 100% DOM-free TypeScript core ready for drop-in `wx.*` integration.

---

## 9. v3.1 Upgrades — Searchable Hub Directory, Original-Format Viewing & In-Document Search

Building directly on the v3.0 hexagonal core, **v3.1** closes four critical discovery and document-verification gaps while preserving the 0-DOM / 0-runtime-dep / ES2015 portability invariants:

1. **In-Hub Directory Search (`src/core/search.ts#filterHubDirectory` + `HubView`)**
   - Dedicated real-time directory search bar inside the Homepage Directory that synchronously filters both the **Documents × Sub-Section Direct Matrix** and the **Unified Cross-Library Directory Tree** without ever losing input focus.
   - Displays live matched document/node counts, `<mark>` keyword highlights on cards and tree nodes, branch-level expand/collapse, and direct jump links to exact clauses, KPs, or Original Format views.
2. **Editorial Broadsheet Directory Aesthetics**
   - Eliminates bilingual chrome clutter in `bi` mode (reserving dual-language pairing for study content while keeping buttons, pills, and directory labels crisp and scannable), refines typography weights (`500`/`600`) to avoid faux-bold serif artifacts on Windows, condenses oversized partition boxes into a refined editorial filter bar, and reclaims ~35% horizontal reading width in `MaterialsView` via a compact collapsible document switcher.
3. **Native & High-Fidelity Original-Format Opening (`src/core/originalViewer.ts`)**
   - Policies and paired Agent packs no longer obscure the original document behind structured clause cards: users switch freely between **Original Format**, **Anchored Clauses**, and **Raw Source**, or launch **Open Original Format ↗** / **Fullscreen Original Reader**.
   - **DOCX** archives render via a zero-dependency pure-TS OOXML rich formatter (`renderRichDocxHtml`) preserving bold, italic, underline, alignment, headings, lists, and tables on an A4 archival sheet; **PDF** opens directly in native browser PDF viewers (`#search=` fragment supported); **HTML** remains strictly isolated inside `<iframe sandbox="">` with prologue-only CSP injection (including fullscreen modal mode); **MD/TXT/JSON** open directly in native/print-ready zero-script views.
4. **Entity-Safe In-Document Original Search (`findTextMatches` & `highlightSafeHtml`)**
   - Every Original Pane and Fullscreen Original Reader carries a pinned search bar (`第 X / Y 处`, `↑`/`↓`, `Enter`/`Shift+Enter`).
   - Uses a linear-time O(n), HTML-entity-aware text highlighter so searching `lt`, `amp`, or `<script>` never corrupts escaped HTML entities and never introduces XSS or ReDoS; PDF and sandboxed HTML views pair visual highlights with an interactive matched-snippet index.
   - Complete reusable product redesign prompt maintained in [`docs/REDESIGN_PROMPT.md`](./REDESIGN_PROMPT.md).

---

## 10. v3.2 (Wave 0) & v4.0 Cloud Evolution Contract (Authoritative Spec)

> **Phase Isolation & Forward-Compatible Rollout**:
> - **Wave 0 (v3.2 — Strictly Frontend Local-First, est. 2–3 dev-days, zero cloud schema/Edge changes)**: Fixes immediate single-user density and format blockers (default Chinese mode with 5-state migration, Hub single search bar + segmented view switch, Notes sticky TOC + single-module focus, pure-TS `.pptx` Slide Deck Reader + dynamic OPC `.docx` for WPS/Office + strict OLE2 `.doc`/`.ppt` local archive & spoof rejection). When connected to an older v3.1 cloud backend, Wave 0 locks newly added formats (`.pptx`, `.doc`, `.ppt`) to local IndexedDB storage with an explicit banner rather than issuing doomed requests to the legacy Edge Function.
> - **Wave 1A (Cloud Schema, Security & Pagination Foundation, est. 3–4 dev-days)**: Introduces additive idempotent DB migration (hot/cold table split, orthogonal `format` / `parse_status` / `indexing_policy`, `upload_staging_leases`), Edge Function 15 MB streaming `413` enforcement, shared pure-TS OPC/ZIP/XML/OLE2 validation, immutable `service_role` storage keys (`materials/<id>/<upload_id>-<sha256>`), persistent delete queue + 24 h bucket reconciliation GC, graded proxy downloads, cursor pagination, and single-material `POST /passcode/redeem`. Deployment follows strict forward order (**1. Additive DB migration → 2. Edge & proxy rollout → 3. Frontend cloud-sync toggle**); rollback strictly reverses the order while preserving migrated DB columns/rows so legacy Edge remains read-compatible.
> - **Wave 1B (Multi-User Auth & Non-Regressing SM-2 Sync, est. 3–4 dev-days)**: Guest local-first → verified email OTP/password merge (`signInAnonymously` disabled), typed progress tables + append-only `user_card_reviews` replay log (`reviewed_at <= now + 5m` trigger clamp) + `user_deck_resets` baseline + server-side pure-TS `rateCard()` replay.
> - **Wave 2 (Multi-Workspace Single ACL & Dual-Mode CJK Retrieval, est. 4–5 dev-days)**: `workspaces` / `workspace_members` / `user_passcode_grants` single ACL truth, `material_chunks` with deterministic anchors (`clause-* | slide-N | p-idx`), WAL-safe stopword-filtered CJK 2-gram GIN `tsvector`, optional `ENABLE_VECTOR_SEARCH` (`halfvec(768)` HNSW), dual-path retrieval (`< 2,000` chunks Exact Cosine / `>= 2,000` `hnsw.iterative_scan`), and strict query separation (**indexing/sweeping filters `indexing_policy = 'indexable' AND draft_chunk_rev > 0`** to allow initial `active_chunk_rev = 0` builds; **search RPC filters `indexing_policy = 'indexable' AND active_chunk_rev > 0`**).
> - **Wave 3 (Grounded Citation Agent & Mini Program Streaming, est. 4–5 dev-days)**: `POST /agent/ask` supporting SSE + `stream=false` JSON fallback, zero-`TextDecoder` pure-TS `src/core/sseParser.ts` (browser `ReadableStream` + WeChat `wx.request({ enableChunked: true })`), dual-mode raw-signal refusal gating (`kw_cov` + cosine), random `nonce` anti-IPI + 128 B SSE lookahead sanitizer, allowlisted citations, atomic `ai_quota_ledger` / `ai_quota_reservations`, `req.signal` abort propagation, allowlisted BYOK, and 6-dimension `public_qa_cache`. Single-cloud graceful degradation requires only 3 core env vars (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `FINDECK_ADMIN_SECRET`) + 1 SQL file; R2+Worker, Turnstile, external Cron, and vector embeddings remain optional enhancers.

### 10.1 Wave 0 (v3.2) UI Decluttering, 5-State Language Migration & Breakpoint Arithmetic

1. **5-State Deterministic Default Language Migration (`src/core/progress.ts`)**:
   - No stored record → `'zh'`.
   - Malformed/unparseable v2 JSON (or non-object / unsupported `schemaVersion`) → migrate valid legacy v1 (`frm_bilingual_demo_v1`, `lang: 'bi'`) if present, otherwise safe reset to `'zh'`.
   - Valid JSON object (`schemaVersion` omitted or `2`, including partial stored objects) with valid `lang` (`'zh' | 'bi' | 'en'`) → preserve `lang` unchanged and recover valid fields.
   - Valid JSON object with missing/invalid `lang` AND any valid historical study activity (`cards`, `quizAnswers`, `wrongQuizIds`, or `bookmarkedKpIds` non-empty) → migrate to `'bi'` (preserving pre-v3.2 user defaults).
   - Valid JSON object with missing/invalid `lang` AND empty valid activity shell → normalize to `'zh'`.
2. **Homepage Single Search Bar & Segmented View Switch (`App.ts` + `HubView.ts`)**:
   - Hide top `.global-search-bar` whenever `activeTab === 'hub'`.
   - Lift `.hub-dir-search-input` into a top-level container above the view switcher so visible search inputs on Hub stay strictly `=== 1` in both views.
   - `/` shortcut ignores focused `input`/`textarea`/`select`/`[contenteditable]` and active modal/fullscreen overlays, focusing the single visible search input of the active view; `Escape` clears or blurs.
   - Replace stacked Matrix + full Tree with a mutually exclusive Segmented Switch (`文档卡片` default | `跨库目录树`, stored under a lightweight independent UI key). Tighten each Hub card to: title + clamped 1-line summary + `<= 2` subtle metadata badges + `<= 2` primary action buttons (`结构拆解` / `原件阅读`).
3. **Notes Sticky Two-Level TOC & Single-Module Focus (`NotesView.ts`)**:
   - Consolidate redundant 4-stage giant buttons and 6-module pills.
   - **Wide Desktop (`>= 1200px`)**: Sticky left TOC (`220–240px`, CSS `max-width: 240px`) displaying `M1~M6 → KP01~KP12` with bookmarks filter and compact stage cue. Worst-case `1200px` budget: `1200 - 248(sidebar) - 240(max TOC) - 56(stage padding) - 20(gap) = 636px >= 560px` reading-pane invariant.
   - **Compact Desktop & Mobile (`< 1200px`, including `1024×768` & `390×844`)**: Collapses to an accessible sticky top chapter dropdown/drawer (`aria-expanded`, `Escape` close, keyboard navigation, focus return).
   - **Cross-Module Jump State Machine**: Clicking any KP outside the active module atomically switches `notesModFilter` to that KP's module (if bookmarks-only mode hides the target, exits bookmarks filter with an inline notice), mounts the module DOM, scrolls smoothly into view, and applies pulse highlight + `aria-current="location"`.
   - Reading pane defaults to the single active module (with a 1-click "Show All Modules" toggle) and collapsible comparison tables / interactive SVG diagrams.

### 10.2 Shared Pure-TS ZIP / OPC / Namespace-URI XML Security Kernel (`src/core/ooxmlSecurity.ts`)

1. **Hard Input & Decompression Caps (`<= 15 MB` across all formats)**:
   - ZIP structural checks: verify local header magic (`0x04034b50`) & Central Directory length consistency, reject encryption bit, reject methods outside `STORE(0)/DEFLATE(8)`, reject ZIP64 sentinels, reject overlapping byte ranges, reject normalized duplicate/conflicting entry names, reject raw ZIP entry names containing `..`, absolute roots, or control characters; enforce `<= 2,000` entries and `<= 40 MB` declared total uncompressed size.
   - Media parts (`ppt/media/*`, `word/media/*`, `ppt/embeddings/*`) are skipped without reading or inflating.
   - **Streaming actual decompressed output caps apply to EVERY decompressed entry**: `.rels` / `[Content_Types].xml` `<= 512 KB`, any single entry `<= 5 MB`, cumulative actual decompressed output per parse `<= 20 MB` (immediate abort on breach).
2. **OPC Relative Relationship Resolution & Format-Consistency Check**:
   - Reject `TargetMode="External"`, external URI schemes, and malformed/ambiguous percent-encoding.
   - Resolve relative `.rels` targets against the source part directory and normalize (permitting valid package-internal `../notesSlides/notesSlide1.xml` from `ppt/slides/`, while strictly rejecting any escape above package root or outside expected target directories).
   - Main-part discovery priority: (1) unique `officeDocument` relationship in `_rels/.rels` → (2) only when absent, unique main `Override` in `[Content_Types].xml` → (3) legacy export fallback (`word/document.xml`, `word/document2.xml`, `ppt/presentation.xml`) with anti-decoy cross-format conflict rejection.
   - Always parse the resolved main XML and verify root element `localName` + `namespace URI` strictly match the declared format (WordprocessingML vs. PresentationML).
3. **Zero-`DOMParser` Namespace-Aware Linear Bounded XML Scanner**:
   - Single-pass character state machine maintaining `xmlns` / `xmlns:prefix` stacks (matching elements by `namespace URI + localName`, never hardcoded prefixes); case-insensitive rejection of `<!doctype` / `<!entity`; hard limits: nesting depth `<= 64`, nodes `<= 100,000`, single field `<= 256 KB`; deterministic rejection of duplicate attributes and malformed/unclosed XML; decodes only the 5 predefined XML entities plus valid Unicode character references.
4. **PPTX Slide Deck Reader & End-to-End XSS/CSP Layering**:
   - Extracts up to `300` slides in `<sldIdLst>` order: title, multi-level bullets, grouped-shape text, tables, per-slide speaker notes (validated inside `ppt/notesSlides/*.xml`), hidden slide flags (`show="0"`), and real `<sldSz>` aspect ratio.
   - Labeled honestly as **Slide Deck Reader / 幻灯片内容重建视图** with in-extracted-text search (no image OCR) and original `.pptx` download CTA.
   - Every dynamic string (slide text, notes, tables, file name, query) is context-escaped and highlighted via entity-safe/text-node `<mark>` construction. Local `blob:` new-tab previews use static escaped HTML (zero `document.write`, opened `noopener,noreferrer`) with `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src 'none'">`, acknowledging that HTTP `frame-ancestors 'none'` is enforced strictly on Edge/Worker HTTP responses rather than local `blob:` documents.
5. **Legacy Binary `.doc` / `.ppt` Strict Branching**:
   - Exact 8-byte OLE2 signature (`D0 CF 11 E0 A1 B1 1A E1`) → allowed strictly as archive-only (`parseStatus: 'legacy_binary'`, `indexingPolicy: 'skip'`, `active_chunk_rev = 0`), zero inline rendering, conversion guidance without time guarantees, and forced `Content-Type: application/octet-stream` + RFC 5987 `Content-Disposition: attachment` + `X-Content-Type-Options: nosniff` + `Cache-Control: private, no-store` via server proxy in Wave 1A.
   - Non-OLE2 files masquerading as `.doc`/`.ppt` (e.g., legacy exported HTML/MHTML/RTF) → consistently rejected on both client and Wave 1A server (`ERR_LEGACY_FORMAT_MISMATCH`) with clear guidance to save as `.docx` or rename to `.html` (sandboxed).

### 10.3 Wave 1A Upload Lease State Machine & Graded Proxy Delivery

- All uploads stream through Edge (`> 15 MB` actual received bytes aborts immediately with `413 Payload Too Large`, including chunked requests); clients never write directly to permanent object keys.
- Verified bytes (`sha256`) reserve user quota atomically alongside a 5-minute `upload_staging_leases` row (`status = 'reserved'`), write immutable key `materials/<id>/<upload_id>-<sha256>` via `service_role` (`<= 30 s` write timeout), and conditionally commit (`UPDATE upload_staging_leases SET status = 'committed' WHERE upload_id = $1 AND status = 'reserved' AND expires_at > now()`) in the same DB transaction as inserting `findeck_materials`.
- Expired leases are atomically flipped to `'aborted'` by the sweeper (returning reserved quota and persisting the object key to `storage_delete_queue` with exponential backoff until 200/404); a 24 h unreferenced bucket reconciliation GC cleans any extreme late-write orphans.
- R2 buckets stay permanently private with zero raw direct URLs: `html/md/txt/json` serve via Edge CSP sandbox; `doc/ppt` serve exclusively via server proxy (`octet-stream`, `attachment`, `nosniff`, `frame-ancestors 'none'`, `no-store`); `pdf/docx/pptx` on R2 serve via a Cloudflare Worker proxy validating a `<= 60 s` signed GET ticket bound to `(material_id, storage_key, pass_version, exp)` with `Referrer-Policy: no-referrer` (accepting a bounded `<= 60 s` revocation window, or querying strongly consistent Postgres/Durable Objects for immediate high-sensitivity revocation).

### 10.4 Machine-Auditable Verification Gates (Wave 0 & Wave 1A)

- Automated browser verification (`scripts/verify-browser.mjs`) must pass across **`1440×900`, `1200×800`, `1024×768`, and `390×844`** in both Light and Dark themes: `0` console/runtime errors, `0` horizontal overflow, `0` external CDN requests, Hub visible search inputs `=== 1`, Hub cards vs. directory tree mutually exclusive, Hub card primary CTAs `<= 2` and metadata badges `<= 2`, Notes default KP count equal to active module size (`<` total KPs), desktop `>= 1200px` sticky TOC visible with reading pane `>= 560px`, and `< 1200px` accessible chapter drawer operational.
- Static & unit test gates: 0 DOM / 0 `DOMParser` / 0 ES2018 lookbehind in `src/core/**` & `src/data/**`, 5-state language migration, valid `../notesSlides/*.xml` + hostile ZIP/OPC/XML/XSS/OLE2 negative test suite, and `npm run check:compliance` clean.

---

## 11. Submission Inbox & Review Queue Contract (`Wave 1A-Core` + `Wave 1A-Inbox`)

> **Status**: Pre-coding authoritative contract (approved after multi-round independent adversarial red-team review; business code implementation starts only after explicit user sign-off).  
> **Core Principle**: **Write-Only Quarantine Airlock** — allow instructors and learners to submit materials in-app **without** ever exposing `FINDECK_ADMIN_SECRET`, **without** polluting public catalogs/search/AI budgets prior to review, and **without** turning free cloud storage into a public file-hosting relay.

### 11.1 Strict Phased Prerequisite & Rollback Gate (`v3.1 → Wave 1A-Core → Wave 1A-Inbox`)

1. **Prerequisite Milestone · `Wave 1A-Core` (Shared Cloud Foundation, est. 3.5–4.5 dev-days)**:
   - Additive idempotent SQL migration (all timestamps strictly `bigint` epoch ms, parameterized via `p_now bigint`; retains `findeck_materials.raw_text` until `Wave 1A-Scale` hot/cold split):
     - Expand `findeck-materials` bucket `allowed_mime_types` and `findeck_materials.format` `CHECK` to all 9 canonical formats (`md`, `pdf`, `docx`, `pptx`, `doc`, `ppt`, `html`, `txt`, `json`; never allow generic `application/octet-stream` in bucket MIME allowlists).
     - Add defaulted/nullable columns on `findeck_materials`: `parse_status` (`NOT NULL DEFAULT 'parsed'`), `indexing_policy` (`NOT NULL DEFAULT 'indexable'`), `content_sha256`, `source_submission_id` (`UNIQUE WHERE source_submission_id IS NOT NULL`), and `pepper_version` (`smallint NOT NULL DEFAULT 1`); keep existing `storage_path` column name and immutable key format `materials/<id>/<upload_id>-<sha256>` (`upsert: false`).
     - Create shared infrastructure tables (all `ENABLE + FORCE RLS` + `REVOKE ALL FROM public, anon, authenticated`; every `SECURITY DEFINER` RPC explicitly runs `REVOKE EXECUTE ... FROM PUBLIC, anon, authenticated` + `GRANT EXECUTE ... TO service_role` + `SET search_path = public`):
       - `public.system_flags` (`key = 'write_mode'`, `text_val IN ('open', 'draining', 'frozen')`);
       - `public.upload_body_slots` (fixed rows `1..N`, default `3`, configurable `1..5`, `60 s` TTL, admission concurrency throttle);
       - `public.system_counters` (exclusive isolation-bucket accounting keys: `submissions_logical_count`, `submissions_logical_bytes`, `submissions_physical_bytes`);
       - `public.upload_staging_leases` (`upload_id PK`, `bucket`, `status IN ('reserved','committed','expiring_cleanup','deleting','aborted')`, nullable `cleanup_not_before`, single-release flags `logical_released`, `storage_released`, `ownership_transferred`);
       - `public.storage_delete_queue` (`UNIQUE (storage_bucket, storage_path)`, monotonic `queue_version`, exclusive `claim_token` + `claim_expires_at` 30 s TTL, monotonic `not_before = GREATEST(...)`, `next_retry_at`).
   - Single-source Edge sharing & legacy fixes:
     - Extract zero-DOM pure extraction helpers (`parseDocxBytes`, `parsePptxBytes`, `extractTextFromHtml` from `src/core/fileParsers.ts`; `parseFinDeckPackJson` from `src/core/documentPack.ts`; `slugifyHeading` from `src/core/markdown.ts`; pure types from `src/data/materialsTypes.ts` & `src/data/types.ts`) and sync alongside `src/core/ooxmlSecurity.ts` via `scripts/sync-edge-shared.mjs` (Vitest parity assertion) + Edge `edgeInflate.ts` + `fileValidator.ts` (unifying 5 MB single-entry inflate cap and dynamic OPC across `POST /materials` and submissions; deployed via Supabase CLI `--workdir cloud --no-verify-jwt`).
     - Wire `POST /materials` and `DELETE /materials/:id` into `upload_staging_leases` (`committed → deleting`) + `storage_delete_queue` Outbox; preserve `pptxMeta` in `sanitizeAnalysisPayload`; fix `safeAnchor` empty-string omission and UTF-8 byte counting (`TextEncoder`); harden `extractRoute` (only strip leading function segment when matching `/functions/v1/<name>` or outside reserved roots `health|materials|campaigns|submissions|admin`); expose `GET /health` (capability negotiation unlocking `.pptx`/`.doc`/`.ppt` sync in `src/adapters/materials.ts`) and independent `GET /admin/verify` (fixing `store.ts` `adminVerified` gate); add `Access-Control-Expose-Headers: Content-Disposition, Retry-After` and `frame-ancestors 'none'`.
   - Decoupled Pepper migration:
     - Require `FINDECK_PASSCODE_PEPPER >= 16` (fail-closed, zero fallback to `FINDECK_ADMIN_SECRET`) for all new writes (`pepper_version = 2`), intake campaigns, and receipt tokens (`HMAC-SHA256`).
     - Provide read-only `FINDECK_LEGACY_PASSCODE_PEPPER >= 12` for **all** existing v3.1 deployments regardless of prior key length: verify new pepper first → fallback read-only to legacy pepper for `pepper_version = 1` → inside a write-fence-compliant transaction (`system_flags('write_mode') FOR SHARE`), when `open` execute conditional `UPDATE findeck_materials SET passcode_hash = $v2, pepper_version = 2 WHERE id = $id AND visibility = 'private' AND passcode_hash = $v1 AND pepper_version = 1 RETURNING *` (exact authorization linearization point; `0` rows updated rejects with `403 PASSCODE_ROTATED_RETRY`), and when `draining`/`frozen` degrade to pure read-only `SELECT ... FOR SHARE` (zero DB writes). Retire legacy pepper only when `COUNT(visibility='private' AND pepper_version=1) = 0`.
2. **Feature Milestone · `Wave 1A-Inbox` (Quarantine Submission Inbox, est. 4.5–5.5 dev-days + 2–3 dev-days fault/concurrency/4-viewport verification)**:
   - Private isolation bucket `findeck-submissions` (`public = false`, `<= 15 MB`), `public.findeck_intake_campaigns` (`ON DELETE RESTRICT` FKs, PBKDF2-100k `>= 8`-char random `intake_code`, `dedup_enabled`, optional `workspace_id` reserved for Wave 2), and `public.findeck_submissions` (8 internal states `pending | approving | approved | rejected | withdrawn | expired | archived_offline | erased`; public 6-state view mapping `approving -> pending` and `erased -> 404`; soft `published_material_id` ref with zero hard FK deadlock).
   - Dual-ledger bucket isolation: `submissions_*` counters strictly track `bucket = 'findeck-submissions'` only; formal-bucket `findeck-materials` leases/deletes never touch `submissions_*`; physical capacity is released **only** after confirmed Storage `200/404` deletion through the unified `Claim → storage.remove → Confirm` pipeline (closing withdraw/reject storage exhaustion).
   - **Strict Seven-Table Total Lock Order** across all controlled domain RPCs (acquiring locks from Rank 0 upward; never locking out of order inside `EXCEPTION` handlers):
     `0. system_flags('write_mode': FOR SHARE on domain writes/slot-acquire/sweep; FOR UPDATE on mode switch) → 1. system_counters (key ASC) → 2. findeck_intake_campaigns (id ASC) → 3. upload_staging_leases (upload_id ASC) → 4. findeck_submissions (id ASC) → 5. findeck_materials (id ASC) → 6. storage_delete_queue (id ASC)`.
   - Executable Rollback Gate:
     - **Stage A (zero new-format / `pepper_version=2` / Inbox writes yet)**: switch `write_mode = 'draining'` → run `sweep` until `reserved = 0`, `approving = 0`, `findeck-materials` delete queue & active claims = 0, wait `> 60 s` for slots/claims, switch `write_mode = 'frozen'` and stop all Wave 1A workers before restoring v3.1 Edge (verified v3.1 historical keys `mat_<14hex>/mat_<14hex>.<ext>` use `upsert: false` with zero reuse).
     - **Stage B (once new writes exist)**: forbid blind downgrade to writable v3.1 Edge; hold `write_mode = 'frozen'` (read-only safe mode) and deploy forward-fix on Wave 1A baseline.

### 11.2 Security, Recovery & Honest Operational Boundaries

- **Pre-Body Auth, Admission Throttle & Bounded Streaming (`POST /campaigns/:slug/submissions`)**:
  - Before reading `req.body`: trusted IP extraction → required lowercase headers (`x-receipt-token` 64-hex, `x-idempotency-key` UUID, mandatory `x-content-sha256` 64-hex preventing silent payload-drop replay) → cheap IP & global PBKDF2 rate gates → campaign/Turnstile/PBKDF2 `x-intake-code` check (wrong-code `(ip, campaign_id)` `15/15m` without global IP lock) → early idempotency check (plus in-place atomic reclamation of expired `reserved` leases preventing no-Cron `409` deadlocks) → classroom attempt cap (default `60/h/IP`) → atomic `upload_body_slots` micro-transaction holding `system_flags('write_mode') FOR SHARE` (`open` required, default `3` slots configurable `1..5`, `60 s` TTL, `<= 45 s` `AbortController` I/O cutoff: `<= 20 s` body read + `<= 25 s` Storage write). Honestly scoped as an **admission concurrency throttle** (sync parsing bounded by hard byte/node caps; V8 GC non-deterministic; calibrated empirically on target Edge runtime).
  - Bounded single-pass streaming multipart parser (`<= min(15 MB, campaign.max_file_bytes) + 256 KB`, `<= 4` parts, `metadata` UTF-8 `<= 192 KB`, `1` file; immediate `reader.cancel()` -> `413`), shared `fileValidator.ts`, canonical `.${format}` filename suffix enforcement, and `GET /campaigns/:slug/submissions/by-idempotency/:key` receipt recovery surviving campaign close/code rotation.
- **Write-Only Anti-Abuse & Untrusted Original Download**:
  - Submitters can never download uploaded originals (`GET /submissions/:id/status` returns metadata/status only, live-joining `findeck_materials` for public `publishedMaterialId`; receipts are NOT auto-saved to `localStorage` by default to protect shared classroom PCs).
  - Admin `GET /admin/submissions/:id/file` forces `Content-Type: application/octet-stream`, RFC 5987 canonical-extension `attachment`, `CSP: default-src 'none'; sandbox; frame-ancestors 'none'`, `nosniff`, and `private, no-store`, while explicitly warning that HTTP headers protect the browser session only (never local Office/PDF apps or macros; untrusted client `draft_analysis_json` `<= 128 KB` is flagged `untrusted_client_draft`).
- **Recoverable Cross-Bucket Approve, Unified 3-Step Deletion & Full-State Privacy Erasure**:
  - Every `approve` attempt allocates a fresh non-reusable `upload_id` and `target_storage_path` + `findeck-materials` lease + monotonic `approval_fencing_token`. Step 3 checks `findeck_materials` for idempotent same-`op_id` replay before ever enqueuing failure cleanup; commit strictly requires `lease.status = 'reserved'` (mutually exclusive with `'deleting'` tombstones), inserts `findeck_materials` (`UNIQUE(source_submission_id)`), extracts trusted `raw_text` for 6 text/OOXML formats via shared zero-DOM extractors (honestly bounding Edge RAM/CPU, PDF optional/admin-verified, `.doc`/`.ppt` forced `legacy_binary`/`skip`), and atomically enqueues the old isolation path into `storage_delete_queue`.
  - **Zero-Bypass 3-Step Deletion Pipeline** (shared by ALL inline & background deletes): `1. Claim RPC` (exclusive `claim_token` + 30 s `claim_expires_at` via `FOR UPDATE SKIP LOCKED`, full dual-bucket reference checks, persisting `'deleting'` tombstones) → `2. storage.remove` → `3. Confirm RPC` (`DELETE FROM storage_delete_queue WHERE id = $qid AND queue_version = $claimed_version AND claim_token = $claim_token AND not_before <= $p_now RETURNING *`). Monotonic UPSERT (`queue_version + 1`, `not_before = GREATEST(...)`) protects concurrent late extensions; unknown-outcome timeouts hold a 15-minute conservative grace window (`cleanup_not_before = p_now + 900000`). Formal limitation: without upstream Storage server-side write-abort guarantees, capacity protection is **best-effort eventual consistency**; online paginated bucket GC only cleans >24 h unreferenced orphans without overwriting `submissions_physical_bytes`, while `recalibrate_physical_counter` runs strictly in `write_mode = 'frozen'` as a DB-quiesced point-in-time snapshot (and manual/on-demand when no `pg_cron`/Cron scheduler is enabled).
  - `DELETE /admin/submissions/:id` supports all states except `approving` (`409`), including `approved` (allowed once published material is deleted, or atomically with `?alsoDeletePublished=true`), scrubbing all PII in-place (`content_sha256` & `storage_path` scrubbed immediately if `storage_released = true`, else on Confirm), purging 30-day audit stubs only when `storage_released = true`.
  - Optional notifications strictly restrict `FINDECK_SUBMISSION_WEBHOOK_URL` to a built-in official provider host allowlist (zero arbitrary URLs, eliminating DNS-rebinding SSRF).
  - Offline & Mini Program parity: `LocalIndexedDBSubmissionsAdapter` enables zero-cloud demos; `src/core/submissionProtocol.ts` stays 100% zero-DOM / ES2015; WeChat Mini Program uses `FileSystemManager.getFileInfo({ digestAlgorithm: 'sha256' })` + lightweight magic pre-flight + `wx.uploadFile` (server validates full ZIP/OPC/XML) + `wx.request` (`GET`/`DELETE`), verified via device matrix before declaring ready.

### 11.3 Pre-Coding Implementation & Release Verification Gates

1. Empirically benchmark on target Supabase deployment: native cross-bucket `storage.copy(..., { destinationBucket })`, `storage.upload` abort/timeout behavior, `storage.list` pagination ceiling, and Edge Isolate RAM/CPU under max concurrent slots with `10–15 MB` valid/hostile archives.
2. Fault-injection & concurrency test suite: `upload_body_slots` vs `write_mode` switch interleaving, seven-table lock order, mandatory `x-content-sha256` idempotency & post-close recovery, in-place expired `reserved` reclamation, `23505` constraint disambiguation, `queue_version + claim_token` fencing, `'deleting'` tombstone mutual exclusion across `POST/DELETE /materials` and `approve`, full-state privacy erasure, direct `anon`/`authenticated` RPC denial (`42501`), Stage A rollback with drained workers, and `LEGACY_PEPPER` concurrent passcode-rotation race.
3. Frontend & compliance gates: shared-core checksum parity test, `npm run typecheck`, `npm test`, `npm run build`, `npm run check:compliance` (0 leaks), and 4-viewport light/dark `verify:browser` screenshot audit (`role="dialog" aria-modal="true"`, Hub search input count `=== 1`, card CTA count `<= 2`).
