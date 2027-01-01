/**
 * Lazy-loaded AI Prompt Template & Canonical Sample for `findeck-course/v2`.
 * Kept in its own async chunk so the initial Hub bundle stays lean.
 */

import { COURSE_PACK_V2_SCHEMA, type FinDeckCoursePackV2 } from './materialsTypes';
import type { LangMode } from './types';

export const SAMPLE_COURSE_PACK_V2_OBJ: FinDeckCoursePackV2 = {
  schema: COURSE_PACK_V2_SCHEMA,
  slug: 'micro-demo',
  titleZh: '微观经济学核心均衡（示范课程包）',
  titleEn: 'Microeconomics Core Equilibrium (Sample Pack)',
  groupZh: '经济学',
  groupEn: 'Economics',
  summaryZh:
    '围绕「消费者均衡 → 生产与成本 → 市场结构与停产点」主线拆解 2 大模块、3 个高频考点、4 张 SM-2 闪卡与 4 道干扰项排雷单选题，展示 FinDeck 动态课程包标准形态。',
  summaryEn:
    'Demonstrates the canonical findeck-course/v2 schema across consumer equilibrium, short-run shutdown rules, SM-2 flashcards, and distractor-analyzed quizzes.',
  bilingual: true,
  visibility: 'public',
  tags: ['微观经济学', '均衡分析', '示范课程包'],
  modules: [
    {
      id: 'm1',
      code: 'E1',
      titleZh: '弹性与消费者均衡',
      titleEn: 'Elasticity & Consumer Equilibrium',
      summaryZh: '需求价格弹性与总收益方向、边际替代率与预算线切点条件',
      summaryEn: 'Price elasticity of demand, revenue direction, and MRS tangency',
    },
    {
      id: 'm2',
      code: 'E2',
      titleZh: '厂商成本与短期停产决策',
      titleEn: 'Firm Costs & Short-Run Shutdown',
      summaryZh: '边际成本穿过平均成本最低点、沉没成本不进决策、短期停产 vs 长期退出',
      summaryEn: 'MC intersection with AC minimums, sunk costs, and shutdown vs exit rules',
    },
  ],
  spine: [
    {
      step: '01',
      mod: 'm1',
      titleZh: '需求弹性定定价',
      titleEn: 'Elasticity Sets Pricing',
      subtitleZh: '看 |Ed| 大于还是小于 1，决定涨价是增收还是减收',
      subtitleEn: 'Compare |Ed| against 1 to determine revenue direction',
    },
    {
      step: '02',
      mod: 'm1',
      titleZh: '边际相等达均衡',
      titleEn: 'Marginal Equality',
      subtitleZh: '每花最后 1 元买到的边际效用相等，效用才不能继续提高',
      subtitleEn: 'Equal marginal utility per dollar maximizes utility',
    },
    {
      step: '03',
      mod: 'm2',
      titleZh: '沉没成本不入账',
      titleEn: 'Ignore Sunk Costs',
      subtitleZh: '短期固定成本已花出，继续开工只看价格能否盖住平均可变成本',
      subtitleEn: 'Fixed costs are sunk in the short run; compare P against AVC',
    },
    {
      step: '04',
      mod: 'm2',
      titleZh: '短停长退分边界',
      titleEn: 'Shutdown vs Exit',
      subtitleZh: '短期 P < AVC 停产，长期 P < ATC 退出，绝不混用',
      subtitleEn: 'Short-run shutdown at P < AVC; long-run exit at P < ATC',
    },
  ],
  knowledgePoints: [
    {
      id: 'kp-micro-demo-m1-1',
      mod: 'm1',
      modLabelZh: 'E1 · 弹性与消费者均衡',
      modLabelEn: 'E1 · Elasticity & Consumer Equilibrium',
      anchor: 'E1-1 · 需求价格弹性',
      anchorEn: 'E1-1 · Price Elasticity',
      titleZh: '需求价格弹性 |Ed| 与厂商总收益（TR）变动方向',
      titleEn: 'Price Elasticity of Demand & Total Revenue Direction',
      essenceZh:
        '小幅涨价带来「单价上升（正效应）」和「销量下降（负效应）」两股拉力：在局部或整个变价区间内 |Ed| > 1 时销量跌得更猛，涨价反减收；|Ed| < 1 时销量刚性，涨价才增收。',
      essenceEn:
        'A small price hike triggers two opposing forces—higher price per unit vs. lower quantity sold: locally (or throughout an interval where) |Ed| > 1, volume drops faster so total revenue falls; where |Ed| < 1, demand is rigid so revenue rises.',
      headersZh: ['弹性区间', '典型商品', '小幅涨价后总收益 TR', '最优定价直觉'],
      headersEn: ['Elasticity Range', 'Typical Goods', 'TR After Small Price Hike', 'Pricing Intuition'],
      rows: [
        {
          zh: ['富有弹性（|Ed| > 1）', '奢侈品、替代品多的消费品', '总收益下降（量跌 > 价涨）', '薄利多销，小幅降价增收'],
          en: ['Elastic (|Ed| > 1)', 'Luxuries & close-substitute goods', 'TR falls (volume drop > price gain)', 'Cut prices modestly to grow revenue'],
        },
        {
          zh: ['缺乏弹性（|Ed| < 1）', '食盐、必需药、水电刚需', '总收益上升（价涨 > 量跌）', '谷贱伤农：丰收反降农收'],
          en: ['Inelastic (|Ed| < 1)', 'Salt, essential drugs, utilities', 'TR rises (price gain > volume drop)', 'Bumper harvest lowers farm revenue'],
        },
        {
          zh: ['单位弹性（|Ed| = 1）', '线性需求曲线中点', '局部变动一阶导数为 0（TR 达极大值）', '此时边际收益 MR = 0（大幅变价仍会离开极值）'],
          en: ['Unit Elastic (|Ed| = 1)', 'Midpoint of a linear demand curve', 'First-order TR change is 0 (local maximum)', 'Marginal revenue MR = 0 (large moves leave the peak)'],
        },
      ],
      formula: 'Ed = (ΔQ / Q) / (ΔP / P)  |  MR = P · (1 - 1 / |Ed|)',
      pitfallZh:
        '高频考坑：① 把需求曲线「斜率不变」误当成「弹性不变」——线性需求曲线斜率处处相同，但越往左上价格越高、销量越低，|Ed| 越大；② 算弧弹性时忘用中点公式导致涨价和降价弹性不对称。',
      pitfallEn:
        'Exam pitfalls: (1) Constant slope ≠ constant elasticity—along a straight-line demand curve |Ed| rises toward the upper-left where P is high and Q is low; (2) omitting the midpoint formula makes arc elasticity asymmetric.',
      figure: {
        kind: 'flow',
        titleZh: '弹性判定价量收益链',
        titleEn: 'Elasticity-to-Revenue Chain',
        nodesZh: ['确认替代品多寡', '判断 |Ed| 与 1 大小', '比较价涨 vs 量跌幅度', '得出 TR 增减方向'],
        nodesEn: ['Check substitutes', 'Compare |Ed| vs 1', 'Weigh ΔP vs ΔQ', 'Determine TR direction'],
        captionZh: '遇到「谷贱伤农」或「提价增收」题，直接按这 4 步定性，无需死背结论。',
        captionEn: 'Follow these 4 steps for harvest or pricing questions instead of rote memorization.',
      },
    },
    {
      id: 'kp-micro-demo-m1-2',
      mod: 'm1',
      modLabelZh: 'E1 · 弹性与消费者均衡',
      modLabelEn: 'E1 · Elasticity & Consumer Equilibrium',
      anchor: 'E1-2 · 消费者均衡',
      anchorEn: 'E1-2 · Consumer Equilibrium',
      titleZh: '无差异曲线与消费者效用最大化条件',
      titleEn: 'Indifference Curves & Utility Maximization',
      essenceZh:
        '消费者在预算线约束下追求最高无差异曲线：当主观愿意交换比例（MRS）恰好等于市场价格比（Px / Py），每花最后 1 元获得的边际效用完全相等，调整组合已无法再增效用。',
      essenceEn:
        'Under a budget constraint, utility peaks where the indifference curve is tangent to the budget line: MRS equals the price ratio Px/Py, meaning marginal utility per dollar is identical across goods.',
      headersZh: ['失衡情形', '经济含义', '理性调整方向'],
      headersEn: ['Disequilibrium', 'Economic Meaning', 'Rational Adjustment'],
      rows: [
        {
          zh: ['MUx / Px > MUy / Py', '买 X 的每元性价比高于 Y', '多买 X、少买 Y，直到 MUx 递减回平'],
          en: ['MUx / Px > MUy / Py', 'Good X delivers more utility per dollar than Y', 'Buy more X and less Y until MUx/Px falls to match'],
        },
        {
          zh: ['MUx / Px < MUy / Py', '买 Y 的每元性价比高于 X', '多买 Y、少买 X，直到两边相等'],
          en: ['MUx / Px < MUy / Py', 'Good Y delivers more utility per dollar than X', 'Buy more Y and less X until equalized'],
        },
        {
          zh: ['MUx / Px = MUy / Py', '无差异曲线与预算线相切', '达到内点均衡（边际替代率等于相对价格）'],
          en: ['MUx / Px = MUy / Py', 'Indifference curve tangent to budget line', 'Interior optimum achieved (MRS = Px / Py)'],
        },
      ],
      formula: 'MRS_xy = MU_x / MU_y = P_x / P_y   且   P_x·X + P_y·Y = I',
      formulaEn: 'MRS_xy = MU_x / MU_y = P_x / P_y   and   P_x·X + P_y·Y = I',
      pitfallZh:
        '高频考坑：① 完全替代品（直线型无差异曲线）通常出现角点解，不满足相切条件；② 看到 MUx > MUy 就急着多买 X 是错的，必须先除以各自价格看「每元边际效用」。',
      pitfallEn:
        'Exam pitfalls: (1) Perfect substitutes yield corner solutions rather than interior tangency; (2) never compare MUx and MUy raw—always divide by Px and Py for utility per dollar.',
    },
    {
      id: 'kp-micro-demo-m2-1',
      mod: 'm2',
      modLabelZh: 'E2 · 厂商成本与短期停产决策',
      modLabelEn: 'E2 · Firm Costs & Short-Run Shutdown',
      anchor: 'E2-1 · 短停长退',
      anchorEn: 'E2-1 · Shutdown vs Exit',
      titleZh: '完全竞争厂商的短期停产点 vs 长期退出点',
      titleEn: 'Short-Run Shutdown vs Long-Run Exit Thresholds',
      essenceZh:
        '短期内固定成本（TFC）已经沉没，停产也得照付：在最优产量（P = MC）处，若 P ≥ ATC 盈利或保本；若 AVC < P < ATC 虽亏损但每件仍有正边际贡献 (P - AVC) 补贴固定成本，总亏损严格小于 TFC；P = min AVC 是停产临界点（开工与停产同亏 TFC，无差异）；长期所有成本都可变，P < ATC 即退出行业。',
      essenceEn:
        'In the short run, fixed cost (TFC) is sunk: at optimal output Q* (P = MC), the firm profits or breaks even if P ≥ ATC; when AVC < P < ATC it operates at a loss strictly smaller than TFC because each unit contributes (P - AVC) > 0 toward TFC; at the shutdown point P = min AVC (where P = MC = AVC), operating and shutting down both lose TFC (indifferent). In the long run all costs are variable, so the firm exits whenever P < ATC.',
      headersZh: ['价格区间', '短期利润状态', '短期最优决策', '长期趋势'],
      headersEn: ['Price Range', 'Short-Run Profit', 'Short-Run Decision', 'Long-Run Trend'],
      rows: [
        {
          zh: ['P > ATC', '存在超额经济利润', '按 P = MC 继续生产', '新厂商进入，价格回落至 min ATC'],
          en: ['P > ATC', 'Positive economic profit', 'Produce at P = MC', 'Entry drives P down to min ATC'],
        },
        {
          zh: ['AVC < P < ATC', '亏损，但亏得严格少于 TFC', '短期继续生产，用 (P - AVC) 摊薄固定成本', '长期退出，行业供给左移'],
          en: ['AVC < P < ATC', 'Loss strictly smaller than TFC', 'Operate so (P - AVC) offsets part of TFC', 'Exit shifts supply left'],
        },
        {
          zh: ['P = min AVC（停产临界点）', '最优产量处亏损恰好等于 TFC', '开工与停产无差异（按惯例为供给下界）', '长期退出市场'],
          en: ['P = min AVC (shutdown point)', 'Loss equals TFC exactly at Q*', 'Indifferent between operating and shutting down', 'Exit the industry'],
        },
        {
          zh: ['P < min AVC', '连变动原料工资都赚不回', '立即短期停产（Q = 0）', '长期退出市场'],
          en: ['P < min AVC', 'Cannot cover variable inputs', 'Shut down immediately (Q = 0)', 'Exit the industry'],
        },
      ],
      formula: '利润最大化：P = MR = MC（且 MC 处于上升段）｜短期供给曲线 = MC ≥ min AVC 段',
      formulaEn: 'Profit Max: P = MR = MC (rising MC)  |  Short-Run Supply = MC at or above min AVC',
      pitfallZh:
        '高频考坑：① 只要厂商「亏损（P < ATC）」就选立刻停产——忽略了在最优产量下 AVC < P < ATC 区间继续开工能少亏固定成本（而 P = min AVC 处恰好与停产无差异）；② 把短期供给曲线说成整条 MC 曲线，漏掉「AVC 最低点以上」前提。',
      pitfallEn:
        'Exam pitfalls: (1) Confusing any short-run loss (P < ATC) with immediate shutdown—at optimal output Q* with AVC < P < ATC producing strictly reduces loss (while at P = min AVC operating and shutting down both lose TFC); (2) forgetting that short-run supply begins at min AVC, not the entire MC curve.',
      figure: {
        kind: 'flow',
        titleZh: '完全竞争厂商决策漏斗',
        titleEn: 'Competitive Firm Decision Funnel',
        nodesZh: ['求 P = MC 定最优产量', '核对 P 是否 ≥ AVC', '核对 P 是否 ≥ ATC', '决定盈利 / 亏本开工 / 停产'],
        nodesEn: ['Solve P = MC for Q*', 'Check if P ≥ AVC', 'Check if P ≥ ATC', 'Profit / Loss-Operate / Shut Down'],
        captionZh: '短期先过 AVC 生死线，再过 ATC 盈亏线；两条线绝不能倒挂。',
        captionEn: 'Test the AVC shutdown line first, then the ATC break-even line.',
      },
    },
  ],
  flashcards: [
    {
      id: 'micro-demo-c01',
      kpId: 'kp-micro-demo-m1-1',
      mod: 'm1',
      qZh: '线性向右下方倾斜的需求曲线斜率处处相等，它的需求价格弹性 |Ed| 也处处相等吗？',
      qEn: 'A downward-sloping linear demand curve has constant slope. Is its price elasticity |Ed| also constant?',
      aZh: '不相等。斜率 ΔP/ΔQ 固定，但弹性 |Ed| = |ΔQ/ΔP| × (P/Q)。越往左上方 P 越大、Q 越小，|Ed| 越大（富有弹性）；中点处 |Ed| = 1；越往右下方 |Ed| 越小（缺乏弹性）。',
      aEn: 'No. Slope ΔP/ΔQ is constant, but |Ed| = |ΔQ/ΔP| × (P/Q). Toward the upper-left P is high and Q is low (elastic, |Ed| > 1); at the midpoint |Ed| = 1; toward the lower-right demand is inelastic (|Ed| < 1).',
      takeawaysZh: ['斜率不变 ≠ 弹性不变', '线性需求曲线中点处总收益 TR 达到最大'],
      takeawaysEn: ['Constant slope ≠ constant elasticity', 'Total revenue peaks at the linear demand midpoint'],
      formula: '|Ed| = |ΔQ / ΔP| · (P / Q)',
    },
    {
      id: 'micro-demo-c02',
      kpId: 'kp-micro-demo-m1-2',
      mod: 'm1',
      qZh: '已知消费者购买商品 X 的 MUx = 20、Px = 10，商品 Y 的 MUy = 15、Py = 5，他应如何调整购买组合？',
      qEn: 'A consumer has MUx = 20, Px = 10 and MUy = 15, Py = 5. How should they adjust their bundle?',
      aZh: '应减少 X、增加 Y。比较每元边际效用：MUx / Px = 20 / 10 = 2，而 MUy / Py = 15 / 5 = 3。买 Y 的每元性价比更高，多买 Y 会使 MUy 递减、少买 X 会使 MUx 上升，直至两者相等。',
      aEn: 'Buy less X and more Y. Utility per dollar is MUx/Px = 20/10 = 2 versus MUy/Py = 15/5 = 3. Shifting spending toward Y lowers MUy and raises MUx until both ratios equalize.',
      takeawaysZh: ['不能直接比 MUx 和 MUy，必须除以各自价格', '调整方向：多买性价比（MU/P）高的一侧'],
      takeawaysEn: ['Always divide MU by price before comparing', 'Shift spending toward the higher MU/P good'],
    },
    {
      id: 'micro-demo-c03',
      kpId: 'kp-micro-demo-m2-1',
      mod: 'm2',
      qZh: '完全竞争厂商在短期出现亏损（AVC < P < ATC）时，为什么反而应该继续生产？',
      qEn: 'Why should a competitive firm keep operating in the short run when AVC < P < ATC despite taking a loss?',
      aZh: '因为短期固定成本（TFC）属于沉没成本，停产照样全额亏损 TFC。只要 P > AVC，每生产 1 单位获得的收益超过变动成本的部分（P - AVC）可以拿来补贴固定成本，总亏损反而小于停产时的 TFC。',
      aEn: 'Short-run fixed cost (TFC) is sunk and lost even at Q = 0. Whenever P > AVC, each unit contributes (P − AVC) toward covering fixed cost, resulting in a smaller total loss than shutting down.',
      takeawaysZh: ['短期停产点看 AVC 最低点', '长期退出点才看 ATC 最低点'],
      takeawaysEn: ['Short-run shutdown threshold is min AVC', 'Long-run exit threshold is min ATC'],
    },
    {
      id: 'micro-demo-c04',
      kpId: 'kp-micro-demo-m2-1',
      mod: 'm2',
      qZh: '完全竞争厂商的短期供给曲线对应哪一段曲线？',
      qEn: 'Which portion of a competitive firm’s cost curves forms its short-run supply curve?',
      aZh: '对应边际成本曲线（MC）位于平均可变成本（AVC）最低点及以上的上升部分。当市场价格低于 min AVC 时厂商直接停产，供给量为 0。',
      aEn: 'The upward-sloping portion of the marginal cost (MC) curve at or above the minimum of average variable cost (min AVC). Below min AVC, output drops to zero.',
      formula: '短期供给曲线 = { MC(Q) | MC ≥ min AVC }',
      formulaEn: 'Short-Run Supply = { MC(Q) | MC ≥ min AVC }',
    },
  ],
  quizzes: [
    {
      id: 'micro-demo-q01',
      kpId: 'kp-micro-demo-m1-1',
      mod: 'm1',
      topicZh: '需求价格弹性与总收益',
      topicEn: 'Price Elasticity & Total Revenue',
      qZh: '农产品大丰收反而导致农民总收入下降（「谷贱伤农」），最核心的经济学原因是？',
      qEn: 'Why can a bumper grain harvest reduce total farm revenue?',
      optsZh: [
        '粮食需求缺乏价格弹性（|Ed| < 1），供给增加导致价格下跌幅度远大于销量增幅',
        '粮食需求富有价格弹性（|Ed| > 1），消费者对粮价变化极其敏感',
        '粮食属于吉芬商品，价格下跌导致需求量同步减少',
        '农业生产没有固定成本，边际成本曲线向下倾斜',
      ],
      optsEn: [
        'Grain demand is price-inelastic (|Ed| < 1), so higher supply cuts price proportionally more than quantity rises',
        'Grain demand is highly price-elastic (|Ed| > 1), making buyers very price-sensitive',
        'Grain is a Giffen good whose quantity demanded falls as price drops',
        'Farming has no fixed costs and a downward-sloping MC curve',
      ],
      ans: 0,
      expZh:
        '正确选 A。粮食作为生活必需品，需求价格弹性 |Ed| < 1。丰收使供给曲线右移，均衡价格大幅下降而均衡数量仅小幅上升，价跌拉低收益的幅度压过量增，总收益 P×Q 反而减少。',
      expEn:
        'A is correct. Staple grain has inelastic demand (|Ed| < 1). A rightward supply shift causes a steep price drop with only modest volume growth, so total revenue P×Q declines.',
      trapNotesZh:
        '排雷：B 把必需品弹性方向记反（富有弹性时降价反而增收）；C 吉芬商品须满足劣等品且收入效应大于替代效应，并非普通丰收谷贱的通用机制；D 农业恰恰有土地/农机等显著固定成本。',
      trapNotesEn:
        'Traps: (B) reverses necessity elasticity; (C) Giffen behavior requires extreme income-over-substitution effects; (D) farming carries major fixed land/equipment costs.',
    },
    {
      id: 'micro-demo-q02',
      kpId: 'kp-micro-demo-m1-2',
      mod: 'm1',
      topicZh: '消费者均衡失衡调整',
      topicEn: 'Consumer Equilibrium Adjustment',
      qZh: '某消费者把全部预算花完后发现 MUx / Px = 4、MUy / Py = 2，为获得更大总效用他应当？',
      qEn: 'After spending their full budget, a consumer finds MUx/Px = 4 and MUy/Py = 2. To raise total utility, they should:',
      optsZh: [
        '同时增加 X 和 Y 的购买量',
        '增加 X 的购买量，同时减少 Y 的购买量',
        '减少 X 的购买量，同时增加 Y 的购买量',
        '保持现有组合不变，因为预算已经花完',
      ],
      optsEn: [
        'Increase purchases of both X and Y',
        'Buy more X and less Y',
        'Buy less X and more Y',
        'Keep the bundle unchanged because the budget is exhausted',
      ],
      ans: 1,
      expZh:
        '正确选 B。MUx / Px > MUy / Py 说明花在 X 上的最后 1 元带来 4 单位效用，比花在 Y 上的 2 单位更划算。从 Y 挪 1 元到 X 可净增效用，直到边际效用递减使两者拉平。',
      expEn:
        'B is correct. Since MUx/Px > MUy/Py, reallocating a dollar from Y to X yields a net utility gain of +2 until diminishing marginal utility equalizes the two ratios.',
      trapNotesZh:
        '排雷：A 忽略了「全部预算已花完」的预算约束，不可能双增；C 把调整方向弄反；D 错把预算花完当成效用最大，其实仅花完预算只是落在预算线上，尚未相切。',
      trapNotesEn:
        'Traps: (A) violates the exhausted budget constraint; (C) reverses the direction; (D) spending the full budget only puts you on the budget line, not at tangency.',
    },
    {
      id: 'micro-demo-q03',
      kpId: 'kp-micro-demo-m2-1',
      mod: 'm2',
      topicZh: '完全竞争短期停产决策',
      topicEn: 'Short-Run Shutdown Decision',
      qZh: '某完全竞争厂商在 P = MC 处的最优产量下，测算得 P = 18 元、ATC = 22 元、AVC = 15 元，该厂商短期应采取的决策是？',
      qEn: 'At P = MC, a competitive firm observes P = 18, ATC = 22, and AVC = 15. What is its optimal short-run decision?',
      optsZh: [
        '立即停产，因为每卖一件都在亏损 4 元',
        '提高售价到 22 元以实现盈亏平衡',
        '继续按当前产量生产，因为每件可贡献 3 元弥补固定成本',
        '扩大产量直至平均总成本降到 18 元以下',
      ],
      optsEn: [
        'Shut down immediately because each unit loses 4',
        'Raise its selling price to 22 to break even',
        'Keep producing because each unit contributes 3 toward fixed costs',
        'Expand output until ATC drops below 18',
      ],
      ans: 2,
      expZh:
        '正确选 C。此时 AVC (15) < P (18) < ATC (22)，处于亏本开工区间。继续生产每件能收回全部变动成本并多赚 3 元冲抵已沉没的固定成本，总亏损比立刻停产更小。',
      expEn:
        'C is correct. Since AVC (15) < P (18) < ATC (22), operating covers all variable costs and contributes 3 per unit toward sunk fixed costs, minimizing loss.',
      trapNotesZh:
        '排雷：A 是最经典考坑——把长期退出线 ATC 当成短期停产线；B 完全竞争厂商是价格接受者，无权单方面提价；D 题目已给在 P = MC 处，再扩产会导致 MC > P 反而扩大亏损。',
      trapNotesEn:
        'Traps: (A) mistakes the long-run ATC exit line for the short-run AVC shutdown line; (B) a price taker cannot unilaterally raise P; (D) expanding past P = MC means MC > P, worsening losses.',
    },
    {
      id: 'micro-demo-q04',
      kpId: 'kp-micro-demo-m2-1',
      mod: 'm2',
      topicZh: '短期供给曲线边界',
      topicEn: 'Short-Run Supply Boundary',
      qZh: '关于完全竞争厂商的短期供给曲线，下列哪项表述准确？',
      qEn: 'Which statement accurately describes a competitive firm’s short-run supply curve?',
      optsZh: [
        '就是整条边际成本（MC）曲线',
        '是平均总成本（ATC）曲线最低点以上的 MC 曲线',
        '是平均固定成本（AFC）与边际成本之和',
        '是平均可变成本（AVC）最低点及以上的 MC 曲线',
      ],
      optsEn: [
        'The entire marginal cost (MC) curve',
        'The portion of MC at or above minimum ATC',
        'The sum of AFC and MC',
        'The portion of MC at or above minimum AVC',
      ],
      ans: 3,
      expZh:
        '正确选 D。价格低于 min AVC 时厂商直接停产（Q = 0），只有当 P ≥ min AVC 时厂商才沿 MC 曲线上升段决定产量，因此短期供给曲线是 MC 位于 AVC 最低点及以上的部分。',
      expEn:
        'D is correct. Below min AVC the firm shuts down (Q = 0); at or above min AVC it supplies along the rising MC curve.',
      trapNotesZh:
        '排雷：A 漏掉停产点以下 Q = 0 的截断条件；B 混淆了长期供给下界（min LAC/ATC）与短期供给下界（min AVC）；C 属于纯概念拼凑干扰项。',
      trapNotesEn:
        'Traps: (A) omits the Q = 0 cutoff below min AVC; (B) confuses long-run exit floor (min ATC) with short-run shutdown floor (min AVC); (C) is a fabricated distractor.',
    },
  ],
};

export const SAMPLE_COURSE_PACK_V2_JSON = JSON.stringify(SAMPLE_COURSE_PACK_V2_OBJ, null, 2);

/**
 * Generates a ready-to-paste AI conversion prompt that turns web-copied raw study notes
 * into a schema-validated `findeck-course/v2` JSON pack (zero runtime token cost in FinDeck).
 */
export function buildCoursePackAiPrompt(lang: LangMode = 'zh', rawNotesExcerpt?: string): string {
  const isEn = lang === 'en';
  const header = isEn
    ? [
        'You are a FinDeck Curriculum Architect. Convert the raw study notes below into ONE strictly valid JSON object matching schema `"findeck-course/v2"` (output ONLY raw JSON, no extra prose).',
        '',
        'Hard constraints:',
        '1. Top-level fields: `schema: "findeck-course/v2"`, `slug` (2-24 lowercase a-z/0-9/-/_; NEVER frm/acct/marx), `titleZh`, `titleEn`, `groupZh`, `groupEn`, `summaryZh`, `bilingual: false`, `visibility: "public"`, `tags` (<=7).',
        '2. `modules`: 1-6 modules (`id: "m1".."m6"`, `code`, `titleZh`, `summaryZh`). `spine`: 2-4 logic-chain milestones.',
        '3. `knowledgePoints` (recommend 6-18): every `id` MUST start with `kp-<slug>-` (e.g. `kp-econ-m1-1`), `mod` in declared modules, crisp `essenceZh`, comparison table (`headersZh` >= 2 cols, `rows` >= 2 rows with matching column count), `formula`, `pitfallZh`, and `figure` (`kind: "flow"|"cycle"`, 3-5 `nodesZh`) on >= 50% of KPs.',
        '4. `flashcards` (recommend 12-36): every `id` MUST start with `<slug>-c` (e.g. `econ-c01`), `kpId` & `mod` matching an existing KP, strictly PLAIN TEXT in `qZh`/`aZh`/`takeawaysZh` (ZERO HTML tags, ZERO `**` markdown bold).',
        '5. `quizzes` (recommend 12-40): every `id` MUST start with `<slug>-q` (e.g. `econ-q01`), `kpId` & `mod` matching an existing KP, exactly 4 unique `optsZh`, balanced `ans` (0..3), `expZh` starting with `正确选 X。`, and `trapNotesZh` starting with `排雷：`.',
        '6. Write in crisp human study-note prose (no robotic filler or marketing hype). Do not include real school names, student IDs, or secrets.',
      ].join('\n')
    : [
        '你是 FinDeck 学科课程架构师。请把我粘贴的原始笔记（网页复制文本/Markdown）提取、重构并优化为一份严格符合 `"findeck-course/v2"` 协议的 JSON 课程包（直接输出纯 JSON，不要附带寒暄或多余解释）。',
        '',
        '【硬性结构与质量门控】',
        '1. 顶层必填：`schema: "findeck-course/v2"`、`slug`（2–24 位小写英文短标识，如 `"macro"`，严禁使用 `frm`/`acct`/`marx`）、`titleZh`、`groupZh`（二级科目名）、`summaryZh`、`bilingual: false`、`visibility: "public"`、`tags`（≤7 个）。',
        '2. `modules`：拆成 1–6 个逻辑递进模块（完整课程推荐 6 模块，id 依次 `"m1"`..`"m6"`，含 `code`/`titleZh`/`summaryZh`）；`spine`：2–4 个核心逻辑主线节点。',
        '3. `knowledgePoints`（完整课程建议 12–18 个，单专题建议 3–8 个）：',
        '   - `id` 必须带课程前缀 `kp-<slug>-m<N>-<序号>`（如 `kp-macro-m1-1`），`mod` 与声明模块一致；',
        '   - 每个考点包含：一句点透底层机制的 `essenceZh`、至少 2 列×2 行的结构对比表（`headersZh` + `rows: [{ zh: [...], en: [] }]`，每行列数严格对齐表头）、核心公式/口诀 `formula`、真实考场误区 `pitfallZh`；',
        '   - 至少 50% 的考点附带「图随数动」逻辑图 `figure: { kind: "flow" | "cycle", titleZh, nodesZh: [3~5步], captionZh }`。',
        '4. `flashcards`（SM-2 主动回忆闪卡，完整课建议 24–36 张，单专题 6–12 张）：',
        '   - `id` 必须为 `<slug>-c01`..`<slug>-cNN`，`kpId` 与 `mod` 必须指向真实存在的考点；',
        '   - `qZh`/`aZh`/`takeawaysZh` **严禁出现任何 HTML 标签或 `**` 粗体符号**（纯文本，允许 `\\n` 换行）。',
        '5. `quizzes`（4 选 1 模拟卷，完整课建议 24–40 题，单专题 6–12 题）：',
        '   - `id` 必须为 `<slug>-q01`..`<slug>-qNN`，`kpId` 与 `mod` 指向真实存在的考点；',
        '   - `optsZh` 严格 4 个不重复选项，`ans`（0/1/2/3）在 A/B/C/D 间均衡分布（单项不超过 40%）；',
        '   - `expZh` 以 `正确选 A/B/C/D。` 开头，`trapNotesZh` 以 `排雷：` 开头逐项拆穿干扰项陷阱。',
        '6. 行文要求：面向大二学生，像内行手记一样直切本质、少废话、零客服套话，严禁包含真实校名、学号或隐私密钥。',
      ].join('\n');

  if (!rawNotesExcerpt || !rawNotesExcerpt.trim()) {
    return `${header}\n\n${isEn ? '--- RAW STUDY NOTES BELOW ---\n[Paste your web-copied study notes here]' : '--- 以下粘贴网页复制的原始笔记文本 ---\n【在此粘贴原始笔记】'}`;
  }
  const clipped = rawNotesExcerpt.trim().slice(0, 60_000);
  const truncNote =
    rawNotesExcerpt.trim().length > 60_000
      ? isEn
        ? '\n\n[Note: source truncated at 60,000 chars]'
        : '\n\n【注：原文超长，已自动截取前 60,000 字】'
      : '';
  return `${header}\n\n${isEn ? '--- RAW STUDY NOTES BELOW ---' : '--- 以下为待转换的原始笔记文本 ---'}\n${clipped}${truncNote}`;
}
