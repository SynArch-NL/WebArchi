// The touch shell (ADR-0020, docs/touch-shell-plan.md): the view on the whole screen, one bar,
// and sheets and menus where the classic shell has panels, built for touch on a phone, a tablet,
// and a PC. It shows the library, an open model, and the administration of users (T10), which
// loads only when an admin opens it. The app loads the shell only when the browser shows it, and
// the open model around it (`OpenModel`) stays when the user switches to the classic shell.
//
// T2 (#170) gives the library's list, the view picker, the canvas with the touch gestures of the
// engine, the selection by a tap, and the details sheet to read; the edits follow from T3 on.
//
// Back first cancels what is under way on the screen, a dialog, a sheet, a menu, a name being
// edited, or a text being typed, and only then leaves the screen (#220, `shells/backLayers.tsx`).

import { lazy, Suspense } from 'react';
import { useTranslation } from 'react-i18next';

import { loaded } from '../ErrorBoundary.tsx';
import type { Route } from '../routing.ts';
import { BackLayersProvider } from '../shells/backLayers.tsx';
import { TouchLibrary } from './TouchLibrary.tsx';
import { TouchModel } from './TouchModel.tsx';

// The administration of users loads only when an admin opens it (ADR-0016).
const TouchAdmin = lazy(() =>
  loaded(import('./TouchAdmin.tsx')).then((module) => ({ default: module.TouchAdmin })),
);

export function TouchShell({ route }: { route: Route }) {
  return (
    <BackLayersProvider>
      <TouchScreen route={route} />
    </BackLayersProvider>
  );
}

function TouchScreen({ route }: { route: Route }) {
  const { t } = useTranslation();
  if (route.screen === 'admin') {
    return (
      <Suspense fallback={<p role="status">{t('admin.users.loading')}</p>}>
        <TouchAdmin />
      </Suspense>
    );
  }
  return route.screen === 'workbench' ? (
    <TouchModel
      key={route.modelId}
      modelId={route.modelId}
      {...(route.viewId === undefined ? {} : { viewId: route.viewId })}
    />
  ) : (
    <TouchLibrary />
  );
}
