// The administration of users that both shells show (ADR-0016; the plan's section 2.6, the slice
// `admin-users`; touch-shell-plan §2.7, T10): its state and its dialogs. The screen of each shell
// shows the users its own way (`admin/AdminUsers.tsx`, `touch/TouchAdmin.tsx`); both offer:
// - "New User..." with a generated password shown once or a password typed by the admin;
// - the edit of the names, the level, and the state, and "Set Password..." for every user but the
//   admin, whose own is in the account's menu (#561);
// - "End Sessions", and Delete with a confirmation that names the models the user owns, which the
//   admin takes over where nobody else owns them (decision 5.12b);
// - "Clean Up Grants", and the tombstones on request;
// - with a provider configured (iteration 20b), "Identities..." per user, and the sign-in attempts
//   that no user holds, each linked to a user or made a new user (`AttemptsPanel.tsx`).
// The web decides nothing: a user who is not an admin is told so, and the app-api refuses every
// call anyway (AGENTS.md). Archi has no counterpart; the texts are the web's own.

import { useQuery } from '@tanstack/react-query';
import type { AttemptRecord, DirectoryEntry, UserWithPassword } from '@webarchi/app-api-client';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { laterFailures, panelReads } from '../api/panelReads.ts';
import { messageOf } from '../api/queries.ts';
import { ConfirmDialog } from '../dialog/ConfirmDialog.tsx';
import dialogStyles from '../dialog/ConfirmDialog.module.css';
import { useModalDialog } from '../dialog/useModalDialog.ts';
import { KeptControls } from '../KeptContent.tsx';
import styles from '../Screen.module.css';
import { methodsOptions } from '../session/session.ts';
import { useSessionUser } from '../session/SessionGate.tsx';
import { LinkAttemptDialog } from './AttemptsPanel.tsx';
import { IdentitiesDialog } from './IdentitiesDialog.tsx';
import { SetPasswordDialog } from './SetPasswordDialog.tsx';
import { UserDialog } from './UserDialog.tsx';
import adminStyles from './Users.module.css';
import {
  useAttempts,
  useCleanupGrants,
  useDeleteUser,
  useEndSessions,
  useUser,
  useUsers,
} from './usersApi.ts';

/** The dialog of the administration that is open. */
export type UsersDialog =
  | { readonly kind: 'new' }
  | { readonly kind: 'edit'; readonly user: DirectoryEntry }
  | { readonly kind: 'password'; readonly user: DirectoryEntry }
  | { readonly kind: 'delete'; readonly user: DirectoryEntry }
  | { readonly kind: 'shown'; readonly name: string; readonly password: string }
  | { readonly kind: 'identities'; readonly user: DirectoryEntry }
  | { readonly kind: 'fromAttempt'; readonly attempt: AttemptRecord }
  | { readonly kind: 'linkAttempt'; readonly attempt: AttemptRecord };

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
  const { failed, unanswered } = panelReads(owned);
  const remove = useDeleteUser();
  const models = owned.data?.ownedModels ?? [];
  return (
    <ConfirmDialog
      title={t('admin.users.deleteTitle')}
      question={t('admin.users.deleteQuestion', { name: user.displayName })}
      confirmDisabled={owned.isPending || remove.isPending}
      unanswered={unanswered}
      onConfirm={() => {
        remove.mutate({ userId: user.id }, { onSuccess: onDeleted });
      }}
      onCancel={onCancel}
    >
      {owned.isPending ? <p role="status">{t('admin.users.deleteReading')}</p> : null}
      {failed === undefined ? null : (
        <p role="alert" className={styles.error}>
          {t('admin.users.failed', { message: messageOf(failed) })}
        </p>
      )}
      {failed === undefined && owned.data !== undefined ? (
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
export function ShownPasswordDialog({
  name,
  password,
  onClose,
}: {
  readonly name: string;
  readonly password: string;
  readonly onClose: () => void;
}) {
  const { t } = useTranslation();
  const titleId = useId();
  const [copied, setCopied] = useState(false);
  const modal = useModalDialog(onClose);
  return (
    <dialog {...modal} className={dialogStyles.dialog} aria-labelledby={titleId}>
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

/** The state of the administration: the users, the open dialog, and the last action's outcome. */
export function useUsersScreen() {
  const { t } = useTranslation();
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
  const attempts = useAttempts(admin && providerName !== undefined);
  const [dialog, setDialog] = useState<UsersDialog | undefined>();
  /** The outcome of the last action without a dialog of its own. */
  const [status, setStatus] = useState<string | undefined>();
  const items = [...(users.data?.items ?? [])].sort((a, b) =>
    (a.email ?? a.displayName).localeCompare(b.email ?? b.displayName),
  );
  return {
    me,
    admin,
    showDeleted,
    setShowDeleted,
    users,
    /** The users by their address, or their name without one. */
    items,
    providerName,
    /** The sign-in attempts that no user holds, read with a provider. */
    attempts,
    dialog,
    setDialog,
    status,
    setStatus,
    /** Whether "End Sessions" or "Clean Up Grants" is under way. */
    endingSessions: endSessions.isPending,
    cleaningUp: cleanup.isPending,
    /** Ends every session of a user, and says so. */
    endSessionsOf: (user: DirectoryEntry) => {
      endSessions.mutate(
        { userId: user.id },
        {
          onSuccess: () => {
            setStatus(t('admin.users.sessionsEnded', { name: user.displayName }));
          },
          onError: (error) => {
            setStatus(
              t('admin.users.endFailed', { name: user.displayName, message: messageOf(error) }),
            );
          },
        },
      );
    },
    /** Removes the grants of deleted users and of users without access, and says how many. */
    cleanUp: () => {
      cleanup.mutate(undefined, {
        onSuccess: (result) => {
          setStatus(t('admin.users.cleanupDone', { count: result.removed }));
        },
        onError: (error) => {
          setStatus(t('admin.users.cleanupFailed', { message: messageOf(error) }));
        },
      });
    },
  };
}

export type UsersScreen = ReturnType<typeof useUsersScreen>;

/** The lists that the open dialog comes from, and waits with (#596). */
function listsOf({ dialog, users, attempts }: UsersScreen) {
  switch (dialog?.kind) {
    case 'identities': // They go by a read of their own.
      return [];
    case 'fromAttempt':
    case 'linkAttempt':
      return [users, attempts];
    default:
      return [users];
  }
}

/** The dialog of the administration that is open, over either shell's screen. */
export function UsersDialogs({ screen }: { screen: UsersScreen }) {
  return (
    <KeptControls unanswered={laterFailures(...listsOf(screen))}>
      <OpenDialog screen={screen} />
    </KeptControls>
  );
}

function OpenDialog({ screen }: { screen: UsersScreen }) {
  const { t } = useTranslation();
  const { dialog, me, providerName, setDialog, setStatus } = screen;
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
  switch (dialog?.kind) {
    case undefined:
      return null;
    case 'fromAttempt':
      return (
        <UserDialog
          fromAttempt={dialog.attempt}
          {...(providerName === undefined ? {} : { providerName })}
          onClose={close}
          onCreated={(result) => {
            setStatus(undefined);
            shown(result);
          }}
        />
      );
    case 'linkAttempt':
      return (
        <LinkAttemptDialog
          attempt={dialog.attempt}
          read={screen.users}
          // Those who may sign in.
          users={screen.items.filter(
            (user) => user.deletedAt === undefined && user.enabled !== false,
          )}
          onClose={close}
          onLinked={(user) => {
            setStatus(
              t('admin.attempts.linked', {
                subject: dialog.attempt.subject,
                name: user.displayName,
              }),
            );
            close();
          }}
        />
      );
    case 'identities':
      return (
        <IdentitiesDialog
          user={dialog.user}
          providerName={providerName ?? t('session.login.providerFallback')}
          onClose={close}
        />
      );
    case 'new':
      return (
        <UserDialog
          onClose={close}
          onCreated={(result) => {
            setStatus(undefined);
            shown(result);
          }}
        />
      );
    case 'edit':
      return <UserDialog user={dialog.user} self={dialog.user.id === me?.id} onClose={close} />;
    case 'password':
      return <SetPasswordDialog user={dialog.user} onClose={close} onSet={shown} />;
    case 'delete':
      return (
        <DeleteUserDialog
          user={dialog.user}
          onCancel={close}
          onDeleted={() => {
            setStatus(t('admin.users.deleted', { name: dialog.user.displayName }));
            close();
          }}
        />
      );
    case 'shown':
      return <ShownPasswordDialog name={dialog.name} password={dialog.password} onClose={close} />;
  }
}
