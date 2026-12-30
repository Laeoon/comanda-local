import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RootSwitch } from './RootSwitch.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RootSwitch />
  </StrictMode>,
);

// Register lightweight offline Service Worker in production builds and notify App on updates
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    });

    navigator.serviceWorker
      .register('./sw.js')
      .then((registration) => {
        const notifyUpdate = (worker: ServiceWorker) => {
          window.dispatchEvent(
            new CustomEvent('comanda:update-available', {
              detail: {
                applyUpdate: () => {
                  worker.postMessage({ type: 'SKIP_WAITING' });
                },
              },
            }),
          );
        };

        if (registration.waiting) {
          notifyUpdate(registration.waiting);
        }

        registration.addEventListener('updatefound', () => {
          const installing = registration.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed' && navigator.serviceWorker.controller) {
              notifyUpdate(installing);
            }
          });
        });
      })
      .catch(() => undefined);
  });
}
