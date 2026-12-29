// The scene of a view from what was read of it: the one function that every drawing of a view is
// built by, so the views of both shells and what they export (viewScene.ts), the thumbnails of a
// template, and the comparison with Archi's images, which therefore sees what goes wrong here (#388,
// tests/gui/compare/page.ts). The previews of the figures, which are of no view, are not
// (figurePreview.ts). It reads nothing and knows no React, so that the comparison can call it
// without the app around it.

import {
  buildScene,
  sceneConceptsOf,
  sceneResourcesOf,
  type ModelReadModel,
  type Scene,
  type SceneConcept,
  type SceneImage,
  type ViewInput,
  type ViewReadModel,
} from '@webarchi/notation';

import { textMeasure } from './textMeasure.ts';

/**
 * The scene of a view: from the app-api's answers for the view and for its model (Archi's defaults
 * without the model), and the images of the view that loaded, by their path. A caller that has the
 * view's concepts by ID already gives them too.
 */
export const drawnScene = (
  content: ViewReadModel & { readonly view: ViewInput },
  model: ModelReadModel | undefined,
  images: ReadonlyMap<string, SceneImage>,
  concepts: ReadonlyMap<string, SceneConcept> = sceneConceptsOf(content),
): Scene =>
  buildScene(content.view, concepts, textMeasure(), sceneResourcesOf(content, model, images));
