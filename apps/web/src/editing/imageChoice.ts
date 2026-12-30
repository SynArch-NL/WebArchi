// The image that the gallery chose and the edit that shows it, as Archi's ImageChooserSection and
// ImageManagerDialog do (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/
// propertysections/ImageChooserSection.java, ImageManagerDialog.java): an image of the model by its
// path, a file (ArchiveManager.addImageFromFile), or an image of another model, whose bytes are
// copied (copyImageBytes). A new image is added in the same edit that shows it, so that one undo
// takes both away; bytes that the model holds already keep their path, as a dry run of addImage
// tells (ADR-0007).

import type { Operation, OperationResult } from '@webarchi/app-api-client';
import { createImagePath, IMAGE_MEDIA_TYPES, imageFormat, MAX_IMAGE_BYTES } from '@webarchi/core';

import { imageUrl } from '../api/queries.ts';

/** What the gallery chose. */
export type ImageChoice =
  | { readonly kind: 'stored'; readonly path: string }
  | { readonly kind: 'file'; readonly file: File }
  | { readonly kind: 'model'; readonly modelId: string; readonly path: string };

export type AddImage = Extract<Operation, { type: 'addImage' }>;

/** Why a file is not taken as an image before it is sent. */
export class ImageRefused extends Error {
  override readonly name = 'ImageRefused';
  readonly reason: 'tooLarge' | 'unsupported' | 'unreadable';

  constructor(reason: 'tooLarge' | 'unsupported' | 'unreadable', message: string) {
    super(message);
    this.reason = reason;
  }
}

/** Bytes as base64, in parts that String.fromCharCode takes. */
export function base64Of(bytes: Uint8Array): string {
  let text = '';
  const PART = 0x8000;
  for (let start = 0; start < bytes.length; start += PART) {
    text += String.fromCharCode(...bytes.subarray(start, start + PART));
  }
  return btoa(text);
}

/** Makes a read: within a time limit where edits wait behind it (`inTime`). */
type Reads = <T>(read: () => Promise<T>) => Promise<T>;

/**
 * The bytes of a file that the browser picked or that was dropped, read only when its size is at
 * most {@link MAX_IMAGE_BYTES}.
 */
export async function fileBytes(file: Blob, reads: Reads = (read) => read()): Promise<Uint8Array> {
  if (file.size > MAX_IMAGE_BYTES) {
    throw tooLarge(file.size);
  }
  try {
    return new Uint8Array(await reads(() => file.arrayBuffer()));
  } catch {
    throw new ImageRefused('unreadable', 'The file could not be read');
  }
}

function tooLarge(size: number): ImageRefused {
  return new ImageRefused(
    'tooLarge',
    `The image has ${String(size)} bytes; at most ${String(MAX_IMAGE_BYTES)} can be stored`,
  );
}

/**
 * Checks a file before it is sent, as the app-api would refuse it: at most {@link MAX_IMAGE_BYTES}
 * (decision K), and a PNG, JPEG, GIF, BMP, TIFF, ICO, or SVG file.
 */
export function checkImageFile(bytes: Uint8Array): void {
  if (bytes.length > MAX_IMAGE_BYTES) {
    throw tooLarge(bytes.length);
  }
  if (imageFormat(bytes) === undefined) {
    throw new ImageRefused('unsupported', 'Not a supported image file');
  }
}

async function bytesOfImage(modelId: string, path: string): Promise<Uint8Array> {
  const response = await fetch(imageUrl(modelId, path));
  if (!response.ok) {
    throw new ImageRefused('unreadable', `The image ${path} could not be read`);
  }
  return new Uint8Array(await response.arrayBuffer());
}

/**
 * The path of the image that an edit shows, and the addImage that comes first when the model does
 * not hold the bytes yet. A file or an image of another model takes a new path of Archi's form; a
 * dry run of its addImage answers the path of the same bytes when the model holds them. The dry run
 * goes through the editing (`dryRun`), which reads the model again when it is refused as a refused
 * edit does (#455). `reads` makes the read of the bytes.
 */
export async function imageEdit(
  dryRun: (add: AddImage) => Promise<OperationResult>,
  choice: ImageChoice,
  reads: Reads = (read) => read(),
): Promise<{ readonly path: string; readonly add?: AddImage }> {
  if (choice.kind === 'stored') {
    return { path: choice.path };
  }
  const [fileName, bytes] =
    choice.kind === 'file'
      ? [choice.file.name, await fileBytes(choice.file, reads)]
      : [choice.path, await reads(() => bytesOfImage(choice.modelId, choice.path))];
  checkImageFile(bytes);
  const add: AddImage = {
    type: 'addImage',
    path: createImagePath(fileName),
    data: base64Of(bytes),
  };
  const result = await dryRun(add);
  const path = result.image ?? add.path;
  return result.changed ? { path, add } : { path };
}

/** A data URL of a new image, for a preview before an edit stores it. */
export function imageSource(add: AddImage): string {
  const bytes = Uint8Array.from(atob(add.data), (character) => character.charCodeAt(0));
  const format = imageFormat(bytes);
  const type = format === undefined ? 'application/octet-stream' : IMAGE_MEDIA_TYPES[format];
  return `data:${type};base64,${add.data}`;
}
