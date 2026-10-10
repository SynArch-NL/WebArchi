import { lazy, Suspense } from 'react';
import { useTranslation } from 'react-i18next';

import { ModelLibrary } from './library/ModelLibrary.tsx';
import { useRoute } from './routing.ts';

// The workbench and its docking layout load only when a model opens.
const Workbench = lazy(() =>
  import('./workbench/Workbench.tsx').then((module) => ({ default: module.Workbench })),
);

/** The two screens: the model library, and the workbench of the model chosen there. */
export function App() {
  const { t } = useTranslation();
  const route = useRoute();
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
