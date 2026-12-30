#!/usr/bin/env node
/**
 * FinDeck OSS Compliance & Leak Scanner
 *
 * Scans the repository for generic OSS hygiene violations:
 *   1. Secrets, API keys, tokens, and private keys
 *   2. Personal PII (non-example email addresses, mobile phone numbers)
 *   3. Commercial payment funnels / checkout solicitation strings
 *   4. Hardcoded local machine absolute paths
 *   5. External CDN URLs (violating offline-first guarantees)
 *
 * Project-specific restricted terms are NEVER hardcoded here; when needed,
 * pass them strictly at runtime via:
 *   - FINDECK_COMPLIANCE_BLOCKLIST (comma or newline separated)
 *   - FINDECK_COMPLIANCE_BLOCKLIST_FILE (UTF-8 file, one term per line)
 */

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const IGNORED_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  '.vite',
  'coverage',
  '.turbo',
]);

const BINARY_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.ico',
  '.woff',
  '.woff2',
  '.ttf',
  '.eot',
  '.pdf',
  '.zip',
  '.gz',
]);

/** @typedef {{ id: string; description: string; regex: RegExp; skipSelf?: boolean }} Rule */

/** @type {Rule[]} */
const GENERIC_RULES = [
  {
    id: 'secret-api-key',
    description: 'Potential API key or access token',
    regex:
      /(?:sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}|xox[baprs]-[0-9A-Za-z-]{10,}|sb_secret_[A-Za-z0-9_-]{16,})/,
  },
  {
    id: 'secret-private-key',
    description: 'Private key PEM header',
    regex: /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/,
  },
  {
    id: 'pii-email',
    description: 'Personal or institutional email address',
    regex:
      /[A-Za-z0-9._%+-]+@(?!example\.com|example\.org|example\.net|users\.noreply\.github\.com)[A-Za-z0-9.-]+\.[A-Za-z]{2,}/,
  },
  {
    id: 'pii-cn-phone',
    description: 'Potential mainland China mobile number',
    regex: /(?<!\d)1[3-9]\d{9}(?!\d)/,
  },
  {
    id: 'commercial-funnel',
    description: 'Commercial fee solicitation or payment funnel',
    regex:
      /(?:付费解锁|扫码付款|扫码支付|微信收款|支付宝收款|购买课程|立即购买|课程售价|VIP会员购买|alipay:\/\/|wxp:\/\/)/i,
    skipSelf: true,
  },
  {
    id: 'local-absolute-path',
    description: 'Hardcoded local machine absolute path',
    regex:
      /(?:[A-Za-z]:\\(?:Users|agent|Documents and Settings|Program Files)\\|\/(?:Users|home)\/[A-Za-z0-9._-]+\/|file:\/\/\/)/,
    skipSelf: true,
  },
  {
    id: 'external-cdn',
    description: 'External CDN URL (violates zero-CDN offline-first invariant)',
    regex:
      /https?:\/\/(?:cdn\.jsdelivr\.net|unpkg\.com|cdnjs\.cloudflare\.com|fonts\.googleapis\.com|fonts\.gstatic\.com|ajax\.googleapis\.com|cdn\.bootcdn\.net)/i,
    skipSelf: true,
  },
];

/**
 * Load optional runtime-only blocklist terms from env var or file.
 * @returns {string[]}
 */
function loadRuntimeBlocklist() {
  const terms = [];

  const envList = process.env.FINDECK_COMPLIANCE_BLOCKLIST;
  if (envList && envList.trim().length > 0) {
    for (const part of envList.split(/[\r\n,]+/)) {
      const trimmed = part.trim();
      if (trimmed.length > 0 && !trimmed.startsWith('#')) {
        terms.push(trimmed);
      }
    }
  }

  const blocklistFile = process.env.FINDECK_COMPLIANCE_BLOCKLIST_FILE;
  if (blocklistFile && blocklistFile.trim().length > 0) {
    const resolved = path.resolve(blocklistFile.trim());
    if (!fs.existsSync(resolved)) {
      console.error(
        `[check-compliance] ERROR: FINDECK_COMPLIANCE_BLOCKLIST_FILE not found: ${resolved}`
      );
      process.exit(2);
    }
    const content = fs.readFileSync(resolved, 'utf8');
    for (const line of content.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed.length > 0 && !trimmed.startsWith('#')) {
        terms.push(trimmed);
      }
    }
  }

  return Array.from(new Set(terms));
}

/**
 * Recursively collect all non-ignored text files under dir.
 * @param {string} dir
 * @param {string[]} out
 */
function collectFiles(dir, out = []) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (IGNORED_DIRS.has(entry.name)) {
      continue;
    }
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectFiles(fullPath, out);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (!BINARY_EXTENSIONS.has(ext)) {
        out.push(fullPath);
      }
    }
  }
  return out;
}

function main() {
  const files = collectFiles(ROOT_DIR);
  const runtimeTerms = loadRuntimeBlocklist();
  const findings = [];

  for (const filePath of files) {
    const relPath = path.relative(ROOT_DIR, filePath).replace(/\\/g, '/');
    const isSelf = path.resolve(filePath) === path.resolve(__filename);

    let text;
    try {
      text = fs.readFileSync(filePath, 'utf8');
    } catch {
      continue;
    }

    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];

      for (const rule of GENERIC_RULES) {
        if (isSelf && rule.skipSelf) {
          continue;
        }
        const match = rule.regex.exec(line);
        if (match) {
          findings.push({
            file: relPath,
            line: i + 1,
            rule: rule.id,
            detail: `${rule.description} (matched: ${match[0].slice(0, 32)})`,
          });
        }
      }

      if (!isSelf) {
        const jwtMatches = line.matchAll(/\beyJ[A-Za-z0-9_-]{6,}\.([A-Za-z0-9_-]{6,})\.[A-Za-z0-9_-]{6,}\b/g);
        for (const jm of jwtMatches) {
          try {
            const payload = JSON.parse(Buffer.from(jm[1], 'base64url').toString('utf8'));
            if (
              payload &&
              typeof payload.role === 'string' &&
              payload.role.trim().toLowerCase() === 'service_role'
            ) {
              findings.push({
                file: relPath,
                line: i + 1,
                rule: 'secret-service-role-jwt',
                detail: 'Supabase service_role JWT detected in repository',
              });
            }
          } catch {
            // ignore non-JSON base64url segments
          }
        }
      }

      if (!isSelf && runtimeTerms.length > 0) {
        const lowerLine = line.toLowerCase();
        for (const term of runtimeTerms) {
          if (lowerLine.includes(term.toLowerCase())) {
            findings.push({
              file: relPath,
              line: i + 1,
              rule: 'runtime-blocklist',
              detail: 'Matched runtime compliance blocklist term',
            });
          }
        }
      }
    }
  }

  console.log(
    `[check-compliance] Scanned ${files.length} files (${runtimeTerms.length} runtime blocklist terms).`
  );

  if (findings.length > 0) {
    console.error(`[check-compliance] FAILED with ${findings.length} finding(s):`);
    for (const f of findings) {
      console.error(`  - ${f.file}:${f.line} [${f.rule}] ${f.detail}`);
    }
    process.exit(1);
  }

  console.log('[check-compliance] PASS — zero compliance or leak findings.');
}

main();
