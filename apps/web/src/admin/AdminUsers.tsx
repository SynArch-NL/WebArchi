// The administration of users (ADR-0016; the plan's section 2.6, the slice `admin-users`) in the
// classic shell, on its state and dialogs that both shells share (`users/usersScreen.tsx`): the
// screen `#/admin/users` for admins only: the table of users with the e-mail address they sign in
// with and whether it is verified (ADR-0017), name, level, state,
// and creation, the tombstones on request; "New User..." with a generated password shown once or a
// password typed by the admin; the edit of the names, the level, and the state; "Set Password...";
// "End Sessions"; Delete with a confirmation that names the models the user owns, which the admin
// takes over where nobody else owns them (decision 5.12b); and "Clean Up Grants". The admin's own
// row has no "Set Password..." (#561) and no Delete: the user menu changes the own password. Since
// iteration 20b, with a provider configured: "Identities..." per user, and the sign-in attempts
// that no user holds, each linked to a user or made a new user (AttemptsPanel). The web decides
// nothing: a user who is not an admin is told so, and the app-api refuses every call anyway
// (AGENTS.md). Archi has no counterpart; the texts are the web's own.

import { useTranslation } from 'react-i18next';

import { panelReads } from '../api/panelReads.ts';
import { messageOf } from '../api/queries.ts';
import { NotReadAgain } from '../KeptContent.tsx';
import styles from '../library/ModelLibrary.module.css';
import screenStyles from '../Screen.module.css';
import { hrefOf } from '../routing.ts';
import { UserMenu } from '../session/UserMenu.tsx';
import { AttemptsPanel } from '../users/AttemptsPanel.tsx';
import adminStyles from '../users/Users.module.css';
import { UsersDialogs, useUsersScreen } from '../users/usersScreen.tsx';

/** The header of the library, for the same place in the app. */
function Header() {
  const { t } = useTranslation();
  return (
    <header className={styles.header}>
      <div>
        <div className={screenStyles.layers} aria-hidden="true">
          <span className={screenStyles.business} />
          <span className={screenStyles.application} />
          <span className={screenStyles.technology} />
        </div>
        <h1>{t('app.title')}</h1>
        <p className={screenStyles.tagline}>{t('app.tagline')}</p>
      </div>
      <UserMenu />
    </header>
  );
}

export function AdminUsers() {
  const { t, i18n } = useTranslation();
  const screen = useUsersScreen();
  const { me, admin, showDeleted, setShowDeleted, users, items, providerName, setDialog } = screen;
  const { status, setStatus } = screen;
  const { failed, unanswered } = panelReads(users);
  const read = failed === undefined && users.data !== undefined;
  const kept = unanswered.length > 0;
  const dateFormat = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' });

  if (!admin) {
    return (
      <div className={styles.library}>
        <Header />
        <main className={styles.main}>
          <section aria-labelledby="admin-users-heading" className={screenStyles.panel}>
            <div className={screenStyles.titleRow}>
              <h2 id="admin-users-heading">{t('admin.users.heading')}</h2>
              <a href={hrefOf({ screen: 'library' })} className={adminStyles.back}>
                {t('admin.users.models')}
              </a>
            </div>
            <p role="alert" className={screenStyles.error}>
              {t('admin.users.refused')}
            </p>
          </section>
        </main>
      </div>
    );
  }

  return (
    <div className={styles.library}>
      <Header />
      <main className={styles.main}>
        <section aria-labelledby="admin-users-heading" className={screenStyles.panel}>
          <div className={screenStyles.titleRow}>
            <h2 id="admin-users-heading">{t('admin.users.heading')}</h2>
            <a href={hrefOf({ screen: 'library' })} className={adminStyles.back}>
              {t('admin.users.models')}
            </a>
            <button
              type="button"
              className={styles.primary}
              disabled={kept}
              onClick={() => {
                setDialog({ kind: 'new' });
              }}
            >
              {t('admin.users.newUser')}
            </button>
            <button
              type="button"
              className={styles.secondary}
              disabled={kept || screen.cleaningUp}
              onClick={screen.cleanUp}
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
          <p className={screenStyles.intro}>{t('admin.users.intro')}</p>
          <div role="status" aria-live="polite" className={styles.importStatus}>
            {status}
          </div>

          {users.isPending ? (
            <p className={screenStyles.state}>{t('admin.users.loading')}</p>
          ) : null}
          {failed === undefined ? null : (
            <p className={screenStyles.error} role="alert">
              {t('admin.users.failed', { message: messageOf(failed) })}
            </p>
          )}
          {read && items.length === 0 ? (
            <p className={screenStyles.state}>{t('admin.users.empty')}</p>
          ) : null}
          {read && items.length > 0 ? (
            <table className={screenStyles.table}>
              <thead>
                <tr>
                  <th scope="col">{t('admin.users.columns.email')}</th>
                  <th scope="col">{t('admin.users.columns.verified')}</th>
                  <th scope="col">{t('admin.users.columns.name')}</th>
                  <th scope="col">{t('admin.users.columns.level')}</th>
                  <th scope="col">{t('admin.users.columns.enabled')}</th>
                  <th scope="col">{t('admin.users.columns.created')}</th>
                  <th scope="col">
                    <span className={screenStyles.hidden}>{t('admin.users.columns.actions')}</span>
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
                      <td className={screenStyles.actions}>
                        {gone ? null : (
                          <>
                            <button
                              type="button"
                              className={screenStyles.link}
                              disabled={kept}
                              aria-label={t('admin.users.editUser', { name: user.displayName })}
                              onClick={() => {
                                setDialog({ kind: 'edit', user });
                              }}
                            >
                              {t('admin.users.edit')}
                            </button>
                            {self ? null : (
                              <button
                                type="button"
                                className={screenStyles.link}
                                disabled={kept}
                                aria-label={t('admin.users.setPasswordOf', {
                                  name: user.displayName,
                                })}
                                onClick={() => {
                                  setDialog({ kind: 'password', user });
                                }}
                              >
                                {t('admin.users.setPassword')}
                              </button>
                            )}
                            {providerName === undefined ? null : (
                              <button
                                type="button"
                                className={screenStyles.link}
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
                              className={screenStyles.link}
                              aria-label={t('admin.users.endSessionsOf', {
                                name: user.displayName,
                              })}
                              disabled={kept || screen.endingSessions}
                              onClick={() => {
                                screen.endSessionsOf(user);
                              }}
                            >
                              {t('admin.users.endSessions')}
                            </button>
                            {self ? null : (
                              <button
                                type="button"
                                className={screenStyles.link}
                                disabled={kept}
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
          <NotReadAgain unanswered={unanswered} />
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

      <UsersDialogs screen={screen} />
    </div>
  );
}
