import type { ModuleMeta, SpineNode } from './types';

export const SPINE_NODES: readonly SpineNode[] = [
  {
    step: '01',
    mod: 'm3',
    titleZh: '无套利定价',
    titleEn: 'No-Arbitrage Pricing',
    subtitleZh: '复制成本锁定远期/期货走廊，无需风险厌恶假设',
    subtitleEn: 'Replication cost locks forward corridors without risk-aversion assumptions',
  },
  {
    step: '02',
    mod: 'm4',
    titleZh: '风险转移',
    titleEn: 'Risk Transfer',
    subtitleZh: '期权把双边义务转为非线性单边保险与波动率交易',
    subtitleEn: 'Options transform linear obligations into asymmetric payoff & Greek exposures',
  },
  {
    step: '03',
    mod: 'm2',
    titleZh: '信用隔离',
    titleEn: 'Credit Clearing',
    subtitleZh: 'IM/MM/VM 逐日盯市与 CCP 合约更替隔离对手违约',
    subtitleEn: 'IM/MM/VM margining and CCP novation isolate counterparty default contagion',
  },
  {
    step: '04',
    mod: 'm6',
    titleZh: '极端治理',
    titleEn: 'Extreme Governance',
    subtitleZh: '违约瀑布、顺周期压力与交割错配逼空案三层防线',
    subtitleEn: 'Default waterfall, procyclicality, and squeeze governance across 3 tiers',
  },
];

export const MODULES: readonly ModuleMeta[] = [
  {
    id: 'm1',
    code: 'M1',
    titleZh: '市场结构与金融机构',
    titleEn: 'Markets & Financial Institutions',
    summaryZh: '场内与 OTC 对比、存款保险道德风险、全能银行隔离墙、公私募与对冲基金费率',
    summaryEn: 'Exchange vs OTC, bank moral hazard, Chinese Wall, funds & 2-and-20 HWM',
  },
  {
    id: 'm2',
    code: 'M2',
    titleZh: '保证金、指令与监管改革',
    titleEn: 'Margining, Orders & G20 Reforms',
    summaryZh: 'IM/MM/VM 追保机制、未平仓量 ΔOI 核算、四大委托指令与 2009 G20 三支柱',
    summaryEn: 'IM/MM/VM margin calls, open interest ΔOI, order types & G20 OTC pillars',
  },
  {
    id: 'm3',
    code: 'M3',
    titleZh: '远期与期货定价及套保',
    titleEn: 'Forwards, Futures & Hedging',
    summaryZh: '持有成本无套利定价、期现套利、外汇 IRP、期限结构、Beta 调整与国债 CTD',
    summaryEn: 'Cost-of-carry, FX IRP, Contango/Backwardation, Beta/cross-hedge & CTD',
  },
  {
    id: 'm4',
    code: 'M4',
    titleZh: '期权定价边界与希腊字母',
    titleEn: 'Options, Parity & Greeks',
    summaryZh: '六因素与例外、下界与提前行权、Put-Call 平价套利、Greeks 与奇异期权',
    summaryEn: 'Option factors, bounds, early exercise, put-call parity, Greeks & exotics',
  },
  {
    id: 'm5',
    code: 'M5',
    titleZh: '互换、证券化与保险监管',
    titleEn: 'Swaps, MBS & Insurance Solvency',
    summaryZh: '利率/货币互换比较优势、SPV 破产隔离、IO/PO 早偿与 WAC/WAM、SCR/MCR',
    summaryEn: 'IRS/FX swaps, SPV remoteness, IO/PO & WAC/WAM, combined ratio & SCR/MCR',
  },
  {
    id: 'm6',
    code: 'M6',
    titleZh: 'CCP 违约瀑布与逼空复盘',
    titleEn: 'CCP Waterfall & Squeeze Cases',
    summaryZh: '四层违约瀑布（不含 VM）、CCP 五大自身风险、2022 LME 镍逼空案与我国清算实践',
    summaryEn: '4-layer CCP waterfall (no VM), 5 CCP risks, LME nickel squeeze & close-out netting',
  },
];
