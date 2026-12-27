// The current password in a dialog (ADR-0017): its field, and what the web says when the app-api
// refuses it. The change of the own password asks for it (`ChangePasswordDialog.tsx`), and so does
// another way to sign in to one's own account (`users/OwnAccountConfirmation.tsx`).

import { AppApiError } from '@webarchi/app-api-client';
import type { TFunction } from 'i18next';
import type { Ref } from 'react';
import { useTranslation } from 'react-i18next';

import styles from './Session.module.css';
import { tooManyMessage } from './tooManyAttempts.ts';

/** The text for a refused current password, with the wait after too many; undefined for another error. */
export function currentPasswordMessage(error: unknown, t: TFunction): string | undefined {
  const tooMany = tooManyMessage(error, t);
  if (tooMany !== undefined || !(error instanceof AppApiError)) {
    return tooMany;
  }
  switch (error.code) {
    case 'InvalidCredentials':
      return t('session.password.wrongCurrent');
    case 'PasswordNotSet':
      return t('session.confirm.none');
    default:
      return undefined;
  }
}

export function CurrentPasswordField({
  value,
  inputRef,
  onChange,
}: {
  readonly value: string;
  readonly inputRef?: Ref<HTMLInputElement>;
  readonly onChange: (value: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <label className={styles.field}>
      <span>{t('session.password.current')}</span>
      <input
        ref={inputRef}
        type="password"
        name="currentPassword"
        autoComplete="current-password"
        required
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
    </label>
  );
}
