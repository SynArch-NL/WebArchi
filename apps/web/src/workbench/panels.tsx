// The panels of the workbench, and the editor tab of a view.

import type { IDockviewPanelProps } from 'dockview-react';
import type { FunctionComponent } from 'react';
import { useTranslation } from 'react-i18next';

import { HintsPanel } from './hints/HintsPanel.tsx';
import { PropertiesPanel } from './properties/PropertiesPanel.tsx';
import { TreePanel } from './tree/TreePanel.tsx';
import { ValidatorPanel } from './validator/ValidatorPanel.tsx';
import { OutlinePanel } from './views/OutlinePanel.tsx';
import { ViewPanel } from './views/ViewEditor.tsx';
import styles from './Workbench.module.css';

function WelcomePanel() {
  const { t } = useTranslation();
  return (
    <div className={styles.placeholder}>
      <p>{t('workbench.welcome')}</p>
    </div>
  );
}

export const PANELS: Record<string, FunctionComponent<IDockviewPanelProps>> = {
  welcome: WelcomePanel,
  tree: TreePanel,
  properties: PropertiesPanel,
  outline: OutlinePanel,
  hints: HintsPanel,
  validator: ValidatorPanel,
  view: ViewPanel,
};
