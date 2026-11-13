// The external identities of a user (iteration 20b, the slice `admin-users`): the accounts at the
// provider that sign the user in, with "Unlink". Nothing is linked here: an account is linked from
// the sign-in attempts, with the claims of a verified ID token in front of the admin, so that no
// subject is ever typed (the plan's section 10.3). Archi has no counterpart; the texts are the web's own.

import type { DirectoryEntry } from '@webarchi/app-api-client';
import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import dialogStyles from '../dialog/ConfirmDialog.module.css';
import { useModalDialog } from '../dialog/useModalDialog.ts';
import styles from '../library/ModelLibrary.module.css';
import sessionStyles from '../session/Session.module.css';
import { useIdentities, useUnlinkIdentity } from './usersApi.ts';

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function IdentitiesDialog({
  user,
  providerName,
  onClose,
}: {
  readonly user: DirectoryEntry;
  /** The provider's name on the sign-in screen, for the issuer's column. */
  readonly providerName: string;
  readonly onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const identities = useIdentities(user.id);
  const unlink = useUnlinkIdentity();
  const [failure, setFailure] = useState<string | undefined>();
  const dateFormat = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' });
  useModalDialog(dialog, closeButton);

  return (
    <dialog
      ref={dialog}
      className={dialogStyles.dialog}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Escape') {
          event.preventDefault();
          onClose();
        }
      }}
    >
      <h2 id={titleId} className={dialogStyles.title}>
        {t('admin.identities.title', { name: user.displayName })}
      </h2>
      <p className={sessionStyles.hint}>{t('admin.identities.intro')}</p>
      {identities.isPending ? (
        <p role="status">{t('admin.identities.loading')}</p>
      ) : identities.isError ? (
        <p role="alert" className={sessionStyles.error}>
          {t('admin.identities.failed', { message: messageOf(identities.error) })}
        </p>
      ) : identities.data.items.length === 0 ? (
        <p className={styles.state}>{t('admin.identities.empty')}</p>
      ) : (
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">{t('admin.identities.columns.issuer')}</th>
              <th scope="col">{t('admin.identities.columns.subject')}</th>
              <th scope="col">{t('admin.identities.columns.linked')}</th>
              <th scope="col">
                <span className={styles.hidden}>{t('admin.users.columns.actions')}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {identities.data.items.map((identity) => (
              <tr key={identity.index}>
                <td title={identity.issuer}>{providerName}</td>
                <th scope="row">{identity.subject}</th>
                <td>{dateFormat.format(new Date(identity.linkedAt))}</td>
                <td className={styles.actions}>
                  <button
                    type="button"
                    className={styles.link}
                    aria-label={t('admin.identities.unlinkOf', { subject: identity.subject })}
                    disabled={unlink.isPending}
                    onClick={() => {
                      setFailure(undefined);
                      unlink.mutate(
                        { userId: user.id, index: identity.index },
                        {
                          onError: (error) => {
                            setFailure(
                              t('admin.identities.unlinkFailed', { message: messageOf(error) }),
                            );
                          },
                        },
                      );
                    }}
                  >
                    {t('admin.identities.unlink')}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {failure === undefined ? null : (
        <p role="alert" className={sessionStyles.error}>
          {failure}
        </p>
      )}
      <div className={dialogStyles.buttons}>
        <button ref={closeButton} type="button" className={dialogStyles.button} onClick={onClose}>
          {t('admin.identities.close')}
        </button>
      </div>
    </dialog>
  );
}
