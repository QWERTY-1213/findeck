import type { Flashcard, KnowledgePoint, QuizQuestion } from '../types';

export const ACCT_KNOWLEDGE_POINTS: readonly KnowledgePoint[] = [
  {
    "id": "kp-acct-m1-1",
    "mod": "m1",
    "modLabelZh": "模块一 · 会计基础",
    "modLabelEn": "A1 · Foundations",
    "anchor": "A1-1 · 职能与基本假设",
    "anchorEn": "A1-1 · Functions & Assumptions",
    "titleZh": "会计两大基本职能与四大基本假设",
    "titleEn": "Basic Accounting Functions & the Four Assumptions",
    "essenceZh": "会计以核算为前提、监督为保障；四大基本假设先划清空间（会计主体）、时间（持续经营与会计分期）和尺度（货币计量）的边界，才能开始记账。",
    "essenceEn": "Accounting relies on accounting measurement and reporting as its foundation and supervision as its safeguard. The four assumptions establish the boundaries of space (Accounting Entity), time (Going Concern and Periodicity), and measurement (Monetary Measurement) before bookkeeping begins.",
    "headersZh": [
      "概念",
      "核心含义",
      "考场辨析"
    ],
    "headersEn": [
      "Concept",
      "Core meaning",
      "Exam distinction"
    ],
    "rows": [
      {
        "zh": [
          "会计核算",
          "最基本职能：确认 → 计量 → 记录 → 报告",
          "预测、决策、评价属拓展职能，不是基本职能"
        ],
        "en": [
          "Accounting measurement and reporting",
          "The most basic function: recognition → measurement → recording → reporting",
          "Forecasting, decision-making, and evaluation are extended functions, not basic functions."
        ]
      },
      {
        "zh": [
          "会计监督",
          "审查经济业务的合法性、合理性，分事前、事中、事后",
          "审核并退回超预算申购单属事前监督；审核原始凭证、财产清查属事中监督"
        ],
        "en": [
          "Accounting supervision",
          "Reviews the legality and reasonableness of transactions before, during, and after they occur.",
          "Reviewing and returning an over-budget purchase request is prior supervision; reviewing Source Documents and conducting physical counts are concurrent supervision."
        ]
      },
      {
        "zh": [
          "会计主体",
          "界定空间范围，把企业自身交易与老板个人交易划清",
          "法律主体必是会计主体，反之不一定（企业集团、独立核算车间或分公司、证券投资基金）"
        ],
        "en": [
          "Accounting Entity",
          "Defines the spatial boundary, separating the entity's transactions from the owner's personal transactions.",
          "Every legal entity is an Accounting Entity, but not every Accounting Entity is a legal entity, such as a corporate group, a separately accounted workshop or branch, or a securities investment fund."
        ]
      },
      {
        "zh": [
          "持续经营",
          "假定可预见未来不停业清算，资产才分流动与非流动，并按历史成本分期折旧",
          "进入破产清算即失效，改按破产清算价值计量"
        ],
        "en": [
          "Going Concern",
          "Assumes the entity will not cease operations and liquidate in the foreseeable future; this supports classifying assets as current or non-current and depreciating them over periods at historical cost.",
          "The assumption ceases to apply upon bankruptcy liquidation, when measurement changes to bankruptcy liquidation value."
        ]
      },
      {
        "zh": [
          "会计分期",
          "以持续经营为前提，人为切分为年度与中期（月、季、半年）",
          "催生权责发生制与应收应付、预收预付、折旧摊销等跨期调整"
        ],
        "en": [
          "Periodicity",
          "Based on Going Concern, it divides operations into annual and interim periods: monthly, quarterly, and half-yearly.",
          "Gives rise to the Accrual Basis and cross-period adjustments for receivables, payables, advances received and paid, depreciation, and amortization."
        ]
      },
      {
        "zh": [
          "货币计量",
          "以货币为主要计量单位，隐含币值稳定假设",
          "品牌口碑、员工士气等难以货币计量的信息靠报表附注补充"
        ],
        "en": [
          "Monetary Measurement",
          "Uses money as the primary unit of measurement and implicitly assumes a stable currency value.",
          "Information difficult to measure in money, such as brand reputation and employee morale, is supplemented by notes to the financial statements."
        ]
      }
    ],
    "formula": "空间：会计主体 → 时间：持续经营 → 会计分期 → 尺度：货币计量",
    "formulaEn": "Space: Accounting Entity → Time: Going Concern → Periodicity → Measurement: Monetary Measurement",
    "pitfallZh": "高频考坑：① 把预测、决策、评价当成基本职能；② 把「法律主体 → 会计主体」的单向包含关系记反；③ 老板个人旅游支出进公司管理费用违反会计主体假设，正常盈利企业按破产清算价重估设备违反持续经营假设；④ 权责发生制（会计基础）与谨慎性（质量要求）都不属于四大基本假设。",
    "pitfallEn": "Common exam traps: (1) Treating forecasting, decision-making, and evaluation as basic functions. (2) Reversing the one-way relationship: every legal entity is an Accounting Entity. (3) Charging the owner's personal travel to company administrative expenses violates the Accounting Entity assumption; remeasuring a normally profitable company's equipment at bankruptcy liquidation value violates Going Concern. (4) The Accrual Basis is an accounting basis and Prudence is a quality requirement; neither is one of the four basic assumptions.",
    "figure": {
      "kind": "flow",
      "titleZh": "基本假设的因果链",
      "nodesZh": [
        "会计主体定空间",
        "持续经营定前提",
        "会计分期切期间",
        "催生权责发生制"
      ],
      "captionZh": "对应表中会计主体、持续经营、会计分期三行：前一项是后一环节成立的前提。",
      "titleEn": "The Chain of Basic Assumptions",
      "nodesEn": [
        "Accounting Entity defines space",
        "Going Concern establishes the premise",
        "Periodicity divides time",
        "The Accrual Basis follows"
      ],
      "captionEn": "Corresponds to the Accounting Entity, Going Concern, and Periodicity rows: each preceding assumption underpins the next step."
    }
  },
  {
    "id": "kp-acct-m1-2",
    "mod": "m1",
    "modLabelZh": "模块一 · 会计基础",
    "modLabelEn": "A1 · Foundations",
    "anchor": "A1-2 · 权责 vs 收付",
    "anchorEn": "A1-2 · Accrual vs Cash Basis",
    "titleZh": "权责发生制 vs 收付实现制（10 分计算专项）",
    "titleEn": "Accrual Basis vs Cash Basis",
    "essenceZh": "因为存在会计分期，交易归属期与现金收付期经常错开：权责发生制看权利义务是否归属本期，收付实现制只看本期是否实际收付现金。",
    "essenceEn": "Because accounting uses Periodicity, the period to which a transaction belongs often differs from the period of cash receipt or payment. The Accrual Basis looks at whether rights and obligations belong to the current period; the Cash Basis looks only at cash actually received or paid in the current period.",
    "headersZh": [
      "业务情形",
      "权责发生制（看归属期）",
      "收付实现制（看收付现金）"
    ],
    "headersEn": [
      "Transaction",
      "Accrual Basis (period to which it belongs)",
      "Cash Basis (cash received or paid)"
    ],
    "rows": [
      {
        "zh": [
          "本期赊销（本月发货、下月收钱）",
          "确认本期收入",
          "不确认（0）"
        ],
        "en": [
          "Credit sale in the current period (goods shipped this month, cash received next month)",
          "Recognize current-period revenue.",
          "No recognition (0)."
        ]
      },
      {
        "zh": [
          "本期预收下期货款",
          "不确认（计预收账款或合同负债）",
          "确认本期收入"
        ],
        "en": [
          "Cash received in advance for goods to be delivered next period",
          "No revenue recognition; record advances from customers or a contract liability.",
          "Recognize current-period revenue."
        ]
      },
      {
        "zh": [
          "本期收回前期赊销欠款",
          "不确认（冲减应收账款）",
          "确认本期收入"
        ],
        "en": [
          "Collection of a prior-period credit sale",
          "No revenue recognition; reduce accounts receivable.",
          "Recognize current-period revenue."
        ]
      },
      {
        "zh": [
          "本期交付前期已预收的订单",
          "确认本期收入",
          "不确认（0）"
        ],
        "en": [
          "Delivery of an order paid for in advance in a prior period",
          "Recognize current-period revenue.",
          "No recognition (0)."
        ]
      },
      {
        "zh": [
          "本期预付未来数月房租、保险费",
          "只按本期应分摊额确认（全属未来则为 0）",
          "全额确认本期费用"
        ],
        "en": [
          "Prepayment of rent or insurance for future months",
          "Recognize only the amount allocated to the current period (0 if entirely attributable to future periods).",
          "Recognize the full amount as a current-period expense."
        ]
      },
      {
        "zh": [
          "计提本期应付未付利息；支付前期已计提费用",
          "前者确认本期费用；后者不确认（冲减应付项目）",
          "前者不确认；后者确认本期费用"
        ],
        "en": [
          "Accrual of current-period interest payable but unpaid; payment of an expense accrued in a prior period",
          "Recognize the former as a current-period expense; do not recognize the latter as an expense and reduce the payable.",
          "Do not recognize the former; recognize the latter as a current-period expense."
        ]
      }
    ],
    "formula": "权责净额 − 收付净额 = (权责收入 − 收付收入) − (权责费用 − 收付费用)",
    "formulaEn": "Accrual net amount − Cash net amount = (Accrual revenue − Cash revenue) − (Accrual expenses − Cash expenses)",
    "pitfallZh": "高频考坑：① 题干问「12 月」时，10 月已预付的款项在 12 月没有现金流出，收付实现制确费为 0；② 交付前期已预收的订单只在权责发生制下确认收入；③ 适用范围别记反：企业与政府财务会计用权责发生制，政府预算会计用收付实现制；④ 算完必用差额公式交叉验算。",
    "pitfallEn": "Common exam traps: (1) When asked about December, an amount prepaid in October causes no cash outflow in December, so the Cash Basis expense is 0. (2) Delivery of an order paid for in advance in a prior period produces revenue only under the Accrual Basis. (3) Enterprises and government financial accounting use the Accrual Basis; government budgetary accounting uses the Cash Basis. (4) Cross-check the result using the difference formula.",
    "figure": {
      "kind": "flow",
      "titleZh": "10 分大题三步作答",
      "nodesZh": [
        "亮明两种口径",
        "逐笔判定收费",
        "汇总两种净额",
        "差额公式验算"
      ],
      "captionZh": "对应表中 6 类业务行：逐行判定后分别汇总，再用下方差额公式验证。",
      "titleEn": "Steps for a 10-Point Calculation",
      "nodesEn": [
        "State both bases",
        "Assess revenue and expenses transaction by transaction",
        "Total both net amounts",
        "Check using the difference formula"
      ],
      "captionEn": "For the 6 transaction types in the table, assess each row, total each basis separately, and verify using the difference formula below."
    }
  },
  {
    "id": "kp-acct-m1-3",
    "mod": "m1",
    "modLabelZh": "模块一 · 会计基础",
    "modLabelEn": "A1 · Foundations",
    "anchor": "A1-3 · 八项质量要求",
    "anchorEn": "A1-3 · Eight Quality Requirements",
    "titleZh": "八项会计信息质量要求与情境判定",
    "titleEn": "Eight Qualitative Characteristics of Accounting Information",
    "essenceZh": "四项首要要求（可靠性、相关性、可理解性、可比性）保证信息真实有用，四项增强要求（实质重于形式、重要性、谨慎性、及时性）处理特殊情形；情境题还要写出对资产、收入、费用、利润的影响。",
    "essenceEn": "Four primary requirements (reliability, relevance, understandability, and comparability) make information faithful and useful. Four enhancing requirements (Substance over Form, materiality, Prudence, and timeliness) address special circumstances. In scenario questions, also state the effects on assets, revenue, expenses, and profit.",
    "headersZh": [
      "质量要求",
      "核心定义",
      "典型考例 / 违规影响"
    ],
    "headersEn": [
      "Quality requirement",
      "Core definition",
      "Typical example / effect of violation"
    ],
    "rows": [
      {
        "zh": [
          "可靠性",
          "以实际发生的交易为依据如实反映，内容完整、中立无偏",
          "虚构销售、提前确认未发货收入 → 虚增应收、收入与利润"
        ],
        "en": [
          "Reliability",
          "Faithfully represent actual transactions with complete, neutral, and unbiased information.",
          "Fictitious sales or premature recognition of revenue before shipment → overstated receivables, revenue, and profit."
        ]
      },
      {
        "zh": [
          "相关性 · 可理解性",
          "具有反馈价值与预测价值；清晰明了便于使用者理解",
          "区分主营与营业外、披露分部信息；规范科目名称与附注说明"
        ],
        "en": [
          "Relevance · Understandability",
          "Information has feedback and predictive value; it is clear and understandable to users.",
          "Distinguish principal operations from non-operating items and disclose segment information; standardize account titles and explanatory notes."
        ]
      },
      {
        "zh": [
          "可比性",
          "纵向：同一企业会计政策不得随意变更；横向：不同企业口径一致",
          "亏损年随意拉长折旧年限 → 低估费用、虚增资产与利润"
        ],
        "en": [
          "Comparability",
          "Over time: an entity must not arbitrarily change accounting policies. Across entities: accounting treatments must be consistent.",
          "Arbitrarily extending depreciation periods in a loss-making year → understated expenses and overstated assets and profit."
        ]
      },
      {
        "zh": [
          "实质重于形式",
          "按交易的经济实质核算，不只看法律形式",
          "固定价售后回购按融资处理、使用权资产入表、编制合并财务报表"
        ],
        "en": [
          "Substance over Form",
          "Account for transactions according to their economic substance, not merely their legal form.",
          "Treat a sale with a fixed-price repurchase as financing; recognize right-of-use assets; prepare consolidated financial statements."
        ]
      },
      {
        "zh": [
          "重要性",
          "重要交易单独反映，不重要项目可简化核算",
          "低值易耗品一次摊销、小额零星费用合并列示"
        ],
        "en": [
          "Materiality",
          "Present material transactions separately; simplify accounting for immaterial items.",
          "Expense low-value consumables in one charge; present small incidental expenses together."
        ]
      },
      {
        "zh": [
          "谨慎性 · 及时性",
          "不高估资产或收益、不低估负债或费用；不得提前或延后确认",
          "计提坏账与跌价准备、加速折旧；严禁设置秘密准备，严禁跨期挪动收入"
        ],
        "en": [
          "Prudence · Timeliness",
          "Do not overstate assets or income or understate liabilities or expenses; do not recognize items prematurely or late.",
          "Recognize bad debt allowances and write-downs and use accelerated depreciation; Secret Reserves and shifting revenue between periods are prohibited."
        ]
      }
    ],
    "formula": "四首要：可靠性 · 相关性 · 可理解性 · 可比性｜四增强：实质重于形式 · 重要性 · 谨慎性 · 及时性",
    "formulaEn": "Four primary: Reliability · Relevance · Understandability · Comparability | Four enhancing: Substance over Form · Materiality · Prudence · Timeliness",
    "pitfallZh": "高频考坑：① 盈利年份多提无依据减值、留待亏损年份冲回，属于设置秘密准备，同时违背谨慎性与可靠性；② 把次年 1 月订单提前到今年 12 月确认收入，违反可靠性与及时性；③ 情境题只点出质量要求名称、不写对资产、收入、费用、利润的影响金额会被扣分。",
    "pitfallEn": "Common exam traps: (1) Recording unsupported additional impairment in profitable years for reversal in loss-making years creates Secret Reserves and violates both Prudence and reliability. (2) Recognizing revenue in December for an order from the following January violates reliability and timeliness. (3) Scenario answers lose marks if they name the requirement but omit the amounts affecting assets, revenue, expenses, and profit.",
    "figure": {
      "kind": "flow",
      "titleZh": "情境题四步得分链",
      "nodesZh": [
        "判断合理与否",
        "点名称与定义",
        "扣题干材料",
        "写四要素影响"
      ],
      "captionZh": "对应表中「违规影响」一列：点出违反哪一行后，必须落到资产、收入、费用、利润的增减。",
      "titleEn": "Four Steps for Scenario Questions",
      "nodesEn": [
        "Judge whether the treatment is appropriate",
        "Name and define the requirement",
        "Apply it to the facts",
        "State effects on the four elements"
      ],
      "captionEn": "For the violation effects in the table, identify the relevant row and state the increases or decreases in assets, revenue, expenses, and profit."
    }
  },
  {
    "id": "kp-acct-m2-1",
    "mod": "m2",
    "modLabelZh": "模块二 · 要素与复式记账",
    "modLabelEn": "A2 · Elements & Double Entry",
    "anchor": "A2-1 · 六要素与计量属性",
    "anchorEn": "A2-1 · Six Elements & Measurement Bases",
    "titleZh": "六大会计要素确认与五种计量属性",
    "titleEn": "Six Accounting Elements & Five Measurement Bases",
    "essenceZh": "资产、负债、所有者权益刻画某一时点的财务状况，收入、费用、利润刻画一段期间的经营成果；先确认要素，再选择计量尺度，历史成本是默认首选。",
    "essenceEn": "Assets, Liabilities, and Owner's Equity describe financial position at a point in time; revenue, expenses, and profit describe performance over a period. Identify the element first, then select a measurement basis. Historical cost is the default.",
    "headersZh": [
      "要素 / 属性",
      "判定标准",
      "高频反例与考例"
    ],
    "headersEn": [
      "Element / basis",
      "Criteria",
      "Common counterexamples and examples"
    ],
    "rows": [
      {
        "zh": [
          "资产",
          "三特征：过去交易形成、拥有或控制、预期带来经济利益；两条件：利益很可能流入、成本能可靠计量",
          "计划采购的设备、霉烂无残值存货、已报废机器、代客户保管物资都不是资产；预付账款是资产"
        ],
        "en": [
          "Assets",
          "Three characteristics: arising from past transactions, owned or controlled, and expected to generate economic benefits. Two recognition conditions: benefits are probable and cost can be measured reliably.",
          "Planned equipment purchases, spoiled inventory with no residual value, scrapped machines, and goods held for customers are not assets; prepayments are assets."
        ]
      },
      {
        "zh": [
          "负债 vs 所有者权益",
          "负债是现时义务，清算时优先受偿；所有者权益是剩余权益，最后受偿",
          "留存收益只含盈余公积与未分配利润，不含资本公积"
        ],
        "en": [
          "Liabilities vs Owner's Equity",
          "A liability is a present obligation and has priority in liquidation; Owner's Equity is the residual interest and is settled last.",
          "Retained earnings comprise only the Surplus Reserve and Retained Earnings (Undistributed Profit), not the Capital Reserve."
        ]
      },
      {
        "zh": [
          "收入 vs 利得",
          "收入来自日常活动；利得来自非日常活动（计入当期损益的记营业外收入）",
          "卖多余原材料、出租包装物属其他业务收入；收到无偿捐赠记营业外收入"
        ],
        "en": [
          "Revenue vs gains",
          "Revenue arises from ordinary activities; gains arise from non-routine activities and, when included in current profit or loss, are recorded as Non-Operating Income.",
          "Sales of surplus raw materials and rental of packaging generate other operating revenue; donations received are Non-Operating Income."
        ]
      },
      {
        "zh": [
          "费用 vs 损失",
          "费用来自日常活动；损失来自非日常活动（计入当期损益的记营业外支出）",
          "行政罚款、自然灾害毁损、捐赠支出记营业外支出"
        ],
        "en": [
          "Expenses vs losses",
          "Expenses arise from ordinary activities; losses arise from non-routine activities and, when included in current profit or loss, are recorded as Non-Operating Expense.",
          "Administrative fines, natural disaster damage, and donations made are recorded as Non-Operating Expense."
        ]
      },
      {
        "zh": [
          "五种计量属性",
          "历史成本为默认；重置成本、可变现净值、现值、公允价值按准则在特定情形使用",
          "盘盈固定资产用重置成本；存货期末孰低用可变现净值；交易性金融资产用公允价值；分期付款购固定资产用现值"
        ],
        "en": [
          "Five measurement bases",
          "Historical cost is the default; replacement cost, net realizable value, present value, and fair value are used in specified circumstances under the standards.",
          "Use replacement cost for unrecorded fixed assets found in a count; net realizable value for the lower-of-cost-and-net-realizable-value inventory test; fair value for trading financial assets; and present value for fixed assets purchased on installment."
        ]
      }
    ],
    "formula": "静态：资产 = 负债 + 所有者权益｜动态：收入 − 费用 = 利润",
    "formulaEn": "Static: Assets = Liabilities + Owner's Equity | Dynamic: Revenue − Expenses = Profit",
    "pitfallZh": "高频考坑：① 办公用房以 800,000 元购入、市价涨到 1,150,000 元，仍按 800,000 元原值核算（历史成本），不得随意调增；② 卖多余原材料属日常活动，影响营业利润，受赠现金属营业外收入，不影响营业利润；③ 使用权资产虽无所有权但有控制权，属于资产。",
    "pitfallEn": "Common exam traps: (1) Office premises purchased for 800,000 yuan remain recorded at their original cost of 800,000 yuan when market value rises to 1,150,000 yuan; do not increase the carrying amount arbitrarily. (2) Selling surplus raw materials is an ordinary activity that affects Operating Profit; cash donations received are Non-Operating Income and do not affect Operating Profit. (3) A right-of-use asset is an asset because it is controlled, even without ownership.",
    "figure": {
      "kind": "flow",
      "titleZh": "资产判定三关",
      "nodesZh": [
        "过去交易形成？",
        "拥有或控制？",
        "预期带来利益？",
        "确认为资产"
      ],
      "captionZh": "对应表中「资产」一行：三关任一不过即排除，如计划采购、代保管物资、霉烂存货。",
      "titleEn": "Three Tests for an Asset",
      "nodesEn": [
        "Arises from a past transaction?",
        "Owned or controlled?",
        "Expected to generate benefits?",
        "Recognize as an asset"
      ],
      "captionEn": "For the Assets row, failure at any of the three tests rules an item out, as with planned purchases, goods held for others, and spoiled inventory."
    }
  },
  {
    "id": "kp-acct-m2-2",
    "mod": "m2",
    "modLabelZh": "模块二 · 要素与复式记账",
    "modLabelEn": "A2 · Elements & Double Entry",
    "anchor": "A2-2 · 会计恒等式",
    "anchorEn": "A2-2 · Accounting Equation",
    "titleZh": "会计恒等式与经济业务的四类影响",
    "titleEn": "The Accounting Equation & Four Transaction Effects",
    "essenceZh": "任何经济业务都不会破坏「资产 = 负债 + 所有者权益」：9 类业务归并为两边同增、两边同减、资产内部一增一减、等式右侧内部一增一减四种结果。",
    "essenceEn": "No transaction disrupts Assets = Liabilities + Owner's Equity. The 9 transaction types fall into four outcomes: both sides increase, both sides decrease, one asset increases while another decreases, or one item on the right side increases while another decreases.",
    "headersZh": [
      "变动类型",
      "典型业务",
      "对总额的影响"
    ],
    "headersEn": [
      "Type of change",
      "Typical transaction",
      "Effect on totals"
    ],
    "rows": [
      {
        "zh": [
          "等式两边同增",
          "赊购原材料、取得借款（资产↑负债↑）；吸收投资（资产↑权益↑）",
          "资产与负债及所有者权益总额等额增加"
        ],
        "en": [
          "Both sides increase",
          "Purchase raw materials on credit or obtain a loan (assets ↑, liabilities ↑); receive an investment (assets ↑, equity ↑).",
          "Assets and the total of liabilities and Owner's Equity increase equally."
        ]
      },
      {
        "zh": [
          "等式两边同减",
          "用银行存款归还短期借款（资产↓负债↓）；以银行存款减资（资产↓权益↓）",
          "两边总额等额减少"
        ],
        "en": [
          "Both sides decrease",
          "Repay a short-term loan using bank deposits (assets ↓, liabilities ↓); reduce capital using bank deposits (assets ↓, equity ↓).",
          "Both sides decrease equally."
        ]
      },
      {
        "zh": [
          "资产内部一增一减",
          "现购设备或材料、收回应收账款、车间设备折旧进入在产品",
          "资产总额不变"
        ],
        "en": [
          "One asset increases and another decreases",
          "Purchase equipment or materials for cash; collect accounts receivable; allocate workshop equipment depreciation to work in progress.",
          "Total assets remain unchanged."
        ]
      },
      {
        "zh": [
          "负债内部 / 权益内部互转",
          "应付账款转应付票据；资本公积转增实收资本",
          "总额不变"
        ],
        "en": [
          "Transfers within liabilities / within equity",
          "Convert accounts payable into notes payable; transfer Capital Reserve to paid-in capital.",
          "The total remains unchanged."
        ]
      },
      {
        "zh": [
          "负债与权益此消彼长",
          "债转股（负债↓权益↑）；宣告分配现金股利（权益↓负债↑）",
          "资产总额不变"
        ],
        "en": [
          "Offsetting changes in liabilities and equity",
          "Convert debt to equity (liabilities ↓, equity ↑); declare cash dividends (equity ↓, liabilities ↑).",
          "Total assets remain unchanged."
        ]
      }
    ],
    "formula": "扩展等式（结账前）：资产 + 费用（成本）= 负债 + 所有者权益 + 收入",
    "formulaEn": "Expanded equation (before closing): Assets + Expenses (Costs) = Liabilities + Owner's Equity + Revenue",
    "pitfallZh": "高频考坑：① 债转股是负债减少、权益增加，资本公积转增资本才是权益内部一增一减，两者资产总额都不变；② 盈余公积转增实收资本 50,000 元加宣告现金股利 30,000 元，所有者权益只减少 30,000 元；③ 车间折旧进在产品属资产内部一增一减，不减少当期利润。",
    "pitfallEn": "Common exam traps: (1) A debt-to-equity conversion decreases liabilities and increases equity; transferring Capital Reserve to capital is an offsetting change within equity. Neither changes total assets. (2) Transferring 50,000 yuan from Surplus Reserve to paid-in capital and declaring a 30,000 yuan cash dividend decreases Owner's Equity by only 30,000 yuan. (3) Workshop depreciation included in work in progress is an offsetting change within assets and does not reduce current-period profit.",
    "diagram": "accounting-equation"
  },
  {
    "id": "kp-acct-m2-3",
    "mod": "m2",
    "modLabelZh": "模块二 · 要素与复式记账",
    "modLabelEn": "A2 · Elements & Double Entry",
    "anchor": "A2-3 · 借贷记账与试算平衡",
    "anchorEn": "A2-3 · Debits, Credits & Trial Balance",
    "titleZh": "账户结构、借贷记账法与试算平衡的局限",
    "titleEn": "Account Structure, Debit-Credit Rules & Trial Balance Limits",
    "essenceZh": "扩展等式左边（资产、成本、费用）借增贷减，右边（负债、所有者权益、收入）贷增借减；试算平衡只能验证借贷金额相等，查不出不破坏平衡的错账。",
    "essenceEn": "Accounts on the left of the expanded equation (assets, costs, and expenses) increase with debits and decrease with credits. Accounts on the right (liabilities, Owner's Equity, and revenue) increase with credits and decrease with debits. A Trial Balance checks only whether debit and credit amounts are equal; it cannot detect errors that preserve equality.",
    "headersZh": [
      "账户类别",
      "借贷结构与余额",
      "考场辨析"
    ],
    "headersEn": [
      "Account category",
      "Debit-credit structure and balance",
      "Exam distinction"
    ],
    "rows": [
      {
        "zh": [
          "资产类 / 成本类",
          "借增贷减；期末借余 = 期初借余 + 本期借方 − 本期贷方",
          "制造费用、生产成本属成本类，不是损益类；制造费用月末分配后余额为 0"
        ],
        "en": [
          "Assets / costs",
          "Debit increases, credit decreases; closing debit balance = opening debit balance + current-period debits − current-period credits.",
          "Manufacturing Overhead and Production Cost (WIP) are cost accounts, not profit or loss accounts; Manufacturing Overhead has a zero balance after month-end allocation."
        ]
      },
      {
        "zh": [
          "负债类 / 所有者权益类",
          "贷增借减；期末贷余 = 期初贷余 + 本期贷方 − 本期借方",
          "应付账款期初贷余 45,000、借方 72,000、贷方 60,000 → 期末贷余 33,000"
        ],
        "en": [
          "Liabilities / Owner's Equity",
          "Credit increases, debit decreases; closing credit balance = opening credit balance + current-period credits − current-period debits.",
          "Accounts payable: opening credit balance 45,000, debits 72,000, credits 60,000 → closing credit balance 33,000."
        ]
      },
      {
        "zh": [
          "损益类",
          "收入贷增、费用借增；期末全部转入本年利润",
          "结转后期末无余额"
        ],
        "en": [
          "Profit or loss accounts",
          "Revenue increases with credits; expenses increase with debits. All are transferred to current-year profit at period-end.",
          "No closing balance after transfer."
        ]
      },
      {
        "zh": [
          "备抵账户",
          "累计折旧、累计摊销、坏账准备、存货跌价准备：贷增借减、期末贷方余额",
          "属资产类科目，方向却与主账户相反"
        ],
        "en": [
          "Contra accounts",
          "Accumulated depreciation, accumulated amortization, allowance for doubtful accounts, and inventory write-down allowance: credit increases, debit decreases, closing credit balance.",
          "These are asset accounts, but their direction is opposite to the related main account."
        ]
      },
      {
        "zh": [
          "往来双重性质账户",
          "应收、预收、应付、预付按明细账户余额方向定性",
          "明细借方余额一律是资产，贷方余额一律是负债"
        ],
        "en": [
          "Dual-nature receivable and payable accounts",
          "Classify receivables, advances received, payables, and prepayments according to the balance direction of their subsidiary accounts.",
          "A subsidiary debit balance is an asset; a subsidiary credit balance is a liability."
        ]
      },
      {
        "zh": [
          "试算平衡",
          "发生额平衡依据记账规则；余额平衡依据静态会计等式",
          "查不出漏记、重记、借贷反记、串户、同多同少、偶合抵消 6 类错账"
        ],
        "en": [
          "Trial Balance",
          "The equality of period movements follows from the bookkeeping rules; balance equality follows from the static accounting equation.",
          "Cannot detect 6 error types: omission, duplication, reversed debits and credits, posting to the wrong account, equal overstatement or understatement on both sides, and coincidentally offsetting errors."
        ]
      }
    ],
    "formula": "记账规则：有借必有贷，借贷必相等",
    "formulaEn": "Bookkeeping rule: every debit has a corresponding credit, and total debits equal total credits.",
    "pitfallZh": "高频考坑：① 把资产类公式「期初 + 借 − 贷」套到负债类账户上（应付账款错算成 57,000）；② 只设「应收账款」核算的客户月初欠 113 元、月中汇来 500 元，期末贷余 387 元属于预收性质的负债；③ 试算平衡相等既不能断定账簿无误，也不能证明业务真实发生。",
    "pitfallEn": "Common exam traps: (1) Applying the asset formula, opening balance + debits − credits, to a liability account produces an incorrect accounts payable balance of 57,000. (2) A customer accounted for only through accounts receivable owes 113 yuan at the start of the month and remits 500 yuan mid-month; the closing credit balance of 387 yuan is a liability in the nature of an advance received. (3) A balanced Trial Balance proves neither that the books are error-free nor that transactions actually occurred.",
    "figure": {
      "kind": "flow",
      "titleZh": "从等式到平衡",
      "nodesZh": [
        "扩展等式定方向",
        "编制会计分录",
        "登记分类账户",
        "发生额试算平衡",
        "余额试算平衡"
      ],
      "captionZh": "对应表中各类账户的借贷方向行，以及最后一行的两种试算平衡。",
      "titleEn": "From the Equation to the Trial Balance",
      "nodesEn": [
        "Use the expanded equation to determine direction",
        "Prepare journal entries",
        "Post to ledger accounts",
        "Prepare the movements Trial Balance",
        "Prepare the balances Trial Balance"
      ],
      "captionEn": "Corresponds to the debit-credit directions for each account category and the two types of Trial Balance in the final row."
    }
  },
  {
    "id": "kp-acct-m3-1",
    "mod": "m3",
    "modLabelZh": "模块三 · 经济业务核算",
    "modLabelEn": "A3 · Core Transactions",
    "anchor": "A3-1 · 筹资与供应",
    "anchorEn": "A3-1 · Financing & Purchasing",
    "titleZh": "资金筹集、供应过程与 13% 增值税",
    "titleEn": "Financing, Purchasing & 13% VAT",
    "essenceZh": "股权筹资的溢价进资本公积，债权筹资的利息按月计提；一般纳税人的增值税是价外税，进项税不入资产成本、销项税不入收入，期末进项大于销项形成借方留抵。",
    "essenceEn": "Equity financing premiums go to Capital Reserve, while interest on debt financing is accrued monthly. For a general VAT taxpayer, VAT is separate from the price: input VAT is excluded from asset cost and output VAT from revenue. Excess input VAT at period-end creates a debit balance carried forward.",
    "headersZh": [
      "业务",
      "标准分录 / 规则",
      "考场要点"
    ],
    "headersEn": [
      "Transaction",
      "Standard entry / rule",
      "Exam point"
    ],
    "rows": [
      {
        "zh": [
          "投资者投入",
          "借：银行存款（或固定资产） 贷：实收资本、资本公积——资本溢价",
          "超过注册资本份额的部分进资本公积"
        ],
        "en": [
          "Investor contribution",
          "Dr. Bank Deposits (or Fixed Assets); Cr. Paid-in Capital and Capital Reserve—Capital Premium.",
          "The amount exceeding the investor's share of registered capital goes to Capital Reserve."
        ]
      },
      {
        "zh": [
          "借款与利息",
          "按月计提：借：财务费用 贷：应付利息",
          "支付上期已计提利息冲减应付利息，不再记财务费用"
        ],
        "en": [
          "Borrowings and interest",
          "Monthly accrual: Dr. Finance Expenses; Cr. Interest Payable.",
          "Paying interest accrued in a prior period reduces Interest Payable; it is not recorded again as Finance Expenses."
        ]
      },
      {
        "zh": [
          "资本结构调整",
          "转增：借：资本公积 贷：实收资本；债转股：借：应付账款 贷：实收资本",
          "前者权益内部互转，后者负债↓权益↑，资产总额均不变"
        ],
        "en": [
          "Capital structure adjustment",
          "Capitalization: Dr. Capital Reserve; Cr. Paid-in Capital. Debt-to-equity conversion: Dr. Accounts Payable; Cr. Paid-in Capital.",
          "The former is a transfer within equity; the latter decreases liabilities and increases equity. Neither changes total assets."
        ]
      },
      {
        "zh": [
          "购入设备或材料",
          "借：固定资产（或原材料）[不含税]、应交税费——应交增值税（进项税额） 贷：银行存款或应付账款 [价税合计]",
          "进项税不计入资产成本；应付账款按价税合计入账"
        ],
        "en": [
          "Purchase of equipment or materials",
          "Dr. Fixed Assets (or Raw Materials) [excluding VAT] and Taxes Payable—VAT Payable (Input VAT); Cr. Bank Deposits or Accounts Payable [total including VAT].",
          "Input VAT is excluded from asset cost; Accounts Payable is recorded at the total including VAT."
        ]
      },
      {
        "zh": [
          "留抵进项税",
          "累计进项税额 > 累计销项税额，应交增值税呈借方余额",
          "星桥口径列「其他流动资产」；教材简易口径在「应交税费」以负号填列"
        ],
        "en": [
          "Input VAT carried forward",
          "When cumulative input VAT exceeds cumulative output VAT, VAT Payable has a debit balance.",
          "Xingqiao presents it as Other Current Assets; the simplified textbook approach presents it as a negative amount under Taxes Payable."
        ]
      }
    ],
    "formula": "不含税价 = 含税价 ÷ (1 + 13%)；增值税额 = 不含税价 × 13%",
    "formulaEn": "Price excluding VAT = Price including VAT ÷ (1 + 13%); VAT = Price excluding VAT × 13%",
    "pitfallZh": "高频考坑：① 直接拿含税价 56,500 × 13% 得 7,345 是错的，应先除以 1.13 得收入 50,000、税额 6,500；② 赊购不含税 20,000 元材料：原材料记 20,000，应付账款记 22,600；③ 偿还短期借款 15,000 元及上期已提利息 400 元：借：短期借款 15,000、应付利息 400 贷：银行存款 15,400。",
    "pitfallEn": "Common exam traps: (1) Multiplying the VAT-inclusive price of 56,500 directly by 13% to obtain 7,345 is wrong. First divide by 1.13 to obtain revenue of 50,000 and VAT of 6,500. (2) For materials purchased on credit for 20,000 yuan excluding VAT, record Raw Materials at 20,000 and Accounts Payable at 22,600. (3) To repay a short-term loan of 15,000 yuan and 400 yuan of interest accrued in the prior period: Dr. Short-term Borrowings 15,000 and Interest Payable 400; Cr. Bank Deposits 15,400.",
    "figure": {
      "kind": "flow",
      "titleZh": "增值税的价外流转",
      "nodesZh": [
        "价税分离",
        "进项挂应交税费",
        "销项挂应交税费",
        "进销轧差",
        "借余留抵或贷余应交"
      ],
      "captionZh": "对应表中「购入设备或材料」与「留抵进项税」两行：税额全程走应交税费，不进成本与收入。",
      "titleEn": "VAT Flows Separately from Price",
      "nodesEn": [
        "Separate price and VAT",
        "Record input VAT in Taxes Payable",
        "Record output VAT in Taxes Payable",
        "Offset input against output VAT",
        "Debit balance carried forward or credit balance payable"
      ],
      "captionEn": "For the equipment or materials purchase and input VAT carried forward rows, VAT flows through Taxes Payable and is excluded from cost and revenue."
    }
  },
  {
    "id": "kp-acct-m3-2",
    "mod": "m3",
    "modLabelZh": "模块三 · 经济业务核算",
    "modLabelEn": "A3 · Core Transactions",
    "anchor": "A3-2 · 生产成本与折旧",
    "anchorEn": "A3-2 · Production Costs & Depreciation",
    "titleZh": "生产过程：生产成本 vs 期间费用与「折旧进在产品」",
    "titleEn": "Production Costs vs Period Expenses & Depreciation into WIP",
    "essenceZh": "直接材料、直接人工、制造费用先资本化进存货，销售、管理、财务三项期间费用直接冲减当期利润；车间设备折旧只要产品未完工销售，就不进入当期利润表。",
    "essenceEn": "Direct materials, direct labor, and Manufacturing Overhead are first capitalized in inventory. Selling, administrative, and finance Period Expenses directly reduce current-period profit. Workshop equipment depreciation does not enter the current-period income statement while the products remain unfinished and unsold.",
    "headersZh": [
      "项目",
      "归集路径",
      "对当期利润的影响"
    ],
    "headersEn": [
      "Item",
      "Accumulation path",
      "Effect on current-period profit"
    ],
    "rows": [
      {
        "zh": [
          "直接材料 / 直接人工",
          "借：生产成本——X 产品 贷：原材料 / 应付职工薪酬",
          "先进存货，销售结转主营业务成本时才影响利润"
        ],
        "en": [
          "Direct materials / direct labor",
          "Dr. Production Cost (WIP)—Product X; Cr. Raw Materials / Employee Compensation Payable.",
          "First included in inventory; affects profit only when transferred to cost of principal operations upon sale."
        ]
      },
      {
        "zh": [
          "制造费用",
          "车间管理人员薪酬、车间设备折旧、车间水电先记制造费用，月末按工时比例（星桥为 4:6）分配入生产成本",
          "月末余额归零，本身不直接进利润表"
        ],
        "en": [
          "Manufacturing Overhead",
          "Record workshop management staff compensation, workshop equipment depreciation, and workshop utilities in Manufacturing Overhead, then allocate to Production Cost (WIP) at month-end by labor hours (4:6 for Xingqiao).",
          "The month-end balance is zero; it does not itself enter the income statement directly."
        ]
      },
      {
        "zh": [
          "完工与在产品",
          "完工：借：库存商品 贷：生产成本；生产成本剩余借方余额即期末在产品",
          "在产品并入资产负债表「存货」"
        ],
        "en": [
          "Finished goods and work in progress",
          "On completion: Dr. Finished Goods; Cr. Production Cost (WIP). The remaining debit balance in Production Cost (WIP) is closing work in progress.",
          "Work in progress is included in inventory on the balance sheet."
        ]
      },
      {
        "zh": [
          "期间费用",
          "销售费用（广告、销售部门）、管理费用（行政部门、办公、差旅）、财务费用（利息、手续费）",
          "直接冲减当期营业利润"
        ],
        "en": [
          "Period Expenses",
          "Selling expenses (advertising and the sales department), administrative expenses (administration, office, and travel), and finance expenses (interest and fees).",
          "Directly reduce current-period Operating Profit."
        ]
      },
      {
        "zh": [
          "固定资产折旧起止",
          "当月增加当月不提、次月起提；当月减少当月照提、次月停提",
          "星桥 12 月购入设备，次年 1 月起提 2,600 元"
        ],
        "en": [
          "Start and end of fixed asset depreciation",
          "Assets added during a month begin depreciation the following month; assets disposed of during a month continue to be depreciated that month and stop the following month.",
          "Xingqiao purchased equipment in December and starts depreciating it at 2,600 yuan in January of the following year."
        ]
      }
    ],
    "formula": "借：制造费用 贷：累计折旧 → 借：生产成本 贷：制造费用 → 借：库存商品 贷：生产成本",
    "formulaEn": "Dr. Manufacturing Overhead; Cr. Accumulated Depreciation → Dr. Production Cost (WIP); Cr. Manufacturing Overhead → Dr. Finished Goods; Cr. Production Cost (WIP)",
    "pitfallZh": "高频考坑：① 车间设备折旧不进管理费用，也不直接冲减当月营业利润；② 星桥 1 月折旧 2,600 元按 4:6 分入 A（1,040）、B（1,560）在产品，固定资产净值 48,000 → 45,400，生产成本 5,700 → 8,300，1 月利润表看不到这笔数；③ 制造费用、生产成本属成本类科目，不是损益类。",
    "pitfallEn": "Common exam traps: (1) Workshop equipment depreciation is not an administrative expense and does not directly reduce the month's Operating Profit. (2) Xingqiao's January depreciation of 2,600 yuan is allocated 4:6 to work in progress for A (1,040) and B (1,560). Net fixed assets fall from 48,000 to 45,400, while Production Cost (WIP) rises from 5,700 to 8,300. The amount does not appear in the January income statement. (3) Manufacturing Overhead and Production Cost (WIP) are cost accounts, not profit or loss accounts.",
    "figure": {
      "kind": "flow",
      "titleZh": "车间折旧的成本分流",
      "nodesZh": [
        "车间设备折旧",
        "制造费用",
        "生产成本（在产品）",
        "库存商品",
        "主营业务成本"
      ],
      "captionZh": "对应表中制造费用、完工与在产品两行：只有走到最后一环被销售结转，才进入利润表。",
      "titleEn": "The Cost Path of Workshop Depreciation",
      "nodesEn": [
        "Workshop equipment depreciation",
        "Manufacturing Overhead",
        "Production Cost (WIP)",
        "Finished Goods",
        "Cost of principal operations"
      ],
      "captionEn": "For the Manufacturing Overhead and finished goods and work in progress rows, the cost enters the income statement only at the final step, when transferred on sale."
    }
  },
  {
    "id": "kp-acct-m3-3",
    "mod": "m3",
    "modLabelZh": "模块三 · 经济业务核算",
    "modLabelEn": "A3 · Core Transactions",
    "anchor": "A3-3 · 销售与账结法",
    "anchorEn": "A3-3 · Sales & Monthly Closing",
    "titleZh": "销售过程、账结法与星桥两期利润阶梯",
    "titleEn": "Sales, Monthly Closing & the Xingqiao Two-Period Profit Ladder",
    "essenceZh": "确认收入的同时结转成本（配比）；账结法每月末把损益类账户转入本年利润，只有年末才把本年利润转入「利润分配——未分配利润」。",
    "essenceEn": "Recognize revenue and transfer the corresponding cost in the same period. Under monthly closing, transfer income and expense accounts to Current Year Profit at each month-end; transfer Current Year Profit to Profit Distribution - Retained Earnings only at year-end.",
    "headersZh": [
      "环节",
      "规则与分录",
      "星桥两期数据"
    ],
    "headersEn": [
      "Stage",
      "Rules and entries",
      "Xingqiao two-period data"
    ],
    "rows": [
      {
        "zh": [
          "销售与配比",
          "借：银行存款或应收账款 贷：主营业务收入、应交税费——应交增值税（销项税额）；同步结转主营业务成本",
          "12 月主营业务收入 40,400、成本 14,800；售原材料其他业务收入 2,200、成本 1,250"
        ],
        "en": [
          "Sales and matching",
          "Dr. Bank Deposits or Accounts Receivable; Cr. Main Business Revenue and Taxes Payable - VAT Payable (Output VAT). At the same time, transfer the cost to Main Business Cost.",
          "December: Main Business Revenue 40,400 and cost 14,800; raw material sales: Other Business Revenue 2,200 and cost 1,250."
        ]
      },
      {
        "zh": [
          "计提坏账准备",
          "借：信用减值损失 贷：坏账准备",
          "1 月应收余额 15,300 按 10% 提 1,530，应收净值 13,770"
        ],
        "en": [
          "Allowance for doubtful accounts",
          "Dr. Credit Impairment Loss; Cr. Allowance for Doubtful Accounts.",
          "January receivables of 15,300 at 10% require an allowance of 1,530; net receivables are 13,770."
        ]
      },
      {
        "zh": [
          "所得税费用",
          "借：所得税费用 贷：应交税费——应交企业所得税（应纳税所得额 × 25%）",
          "12 月罚款 450 不得扣除：(22,870 + 450) × 25% = 5,830；1 月坏账 1,530 调增：6,160 × 25% = 1,540"
        ],
        "en": [
          "Income tax expense",
          "Dr. Income Tax Expense; Cr. Taxes Payable - Corporate Income Tax Payable (taxable income × 25%).",
          "December: a fine of 450 is non-deductible: (22,870 + 450) × 25% = 5,830. January: add back the doubtful debt allowance of 1,530: 6,160 × 25% = 1,540."
        ]
      },
      {
        "zh": [
          "账结法月末结转",
          "每月末损益类账户全部转入本年利润，余额归零",
          "12 月营业利润 22,230、利润总额 22,870、净利润 17,040；1 月营业利润 = 利润总额 = 4,630，净利润 3,090"
        ],
        "en": [
          "Month-end closing",
          "At each month-end, transfer all income and expense accounts to Current Year Profit, leaving zero balances.",
          "December: Operating Profit 22,230, Profit Before Tax 22,870, and Net Profit 17,040. January: Operating Profit = Profit Before Tax = 4,630; Net Profit 3,090."
        ]
      },
      {
        "zh": [
          "年末 vs 年中",
          "年末：借：本年利润 贷：利润分配——未分配利润；年中月份不转",
          "12 月末本年利润归 0；1 月末本年利润保留贷方余额 3,090"
        ],
        "en": [
          "Year-end vs. interim months",
          "At year-end: Dr. Current Year Profit; Cr. Profit Distribution - Retained Earnings. Do not make this transfer in interim months.",
          "At the end of December, Current Year Profit is zero; at the end of January, it retains a credit balance of 3,090."
        ]
      }
    ],
    "formula": "营业利润 + 营业外收入 − 营业外支出 = 利润总额；利润总额 − 所得税费用 = 净利润",
    "formulaEn": "Operating Profit + Non-Operating Income − Non-Operating Expense = Profit Before Tax; Profit Before Tax − Income Tax Expense = Net Profit",
    "pitfallZh": "高频考坑：① 年中（如 1 月末）不能把本年利润转入未分配利润；② 一般计税可抵扣且不含税价不变时，叠加 13% 增值税后星桥两期净利润与不含税口径完全一致（实务若产生实缴增值税，城建税及附加会影响利润）；③ 卖原材料走其他业务收入与其他业务成本，不是营业外收入。",
    "pitfallEn": "Common traps: (1) Do not transfer Current Year Profit to Retained Earnings at an interim month-end, such as January. (2) When input VAT is deductible under the general VAT method and prices excluding VAT remain unchanged, adding VAT (13%) leaves Xingqiao's Net Profit in both periods identical to the amounts calculated excluding VAT. In practice, urban maintenance and construction tax and surcharges on VAT actually paid can affect profit. (3) Record raw material sales as Other Business Revenue and Other Business Cost, not Non-Operating Income.",
    "figure": {
      "kind": "flow",
      "titleZh": "账结法结转链",
      "nodesZh": [
        "收入费用发生",
        "月末转入本年利润",
        "损益账户归零",
        "年末转未分配利润"
      ],
      "captionZh": "对应表中「账结法月末结转」与「年末 vs 年中」两行：1 月末停在第三步，12 月末走完全链。",
      "titleEn": "Monthly Closing Transfer Chain",
      "nodesEn": [
        "Revenue and expenses arise",
        "Transfer to Current Year Profit at month-end",
        "Income and expense accounts return to zero",
        "Transfer to Retained Earnings at year-end"
      ],
      "captionEn": "Corresponds to the month-end closing and year-end vs. interim rows: stop at the third step at the end of January; complete the chain at the end of December."
    }
  },
  {
    "id": "kp-acct-m4-1",
    "mod": "m4",
    "modLabelZh": "模块四 · 凭证账簿清查",
    "modLabelEn": "A4 · Vouchers & Count",
    "anchor": "A4-1 · 凭证与账簿",
    "anchorEn": "A4-1 · Vouchers & Ledgers",
    "titleZh": "会计凭证分类与账簿账页格式",
    "titleEn": "Voucher Classification & Ledger Formats",
    "essenceZh": "原始凭证证明经济业务发生，记账凭证是登记账簿的直接依据；账页格式按「只要金额、兼要数量、按项目分栏」三种需求选择。",
    "essenceEn": "Source Documents evidence transactions; Journal Vouchers provide the direct basis for ledger entries. Choose ledger formats according to whether they track amounts only, quantities and amounts, or amounts by item.",
    "headersZh": [
      "对象",
      "分类与规则",
      "高频考点"
    ],
    "headersEn": [
      "Item",
      "Classification and rules",
      "Common exam points"
    ],
    "rows": [
      {
        "zh": [
          "原始凭证",
          "自制（领料单、入库单、折旧计算表）与外来（增值税专用发票、银行收款通知）；一次、累计、汇总凭证",
          "限额领料单是累计凭证；购销合同、请购单、银行存款余额调节表、对账单都不是原始凭证"
        ],
        "en": [
          "Source Documents",
          "Internally prepared documents include material requisitions, goods received notes, and depreciation schedules; external documents include special VAT invoices and bank receipt notices. Documents may also be single-use, cumulative, or summary documents.",
          "A materials requisition with a prescribed limit is a cumulative voucher. Purchase and sales contracts, purchase requisitions, Bank Reconciliation Statements, and account statements are not Source Documents."
        ]
      },
      {
        "zh": [
          "记账凭证",
          "收款凭证（借方有现金或银行存款）、付款凭证（贷方有现金或银行存款）、转账凭证",
          "提现只填银行存款付款凭证，存现只填库存现金付款凭证，防止重复记账"
        ],
        "en": [
          "Journal Vouchers",
          "Receipt Vouchers have cash or bank deposits on the debit side; Payment Vouchers have cash or bank deposits on the credit side. Transfer Vouchers record other transactions.",
          "For cash withdrawals, prepare only a Bank Deposits Payment Voucher. For cash deposits, prepare only a Cash on Hand Payment Voucher to prevent duplicate entries."
        ]
      },
      {
        "zh": [
          "账簿按用途",
          "序时账（现金、银行存款日记账，订本式）、分类账（总账订本式，明细账活页式，固定资产卡片式）、备查账",
          "备查账簿只作辅助登记，无需借贷平衡"
        ],
        "en": [
          "Ledgers by purpose",
          "Chronological ledgers include bound cash and bank journals. Classification ledgers include bound general ledgers, loose-leaf subsidiary ledgers, and card ledgers for fixed assets. Memorandum ledgers provide supplementary records.",
          "Memorandum ledgers are supplementary and need not balance debits and credits."
        ]
      },
      {
        "zh": [
          "账页格式",
          "三栏式（日记账、总账、往来、实收资本）；数量金额式（原材料、库存商品）；多栏式（生产成本、制造费用、管理费用、主营业务收入）",
          "多栏式不设数量栏"
        ],
        "en": [
          "Ledger formats",
          "Three-column: journals, general ledger, receivables and payables, and Paid-in Capital. Quantity-and-amount: Raw Materials and Inventory Goods. Multi-column: Production Cost (WIP), Manufacturing Overhead, Administrative Expenses, and Main Business Revenue.",
          "Multi-column ledgers have no quantity column."
        ]
      },
      {
        "zh": [
          "平行登记",
          "总账与明细账方向相同、期间一致、依据相同、金额相等",
          "是核对总账与所属明细账的依据"
        ],
        "en": [
          "Parallel recording",
          "General and subsidiary ledger entries have the same debit or credit direction, accounting period, source, and amount.",
          "This provides the basis for reconciling the general ledger with its subsidiary ledgers."
        ]
      }
    ],
    "formula": "",
    "pitfallZh": "高频考坑：① 现金与银行存款互转若同时填收款、付款两张凭证，会重复记账；② 存现减少的是库存现金，应填库存现金付款凭证而不是银行存款付款凭证；③ 原材料、库存商品要同时掌握数量和金额，用数量金额式而不是多栏式。",
    "pitfallEn": "Common traps: (1) Preparing both a Receipt Voucher and a Payment Voucher for a transfer between cash and bank deposits duplicates the entry. (2) Depositing cash reduces Cash on Hand, so use a Cash on Hand Payment Voucher, not a Bank Deposits Payment Voucher. (3) Raw Materials and Inventory Goods require both quantity and amount records, so use the quantity-and-amount format rather than the multi-column format.",
    "figure": {
      "kind": "cycle",
      "titleZh": "凭证到报表的会计循环",
      "nodesZh": [
        "取得审核原始凭证",
        "编制记账凭证",
        "登记账簿",
        "对账与财产清查",
        "编制财务报告"
      ],
      "captionZh": "对应表中原始凭证、记账凭证、账簿三行：本期报表编完，下一期又从新的原始凭证开始。",
      "titleEn": "Accounting Cycle: Vouchers to Reports",
      "nodesEn": [
        "Obtain and review Source Documents",
        "Prepare Journal Vouchers",
        "Record entries in ledgers",
        "Reconcile accounts and count assets",
        "Prepare financial reports"
      ],
      "captionEn": "Corresponds to the Source Document, Journal Voucher, and ledger rows: after the current period's reports are complete, the next period begins with new Source Documents."
    }
  },
  {
    "id": "kp-acct-m4-2",
    "mod": "m4",
    "modLabelZh": "模块四 · 凭证账簿清查",
    "modLabelEn": "A4 · Vouchers & Count",
    "anchor": "A4-2 · 财产清查与调节表",
    "anchorEn": "A4-2 · Asset Counts & Bank Reconciliation",
    "titleZh": "财产清查方法与银行存款余额调节表",
    "titleEn": "Property Count Methods & Bank Reconciliation",
    "essenceZh": "财产清查通过盘点或核对做到账实相符；银行存款按「谁没记调谁、收加付减」编制余额调节表，得出可动用实有数，但调节表不能作为调账凭证。",
    "essenceEn": "Asset counts and reconciliations align records with actual holdings. For bank reconciliation, adjust the side that has not recorded each item: add receipts and subtract payments. The adjusted balance is the actual available balance, but the statement cannot support ledger adjustments.",
    "headersZh": [
      "清查对象",
      "方法与处理",
      "考场铁律"
    ],
    "headersEn": [
      "Item counted or reconciled",
      "Method and treatment",
      "Essential exam rule"
    ],
    "rows": [
      {
        "zh": [
          "库存现金",
          "实地盘点法（出纳必须在场），填制《库存现金盘点报告表》",
          "严禁白条抵库；盘点报告表既是原始凭证又是调账依据"
        ],
        "en": [
          "Cash on Hand",
          "Perform a physical count with the cashier present and prepare a Cash Count Report.",
          "IOUs must not be treated as cash. The count report is both a Source Document and a basis for adjusting accounts."
        ]
      },
      {
        "zh": [
          "现金盘盈盘亏",
          "先挂待处理财产损溢；无法查明原因的盘盈记营业外收入，盘亏记管理费用",
          "由责任人赔偿的部分记其他应收款"
        ],
        "en": [
          "Cash surpluses and shortages",
          "First record the amount in Pending Property Gains and Losses. An unexplained surplus is Non-Operating Income; an unexplained shortage is an Administrative Expense.",
          "Record amounts recoverable from responsible parties as Other Receivables."
        ]
      },
      {
        "zh": [
          "银行存款",
          "核对账目法：银行存款日记账与银行对账单逐笔核对",
          "未达账项通过余额调节表消除"
        ],
        "en": [
          "Bank deposits",
          "Reconcile the bank deposit journal with the bank statement transaction by transaction.",
          "Account for outstanding items in the Bank Reconciliation Statement."
        ]
      },
      {
        "zh": [
          "实物资产 / 往来款项",
          "实物用实地盘点法与技术推算法；往来款项用发函询证法",
          "技术推算法用于煤炭、砂石等大堆笨重物资"
        ],
        "en": [
          "Physical assets / receivables and payables",
          "Use physical counts and technical estimation for physical assets; use confirmation letters for receivables and payables.",
          "Technical estimation is used for bulky stockpiles such as coal, sand, and gravel."
        ]
      },
      {
        "zh": [
          "银行存款余额调节表",
          "企账 + 银收企未收 − 银付企未付 = 银单 + 企收银未收 − 企付银未付",
          "调节后余额是实有数；不能据以登记日记账，须等结算凭证到达后入账"
        ],
        "en": [
          "Bank Reconciliation Statement",
          "Company book balance + receipts recorded by bank but not company − payments recorded by bank but not company = bank statement balance + receipts recorded by company but not bank − payments recorded by company but not bank.",
          "The adjusted balance is the actual balance. Do not post it to the journal; record outstanding items when the settlement documents arrive."
        ]
      }
    ],
    "formula": "银行存款实有数 = 企账余额 + 银收企未收 − 银付企未付 = 银单余额 + 企收银未收 − 企付银未付",
    "formulaEn": "Actual Bank Deposit Balance = Company Book Balance + Receipts Recorded by Bank but Not Company − Payments Recorded by Bank but Not Company = Bank Statement Balance + Receipts Recorded by Company but Not Bank − Payments Recorded by Company but Not Bank",
    "pitfallZh": "高频考坑：① 调节表只验证实有数，不能作为原始凭证补登未达账项；② 银付企未付要从企业日记账余额中减去，不是加上；③ 无法查明原因的现金盘亏记管理费用，别放营业外支出；④ 例：158,000 + 21,000 − 4,500 = 172,500 + 12,000 − 10,000 = 174,500。",
    "pitfallEn": "Common traps: (1) The reconciliation statement only verifies the actual balance; it is not a Source Document for recording outstanding items. (2) Subtract payments recorded by the bank but not the company from the company's journal balance. (3) Record unexplained cash shortages as Administrative Expenses, not Non-Operating Expenses. (4) Example: 158,000 + 21,000 − 4,500 = 172,500 + 12,000 − 10,000 = 174,500.",
    "figure": {
      "kind": "flow",
      "titleZh": "未达账项调节路径",
      "nodesZh": [
        "企账与银单不符",
        "找出四类未达账项",
        "谁没记调谁",
        "双方余额相等",
        "凭证到达再入账"
      ],
      "captionZh": "对应表中「银行存款余额调节表」一行：相等余额只是验证结果，真正入账要等最后一步。",
      "titleEn": "Reconciling Outstanding Items",
      "nodesEn": [
        "Company books differ from bank statement",
        "Identify four types of outstanding items",
        "Adjust the side that has not recorded each item",
        "The two adjusted balances agree",
        "Post when documents arrive"
      ],
      "captionEn": "Corresponds to the Bank Reconciliation Statement row: matching balances verify the reconciliation; actual posting occurs only at the final step."
    }
  },
  {
    "id": "kp-acct-m5-1",
    "mod": "m5",
    "modLabelZh": "模块五 · 财务报表",
    "modLabelEn": "A5 · Statements",
    "anchor": "A5-1 · 报告构成与资产负债表",
    "anchorEn": "A5-1 · Financial Reports & the Balance Sheet",
    "titleZh": "财务报告构成、表头规范与资产负债表填列方法",
    "titleEn": "Financial Report Structure, Headers & Balance Sheet Preparation",
    "essenceZh": "财务报表由四张报表加附注构成；资产负债表是反映特定日期的静态账户式报表，资产按流动性、负债按偿还期、所有者权益按永久程度排列。",
    "essenceEn": "Financial statements comprise four statements and accompanying notes. The balance sheet is a static, account-form statement at a specific date; assets are ordered by liquidity, liabilities by maturity, and Owner's Equity by permanence.",
    "headersZh": [
      "要点",
      "规则",
      "典型项目 / 例子"
    ],
    "headersEn": [
      "Key point",
      "Rule",
      "Typical items / examples"
    ],
    "rows": [
      {
        "zh": [
          "构成与分类",
          "四表（资产负债表、利润表、现金流量表、所有者权益变动表）+ 附注",
          "资产负债表是静态报表，利润表与现金流量表是动态报表；短于一个完整会计年度的都叫中期报告"
        ],
        "en": [
          "Components and classification",
          "Four statements: balance sheet, income statement, cash flow statement, and statement of changes in Owner's Equity; plus notes.",
          "The balance sheet is static; the income statement and cash flow statement are dynamic. Reports covering less than a full accounting year are interim reports."
        ]
      },
      {
        "zh": [
          "表头三要素",
          "编制单位 + 日期或期间 + 单位：元",
          "资产负债表写「2026 年 12 月 31 日」；利润表写「2026 年 12 月」"
        ],
        "en": [
          "Three header elements",
          "Reporting entity + date or period + unit: yuan.",
          "Balance sheet: December 31, 2026. Income statement: December 2026."
        ]
      },
      {
        "zh": [
          "排列规则",
          "资产按流动性大小；负债按偿还期限长短；所有者权益按永久程度高低",
          "实收资本 → 资本公积 → 盈余公积 → 未分配利润"
        ],
        "en": [
          "Order of presentation",
          "Order assets by liquidity, liabilities by maturity, and Owner's Equity by permanence.",
          "Paid-in Capital → Capital Reserve → Surplus Reserve → Retained Earnings."
        ]
      },
      {
        "zh": [
          "总账直接 / 多个总账计算填列",
          "短期借款、实收资本直接抄录；货币资金、存货、固定资产由多个总账加减",
          "货币资金 = 库存现金 + 银行存款 + 其他货币资金"
        ],
        "en": [
          "Direct general ledger balances / calculations from multiple accounts",
          "Copy Short-Term Borrowings and Paid-in Capital directly; calculate Cash and Cash Equivalents, Inventory, and Fixed Assets using additions and deductions across multiple general ledger accounts.",
          "Cash and Cash Equivalents = Cash on Hand + Bank Deposits + Other Monetary Funds."
        ]
      },
      {
        "zh": [
          "总账与明细账分析填列",
          "总账余额扣除明细账中一年内到期的部分",
          "长期借款 200,000 中 60,000 一年内到期：长期借款填 140,000，一年内到期的非流动负债填 60,000"
        ],
        "en": [
          "Analysis of general and subsidiary ledgers",
          "Deduct the portion due within one year, identified in the subsidiary ledger, from the general ledger balance.",
          "Of Long-Term Borrowings of 200,000, 60,000 is due within one year: report 140,000 as Long-Term Borrowings and 60,000 as Non-Current Liabilities Due Within One Year."
        ]
      }
    ],
    "formula": "固定资产 = 固定资产原值 − 累计折旧 − 固定资产减值准备；存货 = 在途物资 + 原材料 + 生产成本 + 库存商品 − 存货跌价准备（简化口径）",
    "formulaEn": "Fixed Assets = Original Cost of Fixed Assets − Accumulated Depreciation − Fixed Asset Impairment Allowance; Inventory = Materials in Transit + Raw Materials + Production Cost (WIP) + Inventory Goods − Inventory Write-Down Allowance (simplified)",
    "pitfallZh": "高频考坑：① 资产负债表表头写成「12 月」或「2026 年度」、利润表写成「12 月 31 日」都会扣分；② 货币资金由三个总账相加，不涉及明细账拆分；③ 长期借款不扣一年内到期部分，会让流动负债合计与非流动负债合计同时出错。",
    "pitfallEn": "Common traps: (1) A balance sheet headed December or the year 2026, or an income statement headed December 31, loses marks. (2) Cash and Cash Equivalents combines three general ledger accounts; it does not require splitting subsidiary balances. (3) Failure to deduct the portion of Long-Term Borrowings due within one year misstates both total current liabilities and total non-current liabilities.",
    "figure": {
      "kind": "flow",
      "titleZh": "资产负债表五步成表",
      "nodesZh": [
        "写全表头三要素",
        "总账余额直接抄",
        "多总账加减抵销",
        "明细账重分类",
        "扣一年内到期"
      ],
      "captionZh": "对应表中表头与各填列方法行：从直接填列到分析填列，难度逐级上升。",
      "titleEn": "Five Steps to Prepare a Balance Sheet",
      "nodesEn": [
        "Complete the three header elements",
        "Copy applicable general ledger balances",
        "Add and deduct multiple general ledger balances",
        "Reclassify subsidiary ledger balances",
        "Deduct amounts due within one year"
      ],
      "captionEn": "Corresponds to the header and preparation-method rows: the steps progress from direct entry to analytical preparation."
    }
  },
  {
    "id": "kp-acct-m5-2",
    "mod": "m5",
    "modLabelZh": "模块五 · 财务报表",
    "modLabelEn": "A5 · Statements",
    "anchor": "A5-2 · 往来重分类",
    "anchorEn": "A5-2 · Receivables/Payables Reclassification",
    "titleZh": "往来四兄弟重分类与年中未分配利润综合填列",
    "titleEn": "Receivable/Payable Reclassification & Mid-Year Retained Earnings",
    "essenceZh": "往来账户按明细余额方向重分类：借方填资产、贷方填负债，只有资产方项目才扣坏账准备；年中月份的未分配利润须把本年利润与利润分配各明细带符号合并计算。",
    "essenceEn": "Reclassify receivables and payables according to subsidiary account balances: debit balances as assets and credit balances as liabilities. Deduct allowances for doubtful accounts only from asset items. For interim Retained Earnings, combine Current Year Profit and the relevant Profit Distribution subsidiary balances with their proper signs.",
    "headersZh": [
      "报表项目",
      "填列公式",
      "考场例题"
    ],
    "headersEn": [
      "Statement item",
      "Calculation",
      "Exam example"
    ],
    "rows": [
      {
        "zh": [
          "应收账款",
          "应收明细借余 + 预收明细借余 − 坏账准备",
          "110,000 + 15,000 − 5,000 = 120,000"
        ],
        "en": [
          "Accounts Receivable",
          "Debit balances in Accounts Receivable subsidiary accounts + debit balances in Advances from Customers subsidiary accounts − Allowance for Doubtful Accounts.",
          "110,000 + 15,000 − 5,000 = 120,000."
        ]
      },
      {
        "zh": [
          "预收款项",
          "应收明细贷余 + 预收明细贷余（不减坏账准备）",
          "20,000 + 45,000 = 65,000"
        ],
        "en": [
          "Advances from Customers",
          "Credit balances in Accounts Receivable subsidiary accounts + credit balances in Advances from Customers subsidiary accounts; do not deduct an Allowance for Doubtful Accounts.",
          "20,000 + 45,000 = 65,000."
        ]
      },
      {
        "zh": [
          "应付账款",
          "应付明细贷余 + 预付明细贷余",
          "大地公司：42,000 + 48,000 + 1,800 = 91,800"
        ],
        "en": [
          "Accounts Payable",
          "Credit balances in Accounts Payable subsidiary accounts + credit balances in Prepayments subsidiary accounts.",
          "Dadi Co.: 42,000 + 48,000 + 1,800 = 91,800."
        ]
      },
      {
        "zh": [
          "预付款项",
          "(应付明细借余 + 预付明细借余) − 相应坏账准备",
          "大地公司：30,000 + 30,000 = 60,000"
        ],
        "en": [
          "Prepayments",
          "(Debit balances in Accounts Payable subsidiary accounts + debit balances in Prepayments subsidiary accounts) − corresponding Allowance for Doubtful Accounts.",
          "Dadi Co.: 30,000 + 30,000 = 60,000."
        ]
      },
      {
        "zh": [
          "年中未分配利润",
          "期初未分配利润贷余 + 本年利润贷余 − 应付现金股利借余",
          "星桥 1 月末：17,040 + 3,090 − 4,800 = 15,330"
        ],
        "en": [
          "Interim Retained Earnings",
          "Opening credit balance of Retained Earnings + credit balance of Current Year Profit − debit balance of cash dividends payable.",
          "Xingqiao at the end of January: 17,040 + 3,090 − 4,800 = 15,330."
        ]
      },
      {
        "zh": [
          "其他应付款（合并列报）",
          "其他应付款 + 应付利息 + 应付股利",
          "星桥 1 月末：210 + 4,800 = 5,010"
        ],
        "en": [
          "Other Payables (combined presentation)",
          "Other Payables + Interest Payable + Dividends Payable.",
          "Xingqiao at the end of January: 210 + 4,800 = 5,010."
        ]
      }
    ],
    "formula": "口诀：两收看应收与预收，两付看应付与预付；借方填资产，贷方填负债",
    "formulaEn": "For receivables, examine Accounts Receivable and Advances from Customers; for payables, examine Accounts Payable and Prepayments. Debit balances are assets; credit balances are liabilities.",
    "pitfallZh": "高频考坑：① 预收款项（或合同负债）是负债，绝不减坏账准备，部分旧讲义写成减坏账属错误；② 预付款项用的是「应付账款明细借方」，不是「应收账款明细借方」；③ 年中未分配利润漏加本年利润贷余或漏减已宣告股利借余（正确：25,000 + 6,400 − 8,000 = 23,400）；④ 若表样用「合同负债」，须按不含税对价列报，增值税拆列应交税费——待转销项税额。",
    "pitfallEn": "Common traps: (1) Advances from Customers, or Contract Liabilities, are liabilities; never deduct an Allowance for Doubtful Accounts. Older notes that say otherwise are incorrect. (2) Prepayments use debit balances in Accounts Payable subsidiary accounts, not Accounts Receivable subsidiary accounts. (3) For interim Retained Earnings, include the credit balance of Current Year Profit and deduct the debit balance for declared dividends: 25,000 + 6,400 − 8,000 = 23,400. (4) If the statement uses Contract Liabilities, present consideration excluding VAT and separately present VAT in Taxes Payable - Output VAT to Be Transferred.",
    "figure": {
      "kind": "flow",
      "titleZh": "往来明细的重分类",
      "nodesZh": [
        "拆到明细账户",
        "看余额方向",
        "借余归资产项目",
        "贷余归负债项目",
        "资产项目扣坏账"
      ],
      "captionZh": "对应表中前四行：先按余额方向归类，最后只对应收账款、预付款项扣减坏账准备。",
      "titleEn": "Reclassifying Receivable and Payable Balances",
      "nodesEn": [
        "Separate balances by subsidiary account",
        "Check the direction of each balance",
        "Classify debit balances as assets",
        "Classify credit balances as liabilities",
        "Deduct doubtful account allowances from asset items"
      ],
      "captionEn": "Corresponds to the first four rows: classify by balance direction first, then deduct allowances only from Accounts Receivable and Prepayments."
    }
  },
  {
    "id": "kp-acct-m5-3",
    "mod": "m5",
    "modLabelZh": "模块五 · 财务报表",
    "modLabelEn": "A5 · Statements",
    "anchor": "A5-3 · 利润表与现金流量表",
    "anchorEn": "A5-3 · Income & Cash Flow Statements",
    "titleZh": "多步式利润表编制与现金流量表三大活动",
    "titleEn": "Multi-Step Income Statement & Three Cash Flow Activities",
    "essenceZh": "利润表采用多步式，逐层揭示营业利润、利润总额与净利润；现金流量表以收付实现制为基础，把现金流分为经营、投资、筹资三类活动。",
    "essenceEn": "The multi-step income statement shows Operating Profit, Profit Before Tax, and Net Profit in stages. The cash flow statement uses the Cash Basis and classifies cash flows as operating, investing, or financing activities.",
    "headersZh": [
      "项目",
      "填列规则",
      "例题 / 考点"
    ],
    "headersEn": [
      "Item",
      "Reporting rule",
      "Example / exam point"
    ],
    "rows": [
      {
        "zh": [
          "营业收入 / 营业成本",
          "主营业务与其他业务合并填列",
          "安泰：营业收入 500,000 + 55,000 = 555,000；营业成本 340,000 + 32,000 = 372,000"
        ],
        "en": [
          "Operating Revenue / Operating Cost",
          "Combine main business and other business amounts.",
          "Antai: Operating Revenue 500,000 + 55,000 = 555,000; Operating Cost 340,000 + 32,000 = 372,000."
        ]
      },
      {
        "zh": [
          "投资收益与减值损失",
          "净损失以「-」号填列；财会〔2019〕6 号表样减值损失列「加：」组填负数，简化表样列「减：」组填正数",
          "珠江智联：投资收益 -18,000、信用减值 -6,000、资产减值 -4,000，营业利润 140,000"
        ],
        "en": [
          "Investment income and impairment losses",
          "Present net losses with a minus sign. Under the statement format in Accounting Document [2019] No. 6, present impairment losses as negative amounts under Add; under a simplified format, present them as positive amounts under Less.",
          "Zhujiang Zhilian: investment income -18,000, credit impairment -6,000, asset impairment -4,000, and Operating Profit 140,000."
        ]
      },
      {
        "zh": [
          "营业外收支与所得税",
          "营业外收支只影响利润总额与净利润；所得税只影响净利润",
          "安泰：947,000 + 31,200 − 12,100 = 966,100，净利润 724,575"
        ],
        "en": [
          "Non-Operating Income/Expense and income tax",
          "Non-Operating Income/Expense affects only Profit Before Tax and Net Profit; income tax affects only Net Profit.",
          "Antai: 947,000 + 31,200 − 12,100 = 966,100; Net Profit 724,575."
        ]
      },
      {
        "zh": [
          "上期金额",
          "填上年同期数（月报填上年同月，不是上月）",
          "2026 年 12 月月报的上期栏填 2025 年 12 月"
        ],
        "en": [
          "Prior-period amount",
          "Use the corresponding period in the prior year. For a monthly report, use the same month last year, not the preceding month.",
          "The prior-period column for the December 2026 monthly report shows December 2025."
        ]
      },
      {
        "zh": [
          "现金流量三大活动",
          "经营：销售商品、购买商品、支付职工薪酬与税费；投资：购建长期资产、对外投资；筹资：吸收投资、借款、还债、分配股利、偿付利息",
          "买设备属投资活动；还借款本息与分派股利属筹资活动"
        ],
        "en": [
          "Three cash flow activities",
          "Operating: sell and purchase goods, pay employees, and pay taxes. Investing: acquire or construct long-term assets and make investments. Financing: receive capital contributions, borrow, repay debt, distribute dividends, and pay interest.",
          "Buying equipment is an investing activity; repaying loan principal and interest and distributing dividends are financing activities."
        ]
      }
    ],
    "formula": "营业利润 = 营业收入 − 营业成本 − 税金及附加 − 销售费用 − 管理费用 − 财务费用 − 信用减值损失 − 资产减值损失 + 投资收益 + 公允价值变动收益（简化式）",
    "formulaEn": "Operating Profit = Operating Revenue − Operating Cost − Taxes and Surcharges − Selling Expenses − Administrative Expenses − Finance Expenses − Credit Impairment Losses − Asset Impairment Losses + Investment Income + Gains from Changes in Fair Value (simplified)",
    "pitfallZh": "高频考坑：① 把负数减值损失代入「减：」行会负负得正，把损失加成利润；② 营业外支出（如行政罚款）不影响营业利润；③ 偿付借款利息归筹资活动，不归经营活动；④ 宣告分配现金股利不影响利润表任何利润指标。",
    "pitfallEn": "Common traps: (1) Entering a negative impairment loss on a Less line subtracts a negative and adds the loss to profit. (2) Non-Operating Expenses, such as administrative fines, do not affect Operating Profit. (3) Interest paid on borrowings is a financing cash flow, not an operating cash flow. (4) Declaring a cash dividend does not affect any profit measure on the income statement.",
    "figure": {
      "kind": "flow",
      "titleZh": "多步式利润三层",
      "nodesZh": [
        "营业收入",
        "营业利润",
        "利润总额",
        "净利润"
      ],
      "captionZh": "对应表中前三行：减值与投资收益决定营业利润，营业外收支决定利润总额，所得税决定净利润。",
      "titleEn": "Three Profit Levels in the Multi-Step Income Statement",
      "nodesEn": [
        "Operating Revenue",
        "Operating Profit",
        "Profit Before Tax",
        "Net Profit"
      ],
      "captionEn": "Corresponds to the first three rows: impairment and investment income affect Operating Profit, Non-Operating Income/Expense affects Profit Before Tax, and income tax affects Net Profit."
    }
  },
  {
    "id": "kp-acct-m6-1",
    "mod": "m6",
    "modLabelZh": "模块六 · 情境分析",
    "modLabelEn": "A6 · Case Analysis",
    "anchor": "A6-1 · 短期偿债能力",
    "anchorEn": "A6-1 · Short-Term Solvency",
    "titleZh": "短期偿债能力：流动比率与变现质量",
    "titleEn": "Short-Term Solvency: Current Ratio & Liquidity Quality",
    "essenceZh": "流动比率先做粗筛（教学中以 1:1 为基本底线），再看流动资产内部是现金还是积压存货，最后用经营现金流做动态校验。",
    "essenceEn": "Use the Current Ratio for an initial screen, with 1:1 as a basic teaching threshold. Then examine whether current assets consist of cash or excess inventory, and check operating cash flow.",
    "headersZh": [
      "检验层级",
      "指标与判据",
      "例题 / 边界"
    ],
    "headersEn": [
      "Assessment level",
      "Measures and criteria",
      "Example / boundary"
    ],
    "rows": [
      {
        "zh": [
          "第一层：流动比率",
          "流动比率 = 流动资产 ÷ 流动负债，≥ 1 有基本覆盖（实务制造业稳健参考线常在 1.5–2.0 附近）",
          "大地公司 798,000 ÷ 1,398,000 ≈ 0.57，营运资金为负，短期偿债风险高"
        ],
        "en": [
          "Level 1: Current Ratio",
          "Current Ratio = Current Assets ÷ Current Liabilities. A ratio of at least 1 provides basic coverage; in practice, a prudent reference range for manufacturing is often around 1.5–2.0.",
          "Dadi Co.: 798,000 ÷ 1,398,000 ≈ 0.57. Working capital is negative and short-term solvency risk is high."
        ]
      },
      {
        "zh": [
          "第二层：变现质量",
          "速动比率 = (流动资产 − 存货) ÷ 流动负债；现金比率 = 货币资金 ÷ 流动负债",
          "同为 1.5，货币资金多者扎实，积压存货多者脆弱"
        ],
        "en": [
          "Level 2: Liquidity quality",
          "Quick Ratio = (Current Assets − Inventory) ÷ Current Liabilities; Cash Ratio = Cash and Cash Equivalents ÷ Current Liabilities.",
          "At the same Current Ratio of 1.5, an entity with more cash is more robust; one with more excess inventory is more vulnerable."
        ]
      },
      {
        "zh": [
          "第三层：经营现金流",
          "经营活动现金净流入稳定为正、货币资金充裕",
          "抗流动性挤兑能力更强"
        ],
        "en": [
          "Level 3: Operating cash flow",
          "Net operating cash inflows are consistently positive and cash is ample.",
          "The entity is better able to withstand liquidity pressure."
        ]
      },
      {
        "zh": [
          "异常边界",
          "流动负债为 0 或异常为负时比值无意义",
          "改按营运资金绝对额与货币资金覆盖到期债务判断"
        ],
        "en": [
          "Exceptional boundary",
          "The ratio is not meaningful when current liabilities are zero or unusually negative.",
          "Assess the absolute amount of working capital and cash coverage of maturing debt instead."
        ]
      }
    ],
    "formula": "流动比率 = 流动资产 ÷ 流动负债；速动比率 = (流动资产 − 存货) ÷ 流动负债（简化口径）",
    "formulaEn": "Current Ratio = Current Assets ÷ Current Liabilities; Quick Ratio = (Current Assets − Inventory) ÷ Current Liabilities (simplified)",
    "pitfallZh": "高频考坑：① 流动比率高不等于偿债能力一定强，流动资产可能压在滞销存货里；② 1:1 只是粗筛基线，还要排查货币资金是否受限与债务是否集中到期；③ 商业银行作为债权人最关注短期偿债能力与按期还本付息保障，而不是分红与成长。",
    "pitfallEn": "Common traps: (1) A high Current Ratio does not guarantee strong solvency; current assets may be tied up in slow-moving inventory. (2) The 1:1 threshold is only an initial screen; also check for restricted cash and debts concentrated around the same maturity date. (3) As a creditor, a commercial bank focuses on short-term solvency and timely repayment of principal and interest, rather than dividends and growth.",
    "figure": {
      "kind": "flow",
      "titleZh": "偿债能力三层检验",
      "nodesZh": [
        "算流动比率",
        "看速动与现金比率",
        "查经营现金流",
        "给出偿债结论"
      ],
      "captionZh": "对应表中三个检验层级：比率过线后，仍要看变现质量与经营现金流。",
      "titleEn": "Three-Level Solvency Assessment",
      "nodesEn": [
        "Calculate the Current Ratio",
        "Examine the Quick Ratio and Cash Ratio",
        "Check operating cash flow",
        "Conclude on solvency"
      ],
      "captionEn": "Corresponds to the three assessment levels: even when the ratio clears the threshold, examine liquidity quality and operating cash flow."
    }
  },
  {
    "id": "kp-acct-m6-2",
    "mod": "m6",
    "modLabelZh": "模块六 · 情境分析",
    "modLabelEn": "A6 · Case Analysis",
    "anchor": "A6-2 · 盈利可持续性",
    "anchorEn": "A6-2 · Earnings Sustainability",
    "titleZh": "利润来源可持续性与情境分析四步作答",
    "titleEn": "Earnings Sustainability & the Four-Step Case Answer",
    "essenceZh": "经常性主营业务利润可持续，一次性营业外利得或单笔投资收益不可持续；判断时先看营业利润占利润总额的比重，再拆营业利润的内部结构。",
    "essenceEn": "Recurring profits from core operations are sustainable; one-time Non-Operating Gains or gains on individual investments are not. First assess Operating Profit as a share of Profit Before Tax, then examine its components.",
    "headersZh": [
      "核查步骤",
      "判据",
      "例题"
    ],
    "headersEn": [
      "Review step",
      "Criterion",
      "Example"
    ],
    "rows": [
      {
        "zh": [
          "营业利润 ÷ 利润总额",
          "常规盈利下占比高（约 85%–100%）说明利润主要来自经营活动",
          "珠江贸易利润总额 80 万，营业利润仅 12 万（15%），68 万来自一次性政府补助与受赠；岭南 60 ÷ 62 ≈ 96.77%"
        ],
        "en": [
          "Operating Profit ÷ Profit Before Tax",
          "Under normal profitable conditions, a high share of about 85%–100% indicates that profit comes mainly from operating activities.",
          "Zhujiang Trading has Profit Before Tax of 800,000, but Operating Profit of only 120,000 (15%); 680,000 comes from one-time government grants and donated assets. Lingnan: 60 ÷ 62 ≈ 96.77%."
        ]
      },
      {
        "zh": [
          "拆营业利润内部",
          "主业毛利薄、靠单笔投资收益或公允价值变动撑起 → 可持续性弱",
          "乙企业营业利润 135 万中 120 万来自一次性出售股权，主业仅 15 万（约 11.1%）"
        ],
        "en": [
          "Analyze Operating Profit",
          "Thin core business gross profit supported by a gain on a single investment or a fair value change indicates weak sustainability.",
          "Of Entity B's Operating Profit of 1,350,000, 1,200,000 comes from a one-time equity sale; core operations contribute only 150,000 (about 11.1%)."
        ]
      },
      {
        "zh": [
          "利润与应收、现金匹配",
          "收入利润暴涨但应收账款同步激增",
          "警惕纸面富贵与现金流断裂"
        ],
        "en": [
          "Match profit with receivables and cash",
          "Revenue and profit surge while Accounts Receivable also rises sharply.",
          "Watch for paper profits and cash flow disruptions."
        ]
      },
      {
        "zh": [
          "比例失真边界",
          "利润总额 ≤ 0 或占比 > 100% 时比例失真",
          "改用绝对金额拆解判断"
        ],
        "en": [
          "Distorted ratio boundary",
          "The ratio is distorted when Profit Before Tax is ≤ 0 or the ratio exceeds 100%.",
          "Analyze absolute amounts instead."
        ]
      },
      {
        "zh": [
          "四步作答",
          "亮结论 → 列算式 → 扣原理 → 点风险",
          "安泰扣除投资收益 800,000 后主业仅贡献 147,000（约占营业利润 15.5%）"
        ],
        "en": [
          "Four-step answer",
          "State the conclusion → show the calculation → explain the principle → identify the risk.",
          "Antai: after deducting investment income of 800,000, core operations contribute only 147,000, about 15.5% of Operating Profit."
        ]
      }
    ],
    "formula": "营业利润占比 = 营业利润 ÷ 利润总额；主业经营利润 = 营业利润 − 偶发投资收益",
    "formulaEn": "Operating Profit Share = Operating Profit ÷ Profit Before Tax; Core Operating Profit = Operating Profit − Nonrecurring Investment Income",
    "pitfallZh": "高频考坑：① 不能只比利润总额谁高，必须剥离一次性政府补助与单笔出售股权收益；② 营业利润占比 96% 也可能主业薄弱，因为投资收益藏在营业利润之内；③ 情境题只写结论、不列算式与风险提示会丢分。",
    "pitfallEn": "Common traps: (1) Do not compare Profit Before Tax alone; remove one-time government grants and gains from individual equity sales. (2) Even an Operating Profit share of 96% can conceal weak core operations because investment income is included in Operating Profit. (3) A case answer that states only a conclusion without calculations and risk identification loses marks.",
    "figure": {
      "kind": "flow",
      "titleZh": "盈利质量两级拆解",
      "nodesZh": [
        "算营业利润占比",
        "剔除营业外利得",
        "剔除偶发投资收益",
        "看主业毛利",
        "判断可持续性"
      ],
      "captionZh": "对应表中前两行：先剥离营业外利得，再剥离营业利润里的偶发投资收益。",
      "titleEn": "Two-Level Analysis of Earnings Quality",
      "nodesEn": [
        "Calculate the Operating Profit share",
        "Exclude Non-Operating Gains",
        "Exclude nonrecurring investment income",
        "Examine core business gross profit",
        "Assess sustainability"
      ],
      "captionEn": "Corresponds to the first two rows: first remove Non-Operating Gains, then remove nonrecurring investment income included in Operating Profit."
    }
  }
];

export const ACCT_FLASHCARDS: readonly Flashcard[] = [
  {
    "id": "acct-c01",
    "kpId": "kp-acct-m1-1",
    "mod": "m1",
    "qZh": "会计的两大基本职能是什么？预测、决策、评价属于基本职能吗？",
    "qEn": "What are the two basic functions of accounting? Are forecasting, decision-making, and evaluation basic functions?",
    "aZh": "两大基本职能是会计核算（确认→计量→记录→报告）与会计监督（事前、事中、事后合法性与合理性审查）。\n预测经济前景、参与经济决策、评价经营业绩属于拓展职能，不属于基本职能。",
    "aEn": "The two basic functions are accounting (recognition, measurement, recording, and reporting) and accounting supervision (reviewing legality and reasonableness before, during, and after transactions).\nForecasting economic prospects, participating in economic decisions, and evaluating operating performance are extended functions, not basic functions.",
    "takeawaysZh": [
      "核算 = 确认、计量、记录、报告",
      "监督 = 事前/事中/事后合规合理性审查"
    ],
    "takeawaysEn": [
      "Accounting = recognition, measurement, recording, and reporting",
      "Supervision = review of compliance and reasonableness before, during, and after transactions"
    ]
  },
  {
    "id": "acct-c02",
    "kpId": "kp-acct-m1-1",
    "mod": "m1",
    "qZh": "为什么法律主体必然是会计主体，而会计主体不一定是法律主体？举两个反例。",
    "qEn": "Why is every legal entity an Accounting Entity, but not every Accounting Entity a legal entity? Give two counterexamples.",
    "aZh": "独立法人必然需要独立记账，因此法律主体必然是会计主体。\n但会计主体只需界定独立核算的空间范围，不要求具有独立法人资格，如企业集团（编合并报表）、独立核算的车间或分公司、证券投资基金。",
    "aEn": "A separate legal entity must keep its own accounts, so every legal entity is an Accounting Entity.\nAn Accounting Entity only defines the scope of separate accounting and need not have separate legal personality. Examples include a corporate group preparing consolidated financial statements, a separately accounted workshop or branch, and a securities investment fund.",
    "takeawaysZh": [
      "法律主体 → 会计主体（单向包含）",
      "反例：企业集团、分公司、独立核算车间"
    ],
    "takeawaysEn": [
      "Legal entity -> Accounting Entity (one-way inclusion)",
      "Counterexamples: corporate groups, branches, and separately accounted workshops"
    ]
  },
  {
    "id": "acct-c03",
    "kpId": "kp-acct-m1-1",
    "mod": "m1",
    "qZh": "持续经营、会计分期与权责发生制三者之间存在怎样的因果链条？",
    "qEn": "What is the causal chain connecting Going Concern, Periodicity, and the Accrual Basis?",
    "aZh": "持续经营假设使企业按正常经营而非破产清算计价，得以区分流动/非流动资产并按历史成本分期折旧。\n会计分期以持续经营为前提，人为切片产生本期与非本期，进而催生权责发生制与跨期调整分录。",
    "aEn": "The Going Concern assumption permits valuation on a normal operating basis rather than a liquidation basis, allowing assets to be classified as current or non-current and historical costs to be depreciated over periods.\nPeriodicity rests on Going Concern and divides time into current and other periods, giving rise to the Accrual Basis and adjusting entries across periods.",
    "takeawaysZh": [
      "持续经营 → 历史成本与分期折旧",
      "会计分期 → 权责发生制与跨期摊销"
    ],
    "takeawaysEn": [
      "Going Concern -> historical cost and depreciation over periods",
      "Periodicity -> Accrual Basis and allocation across periods"
    ]
  },
  {
    "id": "acct-c04",
    "kpId": "kp-acct-m1-2",
    "mod": "m1",
    "qZh": "本月预付明年全年房租 60,000 元、本月交付上月预收订单 40,000 元，两基础各如何确收确费？",
    "qEn": "This month, an entity prepays 60,000 yuan for next year's rent and delivers a 40,000-yuan order paid for last month. How does each basis recognize revenue and expenses?",
    "aZh": "预付明年房租：权责发生制本期确费 0，收付实现制确费 60,000 元。\n交付前期预收订单：权责发生制本期确收 40,000 元，收付实现制确收 0。",
    "aEn": "Prepaid rent for next year: under the Accrual Basis, recognize 0 expense this period; under the Cash Basis, recognize 60,000 yuan of expense.\nDelivery of the order paid for in the prior period: under the Accrual Basis, recognize 40,000 yuan of revenue this period; under the Cash Basis, recognize 0 revenue.",
    "takeawaysZh": [
      "权责看权利义务归属期，收付看现金实际收付期",
      "做完必用净额差公式交叉验算"
    ],
    "takeawaysEn": [
      "The Accrual Basis follows the period to which rights and obligations relate; the Cash Basis follows actual cash receipts and payments",
      "Cross-check the result using the net difference formula"
    ],
    "formula": "权责净额 − 收付净额 = (权责收 − 收付收) − (权责费 − 收付费)",
    "formulaEn": "Accrual net amount - cash net amount = (accrual revenue - cash revenue) - (accrual expenses - cash expenses)"
  },
  {
    "id": "acct-c05",
    "kpId": "kp-acct-m1-3",
    "mod": "m1",
    "qZh": "企业盈利好的年份故意多提无依据减值准备以平滑未来利润，是否符合谨慎性？",
    "qEn": "Does deliberately recording unsupported excess impairment allowances in a profitable year to smooth future profit comply with Prudence?",
    "aZh": "不符合。谨慎性要求不高估资产或收益、不低估负债或费用，但严禁企业设置「秘密准备」。\n滥提减值人为操控跨期利润同时违背可靠性与谨慎性。",
    "aEn": "No. Prudence requires that assets and income not be overstated and liabilities and expenses not be understated, but strictly prohibits Secret Reserves.\nExcessive impairment allowances manipulate profit across periods and violate both reliability and Prudence.",
    "takeawaysZh": [
      "合理计提坏账/跌价/加速折旧 = 符合谨慎性",
      "故意多提「秘密准备」= 违反准则"
    ],
    "takeawaysEn": [
      "Reasonable bad debt allowances, write-downs, and accelerated depreciation comply with Prudence",
      "Deliberately creating Secret Reserves violates the standards"
    ]
  },
  {
    "id": "acct-c06",
    "kpId": "kp-acct-m1-3",
    "mod": "m1",
    "qZh": "随意拉长折旧年限、提前确认次月未发货收入、把老板私人旅游费入公账，分别违反什么？",
    "qEn": "What principles are violated by arbitrarily extending depreciation periods, recognizing revenue for goods not shipped until next month, and charging the owner's personal travel to the company?",
    "aZh": "随意拉长折旧年限违反可比性（纵向）与可靠性。\n提前确认未发货收入违反可靠性与及时性。\n私人开支入公司管理费用违反会计主体假设（已代垫应挂其他应收款追回）。",
    "aEn": "Arbitrarily extending depreciation periods violates comparability over time and reliability.\nPrematurely recognizing revenue for unshipped goods violates reliability and timeliness.\nCharging personal expenses to company administrative expenses violates the Accounting Entity assumption. Amounts paid on the owner's behalf should be recorded as other receivables and recovered.",
    "takeawaysZh": [
      "折旧政策不得随意变更（可比性）",
      "私人与企业账簿严格分离（会计主体）"
    ],
    "takeawaysEn": [
      "Depreciation policies must not be changed arbitrarily (comparability)",
      "Keep personal and business accounts separate (Accounting Entity)"
    ]
  },
  {
    "id": "acct-c07",
    "kpId": "kp-acct-m2-1",
    "mod": "m2",
    "qZh": "列举 4 类看起来像资产、但按资产定义和确认条件绝不能确认为资产的项目。",
    "qEn": "List 4 types of items that look like assets but cannot be recognized as assets under the definition and recognition criteria.",
    "aZh": "① 计划采购或仅签意向合同的设备（非过去交易形成）；\n② 霉烂变质且无残值的存货（无预期经济利益）；\n③ 已报废无使用价值的机器；\n④ 替客户免费代保管的商品（企业无拥有或控制权）。",
    "aEn": "1. Equipment merely planned for purchase or covered only by a letter of intent: no past transaction has occurred.\n2. Spoiled inventory with no residual value: no future economic benefits are expected.\n3. Scrapped machinery with no remaining use value.\n4. Goods held free of charge for a customer: the entity neither owns nor controls them.",
    "takeawaysZh": [
      "资产三关：过去交易 + 拥有/控制 + 预期经济利益流入"
    ],
    "takeawaysEn": [
      "Three asset requirements: a past transaction, ownership or control, and expected inflow of economic benefits"
    ]
  },
  {
    "id": "acct-c08",
    "kpId": "kp-acct-m2-1",
    "mod": "m2",
    "qZh": "五种会计计量属性各自最经典的考场对应案例是什么？",
    "qEn": "What is the classic exam example for each of the five accounting measurement bases?",
    "aZh": "历史成本 = 默认基本属性（购厂房不随市价调增）；\n重置成本 = 盘盈固定资产；\n可变现净值 = 存货期末成本与可变现净值孰低；\n公允价值 = 交易性金融资产；\n现值 = 分期付款购固定资产。",
    "aEn": "Historical cost: the default basis, such as not increasing a factory building's carrying amount when its market price rises.\nReplacement cost: a previously unrecorded fixed asset found during an inventory count.\nNet realizable value: measuring closing inventory at the lower of cost and net realizable value.\nFair value: trading financial assets.\nPresent value: fixed assets purchased on installment terms.",
    "takeawaysZh": [
      "盘盈固资找重置成本",
      "存货减值找可变现净值"
    ],
    "takeawaysEn": [
      "Use replacement cost for fixed assets found during an inventory count",
      "Use net realizable value for inventory write-downs"
    ]
  },
  {
    "id": "acct-c09",
    "kpId": "kp-acct-m2-2",
    "mod": "m2",
    "qZh": "债转股（应付账款转实收资本）与资本公积转增资本，对资产总额和权益结构有何影响？",
    "qEn": "How do a debt-to-equity conversion of accounts payable into paid-in capital and a transfer of Capital Reserve to capital affect total assets and the composition of liabilities and equity?",
    "aZh": "两者均属会计恒等式右侧内部一增一减，资产总额完全不变。\n债转股使负债减少、所有者权益等额增加；资本公积转增资本属所有者权益内部一增一减，负债总额也不变。",
    "aEn": "Both involve an increase and an offsetting decrease on the right-hand side of the accounting equation, leaving total assets unchanged.\nA debt-to-equity conversion decreases liabilities and increases Owner's Equity by the same amount. A transfer of Capital Reserve to capital changes only components within Owner's Equity, leaving total liabilities unchanged.",
    "takeawaysZh": [
      "右侧内部变动不改变资产总额",
      "宣告现金股利则使权益减少、负债增加"
    ],
    "takeawaysEn": [
      "Changes within the right-hand side do not change total assets",
      "Declaring a cash dividend decreases equity and increases liabilities"
    ],
    "formula": "资产 = 负债 + 所有者权益",
    "formulaEn": "Assets = Liabilities + Owner's Equity"
  },
  {
    "id": "acct-c10",
    "kpId": "kp-acct-m2-3",
    "mod": "m2",
    "qZh": "应付账款期初贷余 45,000，本期借方 72,000、贷方 60,000，期末余额多少、方向在哪？",
    "qEn": "Accounts payable has an opening credit balance of 45,000, current-period debits of 72,000, and credits of 60,000. What is the closing balance and its direction?",
    "aZh": "应付账款属负债类账户，结构为贷增借减。\n期末贷方余额 = 45,000 + 60,000 − 72,000 = 33,000 元（贷方余额）。",
    "aEn": "Accounts payable is a liability account: credits increase it and debits decrease it.\nClosing credit balance = 45,000 + 60,000 - 72,000 = 33,000 yuan, a credit balance.",
    "takeawaysZh": [
      "资产/成本/费用借增贷减",
      "负债/权益/收入贷增借减"
    ],
    "takeawaysEn": [
      "Assets, costs, and expenses increase with debits and decrease with credits",
      "Liabilities, equity, and income increase with credits and decrease with debits"
    ],
    "formula": "负债期末贷余 = 期初贷余 + 本期贷方发生额 − 本期借方发生额",
    "formulaEn": "Closing credit balance of liabilities = opening credit balance + current-period credits - current-period debits"
  },
  {
    "id": "acct-c11",
    "kpId": "kp-acct-m2-3",
    "mod": "m2",
    "qZh": "试算平衡表借贷完全相等，为什么不能断定账簿绝无错误？说出 6 类查不出的错账。",
    "qEn": "Why does a balanced Trial Balance not prove that the books are error-free? Name 6 types of errors it cannot detect.",
    "aZh": "试算平衡只验总额是否相等，查不出：①整笔漏记；②整笔重记；③借贷方向颠倒；④串户（用错科目）；⑤借贷同多或同少相同金额；⑥多笔错误金额偶合抵消。\n此外试算平衡无法证明经济业务真实发生。",
    "aEn": "A Trial Balance checks only whether total debits equal total credits. It cannot detect: 1. a transaction omitted entirely; 2. a transaction recorded twice; 3. debits and credits reversed; 4. posting to the wrong account; 5. equal overstatements or understatements of both debits and credits; or 6. errors that coincidentally offset one another.\nA Trial Balance also cannot prove that transactions actually occurred.",
    "takeawaysZh": [
      "单边少记/多记或单边记反方向会被试算平衡立刻暴露"
    ],
    "takeawaysEn": [
      "An omission, overstatement, or reversal on only one side will be revealed by the Trial Balance"
    ]
  },
  {
    "id": "acct-c12",
    "kpId": "kp-acct-m2-3",
    "mod": "m2",
    "qZh": "「制造费用」「生产成本」「累计折旧」分别属于哪类科目？月末余额状态如何？",
    "qEn": "What type of account is each of Manufacturing Overhead, Production Cost (WIP), and accumulated depreciation? What are their month-end balances?",
    "aZh": "制造费用与生产成本均属成本类科目（非损益类）：制造费用月末分配结转后余额为 0；生产成本期末借方余额代表未完工在产品（进资产负债表存货）。\n累计折旧属资产类备抵账户，贷增借减、期末贷方余额。",
    "aEn": "Manufacturing Overhead and Production Cost (WIP) are cost accounts, not profit or loss accounts. Manufacturing Overhead has a zero balance after month-end allocation and transfer; a closing debit balance in Production Cost (WIP) represents unfinished work in progress included in inventory on the balance sheet.\nAccumulated depreciation is a contra-asset account: credits increase it, debits decrease it, and it has a closing credit balance.",
    "takeawaysZh": [
      "成本类 ≠ 损益类",
      "备抵账户结构与主账户相反"
    ],
    "takeawaysEn": [
      "Cost accounts are not profit or loss accounts",
      "A contra account has the opposite structure to its main account"
    ]
  },
  {
    "id": "acct-c13",
    "kpId": "kp-acct-m3-1",
    "mod": "m3",
    "qZh": "一般纳税人购入生产设备支付的 13% 进项税入不入设备成本？期末进项大于销项怎么列报？",
    "qEn": "Does a general VAT taxpayer include the 13% input VAT paid on production equipment in its cost? How is excess input VAT presented at period-end?",
    "aZh": "不入设备成本。增值税属价外税，取得合规专票的可抵扣进项税借记「应交税费——应交增值税（进项税额）」。\n期末进项大于销项形成留抵借方余额，现行口径列报为流动资产「其他流动资产」。",
    "aEn": "It is excluded from equipment cost. VAT is a tax charged separately from the price; deductible input VAT supported by a valid special VAT invoice is debited to Taxes Payable - VAT Payable (Input VAT).\nAt period-end, input VAT exceeding output VAT creates a deductible credit balance carried forward, presented under current assets as Other Current Assets.",
    "takeawaysZh": [
      "一般纳税人进项税价外核算，应付账款按价税合计入账",
      "含税价分离须先除以 1.13"
    ],
    "takeawaysEn": [
      "A general taxpayer accounts for input VAT separately from the price; accounts payable includes both price and tax",
      "To separate VAT from a tax-inclusive price, first divide by 1.13"
    ],
    "formula": "不含税收入 = 含税价款 ÷ (1 + 13%)；销项税 = 不含税收入 × 13%",
    "formulaEn": "Revenue excluding tax = tax-inclusive price / (1 + 13%); output VAT = revenue excluding tax x 13%"
  },
  {
    "id": "acct-c14",
    "kpId": "kp-acct-m3-1",
    "mod": "m3",
    "qZh": "13% 增值税叠加后，为什么星桥两期利润表净利润与不含税口径完全一致？实务有何例外？",
    "qEn": "Why is Xingqiao Co.'s net profit in both periods unchanged when VAT (13%) is added to the tax-exclusive amounts? What are the practical exceptions?",
    "aZh": "在一般计税可抵扣且不含税价不变时，增值税为价外税不入收入与成本，且星桥两期呈留抵不涉附加税故净利不变。\n实务例外：若产生实缴增值税，衍生的城建税及教育费附加计入「税金及附加」，或不可抵扣进项税转出亦会影响损益。",
    "aEn": "Under the general VAT method, when input VAT is deductible and tax-exclusive prices are unchanged, VAT is excluded from revenue and costs. Xingqiao Co. also has excess input VAT carried forward in both periods, so no VAT surcharges arise and net profit is unchanged.\nIn practice, VAT actually paid may give rise to urban maintenance and construction tax and education surcharges, recorded in Taxes and Surcharges. Reversing non-deductible input VAT may also affect profit or loss.",
    "takeawaysZh": [
      "价外税不直接进收入与成本",
      "附加税与进项转出是实务影响损益的两大例外"
    ],
    "takeawaysEn": [
      "VAT charged separately from the price does not directly enter revenue or costs",
      "Surcharges and input VAT reversals are two practical exceptions that affect profit or loss"
    ]
  },
  {
    "id": "acct-c15",
    "kpId": "kp-acct-m3-2",
    "mod": "m3",
    "qZh": "生产成本三项与期间费用三项分别包含什么？谁直接冲减当期利润？",
    "qEn": "What are the three components of production cost and the three components of Period Expenses? Which directly reduce current-period profit?",
    "aZh": "生产成本 = 直接材料 + 直接人工 + 制造费用（先资本化进存货，待销售后转主营业务成本）。\n期间费用 = 销售费用 + 管理费用 + 财务费用（当期直接全额冲减营业利润）。",
    "aEn": "Production cost = direct materials + direct labor + Manufacturing Overhead. These are initially capitalized in inventory and transferred to cost of sales when goods are sold.\nPeriod Expenses = selling expenses + administrative expenses + finance expenses. These reduce Operating Profit in full in the current period.",
    "takeawaysZh": [
      "车间折旧/车间管理人员工资走制造费用",
      "行政/销售/借款利息走期间费用"
    ],
    "takeawaysEn": [
      "Workshop depreciation and workshop management salaries go to Manufacturing Overhead",
      "Administrative expenses, selling expenses, and borrowing interest go to Period Expenses"
    ]
  },
  {
    "id": "acct-c16",
    "kpId": "kp-acct-m3-2",
    "mod": "m3",
    "qZh": "生产车间设备当月购入何时起提折旧？计提的车间折旧全进在产品时影响当月利润表吗？",
    "qEn": "When does depreciation begin for production equipment purchased this month? Does workshop depreciation affect this month's income statement if it is all included in work in progress?",
    "aZh": "固定资产当月增加当月不提折旧、次月起提（当月减少当月照提）。\n车间折旧先入制造费用再分配至在产品生产成本，只要尚未完工对外销售结转主营业务成本，就不影响当月利润表费用。",
    "aEn": "A fixed asset added this month is not depreciated until the following month; an asset disposed of this month is still depreciated this month.\nWorkshop depreciation is first recorded in Manufacturing Overhead and then allocated to Production Cost (WIP). It does not affect income statement expenses this month until the goods are completed, sold externally, and transferred to cost of sales.",
    "takeawaysZh": [
      "当月增不提、次月起提",
      "未售在产品所含折旧留在资产负债表「存货」"
    ],
    "takeawaysEn": [
      "No depreciation in the month of addition; begin the following month",
      "Depreciation included in unsold work in progress remains in inventory on the balance sheet"
    ]
  },
  {
    "id": "acct-c17",
    "kpId": "kp-acct-m3-3",
    "mod": "m3",
    "qZh": "账结法在 12 月末与次年 1 月末对「本年利润」的处理有何区别？税收滞纳金如何算所得税？",
    "qEn": "Under the account-closing method, how is Current Year Profit treated differently at the end of December and the following January? How are tax late payment penalties treated for income tax?",
    "aZh": "账结法每月末都将损益转入本年利润归零，但仅年末（12 月）把本年利润转入「利润分配——未分配利润」；年中（如 1 月）暂不结转，编表时合并余额填列。\n税收滞纳金不得税前扣除，计算应纳税所得额须在利润总额基础上纳税调增。",
    "aEn": "Under the account-closing method, profit or loss accounts are closed to Current Year Profit each month, leaving them with zero balances. Only at year-end, in December, is Current Year Profit transferred to Profit Distribution - Retained Earnings (Undistributed Profit). During the year, such as in January, it is not transferred; the balances are combined for financial statement presentation.\nTax late payment penalties are not tax-deductible and must be added back to total profit when calculating taxable income.",
    "takeawaysZh": [
      "年中不结转本年利润至未分配利润",
      "应纳税所得额 = 利润总额 + 税收滞纳金（纳税调增）"
    ],
    "takeawaysEn": [
      "Do not transfer Current Year Profit to Retained Earnings (Undistributed Profit) during the year",
      "Taxable income = total profit + tax late payment penalties (tax adjustment)"
    ]
  },
  {
    "id": "acct-c18",
    "kpId": "kp-acct-m4-1",
    "mod": "m4",
    "qZh": "从银行提现和将现金存银行各填什么记账凭证？原材料与管理费用明细账各用什么账页？",
    "qEn": "Which Journal Voucher is prepared for withdrawing cash from the bank and for depositing cash? Which ledger formats are used for raw materials and administrative expenses?",
    "aZh": "现金与银行存款互转只填付款凭证防重复记账：提现只填银行存款付款凭证，存现只填库存现金付款凭证。\n原材料、库存商品用数量金额式；管理费用、生产成本用多栏式；总账、日记账与往来明细账用三栏式。",
    "aEn": "For transfers between cash and bank deposits, prepare only a Payment Voucher to avoid duplicate entries: use a bank deposit Payment Voucher for withdrawals and a cash Payment Voucher for deposits.\nUse quantity-and-amount ledgers for raw materials and finished goods; multicolumn ledgers for administrative expenses and Production Cost (WIP); and three-column ledgers for the general ledger, journals, and receivables and payables subsidiary ledgers.",
    "takeawaysZh": [
      "提现 → 银付；存现 → 现付",
      "存货=数量金额式，费用=多栏式，往来=三栏式"
    ],
    "takeawaysEn": [
      "Cash withdrawal -> bank Payment Voucher; cash deposit -> cash Payment Voucher",
      "Inventory = quantity-and-amount ledger; expenses = multicolumn ledger; receivables and payables = three-column ledger"
    ]
  },
  {
    "id": "acct-c19",
    "kpId": "kp-acct-m4-1",
    "mod": "m4",
    "qZh": "限额领料单、购销合同、库存现金盘点报告表、银行余额调节表中，哪些是原始凭证？",
    "qEn": "Which of the following are Source Documents: a materials requisition slip with a consumption limit, a purchase or sales contract, a cash count report, and a Bank Reconciliation Statement?",
    "aZh": "限额领料单（累计自制原始凭证）与库存现金盘点报告表（既是自制原始凭证，又是调账依据）属于原始凭证。\n购销合同、请购单与银行存款余额调节表均不是原始凭证。",
    "aEn": "A materials requisition slip with a consumption limit is a cumulative internally prepared Source Document. A cash count report is also an internally prepared Source Document and provides a basis for adjusting the accounts.\nPurchase and sales contracts, purchase requisitions, and Bank Reconciliation Statements are not Source Documents.",
    "takeawaysZh": [
      "库存现金盘点报告表 = 原始凭证 + 可调账",
      "银行存款余额调节表 = 非原始凭证 + 不可调账"
    ],
    "takeawaysEn": [
      "Cash count report = Source Document and basis for adjustment",
      "Bank Reconciliation Statement = neither a Source Document nor a basis for adjustment"
    ]
  },
  {
    "id": "acct-c20",
    "kpId": "kp-acct-m4-2",
    "mod": "m4",
    "qZh": "默写银行存款余额调节表双向公式，并说明它能否作为调账原始凭证。",
    "qEn": "State both sides of the Bank Reconciliation Statement formula and explain whether it can serve as a Source Document for adjusting the accounts.",
    "aZh": "企账余额 + 银收企未收 − 银付企未付 = 银单余额 + 企收银未收 − 企付银未付 = 月末实有可动用银行存款。\n绝不能作调账原始凭证，须待银行结算凭证实际到达企业后再行记账。",
    "aEn": "Company book balance + receipts recorded by the bank but not the company - payments recorded by the bank but not the company = bank statement balance + receipts recorded by the company but not the bank - payments recorded by the company but not the bank = actual bank deposits available at month-end.\nThe statement cannot serve as a Source Document for adjusting the accounts. The company records the entries only after receiving the bank settlement documents.",
    "takeawaysZh": [
      "口诀：谁没记调谁，收加付减",
      "调节后余额 = 实有可动用数"
    ],
    "takeawaysEn": [
      "Adjust the side that has not recorded the item; add receipts and subtract payments",
      "The adjusted balance equals the actual amount available"
    ],
    "formula": "企账 + 银收企未收 − 银付企未付 = 银单 + 企收银未收 − 企付银未付",
    "formulaEn": "Company book balance + bank receipts not recorded by company - bank payments not recorded by company = bank statement balance + company receipts not recorded by bank - company payments not recorded by bank"
  },
  {
    "id": "acct-c21",
    "kpId": "kp-acct-m4-2",
    "mod": "m4",
    "qZh": "无法查明原因的库存现金盘盈与库存现金盘亏，经批准后分别计入什么科目？",
    "qEn": "After approval, which accounts record unexplained cash surpluses and unexplained cash shortages?",
    "aZh": "无法查明原因的现金盘盈属偶发利得，经批准后转入「营业外收入」。\n无法查明原因的现金盘亏一般属内部管理疏漏，经批准后计入「管理费用」（有责任人赔偿部分记其他应收款）。",
    "aEn": "An unexplained cash surplus is an incidental gain and is transferred to Non-Operating Income after approval.\nAn unexplained cash shortage generally reflects an internal management lapse and is charged to administrative expenses after approval. Any amount recoverable from a responsible party is recorded as other receivables.",
    "takeawaysZh": [
      "口诀：现金盘盈营业外，现金盘亏管理费"
    ],
    "takeawaysEn": [
      "Unexplained cash surplus -> Non-Operating Income; unexplained cash shortage -> administrative expenses"
    ]
  },
  {
    "id": "acct-c22",
    "kpId": "kp-acct-m5-1",
    "mod": "m5",
    "qZh": "编表表头三要素是什么？资产负债表三大类项目的排列顺序规则分别是什么？",
    "qEn": "What are the three elements of a financial statement heading? How are the three major categories on the balance sheet ordered?",
    "aZh": "表头三要素：编制单位 + 资产负债表具体日期（或利润表会计期间）+ 单位：元。\n排列顺序：资产按流动性由大到小；负债按偿还期限由短到长；所有者权益按永久程度由高到低（实收资本→资本公积→盈余公积→未分配利润）。",
    "aEn": "The three heading elements are the reporting entity, the specific balance sheet date or income statement accounting period, and the unit: yuan.\nAssets are ordered from most to least liquid; liabilities from shortest to longest maturity; and Owner's Equity from most to least permanent: paid-in capital, Capital Reserve, Surplus Reserve, and Retained Earnings (Undistributed Profit).",
    "takeawaysZh": [
      "资产负债表写时点日期，利润表写会计期间",
      "大额数字写千位分隔符防抄错"
    ],
    "takeawaysEn": [
      "The balance sheet states a specific date; the income statement states an accounting period",
      "Use thousands separators for large numbers to prevent transcription errors"
    ]
  },
  {
    "id": "acct-c23",
    "kpId": "kp-acct-m5-1",
    "mod": "m5",
    "qZh": "期末「长期借款」总账贷余 200,000 元，其中 60,000 元将于一年内到期，资产负债表怎么填？",
    "qEn": "The long-term borrowings general ledger has a period-end credit balance of 200,000 yuan, of which 60,000 yuan is due within one year. How is it presented on the balance sheet?",
    "aZh": "流动负债「一年内到期的非流动负债」填 60,000 元；\n非流动负债「长期借款」填 200,000 − 60,000 = 140,000 元。\n该方法属于「根据总账科目和明细账科目余额分析计算填列」。",
    "aEn": "Report 60,000 yuan as current liabilities under Non-Current Liabilities Due Within One Year.\nReport 200,000 - 60,000 = 140,000 yuan as non-current liabilities under Long-Term Borrowings.\nThis is presentation based on analysis of general ledger and subsidiary ledger balances.",
    "takeawaysZh": [
      "货币资金=多总账相加",
      "长期借款=总账减一年内到期明细"
    ],
    "takeawaysEn": [
      "Cash and cash equivalents = sum of multiple general ledger balances",
      "Long-term borrowings = general ledger balance less the amount due within one year"
    ]
  },
  {
    "id": "acct-c24",
    "kpId": "kp-acct-m5-2",
    "mod": "m5",
    "qZh": "默写资产负债表往来四兄弟重分类公式，并指出两处最常见的公式误区。",
    "qEn": "State the four balance sheet Receivables/Payables Reclassification formulas and identify two common mistakes.",
    "aZh": "应收 = 应收借 + 预收借 − 坏账；\n预收 = 应收贷 + 预收贷；\n应付 = 应付贷 + 预付贷；\n预付 = 应付借 + 预付借 − 相应坏账。\n误区：①预收款项属负债绝不减坏账；②预付款项看「应付借」，不是应收借。",
    "aEn": "Accounts receivable = debit balances in accounts receivable + debit balances in advances from customers - bad debt allowance.\nAdvances from customers = credit balances in accounts receivable + credit balances in advances from customers.\nAccounts payable = credit balances in accounts payable + credit balances in prepayments.\nPrepayments = debit balances in accounts payable + debit balances in prepayments - related bad debt allowance.\nCommon mistakes: 1. Advances from customers are liabilities and are never reduced by a bad debt allowance. 2. Prepayments include debit balances in accounts payable, not debit balances in accounts receivable.",
    "takeawaysZh": [
      "两收看应收与预收，两付看应付与预付",
      "借余填资产，贷余填负债"
    ],
    "takeawaysEn": [
      "For the two receivables-related items, use accounts receivable and advances from customers; for the two payables-related items, use accounts payable and prepayments",
      "Present debit balances as assets and credit balances as liabilities"
    ],
    "formula": "应收=应收借+预收借−坏账；预收=应收贷+预收贷；应付=应付贷+预付贷；预付=应付借+预付借−坏账",
    "formulaEn": "Accounts receivable = accounts receivable debits + advances from customers debits - bad debt allowance; advances from customers = accounts receivable credits + advances from customers credits; accounts payable = accounts payable credits + prepayments credits; prepayments = accounts payable debits + prepayments debits - bad debt allowance"
  },
  {
    "id": "acct-c25",
    "kpId": "kp-acct-m5-2",
    "mod": "m5",
    "qZh": "星桥 1 月末未分配利润与应付利息/应付股利在资产负债表里怎么合并填列？",
    "qEn": "How are Xingqiao Co.'s Retained Earnings (Undistributed Profit), interest payable, and dividends payable combined for presentation on the January balance sheet?",
    "aZh": "未分配利润 = 17,040（期初未分配利润贷）+ 3,090（1 月本年利润贷）− 4,800（应付现金股利借）= 15,330 元。\n现行表样下应付利息 210 + 应付股利 4,800 = 5,010 元合并填入「其他应付款」。",
    "aEn": "Retained Earnings (Undistributed Profit) = 17,040 opening credit balance + 3,090 January credit balance in Current Year Profit - 4,800 debit for cash dividends payable = 15,330 yuan.\nUnder the current statement format, interest payable of 210 + dividends payable of 4,800 = 5,010 yuan, presented together under Other Payables.",
    "takeawaysZh": [
      "年中未分配利润 = 本年利润与利润分配带符号合并",
      "应付利息 + 应付股利 + 原其他应付款 → 其他应付款"
    ],
    "takeawaysEn": [
      "During the year, Retained Earnings (Undistributed Profit) combines Current Year Profit and Profit Distribution balances with their signs",
      "Interest payable + dividends payable + existing other payables -> Other Payables"
    ]
  },
  {
    "id": "acct-c26",
    "kpId": "kp-acct-m5-2",
    "mod": "m5",
    "qZh": "只设「应收账款」核算 A 客户，月初欠 113 元、月中汇来 500 元，期末余额方向及性质？",
    "qEn": "Only Accounts Receivable is used for customer A. The customer owed 113 yuan at the start of the month and remitted 500 yuan during the month. What is the direction and nature of the closing balance?",
    "aZh": "期末为贷方余额 387 元（500 − 113），本质是多收了客户的预收款（负债）。\n编资产负债表时须重分类填入「预收款项」（或合同负债）。",
    "aEn": "The closing balance is a credit of 387 yuan (500 - 113), representing an excess payment by the customer and therefore an advance from the customer, a liability.\nOn the balance sheet, it must be reclassified as Advances from Customers or a contract liability.",
    "takeawaysZh": [
      "双重性质往来账户看期末明细方向定性：借余资产、贷余负债"
    ],
    "takeawaysEn": [
      "Classify a dual-nature receivables or payables account by its closing subsidiary balance: debit for an asset, credit for a liability"
    ]
  },
  {
    "id": "acct-c27",
    "kpId": "kp-acct-m5-3",
    "mod": "m5",
    "qZh": "月度利润表「上期金额」填哪期？减值损失符号怎么看？现金流三大活动各举典型项？",
    "qEn": "Which period is shown as the prior-period amount in a monthly income statement? How are impairment losses signed? Give a typical item for each of the three cash flow activities.",
    "aZh": "月度利润表上期金额填上年同月（非上月）。财会〔2019〕6 号表样减值损失列在「加：」组填负数，简化表样列「减：」组填正数。\n现金流：付职工薪酬=经营；买生产设备=投资；还借款本息与分派现金股利=筹资。",
    "aEn": "The prior-period amount in a monthly income statement is the amount for the same month of the previous year, not the previous month. Under the statement format in Finance and Accounting [2019] No. 6, impairment losses appear as negative amounts in the Add group; under a simplified format, they appear as positive amounts in the Less group.\nCash flows: employee compensation payments are operating activities; purchases of production equipment are investing activities; repayment of loan principal and interest and payment of cash dividends are financing activities.",
    "takeawaysZh": [
      "营业外收支不影响营业利润",
      "偿付利息与分派股利统一归筹资活动"
    ],
    "takeawaysEn": [
      "Non-Operating Income/Expense does not affect Operating Profit",
      "Interest payments and dividend distributions are both classified as financing activities"
    ]
  },
  {
    "id": "acct-c28",
    "kpId": "kp-acct-m6-1",
    "mod": "m6",
    "qZh": "商业银行、股东、税务局三类财务报告使用者的核心侧重点分别是什么？",
    "qEn": "What are the main concerns of commercial banks, shareholders, and tax authorities as financial report users?",
    "aZh": "商业银行（债权人）关注短期/长期偿债能力与按期还本付息保障；\n股东（投资者）关注盈利能力、分红回报与成长性；\n税务与政府监管部门关注合规纳税、税收征管与受托责任。",
    "aEn": "Commercial banks, as creditors, focus on short- and long-term debt-paying ability and assurance of timely principal and interest payments.\nShareholders, as investors, focus on profitability, dividend returns, and growth.\nTax authorities and government regulators focus on tax compliance, tax administration, and stewardship accountability.",
    "takeawaysZh": [
      "债权人盯偿债底线，股东盯盈利成长，税务盯合规纳税"
    ],
    "takeawaysEn": [
      "Creditors focus on debt repayment, shareholders on profitability and growth, and tax authorities on tax compliance"
    ]
  },
  {
    "id": "acct-c29",
    "kpId": "kp-acct-m6-1",
    "mod": "m6",
    "qZh": "A 企业流动比率 1.60 且货币资金充裕，B 企业流动比率 0.90 且存货积压，如何定性？",
    "qEn": "Company A has a Current Ratio of 1.60 and ample cash; Company B has a Current Ratio of 0.90 and excess inventory. How should their positions be assessed?",
    "aZh": "A 企业流动比率显著高于 1:1 基本底线且现金变现质量扎实，短期偿债能力稳健。\nB 企业流动比率跌破 1:1 警戒线（营运资金为负）且流动性锁在变现慢的存货里，短期偿债风险严峻。",
    "aEn": "Company A's Current Ratio is well above the basic 1:1 threshold, and its strong cash position supports sound short-term debt-paying ability.\nCompany B's Current Ratio is below the 1:1 warning threshold, indicating negative working capital. Its liquidity is also tied up in slow-to-sell inventory, creating severe short-term repayment risk.",
    "takeawaysZh": [
      "先算流动比率粗筛，再查现金/速动比率与经营现金流防虚高"
    ],
    "takeawaysEn": [
      "Screen with the Current Ratio, then check cash, the Quick Ratio, and operating cash flow to avoid an inflated assessment"
    ],
    "formula": "流动比率 = 流动资产 ÷ 流动负债；速动比率 = (流动资产 − 存货) ÷ 流动负债",
    "formulaEn": "Current Ratio = current assets / current liabilities; Quick Ratio = (current assets - inventory) / current liabilities"
  },
  {
    "id": "acct-c30",
    "kpId": "kp-acct-m6-2",
    "mod": "m6",
    "qZh": "乙企业营业利润 135 万占利润总额 140 万达 96.4%，为何仍判盈利可持续性弱？",
    "qEn": "Company B's Operating Profit of 1.35 million is 96.4% of its total profit of 1.4 million. Why is its profit sustainability still considered weak?",
    "aZh": "营业利润中高达 120 万来自一次性出售参股股权的投资收益，扣除后核心主业实际经营利润仅 15 万（占营业利润 11.1%）。\n不能只看营业利润占比，必须二次拆解营业利润内部的主业毛利与偶发投资收益。",
    "aEn": "As much as 1.2 million of Operating Profit comes from a one-time investment gain on the sale of an equity stake. Excluding it leaves core operating profit of only 150,000, or 11.1% of Operating Profit.\nDo not assess only the share of Operating Profit in total profit. Also separate core business gross profit from incidental investment gains within Operating Profit.",
    "takeawaysZh": [
      "两级剥离：先剥营业外利得，再剥偶发投资收益"
    ],
    "takeawaysEn": [
      "Strip out two layers: first non-operating gains, then incidental investment gains"
    ]
  },
  {
    "id": "acct-c31",
    "kpId": "kp-acct-m6-2",
    "mod": "m6",
    "qZh": "如何用双维框架对比两家企业的短期偿债能力与利润来源可持续性？",
    "qEn": "How can a two-dimensional framework compare two companies' short-term debt-paying ability and the sustainability of their profit sources?",
    "aZh": "短期偿债维：算流动比率（1:1 底线），再查货币资金占比、速动比率与经营现金流。\n盈利可持续维：先算营业利润 ÷ 利润总额剔除一次性营业外收入，再拆主业毛利剥离单笔投资收益。",
    "aEn": "Short-term debt-paying ability: calculate the Current Ratio using 1:1 as a baseline, then check the proportion of cash, the Quick Ratio, and operating cash flow.\nProfit sustainability: first calculate Operating Profit / total profit to exclude one-time Non-Operating Income, then analyze core business gross profit separately from one-off investment gains.",
    "takeawaysZh": [
      "珠江 85% 靠营业外补助不可持续；岭南 96.77% 主业造血稳健"
    ],
    "takeawaysEn": [
      "Zhujiang relies on non-operating subsidies for 85%, which is unsustainable; Lingnan's 96.77% from core operations indicates a sound earnings base"
    ]
  },
  {
    "id": "acct-c32",
    "kpId": "kp-acct-m6-2",
    "mod": "m6",
    "qZh": "情境分析 4 分题的四步万能答题结构是什么？",
    "qEn": "What is the four-step answer structure for a 4-point scenario analysis question?",
    "aZh": "① 亮结论（明确判断合理/不合理，或谁强谁弱）；\n② 列算式/点理论（写出流动比率、营业利润占比或准则条文）；\n③ 扣事实（紧扣题干金额与业务细节分析依据）；\n④ 点影响/风险（补写对资产、费用、利润的影响或后续风险提示）。",
    "aEn": "1. State the conclusion: judge whether the treatment is reasonable or which company is stronger.\n2. Show the calculation or principle: write the Current Ratio, Operating Profit proportion, or relevant standard.\n3. Apply the facts: analyze the amounts and transaction details given in the question.\n4. State the effect or risk: explain the impact on assets, expenses, or profit, or identify subsequent risks.",
    "takeawaysZh": [
      "亮结论 → 列算式 → 扣原理 → 点风险，四步不丢分"
    ],
    "takeawaysEn": [
      "State the conclusion -> show the calculation -> apply the principle -> identify the risk; cover all four steps"
    ]
  }
];

export const ACCT_QUIZZES: readonly QuizQuestion[] = [
  {
    "id": "acct-q01",
    "kpId": "kp-acct-m1-1",
    "mod": "m1",
    "topicZh": "A1 · 会计主体与法律主体",
    "topicEn": "A1 · Accounting vs Legal Entity",
    "qZh": "下列关于会计主体与法律主体关系的表述中，正确的是（　）。",
    "qEn": "Which statement about the relationship between Accounting Entities and legal entities is correct?",
    "optsZh": [
      "法律主体必然是会计主体，但会计主体不一定是法律主体",
      "会计主体必然是独立承担民事责任的法律主体",
      "企业集团编制合并财务报表时既不是法律主体也不是会计主体",
      "会计主体假设界定了会计核算的时间连续性范围"
    ],
    "optsEn": [
      "A legal entity is always an Accounting Entity, but an Accounting Entity is not necessarily a legal entity.",
      "An Accounting Entity is always a legal entity that independently bears civil liability.",
      "A corporate group preparing consolidated financial statements is neither a legal entity nor an Accounting Entity.",
      "The Accounting Entity assumption defines the time span of accounting."
    ],
    "ans": 0,
    "expZh": "正确选 A。独立法人必然需要独立记账，故法律主体必是会计主体；但企业集团、独立核算车间或分公司虽非独立法人，却属于会计主体。",
    "expEn": "A is correct. An independent legal entity must maintain its own accounts and is therefore an Accounting Entity. A corporate group, separately accounted workshop, or branch can be an Accounting Entity without being an independent legal entity.",
    "trapNotesZh": "排雷：易错 B/D——把「法律主体→会计主体」的单向包含关系记反，或把空间范围（会计主体）与时间范围（持续经营/分期）混淆。",
    "trapNotesEn": "Distractor traps: B reverses the one-way relationship from legal entity to Accounting Entity. D confuses the scope of the Accounting Entity with the time assumptions of Going Concern and Periodicity."
  },
  {
    "id": "acct-q02",
    "kpId": "kp-acct-m1-1",
    "mod": "m1",
    "topicZh": "A1 · 会计基本职能",
    "topicEn": "A1 · Basic Accounting Functions",
    "qZh": "某企业会计人员月末按规范编制记账凭证并登记总分类账，同时财务主管对采购部超预算申购单进行合规审核并退回重报。这两项工作依次体现的会计基本职能是（　）。",
    "qEn": "At month-end, an accountant prepares Journal Vouchers and records entries in the general ledger. A finance supervisor also reviews an over-budget purchase requisition for compliance and returns it for resubmission. Which basic accounting functions do these activities represent, respectively?",
    "optsZh": [
      "会计核算与会计监督",
      "会计核算与会计预测",
      "会计决策与会计监督",
      "会计反映与业绩评价"
    ],
    "optsEn": [
      "Accounting and accounting supervision",
      "Accounting and accounting forecasting",
      "Accounting decision-making and accounting supervision",
      "Accounting measurement and performance evaluation"
    ],
    "ans": 0,
    "expZh": "正确选 A。编制记账凭证与登记总账属会计核算（反映），审核并退回超预算申购单属事前会计监督；预测、决策、评价均属拓展职能。",
    "expEn": "A is correct. Preparing Journal Vouchers and recording entries in the general ledger are accounting activities. Reviewing and returning an over-budget requisition is accounting supervision before the transaction. Forecasting, decision-making, and evaluation are extended functions.",
    "trapNotesZh": "排雷：基本职能只有「会计核算」与「会计监督」两项，带预测、决策、评价的选项一律排除。",
    "trapNotesEn": "Distractor traps: The two basic functions are accounting and accounting supervision. Exclude options involving forecasting, decision-making, or evaluation."
  },
  {
    "id": "acct-q03",
    "kpId": "kp-acct-m1-1",
    "mod": "m1",
    "topicZh": "A1 · 财务报告目标",
    "topicEn": "A1 · Financial Reporting Objectives",
    "qZh": "下列关于财务报告目标两大主流学术观点的说法中，正确的是（　）。",
    "qEn": "Which statement about the two leading academic views of financial reporting objectives is correct?",
    "optsZh": [
      "受托责任观只关注公允价值计量，完全排斥历史成本",
      "决策有用观侧重向报告使用者提供有助于经济决策的相关信息",
      "我国《企业会计准则》仅采用受托责任观，不采用决策有用观",
      "受托责任观认为企业无需对外提供资产负债表"
    ],
    "optsEn": [
      "The stewardship view focuses solely on fair value measurement and completely rejects historical cost.",
      "The decision-usefulness view emphasizes providing relevant information that helps report users make economic decisions.",
      "Chinese Accounting Standards adopt only the stewardship view, not the decision-usefulness view.",
      "The stewardship view holds that an entity need not provide a balance sheet to external users."
    ],
    "ans": 1,
    "expZh": "正确选 B。决策有用观偏重相关性，向报告使用者提供有助于经济决策的信息；受托责任观偏重可靠性与历史成本，我国准则兼顾两者。",
    "expEn": "B is correct. The decision-usefulness view emphasizes relevance and information that helps users make economic decisions. The stewardship view emphasizes reliability and historical cost. Chinese standards consider both.",
    "trapNotesZh": "排雷：易错 A/C——两观点侧重点恰好相反，我国准则采取「兼顾受托责任与决策有用」双目标。",
    "trapNotesEn": "Distractor traps: A and C misstate the views and their adoption. Chinese standards consider both stewardship and decision usefulness."
  },
  {
    "id": "acct-q04",
    "kpId": "kp-acct-m1-1",
    "mod": "m1",
    "topicZh": "A1 · 持续经营与会计分期",
    "topicEn": "A1 · Going Concern & Periodicity",
    "qZh": "制造企业购入预计使用 10 年的生产设备，按历史成本入账并在未来 10 年内按月均匀提折旧。该处理直接依赖的两项会计基本假设是（　）。",
    "qEn": "A manufacturer purchases production equipment with an estimated useful life of 10 years, records it at historical cost, and depreciates it evenly each month over the next 10 years. Which two basic accounting assumptions directly underpin this treatment?",
    "optsZh": [
      "会计主体与货币计量",
      "持续经营与会计分期",
      "货币计量与权责发生制",
      "会计主体与谨慎性"
    ],
    "optsEn": [
      "Accounting Entity and Monetary Measurement",
      "Going Concern and Periodicity",
      "Monetary Measurement and Accrual Basis",
      "Accounting Entity and Prudence"
    ],
    "ans": 1,
    "expZh": "正确选 B。持续经营使设备按历史成本分期折旧而非按破产清算价计价；会计分期使 10 年折旧得以按月归集分配。",
    "expEn": "B is correct. Going Concern supports depreciating the equipment over time at historical cost rather than valuing it at liquidation prices. Periodicity permits the 10-year depreciation charge to be allocated by month.",
    "trapNotesZh": "排雷：C 中的权责发生制（会计基础）和 D 中的谨慎性（信息质量要求）都不属于四大基本假设。",
    "trapNotesEn": "Distractor traps: Accrual Basis in C is an accounting basis, and Prudence in D is an information quality requirement. Neither is one of the four basic assumptions."
  },
  {
    "id": "acct-q05",
    "kpId": "kp-acct-m1-2",
    "mod": "m1",
    "topicZh": "A1 · 权责发生制 vs 收付实现制",
    "topicEn": "A1 · Accrual vs Cash Basis",
    "qZh": "某企业 10 月一次性预付第四季度（10–12 月）设备维护费 9,000 元，12 月末在权责发生制与收付实现制下分别应确认 12 月费用（　）。",
    "qEn": "In October, an entity prepays RMB 9,000 for equipment maintenance for the fourth quarter, October through December. At the end of December, what expense should it recognize for December under the Accrual Basis and Cash Basis, respectively?",
    "optsZh": [
      "3,000 元、0 元",
      "0 元、3,000 元",
      "3,000 元、9,000 元",
      "9,000 元、0 元"
    ],
    "optsEn": [
      "RMB 3,000 and RMB 0",
      "RMB 0 and RMB 3,000",
      "RMB 3,000 and RMB 9,000",
      "RMB 9,000 and RMB 0"
    ],
    "ans": 0,
    "expZh": "正确选 A。权责发生制按归属期摊销 12 月份的 1/3 即 3,000 元；现金早在 10 月已支付，12 月无现金流出，收付实现制 12 月确费 0 元。",
    "expEn": "A is correct. Under the Accrual Basis, one-third of the payment, or RMB 3,000, is allocated to December. The cash was paid in October, so no expense is recognized in December under the Cash Basis.",
    "trapNotesZh": "排雷：易错 C——看清题干问的是「12 月」不是「10 月」，12 月没有实际付现动作。",
    "trapNotesEn": "Distractor traps: C overlooks that the question asks about December, not October. No cash was paid in December."
  },
  {
    "id": "acct-q06",
    "kpId": "kp-acct-m1-3",
    "mod": "m1",
    "topicZh": "A1 · 实质重于形式",
    "topicEn": "A1 · Substance Over Form",
    "qZh": "企业将固定价售后回购协议按抵押融资而非商品销售处理，主要体现的会计信息质量要求是（　）。",
    "qEn": "An entity accounts for a fixed-price sale and repurchase agreement as secured financing rather than a sale of goods. Which accounting information quality requirement does this primarily illustrate?",
    "optsZh": [
      "重要性",
      "可理解性",
      "实质重于形式",
      "及时性"
    ],
    "optsEn": [
      "Materiality",
      "Understandability",
      "Substance over Form",
      "Timeliness"
    ],
    "ans": 2,
    "expZh": "正确选 C。固定价售后回购法律形式是买卖，经济实质是以资产作抵押融资，会计核算遵循经济实质而非法律表象，体现「实质重于形式」。",
    "expEn": "C is correct. The legal form of a fixed-price sale and repurchase is a sale, but its economic substance is financing secured by an asset. Accounting follows economic substance rather than legal form.",
    "trapNotesZh": "排雷：看到售后回购融资、使用权资产（原融资租入固定资产）入表、合并财务报表，一律选「实质重于形式」。",
    "trapNotesEn": "Distractor traps: Sale and repurchase financing, recognition of right-of-use assets, formerly finance-leased fixed assets, and consolidated financial statements are examples of Substance over Form."
  },
  {
    "id": "acct-q07",
    "kpId": "kp-acct-m1-3",
    "mod": "m1",
    "topicZh": "A1 · 谨慎性与秘密准备",
    "topicEn": "A1 · Prudence & Secret Reserves",
    "qZh": "下列会计处理中，违背「谨慎性」质量要求边界的是（　）。",
    "qEn": "Which accounting treatment exceeds the permissible bounds of Prudence?",
    "optsZh": [
      "期末对应收账款按预期信用损失计提坏账准备",
      "对技术迭代较快的研发设备采用双倍余额递减法加速折旧",
      "存货期末按成本与可变现净值孰低计量并提跌价准备",
      "在盈利丰厚年份故意多提无依据的巨额减值作为秘密准备以平滑来年利润"
    ],
    "optsEn": [
      "Recognizing a loss allowance for accounts receivable based on expected credit losses at period-end",
      "Using the double-declining-balance method to accelerate depreciation of R&D equipment subject to rapid technological change",
      "Measuring inventories at the lower of cost and net realizable value at period-end and recognizing a write-down",
      "Deliberately recognizing a large, unsupported impairment charge in a highly profitable year as Secret Reserves to smooth the following year's profit"
    ],
    "ans": 3,
    "expZh": "正确选 D。谨慎性要求不高估资产收益、不低估负债费用，但严禁企业设置秘密准备人为调节跨期利润，D 同时违反可靠性与谨慎性。",
    "expEn": "D is correct. Prudence requires that assets and income not be overstated and liabilities and expenses not be understated. Creating Secret Reserves to manipulate profit across periods is prohibited and violates both reliability and Prudence.",
    "trapNotesZh": "排雷：干扰项常把「多提准备金」包装成谨慎性，只要出现「秘密准备」「随意多提」「平滑利润」一律判违背准则。",
    "trapNotesEn": "Distractor traps: Excessive provisions may be presented as Prudence. Secret Reserves, arbitrary excess provisions, and profit smoothing violate accounting standards."
  },
  {
    "id": "acct-q08",
    "kpId": "kp-acct-m2-1",
    "mod": "m2",
    "topicZh": "A2 · 资产确认三关",
    "topicEn": "A2 · Asset Recognition",
    "qZh": "依据资产的定义和确认条件，下列各项中应当确认为企业资产的是（　）。",
    "qEn": "Under the definition and recognition criteria for Assets, which item should an entity recognize as an asset?",
    "optsZh": [
      "仓库中已彻底霉烂变质、无任何残值的原材料",
      "已签订采购意向书、计划下月购入的数控机床",
      "替客户免费代为保管的一批产成品",
      "企业以银行存款预付给供应商的下季度购料款"
    ],
    "optsEn": [
      "Raw materials in a warehouse that have completely deteriorated and have no residual value",
      "A CNC machine covered by a signed letter of intent and scheduled for purchase next month",
      "Finished goods held free of charge for a customer",
      "An advance paid to a supplier from the bank account for raw materials to be purchased next quarter"
    ],
    "ans": 3,
    "expZh": "正确选 D。预付账款是过去支付形成的、未来可换取货物或收回款项的权利，满足资产全部定义与确认条件。",
    "expEn": "D is correct. The prepayment arises from a past payment and represents a right to receive goods or recover the funds. It meets the definition and recognition criteria for an asset.",
    "trapNotesZh": "排雷：A 无预期经济利益，B 非过去交易，C 无拥有或控制权，均不能确认为资产。",
    "trapNotesEn": "Distractor traps: A has no expected economic benefits, B does not arise from a past transaction, and C is neither owned nor controlled by the entity."
  },
  {
    "id": "acct-q09",
    "kpId": "kp-acct-m2-1",
    "mod": "m2",
    "topicZh": "A2 · 利得 vs 收入",
    "topicEn": "A2 · Gains vs Revenue",
    "qZh": "下列企业取得的经济利益流入中，属于「非日常活动形成的利得（营业外收入）」而非「收入」的是（　）。",
    "qEn": "Which inflow of economic benefits is a gain arising from non-routine activities, classified as Non-Operating Income, rather than revenue?",
    "optsZh": [
      "销售自产收纳用品取得的货款",
      "销售多余原材料取得的款项",
      "收到外单位无偿现金捐赠 1,090 元",
      "出租闲置包装物取得的租金"
    ],
    "optsEn": [
      "Proceeds from selling self-produced storage products",
      "Proceeds from selling surplus raw materials",
      "A cash donation of RMB 1,090 received from another entity without consideration",
      "Rent received from leasing idle packaging materials"
    ],
    "ans": 2,
    "expZh": "正确选 C。收到无偿现金捐赠属非日常活动形成的利得，记「营业外收入」；A 属主营业务收入，B、D 属其他业务收入。",
    "expEn": "C is correct. A cash donation received without consideration is a gain from a non-routine activity and is recorded as Non-Operating Income. A is revenue from principal operations; B and D are other operating revenue.",
    "trapNotesZh": "排雷：易错 B/D——卖多余原材料和出租包装物都属于日常活动形成的「其他业务收入」，不是利得。",
    "trapNotesEn": "Distractor traps: B and D are other operating revenue from routine activities, not gains."
  },
  {
    "id": "acct-q10",
    "kpId": "kp-acct-m2-1",
    "mod": "m2",
    "topicZh": "A2 · 计量属性辨析",
    "topicEn": "A2 · Measurement Bases",
    "qZh": "某企业 2024 年以 800,000 元购入办公用房，2026 年底周边市价涨至 1,150,000 元，企业账面仍按 800,000 元原值核算并提折旧。该处理采用的计量属性是（　）。",
    "qEn": "An entity purchased office premises for RMB 800,000 in 2024. By the end of 2026, comparable local market prices had risen to RMB 1,150,000, but the entity continued to account for the premises at the original cost of RMB 800,000 and depreciate them. Which measurement basis is used?",
    "optsZh": [
      "重置成本",
      "公允价值",
      "历史成本",
      "可变现净值"
    ],
    "optsEn": [
      "Replacement cost",
      "Fair value",
      "Historical cost",
      "Net realizable value"
    ],
    "ans": 2,
    "expZh": "正确选 C。按取得资产时实际支付的对价入账，不因市价上涨随意调增账面原值，体现历史成本计量属性。",
    "expEn": "C is correct. Recording an asset at the consideration paid on acquisition without arbitrarily increasing its original carrying amount when market prices rise reflects historical cost.",
    "trapNotesZh": "排雷：历史成本是默认基本计量属性，除非准则明确要求公允价值计量或减值测试，不得随意按市价调增。",
    "trapNotesEn": "Distractor traps: Historical cost is the default measurement basis. An entity may not arbitrarily increase an asset's recorded amount to market value; applicable standards govern fair value measurement and impairment testing."
  },
  {
    "id": "acct-q11",
    "kpId": "kp-acct-m2-2",
    "mod": "m2",
    "topicZh": "A2 · 恒等式四类影响",
    "topicEn": "A2 · Equation Effects",
    "qZh": "下列经济业务中，会导致「资产和负债同时减少」的是（　）。",
    "qEn": "Which transaction causes both Assets and Liabilities to decrease?",
    "optsZh": [
      "用银行存款归还到期的短期借款",
      "赊购原材料一批并验收入库",
      "收到客户前欠货款并存入银行",
      "将资本公积转增实收资本"
    ],
    "optsEn": [
      "Repaying a short-term loan at maturity using bank deposits",
      "Purchasing raw materials on credit and accepting them into inventory",
      "Collecting an overdue customer payment and depositing it in the bank",
      "Transferring Capital Reserve to paid-in capital"
    ],
    "ans": 0,
    "expZh": "正确选 A。用银行存款还短期借款使银行存款（资产）减少、短期借款（负债）同步减少。",
    "expEn": "A is correct. Repaying the short-term loan reduces both bank deposits, an asset, and the short-term loan, a liability.",
    "trapNotesZh": "排雷：B 为资产与负债同增，C 为资产内部一增一减，D 为所有者权益内部一增一减。",
    "trapNotesEn": "Distractor traps: B increases both Assets and Liabilities. C increases one asset and decreases another. D increases one component of Owner's Equity and decreases another."
  },
  {
    "id": "acct-q12",
    "kpId": "kp-acct-m2-2",
    "mod": "m2",
    "topicZh": "A2 · 权益内部变动与股利",
    "topicEn": "A2 · Equity Shifts & Dividends",
    "qZh": "企业将本期盈余公积 50,000 元转增实收资本，同时宣告分配现金股利 30,000 元。这两笔业务合计导致所有者权益总额（　）。",
    "qEn": "An entity transfers RMB 50,000 of the current period's Surplus Reserve to paid-in capital and declares cash dividends of RMB 30,000. What is the combined effect on total Owner's Equity?",
    "optsZh": [
      "减少 80,000 元",
      "减少 30,000 元",
      "不变",
      "增加 20,000 元"
    ],
    "optsEn": [
      "A decrease of RMB 80,000",
      "A decrease of RMB 30,000",
      "No change",
      "An increase of RMB 20,000"
    ],
    "ans": 1,
    "expZh": "正确选 B。盈余公积转增实收资本属所有者权益内部一增一减，总额不变；宣告分配现金股利（借：利润分配 / 贷：应付股利）使所有者权益减少 30,000 元。",
    "expEn": "B is correct. Transferring Surplus Reserve to paid-in capital changes the composition of Owner's Equity but not its total. Declaring cash dividends, Debit profit distribution and Credit dividends payable, reduces Owner's Equity by RMB 30,000.",
    "trapNotesZh": "排雷：易错 A/C——分清「转增资本（权益内部搬家、总额不变）」与「宣告现金股利（权益减少、负债增加）」。",
    "trapNotesEn": "Distractor traps: A and C confuse a transfer within equity, which leaves total equity unchanged, with a cash dividend declaration, which decreases equity and increases Liabilities."
  },
  {
    "id": "acct-q13",
    "kpId": "kp-acct-m2-3",
    "mod": "m2",
    "topicZh": "A2 · 备抵账户结构",
    "topicEn": "A2 · Contra-Asset Accounts",
    "qZh": "下列账户中，属于资产类备抵账户、期末余额通常在贷方的是（　）。",
    "qEn": "Which account is a contra-asset account that normally has a Credit balance at period-end?",
    "optsZh": [
      "制造费用",
      "累计折旧",
      "预付账款",
      "营业外支出"
    ],
    "optsEn": [
      "Manufacturing Overhead",
      "Accumulated depreciation",
      "Prepayments",
      "Non-Operating Expense"
    ],
    "ans": 1,
    "expZh": "正确选 B。「累计折旧」虽属资产类科目，但作为固定资产的备抵调整账户，结构与主账户相反，贷增借减、期末贷方余额。",
    "expEn": "B is correct. Accumulated depreciation is a contra-asset account for fixed assets. Its structure is opposite to that of the related asset account: Credits increase it, Debits decrease it, and it normally has a Credit balance at period-end.",
    "trapNotesZh": "排雷：易错 A——「制造费用」属成本类科目，月末全额分配转入生产成本后余额为零，不是备抵账户。",
    "trapNotesEn": "Distractor traps: Manufacturing Overhead is a cost account, not a contra account. Its balance is zero after full allocation to Production Cost (WIP) at month-end."
  },
  {
    "id": "acct-q14",
    "kpId": "kp-acct-m2-3",
    "mod": "m2",
    "topicZh": "A2 · 试算平衡局限",
    "topicEn": "A2 · Trial Balance Limits",
    "qZh": "下列 4 项错账中，能够通过「发生额试算平衡表」立刻暴露出来的是（　）。",
    "qEn": "Which of the following four errors can be detected immediately by a Trial Balance of period movements?",
    "optsZh": [
      "将管理费用 2,000 元误记为销售费用 2,000 元",
      "漏记了一笔 8,000 元的赊购原材料业务",
      "借记银行存款 10,000 元，贷记主营业务收入时误写为 1,000 元",
      "将收回客户货款的借贷方向全部记反"
    ],
    "optsEn": [
      "Recording RMB 2,000 of administrative expenses as RMB 2,000 of selling expenses",
      "Omitting an entire RMB 8,000 purchase of raw materials on credit",
      "Debiting bank deposits by RMB 10,000 but mistakenly crediting revenue from principal operations by RMB 1,000",
      "Reversing both the Debit and Credit entries for a customer payment received"
    ],
    "ans": 2,
    "expZh": "正确选 C。C 项单边少记 9,000 元破坏了借贷总额相等，试算平衡立刻报警；A（串户）、B（整笔漏记）、D（借贷颠倒）均保持借贷相等，试算平衡查不出。",
    "expEn": "C is correct. The Credit is understated by RMB 9,000, so total Debits and Credits differ. A posts to the wrong account, B omits an entire transaction, and D reverses both entries; all three leave total Debits and Credits equal and therefore escape detection by a Trial Balance.",
    "trapNotesZh": "排雷：只要借贷总额同步变化或仅换科目，试算平衡就查不出来；只有借贷不等的错账才会打破平衡。",
    "trapNotesEn": "Distractor traps: A Trial Balance cannot detect errors that change Debits and Credits equally or merely use the wrong accounts. Errors that make total Debits and Credits unequal break the balance."
  },
  {
    "id": "acct-q15",
    "kpId": "kp-acct-m3-1",
    "mod": "m3",
    "topicZh": "A3 · 13% 增值税进项与应付",
    "topicEn": "A3 · 13% Input VAT & Payables",
    "qZh": "增值税一般纳税人购入原材料取得合规专票（税率 13%），不含税价 20,000 元、进项税 2,600 元，款项尚未支付。该笔业务计入「原材料」与「应付账款」的金额分别为（　）。",
    "qEn": "A general VAT taxpayer purchases raw materials and receives a valid special VAT invoice at a rate of 13%. The price excluding VAT is RMB 20,000 and input VAT is RMB 2,600. Payment is outstanding. What amounts should be recorded as raw materials and accounts payable, respectively?",
    "optsZh": [
      "22,600 元、22,600 元",
      "20,000 元、20,000 元",
      "20,000 元、22,600 元",
      "22,600 元、20,000 元"
    ],
    "optsEn": [
      "RMB 22,600 and RMB 22,600",
      "RMB 20,000 and RMB 20,000",
      "RMB 20,000 and RMB 22,600",
      "RMB 22,600 and RMB 20,000"
    ],
    "ans": 2,
    "expZh": "正确选 C。增值税为价外税，可抵扣进项税 2,600 元计入「应交税费——应交增值税（进项税额）」，不入原材料成本；应付账款按价税合计 22,600 元入账。",
    "expEn": "C is correct. The deductible input VAT of RMB 2,600 is recorded under Taxes Payable - VAT Payable - Input VAT and excluded from raw material cost. Accounts payable includes the price and VAT, totaling RMB 22,600.",
    "trapNotesZh": "排雷：易错 A/B——要么错把进项税算进原材料成本，要么忘记应付账款必须包含代垫给供应商的增值税款。",
    "trapNotesEn": "Distractor traps: A incorrectly includes input VAT in raw material cost. B omits the VAT payable to the supplier from accounts payable."
  },
  {
    "id": "acct-q16",
    "kpId": "kp-acct-m3-1",
    "mod": "m3",
    "topicZh": "A3 · 含税价价税分离",
    "topicEn": "A3 · VAT-Inclusive Separation",
    "qZh": "某企业含税销售商品收款 56,500 元（增值税税率 13%），则应确认的主营业务收入和销项税额分别为（　）。",
    "qEn": "An entity receives RMB 56,500 from the sale of goods, inclusive of VAT at 13%. What amounts should it recognize as revenue from principal operations and output VAT, respectively?",
    "optsZh": [
      "50,000 元、6,500 元",
      "49,155 元、7,345 元",
      "56,500 元、7,345 元",
      "50,000 元、7,345 元"
    ],
    "optsEn": [
      "RMB 50,000 and RMB 6,500",
      "RMB 49,155 and RMB 7,345",
      "RMB 56,500 and RMB 7,345",
      "RMB 50,000 and RMB 7,345"
    ],
    "ans": 0,
    "expZh": "正确选 A。含税价须先价税分离：不含税主营业务收入 = 56,500 ÷ 1.13 = 50,000 元；销项税额 = 50,000 × 13% = 6,500 元。",
    "expEn": "A is correct. Separate VAT from the inclusive price: revenue excluding VAT = RMB 56,500 / 1.13 = RMB 50,000; output VAT = RMB 50,000 x 13% = RMB 6,500.",
    "trapNotesZh": "排雷：易错 B——直接拿含税价 56,500 × 13% = 7,345 是最常见价税分离错误，必须先除以 1.13。",
    "trapNotesEn": "Distractor traps: B uses the common error of calculating RMB 56,500 x 13% = RMB 7,345 directly on the VAT-inclusive price. First divide by 1.13."
  },
  {
    "id": "acct-q17",
    "kpId": "kp-acct-m3-1",
    "mod": "m3",
    "topicZh": "A3 · 期末增值税留抵列报",
    "topicEn": "A3 · Excess Input VAT Reporting",
    "qZh": "一般纳税人（13%）12 月购不含税设备 40,000、材料 20,000（均获专票），实现不含税销售 35,000。无期初留抵，期末增值税余额及星桥口径列报项目为（　）。",
    "qEn": "In December, a general VAT taxpayer at 13% purchases equipment for 40,000 and materials for 20,000, both excluding VAT and supported by special VAT invoices, and makes sales of 35,000 excluding VAT. There is no opening input VAT credit. What is the closing VAT balance and its presentation under Xingqiao's reporting approach?",
    "optsZh": [
      "贷方余额 3,250 元，列报「应交税费」",
      "借方余额 3,250 元，列报「其他流动资产」",
      "借方余额 4,550 元，列报「其他流动资产」",
      "贷方余额 7,800 元，列报「应交税费」"
    ],
    "optsEn": [
      "A Credit balance of RMB 3,250, presented as Taxes Payable",
      "A Debit balance of RMB 3,250, presented as other current assets",
      "A Debit balance of RMB 4,550, presented as other current assets",
      "A Credit balance of RMB 7,800, presented as Taxes Payable"
    ],
    "ans": 1,
    "expZh": "正确选 B。进项税 = 60,000 × 13% = 7,800 元；销项税 = 35,000 × 13% = 4,550 元；进项大于销项形成借方留抵余额 3,250 元，列报「其他流动资产」。",
    "expEn": "B is correct. Input VAT = 60,000 x 13% = RMB 7,800; output VAT = 35,000 x 13% = RMB 4,550. The excess input VAT produces a Debit balance of RMB 3,250, presented as other current assets.",
    "trapNotesZh": "排雷：易错 A——搞反进项（借）与销项（贷）方向，进项大则借余属留抵资产。",
    "trapNotesEn": "Distractor traps: A reverses the Debit treatment of input VAT and the Credit treatment of output VAT. Excess input VAT results in a Debit balance carried forward as an asset."
  },
  {
    "id": "acct-q18",
    "kpId": "kp-acct-m3-2",
    "mod": "m3",
    "topicZh": "A3 · 生产成本 vs 期间费用",
    "topicEn": "A3 · Production Cost vs Period Expense",
    "qZh": "某制造企业本月发生下列支出，其中应计入产品生产成本（而非当期期间费用）的是（　）。",
    "qEn": "Which of the following expenditures incurred by a manufacturer this month should be included in product Production Cost (WIP) rather than charged as a Period Expense?",
    "optsZh": [
      "行政管理部门办公设备折旧 4,000 元",
      "专设销售机构广告宣传费 15,000 元",
      "生产车间机器设备折旧 6,500 元",
      "计提短期银行借款本月利息 1,200 元"
    ],
    "optsEn": [
      "Depreciation of administrative office equipment, RMB 4,000",
      "Advertising expenditure of a dedicated sales department, RMB 15,000",
      "Depreciation of production workshop machinery and equipment, RMB 6,500",
      "Accrued interest on a short-term bank loan for the month, RMB 1,200"
    ],
    "ans": 2,
    "expZh": "正确选 C。生产车间设备折旧先入「制造费用」，月末分配转入「生产成本」构成产品成本。",
    "expEn": "C is correct. Production workshop equipment depreciation is first recorded as Manufacturing Overhead, then allocated to Production Cost (WIP) at month-end as part of product cost.",
    "trapNotesZh": "排雷：A 进管理费用、B 进销售费用、D 进财务费用，均直接计入当期期间费用。",
    "trapNotesEn": "Distractor traps: A is an administrative expense, B is a selling expense, and D is a finance expense. All are charged directly as Period Expenses."
  },
  {
    "id": "acct-q19",
    "kpId": "kp-acct-m3-2",
    "mod": "m3",
    "topicZh": "A3 · 折旧起提时点与在产品资本化",
    "topicEn": "A3 · Depreciation Timing & WIP",
    "qZh": "某制造企业当月新购生产设备一台并于当月投入使用，同时计提老车间设备折旧 2,600 元全部分配至尚未完工的在产品。下列说法正确的是（　）。",
    "qEn": "A manufacturer purchases production equipment and puts it into use in the same month. It also records RMB 2,600 of depreciation on existing workshop equipment and allocates all of it to unfinished work in progress. Which statement is correct?",
    "optsZh": [
      "新购设备当月起提折旧，老设备折旧直接减少当月利润表营业利润",
      "新购设备次月起提折旧，老设备折旧进在产品存货暂不影响当月利润表",
      "两台设备均在当月提折旧并全部计入当期管理费用",
      "车间设备折旧应直接计入主营业务成本并冲减当期利润"
    ],
    "optsEn": [
      "Depreciation of the new equipment begins in the current month, and depreciation of the existing equipment directly reduces current-month Operating Profit.",
      "Depreciation of the new equipment begins the following month, and depreciation of the existing equipment is included in work-in-progress inventory and does not yet affect the current-month income statement.",
      "Both items of equipment are depreciated in the current month, and all depreciation is charged to current-period administrative expenses.",
      "Workshop equipment depreciation is charged directly to cost of principal operations and reduces current-period profit."
    ],
    "ans": 1,
    "expZh": "正确选 B。固定资产当月增加当月不提、次月起提；车间设备折旧入制造费用再分配入生产成本（在产品存货），未完工销售前不影响当月利润表。",
    "expEn": "B is correct. Depreciation of a fixed asset added during the month begins the following month. Workshop equipment depreciation enters Manufacturing Overhead and is then allocated to Production Cost (WIP) as inventory; it does not affect the current-month income statement before the goods are completed and sold.",
    "trapNotesZh": "排雷：误以为凡是「折旧」必进当期利润表费用，忽略了车间折旧随存货资本化的分流路径。",
    "trapNotesEn": "Distractor traps: Do not assume all depreciation is charged to the current-period income statement. Workshop depreciation can be capitalized in inventory."
  },
  {
    "id": "acct-q20",
    "kpId": "kp-acct-m3-3",
    "mod": "m3",
    "topicZh": "A3 · 出售多余原材料损益",
    "topicEn": "A3 · Sale of Surplus Raw Materials",
    "qZh": "某制造企业出售多余原材料一批，不含税售价 10,000 元、成本 6,000 元，收到银行存款 11,300 元（含 13% 增值税；忽略城建税及附加）。该笔业务使当期营业利润增加（　）。",
    "qEn": "A manufacturer sells surplus raw materials for RMB 10,000 excluding tax. The materials cost RMB 6,000, and the company receives RMB 11,300 in its bank account, including VAT (13%). Ignore urban construction tax and surcharges. By how much does this transaction increase current-period operating profit?",
    "optsZh": [
      "4,000 元",
      "5,300 元",
      "10,000 元",
      "0 元"
    ],
    "optsEn": [
      "RMB 4,000",
      "RMB 5,300",
      "RMB 10,000",
      "RMB 0"
    ],
    "ans": 0,
    "expZh": "正确选 A。销售原材料确认其他业务收入 10,000 元、结转其他业务成本 6,000 元，净增营业利润 4,000 元；1,300 元销项税为价外税不影响利润。",
    "expEn": "A is correct. The sale generates other operating revenue of RMB 10,000 and other operating costs of RMB 6,000, increasing operating profit by RMB 4,000. Output VAT of RMB 1,300 is charged separately and does not affect profit.",
    "trapNotesZh": "排雷：易错 B/D——一是不能把 1,300 元增值税算入收入，二是卖原材料属日常「其他业务」而非营业外收入。",
    "trapNotesEn": "Distractor traps: B includes VAT in revenue. D overlooks that selling raw materials is an ordinary other operating activity, not non-operating income."
  },
  {
    "id": "acct-q21",
    "kpId": "kp-acct-m4-1",
    "mod": "m4",
    "topicZh": "A4 · 提现存现付款凭证规则",
    "topicEn": "A4 · Cash-Transfer Payment Vouchers",
    "qZh": "下列经济业务中，会计人员只应填制一张「银行存款付款凭证」的是（　）。",
    "qEn": "For which transaction should the accountant prepare only one bank deposit payment voucher?",
    "optsZh": [
      "将当日销货收到的库存现金 5,000 元存入银行",
      "收到客户转账偿还的前欠货款 20,000 元",
      "向供应商赊购原材料 15,000 元并验收入库",
      "从银行提取现金 3,000 元备用"
    ],
    "optsEn": [
      "Deposit RMB 5,000 in cash received from the day's sales into the bank",
      "Receive a bank transfer of RMB 20,000 from a customer settling an outstanding balance",
      "Purchase raw materials on credit for RMB 15,000 and accept them into inventory",
      "Withdraw RMB 3,000 in cash from the bank for use on hand"
    ],
    "ans": 3,
    "expZh": "正确选 D。现金与银行存款互转只填付款凭证：提现时银行存款减少，填「银行存款付款凭证」；存现时现金减少，填「库存现金付款凭证」。",
    "expEn": "D is correct. Transfers between cash on hand and bank deposits require only a payment voucher. A withdrawal reduces bank deposits, so a bank deposit payment voucher is prepared. A cash deposit reduces cash on hand, so a cash payment voucher is prepared.",
    "trapNotesZh": "排雷：易错 A——存现也是只填付款凭证，但减少的是「库存现金」，应填库存现金付款凭证。",
    "trapNotesEn": "Distractor traps: A also requires only a payment voucher, but cash on hand decreases, so a cash payment voucher is required."
  },
  {
    "id": "acct-q22",
    "kpId": "kp-acct-m4-1",
    "mod": "m4",
    "topicZh": "A4 · 明细账账页格式",
    "topicEn": "A4 · Subsidiary Ledger Formats",
    "qZh": "企业核算「库存商品」和「原材料」明细账，为了同时掌控实物收发数量与金额，最适宜采用的账页格式是（　）。",
    "qEn": "Which ledger format is most suitable for subsidiary accounts for finished goods and raw materials when both physical quantities received and issued and their monetary amounts must be tracked?",
    "optsZh": [
      "三栏式账簿",
      "备查登记簿",
      "多栏式账簿",
      "数量金额式账簿"
    ],
    "optsEn": [
      "Three-column ledger",
      "Memorandum register",
      "Multi-column ledger",
      "Quantity-and-amount ledger"
    ],
    "ans": 3,
    "expZh": "正确选 D。兼管数量与金额的实物存货明细账选用数量金额式；三栏式用于总账、日记账与往来，多栏式用于成本费用。",
    "expEn": "D is correct. A quantity-and-amount ledger tracks both quantities and values of physical inventory. Three-column ledgers are used for general ledgers, journals, and receivables and payables; multi-column ledgers are used for costs and expenses.",
    "trapNotesZh": "排雷：易错 C——多栏式只用于收入、成本、费用类明细账，不设实物数量栏。",
    "trapNotesEn": "Distractor traps: C uses a multi-column format for revenue, cost, and expense subsidiary accounts and has no column for physical quantities."
  },
  {
    "id": "acct-q23",
    "kpId": "kp-acct-m4-1",
    "mod": "m4",
    "topicZh": "A4 · 原始凭证与调账依据辨析",
    "topicEn": "A4 · Source Documents & Adjustments",
    "qZh": "以下四张单据中，既属于自制原始凭证、又可直接作为调整账簿记录依据的是（　）。",
    "qEn": "Which record is both an internally generated Source Document and a direct basis for adjusting ledger records?",
    "optsZh": [
      "购销合同",
      "银行存款余额调节表",
      "库存现金盘点报告表",
      "请购单"
    ],
    "optsEn": [
      "Purchase or sales contract",
      "Bank Reconciliation Statement",
      "Cash count report",
      "Purchase requisition"
    ],
    "ans": 2,
    "expZh": "正确选 C。《库存现金盘点报告表》经盘点人与出纳签字确认，既是原始凭证也是据以登记调整账簿的依据；购销合同、请购单与银行余额调节表均不是原始凭证。",
    "expEn": "C is correct. A cash count report signed by the person conducting the count and the cashier is both a Source Document and a basis for adjusting ledger records. Purchase or sales contracts, purchase requisitions, and Bank Reconciliation Statements are not Source Documents.",
    "trapNotesZh": "排雷：易错 B——切忌把《银行存款余额调节表》与《库存现金盘点报告表》混淆，前者绝不能调账。",
    "trapNotesEn": "Distractor traps: B confuses the Bank Reconciliation Statement with the cash count report. The reconciliation statement cannot itself be used to adjust the books."
  },
  {
    "id": "acct-q24",
    "kpId": "kp-acct-m4-2",
    "mod": "m4",
    "topicZh": "A4 · 现金盘盈盘亏归属",
    "topicEn": "A4 · Cash Overage & Shortage",
    "qZh": "某企业 12 月末无法查明原因的库存现金盘盈 200 元和无法查明原因的库存现金盘亏 300 元，经批准后应分别计入（　）。",
    "qEn": "At the end of December, a company identifies an unexplained cash overage of RMB 200 and an unexplained cash shortage of RMB 300. After approval, where should they be recorded, respectively?",
    "optsZh": [
      "主营业务收入、营业外支出",
      "其他业务收入、营业外支出",
      "冲减管理费用、管理费用",
      "营业外收入、管理费用"
    ],
    "optsEn": [
      "Revenue from principal operations; non-operating expense",
      "Other operating revenue; non-operating expense",
      "Reduction of administrative expenses; administrative expenses",
      "Non-operating income; administrative expenses"
    ],
    "ans": 3,
    "expZh": "正确选 D。无法查明原因的现金盘盈属偶发利得计入「营业外收入」；无法查明原因的现金盘亏一般属内部管理疏漏计入「管理费用」。",
    "expEn": "D is correct. An unexplained cash overage is an incidental gain recorded as non-operating income. An unexplained cash shortage generally reflects an internal management lapse and is recorded as an administrative expense.",
    "trapNotesZh": "排雷：记住口诀「现金盘盈营业外，现金盘亏管理费」，别把盘亏错放营业外支出。",
    "trapNotesEn": "Distractor traps: Remember that unexplained cash overages go to non-operating income and unexplained cash shortages go to administrative expenses."
  },
  {
    "id": "acct-q25",
    "kpId": "kp-acct-m4-2",
    "mod": "m4",
    "topicZh": "A4 · 银行存款余额调节表计算",
    "topicEn": "A4 · Bank Reconciliation",
    "qZh": "月末企账余额 158,000、银单余额 172,500；未达账项：银收企未收 21,000、银付企未付 4,500、企付银未付 10,000、企收银未收 12,000。月末银行存款实有数为（　）。",
    "qEn": "At month-end, the company's book balance is RMB 158,000 and the bank statement balance is RMB 172,500. Reconciling items are: receipts recorded by the bank but not the company, RMB 21,000; payments recorded by the bank but not the company, RMB 4,500; payments recorded by the company but not the bank, RMB 10,000; and receipts recorded by the company but not the bank, RMB 12,000. What is the actual bank deposit balance at month-end?",
    "optsZh": [
      "158,000 元",
      "172,500 元",
      "174,500 元",
      "183,500 元"
    ],
    "optsEn": [
      "RMB 158,000",
      "RMB 172,500",
      "RMB 174,500",
      "RMB 183,500"
    ],
    "ans": 2,
    "expZh": "正确选 C。企业侧 = 158,000 + 21,000 − 4,500 = 174,500 元；银行侧 = 172,500 + 12,000 − 10,000 = 174,500 元，双向验平。",
    "expEn": "C is correct. Company side: RMB 158,000 + RMB 21,000 - RMB 4,500 = RMB 174,500. Bank side: RMB 172,500 + RMB 12,000 - RMB 10,000 = RMB 174,500. Both sides reconcile.",
    "trapNotesZh": "排雷：记住「谁没记调谁，收加付减」，两头算出来完全相等就能锁定实有数，且调节表不能直接调账。",
    "trapNotesEn": "Distractor traps: Adjust the side that has not recorded each item: add receipts and deduct payments. Both adjusted balances should agree. The reconciliation statement cannot directly adjust the books."
  },
  {
    "id": "acct-q26",
    "kpId": "kp-acct-m5-1",
    "mod": "m5",
    "topicZh": "A5 · 资产负债表填列方法",
    "topicEn": "A5 · Balance Sheet Line Methods",
    "qZh": "按资产负债表五种填列方法，以下项目中属于「根据总账科目和明细账科目余额分析计算填列」的是（　）。",
    "qEn": "Under the five balance sheet preparation methods, which item is calculated by analyzing both general ledger and subsidiary ledger balances?",
    "optsZh": [
      "短期借款",
      "货币资金",
      "实收资本",
      "长期借款"
    ],
    "optsEn": [
      "Short-term borrowings",
      "Cash and cash equivalents",
      "Paid-in capital",
      "Long-term borrowings"
    ],
    "ans": 3,
    "expZh": "正确选 D。长期借款项目需用长期借款总账余额减去明细账中将于一年内到期的部分，属总账+明细账分析填列；短期借款/实收资本直接填列，货币资金由多总账相加。",
    "expEn": "D is correct. Long-term borrowings are calculated by deducting amounts due within one year, identified in the subsidiary ledger, from the long-term borrowings general ledger balance. Short-term borrowings and paid-in capital are reported directly; cash and cash equivalents are calculated by adding multiple general ledger balances.",
    "trapNotesZh": "排雷：易错 B——货币资金由库存现金、银行存款、其他货币资金三个「总账」相加，不涉及明细账拆分。",
    "trapNotesEn": "Distractor traps: B combines the general ledger balances for cash on hand, bank deposits, and other cash funds; it does not require a subsidiary ledger breakdown."
  },
  {
    "id": "acct-q27",
    "kpId": "kp-acct-m5-1",
    "mod": "m5",
    "topicZh": "A5 · 所有者权益排列顺序",
    "topicEn": "A5 · Equity Ordering",
    "qZh": "下列各项中，应当在资产负债表所有者权益内部按「永久程度由高到低」排在最前面的是（　）。",
    "qEn": "Which item appears first within Owner's Equity on the balance sheet when items are ordered from most to least permanent?",
    "optsZh": [
      "未分配利润",
      "盈余公积",
      "资本公积",
      "实收资本（或股本）"
    ],
    "optsEn": [
      "Retained Earnings (Undistributed Profit)",
      "Surplus Reserve",
      "Capital Reserve",
      "Paid-in capital or share capital"
    ],
    "ans": 3,
    "expZh": "正确选 D。所有者权益按永久性从高到低依次排列为：实收资本（股本）→ 资本公积 → 盈余公积 → 未分配利润。",
    "expEn": "D is correct. Owner's Equity is ordered by decreasing permanence: paid-in capital or share capital, Capital Reserve, Surplus Reserve, and Retained Earnings (Undistributed Profit).",
    "trapNotesZh": "排雷：实收资本法定最稳定、不能随意抽逃，排首位；未分配利润随时可分红，永久性最低排末位。",
    "trapNotesEn": "Distractor traps: Paid-in capital is legally the most stable and cannot be withdrawn at will, so it appears first. Retained Earnings may be distributed as dividends and appear last."
  },
  {
    "id": "acct-q28",
    "kpId": "kp-acct-m5-2",
    "mod": "m5",
    "topicZh": "A5 · 应收与预收重分类",
    "topicEn": "A5 · Receivable & Advance Reclass",
    "qZh": "某企业期末应收账款明细借余 110,000、贷余 20,000；预收账款明细贷余 45,000、借余 15,000；应收坏账准备贷余 5,000。资产负债表「应收账款」与「预收款项」应分别填列（　）。",
    "qEn": "At period-end, accounts receivable subsidiary accounts have debit balances of RMB 110,000 and credit balances of RMB 20,000. Customer advance subsidiary accounts have credit balances of RMB 45,000 and debit balances of RMB 15,000. The allowance for bad debts on receivables has a credit balance of RMB 5,000. What amounts should be reported for accounts receivable and customer advances, respectively?",
    "optsZh": [
      "120,000 元、65,000 元",
      "120,000 元、60,000 元",
      "90,000 元、45,000 元",
      "125,000 元、65,000 元"
    ],
    "optsEn": [
      "RMB 120,000; RMB 65,000",
      "RMB 120,000; RMB 60,000",
      "RMB 90,000; RMB 45,000",
      "RMB 125,000; RMB 65,000"
    ],
    "ans": 0,
    "expZh": "正确选 A。应收账款 = 110,000 + 15,000 − 5,000 = 120,000 元；预收款项 = 20,000 + 45,000 = 65,000 元（负债绝不减坏账准备）。",
    "expEn": "A is correct. Accounts receivable = RMB 110,000 + RMB 15,000 - RMB 5,000 = RMB 120,000. Customer advances = RMB 20,000 + RMB 45,000 = RMB 65,000. The bad debt allowance is not deducted from the liability.",
    "trapNotesZh": "排雷：易错 B 中了把预收款项也减坏账准备的典型陷阱；易错 D 漏减了应收账款对应的坏账准备 5,000 元。",
    "trapNotesEn": "Distractor traps: B incorrectly deducts the bad debt allowance from customer advances. D fails to deduct the RMB 5,000 allowance from accounts receivable."
  },
  {
    "id": "acct-q29",
    "kpId": "kp-acct-m5-2",
    "mod": "m5",
    "topicZh": "A5 · 预付款项重分类公式",
    "topicEn": "A5 · Prepayment Reclass Formula",
    "qZh": "下列关于「预付款项」项目资产负债表重分类公式的写法中，完全正确的是（　）。",
    "qEn": "Which formula correctly calculates prepayments for balance sheet reclassification?",
    "optsZh": [
      "应付账款明细借余 + 预付账款明细借余 − 相应坏账准备",
      "应收账款明细借余 + 预付账款明细借余 − 相应坏账准备",
      "应付账款明细贷余 + 预付账款明细贷余",
      "预付账款总账借方余额直接抄录"
    ],
    "optsEn": [
      "Debit balances of accounts payable subsidiary accounts + debit balances of prepayment subsidiary accounts - related bad debt allowance",
      "Debit balances of accounts receivable subsidiary accounts + debit balances of prepayment subsidiary accounts - related bad debt allowance",
      "Credit balances of accounts payable subsidiary accounts + credit balances of prepayment subsidiary accounts",
      "The debit balance of the prepayments general ledger, reported directly"
    ],
    "ans": 0,
    "expZh": "正确选 A。「两付看应付与预付，借方填资产」：预付款项由应付账款明细借方余额加预付账款明细借方余额合计，若有针对预付款项计提的坏账准备则予扣减。",
    "expEn": "A is correct. Prepayments comprise debit balances in accounts payable and prepayment subsidiary accounts, less any bad debt allowance specifically recognized for prepayments.",
    "trapNotesZh": "排雷：易错 B——把「应付账款借方」错背成了「应收账款借方」，这是往来重分类最高发的笔误坑。",
    "trapNotesEn": "Distractor traps: B mistakenly substitutes debit balances of accounts receivable for those of accounts payable, a common Receivables/Payables Reclassification error."
  },
  {
    "id": "acct-q30",
    "kpId": "kp-acct-m5-2",
    "mod": "m5",
    "topicZh": "A5 · 年中未分配利润填列",
    "topicEn": "A5 · Interim Retained Earnings",
    "qZh": "某公司 1 月 31 日（年中月末）「利润分配——未分配利润」贷余 25,000，「本年利润」贷余 6,400，「利润分配——应付现金股利」借余 8,000。资产负债表「未分配利润」应填（　）。",
    "qEn": "On January 31, an interim month-end, a company has a credit balance of RMB 25,000 in Profit Distribution - Retained Earnings, a credit balance of RMB 6,400 in Current-Year Profit, and a debit balance of RMB 8,000 in Profit Distribution - Cash Dividends Payable. What amount should be reported as Retained Earnings (Undistributed Profit) on the balance sheet?",
    "optsZh": [
      "25,000 元",
      "31,400 元",
      "23,400 元",
      "17,000 元"
    ],
    "optsEn": [
      "RMB 25,000",
      "RMB 31,400",
      "RMB 23,400",
      "RMB 17,000"
    ],
    "ans": 2,
    "expZh": "正确选 C。年中月末按本年利润与利润分配明细带符号合并填列：25,000 + 6,400 − 8,000 = 23,400 元。",
    "expEn": "C is correct. At an interim month-end, combine Current-Year Profit and the relevant Profit Distribution balances with their signs: RMB 25,000 + RMB 6,400 - RMB 8,000 = RMB 23,400.",
    "trapNotesZh": "排雷：易错 B 漏减已宣告股利借余 8,000 元；易错 D 漏加 1 月实现的本年利润 6,400 元。",
    "trapNotesEn": "Distractor traps: B omits the RMB 8,000 debit balance for declared dividends. D omits the RMB 6,400 current-year profit earned in January."
  },
  {
    "id": "acct-q31",
    "kpId": "kp-acct-m5-2",
    "mod": "m5",
    "topicZh": "A5 · 双重性质往来账户定性",
    "topicEn": "A5 · Dual-Nature Customer Ledger",
    "qZh": "企业仅设「应收账款」核算 A 客户往来。月初 A 客户欠货款 113 元，月中一次汇款 500 元，入账后「应收账款——A 客户」期末余额及性质为（　）。",
    "qEn": "A company uses only accounts receivable to record transactions with Customer A. At the beginning of the month, Customer A owes RMB 113 for goods and transfers RMB 500 during the month. What is the ending balance and nature of Accounts Receivable - Customer A after the transfer is recorded?",
    "optsZh": [
      "借方余额 387 元，属于资产（债权）",
      "贷方余额 387 元，属于负债（预收款项）",
      "借方余额 613 元，属于资产（债权）",
      "贷方余额 500 元，属于负债（应付账款）"
    ],
    "optsEn": [
      "Debit balance of RMB 387, an asset (receivable)",
      "Credit balance of RMB 387, a liability (customer advance)",
      "Debit balance of RMB 613, an asset (receivable)",
      "Credit balance of RMB 500, a liability (accounts payable)"
    ],
    "ans": 1,
    "expZh": "正确选 B。借方 113、贷方 500，轧差为贷方余额 387 元；往来明细贷方余额代表多收客户的预付款（债务），重分类填入「预收款项」。",
    "expEn": "B is correct. A debit of RMB 113 and a credit of RMB 500 produce a credit balance of RMB 387. The subsidiary account credit balance represents an advance received from the customer, a liability reclassified as customer advances.",
    "trapNotesZh": "排雷：双重性质往来账户切忌死记科目名定性，一律看期末明细方向：借余资产、贷余负债。",
    "trapNotesEn": "Distractor traps: Do not classify a dual-nature receivables or payables account solely by its name. Use the ending subsidiary account balance: debit balances are assets and credit balances are liabilities."
  },
  {
    "id": "acct-q32",
    "kpId": "kp-acct-m5-3",
    "mod": "m5",
    "topicZh": "A5 · 多步式利润表与营业利润",
    "topicEn": "A5 · Multi-Step Income Statement",
    "qZh": "按现行一般企业利润表格式（财会〔2019〕6 号）编制 2026 年 12 月单月度利润表时，下列说法错误的是（　）。",
    "qEn": "When preparing a single-month income statement for December 2026 under the current general enterprise income statement format, Cai Kuai [2019] No. 6, which statement is incorrect?",
    "optsZh": [
      "该单月度利润表「上期金额」栏应填列 2025 年 12 月（上年同月）发生额",
      "表头期间应标明「2026 年 12 月」，不可写成「2026 年 12 月 31 日」",
      "投资收益若为借方净损失，应以「-」号填列并扣减营业利润",
      "营业外支出（如行政罚款）会同时减少营业利润和利润总额"
    ],
    "optsEn": [
      "The prior-period column should report amounts for December 2025, the same month of the prior year.",
      "The heading should state December 2026, not December 31, 2026.",
      "A net investment loss with a debit balance should be shown with a minus sign and deducted from operating profit.",
      "Non-operating expenses, such as administrative fines, reduce both operating profit and total profit."
    ],
    "ans": 3,
    "expZh": "正确选 D。营业外收入与营业外支出列示在「营业利润」下方，只影响「利润总额」和「净利润」，不影响「营业利润」。",
    "expEn": "D is correct. Non-operating income and expenses are presented below operating profit. They affect total profit and net profit, but not operating profit.",
    "trapNotesZh": "排雷：信用减值损失、投资收益、其他业务收支影响营业利润；营业外收支与所得税费用不影响营业利润。",
    "trapNotesEn": "Distractor traps: Credit impairment losses, investment income, and other operating income and expenses affect operating profit. Non-operating income and expenses and income tax expense do not."
  },
  {
    "id": "acct-q33",
    "kpId": "kp-acct-m5-3",
    "mod": "m5",
    "topicZh": "A5 · 现金流量表活动归类",
    "topicEn": "A5 · Cash Flow Classification",
    "qZh": "编制现金流量表时，「购建生产用机器设备支付的现金」和「偿还银行短期借款本金及利息支付的现金」分别归属于（　）。",
    "qEn": "On the statement of cash flows, how are cash paid to acquire or construct machinery and equipment for production and cash paid to repay short-term bank loan principal and interest classified, respectively?",
    "optsZh": [
      "经营活动现金流出、筹资活动现金流出",
      "筹资活动现金流出、投资活动现金流出",
      "投资活动现金流出、经营活动现金流出",
      "投资活动现金流出、筹资活动现金流出"
    ],
    "optsEn": [
      "Operating cash outflow; financing cash outflow",
      "Financing cash outflow; investing cash outflow",
      "Investing cash outflow; operating cash outflow",
      "Investing cash outflow; financing cash outflow"
    ],
    "ans": 3,
    "expZh": "正确选 D。购建固定资产属对内长期投资，归投资活动现金流出；偿还债务本金与偿付利息均归筹资活动现金流出。",
    "expEn": "D is correct. Acquiring or constructing fixed assets is a long-term investment and an investing cash outflow. Repayment of debt principal and payment of interest are financing cash outflows.",
    "trapNotesZh": "排雷：易错 A/C——买原材料付现才是经营活动，买设备是投资活动；付借款利息归筹资活动。",
    "trapNotesEn": "Distractor traps: A and C confuse cash paid for raw materials, an operating activity, with cash paid for equipment, an investing activity. Loan interest is a financing cash outflow."
  },
  {
    "id": "acct-q34",
    "kpId": "kp-acct-m6-1",
    "mod": "m6",
    "topicZh": "A6 · 债权人视角关注重点",
    "topicEn": "A6 · Creditor Analysis Focus",
    "qZh": "商业银行审批某制造企业 1 年期流动资金贷款申请时，阅读财务报告最核心关注的是（　）。",
    "qEn": "When reviewing a manufacturer's financial report for a one-year working capital loan application, what is a commercial bank's primary concern?",
    "optsZh": [
      "企业未来五年的股票分红成长空间",
      "企业的短期偿债能力、流动性结构与按期还本付息保障",
      "企业车间工人的考勤明细与产品工艺参数",
      "企业应缴增值税的行业平均税负率"
    ],
    "optsEn": [
      "The potential growth in shareholder dividends over the next five years",
      "Short-term debt repayment capacity, liquidity structure, and ability to pay principal and interest on time",
      "Workshop employees' detailed attendance records and product process parameters",
      "The industry-average VAT burden"
    ],
    "ans": 1,
    "expZh": "正确选 B。商业银行是债权人，仅享有固定本息求偿权，审批短期贷款最关注流动比率、现金储备与按期还本付息保障。",
    "expEn": "B is correct. A commercial bank is a creditor with a fixed claim to principal and interest. For a short-term loan, it focuses on the Current Ratio, cash reserves, and assurance of timely repayment.",
    "trapNotesZh": "排雷：A 是股东视角，C 是内部运营视角，D 是税务监管视角。",
    "trapNotesEn": "Distractor traps: A reflects a shareholder's perspective, C an internal operating perspective, and D a tax regulator's perspective."
  },
  {
    "id": "acct-q35",
    "kpId": "kp-acct-m6-1",
    "mod": "m6",
    "topicZh": "A6 · 流动比率与变现质量",
    "topicEn": "A6 · Current Ratio & Quality",
    "qZh": "甲、乙两家制造企业流动比率均为 1.50，但甲企业流动资产中货币资金占 60%、存货仅占 15%，乙企业货币资金仅占 10%、积压存货占 75%。关于两家企业短期偿债能力，判断最合理的是（　）。",
    "qEn": "Manufacturers A and B both have a Current Ratio of 1.50. For A, cash and cash equivalents represent 60% of current assets and inventory 15%. For B, cash and cash equivalents represent 10% and slow-moving inventory 75%. Which assessment of their short-term debt repayment capacity is most reasonable?",
    "optsZh": [
      "甲的短期偿债变现质量显著强于乙，乙面临存货滞销导致的流动性隐患",
      "两者流动比率完全相同，因此短期偿债风险完全一致",
      "乙的存货占比更高说明资产规模更厚实，偿债能力优于甲",
      "只要流动比率超过 1.0，就无需检查货币资金和速动比率"
    ],
    "optsEn": [
      "A has substantially better liquidity for meeting short-term obligations; B faces liquidity risk from slow-moving inventory.",
      "Their Current Ratios are identical, so their short-term repayment risks are identical.",
      "B's higher inventory share means it has a stronger asset base and better repayment capacity than A.",
      "A Current Ratio above 1.0 removes the need to examine cash and cash equivalents or the Quick Ratio."
    ],
    "ans": 0,
    "expZh": "正确选 A。流动比率只是第一层粗筛，必须进一步检查速动比率与货币资金占比；甲以高流动性现金为主，乙的流动性被积压存货锁死，偿债质量远弱于甲。",
    "expEn": "A is correct. The Current Ratio is only an initial screen; the Quick Ratio and cash share also require examination. A holds a high proportion of liquid cash, while B's liquidity is tied up in slow-moving inventory, weakening its repayment capacity.",
    "trapNotesZh": "排雷：单看流动比率极易被滞销存货与呆坏账蒙蔽，必须叠加速动比率、现金比率与经营现金流校验。",
    "trapNotesEn": "Distractor traps: The Current Ratio alone can conceal slow-moving inventory and doubtful receivables. Also check the Quick Ratio, cash ratio, and operating cash flow."
  },
  {
    "id": "acct-q36",
    "kpId": "kp-acct-m6-1",
    "mod": "m6",
    "topicZh": "A6 · 流动比率跌破底线诊断",
    "topicEn": "A6 · Sub-1.0 Current Ratio",
    "qZh": "某企业期末流动资产 798,000 元、流动负债 1,398,000 元，其流动比率及基本定性为（　）。",
    "qEn": "A company has period-end current assets of RMB 798,000 and current liabilities of RMB 1,398,000. What is its Current Ratio and basic assessment?",
    "optsZh": [
      "约 1.75，流动性充裕",
      "约 0.57，流动比率跌破 1:1 底线且营运资金为负，短期偿债风险高",
      "约 0.57，但只要当年账面净利润为正就毫无违约风险",
      "约 1.39，处于稳健区间"
    ],
    "optsEn": [
      "Approximately 1.75, with ample liquidity",
      "Approximately 0.57, below the 1:1 threshold, with negative working capital and high short-term repayment risk",
      "Approximately 0.57, but positive accounting net profit for the year eliminates all default risk",
      "Approximately 1.39, within a sound range"
    ],
    "ans": 1,
    "expZh": "正确选 B。流动比率 = 798,000 ÷ 1,398,000 ≈ 0.57，明显低于 1:1 基本底线且营运资金为负（-600,000 元），短期偿债压力大。",
    "expEn": "B is correct. The Current Ratio is RMB 798,000 divided by RMB 1,398,000, or approximately 0.57. It is well below the basic 1:1 threshold, and working capital is negative RMB 600,000, indicating substantial short-term repayment pressure.",
    "trapNotesZh": "排雷：易错 A——把分子分母颠倒算成 1.75；易错 C——账面盈利不等于手头有现金，现金流断裂照样违约。",
    "trapNotesEn": "Distractor traps: A reverses the numerator and denominator to obtain 1.75. C overlooks that accounting profit is not the same as cash on hand; a cash flow shortfall can still cause default."
  },
  {
    "id": "acct-q37",
    "kpId": "kp-acct-m6-2",
    "mod": "m6",
    "topicZh": "A6 · 营业利润内部偶发投资收益剥离",
    "topicEn": "A6 · Stripping One-Off Investment Gains",
    "qZh": "乙公司流动比率为 1.05（货币资金仅占流动负债 15%），当年利润总额 140 万元中营业利润占 135 万元，但其中 120 万元来自一次性出售参股股权的投资收益（其余非主营损益为 0）。以下诊断最准确的是（　）。",
    "qEn": "Company B has a Current Ratio of 1.05, with cash and cash equivalents equal to only 15% of current liabilities. Total profit for the year is RMB 1.4 million, including operating profit of RMB 1.35 million. Of the operating profit, RMB 1.2 million comes from a one-off investment gain on the sale of an equity stake; all other non-core gains and losses are zero. Which assessment is most accurate?",
    "optsZh": [
      "流动比率大于 1 且营业利润占比超 96%，偿债与主业盈利均极其稳健",
      "流动比率卡在底线且现金薄弱，同时扣除一次性投资收益后主业经营利润仅 15 万元，盈利可持续性偏弱",
      "一次性股权出售应计入营业外收入，故乙公司利润总额计算有误",
      "只要账面净利润为正，就无需关注流动资产内部的存货和现金占比"
    ],
    "optsEn": [
      "A Current Ratio above 1 and operating profit exceeding 96% of total profit demonstrate exceptionally sound debt repayment capacity and core profitability.",
      "The Current Ratio is close to the threshold and cash is weak. After removing the one-off investment gain, core operating profit is only RMB 150,000, indicating weak earnings sustainability.",
      "The one-off equity sale should be recorded as non-operating income, so Company B's total profit is incorrect.",
      "Positive accounting net profit removes the need to examine the shares of inventory and cash within current assets."
    ],
    "ans": 1,
    "expZh": "正确选 B。流动比率仅 1.05 且现金覆盖率仅 15%，短期抗挤兑能力脆弱；扣除 120 万元偶发股权转让投资收益后，主业经营利润仅 15 万元（占营业利润 11.1%），可持续性偏弱。",
    "expEn": "B is correct. A Current Ratio of only 1.05 and cash coverage of current liabilities of only 15% indicate limited resilience to sudden demands for cash. After removing the RMB 1.2 million one-off investment gain, core operating profit is only RMB 150,000, or 11.1% of operating profit, indicating weak sustainability.",
    "trapNotesZh": "排雷：不能只看「营业利润 ÷ 利润总额」就被 96% 迷惑——投资收益藏在营业利润内，必须做二次剥离。",
    "trapNotesEn": "Distractor traps: The ratio of operating profit to total profit exceeds 96%, but investment gains are included in operating profit and must be removed separately."
  },
  {
    "id": "acct-q38",
    "kpId": "kp-acct-m6-2",
    "mod": "m6",
    "topicZh": "A6 · 一次性营业外补助与主业对比",
    "topicEn": "A6 · Non-Operating Grants vs Core Profit",
    "qZh": "珠江贸易利润总额 80 万元（其中营业利润 12 万元，一次性政府补助与受赠计入营业外收入 68 万元）；岭南制造利润总额 62 万元（其中营业利润 60 万元）。下列判断正确的是（　）。",
    "qEn": "Zhujiang Trading reports total profit of RMB 800,000, including operating profit of RMB 120,000 and one-off government grants and donations of RMB 680,000 recorded as non-operating income. Lingnan Manufacturing reports total profit of RMB 620,000, including operating profit of RMB 600,000. Which assessment is correct?",
    "optsZh": [
      "珠江贸易利润总额更高，故未来盈利可持续性显著强于岭南制造",
      "两家公司营业利润占比相近，盈利质量难以区分",
      "岭南制造营业利润占比约 96.77%，核心主业造血稳健；珠江贸易仅 15% 来自营业利润，85% 依赖一次性营业外利得，可持续性远弱于岭南",
      "政府补助与受赠属于日常经营活动，每年必然稳定重复发生"
    ],
    "optsEn": [
      "Zhujiang Trading has higher total profit, so its future earnings are substantially more sustainable than Lingnan Manufacturing's.",
      "The companies have similar operating profit shares, so their earnings quality is difficult to distinguish.",
      "Operating profit is approximately 96.77% of Lingnan Manufacturing's total profit, indicating sound core operations. For Zhujiang Trading, only 15% comes from operating profit and 85% relies on one-off non-operating gains, making its earnings much less sustainable.",
      "Government grants and donations are ordinary operating activities that necessarily recur steadily every year."
    ],
    "ans": 2,
    "expZh": "正确选 C。珠江营业利润占比 = 12 ÷ 80 = 15%，高达 85% 来自不可持续的一次性营业外收入；岭南营业利润占比 = 60 ÷ 62 ≈ 96.77%，盈利主要靠主业驱动，可持续性更强。",
    "expEn": "C is correct. Zhujiang's operating profit share is 12 divided by 80, or 15%; the remaining 85% comes from unsustainable one-off non-operating income. Lingnan's operating profit share is 60 divided by 62, or approximately 96.77%, indicating that earnings are primarily driven by core operations and are more sustainable.",
    "trapNotesZh": "排雷：比较两家企业盈利质量时绝不能只比利润总额绝对值，须先算营业利润占比并剔除一次性利得。",
    "trapNotesEn": "Distractor traps: Do not compare earnings quality solely by the absolute amount of total profit. Calculate the operating profit share and remove one-off gains."
  }
];
