import type { QuizQuestion } from './types';

export const QUIZZES: readonly QuizQuestion[] = [
  {
    id: 'q01',
    kpId: 'kp-m1-1',
    mod: 'm1',
    topicZh: '模块一 · 市场结构辨析',
    topicEn: 'M1 · Exchange vs OTC',
    qZh: '关于交易所市场与双边场外（OTC）市场的对比，以下哪项表述是正确的？',
    qEn: 'Which statement accurately contrasts exchange-traded markets with bilateral OTC markets?',
    optsZh: [
      '多边净额结算与集中头寸轧差是双边 OTC 市场的典型特征',
      'OTC 期权在总体名义本金规模和品种多样性上均大于交易所场内期权',
      '双边 OTC 合约因高度定制化，其对手方信用风险通常低于交易所合约',
      '远期合约和互换合约原生全部在交易所挂牌交易',
    ],
    optsEn: [
      'Multilateral netting and centralized position compression are typical of bilateral OTC markets',
      'OTC options exceed exchange-traded options in aggregate notional volume and customization',
      'Because bilateral OTC contracts are tailored, their counterparty risk is lower than exchange contracts',
      'Forwards and swaps originate exclusively on organized public exchanges',
    ],
    ans: 1,
    expZh:
      '正确选 B。OTC 期权可定制奇异条款与非标期限，总体名义本金规模与品种均大于场内期权。多边净额结算属 CCP/交易所特征，双边 OTC 对手方信用风险最突出，远期和互换原生于 OTC 市场。',
    expEn:
      'B is correct. OTC options offer custom structures and exceed listed options in total notional size. Multilateral netting belongs to CCPs/exchanges, bilateral OTC carries elevated counterparty credit risk, and forwards/swaps originate OTC.',
    trapNotesZh:
      '排雷：① A 把 CCP 的多边净额安到双边 OTC 头上；② C 混淆定制灵活性与信用安全（定制越强越难入 CCP）；③ D 颠倒了远期/互换的原生市场。',
    trapNotesEn:
      'Distractor traps: (A) attributes CCP multilateral netting to bilateral OTC; (C) reverses counterparty credit risk; (D) misclassifies forwards and swaps as listed-only.',
  },
  {
    id: 'q02',
    kpId: 'kp-m1-2',
    mod: 'm1',
    topicZh: '模块一 · 银行道德风险',
    topicEn: 'M1 · Bank Moral Hazard',
    qZh: '存款保险制度（Deposit Insurance）在防止挤兑的同时，最容易诱发银行体系产生哪类问题？',
    qEn: 'While preventing bank runs, deposit insurance is most likely to induce which issue in banking?',
    optsZh: [
      '银行因受储户更严格监督而大幅收缩高风险资产配置',
      '商业银行资本不足时更容易产生追逐高风险收益的道德风险（Moral Hazard）',
      '投资银行被迫吸收公众活期存款以弥补资本缺口',
      '封闭式基金的二级市场价格永久等于其单位净值 NAV',
    ],
    optsEn: [
      'Banks drastically cut risky assets due to stricter monitoring by insured depositors',
      'Undercapitalized commercial banks take excessive risks due to Moral Hazard',
      'Investment banks are forced to take retail demand deposits to plug capital shortfalls',
      'Closed-end fund secondary market prices remain permanently equal to NAV',
    ],
    ans: 1,
    expZh:
      '正确选 B。存款保险兜底削弱了储户的外部监督动力，资本薄弱的银行倾向于“赚归股东、亏归保险基金”，形成典型的道德风险。',
    expEn:
      'B is correct. Deposit insurance weakens depositor monitoring, creating moral hazard where undercapitalized banks gamble for upside while shifting tail losses to the insurance fund.',
    trapNotesZh:
      '排雷：A 监督方向完全写反；C 投资银行不吸收普通公众活期存款；D 封闭式基金二级市场常相对 NAV 出现折价或溢价。',
    trapNotesEn:
      'Distractor traps: (A) reverses depositor monitoring incentives; (C) investment banks do not take retail deposits; (D) closed-end funds trade at discounts or premiums to NAV.',
  },
  {
    id: 'q03',
    kpId: 'kp-m1-2',
    mod: 'm1',
    topicZh: '模块一 · 2-and-20 实操',
    topicEn: 'M1 · Hedge Fund 2-and-20',
    qZh: '某对冲基金实行标准 “2 and 20” 费率（硬门槛 4%，无前期未弥补亏损）。若当年基金毛收益率为 -5%，投资者最终净收益率是多少？',
    qEn: 'A standard 2-and-20 hedge fund (4% hard hurdle, no prior deficit) posts a -5% gross return. What is the investor net return?',
    optsZh: ['-5.0%', '-6.0%', '-7.0%', '-3.0%'],
    optsEn: ['-5.0%', '-6.0%', '-7.0%', '-3.0%'],
    ans: 2,
    expZh:
      '正确选 C（-7.0%）。亏损年度激励费为 0，但 2% 管理费仍按资产规模照常扣除：Net Return = -5% - 2% = -7.0%。',
    expEn:
      'C (-7.0%) is correct. In a negative-return year, the incentive fee is 0%, while the 2% management fee is still charged: Net Return = -5% - 2% = -7.0%.',
    trapNotesZh:
      '排雷：千万不要对负收益计算负激励费抵扣损失（D 错），也不可忘记扣除 2% 固定管理费（A 错）。',
    trapNotesEn:
      'Distractor traps: Never compute a negative incentive fee rebate on losses (D), and never forget the 2% management fee in a down year (A).',
  },
  {
    id: 'q04',
    kpId: 'kp-m2-1',
    mod: 'm2',
    topicZh: '模块二 · 保证金追保',
    topicEn: 'M2 · Margin Call Mechanics',
    qZh: '某股指期货初始保证金 IM = 15,000 元，维持保证金 MM = 11,250 元。日终盯市后账户权益跌至 10,800 元，投资者需补缴多少保证金？',
    qEn: 'With IM = 15,000 and MM = 11,250, account equity falls to 10,800 after daily MTM. How much variation deposit is required?',
    optsZh: [
      '无需补缴，权益尚未跌破 0',
      '450 元（补足至 MM）',
      '4,200 元（补足回 IM）',
      '11,250 元（重交 MM）',
    ],
    optsEn: [
      'None required because equity has not fallen below zero',
      '450 (top up to MM)',
      '4,200 (replenish back to IM)',
      '11,250 (re-post full MM)',
    ],
    ans: 2,
    expZh:
      '正确选 C（4,200 元）。账户权益 10,800 < MM (11,250) 即触发 Margin Call，必须把权益补足回初始保证金 IM：15,000 - 10,800 = 4,200 元。',
    expEn:
      'C (4,200) is correct. Equity of 10,800 breaches MM (11,250), triggering a margin call to restore equity all the way back to IM: 15,000 - 10,800 = 4,200.',
    trapNotesZh:
      '排雷：B（只补 450 元到 MM）是全卷最高频丢分陷阱；A 误以为权益变负才追保同样致命。',
    trapNotesEn:
      'Distractor traps: Topping up only to MM (450 in B) is the #1 futures margin exam trap; waiting until negative equity (A) is completely false.',
  },
  {
    id: 'q05',
    kpId: 'kp-m2-1',
    mod: 'm2',
    topicZh: '模块二 · 未平仓量核算',
    topicEn: 'M2 · Open Interest ΔOI',
    qZh: '某交易日期货合约成交 2,000 份：买方中 800 份为新开多头、1,200 份为平仓；卖方中 1,300 份为新开空头、700 份为平仓。当日未平仓量（OI）变动为？',
    qEn: 'On a day with 2,000 contracts traded, buyers open 800 and close 1,200, while sellers open 1,300 and close 700. Compute ΔOI.',
    optsZh: ['-500 份', '+100 份', '+500 份', '0 份'],
    optsEn: ['-500 contracts', '+100 contracts', '+500 contracts', '0 contracts'],
    ans: 1,
    expZh:
      '正确选 B（+100 份）。卖方平仓平掉的是原有多头，故多头净变化 ΔOI = 买方新开 800 - 卖方平仓 700 = +100（用空头端验算：卖方新开 1,300 - 买方平仓 1,200 = +100，完全一致）。',
    expEn:
      'B (+100) is correct. Seller closes offset existing longs, so ΔOI = 800 (Long Open) - 700 (Short Close) = +100. Checking via the short side gives 1,300 - 1,200 = +100.',
    trapNotesZh:
      '排雷：切勿直接拿“买方新开 800 - 卖方新开 1300 = -500”（A），因为买卖双方各自平仓对应的对手是原有相反头寸。',
    trapNotesEn:
      'Distractor traps: Subtracting seller opens from buyer opens (800 - 1300 = -500 in A) mixes up opening sides; match Long Open against Short Close.',
  },
  {
    id: 'q06',
    kpId: 'kp-m2-2',
    mod: 'm2',
    topicZh: '模块二 · 指令与 G20 改革',
    topicEn: 'M2 · Order Types & G20',
    qZh: '以下关于交易指令与 2009 年 G20 OTC 改革的表述，哪一项正确？',
    qEn: 'Which statement regarding order types and the 2009 G20 OTC derivatives reforms is accurate?',
    optsZh: [
      '止损单（Stop-loss）在价格走向更有利方向时触发转为市价单',
      '触及市价单（MIT）在价格触及指定价或更有利方向时触发转为市价单',
      'G20 匹兹堡改革要求所有 OTC 衍生品均由政府财政部门提供违约担保',
      '限价单（Limit Order）保证一定立即成交且价格最优',
    ],
    optsEn: [
      'A stop-loss order triggers when the market moves in a more favorable direction',
      'A Market-if-Touched (MIT) order converts to a market order when price reaches a favorable target',
      'The 2009 G20 Pittsburgh reforms require sovereign treasuries to guarantee all OTC derivatives',
      'A limit order guarantees immediate execution at the best available market price',
    ],
    ans: 1,
    expZh:
      '正确选 B。MIT 指令在价格达到更有利的目标触发价时转为市价单成交；止损单在不利方向触发，限价单只锁价格不保成交，G20 三支柱绝无政府财政担保。',
    expEn:
      'B is correct. MIT orders trigger on favorable target levels and execute at market; stop-loss triggers on adverse moves, limit orders do not guarantee fills, and G20 includes zero fiscal guarantees.',
    trapNotesZh:
      '排雷：① A 把止损单与 MIT 方向写反；② C “政府财政担保”是经典 G20 干扰项；③ D 把 Limit 与 Market 单混为一谈。',
    trapNotesEn:
      'Distractor traps: (A) flips stop-loss and MIT triggers; (C) fabricates a government bailout pillar; (D) confuses limit and market orders.',
  },
  {
    id: 'q07',
    kpId: 'kp-m3-1',
    mod: 'm3',
    topicZh: '模块三 · 外汇利率平价 IRP',
    topicEn: 'M3 · FX Interest Rate Parity',
    qZh: '即期汇率 EUR/USD = 1.10，1 年期美元无风险利率 5%，欧元无风险利率 2%（年复利）。以下判断正确的是？',
    qEn: 'Spot EUR/USD = 1.10, 1-year r_USD = 5%, r_EUR = 2% (annual compounding). Which statement holds?',
    optsZh: [
      '1 年期远期 EUR/USD 低于 1.10，美元远期升水',
      '1 年期远期 EUR/USD ≈ 1.1324，美元远期贴水（欧元远期升水）',
      '1 年期远期 EUR/USD ≈ 1.0686，欧元远期贴水',
      '因不知道投资者风险厌恶系数，无法计算远期汇率',
    ],
    optsEn: [
      '1-year forward EUR/USD is below 1.10, implying a USD forward premium',
      '1-year forward EUR/USD ≈ 1.1324, implying a USD forward discount (EUR premium)',
      '1-year forward EUR/USD ≈ 1.0686, implying a EUR forward discount',
      'Forward FX cannot be priced without knowing investor risk aversion',
    ],
    ans: 1,
    expZh:
      '正确选 B。EUR/USD 中 EUR 为基准币放分母、USD 为标价币放分子：F = 1.10 × (1.05 / 1.02) ≈ 1.1324。1 欧元可换更多美元，表明高利率的美元远期贴水。',
    expEn:
      'B is correct. With EUR as base (denominator) and USD as quote (numerator): F = 1.10 × (1.05 / 1.02) ≈ 1.1324. The higher-rate currency (USD) trades at a forward discount.',
    trapNotesZh:
      '排雷：选 C（1.0686）是把分子分母写反；选 D 错把风险厌恶当成无套利远期定价前提。',
    trapNotesEn:
      'Distractor traps: (C) inverts numerator and denominator; (D) wrongly assumes risk aversion enters no-arbitrage pricing.',
  },
  {
    id: 'q08',
    kpId: 'kp-m3-2',
    mod: 'm3',
    topicZh: '模块三 · 股指调 Beta',
    topicEn: 'M3 · Index Beta Adjustment',
    qZh: '股票现货组合市值 5,000 万元、β = 1.3，拟通过股指期货（报价 5,000 点、乘数 200 元/点）将组合 β 降至 0.7，应如何操作？',
    qEn: 'An equity portfolio worth 50M with β = 1.3 targets β* = 0.7 using index futures at 5,000 (multiplier 200). What trade is needed?',
    optsZh: ['买入 30 份期货', '卖出 30 份期货', '卖出 65 份期货', '卖出 300 份期货'],
    optsEn: ['Long 30 futures', 'Short 30 futures', 'Short 65 futures', 'Short 300 futures'],
    ans: 1,
    expZh:
      '正确选 B（卖出 30 份）。单份合约名义价值 F·M = 5,000 × 200 = 100 万元；N* = (0.7 - 1.3) × 5,000 / 100 = -30 份，负号代表卖出做空。',
    expEn:
      'B (Short 30) is correct. Each contract value is 5,000 × 200 = 1M; N* = (0.7 - 1.3) × 50M / 1M = -30 contracts (short).',
    trapNotesZh:
      '排雷：A 方向写反；C（65 份）是误套 β*=0 完全套保的值；D 是漏算或错算合约乘数 200。',
    trapNotesEn:
      'Distractor traps: (A) wrong sign; (C) wrongly sets target β* = 0 (65 contracts); (D) mis-scales multiplier M.',
  },
  {
    id: 'q09',
    kpId: 'kp-m4-2',
    mod: 'm4',
    topicZh: '模块四 · 希腊字母与边界',
    topicEn: 'M4 · Option Greeks & Boundaries',
    qZh: '在无风险利率非负（r ≥ 0）且无市场摩擦的条件下，关于期权性质以下哪项正确？',
    qEn: 'Under r ≥ 0 and frictionless markets, which option property is accurate?',
    optsZh: [
      '无股息股票的美式看涨期权在深度实值时应当尽早提前行权',
      '敲出障碍期权（Knock-out）在接近障碍价格时可能出现负 Vega',
      '股票预期风险收益率越高，BSM 模型算出的欧式看涨期权价格越高',
      '卖出跨式组合（Short Straddle）最大盈利无限，最大亏损封顶',
    ],
    optsEn: [
      'An American call on a non-dividend stock should be exercised early when deep in-the-money',
      'A knock-out barrier option can exhibit negative Vega near the barrier price',
      'Higher expected stock return μ raises the BSM European call price',
      'A short straddle has unlimited upside profit and capped downside loss',
    ],
    ans: 1,
    expZh:
      '正确选 B。敲出障碍期权临近障碍触发线时，波动率升高反而增加了被敲出作废的概率，从而导致价格下跌（负 Vega）。',
    expEn:
      'B is correct. Near a knock-out barrier, higher volatility raises the likelihood of hitting the barrier and extinguishing the option, producing negative Vega.',
    trapNotesZh:
      '排雷：A 无股息美式看涨在 r≥0 时不应提前行权；C BSM 风险中性定价不含股票预期收益率 μ；D 卖跨式恰恰是盈利封顶、上涨端亏损无上限。',
    trapNotesEn:
      'Distractor traps: (A) non-dividend American calls never exercise early; (C) BSM excludes μ; (D) reverses Short Straddle payoff.',
  },
  {
    id: 'q10',
    kpId: 'kp-m4-1',
    mod: 'm4',
    topicZh: '模块四 · 平价无套利构造',
    topicEn: 'M4 · Put-Call Parity Arbitrage',
    qZh: '同标的、同执行价 K、同到期日 T 的无股息欧式期权若出现 c + K·e^(-rT) > p + S，如何构造无风险套利？',
    qEn: 'If c + K·e^(-rT) > p + S for identical non-dividend European options, how do you arbitrage?',
    optsZh: [
      '买 Call + 存钱 K·e^(-rT) + 卖 Put + 卖空股票',
      '卖 Call + 借钱 K·e^(-rT) + 买 Put + 买入股票',
      '同时买入 Call 和 Put 等待到期',
      '只需卖空股票即可，无需交易期权',
    ],
    optsEn: [
      'Buy Call + lend K·e^(-rT) + sell Put + short stock',
      'Sell Call + borrow K·e^(-rT) + buy Put + buy stock',
      'Buy both Call and Put and hold to maturity',
      'Short the stock only without trading options',
    ],
    ans: 1,
    expZh:
      '正确选 B。按“卖贵买便宜”原则：左边贵就卖出 Call 并借入现金 K·e^(-rT)，右边便宜就买入 Put 并买入现货股票，期初立刻锁定无风险差额 LHS - RHS。',
    expEn:
      'B is correct. Sell the rich side (short Call + borrow K·e^(-rT)) and buy the cheap side (long Put + long stock) to lock in LHS - RHS upfront with zero net payoff at expiry.',
    trapNotesZh:
      '排雷：选 A 方向完全做反（变成“买贵卖便宜”必亏）；借入现值 K·e^(-rT) 等价于做空零息债。',
    trapNotesEn:
      'Distractor traps: (A) buys the expensive side and sells the cheap side, locking in a guaranteed loss.',
  },
  {
    id: 'q11',
    kpId: 'kp-m5-1',
    mod: 'm5',
    topicZh: '模块五 · MBS 剥离与早偿',
    topicEn: 'M5 · MBS IO vs PO Strips',
    qZh: '当市场利率大幅下降引发房贷提前偿付（Prepayment）显著加快时，MBS 剥离证券 PO 和 IO 的价值如何变动？',
    qEn: 'When falling interest rates sharply accelerate mortgage prepayments, how do PO and IO strip values move?',
    optsZh: [
      'PO 价值下降，IO 价值上升',
      'PO 价值上升，IO 价值下降',
      'PO 与 IO 价值同时上升',
      '两者均不受提前偿付速度影响',
    ],
    optsEn: [
      'PO value falls while IO value rises',
      'PO value rises while IO value falls',
      'Both PO and IO rise in value',
      'Neither strip is affected by prepayment speeds',
    ],
    ans: 1,
    expZh:
      '正确选 B。提前还贷加快令 PO 持有人更早收回面值本金（贴现损失减小 → PO 上升），但同时也提前终止了后续利息现金流（IO 下降）。',
    expEn:
      'B is correct. Faster prepayments accelerate principal return for PO holders (raising PV) while cutting off future interest cash flows for IO holders (lowering PV).',
    trapNotesZh:
      '排雷：IO 在利率下降周期因为早偿激增而贬值，呈现罕见的负久期特征，切忌套用普通固定利率债券直觉。',
    trapNotesEn:
      'Distractor traps: IO strips exhibit negative duration in falling-rate environments due to prepayment truncation.',
  },
  {
    id: 'q12',
    kpId: 'kp-m6-1',
    mod: 'm6',
    topicZh: '模块六 · CCP 瀑布与青山案',
    topicEn: 'M6 · CCP Waterfall & LME Nickel',
    qZh: '关于 CCP 常规预缴违约损失瀑布及 2022 年 LME 镍逼空案，以下哪项表述完全准确？',
    qEn: 'Which statement accurately describes the CCP default waterfall and the 2022 LME nickel squeeze?',
    optsZh: [
      '变动保证金（VM）排在违约损失瀑布的第一层，用来直接吸收会员违约缺口',
      '引入 CCP 集中清算后，衍生品市场的系统性风险被彻底消灭',
      '常规瀑布从违约会员初始保证金（IM）起步不含 VM；LME 镍逼空案核心诱因含交割品错配与 OTC 隐性空头',
      'LME 镍逼空案中涉事企业初衷是纯高频套利，与现货镍矿经营完全无关',
    ],
    optsEn: [
      'Variation Margin (VM) sits at Layer 1 of the default waterfall to absorb member defaults',
      'Central clearing via a CCP completely eliminates systemic risk in derivatives markets',
      'The pre-funded waterfall starts with defaulting IM and excludes VM; the LME nickel squeeze stemmed from delivery mismatch and opaque OTC shorts',
      'The distressed short entity in the LME squeeze acted purely as an HFT arbitrageur unrelated to physical nickel',
    ],
    ans: 2,
    expZh:
      '正确选 C。VM 属日常 MTM 结算资金，不进入常规预缴违约瀑布；CCP 只是集中并管理而非消灭系统性风险；2022 LME 镍逼空案涉事企业初衷为产业套保，核心爆点在于高冰镍/镍铁不符 LME 电解镍交割标准、持仓集中、天量追保与 OTC 隐性空头。',
    expEn:
      'C is correct. VM is daily settlement outside the pre-funded waterfall; CCPs concentrate rather than eliminate systemic risk; the LME nickel squeeze involved industrial hedging undermined by delivery-grade mismatch, concentration, margin calls, and opaque OTC shorts.',
    trapNotesZh:
      '排雷：① A 把 VM 误放进违约瀑布第一层；② B “彻底消灭系统性风险”违背 CCP 风险本质；③ D 篡改了涉事企业的产业套保背景。',
    trapNotesEn:
      'Distractor traps: (A) wrongly inserts VM into the waterfall; (B) claims CCPs eliminate systemic risk; (D) misstates the industrial hedger’s motive.',
  },
  {
    id: 'q13',
    kpId: 'kp-m1-2',
    mod: 'm1',
    topicZh: '模块一 · 隔离墙与并购套利',
    topicEn: 'M1 · Chinese Wall & Merger Arb',
    qZh: '关于全能银行信息隔离墙（Chinese Wall）与换股并购套利（Merger Arbitrage），哪项描述正确？',
    qEn: 'Which statement on Universal Banking Chinese Walls and stock-for-stock Merger Arbitrage is correct?',
    optsZh: [
      '投行部可将未公开并购谈判信息（MNPI）同步共享给自营交易台以提高银行收益',
      '换股并购公告后，套利者通常做多被收购方（Target）并按比例做空收购方（Acquirer）',
      '换股并购套利属于无风险套利，即使交易被反垄断否决也绝不亏损',
      '封闭式基金允许投资者每天直接按基金净值（NAV）向基金管理人赎回现金',
    ],
    optsEn: [
      'Investment banking may share MNPI with proprietary trading desks to maximize bank profit',
      'Post-announcement, stock-for-stock merger arbitrageurs go Long the Target and Short the Acquirer',
      'Merger arbitrage is risk-free and cannot lose money if regulators block the deal',
      'Closed-end funds allow investors to redeem shares daily at NAV directly from the manager',
    ],
    ans: 1,
    expZh:
      '正确选 B。换股并购中 Target 通常相对隐含换股价存在折价，故套利者做多 Target、按换股比例做空 Acquirer 以锁定价差；全能银行严禁跨隔离墙泄露 MNPI，并购套利承担极显著的交易失败风险（Event Risk）。',
    expEn:
      'B is correct. Merger arbitrageurs buy the Target and short the Acquirer in the exchange ratio to capture deal spread. Sharing MNPI breaches the Chinese Wall, and merger arb bears severe deal-break event risk.',
    trapNotesZh:
      '排雷：A 违反合规红线；C 把风险套利当成无风险套利；D 描述的是开放式基金机制。',
    trapNotesEn:
      'Distractor traps: (A) violates MNPI wall rules; (C) ignores deal-break event risk; (D) describes open-end funds.',
  },
  {
    id: 'q14',
    kpId: 'kp-m2-1',
    mod: 'm2',
    topicZh: '模块二 · 保证金与逐日盯市',
    topicEn: 'M2 · Futures Margin & VM',
    qZh: '投资者开立 2 手多头期货（每手乘数 100，IM = 8,000/手，MM = 6,000/手），入场价 500。第 1 天结算价跌至 475，账户发生什么？',
    qEn: 'A trader buys 2 futures contracts (multiplier 100, IM = 8,000/contract, MM = 6,000/contract) at 500. Day 1 settles at 475. What happens?',
    optsZh: [
      '账户权益 11,000，低于总 MM 12,000，触发追保需补缴 5,000 回到总 IM 16,000',
      '账户权益 11,000，触发追保只需补缴 1,000 回到总 MM 12,000',
      '账户权益 13,500，高于总 MM 12,000，无需追保',
      '账户权益 11,000，因尚未亏损殆尽无需补缴',
    ],
    optsEn: [
      'Equity is 11,000 (< 12,000 total MM), triggering a 5,000 call back to 16,000 total IM',
      'Equity is 11,000, requiring only a 1,000 top-up to 12,000 total MM',
      'Equity is 13,500 (> 12,000 total MM), so no margin call occurs',
      'Equity is 11,000 and needs no top-up since it remains positive',
    ],
    ans: 0,
    expZh:
      '正确选 A。总 IM = 16,000，总 MM = 12,000；第 1 天亏损 = (475 - 500) × 2 × 100 = -5,000；盯市后权益 = 16,000 - 5,000 = 11,000 < 12,000，触发 Margin Call，须补缴 16,000 - 11,000 = 5,000 元回到 IM。',
    expEn:
      'A is correct. Total IM = 16,000 and MM = 12,000. Day 1 P&L = -25 × 2 × 100 = -5,000, leaving equity at 11,000 (< 12,000 MM), requiring a 5,000 top-up back to 16,000 IM.',
    trapNotesZh:
      '排雷：务必先将单手保证金乘以手数（2 手），且追保补足目标永远是 IM 而非 MM。',
    trapNotesEn:
      'Distractor traps: Always scale per-contract IM/MM by contract count and replenish to IM.',
  },
  {
    id: 'q15',
    kpId: 'kp-m3-1',
    mod: 'm3',
    topicZh: '模块三 · 商品期限结构与租赁率',
    topicEn: 'M3 · Commodity Carry & Curve',
    qZh: '某商品现货 S0 = 100，连续复利无风险利率 r = 4%，储存成本率 u = 2%，便利收益 y = 9%。1 年期理论期货价、租赁率与曲线形态分别为？',
    qEn: 'Spot commodity S0 = 100, continuous r = 4%, storage u = 2%, convenience yield y = 9%. Find 1-year futures price, lease rate, and curve shape.',
    optsZh: [
      'F0 ≈ 97.04，租赁率 7%，处于 Backwardation（现货升水）',
      'F0 ≈ 106.18，租赁率 -7%，处于 Contango（期货升水）',
      'F0 ≈ 97.04，租赁率 11%，处于 Contango（期货升水）',
      'F0 ≈ 103.05，租赁率 7%，处于 Backwardation（现货升水）',
    ],
    optsEn: [
      'F0 ≈ 97.04, lease rate 7%, Backwardation',
      'F0 ≈ 106.18, lease rate -7%, Contango',
      'F0 ≈ 97.04, lease rate 11%, Contango',
      'F0 ≈ 103.05, lease rate 7%, Backwardation',
    ],
    ans: 0,
    expZh:
      '正确选 A。F0 = 100 × exp((0.04 + 0.02 - 0.09) × 1) = 100 × exp(-0.03) ≈ 97.04；租赁率 Lease Rate = y - u = 9% - 2% = 7%；因 F0 < S0，远期曲线向下倾斜，呈 Backwardation。',
    expEn:
      'A is correct. F0 = 100 × exp(0.04 + 0.02 - 0.09) = 100 × exp(-0.03) ≈ 97.04; Lease Rate = y - u = 7%; since F0 < S0, the curve is in Backwardation.',
    trapNotesZh:
      '排雷：便利收益 y 在指数中取负号、储存成本 u 取正号；Lease Rate = y - u，不可相加写成 11%。',
    trapNotesEn:
      'Distractor traps: Convenience yield enters with a minus sign while storage enters with a plus sign; Lease Rate is y - u, not y + u.',
  },
  {
    id: 'q16',
    kpId: 'kp-m3-2',
    mod: 'm3',
    topicZh: '模块三 · 远期估值与国债 CTD',
    topicEn: 'M3 · Forward MTM & Treasury CTD',
    qZh: '关于远期合约存续期估值与国债期货最便宜可交割券（CTD）选择，以下哪项正确？',
    qEn: 'Which statement on intermediate forward valuation and Treasury futures CTD selection is correct?',
    optsZh: [
      '远期合约签订时的初始价值为 (F - K)·e^(-rT)，通常显著大于零',
      '空方拥有交割选择权，应选择“现券报价 - 期货结算价 × 转换因子 CF”最小的债券交割',
      '最小方差交叉套保比率 h* = ρ · (σ_F / σ_S)',
      '计算已签多头远期的存续期市值时，无需对 (F - K) 进行无风险折现',
    ],
    optsEn: [
      'At initiation, a forward contract usually carries a large positive value equal to (F - K)·e^(-rT)',
      'The short chooses the deliverable bond minimizing (Bond Quote - Settlement Price × CF)',
      'The minimum-variance cross-hedge ratio equals h* = ρ · (σ_F / σ_S)',
      'Intermediate valuation of an existing long forward does not discount (F - K)',
    ],
    ans: 1,
    expZh:
      '正确选 B。国债期货空头挑选交割成本（现券报价 - 期货结算价 × CF）最小的券种作为 CTD；远期签立时因 K = F0 故初始价值为 0，存续期估值须按剩余期限 T 折现；h* 应为 ρ · (σ_S / σ_F)。',
    expEn:
      'B is correct. Bond shorts select the CTD bond minimizing (Quote - Settlement × CF). Forwards have zero value at initiation (K = F0), require discounting over remaining T during life, and h* = ρ · (σ_S / σ_F).',
    trapNotesZh:
      '排雷：① C 把 σ_S 与 σ_F 分子分母颠倒；② D 忘记按剩余期限 e^(-rT) 折现；③ A 忽略初始签立时 K = F0。',
    trapNotesEn:
      'Distractor traps: (C) inverts σ_S / σ_F; (D) omits discounting; (A) forgets K equals F0 at inception.',
  },
  {
    id: 'q17',
    kpId: 'kp-m4-1',
    mod: 'm4',
    topicZh: '模块四 · 下界与提前行权',
    topicEn: 'M4 · Option Lower Bounds & Early Exercise',
    qZh: '无股息股票现价 S = 52，执行价 K = 50，剩余 1 年，连续无风险利率 r = 5%。欧式看涨期权的价格下界及美式看涨提前行权判断为？',
    qEn: 'For a non-dividend stock at S = 52, K = 50, T = 1, continuous r = 5%, find the European call lower bound and American call exercise rule.',
    optsZh: [
      '下界约 4.44；若股价涨至 70 应提前行权锁定 20 收益',
      '下界约 4.44；r ≥ 0 且无股息下美式看涨绝不应提前行权',
      '下界为 2.00；美式看涨必严格贵于欧式看涨',
      '下界约 2.00；红利增加会提高美式看跌提前行权概率',
    ],
    optsEn: [
      'Lower bound ≈ 4.44; exercise early if stock hits 70 to lock in 20',
      'Lower bound ≈ 4.44; with r ≥ 0 and no dividends, never exercise the American call early',
      'Lower bound = 2.00; American calls strictly exceed European calls in price',
      'Lower bound ≈ 2.00; higher dividends increase American put early exercise incentives',
    ],
    ans: 1,
    expZh:
      '正确选 B。欧式看涨下界 = max(52 - 50 × exp(-0.05 × 1), 0) ≈ 52 - 47.56 = 4.44。在 r ≥ 0 且无股息时，美式看涨提前行权会损失时间价值和 K 的利息，故永不提前行权，C_A = c_E。',
    expEn:
      'B is correct. European call lower bound = 52 - 50·exp(-0.05) ≈ 4.44. With r ≥ 0 and zero dividends, exercising an American call early sacrifices time value and interest on K, so C_A = c_E.',
    trapNotesZh:
      '排雷：选 C/D 用了未折现的内在价值 S - K = 2；选 D 还把“红利增加降低美式看跌提前行权”记反。',
    trapNotesEn:
      'Distractor traps: (C)/(D) forget to discount K when computing the lower bound; (D) reverses dividend impact on American puts.',
  },
  {
    id: 'q18',
    kpId: 'kp-m4-2',
    mod: 'm4',
    topicZh: '模块四 · 奇异期权与组合风险',
    topicEn: 'M4 · Exotics & Short Straddle',
    qZh: '关于奇异期权（Exotics）与跨式组合（Straddle），以下哪项陈述是正确的？',
    qEn: 'Which statement on exotic options and straddle strategies is accurate?',
    optsZh: [
      '固定执行价回望看涨期权（Lookback Call）比同参数普通欧式看涨期权更便宜',
      '敲入/敲出障碍期权（Barrier）通常比同参数普通欧式期权更便宜；篮子资产相关性升高会推高篮子期权价值',
      '篮子期权（Basket Option）中资产相关性越低，篮子期权价值越高',
      '卖出跨式组合（Short Straddle）在标的股价大幅下跌至零时产生无限亏损',
    ],
    optsEn: [
      'A fixed-strike lookback call is cheaper than a comparable vanilla European call',
      'Barrier options are typically cheaper than vanilla options, and higher asset correlation increases basket option value',
      'Lower correlation among basket constituents increases a basket option’s value',
      'A short straddle suffers unlimited loss when the underlying price drops toward zero',
    ],
    ans: 1,
    expZh:
      '正确选 B。障碍期权带有额外触发约束因而更便宜；篮子资产相关性越高，组合整体波动率越大，期权时间价值越高。固定行权价回望看涨按路径最高价结算故严格贵于普通看涨；卖跨式下行亏损封顶于 K（因股价最低跌到 0），上涨端亏损才无限。',
    expEn:
      'B is correct. Barriers add knock-in/out conditions and cost less than vanillas; higher correlation raises portfolio volatility and basket option value. Lookbacks cost more than vanillas, and short straddles have uncapped loss on the upside rather than downside.',
    trapNotesZh:
      '排雷：A 回望更贵而非更便宜；C 相关性越高波动越强；D 下行最低跌至 0，上行 S → ∞ 才无限亏。',
    trapNotesEn:
      'Distractor traps: (A) reverses lookback vs vanilla pricing; (C) reverses correlation effect; (D) mixes up downside floor (S=0) with unlimited upside risk.',
  },
  {
    id: 'q19',
    kpId: 'kp-m5-1',
    mod: 'm5',
    topicZh: '模块五 · 互换比较优势',
    topicEn: 'M5 · Swap Comparative Advantage',
    qZh: 'A 公司固定/浮动借款成本分别为 5.0% 和 SOFR+0.5%；B 公司分别为 6.8% 和 SOFR+1.3%。双方通过利率互换重配成本，总节省利差是多少？',
    qEn: 'Firm A borrows at 5.0% fixed or SOFR+0.5% floating; Firm B borrows at 6.8% fixed or SOFR+1.3% floating. What is the total comparative advantage gain?',
    optsZh: ['0.8%', '1.0%', '1.8%', '0.5%'],
    optsEn: ['0.8%', '1.0%', '1.8%', '0.5%'],
    ans: 1,
    expZh:
      '正确选 B（1.0%）。固息利差 = 6.8% - 5.0% = 1.8%，浮息利差 = 1.3% - 0.5% = 0.8%，总比较优势节省 = |1.8% - 0.8%| = 1.0%（100 bps）。',
    expEn:
      'B (1.0%) is correct. Fixed spread differential = 6.8% - 5.0% = 1.8%; floating spread differential = 1.3% - 0.5% = 0.8%. Total gain = |1.8% - 0.8%| = 1.0% (100 bps).',
    trapNotesZh:
      '排雷：切勿错将两项利差相加，也不要误拿单个利差（0.8% 或 1.8%）直接作答。',
    trapNotesEn:
      'Distractor traps: Subtract the two spread differentials rather than adding or picking one alone.',
  },
  {
    id: 'q20',
    kpId: 'kp-m5-1',
    mod: 'm5',
    topicZh: '模块五 · WAC / WAM 与 SPV',
    topicEn: 'M5 · WAC Weighting & SPV',
    qZh: '某 MBS 资产池仅有两笔房贷：贷款甲余额 300 万、票息 4.0%；贷款乙余额 100 万、票息 6.0%。该池的 WAC 是多少？SPV 核心法律作用是？',
    qEn: 'An MBS pool holds Loan 1 (3M balance, 4.0% coupon) and Loan 2 (1M balance, 6.0% coupon). Find WAC and the SPV’s core legal role.',
    optsZh: [
      'WAC = 5.0%；SPV 为银行表内提供信用担保',
      'WAC = 4.5%；SPV 通过真实出售实现与发起人的破产隔离',
      'WAC = 4.5%；SPV 确保所有级次 MBS 均无提前偿付风险',
      'WAC = 5.5%；SPV 允许发起人破产时随时抽回贷款本金',
    ],
    optsEn: [
      'WAC = 5.0%; SPV provides an on-balance-sheet bank guarantee',
      'WAC = 4.5%; SPV achieves bankruptcy remoteness from the originator via true sale',
      'WAC = 4.5%; SPV eliminates prepayment risk across all MBS tranches',
      'WAC = 5.5%; SPV lets the originator claw back loans upon bankruptcy',
    ],
    ans: 1,
    expZh:
      '正确选 B。WAC 必须按余额加权：(300 × 4.0% + 100 × 6.0%) / 400 = 4.5%；SPV 通过真实出售实现破产隔离（Bankruptcy Remoteness），使发起人破产时债权人无权追索资产池。',
    expEn:
      'B is correct. Balance-weighted WAC = (3×4.0% + 1×6.0%) / 4 = 4.5%. The SPV achieves bankruptcy remoteness through a legal true sale.',
    trapNotesZh:
      '排雷：选 A 用简单算术平均 (4%+6%)/2 = 5.0% 直接入坑；SPV 并不能消灭早偿风险（C 错）。',
    trapNotesEn:
      'Distractor traps: (A) uses invalid arithmetic mean (5.0%); (C) wrongly claims SPVs remove prepayment risk.',
  },
  {
    id: 'q21',
    kpId: 'kp-m5-2',
    mod: 'm5',
    topicZh: '模块五 · 保险比率与 Solvency II',
    topicEn: 'M5 · Insurance Ratios & Solvency II',
    qZh: '关于保险公司财务比率、长寿风险及 Solvency II 监管门槛，以下哪项表述正确？',
    qEn: 'Which statement on insurance ratios, longevity risk, and Solvency II capital tiers is accurate?',
    optsZh: [
      '若产险综合比率为 102%、投资收益率为 5%、无分红，则经营比率为 107%',
      '人均预期寿命超预期延长，通常推高终身寿险盈利并压低年金产品盈利',
      '保险公司资本跌破 SCR 但仍在 MCR 之上时，监管将立刻吊销其营业牌照',
      '人均寿命延长会同时降低终身寿险和年金产品的盈利能力',
    ],
    optsEn: [
      'With a 102% combined ratio, 5% investment yield, and zero dividends, the operating ratio is 107%',
      'Unexpectedly rising longevity generally boosts life insurance profits and hurts annuity profits',
      'Breaching SCR while remaining above MCR triggers immediate license revocation under Solvency II',
      'Higher longevity hurts profitability for both life insurance and annuity products',
    ],
    ans: 1,
    expZh:
      '正确选 B。活得越久，终身寿险多收保费且推迟赔付（盈利↑），年金则需发放更久养老金（盈利↓）。A 中经营比率 = 102% - 5% = 97%（盈利）；C 跌破 SCR 仅须交恢复计划，跌破 MCR 才强力干预/撤照。',
    expEn:
      'B is correct. Greater longevity delays death claims (helping life insurance) and extends annuity payouts (hurting annuities). In (A) operating ratio = 102% - 5% = 97%; in (C) breaching SCR triggers a recovery plan rather than immediate shutdown.',
    trapNotesZh:
      '排雷：A 把投资收益加反（应减去投资收益）；C 混淆 SCR 与 MCR 干预强度。',
    trapNotesEn:
      'Distractor traps: (A) adds investment yield instead of subtracting it; (C) confuses SCR recovery plans with MCR severe intervention.',
  },
  {
    id: 'q22',
    kpId: 'kp-m6-1',
    mod: 'm6',
    topicZh: '模块六 · CCP 瀑布顺序',
    topicEn: 'M6 · CCP Waterfall Sequence',
    qZh: '当某清算会员违约且损失超过其自身缴纳资金时，以下哪个资金池在 CCP 违约瀑布中最先被用于共同分摊（Mutualization）？',
    qEn: 'When a clearing member defaults beyond its own posted resources, which pool is tapped FIRST for loss mutualization?',
    optsZh: [
      '违约会员的日常变动保证金（VM）余额池',
      '非违约守约会员缴纳的违约基金（Non-Defaulting Members DF）',
      'CCP 股东无限追索的政府财政救助资金',
      '非违约守约会员的客户初始保证金（Non-Defaulting Client IM）',
    ],
    optsEn: [
      'The defaulting member’s daily Variation Margin (VM) settlement pool',
      'Non-defaulting members’ Default Fund (DF) contributions',
      'Taxpayer sovereign bailout funds guaranteed by the treasury',
      'Non-defaulting members’ segregated client Initial Margin (IM)',
    ],
    ans: 1,
    expZh:
      '正确选 B。耗尽违约会员自身的 IM 与 DF（及 CCP 风险自留资本 SITG）后，接下来最先被用于损失共担的正是守约会员的违约基金（DF）；守约客户 IM 受到严格隔离保护，VM 不属瀑布资金池，更无政府财政兜底。',
    expEn:
      'B is correct. After exhausting the defaulter’s IM and DF (and CCP skin-in-the-game), mutualization taps non-defaulting members’ DF. Client IM of survivors is segregated and protected; VM and bailouts are excluded.',
    trapNotesZh:
      '排雷：守约方的初始保证金（D）绝不能拿去替违约方填坑（Defaulter-pays + DF mutualization 原则）。',
    trapNotesEn:
      'Distractor traps: Non-defaulting client IM (D) is strictly segregated and never mutualized to cover another member’s default.',
  },
  {
    id: 'q23',
    kpId: 'kp-m6-1',
    mod: 'm6',
    topicZh: '模块六 · CCP 五大自身风险',
    topicEn: 'M6 · CCP Procyclicality & Risks',
    qZh: '市场暴跌与波动率飙升时，CCP 同步大幅上调全市场初始保证金比例，最容易引发下列哪种自我强化的系统性风险？',
    qEn: 'When a CCP sharply raises initial margin across the market during a sell-off, which self-reinforcing risk is triggered?',
    optsZh: [
      '保证金顺周期性（Margin Procyclicality）导致的流动性抽干与踩踏抛售',
      '保证金逆周期平滑缓冲（Countercyclical Cushioning）',
      '期货价格与现货价格立即永久脱钩',
      '所有场外衍生品自动转为免保证金交易',
    ],
    optsEn: [
      'Margin procyclicality draining market liquidity and triggering fire-sale spirals',
      'Countercyclical margin smoothing that stabilizes volatility',
      'Permanent decoupling of futures and spot convergence',
      'Automatic conversion of all OTC trades into zero-margin contracts',
    ],
    ans: 0,
    expZh:
      '正确选 A。当市场已经极度承压时，基于短期波动率的 VaR 模型迫使 CCP 骤然大幅提高 IM，会员被迫抛售资产筹措现金，形成“跌价 → 提保 → 抛售 → 再跌”的顺周期流动性踩踏（Procyclicality）。',
    expEn:
      'A is correct. Volatility-sensitive IM models hike margin requirements right when liquidity is scarcest, forcing members into fire sales that further depress prices—a classic margin procyclicality spiral.',
    trapNotesZh:
      '排雷：B 把“顺周期”和监管提倡的“逆周期平滑”写反；另外还需同步牢记危机时期违约头寸拍卖失败（Stressed Auction Failure）。',
    trapNotesEn:
      'Distractor traps: (B) confuses procyclical amplification with countercyclical buffers.',
  },
  {
    id: 'q24',
    kpId: 'kp-m6-2',
    mod: 'm6',
    topicZh: '模块六 · LME 逼空案与我国法治',
    topicEn: 'M6 · LME Safeguards & Netting Law',
    qZh: '结合 2022 年 LME 镍逼空案三层防范及我国《期货和衍生品法》，以下哪项制度设计最能防范重演此类流动性危机？',
    qEn: 'Based on the 2022 LME nickel squeeze safeguards and China’s Futures and Derivatives Law, which measure best prevents a repeat crisis?',
    optsZh: [
      '允许企业用非标高冰镍无限充当电解镍交割品且无需监管披露 OTC 头寸',
      '建立含场外关联头寸的穿透式持仓限额 + 交割品级匹配审查 + 《期货和衍生品法》终止净额结算保障',
      '取消所有涨跌停板与异常交易熔断机制以提高逼空效率',
      '禁止一切工业企业使用期货和远期工具进行原材料套期保值',
    ],
    optsEn: [
      'Allow non-standard nickel matte for cathode delivery with zero OTC reporting',
      'Combine OTC look-through position limits, delivery-grade matching, and statutory Close-out Netting protection',
      'Remove all price limits and circuit breakers to accelerate short squeezes',
      'Ban all industrial firms from hedging raw materials with futures or forwards',
    ],
    ans: 1,
    expZh:
      '正确选 B。防范极端逼空需要交易所打通 OTC 穿透限额与交割品级匹配、企业做好交割品与流动性备付、监管推进 TR 披露；同时《期货和衍生品法》确认终止净额结算（Close-out Netting），防范破产挑拣履行放大信用与流动性冲击。',
    expEn:
      'B is correct. Preventing squeezes requires OTC look-through limits, delivery-grade alignment, stress liquidity buffers, and TR oversight, complemented by statutory Close-out Netting under China’s Futures and Derivatives Law.',
    trapNotesZh:
      '排雷：A 直接放大交割错配与隐性空头风险；C 拆除熔断护栏；D 因噎废食否定正常套期保值功能。',
    trapNotesEn:
      'Distractor traps: (A) worsens mismatch and opacity; (C) removes circuit breakers; (D) eliminates legitimate industrial hedging.',
  },
];
