#!/usr/bin/env node
/**
 * Patches the generated Capacitor Android project (`native/android/android`) with:
 *   1. FinDeck's brick-red "F" launcher icons, adaptive foreground/background, and splash screens
 *   2. Modern AndroidX `OnBackPressedCallback` delegating hardware/gesture back to `window.__findeckHandleBack()`
 *   3. External HTTPS link handoff to the system browser (including `target="_blank"` via single-window routing)
 *   4. Zero-permission Android `MediaStore.Downloads` export bridge (`FinDeckAndroidBridge.saveBase64File`)
 *   5. Release signingConfig strictly wired into `buildTypes.release` + validated `versionCode` / `versionName`
 */

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const NATIVE_DIR = path.resolve(__dirname, '..');
const ROOT_DIR = path.resolve(NATIVE_DIR, '..', '..');
const ANDROID_DIR = path.join(NATIVE_DIR, 'android');
const APP_DIR = path.join(ANDROID_DIR, 'app');
const RES_DIR = path.join(APP_DIR, 'src', 'main', 'res');
const ASSETS_RES_DIR = path.join(NATIVE_DIR, 'assets', 'res');

const REQUIRED_ICON_FILES = [
  'mipmap-mdpi/ic_launcher.png',
  'mipmap-hdpi/ic_launcher.png',
  'mipmap-xhdpi/ic_launcher.png',
  'mipmap-xxhdpi/ic_launcher.png',
  'mipmap-xxxhdpi/ic_launcher.png',
  'mipmap-xxxhdpi/ic_launcher_foreground.png',
  'drawable/splash.png',
  'drawable-night/splash.png',
];

function copyDirRecursive(srcDir, dstDir) {
  fs.mkdirSync(dstDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const src = path.join(srcDir, entry.name);
    const dst = path.join(dstDir, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(src, dst);
    } else if (entry.isFile()) {
      fs.copyFileSync(src, dst);
    }
  }
}

/**
 * Computes a collision-free Android integer versionCode from `major.minor.patch`.
 * Bounds enforced: 0 <= major <= 20000, 0 <= minor < 100, 0 <= patch < 100.
 */
export function parseVersionCode(semver) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z.-]+)?$/.exec(String(semver || '').trim());
  if (!m) {
    throw new Error(`Invalid semantic version for Android versionCode: "${semver}"`);
  }
  const major = Number(m[1]);
  const minor = Number(m[2]);
  const patch = Number(m[3]);
  if (major > 20000 || minor >= 100 || patch >= 100) {
    throw new Error(
      `Semantic version "${semver}" exceeds Android versionCode component bounds (major<=20000, minor<100, patch<100).`
    );
  }
  const code = major * 10000 + minor * 100 + patch;
  if (code < 1 || code > 2100000000) {
    throw new Error(`Computed Android versionCode ${code} is out of valid range.`);
  }
  return code;
}

/**
 * Finds the matching closing brace index for an opening `{` at `openIdx`,
 * skipping string literals and line/block comments.
 */
function findMatchingBrace(text, openIdx) {
  let depth = 0;
  let i = openIdx;
  while (i < text.length) {
    const ch = text[i];
    const next = text[i + 1];
    if (ch === '/' && next === '/') {
      while (i < text.length && text[i] !== '\n') i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i += 1;
      i += 2;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const q = ch;
      i += 1;
      while (i < text.length && text[i] !== q) {
        if (text[i] === '\\') i += 2;
        else i += 1;
      }
      i += 1;
      continue;
    }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return i;
    }
    i += 1;
  }
  return -1;
}

/**
 * Pure, idempotent Gradle patcher that:
 *   1. Syncs `versionCode` and `versionName`
 *   2. Injects `signingConfig signingConfigs.release` strictly inside `buildTypes { release { ... } }`
 *   3. Inserts `signingConfigs { release { ... } }` immediately before `buildTypes {`
 */
export function patchGradleText(gradleInput, versionName, versionCode) {
  if (!Number.isInteger(versionCode) || versionCode < 1) {
    throw new Error(`Invalid versionCode: ${versionCode}`);
  }
  const cleanName = String(versionName || '').replace(/^v/i, '').trim();
  if (!cleanName || /["\r\n]/.test(cleanName)) {
    throw new Error(`Invalid versionName: "${versionName}"`);
  }

  let gradle = String(gradleInput);
  if (!/versionCode\s+\d+/.test(gradle) || !/versionName\s+"[^"]+"/.test(gradle)) {
    throw new Error('Unexpected android/app/build.gradle layout: missing versionCode/versionName');
  }
  gradle = gradle
    .replace(/versionCode\s+\d+/, `versionCode ${versionCode}`)
    .replace(/versionName\s+"[^"]+"/, `versionName "${cleanName}"`);

  if (gradle.includes('FINDECK_RELEASE_SIGNING_CONFIG')) {
    return gradle;
  }

  // Step 1: Locate `buildTypes { ... }` and patch ONLY its `release { ... }` block FIRST,
  // before `signingConfigs { release { ... } }` even exists in the file.
  const btMatch = /buildTypes\s*\{/.exec(gradle);
  if (!btMatch) {
    throw new Error('Unexpected android/app/build.gradle layout: missing `buildTypes {` block');
  }
  const btStart = btMatch.index;
  const btOpenBrace = btStart + btMatch[0].length - 1;
  const btEnd = findMatchingBrace(gradle, btOpenBrace);
  if (btEnd < 0) {
    throw new Error('Unexpected android/app/build.gradle layout: unterminated `buildTypes {` block');
  }

  const btBody = gradle.slice(btOpenBrace + 1, btEnd);
  const relMatch = /\brelease\s*\{/.exec(btBody);
  if (!relMatch) {
    throw new Error('Unexpected android/app/build.gradle layout: missing `release {` inside `buildTypes`');
  }
  const relOpenInBt = relMatch.index + relMatch[0].length;
  const patchedBtBody =
    btBody.slice(0, relOpenInBt) +
    `\n            if (System.getenv("ANDROID_KEYSTORE_PATH")) {\n                signingConfig signingConfigs.release\n            }` +
    btBody.slice(relOpenInBt);

  const signingBlock = `// FINDECK_RELEASE_SIGNING_CONFIG
    signingConfigs {
        release {
            def ksPath = System.getenv("ANDROID_KEYSTORE_PATH")
            if (ksPath != null && !ksPath.trim().isEmpty()) {
                storeFile file(ksPath)
                storePassword System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias System.getenv("ANDROID_KEY_ALIAS")
                keyPassword System.getenv("ANDROID_KEY_PASSWORD")
            }
        }
    }
    `;

  gradle =
    gradle.slice(0, btStart) +
    signingBlock +
    gradle.slice(btStart, btOpenBrace + 1) +
    patchedBtBody +
    gradle.slice(btEnd);

  return gradle;
}

function patchIconsAndResources() {
  if (!fs.existsSync(ASSETS_RES_DIR)) {
    throw new Error(
      `Required Android icon assets directory not found at ${ASSETS_RES_DIR}. Run \`node scripts/gen-app-icons.mjs\` first.`
    );
  }
  for (const rel of REQUIRED_ICON_FILES) {
    const abs = path.join(ASSETS_RES_DIR, rel);
    if (!fs.existsSync(abs) || fs.statSync(abs).size === 0) {
      throw new Error(`Missing or empty required Android asset: ${rel}`);
    }
  }

  copyDirRecursive(ASSETS_RES_DIR, RES_DIR);

  const valuesDir = path.join(RES_DIR, 'values');
  fs.mkdirSync(valuesDir, { recursive: true });
  fs.writeFileSync(
    path.join(valuesDir, 'ic_launcher_background.xml'),
    `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">#9A3F25</color>
</resources>
`,
    'utf8'
  );

  const colorsXmlPath = path.join(valuesDir, 'colors.xml');
  if (fs.existsSync(colorsXmlPath)) {
    let colors = fs.readFileSync(colorsXmlPath, 'utf8');
    if (colors.includes('colorPrimary')) {
      colors = colors
        .replace(/(<color name="colorPrimary">)[^<]*(<\/color>)/, '$1#9A3F25$2')
        .replace(/(<color name="colorPrimaryDark">)[^<]*(<\/color>)/, '$1#7A311C$2')
        .replace(/(<color name="colorAccent">)[^<]*(<\/color>)/, '$1#9A3F25$2');
      fs.writeFileSync(colorsXmlPath, colors, 'utf8');
    }
  }
}

function buildMainActivitySource() {
  return `package io.github.qwerty1213.findeck;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.widget.Toast;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

public class MainActivity extends BridgeActivity {
    private static final int MAX_EXPORT_BASE64_CHARS = 28 * 1024 * 1024;

    private final class FinDeckAndroidBridge {
        @JavascriptInterface
        public boolean saveBase64File(String base64Data, String mimeType, String rawFileName) {
            if (base64Data == null || base64Data.isEmpty() || base64Data.length() > MAX_EXPORT_BASE64_CHARS) {
                showToast("Export failed: file is empty or exceeds 20 MB limit");
                return false;
            }
            String safeName = sanitizeFileName(rawFileName);
            String safeMime = (mimeType != null && !mimeType.trim().isEmpty())
                ? mimeType.trim()
                : "application/octet-stream";
            Uri insertedUri = null;
            try {
                byte[] bytes = Base64.decode(base64Data, Base64.DEFAULT);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
                    values.put(MediaStore.Downloads.MIME_TYPE, safeMime);
                    values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/FinDeck");
                    ContentResolver resolver = getContentResolver();
                    insertedUri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (insertedUri == null) {
                        showToast("Export failed: could not create file in Downloads/FinDeck");
                        return false;
                    }
                    try (OutputStream out = resolver.openOutputStream(insertedUri)) {
                        if (out == null) {
                            resolver.delete(insertedUri, null, null);
                            showToast("Export failed: could not open output stream");
                            return false;
                        }
                        out.write(bytes);
                        out.flush();
                    }
                    showToast("Saved to Downloads/FinDeck: " + safeName);
                } else {
                    File outDir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                    if (outDir == null) outDir = getFilesDir();
                    if (!outDir.exists() && !outDir.mkdirs()) {
                        showToast("Export failed: could not create export directory");
                        return false;
                    }
                    File outFile = new File(outDir, safeName);
                    File tmpFile = File.createTempFile("findeck-", ".tmp", outDir);
                    boolean replaced = false;
                    try {
                        try (FileOutputStream fos = new FileOutputStream(tmpFile)) {
                            fos.write(bytes);
                            fos.flush();
                        }
                        if (tmpFile.renameTo(outFile)) {
                            replaced = true;
                        } else if (outFile.exists()) {
                            File bakFile = new File(outDir, safeName + ".bak");
                            if (bakFile.exists()) bakFile.delete();
                            if (outFile.renameTo(bakFile)) {
                                if (tmpFile.renameTo(outFile)) {
                                    bakFile.delete();
                                    replaced = true;
                                } else {
                                    bakFile.renameTo(outFile);
                                }
                            }
                        }
                        if (!replaced) {
                            showToast("Export failed: could not commit backup file");
                            return false;
                        }
                    } finally {
                        if (!replaced && tmpFile.exists()) {
                            tmpFile.delete();
                        }
                    }
                    showToast("Saved to app folder: " + outFile.getAbsolutePath());
                }
                return true;
            } catch (Exception err) {
                if (insertedUri != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    try {
                        getContentResolver().delete(insertedUri, null, null);
                    } catch (Exception ignored) {
                        // ignore cleanup failure
                    }
                }
                showToast("Export failed: " + (err.getMessage() != null ? err.getMessage() : "I/O error"));
                return false;
            }
        }

        private void showToast(String message) {
            runOnUiThread(() -> Toast.makeText(MainActivity.this, message, Toast.LENGTH_LONG).show());
        }

        private String sanitizeFileName(String raw) {
            String base = raw == null ? "" : raw.replace('\\\\', '/');
            int slash = base.lastIndexOf('/');
            if (slash >= 0) base = base.substring(slash + 1);
            base = base.replaceAll("[^A-Za-z0-9._-]", "_");
            while (base.startsWith(".")) {
                base = base.substring(1);
            }
            if (base.isEmpty()) base = "findeck-export.json";
            if (base.length() > 120) base = base.substring(0, 120);
            return base;
        }
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView != null) {
            // Keep target="_blank" external links routing through shouldOverrideUrlLoading
            webView.getSettings().setSupportMultipleWindows(false);
            webView.addJavascriptInterface(new FinDeckAndroidBridge(), "FinDeckAndroidBridge");
            webView.setWebViewClient(new BridgeWebViewClient(getBridge()) {
                @Override
                public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                    Uri uri = request != null ? request.getUrl() : null;
                    if (uri != null) {
                        String scheme = uri.getScheme();
                        String host = uri.getHost();
                        boolean isExternalHttp =
                            ("http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme)) &&
                            host != null &&
                            !"localhost".equalsIgnoreCase(host) &&
                            !"127.0.0.1".equals(host);
                        if (isExternalHttp) {
                            try {
                                Intent intent = new Intent(Intent.ACTION_VIEW, uri);
                                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                                startActivity(intent);
                                return true;
                            } catch (Exception ignored) {
                                return true;
                            }
                        }
                    }
                    return super.shouldOverrideUrlLoading(view, request);
                }
            });
        }

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView currentWebView = getBridge() != null ? getBridge().getWebView() : null;
                if (currentWebView == null) {
                    moveTaskToBack(true);
                    return;
                }
                currentWebView.evaluateJavascript(
                    "(function(){ try { return typeof window.__findeckHandleBack === 'function' && window.__findeckHandleBack() ? '1' : '0'; } catch(e) { return '0'; } })()",
                    value -> {
                        if (value == null || !value.contains("1")) {
                            moveTaskToBack(true);
                        }
                    }
                );
            }
        });
    }
}
`;
}

export { buildMainActivitySource };

function patchMainActivity() {
  const javaDir = path.join(
    APP_DIR,
    'src',
    'main',
    'java',
    'io',
    'github',
    'qwerty1213',
    'findeck'
  );
  fs.mkdirSync(javaDir, { recursive: true });
  fs.writeFileSync(path.join(javaDir, 'MainActivity.java'), buildMainActivitySource(), 'utf8');
}

function patchBuildGradle() {
  const rootPkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'));
  const versionName = String(process.env.FINDECK_APP_VERSION || rootPkg.version || '3.2.0').replace(
    /^v/i,
    ''
  );
  const versionCode = process.env.FINDECK_VERSION_CODE
    ? Number(process.env.FINDECK_VERSION_CODE)
    : parseVersionCode(versionName);

  const gradlePath = path.join(APP_DIR, 'build.gradle');
  const original = fs.readFileSync(gradlePath, 'utf8');
  const patched = patchGradleText(original, versionName, versionCode);
  fs.writeFileSync(gradlePath, patched, 'utf8');
  console.log(`[prepare-android] Synced versionName=${versionName}, versionCode=${versionCode}`);
}

function main() {
  if (!fs.existsSync(ANDROID_DIR)) {
    throw new Error(`Android project not found at ${ANDROID_DIR}. Run \`npx cap add android\` first.`);
  }
  patchIconsAndResources();
  patchMainActivity();
  patchBuildGradle();
  console.log('[prepare-android] PASS — FinDeck Android project prepared.');
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isDirectRun) {
  main();
}
