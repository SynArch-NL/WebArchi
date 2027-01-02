// A dialog shown as a modal when it mounts, with the focus on its first control or on `first`, and
// given back to its opener after. It is the one way that a modal `<dialog>` opens, in both shells: a
// lint rule refuses `showModal()` elsewhere (#305). In the touch shell, back cancels it as Escape
// does (#220).
//
// It is also the one way that such a dialog is cancelled and keeps the keys pressed in it. The component
// says what its Cancel does, and its own keys, and spreads what the hook gives on its `<dialog>`; the
// same lint rule refuses an `onCancel`, an `onKeyDown`, and a `ref` there. So every dialog answers these
// alone (#595):
// - its own `cancel`, not the one of a file input in it, whose chooser the user left, nor the one of a
//   question within it: React passes both on to the `onCancel` of every dialog around them;
// - an Escape that no control took. One of an input method does not come here (`compositionKeys.ts`).
// And one close request of the browser ends one dialog, also when the browser cancels several.
//
// The component alone ends its dialog, by unmounting it: its Cancel does so, or waits, as in one that
// saves. A browser lets a page hold a `cancel` back only a few times between two actions of the user:
// in Chromium the second or third Escape in a row sends one that cannot be prevented, and closes the
// dialog. So that no dialog goes while its component is there and its panel is in sight (#595):
// - Escape does not get to the browser: the dialog that has the focus answers it, and the one on top
//   while no control has the focus;
// - a dialog that the browser closes all the same is shown again at once, with its fields as they
//   were and the focus where it was, so that what it waits for is still told.
//
// A dialog is modal only while it is on the page, and dockview takes a panel off the page when another
// tab comes in front of it, and for a moment when the panel is moved to another area (#573). Off the
// page the browser refuses to open a dialog, and it ends the modal state of an open one, of which only
// the attribute `open` is left. So a dialog of a panel behind another tab opens once the panel is in
// sight, one whose panel goes behind another tab opens again when the panel comes back, and one whose
// panel is moved opens again at its new place, each with its fields and the focus as they were. While
// its panel is out of sight a dialog answers nothing: no Escape, and nothing that the browser sends.
// The attribute is taken away and the dialog is not closed: that is no answer to it, and tells nobody
// of one by a `close`.
//
// A question that an edit waits for and that is no dialog, as a menu, asks `useTopDialog`: it waits for a
// dialog that asks the user something, which a press in that would otherwise close, and lies over one
// that waits itself, as that may wait for the edit of the question (#644).
//
// A question follows a read, so it can come over an open sheet or menu of the touch shell. React Aria
// closes those at a press outside them, and such a press does nothing else; a menu it also closes when
// the focus leaves it. An element with the attribute `data-react-aria-top-layer` does not count as
// outside, nor does what lies in it. Every dialog has the attribute, so one press answers the question,
// and what lies under it stays as it was (#618). It means nothing to the classic shell, which has
// nothing of React Aria.

import {
  useEffect,
  useEffectEvent,
  useRef,
  useSyncExternalStore,
  type KeyboardEventHandler,
  type RefObject,
} from 'react';

import { useDialogBackLayer } from '../shells/backLayers.tsx';
import { useInSight } from '../shells/inSight.tsx';

/** What the hook gives a modal dialog, which its component spreads: `<dialog {...modal}>`. */
export interface ModalDialogProps {
  readonly ref: RefObject<HTMLDialogElement | null>;
  /** Keeps the keys in the dialog, and answers Escape. */
  readonly onKeyDown: KeyboardEventHandler<HTMLDialogElement>;
  /** Tells React Aria that the dialog lies over its sheets and menus, and is not outside them. */
  readonly 'data-react-aria-top-layer': 'true';
}

/** What a component can say of its modal dialog besides its Cancel. */
export interface ModalDialogOptions {
  /** The control that has the focus when the dialog opens, in place of the first one. */
  readonly first?: RefObject<HTMLElement | null>;
  /** The dialog's own keys, such as Enter: it gets every key but the Escape that cancels it. */
  readonly onKeyDown?: KeyboardEventHandler<HTMLDialogElement>;
  /**
   * Whether the dialog is open while an edit that it asked for is under way, as that of an import, or the
   * gallery of images after its Delete. That edit has its place in the line behind others, and one of those
   * may ask the user something first.
   */
  readonly waits?: boolean;
}

/** A modal dialog whose component is there, and what shows it, also when the browser closed it. */
interface Shown {
  readonly element: HTMLDialogElement;
  readonly show: () => void;
  /** Whether it waits for the edit that it asked for (`ModalDialogOptions.waits`). */
  readonly waits: () => boolean;
}

/**
 * The modal dialogs of the page in the order that they opened in last, as a browser puts one that opens
 * over those that are open: the last one is on top.
 */
let dialogs: readonly Shown[] = [];
/** Who hears of a dialog that opens or goes, or that begins or ends to wait. */
const listeners = new Set<() => void>();

/** Takes a dialog out of those of the page, or puts it on top of them. */
function place(shown: Shown, onTop: boolean): void {
  dialogs = [...dialogs.filter((each) => each !== shown), ...(onTop ? [shown] : [])];
  tell();
}

function tell(): void {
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
 * The modal dialog on top, of any panel in sight, as everything outside it is inert; and whether it asks the
 * user something, or waits for its edit.
 */
export function useTopDialog(): {
  readonly element: HTMLDialogElement | undefined;
  readonly asks: boolean;
} {
  const element = useSyncExternalStore(listen, () => dialogs.at(-1)?.element);
  const asks = useSyncExternalStore(listen, () => dialogs.at(-1)?.waits() === false);
  return { element, asks };
}

/** Those that are in the page: React tells a component that it has gone after taking it out. */
function inPage(): Shown[] {
  return dialogs.filter(({ element }) => element.isConnected);
}

/** The dialogs that were under one that has answered the browser, which do not answer in the same go. */
let spared: readonly Shown[] = [];

/** Spares the dialogs under the one on top until the browser's next task. */
function spareThoseUnder(): void {
  spared = inPage().slice(0, -1);
  setTimeout(() => {
    spared = [];
  });
}

/** An Escape that is for a dialog: no control took it. */
function isEscape(event: KeyboardEvent): boolean {
  return event.key === 'Escape' && !event.defaultPrevented;
}

/**
 * Shows the dialog that takes the props returned.
 * @param cancel what Cancel does: it ends the dialog, or does nothing while the dialog has to wait
 */
export function useModalDialog(
  cancel: () => void,
  { first, onKeyDown: ownKeys, waits = false }: ModalDialogOptions = {},
): ModalDialogProps {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancelled = useEffectEvent(cancel);
  useDialogBackLayer(dialog);
  const inSight = useInSight();
  const inSightNow = useRef(inSight);
  inSightNow.current = inSight;
  /** What had the focus when the dialog opened, the first time when it opens again. */
  const opener = useRef<Element | null>(null);
  /** What has the focus in the dialog, or had it last, also before it went with its panel. */
  const focused = useRef<HTMLElement | null>(null);
  const waitsNow = useRef(waits);
  useEffect(() => {
    waitsNow.current = waits;
    tell();
  }, [waits]);
  useEffect(() => {
    const element = dialog.current;
    if (element === null || !inSight) {
      return;
    }
    opener.current ??= document.activeElement;
    /** Whether the `cancel` before a `close` was answered, so that the `close` asks nothing more. */
    let answered = false;
    const shown: Shown = {
      element,
      waits: () => waitsNow.current,
      show() {
        const before = focused.current;
        place(shown, true);
        if (!element.open) {
          if (typeof element.showModal === 'function') {
            element.showModal();
          } else {
            element.setAttribute('open', '');
          }
        }
        first?.current?.focus();
        // Without effect on a control that can no longer take it, such as a button disabled since.
        before?.focus();
      },
    };
    const isOnTop = () => inPage().at(-1) === shown;
    const onFocus = ({ target }: FocusEvent) => {
      if (target instanceof HTMLElement) {
        focused.current = target;
      }
    };
    const onCancel = (event: Event) => {
      // Not the one of a file input in the dialog, which bubbles.
      if (event.target !== element) {
        return;
      }
      event.preventDefault();
      answered = !event.cancelable;
      // Chromium cancels and closes the dialog under one that it closed and that was shown again in
      // the same go. What the user asks is for the dialog on top alone, which can have gone before
      // the browser comes to the one under it.
      if (isOnTop() && !spared.includes(shown)) {
        // The browser stops at a `cancel` that is prevented, so the next one is another request.
        if (!event.cancelable) {
          spareThoseUnder();
        }
        cancelled();
      }
    };
    const onClose = () => {
      // One that is open again before its `close` comes, as after its panel was moved, is as it was.
      const asked = answered || element.open;
      const wasOnTop = isOnTop();
      answered = false;
      // With those under it that the browser closed too, in their order, so that it is on top again.
      for (const each of inPage()) {
        if (!each.element.open) {
          each.show();
        }
      }
      if (!asked && wasOnTop) {
        cancelled();
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (isEscape(event) && isOnTop()) {
        event.preventDefault();
        cancelled();
      }
    };
    element.addEventListener('focusin', onFocus);
    element.addEventListener('cancel', onCancel);
    element.addEventListener('close', onClose);
    // After React's own, so that the keys pressed in a dialog do not come here.
    document.addEventListener('keydown', onKeyDown);
    shown.show();
    // A panel that is moved leaves the page and is back within one task, so it is in sight all along:
    // what tells is that the dialog came into the page again.
    const moves = new MutationObserver((changes) => {
      const cameBack = changes.some(({ addedNodes }) =>
        [...addedNodes].some((node) => node.contains(element)),
      );
      if (cameBack && element.isConnected) {
        element.removeAttribute('open');
        shown.show();
      }
    });
    moves.observe(document, { childList: true, subtree: true });
    return () => {
      moves.disconnect();
      element.removeEventListener('focusin', onFocus);
      element.removeEventListener('cancel', onCancel);
      element.removeEventListener('close', onClose);
      document.removeEventListener('keydown', onKeyDown);
      place(shown, false);
      if (!inSightNow.current) {
        // Out of sight with its panel, and not ended: the focus stays where the user went.
        element.removeAttribute('open');
      } else if (opener.current instanceof HTMLElement) {
        opener.current.focus();
      }
    };
  }, [first, inSight]);
  return {
    ref: dialog,
    'data-react-aria-top-layer': 'true',
    onKeyDown(event) {
      // The keys of a modal dialog stay in it: React passes them on to the components that render it,
      // such as the model tree, whose Enter would cancel the activation of a button here, and to the
      // workbench's Undo and Redo keys.
      event.stopPropagation();
      if (isEscape(event.nativeEvent)) {
        event.preventDefault();
        cancel();
      } else {
        ownKeys?.(event);
      }
    },
  };
}
