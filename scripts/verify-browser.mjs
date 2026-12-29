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

      if (msg.method === 'Runtime.exceptionThrown') {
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
  await cdp.send('Runtime.enable');
  await cdp.send('Log.enable');

  const switchTabScript = (tabKey) => `
    const tabBtn = document.querySelector('[data-tab="${tabKey}"]');
    if (!tabBtn) throw new Error('Tab button not found for ${tabKey}');
    tabBtn.click();
    await new Promise((r) => setTimeout(r, 180));
  `;

  // 1. Desktop (1440x900) Light Mode — Navigation Hub Landing
  await cdp.setViewport(1440, 900, false);
  await cdp.navigate(baseUrl);

  const boot = await cdp.evaluate(`
    const root = document.getElementById('app') || document.body;
    const text = (root.innerText || '').trim();
    return {
      readyState: document.readyState,
      textLen: text.length,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      svgCount: document.querySelectorAll('svg').length,
      hasHubHero: Boolean(document.querySelector('[data-hub-section="hero"]')),
      hasCourseCard: Boolean(document.querySelector('[data-hub-card="builtin-course-finance"]')),
      hasPolicyCard: Boolean(document.querySelector('[data-hub-card="builtin-policy-academic-guide"]')),
      hasTree: Boolean(document.querySelector('[data-hub-section="directory-tree"]')),
    };
  `);
  assert(boot.textLen > 200, `App rendered empty content (len=${boot.textLen})`);
  assert(boot.hasHubHero && boot.hasCourseCard && boot.hasPolicyCard && boot.hasTree,
    `Navigation Hub missing expected flagship sections: ${JSON.stringify(boot)}`
  );
  assert(
    boot.scrollWidth <= boot.innerWidth,
    `Desktop Hub horizontal overflow: ${boot.scrollWidth} > ${boot.innerWidth}`
  );
  assert(boot.svgCount > 0, 'Expected at least 1 inline SVG on initial render');

  const desktopHubLightShot = path.join(shotDir, 'desktop-hub-light.png');
  await cdp.screenshot(desktopHubLightShot);

  // 1b. v3.1 Homepage Directory Search (live filtering, zero focus loss, <mark> highlight across cards & directory tree)
  const hubDirSearch = await cdp.evaluate(`
    const dirInput = document.querySelector('input[data-search="hub-directory"]');
    if (!dirInput) return { ok: false, reason: 'Hub directory search input missing' };
    dirInput.focus();
    dirInput.value = '缓考';
    dirInput.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 150));

    const keptFocus = document.activeElement === dirInput;
    const courseVisible = Boolean(document.querySelector('[data-hub-card="builtin-course-finance"]'));
    const policyVisible = Boolean(document.querySelector('[data-hub-card="builtin-policy-academic-guide"]'));
    const markCount = document.querySelectorAll('mark.hub-search-mark').length;
    const statText = document.querySelector('[data-hub-search-stat]')?.textContent || '';

    // Clear search cleanly
    document.querySelector('[data-action="clear-hub-search"]')?.click();
    await new Promise((r) => setTimeout(r, 120));
    const restoredBoth =
      Boolean(document.querySelector('[data-hub-card="builtin-course-finance"]')) &&
      Boolean(document.querySelector('[data-hub-card="builtin-policy-academic-guide"]'));

    return {
      ok: keptFocus && !courseVisible && policyVisible && markCount >= 1 && restoredBoth,
      keptFocus,
      courseVisible,
      policyVisible,
      markCount,
      statText,
      restoredBoth,
    };
  `);
  assert(hubDirSearch.ok, `Homepage Directory Search failed: ${JSON.stringify(hubDirSearch)}`);

  // Also verify multi-token Hub search (`缓考 旷考`) & domain-filtered stat accuracy
  const hubMultiSearch = await cdp.evaluate(`
    const dirInput = document.querySelector('input[data-search="hub-directory"]');
    dirInput.focus();
    dirInput.value = '缓考 旷考';
    dirInput.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 120));
    const markTexts = Array.from(document.querySelectorAll('mark.hub-search-mark')).map((m) => m.textContent);
    const hasDefer = markTexts.includes('缓考');

    // Switch domain filter to course while searching '缓考 旷考' -> stat should report 0 in current tab
    document.querySelector('[data-hub-filter="course"]')?.click();
    await new Promise((r) => setTimeout(r, 120));
    const tabStat = document.querySelector('[data-hub-search-stat]')?.textContent || '';

    // Reset back to all & clear search
    document.querySelector('[data-hub-filter="all"]')?.click();
    await new Promise((r) => setTimeout(r, 100));
    document.querySelector('[data-action="clear-hub-search"]')?.click();
    await new Promise((r) => setTimeout(r, 100));
    return { ok: hasDefer && /0/.test(tabStat), hasDefer, tabStat };
  `);
  assert(hubMultiSearch.ok, `Hub multi-token & domain-filtered stat failed: ${JSON.stringify(hubMultiSearch)}`);

  // Scroll to capture Directory Tree screenshot
  await cdp.evaluate(`document.querySelector('[data-hub-section="directory-tree"]')?.scrollIntoView({ block: 'start' }); await new Promise((r) => setTimeout(r, 150));`);
  const desktopTreeLightShot = path.join(shotDir, 'desktop-tree-light.png');
  await cdp.screenshot(desktopTreeLightShot);
  await cdp.evaluate(`window.scrollTo(0, 0); await new Promise((r) => setTimeout(r, 100));`);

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

  // 4. Hub Partition Filter -> Policy Direct Jump -> 6-Panel Policy Engine + Decision Filter + Checklist + Clause Jump + Breadcrumb Back
  const policyFlow = await cdp.evaluate(`
    const polFilter = document.querySelector('[data-hub-filter="policy"]');
    if (!polFilter) return { ok: false, reason: 'Policy partition button missing' };
    polFilter.click();
    await new Promise((r) => setTimeout(r, 150));

    const jumpDecisions = document.querySelector('[data-hub-jump="builtin-policy-academic-guide:policy-decisions"]');
    if (!jumpDecisions) return { ok: false, reason: 'Policy direct jump button missing' };
    jumpDecisions.click();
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

    // Switch Original Pane to Original Format view (MD rendered sheet) and confirm search highlights persist!
    const origFmtBtn = document.querySelector('[data-orig-view="original"]');
    if (!origFmtBtn) return { ok: false, reason: 'Original format view switch missing' };
    origFmtBtn.click();
    await new Promise((r) => setTimeout(r, 140));
    const mdSheetHits = document.querySelectorAll('.orig-md-sheet mark.doc-search-hit').length;
    const hasOpenNativeBtn = Boolean(document.querySelector('[data-action="open-original-native"]'));

    // Open Fullscreen Original Modal and verify search bar exists inside modal
    document.querySelector('[data-action="toggle-fullscreen-original"]')?.click();
    await new Promise((r) => setTimeout(r, 140));
    const hasModal = Boolean(document.querySelector('[data-modal="fullscreen-original"]'));
    const hasModalSearch = Boolean(document.querySelector('[data-modal="fullscreen-original"] input[data-search="original-doc"]'));

    return {
      ok: keptFocus && clauseHits >= 2 && countText1.startsWith('1 /') && countText2.startsWith('2 /') && mdSheetHits >= 2 && hasOpenNativeBtn && hasModal && hasModalSearch,
      keptFocus,
      clauseHits,
      countText1,
      countText2,
      mdSheetHits,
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

  // 5. Global Cross-Library Search (`BSM` for course + `缓考` for policy)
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
    const hasPolicyHit = /缓考|大学生学籍管理/.test(document.querySelector('.search-dropdown')?.innerText || '');

    input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 100));
    return { ok: hasBsm && hasPolicyHit, hasBsm, hasPolicyHit };
  `);
  assert(searchCheck.ok, `Cross-library global search failed: ${JSON.stringify(searchCheck)}`);

  // 6. Course Tabs: Notes, Flashcards, Quiz, Tools
  await cdp.evaluate(switchTabScript('notes'));
  const notesCheck = await cdp.evaluate(`
    const svgs = Array.from(document.querySelectorAll('svg')).filter((s) => {
      const r = s.getBoundingClientRect();
      return r.width > 40 && r.height > 40;
    });
    return { diagramCount: svgs.length };
  `);
  assert(notesCheck.diagramCount >= 1, 'Expected embedded SVG diagrams in Notes view');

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
  const toolsCheck = await cdp.evaluate(`
    const bodyText = document.body.innerText || '';
    const svgs = Array.from(document.querySelectorAll('svg')).filter((s) => {
      const r = s.getBoundingClientRect();
      return r.width > 120 && r.height > 60;
    });
    return {
      ok:
        /Beta/i.test(bodyText) &&
        /IRP/i.test(bodyText) &&
        /HWM/i.test(bodyText) &&
        /BSM/i.test(bodyText) &&
        /Margin|保证金/i.test(bodyText) &&
        svgs.length >= 2 &&
        !/\\bNaN\\b|\\bInfinity\\b/.test(bodyText),
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    };
  `);
  assert(toolsCheck.ok, `Tools check failed: ${JSON.stringify(toolsCheck)}`);
  assert(
    toolsCheck.scrollWidth <= toolsCheck.innerWidth,
    `Tools desktop overflow: ${toolsCheck.scrollWidth} > ${toolsCheck.innerWidth}`
  );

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

  // 8. Mobile Viewport (390x844) Light & Dark Checks across Hub, Policy, and Tools
  await cdp.setViewport(390, 844, true);
  await cdp.evaluate(switchTabScript('hub'));
  const mobileHubLight = await cdp.evaluate(`
    return {
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      hasHub: Boolean(document.querySelector('[data-hub-section="hero"]')),
    };
  `);
  assert(
    mobileHubLight.hasHub && mobileHubLight.scrollWidth <= mobileHubLight.innerWidth,
    `Mobile Hub Light overflow: ${JSON.stringify(mobileHubLight)}`
  );
  const mobileHubLightShot = path.join(shotDir, 'mobile-hub-light.png');
  await cdp.screenshot(mobileHubLightShot);

  // Mobile Dark Policy view + Original Pane (390x844 overflow & toolbar check)
  await cdp.evaluate(`
    document.querySelector('[data-action="toggle-theme"]')?.click();
    await new Promise((r) => setTimeout(r, 120));
    document.querySelector('[data-hub-jump="builtin-policy-academic-guide:original"]')?.click();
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

  return {
    screenshots: [
      desktopHubLightShot,
      desktopTreeLightShot,
      desktopHubDarkShot,
      desktopPolicyShot,
      desktopOrigModalShot,
      mobileHubLightShot,
      mobilePolicyDarkShot,
      mobileToolsDarkShot,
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
      cdp.consoleErrors.length === 0,
      `Browser console.error(s) detected:\n${cdp.consoleErrors.join('\n')}`
    );
    assert(
      cdp.exceptions.length === 0,
      `Uncaught page exception(s) detected:\n${cdp.exceptions.join('\n')}`
    );

    console.log(
      '[verify-browser] PASS — Desktop (1440x900) & Mobile (390x844), Light & Dark, Hub, Policy 6-Panel Engine, Agent Pack & MD Upload, Cross-Search, 4 Course Modules, 0 errors, 0 overflow.'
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
