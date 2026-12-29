// The gate in front of the screens (ADR-0016; the plan's section 2.6, the slice `session`): the
// web asks for its session once; without one it shows the login in place of the library or the
// workbench and keeps the hash route, so that a link to a view opens that view after the login. A
// user who must change the password sees the change dialog first and nothing else until it
// succeeds. The screens of a session belong to its user and are built anew for another user. Archi
// has no counterpart: the texts and the flow are the web's own.
//
// The web reads the session again when the user returns to the window. A read that fails says
// nothing about the session (#580): the page keeps what it shows, with what was typed there, and
// says beside the screens that the app-api does not answer. Only a page that knows nothing of its
// session yet, or no longer since another tab changed it, shows the failure in place of the
// screens. An answer decides as ever: the login after a 401, and the screens of another user anew.
//
// A sign-out takes the screens away at once, and the login shows once the app-api has answered it:
// until then `Leaving.tsx` stands in their place, and the session is not read.

import { onlineManager, useQuery, useQueryClient } from '@tanstack/react-query';
import type { SessionUser } from '@webarchi/app-api-client';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';

import { readFailedAgain, useAnsweredAgain } from '../api/answeredAgain.ts';
import { messageOf } from '../api/queries.ts';
import { ErrorBoundary } from '../ErrorBoundary.tsx';
import { ChangePasswordDialog } from './ChangePasswordDialog.tsx';
import { Leaving } from './Leaving.tsx';
import { LoginScreen } from './LoginScreen.tsx';
import { attachSessionGuard, editLostOptions, sessionOptions } from './session.ts';
import styles from './Session.module.css';

const SessionContext = createContext<SessionUser | undefined>(undefined);

/** The signed-in user within the gate; none where a screen renders without one (a test of it). */
export function useSessionUser(): SessionUser | undefined {
  return useContext(SessionContext);
}

export function SessionGate({ children }: { readonly children: ReactNode }) {
  const { t } = useTranslation();
  const client = useQueryClient();
  useEffect(() => attachSessionGuard(client), [client]);
  const session = useQuery(sessionOptions());
  const { data: editLost = false } = useQuery(editLostOptions());
  useAnsweredAgain(session.isRefetchError, () => {
    readFailedAgain(client);
  });

  if (session.isPending) {
    return (
      <p role="status" className={styles.centered}>
        {t('session.checking')}
      </p>
    );
  }
  // Without anything read before: a later read that fails keeps the state that the page has.
  if (session.isLoadingError) {
    return (
      <div role="alert" className={styles.centered}>
        <p>{t('session.failed', { message: session.error.message })}</p>
        <button
          type="button"
          className={styles.secondary}
          onClick={() => {
            void session.refetch();
          }}
        >
          {t('session.retry')}
        </button>
      </div>
    );
  }
  if (session.data.kind === 'anonymous') {
    return <LoginScreen ended={session.data.ended === true} editLost={editLost} />;
  }
  if (session.data.kind === 'leaving') {
    return <Leaving everywhere={session.data.everywhere} />;
  }
  const { user } = session.data;
  // A read that waits for the browser's connection has no answer either, and no error yet. One
  // that waits for the user to return to the window, before its second try, says nothing.
  const offline = session.isPaused && !onlineManager.isOnline();
  const unanswered = offline
    ? t('session.offline')
    : session.isError
      ? messageOf(session.error)
      : undefined;
  return (
    // The screens are their user's: a session that answers another user without an end between,
    // as on a page that did not hear the change of user in another tab, builds them anew, so that
    // nothing the screens hold of the user before stays (#301).
    <SessionContext.Provider key={user.id} value={user}>
      {unanswered === undefined ? null : <Unanswered message={unanswered} />}
      {user.mustChangePassword ? (
        // Nothing else until the password is changed: every other route answers 403 until then.
        <ChangePasswordDialog
          forced
          hasPassword={user.hasPassword}
          currentRequired={user.currentPasswordRequired}
          onClose={() => undefined}
        />
      ) : (
        // Within what is built anew per user: a screen that failed is that user's, and goes with
        // the session's end or the change of user, as the screens do (#328).
        <ErrorBoundary>{children}</ErrorBoundary>
      )}
    </SessionContext.Provider>
  );
}

/**
 * Says over the screens of both shells that the app-api does not answer, for as long as it does
 * not: the status panel says it in the library alone. The user can put it away, as it lies over
 * the screens; the next failure after an answer shows it again.
 *
 * An open sheet or picker of the touch shell leaves the rest of the page inert. In the body, as
 * React Aria's top layer, the message stays usable beside it, and a press on it is none outside the
 * sheet, which would close that with what was typed.
 *
 * While a dialog of the browser (`showModal`) is open, everything outside it is inert, this message
 * too: it shows dimmed behind the dialog, cannot be put away, and a screen reader does not find it
 * until the dialog closes. So the user who must change the password first, in a dialog that does
 * not close, never hears it. That is left so: the dialog keeps what was typed and tells itself when
 * what it sends fails, and a message moved into whichever dialog is open would come and go with it.
 */
function Unanswered({ message }: { readonly message: string }) {
  const { t } = useTranslation();
  const [dismissed, setDismissed] = useState(false);
  return dismissed
    ? null
    : createPortal(
        <div role="alert" data-react-aria-top-layer="true" className={styles.unanswered}>
          <p>{t('session.unanswered', { message })}</p>
          <button
            type="button"
            className={styles.secondary}
            onClick={() => {
              setDismissed(true);
            }}
          >
            {t('editing.dismiss')}
          </button>
        </div>,
        document.body,
      );
}
