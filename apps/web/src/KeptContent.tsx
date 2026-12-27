// The note of a panel, a list, or a dialog of either shell while a later read of it gets no answer
// (#596): what it shows was read before, stays (`api/panelReads.ts`), and may be out of date. The
// note comes below the content, at the lower edge of what scrolls, so that nothing of the content
// moves under a finger or the caret as it comes and goes.
//
// It is said once. What lies in a panel that has the note, such as the user properties in the
// Properties, adds none; nor does what shows a read that the shell tells of above the panels, the
// open model's (`model/OpenModel.tsx`). A dialog is a place of its own, also when a panel opened it.

import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { messageOf } from './api/queries.ts';
import styles from './KeptContent.module.css';

/** What is told already around a place. */
interface Told {
  /** The failure that the shell tells of. */
  readonly byShell?: Error | undefined;
  /** Whether the panel around the place has the note. */
  readonly byPanel?: boolean;
}

const NOTHING: Told = {};
const ToldContext = createContext<Told>(NOTHING);

/** The failure that a place has to tell of, after what is told around it. */
const untold = (unanswered: readonly Error[], told: Told): Error | undefined =>
  told.byPanel === true ? undefined : unanswered.find((error) => error !== told.byShell);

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
  const { t } = useTranslation();
  const around = useContext(ToldContext);
  const error = untold(unanswered, dialog ? NOTHING : around);
  return error === undefined ? null : (
    <p role="alert" className={styles.note}>
      {t('app.notReadAgain', { message: messageOf(error) })}
    </p>
  );
}

/** The content of a panel in which other parts read for themselves, with the note of them all. */
export function KeptContent({
  unanswered,
  children,
}: {
  readonly unanswered: readonly Error[];
  readonly children: ReactNode;
}) {
  const told = useContext(ToldContext);
  const byPanel = told.byPanel === true || untold(unanswered, told) !== undefined;
  const within = useMemo(() => ({ ...told, byPanel }), [told, byPanel]);
  return (
    <>
      <ToldContext.Provider value={within}>{children}</ToldContext.Provider>
      <NotReadAgain unanswered={unanswered} />
    </>
  );
}
