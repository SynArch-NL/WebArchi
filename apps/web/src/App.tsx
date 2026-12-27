import { lazy, Suspense, useEffect, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { loaded } from './ErrorBoundary.tsx';
import { ModelLibrary } from './library/ModelLibrary.tsx';
import { Place } from './model/leaving.ts';
import { OpenModel } from './model/OpenModel.tsx';
import { useRoute } from './routing.ts';
import { forgetHandoverOutside, useShell } from './shells/shell.ts';

// The workbench and its docking layout load only when a model opens.
const Workbench = lazy(() =>
  loaded(import('./workbench/Workbench.tsx')).then((module) => ({ default: module.Workbench })),
);
// The administration of users loads only when an admin opens it (ADR-0016).
const AdminUsers = lazy(() =>
  loaded(import('./admin/AdminUsers.tsx')).then((module) => ({ default: module.AdminUsers })),
);
// The touch shell loads only when the browser shows it (ADR-0020).
const TouchShell = lazy(() =>
  loaded(import('./touch/TouchShell.tsx')).then((module) => ({ default: module.TouchShell })),
);

/**
 * The screens, in the shell that the browser shows (ADR-0020): the model library, the workbench
 * of the model chosen there, and the administration of users. An open model stays open while the
 * user switches between the shells, with its command stack and event stream (`OpenModel`).
 */
export function App() {
  const { t } = useTranslation();
  const { route, moves } = useRoute();
  const shell = useShell();
  const openModel = route.screen === 'workbench' ? route.modelId : undefined;
  // A switch's handover that no shell took is forgotten once the route leaves its model.
  useEffect(() => {
    forgetHandoverOutside(openModel);
  }, [openModel]);
  let screen: ReactNode;
  if (shell === 'touch') {
    screen = (
      <Suspense fallback={<p role="status">{t('touch.loading')}</p>}>
        <TouchShell route={route} />
      </Suspense>
    );
  } else if (route.screen === 'admin') {
    screen = (
      <Suspense fallback={<p role="status">{t('admin.users.loading')}</p>}>
        <AdminUsers />
      </Suspense>
    );
  } else if (route.screen === 'workbench') {
    screen = (
      <Suspense fallback={<p role="status">{t('workbench.loading')}</p>}>
        <Workbench
          key={route.modelId}
          modelId={route.modelId}
          {...(route.viewId === undefined ? {} : { viewId: route.viewId })}
        />
      </Suspense>
    );
  } else {
    screen = <ModelLibrary />;
  }
  // The same element in both shells, so that a switch keeps the open model. Where the user went, and
  // the shell, are a place, whose change leaves the fields before (`model/leaving.ts`).
  return (
    <Place at={`${shell} ${String(moves)}`}>
      {route.screen === 'workbench' ? (
        <OpenModel modelId={route.modelId}>{screen}</OpenModel>
      ) : (
        screen
      )}
    </Place>
  );
}
