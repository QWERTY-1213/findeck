/**
 * Pure runtime platform, native-shell, and app-distribution classifiers for FinDeck.
 *
 * Strictly zero DOM / browser-global references so `src/core/**` preserves the
 * Mini-Program portability invariant. Browser capture & `beforeinstallprompt`
 * wiring live in `src/ui/appInstallRuntime.ts`.
 */

export type NativeAppShell = 'capacitor-android' | 'capacitor-ios' | 'tauri-desktop';

export type InstallPlatformTab = 'android' | 'ios' | 'windows';

export interface RuntimeEnvSnapshot {
  userAgent: string;
  platform: string;
  maxTouchPoints: number;
  protocol: string;
  hostname: string;
  hasCapacitorNative: boolean;
  capacitorPlatform: string;
  hasTauriInternals: boolean;
  isDisplayModeStandalone: boolean;
  isNavigatorStandalone: boolean;
}

export interface BrowserEnvironmentInfo {
  nativeShell: NativeAppShell | null;
  recommendedTab: InstallPlatformTab;
  detectedOs: 'android' | 'ios' | 'windows' | 'macos' | 'linux' | 'other';
  isStandalonePwa: boolean;
  isWeChat: boolean;
  isQQ: boolean;
  isInAppBrowser: boolean;
  isIosSafari: boolean;
}

export interface AppDownloadLinks {
  androidApkUrl: string;
  windowsSetupUrl: string;
  windowsPortableUrl: string;
  releasesPageUrl: string;
}

export interface ShareLocationSnapshot {
  protocol: string;
  hostname: string;
  origin: string;
  pathname: string;
}

export const DEFAULT_PUBLIC_WEB_URL = 'https://qwerty-1213.github.io/findeck/';

const DEFAULT_RELEASES_BASE = 'https://github.com/QWERTY-1213/findeck/releases';

export const DEFAULT_APP_DOWNLOAD_LINKS: Readonly<AppDownloadLinks> = Object.freeze({
  androidApkUrl: `${DEFAULT_RELEASES_BASE}/latest/download/FinDeck-Android.apk`,
  windowsSetupUrl: `${DEFAULT_RELEASES_BASE}/latest/download/FinDeck-Windows-Setup.exe`,
  windowsPortableUrl: `${DEFAULT_RELEASES_BASE}/latest/download/FinDeck-Windows-Portable.exe`,
  releasesPageUrl: DEFAULT_RELEASES_BASE,
});

export function detectNativeAppShell(env: RuntimeEnvSnapshot): NativeAppShell | null {
  if (env.hasCapacitorNative || env.protocol === 'capacitor:') {
    const plat = env.capacitorPlatform.toLowerCase();
    if (plat === 'ios' || /iphone|ipad|ipod/i.test(env.userAgent)) {
      return 'capacitor-ios';
    }
    return 'capacitor-android';
  }
  if (
    env.hasTauriInternals ||
    env.protocol === 'tauri:' ||
    env.hostname.toLowerCase() === 'tauri.localhost'
  ) {
    return 'tauri-desktop';
  }
  return null;
}

export function isNativeAppShell(env: RuntimeEnvSnapshot): boolean {
  return detectNativeAppShell(env) !== null;
}

export function detectBrowserEnvironment(env: RuntimeEnvSnapshot): BrowserEnvironmentInfo {
  const nativeShell = detectNativeAppShell(env);
  const ua = env.userAgent || '';
  const isWeChat = /MicroMessenger/i.test(ua);
  const isQQ = /\bQQ\/|\bMQQBrowser\b/i.test(ua);
  const isInAppBrowser = isWeChat || isQQ || /\bWeibo\b|\bDingTalk\b|\bLark\b/i.test(ua);

  const isAndroid = /Android/i.test(ua);
  const isIpadDesktopUa = /Macintosh/i.test(ua) && env.maxTouchPoints > 1;
  const isIos = !isAndroid && (/iPhone|iPad|iPod/i.test(ua) || isIpadDesktopUa);
  const isWindows = /Windows NT|Win32|Win64|WOW64/i.test(ua) || /^Win/i.test(env.platform);
  const isMac = !isIos && (/Macintosh|Mac OS X/i.test(ua) || /^Mac/i.test(env.platform));
  const isLinux = !isAndroid && (/Linux|X11/i.test(ua) || /^Linux/i.test(env.platform));

  const detectedOs: BrowserEnvironmentInfo['detectedOs'] = isAndroid
    ? 'android'
    : isIos
      ? 'ios'
      : isWindows
        ? 'windows'
        : isMac
          ? 'macos'
          : isLinux
            ? 'linux'
            : 'other';

  const recommendedTab: InstallPlatformTab =
    detectedOs === 'android'
      ? 'android'
      : detectedOs === 'ios'
        ? 'ios'
        : 'windows';

  // On iOS, Safari exposes "Safari/" without CriOS/FxiOS/EdgiOS/OPiOS or in-app WebView tokens.
  const isIosSafari =
    isIos &&
    !isInAppBrowser &&
    /Safari\//i.test(ua) &&
    !/CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo|GSA\//i.test(ua);

  const isStandalonePwa =
    !nativeShell && (env.isDisplayModeStandalone || env.isNavigatorStandalone);

  return {
    nativeShell,
    recommendedTab,
    detectedOs,
    isStandalonePwa,
    isWeChat,
    isQQ,
    isInAppBrowser,
    isIosSafari,
  };
}

function pickSafeHttpsUrl(candidate: unknown, fallback: string): string {
  if (typeof candidate !== 'string') return fallback;
  const trimmed = candidate.trim();
  if (!trimmed) return fallback;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' && !parsed.username && !parsed.password) {
      return parsed.toString();
    }
  } catch {
    // ignore malformed override
  }
  return fallback;
}

function isLoopbackOrLocalHost(hostname: string): boolean {
  const h = hostname.trim().toLowerCase();
  return (
    !h ||
    h === 'localhost' ||
    h === '127.0.0.1' ||
    h === '::1' ||
    h === '[::1]' ||
    h === '0.0.0.0' ||
    h === 'tauri.localhost' ||
    h.endsWith('.localhost') ||
    h.endsWith('.local')
  );
}

/**
 * Resolves a shareable public HTTPS URL for classmates, guaranteeing that
 * Capacitor (`https://localhost`), Tauri (`http://tauri.localhost`), or local
 * dev previews never leak unreachable loopback URLs when users click "Copy URL".
 */
export function resolvePublicShareUrl(
  env: RuntimeEnvSnapshot,
  loc: ShareLocationSnapshot,
  overridePublicUrl?: string
): string {
  const fallback = pickSafeHttpsUrl(overridePublicUrl, DEFAULT_PUBLIC_WEB_URL);
  if (isNativeAppShell(env)) {
    return fallback;
  }
  if (loc.protocol !== 'https:' || isLoopbackOrLocalHost(loc.hostname)) {
    return fallback;
  }
  const cleanPath = loc.pathname && loc.pathname.startsWith('/') ? loc.pathname : '/';
  return pickSafeHttpsUrl(`${loc.origin}${cleanPath}`, fallback);
}

export function getAppDownloadLinks(
  overrides?: Partial<
    Record<
      | 'VITE_ANDROID_APK_URL'
      | 'VITE_WINDOWS_SETUP_URL'
      | 'VITE_WINDOWS_PORTABLE_URL'
      | 'VITE_RELEASES_PAGE_URL',
      string
    >
  >
): AppDownloadLinks {
  const metaEnv =
    overrides ??
    ((typeof import.meta !== 'undefined' &&
      (import.meta as unknown as { env?: Record<string, string | undefined> }).env) ||
      {});

  return {
    androidApkUrl: pickSafeHttpsUrl(
      metaEnv.VITE_ANDROID_APK_URL,
      DEFAULT_APP_DOWNLOAD_LINKS.androidApkUrl
    ),
    windowsSetupUrl: pickSafeHttpsUrl(
      metaEnv.VITE_WINDOWS_SETUP_URL,
      DEFAULT_APP_DOWNLOAD_LINKS.windowsSetupUrl
    ),
    windowsPortableUrl: pickSafeHttpsUrl(
      metaEnv.VITE_WINDOWS_PORTABLE_URL,
      DEFAULT_APP_DOWNLOAD_LINKS.windowsPortableUrl
    ),
    releasesPageUrl: pickSafeHttpsUrl(
      metaEnv.VITE_RELEASES_PAGE_URL,
      DEFAULT_APP_DOWNLOAD_LINKS.releasesPageUrl
    ),
  };
}
