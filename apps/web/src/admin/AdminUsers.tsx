// The administration of users (ADR-0016; the plan's section 2.6, the slice `admin-users`), the
// screen `#/admin/users` for admins only: the table of users with the e-mail address they sign in
// with and whether it is verified (ADR-0017), name, level, state,
// and creation, the tombstones on request; "New User..." with a generated password shown once or a
// password typed by the admin; the edit of the names, the level, and the state; "Set Password...";
// "End Sessions"; Delete with a confirmation that names the models the user owns, which the admin
// takes over where nobody else owns them (decision 5.12b); and "Clean Up Grants". Since iteration
// 20b, with a provider configured: "Identities..." per user, and the sign-in attempts that no user
// holds, each linked to a user or made a new user (AttemptsPanel). The web decides nothing: a user
// who is not an admin is told so, and the app-api refuses every call anyway (AGENTS.md). Archi has
// no counterpart; the texts are the web's own.

import { useQuery } from '@tanstack/react-query';
import type { AttemptRecord, DirectoryEntry, UserWithPassword } from '@webarchi/app-api-client';
import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ConfirmDialog } from '../dialog/ConfirmDialog.tsx';
import dialogStyles from '../dialog/ConfirmDialog.module.css';
import { useModalDialog } from '../dialog/useModalDialog.ts';
import styles from '../library/ModelLibrary.module.css';
import { hrefOf } from '../routing.ts';
import { methodsOptions } from '../session/session.ts';
import { useSessionUser } from '../session/SessionGate.tsx';
import { UserMenu } from '../session/UserMenu.tsx';
import adminStyles from './Admin.module.css';
import { AttemptsPanel } from './AttemptsPanel.tsx';
import { IdentitiesDialog } from './IdentitiesDialog.tsx';
import { SetPasswordDialog } from './SetPasswordDialog.tsx';
import { UserDialog } from './UserDialog.tsx';
import { useCleanupGrants, useDeleteUser, useEndSessions, useUser, useUsers } from './usersApi.ts';

type Dialog =
  | { readonly kind: 'new' }
  | { readonly kind: 'edit'; readonly user: DirectoryEntry }
  | { readonly kind: 'password'; readonly user: DirectoryEntry }
  | { readonly kind: 'delete'; readonly user: DirectoryEntry }
  | { readonly kind: 'shown'; readonly name: string; readonly password: string }
  | { readonly kind: 'identities'; readonly user: DirectoryEntry }
  | { readonly kind: 'fromAttempt'; readonly attempt: AttemptRecord };

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The header of the library, for the same place in the app. */
function Header() {
  const { t } = useTranslation();
  return (
    <header className={styles.header}>
      <div>
        <div className={styles.layers} aria-hidden="true">
          <span className={styles.business} />
          <span className={styles.application} />
          <span className={styles.technology} />
        </div>
        <h1>{t('app.title')}</h1>
        <p className={styles.tagline}>{t('app.tagline')}</p>
      </div>
      <UserMenu />
    </header>
  );
}

/** The confirmation of a delete: the models the user owns, read first, and the refusal if any. */
function DeleteUserDialog({
  user,
  onCancel,
  onDeleted,
}: {
  readonly user: DirectoryEntry;
  readonly onCancel: () => void;
  readonly onDeleted: () => void;
}) {
  const { t } = useTranslation();
  const owned = useUser(user.id);
  const remove = useDeleteUser();
  const models = owned.data?.ownedModels ?? [];
  return (
    <ConfirmDialog
      title={t('admin.users.deleteTitle')}
      question={t('admin.users.deleteQuestion', { name: user.displayName })}
      confirmDisabled={owned.isPending || remove.isPending}
      onConfirm={() => {
        remove.mutate({ userId: user.id }, { onSuccess: onDeleted });
      }}
      onCancel={onCancel}
    >
      {owned.isPending ? <p role="status">{t('admin.users.deleteReading')}</p> : null}
      {owned.isError ? (
        <p role="alert" className={styles.error}>
          {t('admin.users.failed', { message: messageOf(owned.error) })}
        </p>
      ) : null}
      {owned.isSuccess ? (
        models.length === 0 ? (
          <p>{t('admin.users.deleteOwnedNone')}</p>
        ) : (
          <>
            <p>{t('admin.users.deleteOwned')}</p>
            <ul className={adminStyles.owned}>
              {models.map((model) => (
                <li key={model.id}>
                  {model.kind === 'template'
                    ? t('admin.users.ownedTemplate', { name: model.name })
                    : model.name}
                </li>
              ))}
            </ul>
          </>
        )
      ) : null}
      {remove.isError ? (
        <p role="alert" className={styles.error}>
          {t('admin.users.deleteFailed', {
            name: user.displayName,
            message: messageOf(remove.error),
          })}
        </p>
      ) : null}
    </ConfirmDialog>
  );
}

/** A generated password, shown once to copy. */
function ShownPasswordDialog({
  name,
  password,
  onClose,
}: {
  readonly name: string;
  readonly password: string;
  readonly onClose: () => void;
}) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [copied, setCopied] = useState(false);
  useModalDialog(dialog);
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
        {t('admin.shownPassword.title', { name })}
      </h2>
      <p className={dialogStyles.question}>{t('admin.shownPassword.intro')}</p>
      <output className={adminStyles.password}>{password}</output>
      <div className={dialogStyles.buttons}>
        <button
          type="button"
          className={dialogStyles.button}
          onClick={() => {
            void navigator.clipboard.writeText(password).then(() => {
              setCopied(true);
            });
          }}
        >
          {t('admin.shownPassword.copy')}
        </button>
        <button type="button" className={dialogStyles.button} onClick={onClose}>
          {t('admin.shownPassword.close')}
        </button>
      </div>
      {copied ? <p role="status">{t('admin.shownPassword.copied')}</p> : null}
    </dialog>
  );
}

export function AdminUsers() {
  const { t, i18n } = useTranslation();
  const me = useSessionUser();
  // Outside the gate (a test of the screen alone) the app-api decides.
  const admin = me === undefined || me.level === 'admin';
  const [showDeleted, setShowDeleted] = useState(false);
  const users = useUsers(showDeleted, admin);
  const endSessions = useEndSessions();
  const cleanup = useCleanupGrants();
  // The provider (iteration 20b): with one, the identities and the attempts are shown.
  const methods = useQuery(methodsOptions());
  const providerName = methods.data?.provider?.name;
  const [dialog, setDialog] = useState<Dialog | undefined>();
  /** The outcome of the last action without a dialog of its own. */
  const [status, setStatus] = useState<string | undefined>();
  const dateFormat = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' });
  const close = () => {
    setDialog(undefined);
  };
  /** A password the app-api generated is shown once; without one the dialog just closes. */
  const shown = (result: UserWithPassword) => {
    if (result.password === undefined) {
      close();
    } else {
      setDialog({ kind: 'shown', name: result.user.displayName, password: result.password });
    }
  };

  if (!admin) {
    return (
      <div className={styles.library}>
        <Header />
        <main className={styles.main}>
          <section aria-labelledby="admin-users-heading" className={styles.panel}>
            <div className={styles.titleRow}>
              <h2 id="admin-users-heading">{t('admin.users.heading')}</h2>
              <a href={hrefOf({ screen: 'library' })} className={adminStyles.back}>
                {t('admin.users.models')}
              </a>
            </div>
            <p role="alert" className={styles.error}>
              {t('admin.users.refused')}
            </p>
          </section>
        </main>
      </div>
    );
  }

  const items = [...(users.data?.items ?? [])].sort((a, b) =>
    (a.email ?? a.displayName).localeCompare(b.email ?? b.displayName),
  );

  return (
    <div className={styles.library}>
      <Header />
      <main className={styles.main}>
        <section aria-labelledby="admin-users-heading" className={styles.panel}>
          <div className={styles.titleRow}>
            <h2 id="admin-users-heading">{t('admin.users.heading')}</h2>
            <a href={hrefOf({ screen: 'library' })} className={adminStyles.back}>
              {t('admin.users.models')}
            </a>
            <button
              type="button"
              className={styles.primary}
              onClick={() => {
                setDialog({ kind: 'new' });
              }}
            >
              {t('admin.users.newUser')}
            </button>
            <button
              type="button"
              className={styles.secondary}
              disabled={cleanup.isPending}
              onClick={() => {
                cleanup.mutate(undefined, {
                  onSuccess: (result) => {
                    setStatus(t('admin.users.cleanupDone', { count: result.removed }));
                  },
                  onError: (error) => {
                    setStatus(t('admin.users.cleanupFailed', { message: messageOf(error) }));
                  },
                });
              }}
            >
              {t('admin.users.cleanup')}
            </button>
            <label className={adminStyles.check}>
              <input
                type="checkbox"
                checked={showDeleted}
                onChange={(event) => {
                  setShowDeleted(event.target.checked);
                }}
              />
              <span>{t('admin.users.showDeleted')}</span>
            </label>
          </div>
          <p className={styles.intro}>{t('admin.users.intro')}</p>
          <div role="status" aria-live="polite" className={styles.importStatus}>
            {status}
          </div>

          {users.isPending ? <p className={styles.state}>{t('admin.users.loading')}</p> : null}
          {users.isError ? (
            <p className={styles.error} role="alert">
              {t('admin.users.failed', { message: messageOf(users.error) })}
            </p>
          ) : null}
          {users.isSuccess && items.length === 0 ? (
            <p className={styles.state}>{t('admin.users.empty')}</p>
          ) : null}
          {users.isSuccess && items.length > 0 ? (
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">{t('admin.users.columns.email')}</th>
                  <th scope="col">{t('admin.users.columns.verified')}</th>
                  <th scope="col">{t('admin.users.columns.name')}</th>
                  <th scope="col">{t('admin.users.columns.level')}</th>
                  <th scope="col">{t('admin.users.columns.enabled')}</th>
                  <th scope="col">{t('admin.users.columns.created')}</th>
                  <th scope="col">
                    <span className={styles.hidden}>{t('admin.users.columns.actions')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((user) => {
                  const self = user.id === me?.id;
                  const gone = user.deletedAt !== undefined;
                  return (
                    <tr key={user.id} className={gone ? styles.noAccess : undefined}>
                      <th scope="row">
                        {user.email ?? t('admin.users.noEmail')}
                        {self ? (
                          <span className={adminStyles.you}> {t('admin.users.you')}</span>
                        ) : null}
                      </th>
                      <td>
                        {gone || user.email === undefined
                          ? ''
                          : user.emailVerified === true
                            ? t('admin.users.verified')
                            : t('admin.users.unverified')}
                      </td>
                      <td>{user.displayName}</td>
                      <td>
                        {user.level === undefined ? '' : t(`admin.users.levels.${user.level}`)}
                      </td>
                      <td>
                        {user.deletedAt !== undefined
                          ? t('admin.users.deletedOn', {
                              date: dateFormat.format(new Date(user.deletedAt)),
                            })
                          : user.enabled === true
                            ? t('admin.users.enabled')
                            : t('admin.users.disabled')}
                      </td>
                      <td>
                        {user.createdAt === undefined
                          ? ''
                          : dateFormat.format(new Date(user.createdAt))}
                      </td>
                      <td className={styles.actions}>
                        {gone ? null : (
                          <>
                            <button
                              type="button"
                              className={styles.link}
                              aria-label={t('admin.users.editUser', { name: user.displayName })}
                              onClick={() => {
                                setDialog({ kind: 'edit', user });
                              }}
                            >
                              {t('admin.users.edit')}
                            </button>
                            <button
                              type="button"
                              className={styles.link}
                              aria-label={t('admin.users.setPasswordOf', {
                                name: user.displayName,
                              })}
                              onClick={() => {
                                setDialog({ kind: 'password', user });
                              }}
                            >
                              {t('admin.users.setPassword')}
                            </button>
                            {providerName === undefined ? null : (
                              <button
                                type="button"
                                className={styles.link}
                                aria-label={t('admin.users.identitiesOf', {
                                  name: user.displayName,
                                })}
                                onClick={() => {
                                  setDialog({ kind: 'identities', user });
                                }}
                              >
                                {t('admin.users.identities')}
                              </button>
                            )}
                            <button
                              type="button"
                              className={styles.link}
                              aria-label={t('admin.users.endSessionsOf', {
                                name: user.displayName,
                              })}
                              disabled={endSessions.isPending}
                              onClick={() => {
                                endSessions.mutate(
                                  { userId: user.id },
                                  {
                                    onSuccess: () => {
                                      setStatus(
                                        t('admin.users.sessionsEnded', { name: user.displayName }),
                                      );
                                    },
                                    onError: (error) => {
                                      setStatus(
                                        t('admin.users.endFailed', {
                                          name: user.displayName,
                                          message: messageOf(error),
                                        }),
                                      );
                                    },
                                  },
                                );
                              }}
                            >
                              {t('admin.users.endSessions')}
                            </button>
                            {self ? null : (
                              <button
                                type="button"
                                className={styles.link}
                                aria-label={t('admin.users.deleteUser', {
                                  name: user.displayName,
                                })}
                                onClick={() => {
                                  setDialog({ kind: 'delete', user });
                                }}
                              >
                                {t('admin.users.delete')}
                              </button>
                            )}
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : null}
        </section>
        {providerName === undefined ? null : (
          <AttemptsPanel
            providerName={providerName}
            users={items.filter((user) => user.deletedAt === undefined && user.enabled !== false)}
            onNewUser={(attempt) => {
              setDialog({ kind: 'fromAttempt', attempt });
            }}
            onStatus={setStatus}
          />
        )}
      </main>

      {dialog?.kind === 'fromAttempt' ? (
        <UserDialog
          fromAttempt={dialog.attempt}
          {...(providerName === undefined ? {} : { providerName })}
          onClose={close}
          onCreated={(result) => {
            setStatus(undefined);
            shown(result);
          }}
        />
      ) : null}
      {dialog?.kind === 'identities' ? (
        <IdentitiesDialog
          user={dialog.user}
          providerName={providerName ?? t('session.login.providerFallback')}
          onClose={close}
        />
      ) : null}
      {dialog?.kind === 'new' ? (
        <UserDialog
          onClose={close}
          onCreated={(result) => {
            setStatus(undefined);
            shown(result);
          }}
        />
      ) : null}
      {dialog?.kind === 'edit' ? (
        <UserDialog user={dialog.user} self={dialog.user.id === me?.id} onClose={close} />
      ) : null}
      {dialog?.kind === 'password' ? (
        <SetPasswordDialog user={dialog.user} onClose={close} onSet={shown} />
      ) : null}
      {dialog?.kind === 'delete' ? (
        <DeleteUserDialog
          user={dialog.user}
          onCancel={close}
          onDeleted={() => {
            setStatus(t('admin.users.deleted', { name: dialog.user.displayName }));
            close();
          }}
        />
      ) : null}
      {dialog?.kind === 'shown' ? (
        <ShownPasswordDialog name={dialog.name} password={dialog.password} onClose={close} />
      ) : null}
    </div>
  );
}
