// The turn of a menu that asks what an edit waits for, as that of the Magic Connector (#644). The questions of
// one view come one after the other (`ask` of `views/viewEdits.ts`, #619). Others can come with them: those
// of a view in an area beside this one, which has a line of its own, and the dialogs that the user opens.
// Only one shows at a time, as the press that answers it would close a menu beside it:
// - of two such menus, the one that came first;
// - of a menu and a modal dialog that asks something, the dialog, whichever came first;
// - over a dialog that waits for its edit, such as that of an import, the menu: the edit may have its place
//   behind that of the menu, so neither would end if the menu waited for the dialog.

import { useEffect, useState, useSyncExternalStore } from 'react';

import { useTopDialog } from '../dialog/useModalDialog.ts';

/** The menus that ask, in the order in which they came. */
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

/** Whether a menu shows now, and the dialog that it then lies over; one that asks nothing always shows. */
export function useTurnToAsk(asks: boolean): {
  readonly isTurn: boolean;
  readonly over: HTMLDialogElement | undefined;
} {
  const [menu] = useState(() => ({}));
  useEffect(() => {
    if (!asks) {
      return;
    }
    setLine([...line, menu]);
    return () => {
      setLine(line.filter((each) => each !== menu));
    };
  }, [asks, menu]);
  const isFirst = useSyncExternalStore(listen, () => line[0] === menu);
  const dialog = useTopDialog();
  return asks
    ? { isTurn: isFirst && !dialog.asks, over: dialog.element }
    : { isTurn: true, over: undefined };
}
