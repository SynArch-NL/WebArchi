// What shows in the place of a list until it is read, in both shells (#562): that it is being read, or
// why it could not be, with the button Read Again of the notes (`KeptContent.tsx`). So a list that could
// not be read, such as the property keys that New Multiple... offers, never shows as one that has
// nothing, and the user need not go away and come back for it. What was read once stays when a later read
// fails, with a note below it.
//
// The failure stays while the read is made again, as it does in a note, with "Reading…" on the button: the
// message does not come and go with each press, and the keys keep their place at the button. TanStack Query
// forgets it by then, as a query without an answer starts anew, so it is kept here.

import type { UseQueryResult } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { messageOf } from './api/queries.ts';
import { ReadAgainButton, ReadNote, useOnline } from './KeptContent.tsx';
import styles from './KeptContent.module.css';

/** A read as a component gets it from its query, as far as this needs it. */
export type FirstRead<Data extends object = object> = Pick<
  UseQueryResult<Data>,
  'data' | 'error' | 'fetchStatus'
> & { readonly refetch: () => unknown };

/** Goes with the first answer; what was read shows from then on, whatever a later read gets. */
export function UntilRead({
  read,
  reading,
  failed,
  className,
}: {
  readonly read: FirstRead;
  /** What is said while it is read for the first time; nothing without it. */
  readonly reading?: string;
  /** What is said when it could not be read, with why. */
  readonly failed: (message: string) => string;
  /** The class of a text in this place, for its room. */
  readonly className?: string | undefined;
}) {
  const { t } = useTranslation();
  const online = useOnline();
  const [last, setLast] = useState<Error | undefined>(undefined);
  const unread = read.data === undefined;
  const failure = unread ? (read.error ?? last) : undefined;
  if (failure !== last) {
    setLast(failure);
  }
  // A read that the browser holds as it is offline has not failed, and gets no answer either.
  const offline = unread && !online && (failure !== undefined || read.fetchStatus === 'paused');
  const why = offline ? t('session.offline') : failure && messageOf(failure);
  return (
    <>
      {unread && why === undefined && reading !== undefined ? (
        <p role="status" className={className}>
          {reading}
        </p>
      ) : null}
      <ReadNote
        text={why === undefined ? undefined : failed(why)}
        button={
          offline ? undefined : (
            <ReadAgainButton
              reading={read.fetchStatus === 'fetching'}
              onPress={() => {
                read.refetch();
              }}
            />
          )
        }
        className={[styles.unread, className].filter(Boolean).join(' ')}
      />
    </>
  );
}
