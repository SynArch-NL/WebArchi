// Creating in the model tree, as Archi's New ▸ creates (TreeModelViewActionFactory,
// NewElementCommand, NewFolderCommand, NewDiagramCommand): a folder, an element of the layer or of
// one of its specializations, or a view, at the end of the folder, with Archi's default name. The
// new object is selected and renamed in place; a new view opens without taking the focus. Its
// redo selects it again and opens a view again; its undo closes the view's tab, and the tree then
// selects the folder (ModelTree.tsx). The client gives the new object its Archi ID, so that a redo
// creates the same object again (ADR-0014).

import { createArchiId } from '@webarchi/core';
import type { Operation } from '@webarchi/app-api-client';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

import { useEditing } from '../../editing/EditingContext.tsx';
import type { Expected } from '../../editing/operations.ts';
import { useWorkbench } from '../WorkbenchContext.tsx';
import type { MenuProfile, NewId } from './treeMenu.ts';

/** The folder that New ▸ creates in, with the folders above it from the top-level folder down. */
export interface CreateIn {
  readonly id: string;
  readonly path: readonly string[];
}

export function useCreate(options: {
  readonly profiles: readonly MenuProfile[];
  /** Called with a new object once it is stored, with its version, to rename it in place. */
  readonly onCreated: (created: Expected) => void;
}) {
  const { t } = useTranslation();
  const { run } = useEditing();
  const { reveal, openView, closeViews } = useWorkbench();
  const { profiles, onCreated } = options;
  return useCallback(
    (what: NewId, folder: CreateIn) => {
      const id = createArchiId();
      let operation: Operation;
      let label: string;
      let view: string | undefined;
      if (what === 'new:folder') {
        operation = { type: 'createFolder', parent: folder.id, id };
        label = t('editing.labels.createFolder');
      } else if (what.startsWith('new:element:')) {
        operation = {
          type: 'createElement',
          folder: folder.id,
          elementType: what.slice('new:element:'.length),
          id,
        };
        label = t('editing.labels.createElement');
      } else if (what.startsWith('new:profile:')) {
        const profile = profiles.find((each) => each.id === what.slice('new:profile:'.length));
        if (profile === undefined) {
          return;
        }
        operation = {
          type: 'createElement',
          folder: folder.id,
          elementType: profile.conceptType,
          profile: profile.id,
          id,
        };
        label = t('editing.labels.createElement');
      } else {
        const viewType =
          what === 'new:view:SketchModel' ? 'SketchModel' : ('ArchimateDiagramModel' as const);
        operation = { type: 'createView', folder: folder.id, viewType, id };
        label =
          viewType === 'SketchModel'
            ? t('editing.labels.createSketch')
            : t('editing.labels.createArchimateView');
        view = label;
      }
      const show = () => {
        reveal(id, [...folder.path, folder.id]);
        if (view !== undefined) {
          openView({ id, label: view, inactive: true });
        }
      };
      void run(label, operation, {
        redone: show,
        undone: () => {
          if (view !== undefined) {
            closeViews([id]);
          }
        },
      }).then((result) => {
        const [created] = result?.versions ?? [];
        if (
          created !== undefined &&
          created.target.kind !== 'model' &&
          created.target.kind !== 'profile'
        ) {
          show();
          onCreated({ target: created.target, expected: created.version });
        }
      });
    },
    [t, run, reveal, openView, closeViews, profiles, onCreated],
  );
}
