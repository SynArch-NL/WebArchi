// The edits of the properties panel, as Archi's property sections make them
// (AbstractECorePropertySection): an edit applies to every selected object that the section
// shows, under the command's label. The object that the panel shows, the first, expects the
// version of the read that the panel shows, so that a change by someone else since conflicts; the
// others, which the panel does not show, expect their versions as they are when the edit is made.

import { useQueryClient } from '@tanstack/react-query';
import type { Operation } from '@webarchi/app-api-client';
import { targetOf } from '@webarchi/editing';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

import { useEditing } from '../../editing/EditingContext.tsx';
import { readExpected, type Expected } from '../../editing/operations.ts';
import { useWorkbench, type Selected } from '../WorkbenchContext.tsx';

/** Whether a selected object keeps its name: a top-level folder (FolderSection.isNameEditable). */
export function keepsName(selected: Selected): boolean {
  return (
    selected.kind === 'folder' &&
    selected.folderType !== undefined &&
    selected.folderType !== 'user'
  );
}

/** Makes the operation of one selected object, or nothing when the edit does not apply to it. */
export type BuildEdit = (expected: Expected, selected: Selected) => Operation | undefined;

/**
 * Applies an edit to every selected object: `build` makes the operation of one object from its
 * target, its expected version, and the object as the workbench selected it. `version` is the
 * version of the first, as the panel read it.
 */
export function useEditSelection() {
  const { t } = useTranslation();
  const { modelId, selection, canEdit } = useWorkbench();
  const client = useQueryClient();
  const { run, report, notice } = useEditing();
  return useCallback(
    (label: string, version: string, build: BuildEdit) => {
      if (!canEdit) {
        notice(t('workbench.readOnly'));
        return;
      }
      // The objects that an operation can name, in the order of the selection.
      const objects = selection.filter((each) => targetOf(each) !== undefined);
      const [first] = objects;
      const firstTarget = first === undefined ? undefined : targetOf(first);
      if (objects.length === 1 && first !== undefined && firstTarget !== undefined) {
        const operation = build({ target: firstTarget, expected: version }, first);
        if (operation !== undefined) {
          void run(label, operation);
        }
        return;
      }
      // The object that the panel shows expects the version it was shown at, so that a change by
      // someone else since then conflicts; the others, which the panel does not show, expect
      // their versions as they are now.
      const shown = first !== undefined && first === selection[0] ? firstTarget : undefined;
      readExpected(modelId, client, shown === undefined ? objects : objects.slice(1)).then(
        (read) => {
          const expected =
            shown === undefined ? read : [{ target: shown, expected: version }, ...read];
          const operations = expected.flatMap((each, index) => {
            const selected = objects[index];
            const operation = selected === undefined ? undefined : build(each, selected);
            return operation === undefined ? [] : [operation];
          });
          const [only] = operations;
          if (operations.length === 1 && only !== undefined) {
            void run(label, only);
          } else if (operations.length > 1) {
            void run(label, {
              type: 'compound',
              operations: operations as Extract<Operation, { type: 'compound' }>['operations'],
            });
          }
        },
        (error: unknown) => {
          report(label, error);
        },
      );
    },
    [modelId, client, selection, run, report, canEdit, notice, t],
  );
}

/** Renames every selected object (Archi's Name field: "Rename"). */
export function useRenameSelection(): (name: string, version: string) => void {
  const { t } = useTranslation();
  const edit = useEditSelection();
  return useCallback(
    (name: string, version: string) => {
      edit(t('editing.labels.rename'), version, ({ target, expected }) => ({
        type: 'rename',
        target,
        name,
        expected,
      }));
    },
    [edit, t],
  );
}
