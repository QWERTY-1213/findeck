/**
 * Browser/WebView runtime controller for automatic native-app update checks.
 *
 * Strictly active ONLY inside Capacitor Android / iOS and Tauri Windows shells.
 * Normal web / PWA sessions never issue GitHub Releases API requests.
 */

import { detectNativeAppShell, type NativeAppShell } from '../core/appPlatform';
import {
  type AppUpdateCheckCache,
  type AppUpdateInfo,
  CACHE_SCHEMA_VERSION,
  computeRateLimitBackoffMs,
  DEFAULT_UPDATE_CHECK_TTL_MS,
  evaluateGitHubLatestRelease,
  getCurrentAppVersion,
  isDismissedVersionStale,
  isUpdateDismissed,
  parseCachedUpdate,
  resolveReleasesApiConfig,
  resolveUpdateInfoFromCache,
  serializeCachedUpdate,
  shouldRunUpdateCheck,
} from '../core/appUpdate';
import { captureRuntimeEnv } from './appInstallRuntime';

const UPDATE_CACHE_STORAGE_KEY = 'findeck_app_update_cache_v1';
const UPDATE_DISMISSED_STORAGE_KEY = 'findeck_app_update_dismissed_v1';
const FETCH_TIMEOUT_MS = 6000;

export type ManualCheckStatus = 'idle' | 'checking' | 'up-to-date' | 'offline' | 'error';

export interface AppUpdateStateSnapshot {
  nativeShell: NativeAppShell | null;
  currentVersion: string;
  availableUpdate: AppUpdateInfo | null;
  manualStatus: ManualCheckStatus;
}

function safeReadStorage(key: string): string | null {
  try {
    return typeof window !== 'undefined' && window.localStorage
      ? window.localStorage.getItem(key)
      : null;
  } catch {
    return null;
  }
}

function safeWriteStorage(key: string, value: string): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, value);
    }
  } catch {
    // ignore private-mode or quota errors
  }
}

function safeRemoveStorage(key: string): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // ignore storage errors
  }
}

export class AppUpdateController {
  private availableUpdate: AppUpdateInfo | null = null;
  private manualStatus: ManualCheckStatus = 'idle';
  private inFlight: Promise<void> | null = null;
  private inFlightManual = false;
  private requestSeq = 0;
  private dismissEpoch = 0;
  private startupScheduled = false;
  private listeners = new Set<() => void>();

  getSnapshot(): AppUpdateStateSnapshot {
    const nativeShell = detectNativeAppShell(captureRuntimeEnv());
    return {
      nativeShell,
      currentVersion: getCurrentAppVersion(),
      availableUpdate: nativeShell ? this.availableUpdate : null,
      manualStatus: nativeShell ? this.manualStatus : 'idle',
    };
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private notify(): void {
    for (const fn of this.listeners) {
      try {
        fn();
      } catch {
        // ignore listener failure
      }
    }
  }

  scheduleStartupCheck(): void {
    if (this.startupScheduled || typeof window === 'undefined') return;
    const nativeShell = detectNativeAppShell(captureRuntimeEnv());
    if (!nativeShell) return;
    this.startupScheduled = true;

    const currentVersion = getCurrentAppVersion();
    const { repoSlug } = resolveReleasesApiConfig();
    const cached = parseCachedUpdate(
      safeReadStorage(UPDATE_CACHE_STORAGE_KEY),
      nativeShell,
      repoSlug
    );
    let dismissed = safeReadStorage(UPDATE_DISMISSED_STORAGE_KEY);

    // Clear invalid or already-upgraded dismissals (e.g. dismissed 3.2.2, now on 3.2.3)
    if (dismissed && isDismissedVersionStale(dismissed, currentVersion)) {
      safeRemoveStorage(UPDATE_DISMISSED_STORAGE_KEY);
      dismissed = null;
    }

    const fromCache = resolveUpdateInfoFromCache(cached, currentVersion, dismissed);
    if (fromCache) {
      this.availableUpdate = fromCache;
      this.notify();
    }

    if (!shouldRunUpdateCheck(cached, Date.now(), false)) {
      return;
    }

    const kickOff = () => {
      const run = () => {
        void this.performCheck(false);
      };
      if (typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(run, { timeout: 5000 });
      } else {
        window.setTimeout(run, 3000);
      }
    };

    if (document.readyState === 'complete') {
      kickOff();
    } else {
      window.addEventListener('load', kickOff, { once: true });
    }
  }

  checkNow(): Promise<void> {
    return this.performCheck(true);
  }

  dismissCurrentUpdate(): void {
    this.dismissEpoch += 1;
    if (this.availableUpdate) {
      safeWriteStorage(UPDATE_DISMISSED_STORAGE_KEY, this.availableUpdate.latestVersion);
      this.availableUpdate = null;
    }
    this.manualStatus = 'idle';
    this.notify();
  }

  dismissManualStatus(): void {
    if (this.manualStatus === 'idle') return;
    this.manualStatus = 'idle';
    this.notify();
  }

  private performCheck(manual: boolean): Promise<void> {
    const nativeShell = detectNativeAppShell(captureRuntimeEnv());
    if (!nativeShell) return Promise.resolve();

    // If a manual check is requested while an earlier background check is in flight,
    // promote it so the user still gets explicit manual feedback without duplicating requests.
    if (this.inFlight) {
      if (manual && !this.inFlightManual) {
        this.inFlightManual = true;
        this.manualStatus = 'checking';
        this.notify();
      }
      return this.inFlight;
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      if (manual) {
        this.manualStatus = 'offline';
        this.notify();
      }
      return Promise.resolve();
    }

    this.inFlightManual = manual;
    const seq = ++this.requestSeq;
    const startDismissEpoch = this.dismissEpoch;

    if (manual) {
      this.manualStatus = 'checking';
      this.notify();
    }

    const currentVersion = getCurrentAppVersion();
    const { apiUrl, repoSlug } = resolveReleasesApiConfig();

    const task = (async () => {
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer =
        ctrl !== null
          ? window.setTimeout(() => {
              ctrl.abort();
            }, FETCH_TIMEOUT_MS)
          : null;
      try {
        // Keep headers CORS-safelisted (`Accept` only, zero credentials) so GitHub API
        // responds without preflight OPTIONS from Capacitor (`https://localhost`) and Tauri.
        const resp = await fetch(apiUrl, {
          method: 'GET',
          headers: { Accept: 'application/vnd.github+json' },
          cache: 'no-store',
          credentials: 'omit',
          signal: ctrl?.signal,
        });

        const isManualNow = this.inFlightManual;
        if (seq !== this.requestSeq) return;

        if (resp.status === 403 || resp.status === 429) {
          const now = Date.now();
          const backoffMs = computeRateLimitBackoffMs(
            resp.headers?.get?.('retry-after'),
            now
          );
          const existing = parseCachedUpdate(
            safeReadStorage(UPDATE_CACHE_STORAGE_KEY),
            nativeShell,
            repoSlug
          );
          const nextCache: AppUpdateCheckCache = existing
            ? { ...existing, nextCheckAt: now + backoffMs }
            : {
                schemaVersion: CACHE_SCHEMA_VERSION,
                nativeShell,
                repoSlug,
                checkedAt: now,
                nextCheckAt: now + backoffMs,
                latestVersion: null,
                releaseTag: null,
                downloadUrl: null,
                releasePageUrl: null,
                assetName: null,
                secondaryDownloadUrl: null,
                secondaryAssetName: null,
                publishedAt: null,
              };
          safeWriteStorage(UPDATE_CACHE_STORAGE_KEY, serializeCachedUpdate(nextCache));
          if (isManualNow) {
            this.manualStatus = 'error';
            this.notify();
          }
          return;
        }

        if (!resp.ok) {
          if (isManualNow) {
            this.manualStatus = 'error';
            this.notify();
          }
          return;
        }

        const payload: unknown = await resp.json();
        const isManualAfterParse = this.inFlightManual;
        if (seq !== this.requestSeq) return;

        const checkedAt = Date.now();
        const evaluation = evaluateGitHubLatestRelease(payload, {
          currentVersion,
          nativeShell,
          repoSlug,
          checkedAt,
        });

        // Malformed / captive-portal / draft JSON: never poison the 6-hour cache or claim up-to-date.
        if (evaluation.kind === 'invalid') {
          if (isManualAfterParse) {
            this.manualStatus = 'error';
            this.notify();
          }
          return;
        }

        const update = evaluation.kind === 'update-available' ? evaluation.update : null;

        const nextCache: AppUpdateCheckCache = update
          ? {
              schemaVersion: CACHE_SCHEMA_VERSION,
              nativeShell,
              repoSlug,
              checkedAt,
              nextCheckAt: checkedAt + DEFAULT_UPDATE_CHECK_TTL_MS,
              latestVersion: update.latestVersion,
              releaseTag: update.releaseTag,
              downloadUrl: update.downloadUrl,
              releasePageUrl: update.releasePageUrl,
              assetName: update.assetName,
              secondaryDownloadUrl: update.secondaryDownloadUrl,
              secondaryAssetName: update.secondaryAssetName,
              publishedAt: update.publishedAt,
            }
          : {
              schemaVersion: CACHE_SCHEMA_VERSION,
              nativeShell,
              repoSlug,
              checkedAt,
              nextCheckAt: checkedAt + DEFAULT_UPDATE_CHECK_TTL_MS,
              latestVersion: null,
              releaseTag: null,
              downloadUrl: null,
              releasePageUrl: null,
              assetName: null,
              secondaryDownloadUrl: null,
              secondaryAssetName: null,
              publishedAt: null,
            };
        safeWriteStorage(UPDATE_CACHE_STORAGE_KEY, serializeCachedUpdate(nextCache));

        if (update) {
          const dismissed = safeReadStorage(UPDATE_DISMISSED_STORAGE_KEY);
          if (isManualAfterParse) {
            // Explicit manual check overrides prior dismissal so user can download anytime
            safeRemoveStorage(UPDATE_DISMISSED_STORAGE_KEY);
            this.availableUpdate = update;
            this.manualStatus = 'idle';
            this.notify();
          } else if (
            this.dismissEpoch === startDismissEpoch &&
            !isUpdateDismissed(dismissed, update.latestVersion)
          ) {
            this.availableUpdate = update;
            this.notify();
          }
        } else {
          this.availableUpdate = null;
          this.manualStatus = isManualAfterParse ? 'up-to-date' : 'idle';
          this.notify();
        }
      } catch {
        if (this.inFlightManual && seq === this.requestSeq) {
          this.manualStatus =
            typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'error';
          this.notify();
        }
      } finally {
        if (timer !== null) {
          window.clearTimeout(timer);
        }
        this.inFlight = null;
        this.inFlightManual = false;
      }
    })();

    this.inFlight = task;
    return task;
  }
}

export const appUpdateController = new AppUpdateController();
