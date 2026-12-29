// A view as an image, drawn by the app-api (Archi: "Export View As Image…", DiagramImageFactory
// and com.archimatetool.export.svg; the web's exportView.ts draws the same in the browser): the scene
// of the view's read model on the notation, as the editor draws it, as a standalone SVG document.
// The app-api has no canvas, so the text is measured with the notation's estimate from a sans-serif
// font's metrics, and a label may break into lines differently from the browser's drawing. The model's images go
// into the document as data URLs at their natural size, read from their bytes; an image that the
// model lacks, or whose size its bytes do not give, is left out, as the web draws none that it
// cannot load. The route serves every client of the app-api; the web keeps its own export.
//
// The image has a bound (ADR-0011, issue #294): a view of more components, or one that shows more
// images or more bytes of them, is refused (`ViewTooLarge`) instead of drawn, and the reads of
// its images share one set of permits, so that they ask HealthyData a few at a time. The document
// holds an image once for every figure that draws it, so the bytes are counted that way.

import { imageFormat, imageSize } from '@webarchi/core';
import {
  buildScene,
  ESTIMATED_MEASURE,
  sceneConceptsOf,
  sceneImageUses,
  sceneResourcesOf,
  sceneSvgDocument,
  viewImagePaths,
  type SceneImage,
  type ViewInput,
} from '@webarchi/notation';

import { Permits } from '../healthydata/permits.ts';
import { base64Text } from './base64.ts';
import { imageContentType } from './image-types.ts';
import { ModelReadError, type ModelReader } from './reader.ts';

/**
 * The most diagram components, objects and connections, of a view that is drawn as an image: the
 * number that a copy takes at once (`MAX_SNAPSHOT_COMPONENTS`). Measured: the drawing of 10,000
 * notes takes 0.4 s and gives 4.7 MB of SVG, and it grows with the components (ADR-0011).
 */
export const MAX_IMAGE_COMPONENTS = 10_000;
/** The most images that a view drawn as an image shows: one HealthyData call each. */
export const MAX_IMAGE_IMAGES = 1000;
/**
 * The most bytes of those images together, as the document holds them: an image that several
 * objects show is written once for each, so it counts once for each. They go into the document
 * as base64, four bytes for every three, so the images of a document take at most 21.3 MiB of
 * it. The images as they are read, each once, are held to the same number.
 */
export const MAX_IMAGE_BYTES = 16 * 1024 * 1024;

function tooLarge(what: string): ModelReadError {
  return new ModelReadError('ViewTooLarge', `The view ${what}; it is not drawn as an image`);
}

function tooManyBytes(): ModelReadError {
  return tooLarge(
    `shows more than ${String(MAX_IMAGE_BYTES)} bytes of images, ` +
      'an image counted for every object that shows it',
  );
}

export interface ViewImage {
  /** The SVG document, with its XML declaration. */
  readonly markup: string;
  /** The name of the view, for the file name. */
  readonly name: string;
  readonly width: number;
  readonly height: number;
}

/** An image of the model that a scene draws, and the bytes that it holds. */
interface LoadedImage extends SceneImage {
  readonly bytes: number;
}

/**
 * An image of the model as a data URL with its natural size, or nothing when it cannot be drawn.
 * `took` counts the bytes of every image read, and refuses the view beyond its bound.
 */
async function sceneImage(
  reader: ModelReader,
  modelId: string,
  path: string,
  took: (bytes: number) => void,
): Promise<LoadedImage | undefined> {
  let bytes: Uint8Array;
  try {
    ({ bytes } = await reader.image(modelId, path));
  } catch (error: unknown) {
    if (error instanceof ModelReadError && error.code === 'ImageNotFound') {
      return undefined;
    }
    throw error;
  }
  took(bytes.length);
  const format = imageFormat(bytes);
  const size = imageSize(bytes, format);
  if (size === undefined) {
    return undefined;
  }
  const type = imageContentType(path, bytes, format);
  return {
    href: `data:${type};base64,${base64Text(bytes)}`,
    ...size,
    bytes: bytes.length,
  };
}

/** The view as a standalone SVG document, as Archi's SVG export makes it: without a background. */
export async function viewSvg(
  reader: ModelReader,
  modelId: string,
  viewId: string,
): Promise<ViewImage> {
  const [content, model] = await Promise.all([reader.view(modelId, viewId), reader.model(modelId)]);
  // The view's read answers the version of every component, by its ID: as many as it has.
  const components = Object.keys(content.versions).length;
  if (components > MAX_IMAGE_COMPONENTS) {
    throw tooLarge(
      `has ${String(components)} objects and connections, more than ${String(MAX_IMAGE_COMPONENTS)}`,
    );
  }
  const concepts = sceneConceptsOf(content);
  const view = content.view as unknown as ViewInput;
  const paths = viewImagePaths(view, concepts);
  if (paths.length > MAX_IMAGE_IMAGES) {
    throw tooLarge(`shows ${String(paths.length)} images, more than ${String(MAX_IMAGE_IMAGES)}`);
  }
  // Every image is a read of its own, with its own permits (`guarded` of the reader); these
  // permits hold the reads together to as many calls at once as one read has. Once the view is
  // refused, or a read failed, the reads that still wait are not started.
  const permits = new Permits();
  let imageBytes = 0;
  let ended = false;
  const took = (bytes: number) => {
    imageBytes += bytes;
    if (imageBytes > MAX_IMAGE_BYTES) {
      throw tooManyBytes();
    }
  };
  const loaded = await Promise.all(
    paths.map((path) =>
      permits.run(async () => {
        if (ended) {
          return [path, undefined] as const;
        }
        try {
          return [path, await sceneImage(reader, modelId, path, took)] as const;
        } catch (error: unknown) {
          ended = true;
          throw error;
        }
      }),
    ),
  );
  const images = new Map<string, LoadedImage>(
    loaded.flatMap(([path, image]) => (image === undefined ? [] : [[path, image] as const])),
  );
  const scene = buildScene(
    view,
    concepts,
    ESTIMATED_MEASURE,
    sceneResourcesOf(content, model, images),
  );
  // The reads counted every image once. The document holds an image once for every figure that
  // draws it: one image of 2 MiB on forty objects is 107 MiB of document. So the bytes are
  // counted again as the scene draws them, before the document is written. Two paths with the
  // same bytes give one data URL, of which either's length is right.
  const bytesOf = new Map([...images.values()].map((image) => [image.href, image.bytes]));
  let drawnBytes = 0;
  for (const [href, uses] of sceneImageUses(scene)) {
    drawnBytes += uses * (bytesOf.get(href) ?? 0);
  }
  if (drawnBytes > MAX_IMAGE_BYTES) {
    throw tooManyBytes();
  }
  const { markup, bounds } = sceneSvgDocument(scene);
  const name = content.view.name;
  return {
    markup: `<?xml version="1.0" encoding="UTF-8"?>\n${markup}`,
    name: typeof name === 'string' ? name : '',
    width: bounds.width,
    height: bounds.height,
  };
}
