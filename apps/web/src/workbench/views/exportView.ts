// The export of a view as an image, as Archi's "Export View As Image…" makes it
// (archi-master/com.archimatetool.editor/…/diagram/util/DiagramUtils.java and
// com.archimatetool.export.svg): the drawing of the whole view with a margin of 10, as SVG, or as
// PNG on white at a scale. The image is drawn from the scene, so it is the same drawing as the
// editor's, without the selection. The images of the view go into the file as data URLs: a PNG is
// drawn from the SVG, which can load nothing from elsewhere, and an SVG file stands on its own.
// Copy As Image to Clipboard (ExportAsImageToClipboardAction) puts the PNG at 100% on the
// browser's clipboard, which a page has only in a secure context.

import { sceneImageHrefs, sceneSvgDocument, type Scene } from '@webarchi/notation';

/** The scales of the PNG export: Archi's export offers 25% to 500%; these are the useful ones. */
export const PNG_SCALES = [1, 2] as const;

/** A file name for the view: its name without the characters that file systems refuse. */
export function imageFileName(viewName: string, extension: 'svg' | 'png'): string {
  // eslint-disable-next-line no-control-regex
  const base = viewName.replace(/[\u0000-\u001f\\/:*?"<>|]/g, '_').trim();
  return `${base === '' ? 'view' : base}.${extension}`;
}

/** Hands a file to the browser to save. */
function download(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  // The browser has read the URL once the download started.
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 10_000);
}

/** A file as a data URL. */
function dataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('The image cannot be read'));
      }
    };
    reader.onerror = () => {
      reject(reader.error ?? new Error('The image cannot be read'));
    };
    reader.readAsDataURL(blob);
  });
}

/** The images that the scene draws, each as a data URL by where the editor loads it. */
async function inlineImages(scene: Scene): Promise<Map<string, string>> {
  const hrefs = sceneImageHrefs(scene);
  const inlined = await Promise.all(
    hrefs.map(async (href) => {
      const response = await fetch(href);
      if (!response.ok) {
        throw new Error(`The image ${href} cannot be loaded (HTTP ${String(response.status)})`);
      }
      return [href, await dataUrl(await response.blob())] as const;
    }),
  );
  return new Map(inlined);
}

/** The view as an SVG file: Archi's SVG export has no background. */
export async function exportSvg(scene: Scene, viewName: string): Promise<void> {
  const { markup } = sceneSvgDocument(scene, { hrefs: await inlineImages(scene) });
  download(
    new Blob([`<?xml version="1.0" encoding="UTF-8"?>\n${markup}`], { type: 'image/svg+xml' }),
    imageFileName(viewName, 'svg'),
  );
}

/** The view as a PNG image on white, as Archi makes its images, at `scale`. */
async function pngOf(scene: Scene, scale: number): Promise<Blob> {
  const { markup, bounds } = sceneSvgDocument(scene, {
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
    canvas.width = Math.round(bounds.width * scale);
    canvas.height = Math.round(bounds.height * scale);
    const context = canvas.getContext('2d');
    if (context === null) {
      throw new Error('The browser cannot draw the image');
    }
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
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

/** The view as a PNG file on white, at `scale`. */
export async function exportPng(scene: Scene, viewName: string, scale: number): Promise<void> {
  download(await pngOf(scene, scale), imageFileName(viewName, 'png'));
}

/**
 * Whether the page can put an image on the clipboard: the clipboard's `write` exists only in a
 * secure context (localhost or HTTPS), so not on the preview over the local network.
 */
export function canCopyImage(): boolean {
  return (
    window.isSecureContext &&
    typeof ClipboardItem !== 'undefined' &&
    // Outside a secure context the browser has no clipboard object at all.
    'clipboard' in navigator &&
    typeof navigator.clipboard.write === 'function'
  );
}

/**
 * The whole view at 100% as a PNG on the clipboard. The item is handed over at once with the image
 * still to come, so that the browser takes it as part of the user's gesture.
 */
export async function copyPngToClipboard(scene: Scene): Promise<void> {
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngOf(scene, 1) })]);
}
