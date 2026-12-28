// Deleting and duplicating in the model tree, as Archi's tree does, for both shells (ADR-0020)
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
import type { DeleteImpact } from '@webarchi/app-api-client';
import { createArchiId } from '@webarchi/core';
import { useCallback, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { DeleteDialog } from '../editing/DeleteDialog.tsx';
import {
  distinctObjects,
  prepareDelete,
  runDelete,
  type DeleteQuestion,
} from '../editing/deletes.ts';
import { useEditingActions } from '../editing/EditingContext.tsx';
import type { TreeItem } from './treeItems.ts';
import { canMove } from './treeMove.ts';
import { sinceNow, type WentOn } from './wentOn.ts';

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

/** What `useDelete` deletes in, as the shell gives it. */
export interface DeleteInput {
  readonly modelId: string;
  /** Closes the tabs of views, as Archi closes the editor of a view that leaves the model. */
  readonly closeViews: (ids: readonly string[]) => void;
}

/**
 * Delete, with Archi's question and the impact of the dry run, and what follows it
 * (`deletes.ts`); `ask` asks the question of a delete prepared elsewhere, as Delete from Model in
 * a view does (DeleteFromModelAction).
 */
export function useDelete(input: DeleteInput) {
  const { t } = useTranslation();
  const { modelId, closeViews } = input;
  const client = useQueryClient();
  const { run, report, dryRun } = useEditingActions();
  const [asking, setAsking] = useState<DeleteQuestion | undefined>(undefined);
  // A confirmed delete runs with the editing and the tabs as they are when the user confirms it.
  const latest = useRef({ run, closeViews });
  latest.current = { run, closeViews };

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
    (objects: readonly TreeItem[], after: () => void) => {
      const deleted = objects.filter(canDelete);
      if (deleted.length === 0) {
        return;
      }
      prepareDelete(modelId, client, dryRun, deleted)
        .then((prepared) => {
          const label = labelOf(prepared.impact, deleted.length === 1 ? deleted[0] : undefined);
          setAsking({
            impact: prepared.impact,
            confirm: () => {
              void runDelete(latest.current.run, label, prepared, latest.current.closeViews, after);
            },
          });
        })
        .catch((error: unknown) => {
          report(t('editing.labels.delete'), error);
        });
    },
    [modelId, client, dryRun, labelOf, report, t],
  );

  const ask = useCallback((question: DeleteQuestion) => {
    setAsking(question);
  }, []);

  const confirm = (current: DeleteQuestion) => {
    setAsking(undefined);
    current.confirm();
  };

  const dialog: ReactNode =
    asking === undefined ? null : (
      <DeleteDialog
        impact={asking.impact}
        onConfirm={() => {
          confirm(asking);
        }}
        onCancel={() => {
          setAsking(undefined);
        }}
      />
    );

  return { start, ask, dialog };
}

/** What `useDuplicate` does with the copies, as the shell gives it. */
export interface DuplicateInput {
  /** Selects the copies; not called when the user went on (`wentOn.ts`). */
  readonly select: (ids: readonly string[]) => void;
  /** Opens a view; a copied view opens behind the active one (`inactive`). */
  readonly openView: (view: {
    readonly id: string;
    readonly label: string;
    readonly inactive?: boolean;
  }) => void;
  /** Closes the copied views when the duplicate is undone. */
  readonly closeViews: (ids: readonly string[]) => void;
}

/** Duplicate, with the copies selected and copied views opened behind the active tab. */
export function useDuplicate(input: DuplicateInput) {
  const { t } = useTranslation();
  const { run } = useEditingActions();
  const { select, openView, closeViews } = input;
  return useCallback(
    (objects: readonly TreeItem[]) => {
      // Each object once: the app-api refuses a duplicate that names a target twice (issue #359).
      const originals = distinctObjects(objects.filter(canDuplicate));
      if (originals.length === 0) {
        return;
      }
      const copies = originals.map((original) => ({ original, id: createArchiId() }));
      const views = copies.filter(({ original }) => original.kind === 'view');
      const show = (wentOn: WentOn) => {
        if (!wentOn()) {
          select(copies.map(({ id }) => id));
        }
        for (const { original, id } of views) {
          openView({
            id,
            label: `${original.text} ${t('workbench.tree.copySuffix')}`,
            inactive: true,
          });
        }
      };
      const wentOn = sinceNow();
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
          show(wentOn);
        }
      });
    },
    [t, run, openView, closeViews, select],
  );
}
