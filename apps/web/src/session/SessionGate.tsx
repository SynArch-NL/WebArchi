// The gate in front of the screens (ADR-0016; the plan's section 2.6, the slice `session`): the
// web asks for its session once; without one it shows the login in place of the library or the
// workbench and keeps the hash route, so that a link to a view opens that view after the login. A
// user who must change the password sees the change dialog first and nothing else until it
// succeeds. The screens of a session belong to its user and are built anew for another user. Archi
// has no counterpart: the texts and the flow are the web's own.

import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { SessionUser } from '@webarchi/app-api-client';
import { createContext, useContext, useEffect, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { ErrorBoundary } from '../ErrorBoundary.tsx';
import { ChangePasswordDialog } from './ChangePasswordDialog.tsx';
import { LoginScreen } from './LoginScreen.tsx';
import { attachSessionGuard, sessionOptions } from './session.ts';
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

  if (session.isPending) {
    return (
      <p role="status" className={styles.centered}>
        {t('session.checking')}
      </p>
    );
  }
  if (session.isError) {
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
    return <LoginScreen ended={session.data.ended === true} />;
  }
  const { user } = session.data;
  return (
    // The screens are their user's: a session that answers another user without an end between,
    // as on a page that did not hear the change of user in another tab, builds them anew, so that
    // nothing the screens hold of the user before stays (#301).
    <SessionContext.Provider key={user.id} value={user}>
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
