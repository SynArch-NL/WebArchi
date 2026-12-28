// The actions of the model tree that both shells offer on the model's folders (ADR-0020): which of
// them the user's standing on the model refuses, and the entries of New ▸ for a top-level folder,
// as Archi's TreeModelViewActionFactory.getNewObjectActions builds them
// (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/views/tree/actions/
// TreeModelViewActionFactory.java).

import {
  compareLabels,
  defaultName,
  ELEMENT_CATEGORIES,
  type ElementCategoryId,
} from '@webarchi/core';
import type { TFunction } from 'i18next';

import type { MenuEntry } from '../menu/ContextMenu.tsx';
import { profileIcon, type MenuProfile } from './profiles.ts';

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

/** The actions that edit what the tree shows, besides New ▸. */
const EDITS_SHOWN: ReadonlySet<string> = new Set([
  'cut',
  'paste',
  'delete',
  'duplicate',
  'rename',
  'generateView',
]);

/** The actions of the tree that change the model; a reader gets none of them (ADR-0016). */
const EDIT_ACTIONS: ReadonlySet<string> = new Set([
  ...EDITS_SHOWN,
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

/** Whether an action edits what the tree shows, so that it waits until that is read again (#596). */
export const editsShown = (action: string): boolean =>
  action.startsWith('new:') || EDITS_SHOWN.has(action);

/** What New ▸ creates: a folder, an element of a class or of a specialization, or a view. */
export type NewId =
  | 'new:folder'
  | `new:element:${string}`
  | `new:profile:${string}`
  | 'new:view:ArchimateDiagramModel'
  | 'new:view:SketchModel';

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
export function joined(groups: readonly (readonly MenuEntry[])[]): MenuEntry[] {
  const entries: MenuEntry[] = [];
  for (const group of groups.filter((each) => each.length > 0)) {
    if (entries.length > 0) {
      entries.push({ kind: 'separator' });
    }
    entries.push(...group);
  }
  return entries;
}
