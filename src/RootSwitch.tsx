import { lazy, Suspense } from 'react';
import { isPublicMenuRoute } from './data/publicMenu.ts';

const App = lazy(() => import('./App.tsx'));
const PublicMenuView = lazy(() =>
  import('./views/PublicMenuView.tsx').then((m) => ({ default: m.PublicMenuView })),
);
const showPublicMenu = isPublicMenuRoute();

export function RootSwitch() {
  return (
    <Suspense
      fallback={
        <div className="view-section" style={{ padding: '40px 16px', textAlign: 'center' }}>
          Cargando…
        </div>
      }
    >
      {showPublicMenu ? <PublicMenuView /> : <App />}
    </Suspense>
  );
}
