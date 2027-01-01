#!/usr/bin/env node
/**
 * FinDeck Mobile Layout & Visual Regression Gate (Zero-Dependency CDP)
 *
 * Enforces 13 strict mobile layout invariants across 360x780, 390x844, 640x360 & 768x1024 viewports,
 * ZH / Bilingual (bi) / EN language modes, Light & Dark themes, and every major view
 * (Hub, Materials + Notice Banner + Directory + Original + Upload Drawer + Empty State + User Doc 4-Action Controls,
 * Notes + Tables + Split, Flashcards + Flipped Rating Bar, Quiz, Tools Directory + Focused Sandbox 4-level Breadcrumb,
 * Submissions Modal).
 *
 * Usage:
 *   node scripts/mobile-layout-audit.mjs [--shots-dir <dir>]
 *   Or import { runMobileLayoutAuditSuite, MOBILE_LAYOUT_AUDIT_EXPR } from './mobile-layout-audit.mjs'
 */

import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

/**
 * In-page DOM geometry & visual hygiene probe evaluated via CDP Runtime.evaluate.
 * Returns { vw, scrollWidth, issueCount, issues } — zero issues required to pass.
 */
export const MOBILE_LAYOUT_AUDIT_EXPR = `
  if (document.fonts && document.fonts.ready) {
    try { await document.fonts.ready; } catch {}
  }
  const issues = [];
  const vw = window.innerWidth;
  const isVisible = (el) => {
    if (!el || el.nodeType !== 1) return false;
    const st = getComputedStyle(el);
    if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0.5 && r.height > 0.5;
  };
  const visibleText = (el) => {
    let out = '';
    for (const node of el.childNodes) {
      if (node.nodeType === 3) {
        out += node.textContent || '';
      } else if (node.nodeType === 1 && isVisible(node)) {
        out += visibleText(node);
      }
    }
    return out.trim();
  };
  const isInsideScrollX = (el) => {
    let p = el.parentElement;
    while (p && p !== document.body) {
      const st = getComputedStyle(p);
      if ((st.overflowX === 'auto' || st.overflowX === 'scroll') && p.scrollWidth > p.clientWidth + 2) {
        return true;
      }
      p = p.parentElement;
    }
    return false;
  };

  // 1. Document-level horizontal overflow
  if (document.documentElement.scrollWidth > vw) {
    issues.push({ kind: 'doc-overflow', scrollWidth: document.documentElement.scrollWidth, vw });
  }

  // 2. Desktop keyboard shortcut cap badges visible on mobile
  for (const kbd of document.querySelectorAll('.search-kbd, .hub-dir-kbd')) {
    if (isVisible(kbd)) {
      issues.push({ kind: 'mobile-kbd-visible', cls: kbd.className, text: kbd.textContent });
    }
  }

  // 3. Visible desktop shortcut instructions on mobile (ignores hidden .desktop-only-hint spans)
  const shortcutRe = new RegExp('快捷键|Space\\\\s*/\\\\s*Enter|Shift\\\\+Enter|Ctrl\\\\+F|Shortcuts:|\\\\(Esc\\\\)', 'i');
  for (const node of document.querySelectorAll('button, .view-subtitle, .materials-dir-collapsed-text, .kp-title-sub, .orig-snippets-title, .search-hit-meta')) {
    if (!isVisible(node)) continue;
    const t = visibleText(node);
    if (shortcutRe.test(t)) {
      issues.push({ kind: 'desktop-shortcut-copy-on-mobile', cls: node.className, text: t.slice(0, 70) });
    }
  }

  // 4. Placeholder truncation measurement via Canvas 2D
  const canvas = document.createElement('canvas');
  const ctx2d = canvas.getContext('2d');
  for (const inp of document.querySelectorAll('input[placeholder]')) {
    if (!isVisible(inp)) continue;
    const ph = inp.getAttribute('placeholder') || '';
    if (!ph) continue;
    const st = getComputedStyle(inp);
    ctx2d.font = st.font || (st.fontWeight + ' ' + st.fontSize + ' ' + st.fontFamily);
    const textW = ctx2d.measureText(ph).width;
    const rectW = inp.getBoundingClientRect().width;
    const availW =
      rectW -
      parseFloat(st.borderLeftWidth) -
      parseFloat(st.borderRightWidth) -
      parseFloat(st.paddingLeft) -
      parseFloat(st.paddingRight);
    if (availW > 40 && textW > availW + 2) {
      issues.push({
        kind: 'placeholder-truncated',
        selector: inp.getAttribute('data-search') || inp.getAttribute('data-input') || inp.className,
        placeholder: ph,
        textW: Math.round(textW),
        availW: Math.round(availW),
      });
    }
  }

  // 5. Banner tight-gap / zero-gap collision with immediately following visible sibling
  for (const banner of document.querySelectorAll('.info-banner, .error-banner')) {
    if (!isVisible(banner)) continue;
    const br = banner.getBoundingClientRect();
    let next = banner.nextElementSibling;
    while (next && !isVisible(next)) next = next.nextElementSibling;
    if (next) {
      const nr = next.getBoundingClientRect();
      const gap = Math.round(nr.top - br.bottom);
      if (gap < 6) {
        issues.push({
          kind: 'banner-tight-gap',
          gap,
          bannerCls: banner.className,
          nextCls: next.className,
        });
      }
    }
  }

  // 6. Flex-wrap toolbar orphan-wrap check
  const wrapContainers = document.querySelectorAll(
    '.materials-action-bar, .materials-secondary-actions, .materials-dir-controls, .materials-reader-controls, .materials-reader-actions, .orig-pane-actions, .kp-actions, .sandbox-focus-bar, .upload-header-actions, .submissions-header-actions, .live-i18n-actions, .decision-filter-row, .paste-json-bar'
  );
  for (const box of wrapContainers) {
    if (!isVisible(box)) continue;
    const st = getComputedStyle(box);
    if (st.display.includes('grid') || st.flexDirection === 'column') continue;
    const kids = Array.from(box.children).filter(isVisible);
    if (kids.length < 3) continue;
    const rows = [];
    for (const k of kids) {
      const r = k.getBoundingClientRect();
      let row = rows.find((rw) => Math.abs(rw.top - r.top) < 12);
      if (!row) {
        row = { top: r.top, items: [] };
        rows.push(row);
      }
      row.items.push({ text: visibleText(k).slice(0, 24), w: Math.round(r.width) });
    }
    if (rows.length >= 2) {
      const last = rows[rows.length - 1];
      const boxW = box.getBoundingClientRect().width;
      const lastW = last.items.reduce((s, i) => s + i.w, 0);
      if (last.items.length === 1 && lastW < boxW * 0.55) {
        issues.push({
          kind: 'orphan-wrap',
          cls: box.className,
          rows: rows.map((rw) => rw.items.map((i) => i.text)),
        });
      }
    }
  }

  // 7. Filter strip health: no mixed dimensions, no clipped active pill, no tall >92px multi-row wall
  for (const strip of document.querySelectorAll('.filter-strip, .materials-doctype-strip, .materials-format-strip, .course-mod-filter-strip')) {
    if (!isVisible(strip)) continue;
    const sr = strip.getBoundingClientRect();
    const st = getComputedStyle(strip);
    if (strip.querySelector('[data-mat-doctype]') && strip.querySelector('[data-mat-fmt]')) {
      issues.push({ kind: 'mixed-filter-dimensions', cls: strip.className });
    }
    if (strip.scrollWidth > strip.clientWidth + 2) {
      const btns = Array.from(strip.querySelectorAll('button, .pill-btn')).filter(isVisible);
      const clippedActive = btns.filter((b) => {
        if (!b.classList.contains('active')) return false;
        const br = b.getBoundingClientRect();
        return br.left < sr.right && br.right > sr.right - 8;
      });
      if (clippedActive.length > 0) {
        issues.push({
          kind: 'clipped-active-pill',
          cls: strip.className,
          texts: clippedActive.map((b) => visibleText(b)),
        });
      }
    }
    if (st.flexWrap === 'wrap' && sr.height > 92) {
      issues.push({
        kind: 'tall-wrapped-filter-strip',
        cls: strip.className,
        height: Math.round(sr.height),
      });
    }
  }

  // 8. Squished vertical pill / breadcrumb / table header check (prevents "量/化/沙/盒", "0%/ACC", "对/比/维/度")
  for (const pill of document.querySelectorAll('.status-pill, .mode-badge, .breadcrumb-link, .breadcrumb-btn, .materials-doctype-strip .pill-btn')) {
    if (!isVisible(pill)) continue;
    const r = pill.getBoundingClientRect();
    if (r.height > 36) {
      issues.push({
        kind: 'squished-vertical-element',
        cls: pill.className,
        text: visibleText(pill).slice(0, 24),
        width: Math.round(r.width),
        height: Math.round(r.height),
      });
    }
  }
  for (const th of document.querySelectorAll('.broadsheet-table th')) {
    if (!isVisible(th)) continue;
    const t = visibleText(th);
    const r = th.getBoundingClientRect();
    if (t.length >= 2 && t.length <= 10 && r.height > 44 && r.width < 46) {
      issues.push({
        kind: 'squished-table-header',
        text: t,
        width: Math.round(r.width),
        height: Math.round(r.height),
      });
    }
    if (r.width > vw * 0.88) {
      issues.push({
        kind: 'oversized-table-header',
        text: t.slice(0, 32),
        width: Math.round(r.width),
        vw,
      });
    }
  }

  // 9. Visible non-scrollable controls overflowing viewport right edge
  for (const el of document.querySelectorAll('button, a, input, select, .card, .btn, .segmented')) {
    if (!isVisible(el) || isInsideScrollX(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.right > vw + 2) {
      issues.push({
        kind: 'element-right-overflow',
        tag: el.tagName,
        cls: el.className,
        text: visibleText(el).slice(0, 24),
        right: Math.round(r.right),
        vw,
      });
    }
  }

  // 10. Mobile header & bottom nav geometry + collision guard
  const header = document.querySelector('.mobile-header');
  if (isVisible(header)) {
    const hRect = header.getBoundingClientRect();
    if (hRect.height > 58) {
      issues.push({ kind: 'mobile-header-tall', height: Math.round(hRect.height) });
    }
    const brandR = document.querySelector('.mobile-brand-btn')?.getBoundingClientRect();
    const ctrlR = document.querySelector('.mobile-header-controls')?.getBoundingClientRect();
    if (brandR && ctrlR && brandR.right > ctrlR.left - 2) {
      issues.push({ kind: 'mobile-header-overlap', brandRight: Math.round(brandR.right), ctrlLeft: Math.round(ctrlR.left) });
    }
  }
  const navBtns = Array.from(document.querySelectorAll('.mobile-bottom-nav .mobile-nav-btn')).filter(isVisible);
  for (let i = 1; i < navBtns.length; i += 1) {
    const prev = navBtns[i - 1].getBoundingClientRect();
    const cur = navBtns[i].getBoundingClientRect();
    if (prev.right > cur.left + 1) {
      issues.push({ kind: 'mobile-nav-overlap', index: i });
    }
  }

  // 11. Flex-column empty void guard (catches flex-basis turning into huge blank height when flex-direction switches to column)
  for (const hdr of document.querySelectorAll('.view-header')) {
    if (!isVisible(hdr)) continue;
    for (const child of Array.from(hdr.children).filter(isVisible)) {
      const grandKids = Array.from(child.children).filter(isVisible);
      if (grandKids.length === 0) continue;
      const cr = child.getBoundingClientRect();
      let minTop = Infinity;
      let maxBot = -Infinity;
      for (const gk of grandKids) {
        const gr = gk.getBoundingClientRect();
        if (gr.top < minTop) minTop = gr.top;
        if (gr.bottom > maxBot) maxBot = gr.bottom;
      }
      const contentH = maxBot - minTop;
      if (cr.height - contentH > 64) {
        issues.push({
          kind: 'header-empty-void',
          cls: child.className,
          boxHeight: Math.round(cr.height),
          contentHeight: Math.round(contentH),
        });
      }
    }
  }

  // 12. Internal button / fixed-grid cell text clipping (scrollWidth > clientWidth)
  for (const ctl of document.querySelectorAll(
    '.materials-doctype-strip .pill-btn, .materials-secondary-actions .btn, .materials-primary-cta, .materials-dir-controls-secondary .btn, .status-pill, .mode-badge, .breadcrumb-link, .breadcrumb-btn'
  )) {
    if (!isVisible(ctl)) continue;
    if (ctl.scrollWidth > ctl.clientWidth + 2) {
      issues.push({
        kind: 'internal-text-clip',
        cls: ctl.className,
        text: visibleText(ctl).slice(0, 28),
        scrollWidth: ctl.scrollWidth,
        clientWidth: ctl.clientWidth,
      });
    }
  }

  // 13. Touch target minimum size guard on touch / mobile viewports (<960px)
  if (vw < 960) {
    for (const tgt of document.querySelectorAll(
      '.materials-notice-dismiss, .materials-primary-cta, .materials-secondary-actions .btn, .materials-doctype-strip .pill-btn, .materials-format-strip .pill-btn, .materials-dir-controls-secondary .btn, .materials-dir-search-clear, .orig-search-clear, .course-mod-filter-strip .pill-btn, .mobile-nav-btn'
    )) {
      if (!isVisible(tgt)) continue;
      const r = tgt.getBoundingClientRect();
      if (r.width < 28 || r.height < 28) {
        issues.push({
          kind: 'tiny-touch-target',
          cls: tgt.className,
          text: visibleText(tgt).slice(0, 20),
          width: Math.round(r.width),
          height: Math.round(r.height),
        });
      }
    }
  }

  return {
    vw,
    scrollWidth: document.documentElement.scrollWidth,
    issueCount: issues.length,
    issues,
  };
`;

function assert(cond, message) {
  if (!cond) throw new Error(message);
}

/**
 * Runs the comprehensive mobile layout regression suite on an already-loaded FinDeck page via CDP.
 * Returns { screenshots: string[], checks: Record<string, any> }.
 */
export async function runMobileLayoutAuditSuite(cdp, shotDir, { captureAll = true } = {}) {
  const screenshots = [];
  const checks = {};

  const recordCheck = async (label, { takeShot = captureAll } = {}) => {
    await delay(220);
    const res = await cdp.evaluate(MOBILE_LAYOUT_AUDIT_EXPR);
    checks[label] = res;
    if (takeShot && shotDir) {
      const outPath = path.join(shotDir, `mobile-audit-${label}.png`);
      await cdp.screenshot(outPath);
      screenshots.push(outPath);
    }
    assert(
      res.issueCount === 0,
      `[mobile-layout-audit] "${label}" failed with ${res.issueCount} issue(s):\n${JSON.stringify(res.issues, null, 2)}`
    );
  };

  const switchLang = async (langKey) => {
    await cdp.evaluate(`
      document.querySelector('.mobile-header-controls [data-lang="${langKey}"]')?.click();
      await new Promise((r) => setTimeout(r, 220));
    `);
  };

  const switchMobileTab = async (tabKey) => {
    await cdp.evaluate(`
      window.scrollTo(0, 0);
      document.querySelector('.mobile-bottom-nav [data-tab="${tabKey}"]')?.click();
      await new Promise((r) => setTimeout(r, 380));
    `);
  };

  const ensureTheme = async (targetTheme) => {
    const actual = await cdp.evaluate(`
      const cur = document.documentElement.getAttribute('data-theme') || 'light';
      if (cur !== '${targetTheme}') {
        document.querySelector('.mobile-header-controls [data-action="toggle-theme"]')?.click();
        await new Promise((r) => setTimeout(r, 180));
      }
      return document.documentElement.getAttribute('data-theme') || 'light';
    `);
    assert(
      actual === targetTheme,
      `[mobile-layout-audit] Expected data-theme="${targetTheme}", got "${actual}"`
    );
  };

  // --- Viewport A: 360x780 (Ultra-narrow WeChat / HarmonyOS / Android viewport) ---
  await cdp.setViewport(360, 780, true);
  await ensureTheme('light');
  await switchLang('zh');
  await switchMobileTab('hub');
  const hasRemovedBuiltinPolicy = await cdp.evaluate(`
    return Boolean(document.querySelector('[data-hub-row="builtin-policy-academic-guide"]'));
  `);
  assert(!hasRemovedBuiltinPolicy, '[mobile-layout-audit] Removed built-in policy guide must not appear in Hub');
  await recordCheck('360-hub-zh');

  // Materials + Passcode status notice banner (reproduces real user phone flow!)
  await switchMobileTab('materials');
  // Safety guard: never hit a live cloud backend during automated mobile layout stress tests
  await cdp.evaluate(`
    const badge = document.querySelector('[data-materials-mode="cloud"]');
    if (badge) {
      document.querySelector('[data-action="toggle-cloud-panel"]')?.click();
      await new Promise((r) => setTimeout(r, 180));
      const disc = Array.from(document.querySelectorAll('.materials-drawer .btn-danger'))[0];
      if (disc) {
        disc.click();
        await new Promise((r) => setTimeout(r, 260));
      }
      document.querySelector('[data-action="dismiss-materials-notice"]')?.click();
      await new Promise((r) => setTimeout(r, 120));
    }
  `);
  await cdp.evaluate(`
    document.querySelector('[data-action="toggle-passcode-panel"]')?.click();
    await new Promise((r) => setTimeout(r, 180));
    const inp = document.querySelector('[data-input="passcode-unlock"]');
    if (inp) { inp.value = 'demo1234'; inp.dispatchEvent(new Event('input', { bubbles: true })); }
    document.querySelector('[data-action="apply-passcode"]')?.click();
    await new Promise((r) => setTimeout(r, 380));
  `);
  await recordCheck('360-materials-banner-zh');

  // Verify dismiss button on notice banner works cleanly
  const noticeDismissed = await cdp.evaluate(`
    const btn = document.querySelector('[data-action="dismiss-materials-notice"]');
    if (!btn) return false;
    btn.click();
    await new Promise((r) => setTimeout(r, 150));
    return !document.querySelector('.materials-notice-banner');
  `);
  assert(noticeDismissed, '[mobile-layout-audit] Materials status notice dismiss button failed');

  // Materials Empty State before any upload (360px)
  await recordCheck('360-materials-empty-zh', { takeShot: false });

  // Materials Upload Drawer + Synthetic User Doc (Long Title + 25-char Wide Table Header + 4-Button Reader Controls + Delete Confirm)
  await cdp.evaluate(`
    window.scrollTo(0, 0);
    document.querySelector('[data-action="toggle-upload-panel"]')?.click();
    await new Promise((r) => setTimeout(r, 220));
  `);
  await recordCheck('360-materials-upload-zh', { takeShot: false });

  const syntheticSaved = await cdp.evaluate(`
    const fileInput = document.querySelector('input[data-input="material-file"]');
    if (!fileInput) return false;
    const mdBody = [
      '# 长期股权投资权益法与成本法转换及合并报表抵销分录完整实务手册',
      '',
      '| 极端情景下的超长财务指标对比核算维度与会计确认标准说明 | 成本法核算口径 | 权益法调整口径 |',
      '| --- | --- | --- |',
      '| 初始投资成本与可辨认净资产公允价值份额差额 | 按实际支付对价入账 | 负商誉计入营业外收入 |',
      '| 被投资单位宣告分派现金股利或利润 | 确认为当期投资收益 | 冲减长期股权投资账面价值 |',
      '',
      '## 核心考点速查',
      '- 合并报表层面需按权益法追调并对内部交易未实现损益进行抵销。',
    ].join('\\n');
    const file = new File([mdBody], 'long-title-wide-table-stress.md', { type: 'text/markdown' });
    const dt = new DataTransfer();
    dt.items.add(file);
    fileInput.files = dt.files;
    fileInput.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 380));
    const saveBtn = document.querySelector('[data-action="publish-material"]');
    if (!saveBtn) return false;
    saveBtn.click();
    await new Promise((r) => setTimeout(r, 420));
    return Boolean(document.querySelector('[data-action="edit-material"]'));
  `);
  assert(syntheticSaved, '[mobile-layout-audit] Failed to publish synthetic user document for stress test');

  // Switch to Original rendered Markdown view to verify 25-char wide table header + 4-button user doc controls
  await cdp.evaluate(`
    document.querySelector('[data-reader-mode="original"]')?.click();
    await new Promise((r) => setTimeout(r, 260));
    document.querySelector('[data-pane="original"]')?.scrollIntoView({ behavior: 'instant', block: 'start' });
  `);
  await recordCheck('360-materials-original-zh');

  await cdp.evaluate(`window.scrollTo(0, 0);`);
  await recordCheck('360-materials-userdoc-zh');

  // Trigger delete confirmation state (5-button reader controls) then cancel so synthetic doc stays active for bi/en & 390/640/768 checks
  await cdp.evaluate(`
    document.querySelector('[data-reader-mode="analysis"]')?.click();
    await new Promise((r) => setTimeout(r, 220));
    document.querySelector('[data-action="delete-material"]')?.click();
    await new Promise((r) => setTimeout(r, 180));
  `);
  await recordCheck('360-materials-delete-confirm-zh', { takeShot: false });

  await cdp.evaluate(`
    const cancelBtn = Array.from(document.querySelectorAll('.materials-reader-actions button')).find(
      (b) => (b.textContent || '').trim() === '取消'
    );
    cancelBtn?.click();
    await new Promise((r) => setTimeout(r, 160));
  `);

  // Materials in Bilingual (bi) & English (en) on 360px
  await switchLang('bi');
  await cdp.evaluate(`window.scrollTo(0, 0);`);
  await recordCheck('360-materials-bi');

  await switchLang('en');
  await cdp.evaluate(`window.scrollTo(0, 0);`);
  await recordCheck('360-materials-en');

  // Back to ZH for remaining views
  await switchLang('zh');

  // Notes (check compact header + table headers not squished + split visual)
  await switchMobileTab('notes');
  await recordCheck('360-notes-zh');

  await cdp.evaluate(`
    document.querySelector('[data-action="toggle-notes-split"]')?.click();
    await new Promise((r) => setTimeout(r, 320));
  `);
  await recordCheck('360-notes-split-zh');
  await cdp.evaluate(`
    document.querySelector('[data-action="toggle-notes-split"]')?.click();
    await new Promise((r) => setTimeout(r, 200));
  `);

  // Flashcards (verify filter strip is single-row scrollable, card visible above fold, flipped rating bar intact)
  await switchMobileTab('cards');
  await recordCheck('360-cards-zh');

  await cdp.evaluate(`
    document.querySelector('[data-action="flip-card"]')?.click();
    await new Promise((r) => setTimeout(r, 200));
  `);
  await recordCheck('360-cards-flipped-zh', { takeShot: false });

  // Quiz (verify 0% ACC pill never wraps + filter strip single-row, ZH & Bilingual stress)
  await switchMobileTab('quiz');
  await recordCheck('360-quiz-zh');

  await switchLang('bi');
  await recordCheck('360-quiz-bi', { takeShot: false });
  await switchMobileTab('hub');
  await recordCheck('360-hub-bi', { takeShot: false });
  await switchLang('zh');

  // Tools Directory + Focused Sandbox (verify 4-level breadcrumb .breadcrumb-link never squishes vertically)
  await switchMobileTab('tools');
  await recordCheck('360-tools-dir-zh');

  await cdp.evaluate(`
    document.querySelector('.sandbox-dir-leaf')?.click();
    await new Promise((r) => setTimeout(r, 340));
  `);
  await recordCheck('360-tools-sandbox-zh');

  // Submissions Modal (verify clean header & no "(Esc)" copy on mobile)
  await switchMobileTab('hub');
  await switchMobileTab('materials');
  await cdp.evaluate(`
    document.querySelector('[data-action="open-submit-portal"]')?.click();
    await new Promise((r) => setTimeout(r, 260));
  `);
  await recordCheck('360-submissions-zh');
  await cdp.evaluate(`
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 160));
  `);

  // --- Viewport B: 390x844 (Mainstream phone Light & Dark with explicit data-theme assertions) ---
  await cdp.setViewport(390, 844, true);
  await ensureTheme('light');
  await cdp.evaluate(`window.scrollTo(0, 0);`);
  await recordCheck('390-materials-light-zh');

  await ensureTheme('dark');
  await recordCheck('390-materials-dark-zh');

  // Restore Light theme before landscape & tablet boundary checks
  await ensureTheme('light');

  // --- Viewport C: 640x360 (Mobile Landscape breakpoint edge) & 768x1024 (Tablet Portrait) ---
  await cdp.setViewport(640, 360, true);
  await cdp.evaluate(`window.scrollTo(0, 0);`);
  await recordCheck('640-materials-landscape-zh');

  await cdp.setViewport(768, 1024, true);
  await cdp.evaluate(`window.scrollTo(0, 0);`);
  await recordCheck('768-materials-tablet-zh');

  // Clean up synthetic document so audit leaves IndexedDB tidy
  await cdp.evaluate(`
    document.querySelector('[data-action="delete-material"]')?.click();
    await new Promise((r) => setTimeout(r, 160));
    document.querySelector('[data-action="confirm-delete-material"]')?.click();
    await new Promise((r) => setTimeout(r, 260));
    document.querySelector('[data-action="dismiss-materials-notice"]')?.click();
    await new Promise((r) => setTimeout(r, 120));
  `);

  await switchMobileTab('hub');

  return { screenshots, checks };
}

// --- Standalone CLI Runner (`npm run verify:mobile`) ---
async function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        server.close(() => reject(new Error('Failed to acquire free TCP port')));
        return;
      }
      const { port } = addr;
      server.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

function findBrowserExecutable() {
  const candidates = [];
  if (process.env.CHROME_PATH) candidates.push(process.env.CHROME_PATH);
  if (process.platform === 'win32') {
    const pf86 = process.env['ProgramFiles(x86)'] || '';
    const pf = process.env.ProgramFiles || '';
    const localApp = process.env.LOCALAPPDATA || '';
    candidates.push(
      path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(localApp, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(localApp, 'Microsoft', 'Edge', 'Application', 'msedge.exe')
    );
  } else if (process.platform === 'darwin') {
    candidates.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'
    );
  } else {
    candidates.push('google-chrome', 'chromium', 'chromium-browser', 'microsoft-edge');
  }
  for (const c of candidates) {
    if (!c) continue;
    if (path.isAbsolute(c)) {
      if (fs.existsSync(c)) return c;
    } else {
      try {
        const resolved = execFileSync('which', [c], { encoding: 'utf8' }).trim();
        if (resolved) return resolved;
      } catch {}
    }
  }
  throw new Error('No Edge/Chrome executable found. Set CHROME_PATH.');
}

function killProcessTree(child) {
  if (!child || child.killed || typeof child.pid !== 'number') return;
  try {
    if (process.platform === 'win32') {
      execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      child.kill('SIGTERM');
    }
  } catch {
    try { child.kill('SIGKILL'); } catch {}
  }
}

async function waitForHttpOk(url, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {}
    await delay(150);
  }
  throw new Error(`Timed out waiting for preview server at ${url}`);
}

async function waitForDevToolsPort(userDataDir, stderrLines, timeoutMs = 15000) {
  const portFile = path.join(userDataDir, 'DevToolsActivePort');
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (fs.existsSync(portFile)) {
      const p = Number(fs.readFileSync(portFile, 'utf8').trim().split(/\r?\n/)[0]);
      if (Number.isInteger(p) && p > 0) return p;
    }
    for (const line of stderrLines) {
      const m = /DevTools listening on ws:\/\/[^:]+:(\d+)\//i.exec(line);
      if (m) return Number(m[1]);
    }
    await delay(100);
  }
  throw new Error(`Timed out waiting for DevTools port.\n${stderrLines.join('\n')}`);
}

class StandaloneCdp {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.loadWaiters = [];
    this.ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data));
      if (typeof msg.id === 'number') {
        const entry = this.pending.get(msg.id);
        if (entry) {
          this.pending.delete(msg.id);
          if (msg.error) entry.reject(new Error(`CDP ${entry.method}: ${msg.error.message}`));
          else entry.resolve(msg.result);
        }
        return;
      }
      if (msg.method === 'Page.loadEventFired') {
        while (this.loadWaiters.length > 0) this.loadWaiters.shift()();
      }
    });
  }
  async open() {
    if (this.ws.readyState === WebSocket.OPEN) return;
    await new Promise((res, rej) => {
      this.ws.addEventListener('open', res, { once: true });
      this.ws.addEventListener('error', rej, { once: true });
    });
  }
  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async navigate(url) {
    const loaded = new Promise((r) => this.loadWaiters.push(r));
    await this.send('Page.navigate', { url });
    await Promise.race([loaded, delay(5000)]);
    await delay(350);
  }
  async evaluate(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression: `(async () => { ${expression} })()`,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text);
    }
    return res.result?.value;
  }
  async setViewport(width, height, mobile) {
    await this.send('Emulation.setDeviceMetricsOverride', {
      width, height, deviceScaleFactor: mobile ? 2 : 1, mobile,
    });
    await delay(200);
  }
  async screenshot(outPath) {
    const res = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(outPath, Buffer.from(res.data, 'base64'));
  }
  close() { try { this.ws.close(); } catch {} }
}

async function runCli() {
  assert(
    fs.existsSync(path.join(DIST_DIR, 'index.html')),
    'dist/index.html not found. Run `npm run build` first.'
  );
  const args = process.argv.slice(2);
  const shotsIdx = args.indexOf('--shots-dir');
  const shotDir =
    shotsIdx >= 0 && args[shotsIdx + 1]
      ? path.resolve(args[shotsIdx + 1])
      : fs.mkdtempSync(path.join(os.tmpdir(), 'findeck-mobile-shots-'));
  fs.mkdirSync(shotDir, { recursive: true });

  const browserBin = findBrowserExecutable();
  const previewPort = await getFreePort();
  const baseUrl = `http://127.0.0.1:${previewPort}/`;
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'findeck-mobile-profile-'));

  let previewProc = null;
  let browserProc = null;
  let cdp = null;

  try {
    const viteJs = path.join(ROOT_DIR, 'node_modules', 'vite', 'bin', 'vite.js');
    previewProc = spawn(
      process.execPath,
      [viteJs, 'preview', '--port', String(previewPort), '--strictPort', '--host', '127.0.0.1'],
      { cwd: ROOT_DIR, stdio: 'ignore' }
    );
    await waitForHttpOk(baseUrl);

    const stderrLines = [];
    browserProc = spawn(
      browserBin,
      [
        '--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
        '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0',
        `--user-data-dir=${userDataDir}`, '--window-size=390,844', 'about:blank',
      ],
      { stdio: ['ignore', 'ignore', 'pipe'] }
    );
    browserProc.stderr.on('data', (c) => {
      for (const l of String(c).split(/\r?\n/)) if (l.trim()) stderrLines.push(l.trim());
    });

    const devToolsPort = await waitForDevToolsPort(userDataDir, stderrLines);
    const targets = await (await fetch(`http://127.0.0.1:${devToolsPort}/json/list`)).json();
    const pageTarget = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
    assert(pageTarget, 'No inspectable page target returned by CDP');

    cdp = new StandaloneCdp(pageTarget.webSocketDebuggerUrl);
    await cdp.open();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.navigate(baseUrl);

    const result = await runMobileLayoutAuditSuite(cdp, shotDir, { captureAll: true });
    console.log(
      `[verify:mobile] PASS — ${Object.keys(result.checks).length} mobile states verified (360x780 & 390x844, ZH/BI/EN, Light/Dark), 0 layout defects.`
    );
    console.log('[verify:mobile] Screenshots for visual inspection:');
    for (const s of result.screenshots) {
      console.log(`  - ${s}`);
    }
  } finally {
    if (cdp) cdp.close();
    killProcessTree(browserProc);
    killProcessTree(previewProc);
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  runCli().catch((err) => {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('[verify:mobile] FAILED:', msg);
    if (process.env.GITHUB_ACTIONS === 'true') {
      const compact = msg.replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').slice(0, 1500);
      console.log(`::error title=verify:mobile::${compact}`);
    }
    process.exit(1);
  });
}
