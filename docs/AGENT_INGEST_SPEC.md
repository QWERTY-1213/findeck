# FinDeck Agent Deep-Read & Ingestion Specification (`findeck-pack/v1`)

> **Core Pattern**: **Agent-Side Deep Intelligence + Client-Side Deterministic Rendering**.  
> Let your local AI Agent (Gemini, Antigravity, Claude, Codex, or any LLM paired with `pdf2md` / OCR) read raw 40-page PDFs, Word handbooks, or slide decks *once*, output a schema-validated **`.findeck.json`** (or YAML-frontmatter **`.md`**) knowledge pack, and drop it into FinDeck alongside the optional original file. Every learner then gets rich interactive red lines, decision trees, checklists, flashcards, and quizzes at **zero runtime token cost** and **100% offline reliability**.

---

## 1. Supported Ingestion Channels

| Channel | File Format | Best For | Original File Side-by-Side |
| :--- | :--- | :--- | :--- |
| **Channel A0 — Interactive Course Pack (`findeck-course/v2`)** | `*.findeck.json` or direct pasted JSON (`"schema": "findeck-course/v2"`) | Full or topic university courses converted from web-copied notes/MD by an AI Agent into FinDeck's native Course Workbench (modules, essence + comparison tables, figure-beside-data, SM-2 flashcards, distractor-analyzed quizzes). | Rendered natively in the full Course Workbench (never downgraded to plain MD); 3-tier lossless hydration (L1 inline `<=112 KB` / L2 `rawText` / L3 Storage blob up to `2 MB`). See `docs/COURSE-PACK-PROMPT-TEMPLATE.md`. |
| **Channel A1 — Canonical Agent Pack (`findeck-pack/v1`)** | `*.findeck.json` (or `.json` with `"schema": "findeck-pack/v1"`) | High-precision `policy` handbooks and complex `general` briefings produced by an AI Agent. | Optional paired original file (`.pdf` / `.docx` / `.md` / `.html` / `.txt`) OR structured `policy.clauses` / `rawText` rendered directly. |
| **Channel A2 — Frontmatter Markdown** | `*.md` with leading YAML `--- ... ---` block | Human-editable policy notes & reference attachments using Markdown sections (`## 核心红线`, `## 条件判定`, `## 办事流程`, `## 材料清单`, `## 常见问答`). | Full Markdown source rendered in the Original pane with automatic clause & heading anchors. |
| **Channel B — Raw Document Upload** | `.md` / `.pdf` / `.docx` / `.pptx` / `.html` / `.txt` (`<= 15 MB`) | Instant zero-cost drag-and-drop for reference attachments & handbooks (note: uploading raw `.md` into `学科课程` triggers the Course Structure Guardrail recommending `findeck-course/v2` conversion). | Native PDF viewer, XSS-safe Markdown/DOCX/PPTX renderer, or zero-script CSP `sandbox=""` HTML preview. |

---

## 2. Canonical `.findeck.json` Schema (`findeck-pack/v1`)

### 2.1 Top-Level Envelope

```ts
export interface FinDeckDocumentPackV1 {
  schema: 'findeck-pack/v1';          // REQUIRED exact string
  docType: 'course' | 'policy' | 'general'; // REQUIRED polymorphic discriminator
  title: string;                      // Max 140 chars
  domainLabel?: string;               // e.g. "学籍与评奖评优" | "宏观经济学" | "竞赛申报指南"
  moduleTag?: 'general' | 'm1' | 'm2' | 'm3' | 'm4' | 'm5' | 'm6';
  visibility?: 'public' | 'private';  // Default 'public'; private requires >=8 char passcode in UI
  tags?: string[];                    // Up to 8 concise tags
  summary: string;                    // Max 600 chars executive overview
  outline?: Array<{
    level: 1 | 2 | 3 | 4;
    text: string;
    anchor: string;                   // ASCII/CJK slug, e.g. "clause-12" or "sec-1"
  }>;
  keyPoints?: string[];               // Up to 16 crisp takeaways (plain text)
  formulas?: string[];                // Up to 16 equations / numerical rules
  pitfalls?: string[];                // Up to 12 exam traps or common mistakes
  glossary?: Array<{
    termZh: string;
    termEn: string;
    definition: string;
  }>;
  flashcardDrafts?: Array<{
    q: string;                        // Plain text only (zero HTML)
    a: string;                        // Plain text only (zero HTML)
  }>;
  courseQuizzes?: Array<{             // For docType === 'course'
    id: string;
    question: string;
    options: [string, string, string, string];
    answerIndex: 0 | 1 | 2 | 3;
    explanation: string;
    trapNote?: string;
  }>;
  policy?: {                          // REQUIRED when docType === 'policy'
    scope: {
      audience: string;               // Who is covered
      effectiveDate: string;          // Version / effective window
      issuingBody: string;            // Generic department role (avoid sensitive org info in public packs)
      summary: string;
    };
    redLines: Array<{
      id: string;                     // e.g. "rl-1"
      severity: 'must-not' | 'must';  // 'must-not' = 红线禁区, 'must' = 必守底线
      title: string;
      detail: string;
      consequence: string;
      clauseRef: string;              // e.g. "第12条"
      clauseAnchor?: string;          // Must match an item in `clauses[].id`, e.g. "clause-12"
    }>;
    decisionRules: Array<{
      id: string;                     // e.g. "dr-1"
      scenario: string;               // Category filter chip, e.g. "评奖评优" | "考试与缓考"
      condition: string;              // IF condition
      outcome: string;                // THEN result
      eligibilityTag: 'eligible' | 'conditional' | 'ineligible';
      exceptions?: string;
      clauseRef: string;
      clauseAnchor?: string;
    }>;
    procedures: Array<{
      step: number;                   // 1, 2, 3...
      title: string;
      actor: string;                  // e.g. "学生本人" | "学院评审组"
      deadline: string;               // e.g. "开考前 / 公示期3日内"
      action: string;
      clauseRef?: string;
      clauseAnchor?: string;
    }>;
    checklist: Array<{
      id: string;                     // Unique stable ID for user checkbox persistence
      label: string;
      required: boolean;
      note?: string;
      clauseRef?: string;
    }>;
    faqs: Array<{
      id: string;
      question: string;
      answer: string;
      trapWarning?: string;           // Counter-intuitive trap alert
      clauseRef?: string;
      clauseAnchor?: string;
    }>;
    clauses?: Array<{                 // Original article reference for dual-pane jump
      id: string;                     // e.g. "clause-12" (target for clauseAnchor)
      clauseNo: string;               // e.g. "第十二条"
      chapter: string;                // e.g. "第三章 考核与诚信"
      title: string;
      body: string;
    }>;
  };
  rawText?: string;                   // Optional Markdown or plain text original excerpt (<= 120,000 chars)
}
```

### 2.2 Security & Validation Constraints

FinDeck's pure-TypeScript validator (`src/core/documentPack.ts`) enforces strict invariants on every imported pack:
1. **Zero Prototype Pollution**: Any JSON key matching `__proto__`, `constructor`, or `prototype` is rejected immediately.
2. **Zero Executable HTML**: Every string field is rendered exclusively via DOM `textContent` or `renderSafeMarkdown()`; HTML tags or `javascript:` URLs are neutralized.
3. **Bounded Payload Sizes**: Analysis JSON is capped at `128 KB`, `rawText` at `120,000` characters, and individual arrays have explicit count/length limits so malicious or oversized packs cannot freeze mobile browsers.
4. **Anchor Consistency**: `clauseAnchor` IDs are normalized to safe `[A-Za-z0-9_-]` slugs so clicking any red line, decision rule, step, or FAQ scrolls deterministically to the exact article card in the Original pane.

---

## 3. Minimal Valid Examples

### 3.1 `policy` Pack Example (`scholarship-guide.findeck.json`)

```json
{
  "schema": "findeck-pack/v1",
  "docType": "policy",
  "title": "本科生综合奖学金与竞赛加分通用指南",
  "domainLabel": "评奖评优 · 规章指南",
  "summary": "明确综合奖学金参评前置门槛、挂科一票否决边界、加分材料清单与公示申诉时限。",
  "tags": ["奖学金", "综合测评", "评优红线"],
  "policy": {
    "scope": {
      "audience": "全日制普通本科在校生（不含当学年休学或保留学籍人员）",
      "effectiveDate": "2026 通用参考版",
      "issuingBody": "学生工作与教务评审通用口径",
      "summary": "用于学年综合奖学金资格初筛、材料核验与公示复议流程对照。"
    },
    "redLines": [
      {
        "id": "rl-1",
        "severity": "must-not",
        "title": "必修课首考不及格触发综合奖学金一票否决",
        "detail": "当学年任一必修课程首次考核成绩低于60分，即使后续补考或重修通过，仍取消当学年综合奖学金参评资格。",
        "consequence": "直接失去综合奖学金资格（单项进步或专项奖按各自细则另计）",
        "clauseRef": "第5条",
        "clauseAnchor": "clause-05"
      }
    ],
    "decisionRules": [
      {
        "id": "dr-1",
        "scenario": "资格初筛",
        "condition": "全学年必修与限选课首考均及格 + 无违纪处分 + 体测达标 + 综测排名前20%",
        "outcome": "符合综合奖学金参评资格，进入等级评定排序",
        "eligibilityTag": "eligible",
        "exceptions": "体测申请免测须提前留存医院证明及审批表",
        "clauseRef": "第5条",
        "clauseAnchor": "clause-05"
      }
    ],
    "procedures": [
      {
        "step": 1,
        "title": "个人自查与系统申报",
        "actor": "学生本人",
        "deadline": "评奖通知发布后 5 个工作日内",
        "action": "核对教务成绩单，上传竞赛获奖证书与社会实践证明扫描件。",
        "clauseRef": "第9条",
        "clauseAnchor": "clause-09"
      }
    ],
    "checklist": [
      {
        "id": "ck-1",
        "label": "当学年官方电子成绩单（含 GPA 与首考标记）",
        "required": true,
        "note": "直接从教务系统导出 PDF，保留防伪水印",
        "clauseRef": "第9条"
      }
    ],
    "faqs": [
      {
        "id": "faq-1",
        "question": "补考考了 85 分，还能申评综合奖学金吗？",
        "answer": "不能。绝大多数高校综合奖学金以“首考无不及格”为硬门槛，补考仅用于取得学分。",
        "trapWarning": "切勿把“成绩单已显示及格”误认为满足评奖条件。",
        "clauseRef": "第5条",
        "clauseAnchor": "clause-05"
      }
    ],
    "clauses": [
      {
        "id": "clause-05",
        "clauseNo": "第五条",
        "chapter": "第二章 参评条件与一票否决",
        "title": "综合奖学金基本资格",
        "body": "参评学生须遵守校纪校规、当学年无纪律处分，所修必修课与限定选修课首次考核全部及格，且体质健康测试达标。"
      },
      {
        "id": "clause-09",
        "clauseNo": "第九条",
        "chapter": "第三章 申报、审核与公示",
        "title": "材料申报与公示复议",
        "body": "符合条件的学生须在规定截止时间前于评审系统提交成绩单与加分佐证；评审结果公示不少于 3 个工作日，逾期不再受理申诉。"
      }
    ]
  }
}
```

### 3.2 YAML-Frontmatter Markdown Example (`.md`)

```markdown
---
docType: policy
title: 实验课安全与设备借用规范
domainLabel: 实验室管理
audience: 全体进室本科生与研究生
effectiveDate: 2026版
tags: 实验室, 安全红线, 设备借用
---

# 实验课安全与设备借用规范

## 核心红线
- 严禁未经安全培训独立操作高压或高温实验设备（第3条）。
- 必须在借用归还截止前完成设备点检与签字确认（第8条）。

## 条件判定
- 凡通过线上安全考试（>=90分）且签署安全承诺书者，可申请门禁授权。
- 若存在违规带离耗材或未登记操作记录，暂停实验室使用权限一学期。

## 办事流程
1. 登录实验教学平台完成安全准入考试（开学第1周）。
2. 提交指导教师签字的《设备借用申请表》（提前2个工作日）。

## 第三条 安全准入
所有人员进入实验室前必须完成准入培训与考核，严禁私自代刷门禁。

## 第八条 归还验收
设备归还时须由值班管理员核验外观与开机状态并签字销账。
```

---

## 4. Copy-Paste Agent Deep-Read Prompt Templates

### 4.1 Template A — Policy / Regulation Handbook (`docType: "policy"`)

> Recommended pipeline: Run `pdf2md` (or multimodal document reading) on the source PDF/DOCX first, then feed the extracted text with the prompt below to your local Agent to generate `<name>.findeck.json`.

```text
你是资深高校规章制度拆解专家。请完整精读我提供的规章/手册全文，严格输出一份合法的 UTF-8 JSON（仅输出 JSON，不要包裹解释文字），完全符合 FinDeck `findeck-pack/v1` 协议：

【核心要求】
1. 顶层必须包含：
   - "schema": "findeck-pack/v1"
   - "docType": "policy"
   - "title"、"domainLabel"、"summary"（<=300字）、"tags"
   - "policy": { scope, redLines, decisionRules, procedures, checklist, faqs, clauses }
2. 六大板块必须颗粒度拉满、零空话、零编造：
   - scope：明确适用对象、排除人群、生效口径与部门角色。
   - redLines（4~8条）：严格区分 "must-not"（一票否决/红线禁区）与 "must"（必守截止线/硬前置），写清 consequence 与准确 clauseRef / clauseAnchor。
   - decisionRules（6~12条）：拆成清晰的 If-Then 规则，按 scenario 归类，标注 eligibilityTag（"eligible" | "conditional" | "ineligible"），补齐 exceptions（例外或一票否决）。
   - procedures（3~7步）：按时间先后拆解办理步骤，标清 actor（办理角色）和 deadline（时间节点）。
   - checklist（4~10项）：列出必须/按需准备的具体表单、盖章件或电子材料，写清易错备注。
   - faqs（4~8条）：直击学生最容易踩坑的反直觉问题，每条给出 trapWarning。
   - clauses：保留关键原条款（id 格式严格为 "clause-01"、"clause-12"），确保所有 clauseAnchor 都能一一命中 clauses[].id。
3. 严禁在 JSON 字符串中写入 HTML 标签；严禁遗漏关键数字、比例、学分或截止天数；若原文件未写明某口径，明确标注「以当年正式通知为准」，绝不臆造。
4. 建议在顶层附带完整可读原文 `"rawText"`（或在导入 FinDeck 时附挂原始 `.pdf`/`.docx`/`.md`/`.html` 原件），以便学习者在右栏「原文件」区直接以原格式打开并使用原文件内全文搜索与高亮定位核对每一句出处。
```

### 4.2 Template B — Course Deck / Exam Syllabus (`docType: "course"`)

```text
你是双语学科教学与命题诊断专家。请精读我提供的课程讲义/课件全文，输出一份严格合法的 `findeck-pack/v1` JSON（仅输出 JSON）：

1. 顶层："schema": "findeck-pack/v1", "docType": "course", "title", "domainLabel", "summary", "tags"。
2. 必含字段：
   - "outline": 章节骨架（level 1..4, text, anchor）
   - "keyPoints": 6~12 条抓本质的核心结论（拒绝复述目录废话）
   - "formulas": 核心公式与变量约束（纯文本数学表达）
   - "pitfalls": 4~8 条考场高频易错点与反直觉陷阱
   - "glossary": 6~15 条中英术语对照（termZh, termEn, definition）
   - "flashcardDrafts": 6~12 张高区分度主动回忆闪卡（q, a 均为纯文本）
   - "courseQuizzes": 4~8 道四选一诊断题（id, question, options[4], answerIndex 0..3, explanation, trapNote 拆解干扰项为什么错）
3. 严禁 HTML 标签，严禁编造原文中不存在的定理或数字。
```

### 4.3 Template C — General Research / Briefing Document (`docType: "general"`)

```text
请精读我提供的长文档/报告，输出合法的 `findeck-pack/v1` JSON（"schema": "findeck-pack/v1", "docType": "general"）：
提取 "title"、"domainLabel"、"summary"、"outline"、"keyPoints"（核心论点与实证数据）、"formulas"（关键指标/公式）、"pitfalls"（隐含前提/边界限制）、"glossary"（核心术语）及 "flashcardDrafts"（关键结论自测卡）。纯文本输出，零 HTML 标签。
```

---

## 5. Importing into FinDeck

1. Open FinDeck -> **总览导航 (Directory Hub)** -> click **导入知识包 / 原文件** (or go to **资料与规章** -> **上传 / 导入**).
2. Drop your `.findeck.json` file into the uploader:
   - FinDeck validates the schema locally at zero cost and previews all extracted sections (`redLines`, `decisionRules`, `procedures`, `checklist`, `faqs`, `courseQuizzes`, etc.).
   - *(Optional)* Attach the original `.pdf` / `.docx` / `.md` / `.html` file in the **"附挂原文件（可选）"** slot so learners can read your Agent-analyzed structure on the left and download/inspect the exact original PDF/DOCX on the right.
3. Choose **公开可见** or **口令私密（>= 8 位）** and publish to Local IndexedDB or your connected Supabase Cloud.
