// The one bar of the touch shell (touch-shell-plan §2.2): what leads back or out on the left, the
// title in the middle, what is used often on the right (undo and redo in an open model), and `⋯`
// with the rest. The rest is the switch to the classic shell, and what the screen puts there,
// such as redo on a phone; the account, the model's tools, and the administration follow with
// their issues.

import type { ReactNode } from 'react';
import { Button, Menu, MenuItem, MenuTrigger, Popover } from 'react-aria-components';
import { useTranslation } from 'react-i18next';

import { switchShell } from '../shells/shell.ts';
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
          <Menu
            className={cls('menu')}
            aria-label={t('touch.more')}
            disabledKeys={more.filter((entry) => entry.disabled === true).map((entry) => entry.id)}
            onAction={(key) => {
              if (key === 'classic') {
                switchShell('classic');
              } else {
                onMore?.(String(key));
              }
            }}
          >
            {more.map((entry) => (
              <MenuItem key={entry.id} id={entry.id} className={cls('menuItem')}>
                {entry.label}
              </MenuItem>
            ))}
            <MenuItem id="classic" className={cls('menuItem')}>
              {t('shell.classic')}
            </MenuItem>
          </Menu>
        </Popover>
      </MenuTrigger>
    </header>
  );
}
