import type { ModuleMeta, SpineNode } from '../types';

export const ACCT_SPINE: readonly SpineNode[] = [
  {
    step: '01',
    mod: 'm2',
    titleZh: '复式恒等',
    titleEn: 'Double-Entry Identity',
    subtitleZh: '资产 = 负债 + 所有者权益，扩展等式决定每个账户借增还是贷增',
    subtitleEn: 'A = L + E; the expanded equation fixes the debit/credit direction of every account',
  },
  {
    step: '02',
    mod: 'm1',
    titleZh: '权责配比',
    titleEn: 'Accrual Matching',
    subtitleZh: '会计分期催生权责发生制，收入与费用按归属期配比',
    subtitleEn: 'Periodicity gives rise to the accrual basis and period matching of revenue and expense',
  },
  {
    step: '03',
    mod: 'm3',
    titleZh: '五阶段核算',
    titleEn: 'Five-Stage Bookkeeping',
    subtitleZh: '筹资 → 供应 → 生产 → 销售 → 财务成果，星桥两期 39 笔贯通',
    subtitleEn: 'Financing to profit closing, traced through the 39-entry Xingqiao two-period case',
  },
  {
    step: '04',
    mod: 'm5',
    titleZh: '报表与诊断',
    titleEn: 'Statements & Diagnosis',
    subtitleZh: '往来重分类编表，再用流动比率与营业利润占比诊断企业',
    subtitleEn: 'Reclassify balances to build statements, then diagnose solvency and earnings quality',
  },
];

export const ACCT_MODULES: readonly ModuleMeta[] = [
  {
    id: 'm1',
    code: 'A1',
    titleZh: '会计基础理论',
    titleEn: 'Accounting Foundations',
    summaryZh: '两大基本职能、四大基本假设、权责发生制 vs 收付实现制、八项信息质量要求与秘密准备',
    summaryEn: 'Basic functions, four assumptions, accrual vs cash basis & eight qualitative characteristics',
  },
  {
    id: 'm2',
    code: 'A2',
    titleZh: '要素、计量与复式记账',
    titleEn: 'Elements, Measurement & Double Entry',
    summaryZh: '资产确认三关、五种计量属性、会计恒等式四类变动、借贷结构与试算平衡局限',
    summaryEn: 'Asset recognition, measurement bases, accounting equation effects & trial balance limits',
  },
  {
    id: 'm3',
    code: 'A3',
    titleZh: '主要经济业务核算（星桥两期）',
    titleEn: 'Core Transactions & Xingqiao Case',
    summaryZh: '筹资供应与 13% 增值税、生产成本 vs 期间费用、折旧进在产品、账结法与两期利润阶梯',
    summaryEn: 'Financing, purchasing & 13% VAT, production costs, monthly closing & two-period profit ladder',
  },
  {
    id: 'm4',
    code: 'A4',
    titleZh: '凭证、账簿与财产清查',
    titleEn: 'Vouchers, Ledgers & Property Count',
    summaryZh: '原始与记账凭证分类、提现存现只填付款凭证、账页格式、现金盘点与银行存款余额调节表',
    summaryEn: 'Voucher types, cash-transfer vouchers, ledger formats, cash count & bank reconciliation',
  },
  {
    id: 'm5',
    code: 'A5',
    titleZh: '财务报表编制',
    titleEn: 'Financial Statement Preparation',
    summaryZh: '表头三要素与排列规则、往来四兄弟重分类、年中未分配利润、多步式利润表与现金流三活动',
    summaryEn: 'Headers & ordering, receivable/payable reclassification, multi-step income statement & cash flows',
  },
  {
    id: 'm6',
    code: 'A6',
    titleZh: '情境分析：偿债与盈利',
    titleEn: 'Solvency & Earnings Sustainability',
    summaryZh: '流动比率与变现质量、营业利润占比、剔除偶发投资收益与营业外利得、四步作答框架',
    summaryEn: 'Current ratio & liquidity quality, operating profit share & stripping one-off gains',
  },
];
