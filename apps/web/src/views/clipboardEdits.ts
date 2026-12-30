// Cut, Copy, and Paste of a view's components as both shells make them, rebuilt after Archi's
// diagram editor (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/diagram/
// actions/CopyAction, CutAction, PasteAction, PasteSpecialAction, with CopySnapshot) as the
// classic shell's view editor made them, and moved out of it without a change of behaviour
// (touch-shell-plan §2.8):
// - Copy: the app-api reads the snapshot of the selection once the view's edits under way are
//   done, and the browser's one clipboard of copied components keeps it (`clipboard.ts`);
// - Cut: a copy, and then the selected objects leave the view with what is nested in or attached to
//   them, as one "Cut";
// - Paste and Paste Special: the copy held, at the point pressed or another 10 on, as one
//   "Paste"; the pasted objects are selected, unless the user went on (`model/wentOn.ts`).
// A cut, and a paste right after a copy, hold their place in the line of the edits while they wait for
// the copy's read (`PlaceInOrder`, #498): an edit made meanwhile is sent after them. A paste counts
// as an edit that adds objects from when it is asked for (#476). The copy's read has a time limit; when
// it fails, neither is made, which a notice says (#574).
// Each shell brings the point pressed, the question of Paste Special, and where a failed copy is
// told.

import { canCopySelection, canPasteInto, cutTargets, pasteOf } from '@webarchi/editing';
import type { Point } from '@webarchi/notation';
import type { TFunction } from 'i18next';
import type { RefObject } from 'react';

import { inTime, readSnapshot } from '../api/queries.ts';
import { copyToPaste, holdCopyOf } from './clipboard.ts';
import { deletedScene } from './ownScene.ts';
import type { ViewEdits } from './viewEdits.ts';
import type { Diagram } from '@webarchi/diagram';

type Fields = Readonly<Record<string, unknown>>;

export interface ClipboardInput {
  readonly modelId: string;
  readonly viewId: string;
  readonly edits: Pick<ViewEdits, 'placeInOrder' | 'versionOf' | 'settled' | 'selectWhenShown'>;
  /** The engine that shows the view, with its scene and selection. */
  readonly diagram: RefObject<Diagram | undefined>;
  /** The view as read, which decides what can be copied and pasted. */
  readonly view: () => Fields | undefined;
  /**
   * The point of the view pressed last, where a paste goes; a copy forgets it, and so does a
   * paste that takes it.
   */
  readonly pressed: { current: Point | undefined };
  /** Tells that a copy failed, with the reason; nothing when a copy succeeded since. */
  readonly onCopyFailure: (message: string | undefined) => void;
  readonly t: TFunction;
}

export interface ClipboardEdits {
  /** Copies the selection; answers true when the copy is held. */
  readonly copy: () => Promise<boolean>;
  /** Copies the selection and deletes its objects from the view. */
  readonly cut: () => Promise<void>;
  /** Pastes the copy held, as Paste Special does with `special`. */
  readonly paste: (special?: 'reference' | 'duplicate') => Promise<void>;
  /** Has Paste Special ask its question with `ask`, once the copy made last is read, if it can be pasted. */
  readonly pasteSpecial: (ask: () => void) => Promise<void>;
}

/** The clipboard's edits of the view's selection (see the header). */
export function clipboardEdits(input: ClipboardInput): ClipboardEdits {
  const { modelId, viewId, edits, diagram, view, pressed, onCopyFailure, t } = input;
  const { placeInOrder, versionOf, settled, selectWhenShown } = edits;

  /**
   * The app-api reads the snapshot of the selection, which the clipboard keeps. It answers true when the
   * copy is held, false when there is nothing to copy, and fails when it is not read.
   */
  const readCopy = async (): Promise<boolean> => {
    const ids = diagram.current?.selection().ids ?? [];
    if (!canCopySelection(view(), ids)) {
      return false;
    }
    // The copy forgets the point pressed at once: a press after it, while the snapshot is read,
    // is where the next paste goes.
    pressed.current = undefined;
    // A move by the keys that still rests is made now, and the snapshot is read once all that was asked
    // for so far is done, so that the copy holds it; what waits behind a question out of sight does not
    // count, and is not in the copy (`settled` of the view's edits, #567).
    diagram.current?.flush();
    const before = settled();
    await holdCopyOf(
      before.then(() => inTime((signal) => readSnapshot(modelId, viewId, ids, signal))),
    );
    onCopyFailure(undefined);
    return true;
  };

  /** Copy (CopyAction), which tells the shell when it fails. */
  const copy = async (): Promise<boolean> => {
    try {
      return await readCopy();
    } catch (error: unknown) {
      onCopyFailure(error instanceof Error ? error.message : String(error));
      return false;
    }
  };

  /**
   * Why a paste is not made after a copy or a cut that failed. That one told its own reason, which is not the
   * paste's: it may have failed long before, in another view or model. It need not be the last one, as a later
   * copy may be read since the paste was asked for.
   */
  const copyFailed = () => new Error(t('editing.reasons.copyFailed'));

  return {
    copy,
    /**
     * Cut (CutAction): a copy, and then the selected objects leave the view with what is nested in
     * or attached to them, as one "Cut" in the history.
     */
    cut: async () => {
      const current = diagram.current;
      if (current === undefined) {
        return;
      }
      const figure = current.scene();
      const ids = cutTargets(current.selection().ids, (id) =>
        figure.objects.some((object) => object.id === id),
      );
      // The copy waits for the edits asked for before the cut, which then takes its place after
      // them: the copy does not wait for the cut itself.
      const copied = readCopy();
      const place = placeInOrder();
      const label = t('editing.labels.cut');
      try {
        if (!(await copied)) {
          return;
        }
        // The view shows it at once when its turn comes (#448), on the scene as it is then.
        void place.send(
          label,
          {
            type: 'delete',
            targets: ids.map((id) => ({
              target: { kind: 'component' as const, id },
              expected: versionOf(id),
            })),
          },
          { after: (scene) => ({ scene: deletedScene(scene, ids) }) },
        );
      } catch (error: unknown) {
        place.fail(label, error);
      } finally {
        // Without a copy, the place is given up; after `send`, this does nothing.
        place.end();
      }
    },
    /**
     * Paste and Paste Special (PasteAction, PasteSpecialAction): the copy held, at the point
     * pressed or another 10 on, as one "Paste"; the pasted objects are selected.
     */
    paste: async (special) => {
      const at = pressed.current;
      pressed.current = undefined;
      // Counted as an edit that adds objects from now on, also while it waits for the copy: a
      // gesture asked for after it waits for the pasted objects (#476).
      const place = placeInOrder({ adding: true });
      const label = t('editing.labels.paste');
      try {
        const copied = await copyToPaste();
        if (copied === undefined) {
          place.fail(label, copyFailed());
          return;
        }
        const held = copied.held();
        if (held === undefined || !canPasteInto(held, view(), modelId)) {
          return;
        }
        const { operation, offset } = pasteOf(held, viewId, at, special);
        copied.setOffset(offset);
        let pasted: readonly string[] = [];
        void place
          .send(label, operation, {
            hooks: {
              redone: (wentOn) => {
                selectWhenShown(pasted, wentOn);
              },
            },
          })
          .then((result) => {
            pasted = result?.pasted ?? [];
            selectWhenShown(pasted, place.wentOn);
          });
      } finally {
        // Without a paste, the place is given up, and adds nothing; after `send`, this does nothing.
        place.end();
      }
    },
    pasteSpecial: async (ask) => {
      // Its answer pastes the copy made last by then, so the question is about that one too.
      let last = copyToPaste();
      let copied = await last;
      while (last !== copyToPaste()) {
        last = copyToPaste();
        copied = await last;
      }
      if (copied === undefined) {
        // Not made, as a Paste would not be: there is nothing to ask about (#574).
        placeInOrder().fail(t('editing.labels.paste'), copyFailed());
      } else if (canPasteInto(copied.held(), view(), modelId)) {
        ask();
      }
    },
  };
}
