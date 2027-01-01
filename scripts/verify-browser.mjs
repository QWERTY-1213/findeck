#!/usr/bin/env node
/**
 * FinDeck v3.0 Zero-Dependency Headless Browser E2E & Visual Smoke Verifier
 *
 * Uses Node.js built-ins + Chrome DevTools Protocol (CDP):
 *   1. Verifies Desktop (1440x900) and Mobile (390x844) across Light & Dark themes
 *   2. Verifies Navigation Hub landing page, domain partition filters, flagship Course + Policy cards, and unified directory tree
 *   3. Verifies Policy 6-Panel Engine: deep-jump from Hub -> Red Lines -> 10s Decision Matrix filter -> Checklist persistence -> Clause Anchor jump -> Breadcrumb back to Hub
 *   4. Verifies Cross-Library Global Search (`/`) hitting BOTH Course (`BSM`) and Policy (`缓考`)
 *   5. Verifies all 4 Flagship Course modules (Notes + SVG, SM-2 Flashcards, Quiz + KP jump, 5 Quantitative Sandboxes + SVGs)
 *   6. Verifies Dual-Channel Import: `.findeck.json` Agent Pack import AND raw `.md` upload with dual-pane verification
 *   7. Asserts 0 console.error, 0 Runtime.exceptionThrown, 0 horizontal overflow across every viewport/theme
 */

import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { runMobileLayoutAuditSuite } from './mobile-layout-audit.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

function assert(cond, message) {
  if (!cond) {
    throw new Error(message);
  }
}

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
      server.close((err) => {
        if (err) reject(err);
        else resolve(port);
      });
    });
  });
}

function findBrowserExecutable() {
  const candidates = [];
  if (process.env.CHROME_PATH) {
    candidates.push(process.env.CHROME_PATH);
  }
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

  for (const candidate of candidates) {
    if (!candidate) continue;
    if (path.isAbsolute(candidate)) {
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    } else {
      try {
        const resolved = execFileSync('which', [candidate], { encoding: 'utf8' }).trim();
        if (resolved) return resolved;
      } catch {
        // continue
      }
    }
  }
  throw new Error(
    'No Edge/Chrome executable found. Set CHROME_PATH environment variable to Chromium/Chrome/Edge binary.'
  );
}

function killProcessTree(child) {
  if (!child || child.killed || typeof child.pid !== 'number') {
    return;
  }
  try {
    if (process.platform === 'win32') {
      execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
        stdio: 'ignore',
      });
    } else {
      child.kill('SIGTERM');
    }
  } catch {
    try {
      child.kill('SIGKILL');
    } catch {
      // ignore
    }
  }
}

async function waitForHttpOk(url, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await delay(150);
  }
  throw new Error(`Timed out waiting for preview server at ${url}`);
}

async function waitForDevToolsPort(userDataDir, stderrLines, timeoutMs = 15000) {
  const portFile = path.join(userDataDir, 'DevToolsActivePort');
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (fs.existsSync(portFile)) {
      const content = fs.readFileSync(portFile, 'utf8').trim();
      const [portStr] = content.split(/\r?\n/);
      const port = Number(portStr);
      if (Number.isInteger(port) && port > 0) {
        return port;
      }
    }
    for (const line of stderrLines) {
      const m = /DevTools listening on ws:\/\/[^:]+:(\d+)\//i.exec(line);
      if (m) {
        return Number(m[1]);
      }
    }
    await delay(100);
  }
  throw new Error(
    `Timed out waiting for headless browser DevTools port. Stderr:\n${stderrLines.join('\n')}`
  );
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.consoleErrors = [];
    this.exceptions = [];
    this.externalRequests = [];
    this.failedAssetRequests = [];
    this.loadWaiters = [];

    this.ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data));
      if (typeof msg.id === 'number') {
        const entry = this.pending.get(msg.id);
        if (entry) {
          this.pending.delete(msg.id);
          if (msg.error) {
            entry.reject(new Error(`CDP ${entry.method}: ${msg.error.message}`));
          } else {
            entry.resolve(msg.result);
          }
        }
        return;
      }

      if (msg.method === 'Network.requestWillBeSent') {
        const url = String(msg.params?.request?.url || '');
        if (
          url &&
          !url.startsWith('http://127.0.0.1:') &&
          !url.startsWith('http://localhost:') &&
          !url.startsWith('blob:') &&
          !url.startsWith('data:') &&
          !url.startsWith('about:')
        ) {
          this.externalRequests.push(url);
        }
      } else if (msg.method === 'Network.responseReceived') {
        const res = msg.params?.response;
        const url = String(res?.url || '');
        const status = Number(res?.status || 0);
        if (
          status >= 400 &&
          (url.startsWith('http://127.0.0.1:') || url.startsWith('http://localhost:'))
        ) {
          this.failedAssetRequests.push(`${status} ${url}`);
        }
      } else if (msg.method === 'Runtime.exceptionThrown') {
        const desc =
          msg.params?.exceptionDetails?.exception?.description ||
          msg.params?.exceptionDetails?.text ||
          'Unknown Runtime exception';
        this.exceptions.push(desc);
      } else if (msg.method === 'Runtime.consoleAPICalled') {
        if (msg.params?.type === 'error') {
          const text = (msg.params.args || [])
            .map((a) => a.value ?? a.description ?? a.type)
            .join(' ');
          this.consoleErrors.push(text || 'console.error');
        }
      } else if (msg.method === 'Log.entryAdded') {
        if (msg.params?.entry?.level === 'error') {
          this.consoleErrors.push(msg.params.entry.text || 'Log.entryAdded error');
        }
      } else if (msg.method === 'Page.loadEventFired') {
        while (this.loadWaiters.length > 0) {
          this.loadWaiters.shift()();
        }
      }
    });
  }

  async open() {
    if (this.ws.readyState === WebSocket.OPEN) return;
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', (err) => reject(err), { once: true });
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
    const loaded = new Promise((resolve) => this.loadWaiters.push(resolve));
    await this.send('Page.navigate', { url });
    await Promise.race([loaded, delay(5000)]);
    await delay(300);
  }

  async evaluate(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression: `(async () => { ${expression} })()`,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(
        res.exceptionDetails.exception?.description ||
          res.exceptionDetails.text ||
          'Evaluation failed'
      );
    }
    return res.result?.value;
  }

  async setViewport(width, height, mobile) {
    await this.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: mobile ? 2 : 1,
      mobile,
    });
    await delay(200);
  }

  async screenshot(outPath) {
    const res = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(outPath, Buffer.from(res.data, 'base64'));
  }

  close() {
    try {
      this.ws.close();
    } catch {
      // ignore
    }
  }
}

async function runBrowserSuite(cdp, baseUrl, shotDir) {
  await cdp.send('Page.enable');
  await cdp.send('Network.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Log.enable');

  const switchTabScript = (tabKey) => `
    const isVisibleBtn = (el) => {
      if (!el) return false;
      const st = window.getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden') return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    let tabBtn = Array.from(document.querySelectorAll('[data-tab="${tabKey}"]')).find(isVisibleBtn);
    if (!tabBtn && '${tabKey}' === 'notes') {
      tabBtn = document.querySelector('[data-hub-open="builtin-course-finance"]');
    }
    if (!tabBtn && ('${tabKey}' === 'cards' || '${tabKey}' === 'quiz' || '${tabKey}' === 'tools')) {
      const enterCourse =
        Array.from(document.querySelectorAll('[data-tab="notes"]')).find(isVisibleBtn) ||
        document.querySelector('[data-hub-open="builtin-course-finance"]');
      if (enterCourse) {
        enterCourse.click();
        await new Promise((r) => setTimeout(r, 150));
      }
      tabBtn = Array.from(document.querySelectorAll('[data-tab="${tabKey}"]')).find(isVisibleBtn);
    }
    if (!tabBtn && '${tabKey}' === 'materials') {
      const backHub = Array.from(document.querySelectorAll('[data-tab="hub"]')).find(isVisibleBtn);
      if (backHub) {
        backHub.click();
        await new Promise((r) => setTimeout(r, 150));
      }
      tabBtn = Array.from(document.querySelectorAll('[data-tab="materials"]')).find(isVisibleBtn);
    }
    if (!tabBtn) throw new Error('Tab button not found for ${tabKey}');
    tabBtn.click();
    await new Promise((r) => setTimeout(r, 180));
  `;

  // 1. Desktop (1440x900) Light Mode — Unified Left Catalog Tree + Warm-Paper Bibliographic Index
  await cdp.setViewport(1440, 900, false);
  await cdp.navigate(baseUrl);

  const boot = await cdp.evaluate(`
    const root = document.getElementById('app') || document.body;
    const text = (root.innerText || '').trim();
    const isVisible = (el) => {
      if (!el) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const visibleSearchInputs = Array.from(document.querySelectorAll('input[type="search"]')).filter(isVisible).length;
    const rows = Array.from(document.querySelectorAll('[data-hub-row] .hub-index-row'));
    const maxRowHeight = rows.reduce((mx, r) => Math.max(mx, Math.round(r.getBoundingClientRect().height)), 0);
    const sidebarNav = document.querySelector('[data-hub-nav="sidebar"]');
    const sidebarAllBtnHeight = Math.round(
      Array.from(document.querySelectorAll('[data-hub-nav="sidebar"] > .sidebar-tree-btn')).reduce(
        (mx, b) => Math.max(mx, b.getBoundingClientRect().height),
        0
      )
    );
    const sidebarSections = Array.from(document.querySelectorAll('[data-hub-nav="sidebar"] [data-hub-filter]')).map(
      (b) => b.getAttribute('data-hub-filter')
    );
    const mobileRailVisible = isVisible(document.querySelector('[data-hub-nav="mobile"]'));
    const expandedChildrenCount = document.querySelectorAll('[data-row-children]').length;
    return {
      readyState: document.readyState,
      textLen: text.length,
      defaultLang: document.documentElement.lang,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      svgCount: document.querySelectorAll('svg').length,
      visibleSearchInputs,
      maxRowHeight,
      hasSidebarCatalog: Boolean(sidebarNav && isVisible(sidebarNav)),
      sidebarAllBtnHeight,
      sidebarSections,
      mobileRailVisible,
      expandedChildrenCount,
      hasHubHero: Boolean(document.querySelector('[data-hub-section="hero"]')),
      hasIndex: Boolean(document.querySelector('[data-hub-section="index"]')),
      hasCourseRow: Boolean(document.querySelector('[data-hub-row="builtin-course-finance"]')),
      hasBuiltinPolicyRow: Boolean(document.querySelector('[data-hub-row="builtin-policy-academic-guide"]')),
    };
  `);
  assert(boot.textLen > 120, `App rendered empty content (len=${boot.textLen})`);
  assert(boot.defaultLang === 'zh-CN', `Default language gate failed: expected zh-CN, got ${boot.defaultLang}`);
  assert(boot.visibleSearchInputs === 1, `Expected strictly 1 visible search input on Hub, got ${boot.visibleSearchInputs}`);
  assert(boot.hasSidebarCatalog && !boot.mobileRailVisible, `Expected unified desktop sidebar catalog only: ${JSON.stringify(boot)}`);
  assert(
    boot.sidebarAllBtnHeight > 0 && boot.sidebarAllBtnHeight <= 42,
    `Sidebar "All Library" button vertical stretch bug detected: height=${boot.sidebarAllBtnHeight}px`
  );
  assert(
    JSON.stringify(boot.sidebarSections) === JSON.stringify(['all', 'course', 'academics', 'awards', 'second_class', 'general', 'private']),
    `Expected 5 university sections + all + private, got: ${JSON.stringify(boot.sidebarSections)}`
  );
  assert(boot.expandedChildrenCount === 0, `Expected all inline row sub-trees collapsed by default, got ${boot.expandedChildrenCount}`);
  assert(boot.maxRowHeight > 0 && boot.maxRowHeight <= 56, `Compact bibliographic row height gate failed: maxRowHeight=${boot.maxRowHeight}px`);
  assert(
    boot.hasHubHero && boot.hasIndex && boot.hasCourseRow && !boot.hasBuiltinPolicyRow,
    `Navigation Hub catalog gate failed (expected builtin course present and legacy builtin policy removed): ${JSON.stringify(boot)}`
  );
  assert(
    boot.scrollWidth <= boot.innerWidth,
    `Desktop Hub horizontal overflow: ${boot.scrollWidth} > ${boot.innerWidth}`
  );
  assert(boot.svgCount > 0, 'Expected at least 1 inline SVG on initial render');

  const desktopHubLightShot = path.join(shotDir, 'desktop-hub-light.png');
  await cdp.screenshot(desktopHubLightShot);

  // 1b. Inline Row Disclosure Toggle (▸ expands KPs on demand, collapses cleanly) + Empty Section Preset Import
  const rowExpandAndEmptyCheck = await cdp.evaluate(`
    const courseToggle = document.querySelector('[data-row-toggle="builtin-course-finance"]');
    if (!courseToggle) return { ok: false, reason: 'Course row toggle missing' };
    courseToggle.click();
    await new Promise((r) => setTimeout(r, 120));
    const expandedKps = document.querySelectorAll('[data-row-children="builtin-course-finance"] [data-tree-kp]').length;
    document.querySelector('[data-row-toggle="builtin-course-finance"]')?.click();
    await new Promise((r) => setTimeout(r, 100));
    const collapsedAfter = !document.querySelector('[data-row-children="builtin-course-finance"]');

    // Click empty Academics section (preserved for future school policies) -> verify quiet empty state + preset import CTA
    document.querySelector('[data-hub-nav="sidebar"] [data-hub-filter="academics"]')?.click();
    await new Promise((r) => setTimeout(r, 120));
    const acadEmptyText = document.querySelector('[data-hub-empty]')?.textContent || '';
    const hasAcadImportBtn = Boolean(document.querySelector('[data-action="hub-import-section"]'));

    // Click empty Second Classroom section -> verify quiet empty state + preset import CTA
    document.querySelector('[data-hub-nav="sidebar"] [data-hub-filter="second_class"]')?.click();
    await new Promise((r) => setTimeout(r, 120));
    const emptyText = document.querySelector('[data-hub-empty]')?.textContent || '';
    const hasImportBtn = Boolean(document.querySelector('[data-action="hub-import-section"]'));

    // Reset back to All
    document.querySelector('[data-hub-nav="sidebar"] [data-hub-filter="all"]')?.click();
    await new Promise((r) => setTimeout(r, 120));
    return {
      ok: expandedKps >= 6 && collapsedAfter && acadEmptyText.includes('学籍教务') && hasAcadImportBtn && emptyText.includes('第二课堂') && hasImportBtn,
      expandedKps,
      collapsedAfter,
      acadEmptyText,
      hasAcadImportBtn,
      emptyText,
      hasImportBtn,
    };
  `);
  assert(rowExpandAndEmptyCheck.ok, `Inline disclosure / empty section gate failed: ${JSON.stringify(rowExpandAndEmptyCheck)}`);

  // Capture an expanded row screenshot for visual review
  await cdp.evaluate(`
    document.querySelector('[data-row-toggle="builtin-course-finance"]')?.click();
    await new Promise((r) => setTimeout(r, 120));
  `);
  const desktopTreeLightShot = path.join(shotDir, 'desktop-hub-expanded-light.png');
  await cdp.screenshot(desktopTreeLightShot);
  await cdp.evaluate(`
    document.querySelector('[data-row-toggle="builtin-course-finance"]')?.click();
    await new Promise((r) => setTimeout(r, 100));
  `);

  // 1c. Homepage Directory Search (live filtering, zero focus loss, auto-expand matching row, <mark> highlight)
  const hubDirSearch = await cdp.evaluate(`
    const dirInput = document.querySelector('input[data-search="hub-directory"]');
    if (!dirInput) return { ok: false, reason: 'Hub directory search input missing' };
    dirInput.focus();
    dirInput.value = '期权';
    dirInput.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 220));

    const keptFocus = document.activeElement === dirInput;
    const courseVisible = Boolean(document.querySelector('[data-hub-row="builtin-course-finance"]'));
    const marxVisible = Boolean(document.querySelector('[data-hub-row="builtin-course-marx"]'));
    const autoExpanded = Boolean(document.querySelector('[data-row-children="builtin-course-finance"]'));
    const markCount = document.querySelectorAll('mark.hub-search-mark').length;
    const statText = document.querySelector('[data-hub-search-stat]')?.textContent || '';

    // R1 regression: user MUST be able to collapse an auto-expanded matched row while search is active!
    document.querySelector('[data-row-toggle="builtin-course-finance"]')?.click();
    await new Promise((r) => setTimeout(r, 100));
    const collapsedDuringSearch = !document.querySelector('[data-row-children="builtin-course-finance"]');

    // Clear search cleanly
    document.querySelector('[data-action="clear-hub-search"]')?.click();
    await new Promise((r) => setTimeout(r, 120));
    const restoredAll =
      Boolean(document.querySelector('[data-hub-row="builtin-course-finance"]')) &&
      Boolean(document.querySelector('[data-hub-row="builtin-course-marx"]'));

    return {
      ok: keptFocus && courseVisible && !marxVisible && autoExpanded && collapsedDuringSearch && markCount >= 1 && restoredAll,
      keptFocus,
      courseVisible,
      marxVisible,
      autoExpanded,
      collapsedDuringSearch,
      markCount,
      statText,
      restoredAll,
    };
  `);
  assert(hubDirSearch.ok, `Homepage Directory Search failed: ${JSON.stringify(hubDirSearch)}`);

  // Also verify multi-token Hub search (`期权 套利`) & section-filtered stat accuracy
  const hubMultiSearch = await cdp.evaluate(`
    const dirInput = document.querySelector('input[data-search="hub-directory"]');
    dirInput.focus();
    dirInput.value = '期权 套利';
    dirInput.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 160));
    const markTexts = Array.from(document.querySelectorAll('mark.hub-search-mark')).map((m) => m.textContent);
    const hasOption = markTexts.includes('期权');

    // Switch sidebar filter to academics while searching '期权 套利' -> stat should report 0 in current scope
    document.querySelector('[data-hub-nav="sidebar"] [data-hub-filter="academics"]')?.click();
    await new Promise((r) => setTimeout(r, 120));
    const tabStat = document.querySelector('[data-hub-search-stat]')?.textContent || '';

    // Reset back to all & clear search
    document.querySelector('[data-hub-nav="sidebar"] [data-hub-filter="all"]')?.click();
    await new Promise((r) => setTimeout(r, 100));
    document.querySelector('[data-action="clear-hub-search"]')?.click();
    await new Promise((r) => setTimeout(r, 100));
    return { ok: hasOption && /0/.test(tabStat), hasOption, tabStat };
  `);
  assert(hubMultiSearch.ok, `Hub multi-token & section-filtered stat failed: ${JSON.stringify(hubMultiSearch)}`);

  // 2. Theme Toggle -> Dark Mode on Hub
  const themeResult = await cdp.evaluate(`
    const btn = document.querySelector('[data-action="toggle-theme"]');
    if (!btn) return { found: false };
    const beforeTheme = document.documentElement.getAttribute('data-theme');
    btn.click();
    await new Promise((r) => setTimeout(r, 150));
    const afterTheme = document.documentElement.getAttribute('data-theme');
    return {
      found: true,
      changed: beforeTheme !== afterTheme,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    };
  `);
  assert(themeResult.found && themeResult.changed, 'Theme toggle failed');
  assert(
    themeResult.scrollWidth <= themeResult.innerWidth,
    `Desktop Hub dark overflow: ${themeResult.scrollWidth} > ${themeResult.innerWidth}`
  );

  const desktopHubDarkShot = path.join(shotDir, 'desktop-hub-dark.png');
  await cdp.screenshot(desktopHubDarkShot);

  // Toggle back to Light
  await cdp.evaluate(`document.querySelector('[data-action="toggle-theme"]')?.click();`);

  // 3. Language Switch (zh / en / bi)
  const langResult = await cdp.evaluate(`
    for (const mode of ['zh', 'en', 'bi']) {
      const btn = document.querySelector(\`[data-lang="\${mode}"]\`);
      if (!btn) return { ok: false, missing: mode };
      btn.click();
      await new Promise((r) => setTimeout(r, 100));
    }
    return { ok: true };
  `);
  assert(langResult.ok, `Language toggle missing mode: ${langResult.missing}`);

  // 4. Hub Section Filter (`academics`) -> Empty Preset Import -> User Policy Pack Import -> Hub Direct Jump -> 6-Panel Policy Engine + Decision Filter + Checklist + Clause Jump
  const policyFlow = await cdp.evaluate(`
    const polFilter = document.querySelector('[data-hub-nav="sidebar"] [data-hub-filter="academics"]');
    if (!polFilter) return { ok: false, reason: 'Academics section button missing' };
    polFilter.click();
    await new Promise((r) => setTimeout(r, 150));

    const importIntoAcad = document.querySelector('[data-action="hub-import-section"]');
    if (!importIntoAcad) return { ok: false, reason: 'Empty academics preset import button missing' };
    importIntoAcad.click();
    await new Promise((r) => setTimeout(r, 260));

    const fileInput = document.querySelector('input[data-input="material-file"]');
    if (!fileInput) return { ok: false, reason: 'Materials file input missing after preset import click' };
    const packObj = {
      schema: 'findeck-pack/v1',
      docType: 'policy',
      title: '本科生学籍与缓考管理细则（测试导入包）',
      domainLabel: '学籍教务 · 学籍与评优',
      catalogSection: 'academics',
      catalogGroup: '学籍与评优',
      moduleTag: 'general',
      visibility: 'public',
      tags: ['缓考审批', '学籍管理', '考勤红线'],
      summary: '用于验证学校规章文档导入后的 6 维交互面板、判定矩阵、清单勾选与条款高亮定位。',
      rawText: [
        '# 本科生学籍与缓考管理细则（测试导入包）',
        '',
        '## 第一章 总则',
        '### 第一条 适用范围',
        '适用于全日制普通本科在校生。',
        '',
        '## 第三章 考试与缓考',
        '### 第十五条 缓考前置申请与旷考认定',
        '因病或考试冲突申请缓考须于开考前提交审批；考后补交病假条不予办理缓考，按旷考记 0 分处理。',
      ].join('\\n'),
      policy: {
        scope: {
          audience: '全日制普通本科在校生',
          effectiveDate: '2026 测试版',
          issuingBody: '教务部门',
          summary: '覆盖缓考前置审批、旷考认定与材料核验。',
        },
        redLines: [
          {
            id: 'rl-defer',
            severity: 'must-not',
            title: '缓考必须开考前完成审批，考后补假条一律按旷考处理',
            detail: '突发急病需在考前由学院教学办登记并上传医院证明。',
            consequence: '未批缓考缺考按旷考 0 分计入且无正常补考资格。',
            clauseRef: '第15条',
            clauseAnchor: 'clause-15',
          },
        ],
        decisionRules: [
          {
            id: 'dr-defer',
            scenario: '因病申请缓考',
            condition: '开考前提交三甲医院诊断证明并经教学副院长审批',
            outcome: '准予缓考，随下学期补考同期按正考性质登分',
            eligibilityTag: 'eligible',
            clauseRef: '第15条',
            clauseAnchor: 'clause-15',
          },
        ],
        procedures: [
          {
            step: 1,
            title: '考前提交缓考申请单',
            actor: '学生本人',
            deadline: '开考前完成',
            action: '在教务系统提交缓考申请并附医院证明。',
            clauseRef: '第15条',
            clauseAnchor: 'clause-15',
          },
        ],
        checklist: [
          { id: 'ck-transcript', label: '医院诊断证明原件与病历复印件', required: true, clauseRef: '第15条' },
          { id: 'ck-form', label: '学院签批的缓考申请表', required: true, clauseRef: '第15条' },
          { id: 'ck-id', label: '学生证或校园卡', required: true, clauseRef: '第1条' },
          { id: 'ck-contact', label: '辅导员确认签字', required: false, clauseRef: '第15条' },
          { id: 'ck-receipt', label: '系统提交截图留档', required: false, clauseRef: '第15条' },
          { id: 'ck-notice', label: '确认缓考时间安排', required: false, clauseRef: '第15条' },
        ],
        faqs: [
          {
            id: 'faq-defer',
            question: '考完试再补交急诊病历能补办缓考吗？',
            answer: '不能，缓考必须在开考前完成申请与审批。',
            trapWarning: '事后补交病历通常直接认定为旷考。',
            clauseRef: '第15条',
            clauseAnchor: 'clause-15',
          },
        ],
        clauses: [
          {
            id: 'clause-01',
            clauseNo: '第一条',
            chapter: '第一章 总则',
            title: '适用范围',
            body: '适用于全日制普通本科在校生。',
          },
          {
            id: 'clause-15',
            clauseNo: '第十五条',
            chapter: '第三章 考试与缓考',
            title: '缓考前置申请与旷考认定',
            body: '因病或考试冲突申请缓考须于开考前提交审批；考后补交病假条不予办理缓考，按旷考记 0 分处理。',
          },
        ],
      },
    };
    const packFile = new File([JSON.stringify(packObj)], 'school-policy-test.findeck.json', { type: 'application/json' });
    const dt = new DataTransfer();
    dt.items.add(packFile);
    fileInput.files = dt.files;
    fileInput.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 360));
    const saveBtn = document.querySelector('[data-action="publish-material"]');
    if (!saveBtn) return { ok: false, reason: 'Publish button missing for synthetic policy pack' };
    saveBtn.click();
    await new Promise((r) => setTimeout(r, 420));

    // Jump back to Hub -> Academics section -> click direct policy jump button
    document.querySelector('[data-action="breadcrumb-home"]')?.click();
    await new Promise((r) => setTimeout(r, 150));
    document.querySelector('[data-hub-nav="sidebar"] [data-hub-filter="academics"]')?.click();
    await new Promise((r) => setTimeout(r, 150));

    const jumpPolicy = document.querySelector('[data-hub-jump$=":policy-redlines"]');
    if (!jumpPolicy) return { ok: false, reason: 'Imported policy direct jump button missing' };
    jumpPolicy.click();
    await new Promise((r) => setTimeout(r, 250));

    const hasRedlines = Boolean(document.getElementById('policy-redlines'));
    const hasDecisions = Boolean(document.getElementById('policy-decisions'));
    const hasProcedures = Boolean(document.getElementById('policy-procedures'));
    const hasFaq = Boolean(document.getElementById('policy-faq'));
    const hasClauses = Boolean(document.getElementById('policy-clauses'));

    // Filter decision rules by keyword '缓考'
    const kwInput = document.querySelector('[data-input="policy-decision-filter"]');
    if (!kwInput) return { ok: false, reason: 'Decision filter input missing' };
    kwInput.value = '缓考';
    kwInput.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 120));
    const filteredRuleCount = document.querySelectorAll('[data-decision-id]').length;
    kwInput.value = '';
    kwInput.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 100));

    // Toggle a checklist item and verify progress increments
    const ck = document.querySelector('[data-checklist-item="ck-transcript"] input[type="checkbox"]');
    if (!ck) return { ok: false, reason: 'Checklist checkbox missing' };
    ck.click();
    await new Promise((r) => setTimeout(r, 150));
    const progressText = document.querySelector('[data-checklist-progress]')?.textContent || '';

    // Click a clause jump button and verify target clause element exists
    const jumpClauseBtn = document.querySelector('[data-clause-jump="clause-15"]');
    if (!jumpClauseBtn) return { ok: false, reason: 'Clause jump button missing' };
    jumpClauseBtn.click();
    await new Promise((r) => setTimeout(r, 150));
    const clause15 = document.getElementById('clause-15');

    return {
      ok: hasRedlines && hasDecisions && hasProcedures && hasFaq && hasClauses && filteredRuleCount >= 1 && progressText.includes('1/6') && Boolean(clause15),
      hasRedlines,
      hasDecisions,
      hasProcedures,
      hasFaq,
      hasClauses,
      filteredRuleCount,
      progressText,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    };
  `);
  assert(policyFlow.ok, `Policy 6-Panel flow failed: ${JSON.stringify(policyFlow)}`);
  assert(
    policyFlow.scrollWidth <= policyFlow.innerWidth,
    `Desktop Policy view overflow: ${policyFlow.scrollWidth} > ${policyFlow.innerWidth}`
  );

  // Cold-entry MaterialsView regression gate (BEFORE any Course tab has EVER loaded course.css):
  // 1) Proves course-*.css is NOT loaded yet while content-blocks-*.css IS loaded.
  // 2) Verifies real computed styles (not just selector strings) for .table-scroll, .broadsheet-table,
  //    .formula-box, .takeaway-list, and .quiz-option (.correct/.wrong).
  // 3) Sidebar quick-jump section buttons inside vertical .sidebar-nav MUST NOT stretch vertically.
  const materialsColdCssGate = await cdp.evaluate(`
    const linkHrefs = Array.from(document.querySelectorAll('link[rel="stylesheet"]')).map((l) => l.getAttribute('href') || '');
    const courseCssLoaded = linkHrefs.some((h) => /course-.*\\.css/.test(h));
    const contentBlocksCssLoaded = linkHrefs.some((h) => /content-blocks-.*\\.css/.test(h));

    const host = document.querySelector('[data-pane="analysis"]') || document.body;
    const probe = document.createElement('div');
    probe.style.position = 'fixed';
    probe.style.left = '-9999px';
    probe.innerHTML =
      '<div class="formula-box">E=mc^2</div>' +
      '<div class="table-scroll"><table class="broadsheet-table"><thead><tr><th>H</th></tr></thead><tbody><tr><td>V</td></tr></tbody></table></div>' +
      '<ul class="takeaway-list"><li>Item</li></ul>' +
      '<div class="quiz-list"><div class="quiz-options"><button class="quiz-option correct" type="button">A</button><button class="quiz-option wrong" type="button">B</button></div><div class="quiz-feedback">FB</div></div>';
    host.appendChild(probe);

    const fbCs = getComputedStyle(probe.querySelector('.formula-box'));
    const tsCs = getComputedStyle(probe.querySelector('.table-scroll'));
    const thCs = getComputedStyle(probe.querySelector('.broadsheet-table th'));
    const tlCs = getComputedStyle(probe.querySelector('.takeaway-list'));
    const qoOkCs = getComputedStyle(probe.querySelector('.quiz-option.correct'));
    const qoBadCs = getComputedStyle(probe.querySelector('.quiz-option.wrong'));
    const qfCs = getComputedStyle(probe.querySelector('.quiz-feedback'));

    const formulaStyled = fbCs.borderLeftWidth === '3px' && fbCs.backgroundColor !== 'rgba(0, 0, 0, 0)';
    const tableStyled = tsCs.overflowX === 'auto' && thCs.backgroundColor !== 'rgba(0, 0, 0, 0)' && parseFloat(thCs.paddingTop) >= 6;
    const listStyled = tlCs.display === 'flex' && parseFloat(tlCs.paddingLeft) >= 16;
    const quizStyled = qoOkCs.boxShadow !== 'none' && qoBadCs.boxShadow !== 'none' && qoOkCs.borderTopColor !== qoBadCs.borderTopColor && qfCs.backgroundColor !== 'rgba(0, 0, 0, 0)';
    probe.remove();

    const quickBtns = Array.from(document.querySelectorAll('.sidebar-nav > .sidebar-tree-btn'));
    const maxQuickBtnH = quickBtns.reduce((mx, b) => Math.max(mx, Math.round(b.getBoundingClientRect().height)), 0);
    return {
      ok: !courseCssLoaded && contentBlocksCssLoaded && formulaStyled && tableStyled && listStyled && quizStyled && quickBtns.length >= 5 && maxQuickBtnH > 0 && maxQuickBtnH <= 42,
      courseCssLoaded,
      contentBlocksCssLoaded,
      formulaStyled,
      tableStyled,
      listStyled,
      quizStyled,
      quickBtnCount: quickBtns.length,
      maxQuickBtnH,
    };
  `);
  assert(
    materialsColdCssGate.ok,
    `Cold-entry MaterialsView CSS / sidebar stretch regression gate failed: ${JSON.stringify(materialsColdCssGate)}`
  );

  // Scroll to top of Materials/Policy view to capture clean Split Header + Original Pane Toolbar & Search Bar
  await cdp.evaluate(`window.scrollTo(0, 0); await new Promise((r) => setTimeout(r, 120));`);
  const desktopPolicyShot = path.join(shotDir, 'desktop-policy-light.png');
  await cdp.screenshot(desktopPolicyShot);

  // 4b. v3.1 Original Pane: In-Document Search + Next/Prev Hit + Switch to Original Format (MD) + Fullscreen Modal
  const origPaneCheck = await cdp.evaluate(`
    const origInput = document.querySelector('input[data-search="original-doc"]');
    if (!origInput) return { ok: false, reason: 'Original search input missing' };
    origInput.focus();
    origInput.value = '缓考';
    origInput.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 140));
    const keptFocus = document.activeElement === origInput;
    const clauseHits = document.querySelectorAll('[data-pane="original"] mark.doc-search-hit').length;
    const countText1 = document.querySelector('[data-orig-search-count]')?.textContent || '';

    // Step to next match
    document.querySelector('[data-action="orig-search-next"]')?.click();
    await new Promise((r) => setTimeout(r, 100));
    const countText2 = document.querySelector('[data-orig-search-count]')?.textContent || '';

    // Switch Original Pane to Original Format view and confirm search highlights persist!
    const origFmtBtn = document.querySelector('[data-orig-view="original"]');
    if (!origFmtBtn) return { ok: false, reason: 'Original format view switch missing' };
    origFmtBtn.click();
    await new Promise((r) => setTimeout(r, 140));
    const origFmtHits = document.querySelectorAll('[data-pane="original"] mark.doc-search-hit').length;
    const hasOpenNativeBtn = Boolean(document.querySelector('[data-action="open-original-native"]'));

    // Open Fullscreen Original Modal and verify search bar exists inside modal
    document.querySelector('[data-action="toggle-fullscreen-original"]')?.click();
    await new Promise((r) => setTimeout(r, 140));
    const hasModal = Boolean(document.querySelector('[data-modal="fullscreen-original"]'));
    const hasModalSearch = Boolean(document.querySelector('[data-modal="fullscreen-original"] input[data-search="original-doc"]'));

    return {
      ok: keptFocus && clauseHits >= 2 && countText1.startsWith('1 /') && countText2.startsWith('2 /') && origFmtHits >= 2 && hasOpenNativeBtn && hasModal && hasModalSearch,
      keptFocus,
      clauseHits,
      countText1,
      countText2,
      origFmtHits,
      hasOpenNativeBtn,
      hasModal,
      hasModalSearch,
    };
  `);
  assert(origPaneCheck.ok, `v3.1 Original pane search/format/modal failed: ${JSON.stringify(origPaneCheck)}`);

  const desktopOrigModalShot = path.join(shotDir, 'desktop-original-fullscreen.png');
  await cdp.screenshot(desktopOrigModalShot);

  // Close fullscreen modal & clear original search
  await cdp.evaluate(`
    document.querySelector('[data-action="toggle-fullscreen-original"]')?.click();
    await new Promise((r) => setTimeout(r, 120));
    document.querySelector('[data-action="orig-search-clear"]')?.click();
    await new Promise((r) => setTimeout(r, 100));
  `);

  // Verify Breadcrumb returns to Hub
  const breadcrumbBack = await cdp.evaluate(`
    const homeBtn = document.querySelector('[data-action="breadcrumb-home"]');
    if (!homeBtn) return { ok: false, reason: 'Breadcrumb home button missing' };
    homeBtn.click();
    await new Promise((r) => setTimeout(r, 150));
    const allFilter = document.querySelector('[data-hub-filter="all"]');
    allFilter?.click();
    await new Promise((r) => setTimeout(r, 120));
    return { ok: Boolean(document.querySelector('[data-hub-section="hero"]')) };
  `);
  assert(breadcrumbBack.ok, `Breadcrumb return to Hub failed: ${JSON.stringify(breadcrumbBack)}`);

  // 5. Global Cross-Library Search on sub-view (`BSM` for course + `缓考` for policy)
  await cdp.evaluate(switchTabScript('notes'));
  const searchCheck = await cdp.evaluate(`
    const input = document.querySelector('input[data-search="global"]');
    if (!input) return { ok: false, reason: 'Search input missing' };
    input.focus();
    input.value = 'BSM';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 150));
    const hasBsm = /Black-Scholes|BSM/i.test(document.querySelector('.search-dropdown')?.innerText || '');

    input.value = '缓考';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 150));
    const hasPolicyHit = /缓考|学籍与缓考管理细则/.test(document.querySelector('.search-dropdown')?.innerText || '');

    input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 100));
    return { ok: hasBsm && hasPolicyHit, hasBsm, hasPolicyHit };
  `);
  assert(searchCheck.ok, `Cross-library global search failed: ${JSON.stringify(searchCheck)}`);

  // Clean up synthetic Chinese test policy doc before Step 6c EN-Mode Zero-CJK DOM Regression Gate
  await cdp.evaluate(switchTabScript('materials'));
  const cleanupTestPolicy = await cdp.evaluate(`
    document.querySelector('[data-action="delete-material"]')?.click();
    await new Promise((r) => setTimeout(r, 150));
    document.querySelector('[data-action="confirm-delete-material"]')?.click();
    await new Promise((r) => setTimeout(r, 260));
    document.querySelector('[data-action="dismiss-materials-notice"]')?.click();
    await new Promise((r) => setTimeout(r, 120));
    return Boolean(document.querySelector('.materials-empty'));
  `);
  assert(cleanupTestPolicy, 'Failed to clean up synthetic test policy doc before EN-mode gate');

  // 6. Wave 0 Notes Sticky TOC (1440x900, 1200x800 critical boundary, 1024x768 compact drawer) + Cross-Module Jump + SVG
  await cdp.evaluate(switchTabScript('notes'));
  const notesDesktop1440 = await cdp.evaluate(`
    const kpCards = document.querySelectorAll('[data-kp-id]');
    const desktopToc = document.querySelector('[data-notes-toc="desktop"]');
    const readingPane = document.querySelector('[data-notes-stage="true"]');
    const tocRect = desktopToc ? desktopToc.getBoundingClientRect() : null;
    const paneRect = readingPane ? readingPane.getBoundingClientRect() : null;

    // Cross-module click from M1 to M4 KP (which contains BSM SVG diagram!)
    const targetBtn = document.querySelector('[data-notes-toc="desktop"] [data-toc-kp="kp-m4-2"]');
    if (targetBtn) {
      targetBtn.click();
      await new Promise((r) => setTimeout(r, 200));
    }
    const svgsAfterJump = Array.from(document.querySelectorAll('svg')).filter((s) => {
      const r = s.getBoundingClientRect();
      return r.width > 40 && r.height > 40;
    });
    const jumpedCardExists = Boolean(document.getElementById('kp-m4-2'));
    return {
      initialFocusedCount: kpCards.length,
      tocVisible: Boolean(tocRect && tocRect.width > 180 && tocRect.width <= 242),
      paneWidth: paneRect ? Math.round(paneRect.width) : 0,
      jumpedCardExists,
      diagramCount: svgsAfterJump.length,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    };
  `);
  assert(
    notesDesktop1440.initialFocusedCount === 2,
    `Wave 0 Notes single-module M1 focus gate failed: expected 2 KPs, got ${notesDesktop1440.initialFocusedCount}`
  );
  assert(
    notesDesktop1440.tocVisible && notesDesktop1440.paneWidth >= 560 && notesDesktop1440.jumpedCardExists && notesDesktop1440.diagramCount >= 1,
    `Wave 0 Notes 1440px Sticky TOC gate failed: ${JSON.stringify(notesDesktop1440)}`
  );
  assert(notesDesktop1440.scrollWidth <= notesDesktop1440.innerWidth, `Notes 1440px overflow`);
  const desktopNotesLightShot = path.join(shotDir, 'desktop-notes-light.png');
  await cdp.screenshot(desktopNotesLightShot);

  // Critical 1200x800 boundary gate (Light & Dark across Notes & Hub: sidebar 248 + TOC <= 240 + reading pane >= 560 + 0 overflow)
  await cdp.setViewport(1200, 800, false);
  const notesBoundary1200 = await cdp.evaluate(`
    const check = () => {
      const tocRect = document.querySelector('[data-notes-toc="desktop"]')?.getBoundingClientRect();
      const paneRect = document.querySelector('[data-notes-stage="true"]')?.getBoundingClientRect();
      return {
        tocVisible: Boolean(tocRect && tocRect.width > 180 && tocRect.width <= 242),
        paneWidth: paneRect ? Math.round(paneRect.width) : 0,
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      };
    };
    const lightNotes = check();
    document.querySelector('[data-action="toggle-theme"]')?.click();
    await new Promise((r) => setTimeout(r, 120));
    const darkNotes = check();
    document.querySelector('[data-tab="hub"]')?.click();
    await new Promise((r) => setTimeout(r, 150));
    const darkHubOverflow = document.documentElement.scrollWidth > window.innerWidth;
    document.querySelector('[data-action="toggle-theme"]')?.click();
    await new Promise((r) => setTimeout(r, 120));
    const lightHubOverflow = document.documentElement.scrollWidth > window.innerWidth;
    document.querySelector('[data-hub-open="builtin-course-finance"]')?.click();
    await new Promise((r) => setTimeout(r, 150));
    return { lightNotes, darkNotes, darkHubOverflow, lightHubOverflow };
  `);
  assert(
    notesBoundary1200.lightNotes.tocVisible &&
      notesBoundary1200.lightNotes.paneWidth >= 560 &&
      notesBoundary1200.lightNotes.scrollWidth <= notesBoundary1200.lightNotes.innerWidth &&
      notesBoundary1200.darkNotes.tocVisible &&
      notesBoundary1200.darkNotes.paneWidth >= 560 &&
      notesBoundary1200.darkNotes.scrollWidth <= notesBoundary1200.darkNotes.innerWidth &&
      !notesBoundary1200.darkHubOverflow &&
      !notesBoundary1200.lightHubOverflow,
    `Wave 0 1200x800 Light/Dark critical layout gate failed: ${JSON.stringify(notesBoundary1200)}`
  );

  // Compact desktop 1024x768 gate (Light & Dark across Notes & Hub; Escape closes drawer + restores focus)
  await cdp.setViewport(1024, 768, false);
  const notesCompact1024 = await cdp.evaluate(`
    const desktopToc = document.querySelector('[data-notes-toc="desktop"]');
    const desktopHidden = !desktopToc || window.getComputedStyle(desktopToc).display === 'none';
    const trigger = document.querySelector('[data-action="toggle-compact-toc"]');
    const triggerRect = trigger ? trigger.getBoundingClientRect() : null;
    if (trigger) {
      trigger.click();
      await new Promise((r) => setTimeout(r, 120));
    }
    const panelOpen = !document.querySelector('[data-notes-compact-panel]')?.hidden;
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 100));
    const panelClosedByEsc = Boolean(document.querySelector('[data-notes-compact-panel]')?.hidden);
    const focusRestored = document.activeElement === trigger;
    const lightOverflow = document.documentElement.scrollWidth > window.innerWidth;

    document.querySelector('[data-action="toggle-theme"]')?.click();
    await new Promise((r) => setTimeout(r, 120));
    const darkNotesOverflow = document.documentElement.scrollWidth > window.innerWidth;
    document.querySelector('[data-tab="hub"]')?.click();
    await new Promise((r) => setTimeout(r, 150));
    const darkHubOverflow = document.documentElement.scrollWidth > window.innerWidth;
    document.querySelector('[data-action="toggle-theme"]')?.click();
    await new Promise((r) => setTimeout(r, 120));
    document.querySelector('[data-hub-open="builtin-course-finance"]')?.click();
    await new Promise((r) => setTimeout(r, 150));
    return {
      desktopHidden,
      triggerVisible: Boolean(triggerRect && triggerRect.width > 100 && triggerRect.height > 20),
      panelOpen,
      panelClosedByEsc,
      focusRestored,
      lightOverflow,
      darkNotesOverflow,
      darkHubOverflow,
    };
  `);
  assert(
    notesCompact1024.desktopHidden &&
      notesCompact1024.triggerVisible &&
      notesCompact1024.panelOpen &&
      notesCompact1024.panelClosedByEsc &&
      notesCompact1024.focusRestored &&
      !notesCompact1024.lightOverflow &&
      !notesCompact1024.darkNotesOverflow &&
      !notesCompact1024.darkHubOverflow,
    `Wave 0 1024x768 compact TOC & Light/Dark gate failed: ${JSON.stringify(notesCompact1024)}`
  );

  // Restore 1440x900 for remaining desktop checks
  await cdp.setViewport(1440, 900, false);

  await cdp.evaluate(switchTabScript('cards'));
  const cardsCheck = await cdp.evaluate(`
    const flip = document.querySelector('[data-action="flip-card"]');
    if (!flip) return { ok: false };
    flip.click();
    await new Promise((r) => setTimeout(r, 120));
    const good = document.querySelector('[data-rating="good"]');
    if (!good) return { ok: false };
    good.click();
    await new Promise((r) => setTimeout(r, 120));
    return { ok: true };
  `);
  assert(cardsCheck.ok, 'Flashcard interaction failed');

  await cdp.evaluate(switchTabScript('quiz'));
  const quizCheck = await cdp.evaluate(`
    const opt = document.querySelector('[data-quiz-option]');
    if (!opt) return { ok: false };
    opt.click();
    await new Promise((r) => setTimeout(r, 120));
    const jump = document.querySelector('[data-jump-kp]');
    if (!jump) return { ok: false };
    jump.click();
    await new Promise((r) => setTimeout(r, 150));
    return { ok: Boolean(document.querySelector('[data-tab="notes"].active')) };
  `);
  assert(quizCheck.ok, 'Quiz interaction & KP jump failed');

  await cdp.evaluate(switchTabScript('tools'));
  const desktopSandboxDirShot = path.join(shotDir, 'desktop-sandbox-dir.png');
  await cdp.screenshot(desktopSandboxDirShot);
  const toolsCheck = await cdp.evaluate(`
    const hasDirectory = Boolean(document.querySelector('[data-sandbox-directory="true"]'));
    const hasFrmFolder = Boolean(document.querySelector('[data-sandbox-course="frm"]'));
    const hasAcctFolder = Boolean(document.querySelector('[data-sandbox-course="acct"]'));
    const hasMarxFolder = Boolean(document.querySelector('[data-sandbox-course="marx"]'));
    const dirText = document.body.innerText || '';
    const dirOverflow = document.documentElement.scrollWidth > window.innerWidth;

    // Click into FRM BSM sandbox from directory tree
    document.querySelector('[data-open-sandbox="bsm"]')?.click();
    await new Promise((r) => setTimeout(r, 150));
    const bsmMounted = Boolean(document.querySelector('[data-sandbox="bsm"]'));
    const bsmText = document.body.innerText || '';
    const bsmSvgs = Array.from(document.querySelectorAll('svg')).filter((s) => {
      const r = s.getBoundingClientRect();
      return r.width > 120 && r.height > 60;
    });

    return {
      ok:
        hasDirectory &&
        hasFrmFolder &&
        hasAcctFolder &&
        !hasMarxFolder &&
        !dirOverflow &&
        /Beta/i.test(dirText) &&
        /IRP/i.test(dirText) &&
        /HWM/i.test(dirText) &&
        /BSM/i.test(dirText) &&
        /Margin|保证金/i.test(dirText) &&
        bsmMounted &&
        bsmSvgs.length >= 1 &&
        !/\\bNaN\\b|\\bInfinity\\b/.test(bsmText),
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    };
  `);
  assert(toolsCheck.ok, `Tools directory & BSM check failed: ${JSON.stringify(toolsCheck)}`);
  assert(
    toolsCheck.scrollWidth <= toolsCheck.innerWidth,
    `Tools desktop overflow: ${toolsCheck.scrollWidth} > ${toolsCheck.innerWidth}`
  );

  // 6b. Multi-Course Parity (Accounting Sandboxes + Notes/Quiz Split Visual + Marxism)
  const multiCourseCheck = await cdp.evaluate(`
    const bsmSec = document.querySelector('[data-sandbox="bsm"]');
    const bsmCtrl = bsmSec?.querySelector('.sandbox-live-controls')?.getBoundingClientRect();
    const bsmVis = bsmSec?.querySelector('.sandbox-live-visual')?.getBoundingClientRect();
    const bsmSideBySide = Boolean(bsmCtrl && bsmVis && bsmVis.left >= bsmCtrl.right - 2);
    const kpiBefore = bsmSec?.querySelector('.live-kpi-strip')?.textContent || '';
    const sInput = bsmSec?.querySelector('input[type="number"]');
    const sSlider = bsmSec?.querySelector('input[type="range"]');
    if (sInput) {
      sInput.value = '125';
      sInput.dispatchEvent(new Event('input', { bubbles: true }));
    }
    const kpiAfter = bsmSec?.querySelector('.live-kpi-strip')?.textContent || '';
    // Verify dragging Spot S slider to 160 (above 1.5*K=150) still renders an explicit edge indicator on the SVG
    if (sSlider) {
      sSlider.value = '160';
      sSlider.dispatchEvent(new Event('input', { bubbles: true }));
    }
    const bsmEdgeText = bsmSec?.querySelector('svg')?.textContent || '';
    const bsmEdgeOk = bsmEdgeText.includes('S=160.0');
    if (sSlider) {
      sSlider.value = '105';
      sSlider.dispatchEvent(new Event('input', { bubbles: true }));
    }

    // Return to directory tree, expand Accounting, open Bank Rec & Profit Health sandboxes
    document.querySelector('[data-action="sandbox-back-dir"]')?.click();
    await new Promise((r) => setTimeout(r, 150));
    document.querySelector('[data-sandbox-folder-toggle="acct"]')?.click();
    await new Promise((r) => setTimeout(r, 120));
    document.querySelector('[data-open-sandbox="acct-bank-rec"]')?.click();
    await new Promise((r) => setTimeout(r, 150));
    const acctBankRecOk = Boolean(
      document.querySelector('[data-sandbox="acct-bank-rec"] svg') &&
        (document.body.innerText || '').includes('174,500')
    );
    document.querySelector('[data-switch-sandbox="acct-profit-health"]')?.click();
    await new Promise((r) => setTimeout(r, 150));
    const acctProfitOk = Boolean(
      document.querySelector('[data-sandbox="acct-profit-health"] svg') &&
        !/\\bNaN\\b|\\bInfinity\\b/.test(document.body.innerText || '')
    );

    // Switch to Accounting Notes -> verify Accounting Equation & Split Visual (+ Sandbox toggle)
    document.querySelector('[data-tab="notes"]')?.click();
    await new Promise((r) => setTimeout(r, 300));
    document.querySelector('[data-toc-mod="m2"]')?.click();
    await new Promise((r) => setTimeout(r, 200));
    const eqBefore = document.querySelector('[data-diagram="accounting-equation"] svg')?.getAttribute('aria-label') || '';
    // First drag from fresh state enters live auto-preview immediately; clicking same button confirms without double-apply
    const eqSlider = document.querySelector('[data-acct-slider="amount"]');
    if (eqSlider) {
      eqSlider.value = '25';
      eqSlider.dispatchEvent(new Event('input', { bubbles: true }));
    }
    await new Promise((r) => setTimeout(r, 80));
    const eqPreviewDrag = document.querySelector('[data-diagram="accounting-equation"] svg')?.getAttribute('aria-label') || '';
    document.querySelector('[data-acct-tx="both-increase"]')?.click();
    await new Promise((r) => setTimeout(r, 80));
    const eqAfterConfirm = document.querySelector('[data-diagram="accounting-equation"] svg')?.getAttribute('aria-label') || '';
    document.querySelector('[data-acct-tx="reset"]')?.click();
    await new Promise((r) => setTimeout(r, 80));
    document.querySelector('[data-acct-tx="both-increase"]')?.click();
    await new Promise((r) => setTimeout(r, 120));
    const eqAfter = document.querySelector('[data-diagram="accounting-equation"] svg')?.getAttribute('aria-label') || '';
    // Verify live slider drag moves the committed accounting equation chart reversibly
    if (eqSlider) {
      eqSlider.value = '25';
      eqSlider.dispatchEvent(new Event('input', { bubbles: true }));
    }
    await new Promise((r) => setTimeout(r, 100));
    const eqAfterDrag = document.querySelector('[data-diagram="accounting-equation"] svg')?.getAttribute('aria-label') || '';
    document.querySelector('[data-acct-tx="reset"]')?.click();
    await new Promise((r) => setTimeout(r, 100));
    const eqAfterReset = document.querySelector('[data-diagram="accounting-equation"] svg')?.getAttribute('aria-label') || '';

    // Toggle Notes Split Visual -> verify right sticky pane & sandbox tab
    document.querySelector('[data-action="toggle-notes-split"]')?.click();
    await new Promise((r) => setTimeout(r, 180));
    const notesSplitPane = document.querySelector('[data-split-visual-pane="true"]');
    const notesSplitOk = Boolean(notesSplitPane && document.documentElement.scrollWidth <= window.innerWidth);
    document.querySelector('[data-action="toggle-notes-split"]')?.click();
    await new Promise((r) => setTimeout(r, 120));

    // Toggle Quiz Split Visual -> verify right sticky pane
    document.querySelector('.workbench-sidebar [data-tab="quiz"]')?.click();
    await new Promise((r) => setTimeout(r, 200));
    document.querySelector('[data-action="toggle-quiz-split"]')?.click();
    await new Promise((r) => setTimeout(r, 180));
    const quizSplitOk = Boolean(
      document.querySelector('[data-split-visual-pane="true"]') &&
        document.documentElement.scrollWidth <= window.innerWidth
    );
    document.querySelector('[data-action="toggle-quiz-split"]')?.click();
    await new Promise((r) => setTimeout(r, 120));

    // Switch to Marxism & verify logic figure + no tools tab
    document.querySelector('[data-course-switch="marx"]')?.click();
    await new Promise((r) => setTimeout(r, 300));
    document.querySelector('.workbench-sidebar [data-tab="notes"]')?.click();
    await new Promise((r) => setTimeout(r, 200));
    const hasMarxFig = Boolean(document.querySelector('.logic-figure'));
    const marxHasToolsTab = Boolean(document.querySelector('.workbench-sidebar [data-tab="tools"]'));

    // Return cleanly to FRM so downstream steps keep expected baseline
    document.querySelector('[data-course-switch="frm"]')?.click();
    await new Promise((r) => setTimeout(r, 200));
    return {
      ok:
        bsmSideBySide &&
        kpiBefore !== kpiAfter &&
        bsmEdgeOk &&
        acctBankRecOk &&
        acctProfitOk &&
        eqBefore.includes('Assets 100') &&
        eqPreviewDrag.includes('Assets 125') &&
        eqAfterConfirm.includes('Assets 125') &&
        eqAfter.includes('Assets 110') &&
        eqAfterDrag.includes('Assets 125') &&
        eqAfterReset.includes('Assets 100') &&
        notesSplitOk &&
        quizSplitOk &&
        hasMarxFig &&
        !marxHasToolsTab &&
        document.documentElement.scrollWidth <= window.innerWidth,
      bsmSideBySide,
      bsmEdgeOk,
      acctBankRecOk,
      acctProfitOk,
      eqBefore,
      eqAfter,
      eqAfterDrag,
      eqAfterReset,
      notesSplitOk,
      quizSplitOk,
      hasMarxFig,
      marxHasToolsTab,
    };
  `);
  assert(
    multiCourseCheck.ok,
    `Multi-course & figure-beside-data gate failed: ${JSON.stringify(multiCourseCheck)}`
  );

  // Capture visual proof screenshots of Accounting Sandbox, Notes Split Visual/Sandbox, and Quiz Split Visual
  await cdp.evaluate(`
    document.querySelector('[data-course-switch="acct"]')?.click();
    await new Promise((r) => setTimeout(r, 200));
    document.querySelector('.workbench-sidebar [data-tab="tools"]')?.click();
    await new Promise((r) => setTimeout(r, 150));
    document.querySelector('[data-open-sandbox="acct-profit-health"]')?.click();
    await new Promise((r) => setTimeout(r, 180));
  `);
  const desktopAcctSandboxShot = path.join(shotDir, 'desktop-acct-sandbox.png');
  await cdp.screenshot(desktopAcctSandboxShot);

  await cdp.evaluate(`
    document.querySelector('.workbench-sidebar [data-tab="notes"]')?.click();
    await new Promise((r) => setTimeout(r, 220));
    document.querySelector('[data-toc-mod="m4"]')?.click();
    await new Promise((r) => setTimeout(r, 180));
    document.querySelector('[data-action="toggle-notes-split"]')?.click();
    await new Promise((r) => setTimeout(r, 180));
    document.querySelector('[data-notes-focus-kp="kp-acct-m4-2"]')?.click();
    await new Promise((r) => setTimeout(r, 180));
    document.querySelector('[data-split-mode="sandbox"]')?.click();
    await new Promise((r) => setTimeout(r, 220));
  `);
  const desktopNotesSplitShot = path.join(shotDir, 'desktop-notes-split.png');
  await cdp.screenshot(desktopNotesSplitShot);
  await cdp.evaluate(`
    document.querySelector('[data-action="toggle-notes-split"]')?.click();
    await new Promise((r) => setTimeout(r, 120));
    document.querySelector('.workbench-sidebar [data-tab="quiz"]')?.click();
    await new Promise((r) => setTimeout(r, 220));
    document.querySelector('[data-action="toggle-quiz-split"]')?.click();
    await new Promise((r) => setTimeout(r, 220));
  `);
  const desktopQuizSplitShot = path.join(shotDir, 'desktop-quiz-split.png');
  await cdp.screenshot(desktopQuizSplitShot);
  await cdp.evaluate(`
    document.querySelector('[data-action="toggle-quiz-split"]')?.click();
    await new Promise((r) => setTimeout(r, 120));
    document.querySelector('[data-course-switch="frm"]')?.click();
    await new Promise((r) => setTimeout(r, 180));
  `);

  // 6c. Full EN-Mode Zero-CJK DOM Regression Gate (runs after cold-entry CSS gate and before Step 7 uploads Chinese test docs)
  const enZeroCjkGate = await cdp.evaluate(`
    const CJK_RE = /[\\p{Script=Han}\\u3000-\\u303f\\ufe30-\\ufe4f\\uff01-\\uff0f\\uff1a-\\uff20\\uff3b-\\uff40\\uff5b-\\uff65]/u;
    const isVisibleEl = (el) => {
      if (!el || el.closest('[hidden], script, style, noscript')) return false;
      const st = window.getComputedStyle(el);
      return st.display !== 'none' && st.visibility !== 'hidden';
    };
    const isAllowedZhToggle = (el) => {
      const btn = el.closest('[role="group"][aria-label="Language Mode"] button[data-lang="zh"]');
      if (!btn) return false;
      const t = (btn.textContent || '').trim();
      return t === '中' || t === '中文';
    };
    const waitFor = async (predicate, desc, timeoutMs = 3000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (predicate()) return;
        await new Promise((r) => setTimeout(r, 40));
      }
      throw new Error('Timed out waiting for: ' + desc);
    };
    const clickRequired = (selector, desc) => {
      const candidates = Array.from(document.querySelectorAll(selector));
      const el = candidates.find((c) => isVisibleEl(c) && !c.disabled) || candidates[0];
      if (!el) throw new Error('Missing required control: ' + desc + ' (' + selector + ')');
      if (el.disabled) throw new Error('Control is disabled: ' + desc + ' (' + selector + ')');
      el.click();
      return el;
    };
    const collectLeaks = (label) => {
      const leaks = [];
      if (CJK_RE.test(document.title)) leaks.push(label + ':title:' + document.title);
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        const txt = (node.nodeValue || '').trim();
        if (!txt || !CJK_RE.test(txt)) continue;
        const parent = node.parentElement;
        if (!parent || !isVisibleEl(parent)) continue;
        if (isAllowedZhToggle(parent)) continue;
        leaks.push(label + ':text:' + txt.slice(0, 60));
        if (leaks.length >= 16) break;
      }
      for (const el of document.querySelectorAll('[placeholder], [title], [aria-label]')) {
        if (!isVisibleEl(el) || isAllowedZhToggle(el)) continue;
        for (const attr of ['placeholder', 'title', 'aria-label']) {
          const val = el.getAttribute(attr) || '';
          if (val && CJK_RE.test(val)) {
            leaks.push(label + ':' + attr + ':' + val.slice(0, 48));
          }
        }
      }
      return leaks;
    };

    const allLeaks = [];
    const stepsCompleted = [];

    clickRequired('[data-action="sidebar-back-hub"]', 'sidebar back to Hub');
    await waitFor(() => Boolean(document.querySelector('[data-hub-open="builtin-course-acct"]')), 'Hub loaded');

    clickRequired('[role="group"][aria-label="Language Mode"] button[data-lang="en"]', 'EN language toggle');
    await waitFor(() => document.documentElement.lang === 'en', 'html lang=en');

    // Hub in EN mode (zero CJK + zero 'ZH' source-lang badge on all 3 built-in courses)
    const zhBadgesOnBuiltin = document.querySelectorAll('[data-source-lang="zh"]').length;
    allLeaks.push(...collectLeaks('hub'));
    stepsCompleted.push('hub');

    // Hub EN Search results & snippet verification (verifies concrete hit & EN snippet prefixes with zero CJK)
    const hubSearchInput = document.querySelector('input[data-search="hub-directory"]');
    if (!hubSearchInput) throw new Error('Missing Hub search input');
    hubSearchInput.value = 'Accrual';
    hubSearchInput.dispatchEvent(new Event('input', { bubbles: true }));
    await waitFor(
      () => {
        const leaf = document.querySelector('[data-tree-kp="kp-acct-m1-2"] .hub-child-text');
        return Boolean(leaf && /Accrual/i.test(leaf.textContent || ''));
      },
      'Hub KP search result rendered for Accrual'
    );
    allLeaks.push(...collectLeaks('hub-search-kp'));
    hubSearchInput.value = 'HWM';
    hubSearchInput.dispatchEvent(new Event('input', { bubbles: true }));
    await waitFor(
      () =>
        !document.querySelector('[data-tree-kp="kp-acct-m1-2"]') &&
        Array.from(document.querySelectorAll('.hub-child-leaf .hub-child-text')).some((el) =>
          /HWM/i.test(el.textContent || '')
        ),
      'Hub HWM search hit rendered and previous Accrual hit replaced'
    );
    allLeaks.push(...collectLeaks('hub-search-hwm'));
    hubSearchInput.value = 'zzz_no_such_findeck_term_999';
    hubSearchInput.dispatchEvent(new Event('input', { bubbles: true }));
    await waitFor(
      () => document.querySelectorAll('.hub-child-leaf').length === 0,
      'Hub zero-match search clears leaf hits'
    );
    allLeaks.push(...collectLeaks('hub-search-empty'));
    hubSearchInput.value = '';
    hubSearchInput.dispatchEvent(new Event('input', { bubbles: true }));
    await waitFor(() => Boolean(document.querySelector('[data-hub-open="builtin-course-acct"]')), 'Hub search cleared');
    stepsCompleted.push('hub-search');

    // Accounting (acct): Notes (All Modules + interactive equation) + Flashcards + Quiz
    clickRequired('[data-hub-open="builtin-course-acct"]', 'open Acct course');
    await waitFor(() => Boolean(document.querySelector('[id^="kp-acct-"]')), 'Acct notes loaded');
    clickRequired('[data-action="notes-toggle-all-desktop"]', 'Acct expand all modules');
    await waitFor(() => document.querySelectorAll('[id^="kp-acct-"]').length >= 16, 'Acct all 16 KPs visible');
    const eqBefore = document.querySelector('[data-diagram="accounting-equation"] svg')?.getAttribute('aria-label') || '';
    clickRequired('[data-acct-tx="both-increase"]', 'Acct equation +10 tx');
    await waitFor(
      () => (document.querySelector('[data-diagram="accounting-equation"] svg')?.getAttribute('aria-label') || '') !== eqBefore,
      'Acct equation updated'
    );
    allLeaks.push(...collectLeaks('acct-notes'));
    clickRequired('[data-acct-tx="reset"]', 'Acct equation reset');
    await waitFor(
      () => (document.querySelector('[data-diagram="accounting-equation"] svg')?.getAttribute('aria-label') || '').includes('Assets 100'),
      'Acct equation reset to 100'
    );
    stepsCompleted.push('acct-notes');

    clickRequired('.workbench-sidebar [data-tab="cards"]', 'Acct cards tab');
    await waitFor(() => Boolean(document.querySelector('[data-action="flip-card"]')), 'Acct flashcard visible');
    clickRequired('[data-action="flip-card"]', 'Acct flip card');
    await waitFor(() => Boolean(document.querySelector('.flashcard-answer')), 'Acct card answer visible');
    allLeaks.push(...collectLeaks('acct-cards'));
    stepsCompleted.push('acct-cards');

    clickRequired('.workbench-sidebar [data-tab="quiz"]', 'Acct quiz tab');
    await waitFor(() => Boolean(document.querySelector('[data-quiz-id="acct-q01"] [data-quiz-option="0"]')), 'Acct quiz visible');
    clickRequired('[data-quiz-id="acct-q01"] [data-quiz-option="0"]', 'Acct answer q01');
    await waitFor(() => Boolean(document.querySelector('[data-quiz-id="acct-q01"] .quiz-feedback')), 'Acct quiz feedback visible');
    allLeaks.push(...collectLeaks('acct-quiz'));
    stepsCompleted.push('acct-quiz');

    // Marxism (marx): Notes (All Modules + cycle/flow figures) + Flashcards + Quiz
    clickRequired('[data-course-switch="marx"]', 'switch to Marx course');
    await waitFor(() => (document.querySelector('.workbench-sidebar')?.innerText || '').includes('Marxism'), 'Marx active');
    clickRequired('.workbench-sidebar [data-tab="notes"]', 'Marx notes tab');
    await waitFor(() => Boolean(document.querySelector('[id^="kp-marx-"]')), 'Marx notes visible');
    clickRequired('[data-action="notes-toggle-all-desktop"]', 'Marx expand all modules');
    await waitFor(() => document.querySelectorAll('[id^="kp-marx-"]').length >= 16, 'Marx all 16 KPs visible');
    allLeaks.push(...collectLeaks('marx-notes'));
    stepsCompleted.push('marx-notes');

    clickRequired('.workbench-sidebar [data-tab="cards"]', 'Marx cards tab');
    await waitFor(() => Boolean(document.querySelector('[data-action="flip-card"]')), 'Marx flashcard visible');
    clickRequired('[data-action="flip-card"]', 'Marx flip card');
    await waitFor(() => Boolean(document.querySelector('.flashcard-answer')), 'Marx card answer visible');
    allLeaks.push(...collectLeaks('marx-cards'));
    stepsCompleted.push('marx-cards');

    clickRequired('.workbench-sidebar [data-tab="quiz"]', 'Marx quiz tab');
    await waitFor(() => Boolean(document.querySelector('[data-quiz-id="marx-q01"] [data-quiz-option="0"]')), 'Marx quiz visible');
    clickRequired('[data-quiz-id="marx-q01"] [data-quiz-option="0"]', 'Marx answer q01');
    await waitFor(() => Boolean(document.querySelector('[data-quiz-id="marx-q01"] .quiz-feedback')), 'Marx quiz feedback visible');
    allLeaks.push(...collectLeaks('marx-quiz'));
    stepsCompleted.push('marx-quiz');

    // FRM: Notes + Tools
    clickRequired('[data-course-switch="frm"]', 'switch to FRM course');
    await waitFor(() => (document.querySelector('.workbench-sidebar')?.innerText || '').includes('Financial Markets'), 'FRM active');
    clickRequired('.workbench-sidebar [data-tab="notes"]', 'FRM notes tab');
    await waitFor(() => Boolean(document.querySelector('[id^="kp-m"]')), 'FRM notes visible');
    clickRequired('[data-action="notes-toggle-all-desktop"]', 'FRM expand all modules');
    await waitFor(() => document.querySelectorAll('[id^="kp-m"]').length >= 12, 'FRM all 12 KPs visible');
    allLeaks.push(...collectLeaks('frm-notes'));
    stepsCompleted.push('frm-notes');

    clickRequired('.workbench-sidebar [data-tab="tools"]', 'FRM tools directory');
    await waitFor(() => Boolean(document.querySelector('[data-sandbox-directory="true"]')), 'Sandbox directory visible');
    allLeaks.push(...collectLeaks('sandbox-directory'));
    clickRequired('[data-open-sandbox="bsm"]', 'Open FRM BSM sandbox');
    await waitFor(() => Boolean(document.querySelector('[data-sandbox="bsm"]')), 'FRM BSM sandbox visible');
    allLeaks.push(...collectLeaks('frm-tools'));
    clickRequired('[data-action="sandbox-back-dir"]', 'Back to sandbox directory');
    await waitFor(() => Boolean(document.querySelector('[data-sandbox-directory="true"]')), 'Sandbox directory back');
    clickRequired('[data-sandbox-folder-toggle="acct"]', 'Expand Accounting sandbox folder');
    await waitFor(() => Boolean(document.querySelector('[data-open-sandbox="acct-bank-rec"]')), 'Accounting sandboxes listed');
    clickRequired('[data-open-sandbox="acct-bank-rec"]', 'Open Accounting Bank Rec sandbox');
    await waitFor(() => Boolean(document.querySelector('[data-sandbox="acct-bank-rec"]')), 'Accounting Bank Rec visible');
    allLeaks.push(...collectLeaks('acct-sandbox-bank-rec'));
    clickRequired('[data-switch-sandbox="acct-reclass"]', 'Switch to Accounting Reclass sandbox');
    await waitFor(() => Boolean(document.querySelector('[data-sandbox="acct-reclass"]')), 'Accounting Reclass visible');
    allLeaks.push(...collectLeaks('acct-sandbox-reclass'));
    clickRequired('[data-switch-sandbox="acct-profit-health"]', 'Switch to Accounting Profit Health sandbox');
    await waitFor(() => Boolean(document.querySelector('[data-sandbox="acct-profit-health"]')), 'Accounting Profit Health visible');
    allLeaks.push(...collectLeaks('acct-sandbox-profit-health'));
    // Also verify Notes & Quiz Split Visual (both visual and sandbox modes) in EN mode for zero CJK leaks
    clickRequired('.workbench-sidebar [data-tab="notes"]', 'Acct notes for EN split check');
    await waitFor(() => Boolean(document.querySelector('[data-action="toggle-notes-split"]')), 'Notes split toggle visible');
    clickRequired('[data-toc-mod="m4"]', 'Acct M4 for bank-rec sandbox split check');
    await waitFor(() => Boolean(document.querySelector('#kp-acct-m4-2')), 'Acct M4-2 visible');
    clickRequired('[data-action="toggle-notes-split"]', 'Open Notes split visual');
    await waitFor(() => Boolean(document.querySelector('[data-split-visual-pane="true"]')), 'Notes split pane visible');
    clickRequired('[data-notes-focus-kp="kp-acct-m4-2"]', 'Focus M4-2 in Notes split');
    await waitFor(() => Boolean(document.querySelector('[data-split-mode="sandbox"]')), 'Notes split sandbox toggle visible');
    allLeaks.push(...collectLeaks('notes-split-visual'));
    clickRequired('[data-split-mode="sandbox"]', 'Switch Notes split pane to sandbox');
    await waitFor(() => Boolean(document.querySelector('[data-split-sandbox="acct-bank-rec"] svg')), 'Notes embedded sandbox SVG visible');
    allLeaks.push(...collectLeaks('notes-split-sandbox'));
    clickRequired('[data-action="toggle-notes-split"]', 'Close Notes split visual');
    clickRequired('.workbench-sidebar [data-tab="quiz"]', 'Acct quiz for EN split check');
    await waitFor(() => Boolean(document.querySelector('[data-action="toggle-quiz-split"]')), 'Quiz split toggle visible');
    clickRequired('[data-action="toggle-quiz-split"]', 'Open Quiz split visual');
    await waitFor(() => Boolean(document.querySelector('[data-split-visual-pane="true"]')), 'Quiz split pane visible');
    allLeaks.push(...collectLeaks('quiz-split-visual'));
    clickRequired('[data-action="toggle-quiz-split"]', 'Close Quiz split visual');
    stepsCompleted.push('frm-tools');

    // Materials Empty State + Upload Panel + Submissions Dialog in EN mode
    clickRequired('.workbench-sidebar [data-tab="materials"]', 'Materials tab');
    await waitFor(() => Boolean(document.querySelector('.materials-empty')), 'Materials EN empty state visible');
    allLeaks.push(...collectLeaks('materials-policy'));
    stepsCompleted.push('materials-policy');

    clickRequired('[data-action="toggle-upload-panel"]', 'open Upload panel');
    await waitFor(() => Boolean(document.querySelector('input[data-input="material-file"]')), 'Upload panel open');
    allLeaks.push(...collectLeaks('materials-upload'));
    clickRequired('[data-action="toggle-upload-panel"]', 'close Upload panel');
    await waitFor(() => !document.querySelector('input[data-input="material-file"]'), 'Upload panel closed');
    stepsCompleted.push('materials-upload');

    clickRequired('[data-action="open-submit-portal"]', 'open Submissions modal');
    await waitFor(() => Boolean(document.querySelector('[data-submissions-dialog="true"]')), 'Submissions modal open');
    allLeaks.push(...collectLeaks('submissions-modal'));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await waitFor(() => !document.querySelector('[data-submissions-dialog="true"]'), 'Submissions modal closed');
    stepsCompleted.push('submissions-modal');

    return {
      ok: zhBadgesOnBuiltin === 0 && allLeaks.length === 0 && stepsCompleted.length === 13,
      zhBadgesOnBuiltin,
      stepsCompleted,
      leaks: allLeaks,
    };
  `);
  assert(
    enZeroCjkGate.ok,
    `EN-Mode Zero-CJK DOM Regression Gate failed: ${JSON.stringify(enZeroCjkGate)}`
  );

  // 6d. Mobile EN-Mode Zero-CJK + Zero-Overflow Spot Check (390x844), then cleanly restore Desktop + BI mode
  await cdp.setViewport(390, 844, true);
  const mobileEnGate = await cdp.evaluate(`
    const CJK_RE = /[\\p{Script=Han}\\u3000-\\u303f\\ufe30-\\ufe4f\\uff01-\\uff0f\\uff1a-\\uff20\\uff3b-\\uff40\\uff5b-\\uff65]/u;
    const isVisibleEl = (el) => {
      if (!el || el.closest('[hidden], script, style, noscript')) return false;
      const st = window.getComputedStyle(el);
      return st.display !== 'none' && st.visibility !== 'hidden';
    };
    const isAllowedZhToggle = (el) => {
      const btn = el.closest('[role="group"][aria-label="Language Mode"] button[data-lang="zh"]');
      if (!btn) return false;
      const t = (btn.textContent || '').trim();
      return t === '中' || t === '中文';
    };
    const scanMobile = (label) => {
      const leaks = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        const txt = (node.nodeValue || '').trim();
        if (!txt || !CJK_RE.test(txt)) continue;
        const parent = node.parentElement;
        if (!parent || !isVisibleEl(parent) || isAllowedZhToggle(parent)) continue;
        leaks.push(label + ':' + txt.slice(0, 60));
      }
      return leaks;
    };
    await new Promise((r) => setTimeout(r, 120));
    const leaks = [...scanMobile('mobile-en-materials')];
    const overflow = document.documentElement.scrollWidth > window.innerWidth;
    return {
      ok: document.documentElement.lang === 'en' && leaks.length === 0 && !overflow,
      leaks,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    };
  `);
  assert(mobileEnGate.ok, `Mobile EN-mode gate failed: ${JSON.stringify(mobileEnGate)}`);
  await cdp.setViewport(1440, 900, false);

  // Verify ZH and BI toggles work cleanly before proceeding to Step 7+
  const langRestoreGate = await cdp.evaluate(`
    const qBtn = (mode) =>
      document.querySelector('[role="group"][aria-label="Language Mode"] button[data-lang="' + mode + '"]');
    const zhBtn = qBtn('zh');
    if (!zhBtn) throw new Error('ZH language switcher button missing');
    zhBtn.click();
    await new Promise((r) => setTimeout(r, 100));
    const zhOk =
      document.documentElement.lang === 'zh-CN' &&
      qBtn('zh')?.getAttribute('aria-pressed') === 'true';
    const biBtn = qBtn('bi');
    if (!biBtn) throw new Error('BI language switcher button missing');
    biBtn.click();
    await new Promise((r) => setTimeout(r, 120));
    const biOk =
      document.documentElement.lang === 'zh-CN' &&
      qBtn('bi')?.getAttribute('aria-pressed') === 'true';
    return { ok: zhOk && biOk, zhOk, biOk };
  `);
  assert(langRestoreGate.ok, `Language restore gate failed: ${JSON.stringify(langRestoreGate)}`);

  // 7. Dual-Channel Upload: Agent `.findeck.json` Pack + Raw `.md` Upload
  await cdp.evaluate(switchTabScript('materials'));
  const packUploadCheck = await cdp.evaluate(`
    const openBtn = document.querySelector('[data-action="toggle-upload-panel"]');
    if (!openBtn) return { ok: false, reason: 'Upload toggle missing' };
    openBtn.click();
    await new Promise((r) => setTimeout(r, 120));

    const fileInput = document.querySelector('input[data-input="material-file"]');
    if (!fileInput) return { ok: false, reason: 'File input missing' };

    const samplePack = JSON.stringify({
      schema: 'findeck-pack/v1',
      docType: 'policy',
      title: 'E2E测试：实验室门禁与安全包',
      summary: '自动化测试导入的 Agent 标准知识包。',
      policy: {
        scope: { audience: '在校学生', effectiveDate: '2026', issuingBody: '实验中心', summary: '门禁规范' },
        redLines: [{ id: 'r1', severity: 'must-not', title: '禁止代刷门禁', detail: '一人一卡', consequence: '暂停权限', clauseRef: '第3条', clauseAnchor: 'clause-03' }],
        decisionRules: [{ id: 'd1', scenario: '门禁', condition: '安全考试>=90分', outcome: '开通门禁', eligibilityTag: 'eligible', clauseRef: '第3条', clauseAnchor: 'clause-03' }],
        procedures: [{ step: 1, title: '线上考试', actor: '学生', deadline: '进室前', action: '考满90分', clauseRef: '第3条', clauseAnchor: 'clause-03' }],
        checklist: [{ id: 'c1', label: '安全承诺书', required: true }],
        faqs: [{ id: 'f1', question: '能代刷吗？', answer: '不能', clauseRef: '第3条', clauseAnchor: 'clause-03' }],
        clauses: [{ id: 'clause-03', clauseNo: '第三条', chapter: '第一章', title: '实名准入', body: '严禁转借或代刷门禁卡。' }]
      }
    });

    const dt = new DataTransfer();
    dt.items.add(new File([samplePack], 'lab-e2e.findeck.json', { type: 'application/json' }));
    fileInput.files = dt.files;
    fileInput.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 250));

    const publishBtn = document.querySelector('[data-action="publish-material"]');
    if (!publishBtn) return { ok: false, reason: 'Publish button missing for Agent pack' };
    publishBtn.click();
    await new Promise((r) => setTimeout(r, 300));

    const analysisText = document.querySelector('[data-pane="analysis"]')?.innerText || '';
    const originalText = document.querySelector('[data-pane="original"]')?.innerText || '';
    return {
      ok: analysisText.includes('禁止代刷门禁') && originalText.includes('严禁转借或代刷门禁卡'),
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    };
  `);
  assert(packUploadCheck.ok, `Agent .findeck.json pack upload failed: ${JSON.stringify(packUploadCheck)}`);

  // 7a-2. Verify persisted ZH-uploaded Policy keeps active scenario filter & shows Source: ZH badge when toggled to EN
  const persistedPolicyLangToggleGate = await cdp.evaluate(`
    const scenarioBtn = document.querySelector('[data-policy-scenario="门禁"]');
    if (!scenarioBtn) throw new Error('Expected uploaded policy scenario pill missing');
    scenarioBtn.click();
    await new Promise((r) => setTimeout(r, 80));
    const cardsZh = document.querySelectorAll('[data-decision-id]').length;
    const enBtn = document.querySelector('[role="group"][aria-label="Language Mode"] button[data-lang="en"]');
    if (!enBtn) throw new Error('EN toggle missing during persisted policy check');
    enBtn.click();
    await new Promise((r) => setTimeout(r, 140));
    const cardsEn = document.querySelectorAll('[data-decision-id]').length;
    const scenarioPillStillActive = Boolean(
      document.querySelector('[data-policy-scenario="门禁"].active')
    );
    const hasSourceZhBadge = Boolean(document.querySelector('[data-source-lang="zh"]'));
    const biBtn = document.querySelector('[role="group"][aria-label="Language Mode"] button[data-lang="bi"]');
    if (!biBtn) throw new Error('BI toggle missing after persisted policy check');
    biBtn.click();
    await new Promise((r) => setTimeout(r, 120));
    return {
      ok: cardsZh === 1 && cardsEn === 1 && scenarioPillStillActive && hasSourceZhBadge,
      cardsZh,
      cardsEn,
      scenarioPillStillActive,
      hasSourceZhBadge,
    };
  `);
  assert(
    persistedPolicyLangToggleGate.ok,
    `Persisted ZH policy EN toggle & scenario filter gate failed: ${JSON.stringify(persistedPolicyLangToggleGate)}`
  );

  // Also test raw .md upload
  const mdUploadCheck = await cdp.evaluate(`
    document.querySelector('[data-action="toggle-upload-panel"]')?.click();
    await new Promise((r) => setTimeout(r, 120));
    const fileInput = document.querySelector('input[data-input="material-file"]');
    const sampleMd = '# 期权平价速查\\n\\n## 一、核心公式\\nc + K * e^(-r * T) = p + S\\n\\n## 二、避坑\\n注意误区：风险中性定价绝不使用股票预期收益率 μ。';
    const dt = new DataTransfer();
    dt.items.add(new File([sampleMd], 'bsm-e2e.md', { type: 'text/markdown' }));
    fileInput.files = dt.files;
    fileInput.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 250));
    document.querySelector('[data-action="publish-material"]')?.click();
    await new Promise((r) => setTimeout(r, 300));
    const analysisText = document.querySelector('[data-pane="analysis"]')?.innerText || '';
    const originalText = document.querySelector('[data-pane="original"]')?.innerText || '';
    return {
      ok: analysisText.includes('c + K') && originalText.includes('核心公式'),
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    };
  `);
  assert(mdUploadCheck.ok, `Raw .md upload check failed: ${JSON.stringify(mdUploadCheck)}`);

  // 7b. Wave 0 Browser E2E: .pptx Slide Deck Upload + In-Doc Highlight + Valid OLE2 .doc Archive + Disguised HTML .doc Rejection
  const wave0OfficeUploadCheck = await cdp.evaluate(`
    const crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let c = n;
      for (let k = 0; k < 8; k += 1) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      crcTable[n] = c >>> 0;
    }
    const crc32 = (u8) => {
      let c = 0xffffffff;
      for (let i = 0; i < u8.length; i += 1) c = crcTable[(c ^ u8[i]) & 0xff] ^ (c >>> 8);
      return (c ^ 0xffffffff) >>> 0;
    };
    const buildStoredZip = (entries) => {
      const enc = new TextEncoder();
      const localParts = [];
      const cdParts = [];
      let offset = 0;
      for (const item of entries) {
        const nameBytes = enc.encode(item.name);
        const rawBytes = enc.encode(item.content);
        const crc = crc32(rawBytes);
        const lfh = new Uint8Array(30 + nameBytes.length);
        const lv = new DataView(lfh.buffer);
        lv.setUint32(0, 0x04034b50, true);
        lv.setUint16(4, 20, true);
        lv.setUint32(14, crc, true);
        lv.setUint32(18, rawBytes.byteLength, true);
        lv.setUint32(22, rawBytes.byteLength, true);
        lv.setUint16(26, nameBytes.length, true);
        lfh.set(nameBytes, 30);

        const cdh = new Uint8Array(46 + nameBytes.length);
        const cv = new DataView(cdh.buffer);
        cv.setUint32(0, 0x02014b50, true);
        cv.setUint16(4, 20, true);
        cv.setUint16(6, 20, true);
        cv.setUint32(16, crc, true);
        cv.setUint32(20, rawBytes.byteLength, true);
        cv.setUint32(24, rawBytes.byteLength, true);
        cv.setUint16(28, nameBytes.length, true);
        cv.setUint32(42, offset, true);
        cdh.set(nameBytes, 46);

        localParts.push(lfh, rawBytes);
        cdParts.push(cdh);
        offset += lfh.byteLength + rawBytes.byteLength;
      }
      const cdOffset = offset;
      const cdSize = cdParts.reduce((s, p) => s + p.byteLength, 0);
      const eocd = new Uint8Array(22);
      const ev = new DataView(eocd.buffer);
      ev.setUint32(0, 0x06054b50, true);
      ev.setUint16(8, entries.length, true);
      ev.setUint16(10, entries.length, true);
      ev.setUint32(12, cdSize, true);
      ev.setUint32(16, cdOffset, true);

      const out = new Uint8Array(cdOffset + cdSize + 22);
      let cursor = 0;
      for (const p of [...localParts, ...cdParts, eocd]) {
        out.set(p, cursor);
        cursor += p.byteLength;
      }
      return out;
    };

    const pptxBytes = buildStoredZip([
      {
        name: '_rels/.rels',
        content: '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/></Relationships>',
      },
      {
        name: 'ppt/presentation.xml',
        content: '<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:sldSz cx="12192000" cy="6858000"/><p:sldIdLst><p:sldId id="256" r:id="rIdS1"/></p:sldIdLst></p:presentation>',
      },
      {
        name: 'ppt/_rels/presentation.xml.rels',
        content: '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdS1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/></Relationships>',
      },
      {
        name: 'ppt/slides/slide1.xml',
        content: '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>E2E 幻灯片：期权平价</a:t></a:r></a:p></p:txBody></p:sp><p:sp><p:txBody><a:p><a:r><a:t>无套利核心关键词：Delta对冲</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>',
      },
    ]);

    // (a) Upload .pptx -> verify Slide Deck Reader, #slide-1 anchor, and in-doc highlight
    document.querySelector('[data-action="toggle-upload-panel"]')?.click();
    await new Promise((r) => setTimeout(r, 120));
    let fileInput = document.querySelector('input[data-input="material-file"]');
    let dt = new DataTransfer();
    dt.items.add(new File([pptxBytes], 'derivatives-e2e.pptx', { type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' }));
    fileInput.files = dt.files;
    fileInput.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 300));
    document.querySelector('[data-action="publish-material"]')?.click();
    await new Promise((r) => setTimeout(r, 350));

    const hasPptxSheet = Boolean(document.querySelector('[data-pptx-sheet="true"]'));
    const hasSlide1 = Boolean(document.getElementById('slide-1'));
    const origSearch = document.querySelector('input[data-search="original-doc"]');
    if (origSearch) {
      origSearch.value = 'Delta对冲';
      origSearch.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 120));
    }
    const pptxHitCount = document.querySelectorAll('[data-pptx-sheet="true"] mark.doc-search-hit').length;
    document.querySelector('[data-action="orig-search-clear"]')?.click();
    await new Promise((r) => setTimeout(r, 100));

    // (b) Upload valid 512-byte OLE2 .doc -> verify archive-only card
    const ole2 = new Uint8Array(512);
    ole2.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1], 0);
    const ov = new DataView(ole2.buffer);
    ov.setUint16(24, 0x003e, true);
    ov.setUint16(26, 0x0003, true);
    ov.setUint16(28, 0xfffe, true);
    ov.setUint16(30, 0x0009, true);
    ov.setUint16(32, 0x0006, true);

    document.querySelector('[data-action="toggle-upload-panel"]')?.click();
    await new Promise((r) => setTimeout(r, 120));
    fileInput = document.querySelector('input[data-input="material-file"]');
    dt = new DataTransfer();
    dt.items.add(new File([ole2], 'legacy-handbook.doc', { type: 'application/msword' }));
    fileInput.files = dt.files;
    fileInput.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 250));
    document.querySelector('[data-action="publish-material"]')?.click();
    await new Promise((r) => setTimeout(r, 300));
    const hasLegacyArchive = Boolean(document.querySelector('[data-legacy-archive="true"]'));

    // (c) Upload disguised HTML masquerading as .doc -> verify ERR_LEGACY_FORMAT_MISMATCH banner
    document.querySelector('[data-action="toggle-upload-panel"]')?.click();
    await new Promise((r) => setTimeout(r, 120));
    fileInput = document.querySelector('input[data-input="material-file"]');
    dt = new DataTransfer();
    dt.items.add(new File(['<!DOCTYPE html><html><body>fake</body></html>'], 'spoof.doc', { type: 'application/msword' }));
    fileInput.files = dt.files;
    fileInput.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 250));
    const mismatchErrText = document.querySelector('.error-banner')?.textContent || '';
    document.querySelector('[data-action="toggle-upload-panel"]')?.click();
    await new Promise((r) => setTimeout(r, 100));

    return {
      ok: hasPptxSheet && hasSlide1 && pptxHitCount >= 1 && hasLegacyArchive && mismatchErrText.includes('ERR_LEGACY_FORMAT_MISMATCH'),
      hasPptxSheet,
      hasSlide1,
      pptxHitCount,
      hasLegacyArchive,
      mismatchErrText,
    };
  `);
  assert(
    wave0OfficeUploadCheck.ok,
    `Wave 0 Office (.pptx/.doc/spoof) E2E failed: ${JSON.stringify(wave0OfficeUploadCheck)}`
  );

  // 7b2. Dynamic Course Pack (findeck-course/v2) E2E: Raw Course MD Guardrail + Direct Paste JSON -> Full Course Workbench (Notes/Figure/SM-2/Quiz) + Hub Course Entry
  const dynamicCourseE2e = await cdp.evaluate(`
    // (a) Verify raw course .md triggers Course Structure Guardrail
    document.querySelector('[data-action="toggle-upload-panel"]')?.click();
    await new Promise((r) => setTimeout(r, 120));
    const fileInput = document.querySelector('input[data-input="material-file"]');
    const dt = new DataTransfer();
    dt.items.add(new File(['# 宏观经济学笔记\\n\\n## 考点一\\n公式：Y = C + I + G + NX'], 'macro-raw.md', { type: 'text/markdown' }));
    fileInput.files = dt.files;
    fileInput.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 220));
    const hasRawCourseGuardrail = Boolean(document.querySelector('[data-guardrail="raw-course-md"]'));

    // (b) Paste fenced findeck-course/v2 JSON directly (zero file creation) and publish
    document.querySelector('[data-action="toggle-paste-json"]')?.click();
    await new Promise((r) => setTimeout(r, 100));
    const pasteArea = document.querySelector('textarea[data-input="paste-pack-json"]');
    if (!pasteArea) return { ok: false, reason: 'paste-pack-json textarea missing' };
    const fencedCourse = '\`\`\`json\\n' + JSON.stringify({
      schema: 'findeck-course/v2',
      slug: 'e2e-macro',
      titleZh: 'E2E动态课：宏观经济学精讲',
      groupZh: '宏观经济学',
      summaryZh: '验证粘贴 JSON 一键变身与金融市场同款的笔记、闪卡与模拟卷工作台。',
      bilingual: false,
      visibility: 'public',
      tags: ['宏观', 'E2E'],
      modules: [
        { id: 'm1', code: 'E1', titleZh: '国民收入核算', titleEn: 'GDP', summaryZh: '支出法核算', summaryEn: '' },
      ],
      spine: [
        { step: '01', mod: 'm1', titleZh: '产出核算', titleEn: 'Output', subtitleZh: '区分最终产品与转移支付', subtitleEn: '' },
      ],
      knowledgePoints: [
        {
          id: 'kp-e2e-macro-m1-1',
          mod: 'm1',
          modLabelZh: 'E1 · 国民收入核算',
          modLabelEn: '',
          anchor: 'E1-1 · GDP支出法',
          titleZh: 'GDP 支出法四项与转移支付排除',
          titleEn: '',
          essenceZh: 'GDP 只核算本期新生产的最终产品价值，二手房与转移支付不计入。',
          essenceEn: '',
          headersZh: ['项目', '口径', '易错点'],
          headersEn: [],
          rows: [
            { zh: ['消费 C', '居民日常消费', '居民买新房算投资 I'], en: [] },
            { zh: ['政府购买 G', '政府采购商品服务', '转移支付不计入 G'], en: [] },
          ],
          formula: 'Y = C + I + G + (X - M)',
          pitfallZh: '高频考坑：误把政府低保/养老金转移支付计入政府购买 G。',
          pitfallEn: '',
          figure: {
            kind: 'flow',
            titleZh: 'GDP 归类过滤链',
            nodesZh: ['本期新生产', '最终产品', '市场交易', '归入 C/I/G/NX'],
            captionZh: '按步骤剔除二手交易与转移支付。',
          },
        },
      ],
      flashcards: [
        {
          id: 'e2e-macro-c01',
          kpId: 'kp-e2e-macro-m1-1',
          mod: 'm1',
          qZh: '政府发放的养老金和低保计入 GDP 中的政府购买 G 吗？',
          qEn: '',
          aZh: '不计入。政府转移支付不对应当期新增商品或劳务生产，属于收入再分配，不计入 G。',
          aEn: '',
        },
      ],
      quizzes: [
        {
          id: 'e2e-macro-q01',
          kpId: 'kp-e2e-macro-m1-1',
          mod: 'm1',
          topicZh: 'GDP 口径',
          topicEn: '',
          qZh: '下列哪项应计入当期 GDP？',
          qEn: '',
          optsZh: ['买入二手车', '政府发放低保', '新建商品房销售', '二级市场买股票'],
          optsEn: ['', '', '', ''],
          ans: 2,
          expZh: '正确选 C。新建商品房属于当期新生产投资 I，计入 GDP。',
          expEn: '',
          trapNotesZh: '排雷：A 二手交易不重复计入；B 转移支付无对应产出；D 股票买卖为金融资产转移。',
          trapNotesEn: '',
        },
      ],
    }) + '\\n\`\`\`';
    pasteArea.value = fencedCourse;
    pasteArea.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('[data-action="load-pasted-json"]')?.click();
    await new Promise((r) => setTimeout(r, 250));
    document.querySelector('[data-action="publish-material"]')?.click();
    await new Promise((r) => setTimeout(r, 400));

    // (c) Verify auto-opened Course Workbench (Notes + Logic Figure)
    const kpCardEl = document.querySelector('[data-kp-id$="kp-e2e-macro-m1-1"]');
    const inNotesWithKp = Boolean(kpCardEl);
    const hasFigure = Boolean(kpCardEl?.querySelector('[data-kp-figure="figure"]'));
    const hasManageBtn = Boolean(document.querySelector('[data-action="manage-dynamic-course"]'));

    // (d) Switch to SM-2 Flashcards tab, flip & rate
    document.querySelector('[data-tab="cards"]')?.click();
    await new Promise((r) => setTimeout(r, 250));
    document.querySelector('[data-action="flip-card"]')?.click();
    await new Promise((r) => setTimeout(r, 120));
    const cardAnswerVisible = (document.body.innerText || '').includes('不对应当期新增商品');
    document.querySelector('[data-rating="good"]')?.click();
    await new Promise((r) => setTimeout(r, 150));

    // (e) Switch to Quiz tab, answer & jump back to Source KP
    document.querySelector('[data-tab="quiz"]')?.click();
    await new Promise((r) => setTimeout(r, 250));
    document.querySelector('[data-quiz-id$="e2e-macro-q01"] [data-quiz-option="2"]')?.click();
    await new Promise((r) => setTimeout(r, 150));
    const quizFeedbackOk = (document.body.innerText || '').includes('排雷：');
    document.querySelector('[data-jump-kp$="kp-e2e-macro-m1-1"]')?.click();
    await new Promise((r) => setTimeout(r, 250));
    const jumpedBackToKp = Boolean(document.querySelector('[data-kp-id$="kp-e2e-macro-m1-1"]'));

    // (f) Return to Hub and confirm dynamic course displays as native COURSE row
    document.querySelector('[data-action="sidebar-back-hub"]')?.click();
    await new Promise((r) => setTimeout(r, 250));
    const hubRows = Array.from(document.querySelectorAll('[data-entry-kind="course"]'));
    const dynCourseInHub = hubRows.some((r) => (r.textContent || '').includes('E2E动态课：宏观经济学精讲'));

    return {
      ok:
        hasRawCourseGuardrail &&
        inNotesWithKp &&
        hasFigure &&
        hasManageBtn &&
        cardAnswerVisible &&
        quizFeedbackOk &&
        jumpedBackToKp &&
        dynCourseInHub &&
        document.documentElement.scrollWidth <= window.innerWidth,
      hasRawCourseGuardrail,
      inNotesWithKp,
      hasFigure,
      hasManageBtn,
      cardAnswerVisible,
      quizFeedbackOk,
      jumpedBackToKp,
      dynCourseInHub,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    };
  `);
  assert(
    dynamicCourseE2e.ok,
    `Dynamic Course Pack (findeck-course/v2) E2E failed: ${JSON.stringify(dynamicCourseE2e)}`
  );

  // Restore materials tab for Wave 1A-Inbox modal assertions
  await cdp.evaluate(switchTabScript('materials'));

  // 7c. Wave 1A-Inbox Browser E2E: Strict adminVerified Inbox Hiding, Submit Portal Modal, Escape Close, `/` Non-Hijack, Zero Default Receipt Persistence
  const wave1aInboxDesktop = await cdp.evaluate(`
    const adminInboxBtnBefore = document.querySelector('[data-action="open-admin-inbox"]');
    const submitBtn = document.querySelector('[data-action="open-submit-portal"]');
    if (!submitBtn) return { ok: false, reason: 'open-submit-portal button missing' };

    // In unverified local/guest mode, 收件箱 button MUST remain hidden
    const adminHiddenWhenUnverified = !adminInboxBtnBefore;

    submitBtn.click();
    await new Promise((r) => setTimeout(r, 150));

    const dialog = document.querySelector('[data-submissions-dialog="true"]');
    const hasDialogRole = Boolean(dialog && dialog.getAttribute('role') === 'dialog' && dialog.getAttribute('aria-modal') === 'true');
    const dialogOverflow = document.documentElement.scrollWidth > window.innerWidth;

    // Pressing '/' while Submissions dialog is open must NOT hijack focus into background global search
    const activeBeforeSlash = document.activeElement;
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 80));
    const globalSearch = document.querySelector('input[data-search="global"]');
    const slashNotHijacked = document.activeElement !== globalSearch;

    // Opt-in personal-device receipt checkbox must default UNCHECKED, and localStorage must have zero auto-saved receipts
    const receiptCheckboxes = Array.from(dialog?.querySelectorAll('input[type="checkbox"]') || []);
    const allCheckboxesUnchecked = receiptCheckboxes.every((cb) => !cb.checked);
    const noAutoReceiptInStorage = window.localStorage.getItem('findeck_submission_receipts_optin_v1') === null;

    return {
      ok: adminHiddenWhenUnverified && hasDialogRole && !dialogOverflow && slashNotHijacked && allCheckboxesUnchecked && noAutoReceiptInStorage,
      adminHiddenWhenUnverified,
      hasDialogRole,
      dialogOverflow,
      slashNotHijacked,
      allCheckboxesUnchecked,
      noAutoReceiptInStorage,
      hadActive: Boolean(activeBeforeSlash),
    };
  `);
  assert(
    wave1aInboxDesktop.ok,
    `Wave 1A-Inbox Desktop modal gate failed: ${JSON.stringify(wave1aInboxDesktop)}`
  );
  const desktopSubmissionsLightShot = path.join(shotDir, 'desktop-submissions-light.png');
  await cdp.screenshot(desktopSubmissionsLightShot);

  // Close Submissions modal via Escape and confirm DOM cleanup
  const wave1aEscClose = await cdp.evaluate(`
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 120));
    return { closed: !document.querySelector('[data-submissions-dialog="true"]') };
  `);
  assert(wave1aEscClose.closed, 'Wave 1A-Inbox modal failed to close on Escape');

  // Verify ?submit=<slug> deep link auto-opens the Submissions dialog
  await cdp.navigate(`${baseUrl}?submit=demo-box-2026`);
  const deepLinkCheck = await cdp.evaluate(`
    const dialog = document.querySelector('[data-submissions-dialog="true"]');
    const inputs = Array.from(dialog?.querySelectorAll('input') || []);
    const hasSlugPrefilled = inputs.some((el) => (el.value || '').includes('demo-box-2026'));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 120));
    const closedAfter = !document.querySelector('[data-submissions-dialog="true"]');
    return { ok: Boolean(dialog) && hasSlugPrefilled && closedAfter, hasDialog: Boolean(dialog), hasSlugPrefilled, closedAfter };
  `);
  assert(deepLinkCheck.ok, `Wave 1A-Inbox ?submit=<slug> deep link gate failed: ${JSON.stringify(deepLinkCheck)}`);
  await cdp.navigate(baseUrl);

  // Verify homepage Hub & Desktop Sidebar Submit buttons are visible, hit-testable, open the portal, keep slug focus synced, and restore focus on Escape
  const hubAndSidebarSubmitCheck = await cdp.evaluate(`
    const waitFor = async (fn, ms = 2500) => {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        if (fn()) return true;
        await new Promise((r) => setTimeout(r, 30));
      }
      return false;
    };
    const isHitTestableBtn = (el) => {
      if (!el) return false;
      const st = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      if (st.display === 'none' || st.visibility === 'hidden' || st.pointerEvents === 'none') return false;
      if (r.width <= 20 || r.height <= 20 || r.left < 0 || r.top < 0 || r.right > window.innerWidth + 1 || r.bottom > window.innerHeight + 1) return false;
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return Boolean(hit && (hit === el || el.contains(hit)));
    };
    const testTrigger = async (selector, checkSlugSync = false) => {
      const closedBefore = !document.querySelector('[data-submissions-dialog="true"]');
      const btn = document.querySelector(selector);
      const hitTestable = isHitTestableBtn(btn);
      if (!closedBefore || !hitTestable) {
        return { ok: false, selector, closedBefore, hitTestable };
      }
      btn.focus();
      btn.click();
      const opened = await waitFor(() => Boolean(document.querySelector('[data-submissions-dialog="true"]')));
      const emptyHintReady = await waitFor(() => {
        const host = document.querySelector('[data-open-campaigns-host="true"]');
        return Boolean(host && !host.hidden && (host.textContent || '').trim().length > 0);
      });
      let slugSyncOk = true;
      if (checkSlugSync) {
        const slugInput = document.querySelector('[data-submissions-dialog="true"] input[type="text"]');
        const host = document.querySelector('[data-open-campaigns-host="true"]');
        if (!slugInput || !host) {
          slugSyncOk = false;
        } else {
          slugInput.focus();
          slugInput.value = 'manual-slug-check';
          slugInput.dispatchEvent(new Event('input', { bubbles: true }));
          const hiddenWhileTyping = host.hidden === true && document.activeElement === slugInput;
          slugInput.value = '';
          slugInput.dispatchEvent(new Event('input', { bubbles: true }));
          const restoredWhenCleared = host.hidden === false && document.activeElement === slugInput;
          slugSyncOk = hiddenWhileTyping && restoredWhenCleared;
        }
      }
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      const closed = await waitFor(() => !document.querySelector('[data-submissions-dialog="true"]'));
      const focusRestored = document.activeElement === btn;
      return {
        ok: closedBefore && hitTestable && opened && emptyHintReady && slugSyncOk && closed && focusRestored,
        closedBefore,
        hitTestable,
        opened,
        emptyHintReady,
        slugSyncOk,
        closed,
        focusRestored,
      };
    };
    const hubRes = await testTrigger('[data-action="hub-open-submit"]', true);
    const sidebarRes = await testTrigger('[data-action="sidebar-submit"]', false);
    return { ok: hubRes.ok && sidebarRes.ok, hubRes, sidebarRes };
  `);
  assert(
    hubAndSidebarSubmitCheck.ok,
    `Hub & Sidebar Submit trigger E2E gate failed: ${JSON.stringify(hubAndSidebarSubmitCheck)}`
  );

  // 8. High-Density University Catalog Stress Test (16+ realistic items across 5 sections + subgroups) + Mobile Zero-Overlap Checks (390x844 & 360x780)
  await cdp.evaluate(`
    const now = Date.now();
    const seedItems = [
      { id: 'seed-prob-1', title: '概率论与数理统计 · 期末核心考点', docType: 'course', section: 'course', group: '数理统计', format: 'md', ts: now - 1000 },
      { id: 'seed-prob-2', title: '概率论与数理统计 · 全真模拟卷', docType: 'course', section: 'course', group: '数理统计', format: 'pdf', ts: now - 2000 },
      { id: 'seed-acc-1', title: '会计学原理 · 分录与报表精讲', docType: 'course', section: 'course', group: '会计与经济', format: 'md', ts: now - 3000 },
      { id: 'seed-econ-1', title: '政治经济学 · 理论逻辑链与真题', docType: 'course', section: 'course', group: '会计与经济', format: 'md', ts: now - 4000 },
      { id: 'seed-val-1', title: '估值与风险建模 · 债券久期与凸性', docType: 'course', section: 'course', group: '金融学', format: 'pptx', ts: now - 5000 },
      { id: 'seed-ins-1', title: '财产与责任保险 · 赔付决策专题', docType: 'course', section: 'course', group: '保险学', format: 'docx', ts: now - 6000 },
      { id: 'seed-award-1', title: '本科生国家奖学金评审实施办法', docType: 'policy', section: 'awards', group: '国家奖学金', format: 'pdf', ts: now - 7000 },
      { id: 'seed-award-2', title: '综合测评德智体美劳加分细则', docType: 'policy', section: 'awards', group: '综合测评', format: 'docx', ts: now - 8000 },
      { id: 'seed-award-3', title: '校级优秀学生奖学金评定标准', docType: 'policy', section: 'awards', group: '校级奖学金', format: 'md', ts: now - 9000 },
      { id: 'seed-2c-1', title: '第二课堂成绩单学分认定办法', docType: 'policy', section: 'second_class', group: '学分认定', format: 'pdf', ts: now - 10000 },
      { id: 'seed-2c-2', title: '暑期社会实践立项与结项指南', docType: 'policy', section: 'second_class', group: '社会实践', format: 'docx', ts: now - 11000 },
      { id: 'seed-2c-3', title: '学科竞赛等级目录与志愿时长换算', docType: 'policy', section: 'second_class', group: '竞赛认定', format: 'md', ts: now - 12000 },
      { id: 'seed-acad-2', title: '本科生转专业考核与学分互认流程', docType: 'policy', section: 'academics', group: '转专业', format: 'pdf', ts: now - 13000 },
      { id: 'seed-gen-1', title: '实验室设备预约与开放时间手册', docType: 'general', section: 'general', group: '办事指南', format: 'md', ts: now - 14000 },
    ];
    await new Promise((resolve, reject) => {
      const req = indexedDB.open('findeck_materials_db_v1', 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('materials_meta')) db.createObjectStore('materials_meta', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('materials_blobs')) db.createObjectStore('materials_blobs', { keyPath: 'id' });
      };
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction('materials_meta', 'readwrite');
        const store = tx.objectStore('materials_meta');
        for (const s of seedItems) {
          store.put({
            id: s.id,
            title: s.title,
            fileName: s.id + '.' + s.format,
            format: s.format,
            parseStatus: 'parsed',
            indexingPolicy: 'indexable',
            mimeType: 'text/plain',
            sizeBytes: 1024,
            docType: s.docType,
            moduleTag: 'general',
            visibility: 'public',
            rawText: '# ' + s.title,
            rawTextLoaded: true,
            createdAt: s.ts,
            updatedAt: s.ts,
            source: 'local',
            hasFileBlob: false,
            analysis: {
              docType: s.docType,
              catalogSection: s.section,
              catalogGroup: s.group,
              domainLabel: s.group,
              summary: s.title,
              charCount: 40,
              wordCount: 20,
              estimatedReadMinutes: 1,
              bilingualRatio: 0,
              suggestedModule: 'general',
              outline: [{ level: 2, text: '第一章 总则', anchor: 'sec-1' }],
              keyPoints: ['示例要点'],
              formulas: [],
              pitfalls: [],
              glossary: [],
              flashcardDrafts: [],
            },
          });
        }
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => reject(tx.error);
      };
    });
  `);
  await cdp.navigate(baseUrl);

  const denseDesktopCheck = await cdp.evaluate(`
    const rows = Array.from(document.querySelectorAll('[data-hub-row] .hub-index-row'));
    const subBtns = document.querySelectorAll('[data-hub-nav="sidebar"] .sidebar-tree-subbtn').length;
    const maxRowHeight = rows.reduce((mx, r) => Math.max(mx, Math.round(r.getBoundingClientRect().height)), 0);
    const overlaps = rows.filter((row) => {
      const title = row.querySelector('.hub-row-title-btn')?.getBoundingClientRect();
      const meta = row.querySelector('.hub-row-meta-rail')?.getBoundingClientRect();
      return title && meta && title.right > meta.left + 1;
    }).length;
    // R1 regression: sidebar bottom controls stay pinned inside viewport even with many subgroups
    const controlsRect = document.querySelector('.workbench-sidebar .sidebar-controls')?.getBoundingClientRect();
    const controlsInViewport = Boolean(controlsRect && controlsRect.bottom <= window.innerHeight + 1);

    // R1 regression: clicking '最新' (updated) flattens section dividers so newest item rises to top
    const dividersBefore = document.querySelectorAll('.hub-list-divider').length;
    document.querySelector('[data-hub-sort="updated"]')?.click();
    await new Promise((r) => setTimeout(r, 120));
    const dividersAfterRecent = document.querySelectorAll('.hub-list-divider').length;
    document.querySelector('[data-hub-sort="grouped"]')?.click();
    await new Promise((r) => setTimeout(r, 120));

    // R1 regression: switching lang while built-in course subgroup is active keeps subgroup filter & course visible!
    const courseGroupName = document.querySelector('[data-hub-row="builtin-course-finance"] .hub-row-group-btn')?.textContent?.trim() || '';
    const escapedGroup = courseGroupName.replace(/"/g, '\\"');
    const courseGroupBtn = courseGroupName
      ? document.querySelector('[data-hub-nav="sidebar"] [data-hub-group="' + escapedGroup + '"]')
      : null;
    if (!courseGroupBtn) {
      return { ok: false, reason: 'Builtin course subgroup button missing: ' + courseGroupName };
    }
    courseGroupBtn.click();
    await new Promise((r) => setTimeout(r, 100));
    const activeBeforeBtn = document.querySelector('[data-hub-nav="sidebar"] [data-hub-group="' + escapedGroup + '"].active');
    const filteredCountBeforeLang = document.querySelectorAll('[data-hub-row]').length;
    const courseGroupActiveBeforeLang =
      Boolean(activeBeforeBtn) && filteredCountBeforeLang > 0 && filteredCountBeforeLang < rows.length;
    document.querySelector('.workbench-sidebar [data-lang="en"]')?.click();
    await new Promise((r) => setTimeout(r, 120));
    const activeAfterEnBtn = document.querySelector('[data-hub-nav="sidebar"] .sidebar-tree-subbtn.active');
    const allStillInactiveAfterEn = !document.querySelector('[data-hub-nav="sidebar"] .sidebar-tree-all.active');
    const courseVisibleAfterEnSwitch =
      courseGroupActiveBeforeLang &&
      Boolean(activeAfterEnBtn) &&
      allStillInactiveAfterEn &&
      document.querySelectorAll('[data-hub-row]').length === filteredCountBeforeLang &&
      Boolean(document.querySelector('[data-hub-row="builtin-course-finance"]'));
    document.querySelector('.workbench-sidebar [data-lang="zh"]')?.click();
    await new Promise((r) => setTimeout(r, 100));
    document.querySelector('[data-hub-nav="sidebar"] [data-hub-filter="all"]')?.click();
    await new Promise((r) => setTimeout(r, 120));

    return {
      rowCount: rows.length,
      subBtns,
      maxRowHeight,
      overlaps,
      controlsInViewport,
      dividersBefore,
      dividersAfterRecent,
      courseVisibleAfterEnSwitch,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    };
  `);
  assert(
    denseDesktopCheck.rowCount >= 16 &&
      denseDesktopCheck.subBtns >= 8 &&
      denseDesktopCheck.maxRowHeight <= 54 &&
      denseDesktopCheck.overlaps === 0 &&
      denseDesktopCheck.controlsInViewport &&
      denseDesktopCheck.dividersBefore >= 4 &&
      denseDesktopCheck.dividersAfterRecent === 0 &&
      denseDesktopCheck.courseVisibleAfterEnSwitch &&
      denseDesktopCheck.scrollWidth <= denseDesktopCheck.innerWidth,
    `High-density Desktop catalog check failed: ${JSON.stringify(denseDesktopCheck)}`
  );
  const desktopDenseLightShot = path.join(shotDir, 'desktop-hub-dense-light.png');
  await cdp.screenshot(desktopDenseLightShot);

  await cdp.evaluate(`document.querySelector('[data-action="toggle-theme"]')?.click(); await new Promise((r) => setTimeout(r, 120));`);
  const desktopDenseDarkShot = path.join(shotDir, 'desktop-hub-dense-dark.png');
  await cdp.screenshot(desktopDenseDarkShot);
  await cdp.evaluate(`document.querySelector('[data-action="toggle-theme"]')?.click(); await new Promise((r) => setTimeout(r, 120));`);

  // 8b. Mobile Viewport (390x844) Light & Dark + Zero-Overlap Geometry Gate
  await cdp.setViewport(390, 844, true);
  await cdp.evaluate(switchTabScript('hub'));
  const mobileHubLight = await cdp.evaluate(`
    const header = document.querySelector('.mobile-header');
    const brandRect = document.querySelector('.mobile-brand-btn')?.getBoundingClientRect();
    const ctrlRect = document.querySelector('.mobile-header-controls')?.getBoundingClientRect();
    const headerHeight = header ? Math.round(header.getBoundingClientRect().height) : 999;
    const headerOverlap = Boolean(brandRect && ctrlRect && brandRect.right > ctrlRect.left - 2);
    const mobileRailVisible = Boolean(document.querySelector('[data-hub-nav="mobile"]')?.getBoundingClientRect().height > 20);
    const rows = Array.from(document.querySelectorAll('[data-hub-row] .hub-index-row'));
    const rowOverlaps = rows.filter((row) => {
      const mLeft = row.querySelector('.hub-row-meta-left')?.getBoundingClientRect();
      const act = row.querySelector('.hub-row-action-link')?.getBoundingClientRect();
      const title = row.querySelector('.hub-row-title-btn')?.getBoundingClientRect();
      const toggle = row.querySelector('.hub-row-toggle')?.getBoundingClientRect();
      const hClash = Boolean(mLeft && act && mLeft.right > act.left + 1);
      const tClash = Boolean(toggle && title && toggle.right > title.left + 1);
      return hClash || tClash;
    }).length;
    const navBtns = Array.from(document.querySelectorAll('.mobile-bottom-nav .mobile-nav-btn')).map((b) => b.getBoundingClientRect());
    let navOverlap = false;
    for (let i = 1; i < navBtns.length; i += 1) {
      if (navBtns[i - 1].right > navBtns[i].left + 1) navOverlap = true;
    }
    return {
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      scrollY: Math.round(window.scrollY),
      headerHeight,
      headerOverlap,
      mobileRailVisible,
      rowCount: rows.length,
      rowOverlaps,
      navCount: navBtns.length,
      navOverlap,
      hasHub: Boolean(document.querySelector('[data-hub-section="hero"]')),
    };
  `);
  assert(
    mobileHubLight.hasHub &&
      mobileHubLight.mobileRailVisible &&
      mobileHubLight.headerHeight <= 56 &&
      !mobileHubLight.headerOverlap &&
      mobileHubLight.rowCount >= 16 &&
      mobileHubLight.rowOverlaps === 0 &&
      mobileHubLight.navCount === 4 &&
      !mobileHubLight.navOverlap &&
      mobileHubLight.scrollWidth <= mobileHubLight.innerWidth &&
      mobileHubLight.scrollY === 0,
    `Mobile Hub Light 390x844 geometry gate failed: ${JSON.stringify(mobileHubLight)}`
  );
  const mobileHubLightShot = path.join(shotDir, 'mobile-hub-light.png');
  await cdp.screenshot(mobileHubLightShot);

  // Ultra-narrow Mobile (360x780) Dark + Mobile Section & Subgroup Filter + Zero-Overlap Gate
  await cdp.setViewport(360, 780, true);
  await cdp.evaluate(`
    document.querySelector('[data-action="toggle-theme"]')?.click();
    await new Promise((r) => setTimeout(r, 120));
    document.querySelector('[data-hub-mobile-filter="course"]')?.click();
    await new Promise((r) => setTimeout(r, 120));
  `);
  const mobile360Check = await cdp.evaluate(`
    const header = document.querySelector('.mobile-header');
    const brandRect = document.querySelector('.mobile-brand-btn')?.getBoundingClientRect();
    const ctrlRect = document.querySelector('.mobile-header-controls')?.getBoundingClientRect();
    const subChips = document.querySelectorAll('[data-hub-mobile-group]').length;
    const rows = Array.from(document.querySelectorAll('[data-hub-row] .hub-index-row'));
    const rowOverlaps = rows.filter((row) => {
      const mLeft = row.querySelector('.hub-row-meta-left')?.getBoundingClientRect();
      const act = row.querySelector('.hub-row-action-link')?.getBoundingClientRect();
      return Boolean(mLeft && act && mLeft.right > act.left + 1);
    }).length;
    return {
      headerHeight: header ? Math.round(header.getBoundingClientRect().height) : 999,
      headerOverlap: Boolean(brandRect && ctrlRect && brandRect.right > ctrlRect.left - 2),
      subChips,
      rowCount: rows.length,
      rowOverlaps,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    };
  `);
  assert(
    mobile360Check.headerHeight <= 56 &&
      !mobile360Check.headerOverlap &&
      mobile360Check.subChips >= 3 &&
      mobile360Check.rowCount >= 5 &&
      mobile360Check.rowOverlaps === 0 &&
      mobile360Check.scrollWidth <= mobile360Check.innerWidth,
    `Ultra-narrow Mobile 360x780 Dark gate failed: ${JSON.stringify(mobile360Check)}`
  );
  const mobileHub360DarkShot = path.join(shotDir, 'mobile-hub-360-dark.png');
  await cdp.screenshot(mobileHub360DarkShot);

  // Restore 390x844 Light & All filter for remaining mobile checks
  await cdp.setViewport(390, 844, true);
  await cdp.evaluate(`
    document.querySelector('[data-action="toggle-theme"]')?.click();
    await new Promise((r) => setTimeout(r, 100));
    document.querySelector('[data-hub-mobile-filter="all"]')?.click();
    await new Promise((r) => setTimeout(r, 100));
  `);

  // Mobile Notes compact drawer & overflow check (390x844)
  await cdp.evaluate(switchTabScript('notes'));
  const mobileNotesLight = await cdp.evaluate(`
    const trigger = document.querySelector('[data-action="toggle-compact-toc"]');
    return {
      hasTrigger: Boolean(trigger && trigger.getBoundingClientRect().width > 100),
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    };
  `);
  assert(
    mobileNotesLight.hasTrigger && mobileNotesLight.scrollWidth <= mobileNotesLight.innerWidth,
    `Mobile Notes Light failed: ${JSON.stringify(mobileNotesLight)}`
  );
  const mobileNotesLightShot = path.join(shotDir, 'mobile-notes-light.png');
  await cdp.screenshot(mobileNotesLightShot);
  await cdp.evaluate(switchTabScript('hub'));

  // Mobile Dark Policy view + Original Pane (390x844 overflow & toolbar check)
  await cdp.evaluate(`
    document.querySelector('[data-action="toggle-theme"]')?.click();
    await new Promise((r) => setTimeout(r, 120));
    document.querySelector('[data-hub-jump="seed-acad-2:original"]')?.click();
    await new Promise((r) => setTimeout(r, 220));
  `);
  const mobilePolicyDark = await cdp.evaluate(`
    return {
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      hasOriginalPane: Boolean(document.querySelector('[data-pane="original"]')),
      hasOriginalSearch: Boolean(document.querySelector('input[data-search="original-doc"]')),
    };
  `);
  assert(
    mobilePolicyDark.hasOriginalPane &&
      mobilePolicyDark.hasOriginalSearch &&
      mobilePolicyDark.scrollWidth <= mobilePolicyDark.innerWidth,
    `Mobile Original Dark failed: ${JSON.stringify(mobilePolicyDark)}`
  );
  const mobilePolicyDarkShot = path.join(shotDir, 'mobile-policy-dark.png');
  await cdp.screenshot(mobilePolicyDarkShot);

  // Mobile Dark Tools view
  await cdp.evaluate(switchTabScript('tools'));
  const mobileToolsDark = await cdp.evaluate(`
    return {
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    };
  `);
  assert(
    mobileToolsDark.scrollWidth <= mobileToolsDark.innerWidth,
    `Mobile Dark Tools overflow: ${JSON.stringify(mobileToolsDark)}`
  );
  const mobileToolsDarkShot = path.join(shotDir, 'mobile-tools-dark.png');
  await cdp.screenshot(mobileToolsDarkShot);

  // Mobile Dark Submissions Dialog check from Homepage Hub Submit button (390x844 zero horizontal overflow)
  await cdp.evaluate(switchTabScript('hub'));
  const mobileHubSubmitDark = await cdp.evaluate(`
    const waitFor = async (fn, ms = 2000) => {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        if (fn()) return true;
        await new Promise((r) => setTimeout(r, 30));
      }
      return false;
    };
    const closedBefore = !document.querySelector('[data-submissions-dialog="true"]');
    const btn = document.querySelector('[data-action="hub-open-submit"]');
    const st = btn ? getComputedStyle(btn) : null;
    const rect = btn ? btn.getBoundingClientRect() : null;
    const hit = rect ? document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2) : null;
    const visible = Boolean(
      btn &&
        st &&
        rect &&
        st.display !== 'none' &&
        st.visibility !== 'hidden' &&
        st.pointerEvents !== 'none' &&
        rect.width >= 28 &&
        rect.height >= 28 &&
        rect.left >= 0 &&
        rect.top >= 0 &&
        rect.right <= window.innerWidth + 1 &&
        rect.bottom <= window.innerHeight + 1 &&
        hit &&
        (hit === btn || btn.contains(hit))
    );
    if (!closedBefore || !visible) return { ok: false, closedBefore, visible };
    btn.click();
    const opened = await waitFor(() => Boolean(document.querySelector('[data-submissions-dialog="true"]')));
    const overflow = document.documentElement.scrollWidth > window.innerWidth;
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    const closed = await waitFor(() => !document.querySelector('[data-submissions-dialog="true"]'));
    return { ok: closedBefore && visible && opened && !overflow && closed, visible, opened, overflow, closed };
  `);
  assert(
    mobileHubSubmitDark.ok,
    `Mobile Hub Submit button gate failed: ${JSON.stringify(mobileHubSubmitDark)}`
  );

  // Mobile Dark Submissions Dialog check (390x844 zero horizontal overflow)
  await cdp.evaluate(switchTabScript('materials'));
  const mobileSubmissionsDark = await cdp.evaluate(`
    document.querySelector('[data-action="open-submit-portal"]')?.click();
    await new Promise((r) => setTimeout(r, 150));
    const dialog = document.querySelector('[data-submissions-dialog="true"]');
    return {
      ok: Boolean(dialog) && document.documentElement.scrollWidth <= window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    };
  `);
  assert(
    mobileSubmissionsDark.ok,
    `Mobile Dark Submissions dialog overflow: ${JSON.stringify(mobileSubmissionsDark)}`
  );
  const mobileSubmissionsDarkShot = path.join(shotDir, 'mobile-submissions-dark.png');
  await cdp.screenshot(mobileSubmissionsDarkShot);
  await cdp.evaluate(`
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 100));
    if (document.documentElement.getAttribute('data-theme') === 'dark') {
      document.querySelector('.mobile-header-controls [data-action="toggle-theme"]')?.click();
      await new Promise((r) => setTimeout(r, 150));
    }
  `);

  // 8c. Comprehensive 13-invariant Mobile Layout & Visual Regression Gate (360/390/640/768, ZH/BI/EN, Light/Dark)
  const mobileAuditResult = await runMobileLayoutAuditSuite(cdp, shotDir, { captureAll: true });

  return {
    screenshots: [
      desktopHubLightShot,
      desktopTreeLightShot,
      desktopSandboxDirShot,
      desktopAcctSandboxShot,
      desktopNotesSplitShot,
      desktopQuizSplitShot,
      desktopHubDarkShot,
      desktopDenseLightShot,
      desktopDenseDarkShot,
      desktopNotesLightShot,
      desktopPolicyShot,
      desktopOrigModalShot,
      desktopSubmissionsLightShot,
      mobileHubLightShot,
      mobileHub360DarkShot,
      mobileNotesLightShot,
      mobilePolicyDarkShot,
      mobileToolsDarkShot,
      mobileSubmissionsDarkShot,
      ...mobileAuditResult.screenshots,
    ],
  };
}

async function main() {
  assert(
    fs.existsSync(path.join(DIST_DIR, 'index.html')),
    'dist/index.html not found. Run `npm run build` first.'
  );

  const browserBin = findBrowserExecutable();
  const previewPort = await getFreePort();
  const baseUrl = `http://127.0.0.1:${previewPort}/`;

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'findeck-browser-profile-'));
  const shotDir = fs.mkdtempSync(path.join(os.tmpdir(), 'findeck-screenshots-'));

  let previewProc = null;
  let browserProc = null;
  let cdp = null;

  try {
    const viteJs = path.join(ROOT_DIR, 'node_modules', 'vite', 'bin', 'vite.js');
    if (fs.existsSync(viteJs)) {
      previewProc = spawn(
        process.execPath,
        [viteJs, 'preview', '--port', String(previewPort), '--strictPort', '--host', '127.0.0.1'],
        { cwd: ROOT_DIR, stdio: 'ignore' }
      );
    } else {
      previewProc = spawn(
        'npx',
        ['vite', 'preview', '--port', String(previewPort), '--strictPort', '--host', '127.0.0.1'],
        { cwd: ROOT_DIR, shell: process.platform === 'win32', stdio: 'ignore' }
      );
    }

    await waitForHttpOk(baseUrl);

    const stderrLines = [];
    browserProc = spawn(
      browserBin,
      [
        '--headless=new',
        '--no-sandbox',
        '--disable-gpu',
        '--disable-dev-shm-usage',
        '--no-first-run',
        '--no-default-browser-check',
        '--remote-debugging-port=0',
        `--user-data-dir=${userDataDir}`,
        '--window-size=1440,900',
        'about:blank',
      ],
      { stdio: ['ignore', 'ignore', 'pipe'] }
    );
    browserProc.stderr.on('data', (chunk) => {
      for (const line of String(chunk).split(/\r?\n/)) {
        if (line.trim()) stderrLines.push(line.trim());
      }
    });

    const devToolsPort = await waitForDevToolsPort(userDataDir, stderrLines);
    const targetsRes = await fetch(`http://127.0.0.1:${devToolsPort}/json/list`);
    const targets = await targetsRes.json();
    const pageTarget = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
    assert(pageTarget, 'No inspectable page target returned by CDP /json/list');

    cdp = new CdpClient(pageTarget.webSocketDebuggerUrl);
    await cdp.open();

    const result = await runBrowserSuite(cdp, baseUrl, shotDir);

    assert(
      cdp.externalRequests.length === 0,
      `External network requests detected (zero-CDN gate failed):\n${cdp.externalRequests.join('\n')}`
    );
    assert(
      cdp.failedAssetRequests.length === 0,
      `Failed local asset HTTP response(s) detected:\n${cdp.failedAssetRequests.join('\n')}`
    );
    assert(
      cdp.consoleErrors.length === 0,
      `Browser console.error(s) detected:\n${cdp.consoleErrors.join('\n')}`
    );
    assert(
      cdp.exceptions.length === 0,
      `Uncaught page exception(s) detected:\n${cdp.exceptions.join('\n')}`
    );

    console.log(
      '[verify-browser] PASS — 1440x900 / 1200x800 / 1024x768 / 390x844, Light & Dark, Hub, Notes Sticky TOC, Policy 6-Panel, PPTX/DOC/Spoof/Pack/MD Upload, 0 external requests, 0 errors, 0 overflow.'
    );
    console.log('[verify-browser] Verification screenshots (saved in OS temp dir):');
    for (const shot of result.screenshots) {
      console.log(`  - ${shot}`);
    }
  } finally {
    if (cdp) cdp.close();
    killProcessTree(browserProc);
    killProcessTree(previewProc);
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      // Best-effort cleanup on Windows file locks
    }
  }
}

main().catch((err) => {
  console.error('[verify-browser] FAILED:', err instanceof Error ? err.message : err);
  process.exit(1);
});
