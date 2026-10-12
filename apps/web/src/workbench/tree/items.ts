// The items of the model tree: the model at the top, then its folders and their contents as the
// app-api reads them (`TreeNode`), in the order of Archi's model tree.

import type { ModelDetails, TreeNode } from '@webarchi/app-api-client';
import { isAllowedConcept, type ConceptType, type ViewpointDefinition } from '@webarchi/core';

import type { Selected } from '../WorkbenchContext.tsx';

/**
 * The IDs of the tree's own items. An Archi ID never holds U+0000, which XML cannot contain, so
 * these never clash with the IDs of a model's objects.
 */
export const ROOT_ITEM = '\u0000root';
export const MODEL_ITEM = '\u0000model';

/** The model as the top item of the tree, as Archi shows it. */
export interface ModelItem {
  readonly kind: 'model';
  readonly id: string;
  readonly type: 'ArchimateModel';
  readonly text: string;
}

/** Shown while an item's data is being read. */
export interface LoadingItem {
  readonly kind: 'loading';
  readonly id: string;
  readonly type: '';
  readonly text: '';
}

export type TreeItem = ModelItem | TreeNode | LoadingItem;

export const LOADING_ITEM: LoadingItem = { kind: 'loading', id: '', type: '', text: '' };

export function modelItem(model: ModelDetails): ModelItem {
  return { kind: 'model', id: model.id, type: 'ArchimateModel', text: model.name };
}

/**
 * Whether the tree can open the item. A folder without contents cannot, as in Archi; a folder
 * whose contents the app-api did not count (above 100 subfolders) can.
 */
export function isExpandable(item: TreeItem): boolean {
  return item.kind === 'model' || (item.kind === 'folder' && item.hasChildren !== false);
}

/** Archi shows a concept that no view shows in italics. */
export function isUnused(item: TreeItem): boolean {
  return (item.kind === 'element' || item.kind === 'relationship') && item.usedInViews === false;
}

/**
 * Whether an item can be renamed (RenameCommandHandler.canRename): the model, a concept, a view,
 * and a user folder, not a top-level folder.
 */
export function canRename(item: TreeItem): boolean {
  switch (item.kind) {
    case 'loading':
      return false;
    case 'folder':
      return item.folderType === 'user';
    default:
      return true;
  }
}

/** The stored name of an item, which a rename starts from; Archi's label may differ. */
export function nameOf(item: TreeItem): string {
  return item.kind === 'model' ? item.text : item.kind === 'loading' ? '' : item.name;
}

/** The selection of the workbench for an item of the tree. */
export function selectionOf(item: TreeItem): Selected | undefined {
  switch (item.kind) {
    case 'loading':
      return undefined;
    case 'model':
      return { id: item.id, kind: 'model', type: item.type, label: item.text };
    default:
      return {
        id: item.id,
        kind: item.kind,
        type: item.type,
        label: item.label,
        ...(item.viewpoint === undefined ? {} : { viewpoint: item.viewpoint }),
        ...(item.folderType === undefined ? {} : { folderType: item.folderType }),
      };
  }
}

/**
 * Archi's viewpoint filter of the model tree (`TreeViewpointFilterProvider.getTextColor`): an
 * element whose type the viewpoint does not allow, and a relationship whose source or target type
 * it does not allow, are grey. The type of the relationship itself does not count.
 */
export function isOutsideViewpoint(item: TreeItem, viewpoint: ViewpointDefinition): boolean {
  const allowed = (type: string | undefined) =>
    type === undefined || isAllowedConcept(viewpoint, type as ConceptType);
  if (item.kind === 'element') {
    return !allowed(item.type);
  }
  if (item.kind === 'relationship') {
    return !(allowed(item.sourceType) && allowed(item.targetType));
  }
  return false;
}
