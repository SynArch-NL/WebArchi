// A view as an image, drawn by the app-api (Archi: "Export View As Image…", DiagramUtils and
// com.archimatetool.export.svg; the web's exportView.ts draws the same in the browser): the scene
// of the view's read model on the notation, as the editor draws it, as a standalone SVG document.
// The app-api has no canvas, so the text is measured with the notation's estimate from a sans-serif
// font's metrics, and a label may break into lines differently from the browser's drawing. The model's images go
// into the document as data URLs at their natural size, read from their bytes; an image that the
// model lacks, or whose size its bytes do not give, is left out, as the web draws none that it
// cannot load. The route serves every client of the app-api; the web keeps its own export.

import { imageSize } from '@webarchi/core';
import {
  buildScene,
  ESTIMATED_MEASURE,
  sceneSvgDocument,
  viewImagePaths,
  type SceneConcept,
  type SceneImage,
  type SceneView,
  type ViewInput,
} from '@webarchi/notation';

import { imageContentType } from './image-types.ts';
import { ModelReadError, type ModelReader } from './reader.ts';

export interface ViewImage {
  /** The SVG document, with its XML declaration. */
  readonly markup: string;
  /** The name of the view, for the file name. */
  readonly name: string;
  readonly width: number;
  readonly height: number;
}

/** An image of the model as a data URL with its natural size, or nothing when it cannot be drawn. */
async function sceneImage(
  reader: ModelReader,
  modelId: string,
  path: string,
): Promise<SceneImage | undefined> {
  let bytes: Uint8Array;
  try {
    ({ bytes } = await reader.image(modelId, path));
  } catch (error: unknown) {
    if (error instanceof ModelReadError && error.code === 'ImageNotFound') {
      return undefined;
    }
    throw error;
  }
  const size = imageSize(bytes);
  if (size === undefined) {
    return undefined;
  }
  const type = imageContentType(path, bytes);
  return { href: `data:${type};base64,${Buffer.from(bytes).toString('base64')}`, ...size };
}

/** The view as a standalone SVG document, as Archi's SVG export makes it: without a background. */
export async function viewSvg(
  reader: ModelReader,
  modelId: string,
  viewId: string,
): Promise<ViewImage> {
  const [content, model] = await Promise.all([reader.view(modelId, viewId), reader.model(modelId)]);
  const concepts = new Map<string, SceneConcept>(
    content.concepts.map((each) => [each.id, each as unknown as SceneConcept]),
  );
  const views = new Map<string, SceneView>(
    content.views.map((each) => [each.id, { type: each.type, name: each.name }]),
  );
  const view = content.view as unknown as ViewInput;
  const loaded = await Promise.all(
    viewImagePaths(view, concepts).map(
      async (path) => [path, await sceneImage(reader, modelId, path)] as const,
    ),
  );
  const images = new Map<string, SceneImage>(
    loaded.flatMap(([path, image]) => (image === undefined ? [] : [[path, image] as const])),
  );
  const scene = buildScene(view, concepts, ESTIMATED_MEASURE, {
    images,
    views,
    labels: new Map(Object.entries(content.labels)),
    arm: model.arm,
    fillColours: model.appearance.fillColours,
  });
  const { markup, bounds } = sceneSvgDocument(scene);
  const name = content.view.name;
  return {
    markup: `<?xml version="1.0" encoding="UTF-8"?>\n${markup}`,
    name: typeof name === 'string' ? name : '',
    width: bounds.width,
    height: bounds.height,
  };
}
