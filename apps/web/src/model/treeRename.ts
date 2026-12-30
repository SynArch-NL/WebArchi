// Renaming in the model tree, as Archi's tree renames (RenameAction, TreeModelViewer's cell editor,
// TreeTextCellEditor, RenameCommandHandler): it starts only by F2 or Rename..., never by a click;
// it edits the stored name of one object; Enter or leaving the field applies it, Escape cancels
// it; line breaks and characters that XML cannot hold are left out; an unchanged name makes no
// edit. The version that the rename expects is read when the rename starts, so that a change by someone else
// since conflicts; the rename waits for it in its place (#567). The name that is read with it has to be the
// one that the row shows, or one that the user's own edits can have given since the row was read, whichever
// way (#677): any other is someone else's, and a conflict. A name that is typed as the tree goes, as
// it could not be read again, or as another row is renamed, follows the rule of the fields
// (`model/leaving.ts`): the user's own rename of another row is going on to something else, and that of a
// new object, which the app starts, is not. The classic shell's model tree renames with it; the touch
// shell renames an object in its details (`useRenameSelection` of `propertyEdits.ts`).

import { useQueryClient } from '@tanstack/react-query';
import { nameText, targetOf } from '@webarchi/editing';
import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { nextEventSequence } from '../api/queries.ts';
import type { Typing } from '../editing/droppedTyping.ts';
import { useEditingActions } from '../editing/EditingContext.tsx';
import {
  OperationFailure,
  readCurrent,
  type Current,
  type Expected,
} from '../editing/operations.ts';
import { useKept } from '../KeptContent.tsx';
import type { LeftField } from './leaving.ts';
import { canRename, nameOf, type TreeItem } from './treeItems.ts';

/** A rename under way: the row, its name before, the text so far, and what is stored. */
export interface Renaming {
  /** The ID of the row in the tree, which for the model is not the model's ID. */
  readonly id: string;
  readonly original: string;
  readonly value: string;
  readonly target: Expected['target'];
  /** Its version and its name, as read when the rename started. */
  readonly stored: Promise<Current>;
  /** Whether that name is the one that the row shows, or can be the user's own. */
  readonly expects: (name: string) => boolean;
  /** Whether it was left while the tree could not be read again (`model/leaving.ts`, #596). */
  readonly left?: boolean;
}

/** What `useInlineRename` renames in, as the shell gives it. */
export interface InlineRenameInput {
  readonly modelId: string;
  /** When the read began that gave a row, by its ID, in the order of events (`readStartOf`). */
  readonly readFrom: (rowId: string) => number | undefined;
}

export function useInlineRename(input: InlineRenameInput) {
  const { t } = useTranslation();
  const { modelId, readFrom } = input;
  const client = useQueryClient();
  const { run, ask, leaving, dropTyping, ownTexts } = useEditingActions();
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
    const known = { type: 'rename', target: current.target, name: current.value } as const;
    void run(
      t('editing.labels.rename'),
      async (_left, movedOn) => {
        const { name, expected } = await current.stored;
        if (!current.expects(name)) {
          throw new OperationFailure(409, {
            code: 'ConflictingChange',
            message: `${current.id} no longer has the name that its row shows`,
          });
        }
        return movedOn({ ...known, expected });
      },
      undefined,
      undefined,
      undefined,
      undefined,
      ask(undefined, { operation: { ...known, expected: '' } }),
    );
  }, [run, ask, t, kept]);

  const readStored = useCallback(
    async (item: TreeItem) => {
      const stored = (await readCurrent(modelId, client, [item])).get(item.id);
      if (stored === undefined) {
        throw new OperationFailure(404, {
          code: 'ObjectNotFound',
          message: `The model has no ${item.kind} ${item.id}`,
        });
      }
      return stored;
    },
    [modelId, client],
  );

  const start = useCallback(
    /** `known`: the version as an edit just answered it, such as the create of a new object. */
    (item: TreeItem, rowId: string, known?: Expected) => {
      const target = known?.target ?? targetOf(item);
      if (target === undefined || !canRename(item)) {
        return;
      }
      const name = nameOf(item);
      const [shown, began] = [readFrom(rowId), nextEventSequence()];
      const stored = known === undefined ? readStored(item) : Promise.resolve({ ...known, name });
      // A failed read shows when the rename is applied.
      stored.catch(() => undefined);
      // Of a rename that the app starts by itself, as of a new object, or of a name that stands no more.
      const before = held();
      if (before !== undefined) {
        dropTyping(before);
      }
      update({
        id: rowId,
        original: name,
        value: name,
        target,
        stored,
        expects: (text) =>
          text === name || ownTexts.mayHaveGiven({ target, field: 'name', text }, shown, began),
      });
    },
    [readFrom, readStored, ownTexts, held, dropTyping],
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
