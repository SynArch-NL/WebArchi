// The context menu of the model tree for a selection, in the order and with the enablement of
// Archi's TreeModelView.fillContextMenu
// (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/views/tree/TreeModelView.java):
// Open View when a view is selected, Expand and Collapse when they apply, and Properties. The
// edits of the tree join the menu in their places as they come: New ▸ first; Cut, Paste, and
// Delete after Open View; Duplicate before Rename....

import type { TFunction } from 'i18next';

import type { MenuEntry } from '../../menu/ContextMenu.tsx';
import { canRename, type TreeItem } from './items.ts';

/** What the menu can do; the tree carries it out. */
export type TreeActionId = 'openViews' | 'expand' | 'collapse' | 'rename' | 'properties';

/** What the menu needs to know about the items of the selection, beyond their data. */
export interface MenuItemState {
  readonly item: TreeItem;
  /** Whether the item, or a folder below it, can open further (`hasExpandableNodes`). */
  readonly expandable: boolean;
  /** Whether the item is open (Collapse applies). */
  readonly expanded: boolean;
}

/** The entries of the menu, without separators at the ends or next to each other. */
export function treeMenu(selection: readonly MenuItemState[], t: TFunction): MenuEntry[] {
  const groups: MenuEntry[][] = [];
  const items = selection.map((state) => state.item);
  // OpenDiagramAction is added when it is enabled: a view is among the selection.
  if (items.some((item) => item.kind === 'view')) {
    groups.push([
      {
        kind: 'action',
        id: 'openViews',
        label: t('workbench.tree.openView'),
        keys: 'Ctrl+Shift+O',
      },
    ]);
  }
  if (selection.length > 0) {
    const collapse: MenuEntry[] = [];
    if (selection.some((state) => state.expandable)) {
      collapse.push({ kind: 'action', id: 'expand', label: t('workbench.tree.expand') });
    }
    if (selection.some((state) => state.expanded)) {
      collapse.push({ kind: 'action', id: 'collapse', label: t('workbench.tree.collapse') });
    }
    groups.push(collapse);
    // RenameAction is always added; it renames one object that can be renamed.
    const [only] = items;
    groups.push([
      {
        kind: 'action',
        id: 'rename',
        label: t('workbench.tree.rename'),
        keys: 'F2',
        disabled: items.length !== 1 || only === undefined || !canRename(only),
      },
    ]);
    groups.push([
      {
        kind: 'action',
        id: 'properties',
        label: t('workbench.tree.properties'),
        keys: 'Alt+Enter',
      },
    ]);
  }
  const entries: MenuEntry[] = [];
  for (const group of groups.filter((each) => each.length > 0)) {
    if (entries.length > 0) {
      entries.push({ kind: 'separator' });
    }
    entries.push(...group);
  }
  return entries;
}
