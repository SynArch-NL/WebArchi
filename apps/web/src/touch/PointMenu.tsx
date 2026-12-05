// A context menu of the touch shell (touch-shell-plan §2.5): a list of large rows at the point
// where it was asked, by a long press, a right click, or `⋯`; on a phone, a sheet from the bottom
// edge. React Aria keeps the focus and the keys of the menu. A menu of choices, such as the grid's
// settings or the view's router, checks the chosen ones.

import { useRef } from 'react';
import {
  Dialog,
  Menu,
  MenuItem,
  Modal,
  ModalOverlay,
  Popover,
  Separator,
} from 'react-aria-components';

import { useBackLayer } from '../shells/backLayers.tsx';
import { MenuIcon } from '../icons.tsx';
import { cls } from './classes.ts';
import { useCompact } from './compact.ts';

/** An entry of a menu. */
export interface MenuEntry {
  readonly id: string;
  readonly label: string;
  readonly disabled?: boolean;
  /** A line above the entry, as the classic shell's menus separate their groups. */
  readonly separated?: boolean;
  /** The icon before the label: a class, or a specialization's image (`MenuIcon`). */
  readonly icon?: string;
}

export function PointMenu({
  at,
  label,
  entries,
  checked,
  onAction,
  onClose,
}: {
  /** Where the menu was asked, in the window; nothing while it is closed. */
  at: { readonly x: number; readonly y: number } | undefined;
  /** What the menu is of, for its accessible name. */
  label: string;
  entries: readonly MenuEntry[];
  /** The checked entries of a menu of choices: several (check boxes), or one (radio buttons). */
  checked?: { readonly mode: 'single' | 'multiple'; readonly keys: readonly string[] } | undefined;
  onAction: (id: string) => void;
  onClose: () => void;
}) {
  const compact = useCompact();
  // Back closes the menu, in both its forms (#220).
  useBackLayer(at !== undefined, onClose);
  const anchor = useRef<HTMLDivElement>(null);
  const disabled = entries.filter((entry) => entry.disabled === true).map((entry) => entry.id);
  const menu = (
    <Menu
      className={cls('menu')}
      aria-label={label}
      disabledKeys={disabled}
      {...(checked === undefined
        ? {}
        : { selectionMode: checked.mode, selectedKeys: checked.keys })}
      onAction={(key) => {
        onClose();
        onAction(String(key));
      }}
    >
      {entries.flatMap((entry) => [
        ...(entry.separated === true
          ? [<Separator key={`${entry.id}-separator`} className={cls('menuSeparator')} />]
          : []),
        <MenuItem key={entry.id} id={entry.id} className={cls('menuItem')} textValue={entry.label}>
          {entry.icon === undefined ? null : (
            <MenuIcon icon={entry.icon} className={cls('listIcon')} />
          )}
          {entry.label}
        </MenuItem>,
      ])}
    </Menu>
  );
  if (compact) {
    return (
      <ModalOverlay
        className={cls('overlay', 'sheetOverlay')}
        isOpen={at !== undefined}
        isDismissable
        onOpenChange={(open) => {
          if (!open) {
            onClose();
          }
        }}
      >
        <Modal className={cls('menuSheet')}>
          <Dialog className={cls('menuSheetDialog')} aria-label={label}>
            {menu}
          </Dialog>
        </Modal>
      </ModalOverlay>
    );
  }
  return (
    <>
      <div
        ref={anchor}
        className={cls('pointAnchor')}
        style={{ left: at?.x ?? 0, top: at?.y ?? 0 }}
        aria-hidden="true"
      />
      <Popover
        className={cls('popover')}
        triggerRef={anchor}
        isOpen={at !== undefined}
        placement="bottom start"
        onOpenChange={(open) => {
          if (!open) {
            onClose();
          }
        }}
      >
        {menu}
      </Popover>
    </>
  );
}
