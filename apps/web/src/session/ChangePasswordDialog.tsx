// The change of one's own password (the slice `session`), or a first one for a user who signs in
// by code only (ADR-0017): the current password, when the app-api asks for it, and the new one
// twice, to POST /api/session/password. A session begun with a mailed code needs no current
// password (`currentPasswordRequired`): a user who forgot it, or never got a given one, signs in
// by code and sets a new one. Forced after a login with `mustChangePassword`, when it
// cannot be dismissed: every other route answers 403 until the password is changed. The policy is
// the app-api's (12 to 128 characters, not the e-mail address); the dialog repeats what it refuses,
// and tells the wait after too many attempts as the sign-in screen does.

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AppApiError } from '@webarchi/app-api-client';
import { useId, useRef, useState } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';

import dialogStyles from '../dialog/ConfirmDialog.module.css';
import { useModalDialog } from '../dialog/useModalDialog.ts';
import { changePassword, type PasswordChange } from './session.ts';
import { tooManyMessage } from './tooManyAttempts.ts';
import styles from './Session.module.css';

export interface ChangePasswordDialogProps {
  /** After a login with `mustChangePassword`: no way out but a changed password. */
  readonly forced: boolean;
  /** Whether the user has a password; one who signs in by code only sets a first (ADR-0017). */
  readonly hasPassword?: boolean;
  /** Whether the change needs the current password: not after a sign-in by code (ADR-0017). */
  readonly currentRequired?: boolean;
  readonly onClose: () => void;
}

function changeMessage(error: unknown, t: TFunction): string {
  const tooMany = tooManyMessage(error, t);
  if (tooMany !== undefined) {
    return tooMany;
  }
  if (error instanceof AppApiError) {
    if (error.status === 401) {
      return t('session.password.wrongCurrent');
    }
    if (error.code === 'WeakPassword') {
      return t('session.password.weak', { message: error.message });
    }
  }
  return t('session.password.failed', {
    message: error instanceof Error ? error.message : String(error),
  });
}

export function ChangePasswordDialog({
  forced,
  hasPassword = true,
  currentRequired = hasPassword,
  onClose,
}: ChangePasswordDialogProps) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const dialog = useRef<HTMLDialogElement>(null);
  const first = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [mismatch, setMismatch] = useState(false);
  const change = useMutation({
    mutationFn: (request: PasswordChange) => changePassword(client, request),
    onSuccess: onClose,
  });

  useModalDialog(dialog, first);

  const close = () => {
    if (!forced) {
      onClose();
    }
  };

  return (
    <dialog
      ref={dialog}
      className={dialogStyles.dialog}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onKeyDown={(event) => {
        // The keys of the dialog stay in it (the workbench's Undo and Redo keys listen on the window).
        event.stopPropagation();
        if (event.key === 'Escape') {
          event.preventDefault();
          close();
        }
      }}
    >
      <form
        className={styles.dialogForm}
        onSubmit={(event) => {
          event.preventDefault();
          if (next !== repeat) {
            setMismatch(true);
            return;
          }
          setMismatch(false);
          change.mutate(
            currentRequired
              ? { currentPassword: current, newPassword: next }
              : { newPassword: next },
          );
        }}
      >
        <h2 id={titleId} className={dialogStyles.title}>
          {hasPassword ? t('session.password.title') : t('session.password.setTitle')}
        </h2>
        {forced ? (
          <p role="status" className={styles.notice}>
            {t('session.password.forced')}
          </p>
        ) : null}
        {currentRequired ? (
          <label className={styles.field}>
            <span>{t('session.password.current')}</span>
            <input
              ref={first}
              type="password"
              name="currentPassword"
              autoComplete="current-password"
              required
              value={current}
              onChange={(event) => {
                setCurrent(event.target.value);
              }}
            />
          </label>
        ) : (
          <p className={styles.hint}>
            {hasPassword ? t('session.password.byCode') : t('session.password.first')}
          </p>
        )}
        <label className={styles.field}>
          <span>{t('session.password.new')}</span>
          <input
            type="password"
            name="newPassword"
            autoComplete="new-password"
            required
            minLength={12}
            maxLength={128}
            value={next}
            onChange={(event) => {
              setNext(event.target.value);
            }}
          />
        </label>
        <label className={styles.field}>
          <span>{t('session.password.repeat')}</span>
          <input
            type="password"
            name="repeatPassword"
            autoComplete="new-password"
            required
            value={repeat}
            onChange={(event) => {
              setRepeat(event.target.value);
            }}
          />
        </label>
        <p className={styles.hint}>{t('session.password.policy')}</p>
        {mismatch ? (
          <p role="alert" className={styles.error}>
            {t('session.password.mismatch')}
          </p>
        ) : change.isError ? (
          <p role="alert" className={styles.error}>
            {changeMessage(change.error, t)}
          </p>
        ) : null}
        <div className={dialogStyles.buttons}>
          <button type="submit" className={dialogStyles.button} disabled={change.isPending}>
            {change.isPending ? t('session.password.changing') : t('session.password.submit')}
          </button>
          {forced ? null : (
            <button type="button" className={dialogStyles.button} onClick={onClose}>
              {t('session.password.cancel')}
            </button>
          )}
        </div>
      </form>
    </dialog>
  );
}
