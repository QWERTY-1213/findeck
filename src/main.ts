import './styles/tokens.css';
import './styles/layout.css';
import './styles/components.css';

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
}

bootstrap();
