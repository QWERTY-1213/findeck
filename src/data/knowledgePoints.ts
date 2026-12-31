import type { KnowledgePoint } from './types';

export const KNOWLEDGE_POINTS: readonly KnowledgePoint[] = [
  {
    id: 'kp-m1-1',
    mod: 'm1',
    modLabelZh: '模块一 · 市场与机构',
    modLabelEn: 'M1 · Markets & Clearing',
    anchor: 'M1-1 · Exchange vs OTC',
    titleZh: '交易所市场 vs 场外（OTC）市场与清算架构',
    titleEn: 'Exchange-Traded vs Over-the-Counter (OTC) Markets & Netting',
    essenceZh:
      '交易所依靠标准化合约与中央对手方（CCP）多边净额轧差把信用风险压至极低；场外市场（OTC）则在定制灵活性与总体名义本金规模上占优，但双边 OTC 面临最突出的对手方信用风险。',
    essenceEn:
      'Exchanges compress credit risk via standardized contracts and CCP multilateral netting, whereas OTC markets dominate in notional volume and customization while bearing acute bilateral counterparty risk.',
    headersZh: ['对比维度', '交易所市场 (Exchange)', '场外市场 (OTC)'],
    headersEn: ['Dimension', 'Exchange Market', 'OTC Market'],
    rows: [
      {
        zh: ['合约与规模', '高度标准化，透明度与二级流动性高', '条款可定制奇异结构；OTC 期权总体名义规模大于场内'],
        en: ['Contract & Size', 'Standardized contracts with high transparency & liquidity', 'Tailored payoffs; larger aggregate notional in OTC options'],
      },
      {
        zh: ['清算与轧差', 'CCP 集中清算 + 多边净额结算（Multilateral Netting）', '传统双边清算为主（G20 后标准品强制转入 CCP）'],
        en: ['Clearing & Netting', 'CCP central clearing + multilateral netting', 'Historically bilateral clearing (standardized OTC moved to CCP post-2009)'],
      },
      {
        zh: ['核心风险', '逐日盯市与保证金隔离，违约信用风险极低', '双边对手方信用风险（Counterparty Credit Risk）最突出'],
        en: ['Primary Risk', 'Very low credit risk due to daily MTM & margining', 'Bilateral counterparty credit risk is the primary exposure'],
      },
      {
        zh: ['原生产品分布', '股指期货、商品期货、场内标准期权', '远期（Forward）、利率/货币互换（Swap）、奇异期权'],
        en: ['Native Products', 'Index futures, commodity futures, listed options', 'Forwards, IRS/currency swaps, exotic & bespoke options'],
      },
    ],
    formula: '多边净额效应：Exposure_CCP = |Σ Net Positions against CCP| << Σ |Gross Bilateral Exposures|',
    formulaEn: 'Multilateral Netting: Exposure_CCP = |Σ Net Positions against CCP| << Σ |Gross Bilateral Exposures|',
    pitfallZh:
      '高频考坑：① 若选项称“多边净额结算与集中头寸轧差是双边 OTC 市场的典型特征”，直接判错——这属于 CCP/交易所特征；② OTC 市场并非“规模小于场内”，恰恰相反，OTC 衍生品与 OTC 期权名义总规模远超场内。',
    pitfallEn:
      'Exam trap: Multilateral netting belongs to CCPs/exchanges, never bilateral OTC; OTC markets hold larger aggregate notional value than listed exchanges.',
  },
  {
    id: 'kp-m1-2',
    mod: 'm1',
    modLabelZh: '模块一 · 银行与基金',
    modLabelEn: 'M1 · Banking & Funds',
    anchor: 'M1-2 · Banks, Funds & 2-and-20',
    titleZh: '存款保险道德风险、全能银行隔离墙、公募基金与对冲基金费率',
    titleEn: 'Deposit Insurance Moral Hazard, Chinese Wall, Fund Types & 2-and-20 HWM',
    essenceZh:
      '存款保险防挤兑却削弱储户监督从而诱发银行道德风险；全能银行须严守信息隔离墙防 MNPI 泄露；基金按申赎与交易结构分开放式与封闭式，对冲基金则通过 2-and-20、门槛收益与高水位线对齐激励。',
    essenceEn:
      'Deposit insurance curbs runs yet breeds bank moral hazard; universal banks guard MNPI behind Chinese Walls; funds differ in NAV liquidity vs closed-end discounts, and hedge funds align incentives via 2-and-20, hurdles, and HWM.',
    headersZh: ['机构 / 机制', '核心运行逻辑', '考场高频辨析'],
    headersEn: ['Institution / Rule', 'Core Mechanics', 'Key Exam Distinction'],
    rows: [
      {
        zh: ['存款保险与道德风险', '储户存款受保后放松对银行资产质量监督，弱资本银行倾向冒高险（赚归股东、亏归保险基金）', '投行不吸收普通公众活期存款；商业银行才受存款保险与准备金约束'],
        en: ['Deposit Insurance', 'Insured depositors reduce monitoring; undercapitalized banks take excess risk (Moral Hazard)', 'Investment banks do not take retail demand deposits'],
      },
      {
        zh: ['全能银行隔离墙', '投行承销并购掌握重要非公开信息（MNPI），需用 Chinese Wall 隔离交易与研究部门', '头号内部冲突：投行部跨墙向商行/自营部门索取或泄露 MNPI'],
        en: ['Chinese Wall / MNPI', 'Information barrier separating IB advisory/lending from trading & research', 'Top conflict: leaking or soliciting Material Non-Public Information (MNPI)'],
      },
      {
        zh: ['开放式 vs 封闭式基金', '开放式按日末 NAV 申购赎回；封闭式份额固定、在二级市场交易', '开放式面临赎回流动性压力；封闭式市价常相对 NAV 出现折价或溢价'],
        en: ['Open vs Closed Funds', 'Open-end trades at daily NAV; closed-end has fixed shares traded on exchange', 'Open-end faces redemption liquidity risk; closed-end often trades at discount/premium to NAV'],
      },
      {
        zh: ['并购套利与 2-and-20', '换股并购套利：做多被收购方（Target）+ 按换股比例做空收购方（Acquirer）', '硬门槛只对超出部分提成；软门槛达标后对全额收益提成；HWM 未填平前不收激励费'],
        en: ['Merger Arb & 2-and-20', 'Stock-for-stock merger arb: Long Target + Short Acquirer in exchange ratio', 'Hard hurdle taxes excess above h; soft hurdle taxes full gain once h is cleared; HWM blocks fees until losses recover'],
      },
    ],
    formula:
      'Hard Hurdle: Incentive = 20% × max(Gain_above_HWM - h, 0)\nSoft Hurdle: Incentive = (Gain_above_HWM > h) ? 20% × Gain_above_HWM : 0\n亏损年度：Management Fee = 2% 照收，Incentive Fee = 0 → Net = Gross - 2%',
    formulaEn:
      'Hard Hurdle: Incentive = 20% × max(Gain_above_HWM - h, 0)\nSoft Hurdle: Incentive = (Gain_above_HWM > h) ? 20% × Gain_above_HWM : 0\nLoss Year: Management Fee = 2% still charged, Incentive Fee = 0 → Net = Gross - 2%',
    pitfallZh:
      '高频考坑：① 亏损年份不能收负激励费，且 2% 管理费仍照收（毛收益 -5% 时净收益为 -7%）；② 并购套利若在收购消息后反向做空 Target、做多 Acquirer，会承受交易破裂与价差倒挂双杀；③ 封闭式基金价格不会“永久等于 NAV”。',
    pitfallEn:
      'Exam trap: In a down year (-5% gross), management fee (2%) is still charged so net return is -7% with zero incentive fee; never short the target in standard merger arbitrage.',
  },
  {
    id: 'kp-m2-1',
    mod: 'm2',
    modLabelZh: '模块二 · 保证金与持仓量',
    modLabelEn: 'M2 · Margin & Open Interest',
    anchor: 'M2-1 · IM / MM / VM & OI',
    titleZh: '保证金三防线（IM / MM / VM）与未平仓量（ΔOI）核算',
    titleEn: 'IM / MM / VM Margin Mechanics & Open Interest (ΔOI) Accounting',
    essenceZh:
      '期货实现近零违约率的关键在于“初始保证金（IM）吸收潜在波动 + 变动保证金（VM）每日盯市清账 + 维持保证金（MM）阈值预警”；未平仓量只随双方同时开立新仓而净增。',
    essenceEn:
      'Futures achieve near-zero defaults via Initial Margin (volatility buffer), daily Variation Margin (MTM settlement), and Maintenance Margin triggers; Open Interest rises only when both sides open new contracts.',
    headersZh: ['机制要素', '精确定义与计算规则', '关键边界与误区'],
    headersEn: ['Component', 'Exact Rule & Formula', 'Boundary & Trap'],
    rows: [
      {
        zh: ['初始保证金 (IM)', '开仓缴纳，按标的日波动率与置信区间定标，防极端隔夜跳空', '客户向经纪商/结算会员缴纳，跌破 MM 后须补足回 IM'],
        en: ['Initial Margin (IM)', 'Posted at initiation, calibrated to volatility to buffer adverse moves', 'Margin call replenishes account equity all the way back to IM'],
      },
      {
        zh: ['维持保证金 (MM)', '账户权益最低维持线（通常约 IM 的 70%~80%）', '一旦 Equity < MM 即刻触发 Margin Call，无需等到权益跌成负数'],
        en: ['Maintenance Margin (MM)', 'Minimum equity threshold (typically ~70%–80% of IM)', 'Call triggers as soon as Equity < MM, long before equity turns negative'],
      },
      {
        zh: ['变动保证金 (VM)', '每日结算价盯市（MTM）后，亏损方每日划转给盈利方的现金流', '属日常结算流转，不计入 CCP 常规预缴违约损失瀑布层级'],
        en: ['Variation Margin (VM)', 'Daily MTM cash transfer from losing to winning positions', 'Daily settlement flow; NOT part of the pre-funded CCP default waterfall'],
      },
      {
        zh: ['未平仓量 (OI)', '市场上尚未平仓对冲的净有效合约总数（单边统计）', '买新开+卖新开→OI+1；一开一平→OI不变；双平仓→OI-1'],
        en: ['Open Interest (OI)', 'Total outstanding contracts not yet closed or delivered', 'New long + new short -> +1; one open + one close -> 0; both close -> -1'],
      },
    ],
    formula:
      'Margin Call Condition: Equity < MM  ⇒  Top-up = IM - Equity (replenish back to IM)\nΔOI = Long_Open - Short_Close = Short_Open - Long_Close',
    pitfallZh:
      '高频考坑：① 跌破 MM 后只补到 MM 是头号计算失误，必须补回 IM；② 交易日内即便权益高于 IM，日常也不自动强退超额，但跌破 MM 必须隔日开盘前补足；③ ΔOI 切勿把成交量（Volume）与持仓变化混为一谈。',
    pitfallEn:
      'Exam trap: Topping up only to MM instead of replenishing back to IM is the #1 margin error; VM is daily settlement and never sits inside the CCP pre-funded default waterfall.',
  },
  {
    id: 'kp-m2-2',
    mod: 'm2',
    modLabelZh: '模块二 · 指令与监管改革',
    modLabelEn: 'M2 · Order Types & G20',
    anchor: 'M2-2 · Orders & G20 Pillars',
    titleZh: '四大交易指令对比与 2009 年 G20 匹兹堡 OTC 改革三支柱',
    titleEn: 'Four Order Types (Stop-Loss vs MIT vs Limit) & 2009 G20 OTC Pillars',
    essenceZh:
      '委托指令在“成交确定性”与“价格底线控制”之间权衡；2009 年 G20 匹兹堡峰会将场内风控基础设施移植到标准化 OTC 衍生品，但绝不提供政府财政兜底。',
    essenceEn:
      'Order types trade execution certainty against price control; the 2009 G20 Pittsburgh agenda ported exchange-grade clearing and transparency to standardized OTC derivatives without government guarantees.',
    headersZh: ['指令 / 改革支柱', '触发方向与核心机制', '考场排雷点'],
    headersEn: ['Order / Pillar', 'Trigger Direction & Mechanism', 'Exam Pitfall'],
    rows: [
      {
        zh: ['市价单 / 限价单', 'Market 立即最优成交；Limit 锁定最高买价/最低卖价', '限价单锁死价格底线但不保证一定成交'],
        en: ['Market vs Limit', 'Market fills immediately at best price; Limit caps buy / floors sell price', 'Limit order guarantees price if filled, NOT execution certainty'],
      },
      {
        zh: ['止损单 (Stop-loss)', '价格向【不利方向】触及止损价时转为市价单截断亏损', '跳空缺口下成交价可能劣于止损触发价'],
        en: ['Stop-Loss Order', 'Triggered when price moves in an ADVERSE direction, then becomes market order', 'Execution price can slip beyond the stop level during price gaps'],
      },
      {
        zh: ['触及市价单 (MIT)', '价格向【有利方向】触及目标价时转为市价单（用于逢低买/逢高卖）', '与 Stop-loss 均转为市价单，但触发价格方向完全相反'],
        en: ['Market-if-Touched (MIT)', 'Triggered when price reaches a FAVORABLE target, then becomes market order', 'Opposite trigger direction to stop-loss; both execute as market orders'],
      },
      {
        zh: ['G20 匹兹堡三支柱', '①标准化 OTC 强制进 CCP 集中清算；②上电子平台交易；③向交易数据库（TR）报送', '绝无“政府财政部门提供违约担保”这一条，出现即排除'],
        en: ['2009 G20 3 Pillars', '(1) Mandatory CCP clearing for standardized OTC; (2) Electronic trading platforms; (3) Trade Repository reporting', 'Zero government fiscal bailout or sovereign credit guarantee'],
      },
    ],
    formula:
      'Buy Limit <= P_limit  |  Buy Stop >= P_stop (adverse)  |  Buy MIT <= P_mit (favorable)\nG20 Pillars = CCP Clearing + Electronic Platforms + Trade Repositories (TR)',
    pitfallZh:
      '高频考坑：① 止损单与 MIT 最爱考方向互换；② G20 改革选项只要出现“中央银行或财政部对 OTC 合约提供违约财政担保”或“消灭一切双边非清产品”，立刻排除。',
    pitfallEn:
      'Exam trap: Do not swap Stop-loss (adverse trigger) and MIT (favorable trigger); G20 pillars exclude any government fiscal guarantee.',
  },
  {
    id: 'kp-m3-1',
    mod: 'm3',
    modLabelZh: '模块三 · 无套利定价与曲线',
    modLabelEn: 'M3 · Carry, IRP & Curve',
    anchor: 'M3-1 · Cost-of-Carry / IRP / Curve',
    titleZh: '持有成本无套利定价、外汇利率平价（IRP）与期限结构形态',
    titleEn: 'No-Arbitrage Cost-of-Carry, FX IRP & Contango vs Backwardation',
    essenceZh:
      '远期和期货价格并不反映市场对未来现货的预期涨跌，而是被“现货融资持有成本”锁在无套利走廊中（无需投资者风险厌恶假设）；大宗商品便利收益与储存成本的相对大小决定曲线呈 Contango 还是 Backwardation。',
    essenceEn:
      'Forward prices are locked by no-arbitrage replication costs rather than expected spot drift or risk aversion; the balance of storage cost u and convenience yield y drives Contango vs Backwardation.',
    headersZh: ['定价模型', '连续复利 / 年复利公式', '套利方向与曲线含义'],
    headersEn: ['Model', 'Continuous / Annual Formula', 'Arbitrage & Curve Signal'],
    rows: [
      {
        zh: ['金融资产 / 股指', 'F0 = S0 · exp((r - q) · T) ｜ 已知离散红利：F0 = (S0 - I) · exp(r · T)', 'F_mkt > F0 → 正向套利（卖期货、借钱买现货持有交割）'],
        en: ['Financial / Index', 'F0 = S0 · exp((r - q) · T) | Discrete dividend: (S0 - I) · exp(r · T)', 'F_mkt > F0 -> Cash-and-Carry (short futures, borrow cash, buy spot)'],
      },
      {
        zh: ['消费性商品 & 租赁率', 'F0 = S0 · exp((r + u - y) · T) ｜ Lease Rate = y - u', 'F_mkt < F0 → 反向套利（买期货、借现货卖出并放贷收益）；受现货借贷与便利收益限制'],
        en: ['Commodity & Lease Rate', 'F0 = S0 · exp((r + u - y) · T) | Lease Rate = y - u', 'F_mkt < F0 -> Reverse Cash-and-Carry (subject to spot shorting/inventory limits)'],
      },
      {
        zh: ['外汇利率平价 IRP', '年复利：F = S · (1 + r_q)^T / (1 + r_b)^T；连续：S · exp((r_q - r_b)T)', 'Base/Quote 报价：左币基准利率放分母，右币标价利率放分子；高利率货币远期贴水'],
        en: ['FX IRP (Base/Quote)', 'Annual: S · (1+r_q)^T / (1+r_b)^T; Continuous: S · exp((r_q - r_b)T)', 'Quote rate on numerator, base rate on denominator; higher-rate currency trades at forward discount'],
      },
      {
        zh: ['Contango vs Backwardation', 'F(T) 随到期日向上倾斜为 Contango；向下倾斜为 Backwardation', '库存足、y 低（r+u > y）呈 Contango；库存紧怕断供、y 高呈 Backwardation'],
        en: ['Contango vs Backwardation', 'Upward-sloping F(T) is Contango; downward-sloping F(T) is Backwardation', 'Contango when y is low (r+u > y); Backwardation when tight supply elevates y'],
      },
    ],
    formula:
      'Commodity: F0 = S0 · exp((r + u - y)T)    |    Lease Rate = y - u\nFX IRP (EUR/USD): F = S · (1 + r_USD)^T / (1 + r_EUR)^T',
    pitfallZh:
      '高频考坑：① 审题先圈连续复利 exp(rT) 还是年复利 (1+r)^T；② EUR/USD 中 EUR 是基准币放分母，USD 放分子；③ 投资性资产与消费性商品核心差异在于便利收益 y 不可被套利者直接折现，故反向套利往往仅给出价格上界。',
    pitfallEn:
      'Exam trap: Check continuous vs annual compounding; in EUR/USD put r_EUR in denominator and r_USD in numerator; commodity convenience yield y belongs only to physical inventory holders.',
    diagram: 'term-structure',
  },
  {
    id: 'kp-m3-2',
    mod: 'm3',
    modLabelZh: '模块三 · 估值与对冲实操',
    modLabelEn: 'M3 · Valuation & Hedging',
    anchor: 'M3-2 · Valuation / Beta / CTD',
    titleZh: '远期中间估值、股指调 Beta、最小方差交叉套保与国债 CTD',
    titleEn: 'Intermediate Forward Valuation, Beta Adjustment, Cross-Hedge & Treasury CTD',
    essenceZh:
      '已签订的远期合约在存续期内的价值等于“新远期价与锁定交割价之差的现值”；对冲组合风险既可调节股指 Beta，也可通过相关系数与波动率比值最小化基差方差，国债空头则挑选交割成本最小的 CTD 券。',
    essenceEn:
      'An existing forward is valued as the discounted spread between current forward price and locked delivery price K; equity hedging scales by beta difference while cross-hedging minimizes basis variance and bond shorts deliver the CTD.',
    headersZh: ['实务场景', '核心公式', '方向与细节控制'],
    headersEn: ['Application', 'Core Formula', 'Direction & Precision'],
    rows: [
      {
        zh: ['远期存续期估值', 'V_long = (F - K) · exp(-rT) = S0 · exp(-qT) - K · exp(-rT)', 'T 为剩余到期年限；结果需乘合约名义数量 Q；空头估值加负号'],
        en: ['Forward MTM Value', 'V_long = (F - K) · exp(-rT) = S0 · exp(-qT) - K · exp(-rT)', 'Use remaining tenor T and multiply by contract units Q; short value is -V_long'],
      },
      {
        zh: ['股指期货调 Beta', 'N* = (β* - β) · V_A / (F · M)', 'β* < β 时 N* 为负（卖出期货降 Beta）；分母切勿漏乘合约乘数 M'],
        en: ['Index Beta Hedge', 'N* = (β* - β) · V_A / (F · M)', 'Negative N* means short futures to cut beta; always include multiplier M'],
      },
      {
        zh: ['最小方差交叉套保', 'h* = ρ · (σ_S / σ_F) ｜ N* = h* · (Q_A / Q_F)', '套保有效性 R² = ρ²；若 ρ < 1 或期限错配则存在基差风险（Basis Risk）'],
        en: ['Min-Variance Cross-Hedge', 'h* = ρ · (σ_S / σ_F) | N* = h* · (Q_A / Q_F)', 'Hedge effectiveness R² = ρ²; imperfect correlation creates basis risk'],
      },
      {
        zh: ['国债最便宜可交割券 CTD', '交割成本 = 现券报价 - 期货结算价 × 转换因子 CF', '空方拥有交割选择权，挑选成本最小（或隐含回购利率最高）的券种'],
        en: ['Treasury CTD Selection', 'Delivery Cost = Bond Quote - Futures Settlement × Conversion Factor (CF)', 'Short holds delivery option and picks the bond with lowest delivery cost'],
      },
    ],
    formula:
      'V_long = (F - K) · exp(-rT)\nN* = (β* - β) · V_A / (F · M)    |    h* = ρ · (σ_S / σ_F)\nCTD Cost = Bond_Quote - Settlement_Price × CF',
    pitfallZh:
      '高频考坑：① 算股指调整手数时，题目问“降到 β*=0.7”却用 β*=0（完全套保）算会直接选错干扰项；② 计算远期中间价值忘记用剩余期限 T 折现；③ CTD 成本是“现券报价减去期货乘 CF”，不是反过来减。',
    pitfallEn:
      'Exam trap: Distinguish target beta reduction (β* = 0.7) from full hedge (β* = 0); always discount forward value over remaining T; CTD cost is Bond Quote minus Settlement × CF.',
  },
  {
    id: 'kp-m4-1',
    mod: 'm4',
    modLabelZh: '模块四 · 期权边界与平价',
    modLabelEn: 'M4 · Bounds & Parity',
    anchor: 'M4-1 · Factors / Bounds / Parity',
    titleZh: '期权六因素与例外、价格下界、提前行权规则与 Put-Call 平价套利',
    titleEn: 'Six Option Factors, Lower Bounds, Early Exercise Rules & Put-Call Parity',
    essenceZh:
      '期权单边买方权利带来凸性下界：无股息美式看涨在非负利率下时间价值永不为负，绝不该提前行权；Put-Call Parity 用两条重合的到期折线锁死同参数欧式看涨与看跌的无套利价差。',
    essenceEn:
      'Option asymmetry imposes strict present-value lower bounds: non-dividend American calls never exercise early when r >= 0, and Put-Call Parity locks European call-put spreads via identical terminal payoffs.',
    headersZh: ['模块', '核心定理与公式', '反例与边界条件'],
    headersEn: ['Topic', 'Theorem & Formula', 'Exceptions & Boundaries'],
    rows: [
      {
        zh: ['六大定价因素', 'σ↑、T↑ → Call↑ Put↑；S↑、r↑ → Call↑ Put↓；K↑、D↑ → Call↓ Put↑', '高利率下深度实值欧式 Put 延长期限 T 可能因折现缩水而价值微降'],
        en: ['Six Option Factors', 'σ↑, T↑ -> Call↑ Put↑; S↑, r↑ -> Call↑ Put↓; K↑, D↑ -> Call↓ Put↑', 'Deep ITM European put can occasionally fall as T rises under high r'],
      },
      {
        zh: ['欧式价格下界', 'c_E >= max(S·e^(-qT) - K·e^(-rT), 0) ｜ p_E >= max(K·e^(-rT) - S·e^(-qT), 0)', '期权价低于下界即可买期权 + 对冲现货/债券无风险套利'],
        en: ['European Lower Bounds', 'c_E >= max(S·e^(-qT) - K·e^(-rT), 0) | p_E >= max(K·e^(-rT) - S·e^(-qT), 0)', 'Violating lower bound triggers immediate cash-and-spot arbitrage'],
      },
      {
        zh: ['美式提前行权规则', 'r >= 0 且无股息时，美式看涨 C_A = c_E（不应提前行权）', '股息 D↑ 会压低除息后股价，使看跌持有人更愿等除息，反而降低美式看跌提前行权率'],
        en: ['American Early Exercise', 'With r >= 0 and zero dividends, C_A = c_E (never exercise American call early)', 'Higher dividends make waiting past ex-div attractive, reducing American put early exercise'],
      },
      {
        zh: ['Put-Call Parity', 'c + K·e^(-rT) = p + S·e^(-qT)（无股息时 q = 0）', '仅适用于同标的、同 K、同 T 的欧式期权；美式期权为不等式走廊'],
        en: ['Put-Call Parity', 'c + K·e^(-rT) = p + S·e^(-qT) (q = 0 if no dividends)', 'Holds as equality strictly for European options; American options obey inequality bounds'],
      },
    ],
    formula:
      'Parity: c + K·exp(-rT) = p + S·exp(-qT)\n若 LHS > RHS（左边贵）：卖 Call + 借入 K·exp(-rT) + 买 Put + 买入 S·exp(-qT) 份额现货，零风险锁利 LHS - RHS',
    formulaEn:
      'Parity: c + K·exp(-rT) = p + S·exp(-qT)\nIf LHS > RHS (Left Overpriced): Sell Call + Borrow K·exp(-rT) + Buy Put + Buy S·exp(-qT) shares → Riskless Profit = LHS - RHS',
    pitfallZh:
      '高频考坑：① BSM 与 Put-Call Parity 均采用风险中性定价，完全不需要“股票预期收益率 μ”；② 记住“红利增加反而降低美式看跌提前行权意愿”；③ 构造平价套利永远坚持“卖贵买便宜”。',
    pitfallEn:
      'Exam trap: Risk-neutral pricing excludes expected stock return μ; higher dividends decrease American put early exercise incentives; always sell the overpriced side of Put-Call Parity.',
  },
  {
    id: 'kp-m4-2',
    mod: 'm4',
    modLabelZh: '模块四 · 希腊值与奇异期权',
    modLabelEn: 'M4 · Greeks & Exotics',
    anchor: 'M4-2 · Greeks / Straddle / Exotics',
    titleZh: '希腊字母（Delta / Gamma / Vega / Theta / Rho）、卖跨式与奇异期权',
    titleEn: 'Option Greeks, Knock-Out Negative Vega, Short Straddle & Exotic Options',
    essenceZh:
      'Delta 刻画价格一阶斜率、Gamma 度量曲率加速、Vega 反映波动率敏感度、Theta 衡量时间流逝；普通多头期权 Vega 恒正，但敲出障碍期权临近障碍位时可出现负 Vega，而卖出跨式组合则在标的暴涨端面对无限亏损。',
    essenceEn:
      'Delta measures slope, Gamma convexity, Vega volatility sensitivity, and Theta time decay; knock-out barriers can exhibit negative Vega near the barrier, while short straddles face uncapped upside loss.',
    headersZh: ['维度 / 产品', '核心特征与数量直觉', '特殊边界与风险'],
    headersEn: ['Greek / Exotic', 'Core Intuition', 'Special Boundary & Risk'],
    rows: [
      {
        zh: ['Delta 与 Gamma', 'Delta ∈ [0,1]（Call）或 [-1,0]（Put）；ATM Call Δ≈+0.5，Short ATM Call Δ≈-0.5；Gamma 多头恒正', '临近到期且 S ≈ K 时，ATM 期权 Gamma 急剧飙升，Delta 剧烈跳变'],
        en: ['Delta & Gamma', 'Call Δ ∈ [0,1], Put Δ ∈ [-1,0]; Short ATM Call Δ ≈ -0.5; long options have Gamma > 0', 'ATM Gamma spikes sharply as expiration approaches, destabilizing delta hedges'],
      },
      {
        zh: ['Vega / Theta / Rho', '普通多头 Vega > 0、Theta 通常 < 0；Call Rho > 0、Put Rho < 0', '敲出障碍期权（Knock-out）临近障碍线时 σ↑ 反增被敲出作废概率 → 可出现负 Vega'],
        en: ['Vega / Theta / Rho', 'Vanilla long Vega > 0, Theta typically < 0; Call Rho > 0, Put Rho < 0', 'Knock-out barrier options near the trigger can show NEGATIVE Vega as σ↑ raises knock-out odds'],
      },
      {
        zh: ['跨式组合 (Straddle)', 'Long Straddle = 买同 K 同 T 的 Call + Put，赌大幅双向波动', 'Short Straddle 最大盈利封顶（期权费之和），下跌亏损有限（至 S=0），上涨亏损无上限'],
        en: ['Straddle Payoffs', 'Long Straddle (long Call + long Put at same K, T) profits from large moves either way', 'Short Straddle has capped profit (premiums) and UNLIMITED upside loss as S -> ∞'],
      },
      {
        zh: ['奇异期权 (Exotics)', '回望期权（Lookback）按路径最值结算；障碍期权（Barrier）带触发失效/生效条件；篮子期权跟踪多资产组合', '固定执行价回望看涨严格贵于普通看涨；障碍期权比普通期权更便宜；篮子资产相关性 ρ↑ → 篮子期权价值↑'],
        en: ['Exotic Options', 'Lookback depends on path extrema; Barrier activates/extinguishes at H; Basket depends on portfolio', 'Lookback Call > Vanilla Call; Barrier < Vanilla; higher asset correlation ρ increases Basket option value'],
      },
    ],
    formula:
      'BSM Call = S·e^(-qT)·Φ(d1) - K·e^(-rT)·Φ(d2)\nPut-Call Delta Link: Δ_call - Δ_put = e^(-qT)  (无股息时 Δ_call - Δ_put = 1)',
    formulaEn:
      'BSM Call = S·e^(-qT)·Φ(d1) - K·e^(-rT)·Φ(d2)\nPut-Call Delta Link: Δ_call - Δ_put = e^(-qT)  (When q = 0: Δ_call - Δ_put = 1)',
    pitfallZh:
      '高频考坑：① 若选项说“所有期权多头 Vega 永远为正”，立刻想到敲出障碍期权（Knock-out）的负 Vega 反例；② Short Straddle 盈利封顶、上行亏损无限；③ 篮子资产相关性上升放大组合波动率，从而推高篮子期权价格。',
    pitfallEn:
      'Exam trap: Knock-out barrier options break the “long option Vega is always positive” rule; short straddles have unlimited upside risk; higher correlation raises basket option value.',
    diagram: 'bsm-payoff',
  },
  {
    id: 'kp-m5-1',
    mod: 'm5',
    modLabelZh: '模块五 · 互换与资产证券化',
    modLabelEn: 'M5 · Swaps & MBS',
    anchor: 'M5-1 · Swaps / SPV / MBS',
    titleZh: '利率与货币互换比较优势、SPV 五步破产隔离与 MBS IO/PO/WAC/WAM',
    titleEn: 'IRS vs Currency Swap, SPV 5-Step Securitization & MBS IO/PO/WAC/WAM',
    essenceZh:
      '互换利用双方在不同融资市场上的质量利差比较优势降低共同成本；资产证券化借助 SPV 真实出售实现破产隔离；MBS 中提前还贷加速会导致 PO 升值、IO 贬值，且池利率与期限必须按贷款余额加权。',
    essenceEn:
      'Swaps exploit comparative advantage in fixed vs floating credit spreads; SPVs achieve bankruptcy remoteness via true sale; faster mortgage prepayments lift PO and hurt IO, while WAC/WAM must be balance-weighted.',
    headersZh: ['主题', '核心机制与公式', '考场防错点'],
    headersEn: ['Topic', 'Mechanism & Formula', 'Exam Pitfall'],
    rows: [
      {
        zh: ['IRS vs 货币互换', '利率互换同币种且期初期末不换本金；货币互换跨币种且期初期末均按汇率交换本金', '比较优势总节省 = |固息利差 - 浮息利差|；净融资成本 = 原借款 + 互换流出 - 互换流入'],
        en: ['IRS vs Currency Swap', 'IRS is single-currency with NO principal exchange; Currency swap exchanges principal at start & maturity', 'Total gain = |Fixed spread diff - Floating spread diff|; net cost = direct loan + swap pay - swap receive'],
      },
      {
        zh: ['SPV 资产证券化 5 步', '①汇集资产池 → ②真实出售至 SPV 破产隔离 → ③内外部信用增级与分层 → ④发行 ABS/MBS → ⑤服务商收款分派', 'Bankruptcy Remoteness 保护资产池不受原始发起人破产清算追索'],
        en: ['SPV 5-Step Process', '(1) Pool assets -> (2) True sale to bankruptcy-remote SPV -> (3) Credit enhancement -> (4) Issue tranches -> (5) Servicer distributes cash flows', 'True sale shields pool assets from originator bankruptcy'],
      },
      {
        zh: ['MBS 剥离 PO vs IO', 'PO（Principal Only）仅收本金；IO（Interest Only）仅收未偿本金利息', '利率下行触发早偿（Prepayment）加速 → 本金早回 PO↑，未来利息流被截断 IO↓'],
        en: ['MBS Strips (PO vs IO)', 'PO receives principal cash flows only; IO receives interest on remaining balance', 'Falling rates speed prepayments -> earlier principal boosts PO, truncated interest crushes IO'],
      },
      {
        zh: ['WAC 与 WAM 计算', '按每笔房贷当前未偿本金余额 B_i 加权平均（1 bp = 0.01%）', '严禁对各笔利率或剩余月数直接做简单算术平均！'],
        en: ['WAC & WAM Weighting', 'Weighted strictly by current outstanding loan balance B_i (1 bp = 0.01%)', 'NEVER compute simple arithmetic average across loans'],
      },
    ],
    formula:
      'Total Comparative Advantage Gain = |(Fixed_A - Fixed_B) - (Float_A - Float_B)|\nWAC = Σ(B_i · c_i) / ΣB_i        WAM = Σ(B_i · M_i) / ΣB_i',
    pitfallZh:
      '高频考坑：① 若题目要求算 WAC 或 WAM，用算术平均一定会选到经典诱饵项；② 货币互换本金期初期末都要按约定汇率实质交换（仅利率互换不换本金）；③ IO 证券在利率下行、早偿加快时呈负久期特征（价格下跌）。',
    pitfallEn:
      'Exam trap: Arithmetic averaging of mortgage rates/maturities is always wrong for WAC/WAM; currency swaps exchange principal at inception and maturity; IO strips lose value when rates fall and prepayments surge.',
  },
  {
    id: 'kp-m5-2',
    mod: 'm5',
    modLabelZh: '模块五 · 保险精算与偿付力',
    modLabelEn: 'M5 · Insurance & Solvency II',
    anchor: 'M5-2 · Insurance & SCR / MCR',
    titleZh: '保险综合比率与经营比率、长寿风险双向影响及 Solvency II 双门槛',
    titleEn: 'Insurance Combined/Operating Ratios, Longevity Impact & Solvency II SCR/MCR',
    essenceZh:
      '产险盈利先看承保端的综合比率（低于 100% 承保即赚钱），再加投资收益看经营比率；人均寿命意外延长对“死亡赔付型寿险”和“生存给付型年金”方向截然相反；Solvency II 则用 SCR 与 MCR 划分梯度监管干预。',
    essenceEn:
      'P&C insurers track underwriting via Combined Ratio and total profitability via Operating Ratio; rising longevity helps life insurance yet hurts annuities; Solvency II enforces tiered intervention via SCR and MCR.',
    headersZh: ['主题', '核心比率 / 监管规则', '双向对比与考点'],
    headersEn: ['Topic', 'Ratio / Regulatory Rule', 'Direction & Key Distinction'],
    rows: [
      {
        zh: ['综合与经营比率', '综合比率（Combined Ratio）= 赔付率 + 费用率；经营比率 = 综合比率 + 保单分红率 - 投资收益率', 'Combined < 100% 表示纯承保盈利；即便综合略高于 100%，靠投资收益仍可使经营比率 < 100%'],
        en: ['Combined & Operating Ratio', 'Combined = Loss Ratio + Expense Ratio; Operating = Combined + Dividends - Investment Yield', 'Combined < 100% signals underwriting profit; Operating < 100% includes investment return'],
      },
      {
        zh: ['长寿风险 (Longevity)', '平均预期寿命超预期延长（人们活得更久）', '终身寿险盈利↑（多收保费、推迟身故赔付）；年金产品盈利↓（养老金需持续发放更久）'],
        en: ['Longevity Risk', 'Actual life expectancy exceeds actuarial assumptions', 'Life Insurance profits RISE (delayed death claims); Annuity profits FALL (longer payouts)'],
      },
      {
        zh: ['Solvency II SCR 线', '清偿能力资本要求（SCR）：99.5% 置信度覆盖 1 年非预期损失', '资本跌破 SCR（仍在 MCR 之上）→ 须提交资本恢复计划（可减持高风险资产降资本占用），不立即禁业'],
        en: ['Solvency II SCR', 'Solvency Capital Requirement (99.5% 1-year VaR standard)', 'Breaching SCR (while above MCR) triggers a Capital Recovery Plan, NOT immediate license revocation'],
      },
      {
        zh: ['Solvency II MCR 线', '最低资本要求（MCR）：底线红线（通常为 SCR 的 25%–45%）', '跌破 MCR → 监管立即采取严厉干预措施（限制资产处置、禁止新业务甚至撤销牌照）'],
        en: ['Solvency II MCR', 'Minimum Capital Requirement (hard regulatory floor, ~25%–45% of SCR)', 'Breaching MCR triggers immediate severe intervention or license withdrawal'],
      },
    ],
    formula:
      'Combined Ratio = Loss Ratio + Expense Ratio\nOperating Ratio = Combined Ratio + Dividend Ratio - Investment Income Ratio',
    pitfallZh:
      '高频考坑：① 跌破 SCR（未破 MCR）时不会立刻吊销牌照或禁止承保全部新业务，而是要求提交并执行资本恢复计划；② 考试常把“寿命延长对寿险和年金的影响”颠倒出题，牢记寿险怕早死、年金怕长寿。',
    pitfallEn:
      'Exam trap: Breaching SCR requires a recovery plan rather than immediate shutdown (which occurs at MCR breach); longevity benefits life insurers and hurts annuity providers.',
  },
  {
    id: 'kp-m6-1',
    mod: 'm6',
    modLabelZh: '模块六 · CCP 清算架构与风险',
    modLabelEn: 'M6 · CCP Waterfall & Risks',
    anchor: 'M6-1 · CCP Waterfall & 5 Risks',
    titleZh: 'CCP 四层违约损失瀑布（不含 VM）与 CCP 五大自身风险',
    titleEn: 'CCP 4-Layer Default Waterfall (Excluding VM) & Five CCP Systemic Risks',
    essenceZh:
      'CCP 通过合约更替（Novation）把交叉传染的双边网络改造成星型中心辐射结构，利用“违约方先行垫付 + 共同基金共担”的违约瀑布吸收极端损失，但它只是集中与重组信用风险而非消灭系统性风险。',
    essenceEn:
      'CCPs convert bilateral webs into hub-and-spoke clearing via novation and absorb tail losses through a tiered default waterfall—concentrating and managing rather than eliminating systemic risk.',
    headersZh: ['瀑布层级 / 风险类型', '准确机制说明', '关键边界与反例'],
    headersEn: ['Layer / Risk Type', 'Exact Mechanism', 'Boundary & Red Line'],
    rows: [
      {
        zh: ['Layer 1 & 2：违约方自担', '① 违约会员初始保证金（Defaulting Member IM）→ ② 违约会员违约基金（Defaulting DF）', '变动保证金（VM）属于日常 MTM 结算资金，绝不列为常规预缴违约瀑布成员'],
        en: ['Layers 1 & 2: Defaulter', '(1) Defaulting Member IM -> (2) Defaulting Member Default Fund (DF)', 'Variation Margin (VM) is daily settlement cash and is EXCLUDED from the pre-funded waterfall'],
      },
      {
        zh: ['Layer 3 & 4：互助与兜底', '③ 非违约守约会员违约基金（Non-Defaulting DF）→ ④ CCP 自有股本与补充出资（Skin-in-the-game / Assessment）', '部分实务准则在 Layer 2 与 Layer 3 之间嵌入少量 CCP 风险自留资本以防道德风险'],
        en: ['Layers 3 & 4: Mutualized', '(3) Non-Defaulting Members DF -> (4) CCP Equity / Assessment Powers', 'Many CCPs place a dedicated Skin-in-the-Game slice before touching survivors’ DF'],
      },
      {
        zh: ['CCP 风险 1–3', '① 错向相关性与集中单点爆发；② 一刀切保证金参数扭曲定价；③ 极端行情调高保证金诱发顺周期流动性踩踏', '顺周期性（Procyclicality）会在市场大跌时同步抽干全市场流动性'],
        en: ['CCP Risks 1–3', '(1) Wrong-way concentration risk; (2) Uniform margin distortion; (3) Margin procyclicality spirals', 'Procyclical margin hikes drain liquidity precisely during market stress'],
      },
      {
        zh: ['CCP 风险 4–5', '④ 危机时期违约头寸拍卖流拍（Stressed Auction Failure）；⑤ 保证金模型失真与会员道德风险', '绝不能在主观题中写“引入 CCP 集中清算便彻底消除了系统性风险”'],
        en: ['CCP Risks 4–5', '(4) Stressed default-portfolio auction failure; (5) Model risk & member moral hazard', 'NEVER claim central clearing eliminates systemic risk'],
      },
    ],
    formula:
      'CCP Default Waterfall: Defaulting IM → Defaulting DF → (CCP Skin-in-the-Game) → Non-Defaulting DF → CCP Equity / Assessment\n(Note: VM is daily MTM settlement, NOT a pre-funded waterfall layer)',
    pitfallZh:
      '高频考坑：① 若选项把变动保证金（VM）放在违约瀑布第一层直接填补违约缺口，直接判错；② 守约会员违约基金绝不能先于违约会员自身 IM 和 DF 被动用。',
    pitfallEn:
      'Exam trap: VM is never part of the pre-funded default waterfall; non-defaulting members’ DF is tapped only after exhausting the defaulter’s IM and DF.',
    diagram: 'ccp-waterfall',
  },
  {
    id: 'kp-m6-2',
    mod: 'm6',
    modLabelZh: '模块六 · LME 逼空案与我国实践',
    modLabelEn: 'M6 · LME Nickel & China Practice',
    anchor: 'M6-2 · LME Squeeze & SHCH',
    titleZh: '2022 年 LME 镍逼空案深度复盘与我国衍生品清算实践',
    titleEn: '2022 LME Nickel Short Squeeze Case & China CCP / Close-Out Netting Practice',
    essenceZh:
      '2022 年 LME 镍逼空案警示：产业套保若发生“产成品与交割品级错配 + OTC 隐性分散空头 + 单一主体过度集中”，在极端行情触发巨额追保时，套期保值会异化为流动性踩踏；我国则依托上海清算所与《期货和衍生品法》夯实终止净额结算与分层风控。',
    essenceEn:
      'The 2022 LME nickel squeeze proved that delivery-grade mismatch, opaque OTC shorts, and extreme concentration turn industrial hedging into liquidity spirals; China reinforces resilience via SHCH clearing and statutory close-out netting.',
    headersZh: ['分析维度', '2022 LME 镍逼空案关键事实', '三层防范与我国清算制度'],
    headersEn: ['Dimension', '2022 LME Nickel Case Facts', '3-Tier Safeguards & China Framework'],
    rows: [
      {
        zh: ['四大核心诱因', '① 交割品错配：生产高冰镍/镍铁不符合 LME 精炼电解镍交割标准；② 单一实体空头过度集中', '③ 俄乌地缘冲击推升价格引发天量 Margin Call 流动性枯竭；④ 场外 OTC 隐性空头分散导致监管无法穿透识别'],
        en: ['Four Root Causes', '(1) Delivery mismatch: nickel matte/ferronickel ineligible for LME refined cathode delivery; (2) Extreme short concentration', '(3) War-driven spike triggered crushing margin calls; (4) Opaque OTC bilateral shorts evaded exchange position visibility'],
      },
      {
        zh: ['交易所层治理', '打通穿透式持仓报告（含 OTC 关联头寸合并限额）、设立涨跌停板与异常波动熔断规则', '拓宽合规可交割品级或引入动态升贴水，消除逼空者利用交割瓶颈拿捏空头的结构性漏洞'],
        en: ['Exchange Tier', 'Aggregate position limits spanning exchange + OTC look-through; price limits & circuit breakers', 'Broaden deliverable grades/premiums to prevent delivery bottlenecks'],
      },
      {
        zh: ['企业与监管层', '企业：严禁交割品级错配、做足极端压力情景下的现金流动性备付、警惕非标 OTC 杠杆叠加', '监管：强化场外衍生品交易报告库（TR）穿透监测与跨市场联动监管'],
        en: ['Corporate & Regulatory', 'Corporate: match hedge instruments to output grade and hold stress liquidity buffers for margin calls', 'Regulatory: enforce TR look-through across OTC and listed venues'],
      },
      {
        zh: ['我国清算实践', '上海清算所推进银行间 IRS 等集中清算；《期货和衍生品法》确立“终止净额结算（Close-out Netting）”法律效力', '坚持循序渐进、强化非集中清算双边初始保证金要求，并防范 CCP 自身风险过度集中'],
        en: ['China Framework', 'Shanghai Clearing House (SHCH) clears interbank IRS; Futures & Derivatives Law codifies Close-out Netting', 'Gradual expansion, bilateral margining for non-cleared OTC, and CCP concentration safeguards'],
      },
    ],
    formula:
      '终止净额结算 (Close-out Netting): Single Net Claim = Σ(Positive MTM Contracts) - Σ(Negative MTM Contracts)\n防范三层闭环：Exchange Look-Through + Corporate Grade/Liquidity Match + Regulatory TR Oversight',
    formulaEn:
      'Close-out Netting: Single Net Claim = Σ(Positive MTM Contracts) - Σ(Negative MTM Contracts)\n3-Layer Safeguard: Exchange Look-Through + Corporate Grade/Liquidity Match + Regulatory TR Oversight',
    pitfallZh:
      '高频考坑：① 案例大题严禁脱离事实空背口号！必须点出“高冰镍/镍铁不符 LME 电解镍交割标准”、“OTC 隐性分散空头”与“极端追保流动性枯竭”；② 涉事企业初衷为套期保值而非纯高频套利；③ 《期货和衍生品法》核心亮点之一是确认终止净额结算不受破产挑拣履行侵害。',
    pitfallEn:
      'Exam trap: Always anchor LME nickel analysis on delivery mismatch (matte/ferronickel vs refined nickel), opaque OTC shorts, and margin liquidity squeeze—not generic slogans; China’s Futures and Derivatives Law protects statutory close-out netting.',
  },
];
