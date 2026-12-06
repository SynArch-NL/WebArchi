// Renaming in the model tree, as Archi's tree renames (RenameAction, TreeModelViewer's cell editor,
// TreeTextCellEditor, RenameCommandHandler): it starts only by F2 or Rename..., never by a click;
// it edits the stored name of one object; Enter or leaving the field applies it, Escape cancels
// it; line breaks and characters that XML cannot hold are left out; an unchanged name makes no
// edit. The version that the rename expects is read when the rename starts. The classic shell's
// model tree renames with it; the touch shell renames an object in its details
// (`useRenameSelection` of `propertyEdits.ts`).

import { useQueryClient } from '@tanstack/react-query';
import { nameText } from '@webarchi/editing';
import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useEditingActions } from '../editing/EditingContext.tsx';
import { readExpected, type Expected } from '../editing/operations.ts';
import { canRename, nameOf, type TreeItem } from './treeItems.ts';

/** A rename under way: the row, its name before, the text so far, and its version. */
export interface Renaming {
  /** The ID of the row in the tree, which for the model is not the model's ID. */
  readonly id: string;
  readonly original: string;
  readonly value: string;
  readonly expected: Promise<Expected[]>;
}

/** What `useInlineRename` renames in, as the shell gives it. */
export interface InlineRenameInput {
  readonly modelId: string;
}

export function useInlineRename(input: InlineRenameInput) {
  const { t } = useTranslation();
  const { modelId } = input;
  const client = useQueryClient();
  const { run, report } = useEditingActions();
  const [renaming, setRenaming] = useState<Renaming | undefined>(undefined);
  // The rename under way, also for a blur that comes after Enter has ended it.
  const session = useRef<Renaming | undefined>(undefined);

  const update = (next: Renaming | undefined) => {
    session.current = next;
    setRenaming(next);
  };

  const start = useCallback(
    /** `known`: the version as an edit just answered it, such as the create of a new object. */
    (item: TreeItem, rowId: string, known?: Expected) => {
      if (!canRename(item)) {
        return;
      }
      const expected =
        known === undefined ? readExpected(modelId, client, [item]) : Promise.resolve([known]);
      // A failed read shows when the rename is applied.
      expected.catch(() => undefined);
      const name = nameOf(item);
      update({ id: rowId, original: name, value: name, expected });
    },
    [modelId, client],
  );

  const change = useCallback((value: string) => {
    const current = session.current;
    if (current !== undefined) {
      update({ ...current, value: nameText(value) });
    }
  }, []);

  const cancel = useCallback(() => {
    update(undefined);
  }, []);

  const commit = useCallback(() => {
    const current = session.current;
    update(undefined);
    if (current === undefined || current.value === current.original) {
      return;
    }
    const label = t('editing.labels.rename');
    current.expected.then(
      ([first]) => {
        if (first !== undefined) {
          void run(label, {
            type: 'rename',
            target: first.target,
            name: current.value,
            expected: first.expected,
          });
        }
      },
      (error: unknown) => {
        report(label, error);
      },
    );
  }, [run, report, t]);

  return { renaming, start, change, cancel, commit };
}
