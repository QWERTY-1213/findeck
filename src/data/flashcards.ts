import type { Flashcard } from './types';

export const FLASHCARDS: readonly Flashcard[] = [
  {
    id: 'c01',
    kpId: 'kp-m1-1',
    mod: 'm1',
    qZh: '场内期权 vs 场外（OTC）期权：谁名义本金总体规模更大？双边 OTC 最突出的风险是什么？',
    qEn: 'Exchange vs OTC Options: Which has larger aggregate notional size, and what is bilateral OTC’s primary risk?',
    aZh:
      'OTC 场外期权在名义本金总体规模和条款品种多样性上均大于场内期权。\n双边 OTC 最突出的风险是对手方信用风险（Counterparty Credit Risk）；多边净额轧差属于交易所/CCP 特征，而非双边 OTC。',
    aEn:
      'OTC options exceed exchange-traded options in total notional volume and contract customization.\nBilateral OTC markets carry acute Counterparty Credit Risk, whereas multilateral netting is a feature of exchanges and CCPs.',
    takeawaysZh: [
      'OTC 胜在定制灵活性与名义体量；交易所胜在标准化与低信用风险',
      '多边净额轧差（Multilateral Netting）归属 CCP/交易所',
    ],
    takeawaysEn: [
      'OTC leads in customization and aggregate notional; exchanges lead in standardization and low credit risk',
      'Multilateral netting belongs to CCPs/exchanges, not bilateral OTC',
    ],
  },
  {
    id: 'c02',
    kpId: 'kp-m1-2',
    mod: 'm1',
    qZh: '存款保险（Deposit Insurance）为何反而可能推高银行风险偏好？全能银行最大内部冲突是什么？',
    qEn: 'Why can deposit insurance increase bank risk-taking, and what is the top internal conflict in universal banking?',
    aZh:
      '储户因存款兜底放松对银行资产质量的监督，资本薄弱的银行倾向冒高风险博取收益（赚归股东、亏归保险基金），即道德风险（Moral Hazard）。\n全能银行头号内部冲突是投行部或交易部门跨信息隔离墙（Chinese Wall）索取或泄露重要非公开信息（MNPI）。',
    aEn:
      'Insured depositors monitor banks less strictly, incentivizing undercapitalized banks to chase high-risk yields (Moral Hazard).\nThe primary universal banking conflict is breaching the Chinese Wall to solicit or leak Material Non-Public Information (MNPI).',
    takeawaysZh: [
      '道德风险核心：收益归股东、尾部损失转嫁给存款保险基金',
      '投资银行不吸收普通公众活期存款，主要管控 MNPI 隔离墙',
    ],
    takeawaysEn: [
      'Moral hazard: upside goes to shareholders while tail losses fall on the insurance fund',
      'Investment banks do not take retail demand deposits; Chinese Walls guard MNPI',
    ],
  },
  {
    id: 'c03',
    kpId: 'kp-m1-2',
    mod: 'm1',
    qZh: '对冲基金“2 and 20”且硬门槛 5%：当年毛收益 -5% 时，投资者净收益是多少？换股并购套利怎么做？',
    qEn: 'For a 2-and-20 hedge fund (5% hard hurdle) posting -5% gross return, what is the net return? How is merger arbitrage structured?',
    aZh:
      '亏损年度照常收取 2% 管理费，激励费为 0，故投资者最终净收益为 -7%。\n换股并购套利的标准方向：做多被收购方（Target），同时按换股比例做空收购方（Acquirer）。',
    aEn:
      'In a losing year, the 2% management fee is still charged while the incentive fee is zero, yielding a -7% net return.\nStandard stock-for-stock merger arbitrage goes Long the Target and Short the Acquirer according to the exchange ratio.',
    takeawaysZh: [
      '负收益年份绝不收取负激励费，且先记入高水位线（HWM）待弥补亏损',
      '硬门槛（Hard Hurdle）仅对超出部分提成，软门槛达标后对全额提成',
    ],
    takeawaysEn: [
      'No negative incentive fee in down years; losses enter High-Water Mark deficit',
      'Hard hurdle charges only excess above h; soft hurdle charges full gain once cleared',
    ],
    formula: 'Net Return = -5% - 2% = -7%  (Incentive Fee = 0)',
  },
  {
    id: 'c04',
    kpId: 'kp-m2-1',
    mod: 'm2',
    qZh: 'IM、MM、VM 各管什么？触发 Margin Call 后要把保证金补到哪条线？',
    qEn: 'What are the roles of IM, MM, and VM, and to which level must equity be replenished after a margin call?',
    aZh:
      'IM（初始保证金）按波动率开仓定标防未来敞口；MM（维持保证金）是最低维持红线；VM（变动保证金）按逐日盯市盈亏每日划转。\n账户权益跌破 MM（无需跌为负数）即触发追保，必须补足回 IM（而非仅补回 MM）；VM 属日常结算资金，不进入 CCP 常规预缴违约瀑布。',
    aEn:
      'IM buffers future volatility at initiation; MM is the minimum equity floor; VM settles daily mark-to-market P&L.\nWhen equity falls below MM (long before reaching zero), a margin call requires replenishing back to IM, not MM. VM is excluded from the pre-funded CCP waterfall.',
    takeawaysZh: [
      '触发条件：Account Equity ＜ MM（不是 Equity ＜ 0）',
      '补缴金额 = IM - 当前权益（回到 IM）',
    ],
    takeawaysEn: [
      'Trigger: Account Equity below MM (not below zero)',
      'Top-up required = IM minus current equity (restore back to IM)',
    ],
    formula: 'Top-up = IM - Equity_after_MTM  (when Equity_after_MTM < MM)',
  },
  {
    id: 'c05',
    kpId: 'kp-m2-1',
    mod: 'm2',
    qZh: '某日买方新开 800、平仓 1200；卖方新开 1300、平仓 700，未平仓量 ΔOI 是多少？',
    qEn: 'If buyers open 800 and close 1,200 contracts while sellers open 1,300 and close 700, what is ΔOI?',
    aZh:
      '卖方平仓平掉的是原有多头，买方平仓平掉的是原有空头。用多头端或空头端交叉验算完全一致：\nΔOI = 买方新开 800 - 卖方平仓 700 = +100 份（或卖方新开 1300 - 买方平仓 1200 = +100 份）。',
    aEn:
      'Seller closes extinguish existing longs and buyer closes extinguish existing shorts. Both sides reconcile identically:\nΔOI = 800 (Long Open) - 700 (Short Close) = +100 contracts (equivalently 1,300 - 1,200 = +100).',
    takeawaysZh: [
      '双开新仓 OI +1；一开一平 OI 不变；双平仓 OI -1',
      '总成交量 Volume 为 2000 份，切勿把 Volume 当成 ΔOI',
    ],
    takeawaysEn: [
      'Both open -> OI +1; one open & one close -> 0; both close -> OI -1',
      'Volume (2,000) measures turnover, not net change in open interest',
    ],
    formula: 'ΔOI = Long_Open - Short_Close = Short_Open - Long_Close = +100',
  },
  {
    id: 'c06',
    kpId: 'kp-m2-2',
    mod: 'm2',
    qZh: '止损单（Stop-loss）和触及市价单（MIT）都转为市价单，本质区别在哪？G20 三支柱含财政担保吗？',
    qEn: 'How do Stop-loss and MIT orders differ? Do the 2009 G20 OTC pillars include a government fiscal guarantee?',
    aZh:
      '止损单（Stop-loss）在价格走向不利方向触及触发价时转为市价单以截断亏损；触及市价单（MIT）在价格走向更有利方向触及目标价时转为市价单。\n2009 年 G20 匹兹堡三支柱仅为：CCP 集中清算、电子平台交易、向交易数据库（TR）报送——绝对不含政府财政担保。',
    aEn:
      'Stop-loss orders trigger on an ADVERSE price move and convert to market orders; MIT orders trigger on a FAVORABLE target price and convert to market orders.\nThe 2009 G20 three pillars are CCP clearing, electronic platforms, and trade repositories—with ZERO government fiscal guarantee.',
    takeawaysZh: [
      'Limit Order 锁定价格底线但不保证成交',
      'G20 改革选项见“政府财政部提供违约担保”立即排除',
    ],
    takeawaysEn: [
      'Limit orders guarantee price limit if filled, not execution certainty',
      'Eliminate any G20 option claiming sovereign fiscal bailout or guarantee',
    ],
  },
  {
    id: 'c07',
    kpId: 'kp-m3-1',
    mod: 'm3',
    qZh: '写出商品持有成本定价公式，并说明市场期货价高于理论价时如何期现套利？',
    qEn: 'State the commodity cost-of-carry formula and cash-and-carry arbitrage when market futures exceed fair value.',
    aZh:
      '当市场价高于理论价时（期货高估），执行正向期现套利（Cash-and-Carry）：卖出高估期货 + 借入资金买入现货持有至到期交割还贷，锁利为市场价减理论价。\n当市场价低于理论价时（期货低估），执行反向套利（Reverse Cash-and-Carry）：买期货 + 借现货卖出放贷；但商品因便利收益与借货限制往往只锁定上界。',
    aEn:
      'When market futures exceed fair value, execute Cash-and-Carry arbitrage: short futures, borrow cash, buy spot, and deliver at maturity to lock the spread.\nWhen market futures fall below fair value, reverse cash-and-carry buys futures and shorts borrowed spot, though convenience yield y limits physical shorting.',
    takeawaysZh: [
      '远期/期货无套利定价无需投资者风险厌恶假设',
      '商品租赁率 Lease Rate = 便利收益 y - 储存成本 u',
    ],
    takeawaysEn: [
      'No-arbitrage pricing requires zero risk-aversion assumptions',
      'Commodity Lease Rate equals convenience yield y minus storage cost u',
    ],
    formula: 'F0 = S0 · exp((r + u - y) · T)   |   Lease Rate = y - u',
  },
  {
    id: 'c08',
    kpId: 'kp-m3-1',
    mod: 'm3',
    qZh: '外汇报价 EUR/USD 中，哪国利率放分子？高利率货币远期是升水还是贴水？',
    qEn: 'In EUR/USD IRP pricing, which currency rate goes in the numerator? Does the higher-rate currency trade at a forward premium or discount?',
    aZh:
      '在 Base/Quote（EUR/USD）报价中，左币 EUR 为基准币放分母，右币 USD 为标价币放分子。\n口诀：高利率货币远期贴水（Forward Discount），低利率货币远期升水（Forward Premium）。',
    aEn:
      'In EUR/USD (Base/Quote), the base currency EUR rate sits in the denominator while the quote currency USD rate sits in the numerator.\nRule of thumb: the higher-interest-rate currency trades at a forward discount, and the lower-rate currency trades at a forward premium.',
    takeawaysZh: [
      '若美元利率 5% 高于欧元利率 2%，远期 EUR/USD 高于即期（1 欧元换更多美元 = 美元贴水）',
      '若市场远期价偏离理论 IRP，可通过借贷本外币 + 即期/远期外汇做抛补利率套利（CIA）',
    ],
    takeawaysEn: [
      'When r_USD exceeds r_EUR, forward EUR/USD rises above spot (USD trades at a discount)',
      'Any market deviation from IRP enables riskless Covered Interest Arbitrage (CIA)',
    ],
    formula: 'F = S · (1 + r_USD)^T / (1 + r_EUR)^T   (Continuous: S · exp((r_q - r_b)T))',
  },
  {
    id: 'c09',
    kpId: 'kp-m3-1',
    mod: 'm3',
    qZh: 'Contango 与 Backwardation 分别反映什么现货库存与便利收益状态？',
    qEn: 'What do Contango and Backwardation reveal about physical inventory and convenience yield?',
    aZh:
      'Contango（期货升水，远期曲线向上倾斜）：现货库存充足、便利收益 y 较低，资金与仓储持有成本占主导（r + u 超过 y）。\nBackwardation（现货升水，远期曲线向下倾斜）：现货供应紧张、企业怕断供，便利收益 y 极高并压过持有成本。到期时两者均收敛于现货价。',
    aEn:
      'Contango (upward-sloping curve) indicates ample inventory and low convenience yield y, so financing plus storage costs dominate (r + u exceeds y).\nBackwardation (downward-sloping curve) signals tight physical supply and high convenience yield y exceeding carry costs. Both converge to spot at maturity.',
    takeawaysZh: [
      '切勿混淆“远期曲线形状 Contango/Backwardation”与“预期现货涨跌”',
      '到期日 T=0 时，所有期货/远期理论价格收敛至现货价 S_T',
    ],
    takeawaysEn: [
      'Term structure slope reflects net carry (r + u - y), not speculative spot forecasts',
      'Futures and spot prices converge as time to maturity approaches zero',
    ],
  },
  {
    id: 'c10',
    kpId: 'kp-m3-2',
    mod: 'm3',
    qZh: '默写股指期货调 Beta 公式、交叉套保比率、远期中间估值与国债 CTD 简化成本公式。',
    qEn: 'Write the index beta-adjustment, min-variance cross-hedge, intermediate forward value, and Treasury CTD formulas.',
    aZh:
      '股指调 Beta 时负号代表卖出期货、正号代表买入期货，分母千万别漏乘合约乘数 M；交叉套保比率由相关系数乘以现货与期货波动率之比决定。\n远期合约存续期估值需按剩余期限 T 折现；国债空头则挑现券报价减去期货结算价乘转换因子后最小的 CTD 券交割。',
    aEn:
      'Negative N* shorts index futures to cut beta; never omit multiplier M in the denominator. Minimum-variance cross-hedge equals correlation times spot-to-futures volatility ratio.\nIntermediate forward MTM discounts (F - K) over remaining tenor T, and bond shorts deliver the CTD bond minimizing Quote minus Settlement × CF.',
    takeawaysZh: [
      '套保有效性 R² = ρ²',
      'CTD 交割成本 = 债券报价 - 期货结算价 × 转换因子 CF（取最小者）',
    ],
    takeawaysEn: [
      'Cross-hedge effectiveness R² equals ρ²',
      'CTD delivery cost = Bond Quote - Settlement Price × Conversion Factor (minimum)',
    ],
    formula:
      'N* = (β* - β)·V_A / (F·M)   |   h* = ρ·(σ_S / σ_F)\nV_long = (F - K)·exp(-rT)   |   CTD Cost = Bond_Quote - Settlement × CF',
  },
  {
    id: 'c11',
    kpId: 'kp-m4-1',
    mod: 'm4',
    qZh: '非负利率下，无股息股票的美式看涨期权该不该提前行权？红利增加如何影响美式看跌提前行权？',
    qEn: 'Should an American call on a non-dividend stock be exercised early when r ≥ 0? How do higher dividends affect American put early exercise?',
    aZh:
      '不应提前行权（C_A = c_E ≥ max(S - K·e^(-rT), 0)）：提前行权会白白丢弃时间价值与行权价的资金利息，想变现直接卖出期权更划算。\n红利增加会压低除息后股价，使看跌期权持有人更愿意等待除息日后再行权，反而降低美式看跌期权的提前行权概率。',
    aEn:
      'Never exercise early (C_A equals c_E): early exercise forfeits remaining time value and interest earned on strike K; selling the option in the market is strictly superior.\nHigher dividends push post-ex-dividend stock prices lower, making put holders wait past ex-dividend and thus REDUCING American put early exercise incentives.',
    takeawaysZh: [
      '有大额分红时，美式看涨才可能在除息前夕提前行权以吃股息',
      '无股息美式看跌在深度实值且利率为正时可能提前行权以早拿现金 K 生息',
    ],
    takeawaysEn: [
      'American calls may exercise early only just before a large dividend',
      'Deep ITM American puts may exercise early to earn interest on strike cash K',
    ],
  },
  {
    id: 'c12',
    kpId: 'kp-m4-1',
    mod: 'm4',
    qZh: '默写无股息欧式 Put-Call Parity，以及左边大于右边时的无风险套利操作。',
    qEn: 'State Put-Call Parity and construct the risk-free arbitrage when LHS exceeds RHS.',
    aZh:
      '遵循套利铁律“卖贵买便宜”：当左边（c + K·e^(-rT)）高于右边（p + S）时，卖出高估的 Call、按无风险利率借入 K·e^(-rT)、买入被低估的 Put 并买入标的股票 S。\n期初净流入现值差额 LHS - RHS，到期时无论股价涨跌，两腿现金流均精准抵消。',
    aEn:
      'Follow “sell rich, buy cheap”: when LHS (c + K·e^(-rT)) exceeds RHS (p + S), sell the Call, borrow K·e^(-rT) at the risk-free rate, buy the Put, and buy the spot stock S.\nYou lock in LHS - RHS upfront with zero net payoff exposure at expiration.',
    takeawaysZh: [
      '有连续股息率 q 时公式变为 c + K·e^(-rT) = p + S·e^(-qT)',
      'BSM 与 Put-Call Parity 均不需要股票预期风险收益率 μ',
    ],
    takeawaysEn: [
      'With continuous dividend yield q: c + K·e^(-rT) = p + S·e^(-qT)',
      'Risk-neutral pricing never uses expected stock return μ',
    ],
    formula: 'c + K·exp(-rT) = p + S·exp(-qT)',
  },
  {
    id: 'c13',
    kpId: 'kp-m4-2',
    mod: 'm4',
    qZh: 'Delta、Gamma、Vega 的几何含义是什么？哪类期权会出现负 Vega？',
    qEn: 'What are the geometric meanings of Delta, Gamma, and Vega, and which option can exhibit negative Vega?',
    aZh:
      'Delta 是期权价格对标的价格的一阶导数斜率（Short ATM Call 约 -0.5）；Gamma 是二阶曲率（衡量 Delta 随股价变化的速度）；Vega 是对波动率 σ 的敏感度。\n普通期权多头 Vega 恒正，但敲出障碍期权（Knock-out Barrier Option）在标的价格临近障碍位时，波动率升高反而加大被敲出作废概率，从而出现负 Vega。',
    aEn:
      'Delta is price slope vs spot (Short ATM Call ≈ -0.5); Gamma is curvature (rate of change of Delta); Vega is sensitivity to volatility σ.\nWhile vanilla long options always have positive Vega, Knock-out barrier options near the barrier can have NEGATIVE Vega because higher σ increases knock-out probability.',
    takeawaysZh: [
      'Short Straddle（卖跨式）盈利封顶、标的上涨端亏损无上限',
      '固定行权价回望看涨贵于普通看涨；篮子资产相关性升高推高篮子期权价值',
    ],
    takeawaysEn: [
      'Short Straddle has capped premium income and unlimited upside loss',
      'Lookback call exceeds vanilla call; higher correlation raises basket option price',
    ],
  },
  {
    id: 'c14',
    kpId: 'kp-m5-1',
    mod: 'm5',
    qZh: '房贷提前偿付（Prepayment）加快时，MBS 剥离证券 PO 和 IO 价值怎么变？WAC/WAM 怎么算？',
    qEn: 'How do faster mortgage prepayments affect PO vs IO strip values, and how are WAC and WAM calculated?',
    aZh:
      '提前还贷加快时：PO（本金剥离）价值上升，因为本金更早收回、贴现损失缩小；IO（利息剥离）价值下降，因为未来本应收取的利息流被提前截断。\nWAC（加权平均票面利率）和 WAM（加权平均剩余期限）必须按每笔贷款当前未偿本金余额 B_i 加权平均，严禁使用简单算术平均。',
    aEn:
      'Faster prepayments push PO (Principal Only) value UP because principal returns sooner, and push IO (Interest Only) value DOWN because future interest streams are extinguished.\nWAC and WAM must be weighted strictly by each loan’s outstanding balance B_i—never by simple arithmetic average.',
    takeawaysZh: [
      '利率下跌 → 再融资潮 → 早偿加速 → IO 呈负久期下跌',
      '1 基点（bp）= 0.01% = 0.0001',
    ],
    takeawaysEn: [
      'Falling rates trigger refinancing waves, causing IO prices to drop (negative duration)',
      '1 basis point (bp) equals 0.01%',
    ],
    formula: 'WAC = Σ(B_i · c_i) / ΣB_i   |   WAM = Σ(B_i · M_i) / ΣB_i',
  },
  {
    id: 'c15',
    kpId: 'kp-m5-2',
    mod: 'm5',
    qZh: 'Solvency II 中资本跌破 SCR 但仍在 MCR 之上会发生什么？人均寿命延长对寿险和年金有何影响？',
    qEn: 'What happens under Solvency II when capital breaches SCR while staying above MCR? How does rising longevity affect life insurance vs annuities?',
    aZh:
      '资本跌破 SCR（仍在 MCR 之上）时，监管要求提交并执行资本恢复计划（可通过调降高风险资产配置压低资本要求），不会立刻禁止承保新业务或吊销牌照；唯有跌破 MCR 才会触发严厉强制干预或撤照。\n人均寿命延长：终身寿险盈利上升（多收保费且晚赔付），年金产品盈利下降（养老金发放期限拉长）。',
    aEn:
      'Breaching SCR (above MCR) requires submitting a Capital Recovery Plan (such as de-risking asset allocations) rather than immediate shutdown; breaching MCR triggers severe regulatory intervention or license revocation.\nLonger life expectancy increases Life Insurance profitability and decreases Annuity profitability.',
    takeawaysZh: [
      '产险综合比率 = 赔付率 + 费用率；经营比率 = 综合比率 + 保单分红 - 投资收益',
      '口诀：寿险怕早死、年金怕长寿',
    ],
    takeawaysEn: [
      'Combined Ratio = Loss Ratio + Expense Ratio; Operating Ratio adjusts for dividends & investment yield',
      'Longevity helps life insurers and hurts annuity providers',
    ],
  },
  {
    id: 'c16',
    kpId: 'kp-m6-1',
    mod: 'm6',
    qZh: '一口气背出 CCP 四层违约损失瀑布顺序，以及变动保证金（VM）是否位于其中？',
    qEn: 'Recite the 4 layers of the CCP Default Waterfall and state whether Variation Margin (VM) is included.',
    aZh:
      'CCP 常规预缴违约损失瀑布四层顺序为：① 违约会员初始保证金（IM）→ ② 违约会员违约基金（DF）→ ③ 其他非违约守约会员违约基金 → ④ CCP 自有资本与补充出资机制（部分实务在第 2、3 层间嵌入 CCP 风险自留层 Skin-in-the-Game）。\n变动保证金（VM）属于日常盯市现金流结算，绝不作为常规预缴违约瀑布层级。',
    aEn:
      'The 4-layer CCP default waterfall runs: (1) Defaulting Member IM -> (2) Defaulting Member DF -> (3) Non-Defaulting Members DF -> (4) CCP Equity & Assessment (often with CCP Skin-in-the-Game placed between layers 2 and 3).\nVariation Margin (VM) is daily MTM settlement and is NOT part of the pre-funded default waterfall.',
    takeawaysZh: [
      '守约会员违约基金绝不能先于违约会员自身 IM 和 DF 被动用',
      'CCP 集中并管理风险，但绝未消灭系统性风险',
    ],
    takeawaysEn: [
      'Survivors’ DF is mutualized only after exhausting the defaulter’s own IM and DF',
      'CCPs concentrate and manage risk; they never eliminate systemic risk',
    ],
    formula: 'Defaulting IM → Defaulting DF → (CCP SITG) → Non-Defaulting DF → CCP Equity/Assessment',
  },
  {
    id: 'c17',
    kpId: 'kp-m1-2',
    mod: 'm1',
    qZh: '开放式基金与封闭式基金的定价、申赎和核心流动性风险有何差异？',
    qEn: 'How do open-end and closed-end funds differ in pricing, redemption, and liquidity risk?',
    aZh:
      '开放式基金份额随申赎动态增减，按每日收市后单位净值（NAV）向基金公司直接申购赎回，面临大额集中赎回时的资产变现流动性压力。\n封闭式基金发行后份额固定并在二级市场竞价交易，不直接赎回，其二级市场成交价常相对单位净值（NAV）长期存在折价或溢价。',
    aEn:
      'Open-end funds issue and redeem shares directly at end-of-day NAV, exposing the manager to redemption liquidity risk during outflows.\nClosed-end funds have fixed share counts traded on exchanges and commonly trade at persistent discounts or premiums to NAV.',
    takeawaysZh: [
      '开放式基金每日按 NAV 交易，不会出现二级市场长期大幅折价',
      '封闭式基金市价由供求决定，并非永久等于 NAV',
    ],
    takeawaysEn: [
      'Open-end funds transact at NAV rather than exchange market prices',
      'Closed-end prices reflect supply/demand and deviate from NAV',
    ],
  },
  {
    id: 'c18',
    kpId: 'kp-m2-2',
    mod: 'm2',
    qZh: '如何辨别 2009 年 G20 匹兹堡峰会 OTC 改革选项中的“伪命题干扰项”？',
    qEn: 'How do you spot invalid distractors in exam questions on the 2009 G20 Pittsburgh OTC reforms?',
    aZh:
      'G20 三支柱紧扣“标准化 OTC 进 CCP 清算 + 上电子交易平台 + 向交易数据库（TR）报送”，并配以非集中清算双边更高保证金要求。\n常见伪命题干扰项包括：① 由政府财政部门或央行提供违约信用担保；② 彻底取缔一切非标准化双边定制 OTC 合约。',
    aEn:
      'The G20 agenda mandates CCP clearing for standardized OTC derivatives, electronic platform execution, Trade Repository (TR) reporting, and higher margin for non-cleared trades.\nFalse distractors typically claim government fiscal bailout guarantees or an outright ban on all customized bilateral OTC trades.',
    takeawaysZh: [
      '三支柱关键词：CCP、Electronic Platforms、Trade Repositories (TR)',
      '改革靠私人抵押品与资本缓冲吸收风险，绝无政府财政兜底',
    ],
    takeawaysEn: [
      'Keywords: CCP clearing, electronic platforms, Trade Repositories (TR)',
      'Risk is backed by private collateral and capital, never fiscal guarantees',
    ],
  },
  {
    id: 'c19',
    kpId: 'kp-m4-1',
    mod: 'm4',
    qZh: '影响期权价格的 6 个核心因素及常见例外是什么？',
    qEn: 'List the 6 core option pricing factors, their directions on Call/Put, and the key exception.',
    aZh:
      '波动率 σ 升高、剩余期限 T 延长，原则上同时推高 Call 与 Put 价格（唯一例外：高利率环境下深度实值欧式 Put 延长期限 T 可能因折现缩水而价值下降）。\n标的价 S 升高与利率 r 升高：推高 Call、压低 Put；行权价 K 升高与现金股息 D 增加：压低 Call、推高 Put。',
    aEn:
      'Higher volatility σ and longer time T generally increase both Call and Put prices (exception: a deep ITM European Put can lose value with longer T under high interest rates).\nHigher spot S and higher rate r raise Calls and lower Puts; higher strike K and higher dividends D lower Calls and raise Puts.',
    takeawaysZh: [
      '美式期权期限 T 越长价值绝不会变低（含提前行权权）',
      '欧式期权下界：c_E ≥ max(S - K·e^(-rT), 0)；p_E ≥ max(K·e^(-rT) - S, 0)',
    ],
    takeawaysEn: [
      'American option values never decrease with longer maturity T',
      'European bounds: c_E ≥ max(S - K·e^(-rT), 0) and p_E ≥ max(K·e^(-rT) - S, 0)',
    ],
  },
  {
    id: 'c20',
    kpId: 'kp-m5-1',
    mod: 'm5',
    qZh: '利率互换（IRS）与货币互换（Currency Swap）在“本金交换”和“比较优势”上有何核心区别？',
    qEn: 'How do Interest Rate Swaps (IRS) and Currency Swaps differ in principal exchange and comparative advantage?',
    aZh:
      '利率互换（IRS）在同一币种内进行，名义本金仅作计息基数，期初和期末均不交换本金。\n货币互换跨越两种货币，通常在期初按即期汇率交换两国本金、存续期互付各自币种利息、期末再按同一约定汇率换回本金，因此还承担 FX 汇率本金敞口。',
    aEn:
      'An Interest Rate Swap (IRS) operates in a single currency where notional principal is never exchanged at inception or maturity.\nA Currency Swap spans two currencies and typically exchanges principal at both initiation and maturity at a pre-agreed FX rate, creating FX principal exposure.',
    takeawaysZh: [
      '双方比较优势总质量利差节省 = |固息借款利差 - 浮息借款利差|',
      '企业净融资成本 = 原市场借款成本 + 互换支付 - 互换收取',
    ],
    takeawaysEn: [
      'Total comparative advantage gain = |Fixed spread diff - Floating spread diff|',
      'Net funding cost = direct loan cost + swap outflow - swap inflow',
    ],
    formula: 'Total Gain = |(Fixed_A - Fixed_B) - (Float_A - Float_B)|',
  },
  {
    id: 'c21',
    kpId: 'kp-m5-1',
    mod: 'm5',
    qZh: '简述 SPV 资产证券化的五步流程，并解释什么是破产隔离（Bankruptcy Remoteness）？',
    qEn: 'Outline the 5 steps of SPV securitization and define Bankruptcy Remoteness.',
    aZh:
      '五步流程：① 汇集房贷/应收账款等基础资产池；② 通过真实出售（True Sale）转移至特殊目的实体 SPV；③ 实施优先/次级分层与外部信用增级并评级；④ 向投资者发行 MBS/ABS；⑤ 由贷款服务商（Servicer）代收本息并按瀑布顺序分派。\n破产隔离是指资产池法律权属已脱离原始发起人资产负债表，即使发起人破产清算，其债权人也无权追索 SPV 资产池。',
    aEn:
      'Five steps: (1) pool underlying loans; (2) True Sale to a Special Purpose Vehicle (SPV); (3) tranche subordination & credit enhancement; (4) issue MBS/ABS securities; (5) servicer collects and distributes cash flows.\nBankruptcy remoteness legally isolates the asset pool from the originator’s balance sheet so originator creditors cannot seize SPV assets.',
    takeawaysZh: [
      'True Sale（真实出售）是实现破产隔离的法律基石',
      '次级档（Equity/Mezzanine）为优先档（Senior）提供内部信用增级',
    ],
    takeawaysEn: [
      'True sale is the legal mechanism establishing bankruptcy remoteness',
      'Junior/mezzanine tranches absorb initial losses to enhance senior tranches',
    ],
  },
  {
    id: 'c22',
    kpId: 'kp-m6-1',
    mod: 'm6',
    qZh: '列举 CCP 中央对手方引入后自身面临的五大风险（不可死记，紧扣机制理解）。',
    qEn: 'List the five systemic and operational risks that arise within a CCP itself.',
    aZh:
      '① 错向相关性与集中单点爆发风险：多会员在大危机下同时违约；② 一刀切保证金参数失真：忽视会员资产与风险差异；③ 保证金顺周期性（Procyclicality）：市场暴跌时同步上调保证金引发全市场抛售踩踏；④ 动荡期违约头寸拍卖失败（Stressed Auction Failure）；⑤ 保证金模型失真与会员道德风险。',
    aEn:
      '(1) Wrong-way correlation & single-point concentration risk; (2) Uniform margin distortion across heterogeneous members; (3) Margin procyclicality spirals during market sell-offs; (4) Stressed default-portfolio auction failure; (5) Margin model risk and member moral hazard.',
    takeawaysZh: [
      'CCP 把分散的双边网格集中成星型枢纽，风险集中度反而更高',
      '顺周期性与拍卖失败是金融稳定监管最核心的痛点',
    ],
    takeawaysEn: [
      'CCPs convert bilateral webs into concentrated hubs, raising single-point risk',
      'Procyclical margin hikes and stressed auction failure drive systemic amplification',
    ],
  },
  {
    id: 'c23',
    kpId: 'kp-m6-2',
    mod: 'm6',
    qZh: '复盘 2022 年青山 LME 镍逼空案的四大诱因及“交易所 / 企业 / 监管”三层防范措施。',
    qEn: 'Summarize the 4 root causes of the 2022 LME Nickel Squeeze and its 3-tier safeguards.',
    aZh:
      '四大诱因：① 交割品错配（生产的高冰镍/镍铁不符合 LME 精炼电解镍交割标准）；② 单一实体空头头寸过度集中；③ 俄乌地缘冲击推涨镍价引发天量 Margin Call 流动性挤兑；④ 场外 OTC 隐性空头分散导致交易所缺乏穿透掌握。\n三层防范：交易所建含 OTC 关联头寸的穿透合并限额、完善涨跌停熔断与拓宽交割品级；企业严禁交割品错配并备足极端追保流动性；监管强化交易报告库（TR）穿透与跨市场联动监测。',
    aEn:
      'Four causes: (1) Delivery mismatch (matte/ferronickel ineligible for LME refined nickel cathode delivery); (2) Extreme short concentration; (3) War-driven spike causing crushing margin calls; (4) Opaque OTC bilateral shorts.\nThree tiers: Exchanges enforce OTC look-through limits, circuit breakers, and broader deliverable grades; Corporates match output grades and hold stress cash buffers; Regulators enforce TR transparency.',
    takeawaysZh: [
      '涉事企业初衷是产业套期保值，核心爆点在于“品级错配 + 流动性挤压 + 隐性集中”',
      '答题必须紧扣“高冰镍不符电解镍交割标准”这一案件核心事实',
    ],
    takeawaysEn: [
      'The firm’s initial intent was industrial hedging, undone by grade mismatch and margin liquidity squeeze',
      'Always cite the delivery mismatch between nickel matte and LME refined nickel',
    ],
  },
  {
    id: 'c24',
    kpId: 'kp-m6-2',
    mod: 'm6',
    qZh: '我国在衍生品集中清算与法律基础设施上的关键实践是什么？重点理解“终止净额结算”。',
    qEn: 'What are China’s core OTC clearing practices, and why does Close-out Netting matter?',
    aZh:
      '我国依托上海清算所（SHCH）循序渐进推进银行间利率互换等标准化 OTC 集中清算，同时强化非集中清算双边初始保证金要求，并防范 CCP 自身风险过度集中。\n《期货和衍生品法》在法律层面明确了“终止净额结算（Close-out Netting）”效力：一旦一方违约破产，守约方可按净额轧差结算全部未到期合约，防止破产管理人“挑拣履行”（Cherry-picking）。',
    aEn:
      'China advances centralized OTC clearing via Shanghai Clearing House (SHCH) for interbank IRS while enforcing bilateral margin rules for non-cleared trades and monitoring CCP concentration.\nThe Futures and Derivatives Law codifies Close-out Netting: upon default, all open contracts terminate into a single net claim, preventing bankruptcy cherry-picking.',
    takeawaysZh: [
      '终止净额结算（Close-out Netting）极大压缩违约信用敞口',
      '避免破产管理人只要求履行盈利合约而拒付亏损合约',
    ],
    takeawaysEn: [
      'Close-out netting compresses gross exposures into a single net obligation',
      'Blocks insolvency administrators from cherry-picking in-the-money trades',
    ],
    formula: 'Net Claim = Σ(Positive MTM Trades) - Σ(Negative MTM Trades)',
  },
];
