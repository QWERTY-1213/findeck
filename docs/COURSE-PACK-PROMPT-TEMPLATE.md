# 网页原始笔记 → FinDeck 结构化课程包（`findeck-course/v2`）标准转换流程

> **目标**：把任意学习网页复制的原始笔记、讲义或 Markdown，一次性转化为与《金融市场与衍生品》《会计学原理》《马原》同构的 FinDeck 交互课程（模块精讲笔记 + 图随数动逻辑图 + SM-2 主动回忆闪卡 + 干扰项排雷模拟卷），直接粘贴或拖入 FinDeck 网页即用，**无需改源码、无需重发站点、运行 0 Token 费用**。

---

## 一、三步极速上手（约 2 分钟 / 门课）

1. **复制原始笔记**：从学习网页直接全选复制原始笔记文本。
2. **发给任意 AI 转结构化 JSON**：把下方【标准转换提示词】+ 你的原始笔记一起发给 Gemini / DeepSeek / ChatGPT / Claude，拿到纯 JSON。
3. **贴进 FinDeck 网页秒变工作台**：
   - 打开 FinDeck → 点左侧 `+ 导入文档` → 点 **「粘贴 AI 生成的课程包 JSON（免建文件）」**（或存为 `<slug>.findeck.json` 拖入拖拽区）；
   - 点 **「校验并载入 JSON 知识包」** → 核对统计数无误 → 点 **「保存 / 发布为交互课程」**；
   - 发布后自动进入完整课程工作台（含核心笔记、SM-2 记忆卡、实战测验与错题本），支持本地离线持久化与云端多端同步。

> **本地可选预检（命令行零费用体检）**：
> ```bash
> npm run validate:pack -- path/to/your-course.findeck.json
> ```

---

## 二、标准 AI 转课提示词（直接全选复制）

```text
你是 FinDeck 学科课程架构师。请把我粘贴的原始笔记（网页复制文本/Markdown）提取、重构并优化为一份严格符合 "findeck-course/v2" 协议的 JSON 课程包（直接输出纯 JSON，不要附带寒暄或多余解释）。

【硬性结构与质量门控】
1. 顶层必填：
   - "schema": "findeck-course/v2"
   - "slug": 2–24 位小写英文短标识（如 "macro" / "corp-fin"，严禁使用 frm / acct / marx）
   - "titleZh": 课程中文名；"groupZh": 二级科目分组名；"summaryZh": 课程总览（<=500字）
   - "bilingual": false；"visibility": "public"；"tags": 最多 7 个主题标签
2. "modules"：拆成 1–6 个逻辑递进模块（完整一门课推荐 6 模块，单专题 2–4 模块），id 依次 "m1".."m6"，含 code / titleZh / summaryZh。
   "spine"：2–4 个核心逻辑主线里程碑节点（step: "01".."04", mod, titleZh, subtitleZh）。
3. "knowledgePoints"（完整课程建议 12–18 个，单专题建议 3–8 个）：
   - "id" 必须严格带前缀 "kp-<slug>-m<N>-<序号>"（如 "kp-macro-m1-1"），"mod" 须与 modules 一致；
   - "essenceZh"：1–2 句直切底层机制的人话总括（先讲本质再展开）；
   - "headersZh"（>=2 列）+ "rows": [{ "zh": [...], "en": [] }]（>=2 行，每行列数与 headersZh 严格相等）；
   - "formula"：核心公式或记忆口诀（纯文本，无公式留 ""）；
   - "pitfallZh"：2–4 条真实考场高频误区与反直觉陷阱；
   - 至少 50% 的考点附带 "figure": { "kind": "flow" | "cycle", "titleZh": "...", "nodesZh": ["步骤1", "步骤2", "步骤3", "步骤4"], "captionZh": "一句图解说明" }。
4. "flashcards"（SM-2 主动回忆闪卡；完整课 24–36 张，单专题 6–12 张）：
   - "id" 必须为 "<slug>-c01".."<slug>-cNN"，"kpId" 与 "mod" 指向真实考点；
   - "qZh" / "aZh" / "takeawaysZh" 严格纯文本（允许 \n 换行，严禁出现任何 HTML 标签或 ** 粗体符号）。
5. "quizzes"（4 选 1 模拟卷；完整课 24–40 题，单专题 6–12 题）：
   - "id" 必须为 "<slug>-q01".."<slug>-qNN"，"kpId" 与 "mod" 指向真实考点；
   - "optsZh" 严格 4 个不重复选项，"ans"（0/1/2/3）在 A/B/C/D 间均衡分布（单项不超过 40%）；
   - "expZh" 以 "正确选 A/B/C/D。" 开头，"trapNotesZh" 以 "排雷：" 开头逐项点破干扰项为什么错。
6. 写作口径：
   - 面向大二学生，像懂行前辈复盘手记一样直切重点、具体举数字/反例，禁止客服腔、拔高套话与装饰性 Emoji；
   - 公开课程包严禁包含真实高校名称、学号、教师私人联系方式或任何密钥。

--- 以下为待转换的原始笔记文本 ---
【把网页复制的笔记贴在这里】
```

---

## 三、最小合法骨架速查

```json
{
  "schema": "findeck-course/v2",
  "slug": "macro",
  "titleZh": "宏观经济学核心精讲",
  "groupZh": "经济学",
  "summaryZh": "围绕国民收入核算、IS-LM 与菲利普斯曲线构建大二期末高频复习体系。",
  "bilingual": false,
  "visibility": "public",
  "tags": ["宏观经济学", "IS-LM", "期末复习"],
  "modules": [
    { "id": "m1", "code": "M1", "titleZh": "国民收入与乘数", "titleEn": "", "summaryZh": "GDP 三法核算与支出乘数", "summaryEn": "" }
  ],
  "spine": [
    { "step": "01", "mod": "m1", "titleZh": "产出核算", "titleEn": "", "subtitleZh": "支出法与收入法恒等", "subtitleEn": "" }
  ],
  "knowledgePoints": [
    {
      "id": "kp-macro-m1-1",
      "mod": "m1",
      "modLabelZh": "M1 · 国民收入与乘数",
      "modLabelEn": "",
      "anchor": "M1-1 · GDP 支出法",
      "titleZh": "GDP 支出法四项构成与存货投资口径",
      "titleEn": "",
      "essenceZh": "GDP 只统计本期新生产的最终产品价值，二手交易与金融资产买卖不计入。",
      "essenceEn": "",
      "headersZh": ["项目", "计入内容", "易错排除项"],
      "headersEn": [],
      "rows": [
        { "zh": ["消费 C", "居民购买耐用品、非耐用品与服务", "居民买新房计入投资 I 而非 C"], "en": [] },
        { "zh": ["投资 I", "固定资产投资、新建住房与存货变动", "买股票债券属金融资产转移，不计入 GDP"], "en": [] }
      ],
      "formula": "Y = C + I + G + (X - M)",
      "pitfallZh": "高频考坑：政府转移支付（如低保、养老金）不对应当期生产，不计入政府购买 G。",
      "pitfallEn": "",
      "figure": {
        "kind": "flow",
        "titleZh": "GDP 归类判定链",
        "nodesZh": ["是否本期新生产", "是否最终产品", "是否经市场交易", "归入 C / I / G / NX"],
        "captionZh": "逐关过滤二手品、中间品与政府转移支付。"
      }
    }
  ],
  "flashcards": [
    {
      "id": "macro-c01",
      "kpId": "kp-macro-m1-1",
      "mod": "m1",
      "qZh": "居民买一套新建商品房和买一套二手房，各自如何计入当期 GDP？",
      "qEn": "",
      "aZh": "新建商品房计入投资 I（而非消费 C）；二手房本身不计入当期 GDP，但交易产生的中介佣金属当期新服务，计入消费 C。",
      "aEn": ""
    }
  ],
  "quizzes": [
    {
      "id": "macro-q01",
      "kpId": "kp-macro-m1-1",
      "mod": "m1",
      "topicZh": "GDP 核算口径",
      "topicEn": "",
      "qZh": "下列哪项交易应直接计入本年度中国 GDP？",
      "qEn": "",
      "optsZh": [
        "居民在二级市场买入 10 万元上市公司股票",
        "政府向困难家庭发放 5 亿元生活补贴",
        "汽车厂本年新生产但年底尚未售出的 200 辆整车",
        "大学生出售去年购买的二手笔记本电脑"
      ],
      "optsEn": ["", "", "", ""],
      "ans": 2,
      "expZh": "正确选 C。本年新生产但未售出的产品计入企业存货投资（投资 I 的组成部分），属于当期新增产出。",
      "expEn": "",
      "trapNotesZh": "排雷：A 股票买卖属金融资产所有权转移；B 转移支付无对应产出；D 二手电脑已在去年计入，重复计算会虚增 GDP。",
      "trapNotesEn": ""
    }
  ]
}
```
