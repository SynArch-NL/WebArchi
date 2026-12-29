// The part of the comparison with Archi's images that runs in the browser (compare-views.ts bundles
// it): a view drawn as the web draws and exports it, and the pixels in which its image differs from
// Archi's.

import { sceneSvgDocument, type Scene } from '@webarchi/notation';

import { drawnScene } from '../../../apps/web/src/views/drawnScene.ts';
import { pngOf } from '../../../apps/web/src/views/exportView.ts';
import { difference, type Pixels } from './pixels.ts';
import type { PageFunctions, ReferenceView } from './types.ts';

/** The scene of a view, built by the web from the same answers of the app-api. */
const sceneOf = ({ view, content, model, images }: ReferenceView): Scene =>
  drawnScene({ ...content, view }, model, new Map(images));

export const compareView: PageFunctions['compareView'] = async (view, archiPng) => {
  const ours = await pngOf(sceneOf(view), 1);
  const [archiPixels, ourPixels] = await Promise.all([decoded(bytesOf(archiPng)), decoded(ours)]);
  const marked = greyed(
    archiPixels,
    Math.max(archiPixels.width, ourPixels.width),
    Math.max(archiPixels.height, ourPixels.height),
  );
  const found = difference(archiPixels, ourPixels, (x, y) => {
    marked.data.set([230, 0, 0], (y * marked.width + x) * 4);
  });
  return {
    ...found,
    archi: { width: archiPixels.width, height: archiPixels.height },
    ours: { width: ourPixels.width, height: ourPixels.height },
    oursPng: await base64Of(ours),
    differencePng: await base64Of(await pngFile(marked)),
  };
};

export const showView: PageFunctions['showView'] = (view) => {
  document.body.innerHTML = sceneSvgDocument(sceneOf(view)).markup;
  return [...document.querySelectorAll('text')].map((element) => {
    // Asking for its length has the browser lay the text out now. It names no font of one that it
    // has not laid out yet.
    element.getComputedTextLength();
    const { fontFamily, fontWeight, fontStyle } = getComputedStyle(element);
    const style = [
      ...(Number(fontWeight) >= 600 ? ['bold'] : []),
      ...(fontStyle === 'normal' ? [] : ['italic']),
    ];
    return {
      text: element.textContent,
      font: (fontFamily.split(',')[0] ?? '').replaceAll('"', ''),
      style: style.join(' ') || 'regular',
    };
  });
};

function canvasOf(width: number, height: number) {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d');
  if (context === null) {
    throw new Error('The browser has no canvas');
  }
  return { canvas, context };
}

async function decoded(file: Blob): Promise<Pixels> {
  const bitmap = await createImageBitmap(file);
  const { context } = canvasOf(bitmap.width, bitmap.height);
  context.drawImage(bitmap, 0, 0);
  return context.getImageData(0, 0, bitmap.width, bitmap.height);
}

/** An image in light grey at the top left of a larger one, to mark pixels on. */
function greyed(image: Pixels, width: number, height: number): ImageData {
  const grey = new ImageData(width, height);
  grey.data.fill(255);
  for (let y = 0; y < image.height; y += 1) {
    for (let x = 0; x < image.width; x += 1) {
      const i = (y * image.width + x) * 4;
      const [red = 0, green = 0, blue = 0] = image.data.subarray(i, i + 3);
      const light = 255 - Math.round((255 - (red + green + blue) / 3) / 4);
      grey.data.set([light, light, light], (y * width + x) * 4);
    }
  }
  return grey;
}

function pngFile(image: ImageData): Promise<Blob> {
  const { canvas, context } = canvasOf(image.width, image.height);
  context.putImageData(image, 0, 0);
  return canvas.convertToBlob({ type: 'image/png' });
}

const bytesOf = (base64: string) =>
  new Blob([Uint8Array.from(atob(base64), (character) => character.charCodeAt(0))]);

async function base64Of(file: Blob): Promise<string> {
  let binary = '';
  for (const byte of new Uint8Array(await file.arrayBuffer())) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}
