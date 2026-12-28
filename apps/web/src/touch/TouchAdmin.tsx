// The administration of users in the touch shell (touch-shell-plan §2.7, T10), on its route
// `#/admin/users` for admins only, with the state and dialogs that both shells share
// (`users/usersScreen.tsx`):
// - the users as rows, each with its address (whether verified), name, level, and state, the
//   tombstones on request;
// - `+` in the bar: New User…;
// - `⋯` in the bar: Show Deleted Users and Clean Up Grants;
// - a user's `⋯`: Edit…, Identities… with a provider, and End Sessions, and for every user but
//   oneself Set Password… (#561) and Delete User…; the account in the bar's `⋯` changes the own
//   password;
// - with a provider, the sign-in attempts below the users (`users/AttemptsPanel.tsx`).
// A user who is not an admin is told so; the app-api refuses every call anyway (AGENTS.md).

import type { DirectoryEntry } from '@webarchi/app-api-client';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { panelReads } from '../api/panelReads.ts';
import { messageOf } from '../api/queries.ts';
import { NotReadAgain } from '../KeptContent.tsx';
import { hrefOf } from '../routing.ts';
import { AttemptsPanel } from '../users/AttemptsPanel.tsx';
import { UsersDialogs, useUsersScreen } from '../users/usersScreen.tsx';
import { cls } from './classes.ts';
import { PointMenu, type MenuEntry } from './PointMenu.tsx';
import { TouchBar } from './TouchBar.tsx';

export function TouchAdmin() {
  const { t, i18n } = useTranslation();
  const screen = useUsersScreen();
  const { me, admin, showDeleted, setShowDeleted, users, items, providerName, setDialog } = screen;
  const { failed, unanswered } = panelReads(users);
  const kept = unanswered.length > 0;
  /** The user whose `⋯` menu is open, and where. */
  const [menu, setMenu] = useState<
    { readonly at: { x: number; y: number }; readonly user: DirectoryEntry } | undefined
  >(undefined);
  const dateFormat = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' });

  const userEntries = (user: DirectoryEntry): MenuEntry[] => [
    { id: 'edit', label: t('touch.admin.edit'), disabled: kept },
    ...(user.id === me?.id
      ? []
      : [{ id: 'password', label: t('touch.admin.setPassword'), disabled: kept }]),
    ...(providerName === undefined
      ? []
      : [{ id: 'identities', label: t('touch.admin.identities') }]),
    {
      id: 'endSessions',
      label: t('touch.admin.endSessions'),
      disabled: kept || screen.endingSessions,
    },
    ...(user.id === me?.id
      ? []
      : [{ id: 'delete', label: t('touch.admin.delete'), separated: true, disabled: kept }]),
  ];
  /** What a user's row says below the address: the name, the level, and the state. */
  const details = (user: DirectoryEntry) =>
    [
      user.displayName,
      user.level === undefined ? undefined : t(`admin.users.levels.${user.level}`),
      user.deletedAt !== undefined
        ? t('admin.users.deletedOn', { date: dateFormat.format(new Date(user.deletedAt)) })
        : user.enabled !== true
          ? t('touch.admin.mayNotSignIn')
          : undefined,
      user.deletedAt === undefined && user.email !== undefined && user.emailVerified !== true
        ? t('touch.admin.unverified')
        : undefined,
    ]
      .filter((part) => part !== undefined)
      .join(' · ');

  return (
    <div className={cls('shell')}>
      <TouchBar
        start={
          <a
            className={cls('barButton')}
            href={hrefOf({ screen: 'library' })}
            aria-label={t('touch.models')}
          >
            <span aria-hidden="true">☰</span>
          </a>
        }
        title={<h1 className={cls('barHeading')}>{t('admin.users.heading')}</h1>}
        end={
          admin ? (
            <button
              type="button"
              className={cls('barButton')}
              disabled={kept}
              aria-label={t('touch.admin.newUser')}
              onClick={() => {
                setDialog({ kind: 'new' });
              }}
            >
              <span aria-hidden="true">+</span>
            </button>
          ) : null
        }
        more={
          admin
            ? [
                {
                  id: 'showDeleted',
                  label: showDeleted ? t('touch.admin.hideDeleted') : t('touch.admin.showDeleted'),
                },
                {
                  id: 'cleanup',
                  label: t('touch.admin.cleanup'),
                  disabled: kept || screen.cleaningUp,
                },
              ]
            : []
        }
        onMore={(id) => {
          if (id === 'showDeleted') {
            setShowDeleted(!showDeleted);
          } else if (id === 'cleanup') {
            screen.cleanUp();
          }
        }}
      />
      <main className={cls('page')}>
        {!admin ? (
          <p role="alert" className={cls('error')}>
            {t('admin.users.refused')}
          </p>
        ) : (
          <>
            <div role="status" aria-live="polite" className={cls('libraryStatus')}>
              {screen.status === undefined ? null : <p className={cls('muted')}>{screen.status}</p>}
            </div>
            {users.isPending ? (
              <p role="status" className={cls('muted')}>
                {t('admin.users.loading')}
              </p>
            ) : failed !== undefined ? (
              <p role="alert" className={cls('error')}>
                {t('admin.users.failed', { message: messageOf(failed) })}
              </p>
            ) : items.length === 0 ? (
              <p className={cls('muted')}>{t('admin.users.empty')}</p>
            ) : (
              <ul className={cls('rows')} aria-label={t('admin.users.heading')}>
                {items.map((user) => {
                  const gone = user.deletedAt !== undefined;
                  const address = user.email ?? t('admin.users.noEmail');
                  const self = user.id === me?.id;
                  return (
                    <li
                      key={user.id}
                      className={cls('pickRow', gone ? 'gone' : undefined)}
                      aria-label={t('touch.admin.user', { address, details: details(user) })}
                    >
                      <span className={cls('row')}>
                        <span className={cls('rowStack')}>
                          <span className={cls('rowText')}>
                            {address}
                            {self ? ` ${t('admin.users.you')}` : ''}
                          </span>
                          <span className={cls('rowSub')}>{details(user)}</span>
                        </span>
                      </span>
                      {gone ? null : (
                        <button
                          type="button"
                          className={cls('barButton')}
                          aria-label={t('touch.admin.actions', { name: user.displayName })}
                          aria-haspopup="menu"
                          onClick={(event) => {
                            const box = event.currentTarget.getBoundingClientRect();
                            setMenu({ at: { x: box.left, y: box.bottom }, user });
                          }}
                        >
                          <span aria-hidden="true">⋯</span>
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            <NotReadAgain unanswered={unanswered} />
            {providerName === undefined ? null : (
              <AttemptsPanel
                providerName={providerName}
                users={items.filter(
                  (user) => user.deletedAt === undefined && user.enabled !== false,
                )}
                onNewUser={(attempt) => {
                  setDialog({ kind: 'fromAttempt', attempt });
                }}
                onStatus={screen.setStatus}
              />
            )}
          </>
        )}
      </main>
      <PointMenu
        at={menu?.at}
        label={
          menu === undefined
            ? t('admin.users.heading')
            : t('touch.admin.actions', { name: menu.user.displayName })
        }
        entries={menu === undefined ? [] : userEntries(menu.user)}
        onAction={(id) => {
          if (menu === undefined) {
            return;
          }
          const { user } = menu;
          if (id === 'endSessions') {
            screen.endSessionsOf(user);
          } else if (id === 'edit' || id === 'password' || id === 'identities' || id === 'delete') {
            setDialog({ kind: id, user });
          }
        }}
        onClose={() => {
          setMenu(undefined);
        }}
      />
      <UsersDialogs screen={screen} />
    </div>
  );
}
