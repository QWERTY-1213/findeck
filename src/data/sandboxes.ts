/**
 * Course Sandbox Directory Registry (Zero DOM).
 *
 * Single source of truth driving:
 *  - Course-grouped collapsible Sandbox Directory Tree (ToolsView)
 *  - Dynamic sandbox counts in sidebar tabs & Hub quick actions
 *  - Bidirectional KP <-> Sandbox links for Notes & Quiz split-screen visual panes
 *
 * Courses without quantitative/visualizable sandboxes (e.g. Marxism) intentionally
 * register zero entries and are omitted from the Sandbox Directory Tree.
 */

import type { AnyCourseId } from '../core/dynamicCourse';
import { COURSES } from './courses/registry';
import type { CourseId } from './types';

export type SandboxId =
  | 'beta'
  | 'irp'
  | 'hwm'
  | 'bsm'
  | 'margin'
  | 'acct-equation'
  | 'acct-bank-rec'
  | 'acct-reclass'
  | 'acct-profit-health';

export interface SandboxMeta {
  readonly id: SandboxId;
  readonly courseId: CourseId;
  readonly code: string;
  readonly titleZh: string;
  readonly titleEn: string;
  readonly summaryZh: string;
  readonly summaryEn: string;
  readonly hasLiveVisual: boolean;
  readonly kpIds: readonly string[];
  readonly primaryKpId: string;
}

export interface SandboxCourseGroup {
  readonly courseId: CourseId;
  readonly titleZh: string;
  readonly titleEn: string;
  readonly groupZh: string;
  readonly groupEn: string;
  readonly sandboxes: readonly SandboxMeta[];
}

export const SANDBOXES: readonly SandboxMeta[] = [
  // ---- Financial Markets & Derivatives (FRM · 5 sandboxes) ----
  {
    id: 'beta',
    courseId: 'frm',
    code: 'F1',
    titleZh: '股指期货 Beta 调整与交叉对冲',
    titleEn: 'Index Futures Beta & Cross-Hedge',
    summaryZh: '目标 Beta 所需合约手数 N* 与最小方差套保率 h*',
    summaryEn: 'Target-beta contract count N* and minimum-variance hedge ratio h*',
    hasLiveVisual: false,
    kpIds: ['kp-m3-2'],
    primaryKpId: 'kp-m3-2',
  },
  {
    id: 'irp',
    courseId: 'frm',
    code: 'F2',
    titleZh: '外汇利率平价 IRP 与抛补套利检测',
    titleEn: 'FX IRP & Covered Interest Arbitrage',
    summaryZh: '理论远期汇率、远期点数与 CIA 无风险套利方向',
    summaryEn: 'Theoretical forward rate, forward points, and CIA arbitrage signal',
    hasLiveVisual: false,
    kpIds: ['kp-m3-1'],
    primaryKpId: 'kp-m3-1',
  },
  {
    id: 'hwm',
    courseId: 'frm',
    code: 'F3',
    titleZh: '对冲基金 2-and-20 与高水位线 HWM 模拟器',
    titleEn: 'Hedge Fund 2-and-20 & HWM Simulator',
    summaryZh: '管理费、业绩提成、软/硬门槛与前期亏损结转回本线',
    summaryEn: 'Management & incentive fees, hard/soft hurdles, and loss carryforward',
    hasLiveVisual: false,
    kpIds: ['kp-m1-2'],
    primaryKpId: 'kp-m1-2',
  },
  {
    id: 'bsm',
    courseId: 'frm',
    code: 'F4',
    titleZh: 'BSM 欧式期权定价、Greeks 与平价套利',
    titleEn: 'BSM Option Pricer, Greeks & Put-Call Parity',
    summaryZh: 'Call/Put 实时 SVG 曲线、五大希腊字母与平价套利检测',
    summaryEn: 'Live Call/Put SVG payoff curves, Greeks, and parity mispricing detector',
    hasLiveVisual: true,
    kpIds: ['kp-m4-1', 'kp-m4-2'],
    primaryKpId: 'kp-m4-2',
  },
  {
    id: 'margin',
    courseId: 'frm',
    code: 'F5',
    titleZh: '期货保证金逐日盯市与追保路径模拟器',
    titleEn: 'Futures Margin Call Path Simulator',
    summaryZh: '逐日结算权益 SVG 路径、IM/MM 追保触发与补缴明细表',
    summaryEn: 'Daily MTM equity path SVG, IM/MM margin call triggers, and top-up table',
    hasLiveVisual: true,
    kpIds: ['kp-m2-1'],
    primaryKpId: 'kp-m2-1',
  },

  // ---- Principles of Accounting (ACCT · 4 sandboxes) ----
  {
    id: 'acct-equation',
    courseId: 'acct',
    code: 'A1',
    titleZh: '会计恒等式与复式记账模拟',
    titleEn: 'Accounting Equation & Double-Entry Simulator',
    summaryZh: '资产 = 负债 + 所有者权益动态天平与四类业务借贷分录',
    summaryEn: 'Live A = L + E balance bars with four canonical transaction journal entries',
    hasLiveVisual: true,
    kpIds: ['kp-acct-m2-2', 'kp-acct-m2-3'],
    primaryKpId: 'kp-acct-m2-2',
  },
  {
    id: 'acct-bank-rec',
    courseId: 'acct',
    code: 'A2',
    titleZh: '银行存款余额调节表与未达账项模拟器',
    titleEn: 'Bank Reconciliation & Outstanding Items Simulator',
    summaryZh: '企账 vs 银单双边桥接 SVG 图、实有数核验与差额告警',
    summaryEn: 'Dual-column book vs bank bridge SVG, available balance check, and error alert',
    hasLiveVisual: true,
    kpIds: ['kp-acct-m4-2'],
    primaryKpId: 'kp-acct-m4-2',
  },
  {
    id: 'acct-reclass',
    courseId: 'acct',
    code: 'A3',
    titleZh: '往来四兄弟重分类与资产负债表填列器',
    titleEn: 'Receivable & Payable Reclassification Tool',
    summaryZh: '明细借余归资产扣坏账、贷余归负债不扣坏账，实时分流图解',
    summaryEn: 'Routes debit subsidiary balances to assets (net of allowance) and credits to liabilities',
    hasLiveVisual: true,
    kpIds: ['kp-acct-m5-2'],
    primaryKpId: 'kp-acct-m5-2',
  },
  {
    id: 'acct-profit-health',
    courseId: 'acct',
    code: 'A4',
    titleZh: '多步式利润阶梯与偿债/盈利质量诊断器',
    titleEn: 'Multi-Step Profit Ladder & Solvency Analyzer',
    summaryZh: '剥离偶发投资收益与营业外利得，同步评估流动/速动/现金比率',
    summaryEn: 'Strips one-off investment & non-operating gains alongside current/quick/cash ratios',
    hasLiveVisual: true,
    kpIds: ['kp-acct-m5-3', 'kp-acct-m6-1', 'kp-acct-m6-2'],
    primaryKpId: 'kp-acct-m6-2',
  },
];

const SANDBOX_BY_ID = new Map<SandboxId, SandboxMeta>(SANDBOXES.map((s) => [s.id, s]));

const SANDBOX_BY_KP = new Map<string, SandboxMeta>();
for (const sb of SANDBOXES) {
  for (const kpId of sb.kpIds) {
    if (!SANDBOX_BY_KP.has(kpId)) {
      SANDBOX_BY_KP.set(kpId, sb);
    }
  }
}

export function isSandboxId(val: unknown): val is SandboxId {
  return typeof val === 'string' && SANDBOX_BY_ID.has(val as SandboxId);
}

export function getSandboxById(id: SandboxId): SandboxMeta | undefined {
  return SANDBOX_BY_ID.get(id);
}

export function getSandboxesByCourse(courseId: AnyCourseId): readonly SandboxMeta[] {
  return SANDBOXES.filter((s) => s.courseId === courseId);
}

export function getSandboxCountForCourse(courseId: AnyCourseId): number {
  let count = 0;
  for (const s of SANDBOXES) {
    if (s.courseId === courseId) count += 1;
  }
  return count;
}

/**
 * Returns ONLY courses that have at least one registered sandbox, preserving COURSES order.
 * Conceptual courses (e.g. Marxism) are automatically omitted.
 */
export function getSandboxCourseGroups(): readonly SandboxCourseGroup[] {
  const groups: SandboxCourseGroup[] = [];
  for (const course of COURSES) {
    const items = getSandboxesByCourse(course.id);
    if (items.length === 0) continue;
    groups.push({
      courseId: course.id,
      titleZh: course.titleZh,
      titleEn: course.titleEn,
      groupZh: course.groupZh,
      groupEn: course.groupEn,
      sandboxes: items,
    });
  }
  return groups;
}

export function getSandboxForKp(kpId: string): SandboxMeta | undefined {
  return SANDBOX_BY_KP.get(kpId);
}
