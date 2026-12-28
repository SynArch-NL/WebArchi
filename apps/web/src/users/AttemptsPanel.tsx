// The sign-in attempts (iteration 20b, the slice `admin-users`): the sign-ins through the provider
// by accounts that no user holds, which the app-api keeps an hour under provisioning `none`
// (decision 10.6). An admin links one to a user, chosen from the users, or makes a new user from it
// with the address and the name prefilled and the address verified as the claim gave it; the
// attempt then leaves the list. Nothing links by itself, and no subject is typed (the plan's
// section 10.3); a link to the admin's own account is confirmed with the current password (ADR-0017).
// Archi has no counterpart; the texts are the web's own.

import type { AttemptRecord, DirectoryEntry } from '@webarchi/app-api-client';
import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { panelReads } from '../api/panelReads.ts';
import { messageOf } from '../api/queries.ts';
import dialogStyles from '../dialog/ConfirmDialog.module.css';
import { useModalDialog } from '../dialog/useModalDialog.ts';
import { NotReadAgain, useKept } from '../KeptContent.tsx';
import styles from '../Screen.module.css';
import { currentPasswordMessage } from '../session/CurrentPassword.tsx';
import sessionStyles from '../session/Session.module.css';
import { useSessionUser } from '../session/SessionGate.tsx';
import { OwnAccountConfirmation } from './OwnAccountConfirmation.tsx';
import { useAttempts, useLinkIdentity } from './usersApi.ts';

/** The address of an attempt as the list shows it, with its verification. */
function addressOf(
  attempt: AttemptRecord,
  t: (
    key: 'admin.attempts.verified' | 'admin.attempts.unverified' | 'admin.attempts.noEmail',
  ) => string,
): string {
  if (attempt.email === undefined) {
    return t('admin.attempts.noEmail');
  }
  return `${attempt.email} ${attempt.emailVerified === true ? t('admin.attempts.verified') : t('admin.attempts.unverified')}`;
}

/** "Link to User...": the user chosen from those who may sign in. */
export function LinkAttemptDialog({
  attempt,
  users,
  unanswered,
  onClose,
  onLinked,
}: {
  readonly attempt: AttemptRecord;
  readonly users: readonly DirectoryEntry[];
  /** Why the attempts could not be read again. */
  readonly unanswered?: readonly Error[];
  readonly onClose: () => void;
  readonly onLinked: (user: DirectoryEntry) => void;
}) {
  const { t } = useTranslation();
  const select = useRef<HTMLSelectElement>(null);
  const titleId = useId();
  const [userId, setUserId] = useState(users[0]?.id ?? '');
  const [currentPassword, setCurrentPassword] = useState('');
  const own = useSessionUser()?.id === userId;
  const link = useLinkIdentity();
  const kept = useKept(unanswered);
  const modal = useModalDialog(onClose, { first: select });

  return (
    <dialog {...modal} className={dialogStyles.dialog} aria-labelledby={titleId}>
      <form
        className={sessionStyles.dialogForm}
        onSubmit={(event) => {
          event.preventDefault();
          const user = users.find((each) => each.id === userId);
          if (user === undefined) {
            return;
          }
          link.mutate(
            {
              userId,
              identity: {
                issuer: attempt.issuer,
                subject: attempt.subject,
                // None for an account without a password: the app-api then says so.
                ...(own && currentPassword !== '' ? { currentPassword } : {}),
              },
            },
            {
              onSuccess: () => {
                onLinked(user);
              },
            },
          );
        }}
      >
        <h2 id={titleId} className={dialogStyles.title}>
          {t('admin.attempts.linkTitle')}
        </h2>
        <p>
          {t('admin.attempts.linkQuestion', {
            subject: attempt.subject,
            email: attempt.email ?? t('admin.attempts.noEmail'),
          })}
        </p>
        <label className={sessionStyles.field}>
          <span>{t('admin.attempts.user')}</span>
          <select
            ref={select}
            name="user"
            value={userId}
            onChange={(event) => {
              setUserId(event.currentTarget.value);
            }}
          >
            {users.map((user) => (
              <option key={user.id} value={user.id}>
                {user.displayName}
                {user.email === undefined ? '' : ` (${user.email})`}
              </option>
            ))}
          </select>
        </label>
        {own ? (
          <OwnAccountConfirmation value={currentPassword} onChange={setCurrentPassword} />
        ) : null}
        {link.error === null ? null : (
          <p role="alert" className={sessionStyles.error}>
            {currentPasswordMessage(link.error, t) ??
              t('admin.attempts.linkFailed', { message: messageOf(link.error) })}
          </p>
        )}
        <NotReadAgain dialog unanswered={unanswered} />
        <div className={dialogStyles.buttons}>
          <button
            type="submit"
            className={dialogStyles.button}
            disabled={kept || link.isPending || userId === ''}
          >
            {link.isPending ? t('admin.attempts.linking') : t('admin.attempts.linkSubmit')}
          </button>
          <button type="button" className={dialogStyles.button} onClick={onClose}>
            {t('admin.attempts.cancel')}
          </button>
        </div>
      </form>
    </dialog>
  );
}

export function AttemptsPanel({
  providerName,
  users,
  onNewUser,
  onStatus,
}: {
  readonly providerName: string;
  /** The users an attempt can be linked to: those who may sign in. */
  readonly users: readonly DirectoryEntry[];
  /** "New User from Attempt...": the screen opens its user dialog with the attempt. */
  readonly onNewUser: (attempt: AttemptRecord) => void;
  readonly onStatus: (message: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const attempts = useAttempts();
  const { failed, unanswered } = panelReads(attempts);
  const read = failed === undefined && attempts.data !== undefined;
  const kept = unanswered.length > 0;
  const [linking, setLinking] = useState<AttemptRecord | undefined>();
  const dateFormat = new Intl.DateTimeFormat(i18n.language, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  const items = [...(attempts.data?.items ?? [])].sort((a, b) => b.at.localeCompare(a.at));

  return (
    <section aria-labelledby="admin-attempts-heading" className={styles.panel}>
      <div className={styles.titleRow}>
        <h2 id="admin-attempts-heading">{t('admin.attempts.heading')}</h2>
      </div>
      <p className={styles.intro}>{t('admin.attempts.intro', { name: providerName })}</p>
      {attempts.isPending ? <p role="status">{t('admin.attempts.loading')}</p> : null}
      {failed === undefined ? null : (
        <p role="alert" className={styles.error}>
          {t('admin.attempts.failed', { message: messageOf(failed) })}
        </p>
      )}
      {read && items.length === 0 ? (
        <p className={styles.state}>{t('admin.attempts.empty')}</p>
      ) : null}
      {read && items.length > 0 ? (
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">{t('admin.attempts.columns.when')}</th>
              <th scope="col">{t('admin.attempts.columns.email')}</th>
              <th scope="col">{t('admin.attempts.columns.name')}</th>
              <th scope="col">{t('admin.attempts.columns.subject')}</th>
              <th scope="col">
                <span className={styles.hidden}>{t('admin.attempts.columns.actions')}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((attempt) => (
              <tr key={`${attempt.issuer} ${attempt.subject}`}>
                <td>{dateFormat.format(new Date(attempt.at))}</td>
                <th scope="row">{addressOf(attempt, t)}</th>
                <td>{attempt.name ?? ''}</td>
                <td>{attempt.subject}</td>
                <td className={styles.actions}>
                  <button
                    type="button"
                    className={styles.link}
                    disabled={kept}
                    aria-label={t('admin.attempts.linkOf', { subject: attempt.subject })}
                    onClick={() => {
                      setLinking(attempt);
                    }}
                  >
                    {t('admin.attempts.link')}
                  </button>
                  <button
                    type="button"
                    className={styles.link}
                    disabled={kept}
                    aria-label={t('admin.attempts.newUserOf', { subject: attempt.subject })}
                    onClick={() => {
                      onNewUser(attempt);
                    }}
                  >
                    {t('admin.attempts.newUser')}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      <NotReadAgain unanswered={unanswered} />
      {linking === undefined ? null : (
        <LinkAttemptDialog
          attempt={linking}
          users={users}
          unanswered={unanswered}
          onClose={() => {
            setLinking(undefined);
          }}
          onLinked={(user) => {
            onStatus(
              t('admin.attempts.linked', { subject: linking.subject, name: user.displayName }),
            );
            setLinking(undefined);
          }}
        />
      )}
    </section>
  );
}
