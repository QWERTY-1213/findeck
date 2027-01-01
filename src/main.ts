import './styles/tokens.css';
import './styles/layout.css';
import './styles/shell-hub.css';

import { WebLocalStorageAdapter } from './adapters/storage';
import { isRunningInNativeAppShell, pwaInstallPromptBus } from './ui/appInstallRuntime';
import { FinDeckApp } from './ui/App';
import { AppStore } from './ui/store';

function bootstrap(): void {
  const root = document.getElementById('app');
  if (!root) {
    throw new Error('Root container #app not found in index.html');
  }
  pwaInstallPromptBus.bindWindowEvents();
  const store = new AppStore(new WebLocalStorageAdapter());
  const app = new FinDeckApp(root, store);
  app.mount();

  const runningInNativeShell = isRunningInNativeAppShell();
  if (runningInNativeShell && 'serviceWorker' in navigator) {
    // Native Capacitor/Tauri shells bundle assets locally; unregister any stale SW so APK/EXE updates take effect immediately.
    void navigator.serviceWorker
      .getRegistrations()
      .then((regs) => Promise.all(regs.map((r) => r.unregister())))
      .catch(() => undefined);
    return;
  }

  // Register zero-dependency static Service Worker strictly after load + idle
  // so precaching never competes with cold FCP/LCP/TBT or Lighthouse network quiet.
  if (
    !runningInNativeShell &&
    'serviceWorker' in navigator &&
    (window.location.protocol === 'https:' ||
      window.location.hostname === '127.0.0.1' ||
      window.location.hostname === 'localhost')
  ) {
    const bootTimeMs = Date.now();
    const hadController = Boolean(navigator.serviceWorker.controller);
    if (hadController) {
      let swReloadScheduled = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (swReloadScheduled) return;
        // Only auto-reload when a new SW activates shortly after cold open (e.g. healing a stale shell)
        // and the user is not actively typing in a form field; long study sessions stay uninterrupted.
        if (Date.now() - bootTimeMs > 12_000) return;
        if (store.getMaterialsState().activePasscode) return;
        if (document.querySelector('[data-input="passcode-unlock"]')) return;
        const active = document.activeElement;
        if (
          active &&
          (active.tagName === 'INPUT' ||
            active.tagName === 'TEXTAREA' ||
            active.tagName === 'SELECT' ||
            (active as HTMLElement).isContentEditable)
        ) {
          return;
        }
        const KEY = 'findeck_sw_reload_ts';
        const now = Date.now();
        try {
          const prev = Number(window.sessionStorage.getItem(KEY) || '0');
          if (Number.isFinite(prev) && prev > 0 && now - prev < 30_000) return;
          window.sessionStorage.setItem(KEY, String(now));
        } catch {
          return;
        }
        swReloadScheduled = true;
        window.location.reload();
      });
    }

    const scheduleSwRegister = () => {
      const registerSw = () => {
        navigator.serviceWorker
          .register('./sw.js', { scope: './', updateViaCache: 'none' })
          .then((reg) => {
            if (reg.waiting) {
              reg.waiting.postMessage({ type: 'SKIP_WAITING' });
            }
            reg.addEventListener('updatefound', () => {
              const installing = reg.installing;
              if (!installing) return;
              installing.addEventListener('statechange', () => {
                if (installing.state === 'installed' && reg.waiting) {
                  reg.waiting.postMessage({ type: 'SKIP_WAITING' });
                }
              });
            });
          })
          .catch(() => {
            // Non-fatal in restricted WebViews or file://
          });
      };
      if (typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(registerSw, { timeout: 4000 });
      } else {
        window.setTimeout(registerSw, 2500);
      }
    };
    if (document.readyState === 'complete') {
      scheduleSwRegister();
    } else {
      window.addEventListener('load', scheduleSwRegister, { once: true });
    }
  }
}

bootstrap();
