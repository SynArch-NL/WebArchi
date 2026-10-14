// Deleting and duplicating in the model tree, as Archi's tree does
// (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/views/tree/actions/
// DeleteAction.java, commands/DeleteCommandHandler.java, commands/DuplicateCommandHandler.java):
// - Delete applies to concepts, views, and user folders, and ignores the rest of the selection;
//   it asks first, and says so when a selected object is shown in a view (`hasDiagramReferences`).
//   WebArchi also shows what the delete takes along, from the dry run of the app-api. Afterwards
//   the item before the first deleted one is selected, or its folder
//   (`findObjectToSelectAfterDeletion`), and the tabs of deleted views close;
// - Duplicate applies to elements and views; each copy goes to the folder of its original as
//   "name (copy)", the copies are selected, and a copied view opens without taking the focus.
// The versions that a delete expects are read when it starts; the client gives the copies their
// Archi IDs, so that a redo makes the same copies (ADR-0014).

import { useQueryClient } from '@tanstack/react-query';
import type { DeleteImpact, Operation } from '@webarchi/app-api-client';
import { createArchiId, treeLabel } from '@webarchi/core';
import { useCallback, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { ConfirmDialog } from '../../dialog/ConfirmDialog.tsx';
import { useEditing } from '../../editing/EditingContext.tsx';
import { applyOperation, readExpected } from '../../editing/operations.ts';
import { useWorkbench } from '../WorkbenchContext.tsx';
import type { TreeItem } from './items.ts';
import { canMove } from './move.tsx';
import styles from './ModelTree.module.css';

type DeleteOperation = Extract<Operation, { type: 'delete' }>;

/** Whether an item can be deleted (DeleteCommandHandler.canDelete), as it can be moved. */
export const canDelete = canMove;

/** Whether an item can be duplicated (DuplicateCommandHandler.canDuplicate): an element or view. */
export function canDuplicate(item: TreeItem): boolean {
  return item.kind === 'element' || item.kind === 'view';
}

/** How many of Archi's delete commands a delete makes, for its label. */
function commandsOf(impact: DeleteImpact): number {
  return (
    impact.concepts.length + impact.views.length + impact.folders.length + impact.components.length
  );
}

/** At most this many names of a kind show in the dialog; the rest are counted. */
const NAMES_SHOWN = 8;

interface Asking {
  readonly operation: DeleteOperation;
  readonly impact: DeleteImpact;
  readonly label: string;
  readonly after: () => void;
}

/**
 * Delete, with Archi's question and the impact of the dry run, and what follows it; also for
 * Delete from Model in a view, which names its own label (DeleteFromModelAction).
 */
export function useDelete() {
  const { t } = useTranslation();
  const { modelId, closeViews } = useWorkbench();
  const client = useQueryClient();
  const { run, report } = useEditing();
  const [asking, setAsking] = useState<Asking | undefined>(undefined);

  /** The label of the delete: Archi's compound "Delete Elements", or the one command's. */
  const labelOf = useCallback(
    (impact: DeleteImpact, only: TreeItem | undefined): string => {
      if (commandsOf(impact) > 1 || only === undefined) {
        return t('editing.labels.deleteElements');
      }
      switch (only.kind) {
        case 'relationship':
          return t('editing.labels.deleteRelationship');
        case 'view':
          return t('editing.labels.deleteView');
        case 'folder':
          return t('editing.labels.deleteFolder');
        default:
          return t('editing.labels.deleteElement');
      }
    },
    [t],
  );

  const start = useCallback(
    (objects: readonly TreeItem[], after: () => void, label?: string) => {
      const deleted = objects.filter(canDelete);
      if (deleted.length === 0) {
        return;
      }
      readExpected(modelId, client, deleted)
        .then(async (expected) => {
          const operation: DeleteOperation = {
            type: 'delete',
            targets: expected.map(({ target, expected: version }) => ({
              target: target as DeleteOperation['targets'][number]['target'],
              expected: version,
            })),
          };
          const dryRun = await applyOperation(modelId, operation, { dryRun: true });
          const impact = dryRun.impact ?? { concepts: [], views: [], folders: [], components: [] };
          setAsking({
            operation,
            impact,
            label: label ?? labelOf(impact, deleted.length === 1 ? deleted[0] : undefined),
            after,
          });
        })
        .catch((error: unknown) => {
          report(t('editing.labels.delete'), error);
        });
    },
    [modelId, client, labelOf, report, t],
  );

  const confirm = (current: Asking) => {
    setAsking(undefined);
    const views = current.impact.views.map((view) => view.id);
    void run(current.label, current.operation, {
      redone: () => {
        closeViews(views);
      },
    }).then((result) => {
      if (result !== undefined) {
        closeViews(views);
        current.after();
      }
    });
  };

  const dialog: ReactNode =
    asking === undefined ? null : (
      <ConfirmDialog
        title={t('workbench.tree.deleteTitle')}
        question={
          asking.impact.components.length > 0
            ? `${t('workbench.tree.deleteReferenced')}\n${t('workbench.tree.deleteQuestion')}`
            : t('workbench.tree.deleteQuestion')
        }
        onConfirm={() => {
          confirm(asking);
        }}
        onCancel={() => {
          setAsking(undefined);
        }}
      >
        <Impact impact={asking.impact} />
      </ConfirmDialog>
    );

  return { start, dialog };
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

/** Duplicate, with the copies selected and copied views opened behind the active tab. */
export function useDuplicate(select: (ids: readonly string[]) => void) {
  const { t } = useTranslation();
  const { run } = useEditing();
  const { openView, closeViews } = useWorkbench();
  return useCallback(
    (objects: readonly TreeItem[]) => {
      const originals = objects.filter(canDuplicate);
      if (originals.length === 0) {
        return;
      }
      const copies = originals.map((original) => ({ original, id: createArchiId() }));
      const views = copies.filter(({ original }) => original.kind === 'view');
      const show = () => {
        select(copies.map(({ id }) => id));
        for (const { original, id } of views) {
          openView({
            id,
            label: `${original.text} ${t('workbench.tree.copySuffix')}`,
            inactive: true,
          });
        }
      };
      void run(
        t('editing.labels.duplicate'),
        {
          type: 'duplicate',
          targets: copies.map(({ original, id }) => ({
            target: { kind: original.kind === 'view' ? 'view' : 'concept', id: original.id },
            id,
          })),
        },
        {
          redone: show,
          undone: () => {
            closeViews(views.map(({ id }) => id));
          },
        },
      ).then((result) => {
        if (result !== undefined) {
          show();
        }
      });
    },
    [t, run, openView, closeViews, select],
  );
}
