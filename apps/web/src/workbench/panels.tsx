// The panels of the workbench, and the editor tab of a view. Each tells what it shows whether it is in
// sight or behind another tab (`shells/inSight.tsx`, #573).

import type { IDockviewPanelProps } from 'dockview-react';
import type { FunctionComponent } from 'react';
import { useTranslation } from 'react-i18next';

import { PanelInSight } from '../shells/inSight.tsx';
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

/** A panel in the dock, which another tab may hide. */
const inDock = (
  Panel: FunctionComponent<IDockviewPanelProps>,
): FunctionComponent<IDockviewPanelProps> =>
  function PanelInDock(props) {
    return (
      <PanelInSight panel={props.api}>
        <Panel {...props} />
      </PanelInSight>
    );
  };

export const PANELS: Record<string, FunctionComponent<IDockviewPanelProps>> = {
  welcome: inDock(WelcomePanel),
  tree: inDock(TreePanel),
  properties: inDock(PropertiesPanel),
  outline: inDock(OutlinePanel),
  hints: inDock(HintsPanel),
  validator: inDock(ValidatorPanel),
  view: inDock(ViewPanel),
};
