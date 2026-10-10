// The panels of the workbench. The model tree, properties, outline, hints, and views follow in
// worksets 5 to 9 of iteration 7; until then each panel says so.

import type { IDockviewPanelProps } from 'dockview-react';
import type { FunctionComponent } from 'react';
import { useTranslation } from 'react-i18next';

import styles from './Workbench.module.css';

function Placeholder({ text }: { text: string }) {
  const { t } = useTranslation();
  return (
    <div className={styles.placeholder}>
      <p>{text}</p>
      <p className={styles.muted}>{t('workbench.followsLater')}</p>
    </div>
  );
}

function WelcomePanel() {
  const { t } = useTranslation();
  return (
    <div className={styles.placeholder}>
      <p>{t('workbench.welcome')}</p>
    </div>
  );
}

function TreePanel() {
  const { t } = useTranslation();
  return <Placeholder text={t('workbench.panels.tree')} />;
}

function PropertiesPanel() {
  const { t } = useTranslation();
  return <Placeholder text={t('workbench.nothingSelected')} />;
}

function OutlinePanel() {
  const { t } = useTranslation();
  return <Placeholder text={t('workbench.outlineEmpty')} />;
}

function HintsPanel() {
  const { t } = useTranslation();
  return <Placeholder text={t('workbench.nothingSelected')} />;
}

export const PANELS: Record<string, FunctionComponent<IDockviewPanelProps>> = {
  welcome: WelcomePanel,
  tree: TreePanel,
  properties: PropertiesPanel,
  outline: OutlinePanel,
  hints: HintsPanel,
};
