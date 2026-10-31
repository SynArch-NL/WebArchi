// The context menu of the model tree for a selection, in the order and with the enablement of
// Archi's TreeModelView.fillContextMenu
// (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/views/tree/TreeModelView.java):
// New ▸ for the folder of the first selected item (TreeModelViewActionFactory.getNewObjectActions),
// Open View when a view is selected, Expand and Collapse when they apply, Rename..., and
// Properties, with the edits of the tree in Archi's places: Cut, Paste, and Delete after Open View,
// Duplicate before Rename..., and Generate View For... after it. Find/Replace... comes before
// Properties.

import {
  canHaveProfileImage,
  compareLabels,
  defaultName,
  ELEMENT_CATEGORIES,
  type ElementCategoryId,
} from '@webarchi/core';
import type { TFunction } from 'i18next';

import { imageUrl } from '../../api/queries.ts';
import { IMAGE_ICON } from '../../icons.tsx';
import type { MenuEntry } from '../../menu/ContextMenu.tsx';
import { canRename, type TreeItem } from './items.ts';
import { canMove } from './move.tsx';
import { canDelete, canDuplicate } from './removeAndDuplicate.tsx';

/** What the menu can do; the tree carries it out. */
export type TreeActionId =
  | 'openViews'
  | 'cut'
  | 'paste'
  | 'delete'
  | 'expand'
  | 'collapse'
  | 'duplicate'
  | 'rename'
  | 'generateView'
  | 'propertiesManager'
  | 'specializationsManager'
  | 'validateModel'
  | 'export:exchange'
  | 'import:model'
  | 'import:csv'
  | 'export:csv'
  | 'saveAsTemplate'
  | 'findReplace'
  | 'properties'
  | NewId;

/** The actions of the tree that change the model; a reader gets none of them (ADR-0016). */
const EDIT_ACTIONS: ReadonlySet<string> = new Set([
  'cut',
  'paste',
  'delete',
  'duplicate',
  'rename',
  'generateView',
  'propertiesManager',
  'specializationsManager',
  'import:model',
  'import:csv',
  'saveAsTemplate',
]);

/**
 * Whether an action of the tree is refused for the user's standing on the model: every edit and
 * New ▸ for a reader, Save As Template... for anyone but an owner. The menu hides what this
 * refuses, and the keys that reach the actions directly ask it too (TreeRows), so the two agree.
 */
export function refusedTreeAction(
  action: TreeActionId,
  options: { readonly canEdit: boolean; readonly isOwner: boolean },
): boolean {
  return (
    (!options.canEdit && (action.startsWith('new:') || EDIT_ACTIONS.has(action))) ||
    (!options.isOwner && action === 'saveAsTemplate')
  );
}

/** What New ▸ creates: a folder, an element of a class or of a specialization, or a view. */
export type NewId =
  | 'new:folder'
  | `new:element:${string}`
  | `new:profile:${string}`
  | 'new:view:ArchimateDiagramModel'
  | 'new:view:SketchModel';

/** A specialization of the model, as New ▸ offers it. */
export interface MenuProfile {
  readonly id: string;
  readonly name: string;
  readonly conceptType: string;
  /** Where the browser finds its image, which is its icon; none without one. */
  readonly imageUrl?: string;
}

/** The specializations of a model as the menus and the palette offer them, with their images. */
export function menuProfiles(
  modelId: string,
  profiles:
    | readonly {
        readonly id: string;
        readonly name: string;
        readonly conceptType: string;
        readonly imagePath?: string;
      }[]
    | undefined,
): MenuProfile[] {
  return (profiles ?? []).map(({ id, name, conceptType, imagePath }) => ({
    id,
    name,
    conceptType,
    ...(imagePath === undefined || !canHaveProfileImage(conceptType)
      ? {}
      : { imageUrl: imageUrl(modelId, imagePath) }),
  }));
}

/** The icon of a specialization: its image, or the icon of its class. */
export function profileIcon(profile: MenuProfile): string {
  return profile.imageUrl === undefined ? profile.conceptType : `${IMAGE_ICON}${profile.imageUrl}`;
}

/** Where New ▸ creates: the folder of the first selected item, below its top-level folder. */
export interface NewIn {
  /** The folder type of the top-level folder, such as business or diagrams. */
  readonly topType: string;
  readonly profiles: readonly MenuProfile[];
}

/** The categories of elements that each top-level folder offers, in Archi's groups. */
const LAYERS: Readonly<Record<string, readonly (readonly ElementCategoryId[])[]>> = {
  strategy: [['strategy']],
  business: [['business']],
  application: [['application']],
  technology: [['technology'], ['physical']],
  motivation: [['motivation']],
  implementation_migration: [['implementationMigration']],
  other: [['other'], ['connector']],
};

const CLASSES: ReadonlyMap<ElementCategoryId, readonly string[]> = new Map(
  ELEMENT_CATEGORIES.map((category) => [category.id, category.elementTypes]),
);

/** The entries of New ▸, as TreeModelViewActionFactory.getNewObjectActions builds them. */
export function newEntries(place: NewIn, t: TFunction): MenuEntry[] {
  const groups: MenuEntry[][] = [
    [{ kind: 'action', id: 'new:folder', label: t('workbench.tree.newFolder'), icon: 'Folder' }],
  ];
  if (place.topType === 'diagrams') {
    groups.push([
      {
        kind: 'action',
        id: 'new:view:ArchimateDiagramModel',
        label: t('workbench.tree.newArchimateView'),
        icon: 'ArchimateDiagramModel',
      },
      {
        kind: 'action',
        id: 'new:view:SketchModel',
        label: t('workbench.tree.newSketch'),
        icon: 'SketchModel',
      },
    ]);
  }
  const layer = LAYERS[place.topType] ?? [];
  for (const categories of layer) {
    groups.push(
      categories.flatMap((category) =>
        (CLASSES.get(category) ?? []).map((type): MenuEntry => ({
          kind: 'action',
          id: `new:element:${type}`,
          label: defaultName(type),
          icon: type,
        })),
      ),
    );
  }
  // The specializations of the layer's classes, sorted by name as Archi's Collator sorts them,
  // group by group.
  const sorted = [...place.profiles].sort((a, b) => compareLabels(a.name, b.name));
  groups.push(
    layer.flatMap((categories) => {
      const classes = new Set(categories.flatMap((category) => CLASSES.get(category) ?? []));
      return sorted
        .filter((profile) => classes.has(profile.conceptType))
        .map((profile): MenuEntry => ({
          kind: 'action',
          id: `new:profile:${profile.id}`,
          label: profile.name,
          icon: profileIcon(profile),
        }));
    }),
  );
  return joined(groups);
}

/** Groups with a separator between them, without empty groups. */
function joined(groups: readonly (readonly MenuEntry[])[]): MenuEntry[] {
  const entries: MenuEntry[] = [];
  for (const group of groups.filter((each) => each.length > 0)) {
    if (entries.length > 0) {
      entries.push({ kind: 'separator' });
    }
    entries.push(...group);
  }
  return entries;
}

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
  place?: NewIn,
  options: {
    readonly canPaste?: boolean;
    readonly canEdit?: boolean;
    readonly isOwner?: boolean;
  } = {},
): MenuEntry[] {
  const groups: MenuEntry[][] = [];
  const items = selection.map((state) => state.item);
  // A reader gets the reads of the model only, an owner also Save As Template... (ADR-0016).
  const canEdit = options.canEdit !== false;
  const isOwner = options.isOwner !== false;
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
  return joined(groups);
}
