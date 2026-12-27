// The part of a dialog of the administration that asks for the current password, to confirm another
// way to sign in to one's own account (ADR-0017, the slice `admin-users`): a changed address
// (`UserDialog.tsx`) or a linked identity (`AttemptsPanel.tsx`). The app-api decides whether it needs
// the password; the dialogs ask where it does, and tell an admin who has none, or who does not know
// it where no code sets another, what to do. Both shells show the same dialogs. Archi has no
// counterpart; the texts are the web's own.

import { useQuery } from '@tanstack/react-query';
import type { SessionUser, SignInMethods } from '@webarchi/app-api-client';
import { useTranslation } from 'react-i18next';

import { CurrentPasswordField } from '../session/CurrentPassword.tsx';
import { methodsOptions } from '../session/session.ts';
import styles from '../session/Session.module.css';
import { useSessionUser } from '../session/SessionGate.tsx';

/**
 * How an admin without a password makes the change all the same, by what the session and the
 * installation offer: a first password now, or after a sign-in with a code; else another admin. The
 * host sets the password of the first admin (the break-glass, ADR-0016), so it is named to whom a
 * password signs in and no code reaches: without mail, and to the first admin where the local login
 * is off.
 */
function wayWithout(user: SessionUser, methods: SignInMethods | undefined) {
  if (!user.localLogin) {
    return 'session.confirm.anotherAdmin';
  }
  if (!user.currentPasswordRequired) {
    return 'session.confirm.setFirst';
  }
  if (methods?.code === true) {
    return 'session.confirm.signInFirst';
  }
  return methods === undefined ? 'session.confirm.anotherAdmin' : 'session.confirm.onTheHost';
}

/**
 * The confirmation of another way to sign in to one's own account: the current password, or for an
 * account without one how the change is made all the same.
 */
export function OwnAccountConfirmation({
  value,
  onChange,
}: {
  readonly value: string;
  readonly onChange: (value: string) => void;
}) {
  const { t } = useTranslation();
  const user = useSessionUser();
  const methods = useQuery(methodsOptions()).data;
  if (user?.hasPassword === false) {
    return (
      <p role="note" className={styles.hint}>
        {t('session.confirm.without')} {t(wayWithout(user, methods))}
      </p>
    );
  }
  return (
    <>
      <p className={styles.hint}>{t('session.confirm.hint')}</p>
      <CurrentPasswordField value={value} onChange={onChange} />
      {methods?.code === false && user !== undefined ? (
        // No code is offered, without mail or with the local login off, so none sets another password.
        <p role="note" className={styles.hint}>
          {user.localLogin ? t('session.confirm.unknownOnTheHost') : t('session.confirm.unknown')}
        </p>
      ) : null}
    </>
  );
}
