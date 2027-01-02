// The turn of a menu that asks what an edit waits for, as that of the Magic Connector (#644). The questions of
// one view come one after the other (`ask` of `views/viewEdits.ts`, #619). Others can come with them: those
// of a view in an area beside this one, which has a line of its own, and the dialogs that the user opens.
// Only one shows at a time, as the press that answers it would close a menu beside it:
// - of two such menus, the one that came first;
// - of such a menu and one that the user has open, such as that of the model tree, the user's;
// - of a menu and a modal dialog that asks something, the dialog, whichever came first;
// - over a dialog that waits for its edit, such as that of an import, the menu: the edit may have its place
//   behind that of the menu, so neither would end if the menu waited for the dialog.
// The next one comes after the press that ended the one before it. That press gives the focus to what it
// meets, after the menu heard of it, so a menu that opened during it would be open without its keys.

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { useTopDialog } from '../dialog/useModalDialog.ts';

/** The menus that are there, whether they show or wait, in the order in which they came. */
let line: readonly object[] = [];
const listeners = new Set<() => void>();

function setLine(next: readonly object[]): void {
  line = next;
  for (const listener of listeners) {
    listener();
  }
}

function listen(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Whether a menu shows now, and the dialog that it then lies over. One that asks nothing was opened by the
 * user, so it always shows.
 */
export function useTurnToAsk(asks: boolean): {
  readonly isTurn: boolean;
  readonly over: HTMLDialogElement | undefined;
} {
  const [menu] = useState(() => ({}));
  const leaving = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    // React's strict mode takes a component away and puts it back at once.
    clearTimeout(leaving.current);
    if (!line.includes(menu)) {
      setLine([...line, menu]);
    }
    return () => {
      // After the press that ended the menu, whose events come in one task.
      leaving.current = setTimeout(() => {
        setLine(line.filter((each) => each !== menu));
      });
    };
  }, [menu]);
  const isFirst = useSyncExternalStore(listen, () => line[0] === menu);
  const dialog = useTopDialog();
  return asks
    ? { isTurn: isFirst && !dialog.asks, over: dialog.element }
    : { isTurn: true, over: undefined };
}
