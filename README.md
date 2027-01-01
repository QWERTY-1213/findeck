<div align="center">

# FinDeck v3.1

**Polymorphic Academic Document Decomposition & Interactive Knowledge Workbench**  
**高校多类型文档拆解与交互知识工作台（学科课件 · 规章制度 · 办事手册 · 通用资料）**

[![Live Demo](https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-9A3F25?style=flat-square)](https://qwerty-1213.github.io/findeck/)
[![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178C6?style=flat-square)](#architecture)
[![Zero Runtime Deps](https://img.shields.io/badge/Runtime%20Deps-0-256445?style=flat-square)](#architecture)
[![Offline First](https://img.shields.io/badge/Offline--First-100%25-1B4965?style=flat-square)](#key-capabilities)
[![License: PolyForm Noncommercial 1.0.0](https://img.shields.io/badge/License-PolyForm%20Noncommercial%201.0.0-4E4840?style=flat-square)](./LICENSE)

[Live App](https://qwerty-1213.github.io/findeck/) · [English](#english-overview) · [中文简介](#中文简介) · [Architecture](./docs/ARCHITECTURE.md) · [Redesign Prompt](./docs/REDESIGN_PROMPT.md) · [Agent Ingest Spec](./docs/AGENT_INGEST_SPEC.md) · [Cloud Sync Setup](./docs/CLOUD_SETUP.md) · [Mini Program Guide](./docs/MINI_PROGRAM_MIGRATION.md) · [Contributing](./docs/CONTRIBUTING.md)

</div>

---

## English Overview

**FinDeck v3.0** is a zero-runtime-dependency, offline-first **polymorphic academic document workbench** that turns static university slide decks, regulation handbooks, and study PDFs into structured, interactive knowledge hubs — with zero LLM cost for learners and zero secrets in the frontend.

Built around four first-principles invariants (**Separation of Read/Write & Intelligence**, **Polymorphic Document Model**, **Navigation Hub First**, and **Public Shell vs. Private Content Isolation**), FinDeck ships out of the box with **two flagship showcases**:
1. **Flagship Course (`course`)**: Bilingual Financial Markets, Derivatives & Risk Management — 4-stage macro spine, 6 modules / 12 knowledge points with live interactive SVGs, 24 true SM-2 flashcards, 24 distractor-analyzed diagnostic quizzes, and 5 boundary-guarded quantitative formula sandboxes.
2. **Flagship Policy (`policy`)**: 100% generic, institution-free *University Academic Status & Scholarship Policy Handbook* — 6 structured panels covering Scope, Red Lines (`MUST NOT` / `MUST`), an interactive 10-second If-Then Eligibility Decision Matrix, Workflow Timeline + persistent Preparation Checklist, Counter-Intuitive FAQ, and dual-pane anchored Original Clause Proof.

Through the open **`findeck-pack/v1` Agent Ingestion Protocol** (`.findeck.json` & YAML-frontmatter `.md`) plus zero-cost deterministic `.md/.pdf/.docx/.html/.txt` parsers and optional Supabase Free Tier cloud sync (with author-only Cloud AI enhancement and `>= 8`-char passcode private zones), any learner or educator can scale FinDeck across courses and campus regulations effortlessly. Its pure TypeScript core (`src/core/` & `src/data/`) contains **zero DOM references and zero browser globals**, enabling direct drop-in reuse inside WeChat Mini Programs or Taro apps.

## 中文简介

**FinDeck v3.0** 是一款零运行时依赖、离线优先的**高校多类型文档拆解与交互知识工作台**，将枯燥的学科课件、厚重的学生手册/规章制度及通用资料统一转化为清晰、可交互、可验证的结构化知识中枢。

系统基于「读写与智能分离」「多态文档模型」「导航总台优先」「公开壳与私有内容隔离」四大第一性原理设计，开箱内置**双旗舰示范**：
1. **学科课件旗舰（`course`）**：双语金融市场与衍生品工作台——4 阶逻辑主线、6 模块 12 考点与交互 SVG 图解、24 张真 SM-2 记忆卡、24 道带干扰项拆解的诊断测验与错题本，以及 5 套边界全防护量化公式沙盒。
2. **规章制度旗舰（`policy`）**：100% 通用脱敏、不含任何特定高校名的《大学生学籍管理与评奖评优通用规章指南》——提供适用口径、红线禁区与必守底线、10 秒交互式条件判定矩阵（If-Then）、办事流程时间轴与持久化勾选清单、反直觉实操 FAQ，以及点击条号一键滚动高亮定位的双栏原文对照。

通过开放的 **Agent 精读知识包协议（`.findeck.json` / YAML Frontmatter `.md`）** 与纯前端零费用原文件解析（`.md` / `.pdf` / `.docx` / `.html` / `.txt`），配合可选的 Supabase 免费云端同步与口令私密专区，既可个人免费离线自用，也适用于课堂与事务演示。核心计算与多态解析层（`src/core/` 与 `src/data/`）保持 **100% 零 DOM、零浏览器全局变量、ES2015 兼容**，支持零业务逻辑重写平滑内化至微信小程序 / Taro。

---

## Key Capabilities | 核心能力

1. **Searchable Global Navigation Hub & Editorial Directory (`hub`)**
   - Integrated **In-Hub Directory Search** that instantaneously filters both the Document Matrix and the collapsible Cross-Library Directory Tree with live hit counters and `<mark>` highlights.
   - Precision Broadsheet editorial domain tabs (`All`, `Courses`, `Policies`, `General`, `Private`) with live mastery & checklist progress bars.
   - **Document × Sub-Section Direct-Jump Matrix** plus one-click **Original Format ↗** launchers and cross-library `/` instant search.

2. **Native Original-Format Viewer & In-Document Search (`materials`)**
   - Switch effortlessly between **Original Format**, **Anchored Clauses**, and **Raw Source**, or launch **Open Original Format ↗** / **Fullscreen Original Reader**.
   - Built-in zero-dependency **Rich DOCX A4 Renderer** (bold, italic, underline, alignment, headings, tables), native PDF viewer (`#search=` support), zero-script CSP sandboxed HTML preview, and line-numbered TXT/JSON viewing.
   - Pinned **In-Document Original Search Bar** with `X / Y` hit counter, `↑`/`↓` (`Enter` / `Shift+Enter`) hit stepping, entity-safe `<mark>` highlighting, and PDF/HTML matched snippet index.

2. **Polymorphic Document Decomposition (`course` · `policy` · `general`)**
   - **`course`**: Full bilingual derivatives workbench + support for importing external course `.findeck.json` packs (including interactive diagnostic MCQs, formulas, pitfalls, and flashcards).
   - **`policy`**: Six-panel compliance engine (Scope, Red Lines, 10-second filterable If-Then Decision Matrix, Step Timeline + auto-saved Material Checklist, Accordion FAQ with Trap Warnings, Dual-Pane Anchored Clause Reader).
   - **`general`**: Executive summary, clickable outline, key takeaways, extracted formulas/metrics, bilingual glossary, flip-to-test flashcard drafts, and safe original file preview/download.

3. **Agent Collaboration & Dual-Channel Ingestion (`docs/AGENT_INGEST_SPEC.md`)**
   - **Channel A — Agent Document Pack**: Drop any `.findeck.json` (`findeck-pack/v1`) or YAML-frontmatter `.md` produced by your local AI Agent (`pdf2md` + LLM) and optionally attach the original `.pdf`/`.docx`/`.md`/`.html` file for side-by-side verification.
   - **Channel B — Direct Raw File Upload (`<= 15 MB`)**: Zero-cost deterministic browser parsing with auto `docType` detection, editable drafts, ZIP-bomb/ZIP64 protection, XSS-safe Markdown rendering, and strict `sandbox=""` CSP HTML preview.
   - **Optional Author-Only Cloud AI Assist (`POST /materials/analyze-ai`)**: Strictly gated by `x-admin-token` + rate-limiting inside Supabase Edge Function, gracefully falling back to zero-cost local parsing if no server AI key is configured.

4. **Flagship Bilingual Derivatives Workbench (`notes` · `cards` · `quiz` · `tools`)**
   - **12 Knowledge Points** + interactive Commodity Term Structure & CCP 4-Layer Default Waterfall SVGs.
   - **24 True SM-2 Flashcards** (`Again` / `Hard` / `Good` / `Easy`, keyboard shortcuts `Space`, `1`–`4`, `←`/`→`).
   - **24 Diagnostic MCQs** with distractor trap analysis (`trapNotes`), Wrong-Answer Book, and jump-to-KP pulse highlight.
   - **5 Quantitative Sandboxes**: Beta Hedge & Cross-Hedge, FX IRP & CIA Arbitrage, Hedge Fund 2-and-20 + HWM, BSM Option + Full Greeks + Put-Call Parity + SVG Payoff Curve, and Futures Margin Path (`IM/MM/VM`) + SVG Equity Chart.

5. **Security-Hardened Cloud Sync & Offline Portability**
   - Works 100% offline via IndexedDB (`LocalIndexedDBMaterialsAdapter`) and connects in 3 minutes to **Supabase Free Tier** (`cloud/supabase/`) with private bucket, RLS deny-all, `>= 8`-char salted+peppered passcodes, and atomic per-IP brute-force lockout (`docs/CLOUD_SETUP.md`).
   - 3-Mode Language Switch (`中文` / `双语` / `EN`) + Dual Precision Broadsheet Themes (Archival Light / Deep Slate Dark) + Schema-v2 JSON Progress Backup.

---

## Architecture | 系统架构

```mermaid
flowchart LR
  subgraph Producers["Write-Time Intelligence"]
    AGENT["Local AI Agent<br/>.findeck.json / YAML .md"]
    RAW["Direct Upload<br/>.md .pdf .docx .html .txt"]
  end

  subgraph Core["Pure TypeScript Core (0 DOM / 0 BOM / ES2015)"]
    DATA["src/data/<br/>types · materialsTypes · course data · builtinPolicyGuide"]
    KERNELS["src/core/<br/>documentPack · fileParsers · materialsAnalyzer<br/>sm2 · finance · quiz · search · progress"]
  end

  subgraph Ports["Platform Ports (src/adapters/)"]
    STORAGE["StorageAdapter"]
    MATS["MaterialsRepository"]
  end

  subgraph Targets["Runtime Targets"]
    WEB["Precision Broadsheet Web UI<br/>HubView · Course Views · Policy 6-Panel Engine"]
    MP["WeChat Mini Program / Taro<br/>wx.* Storage & Native Preview"]
  end

  AGENT --> KERNELS
  RAW --> KERNELS
  DATA --> KERNELS
  KERNELS --> STORAGE
  KERNELS --> MATS
  STORAGE --> WEB
  MATS --> WEB
  STORAGE -.-> MP
  MATS -.-> MP
```

Deep architectural evolution analysis (first-principles breakdown, 8 core questions, threat model, and 3-option comparison): [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md).  
Agent `.findeck.json` schema & prompt templates: [`docs/AGENT_INGEST_SPEC.md`](./docs/AGENT_INGEST_SPEC.md).

---

## Quickstart | 快速开始

**Prerequisites**: Node.js `>= 20`. Zero external CDN calls; runs completely offline after install.

```bash
# 1. Install dev dependencies (Vite, TypeScript, Vitest)
npm install

# 2. Start local dev server
npm run dev

# 3. Typecheck & run full unit + integration test suite
npm run typecheck
npm test

# 4. Run public-repo compliance & leak scanner
npm run check:compliance

# 5. Build static production bundle (dist/)
npm run build

# 6. Run 13-invariant mobile layout regression gate (360/390/640/768px) & full headless E2E
npm run verify:mobile
npm run verify:browser
```

---

## Usage & Licensing Boundary | 使用与授权边界

- **Source-Available & Free for Permitted Noncommercial Use (PolyForm Noncommercial 1.0.0)**: Released under the [PolyForm Noncommercial License 1.0.0](./LICENSE) (see [NOTICE](./NOTICE)), whose full text controls all permissions and boundaries. Individual learners, researchers, and eligible noncommercial organizations (as defined in the license) may study, self-host, fork, and extend FinDeck free of charge within the permitted scope.
- **Out-of-Scope & Commercial Licensing**: Uses outside the permitted purposes of the PolyForm Noncommercial License 1.0.0 (which may include commercial deployment, paid redistribution, commercial SaaS hosting, or for-profit training/course bundling depending on entity and purpose under the license text) require separate written authorization from the author. For licensing inquiries or private custom editions, open a non-sensitive inquiry via [GitHub Issues](https://github.com/QWERTY-1213/findeck/issues) or reach the maintainer profile [`QWERTY-1213`](https://github.com/QWERTY-1213) (do not post private/sensitive details publicly). All public demonstrations remain 100% generic and free of any specific institution name.

---

## Contributing & License | 参与贡献与授权协议

Contributions adding new generic document packs, parser edge-case tests, or visualizers are welcome! See [`docs/CONTRIBUTING.md`](./docs/CONTRIBUTING.md) for contributor license terms.

Licensed under the [PolyForm Noncommercial License 1.0.0](./LICENSE) (see [NOTICE](./NOTICE)). Uses outside the license scope require separate written authorization from the author.
