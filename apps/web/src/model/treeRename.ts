// Renaming in the model tree, as Archi's tree renames (RenameAction, TreeModelViewer's cell editor,
// TreeTextCellEditor, RenameCommandHandler): it starts only by F2 or Rename..., never by a click;
// it edits the stored name of one object; Enter or leaving the field applies it, Escape cancels
// it; line breaks and characters that XML cannot hold are left out; an unchanged name makes no
// edit. The version that the rename expects is read when the rename starts. A name that is typed as the
// tree goes, as it could not be read again, or as another row is renamed, follows the rule of the fields
// (`model/leaving.ts`): the user's own rename of another row is going on to something else, and that of a
// new object, which the app starts, is not; it starts only while nothing was typed since the object was asked
// for (`model/wentOn.ts`). The classic shell's model tree renames with it; the touch
// shell renames an object in its details (`useRenameSelection` of `propertyEdits.ts`).

import { useQueryClient } from '@tanstack/react-query';
import { nameText } from '@webarchi/editing';
import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { Typing } from '../editing/droppedTyping.ts';
import { useEditingActions } from '../editing/EditingContext.tsx';
import { readExpected, type Expected } from '../editing/operations.ts';
import { useKept } from '../KeptContent.tsx';
import type { LeftField } from './leaving.ts';
import { canRename, nameOf, type TreeItem } from './treeItems.ts';

/** A rename under way: the row, its name before, the text so far, and its version. */
export interface Renaming {
  /** The ID of the row in the tree, which for the model is not the model's ID. */
  readonly id: string;
  readonly original: string;
  readonly value: string;
  readonly expected: Promise<Expected[]>;
  /** Whether it was left while the tree could not be read again (`model/leaving.ts`, #596). */
  readonly left?: boolean;
}

/** What `useInlineRename` renames in, as the shell gives it. */
export interface InlineRenameInput {
  readonly modelId: string;
}

export function useInlineRename(input: InlineRenameInput) {
  const { t } = useTranslation();
  const { modelId } = input;
  const client = useQueryClient();
  const { run, report, leaving, fieldGoes, dropTyping } = useEditingActions();
  const kept = useKept();
  const [renaming, setRenaming] = useState<Renaming | undefined>(undefined);
  // The rename under way, also for a blur that comes after Enter has ended it.
  const session = useRef<Renaming | undefined>(undefined);

  const update = (next: Renaming | undefined) => {
    session.current = next;
    setRenaming(next);
  };

  /** What is typed and would be an edit. */
  const held = useCallback((): Typing | undefined => {
    const current = session.current;
    return current === undefined || current.value === current.original
      ? undefined
      : { field: t('workbench.tree.renameField'), text: current.value };
  }, [t]);

  const change = useCallback((value: string) => {
    const current = session.current;
    if (current !== undefined) {
      update({ ...current, value: nameText(value), left: false });
    }
  }, []);

  const cancel = useCallback(() => {
    update(undefined);
  }, []);

  const commit = useCallback(() => {
    const current = session.current;
    const changed = current !== undefined && current.value !== current.original;
    update(changed && kept ? { ...current, left: true } : undefined);
    if (!changed || kept) {
      return;
    }
    const label = t('editing.labels.rename');
    const goes = fieldGoes();
    current.expected.then(
      ([first]) => {
        if (first === undefined) {
          return;
        }
        const { target, expected } = first;
        const send = () =>
          void run(label, { type: 'rename', target, name: current.value, expected });
        if (goes === undefined) {
          send();
        } else {
          leaving(send, goes);
        }
      },
      (error: unknown) => {
        report(label, error);
      },
    );
  }, [run, report, leaving, fieldGoes, t, kept]);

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
      // Of a rename that the app starts by itself, as of a new object, or of a name that stands no more.
      const before = held();
      if (before !== undefined) {
        dropTyping(before);
      }
      update({ id: rowId, original: name, value: name, expected });
    },
    [modelId, client, held, dropTyping],
  );

  /** The rename as a field that can go; `nameNow` answers the name that its row has now. */
  const field = (nameNow: () => string): LeftField => ({
    held,
    leave: commit,
    giveUp: cancel,
    left: () => session.current?.left === true,
    stands: () => session.current?.original === nameNow(),
  });

  /** The user goes on to rename another row: the name before applies, also when its row is out of sight. */
  const goOn = (nameNow: () => string) => {
    const before = held();
    if (before !== undefined && field(nameNow).stands()) {
      leaving(commit, before);
    }
  };

  return { renaming, start, change, cancel, commit, field, goOn };
}
