// The edits of the properties panel, as Archi's property sections make them
// (AbstractECorePropertySection): an edit applies to every selected object that the section
// shows, under the command's label. One object expects the version of the read that the panel
// shows; several objects expect their versions as they are when the edit is made, because the
// panel shows only the first.

import { useQueryClient } from '@tanstack/react-query';
import type { Operation } from '@webarchi/app-api-client';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

import { useEditing } from '../../editing/EditingContext.tsx';
import { readExpected, type Expected } from '../../editing/operations.ts';
import { targetOf } from '../../editing/targets.ts';
import { useWorkbench, type Selected } from '../WorkbenchContext.tsx';

/** Whether a selected object keeps its name: a top-level folder (FolderSection.isNameEditable). */
export function keepsName(selected: Selected): boolean {
  return (
    selected.kind === 'folder' &&
    selected.folderType !== undefined &&
    selected.folderType !== 'user'
  );
}

/**
 * Applies an edit to every selected object: `build` makes the operation of one object from its
 * target and expected version. `version` is the version of the first, as the panel read it.
 */
export function useEditSelection() {
  const { modelId, selection } = useWorkbench();
  const client = useQueryClient();
  const { run, report } = useEditing();
  return useCallback(
    (label: string, version: string, build: (expected: Expected) => Operation | undefined) => {
      const [first] = selection;
      const firstTarget = first === undefined ? undefined : targetOf(first);
      if (selection.length === 1 && firstTarget !== undefined) {
        const operation = build({ target: firstTarget, expected: version });
        if (operation !== undefined) {
          void run(label, operation);
        }
        return;
      }
      readExpected(modelId, client, selection).then(
        (expected) => {
          const operations = expected.flatMap((each) => {
            const operation = build(each);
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
    [modelId, client, selection, run, report],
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
