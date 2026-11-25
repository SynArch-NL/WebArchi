// Find/Replace in the model tree (Archi: TreeModelViewerFindReplaceProvider), on the find of a model
// that both shells make (`model/modelFind.ts`): the tree gives its selection, and selects and shows
// the matches at their folders. A workbench holds one model, so the search is that model's
// (refinement of iteration 14).

import type { TreeFindCandidate } from '@webarchi/core';

import { useModelFind, type FindMatch } from '../../model/modelFind.ts';
import { MODEL_ITEM, type TreeItem } from '../../model/treeItems.ts';
import { useWorkbench } from '../WorkbenchContext.tsx';

/** What the find sees of an item of the tree: its kind, folder type, and stored name. */
function candidateOf(item: TreeItem): TreeFindCandidate | undefined {
  switch (item.kind) {
    case 'loading':
      return undefined;
    case 'model':
      return { id: item.id, kind: 'model', name: item.text };
    default:
      return {
        id: item.id,
        kind: item.kind,
        name: item.name,
        ...(item.folderType === undefined ? {} : { folderType: item.folderType }),
      };
  }
}

/**
 * Registers the provider of a tree under `owner`, over its selection (`selected`), for the
 * Find/Replace dialog.
 */
export function useTreeFind(owner: string, selected: () => readonly TreeItem[]): void {
  const { modelId, reveal } = useWorkbench();
  useModelFind(owner, {
    modelId,
    // Find goes on from the first selected item; the find read names the model by its ID.
    first: () => {
      const [first] = selected();
      const candidate = first === undefined ? undefined : candidateOf(first);
      return candidate === undefined
        ? undefined
        : { ...candidate, id: candidate.kind === 'model' ? modelId : candidate.id };
    },
    // The model as the top item, the rest at their folders.
    show: (matches: readonly FindMatch[]) => {
      const [first, ...others] = matches.map((match) => ({
        id: match.kind === 'model' ? MODEL_ITEM : match.id,
        path: match.path,
      }));
      if (first !== undefined) {
        reveal(first.id, first.path, others);
      }
    },
  });
}
