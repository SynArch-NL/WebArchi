// The workbench of a model: Archi's familiar layout of dockable panels around the editor area
// (archi-analysis §6). Read-only in iteration 7.

import { DockviewReact, themeDark, themeLight, type DockviewApi } from 'dockview-react';
import 'dockview-react/dist/styles/dockview.css';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useModel } from '../api/queries.ts';
import { hrefOf } from '../routing.ts';
import { defaultLayout, forgetLayout, saveLayout, savedLayout, type PanelId } from './layout.ts';
import { PANELS } from './panels.tsx';
import styles from './Workbench.module.css';
import { WorkbenchProvider } from './WorkbenchContext.tsx';

function usePrefersDark(): boolean {
  const query = '(prefers-color-scheme: dark)';
  const [dark, setDark] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const onChange = () => {
      setDark(media.matches);
    };
    media.addEventListener('change', onChange);
    return () => {
      media.removeEventListener('change', onChange);
    };
  }, []);
  return dark;
}

export function Workbench({ modelId }: { modelId: string }) {
  const { t } = useTranslation();
  const model = useModel(modelId);
  const dark = usePrefersDark();
  const dockview = useRef<DockviewApi | undefined>(undefined);
  const title = (id: PanelId) => t(`workbench.panels.${id}`);

  const resetLayout = () => {
    const api = dockview.current;
    if (api !== undefined) {
      forgetLayout();
      api.clear();
      defaultLayout(api, title);
    }
  };

  return (
    <WorkbenchProvider modelId={modelId}>
      <div className={styles.workbench}>
        <header className={styles.header}>
          <a href={hrefOf({ screen: 'library' })} className={styles.back}>
            {t('workbench.allModels')}
          </a>
          <h1 className={styles.title}>
            {model.isSuccess
              ? model.data.name
              : model.isError
                ? t('app.title')
                : t('workbench.loading')}
          </h1>
          <button type="button" className={styles.button} onClick={resetLayout}>
            {t('workbench.resetLayout')}
          </button>
        </header>
        {model.isError ? (
          <p role="alert" className={styles.error}>
            {t('workbench.failed', { message: model.error.message })}
          </p>
        ) : (
          <DockviewReact
            className={styles.dock ?? ''}
            theme={dark ? themeDark : themeLight}
            components={PANELS}
            onReady={({ api }) => {
              dockview.current = api;
              const saved = savedLayout();
              try {
                if (saved === undefined) {
                  throw new Error('No saved layout');
                }
                api.fromJSON(saved);
                // The titles come from the catalogue, not from the saved layout.
                for (const panel of api.panels) {
                  panel.api.setTitle(title(panel.id as PanelId));
                }
              } catch {
                api.clear();
                defaultLayout(api, title);
              }
              api.onDidLayoutChange(() => {
                saveLayout(api);
              });
            }}
          />
        )}
      </div>
    </WorkbenchProvider>
  );
}
