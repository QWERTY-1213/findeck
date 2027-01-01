import { describe, expect, it } from 'vitest';
import {
  DEFAULT_APP_DOWNLOAD_LINKS,
  DEFAULT_PUBLIC_WEB_URL,
  detectBrowserEnvironment,
  detectNativeAppShell,
  getAppDownloadLinks,
  isNativeAppShell,
  resolvePublicShareUrl,
  type RuntimeEnvSnapshot,
} from '../../src/core/appPlatform';

function makeEnv(overrides: Partial<RuntimeEnvSnapshot> = {}): RuntimeEnvSnapshot {
  return {
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    platform: 'Win32',
    maxTouchPoints: 0,
    protocol: 'https:',
    hostname: 'qwerty-1213.github.io',
    hasCapacitorNative: false,
    capacitorPlatform: '',
    hasTauriInternals: false,
    isDisplayModeStandalone: false,
    isNavigatorStandalone: false,
    ...overrides,
  };
}

describe('appPlatform detection & download link hygiene', () => {
  it('detects Capacitor Android, Capacitor iOS, and Tauri desktop shells cleanly', () => {
    expect(isNativeAppShell(makeEnv())).toBe(false);

    expect(
      detectNativeAppShell(
        makeEnv({ hasCapacitorNative: true, capacitorPlatform: 'android', hostname: 'localhost' })
      )
    ).toBe('capacitor-android');

    expect(
      detectNativeAppShell(
        makeEnv({ hasCapacitorNative: true, capacitorPlatform: 'ios', protocol: 'capacitor:' })
      )
    ).toBe('capacitor-ios');

    expect(detectNativeAppShell(makeEnv({ hasTauriInternals: true }))).toBe('tauri-desktop');
    expect(
      detectNativeAppShell(makeEnv({ protocol: 'http:', hostname: 'tauri.localhost' }))
    ).toBe('tauri-desktop');
  });

  it('classifies Android, iOS Safari, iPadOS desktop-UA, WeChat in-app, and Windows correctly', () => {
    const androidWeChat = detectBrowserEnvironment(
      makeEnv({
        userAgent:
          'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Mobile Safari/537.36 MicroMessenger/8.0.50',
        platform: 'Linux armv8l',
        maxTouchPoints: 5,
      })
    );
    expect(androidWeChat.detectedOs).toBe('android');
    expect(androidWeChat.recommendedTab).toBe('android');
    expect(androidWeChat.isWeChat).toBe(true);
    expect(androidWeChat.isInAppBrowser).toBe(true);
    expect(androidWeChat.isIosSafari).toBe(false);

    const iosSafari = detectBrowserEnvironment(
      makeEnv({
        userAgent:
          'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
        platform: 'iPhone',
        maxTouchPoints: 5,
      })
    );
    expect(iosSafari.detectedOs).toBe('ios');
    expect(iosSafari.recommendedTab).toBe('ios');
    expect(iosSafari.isIosSafari).toBe(true);
    expect(iosSafari.isInAppBrowser).toBe(false);

    const iosChrome = detectBrowserEnvironment(
      makeEnv({
        userAgent:
          'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.0.0 Mobile/15E148 Safari/604.1',
        platform: 'iPhone',
        maxTouchPoints: 5,
      })
    );
    expect(iosChrome.detectedOs).toBe('ios');
    expect(iosChrome.isIosSafari).toBe(false);

    const ipadDesktopUa = detectBrowserEnvironment(
      makeEnv({
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
        platform: 'MacIntel',
        maxTouchPoints: 5,
        isNavigatorStandalone: true,
      })
    );
    expect(ipadDesktopUa.detectedOs).toBe('ios');
    expect(ipadDesktopUa.recommendedTab).toBe('ios');
    expect(ipadDesktopUa.isStandalonePwa).toBe(true);

    const winEdge = detectBrowserEnvironment(makeEnv());
    expect(winEdge.detectedOs).toBe('windows');
    expect(winEdge.recommendedTab).toBe('windows');
    expect(winEdge.isStandalonePwa).toBe(false);
  });

  it('never marks native Capacitor/Tauri shells as standalone web PWA', () => {
    const tauriEnv = detectBrowserEnvironment(
      makeEnv({ hasTauriInternals: true, isDisplayModeStandalone: true })
    );
    expect(tauriEnv.nativeShell).toBe('tauri-desktop');
    expect(tauriEnv.isStandalonePwa).toBe(false);
  });

  it('never leaks localhost, Capacitor, or Tauri origins in shareable classmate URLs', () => {
    expect(
      resolvePublicShareUrl(
        makeEnv({ hasCapacitorNative: true, capacitorPlatform: 'android', hostname: 'localhost' }),
        { protocol: 'https:', hostname: 'localhost', origin: 'https://localhost', pathname: '/' }
      )
    ).toBe(DEFAULT_PUBLIC_WEB_URL);

    expect(
      resolvePublicShareUrl(
        makeEnv({ hasTauriInternals: true, protocol: 'http:', hostname: 'tauri.localhost' }),
        {
          protocol: 'http:',
          hostname: 'tauri.localhost',
          origin: 'http://tauri.localhost',
          pathname: '/',
        }
      )
    ).toBe(DEFAULT_PUBLIC_WEB_URL);

    expect(
      resolvePublicShareUrl(makeEnv({ protocol: 'http:', hostname: '127.0.0.1' }), {
        protocol: 'http:',
        hostname: '127.0.0.1',
        origin: 'http://127.0.0.1:4173',
        pathname: '/',
      })
    ).toBe(DEFAULT_PUBLIC_WEB_URL);

    expect(
      resolvePublicShareUrl(makeEnv(), {
        protocol: 'https:',
        hostname: 'study.example.org',
        origin: 'https://study.example.org',
        pathname: '/findeck/',
      })
    ).toBe('https://study.example.org/findeck/');
  });

  it('sanitizes download link overrides and points default releases page to non-404 /releases index', () => {
    const defaults = getAppDownloadLinks({});
    expect(defaults).toEqual(DEFAULT_APP_DOWNLOAD_LINKS);
    expect(defaults.releasesPageUrl).toBe('https://github.com/QWERTY-1213/findeck/releases');

    const safe = getAppDownloadLinks({
      VITE_ANDROID_APK_URL: 'https://downloads.example.org/FinDeck.apk',
      VITE_WINDOWS_SETUP_URL: 'javascript:alert(1)',
      VITE_WINDOWS_PORTABLE_URL: 'http://insecure.example.org/findeck.exe',
      VITE_RELEASES_PAGE_URL: 'https://user:pass@example.org/releases',
    });
    expect(safe.androidApkUrl).toBe('https://downloads.example.org/FinDeck.apk');
    expect(safe.windowsSetupUrl).toBe(DEFAULT_APP_DOWNLOAD_LINKS.windowsSetupUrl);
    expect(safe.windowsPortableUrl).toBe(DEFAULT_APP_DOWNLOAD_LINKS.windowsPortableUrl);
    expect(safe.releasesPageUrl).toBe(DEFAULT_APP_DOWNLOAD_LINKS.releasesPageUrl);
  });
});
