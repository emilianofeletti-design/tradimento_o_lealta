import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

// Register PWA service worker for offline caching and standalone mobile fluidity
registerSW({
  immediate: true,
  onRegisterError() {
    // Graceful no-op inside restricted sandboxed iframes
  },
});

createRoot(document.getElementById('root')!).render(<App />);
