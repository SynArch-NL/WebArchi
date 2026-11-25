// The signed-in user in the header of the classic shell's library, workbench, and administration
// (the slice `session`): the display name opens a menu with the account's entries (`account.tsx`):
// the way the session began, "Users..." for an admin, "Change Password...", "Sign Out Everywhere",
// and "Sign Out", with the switch to the touch shell before the password.

import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ContextMenu, type MenuEntry } from '../menu/ContextMenu.tsx';
import { useRoute } from '../routing.ts';
import { switchShell } from '../shells/shell.ts';
import { isAccountAction, useAccount } from './account.tsx';
import styles from './Session.module.css';

export function UserMenu() {
  const { t } = useTranslation();
  const account = useAccount();
  const button = useRef<HTMLButtonElement>(null);
  const [menuAt, setMenuAt] = useState<{ readonly x: number; readonly y: number } | undefined>();
  // The administration has no touch shell yet (T10), so it offers no switch to it.
  const touchOffered = useRoute().screen !== 'admin';
  if (account === undefined) {
    return null;
  }
  // The switch comes after the way of signing in and "Users...", before the password.
  const at = account.groups.findIndex((group) =>
    group.some((entry) => entry.id === 'password' || entry.id === 'everywhere'),
  );
  const groups: MenuEntry[][] = account.groups.map((group) =>
    group.map((entry) => ({
      kind: 'action' as const,
      id: entry.id,
      label: entry.label,
      ...(entry.disabled === true ? { disabled: true } : {}),
    })),
  );
  if (touchOffered) {
    groups.splice(at, 0, [{ kind: 'action', id: 'touch', label: t('shell.touch') }]);
  }
  const entries = groups.flatMap((group, index): MenuEntry[] =>
    index === 0 ? group : [{ kind: 'separator' }, ...group],
  );

  return (
    <div className={styles.user}>
      <button
        ref={button}
        type="button"
        className={styles.userButton}
        aria-haspopup="menu"
        aria-label={account.label}
        disabled={account.busy}
        onClick={() => {
          const rect = button.current?.getBoundingClientRect();
          setMenuAt({ x: rect?.left ?? 0, y: rect?.bottom ?? 0 });
        }}
      >
        {account.user.displayName}
      </button>
      {menuAt === undefined ? null : (
        <ContextMenu
          label={account.label}
          at={menuAt}
          entries={entries}
          onChoose={(id) => {
            setMenuAt(undefined);
            if (id === 'touch') {
              switchShell('touch');
            } else if (isAccountAction(id)) {
              account.choose(id);
            }
          }}
          onClose={() => {
            setMenuAt(undefined);
          }}
        />
      )}
      {account.dialog}
    </div>
  );
}
