#!/usr/bin/env node
/**
 * FinDeck Built-in Course Format Guard (`npm run check:courses`)
 *
 * Enforces EVERY rule in docs/WEB-COURSE-FORMAT-SPEC.md:
 *  1. courseIndex.generated.ts is strictly in sync with all non-FRM courses in COURSES
 *  2. Exact 6 modules (m1..m6) & 4 spine nodes per course; index counts === corpus counts
 *  3. Globally unique, strictly namespaced IDs (parseCourseIdStrict & moduleIdFromKpId)
 *  4. KP quality: non-empty essenceZh, >=2 rows, column width matches headersZh, visual coverage
 *  5. Flashcards: valid kpId & matching mod, zero HTML/markdown bold in qZh/aZh/aEn
 *  6. Quizzes: valid kpId & matching mod, 4 unique options, expZh matches ans letter,
 *     trapNotesZh prefix & balanced A/B/C/D answer distribution on all non-legacy courses
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LETTERS = ['A', 'B', 'C', 'D'];
const CJK_RE = /[\p{Script=Han}\u3000-\u303f\ufe30-\ufe4f\uff01-\uff0f\uff1a-\uff20\uff3b-\uff40\uff5b-\uff65]/u;

// 1. Ensure generated index is up to date
execFileSync(process.execPath, [path.join(root, 'scripts/gen-course-index.mjs'), '--check'], {
  stdio: 'inherit',
});

// 2. Bundle and validate all courses via the registry
const tmp = path.join(os.tmpdir(), `findeck-check-courses-${process.pid}.mjs`);
await build({
  entryPoints: [path.join(root, 'src/data/courses/registry.ts')],
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile: tmp,
  logLevel: 'silent',
});

try {
  const reg = await import(`${pathToFileURL(tmp).href}?t=${Date.now()}`);
  const genSrc = fs.readFileSync(path.join(root, 'scripts/gen-course-index.mjs'), 'utf8');
  const corpora = await reg.loadAllCourseCorpora();
  const seenIds = new Set();
  const errors = [];

  for (let i = 0; i < reg.COURSES.length; i += 1) {
    const meta = reg.COURSES[i];
    const corpus = corpora[i];
    if (meta.id !== 'frm' && !genSrc.includes(`src/data/courses/${meta.id}.ts`)) {
      errors.push(`${meta.id}: missing from scripts/gen-course-index.mjs COURSES list`);
    }
    if (meta.modules.length !== 6) errors.push(`${meta.id}: expected 6 modules, got ${meta.modules.length}`);
    if (meta.spine.length !== 4) errors.push(`${meta.id}: expected 4 spine nodes, got ${meta.spine.length}`);

    if (corpus.knowledgePoints.length !== meta.kpIndex.length) {
      errors.push(`${meta.id}: kpIndex length (${meta.kpIndex.length}) !== corpus (${corpus.knowledgePoints.length})`);
    }
    if (corpus.flashcards.length !== meta.cardIndex.length) {
      errors.push(`${meta.id}: cardIndex length (${meta.cardIndex.length}) !== corpus (${corpus.flashcards.length})`);
    }
    if (corpus.quizzes.length !== meta.quizIds.length) {
      errors.push(`${meta.id}: quizIds length (${meta.quizIds.length}) !== corpus (${corpus.quizzes.length})`);
    }

    const kpById = new Map();
    for (const kp of corpus.knowledgePoints) {
      if (seenIds.has(kp.id)) errors.push(`${meta.id}: duplicate id ${kp.id}`);
      seenIds.add(kp.id);
      kpById.set(kp.id, kp);
      if (reg.parseCourseIdStrict(kp.id) !== meta.id) {
        errors.push(`${meta.id}: KP id ${kp.id} fails strict course namespace check`);
      }
      if (reg.moduleIdFromKpId(kp.id) !== kp.mod) {
        errors.push(`${meta.id}: KP id ${kp.id} module mismatch (${kp.mod})`);
      }
      if (!kp.essenceZh || !kp.essenceZh.trim()) errors.push(`${meta.id}: ${kp.id} missing essenceZh`);
      if (!kp.rows || kp.rows.length < 2) errors.push(`${meta.id}: ${kp.id} needs >=2 table rows`);
      const cols = kp.headersZh.length;
      if (cols < 2) errors.push(`${meta.id}: ${kp.id} headersZh needs >=2 columns`);
      for (let r = 0; r < kp.rows.length; r += 1) {
        if (kp.rows[r].zh.length !== cols) {
          errors.push(`${meta.id}: ${kp.id} row ${r} zh column count (${kp.rows[r].zh.length}) !== headers (${cols})`);
        }
      }
      if (meta.bilingual) {
        const enAnchor = kp.anchorEn ?? kp.anchor;
        if (!enAnchor || CJK_RE.test(enAnchor)) errors.push(`${meta.id}: ${kp.id} missing CJK-free anchorEn`);
        if (!kp.titleEn?.trim() || CJK_RE.test(kp.titleEn)) errors.push(`${meta.id}: ${kp.id} bad titleEn`);
        if (!kp.modLabelEn?.trim() || CJK_RE.test(kp.modLabelEn)) errors.push(`${meta.id}: ${kp.id} bad modLabelEn`);
        if (!kp.essenceEn?.trim() || CJK_RE.test(kp.essenceEn)) errors.push(`${meta.id}: ${kp.id} bad essenceEn`);
        if (!kp.pitfallEn?.trim() || CJK_RE.test(kp.pitfallEn)) errors.push(`${meta.id}: ${kp.id} bad pitfallEn`);
        const enFormula = kp.formulaEn ?? kp.formula;
        if (enFormula && CJK_RE.test(enFormula)) errors.push(`${meta.id}: ${kp.id} formulaEn contains CJK`);
        if (!Array.isArray(kp.headersEn) || kp.headersEn.length !== cols || kp.headersEn.some((h) => !h?.trim() || CJK_RE.test(h))) {
          errors.push(`${meta.id}: ${kp.id} headersEn invalid or contains CJK`);
        }
        for (let r = 0; r < kp.rows.length; r += 1) {
          const enCells = kp.rows[r].en;
          if (!Array.isArray(enCells) || enCells.length !== cols || enCells.some((cell) => !cell?.trim() || CJK_RE.test(cell))) {
            errors.push(`${meta.id}: ${kp.id} row ${r} en cells invalid or contain CJK`);
          }
        }
        if (kp.figure) {
          if (!kp.figure.titleEn?.trim() || CJK_RE.test(kp.figure.titleEn)) {
            errors.push(`${meta.id}: ${kp.id} figure.titleEn invalid or contains CJK`);
          }
          if (
            !Array.isArray(kp.figure.nodesEn) ||
            kp.figure.nodesEn.length !== kp.figure.nodesZh.length ||
            kp.figure.nodesEn.some((n) => !n?.trim() || CJK_RE.test(n))
          ) {
            errors.push(`${meta.id}: ${kp.id} figure.nodesEn invalid or contains CJK`);
          }
          if (kp.figure.captionZh && (!kp.figure.captionEn?.trim() || CJK_RE.test(kp.figure.captionEn))) {
            errors.push(`${meta.id}: ${kp.id} figure.captionEn invalid or contains CJK`);
          }
        }
      }
    }

    const mediaCount = corpus.knowledgePoints.filter((k) => Boolean(k.diagram || k.figure)).length;
    const minVisual = meta.id === 'frm' ? 3 : Math.ceil(corpus.knowledgePoints.length * 0.5);
    if (mediaCount < minVisual) {
      errors.push(`${meta.id}: visual coverage too low (${mediaCount} < ${minVisual})`);
    }

    for (const c of corpus.flashcards) {
      if (seenIds.has(c.id)) errors.push(`${meta.id}: duplicate id ${c.id}`);
      seenIds.add(c.id);
      if (reg.parseCourseIdStrict(c.id) !== meta.id) {
        errors.push(`${meta.id}: card id ${c.id} fails strict course namespace check`);
      }
      const target = kpById.get(c.kpId);
      if (!target) errors.push(`${meta.id}: card ${c.id} references missing kpId ${c.kpId}`);
      else if (target.mod !== c.mod) errors.push(`${meta.id}: card ${c.id} mod mismatch (${c.mod} vs ${target.mod})`);
      for (const [field, val] of [['qZh', c.qZh], ['aZh', c.aZh], ['qEn', c.qEn], ['aEn', c.aEn]]) {
        if (val && (/<[a-z/]/i.test(val) || val.includes('**'))) {
          errors.push(`${meta.id}: card ${c.id}.${field} contains HTML or markdown bold`);
        }
      }
      if (meta.bilingual) {
        if (!c.qEn?.trim() || CJK_RE.test(c.qEn)) errors.push(`${meta.id}: card ${c.id} bad qEn`);
        if (!c.aEn?.trim() || CJK_RE.test(c.aEn)) errors.push(`${meta.id}: card ${c.id} bad aEn`);
        if ((c.takeawaysZh?.length ?? 0) > 0) {
          if (
            !Array.isArray(c.takeawaysEn) ||
            c.takeawaysEn.length !== c.takeawaysZh.length ||
            c.takeawaysEn.some((t) => !t?.trim() || CJK_RE.test(t) || /<[a-z/]/i.test(t) || t.includes('**'))
          ) {
            errors.push(`${meta.id}: card ${c.id} bad takeawaysEn`);
          }
        }
        const enCardFormula = c.formulaEn ?? c.formula;
        if (enCardFormula && CJK_RE.test(enCardFormula)) {
          errors.push(`${meta.id}: card ${c.id} formulaEn contains CJK`);
        }
      }
    }

    const ansDist = [0, 0, 0, 0];
    for (const q of corpus.quizzes) {
      if (seenIds.has(q.id)) errors.push(`${meta.id}: duplicate id ${q.id}`);
      seenIds.add(q.id);
      if (reg.parseCourseIdStrict(q.id) !== meta.id) {
        errors.push(`${meta.id}: quiz id ${q.id} fails strict course namespace check`);
      }
      const target = kpById.get(q.kpId);
      if (!target) errors.push(`${meta.id}: quiz ${q.id} references missing kpId ${q.kpId}`);
      else if (target.mod !== q.mod) errors.push(`${meta.id}: quiz ${q.id} mod mismatch (${q.mod} vs ${target.mod})`);
      if (!Array.isArray(q.optsZh) || q.optsZh.length !== 4) {
        errors.push(`${meta.id}: quiz ${q.id} must have 4 options`);
      } else if (new Set(q.optsZh.map((o) => o.trim())).size !== 4) {
        errors.push(`${meta.id}: quiz ${q.id} has duplicate options`);
      }
      if (q.ans < 0 || q.ans > 3) {
        errors.push(`${meta.id}: quiz ${q.id} invalid ans ${q.ans}`);
      } else {
        ansDist[q.ans] += 1;
        const expectedLetter = LETTERS[q.ans];
        if (!q.expZh.startsWith(`正确选 ${expectedLetter}`) && !q.expZh.startsWith(`正确选${expectedLetter}`)) {
          errors.push(`${meta.id}: quiz ${q.id} expZh does not open with 正确选 ${expectedLetter}`);
        }
        if (meta.id !== 'frm' && !q.trapNotesZh.startsWith('排雷：')) {
          errors.push(`${meta.id}: quiz ${q.id} trapNotesZh must open with 排雷：`);
        }
      }
      if (meta.bilingual) {
        if (!q.topicEn?.trim() || CJK_RE.test(q.topicEn)) errors.push(`${meta.id}: quiz ${q.id} bad topicEn`);
        if (!q.qEn?.trim() || CJK_RE.test(q.qEn)) errors.push(`${meta.id}: quiz ${q.id} bad qEn`);
        if (
          !Array.isArray(q.optsEn) ||
          q.optsEn.length !== 4 ||
          q.optsEn.some((o) => !o?.trim() || CJK_RE.test(o)) ||
          new Set(q.optsEn.map((o) => o.trim().toLowerCase())).size !== 4
        ) {
          errors.push(`${meta.id}: quiz ${q.id} optsEn invalid or contains CJK`);
        }
        if (!q.expEn?.trim() || CJK_RE.test(q.expEn)) errors.push(`${meta.id}: quiz ${q.id} bad expEn`);
        if (!q.trapNotesEn?.trim() || CJK_RE.test(q.trapNotesEn)) {
          errors.push(`${meta.id}: quiz ${q.id} bad trapNotesEn`);
        }
      }
    }
    const maxShare = Math.max(...ansDist) / Math.max(1, corpus.quizzes.length);
    if (meta.id !== 'frm' && maxShare > 0.42) {
      errors.push(`${meta.id}: unbalanced quiz answer distribution ${JSON.stringify(ansDist)}`);
    }

    console.log(
      `[check-courses] ${meta.id} (${meta.titleZh}): ${corpus.knowledgePoints.length} KPs (${mediaCount} w/ visual), ${corpus.flashcards.length} cards, ${corpus.quizzes.length} quizzes, ans=${JSON.stringify(ansDist)}`
    );
  }

  if (errors.length > 0) {
    console.error('[check-courses] FAILED:\n  - ' + errors.join('\n  - '));
    process.exit(1);
  }
  console.log('[check-courses] PASS — all built-in courses conform to FinDeck Web Course Format Spec.');
} finally {
  fs.rmSync(tmp, { force: true });
}
