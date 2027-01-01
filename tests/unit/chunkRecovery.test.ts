// @ts-expect-error Node built-in modules for Vitest
import fs from 'node:fs';
// @ts-expect-error Node built-in modules for Vitest
import path from 'node:path';
// @ts-expect-error Node built-in modules for Vitest
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  type ChunkRecoveryLedger,
  computeScopeCachePrefix,
  decideAutoChunkRecovery,
  isDeployChunkError,
  parseRecoveryLedger,
  requireModuleExport,
  serializeRecoveryLedger,
} from '../../src/ui/chunkRecovery';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

describe('Chunk Recovery & Vite Preload Regression Guards', () => {
  it('classifies dynamic import and Vite CSS preload failures accurately without false positives on API fetches', () => {
    expect(
      isDeployChunkError(
        new TypeError(
          'Failed to fetch dynamically imported module: https://example.com/assets/NotesView-abc.js'
        )
      )
    ).toBe(true);
    expect(
      isDeployChunkError(new Error('Unable to preload CSS for ./assets/course-ChCA0ybO.css'))
    ).toBe(true);
    expect(isDeployChunkError(new TypeError('Importing a module script failed.'))).toBe(true);
    expect(
      isDeployChunkError(new TypeError('error loading dynamically imported module'))
    ).toBe(true);
    expect(
      isDeployChunkError(
        new TypeError(
          'Failed to load module script: Expected a JavaScript module script but the server responded with a MIME type of "text/html".'
        )
      )
    ).toBe(true);
    const chunkErr = new Error('missing chunk 42');
    chunkErr.name = 'ChunkLoadError';
    expect(isDeployChunkError(chunkErr)).toBe(true);

    // Generic API TypeError("Failed to fetch") or unrelated runtime TypeErrors must NOT trigger shell cache purges
    expect(isDeployChunkError(new TypeError('Failed to fetch'))).toBe(false);
    expect(
      isDeployChunkError(new TypeError("Cannot read properties of undefined (reading 'NotesView')"))
    ).toBe(false);
    expect(isDeployChunkError(new Error('Invalid course pack JSON'))).toBe(false);
    expect(isDeployChunkError(null)).toBe(false);
  });

  it('distinguishes empty/swallowed module namespaces (deploy fault) from wrong export names (code bug)', () => {
    class FakeNotesView {}
    expect(requireModuleExport({ NotesView: FakeNotesView }, 'NotesView')).toBe(FakeNotesView);

    // Swallowed preload returning undefined/null IS classified as a deploy chunk error
    for (const emptyMod of [undefined, null]) {
      let caught: unknown = null;
      try {
        requireModuleExport(emptyMod, 'NotesView');
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(Error);
      expect(isDeployChunkError(caught)).toBe(true);
      expect((caught as Error).message).toContain('NotesView');
    }

    // Object missing export or wrong type is a code/version defect — must NOT disguise as deploy error
    for (const wrongShape of [{}, { NotesView: undefined }, { NotesView: 123 }]) {
      let caught: unknown = null;
      try {
        requireModuleExport(wrongShape, 'NotesView');
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(Error);
      expect(isDeployChunkError(caught)).toBe(false);
      expect((caught as Error).message).toContain('missing or invalid');
    }
  });

  it('enforces in-flight preservation, online gating, cooldown throttling, max-attempts cap, and private-storage safety', () => {
    const deployErr = new TypeError('Failed to fetch dynamically imported module');
    let ledger: ChunkRecoveryLedger | null = null;
    const readLedger = () => ledger;
    const writeLedger = (next: ChunkRecoveryLedger) => {
      ledger = next;
      return true;
    };

    // 1. Fresh online deploy error triggers auto-recovery (#1)
    expect(
      decideAutoChunkRecovery({
        err: deployErr,
        inFlight: false,
        isOnline: true,
        nowMs: 100_000,
        readLedger,
        writeLedger,
      })
    ).toBe('recover');
    expect(ledger).toEqual({ lastTs: 100_000, count: 1, windowStartTs: 100_000 });

    // 2. Concurrent secondary error while recovery reload is in flight MUST keep recovery status
    expect(
      decideAutoChunkRecovery({
        err: new TypeError("Cannot read properties of undefined (reading 'NotesView')"),
        inFlight: true,
        isOnline: true,
        nowMs: 100_005,
        readLedger,
        writeLedger,
      })
    ).toBe('already-in-flight');

    // 3. Within 30s cooldown, skip auto-reload
    expect(
      decideAutoChunkRecovery({
        err: deployErr,
        inFlight: false,
        isOnline: true,
        nowMs: 115_000,
        readLedger,
        writeLedger,
      })
    ).toBe('skip');

    // 4. After 30s cooldown expires, allow 2nd auto-recovery within the 5-min window
    expect(
      decideAutoChunkRecovery({
        err: deployErr,
        inFlight: false,
        isOnline: true,
        nowMs: 135_000,
        readLedger,
        writeLedger,
      })
    ).toBe('recover');
    expect(ledger).toEqual({ lastTs: 135_000, count: 2, windowStartTs: 100_000 });

    // 5. Even after another 30s cooldown, 3rd attempt in the same 5-min window MUST stop (bounded cap)
    expect(
      decideAutoChunkRecovery({
        err: deployErr,
        inFlight: false,
        isOnline: true,
        nowMs: 175_000,
        readLedger,
        writeLedger,
      })
    ).toBe('skip');

    // 6. After 5-min window expires, budget resets cleanly
    expect(
      decideAutoChunkRecovery({
        err: deployErr,
        inFlight: false,
        isOnline: true,
        nowMs: 410_000,
        readLedger,
        writeLedger,
      })
    ).toBe('recover');
    expect(ledger).toEqual({ lastTs: 410_000, count: 1, windowStartTs: 410_000 });

    // 7. Offline must never auto-reload
    expect(
      decideAutoChunkRecovery({
        err: deployErr,
        inFlight: false,
        isOnline: false,
        nowMs: 900_000,
        readLedger: () => null,
        writeLedger: () => true,
      })
    ).toBe('skip');

    // 8. Restricted storage throwing on setItem must skip auto-reload (prevent infinite reload loop)
    expect(
      decideAutoChunkRecovery({
        err: deployErr,
        inFlight: false,
        isOnline: true,
        nowMs: 900_000,
        readLedger: () => null,
        writeLedger: () => {
          throw new Error('SecurityError');
        },
      })
    ).toBe('skip');

    // 9. Backward clock skew (stored timestamp in the future) must NOT permanently lock out recovery
    let skewedLedger: ChunkRecoveryLedger | null = {
      lastTs: 999_999_999,
      count: 2,
      windowStartTs: 999_999_000,
    };
    expect(
      decideAutoChunkRecovery({
        err: deployErr,
        inFlight: false,
        isOnline: true,
        nowMs: 500_000,
        readLedger: () => skewedLedger,
        writeLedger: (next) => {
          skewedLedger = next;
          return true;
        },
      })
    ).toBe('recover');
    expect(skewedLedger).toEqual({ lastTs: 500_000, count: 1, windowStartTs: 500_000 });
  });

  it('parses both JSON ledgers and legacy numeric timestamps cleanly', () => {
    const serialized = serializeRecoveryLedger({ lastTs: 2000, count: 2, windowStartTs: 1000 });
    expect(parseRecoveryLedger(serialized)).toEqual({
      lastTs: 2000,
      count: 2,
      windowStartTs: 1000,
    });
    expect(parseRecoveryLedger('1700000000000')).toEqual({
      lastTs: 1700000000000,
      count: 1,
      windowStartTs: 1700000000000,
    });
    expect(parseRecoveryLedger('{bad json')).toBeNull();
    expect(parseRecoveryLedger('')).toBeNull();
  });

  it('keeps scope cache prefix identical to vite.config.ts Service Worker FNV-1a tag', () => {
    const viteConfigPath = path.join(ROOT_DIR, 'vite.config.ts');
    const viteSrc = fs.readFileSync(viteConfigPath, 'utf8');
    expect(viteSrc).toContain('2166136261');
    expect(viteSrc).toContain('16777619');
    expect(viteSrc).toContain("'findeck-shell-' + getScopeTag() + '-'");

    expect(computeScopeCachePrefix('/findeck/')).toMatch(/^findeck-shell-[0-9a-z]+-$/);
    expect(computeScopeCachePrefix('/')).not.toBe(computeScopeCachePrefix('/findeck/'));
  });

  it('never suppresses vite:preloadError default throw (prevents import() resolving to undefined)', () => {
    const appPath = path.join(ROOT_DIR, 'src/ui/App.ts');
    const appSrc = fs.readFileSync(appPath, 'utf8');
    expect(appSrc).not.toMatch(/addEventListener\(\s*['"]vite:preloadError['"]/);
  });
});
