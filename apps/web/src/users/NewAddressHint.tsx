// What the dialog that edits a user says of a changed address, before the change is made (ADR-0017,
// the slice `admin-users`): how the user signs in with it, by the ways to sign in that the
// installation offers, and which sessions the change ends; or that no new address is taken, where the
// installation sends no mail. The app-api decides all three; the dialog says what holds. Both shells
// show it. Archi has no counterpart; the texts are the web's own.

import { useQuery } from '@tanstack/react-query';
import type { SignInMethods } from '@webarchi/app-api-client';
import { useTranslation } from 'react-i18next';

import { methodsOptions } from '../session/session.ts';
import styles from '../session/Session.module.css';
import { useSessionUser } from '../session/SessionGate.tsx';

/**
 * How the user signs in at the new address. The password and the code ask for the code that verifies
 * it, and the provider asks for none. Where the local login is off, they take the first admin alone,
 * at the address that the host has configured: whether the admin who edits their own account is the
 * one, the session says; whether another user is, nothing says, so the text names both.
 */
function signsIn(methods: SignInMethods, self: boolean, localLogin: boolean) {
  if (methods.breakGlass) {
    if (!self) {
      return 'admin.userDialog.newAddress.provider';
    }
    return localLogin
      ? 'admin.userDialog.newAddress.ownFirstAdmin'
      : 'admin.userDialog.newAddress.ownProvider';
  }
  if (methods.provider === null) {
    return self ? 'admin.userDialog.newAddress.ownCode' : 'admin.userDialog.newAddress.code';
  }
  return self
    ? 'admin.userDialog.newAddress.ownCodeOrProvider'
    : 'admin.userDialog.newAddress.codeOrProvider';
}

/**
 * Whether the app-api takes no new address, for want of the mail that verifies it: with the local login
 * on, the code is left out of the ways to sign in for that alone. Where the local login is off, they say
 * nothing of mail, and the refusal does (`MailUnavailable`).
 */
export function useNoNewAddress(): boolean {
  const methods = useQuery(methodsOptions()).data;
  return methods?.password === true && !methods.code;
}

export function NewAddressHint({ self }: { readonly self: boolean }) {
  const { t } = useTranslation();
  const localLogin = useSessionUser()?.localLogin ?? true;
  const methods = useQuery(methodsOptions()).data;
  const name = methods?.provider?.name ?? t('session.login.providerFallback');
  if (useNoNewAddress()) {
    return <p className={styles.hint}>{t('admin.userDialog.newAddress.noMail')}</p>;
  }
  return (
    <p className={styles.hint}>
      {methods === undefined ? null : `${t(signsIn(methods, self, localLogin), { name })} `}
      {self ? t('admin.userDialog.newAddress.ownEnds') : t('admin.userDialog.newAddress.ends')}
    </p>
  );
}
