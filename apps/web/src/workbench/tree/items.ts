// The selection of the workbench for an item of the model tree, whose items both shells share
// (model/treeItems.ts).

import type { TreeItem } from '../../model/treeItems.ts';
import type { Selected } from '../WorkbenchContext.tsx';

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
