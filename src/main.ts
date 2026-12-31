import './styles/tokens.css';
import './styles/layout.css';
import './styles/shell-hub.css';

import { WebLocalStorageAdapter } from './adapters/storage';
import { FinDeckApp } from './ui/App';
import { AppStore } from './ui/store';

function bootstrap(): void {
  const root = document.getElementById('app');
  if (!root) {
    throw new Error('Root container #app not found in index.html');
  }
  const store = new AppStore(new WebLocalStorageAdapter());
  const app = new FinDeckApp(root, store);
  app.mount();

  // Register zero-dependency static Service Worker strictly after load + idle
  // so precaching never competes with cold FCP/LCP/TBT or Lighthouse network quiet.
  if (
    'serviceWorker' in navigator &&
    (window.location.protocol === 'https:' ||
      window.location.hostname === '127.0.0.1' ||
      window.location.hostname === 'localhost')
  ) {
    const scheduleSwRegister = () => {
      const registerSw = () => {
        navigator.serviceWorker
          .register('./sw.js', { scope: './', updateViaCache: 'none' })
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
