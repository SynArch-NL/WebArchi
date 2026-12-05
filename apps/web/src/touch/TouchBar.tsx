// The one bar of the touch shell (touch-shell-plan §2.2): what leads back or out on the left, the
// title in the middle, what is used often on the right (undo and redo in an open model), and `⋯`
// with the rest: what the screen puts there, such as redo on a phone and the model's tools; the
// account under the user's name (`session/account.tsx`, T10): the way the session began, Users…
// for an admin, the password, and signing out; and the switch to the classic shell.

import type { ReactNode } from 'react';
import {
  Button,
  Header,
  Menu,
  MenuItem,
  MenuSection,
  MenuTrigger,
  Popover,
  Separator,
} from 'react-aria-components';
import { useTranslation } from 'react-i18next';

import { isAccountAction, useAccount } from '../session/account.tsx';
import { switchShell } from '../shells/shell.ts';
import { BackLayer } from './BackLayer.tsx';
import { cls } from './classes.ts';
import type { MenuEntry } from './PointMenu.tsx';

export function TouchBar({
  start,
  title,
  end,
  more = [],
  onMore,
}: {
  start?: ReactNode;
  title: ReactNode;
  /** What is used often, before `⋯`. */
  end?: ReactNode;
  /** The screen's own entries of `⋯`, before the switch. */
  more?: readonly MenuEntry[];
  onMore?: (id: string) => void;
}) {
  const { t } = useTranslation();
  const account = useAccount('touch');
  /** The account's entries, by keys of their own beside the screen's. */
  const accountKey = (id: string) => `account:${id}`;
  return (
    <header className={cls('bar')}>
      {start}
      <div className={cls('barTitle')}>{title}</div>
      {end}
      <MenuTrigger>
        <Button className={cls('barButton')} aria-label={t('touch.more')}>
          <span aria-hidden="true">⋯</span>
        </Button>
        <Popover className={cls('popover')} placement="bottom end">
          <BackLayer />
          <Menu
            className={cls('menu')}
            aria-label={t('touch.more')}
            disabledKeys={[
              ...more.filter((entry) => entry.disabled === true).map((entry) => entry.id),
              ...(account?.groups ?? [])
                .flat()
                .filter((entry) => entry.disabled === true || account?.busy === true)
                .map((entry) => accountKey(entry.id)),
            ]}
            onAction={(key) => {
              const id = String(key);
              const action = id.startsWith('account:') ? id.slice('account:'.length) : undefined;
              if (id === 'classic') {
                switchShell('classic');
              } else if (action !== undefined && isAccountAction(action)) {
                account?.choose(action);
              } else {
                onMore?.(id);
              }
            }}
          >
            {more.flatMap((entry, index) => [
              ...(entry.separated === true && index > 0
                ? [<Separator key={`${entry.id}-separator`} className={cls('menuSeparator')} />]
                : []),
              <MenuItem key={entry.id} id={entry.id} className={cls('menuItem')}>
                {entry.label}
              </MenuItem>,
            ])}
            {account === undefined ? null : (
              <>
                {more.length === 0 ? null : <Separator className={cls('menuSeparator')} />}
                <MenuSection>
                  <Header className={cls('menuHeader')}>{account.label}</Header>
                  {/* The account's groups, apart as in the classic user menu. */}
                  {account.groups.flatMap((group, index) => [
                    ...(index > 0
                      ? [
                          <Separator
                            key={`account-separator-${String(index)}`}
                            className={cls('menuSeparator')}
                          />,
                        ]
                      : []),
                    ...group.map((entry) => (
                      <MenuItem
                        key={entry.id}
                        id={accountKey(entry.id)}
                        className={cls('menuItem')}
                      >
                        {entry.label}
                      </MenuItem>
                    )),
                  ])}
                </MenuSection>
              </>
            )}
            <Separator className={cls('menuSeparator')} />
            <MenuItem id="classic" className={cls('menuItem')}>
              {t('shell.classic')}
            </MenuItem>
          </Menu>
        </Popover>
      </MenuTrigger>
      {account?.dialog}
    </header>
  );
}
