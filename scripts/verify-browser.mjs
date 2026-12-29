#!/usr/bin/env node
/**
 * FinDeck Zero-Dependency Headless Browser E2E & Visual Smoke Verifier
 *
 * Uses Node.js built-ins (http, net, fs, os, child_process, fetch, WebSocket)
 * to drive local Edge/Chrome via Chrome DevTools Protocol (CDP):
 *   1. Serves `dist/` via Vite preview on a free local port
 *   2. Launches headless Chromium/Edge with temp `--user-data-dir` in os.tmpdir()
 *   3. Verifies Desktop (1440x900) and Mobile (390x844) across Light & Dark themes
 *   4. Exercises all 4 tabs (notes, cards, quiz, tools), language switch (zh/bi/en),
 *      global search, SM-2 flip & rating, quiz option + jump-to-KP, all 5 calculators + SVGs
 *   5. Asserts 0 console.error, 0 Runtime.exceptionThrown, 0 horizontal overflow
 *   6. Saves verification screenshots to os.tmpdir() and cleans up all child processes & temp profile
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
      // ignore already exited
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

  // 1. Desktop (1440x900) Light Mode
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
    };
  `);
  assert(boot.textLen > 100, `App rendered empty content (len=${boot.textLen})`);
  assert(
    boot.scrollWidth <= boot.innerWidth,
    `Desktop horizontal overflow detected: ${boot.scrollWidth} > ${boot.innerWidth}`
  );
  assert(boot.svgCount > 0, 'Expected at least 1 inline SVG on initial render');

  // Capture Desktop Light screenshot
  const desktopLightShot = path.join(shotDir, 'desktop-light.png');
  await cdp.screenshot(desktopLightShot);

  // 2. Theme Toggle -> Dark Mode
  const themeResult = await cdp.evaluate(`
    const btn =
      document.querySelector('[data-action="toggle-theme"], [data-theme-toggle], button[aria-label*="主题"], button[aria-label*="Theme"]') ||
      Array.from(document.querySelectorAll('button')).find((b) => /夜间|深色|浅色|Dark|Light|Theme/i.test(b.textContent || ''));
    if (!btn) return { found: false };
    const beforeTheme = document.documentElement.getAttribute('data-theme') || document.body.className;
    const beforeBg = getComputedStyle(document.body).backgroundColor;
    btn.click();
    await new Promise((r) => setTimeout(r, 150));
    const afterTheme = document.documentElement.getAttribute('data-theme') || document.body.className;
    const afterBg = getComputedStyle(document.body).backgroundColor;
    return {
      found: true,
      changed: beforeTheme !== afterTheme || beforeBg !== afterBg,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    };
  `);
  assert(themeResult.found && themeResult.changed, 'Theme toggle failed to switch theme');
  assert(
    themeResult.scrollWidth <= themeResult.innerWidth,
    `Desktop dark overflow: ${themeResult.scrollWidth} > ${themeResult.innerWidth}`
  );

  const desktopDarkShot = path.join(shotDir, 'desktop-dark.png');
  await cdp.screenshot(desktopDarkShot);

  // Toggle back to Light for remaining desktop checks
  await cdp.evaluate(`
    const btn =
      document.querySelector('[data-action="toggle-theme"], [data-theme-toggle], button[aria-label*="主题"], button[aria-label*="Theme"]') ||
      Array.from(document.querySelectorAll('button')).find((b) => /夜间|深色|浅色|Dark|Light|Theme/i.test(b.textContent || ''));
    btn?.click();
  `);

  // 3. Language Switch (zh / bi / en)
  const langResult = await cdp.evaluate(`
    const modes = ['zh', 'en', 'bi'];
    const snapshots = [];
    for (const mode of modes) {
      const btn =
        document.querySelector(\`[data-lang="\${mode}"]\`) ||
        Array.from(document.querySelectorAll('button')).find((b) => {
          const t = (b.textContent || '').trim();
          if (mode === 'zh') return /^中文$/.test(t);
          if (mode === 'en') return /^(EN|EN Terms|English)$/i.test(t);
          return /^(双语|Bilingual)$/i.test(t);
        });
      if (!btn) return { ok: false, missing: mode };
      btn.click();
      await new Promise((r) => setTimeout(r, 100));
      snapshots.push({ mode, len: (document.body.innerText || '').length });
    }
    return { ok: true, snapshots };
  `);
  assert(langResult.ok, `Language toggle missing mode: ${langResult.missing}`);

  // 4. Global Search
  const searchResult = await cdp.evaluate(`
    const input = document.querySelector('input[type="search"], [data-search], input[placeholder*="搜索"], input[placeholder*="Search"]');
    if (!input) return { found: false };
    input.focus();
    input.value = 'BSM';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 150));
    const hitsText = document.body.innerText || '';
    const hasMatch = /BSM|Black-Scholes/i.test(hitsText);
    input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 100));
    return { found: true, hasMatch };
  `);
  assert(searchResult.found && searchResult.hasMatch, 'Global search failed to filter BSM results');

  // Helper expression snippet for tab navigation
  const switchTabScript = (tabKey, regexStr) => `
    const tabBtn =
      document.querySelector('[data-tab="${tabKey}"]') ||
      Array.from(document.querySelectorAll('button, [role="tab"]')).find((b) =>
        new RegExp(${JSON.stringify(regexStr)}, 'i').test((b.textContent || '').trim())
      );
    if (!tabBtn) throw new Error('Tab button not found for ${tabKey}');
    tabBtn.click();
    await new Promise((r) => setTimeout(r, 150));
  `;

  // 5. Notes Tab & Embedded Diagrams
  await cdp.evaluate(switchTabScript('notes', '笔记|Notes|知识'));
  const notesCheck = await cdp.evaluate(`
    const svgs = Array.from(document.querySelectorAll('svg')).filter((s) => {
      const r = s.getBoundingClientRect();
      return r.width > 40 && r.height > 40;
    });
    return {
      textLen: (document.body.innerText || '').length,
      diagramCount: svgs.length,
    };
  `);
  assert(notesCheck.diagramCount >= 1, 'Expected embedded SVG diagrams in Notes view');

  // 6. Flashcards Tab (SM-2 Flip & Rating)
  await cdp.evaluate(switchTabScript('cards', '记忆卡|Cards|Flashcards'));
  const cardsCheck = await cdp.evaluate(`
    const flipTarget =
      document.querySelector('[data-action="flip-card"], .flashcard-face, .flashcard, [data-card-flip]') ||
      Array.from(document.querySelectorAll('button')).find((b) => /翻转|查看答案|Flip|Show Answer/i.test(b.textContent || ''));
    if (!flipTarget) return { ok: false, reason: 'No flip target found' };
    flipTarget.click();
    await new Promise((r) => setTimeout(r, 150));

    const goodBtn =
      document.querySelector('[data-rating="good"]') ||
      Array.from(document.querySelectorAll('button')).find((b) => /良好|Good/i.test(b.textContent || ''));
    if (!goodBtn) return { ok: false, reason: 'No Good rating button found' };
    goodBtn.click();
    await new Promise((r) => setTimeout(r, 150));

    const flipAgain =
      document.querySelector('[data-action="flip-card"], .flashcard-face, .flashcard, [data-card-flip]') ||
      Array.from(document.querySelectorAll('button')).find((b) => /翻转|查看答案|Flip|Show Answer/i.test(b.textContent || ''));
    flipAgain?.click();
    await new Promise((r) => setTimeout(r, 100));

    const againBtn =
      document.querySelector('[data-rating="again"]') ||
      Array.from(document.querySelectorAll('button')).find((b) => /重来|忘记|Again/i.test(b.textContent || ''));
    if (!againBtn) return { ok: false, reason: 'No Again rating button found' };
    againBtn.click();
    await new Promise((r) => setTimeout(r, 150));

    return { ok: true };
  `);
  assert(cardsCheck.ok, `Flashcard interaction failed: ${cardsCheck.reason}`);

  // 7. Quiz Tab (Answer Option + Jump to KP)
  await cdp.evaluate(switchTabScript('quiz', '测验|Quiz'));
  const quizCheck = await cdp.evaluate(`
    const opt =
      document.querySelector('[data-quiz-option], .quiz-opt, .quiz-option') ||
      Array.from(document.querySelectorAll('button')).find((b) => /^[A-D][.、\s]/.test((b.textContent || '').trim()));
    if (!opt) return { ok: false, reason: 'No quiz option button found' };
    opt.click();
    await new Promise((r) => setTimeout(r, 150));

    const jumpBtn =
      document.querySelector('[data-jump-kp], [data-action="jump-kp"]') ||
      Array.from(document.querySelectorAll('button, a')).find((b) => /回看|知识点|Source KP|Jump/i.test(b.textContent || ''));
    if (!jumpBtn) return { ok: false, reason: 'No jump-to-KP control after answering' };
    jumpBtn.click();
    await new Promise((r) => setTimeout(r, 200));

    const activeNotes = (document.body.innerText || '').includes('Core Essence') ||
      (document.body.innerText || '').includes('核心本质') ||
      !!document.querySelector('[data-tab="notes"].active, [data-tab="notes"][aria-selected="true"]');
    return { ok: true, jumpedToNotes: activeNotes };
  `);
  assert(quizCheck.ok && quizCheck.jumpedToNotes, `Quiz check failed: ${JSON.stringify(quizCheck)}`);

  // 8. Tools Tab (All 5 Quantitative Sandboxes + SVG Charts)
  await cdp.evaluate(switchTabScript('tools', '沙盒|公式|Tools|Sandbox'));
  const toolsCheck = await cdp.evaluate(`
    const bodyText = document.body.innerText || '';
    const hasBeta = /Beta|对冲|Cross-Hedge/i.test(bodyText);
    const hasIrp = /IRP|利率平价|Arbitrage/i.test(bodyText);
    const hasHwm = /HWM|2-and-20|高水位/i.test(bodyText);
    const hasBsm = /BSM|Black-Scholes|Put-Call/i.test(bodyText);
    const hasMargin = /Margin|保证金|IM.*MM|维持保证金/i.test(bodyText);

    const svgs = Array.from(document.querySelectorAll('svg')).filter((s) => {
      const r = s.getBoundingClientRect();
      return r.width > 120 && r.height > 60;
    });

    // Mutate a numeric input in tools and ensure no NaN/Infinity appears
    const numInput = document.querySelector('input[type="number"]');
    if (numInput) {
      const oldVal = Number(numInput.value) || 100;
      numInput.value = String(oldVal + 5);
      numInput.dispatchEvent(new Event('input', { bubbles: true }));
      numInput.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 150));
    }
    const postText = document.body.innerText || '';
    const hasNaN = /\\bNaN\\b|\\bInfinity\\b/.test(postText);

    return {
      hasBeta,
      hasIrp,
      hasHwm,
      hasBsm,
      hasMargin,
      chartSvgs: svgs.length,
      hasNaN,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    };
  `);
  assert(
    toolsCheck.hasBeta &&
      toolsCheck.hasIrp &&
      toolsCheck.hasHwm &&
      toolsCheck.hasBsm &&
      toolsCheck.hasMargin,
    `Missing one or more quantitative sandboxes: ${JSON.stringify(toolsCheck)}`
  );
  assert(toolsCheck.chartSvgs >= 2, `Expected >=2 large SVG charts in Tools, got ${toolsCheck.chartSvgs}`);
  assert(!toolsCheck.hasNaN, 'Detected NaN or Infinity in Tools calculator output');
  assert(
    toolsCheck.scrollWidth <= toolsCheck.innerWidth,
    `Tools desktop horizontal overflow: ${toolsCheck.scrollWidth} > ${toolsCheck.innerWidth}`
  );

  // 8b. Materials & Analysis Tab (Upload .md -> Auto-Analysis -> Publish -> Dual-Pane Verify)
  await cdp.evaluate(switchTabScript('materials', '资料|Materials|Docs'));
  const materialsCheck = await cdp.evaluate(`
    const openBtn = document.querySelector('[data-action="toggle-upload-panel"]');
    if (!openBtn) return { ok: false, reason: 'Upload toggle button missing' };
    openBtn.click();
    await new Promise((r) => setTimeout(r, 120));

    const fileInput = document.querySelector('input[data-input="material-file"]');
    if (!fileInput) return { ok: false, reason: 'Material file input missing' };

    const sampleMd = [
      '# 期权平价与 BSM 核心速查',
      '',
      '## 一、无套利平价关系',
      '核心本质：欧式看涨看跌平价（Put-Call Parity）把衍生品定价与标的资产价格锁死。',
      'c + K * e^(-r * T) = p + S',
      '',
      '## 二、考场避坑',
      '注意误区：风险中性定价绝不使用股票预期收益率 μ。',
    ].join('\\n');

    const dt = new DataTransfer();
    dt.items.add(new File([sampleMd], 'bsm-parity-demo.md', { type: 'text/markdown' }));
    fileInput.files = dt.files;
    fileInput.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 250));

    const publishBtn = document.querySelector('[data-action="publish-material"]');
    if (!publishBtn) return { ok: false, reason: 'Publish button did not render after file parse' };
    publishBtn.click();
    await new Promise((r) => setTimeout(r, 300));

    const analysisPane = document.querySelector('[data-pane="analysis"]');
    const originalPane = document.querySelector('[data-pane="original"]');
    const analysisText = analysisPane?.innerText || '';
    const originalText = originalPane?.innerText || '';

    return {
      ok:
        Boolean(analysisPane) &&
        Boolean(originalPane) &&
        /Put-Call Parity/.test(analysisText) &&
        /无套利平价关系/.test(originalText),
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    };
  `);
  assert(
    materialsCheck.ok,
    `Materials upload & dual-pane analysis verification failed: ${JSON.stringify(materialsCheck)}`
  );
  assert(
    materialsCheck.scrollWidth <= materialsCheck.innerWidth,
    `Materials desktop horizontal overflow: ${materialsCheck.scrollWidth} > ${materialsCheck.innerWidth}`
  );
  const desktopMaterialsShot = path.join(shotDir, 'desktop-materials.png');
  await cdp.screenshot(desktopMaterialsShot);

  // 9. Mobile Viewport (390x844) Light & Dark Checks across Tabs
  await cdp.setViewport(390, 844, true);
  await cdp.evaluate(switchTabScript('notes', '笔记|Notes|知识'));
  const mobileLightOverflow = await cdp.evaluate(`
    return {
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    };
  `);
  assert(
    mobileLightOverflow.scrollWidth <= mobileLightOverflow.innerWidth,
    `Mobile Light horizontal overflow: ${mobileLightOverflow.scrollWidth} > ${mobileLightOverflow.innerWidth}`
  );
  const mobileLightShot = path.join(shotDir, 'mobile-light.png');
  await cdp.screenshot(mobileLightShot);

  // Mobile Dark mode + Tools check
  await cdp.evaluate(`
    const btn =
      document.querySelector('[data-action="toggle-theme"], [data-theme-toggle], button[aria-label*="主题"], button[aria-label*="Theme"]') ||
      Array.from(document.querySelectorAll('button')).find((b) => /夜间|深色|浅色|Dark|Light|Theme/i.test(b.textContent || ''));
    btn?.click();
    await new Promise((r) => setTimeout(r, 150));
  `);
  await cdp.evaluate(switchTabScript('tools', '沙盒|公式|Tools|Sandbox'));
  const mobileToolsOverflow = await cdp.evaluate(`
    return {
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    };
  `);
  assert(
    mobileToolsOverflow.scrollWidth <= mobileToolsOverflow.innerWidth,
    `Mobile Dark Tools horizontal overflow: ${mobileToolsOverflow.scrollWidth} > ${mobileToolsOverflow.innerWidth}`
  );
  const mobileDarkShot = path.join(shotDir, 'mobile-dark.png');
  await cdp.screenshot(mobileDarkShot);

  // Mobile Dark Materials check
  await cdp.evaluate(switchTabScript('materials', '资料|Materials|Docs'));
  const mobileMaterialsOverflow = await cdp.evaluate(`
    return {
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      hasReader: Boolean(document.querySelector('[data-pane="analysis"]')),
    };
  `);
  assert(
    mobileMaterialsOverflow.hasReader &&
      mobileMaterialsOverflow.scrollWidth <= mobileMaterialsOverflow.innerWidth,
    `Mobile Materials check failed: ${JSON.stringify(mobileMaterialsOverflow)}`
  );
  const mobileMaterialsShot = path.join(shotDir, 'mobile-materials.png');
  await cdp.screenshot(mobileMaterialsShot);

  return {
    screenshots: [
      desktopLightShot,
      desktopDarkShot,
      desktopMaterialsShot,
      mobileLightShot,
      mobileDarkShot,
      mobileMaterialsShot,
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

    console.log('[verify-browser] PASS — Desktop (1440x900) & Mobile (390x844), Light & Dark, 4 tabs, SM-2, Quiz, 5 Calculators + SVGs, 0 errors, 0 overflow.');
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
