import { describe, expect, it } from 'vitest';
import {
  CACHE_SCHEMA_VERSION,
  compareSemver,
  computeRateLimitBackoffMs,
  DEFAULT_GITHUB_REPO_SLUG,
  DEFAULT_RELEASES_API_URL,
  DEFAULT_UPDATE_CHECK_TTL_MS,
  evaluateGitHubLatestRelease,
  getCurrentAppVersion,
  isDismissedVersionStale,
  isNewerVersion,
  isTrustedGitHubReleaseUrl,
  isUpdateDismissed,
  normalizeCurrentVersion,
  normalizeStableSemver,
  parseCachedUpdate,
  parseGitHubLatestRelease,
  parseStableSemver,
  RATE_LIMIT_DEFAULT_BACKOFF_MS,
  RATE_LIMIT_MAX_BACKOFF_MS,
  RATE_LIMIT_MIN_BACKOFF_MS,
  resolveReleasesApiConfig,
  resolveUpdateInfoFromCache,
  serializeCachedUpdate,
  shouldRunUpdateCheck,
} from '../../src/core/appUpdate';

describe('appUpdate semver parsing, comparison & security gates', () => {
  it('injects a valid current app version at build/test time and preserves prerelease builds', () => {
    expect(parseStableSemver(getCurrentAppVersion())).not.toBeNull();
    expect(normalizeCurrentVersion('v3.2.2-rc.1')).toBe('3.2.2-rc.1');
    expect(normalizeCurrentVersion('3.2.2+build.9')).toBe('3.2.2');
    expect(normalizeCurrentVersion('01.2.3')).toBeNull();
    expect(normalizeCurrentVersion('1000000.0.0')).toBeNull();
  });

  it('compares strict numeric semver tuples (3.2.10 > 3.2.2), rejects leading zeros and prerelease candidates', () => {
    expect(parseStableSemver('v3.2.1')).toEqual([3, 2, 1]);
    expect(normalizeStableSemver('V3.2.10')).toBe('3.2.10');
    expect(parseStableSemver('v3.2.2-beta.1')).toBeNull();
    expect(parseStableSemver('01.2.3')).toBeNull();
    expect(parseStableSemver('9999999.0.0')).toBeNull();
    expect(parseStableSemver('invalid')).toBeNull();

    expect(compareSemver('3.2.2', '3.2.10')).toBe(-1);
    expect(compareSemver('3.2.10', '3.2.2')).toBe(1);
    expect(compareSemver('v3.2.1', '3.2.1')).toBe(0);

    expect(isNewerVersion('3.2.1', '3.2.2')).toBe(true);
    expect(isNewerVersion('3.2.2', '3.2.10')).toBe(true);
    expect(isNewerVersion('3.2.2', '3.2.2')).toBe(false);
    expect(isNewerVersion('3.2.3', '3.2.2')).toBe(false);
    expect(isNewerVersion('3.2.1', '3.2.2-rc.1')).toBe(false);
    expect(isNewerVersion('3.2.2-beta.1', '3.2.2')).toBe(true);
    expect(isNewerVersion('0.0.0', '3.2.2')).toBe(false);
  });

  it('resolves platform-specific trusted assets for Android APK, Windows dual Setup+Portable, and iOS fallback', () => {
    const payload = {
      tag_name: 'v3.2.3',
      draft: false,
      prerelease: false,
      published_at: '2027-01-02T01:30:00Z',
      html_url: 'https://github.com/QWERTY-1213/findeck/releases/tag/v3.2.3',
      assets: [
        {
          name: 'FinDeck-Android.apk',
          browser_download_url:
            'https://github.com/QWERTY-1213/findeck/releases/download/v3.2.3/FinDeck-Android.apk',
        },
        {
          name: 'FinDeck-Windows-Setup.exe',
          browser_download_url:
            'https://github.com/QWERTY-1213/findeck/releases/download/v3.2.3/FinDeck-Windows-Setup.exe',
        },
        {
          name: 'FinDeck-Windows-Portable.exe',
          browser_download_url:
            'https://github.com/QWERTY-1213/findeck/releases/download/v3.2.3/FinDeck-Windows-Portable.exe',
        },
      ],
    };

    const android = parseGitHubLatestRelease(payload, {
      currentVersion: '3.2.2',
      nativeShell: 'capacitor-android',
      checkedAt: 1700000000000,
    });
    expect(android).toEqual({
      currentVersion: '3.2.2',
      latestVersion: '3.2.3',
      releaseTag: 'v3.2.3',
      downloadUrl:
        'https://github.com/QWERTY-1213/findeck/releases/download/v3.2.3/FinDeck-Android.apk',
      releasePageUrl: 'https://github.com/QWERTY-1213/findeck/releases/tag/v3.2.3',
      assetName: 'FinDeck-Android.apk',
      secondaryDownloadUrl: null,
      secondaryAssetName: null,
      publishedAt: '2027-01-02T01:30:00Z',
      checkedAt: 1700000000000,
    });

    const windows = parseGitHubLatestRelease(payload, {
      currentVersion: '3.2.2',
      nativeShell: 'tauri-desktop',
      checkedAt: 1700000000000,
    });
    expect(windows?.assetName).toBe('FinDeck-Windows-Setup.exe');
    expect(windows?.secondaryAssetName).toBe('FinDeck-Windows-Portable.exe');
    expect(windows?.secondaryDownloadUrl).toBe(
      'https://github.com/QWERTY-1213/findeck/releases/download/v3.2.3/FinDeck-Windows-Portable.exe'
    );

    const ios = parseGitHubLatestRelease(payload, {
      currentVersion: '3.2.2',
      nativeShell: 'capacitor-ios',
      checkedAt: 1700000000000,
    });
    expect(ios?.assetName).toBeNull();
    expect(ios?.downloadUrl).toBe('https://github.com/QWERTY-1213/findeck/releases/tag/v3.2.3');
  });

  it('preserves exact non-v tag_name for fallback URLs and distinguishes up-to-date from captive-portal JSON', () => {
    const bareTag = parseGitHubLatestRelease(
      { tag_name: '3.2.3', draft: false, prerelease: false, assets: [] },
      { currentVersion: '3.2.2', nativeShell: 'capacitor-android' }
    );
    expect(bareTag?.releaseTag).toBe('3.2.3');
    expect(bareTag?.releasePageUrl).toBe('https://github.com/QWERTY-1213/findeck/releases/tag/3.2.3');

    const captivePortal = evaluateGitHubLatestRelease(
      { message: 'Campus WiFi login required' },
      { currentVersion: '3.2.2', nativeShell: 'capacitor-android' }
    );
    expect(captivePortal.kind).toBe('invalid');

    const draftEval = evaluateGitHubLatestRelease(
      { tag_name: 'v3.2.3', draft: true },
      { currentVersion: '3.2.2', nativeShell: 'capacitor-android' }
    );
    expect(draftEval.kind).toBe('invalid');

    const prereleaseEval = evaluateGitHubLatestRelease(
      { tag_name: 'v3.2.3', prerelease: true },
      { currentVersion: '3.2.2', nativeShell: 'capacitor-android' }
    );
    expect(prereleaseEval.kind).toBe('invalid');

    const upToDate = evaluateGitHubLatestRelease(
      { tag_name: 'v3.2.2', draft: false, prerelease: false },
      { currentVersion: '3.2.2', nativeShell: 'capacitor-android', checkedAt: 123 }
    );
    expect(upToDate).toEqual({ kind: 'up-to-date', latestVersion: '3.2.2', checkedAt: 123 });
  });

  it('blocks spoofed, non-HTTPS, custom-port, credentialed, traversal, or cross-repo URLs', () => {
    expect(isTrustedGitHubReleaseUrl('https://evil.example/FinDeck-Android.apk')).toBeNull();
    expect(
      isTrustedGitHubReleaseUrl(
        'http://github.com/QWERTY-1213/findeck/releases/download/v3.2.3/FinDeck-Android.apk'
      )
    ).toBeNull();
    expect(
      isTrustedGitHubReleaseUrl(
        'https://github.com:8443/QWERTY-1213/findeck/releases/tag/v3.2.3'
      )
    ).toBeNull();
    expect(
      isTrustedGitHubReleaseUrl(
        'https://github.com/other-user/findeck/releases/download/v3.2.3/FinDeck-Android.apk'
      )
    ).toBeNull();
    expect(isTrustedGitHubReleaseUrl('javascript:alert(1)')).toBeNull();
    const credentialedUrl = `https://${'user'}:${'pass'}@${'github.com'}/QWERTY-1213/findeck/releases/tag/v3.2.3`;
    expect(isTrustedGitHubReleaseUrl(credentialedUrl)).toBeNull();
    expect(
      isTrustedGitHubReleaseUrl(
        'https://github.com/QWERTY-1213/findeck/releases/%2e%2e/other/evil.apk'
      )
    ).toBeNull();
    expect(
      isTrustedGitHubReleaseUrl(
        'https://github.com/QWERTY-1213/findeck/releases/tag/v3.2.3',
        '../evil'
      )
    ).toBeNull();

    const hostilePayload = {
      tag_name: 'v3.2.3',
      draft: false,
      prerelease: false,
      html_url: 'https://phishing.example/releases/v3.2.3',
      assets: [
        {
          name: 'FinDeck-Android.apk',
          browser_download_url:
            'https://github.com/QWERTY-1213/findeck/releases/tag/v3.2.3?q=/QWERTY-1213/findeck/releases/download/',
        },
      ],
    };
    const sanitized = parseGitHubLatestRelease(hostilePayload, {
      currentVersion: '3.2.2',
      nativeShell: 'capacitor-android',
    });
    expect(sanitized?.releasePageUrl).toBe(
      'https://github.com/QWERTY-1213/findeck/releases/tag/v3.2.3'
    );
    expect(sanitized?.downloadUrl).toBe(
      'https://github.com/QWERTY-1213/findeck/releases/tag/v3.2.3'
    );
    expect(sanitized?.assetName).toBeNull();
  });

  it('sanitizes custom VITE_RELEASES_API_URL overrides and rejects dot repo segments', () => {
    expect(resolveReleasesApiConfig({})).toEqual({
      apiUrl: DEFAULT_RELEASES_API_URL,
      repoSlug: DEFAULT_GITHUB_REPO_SLUG,
    });
    expect(
      resolveReleasesApiConfig({
        VITE_RELEASES_API_URL: 'https://api.github.com/repos/org-x/findeck-fork/releases/latest',
      })
    ).toEqual({
      apiUrl: 'https://api.github.com/repos/org-x/findeck-fork/releases/latest',
      repoSlug: 'org-x/findeck-fork',
    });
    expect(
      resolveReleasesApiConfig({
        VITE_RELEASES_API_URL: 'https://api.github.com/repos/../findeck/releases/latest',
      })
    ).toEqual({
      apiUrl: DEFAULT_RELEASES_API_URL,
      repoSlug: DEFAULT_GITHUB_REPO_SLUG,
    });
  });

  it('binds cache to platform+repo, separates nextCheckAt, clamps Retry-After, and cleans stale dismissals', () => {
    const now = 1_700_000_000_000;
    const cache = {
      schemaVersion: CACHE_SCHEMA_VERSION,
      nativeShell: 'capacitor-android' as const,
      repoSlug: DEFAULT_GITHUB_REPO_SLUG,
      checkedAt: now - 1000,
      nextCheckAt: now - 1000 + DEFAULT_UPDATE_CHECK_TTL_MS,
      latestVersion: '3.2.3',
      releaseTag: 'v3.2.3',
      downloadUrl:
        'https://github.com/QWERTY-1213/findeck/releases/download/v3.2.3/FinDeck-Android.apk',
      releasePageUrl: 'https://github.com/QWERTY-1213/findeck/releases/tag/v3.2.3',
      assetName: 'FinDeck-Android.apk',
      secondaryDownloadUrl: null,
      secondaryAssetName: null,
      publishedAt: '2027-01-02T01:30:00Z',
    };

    expect(shouldRunUpdateCheck(cache, now, false)).toBe(false);
    expect(shouldRunUpdateCheck(cache, now, true)).toBe(true);
    expect(shouldRunUpdateCheck(cache, cache.nextCheckAt, false)).toBe(true);
    // Clock jump backward beyond TTL recovers cleanly
    expect(shouldRunUpdateCheck(cache, now - DEFAULT_UPDATE_CHECK_TTL_MS - 5000, false)).toBe(true);

    expect(computeRateLimitBackoffMs(null, now)).toBe(RATE_LIMIT_DEFAULT_BACKOFF_MS);
    expect(computeRateLimitBackoffMs('60', now)).toBe(RATE_LIMIT_MIN_BACKOFF_MS);
    expect(computeRateLimitBackoffMs('999999', now)).toBe(RATE_LIMIT_MAX_BACKOFF_MS);

    const raw = serializeCachedUpdate(cache);
    expect(parseCachedUpdate(raw, 'capacitor-android', DEFAULT_GITHUB_REPO_SLUG)).toEqual(cache);
    // Reject cross-platform and cross-repo cache entries
    expect(parseCachedUpdate(raw, 'tauri-desktop', DEFAULT_GITHUB_REPO_SLUG)).toBeNull();
    expect(parseCachedUpdate(raw, 'capacitor-android', 'other/repo')).toBeNull();

    // Cross-version stale dismissal cleanup
    expect(isDismissedVersionStale('3.2.2', '3.2.3')).toBe(true);
    expect(isDismissedVersionStale('3.2.2', '3.2.2')).toBe(true);
    expect(isDismissedVersionStale('3.2.2', '3.2.2-rc.1')).toBe(false);
    expect(isDismissedVersionStale('3.2.3', '3.2.2')).toBe(false);
    expect(isDismissedVersionStale('corrupt', '3.2.2')).toBe(true);

    const roundTripped = parseCachedUpdate(raw, 'capacitor-android', DEFAULT_GITHUB_REPO_SLUG);
    expect(resolveUpdateInfoFromCache(roundTripped, '3.2.2', null)?.latestVersion).toBe('3.2.3');
    expect(isUpdateDismissed('3.2.3', '3.2.3')).toBe(true);
    expect(resolveUpdateInfoFromCache(roundTripped, '3.2.2', '3.2.3')).toBeNull();
    expect(resolveUpdateInfoFromCache(roundTripped, '3.2.3', null)).toBeNull();
  });
});

describe('AppUpdateController native-shell runtime lifecycle & race conditions', () => {
  function setupMockBrowserEnv(options: {
    shell?: 'web' | 'android' | 'windows';
    onLine?: boolean;
    fetchMock: typeof fetch;
  }) {
    const shell = options.shell ?? 'web';
    const store = new Map<string, string>();
    const localStorageMock = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, String(v));
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    };
    const scheduledCallbacks: Array<() => void> = [];
    const mockWin: Record<string, unknown> = {
      localStorage: localStorageMock,
      location: {
        protocol: shell === 'windows' ? 'http:' : 'https:',
        hostname: shell === 'windows' ? 'tauri.localhost' : 'localhost',
        origin: shell === 'windows' ? 'http://tauri.localhost' : 'https://localhost',
        pathname: '/',
      },
      setTimeout: (fn: () => void, ms?: number) => {
        if (ms === 3000) {
          scheduledCallbacks.push(fn);
          return 1;
        }
        return globalThis.setTimeout(fn, ms);
      },
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
      addEventListener: () => undefined,
      matchMedia: () => ({ matches: false }),
    };
    if (shell === 'android') {
      mockWin.Capacitor = {
        isNativePlatform: () => true,
        getPlatform: () => 'android',
      };
    } else if (shell === 'windows') {
      mockWin.__TAURI_INTERNALS__ = {};
    }
    const mockDoc = { readyState: 'complete' };
    const mockNav = {
      userAgent:
        shell === 'android'
          ? 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36'
          : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0',
      platform: shell === 'android' ? 'Linux armv8l' : 'Win32',
      maxTouchPoints: shell === 'android' ? 5 : 0,
      onLine: options.onLine ?? true,
    };

    const prevWin = (globalThis as Record<string, unknown>).window;
    const prevDoc = (globalThis as Record<string, unknown>).document;
    const prevNav = (globalThis as Record<string, unknown>).navigator;
    const prevFetch = globalThis.fetch;

    Object.defineProperty(globalThis, 'window', { value: mockWin, configurable: true, writable: true });
    Object.defineProperty(globalThis, 'document', { value: mockDoc, configurable: true, writable: true });
    Object.defineProperty(globalThis, 'navigator', { value: mockNav, configurable: true, writable: true });
    globalThis.fetch = options.fetchMock;

    return {
      store,
      flushIdle: () => {
        while (scheduledCallbacks.length > 0) {
          scheduledCallbacks.shift()?.();
        }
      },
      restore: () => {
        if (prevWin === undefined) delete (globalThis as Record<string, unknown>).window;
        else Object.defineProperty(globalThis, 'window', { value: prevWin, configurable: true, writable: true });
        if (prevDoc === undefined) delete (globalThis as Record<string, unknown>).document;
        else Object.defineProperty(globalThis, 'document', { value: prevDoc, configurable: true, writable: true });
        if (prevNav === undefined) delete (globalThis as Record<string, unknown>).navigator;
        else Object.defineProperty(globalThis, 'navigator', { value: prevNav, configurable: true, writable: true });
        globalThis.fetch = prevFetch;
      },
    };
  }

  it('never issues network fetches in normal browser / PWA sessions', async () => {
    let fetchCalls = 0;
    const env = setupMockBrowserEnv({
      shell: 'web',
      fetchMock: (async () => {
        fetchCalls += 1;
        return new Response('{}', { status: 200 });
      }) as typeof fetch,
    });
    try {
      const { AppUpdateController } = await import('../../src/ui/appUpdateRuntime');
      const ctrl = new AppUpdateController();
      ctrl.scheduleStartupCheck();
      env.flushIdle();
      await ctrl.checkNow();
      expect(fetchCalls).toBe(0);
      expect(ctrl.getSnapshot().nativeShell).toBeNull();
    } finally {
      env.restore();
    }
  });

  it('detects Windows dual assets inside Tauri shell and cleans stale dismissals on startup', async () => {
    const env = setupMockBrowserEnv({
      shell: 'windows',
      fetchMock: (async () =>
        new Response(
          JSON.stringify({
            tag_name: 'v9.9.9',
            draft: false,
            prerelease: false,
            html_url: 'https://github.com/QWERTY-1213/findeck/releases/tag/v9.9.9',
            assets: [
              {
                name: 'FinDeck-Windows-Setup.exe',
                browser_download_url:
                  'https://github.com/QWERTY-1213/findeck/releases/download/v9.9.9/FinDeck-Windows-Setup.exe',
              },
              {
                name: 'FinDeck-Windows-Portable.exe',
                browser_download_url:
                  'https://github.com/QWERTY-1213/findeck/releases/download/v9.9.9/FinDeck-Windows-Portable.exe',
              },
            ],
          }),
          { status: 200 }
        )) as typeof fetch,
    });
    try {
      env.store.set('findeck_app_update_dismissed_v1', '3.0.0');
      const { AppUpdateController } = await import('../../src/ui/appUpdateRuntime');
      const ctrl = new AppUpdateController();
      ctrl.scheduleStartupCheck();
      // Stale dismissal for 3.0.0 is removed automatically on 3.2.x
      expect(env.store.has('findeck_app_update_dismissed_v1')).toBe(false);
      await ctrl.checkNow();
      const snap = ctrl.getSnapshot();
      expect(snap.nativeShell).toBe('tauri-desktop');
      expect(snap.availableUpdate?.assetName).toBe('FinDeck-Windows-Setup.exe');
      expect(snap.availableUpdate?.secondaryAssetName).toBe('FinDeck-Windows-Portable.exe');
    } finally {
      env.restore();
    }
  });

  it('promotes in-flight startup check when manual checkNow() joins, and blocks dismiss race resurrection', async () => {
    let resolveFetch!: (res: Response) => void;
    let fetchCalls = 0;
    const env = setupMockBrowserEnv({
      shell: 'android',
      fetchMock: (() => {
        fetchCalls += 1;
        return new Promise<Response>((res) => {
          resolveFetch = res;
        });
      }) as typeof fetch,
    });
    try {
      const { AppUpdateController } = await import('../../src/ui/appUpdateRuntime');
      // Case A: User clicks dismiss while background startup check is still in flight
      const ctrlA = new AppUpdateController();
      ctrlA.scheduleStartupCheck();
      env.flushIdle();
      expect(fetchCalls).toBe(1);
      ctrlA.dismissCurrentUpdate();
      resolveFetch(
        new Response(
          JSON.stringify({
            tag_name: 'v9.9.9',
            draft: false,
            prerelease: false,
            assets: [],
          }),
          { status: 200 }
        )
      );
      await new Promise((r) => setTimeout(r, 10));
      expect(ctrlA.getSnapshot().availableUpdate).toBeNull();

      // Case B: User clicks manual checkNow() while startup check is in flight -> gets explicit up-to-date feedback
      env.store.clear();
      const ctrlB = new AppUpdateController();
      ctrlB.scheduleStartupCheck();
      env.flushIdle();
      expect(fetchCalls).toBe(2);
      const manualPromise = ctrlB.checkNow();
      expect(ctrlB.getSnapshot().manualStatus).toBe('checking');
      expect(fetchCalls).toBe(2); // Single-flight deduped
      resolveFetch(
        new Response(
          JSON.stringify({
            tag_name: 'v3.2.0',
            draft: false,
            prerelease: false,
            assets: [],
          }),
          { status: 200 }
        )
      );
      await manualPromise;
      expect(ctrlB.getSnapshot().manualStatus).toBe('up-to-date');
    } finally {
      env.restore();
    }
  });

  it('rejects captive-portal 200 OK JSON without poisoning cache, and handles offline/403 Retry-After cleanly', async () => {
    const portalEnv = setupMockBrowserEnv({
      shell: 'android',
      fetchMock: (async () =>
        new Response(JSON.stringify({ message: 'Login portal' }), { status: 200 })) as typeof fetch,
    });
    try {
      const { AppUpdateController } = await import('../../src/ui/appUpdateRuntime');
      const ctrl = new AppUpdateController();
      await ctrl.checkNow();
      expect(ctrl.getSnapshot().manualStatus).toBe('error');
      expect(portalEnv.store.has('findeck_app_update_cache_v1')).toBe(false);
    } finally {
      portalEnv.restore();
    }

    const rateLimitEnv = setupMockBrowserEnv({
      shell: 'android',
      fetchMock: (async () =>
        new Response('rate limited', { status: 403, headers: { 'Retry-After': '3600' } })) as typeof fetch,
    });
    try {
      const { AppUpdateController } = await import('../../src/ui/appUpdateRuntime');
      const ctrl = new AppUpdateController();
      await ctrl.checkNow();
      expect(ctrl.getSnapshot().manualStatus).toBe('error');
      const saved = parseCachedUpdate(
        rateLimitEnv.store.get('findeck_app_update_cache_v1'),
        'capacitor-android',
        DEFAULT_GITHUB_REPO_SLUG
      );
      expect(saved).not.toBeNull();
      expect(saved!.nextCheckAt - saved!.checkedAt).toBeGreaterThanOrEqual(3_590_000);
      expect(saved!.nextCheckAt - saved!.checkedAt).toBeLessThanOrEqual(3_610_000);
    } finally {
      rateLimitEnv.restore();
    }
  });
});
