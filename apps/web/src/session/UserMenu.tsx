// The signed-in user in the header of the library and the workbench (the slice `session`): the
// display name opens a menu with "Change Password...", "Sign Out Everywhere", and "Sign Out", and
// for an admin "Users...", the administration (the slice `admin-users`).

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ContextMenu } from '../menu/ContextMenu.tsx';
import { navigate } from '../routing.ts';
import { ChangePasswordDialog } from './ChangePasswordDialog.tsx';
import { signOut, signOutEverywhere } from './session.ts';
import { useSessionUser } from './SessionGate.tsx';
import styles from './Session.module.css';

export function UserMenu() {
  const { t } = useTranslation();
  const client = useQueryClient();
  const user = useSessionUser();
  const button = useRef<HTMLButtonElement>(null);
  const [menuAt, setMenuAt] = useState<{ readonly x: number; readonly y: number } | undefined>();
  const [changing, setChanging] = useState(false);
  const out = useMutation({ mutationFn: () => signOut(client) });
  const everywhere = useMutation({ mutationFn: () => signOutEverywhere(client) });
  if (user === undefined) {
    return null;
  }
  const label = t('session.user.menu', { name: user.displayName });

  return (
    <div className={styles.user}>
      <button
        ref={button}
        type="button"
        className={styles.userButton}
        aria-haspopup="menu"
        aria-label={label}
        disabled={out.isPending || everywhere.isPending}
        onClick={() => {
          const rect = button.current?.getBoundingClientRect();
          setMenuAt({ x: rect?.left ?? 0, y: rect?.bottom ?? 0 });
        }}
      >
        {user.displayName}
      </button>
      {menuAt === undefined ? null : (
        <ContextMenu
          label={label}
          at={menuAt}
          entries={[
            // The administration is the admin's; the app-api refuses everyone else (ADR-0016).
            ...(user.level === 'admin'
              ? ([
                  { kind: 'action', id: 'users', label: t('session.user.users') },
                  { kind: 'separator' },
                ] as const)
              : []),
            {
              kind: 'action',
              id: 'password',
              label: user.hasPassword
                ? t('session.user.changePassword')
                : t('session.user.setPassword'),
            },
            { kind: 'separator' },
            { kind: 'action', id: 'everywhere', label: t('session.user.signOutEverywhere') },
            { kind: 'action', id: 'out', label: t('session.user.signOut') },
          ]}
          onChoose={(id) => {
            setMenuAt(undefined);
            if (id === 'users') {
              navigate({ screen: 'admin' });
            } else if (id === 'password') {
              setChanging(true);
            } else if (id === 'everywhere') {
              everywhere.mutate();
            } else {
              out.mutate();
            }
          }}
          onClose={() => {
            setMenuAt(undefined);
          }}
        />
      )}
      {changing ? (
        <ChangePasswordDialog
          forced={false}
          hasPassword={user.hasPassword}
          currentRequired={user.currentPasswordRequired}
          onClose={() => {
            setChanging(false);
          }}
        />
      ) : null}
    </div>
  );
}
