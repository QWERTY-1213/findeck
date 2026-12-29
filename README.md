<div align="center">

# FinDeck

**Bilingual Financial Markets, Derivatives & Risk Management Interactive Workbench**  
**双语金融市场、衍生品与风险管理交互式研习工作台**

[![Live Demo](https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-9A3F25?style=flat-square)](https://qwerty-1213.github.io/findeck/)
[![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178C6?style=flat-square)](#architecture)
[![Zero Runtime Deps](https://img.shields.io/badge/Runtime%20Deps-0-256445?style=flat-square)](#architecture)
[![Offline First](https://img.shields.io/badge/Offline--First-100%25-1B4965?style=flat-square)](#key-capabilities)
[![License: MIT](https://img.shields.io/badge/License-MIT-4E4840?style=flat-square)](./LICENSE)

[Live App](https://qwerty-1213.github.io/findeck/) · [English](#english-overview) · [中文简介](#中文简介) · [Architecture](./docs/ARCHITECTURE.md) · [Cloud Sync Setup](./docs/CLOUD_SETUP.md) · [Mini Program Guide](./docs/MINI_PROGRAM_MIGRATION.md) · [Contributing](./docs/CONTRIBUTING.md)

</div>

---

## English Overview

**FinDeck** is a zero-backend, offline-first interactive learning and quantitative demonstration workbench built for financial markets, derivatives pricing, and quantitative risk management (covering FRM Part I Book 3, CFA Derivatives, and university derivatives curricula).

Instead of passive slide reading, FinDeck unifies **structured bilingual knowledge synthesis**, a **true SM-2 spaced-repetition flashcard engine**, **diagnostic multiple-choice quizzes with distractor trap analysis**, and **5 interactive quantitative sandboxes with live SVG curves** inside an editorial *Precision Broadsheet* interface. Its pure TypeScript hexagonal core (`src/core/` & `src/data/`) contains zero DOM dependencies, enabling direct drop-in reuse inside WeChat Mini Programs or Taro apps without rewriting a single line of business logic.

## 中文简介

**FinDeck** 是一款零后端、纯离线可运行的双语金融市场与衍生品交互式研习工作台，面向金融工程、FRM 一级（Financial Markets & Products）、CFA 衍生品及量化风险管理的学习、自测与课堂直观演示。

项目将**四段式逻辑骨架与双语结构化知识矩阵**、**真实 SM-2 间隔重复记忆卡引擎**、**带干扰项拆解的诊断测验与错题本**，以及 **5 套带实时 SVG 图形的量化公式沙盒**融合于「精密财经报刊（Precision Broadsheet）」双主题界面中。核心计算与调度内核（`src/core/` 与 `src/data/`）保持 **100% 零 DOM 耦合的六边形架构**，可通过极简存储适配器直接平滑迁移至微信小程序或 Taro 端，无需重写任何业务逻辑。

---

## Key Capabilities | 核心能力

1. **Logic Spine & 12 High-Density Knowledge Points (`notes`)**
   - **4-Stage Macro Spine**: `01 No-Arbitrage Pricing` → `02 Risk Transfer` → `03 Credit Isolation` → `04 Extreme Governance`.
   - **6 Curriculum Modules (`m1`–`m6`, 12 KPs)**: Market Microstructure & Intermediaries, Futures Mechanics & Orders, Forward/Futures Pricing & Hedging, Options & Greeks, Swaps/Securitization/Insurance, and CCP Default Waterfall & Regulatory Risk.
   - **Embedded Interactive SVG Diagrams**: Live *Commodity Term Structure* (`Contango` vs `Backwardation` slider for convenience yield `y` and storage cost `u`) and interactive *CCP 4-Layer Default Waterfall* inspector (highlighting why Variation Margin `VM` sits outside the pre-funded waterfall).

2. **True SM-2 Spaced Repetition Engine (`cards`)**
   - **24 Bilingual Flashcards (`c01`–`c24`)**, each linked to an exact Knowledge Point (`kpId`).
   - Full SM-2 state transitions (`easiness >= 1.3`, `intervalDays`, `repetitions`, `lapses`, `dueAt`) with 4 ratings (`Again`, `Hard`, `Good`, `Easy`) and live next-interval previews.
   - `Again` re-queues the card `+3` positions in the active session for immediate reinforcement.

3. **Interactive Diagnostic Quiz & Wrong-Answer Book (`quiz`)**
   - **24 Rigorous Bilingual MCQs (`q01`–`q24`)** with per-module accuracy analytics and an instant `Wrong Book` filter.
   - **Distractor-by-Distractor Trap Analysis (`trapNotes`)** plus one-click jump back to the exact source Knowledge Point with highlight pulse.

4. **5 Quantitative Formula Sandboxes & Live SVG Visualizers (`tools`)**
   - Explicit boundary validation (`T <= 0`, `σ <= 0`, `F·M <= 0`, `NaN` / `Infinity` guards) with zero unhandled runtime exceptions.
   - Live SVG Payoff/BSM Value curves and Daily Margin Equity trajectories.

5. **Materials & Structured Analysis Workbench (`materials`) — Original File + Zero-Cost Analysis + Optional Cloud Sync**
   - Upload `.md`, `.pdf`, `.docx`, `.html`, or `.txt` files (up to 15 MB) with zero external runtime dependencies.
   - **Dual-Pane Reader**: Inspect the **original file preview & download** (XSS-safe Markdown/DOCX rendering, strict `sandbox=""` HTML iframe, native PDF viewer) side-by-side with **deterministic zero-cost structured analysis** (heading outline, executive summary, key takeaways, extracted formulas, exam pitfalls, bilingual glossary, and interactive flashcard drafts — all editable before publishing).
   - **Local + Supabase Cloud Sync**: Works offline out of the box via IndexedDB, and connects in 3 minutes to **Supabase Free Tier** (`cloud/supabase/`) for real-time phone-to-phone sharing with optional **Passcode-Protected Private Materials** (`docs/CLOUD_SETUP.md`).

6. **Cross-Cutting Precision Workbench**
   - **3-Mode Bilingual Switch**: `中文` / `双语 (Bilingual)` / `EN Terms`, persisted locally.
   - **Dual Editorial Themes**: *Archival Paper & Ink* (Light) and *Deep Slate Trading Desk* (Dark).
   - **Global Instant Search (`/`)**: Real-time cross-search across KPs, flashcards, and quizzes.
   - **Versioned JSON Export / Import (`schemaVersion: 2`)**: Safe backup, restore, and automatic migration from legacy v1 progress state.

---

## Architecture | 系统架构

FinDeck follows a strict **Hexagonal (Core / Port / Adapter)** boundary so all domain logic runs identically in modern browsers, Vitest Node environments, and WeChat Mini Programs:

```mermaid
flowchart LR
  subgraph Domain["Pure TypeScript Core (0 DOM / 0 BOM)"]
    CORE["src/core/<br/>sm2 · finance · quiz · search · progress"]
    DATA["src/data/<br/>types · modules · knowledgePoints · flashcards · quizzes"]
  end

  subgraph Ports["Platform Ports (src/adapters/)"]
    STORAGE["StorageAdapter"]
    SYNC["SyncRepository (v2 Port)"]
  end

  subgraph Targets["Presentation & Runtime Adapters"]
    WEB["Web UI (src/ui/ + src/styles/)<br/>WebLocalStorageAdapter"]
    MP["WeChat Mini Program / Taro<br/>MiniProgramStorageAdapter (wx.*)"]
  end

  DATA --> CORE
  CORE --> STORAGE
  CORE --> SYNC
  STORAGE --> WEB
  STORAGE -.-> MP
```

For the full 8-part architectural analysis, risk matrix, SM-2 equations, and 3-option trade-off evaluation, read [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md).

---

## Quantitative Kernels Summary | 量化内核一览

| Sandbox | Core Equations & Capabilities | Boundary Guards |
| :--- | :--- | :--- |
| **1. Beta Hedge & Cross-Hedge** | `N* = (β* - β)·V_A / (F·M)`, minimum-variance hedge ratio `h* = ρ·(σ_S / σ_F)` | `V_A >= 0`, `F > 0`, `M > 0`, `-1 <= ρ <= 1`, `σ_F > 0` |
| **2. FX IRP & CIA Detector** | Annual & continuous Interest Rate Parity `F`, forward points, Covered Interest Arbitrage direction & bps profit | `S > 0`, `T >= 0`, `r_b, r_q > -100%`, `F_mkt > 0` |
| **3. Hedge Fund 2-and-20 + HWM** | Management fee, hard/soft hurdle modes, prior HWM loss-carry recovery (`nav0 = 100 - lossCarry`), net return | `mgmt >= 0`, `0 <= incentive <= 100`, `0 <= lossCarry < 100` |
| **4. BSM Option + Greeks + Parity** | Dividend-adjusted Call/Put, `Δ, Γ, Vega (/1%), Theta (/day), Rho (/1%)`, Put-Call Parity arbitrage detector & 21-point SVG curve | `S, K, σ > 0`, `T >= 0` (`T=0` evaluates exact intrinsic payoff) |
| **5. Futures Margin Path (`IM/MM/VM`)** | Multi-day settlement trajectory, `MM` breach detection, top-up back to `IM`, preset stress scenarios + SVG equity chart | `contracts, M, IM, entry > 0`, `0 <= MM <= IM`, `prices > 0` |

---

## Quickstart | 快速开始

**Prerequisites**: Node.js `>= 20` (verified on Node `26.x`). Zero external CDN calls; works completely offline after install.

```bash
# 1. Install dev dependencies (Vite, TypeScript, Vitest)
npm install

# 2. Start local development server
npm run dev

# 3. Typecheck & run full unit test suite (SM-2, Finance, Quiz, Progress, Curriculum)
npm run typecheck   # or: npx tsc --noEmit
npm test            # or: npx vitest run

# 4. Build production static bundle (dist/)
npm run build

# 5. Preview built bundle locally
npm run preview
```

### Quality & Compliance Gates | 质量与合规检查

```bash
# Scan repository for accidental secrets, PII, local paths, or external CDNs
npm run check:compliance   # or: node scripts/check-compliance.mjs

# Run zero-dependency headless Chromium/Edge E2E verification on Desktop (1440x900) & Mobile (390x844)
npm run verify:browser     # or: node scripts/verify-browser.mjs
```

---

## Keyboard Shortcuts | 快捷键

| Context | Key | Action |
| :--- | :--- | :--- |
| Global | `/` | Focus global instant search |
| Flashcards (`cards`) | `Space` / `Enter` | Flip active flashcard |
| Flashcards (`cards`) | `1` / `2` / `3` / `4` | Rate card: `Again` / `Hard` / `Good` / `Easy` |
| Flashcards (`cards`) | `←` / `→` | Previous / Next card in queue |

---

## Mini Program Portability | 微信小程序平滑内化

Because `src/core/` and `src/data/` strictly avoid `window`, `document`, `HTMLElement`, and `localStorage`, porting FinDeck into a **WeChat Mini Program** or **Taro** project requires only implementing a ~20-line `MiniProgramStorageAdapter` wrapping `wx.getStorageSync` / `wx.setStorageSync` / `wx.removeStorageSync` against `StorageAdapter`.

See the step-by-step migration blueprint and code snippets in [`docs/MINI_PROGRAM_MIGRATION.md`](./docs/MINI_PROGRAM_MIGRATION.md).

---

## Usage & Licensing Boundary | 使用与授权边界

- **Open-Source & Free Personal Use**: Released under the [MIT License](./LICENSE). Individual learners, educators, and open-source contributors are welcome to study, self-host, fork, and extend FinDeck free of charge.
- **Institutional / Private Deployments**: Custom institutional deployments, private curriculum licensing, or tailored campus/enterprise editions are handled privately by the author outside this public repository.

---

## Contributing & License | 参与贡献与开源协议

Contributions adding curriculum depth, edge-case tests, or quantitative visualizers are welcome! Please read [`docs/CONTRIBUTING.md`](./docs/CONTRIBUTING.md) before opening a pull request.

Licensed under the [MIT License](./LICENSE).
