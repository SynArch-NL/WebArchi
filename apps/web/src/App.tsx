import { lazy, Suspense } from 'react';
import { useTranslation } from 'react-i18next';

import { ModelLibrary } from './library/ModelLibrary.tsx';
import { useRoute } from './routing.ts';

// The workbench and its docking layout load only when a model opens.
const Workbench = lazy(() =>
  import('./workbench/Workbench.tsx').then((module) => ({ default: module.Workbench })),
);
// The administration of users loads only when an admin opens it (ADR-0016).
const AdminUsers = lazy(() =>
  import('./admin/AdminUsers.tsx').then((module) => ({ default: module.AdminUsers })),
);

/** The screens: the model library, the workbench of the model chosen there, and the administration. */
export function App() {
  const { t } = useTranslation();
  const route = useRoute();
  if (route.screen === 'admin') {
    return (
      <Suspense fallback={<p role="status">{t('admin.users.loading')}</p>}>
        <AdminUsers />
      </Suspense>
    );
  }
  return route.screen === 'workbench' ? (
    <Suspense fallback={<p role="status">{t('workbench.loading')}</p>}>
      <Workbench
        key={route.modelId}
        modelId={route.modelId}
        {...(route.viewId === undefined ? {} : { viewId: route.viewId })}
      />
    </Suspense>
  ) : (
    <ModelLibrary />
  );
}
