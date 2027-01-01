import { localizeGeneratedBoilerplate } from '../../core/catalog';
import { resolveBilingualPair } from '../../core/i18nPack';
import type {
  CoursePackQuizItem,
  MaterialRecord,
  MaterialTranslationQuizItem,
  PolicyAnalysis,
  PolicyClauseItem,
} from '../../data/materialsTypes';
import type { LangMode } from '../../data/types';
import {
  appendBilingualText,
  appendHighlightedText,
  createBiBlock,
  el,
  pickLangText,
  pickUiText,
} from '../dom';
import type { AppStore } from '../store';

export interface PolicyInteractiveState {
  scenarioFilter: string;
  /** Index into the ordered scenario list; stays aligned across ZH/EN built-in records so the pill survives language switches. */
  scenarioIdx?: number;
  eligibilityFilter: 'all' | 'eligible' | 'conditional' | 'ineligible';
  keyword: string;
  openFaqIds: Set<string>;
  faqInitialized: boolean;
}

export function createPolicyInteractiveState(): PolicyInteractiveState {
  return {
    scenarioFilter: 'all',
    eligibilityFilter: 'all',
    keyword: '',
    openFaqIds: new Set<string>(),
    faqInitialized: false,
  };
}

export function renderPolicyAnalysisPanels(options: {
  lang: LangMode;
  record: MaterialRecord;
  policy: PolicyAnalysis;
  enPolicy?: PolicyAnalysis | null;
  store: AppStore;
  uiState: PolicyInteractiveState;
  onJumpClause: (anchor: string) => void;
  onRerender: () => void;
}): HTMLElement[] {
  const { lang, record, policy, enPolicy, store, uiState, onJumpClause, onRerender } = options;
  const sections: HTMLElement[] = [];

  const enRedById = new Map((enPolicy?.redLines ?? []).map((r) => [r.id, r]));
  const enDecById = new Map((enPolicy?.decisionRules ?? []).map((r) => [r.id, r]));
  const enProcByStep = new Map((enPolicy?.procedures ?? []).map((p) => [p.step, p]));
  const enCheckById = new Map((enPolicy?.checklist ?? []).map((c) => [c.id, c]));
  const enFaqById = new Map((enPolicy?.faqs ?? []).map((f) => [f.id, f]));

  const resolveField = (raw: string, explicitEn?: string | null): { primary: string; secondary?: string } => {
    const fallbackEn =
      explicitEn && explicitEn.trim()
        ? explicitEn.trim()
        : lang !== 'zh'
          ? localizeGeneratedBoilerplate(raw, 'en')
          : undefined;
    const effectiveEn = fallbackEn && fallbackEn !== raw ? fallbackEn : explicitEn;
    return resolveBilingualPair(lang, raw, effectiveEn);
  };

  const renderInlineField = (
    container: HTMLElement,
    raw: string,
    explicitEn?: string | null
  ): void => {
    const pair = resolveField(raw, explicitEn);
    container.appendChild(document.createTextNode(pair.primary));
    if (pair.secondary) {
      container.appendChild(el('span', { className: 'bilingual-secondary', text: pair.secondary }));
    }
  };

  // 1. Scope & Eligibility (#policy-scope)
  const scopeSec = el('div', {
    className: 'policy-section',
    attrs: { id: 'policy-scope' },
  });
  scopeSec.appendChild(
    el('h4', {
      className: 'analysis-subhead',
      text: `01 · ${pickLangText(lang, '适用对象与生效口径', 'Scope & Eligibility')}`,
    })
  );
  const scopeGrid = el('div', { className: 'policy-scope-grid' });
  const scopePairs = [
    {
      label: pickLangText(lang, '适用对象', 'Audience'),
      zh: policy.scope.audience,
      en: enPolicy?.scope.audience,
    },
    {
      label: pickLangText(lang, '生效口径', 'Effective'),
      zh: policy.scope.effectiveDate,
      en: enPolicy?.scope.effectiveDate,
    },
    {
      label: pickLangText(lang, '主管口径', 'Authority'),
      zh: policy.scope.issuingBody,
      en: enPolicy?.scope.issuingBody,
    },
  ];
  for (const item of scopePairs) {
    const box = el('div', { className: 'policy-scope-cell' });
    box.appendChild(el('span', { className: 'metric-label', text: item.label }));
    const strongEl = el('strong', { className: 'policy-scope-val' });
    renderInlineField(strongEl, item.zh, item.en);
    box.appendChild(strongEl);
    scopeGrid.appendChild(box);
  }
  scopeSec.appendChild(scopeGrid);
  if (policy.scope.summary) {
    const summaryCallout = el('div', { className: 'callout-essence' });
    renderInlineField(summaryCallout, policy.scope.summary, enPolicy?.scope.summary);
    scopeSec.appendChild(summaryCallout);
  }
  sections.push(scopeSec);

  // 2. Red Lines & Mandatory Rules (#policy-redlines)
  if (policy.redLines.length > 0) {
    const redSec = el('div', {
      className: 'policy-section',
      attrs: { id: 'policy-redlines' },
    });
    redSec.appendChild(
      el('h4', {
        className: 'analysis-subhead',
        text: `02 · ${pickLangText(lang, '红线禁区与必守条款', 'Red Lines & Mandatory Rules')} (${policy.redLines.length})`,
      })
    );
    const grid = el('div', { className: 'redline-grid' });
    for (const rl of policy.redLines) {
      const enRl = enRedById.get(rl.id);
      const card = el('article', {
        className: `redline-card sev-${rl.severity}`,
        attrs: { 'data-redline-id': rl.id },
      });
      const top = el('div', { className: 'redline-head' });
      top.appendChild(
        el('span', {
          className: `redline-pill sev-${rl.severity}`,
          text:
            rl.severity === 'must-not'
              ? pickUiText(lang, '红线禁区', 'MUST NOT')
              : pickUiText(lang, '必守底线', 'MUST'),
        })
      );
      const localizedClauseRef =
        lang === 'en' && enRl?.clauseRef
          ? enRl.clauseRef
          : localizeGeneratedBoilerplate(rl.clauseRef, lang);
      if (rl.clauseAnchor) {
        const jump = el('button', {
          className: 'clause-jump-btn',
          text: `${localizedClauseRef} ↗`,
          attrs: { type: 'button', 'data-clause-jump': rl.clauseAnchor },
        });
        jump.addEventListener('click', () => onJumpClause(rl.clauseAnchor!));
        top.appendChild(jump);
      } else {
        top.appendChild(el('span', { className: 'search-hit-meta', text: localizedClauseRef }));
      }
      card.appendChild(top);
      card.appendChild(
        createBiBlock('strong', lang, rl.title, enRl?.title, { className: 'redline-title' })
      );
      card.appendChild(
        createBiBlock('p', lang, rl.detail, enRl?.detail, { className: 'redline-detail' })
      );
      if (rl.consequence) {
        const cons = el('div', { className: 'redline-consequence' });
        cons.appendChild(
          el('span', {
            className: 'callout-label',
            text: pickLangText(lang, '触发后果', 'Consequence'),
          })
        );
        renderInlineField(cons, rl.consequence, enRl?.consequence);
        card.appendChild(cons);
      }
      grid.appendChild(card);
    }
    redSec.appendChild(grid);
    sections.push(redSec);
  }

  // 3. Interactive Condition Decision Matrix / If-Then Rule Tree (#policy-decisions)
  if (policy.decisionRules.length > 0) {
    const decSec = el('div', {
      className: 'policy-section',
      attrs: { id: 'policy-decisions' },
    });
    decSec.appendChild(
      el('h4', {
        className: 'analysis-subhead',
        text: `03 · ${pickLangText(lang, '10 秒条件判定矩阵（If-Then）', '10-Second Eligibility Matrix (If-Then)')}`,
      })
    );

    const toolbar = el('div', { className: 'decision-toolbar' });
    const scenarioEnByRaw = new Map<string, string>();
    for (const r of policy.decisionRules) {
      const enRule = enDecById.get(r.id);
      if (enRule?.scenario && !scenarioEnByRaw.has(r.scenario)) {
        scenarioEnByRaw.set(r.scenario, enRule.scenario);
      }
    }
    const scenarioForRule = (raw: string): string => {
      if (lang === 'en') {
        return scenarioEnByRaw.get(raw) ?? localizeGeneratedBoilerplate(raw, 'en');
      }
      if (lang === 'bi') {
        const enSc = scenarioEnByRaw.get(raw);
        return enSc && enSc !== raw ? `${raw} · ${enSc}` : raw;
      }
      return localizeGeneratedBoilerplate(raw, lang);
    };
    const rawScenarios = Array.from(new Set(policy.decisionRules.map((r) => r.scenario)));

    const scenarioRow = el('div', { className: 'filter-strip decision-pills' });
    const addScenarioPill = (key: string, label: string) => {
      const btn = el('button', {
        className: `pill-btn${uiState.scenarioFilter === key ? ' active' : ''}`,
        text: label,
        attrs: { type: 'button', 'data-policy-scenario': key },
      });
      btn.addEventListener('click', () => {
        uiState.scenarioFilter = key;
        uiState.scenarioIdx = rawScenarios.indexOf(key);
        onRerender();
      });
      scenarioRow.appendChild(btn);
    };
    if (uiState.scenarioFilter !== 'all' && !rawScenarios.includes(uiState.scenarioFilter)) {
      const byLocalized = rawScenarios.find(
        (raw) => scenarioForRule(raw) === uiState.scenarioFilter
      );
      const remembered =
        byLocalized ??
        (typeof uiState.scenarioIdx === 'number' && uiState.scenarioIdx >= 0
          ? rawScenarios[uiState.scenarioIdx]
          : undefined);
      uiState.scenarioFilter = remembered ?? 'all';
    }
    addScenarioPill('all', pickUiText(lang, '全部场景', 'All Scenarios'));
    for (const rawSc of rawScenarios) {
      addScenarioPill(rawSc, scenarioForRule(rawSc));
    }
    toolbar.appendChild(scenarioRow);

    const secondRow = el('div', { className: 'decision-filter-row' });
    const eligSeg = el('div', { className: 'segmented', attrs: { role: 'group', 'aria-label': 'Eligibility Filter' } });
    const eligChoices: Array<{ key: 'all' | 'eligible' | 'conditional' | 'ineligible'; zh: string; en: string }> = [
      { key: 'all', zh: '全部', en: 'All' },
      { key: 'eligible', zh: '符合', en: 'Eligible' },
      { key: 'conditional', zh: '附条件', en: 'Conditional' },
      { key: 'ineligible', zh: '不符', en: 'Ineligible' },
    ];
    for (const ch of eligChoices) {
      const b = el('button', {
        className: `seg-btn${uiState.eligibilityFilter === ch.key ? ' active' : ''}`,
        text: lang === 'en' ? ch.en : ch.zh,
        attrs: { type: 'button', 'data-policy-elig': ch.key },
      });
      b.addEventListener('click', () => {
        uiState.eligibilityFilter = ch.key;
        onRerender();
      });
      eligSeg.appendChild(b);
    }
    secondRow.appendChild(eligSeg);

    const kwInput = el('input', {
      className: 'field-input decision-kw-input',
      attrs: {
        type: 'search',
        value: uiState.keyword,
        placeholder: pickUiText(
          lang,
          '输入你的情况速查（如：挂科、缓考、体测、转专业）...',
          'Filter your situation (e.g. deferred, GPA, transfer)...'
        ),
        'data-input': 'policy-decision-filter',
      },
    }) as HTMLInputElement;
    secondRow.appendChild(kwInput);
    toolbar.appendChild(secondRow);
    decSec.appendChild(toolbar);

    const rulesListWrap = el('div', { className: 'decision-list' });

    const renderFilteredRules = (): void => {
      while (rulesListWrap.firstChild) rulesListWrap.removeChild(rulesListWrap.firstChild);
      const kw = uiState.keyword.trim().toLowerCase();
      const matched = policy.decisionRules.filter((r) => {
        const enRule = enDecById.get(r.id);
        const sc = scenarioForRule(r.scenario);
        const refText =
          lang === 'en' && enRule?.clauseRef
            ? enRule.clauseRef
            : localizeGeneratedBoilerplate(r.clauseRef, lang);
        if (uiState.scenarioFilter !== 'all' && r.scenario !== uiState.scenarioFilter) return false;
        if (uiState.eligibilityFilter !== 'all' && r.eligibilityTag !== uiState.eligibilityFilter) {
          return false;
        }
        if (kw) {
          const hay = `${sc} ${r.condition} ${r.outcome} ${r.exceptions ?? ''} ${enRule?.condition ?? ''} ${enRule?.outcome ?? ''} ${enRule?.exceptions ?? ''} ${refText}`.toLowerCase();
          if (!hay.includes(kw)) return false;
        }
        return true;
      });

      if (matched.length === 0) {
        rulesListWrap.appendChild(
          el('div', {
            className: 'info-banner',
            text: pickLangText(
              lang,
              '未匹配到对应判定规则，请尝试清空筛选词或切换场景。',
              'No decision rules match the current filter.'
            ),
          })
        );
        return;
      }

      for (const rule of matched) {
        const enRule = enDecById.get(rule.id);
        const card = el('div', {
          className: `decision-card elig-${rule.eligibilityTag}`,
          attrs: { 'data-decision-id': rule.id },
        });
        const top = el('div', { className: 'redline-head' });
        const metaBadges = el('div', { className: 'material-card-badges' });
        metaBadges.appendChild(
          el('span', { className: 'kp-mod-tag', text: scenarioForRule(rule.scenario) })
        );
        metaBadges.appendChild(
          el('span', {
            className: `elig-badge elig-${rule.eligibilityTag}`,
            text:
              rule.eligibilityTag === 'eligible'
                ? pickUiText(lang, '符合条件', 'Eligible')
                : rule.eligibilityTag === 'conditional'
                  ? pickUiText(lang, '附条件 / 需审批', 'Conditional')
                  : pickUiText(lang, '不符合 / 一票否决', 'Ineligible'),
          })
        );
        top.appendChild(metaBadges);

        const ruleClauseRef =
          lang === 'en' && enRule?.clauseRef
            ? enRule.clauseRef
            : localizeGeneratedBoilerplate(rule.clauseRef, lang);
        if (rule.clauseAnchor) {
          const jBtn = el('button', {
            className: 'clause-jump-btn',
            text: `${ruleClauseRef} ↗`,
            attrs: { type: 'button', 'data-clause-jump': rule.clauseAnchor },
          });
          jBtn.addEventListener('click', () => onJumpClause(rule.clauseAnchor!));
          top.appendChild(jBtn);
        } else {
          top.appendChild(el('span', { className: 'search-hit-meta', text: ruleClauseRef }));
        }
        card.appendChild(top);

        const ifRow = el('div', { className: 'decision-row' });
        ifRow.appendChild(el('span', { className: 'decision-k', text: 'IF' }));
        ifRow.appendChild(
          createBiBlock('span', lang, rule.condition, enRule?.condition, { className: 'decision-v' })
        );
        card.appendChild(ifRow);

        const thenRow = el('div', { className: 'decision-row' });
        thenRow.appendChild(el('span', { className: 'decision-k decision-k-then', text: 'THEN' }));
        thenRow.appendChild(
          createBiBlock('strong', lang, rule.outcome, enRule?.outcome, { className: 'decision-v' })
        );
        card.appendChild(thenRow);

        if (rule.exceptions) {
          const exP = el('p', { className: 'decision-exception' });
          const exPair = resolveField(rule.exceptions, enRule?.exceptions);
          exP.appendChild(
            document.createTextNode(`${pickUiText(lang, '例外 / 提示：', 'Note: ')}${exPair.primary}`)
          );
          if (exPair.secondary) {
            exP.appendChild(
              el('span', { className: 'bilingual-secondary', text: `Note: ${exPair.secondary}` })
            );
          }
          card.appendChild(exP);
        }
        rulesListWrap.appendChild(card);
      }
    };

    // Filter live without losing input focus
    kwInput.addEventListener('input', () => {
      uiState.keyword = kwInput.value;
      renderFilteredRules();
    });

    renderFilteredRules();
    decSec.appendChild(rulesListWrap);
    sections.push(decSec);
  }

  // 4. Procedures Timeline & Interactive Preparation Checklist (#policy-procedures)
  if (policy.procedures.length > 0 || policy.checklist.length > 0) {
    const procSec = el('div', {
      className: 'policy-section',
      attrs: { id: 'policy-procedures' },
    });
    procSec.appendChild(
      el('h4', {
        className: 'analysis-subhead',
        text: `04 · ${pickLangText(lang, '办事流程时间轴与材料准备清单', 'Workflow Timeline & Preparation Checklist')}`,
      })
    );

    if (policy.procedures.length > 0) {
      const timeline = el('ol', { className: 'timeline-list' });
      policy.procedures.forEach((st, pIdx) => {
        const idxMatch = enPolicy?.procedures?.[pIdx];
        const enSt = idxMatch && idxMatch.step === st.step ? idxMatch : enProcByStep.get(st.step);
        const li = el('li', { className: 'timeline-step' });
        li.appendChild(
          el('span', {
            className: 'timeline-num mono',
            text: String(st.step).padStart(2, '0'),
          })
        );
        const body = el('div', { className: 'timeline-body' });
        const head = el('div', { className: 'redline-head' });
        const titleStrong = el('strong', { className: 'timeline-title' });
        renderInlineField(titleStrong, st.title, enSt?.title);
        head.appendChild(titleStrong);
        if (st.clauseAnchor) {
          const stClauseRef =
            lang === 'en' && enSt?.clauseRef
              ? enSt.clauseRef
              : st.clauseRef
                ? localizeGeneratedBoilerplate(st.clauseRef, lang)
                : pickUiText(lang, '原文', 'Clause');
          const jBtn = el('button', {
            className: 'clause-jump-btn',
            text: `${stClauseRef} ↗`,
            attrs: { type: 'button', 'data-clause-jump': st.clauseAnchor },
          });
          jBtn.addEventListener('click', () => onJumpClause(st.clauseAnchor!));
          head.appendChild(jBtn);
        }
        body.appendChild(head);

        const meta = el('div', { className: 'material-card-badges' });
        const actorVal =
          lang === 'en'
            ? (enSt?.actor ?? localizeGeneratedBoilerplate(st.actor, 'en'))
            : lang === 'bi' && enSt?.actor && enSt.actor !== st.actor
              ? `${st.actor} · ${enSt.actor}`
              : localizeGeneratedBoilerplate(st.actor, lang);
        const deadlineVal =
          lang === 'en'
            ? (enSt?.deadline ?? localizeGeneratedBoilerplate(st.deadline, 'en'))
            : lang === 'bi' && enSt?.deadline && enSt.deadline !== st.deadline
              ? `${st.deadline} · ${enSt.deadline}`
              : localizeGeneratedBoilerplate(st.deadline, lang);
        meta.appendChild(el('span', { className: 'status-pill neutral', text: actorVal }));
        meta.appendChild(el('span', { className: 'status-pill warn', text: deadlineVal }));
        body.appendChild(meta);

        body.appendChild(
          createBiBlock('p', lang, st.action, enSt?.action, { className: 'redline-detail' })
        );
        li.appendChild(body);
        timeline.appendChild(li);
      });
      procSec.appendChild(timeline);
    }

    if (policy.checklist.length > 0) {
      const validIds = policy.checklist.map((i) => i.id);
      const prog = store.getChecklistProgress(record.id, policy.checklist.length, validIds);
      const pct = prog.total > 0 ? Math.round((prog.done / prog.total) * 100) : 0;

      const ckCard = el('div', { className: 'checklist-card' });
      const ckHead = el('div', { className: 'control-row' });
      ckHead.appendChild(
        el('strong', {
          text: pickLangText(lang, '材料准备清单（本地自动保存勾选）', 'Material Checklist (Auto-Saved)'),
        })
      );
      ckHead.appendChild(
        el('span', {
          className: `status-pill ${prog.done === prog.total && prog.total > 0 ? 'ok' : 'neutral'}`,
          text: `${prog.done}/${prog.total} (${pct}%)`,
          attrs: { 'data-checklist-progress': `${prog.done}/${prog.total}` },
        })
      );
      ckCard.appendChild(ckHead);

      const bar = el('div', { className: 'hub-progress-track' });
      const fill = el('div', { className: 'hub-progress-fill' });
      fill.style.width = `${pct}%`;
      bar.appendChild(fill);
      ckCard.appendChild(bar);

      const list = el('div', { className: 'checklist-items' });
      for (const item of policy.checklist) {
        const enItem = enCheckById.get(item.id);
        const checked = store.isChecklistItemChecked(record.id, item.id);
        const row = el('label', {
          className: `checklist-row${checked ? ' checked' : ''}`,
          attrs: { 'data-checklist-item': item.id },
        });
        const cb = el('input', {
          className: 'checklist-checkbox',
          attrs: { type: 'checkbox' },
        }) as HTMLInputElement;
        cb.checked = checked;
        cb.addEventListener('change', () => {
          store.toggleChecklistItem(record.id, item.id);
        });
        row.appendChild(cb);

        const textWrap = el('div', { className: 'checklist-text' });
        const lineTop = el('div', { className: 'material-card-badges' });
        lineTop.appendChild(
          el('span', {
            className: `vis-badge ${item.required ? 'vis-private' : 'vis-public'}`,
            text: item.required
              ? pickUiText(lang, '必交', 'Required')
              : pickUiText(lang, '按需', 'Optional'),
          })
        );
        if (item.clauseRef) {
          lineTop.appendChild(
            el('span', {
              className: 'search-hit-meta',
              text:
                lang === 'en' && enItem?.clauseRef
                  ? enItem.clauseRef
                  : localizeGeneratedBoilerplate(item.clauseRef, lang),
            })
          );
        }
        textWrap.appendChild(lineTop);
        textWrap.appendChild(
          createBiBlock('span', lang, item.label, enItem?.label, { className: 'checklist-label' })
        );
        if (item.note) {
          textWrap.appendChild(
            createBiBlock('span', lang, item.note, enItem?.note, { className: 'search-hit-meta' })
          );
        }
        row.appendChild(textWrap);
        list.appendChild(row);
      }
      ckCard.appendChild(list);
      procSec.appendChild(ckCard);
    }

    sections.push(procSec);
  }

  // 5. Practical FAQ & Counter-Intuitive Traps (#policy-faq)
  if (policy.faqs.length > 0) {
    const faqSec = el('div', {
      className: 'policy-section',
      attrs: { id: 'policy-faq' },
    });
    faqSec.appendChild(
      el('h4', {
        className: 'analysis-subhead',
        text: `05 · ${pickLangText(lang, '高频误区与实操 FAQ', 'Common Traps & Practical FAQ')} (${policy.faqs.length})`,
      })
    );

    if (!uiState.faqInitialized && policy.faqs.length > 0) {
      uiState.faqInitialized = true;
      uiState.openFaqIds.add(policy.faqs[0].id);
    }

    const acc = el('div', { className: 'faq-accordion' });
    policy.faqs.forEach((fq, idx) => {
      const enFq = enFaqById.get(fq.id);
      const isOpen = uiState.openFaqIds.has(fq.id);
      const item = el('div', { className: `faq-item${isOpen ? ' open' : ''}` });
      const trigger = el('button', {
        className: 'faq-trigger',
        attrs: {
          type: 'button',
          'aria-expanded': String(isOpen),
          'data-faq-id': fq.id,
        },
      });
      const qSpan = el('span', { className: 'faq-q-text' });
      const qPair = resolveField(fq.question, enFq?.question);
      qSpan.appendChild(document.createTextNode(`Q${idx + 1}. ${qPair.primary}`));
      if (qPair.secondary) {
        qSpan.appendChild(el('span', { className: 'bilingual-secondary', text: qPair.secondary }));
      }
      trigger.appendChild(qSpan);
      trigger.appendChild(el('span', { className: 'mono faq-toggle-icon', text: isOpen ? '−' : '+' }));
      trigger.addEventListener('click', () => {
        if (uiState.openFaqIds.has(fq.id)) {
          uiState.openFaqIds.delete(fq.id);
        } else {
          uiState.openFaqIds.add(fq.id);
        }
        onRerender();
      });
      item.appendChild(trigger);

      if (isOpen) {
        const body = el('div', { className: 'faq-body' });
        body.appendChild(
          createBiBlock('p', lang, fq.answer, enFq?.answer, { className: 'redline-detail' })
        );
        if (fq.trapWarning) {
          const trap = el('div', { className: 'callout-pitfall' });
          trap.appendChild(
            el('span', {
              className: 'callout-label',
              text: pickLangText(lang, '反直觉避坑', 'Counter-Intuitive Trap'),
            })
          );
          renderInlineField(trap, fq.trapWarning, enFq?.trapWarning);
          body.appendChild(trap);
        }
        if (fq.clauseAnchor) {
          const fqRef =
            lang === 'en' && enFq?.clauseRef
              ? enFq.clauseRef
              : fq.clauseRef
                ? localizeGeneratedBoilerplate(fq.clauseRef, lang)
                : '';
          const jBtn = el('button', {
            className: 'clause-jump-btn',
            text: `${pickUiText(lang, '定位原文', 'Read Clause')} ${fqRef} ↗`,
            attrs: { type: 'button', 'data-clause-jump': fq.clauseAnchor },
          });
          jBtn.addEventListener('click', () => onJumpClause(fq.clauseAnchor!));
          body.appendChild(jBtn);
        }
        item.appendChild(body);
      }

      acc.appendChild(item);
    });
    faqSec.appendChild(acc);
    sections.push(faqSec);
  }

  return sections;
}

/**
 * Renders structured anchored clauses in the Original Pane for dual-pane proof & instant jump,
 * with optional in-document search highlighting (zero innerHTML) and full EN/Bilingual pairing.
 */
export function renderPolicyClausesPane(
  lang: LangMode,
  clauses: readonly PolicyClauseItem[],
  searchQuery = '',
  enClauses?: readonly PolicyClauseItem[] | null
): { element: HTMLElement; hitCount: number } {
  const q = searchQuery.trim();
  const enById = new Map((enClauses ?? []).map((c) => [c.id, c]));
  const wrap = el('div', {
    className: 'clauses-reader',
    attrs: { id: 'policy-clauses' },
  });
  wrap.appendChild(
    el('p', {
      className: 'search-hit-meta',
      text: pickLangText(
        lang,
        `已锚定 ${clauses.length} 条核心原文条款：点击左侧任意红线、判定规则或 FAQ 中的条号即可自动滚动高亮定位。`,
        `${clauses.length} anchored clauses: click any article reference on the left to jump and highlight here.`
      ),
    })
  );

  let hitIdx = 0;
  let lastChapter = '';
  for (const cl of clauses) {
    const enCl = enById.get(cl.id);
    const chapText =
      lang === 'en' && enCl?.chapter
        ? enCl.chapter
        : cl.chapter
          ? localizeGeneratedBoilerplate(cl.chapter, lang)
          : '';
    if (chapText && chapText !== lastChapter) {
      lastChapter = chapText;
      const chapEl = el('h4', { className: 'clause-chapter-head' });
      hitIdx = appendHighlightedText(chapEl, chapText, q, {
        markClass: 'doc-search-hit',
        startHitIndex: hitIdx,
      });
      if (lang === 'bi' && enCl?.chapter && enCl.chapter !== chapText) {
        const sub = el('span', { className: 'bilingual-secondary' });
        hitIdx = appendHighlightedText(sub, enCl.chapter, q, {
          markClass: 'doc-search-hit',
          startHitIndex: hitIdx,
        });
        chapEl.appendChild(sub);
      }
      wrap.appendChild(chapEl);
    }

    const startHits = hitIdx;
    const card = el('article', {
      className: 'clause-card',
      attrs: { id: cl.id, 'data-clause-id': cl.id },
    });
    const head = el('div', { className: 'clause-card-head' });
    const numSpan = el('span', { className: 'kp-mod-tag' });
    const numText = lang === 'en' && enCl?.clauseNo ? enCl.clauseNo : cl.clauseNo;
    hitIdx = appendHighlightedText(numSpan, numText, q, {
      markClass: 'doc-search-hit',
      startHitIndex: hitIdx,
    });
    head.appendChild(numSpan);
    if (cl.title) {
      const titleEl = el('strong', { className: 'clause-card-title' });
      const titlePrimary = lang === 'en' && enCl?.title ? enCl.title : cl.title;
      hitIdx = appendHighlightedText(titleEl, titlePrimary, q, {
        markClass: 'doc-search-hit',
        startHitIndex: hitIdx,
      });
      if (lang === 'bi' && enCl?.title && enCl.title !== cl.title) {
        const sub = el('span', { className: 'bilingual-secondary' });
        hitIdx = appendHighlightedText(sub, enCl.title, q, {
          markClass: 'doc-search-hit',
          startHitIndex: hitIdx,
        });
        titleEl.appendChild(sub);
      }
      head.appendChild(titleEl);
    }
    card.appendChild(head);

    const bodyEl = el('p', { className: 'clause-card-body' });
    const bodyPrimary = lang === 'en' && enCl?.body ? enCl.body : cl.body;
    hitIdx = appendHighlightedText(bodyEl, bodyPrimary, q, {
      markClass: 'doc-search-hit',
      startHitIndex: hitIdx,
    });
    if (lang === 'bi' && enCl?.body && enCl.body !== cl.body) {
      const sub = el('span', { className: 'bilingual-secondary' });
      hitIdx = appendHighlightedText(sub, enCl.body, q, {
        markClass: 'doc-search-hit',
        startHitIndex: hitIdx,
      });
      bodyEl.appendChild(sub);
    }
    card.appendChild(bodyEl);

    if (q && hitIdx > startHits) {
      card.classList.add('has-search-hit');
    } else if (q) {
      card.classList.add('search-dimmed');
    }
    wrap.appendChild(card);
  }
  return { element: wrap, hitCount: hitIdx };
}

/**
 * Interactive MCQ section for imported `course` `.findeck.json` packs.
 */
export function renderCoursePackQuizzesSection(options: {
  lang: LangMode;
  recordId: string;
  quizzes: readonly CoursePackQuizItem[];
  enQuizzes?: readonly MaterialTranslationQuizItem[] | null;
  answersMap: Map<string, number>;
  onRerender: () => void;
}): HTMLElement {
  const { lang, recordId, quizzes, enQuizzes, answersMap, onRerender } = options;
  const sec = el('div', {
    className: 'analysis-block',
    attrs: { id: 'analysis-quizzes' },
  });
  sec.appendChild(
    el('h4', {
      className: 'analysis-subhead',
      text: pickLangText(
        lang,
        `随堂诊断测验（${quizzes.length} 题 · 导入课程包）`,
        `Diagnostic Quiz (${quizzes.length} items · Course Pack)`
      ),
    })
  );

  const list = el('div', { className: 'quiz-list' });
  const letters = ['A', 'B', 'C', 'D'];

  quizzes.forEach((q, qIdx) => {
    const enQ = enQuizzes?.[qIdx];
    const key = `${recordId}::${q.id}`;
    const chosen = answersMap.get(key);
    const answered = chosen !== undefined;

    const card = el('div', { className: 'card' });
    const qHead = el('strong');
    const qPair = resolveBilingualPair(lang, q.question, enQ?.question);
    qHead.appendChild(document.createTextNode(`Q${qIdx + 1}. ${qPair.primary}`));
    if (qPair.secondary) {
      qHead.appendChild(el('span', { className: 'bilingual-secondary', text: qPair.secondary }));
    }
    card.appendChild(qHead);

    const optList = el('div', { className: 'quiz-options' });
    q.options.forEach((optText, oIdx) => {
      let cls = 'quiz-option';
      if (answered) {
        if (oIdx === q.answerIndex) cls += ' correct';
        else if (oIdx === chosen) cls += ' wrong';
      }
      const btn = el('button', {
        className: cls,
        attrs: { type: 'button' },
      });
      const oPair = resolveBilingualPair(lang, optText, enQ?.options[oIdx]);
      btn.appendChild(document.createTextNode(`${letters[oIdx]}. ${oPair.primary}`));
      if (oPair.secondary) {
        btn.appendChild(el('span', { className: 'bilingual-secondary', text: oPair.secondary }));
      }
      btn.addEventListener('click', () => {
        answersMap.set(key, oIdx);
        onRerender();
      });
      optList.appendChild(btn);
    });
    card.appendChild(optList);

    if (answered) {
      const fb = el('div', { className: 'quiz-feedback' });
      fb.appendChild(
        el('strong', {
          text:
            chosen === q.answerIndex
              ? pickLangText(lang, '回答正确', 'Correct')
              : pickLangText(lang, `回答有误 · 正确答案：${letters[q.answerIndex]}`, `Incorrect · Answer: ${letters[q.answerIndex]}`),
        })
      );
      const expSpan = el('span');
      appendBilingualText(
        expSpan,
        lang,
        q.explanation,
        enQ?.explanation ?? (lang !== 'zh' ? localizeGeneratedBoilerplate(q.explanation, 'en') : undefined)
      );
      fb.appendChild(expSpan);
      if (q.trapNote) {
        const trapDiv = el('div', { className: 'callout-pitfall' });
        trapDiv.appendChild(
          el('span', {
            className: 'callout-label',
            text: pickLangText(lang, '干扰项拆解', 'Distractor Trap'),
          })
        );
        appendBilingualText(trapDiv, lang, q.trapNote, enQ?.trapNote);
        fb.appendChild(trapDiv);
      }
      card.appendChild(fb);
    }

    list.appendChild(card);
  });

  sec.appendChild(list);
  return sec;
}
