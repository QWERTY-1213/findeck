import { computeQuizAnalytics } from '../../core/quiz';
import { buildSessionQueue } from '../../core/sm2';
import {
  BUILTIN_POLICY_GUIDE_ID,
  SAMPLE_FINDECK_POLICY_PACK_JSON,
} from '../../data/builtinPolicyGuide';
import { FLASHCARDS } from '../../data/flashcards';
import { KNOWLEDGE_POINTS } from '../../data/knowledgePoints';
import {
  type DocumentType,
  type MaterialRecord,
  MIN_PASSCODE_LENGTH,
} from '../../data/materialsTypes';
import { MODULES } from '../../data/modules';
import { QUIZZES } from '../../data/quizzes';
import type { LangMode } from '../../data/types';
import { clearEl, el, pickLangText } from '../dom';
import type { AppStore, HubDomainFilter } from '../store';

function getDocTypeLabel(docType: DocumentType, lang: LangMode): string {
  if (docType === 'course') return pickLangText(lang, '学科课件', 'COURSE');
  if (docType === 'policy') return pickLangText(lang, '规章制度', 'POLICY');
  return pickLangText(lang, '通用资料', 'GENERAL');
}

function getSourceLabel(source: MaterialRecord['source'], lang: LangMode): string {
  if (source === 'builtin') return pickLangText(lang, '内置示范', 'Built-In');
  if (source === 'cloud') return pickLangText(lang, '云端同步', 'Cloud Sync');
  return pickLangText(lang, '本地离线', 'Local IDB');
}

function downloadSamplePack(): void {
  const blob = new Blob([SAMPLE_FINDECK_POLICY_PACK_JSON], {
    type: 'application/octet-stream',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'lab-safety-demo.findeck.json';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export class HubView {
  private showFullTree = true;
  private lastContainer: HTMLElement | null = null;

  constructor(private readonly store: AppStore) {}

  private rerender(): void {
    if (this.lastContainer) {
      this.render(this.lastContainer);
    }
  }

  render(container: HTMLElement): void {
    this.lastContainer = container;
    clearEl(container);

    const lang = this.store.getLang();
    const ui = this.store.getUi();
    const progress = this.store.getProgress();
    const matState = this.store.getMaterialsState();
    const allMaterials = matState.items;

    // Live Course & Policy metrics
    const cardStates = Object.values(progress.cards);
    const masteredCards = cardStates.filter((c) => c.status === 'mastered').length;
    const dueCards = buildSessionQueue(
      FLASHCARDS,
      progress.cards,
      'all',
      'due',
      Date.now()
    ).length;
    const quizStats = computeQuizAnalytics(QUIZZES, progress.quizAnswers);
    const courseMasteryPct = Math.min(
      100,
      Math.max(
        0,
        Math.round(
          ((Math.min(FLASHCARDS.length, masteredCards) + quizStats.correct) /
            (FLASHCARDS.length + QUIZZES.length)) *
            100
        )
      )
    );

    const policyDocs = allMaterials.filter((m) => m.docType === 'policy');
    const extraCourseDocs = allMaterials.filter((m) => m.docType === 'course');
    const generalDocs = allMaterials.filter((m) => m.docType === 'general');
    const privateDocs = allMaterials.filter((m) => m.visibility === 'private');
    const totalDocsCount = 1 + allMaterials.length;

    let totalPolicyChecklistItems = 0;
    let donePolicyChecklistItems = 0;
    for (const pDoc of policyDocs) {
      const items = pDoc.analysis.policy?.checklist ?? [];
      if (items.length > 0) {
        const ckProg = this.store.getChecklistProgress(
          pDoc.id,
          items.length,
          items.map((c) => c.id)
        );
        totalPolicyChecklistItems += ckProg.total;
        donePolicyChecklistItems += ckProg.done;
      }
    }
    const policyChecklistPct =
      totalPolicyChecklistItems > 0
        ? Math.round((donePolicyChecklistItems / totalPolicyChecklistItems) * 100)
        : 0;

    // 1. Editorial Masthead Hero
    const hero = el('section', {
      className: 'card hub-hero',
      attrs: { 'data-hub-section': 'hero' },
    });
    const heroTop = el('div', { className: 'hub-hero-head' });
    const heroText = el('div', { className: 'hub-hero-copy' });
    heroText.appendChild(
      el('div', {
        className: 'callout-label hub-eyebrow',
        text: `FINDECK v3.0 · ${pickLangText(lang, '多类型高校文档拆解与交互知识总台', 'POLYMORPHIC ACADEMIC KNOWLEDGE DIRECTORY')}`,
      })
    );
    heroText.appendChild(
      el('h2', {
        className: 'hub-hero-title',
        text: pickLangText(
          lang,
          '学科课件、规章制度与通用资料的一站式结构化导航中枢',
          'Precision Workbench for Courses, Regulations & Study Docs'
        ),
      })
    );
    heroText.appendChild(
      el('p', {
        className: 'view-subtitle hub-hero-sub',
        text: pickLangText(
          lang,
          '内置「双语金融衍生品」与「通用高校学籍评奖规章」双旗舰示范；支持 Agent 知识包（.findeck.json）与 .md/.pdf/.docx/.html 原文件双通道导入，零密钥离线即用。',
          'Dual flagship showcases (Bilingual Derivatives + Generic Policy Handbook) with .findeck.json Agent packs & zero-cost .md/.pdf/.docx/.html parsers.'
        ),
      })
    );
    heroTop.appendChild(heroText);

    const heroActions = el('div', { className: 'hub-hero-actions' });
    const uploadCta = el('button', {
      className: 'btn btn-primary btn-sm',
      text: lang === 'en' ? '+ Import Pack / File' : '+ 导入知识包 / 原文件',
      attrs: { type: 'button', 'data-action': 'hub-open-upload' },
    });
    uploadCta.addEventListener('click', () => this.store.openMaterialUploader());
    heroActions.appendChild(uploadCta);

    const passcodeCta = el('button', {
      className: `btn btn-sm${matState.activePasscode ? ' btn-quant' : ''}`,
      text: matState.activePasscode
        ? (lang === 'en' ? 'Private Zone Unlocked' : '口令专区已解锁')
        : (lang === 'en' ? 'Unlock Private Zone' : '口令解锁私密区'),
      attrs: { type: 'button', 'data-action': 'hub-open-passcode' },
    });
    passcodeCta.addEventListener('click', () => this.store.openMaterialPasscodePanel());
    heroActions.appendChild(passcodeCta);

    const sampleBtn = el('button', {
      className: 'btn btn-sm',
      text: lang === 'en' ? 'Sample .findeck.json' : '下载 .findeck.json 示范包',
      attrs: { type: 'button', 'data-action': 'hub-download-sample' },
    });
    sampleBtn.addEventListener('click', () => downloadSamplePack());
    heroActions.appendChild(sampleBtn);

    heroTop.appendChild(heroActions);
    hero.appendChild(heroTop);
    container.appendChild(hero);

    // 2. Multi-Dimensional Domain Partitions
    const partSection = el('section', {
      className: 'hub-block',
      attrs: { 'aria-label': 'Domain Partitions' },
    });
    const partGrid = el('div', { className: 'hub-partitions' });

    const partitions: Array<{
      key: HubDomainFilter;
      tag: string;
      titleZh: string;
      titleEn: string;
      count: number;
      meta: string;
      pct?: number;
    }> = [
      {
        key: 'all',
        tag: 'ALL',
        titleZh: '全部资料',
        titleEn: 'All Documents',
        count: totalDocsCount,
        meta:
          matState.mode === 'cloud'
            ? pickLangText(lang, '内置示范 + 云端同步', 'Built-In + Cloud')
            : pickLangText(lang, '内置示范 + 本地离线', 'Built-In + Local'),
      },
      {
        key: 'course',
        tag: 'COURSE',
        titleZh: '学科复习',
        titleEn: 'Courses',
        count: 1 + extraCourseDocs.length,
        meta: pickLangText(
          lang,
          `掌握度 ${courseMasteryPct}% · 待复习 ${dueCards} 卡`,
          `Mastery ${courseMasteryPct}% · ${dueCards} due`
        ),
        pct: courseMasteryPct,
      },
      {
        key: 'policy',
        tag: 'POLICY',
        titleZh: '规章制度与指南',
        titleEn: 'Policies & Guides',
        count: policyDocs.length,
        meta: pickLangText(
          lang,
          `材料清单 ${donePolicyChecklistItems}/${totalPolicyChecklistItems}`,
          `Checklist ${donePolicyChecklistItems}/${totalPolicyChecklistItems}`
        ),
        pct: policyChecklistPct,
      },
      {
        key: 'general',
        tag: 'GENERAL',
        titleZh: '通用资料',
        titleEn: 'General Docs',
        count: generalDocs.length,
        meta: pickLangText(lang, '研报 · 讲义 · 笔记原件', 'Briefs · Notes · Files'),
      },
      {
        key: 'private',
        tag: 'PRIVATE',
        titleZh: '口令私密专区',
        titleEn: 'Private Passcode',
        count: privateDocs.length,
        meta: matState.activePasscode
          ? pickLangText(lang, '已凭口令加载', 'Unlocked with passcode')
          : pickLangText(
              lang,
              `需作者口令（>=${MIN_PASSCODE_LENGTH}位）`,
              `Passcode required (>=${MIN_PASSCODE_LENGTH} chars)`
            ),
      },
    ];

    for (const part of partitions) {
      const isActive = ui.hubDomainFilter === part.key;
      const btn = el('button', {
        className: `hub-partition-card${isActive ? ' active' : ''}`,
        attrs: {
          type: 'button',
          'data-hub-filter': part.key,
          'aria-pressed': String(isActive),
        },
      });
      const top = el('div', { className: 'control-row' });
      top.appendChild(el('span', { className: 'hub-part-tag mono', text: part.tag }));
      top.appendChild(el('span', { className: 'hub-part-count mono', text: String(part.count) }));
      btn.appendChild(top);

      btn.appendChild(
        el('strong', {
          className: 'hub-part-title',
          text: pickLangText(lang, part.titleZh, part.titleEn),
        })
      );
      btn.appendChild(el('span', { className: 'search-hit-meta', text: part.meta }));

      if (part.pct !== undefined) {
        const track = el('div', { className: 'hub-progress-track' });
        const fill = el('div', { className: 'hub-progress-fill' });
        fill.style.width = `${part.pct}%`;
        track.appendChild(fill);
        btn.appendChild(track);
      }

      btn.addEventListener('click', () => {
        this.store.setHubDomainFilter(part.key);
      });
      partGrid.appendChild(btn);
    }

    partSection.appendChild(partGrid);
    container.appendChild(partSection);

    // 3. File x Sub-Section Direct-Jump Matrix
    const matrixSec = el('section', {
      className: 'hub-block',
      attrs: { 'data-hub-section': 'matrix' },
    });
    const matrixHead = el('div', { className: 'view-header hub-section-head' });
    const mhLeft = el('div');
    mhLeft.appendChild(
      el('h3', {
        className: 'kp-title',
        text: pickLangText(lang, '文件 × 解析板块直达矩阵', 'Documents × Sub-Section Direct Matrix'),
      })
    );
    mhLeft.appendChild(
      el('p', {
        className: 'kp-title-sub',
        text: pickLangText(
          lang,
          '点击每张卡片底部的板块入口，一步直达核心红线、判定矩阵、SM-2 闪卡、量化沙盒或原文条款',
          'Click any section pill below a document card to jump straight to Red Lines, Decision Rules, SM-2 Cards, Sandboxes, or Original Clauses'
        ),
      })
    );
    matrixHead.appendChild(mhLeft);
    matrixSec.appendChild(matrixHead);

    const matrixGrid = el('div', { className: 'hub-matrix-grid' });
    const showFlagshipCourse =
      ui.hubDomainFilter === 'all' || ui.hubDomainFilter === 'course';

    if (showFlagshipCourse) {
      matrixGrid.appendChild(
        this.renderFlagshipCourseCard(lang, {
          masteredCards,
          dueCards,
          quizCorrect: quizStats.correct,
          quizTotal: quizStats.total,
          courseMasteryPct,
        })
      );
    }

    const filteredMaterials = allMaterials.filter((m) => {
      if (ui.hubDomainFilter === 'all') return true;
      if (ui.hubDomainFilter === 'private') return m.visibility === 'private';
      return m.docType === ui.hubDomainFilter;
    });

    for (const mat of filteredMaterials) {
      matrixGrid.appendChild(this.renderMaterialMatrixCard(lang, mat));
    }

    if (!showFlagshipCourse && filteredMaterials.length === 0) {
      const empty = el('div', { className: 'card materials-empty' });
      empty.appendChild(
        el('strong', {
          text:
            ui.hubDomainFilter === 'private'
              ? pickLangText(
                  lang,
                  '当前未加载口令私密资料',
                  'No private documents unlocked in this session'
                )
              : pickLangText(lang, '当前分类下暂无上传文档', 'No documents in this category yet'),
        })
      );
      empty.appendChild(
        el('p', {
          className: 'view-subtitle',
          text:
          ui.hubDomainFilter === 'private'
            ? pickLangText(
                lang,
                `如已获作者私下授予访问口令（>= ${MIN_PASSCODE_LENGTH} 位），点击下方按钮解锁；或在上传时将私密规章设为「口令私密」。`,
                `Enter a passcode (>= ${MIN_PASSCODE_LENGTH} chars) to unlock restricted materials, or upload a new private document.`
              )
              : pickLangText(
                  lang,
                  '点击导入 .findeck.json 知识包或 .md/.pdf/.docx/.html 原文件，自动按文体拆解并加入总目录。',
                  'Import a .findeck.json Agent pack or raw .md/.pdf/.docx/.html file to populate this section.'
                ),
        })
      );
      const actionRow = el('div', { className: 'kp-actions' });
      if (ui.hubDomainFilter === 'private') {
        const unlockBtn = el('button', {
          className: 'btn btn-primary btn-sm',
          text: pickLangText(lang, '输入口令解锁', 'Enter Passcode'),
          attrs: { type: 'button' },
        });
        unlockBtn.addEventListener('click', () => this.store.openMaterialPasscodePanel());
        actionRow.appendChild(unlockBtn);
      }
      const addBtn = el('button', {
        className: 'btn btn-sm btn-quant',
        text: pickLangText(lang, '导入新资料', 'Import Document'),
        attrs: { type: 'button' },
      });
      addBtn.addEventListener('click', () => this.store.openMaterialUploader());
      actionRow.appendChild(addBtn);
      empty.appendChild(actionRow);
      matrixSec.appendChild(empty);
    } else {
      matrixSec.appendChild(matrixGrid);
    }
    container.appendChild(matrixSec);

    // 4. Unified Cross-Library Directory Tree
    container.appendChild(this.renderUnifiedDirectoryTree(lang, allMaterials));

    // 5. Public Boundary & Agent Collaboration Footer
    const footer = el('footer', { className: 'compliance-footer' });
    footer.appendChild(
      el('strong', {
        text: pickLangText(
          lang,
          'Agent 协同协议与开源使用边界',
          'Agent Protocol & Open-Source Usage Boundary'
        ),
      })
    );
    footer.appendChild(
      el('span', {
        text: pickLangText(
          lang,
          '本公开仓库采用 MIT 协议开源，个人学习与查规章永久免费自用；面向机构或校方的私有定制版与专属部署服务由作者在公开仓库之外另行对接。所有内置示范均为通用脱敏模板，不含任何特定高校名称、真实涉密文件或隐私信息。',
          'Open-source under the MIT License and free for individual learners and self-hosters. Tailored private editions or institutional deployment services are handled separately outside this public repository. All built-in demos are 100% generic and de-identified.'
        ),
      })
    );
    container.appendChild(footer);
  }

  private renderFlagshipCourseCard(
    lang: LangMode,
    metrics: {
      masteredCards: number;
      dueCards: number;
      quizCorrect: number;
      quizTotal: number;
      courseMasteryPct: number;
    }
  ): HTMLElement {
    const card = el('article', {
      className: 'card hub-doc-card hub-doc-flagship',
      attrs: { 'data-hub-card': 'builtin-course-finance' },
    });

    const badges = el('div', { className: 'material-card-badges' });
    badges.appendChild(
      el('span', {
        className: 'doctype-badge doctype-course',
        text: getDocTypeLabel('course', lang),
      })
    );
    badges.appendChild(el('span', { className: 'kp-mod-tag', text: 'WORKBENCH' }));
    badges.appendChild(
      el('span', { className: 'status-pill neutral', text: pickLangText(lang, '内置旗舰示范', 'Flagship') })
    );
    badges.appendChild(
      el('span', { className: 'vis-badge vis-public', text: pickLangText(lang, '公开', 'Public') })
    );
    card.appendChild(badges);

    card.appendChild(
      el('h4', {
        className: 'hub-doc-title',
        text: pickLangText(
          lang,
          '金融市场与金融产品 · 双语衍生品工作台',
          'Financial Markets, Derivatives & Risk Workbench'
        ),
      })
    );
    card.appendChild(
      el('p', {
        className: 'hub-doc-summary',
        text: pickLangText(
          lang,
          '4 阶宏观逻辑主线 × 6 大核心模块 12 考点与交互 SVG 图解、24 张真 SM-2 闪卡、24 道带干扰项拆解诊断测验及 5 套边界全防护量化公式沙盒。',
          '4-stage macro logic spine, 6 modules / 12 bilingual KPs with live SVGs, 24 SM-2 flashcards, 24 distractor-analyzed MCQs, and 5 guarded quantitative sandboxes.'
        ),
      })
    );

    const statLine = el('div', { className: 'hub-doc-stats mono' });
    statLine.textContent = pickLangText(
      lang,
      `掌握度 ${metrics.courseMasteryPct}% · 闪卡 ${metrics.masteredCards}/${FLASHCARDS.length} · 测验 ${metrics.quizCorrect}/${metrics.quizTotal} · 5 沙盒`,
      `Mastery ${metrics.courseMasteryPct}% · Cards ${metrics.masteredCards}/${FLASHCARDS.length} · Quiz ${metrics.quizCorrect}/${metrics.quizTotal} · 5 Sandboxes`
    );
    card.appendChild(statLine);

    const track = el('div', { className: 'hub-progress-track' });
    const fill = el('div', { className: 'hub-progress-fill' });
    fill.style.width = `${metrics.courseMasteryPct}%`;
    track.appendChild(fill);
    card.appendChild(track);

    const jumps = el('div', { className: 'hub-jump-strip' });
    const targets: Array<{ label: string; tab: 'notes' | 'cards' | 'quiz' | 'tools'; primary?: boolean }> = [
      { label: pickLangText(lang, '知识精讲 (12)', 'Notes (12)'), tab: 'notes', primary: true },
      { label: pickLangText(lang, `SM-2 闪卡 (待刷 ${metrics.dueCards})`, `SM-2 (${metrics.dueCards} due)`), tab: 'cards' },
      { label: pickLangText(lang, '诊断测验 (24)', 'Quiz (24)'), tab: 'quiz' },
      { label: pickLangText(lang, '量化沙盒 (5)', 'Sandboxes (5)'), tab: 'tools' },
    ];
    for (const t of targets) {
      const btn = el('button', {
        className: `btn btn-sm${t.primary ? ' btn-primary' : ''}`,
        text: t.label,
        attrs: { type: 'button', 'data-hub-jump': `course:${t.tab}` },
      });
      btn.addEventListener('click', () => this.store.setTab(t.tab));
      jumps.appendChild(btn);
    }
    card.appendChild(jumps);
    return card;
  }

  private renderMaterialMatrixCard(lang: LangMode, mat: MaterialRecord): HTMLElement {
    const isPolicy = mat.docType === 'policy' && Boolean(mat.analysis.policy);
    const card = el('article', {
      className: `card hub-doc-card${mat.source === 'builtin' ? ' hub-doc-flagship' : ''}`,
      attrs: { 'data-hub-card': mat.id },
    });

    const badges = el('div', { className: 'material-card-badges' });
    badges.appendChild(
      el('span', {
        className: `doctype-badge doctype-${mat.docType}`,
        text: getDocTypeLabel(mat.docType, lang),
      })
    );
    badges.appendChild(
      el('span', {
        className: 'kp-mod-tag',
        text: mat.source === 'builtin' ? 'BUILT-IN' : mat.format.toUpperCase(),
      })
    );
    badges.appendChild(
      el('span', { className: 'status-pill neutral', text: getSourceLabel(mat.source, lang) })
    );
    badges.appendChild(
      el('span', {
        className: `vis-badge ${mat.visibility === 'private' ? 'vis-private' : 'vis-public'}`,
        text:
          mat.visibility === 'private'
            ? pickLangText(lang, '口令私密', 'Private')
            : pickLangText(lang, '公开', 'Public'),
      })
    );
    if (mat.analysis.aiEnhanced) {
      badges.appendChild(
        el('span', { className: 'status-pill ok', text: pickLangText(lang, 'Agent 精读包', 'Agent Pack') })
      );
    }
    card.appendChild(badges);

    card.appendChild(el('h4', { className: 'hub-doc-title', text: mat.title }));
    card.appendChild(
      el('p', {
        className: 'hub-doc-summary',
        text: mat.analysis.summary || mat.fileName,
      })
    );

    const statLine = el('div', { className: 'hub-doc-stats mono' });
    if (isPolicy && mat.analysis.policy) {
      const p = mat.analysis.policy;
      const ckProg = this.store.getChecklistProgress(
        mat.id,
        p.checklist.length,
        p.checklist.map((c) => c.id)
      );
      statLine.textContent = pickLangText(
        lang,
        `${p.redLines.length} 红线 · ${p.decisionRules.length} 判定规则 · ${p.procedures.length} 步流程 · 清单 ${ckProg.done}/${ckProg.total} · ${p.faqs.length} FAQ`,
        `${p.redLines.length} Red Lines · ${p.decisionRules.length} Rules · ${p.procedures.length} Steps · Checklist ${ckProg.done}/${ckProg.total} · ${p.faqs.length} FAQs`
      );
      card.appendChild(statLine);

      if (ckProg.total > 0) {
        const pct = Math.round((ckProg.done / ckProg.total) * 100);
        const track = el('div', { className: 'hub-progress-track' });
        const fill = el('div', { className: 'hub-progress-fill' });
        fill.style.width = `${pct}%`;
        track.appendChild(fill);
        card.appendChild(track);
      }
    } else {
      const quizCount = mat.analysis.courseQuizzes?.length ?? 0;
      statLine.textContent = pickLangText(
        lang,
        `${mat.analysis.wordCount} 词 · ${mat.analysis.outline.length} 目录 · ${mat.analysis.keyPoints.length} 要点 · ${mat.analysis.formulas.length} 公式${quizCount > 0 ? ` · ${quizCount} 测验` : ''}`,
        `${mat.analysis.wordCount} words · ${mat.analysis.outline.length} headings · ${mat.analysis.keyPoints.length} takeaways${quizCount > 0 ? ` · ${quizCount} quizzes` : ''}`
      );
      card.appendChild(statLine);
    }

    const jumps = el('div', { className: 'hub-jump-strip' });
    if (isPolicy && mat.analysis.policy) {
      const p = mat.analysis.policy;
      const pTargets: Array<{
        label: string;
        anchor: string;
        readerMode: 'split' | 'analysis' | 'original';
        primary?: boolean;
        show: boolean;
      }> = [
        { label: pickLangText(lang, '核心红线', 'Red Lines'), anchor: 'policy-redlines', readerMode: 'split', primary: true, show: p.redLines.length > 0 },
        { label: pickLangText(lang, '条件判定树', 'Decision Tree'), anchor: 'policy-decisions', readerMode: 'split', show: p.decisionRules.length > 0 },
        { label: pickLangText(lang, '流程与清单', 'Workflow'), anchor: 'policy-procedures', readerMode: 'split', show: p.procedures.length > 0 || p.checklist.length > 0 },
        { label: pickLangText(lang, '实操 FAQ', 'FAQ'), anchor: 'policy-faq', readerMode: 'split', show: p.faqs.length > 0 },
        {
          label: pickLangText(lang, '原文条款', 'Clauses'),
          anchor: 'policy-clauses',
          readerMode: 'split',
          show: Boolean(p.clauses && p.clauses.length > 0),
        },
      ];
      for (const t of pTargets.filter((x) => x.show)) {
        const btn = el('button', {
          className: `btn btn-sm${t.primary ? ' btn-primary' : ''}`,
          text: t.label,
          attrs: { type: 'button', 'data-hub-jump': `${mat.id}:${t.anchor}` },
        });
        btn.addEventListener('click', () =>
          this.store.jumpToMaterial(mat.id, { anchor: t.anchor, readerMode: t.readerMode })
        );
        jumps.appendChild(btn);
      }
      if (jumps.childElementCount === 0) {
        const openBtn = el('button', {
          className: 'btn btn-sm btn-primary',
          text: pickLangText(lang, '打开规章详情', 'Open Policy'),
          attrs: { type: 'button' },
        });
        openBtn.addEventListener('click', () => this.store.jumpToMaterial(mat.id, { readerMode: 'split' }));
        jumps.appendChild(openBtn);
      }
    } else {
      const gTargets: Array<{
        label: string;
        anchor?: string;
        readerMode: 'split' | 'analysis' | 'original';
        primary?: boolean;
      }> = [
        { label: pickLangText(lang, '结构分析', 'Analysis'), anchor: 'analysis-summary', readerMode: 'split', primary: true },
        { label: pickLangText(lang, '核心要点', 'Takeaways'), anchor: 'analysis-keypoints', readerMode: 'split' },
        { label: pickLangText(lang, '闪卡 / 测验', 'Cards / Quiz'), anchor: 'analysis-cards', readerMode: 'split' },
        { label: pickLangText(lang, '原文件对照', 'Original'), readerMode: 'split' },
      ];
      for (const t of gTargets) {
        const btn = el('button', {
          className: `btn btn-sm${t.primary ? ' btn-primary' : ''}`,
          text: t.label,
          attrs: { type: 'button', 'data-hub-jump': `${mat.id}:${t.anchor ?? 'original'}` },
        });
        btn.addEventListener('click', () =>
          this.store.jumpToMaterial(mat.id, { anchor: t.anchor, readerMode: t.readerMode })
        );
        jumps.appendChild(btn);
      }
    }

    card.appendChild(jumps);
    return card;
  }

  private renderUnifiedDirectoryTree(
    lang: LangMode,
    allMaterials: readonly MaterialRecord[]
  ): HTMLElement {
    const sec = el('section', {
      className: 'card hub-block',
      attrs: { 'data-hub-section': 'directory-tree' },
    });

    const head = el('div', { className: 'control-row' });
    const hLeft = el('div');
    hLeft.appendChild(
      el('h3', {
        className: 'kp-title',
        text: pickLangText(lang, '跨全库统一目录树', 'Unified Cross-Library Directory Tree'),
      })
    );
    hLeft.appendChild(
      el('p', {
        className: 'kp-title-sub',
        text: pickLangText(
          lang,
          '覆盖内置金融考点、规章高频条号与所有已导入资料节点；也可随时按 / 全局秒搜',
          'Jump directly to any Course KP, Policy Clause, or Imported Document outline node (or press / anywhere)'
        ),
      })
    );
    head.appendChild(hLeft);

    const toggleBtn = el('button', {
      className: 'btn btn-sm',
      text: this.showFullTree
        ? pickLangText(lang, '收起目录树', 'Collapse Tree')
        : pickLangText(lang, '展开目录树', 'Expand Tree'),
      attrs: { type: 'button', 'data-action': 'toggle-hub-tree' },
    });
    toggleBtn.addEventListener('click', () => {
      this.showFullTree = !this.showFullTree;
      this.rerender();
    });
    head.appendChild(toggleBtn);
    sec.appendChild(head);

    if (!this.showFullTree) {
      return sec;
    }

    const treeGrid = el('div', { className: 'hub-tree-grid' });

    // Branch 1: Built-in Course Modules & KPs
    const courseCol = el('div', { className: 'hub-tree-col' });
    courseCol.appendChild(
      el('h4', {
        className: 'analysis-subhead',
        text: pickLangText(lang, '学科复习 · 金融衍生品 (M1–M6)', 'Course · Derivatives (M1–M6)'),
      })
    );
    const courseList = el('ul', { className: 'outline-list' });
    for (const mod of MODULES) {
      const modKps = KNOWLEDGE_POINTS.filter((k) => k.mod === mod.id);
      const li = el('li');
      const modBtn = el('button', {
        className: 'outline-jump-btn hub-tree-parent',
        text: `${mod.code} · ${pickLangText(lang, mod.titleZh, mod.titleEn)} (${modKps.length})`,
        attrs: { type: 'button' },
      });
      modBtn.addEventListener('click', () => {
        this.store.setNotesFilter(mod.id, false);
        this.store.setTab('notes');
      });
      li.appendChild(modBtn);
      courseList.appendChild(li);

      for (const kp of modKps) {
        const subLi = el('li', { className: 'outline-lv-2' });
        const kpBtn = el('button', {
          className: 'outline-jump-btn',
          text: `${kp.id} · ${pickLangText(lang, kp.titleZh, kp.titleEn)}`,
          attrs: { type: 'button', 'data-tree-kp': kp.id },
        });
        kpBtn.addEventListener('click', () => this.store.jumpToKp(kp.id));
        subLi.appendChild(kpBtn);
        courseList.appendChild(subLi);
      }
    }
    courseCol.appendChild(courseList);
    treeGrid.appendChild(courseCol);

    // Branch 2: Policy Clauses & Key Sections
    const policyCol = el('div', { className: 'hub-tree-col' });
    policyCol.appendChild(
      el('h4', {
        className: 'analysis-subhead',
        text: pickLangText(lang, '规章制度 · 关键条款索引', 'Policies · Key Clauses Index'),
      })
    );
    const policyList = el('ul', { className: 'outline-list' });
    const policyDocs = allMaterials.filter((m) => m.docType === 'policy');
    for (const pDoc of policyDocs) {
      const pLi = el('li');
      const pBtn = el('button', {
        className: 'outline-jump-btn hub-tree-parent',
        text: pDoc.title,
        attrs: { type: 'button' },
      });
      pBtn.addEventListener('click', () =>
        this.store.jumpToMaterial(pDoc.id, { anchor: 'policy-redlines', readerMode: 'split' })
      );
      pLi.appendChild(pBtn);
      policyList.appendChild(pLi);

      const clauses = pDoc.analysis.policy?.clauses ?? [];
      for (const cl of clauses.slice(0, 8)) {
        const cLi = el('li', { className: 'outline-lv-2' });
        const cBtn = el('button', {
          className: 'outline-jump-btn',
          text: `${cl.clauseNo} · ${cl.title || cl.body.slice(0, 22)}`,
          attrs: { type: 'button', 'data-tree-clause': `${pDoc.id}:${cl.id}` },
        });
        cBtn.addEventListener('click', () =>
          this.store.jumpToMaterial(pDoc.id, { anchor: cl.id, readerMode: 'split' })
        );
        cLi.appendChild(cBtn);
        policyList.appendChild(cLi);
      }
      if (clauses.length > 8) {
        const moreLi = el('li', { className: 'outline-lv-2' });
        const moreBtn = el('button', {
          className: 'outline-jump-btn',
          text: pickLangText(
            lang,
            `+ 查看其余 ${clauses.length - 8} 条原文条款...`,
            `+ View ${clauses.length - 8} more clauses...`
          ),
          attrs: { type: 'button' },
        });
        moreBtn.addEventListener('click', () =>
          this.store.jumpToMaterial(pDoc.id, { anchor: 'policy-clauses', readerMode: 'split' })
        );
        moreLi.appendChild(moreBtn);
        policyList.appendChild(moreLi);
      }
    }
    policyCol.appendChild(policyList);
    treeGrid.appendChild(policyCol);

    // Branch 3: Imported / Cloud Documents & Outline Nodes
    const userCol = el('div', { className: 'hub-tree-col' });
    userCol.appendChild(
      el('h4', {
        className: 'analysis-subhead',
        text: pickLangText(lang, '已导入文档与扩展资料', 'Imported & Cloud Library'),
      })
    );
    const userDocs = allMaterials.filter((m) => m.id !== BUILTIN_POLICY_GUIDE_ID);
    if (userDocs.length === 0) {
      userCol.appendChild(
        el('p', {
          className: 'search-hit-meta',
          text: pickLangText(
            lang,
            '尚未导入自定义课件或规章。点击上方「+ 导入知识包 / 原文件」或先下载示范 .findeck.json 体验。',
            'No custom uploads yet. Click "+ Import Pack / File" above or try the sample .findeck.json pack.'
          ),
        })
      );
      const quickImport = el('button', {
        className: 'btn btn-sm btn-quant',
        text: pickLangText(lang, '立即导入第一份文档', 'Import First Document'),
        attrs: { type: 'button' },
      });
      quickImport.addEventListener('click', () => this.store.openMaterialUploader());
      userCol.appendChild(quickImport);
    } else {
      const uList = el('ul', { className: 'outline-list' });
      for (const uDoc of userDocs) {
        const uLi = el('li');
        const uBtn = el('button', {
          className: 'outline-jump-btn hub-tree-parent',
          text: `[${getDocTypeLabel(uDoc.docType, lang)}] ${uDoc.title}`,
          attrs: { type: 'button' },
        });
        uBtn.addEventListener('click', () => this.store.jumpToMaterial(uDoc.id));
        uLi.appendChild(uBtn);
        uList.appendChild(uLi);

        const supportsAnchor = uDoc.format === 'md' || uDoc.format === 'docx' || uDoc.format === 'json';
        for (const h of uDoc.analysis.outline.slice(0, 4)) {
          const hLi = el('li', { className: 'outline-lv-2' });
          const hBtn = el('button', {
            className: 'outline-jump-btn',
            text: h.text,
            attrs: { type: 'button' },
          });
          hBtn.addEventListener('click', () =>
            this.store.jumpToMaterial(uDoc.id, {
              anchor: supportsAnchor ? h.anchor : 'analysis-summary',
              readerMode: 'split',
            })
          );
          hLi.appendChild(hBtn);
          uList.appendChild(hLi);
        }
      }
      userCol.appendChild(uList);
    }
    treeGrid.appendChild(userCol);

    sec.appendChild(treeGrid);
    return sec;
  }
}
