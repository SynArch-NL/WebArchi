// The thumbnails of a template, which Archi's Save As Template draws of the views
// (com.archimatetool.templates/…/wizard/TemplateUtils.java, createThumbnailImage; Archi's own
// code, MIT): the drawing of the whole view with its margin, scaled down to fit 512 by 512 and
// never up, as PNG on white with a border of one pixel in rgb(64, 64, 64). WebArchi draws it from
// the scene of the view, as the export of a view as an image does.

import type { QueryClient } from '@tanstack/react-query';
import { DEFAULT_ARM_SETTINGS } from '@webarchi/core';
import {
  buildScene,
  sceneSvgDocument,
  viewImagePaths,
  type Scene,
  type SceneConcept,
  type SceneView,
  type ViewInput,
} from '@webarchi/notation';

import { modelQuery, readView, viewImagesQuery } from '../api/queries.ts';
import { inlineImages } from '../workbench/views/exportView.ts';
import { textMeasure } from '../workbench/views/textMeasure.ts';

/** The largest width and height of a thumbnail (TemplateManager.THUMBNAIL_WIDTH and _HEIGHT). */
export const THUMBNAIL_SIZE = 512;
const BORDER = 'rgb(64, 64, 64)';

/** The scene of a stored view, as its editor draws it. */
export async function viewScene(
  client: QueryClient,
  modelId: string,
  viewId: string,
): Promise<Scene> {
  const [content, model] = await Promise.all([
    readView(modelId, viewId),
    client.query(modelQuery(modelId)).catch(() => undefined),
  ]);
  const concepts: ReadonlyMap<string, SceneConcept> = new Map(
    content.concepts.map((each) => [each.id, each as unknown as SceneConcept]),
  );
  const views = new Map<string, SceneView>(
    content.views.map((each) => [each.id, { type: each.type, name: each.name }]),
  );
  const view = content.view as unknown as ViewInput;
  const paths = viewImagePaths(view, concepts);
  const images =
    paths.length === 0 ? new Map() : await client.query(viewImagesQuery(modelId, paths));
  return buildScene(view, concepts, textMeasure(), {
    images,
    views,
    labels: new Map(Object.entries(content.labels)),
    arm: model?.arm ?? DEFAULT_ARM_SETTINGS,
    ...(model?.appearance.fillColours === undefined
      ? {}
      : { fillColours: model.appearance.fillColours }),
  });
}

/** The scale that fits the image into `size` by `size` without making it larger. */
export function thumbnailScale(width: number, height: number, size = THUMBNAIL_SIZE): number {
  return Math.min(1, size / width, size / height);
}

/** The thumbnail of a scene as a PNG file, at most `size` pixels wide and high. */
export async function thumbnailPng(
  scene: Scene,
  size = THUMBNAIL_SIZE,
  border = true,
): Promise<Blob> {
  const { bounds } = sceneSvgDocument(scene);
  const scale = thumbnailScale(bounds.width, bounds.height, size);
  const { markup } = sceneSvgDocument(scene, {
    scale,
    background: '#ffffff',
    hrefs: await inlineImages(scene),
  });
  const url = URL.createObjectURL(new Blob([markup], { type: 'image/svg+xml' }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bounds.width * scale));
    canvas.height = Math.max(1, Math.round(bounds.height * scale));
    const context = canvas.getContext('2d');
    if (context === null) {
      throw new Error('The browser cannot draw the image');
    }
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    if (border) {
      // gc.drawRectangle(0, 0, width - 1, height - 1): a line of one pixel along the edges.
      context.strokeStyle = BORDER;
      context.lineWidth = 1;
      context.strokeRect(0.5, 0.5, canvas.width - 1, canvas.height - 1);
    }
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, 'image/png');
    });
    if (blob === null) {
      throw new Error('The browser cannot make a PNG image');
    }
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** At most this many thumbnails besides the key thumbnail (ITemplate.MAX_THUMBNAILS). */
export const MAX_THUMBNAILS = 50;

/**
 * The numbers of the thumbnails of the views, as Save As Template gives them (createZipFile): the
 * key view 1, the other views 2, 3, … in their order, up to 50; a view past the limit gets none.
 * The same rule as `thumbnailNumbers` of the exchange package, which the web does not load.
 */
export function thumbnailNumbers(
  viewIds: readonly string[],
  keyViewId: string | undefined,
): Map<string, number> {
  const numbers = new Map<string, number>();
  let next = 2;
  for (const id of viewIds) {
    if (id === keyViewId) {
      numbers.set(id, 1);
    } else if (next <= MAX_THUMBNAILS) {
      numbers.set(id, next++);
    }
  }
  return numbers;
}
