// The one bar of the touch shell (touch-shell-plan §2.2): what leads back or out on the left, the
// title in the middle, and `⋯` with the rest on the right. In T2 the rest is the switch to the
// classic shell; the account, the model's tools, and the administration follow with their issues.

import type { ReactNode } from 'react';
import { Button, Menu, MenuItem, MenuTrigger, Popover } from 'react-aria-components';
import { useTranslation } from 'react-i18next';

import { switchShell } from '../shells/shell.ts';
import { cls } from './classes.ts';

export function TouchBar({ start, title }: { start?: ReactNode; title: ReactNode }) {
  const { t } = useTranslation();
  return (
    <header className={cls('bar')}>
      {start}
      <div className={cls('barTitle')}>{title}</div>
      <MenuTrigger>
        <Button className={cls('barButton')} aria-label={t('touch.more')}>
          <span aria-hidden="true">⋯</span>
        </Button>
        <Popover className={cls('popover')} placement="bottom end">
          <Menu
            className={cls('menu')}
            aria-label={t('touch.more')}
            onAction={(key) => {
              if (key === 'classic') {
                switchShell('classic');
              }
            }}
          >
            <MenuItem id="classic" className={cls('menuItem')}>
              {t('shell.classic')}
            </MenuItem>
          </Menu>
        </Popover>
      </MenuTrigger>
    </header>
  );
}
