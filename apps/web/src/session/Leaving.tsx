// The sign-out, here or everywhere, until the app-api has answered it (ADR-0016, "A sign-out holds
// once the app-api has answered it"; #580), in place of the screens of both shells. The session
// holds until then, so the page says that the user is still signed in, what that means on a
// computer that others use, and asks again by itself and by a button. Who chose everywhere can ask
// for the sign-out of this browser alone in its place. The sign-in screen comes with the answer. The first
// try lets the edits that wait on the page go out before it asks (#612).
// Archi has no counterpart.
//
// The tries are this component's and go with it: a sign-out or a sign-in in another tab puts the
// page to the session that the browser has by then (`attachSessionGuard`), and no try that is under
// way or waits may end that one.

import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { READ_AGAIN_MS } from '../api/answeredAgain.ts';
import { messageOf } from '../api/queries.ts';
import { askForTheEnd, endSession } from './session.ts';
import styles from './Session.module.css';

/** How long a try waits for its answer, and how long after a try that failed the next one starts. */
export const ASK_AGAIN_MS = READ_AGAIN_MS;

interface Tries {
  /** How many tries were started: the next one starts as this grows, in place of one under way. */
  readonly started: number;
  /** Whether the last one is under way. */
  readonly asking: boolean;
  /** Whether it waits for changes of the page: for the edits first, and for a call after the answer. */
  readonly waits?: boolean;
  /** Why the last try that ended failed; none while the first is under way. */
  readonly message?: string;
}

const oneMore = (tries: Tries): Tries => ({
  ...tries,
  started: tries.started + 1,
  asking: true,
  waits: false,
});

export function Leaving({ everywhere }: { readonly everywhere: boolean }) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const [{ started, asking, waits = false, message }, setTries] = useState<Tries>({
    started: 1,
    asking: true,
  });
  /** Whether the user, who chose everywhere, asks for the sign-out of this browser alone by now. */
  const [alone, setAlone] = useState(false);
  const all = everywhere && !alone;

  useEffect(() => {
    let gone = false;
    let next: ReturnType<typeof setTimeout> | undefined;
    const call = new AbortController();
    let limit: ReturnType<typeof setTimeout> | undefined;
    /** For a call for the end. A wait for the changes of the page has a limit of its own, or none (`askForTheEnd`). */
    const limited = () => {
      limit = setTimeout(() => {
        call.abort(new Error(t('session.leaving.noAnswer')));
      }, ASK_AGAIN_MS);
    };
    const waitsNow = (now: boolean) => {
      if (!gone) {
        // What an earlier try said no longer holds: only an answer of the app-api leads here after one.
        setTries(({ started: tried }) => ({ started: tried, asking: true, waits: now }));
      }
    };
    limited();
    void askForTheEnd(all, call.signal, {
      first: started === 1,
      onWait: () => {
        clearTimeout(limit);
        waitsNow(true);
      },
      onAsk: () => {
        if (!gone) {
          limited();
          waitsNow(false);
        }
      },
    })
      .then(
        () => {
          if (!gone) {
            endSession(client, false);
          }
        },
        (error: unknown) => {
          if (!gone) {
            setTries((tries) => ({
              ...tries,
              asking: false,
              waits: false,
              message: messageOf(error),
            }));
            next = setTimeout(() => {
              setTries(oneMore);
            }, ASK_AGAIN_MS);
          }
        },
      )
      .finally(() => {
        clearTimeout(limit);
      });
    return () => {
      gone = true;
      clearTimeout(limit);
      clearTimeout(next);
      call.abort();
    };
  }, [client, all, t, started]);

  return (
    <main className={styles.centered}>
      {message === undefined || waits ? null : (
        <>
          <div role="alert">
            <h1>{t('session.leaving.heading')}</h1>
            <p>{t(all ? 'session.leaving.everywhere' : 'session.leaving.here')}</p>
            <p>{t('session.leaving.shared')}</p>
            <p>{t('session.leaving.error', { message })}</p>
          </div>
          <div className={styles.errorActions}>
            <button
              type="button"
              className={styles.secondary}
              onClick={() => {
                setTries(oneMore);
              }}
            >
              {t('session.retry')}
            </button>
            {all ? (
              <button
                type="button"
                className={styles.secondary}
                onClick={() => {
                  setAlone(true);
                  setTries(oneMore);
                }}
              >
                {t('session.leaving.alone')}
              </button>
            ) : null}
          </div>
        </>
      )}
      <p role="status">
        {waits ? t('session.leaving.changes') : asking ? t('session.leaving.asking') : null}
      </p>
    </main>
  );
}
