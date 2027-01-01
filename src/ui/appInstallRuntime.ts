/**
 * Browser runtime bridge for platform environment capture and Chromium/Edge PWA
 * `beforeinstallprompt` lifecycle management.
 */

import {
  type BrowserEnvironmentInfo,
  DEFAULT_PUBLIC_WEB_URL,
  detectBrowserEnvironment,
  isNativeAppShell,
  resolvePublicShareUrl,
  type RuntimeEnvSnapshot,
} from '../core/appPlatform';

export interface BeforeInstallPromptEventLike extends Event {
  readonly platforms?: readonly string[];
  prompt(): Promise<void>;
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface CapacitorGlobalLike {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
}

export function captureRuntimeEnv(): RuntimeEnvSnapshot {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      userAgent: '',
      platform: '',
      maxTouchPoints: 0,
      protocol: 'https:',
      hostname: '',
      hasCapacitorNative: false,
      capacitorPlatform: '',
      hasTauriInternals: false,
      isDisplayModeStandalone: false,
      isNavigatorStandalone: false,
    };
  }

  const win = window as unknown as Record<string, unknown>;
  const nav = navigator as unknown as Record<string, unknown>;
  const cap = win.Capacitor as CapacitorGlobalLike | undefined;
  let hasCapacitorNative = false;
  let capacitorPlatform = '';
  try {
    hasCapacitorNative = Boolean(
      cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform()
    );
    capacitorPlatform =
      cap && typeof cap.getPlatform === 'function' ? String(cap.getPlatform() || '') : '';
  } catch {
    hasCapacitorNative = false;
    capacitorPlatform = '';
  }

  const hasTauriInternals = Boolean('__TAURI_INTERNALS__' in win || '__TAURI__' in win);
  let isDisplayModeStandalone = false;
  try {
    if (typeof window.matchMedia === 'function') {
      isDisplayModeStandalone =
        window.matchMedia('(display-mode: standalone)').matches ||
        window.matchMedia('(display-mode: window-controls-overlay)').matches;
    }
  } catch {
    isDisplayModeStandalone = false;
  }

  return {
    userAgent: String(navigator.userAgent || ''),
    platform: String(navigator.platform || ''),
    maxTouchPoints: Number(navigator.maxTouchPoints || 0),
    protocol: String(window.location?.protocol || ''),
    hostname: String(window.location?.hostname || ''),
    hasCapacitorNative,
    capacitorPlatform,
    hasTauriInternals,
    isDisplayModeStandalone,
    isNavigatorStandalone: Boolean(nav.standalone === true),
  };
}

export function isRunningInNativeAppShell(): boolean {
  return isNativeAppShell(captureRuntimeEnv());
}

export function getBrowserEnvironmentInfo(): BrowserEnvironmentInfo {
  return detectBrowserEnvironment(captureRuntimeEnv());
}

export function getPublicShareUrl(): string {
  const metaEnv =
    (typeof import.meta !== 'undefined' &&
      (import.meta as unknown as { env?: Record<string, string | undefined> }).env) ||
    {};
  if (typeof window === 'undefined') {
    return DEFAULT_PUBLIC_WEB_URL;
  }
  return resolvePublicShareUrl(
    captureRuntimeEnv(),
    {
      protocol: String(window.location?.protocol || ''),
      hostname: String(window.location?.hostname || ''),
      origin: String(window.location?.origin || ''),
      pathname: String(window.location?.pathname || '/'),
    },
    metaEnv.VITE_PUBLIC_WEB_URL
  );
}

class PwaInstallPromptBus {
  private deferredPrompt: BeforeInstallPromptEventLike | null = null;
  private listeners = new Set<() => void>();
  private installed = false;
  private bound = false;

  bindWindowEvents(): void {
    if (this.bound || typeof window === 'undefined') return;
    this.bound = true;
    window.addEventListener('beforeinstallprompt', (ev) => {
      if (isRunningInNativeAppShell()) return;
      ev.preventDefault();
      this.deferredPrompt = ev as BeforeInstallPromptEventLike;
      this.notify();
    });
    window.addEventListener('appinstalled', () => {
      this.deferredPrompt = null;
      this.installed = true;
      this.notify();
    });
  }

  canPrompt(): boolean {
    return this.deferredPrompt !== null && !isRunningInNativeAppShell();
  }

  isInstalledInSession(): boolean {
    return this.installed;
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  async triggerPrompt(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
    const ev = this.deferredPrompt;
    if (!ev) return 'unavailable';
    this.deferredPrompt = null;
    this.notify();
    try {
      await ev.prompt();
      const choice = await ev.userChoice;
      if (choice.outcome === 'accepted') {
        this.installed = true;
      }
      this.notify();
      return choice.outcome === 'accepted' ? 'accepted' : 'dismissed';
    } catch {
      return 'dismissed';
    }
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
}

export const pwaInstallPromptBus = new PwaInstallPromptBus();
