// The context menu of the model tree for a selection, in the order and with the enablement of
// Archi's TreeModelView.fillContextMenu
// (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/views/tree/TreeModelView.java):
// New ▸ for the folder of the first selected item (TreeModelViewActionFactory.getNewObjectActions),
// Open View when a view is selected, Expand and Collapse when they apply, Rename..., and
// Properties, with the edits of the tree in Archi's places: Cut, Paste, and Delete after Open View,
// Duplicate before Rename..., and Generate View For... after it. Find/Replace... comes before
// Properties. New ▸ and the actions that the user's standing refuses are shared with the touch
// shell (model/treeActions.ts).

import type { TFunction } from 'i18next';

import type { MenuEntry } from '../../menu/ContextMenu.tsx';
import { canDelete, canDuplicate } from '../../model/removeAndDuplicate.tsx';
import { editsShown, joined, newEntries, type NewIn } from '../../model/treeActions.ts';
import { canRename, type TreeItem } from '../../model/treeItems.ts';
import { canMove } from '../../model/treeMove.ts';

// The model's specializations as the menus offer them, shared with the touch shell.
export { menuProfiles, profileIcon, type MenuProfile } from '../../model/profiles.ts';

/** What the menu needs to know about the items of the selection, beyond their data. */
export interface MenuItemState {
  readonly item: TreeItem;
  /** Whether the item, or a folder below it, can open further (`hasExpandableNodes`). */
  readonly expandable: boolean;
  /** Whether the item is open (Collapse applies). */
  readonly expanded: boolean;
}

/** The entries of the menu, without separators at the ends or next to each other. */
export function treeMenu(
  selection: readonly MenuItemState[],
  t: TFunction,
  place: NewIn | undefined,
  options: {
    readonly canPaste?: boolean;
    readonly canEdit: boolean;
    readonly isOwner: boolean;
    /** Whether the tree could not be read again, so that what edits its content waits (#596). */
    readonly waits?: boolean;
  },
): MenuEntry[] {
  const groups: MenuEntry[][] = [];
  const items = selection.map((state) => state.item);
  // A reader gets the reads of the model only, an owner also Save As Template... (ADR-0016).
  const { canEdit, isOwner } = options;
  // New ▸ is left out when it has nothing, such as for the model (NewMenuContributionItem).
  if (place !== undefined && canEdit) {
    groups.push([
      { kind: 'submenu', id: 'new', label: t('workbench.tree.new'), entries: newEntries(place, t) },
    ]);
  }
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
    // Cut takes what can move; Paste moves it into the selected folder (CutAction, PasteAction).
    if (canEdit) {
      groups.push([
        {
          kind: 'action',
          id: 'cut',
          label: t('workbench.tree.cut'),
          keys: 'Ctrl+X',
          disabled: !items.some(canMove),
        },
        {
          kind: 'action',
          id: 'paste',
          label: t('workbench.tree.paste'),
          keys: 'Ctrl+V',
          disabled: options.canPaste !== true,
        },
        // DeleteAction ignores what it cannot delete; it applies when one object can go.
        {
          kind: 'action',
          id: 'delete',
          label: t('workbench.tree.delete'),
          keys: 'Delete',
          disabled: !items.some(canDelete),
        },
      ]);
    }
    const collapse: MenuEntry[] = [];
    if (selection.some((state) => state.expandable)) {
      collapse.push({ kind: 'action', id: 'expand', label: t('workbench.tree.expand') });
    }
    if (selection.some((state) => state.expanded)) {
      collapse.push({ kind: 'action', id: 'collapse', label: t('workbench.tree.collapse') });
    }
    groups.push(collapse);
    // RenameAction is always added; it renames one object that can be renamed. Duplicate comes
    // before it, only when an element or view is selected.
    const [only] = items;
    if (canEdit) {
      groups.push([
        ...(items.some(canDuplicate)
          ? [
              {
                kind: 'action' as const,
                id: 'duplicate',
                label: t('workbench.tree.duplicate'),
                keys: 'Ctrl+D',
              },
            ]
          : []),
        {
          kind: 'action',
          id: 'rename',
          label: t('workbench.tree.rename'),
          keys: 'F2',
          disabled: items.length !== 1 || only === undefined || !canRename(only),
        },
      ]);
    }
    // GenerateViewAction is always added after them, enabled when an element is selected.
    if (canEdit) {
      groups.push([
        {
          kind: 'action',
          id: 'generateView',
          label: t('workbench.tree.generateView'),
          keys: 'Ctrl+G',
          disabled: !items.some((item) => item.kind === 'element'),
        },
      ]);
    }
    // Archi's Tools menu has its managers after Generate View For...; WebArchi has no menu bar
    // (refinement of iteration 15).
    if (canEdit) {
      groups.push([
        { kind: 'action', id: 'propertiesManager', label: t('managers.properties.menu') },
        {
          kind: 'action',
          id: 'specializationsManager',
          label: t('managers.specializations.menu'),
        },
      ]);
    }
    // Archi's model tree has Validate Model among its extensions, and its Tools menu after the
    // managers; WebArchi has no menu bar (refinement of iteration 16).
    groups.push([
      { kind: 'action', id: 'validateModel', label: t('validator.menu'), icon: 'Validator' },
    ]);
    // Archi's File menu has Import ▸ and Export ▸; WebArchi has no menu bar (refinement of
    // iteration 17).
    const importMenu: MenuEntry = {
      kind: 'submenu',
      id: 'import',
      label: t('exchange.menu.import'),
      entries: [
        { kind: 'action', id: 'import:model', label: t('exchange.menu.importModel') },
        { kind: 'action', id: 'import:csv', label: t('exchange.menu.importCsv') },
      ],
    };
    const exportMenu: MenuEntry = {
      kind: 'submenu',
      id: 'export',
      label: t('exchange.menu.export'),
      entries: [
        { kind: 'action', id: 'export:exchange', label: t('exchange.menu.exportExchange') },
        { kind: 'action', id: 'export:csv', label: t('exchange.menu.exportCsv') },
      ],
    };
    // Archi's File menu has Save As Template... after Save As... (SaveAsTemplateHandler); an
    // owner saves a template of the model (decision 5.16).
    groups.push([
      ...(canEdit ? [importMenu] : []),
      exportMenu,
      ...(isOwner
        ? [{ kind: 'action' as const, id: 'saveAsTemplate', label: t('templates.menu.saveAs') }]
        : []),
    ]);
    // Archi has Find/Replace... in its Edit menu only; WebArchi has no menu bar (refinement of
    // iteration 14).
    groups.push([
      { kind: 'action', id: 'findReplace', label: t('findReplace.menu'), keys: 'Ctrl+F' },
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
  return options.waits === true ? waiting(joined(groups)) : joined(groups);
}

/** The entries with those disabled that edit what the tree shows. */
const waiting = (entries: readonly MenuEntry[]): MenuEntry[] =>
  entries.map((entry) =>
    entry.kind === 'submenu'
      ? { ...entry, entries: waiting(entry.entries) }
      : entry.kind === 'action' && editsShown(entry.id)
        ? { ...entry, disabled: true }
        : entry,
  );
