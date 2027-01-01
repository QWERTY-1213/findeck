#!/usr/bin/env node
/**
 * FinDeck Zero-Dependency Brand Icon & Splash Asset Generator
 *
 * Generates crisp PNG icons, maskable Android adaptive icons, iOS Apple Touch icon,
 * Android launch splash screens, and a multi-resolution Windows `.ico` directly from
 * FinDeck's canonical brick-red `#9A3F25` + Georgia serif `#FFFDF9` "F" emblem.
 *
 * Uses local Edge/Chrome headless via CDP (zero npm dependencies, offline-only).
 *
 * Usage:
 *   node scripts/gen-app-icons.mjs
 */

import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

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
      } catch {
        // continue
      }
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
    try {
      child.kill('SIGKILL');
    } catch {
      // ignore
    }
  }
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

class MiniCdp {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data));
      if (typeof msg.id === 'number') {
        const entry = this.pending.get(msg.id);
        if (entry) {
          this.pending.delete(msg.id);
          if (msg.error) entry.reject(new Error(`CDP ${entry.method}: ${msg.error.message}`));
          else entry.resolve(msg.result);
        }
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
  close() {
    try {
      this.ws.close();
    } catch {
      // ignore
    }
  }
}

/**
 * Canonical rounded FinDeck emblem matching `index.html` favicon verbatim:
 * `#9A3F25` brick red rounded square + centered bold Georgia serif `#FFFDF9` "F".
 */
function buildStandardIconSvg({ rounded = true, insetRatio = 0 } = {}) {
  const rx = rounded ? 96 : 0;
  const fontSize = Math.round(288 * (1 - insetRatio));
  const yPos = Math.round(256 + fontSize * 0.345);
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">',
    `  <rect width="512" height="512" rx="${rx}" fill="#9A3F25"/>`,
    `  <text x="256" y="${yPos}" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="${fontSize}" font-weight="700" fill="#FFFDF9">F</text>`,
    '</svg>',
  ].join('\n');
}

/**
 * Android adaptive foreground layer: transparent canvas with centered "F" inside the 66% safe circle.
 */
function buildForegroundIconSvg() {
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">',
    '  <text x="256" y="328" text-anchor="middle" font-family="Georgia, \'Times New Roman\', serif" font-size="210" font-weight="700" fill="#FFFDF9">F</text>',
    '</svg>',
  ].join('\n');
}

/**
 * Launch splash graphic (warm archival paper or dark slate desk + centered FinDeck emblem).
 */
function buildSplashSvg(dark = false) {
  const bg = dark ? '#121822' : '#F7F3EA';
  const wordColor = dark ? '#ECE7DE' : '#1D1B18';
  const subColor = dark ? '#98A2B3' : '#5C5449';
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">',
    `  <rect width="1024" height="1024" fill="${bg}"/>`,
    '  <rect x="412" y="356" width="200" height="200" rx="38" fill="#9A3F25"/>',
    '  <text x="512" y="494" text-anchor="middle" font-family="Georgia, \'Times New Roman\', serif" font-size="112" font-weight="700" fill="#FFFDF9">F</text>',
    `  <text x="512" y="618" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="44" font-weight="700" fill="${wordColor}">FinDeck</text>`,
    `  <text x="512" y="660" text-anchor="middle" font-family="system-ui, sans-serif" font-size="20" fill="${subColor}">Offline Academic Workbench</text>`,
    '</svg>',
  ].join('\n');
}

/**
 * Builds a standards-compliant multi-resolution Windows `.ico` file using embedded PNG payloads
 * (supported natively by Windows Vista-11 and Tauri v2 NSIS / executable resource embedding).
 *
 * @param {Array<{ size: number; png: Buffer }>} entries
 * @returns {Buffer}
 */
function encodePngIco(entries) {
  const headerSize = 6;
  const dirEntrySize = 16;
  const dirSize = entries.length * dirEntrySize;
  const header = Buffer.alloc(headerSize);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type 1 = ICO
  header.writeUInt16LE(entries.length, 4);

  const dirBuffers = [];
  let offset = headerSize + dirSize;
  for (const entry of entries) {
    const dim = entry.size >= 256 ? 0 : entry.size;
    const d = Buffer.alloc(dirEntrySize);
    d.writeUInt8(dim, 0); // width
    d.writeUInt8(dim, 1); // height
    d.writeUInt8(0, 2); // color palette
    d.writeUInt8(0, 3); // reserved
    d.writeUInt16LE(1, 4); // planes
    d.writeUInt16LE(32, 6); // bpp
    d.writeUInt32LE(entry.png.length, 8); // bytes in res
    d.writeUInt32LE(offset, 12); // image offset
    dirBuffers.push(d);
    offset += entry.png.length;
  }
  return Buffer.concat([header, ...dirBuffers, ...entries.map((e) => e.png)]);
}

function writeAsset(relPath, content) {
  const abs = path.join(ROOT_DIR, relPath);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
  console.log(`  wrote ${relPath} (${Buffer.byteLength(content)} B)`);
}

async function renderSvgToPng(cdp, svgText, size) {
  const b64 = await cdp.evaluate(`
    const svg = ${JSON.stringify(svgText)};
    const size = ${size};
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.width = size;
    img.height = size;
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = reject;
      img.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(img, 0, 0, size, size);
    URL.revokeObjectURL(url);
    return canvas.toDataURL('image/png').split(',')[1];
  `);
  return Buffer.from(b64, 'base64');
}

async function main() {
  const browserBin = findBrowserExecutable();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'findeck-icons-'));
  const stderrLines = [];
  const child = spawn(
    browserBin,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--remote-debugging-port=0',
      `--user-data-dir=${userDataDir}`,
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] }
  );
  child.stderr.on('data', (chunk) => stderrLines.push(String(chunk)));

  let cdp = null;
  try {
    const port = await waitForDevToolsPort(userDataDir, stderrLines);
    const targetsResp = await fetch(`http://127.0.0.1:${port}/json/list`);
    const targets = await targetsResp.json();
    const pageTarget = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
    if (!pageTarget) throw new Error('No headless browser page target found');

    cdp = new MiniCdp(pageTarget.webSocketDebuggerUrl);
    await cdp.open();
    await cdp.send('Runtime.enable');

    const roundedSvg = buildStandardIconSvg({ rounded: true, insetRatio: 0 });
    const fullBleedSvg = buildStandardIconSvg({ rounded: false, insetRatio: 0 });
    const maskableSvg = buildStandardIconSvg({ rounded: false, insetRatio: 0.24 });
    const foregroundSvg = buildForegroundIconSvg();
    const splashLightSvg = buildSplashSvg(false);
    const splashDarkSvg = buildSplashSvg(true);

    console.log('[gen-app-icons] Generating FinDeck icons across Web PWA, Android, and Windows...');

    // Canonical SVG
    writeAsset('public/icons/icon.svg', `${roundedSvg}\n`);

    // Web PWA + iOS Touch icons
    writeAsset('public/icons/icon-192.png', await renderSvgToPng(cdp, roundedSvg, 192));
    writeAsset('public/icons/icon-512.png', await renderSvgToPng(cdp, roundedSvg, 512));
    writeAsset('public/icons/icon-maskable-512.png', await renderSvgToPng(cdp, maskableSvg, 512));
    writeAsset('public/icons/apple-touch-icon.png', await renderSvgToPng(cdp, fullBleedSvg, 180));

    // Tauri v2 Windows desktop icons
    const png16 = await renderSvgToPng(cdp, roundedSvg, 16);
    const png24 = await renderSvgToPng(cdp, roundedSvg, 24);
    const png32 = await renderSvgToPng(cdp, roundedSvg, 32);
    const png48 = await renderSvgToPng(cdp, roundedSvg, 48);
    const png64 = await renderSvgToPng(cdp, roundedSvg, 64);
    const png128 = await renderSvgToPng(cdp, roundedSvg, 128);
    const png256 = await renderSvgToPng(cdp, roundedSvg, 256);
    const png512 = await renderSvgToPng(cdp, roundedSvg, 512);

    writeAsset('native/desktop/src-tauri/icons/32x32.png', png32);
    writeAsset('native/desktop/src-tauri/icons/128x128.png', png128);
    writeAsset('native/desktop/src-tauri/icons/256x256.png', png256);
    writeAsset('native/desktop/src-tauri/icons/icon.png', png512);
    writeAsset(
      'native/desktop/src-tauri/icons/icon.ico',
      encodePngIco([
        { size: 16, png: png16 },
        { size: 24, png: png24 },
        { size: 32, png: png32 },
        { size: 48, png: png48 },
        { size: 64, png: png64 },
        { size: 128, png: png128 },
        { size: 256, png: png256 },
      ])
    );

    // Capacitor Android icon + adaptive foreground + splash assets (all densities pre-rendered!)
    const androidLauncherDensities = [
      { dir: 'mipmap-mdpi', legacy: 48, fg: 108 },
      { dir: 'mipmap-hdpi', legacy: 72, fg: 162 },
      { dir: 'mipmap-xhdpi', legacy: 96, fg: 216 },
      { dir: 'mipmap-xxhdpi', legacy: 144, fg: 324 },
      { dir: 'mipmap-xxxhdpi', legacy: 192, fg: 432 },
    ];
    for (const d of androidLauncherDensities) {
      const legacyPng = await renderSvgToPng(cdp, roundedSvg, d.legacy);
      const fgPng = await renderSvgToPng(cdp, foregroundSvg, d.fg);
      writeAsset(`native/android/assets/res/${d.dir}/ic_launcher.png`, legacyPng);
      writeAsset(`native/android/assets/res/${d.dir}/ic_launcher_round.png`, legacyPng);
      writeAsset(`native/android/assets/res/${d.dir}/ic_launcher_foreground.png`, fgPng);
    }
    writeAsset(
      'native/android/assets/res/drawable/splash.png',
      await renderSvgToPng(cdp, splashLightSvg, 1024)
    );
    writeAsset(
      'native/android/assets/res/drawable-night/splash.png',
      await renderSvgToPng(cdp, splashDarkSvg, 1024)
    );

    console.log('[gen-app-icons] PASS — all FinDeck icons generated.');
  } finally {
    cdp?.close();
    killProcessTree(child);
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      // ignore temp cleanup error on Windows
    }
  }
}

main().catch((err) => {
  console.error('[gen-app-icons] FAILED:', err);
  process.exit(1);
});
