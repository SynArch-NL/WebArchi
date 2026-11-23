// The question of a delete with what it takes along (Archi's DeleteCommandHandler and
// DeleteFromModelAction), as the app-api's dry run reports it (`deletes.ts`): the concepts, views,
// and folders by name, eight of a kind and the rest counted, and the number of the views' objects
// and connections. The model tree's Delete, Delete from Model in a view, and the touch shell ask
// it.

import type { DeleteImpact } from '@webarchi/app-api-client';
import { treeLabel } from '@webarchi/core';
import { useTranslation } from 'react-i18next';

import { ConfirmDialog } from '../dialog/ConfirmDialog.tsx';
import styles from './DeleteDialog.module.css';

/** At most this many names of a kind show in the dialog; the rest are counted. */
const NAMES_SHOWN = 8;

export function DeleteDialog({
  impact,
  onConfirm,
  onCancel,
}: {
  impact: DeleteImpact;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  return (
    <ConfirmDialog
      title={t('workbench.tree.deleteTitle')}
      question={
        impact.components.length > 0
          ? `${t('workbench.tree.deleteReferenced')}\n${t('workbench.tree.deleteQuestion')}`
          : t('workbench.tree.deleteQuestion')
      }
      onConfirm={onConfirm}
      onCancel={onCancel}
    >
      <Impact impact={impact} />
    </ConfirmDialog>
  );
}

/** What a delete takes along, as the dry run of the app-api reports it. */
function Impact({ impact }: { impact: DeleteImpact }) {
  const { t } = useTranslation();
  const groups = [
    { key: 'concepts', objects: impact.concepts },
    { key: 'views', objects: impact.views },
    { key: 'folders', objects: impact.folders },
  ] as const;
  return (
    <div className={styles.impact}>
      <p>{t('workbench.tree.deleteImpact')}</p>
      <ul>
        {groups
          .filter((group) => group.objects.length > 0)
          .map((group) => {
            const names = group.objects
              .slice(0, NAMES_SHOWN)
              .map((object) => treeLabel(object.type, object.name));
            const more = group.objects.length - names.length;
            return (
              <li key={group.key}>
                {t(`workbench.tree.deleted.${group.key}`, { count: group.objects.length })}
                {': '}
                {names.join(', ')}
                {more > 0 ? t('workbench.tree.deletedMore', { count: more }) : ''}
              </li>
            );
          })}
        {impact.components.length > 0 ? (
          <li>{t('workbench.tree.deleted.components', { count: impact.components.length })}</li>
        ) : null}
      </ul>
    </div>
  );
}
