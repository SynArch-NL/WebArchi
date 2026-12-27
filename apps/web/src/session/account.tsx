// The signed-in user's account, as both shells offer it (the slice `session`; touch-shell-plan
// §2.7, T10): the way the session began, "Users..." for an admin (the slice `admin-users`), "Change
// Password..." or "Set Password...", "Sign Out Everywhere", and "Sign Out". The classic shell shows
// them in its user menu (`UserMenu.tsx`), the touch shell in `⋯`. A session that began through the
// provider says so (iteration 20b). The password entry shows only where the session says that the
// change can be made, as the web decides nothing itself (AGENTS.md): the local login takes the user
// (`localLogin`: on, or the first admin's break-glass), and the user has the current password that
// the change asks for, or it asks for none (`currentPasswordRequired`). So a user without a password
// sets a first one after a sign-in with a code, and is offered none after one through the provider,
// where an admin sets it, for an admin another admin (ADR-0017; the plan's section 10.3, #561).

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { navigate } from '../routing.ts';
import { ChangePasswordDialog } from './ChangePasswordDialog.tsx';
import { methodsOptions, signOut, signOutEverywhere } from './session.ts';
import { useSessionUser } from './SessionGate.tsx';

/** What the account offers. */
const ACCOUNT_ACTIONS = ['via', 'users', 'password', 'everywhere', 'out'] as const;
export type AccountAction = (typeof ACCOUNT_ACTIONS)[number];

export interface AccountEntry {
  readonly id: AccountAction;
  readonly label: string;
  /** Only a statement, such as the way the session began. */
  readonly disabled?: boolean;
}

/**
 * The account of the signed-in user, in groups of entries; nothing outside the gate. The touch
 * shell names the entries that open something with its own ellipsis (`…`).
 */
export function useAccount(shell: 'classic' | 'touch' = 'classic') {
  const { t } = useTranslation();
  const client = useQueryClient();
  const user = useSessionUser();
  const [changing, setChanging] = useState(false);
  const methods = useQuery(methodsOptions());
  if (user === undefined) {
    return undefined;
  }
  const throughProvider = user.signedInWith === 'provider';
  const providerName = methods.data?.provider?.name ?? t('session.login.providerFallback');
  const passwordOffered = user.localLogin && (user.hasPassword || !user.currentPasswordRequired);
  const groups: (readonly AccountEntry[])[] = [
    ...(throughProvider
      ? [
          [
            {
              id: 'via' as const,
              label: t('session.user.signedInWith', { name: providerName }),
              disabled: true,
            },
          ],
        ]
      : []),
    // The administration is the admin's; the app-api refuses everyone else (ADR-0016).
    ...(user.level === 'admin'
      ? [
          [
            {
              id: 'users' as const,
              label: shell === 'touch' ? t('touch.account.users') : t('session.user.users'),
            },
          ],
        ]
      : []),
    ...(passwordOffered
      ? [
          [
            {
              id: 'password' as const,
              label:
                shell === 'touch'
                  ? user.hasPassword
                    ? t('touch.account.changePassword')
                    : t('touch.account.setPassword')
                  : user.hasPassword
                    ? t('session.user.changePassword')
                    : t('session.user.setPassword'),
            },
          ],
        ]
      : []),
    [
      { id: 'everywhere', label: t('session.user.signOutEverywhere') },
      { id: 'out', label: t('session.user.signOut') },
    ],
  ];
  const dialog: ReactNode = changing ? (
    <ChangePasswordDialog
      forced={false}
      hasPassword={user.hasPassword}
      currentRequired={user.currentPasswordRequired}
      onClose={() => {
        setChanging(false);
      }}
    />
  ) : null;
  return {
    user,
    /** The accessible name of the account's menu. */
    label: t('session.user.menu', { name: user.displayName }),
    groups,
    choose: (id: AccountAction) => {
      if (id === 'users') {
        navigate({ screen: 'admin' });
      } else if (id === 'password') {
        setChanging(true);
      } else if (id === 'everywhere') {
        signOutEverywhere(client);
      } else if (id === 'out') {
        signOut(client);
      }
    },
    /** The dialog that an entry opened, if any. */
    dialog,
  };
}

/** Whether an ID is an action of the account. */
export function isAccountAction(id: string): id is AccountAction {
  return (ACCOUNT_ACTIONS as readonly string[]).includes(id);
}
