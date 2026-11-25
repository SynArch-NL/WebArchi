// What a view's selection stands for in the model, for both shells, as the classic shell's view
// editor found it: what Select in Model Tree, the touch shell's Show in Model, shows
// (SelectElementInTreeAction: the concepts of the selected components, the views that references
// refer to, or the view itself when nothing is selected), and the elements that Generate View For…
// generates a view for (GenerateViewAction: the elements of the selected objects, by their names or
// their classes' default names).

import { defaultName, modelTreeSelection, type AnyDiagramModel } from '@webarchi/core';
import type { Scene } from '@webarchi/notation';

import type { GenerateElement } from './generateView.tsx';

/** What Select in Model Tree shows for the selected components, or for the view without any. */
export function inModelOf(
  view: Readonly<Record<string, unknown>> | undefined,
  viewId: string,
  ids: readonly string[],
): string[] {
  return view === undefined
    ? []
    : modelTreeSelection(view as unknown as AnyDiagramModel, ids.length === 0 ? [viewId] : ids);
}

/** The concepts of the selected objects with their names, for Generate View For…. */
export function generateElementsOf(
  scene: Scene,
  ids: readonly string[],
  concepts: ReadonlyMap<
    string,
    { readonly id: string; readonly type: string; readonly name: string }
  >,
): GenerateElement[] {
  return ids.flatMap((id) => {
    const elementId = scene.objects.find((object) => object.id === id)?.elementId;
    const concept = elementId === undefined ? undefined : concepts.get(elementId);
    return concept === undefined
      ? []
      : [
          {
            id: concept.id,
            type: concept.type,
            label: concept.name === '' ? defaultName(concept.type) : concept.name,
          },
        ];
  });
}
