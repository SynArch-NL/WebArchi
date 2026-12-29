// What a panel, a list, or a dialog of either shell does while a later read of it gets no answer (#596):
// what it shows was read before, stays (`api/panelReads.ts`), and may be out of date. So it has a note,
// and nothing can be changed in it until it is read again (the owner, 2026-12-28).
//
// The controls in it are told once, by the context here: the fields, buttons, and choosers that the
// panels of a shell share follow `useKept`. A text field is read-only then, and keeps the focus, the
// caret, and what is typed (`model/leaving.ts`); every other control that edits is disabled. What
// only looks, opens, or searches goes on. Everything in a panel goes by all of its reads, as the note
// does: the two always come together.
//
// The note comes below the content, at the lower edge of what scrolls. A panel does not move for it. A
// dialog that lies in the middle of the window grows by the note, so what is above it goes up by half
// the note's height, and back as the note goes. It never covers the control with the focus: what scrolls
// keeps the room of the note free (`useRoomForNote`), also when the note comes over a control that has
// the focus.
//
// It is said once, at one place: what lies in a panel, such as the user properties in the Properties,
// hands its failures over to the panel. So a second one, or another one in its place, does not have the
// note announced again. A dialog is a place of its own, and has one note: for its own reads, and for
// those of the panel that opened it, whose object it edits.
//
// Its button Read Again (#634) makes the reads that failed again, and no other: nothing here reads by
// itself. It leaves the focus where it was at a press, so that a field goes on being typed in. When the
// keys took the focus to it, the focus stays at the place of the note as that goes, and the keys go on
// from there. It is not given to a control: the answer may come at any moment, and a second Enter on the
// button would then submit a dialog or go into a text. Nor does an Enter there go to the dialog around it,
// as the gallery of images takes one from anywhere for its OK. Without a connection the browser makes the
// read itself once it is back, so the note says so and has no button then.
//
// What was never read has no content to keep: `UntilRead.tsx` says so in its place, with the same button.

import { onlineManager, useIsFetching, useQueryClient, type Query } from '@tanstack/react-query';
import {
  createContext,
  useCallback,
  useContext,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from 'react';
import { useTranslation } from 'react-i18next';

import { OFFLINE } from './api/panelReads.ts';
import { messageOf } from './api/queries.ts';
import styles from './KeptContent.module.css';

const NONE: readonly Error[] = [];

/** Why what shows around a control could not be read again; empty when all of it could. */
const KeptContext = createContext(NONE);
/** Hands the failures of a place in a panel over to the panel; nothing outside one. */
const HandOverContext = createContext<
  ((place: string, unanswered: readonly Error[]) => void) | undefined
>(undefined);

/**
 * Whether what a control edits could not be read again, so that it waits; `unanswered` are the failures
 * of the dialog that asks, from `panelReads`.
 */
export function useKept(unanswered = NONE): boolean {
  return useContext(KeptContext).length > 0 || unanswered.length > 0;
}

/** Around controls that edit: why what they edit could not be read again, from `panelReads`. */
export function KeptControls({
  unanswered,
  children,
}: {
  readonly unanswered: readonly Error[];
  readonly children: ReactNode;
}) {
  const around = useContext(KeptContext);
  return (
    <KeptContext.Provider value={unanswered.length === 0 ? around : [...around, ...unanswered]}>
      {children}
    </KeptContext.Provider>
  );
}

/** Around what edits nothing in a panel that waits, such as the question whether to open many views. */
export function GoesOn({ children }: { readonly children: ReactNode }) {
  return <KeptContext.Provider value={NONE}>{children}</KeptContext.Provider>;
}

/** The nearest box around an element that scrolls. */
function scrollerOf(element: Element): HTMLElement | undefined {
  for (let box = element.parentElement; box !== null; box = box.parentElement) {
    if (/auto|scroll/.test(window.getComputedStyle(box).overflowY)) {
      return box;
    }
  }
  return undefined;
}

/** Keeps the room of a note at the lower edge of what scrolls free for the control with the focus. */
function useRoomForNote(note: RefObject<HTMLElement | null>, message: string | undefined): void {
  useLayoutEffect(() => {
    // The place of a note that went, which may have the focus, takes no room.
    const element = message === undefined ? null : note.current;
    const scroller = element === null ? undefined : scrollerOf(element);
    if (element === null || scroller === undefined) {
      return;
    }
    const before = scroller.style.scrollPaddingBottom;
    const makeRoom = () => {
      const { top, height } = element.getBoundingClientRect();
      scroller.style.scrollPaddingBottom = `${String(Math.ceil(height))}px`;
      const focused = document.activeElement;
      if (
        focused !== null &&
        focused !== scroller &&
        scroller.contains(focused) &&
        focused.getBoundingClientRect().bottom > top
      ) {
        focused.scrollIntoView({ block: 'nearest' });
      }
    };
    makeRoom();
    window.addEventListener('resize', makeRoom);
    return () => {
      window.removeEventListener('resize', makeRoom);
      scroller.style.scrollPaddingBottom = before;
    };
  }, [note, message]);
}

/** The button Read Again of a note, which leaves the focus where it was at a press. */
export function ReadAgainButton({
  reading,
  onPress,
}: {
  /** Whether the read is under way, so that a press does nothing. */
  readonly reading: boolean;
  readonly onPress: () => void;
}) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      className={styles.readAgain}
      aria-disabled={reading}
      onMouseDown={(event) => {
        event.preventDefault();
      }}
      onClick={() => {
        if (!reading) {
          onPress();
        }
      }}
    >
      {t(reading ? 'app.readingAgain' : 'app.readAgain')}
    </button>
  );
}

/** Makes the reads that failed with these again. */
function ReadAgain({ failures }: { readonly failures: readonly Error[] }) {
  const client = useQueryClient();
  const failed = {
    predicate: ({ state }: Query) => state.error !== null && failures.includes(state.error),
  };
  return (
    <ReadAgainButton
      reading={useIsFetching(failed) > 0}
      onPress={() => {
        void client.refetchQueries(failed);
      }}
    />
  );
}

const whenOnline = (changed: () => void) => onlineManager.subscribe(changed);
const isOnline = () => onlineManager.isOnline();
/** Whether the browser is online; while it is not, it holds every read and makes it itself later. */
export const useOnline = (): boolean => useSyncExternalStore(whenOnline, isOnline);

/** What is told of a read that failed, with its button, which keeps the place of the focus as it goes. */
export function ReadNote({
  text,
  button,
  atEdge = false,
  className,
}: {
  /** What is told; nothing once it is read. */
  readonly text: string | undefined;
  readonly button: ReactNode;
  /** Whether it lies at the lower edge of what scrolls, over the content. */
  readonly atEdge?: boolean;
  readonly className: string | undefined;
}) {
  const { t } = useTranslation();
  const note = useRef<HTMLDivElement>(null);
  /** Whether the focus is at the note, which then keeps its place until the focus leaves. */
  const [focused, setFocused] = useState(false);
  useRoomForNote(note, atEdge ? text : undefined);
  const withButton = text !== undefined && button !== undefined;
  useLayoutEffect(() => {
    // The button that had the focus is gone.
    if (focused && !withButton && note.current?.contains(document.activeElement) === false) {
      note.current.focus({ preventScroll: true });
    }
  }, [focused, withButton]);
  return text === undefined && !focused ? null : (
    <div
      ref={note}
      tabIndex={focused ? -1 : undefined}
      {...(text === undefined
        ? { className: styles.gone, role: 'group', 'aria-label': t('app.wasReadAgain') }
        : { className })}
      onFocus={() => {
        setFocused(true);
      }}
      onBlur={({ currentTarget }) => {
        // At a change to another window the element keeps the focus of the page.
        setFocused(currentTarget.contains(document.activeElement));
      }}
      onKeyDown={(event) => {
        // It is for the button, or for nothing.
        if (event.key === 'Enter') {
          event.stopPropagation();
        }
      }}
    >
      {text === undefined ? null : (
        <>
          <p role="alert">{text}</p>
          {button}
        </>
      )}
    </div>
  );
}

function Note({ failures }: { readonly failures: readonly Error[] }) {
  const { t } = useTranslation();
  const online = useOnline();
  const [error] = failures;
  const byButton = online && error !== OFFLINE;
  return (
    <ReadNote
      text={
        error === undefined
          ? undefined
          : t('app.notReadAgain', { message: byButton ? messageOf(error) : t('session.offline') })
      }
      button={byButton ? <ReadAgain failures={failures} /> : undefined}
      atEdge
      className={styles.note}
    />
  );
}

/** The note, below the content of a list or a dialog; nothing while all of it could be read. */
export function NotReadAgain({
  unanswered = NONE,
  dialog = false,
}: {
  /** Why the content could not be read again, from `panelReads`. */
  readonly unanswered?: readonly Error[] | undefined;
  /** Whether the content is a dialog's. */
  readonly dialog?: boolean;
}) {
  const around = useContext(KeptContext);
  const byPanel = useContext(HandOverContext);
  const place = useId();
  const handOver = dialog ? undefined : byPanel;
  // One value for the same failures, as each render makes another list.
  const failures = useRef(NONE);
  if (
    failures.current.length !== unanswered.length ||
    unanswered.some((error, at) => error !== failures.current[at])
  ) {
    failures.current = unanswered;
  }
  const { current } = failures;
  useLayoutEffect(() => {
    handOver?.(place, current);
  }, [handOver, place, current]);
  useLayoutEffect(
    () => () => {
      handOver?.(place, NONE);
    },
    [handOver, place],
  );
  return handOver === undefined ? (
    <Note failures={dialog ? [...current, ...around] : current} />
  ) : null;
}

/** The content of a panel, whose other parts can read for themselves, with the note of them all. */
export function KeptContent({
  unanswered,
  children,
}: {
  readonly unanswered: readonly Error[];
  readonly children: ReactNode;
}) {
  const outer = useContext(HandOverContext);
  const [within, setWithin] = useState<ReadonlyMap<string, readonly Error[]>>(new Map());
  const handOver = useCallback((place: string, failures: readonly Error[]) => {
    setWithin((current) =>
      (current.get(place) ?? NONE) === failures ? current : new Map(current).set(place, failures),
    );
  }, []);
  const all = [...unanswered, ...[...within.values()].flat()];
  return (
    <>
      <HandOverContext.Provider value={outer ?? handOver}>
        <KeptControls unanswered={all}>{children}</KeptControls>
      </HandOverContext.Provider>
      <NotReadAgain unanswered={all} />
    </>
  );
}
