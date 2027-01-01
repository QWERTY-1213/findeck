#!/usr/bin/env node
/**
 * FinDeck Dynamic Course Pack Validator & Sample Exporter (`npm run validate:pack`)
 *
 * Validates any `.findeck.json` (`findeck-course/v2`) file locally at zero cost before
 * uploading or pasting into FinDeck Web Workbench.
 *
 * Usage:
 *   node scripts/validate-course-pack.mjs <path/to/course.findeck.json>
 *   node scripts/validate-course-pack.mjs --export-sample <out.findeck.json>
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LETTERS = ['A', 'B', 'C', 'D'];

const LEAK_RULES = [
  {
    id: 'secret-key',
    re: /(?:sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{30,}|AIza[0-9A-Za-z_-]{35}|sb_secret_[A-Za-z0-9_-]{16,})/,
  },
  { id: 'private-key', re: /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/ },
  {
    id: 'email',
    re: /[A-Za-z0-9._%+-]+@(?!example\.com|example\.org|example\.net)[A-Za-z0-9.-]+\.[A-Za-z]{2,}/,
  },
  { id: 'cn-phone', re: /(?<!\d)1[3-9]\d{9}(?!\d)/ },
];

async function bundleHelpers() {
  const tmpPack = path.join(os.tmpdir(), `findeck-validate-pack-${process.pid}.mjs`);
  const tmpSample = path.join(os.tmpdir(), `findeck-sample-pack-${process.pid}.mjs`);
  await Promise.all([
    build({
      entryPoints: [path.join(root, 'src/core/documentPack.ts')],
      bundle: true,
      format: 'esm',
      platform: 'node',
      outfile: tmpPack,
      logLevel: 'silent',
    }),
    build({
      entryPoints: [path.join(root, 'src/data/coursePackTemplates.ts')],
      bundle: true,
      format: 'esm',
      platform: 'node',
      outfile: tmpSample,
      logLevel: 'silent',
    }),
  ]);
  return { tmpPack, tmpSample };
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
    console.log('Usage:');
    console.log('  npm run validate:pack -- <path/to/course.findeck.json>');
    console.log('  npm run validate:pack -- --export-sample <out.findeck.json>');
    process.exit(0);
  }

  const { tmpPack, tmpSample } = await bundleHelpers();
  try {
    const dp = await import(`${pathToFileURL(tmpPack).href}?t=${Date.now()}`);
    const tpl = await import(`${pathToFileURL(tmpSample).href}?t=${Date.now()}`);

    const exportIdx = args.indexOf('--export-sample');
    if (exportIdx >= 0) {
      const target = args[exportIdx + 1] || path.join(root, 'micro-economics-demo.findeck.json');
      const absOut = path.resolve(process.cwd(), target);
      fs.mkdirSync(path.dirname(absOut), { recursive: true });
      fs.writeFileSync(absOut, `${tpl.SAMPLE_COURSE_PACK_V2_JSON}\n`, 'utf8');
      console.log(`[validate-pack] Exported sample course pack -> ${absOut}`);
      return;
    }

    const filePath = path.resolve(process.cwd(), args[0]);
    if (!fs.existsSync(filePath)) {
      console.error(`[validate-pack] File not found: ${filePath}`);
      process.exit(2);
    }

    const raw = fs.readFileSync(filePath, 'utf8');
    const res = dp.parseFinDeckCoursePackV2(raw);
    if (!res.ok) {
      console.error(`[validate-pack] SCHEMA FAILED: ${res.error}`);
      process.exit(1);
    }

    const c = res.course;
    const warnings = [];
    const errors = [];

    // Visual coverage check
    const visualCount = c.knowledgePoints.filter((k) => Boolean(k.figure || k.diagram)).length;
    const minVisual = Math.ceil(c.knowledgePoints.length * 0.5);
    if (visualCount < minVisual) {
      warnings.push(
        `图随数动覆盖率偏低 (${visualCount}/${c.knowledgePoints.length}，建议 >= ${minVisual} 个知识点配 figure 逻辑图)`
      );
    }

    // Quiz distribution & explanation quality
    const ansDist = [0, 0, 0, 0];
    for (const q of c.quizzes) {
      ansDist[q.ans] += 1;
      const letter = LETTERS[q.ans];
      if (!q.expZh.startsWith(`正确选 ${letter}`) && !q.expZh.startsWith(`正确选${letter}`)) {
        warnings.push(`${q.id}: expZh 建议以「正确选 ${letter}。」开头`);
      }
      if (!q.trapNotesZh.startsWith('排雷：')) {
        warnings.push(`${q.id}: trapNotesZh 建议以「排雷：」开头`);
      }
    }
    if (c.quizzes.length >= 4) {
      const maxShare = Math.max(...ansDist) / c.quizzes.length;
      if (maxShare > 0.42) {
        warnings.push(
          `单选题答案分布不均衡 ${JSON.stringify(ansDist)}（单项占比 ${(maxShare * 100).toFixed(0)}% > 42%）`
        );
      }
    }

    // Privacy / leak scan
    for (const rule of LEAK_RULES) {
      if (rule.re.test(raw)) {
        errors.push(`检测到疑似敏感/隐私字段 (${rule.id})，公开课程包严禁包含密钥或个人联系方式`);
      }
    }

    const byteLen = Buffer.byteLength(raw, 'utf8');
    const inlineMode = Boolean(res.pack.analysis.coursePack);

    console.log(
      `[validate-pack] ${c.slug} (${c.titleZh}) — ${c.modules.length} modules, ${c.knowledgePoints.length} KPs (${visualCount} visuals), ${c.flashcards.length} SM-2 cards, ${c.quizzes.length} quizzes, ans=${JSON.stringify(ansDist)}`
    );
    console.log(
      `[validate-pack] Size: ${(byteLen / 1024).toFixed(1)} KB | Hydration mode: ${inlineMode ? 'L1 Instant Inline (<=112 KB)' : 'L2/L3 Lossless Cloud/Storage Hydration'}`
    );

    if (warnings.length > 0) {
      console.warn('[validate-pack] WARNINGS:\n  - ' + warnings.join('\n  - '));
    }
    if (errors.length > 0) {
      console.error('[validate-pack] FAILED:\n  - ' + errors.join('\n  - '));
      process.exit(1);
    }
    console.log('[validate-pack] PASS — ready to drop or paste into FinDeck Web Workbench.');
  } finally {
    fs.rmSync(tmpPack, { force: true });
    fs.rmSync(tmpSample, { force: true });
  }
}

main().catch((err) => {
  console.error('[validate-pack] ERROR:', err);
  process.exit(1);
});
