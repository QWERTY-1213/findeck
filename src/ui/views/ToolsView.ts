import '../../styles/content-blocks.css';
import '../../styles/course.css';
import {
  getSandboxById,
  getSandboxCourseGroups,
  getSandboxesByCourse,
  type SandboxCourseGroup,
  type SandboxId,
} from '../../data/sandboxes';
import type { LangMode } from '../../data/types';
import {
  clearEl,
  createChevronSvg,
  el,
  pickLangText,
  pickUiText,
  triggerBlobDownload,
} from '../dom';
import { sharedSandboxEngine } from '../sandboxWidgets';
import type { AppStore } from '../store';

export class ToolsView {
  private expandedCourseIds = new Set<string>();
  private lastAutoExpandedCourse: string | null = null;
  private dataStatusMsg: { ok: boolean; text: string } | null = null;
  private importDraft = '';
  private activeContainer: HTMLElement | null = null;
  private fieldIdSeq = 0;

  constructor(private readonly store: AppStore) {}

  dispose(): void {
    // Reset auto-expand lifecycle when leaving Tools so re-entering cleanly expands the active course
    this.lastAutoExpandedCourse = null;
    this.activeContainer = null;
  }

  private nextFieldId(prefix: string): string {
    this.fieldIdSeq += 1;
    return `findeck-tools-${prefix}-${this.fieldIdSeq}`;
  }

  private rerender(): void {
    if (this.activeContainer) {
      this.render(this.activeContainer);
    }
  }

  render(container: HTMLElement): void {
    this.activeContainer = container;
    this.fieldIdSeq = 0;
    clearEl(container);

    const ui = this.store.getUi();
    const lang = this.store.getLang();
    const activeSandboxId = ui.activeSandboxId;
    const activeCourseId = this.store.getActiveCourseId();

    // Keep directory auto-expansion strictly synced to the latest course visit
    // (including visits that entered a focused sandbox directly from another course).
    if (this.lastAutoExpandedCourse !== activeCourseId) {
      this.lastAutoExpandedCourse = activeCourseId;
      this.expandedCourseIds.clear();
      const groups = getSandboxCourseGroups();
      const matchingGroup = groups.find((g) => g.courseId === activeCourseId);
      if (matchingGroup) {
        this.expandedCourseIds.add(matchingGroup.courseId);
      } else if (groups[0]) {
        this.expandedCourseIds.add(groups[0].courseId);
      }
    }

    if (activeSandboxId === 'backup') {
      this.renderFocusedBackup(container, lang);
      return;
    }

    if (activeSandboxId) {
      const sb = getSandboxById(activeSandboxId);
      if (sb) {
        this.renderFocusedSandbox(container, sb.id, lang);
        return;
      }
    }

    this.renderDirectoryTree(container, lang);
  }

  /* ========================================================================
     Mode 1: Collapsible Course Sandbox Directory Tree (Hub-matched styling)
     ======================================================================== */

  private renderDirectoryTree(container: HTMLElement, lang: LangMode): void {
    const groups = getSandboxCourseGroups();
    const activeCourseId = this.store.getActiveCourseId();

    const totalSandboxes = groups.reduce((acc, g) => acc + g.sandboxes.length, 0);
    const allExpanded =
      groups.length > 0 && groups.every((g) => this.expandedCourseIds.has(g.courseId));

    const header = el('div', { className: 'view-header sandbox-dir-header' });
    const titleWrap = el('div');
    titleWrap.appendChild(
      el('h2', {
        className: 'view-title',
        text: pickLangText(lang, '课程工具沙盒目录', 'Course Sandbox Directory'),
      })
    );
    titleWrap.appendChild(
      el('p', {
        className: 'view-subtitle',
        text: pickLangText(
          lang,
          `按学科目录收纳 · 共 ${groups.length} 门课程 ${totalSandboxes} 套交互沙盒，展开后点选即可专注使用`,
          `Organized by course · ${groups.length} courses, ${totalSandboxes} interactive sandboxes. Expand a folder to open a tool.`
        ),
      })
    );
    header.appendChild(titleWrap);

    const headerActions = el('div', { className: 'sandbox-dir-actions' });
    const toggleAllBtn = el('button', {
      className: 'btn btn-sm',
      text: allExpanded
        ? pickUiText(lang, '全部收起', 'Collapse All')
        : pickUiText(lang, '全部展开', 'Expand All'),
      attrs: {
        type: 'button',
        'data-action': 'sandbox-toggle-all-folders',
        'aria-pressed': String(allExpanded),
      },
    });
    toggleAllBtn.addEventListener('click', () => {
      if (allExpanded) {
        this.expandedCourseIds.clear();
      } else {
        for (const g of groups) this.expandedCourseIds.add(g.courseId);
      }
      this.rerender();
    });
    headerActions.appendChild(toggleAllBtn);
    header.appendChild(headerActions);
    container.appendChild(header);

    // Course Directory Ledger (reuses exact Hub editorial broadsheet classes)
    const dirSection = el('section', {
      className: 'hub-index-section sandbox-dir-section',
      attrs: {
        'aria-label': pickUiText(lang, '课程工具沙盒目录树', 'Course sandbox directory tree'),
        'data-sandbox-directory': 'true',
      },
    });
    const dirBody = el('div', { className: 'hub-index-body' });

    const courseDivider = el('div', {
      className: 'hub-list-divider',
      attrs: { 'data-section': 'course' },
    });
    const divLabel = el('span', { className: 'hub-list-divider-btn sandbox-divider-static' });
    divLabel.appendChild(
      el('span', { text: pickUiText(lang, '学科计算与交互沙盒', 'Course Quantitative Sandboxes') })
    );
    divLabel.appendChild(
      el('span', { className: 'hub-list-divider-count mono', text: String(totalSandboxes) })
    );
    courseDivider.appendChild(divLabel);
    dirBody.appendChild(courseDivider);

    const courseList = el('div', { className: 'hub-index-list' });
    for (const grp of groups) {
      courseList.appendChild(
        this.renderCourseFolderItem(grp, grp.courseId === activeCourseId, lang)
      );
    }
    dirBody.appendChild(courseList);

    // Utilities section: JSON Progress Backup tucked neatly in the same directory pattern
    const utilDivider = el('div', {
      className: 'hub-list-divider',
      attrs: { 'data-section': 'general' },
    });
    const utilLabel = el('span', { className: 'hub-list-divider-btn sandbox-divider-static' });
    utilLabel.appendChild(
      el('span', { text: pickUiText(lang, '数据与本地备份', 'Local Data & Backup') })
    );
    utilLabel.appendChild(el('span', { className: 'hub-list-divider-count mono', text: '1' }));
    utilDivider.appendChild(utilLabel);
    dirBody.appendChild(utilDivider);

    const utilList = el('div', { className: 'hub-index-list' });
    utilList.appendChild(this.renderBackupDirectoryItem(lang));
    dirBody.appendChild(utilList);

    dirSection.appendChild(dirBody);
    container.appendChild(dirSection);

    // Quiet scope note explaining why conceptual-only courses (e.g. Marxism) omit numerical sandboxes
    container.appendChild(
      el('p', {
        className: 'sandbox-dir-footnote',
        text: pickUiText(
          lang,
          '注：仅包含具备真实计算模型或动态图解的学科课程；纯理论/辨析课程（如《马克思主义基本原理》）不设数值沙盒，可直接在「核心笔记」与「实战测验」中开启图文分屏对照。',
          'Note: Only courses with quantitative formulas or interactive visual models are listed here. Conceptual courses (such as Basic Principles of Marxism) use Split Visual mode directly inside Notes and Quiz.'
        ),
      })
    );

    container.appendChild(this.renderComplianceFooter(lang));
  }

  private renderCourseFolderItem(
    grp: SandboxCourseGroup,
    isCurrentCourse: boolean,
    lang: LangMode
  ): HTMLElement {
    const isExpanded = this.expandedCourseIds.has(grp.courseId);
    const wrap = el('div', {
      className: `hub-index-item${isExpanded ? ' is-expanded' : ''}`,
      attrs: {
        'data-sandbox-course': grp.courseId,
        'data-entry-section': 'course',
        'data-entry-kind': 'course',
      },
    });

    const toggleFolder = () => {
      if (this.expandedCourseIds.has(grp.courseId)) {
        this.expandedCourseIds.delete(grp.courseId);
      } else {
        this.expandedCourseIds.add(grp.courseId);
      }
      this.rerender();
    };

    const row = el('div', { className: 'hub-index-row' });

    const toggleBtn = el('button', {
      className: 'hub-row-toggle',
      attrs: {
        type: 'button',
        'data-sandbox-folder-toggle': grp.courseId,
        'aria-expanded': String(isExpanded),
        'aria-label': isExpanded
          ? pickUiText(lang, `收起 ${grp.titleZh} 沙盒`, `Collapse ${grp.titleEn} sandboxes`)
          : pickUiText(lang, `展开 ${grp.titleZh} 沙盒`, `Expand ${grp.titleEn} sandboxes`),
      },
    });
    toggleBtn.appendChild(createChevronSvg(isExpanded));
    toggleBtn.addEventListener('click', toggleFolder);
    row.appendChild(toggleBtn);

    const titleBtn = el('button', {
      className: 'hub-row-title-btn',
      attrs: {
        type: 'button',
        'data-sandbox-folder-title': grp.courseId,
      },
    });
    titleBtn.appendChild(
      el('span', {
        className: 'hub-row-title-text',
        text: pickLangText(lang, grp.titleZh, grp.titleEn),
      })
    );
    if (isCurrentCourse) {
      titleBtn.appendChild(
        el('span', {
          className: 'hub-row-fmt mono',
          text: pickUiText(lang, '当前课程', 'ACTIVE'),
        })
      );
    }
    titleBtn.addEventListener('click', toggleFolder);
    row.appendChild(titleBtn);

    const metaRail = el('div', { className: 'hub-row-meta-rail' });
    const metaLeft = el('div', { className: 'hub-row-meta-left' });
    const courseTitleText = pickUiText(lang, grp.titleZh, grp.titleEn);
    const courseGroupText = pickUiText(lang, grp.groupZh, grp.groupEn);
    if (courseGroupText && courseGroupText !== courseTitleText) {
      metaLeft.appendChild(
        el('span', {
          className: 'sandbox-folder-sub',
          text: courseGroupText,
        })
      );
      metaLeft.appendChild(el('span', { className: 'hub-row-meta-dot', text: '·' }));
    }
    metaLeft.appendChild(
      el('span', {
        className: 'hub-row-fmt mono',
        text: pickUiText(lang, `${grp.sandboxes.length} 套`, `${grp.sandboxes.length} TOOLS`),
      })
    );
    metaRail.appendChild(metaLeft);

    const actionBtn = el('button', {
      className: 'hub-row-action-link',
      text: isExpanded
        ? pickUiText(lang, '收起', 'Hide')
        : pickUiText(lang, '展开', 'Open'),
      attrs: { type: 'button' },
    });
    actionBtn.addEventListener('click', toggleFolder);
    metaRail.appendChild(actionBtn);

    row.appendChild(metaRail);
    wrap.appendChild(row);

    if (isExpanded) {
      const children = el('div', {
        className: 'hub-row-children',
        attrs: { 'data-sandbox-folder-children': grp.courseId },
      });

      const quickBar = el('div', { className: 'hub-child-quickbar' });
      const notesBtn = el('button', {
        className: 'hub-child-quicklink',
        text: pickUiText(lang, '核心笔记', 'Notes'),
        attrs: { type: 'button' },
      });
      notesBtn.addEventListener('click', () => this.store.openCourse(grp.courseId, 'notes'));
      quickBar.appendChild(notesBtn);
      quickBar.appendChild(el('span', { className: 'hub-child-sep', text: '·' }));
      const quizBtn = el('button', {
        className: 'hub-child-quicklink',
        text: pickUiText(lang, '实战测验', 'Quiz'),
        attrs: { type: 'button' },
      });
      quizBtn.addEventListener('click', () => this.store.openCourse(grp.courseId, 'quiz'));
      quickBar.appendChild(quizBtn);
      children.appendChild(quickBar);

      const ul = el('ul', { className: 'hub-child-list sandbox-dir-list' });
      for (const sb of grp.sandboxes) {
        const li = el('li');
        const leaf = el('button', {
          className: 'hub-child-leaf sandbox-dir-leaf',
          attrs: {
            type: 'button',
            'data-open-sandbox': sb.id,
          },
        });
        leaf.appendChild(el('span', { className: 'hub-child-code mono', text: sb.code }));

        const mainText = el('span', { className: 'sandbox-dir-leaf-main' });
        mainText.appendChild(
          el('span', {
            className: 'sandbox-dir-leaf-title',
            text: pickLangText(lang, sb.titleZh, sb.titleEn),
          })
        );
        mainText.appendChild(
          el('span', {
            className: 'sandbox-dir-leaf-desc',
            text: pickLangText(lang, sb.summaryZh, sb.summaryEn),
          })
        );
        leaf.appendChild(mainText);

        const rightMeta = el('span', { className: 'sandbox-dir-leaf-right' });
        if (sb.hasLiveVisual) {
          rightMeta.appendChild(
            el('span', {
              className: 'sandbox-visual-tag mono',
              text: pickUiText(lang, '图随数动', 'LIVE SVG'),
            })
          );
        }
        rightMeta.appendChild(
          el('span', {
            className: 'sandbox-open-cue',
            text: pickUiText(lang, '使用 →', 'Open →'),
          })
        );
        leaf.appendChild(rightMeta);

        leaf.addEventListener('click', () => this.store.openSandbox(sb.id));
        li.appendChild(leaf);
        ul.appendChild(li);
      }
      children.appendChild(ul);
      wrap.appendChild(children);
    }

    return wrap;
  }

  private renderBackupDirectoryItem(lang: LangMode): HTMLElement {
    const wrap = el('div', {
      className: 'hub-index-item',
      attrs: {
        'data-entry-section': 'general',
        'data-entry-kind': 'material',
      },
    });
    const row = el('div', { className: 'hub-index-row' });
    row.appendChild(el('span', { className: 'sidebar-tree-spacer', attrs: { 'aria-hidden': 'true' } }));

    const titleBtn = el('button', {
      className: 'hub-row-title-btn',
      attrs: { type: 'button', 'data-open-sandbox': 'backup' },
    });
    titleBtn.appendChild(
      el('span', {
        className: 'hub-row-title-text',
        text: pickUiText(
          lang,
          '学习进度备份、迁移与重置 (Schema v2 JSON)',
          'Progress Backup, Migration & Reset (Schema v2 JSON)'
        ),
      })
    );
    titleBtn.addEventListener('click', () => this.store.openSandbox('backup'));
    row.appendChild(titleBtn);

    const metaRail = el('div', { className: 'hub-row-meta-rail' });
    const metaLeft = el('div', { className: 'hub-row-meta-left' });
    metaLeft.appendChild(el('span', { className: 'hub-row-fmt mono', text: 'JSON' }));
    metaRail.appendChild(metaLeft);

    const openBtn = el('button', {
      className: 'hub-row-action-link',
      text: pickUiText(lang, '管理 →', 'Manage →'),
      attrs: { type: 'button', 'data-open-sandbox-btn': 'backup' },
    });
    openBtn.addEventListener('click', () => this.store.openSandbox('backup'));
    metaRail.appendChild(openBtn);

    row.appendChild(metaRail);
    wrap.appendChild(row);
    return wrap;
  }

  /* ========================================================================
     Mode 2: Focused Single Sandbox View
     ======================================================================== */

  private renderFocusedSandbox(container: HTMLElement, sandboxId: SandboxId, lang: LangMode): void {
    const sb = getSandboxById(sandboxId);
    if (!sb) {
      this.renderDirectoryTree(container, lang);
      return;
    }

    const siblings = getSandboxesByCourse(sb.courseId);
    const courseMeta = this.store.getCourseMetaById(sb.courseId);

    const bar = el('div', {
      className: 'sandbox-focus-bar',
      attrs: { 'data-sandbox-focus-bar': 'true' },
    });

    const leftGroup = el('div', { className: 'sandbox-focus-left' });
    const backBtn = el('button', {
      className: 'btn btn-sm',
      text: `← ${pickUiText(lang, '返回沙盒目录', 'All Sandboxes')}`,
      attrs: { type: 'button', 'data-action': 'sandbox-back-dir' },
    });
    backBtn.addEventListener('click', () => this.store.openSandbox(null));
    leftGroup.appendChild(backBtn);

    leftGroup.appendChild(
      el('span', {
        className: 'sandbox-focus-course',
        text: pickUiText(lang, courseMeta.titleZh, courseMeta.titleEn),
      })
    );
    bar.appendChild(leftGroup);

    const rightGroup = el('div', { className: 'sandbox-focus-right' });
    const siblingStrip = el('div', {
      className: 'sandbox-sibling-strip',
      attrs: { role: 'navigation', 'aria-label': pickUiText(lang, '切换同课沙盒', 'Switch course sandbox') },
    });
    for (const item of siblings) {
      const isActive = item.id === sb.id;
      const pBtn = el('button', {
        className: `pill-btn mono${isActive ? ' active' : ''}`,
        text: item.code,
        attrs: {
          type: 'button',
          'data-switch-sandbox': item.id,
          'aria-pressed': String(isActive),
          title: pickUiText(lang, item.titleZh, item.titleEn),
        },
      });
      pBtn.addEventListener('click', () => this.store.openSandbox(item.id));
      siblingStrip.appendChild(pBtn);
    }
    rightGroup.appendChild(siblingStrip);

    const noteLink = el('button', {
      className: 'btn btn-sm btn-quant',
      text: `${pickUiText(lang, '对应笔记', 'Source Note')} →`,
      attrs: { type: 'button', 'data-action': 'sandbox-jump-kp' },
    });
    noteLink.addEventListener('click', () => this.store.jumpToKp(sb.primaryKpId, sb.courseId));
    rightGroup.appendChild(noteLink);
    bar.appendChild(rightGroup);

    container.appendChild(bar);

    const stage = el('div', { className: 'sandbox-focus-stage' });
    stage.appendChild(sharedSandboxEngine.renderSandbox(sb.id, lang, { compact: false }));
    container.appendChild(stage);

    container.appendChild(this.renderComplianceFooter(lang));
  }

  private renderFocusedBackup(container: HTMLElement, lang: LangMode): void {
    const bar = el('div', { className: 'sandbox-focus-bar' });
    const backBtn = el('button', {
      className: 'btn btn-sm',
      text: `← ${pickUiText(lang, '返回沙盒目录', 'All Sandboxes')}`,
      attrs: { type: 'button', 'data-action': 'sandbox-back-dir' },
    });
    backBtn.addEventListener('click', () => this.store.openSandbox(null));
    bar.appendChild(backBtn);
    container.appendChild(bar);

    container.appendChild(this.renderBackupCard(lang));
    container.appendChild(this.renderComplianceFooter(lang));
  }

  private renderBackupCard(lang: LangMode): HTMLElement {
    const card = el('section', { className: 'card tool-card-wide', attrs: { 'data-sandbox': 'backup' } });
    card.appendChild(
      el('h3', {
        className: 'kp-title',
        text: pickLangText(
          lang,
          '学习进度备份、迁移与重置 (Schema v2 JSON)',
          'Progress Backup, Import & Reset (Schema v2 JSON)'
        ),
      })
    );
    card.appendChild(
      el('p', {
        className: 'view-subtitle',
        text: pickLangText(
          lang,
          '所有 SM-2 记忆卡状态、测验作答、错题本与收藏均保存在本地 localStorage，可随时导出 JSON 备份或恢复。',
          'All SM-2 states, quiz history, wrong book, and bookmarks stay in localStorage. Export or import validated JSON anytime.'
        ),
      })
    );

    const btnRow = el('div', { className: 'kp-actions' });
    btnRow.style.marginTop = '10px';

    const exportBtn = el('button', {
      className: 'btn btn-primary btn-sm',
      text: pickLangText(lang, '导出 JSON 备份', 'Export Progress JSON'),
      attrs: { type: 'button', 'data-action': 'export-json' },
    });
    exportBtn.addEventListener('click', () => {
      const json = this.store.exportJson();
      this.importDraft = json;
      triggerBlobDownload(
        json,
        'application/json',
        `findeck-progress-${new Date().toISOString().slice(0, 10)}.json`
      );
      this.dataStatusMsg = {
        ok: true,
        text: pickLangText(lang, '已导出并填入下方预览框。', 'Exported JSON backup successfully.'),
      };
      this.rerender();
    });
    btnRow.appendChild(exportBtn);

    const importBtn = el('button', {
      className: 'btn btn-quant btn-sm',
      text: pickLangText(lang, '导入下方 JSON', 'Import JSON Below'),
      attrs: { type: 'button', 'data-action': 'import-json' },
    });

    const resetBtn = el('button', {
      className: 'btn btn-danger btn-sm',
      text: pickLangText(lang, '重置本地进度', 'Reset Progress'),
      attrs: { type: 'button', 'data-action': 'reset-progress' },
    });
    resetBtn.addEventListener('click', () => {
      this.dataStatusMsg = {
        ok: true,
        text: pickLangText(lang, '本地学习进度已重置。', 'Local learning progress has been reset.'),
      };
      this.store.resetAllProgress();
    });

    btnRow.appendChild(importBtn);
    btnRow.appendChild(resetBtn);
    card.appendChild(btnRow);

    const jsonAreaId = this.nextFieldId('backup-json');
    card.appendChild(
      el('label', {
        className: 'sr-only',
        text: pickLangText(lang, '进度 JSON 备份内容', 'Progress JSON backup payload'),
        attrs: { for: jsonAreaId },
      })
    );

    const textarea = el('textarea', {
      className: 'field-input',
      attrs: {
        id: jsonAreaId,
        rows: '4',
        'aria-label': pickLangText(lang, '进度 JSON 备份内容', 'Progress JSON backup payload'),
        placeholder: pickLangText(
          lang,
          '在此粘贴导出的 JSON 备份内容，然后点击「导入下方 JSON」...',
          'Paste exported JSON backup here, then click Import JSON Below...'
        ),
      },
    }) as HTMLTextAreaElement;
    textarea.style.marginTop = '10px';
    textarea.value = this.importDraft;
    textarea.addEventListener('input', () => {
      this.importDraft = textarea.value;
    });
    card.appendChild(textarea);

    importBtn.addEventListener('click', () => {
      const res = this.store.importJson(this.importDraft);
      if (res.ok) {
        this.dataStatusMsg = {
          ok: true,
          text: pickLangText(
            lang,
            '进度 JSON 校验通过并已成功导入！',
            'Validated and imported progress JSON!'
          ),
        };
      } else {
        this.dataStatusMsg = {
          ok: false,
          text: res.error,
        };
      }
      this.rerender();
    });

    if (this.dataStatusMsg) {
      const status = el('div', {
        className: this.dataStatusMsg.ok ? 'info-banner' : 'error-banner',
        text: this.dataStatusMsg.text,
      });
      status.style.marginTop = '8px';
      card.appendChild(status);
    }

    return card;
  }

  private renderComplianceFooter(lang: LangMode): HTMLElement {
    const footer = el('footer', { className: 'compliance-footer' });
    footer.appendChild(
      el('strong', {
        text: pickLangText(
          lang,
          'FinDeck · 双语课程与量化分析交互工作台 (PolyForm Noncommercial 1.0.0)',
          'FinDeck · Bilingual Academic & Quantitative Workbench (PolyForm Noncommercial 1.0.0)'
        ),
      })
    );
    footer.appendChild(
      el('span', {
        text: pickLangText(
          lang,
          '离线与授权声明：本应用为 100% 纯前端零 API 离线架构，所有计算与 SM-2 数据仅保存在浏览器本地 localStorage，不依赖外部 CDN 或远程服务器。使用须以仓库内 PolyForm Noncommercial 1.0.0 协议全文为准；超出其许可范围的使用或定制授权，请通过 GitHub (QWERTY-1213) 另行书面约定。',
          'Offline & Licensing Notice: 100% zero-API offline client execution via localStorage with zero external CDNs. All use is governed by the full PolyForm Noncommercial License 1.0.0 in this repository; uses outside its permitted scope require separate written authorization via GitHub (QWERTY-1213).'
        ),
      })
    );
    return footer;
  }
}
