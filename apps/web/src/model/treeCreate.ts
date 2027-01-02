// Creating in the model tree, as Archi's New ▸ creates (TreeModelViewActionFactory,
// NewElementCommand, NewFolderCommand, NewDiagramCommand), for both shells (ADR-0020): a folder, an
// element of the layer or of one of its specializations, or a view, at the end of the folder, with
// Archi's default name, or for an element or a view the name that the touch shell typed, and for an
// ArchiMate view the viewpoint chosen there, in the folder of the first selected item. The new object
// is selected and renamed in place, unless the user went on (`wentOn.ts`); a new view opens without
// taking the focus. Its redo selects it again and opens a view again; its undo closes the view's tab,
// and the classic shell's tree then selects the folder (ModelTree.tsx). The client gives the new object
// its Archi ID, so that a redo creates the same object again (ADR-0014).

import { createArchiId } from '@webarchi/core';
import type { Operation } from '@webarchi/app-api-client';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

import { useEditingActions } from '../editing/EditingContext.tsx';
import type { Expected } from '../editing/operations.ts';
import type { MenuProfile } from './profiles.ts';
import type { NewId, NewIn } from './treeActions.ts';
import type { TreeItem } from './treeItems.ts';
import type { Placed } from './treeMove.ts';
import { sinceNow, type WentOn } from './wentOn.ts';

/** The folder that New ▸ creates in, with the folders above it from the top-level folder down. */
export interface CreateIn {
  readonly id: string;
  readonly path: readonly string[];
}

/**
 * The folder that New ▸ creates in for the first selected item: the item itself when it is a
 * folder, or the folder of a concept or view; none for the model
 * (TreeModelViewActionFactory.getNewObjectActions). What New ▸ offers follows the type of the
 * top-level folder, whose data `folderOf` gives by its ID.
 */
export function newPlaceOf(
  first: Placed,
  folderOf: (id: string) => TreeItem | undefined,
  profiles: readonly MenuProfile[],
): { readonly place: NewIn; readonly folder: CreateIn } | undefined {
  const { item, ancestors } = first;
  // The folder and the folders above it, from the top-level folder down.
  const chain =
    item.kind === 'folder'
      ? [...ancestors, item.id]
      : item.kind === 'element' || item.kind === 'relationship' || item.kind === 'view'
        ? ancestors
        : [];
  const folder = chain.at(-1);
  const [topId] = chain;
  const top = topId === undefined ? undefined : folderOf(topId);
  if (folder === undefined || top?.kind !== 'folder' || top.folderType === undefined) {
    return undefined;
  }
  return {
    place: { topType: top.folderType, profiles },
    folder: { id: folder, path: chain.slice(0, -1) },
  };
}

/** What a creation does besides the edit, as the shell gives it. */
export interface CreateInput {
  readonly profiles: readonly MenuProfile[];
  /**
   * Called with a new object once it is stored, with its version, to rename it in place unless the user
   * went on.
   */
  readonly onCreated: (created: Expected, wentOn: WentOn) => void;
  /**
   * Shows the new object: selects it, its folders open, as the model tree reveals it; not called when the
   * user went on.
   */
  readonly reveal: (id: string, path: readonly string[]) => void;
  /**
   * Opens a new view: behind the active one (`inactive`), or in its place in a shell that shows one view,
   * unless the user went on.
   */
  readonly openView: (
    view: { readonly id: string; readonly label: string; readonly inactive?: boolean },
    wentOn: WentOn,
  ) => void;
  /** Closes a new view when its creation is undone. */
  readonly closeViews: (ids: readonly string[]) => void;
}

export function useCreate(input: CreateInput) {
  const { t } = useTranslation();
  const { run } = useEditingActions();
  const { profiles, onCreated, reveal, openView, closeViews } = input;
  return useCallback(
    /**
     * `name`: the name of a new element or view, which otherwise has Archi's default name;
     * `viewpoint`: that of a new ArchiMate view, which otherwise has none, as in Archi. Answers
     * the ID of the new object, which `onCreated` gives once it is stored, or nothing when there
     * is none.
     */
    (what: NewId, folder: CreateIn, name?: string, viewpoint?: string): string | undefined => {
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
          ...(name === undefined || name === '' ? {} : { name }),
        };
        label = t('editing.labels.createElement');
      } else if (what.startsWith('new:profile:')) {
        const profile = profiles.find((each) => each.id === what.slice('new:profile:'.length));
        if (profile === undefined) {
          return undefined;
        }
        operation = {
          type: 'createElement',
          folder: folder.id,
          elementType: profile.conceptType,
          profile: profile.id,
          id,
          ...(name === undefined || name === '' ? {} : { name }),
        };
        label = t('editing.labels.createElement');
      } else {
        const viewType =
          what === 'new:view:SketchModel' ? 'SketchModel' : ('ArchimateDiagramModel' as const);
        operation = {
          type: 'createView',
          folder: folder.id,
          viewType,
          id,
          ...(name === undefined || name === '' ? {} : { name }),
          ...(viewpoint === undefined || viewpoint === '' ? {} : { viewpoint }),
        };
        label =
          viewType === 'SketchModel'
            ? t('editing.labels.createSketch')
            : t('editing.labels.createArchimateView');
        view = label;
      }
      const show = (wentOn: WentOn) => {
        if (!wentOn()) {
          reveal(id, [...folder.path, folder.id]);
        }
        if (view !== undefined) {
          openView({ id, label: view, inactive: true }, wentOn);
        }
      };
      const wentOn = sinceNow();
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
          show(wentOn);
          onCreated({ target: created.target, expected: created.version }, wentOn);
        }
      });
      return id;
    },
    [t, run, reveal, openView, closeViews, profiles, onCreated],
  );
}
