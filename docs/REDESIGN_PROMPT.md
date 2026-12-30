# FinDeck v3.1 主控改版提示词（Product & Engineering Redesign Prompt）

> 本文档为 FinDeck 多类型高校文档拆解与交互知识工作台的**可复用主控改版提示词**（100% 通用脱敏版）。在 v3.0「全局导航总台 + 多态文档引擎 + Agent 精读协议 + 云端隔离」的基础上，正式纳入 **首页目录即时搜索、首页目录美学重塑、原文件区直接打开原格式、原文件内独立全文搜索与高亮定位** 四大核心升级要求。

---

## 可直接复用的完整改版提示词

```markdown
在现有 `findeck/` 工程（GitHub 公开仓库 `QWERTY-1213/findeck`）的基础上，将 FinDeck 持续演进并改版为高审美、低摩擦的「多类型高校文档拆解与交互知识工作台（支持学科课件、规章制度、办事手册及通用资料）」，完成架构演进更新、全量代码升级落地、双轮独立红队审校与双端无头浏览器视觉验收，并推送至 GitHub 公开仓库触发 GitHub Pages 自动上线。

从前置架构分析到后续全部落地开发（代码架构、多态数据协议、Agent 拆解协同链路、首页目录检索与审美重构、原文件原格式直开与文内全文搜索、交互细节、性能优化、安全防护、开源工程化与文档质量）均须严格高标准执行（充分打磨，绝不降标、绝不敷衍、绝不留半成品）。该项目需同时满足正式学习/查规章使用、向老师与外界演示、冲击开源社区高标杆影响力，以及便于后续无缝内化为复习小程序的架构要求；公开仓库与网页面向个人免费使用，机构授权由作者私下授予，所有公开内容、示范数据与 README 中严禁写明任何特定高校名称或敏感内部信息。

## Requirements

### R1. 第一性原理与系统架构演进（先立契约后改码）
在编码前更新 `docs/ARCHITECTURE.md` 与 `docs/AGENT_INGEST_SPEC.md`，基于四大第一性原理（「读写与智能分离」「多态文档模型」「导航总台优先」「公开壳与私有内容隔离」）完整覆盖：
1. 从单科复习演进为「多类型文件（课件 + 规章制度 + 手册）+ Agent 拆解 + 可检索全局导航目录 + 原格式直开与文内搜索」要解决的本质问题；
2. 核心用户画像（学生日常复习/查规章、教师与教务演示、开源贡献者、未来小程序端用户）；
3. MVP 核心能力边界与明确非目标（Non-Goals）；
4. 安全与体验风险矩阵（含多格式解析 XSS/Zip-Bomb、原格式直开同源脚本隔离、HTML/DOCX 文本高亮防实体破坏与防 ReDoS、AI 拆解限流、私密规章越权防爆破、移动端性能与 iOS/微信 WebView 兼容）；
5. 多态数据结构（`DocumentPack` / `course` / `policy` / `general`）、纯 TS 原格式渲染与文内检索内核、前端导航视图与可选 Supabase 云端拆分；
6. 架构边界硬约束：`src/core/` 与 `src/data/` 保持 100% 零 DOM、零浏览器全局变量、ES2015 兼容（通过自动化可移植性单测），便于零业务重写内化至微信小程序/Taro。

### R2. 高水准落地开发与视觉交互升级

#### R2-1. 首页全局导航与可搜索高质感目录（Navigation Hub & Searchable Directory）
- 顶级首页 **「总览导航 / Directory Hub」** 作为整个网站的总索引与目录中枢（桌面端置于侧边栏首位 + 顶层面包屑；移动端适配清晰底部导航与一键回总目录）：
  - **首页目录内置即时搜索功能（新增核心要求）**：
    - 在首页目录核心区内置专属**目录搜索与聚合过滤栏**，支持输入关键词实时联动筛选「文档直达矩阵」与「跨全库统一目录树」，输入过程绝不丢失焦点；
    - 实时展示命中统计（如命中文档数与节点数），对匹配的文档标题、摘要、模块、知识点、规章红线、条号与目录节点进行清晰的 `<mark>` 关键词高亮，支持一键清空与按领域/文体联动过滤；
    - 跨全库统一目录树内置分组折叠/展开、类型标签筛选与节点直达跳转，同时保留全局 `/` 快捷键秒搜。
  - **首页目录视觉美学重塑（新增核心要求）**：
    - 升华 **Precision Broadsheet（纸感编辑部报刊风）** 浅/深双主题，彻底去除「AI 精装模板味」（禁超大假粗标题、禁冗长双语机械拼接堆砌、禁五彩粗框徽章泛滥、禁装饰性系统 Emoji）；
    - 优化首屏信息密度与呼吸感：将冗余大块分区卡收束为克制、精致的**报刊编辑部导览条 + 分域标签带 + 进度微条**，使「目录搜索栏」「文档直达矩阵」「统一目录树」在首屏到次屏形成清晰的视觉动线；
    - 字体字重克制清晰（正文与卡片标题 `500/600`，优化 Windows 字体回退不出现宋体假粗锯齿）；统一目录树采用精致的**层级细引导线、等宽编号徽标、可折叠分支与克制悬停反馈**；
    - 每张文件卡片提供清晰的一键直达入口（含课程「知识精讲 / SM-2 / 测验 / 沙盒」、规章「核心红线 / 条件判定树 / 流程清单 / FAQ / 原文条款」，以及**一步直达「原文件 / 原格式」**入口）。

#### R2-2. 多态文档拆解体系（`course` · `policy` · `general`）
- 基于 `docType` 驱动多态渲染与分析引擎：
  - **`course`（学科课件型）**：完整保留并打磨双语金融市场与衍生品四大模块（4 阶逻辑骨架 + 6 模块 12 考点 + 互动 SVG、24 张真 SM-2 闪卡、24 道带干扰项拆解诊断测验与错题本、5 套边界全防护量化沙盒 + 实时 SVG 曲线），支持导入外部 `course` 知识包；
  - **`policy`（规章制度/办事手册型）**：6 大专属结构化板块（适用口径、红线禁区与必守底线、10 秒交互式 If-Then 条件判定矩阵、办事流程时间轴与持久化勾选清单、反直觉避坑 FAQ、双栏原文条款直跳）；
  - **`general`（通用资料型）**：摘要、层级目录、核心要点、公式与量化指标、双语术语表、自测闪卡草稿、原格式预览与下载；
  - **双旗舰通用脱敏示范**：预置金融衍生品课程示范与 100% 通用脱敏的《大学生学籍管理与评奖评优通用规章指南》。

#### R2-3. 原文件区原格式直开、文内搜索与双通道导入（核心升级）
- **原文件区直接打开原格式（新增核心要求）**：
  - 原文件面板（Original Pane）必须支持**直接查看与打开原文件的原本格式**，不再被结构化条款或纯文本强行遮挡：
    - 提供清晰的视图切换：**「原格式视图」 / 「结构条款对照」（规章类可选） / 「纯文本源码」**；
    - **`.pdf`**：内嵌浏览器原生 PDF 阅读器 + 一键**「新标签页直接打开原格式 PDF ↗」**（支持原生工具栏与搜索）；
    - **`.docx`**：内置零依赖纯 TS **高保真 Word A4 原格式排版渲染器**（解析 OOXML 粗体、斜体、下划线、对齐、标题层级、列表与表格），支持一键**「新标签页原格式版式打开 ↗」**与下载原生 `.docx`；
    - **`.html`**：零脚本零外链 CSP 安全沙盒（`sandbox=""`）原样视觉渲染 + **全屏原格式安全阅读浮层**（严禁同源执行上传脚本）；
    - **`.md` / 内置规章示范**：报刊级排版原格式渲染 + 一键**「新标签页原格式版式打开 ↗」** + 原件导出；
    - **`.txt` / `.json`（`.findeck.json`）**：带行号 / 格式化原格式预览 + 一键**「新标签页打开原格式 ↗」**（原生安全 MIME）；
    - 支持任意格式一键进入**「全屏原文件阅读器」**，并优化桌面端工作台布局（释放左侧空置列表栏宽度，让「结构拆解 + 原文件」双栏拥有充裕的阅读视野）。
- **原文件内独立全文搜索功能（新增核心要求）**：
  - 原文件面板顶部（及全屏原文件阅读浮层内）常驻独立的**原文件内全文搜索工具栏**：
    - 支持实时关键词检索（输入不丢焦点）、命中计数 **`第 X / Y 处`**、**`↑ 上一处` / `↓ 下一处`** 循环定位（支持 `Enter` / `Shift+Enter` 快捷键）与一键清空；
    - 对 Markdown / DOCX 原格式 / 规章原文条款 / 纯文本 / JSON 在原位进行 **实体安全、零 XSS 的 `<mark>` 高亮**并自动平滑滚动居中定位当前命中项；
    - 对沙盒 HTML 在纯 TS 阶段进行零脚本安全 `<mark>` 高亮注入并同步提供可点击的匹配片段索引；
    - 对 PDF 提供基于全文索引的**匹配片段定位器**（展示上下文命中片段与计数），并在原生 PDF 打开链接中附加 `#search=` 参数辅助定位。
- **双通道导入与 Agent 协同**：
  - 通道 A：`.findeck.json`（`findeck-pack/v1`）与 YAML Frontmatter `.md`，支持可选附挂原始 `.pdf`/`.docx`/`.md`/`.html` 原文件以便右栏直接按原格式打开与检索；
  - 通道 B：`.md`/`.pdf`/`.docx`/`.html`/`.txt`（≤ 15 MB）零费用纯前端解析 + 可选作者专属云端 AI 深度拆解接口（`POST /materials/analyze-ai`，未配 Key 时优雅降级）。

#### R2-4. 双端排版与微交互规范
- 保持 Precision Broadsheet 浅/深双主题一致的质感，桌面端（`1440×900`）与移动端（`390×844`）均须 0 横向溢出、0 挤压重叠、0 假粗发虚，并经真实无头浏览器截图肉眼核查确认。

### R3. 仓库隔离、云端安全与公开合规红线
- GitHub 仓库内容严格限定在 `findeck/` 独立项目内，绝不包含任何特定高校名称、内部策划/行政文件、隐私数据、密钥/账密或商业收费引流。
- 严格遵守零 XSS（`highlightSafeHtml`、`renderRichDocxHtml`、独立新标签页原格式均须经安全转义与严格 CSP 锁定，上传 HTML 绝不脱离沙盒在同源执行脚本）、防 Zip-Bomb（20 MB 上限）、防原型污染与防 ReDoS 线性扫描。

### R4. 工程化验证与 GitHub Pages 交付
- 全部单元测试、集成测试、零 DOM 小程序可移植性测试、`typecheck`、生产构建、`check:compliance` 合规扫描、无头浏览器多视口双主题 E2E 冒烟与真实截图审查全绿；
- 经 ≥2 轮独立异构红队（成果 + 逻辑链）复核清零关键缺陷后，推送至 `QWERTY-1213/findeck` `main` 分支并确认 GitHub Actions CI 与 GitHub Pages 线上访问正常。

## Acceptance Criteria
- [ ] `docs/REDESIGN_PROMPT.md`、`docs/ARCHITECTURE.md` 与 `docs/AGENT_INGEST_SPEC.md` 同步完成 v3.1 升级说明。
- [ ] 首页目录内置实时搜索与过滤（联动卡片矩阵与统一目录树、显示命中数与 `<mark>` 高亮、输入不失焦），整体视觉清晰高级、克制去 AI 味。
- [ ] 原文件面板支持按原格式直接查看/打开（含 PDF 原生直开、DOCX 纯 TS 高保真 Word 排版与直开、HTML 沙盒全屏、MD/TXT/JSON 原格式直开）且不再被条款列表强行遮挡。
- [ ] 原文件面板与全屏原文件浮层内置独立全文搜索工具栏（实时检索、`第 X / Y 处`、`↑`/`↓` 循环滚动高亮定位、`Enter`/`Shift+Enter` 快捷键、HTML/PDF 片段索引）。
- [ ] `src/core/` 与 `src/data/` 保持 100% 零 DOM、零浏览器全局变量、ES2015 兼容；全量单测、类型检查、构建、合规扫描、双端双主题无头浏览器 E2E 与真实截图审查全绿。
- [ ] 经 ≥2 轮独立红队复核清零中高危缺陷并成功推送上线。
```

---

## v3.2 / v4.0 Wave 0 增量演进备忘（规划已合入蓝图，待开工落地）

> **单一权威真源声明**：本节为 v3.2（Wave 0）与 Wave 1A 格式云同步的执行提示词索引；**仓库内 `docs/ARCHITECTURE.md` 为项目唯一权威架构真源**（进入编码前须先将已批准的 v4.0 架构契约同步合入 `docs/ARCHITECTURE.md`）。若本提示词与 `docs/ARCHITECTURE.md` 存在任何条款冲突，一律以 `docs/ARCHITECTURE.md` 为准。

在已上线的 v3.1 基础上，按严格阶段边界推进：**Wave 0（v3.2，纯前端本地优先，估算 2–3 人日，不改动现网云端表/Edge Function，零新增云成本）** 先行，随后由 **Wave 1A（估算 3–4 人日，按「增补式幂等 DB 迁移 → Edge/受控代理 → 前端开关」顺序上线，回滚严格逆序且保留已迁移数据）** 承接云端格式与安全契约。全程守住 100% 零运行时依赖纯 TS、`src/core/` 零 DOM / 零 `DOMParser` / ES2015 小程序兼容与公仓全脱敏红线：

1. **Wave 0 · 界面减负与 5 态默认中文迁移**：
   - 5 态确定性默认语言规则（单测全覆盖）：① 无持久化记录 → `'zh'`；② JSON 损坏 → 安全重置 `'zh'`；③ 合法 `'zh' | 'bi' | 'en'` → 原样保留；④ 缺失/非法 `lang` 且存在历史学习数据（`cards`/`quizAnswers`/`bookmarkedKpIds` 任一非空）→ 兼容迁移 `'bi'`；⑤ 缺失/非法 `lang` 且为空壳无学习数据 → 归一化 `'zh'`（顶栏与移动端保持一键切 `中 / 双语 / EN`）。
   - 进入首页（`HubView`）时隐藏顶部全局搜索框；将首页搜索框提升至 `HubView` 顶层独立区与子视图解耦，**无论卡片矩阵或目录树，首页可见搜索框恒 `=== 1`**；`/` 快捷键严格避让 `input`/`textarea`/`select`/`[contenteditable]` 及浮层模态框，`Escape` 清空或失焦。
   - 首页取消卡片矩阵与完整目录树上下双铺，改为 **Segmented 二选一视图切换**（默认卡片矩阵，视图偏好存独立轻量 UI 键）；单卡收敛为「标题 + 1 行摘要 + ≤2 枚元标签 + 2 个主入口（结构拆解 / 原件阅读）」。
2. **Wave 0 · 核心笔记粘性二级目录（Sticky TOC）+ 单模块聚焦**：
   - 收拢顶部重复的 4 阶主线大按钮与 6 模块胶囊；宽屏桌面（`>= 1200px`）左侧常驻 `220–240px`（`max-width: 240px`）粘性 `M1~M6 → KP01~KP12` 树形目录（最严 `1200px` 临界下正文阅读区仍 `>= 560px`），`< 1200px`（含 `1024px` 与 `390px`）自动收折为顶部粘性无障碍章节下拉/抽屉（`aria-expanded`、`Escape` 关闭、焦点回返与键盘可达）。
   - 跨模块点击 TOC 知识点时严格先切换激活模块（收藏筛选下未收藏目标给出明确提示并切回全部）→ 挂载目标 DOM → 平滑滚动居中并高亮（`aria-current="location"`）；阅读区默认聚焦当前选中模块（可一键切“显示全部模块”），长对照表与 SVG 图解支持折叠。
3. **Wave 0（本地）+ Wave 1A（云端）· PPT 与 Word 安全导入全打通**：
   - 全格式统一维持 `<= 15 MB` 硬顶（UI 显式提示图片密集型超大 PPT 先压缩或导出精简 PDF）；Wave 0 本地 IndexedDB 先完整打通 `.pptx`、WPS 动态 `.docx` 与合法 OLE2 `.doc`/`.ppt` 归档（连接旧版 v3.1 云端时自动锁定新格式仅存本地，绝不向旧 Edge 发必败请求）。
   - **前后端共享纯 TS ZIP/OPC/线性 XML 安全内核**：核对本地头魔数与长度一致，拒加密/非 `STORE|DEFLATE`/ZIP64/重叠/冲突重名/ZIP 条目 `..`/绝对路径/控制字符，条目 `<= 2,000`、声明总未压缩 `<= 40 MB`；跳过且绝不读取/解压媒体（`ppt/media/*`、`word/media/*`），**对所有实际解压条目在流式 `inflate` 过程硬限实际输出**（`.rels`/`[Content_Types].xml` `<= 512 KB`、单条 `<= 5 MB`、累计 `<= 20 MB`）。
   - **严格 OPC 寻址与命名空间 XML 扫描**：`.rels` 的 `Target` 拒绝 `TargetMode="External"`、外部协议与歧义百分号编码，按来源部件目录相对解析并规范化（放行包内合法 `../notesSlides/*.xml`，严拒逃出包根或越出白名单目录）；主部件按 `_rels/.rels` 唯一 `officeDocument` → `[Content_Types].xml` → 旧导出白名单兜底（兼容 WPS `word/document2.xml`），且强验主 XML 根元素与命名空间 URI 匹配所选格式；零 `DOMParser` 单遍线性扫描器按 `xmlns` **namespace URI + localName** 解析，大小写不敏感拒 `<!doctype`/`<!entity`，嵌套深度 `<= 64`、节点 `<= 100,000`、单字段 `<= 256 KB`，明确拒重复属性/畸形 XML 并做严格 UTF-8 确定性处理。
   - **PPTX「幻灯片内容重建视图」与端到端防 XSS**：按 `<sldIdLst>` 顺序提取最多 `300` 页标题、多级要点、组合形状、表格、备注与 `<sldSz>` 真实比例；确定性标注隐藏页（`show="0"`）与纯图/空页；产出 `slide-{n}` 锚点并诚实标明「已提取文本内检索（不含图片 OCR）」；全动态文本（含备注、表格、文件名、搜索词）严格上下文转义 + DOM 文本节点构造 `<mark>`；本地 `blob:` 独立页采用纯静态 `<meta CSP default-src 'none'; style-src 'unsafe-inline'; img-src 'none'>` + `noopener,noreferrer`（禁 `document.write`，接受本地 `blob:` 无 HTTP `frame-ancestors` 限制，云端 HTTP 端点由 Edge/Worker 强制下发 `frame-ancestors 'none'`）。
   - **旧版 `.doc`/`.ppt` 严格分流与三正交数据模型**：仅真实 8 字节 OLE2 魔数（`D0 CF 11 E0 A1 B1 1A E1`）允许归档保存（附不承诺耗时的转换指引，严禁在线渲染）；伪装为 `.doc`/`.ppt` 的 HTML/MHTML/RTF 前后端一致拒收（`400 ERR_LEGACY_FORMAT_MISMATCH`）。Wave 1A SQL 扩展三正交 `NOT NULL` 字段 `format`、`parse_status`（`'parsed'|'legacy_binary'|'parse_failed'`）、`indexing_policy`（`'indexable'|'skip'`）与跨列约束，并严格分离 Wave 2 查询：**建块/扫尾过滤 `indexing_policy='indexable' AND draft_chunk_rev > 0`**（允许首版 `active_chunk_rev=0` 建块），**检索过滤 `indexing_policy='indexable' AND active_chunk_rev > 0`**，`clause_anchor` 兼容 `clause-* | slide-N | p-idx`。
   - **Wave 1A 服务端 15 MB `413`、租约不可变上传与分级受控下载**：严禁客户端写正式区；Edge 流式读取超 `15 MB` 立即返 `413`（含 chunked）；通过共享字节校验后建 `upload_staging_leases(5m)` 同事务原子预留配额 → `service_role` 在 `<= 30 s` 写入超时内写不可变键 `materials/<id>/<upload_id>-<sha256>` → 条件原子翻转 `'committed'` 才写入 `findeck_materials` 并结转配额（未命中立即入删队）；扫尾原子翻 `'aborted'` 退配额并持久化写入 `storage_delete_queue`（指数退避重试至删除成功/404 才出队），辅以 24 h 桶对账 GC 清理未引用迟到孤儿对象。下载端禁裸 R2 直链：`doc/ppt` 归档恒经服务端代理输出 `application/octet-stream` + RFC 5987 `attachment` + `nosniff` + `frame-ancestors 'none'` + `no-store`；`pdf/docx/pptx` 走 R2 经绑定对象键的 Worker 代理（`<= 60 s` 有界撤权窗口，高敏改回源强一致存储）强制写齐安全响应头与 `Referrer-Policy: no-referrer`。
4. **Wave 0 实测验收门控（编码阶段执行）**：
   - 自动化浏览器门控覆盖 **`1440×900` / `1200×800` / `1024×768` / `390×844`** 双主题：首页两视图下可见搜索框恒 `=== 1`、卡片与目录树 DOM 互斥、单卡主按钮 `<= 2` 且元标签 `<= 2`；笔记默认渲染数 `=== 当前激活模块知识点数`（`< 全课程总知识点数`）；`1440×900` 与 `1200×800` 左侧粘性 TOC 可见且正文 `>= 560px`；全 4 视口 0 横向溢出、0 外部 CDN；
   - 零 DOM / 零 `DOMParser` / ES2015、5 态语言迁移、OPC 合法 `../` 备注与恶意 ZIP/XML/XSS/OLE2 负例单测及 `npm run check:compliance` 全绿（Wave 1A 另附旧版 Edge 回滚兼容与 `413`/租约竞态集成测试）。

---

## 方案 B：站内原生「师生投稿收集与审核收件箱（Submission Inbox）」执行提示词（Wave 1A-Core + Wave 1A-Inbox）

> **单一权威真源声明**：本节为方案 B 的可执行工程改版提示词（已按资深系统架构师 8 项前置分析法完成架构立契，并经多轮双异构红队审计封口）。**仓库内 `docs/ARCHITECTURE.md` §11 为唯一权威架构真源**；若与本提示词存在细节出入，一律以 `docs/ARCHITECTURE.md` §11 为准。**编码前须待用户明确拍板动工，且严格遵循「Wave 1A-Core 共享底座 → Wave 1A-Inbox 隔离投稿箱」分步落地，绝不跳步混写。**

```markdown
在现有 `findeck/` 工程（GitHub 公开仓库 `QWERTY-1213/findeck`，本地已完成 Wave 0 / v3.2 纯前端底座）的基础上，严格依据 `docs/ARCHITECTURE.md` §10 与 §11 权威契约，落地 **方案 B：站内原生「师生投稿收集与审核收件箱（Submission Inbox & Review Queue）」**（按 **Wave 1A-Core 共享底座 → Wave 1A-Inbox 隔离投稿箱** 两段严格顺序交付），完成全量代码实现、故障注入与并发回归、4 视口双主题视觉验收及 ≥2 轮独立异构红队代码审计。

全程保持高标准工程打磨（零降标、零半成品、100% 通用脱敏、公仓严禁任何特定高校名/本机绝对路径/个人隐私/密钥/商业引流、单 Supabase Free 零新增必选云平台 10 分钟可复刻、`src/core/` 与 `src/data/` 保持 100% 零 DOM / 零 `DOMParser` / ES2015 兼容）。

## Phase 1 · Wave 1A-Core 共享云端底座（强前置，先验收再进 Phase 2）

1. **增补式幂等 SQL 迁移（全时间戳统一 `bigint` epoch ms，参数化 `p_now bigint`）**：
   - 扩展 `findeck-materials` 私有桶 MIME 白名单与 `findeck_materials.format` `CHECK` 至全部 9 种规范格式（`md/pdf/docx/pptx/doc/ppt/html/txt/json`，桶白名单严禁放行 `application/octet-stream`）；
   - 为 `findeck_materials` 增补带默认值列：`parse_status`、`indexing_policy`、`content_sha256`、`source_submission_id`（`UNIQUE WHERE source_submission_id IS NOT NULL`）、`pepper_version smallint NOT NULL DEFAULT 1`（沿用现网 `storage_path` 列与 `materials/<id>/<upload_id>-<sha256>` 不可复用键）；
   - 新建 5 张共享底座表（全表 `ENABLE + FORCE RLS` + `REVOKE ALL FROM public, anon, authenticated`；每个 `SECURITY DEFINER` RPC 均显式 `REVOKE EXECUTE ... FROM PUBLIC, anon, authenticated` + `GRANT EXECUTE ... TO service_role` + `SET search_path = public`）：
     - `public.system_flags`（`key = 'write_mode'`, `text_val IN ('open', 'draining', 'frozen')`，全局七表锁序第 0 位互斥写栅栏）；
     - `public.upload_body_slots`（固定行 `1..N`，默认 `3` 可配 `1..5`，`60 s` TTL，占槽微事务先取 `system_flags('write_mode') FOR SHARE` 验 `open`）；
     - `public.system_counters`（排他性统计隔离桶 `submissions_logical_count` / `submissions_logical_bytes` / `submissions_physical_bytes`）；
     - `public.upload_staging_leases`（主键 `upload_id`，5 态 `reserved|committed|expiring_cleanup|deleting|aborted`，可空 `cleanup_not_before`，单次释放锁 `logical_released` / `storage_released` / `ownership_transferred`）；
     - `public.storage_delete_queue`（`UNIQUE (storage_bucket, storage_path)` + `queue_version` 围栏 + `claim_token` / `claim_expires_at` 30 s 独占认领 + `not_before = GREATEST(...)` 单调不可缩短 + `next_retry_at`）。
2. **单真源共享提取与校验打包 + 现网 Edge 修复**：
   - 将零 DOM 纯 TS 正文提取与校验子集（`ooxmlSecurity.ts`、`parseDocxBytes`/`parsePptxBytes`/`extractTextFromHtml`、`parseFinDeckPackJson`、`slugifyHeading` 与 `materialsTypes.ts`/`types.ts`）经 `scripts/sync-edge-shared.mjs` 单真源同步至 `cloud/supabase/functions/findeck-materials/shared/`（配 Vitest 校验和一致单测），Edge 侧补齐 `edgeInflate.ts` 与 `fileValidator.ts`（统一 5 MB 单条解压上限与动态 OPC）；
   - 将 `POST /materials` 与 `DELETE /materials/:id` 全量接入 `upload_staging_leases`（`committed -> deleting`）与 `storage_delete_queue` Outbox；
   - 修复现网 4 处缺口：`sanitizeAnalysisPayload` 补拷 `pptxMeta` 并令 `safeAnchor` 空结果省略 `undefined`；元数据长度改用 `TextEncoder.encode().byteLength`；`extractRoute` 兼容自定义 `functionName` 与剥前缀反代；`CORS_HEADERS` 放行新请求头并补 `Access-Control-Expose-Headers: Content-Disposition, Retry-After` 与 `frame-ancestors 'none'`；
   - 新增独立 `GET /health`（供 `src/adapters/materials.ts` 探测后解锁新格式云同步）与独立 `GET /admin/verify`（修复 `src/ui/store.ts` `adminVerified` 假管理员状态）；
   - 落地解耦双 Pepper 契约：`FINDECK_PASSCODE_PEPPER >= 16`（fail-closed，无回退 `ADMIN_SECRET`）+ 覆盖任意长度旧密钥的只读 `FINDECK_LEGACY_PASSCODE_PEPPER >= 12`（在 `system_flags FOR SHARE` 事务内：`open` 走锁行条件 `UPDATE ... RETURNING *` 线性化重哈希且 0 行拒 `403`；`draining`/`frozen` 降级纯只读 `SELECT ... FOR SHARE`）。

## Phase 2 · Wave 1A-Inbox 站内师生投稿箱（严守写隔离、双账本与可恢复状态机）

1. **隔离桶、活动表与投稿表**：
   - 新建私有隔离桶 `findeck-submissions`（`public = false`，`<= 15 MB`）、`public.findeck_intake_campaigns`（`ON DELETE RESTRICT` 外键、PBKDF2-100k `>= 8` 位随机 `intake_code`、`dedup_enabled`、预留可空 `workspace_id`）与 `public.findeck_submissions`（8 内部态 `pending|approving|approved|rejected|withdrawn|expired|archived_offline|erased`，对外 6 态映射，无硬外键软引用 `published_material_id`）；
   - 所有受控域写 RPC 严守七表全序锁：`0. system_flags → 1. system_counters → 2. findeck_intake_campaigns → 3. upload_staging_leases → 4. findeck_submissions → 5. findeck_materials → 6. storage_delete_queue`。
2. **零特权单向投递与回执恢复（Write-Only Intake）**：
   - `POST /campaigns/:slug/submissions`：读 body 前完成可信 IP 提取、必填小写头（`x-receipt-token` 64 hex / `x-idempotency-key` UUID / 必填 `x-content-sha256` 64 hex）、廉价频控 + 全局 PBKDF2 阀、活动与口令验真（错码 `(ip, cid)` 15/15m 不连坐）、早期幂等重放与过期 `reserved` 租约就地原子回收、教室尝试桶（默认 60/h/IP）及 `upload_body_slots` 原子占槽（`<= 45 s` I/O 截止 `AbortController`）；采用自定义有界流式 Multipart 解析器（`metadata <= 192 KB`，超限秒 `reader.cancel()` 返 `413`）+ 共享字节验真 + 规范 `.${format}` 文件名重写 + 六/七表锁序预留租约与双账本（超时/5xx 走 15 m 宽限 `expiring_cleanup` 不退物理账，精确按约束名分流 `23505`）；
   - `GET /campaigns/:slug/submissions/by-idempotency/:key`（关箱/换码后仍可用）、`GET /submissions/:id/status`（实时核验公开状态、严禁下载原件或回显正文）与 `DELETE /submissions/:id`（Outbox 撤回，走唯一三步删除管线）。
3. **站长隔离审核收件箱、零旁路三步删除与全态隐私硬擦除**：
   - `GET /admin/submissions`（游标分页 + 逻辑/物理池占用 + `pendingDeleteQueueCount`，投稿草稿显式标 `untrusted_client_draft`）；
   - `GET /admin/submissions/:id/file`（强下发 `octet-stream` + RFC 5987 规范后缀 `attachment` + 严 CSP 含 `frame-ancestors 'none'` + 诚实标注 HTTP 头仅护浏览器会话不护本机应用）；
   - `POST /admin/submissions/:id/approve`（每次尝试全新不可复用 `upload_id` 与 `target_storage_path` + `approval_fencing_token` + `UNIQUE(source_submission_id)` + 共享零 DOM 提取 6 格式可信 `raw_text`［占 `upload_body_slots`］+ 失败分支先判活引用幂等防误入删队 + 同事务旧隔离键入删队）；
   - `POST .../resolve` / `reject`（强限 `pending`，`approving` 返 `409`）与 `DELETE /admin/submissions/:id[?alsoDeletePublished=true]`（支持已删正式副本的 `approved` 或单事务连删，原地擦 PII + Outbox，`storage_released=true` 时 Tx 1 即时清 `content_sha256` 与 `storage_path`，30 天清壳强带 `AND storage_released=true`）；
   - 全部内联与后台删除强制经唯一 `Claim（独占 claim_token 30s + 双桶完整引用复核 + 正式桶 'deleting' 墓碑）→ storage.remove → Confirm（校验 queue_version + claim_token + not_before）` 三步管线；`POST /admin/submissions/sweep` 补齐僵尸 `approving` 双分支恢复、过期 `reserved` 回收、反熵补队、在线 24 h 无引用孤儿清理（不覆盖并发计数）及 `frozen` 窗口物理账重校准（未配 Cron 时诚实标为手动/按需清理）；可选到稿通知 Webhook 仅放行内置官方通知域白名单。
4. **Precision Broadsheet 前端与离线/小程序兼容**：
   - 新增 `src/data/submissionsTypes.ts`、`src/core/submissionProtocol.ts`（零 DOM / ES2015 / 纯字符串解析 `?submit=<slug>`）、`src/adapters/submissions.ts`（含离线可完整演示的 `LocalIndexedDBSubmissionsAdapter` 与 `SupabaseSubmissionsAdapter`）及 `SubmissionsPanel.ts`；
   - 严格守住 Wave 0 清爽减负：所有抽屉/模态框带 `role="dialog" aria-modal="true"`，首页可见搜索框恒 `=== 1`、单卡按钮 `<= 2`，`收件箱（N）` 仅在 `adminVerified === true` 时显示；投稿回执默认不落 `localStorage` 防公共电脑泄露。

## Acceptance Criteria（必须实测全绿方可交付）
- [ ] 在真实目标 Supabase 环境完成 §11.3 平台实测（跨桶 `copy`、Storage 超时行为、`storage.list` 分页、满槽并发 RAM/CPU 峰值）并更新 `docs/CLOUD_SETUP.md`（统一 Supabase CLI 部署与双 Pepper 迁移步骤）。
- [ ] 自动化单测与故障注入回归全绿：占槽 vs `write_mode` 互斥、七表锁序、必填 `x-content-sha256` 幂等与关箱恢复、过期租约就地回收、`23505` 分流、`queue_version + claim_token` 围栏、`'deleting'` 墓碑互斥、全态隐私硬擦除、`anon`/`authenticated` 直调 RPC 拒 `42501`、阶段 A 回退与旧 Pepper 并发改密防竞态、以及共享提取子集校验和一致单测。
- [ ] `npm run typecheck`、`npm test`、`npm run build`、`npm run check:compliance`（0 特定高校名/0 隐私/0 本机路径/0 密钥）及 4 视口（`1440×900` / `1200×800` / `1024×768` / `390×844`）浅深双主题无头浏览器 E2E 与真实截图审查全绿。
- [ ] 经 ≥2 轮独立异构红队代码审查清零全部 P0/P1 后再行提交推送。
```

