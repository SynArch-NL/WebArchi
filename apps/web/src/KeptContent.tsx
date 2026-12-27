// The note of a panel, a list, or a dialog of either shell while a later read of it gets no answer
// (#596): what it shows was read before, stays (`api/panelReads.ts`), and may be out of date. The
// note comes below the content, at the lower edge of what scrolls. A panel does not move for it. A
// dialog that lies in the middle of the window grows by the note, so what is above it goes up by half
// the note's height, and back as the note goes.
//
// It never covers the control with the focus: what scrolls keeps the room of the note free
// (`useRoomForNote`), also when the note comes over a control that has the focus.
//
// It is said once, at one place: what lies in a panel, such as the user properties in the Properties,
// hands its failures over to the panel. So a second one, or another one in its place, does not have the
// note announced again. Nor does a panel tell of a read that the shell tells of above the panels, the
// open model's (`model/OpenModel.tsx`). A dialog is a place of its own, also when a panel opened it, and
// has one note.
//
// The controls in the panel are told too (`useKept`), each of the read of its own object alone: they do
// not take an own edit back that the panel does not show yet (`api/panelReads.ts`).

import {
  createContext,
  useCallback,
  useContext,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { useTranslation } from 'react-i18next';

import { OFFLINE } from './api/panelReads.ts';
import { messageOf } from './api/queries.ts';
import styles from './KeptContent.module.css';

/** What is told around a place. */
interface Told {
  /** The failure that the shell tells of. */
  readonly byShell?: Error | undefined;
  /** Hands the failures of a place in a panel over to the panel; none when it has none. */
  readonly byPanel?: (place: string, unanswered: readonly Error[]) => void;
}

const NOTHING: Told = {};
const NONE: readonly Error[] = [];
const ToldContext = createContext<Told>(NOTHING);

/** Around what a shell shows: the failure that it tells of itself, if any. */
export function ToldByShell({
  error,
  children,
}: {
  readonly error: Error | undefined;
  readonly children: ReactNode;
}) {
  const told = useMemo(() => ({ byShell: error }), [error]);
  return <ToldContext.Provider value={told}>{children}</ToldContext.Provider>;
}

const KeptContext = createContext(false);

/** Whether the object that a control shows could not be read again, so that it shows an older state. */
export const useKept = (): boolean => useContext(KeptContext);

/** Around the controls of an object: why it could not be read again, from `panelReads`. */
export function KeptControls({
  unanswered,
  children,
}: {
  readonly unanswered: readonly Error[];
  readonly children: ReactNode;
}) {
  return <KeptContext.Provider value={unanswered.length > 0}>{children}</KeptContext.Provider>;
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
    const element = note.current;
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

function Note({ error }: { readonly error: Error | undefined }) {
  const { t } = useTranslation();
  const note = useRef<HTMLParagraphElement>(null);
  const message =
    error === undefined ? undefined : error === OFFLINE ? t('session.offline') : messageOf(error);
  useRoomForNote(note, message);
  return message === undefined ? null : (
    <p ref={note} role="alert" className={styles.note}>
      {t('app.notReadAgain', { message })}
    </p>
  );
}

/** The note, below the content of a list or a dialog; nothing while all of it could be read. */
export function NotReadAgain({
  unanswered,
  dialog = false,
}: {
  /** Why the content could not be read again, from `panelReads`. */
  readonly unanswered: readonly Error[];
  /** Whether the content is a dialog's. */
  readonly dialog?: boolean;
}) {
  const { byShell, byPanel } = useContext(ToldContext);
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
    <Note error={current.find((error) => dialog || error !== byShell)} />
  ) : null;
}

/**
 * The content of a panel in which other parts read for themselves, with the note of them all. Its
 * controls are told of its own reads.
 */
export function KeptContent({
  unanswered,
  children,
}: {
  readonly unanswered: readonly Error[];
  readonly children: ReactNode;
}) {
  const told = useContext(ToldContext);
  const [within, setWithin] = useState<ReadonlyMap<string, readonly Error[]>>(new Map());
  const byPanel = useCallback((place: string, failures: readonly Error[]) => {
    setWithin((current) =>
      (current.get(place) ?? NONE) === failures ? current : new Map(current).set(place, failures),
    );
  }, []);
  const around = useMemo(() => ({ byPanel, ...told }), [byPanel, told]);
  return (
    <>
      <ToldContext.Provider value={around}>
        <KeptControls unanswered={unanswered}>{children}</KeptControls>
      </ToldContext.Provider>
      <NotReadAgain unanswered={[...unanswered, ...[...within.values()].flat()]} />
    </>
  );
}
