// The images of a model: their paths in Archi's format, their formats, adding image bytes as Archi
// does, and the size to which Archi scales an image to show it.
//
// Ported from Archi (MIT, see THIRD_PARTY_NOTICES.md): ArchiveManager.isImageName,
// createArchiveImagePathname, getFileNameExtension, getImagePaths, and addByteContentEntry
// (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/model/impl/ArchiveManager.java),
// and ImageFactory.getScaledSize (archi-master/com.archimatetool.editor/src/com/archimatetool/
// editor/ui/ImageFactory.java). Archi names images with EMF's EcoreUtil.generateUUID; WebArchi builds
// a name of the same form from random bytes, without EMF (EPL) code. Archi takes any file that its
// image library (SWT) can read; WebArchi recognises the formats of Archi's file dialog
// (ImageManagerDialog: PNG, JPEG, GIF, TIFF, BMP, ICO, and SVG) by their first bytes, and an SVG
// file by its text.

import { randomUuid } from './ids.ts';
import { visitModel } from './model.ts';
import type { ArchimateModel } from './generated/model-types.ts';

/** The TextDecoder of browsers and Node (no DOM or Node types in this package). */
declare class TextDecoder {
  constructor(label?: string, options?: { fatal?: boolean; ignoreBOM?: boolean });
  decode(input?: Uint8Array): string;
}

/** The folder of the images in an archive and the start of every image path. */
export const IMAGES_FOLDER = 'images/';

/**
 * The largest image that WebArchi stores, in bytes (decision K, ADR-0007; 2 MiB until the user's
 * revision of 2026-11-14): its bytes in hexadecimal double its size in a request.
 */
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

/** The image names that Archi generates: `_`, 22 characters, and any extension. */
const IMAGE_NAME = /^_[A-Za-z0-9+_/-]{22}.*$/;

const BASE64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** The image paths of a model in the order in which they are first used (`getImagePaths`). */
export function imagePathsOf(model: ArchimateModel): string[] {
  const paths = new Set<string>();
  visitModel(model, (object) => {
    const { imagePath } = object as { readonly imagePath?: unknown };
    if (typeof imagePath === 'string' && imagePath !== '') {
      paths.add(imagePath);
    }
  });
  return [...paths];
}

/** Whether a file name has the form of the image names that Archi generates. */
export function isImageName(name: string | undefined): boolean {
  return name !== undefined && IMAGE_NAME.test(name);
}

/** The extension of a file name in lower case, with its dot, or `''` if it has none. */
export function fileNameExtension(fileName: string): string {
  const index = fileName.lastIndexOf('.');
  return index > 0 && index < fileName.length - 1 ? fileName.slice(index).toLowerCase() : '';
}

/** 16 bytes as 22 characters of URL-safe base64 without padding. */
function base64Url(bytes: Uint8Array): string {
  let result = '';
  for (let index = 0; index < bytes.length; index += 3) {
    const chunk =
      ((bytes[index] ?? 0) << 16) | ((bytes[index + 1] ?? 0) << 8) | (bytes[index + 2] ?? 0);
    const characters = Math.min(4, Math.ceil(((bytes.length - index) * 8) / 6));
    for (let position = 0; position < characters; position++) {
      result += BASE64URL.charAt((chunk >> (18 - position * 6)) & 63);
    }
  }
  return result;
}

/** 16 random bytes from a random UUID. */
function randomBytes(): Uint8Array {
  const hex = randomUuid().replaceAll('-', '');
  return Uint8Array.from({ length: 16 }, (_, index) =>
    Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16),
  );
}

/**
 * A new image path in Archi's format for an image file, for example
 * `images/_ad8YQI9BEfCZHKJivCqCyg.png`: a random name with the file's extension in lower case.
 */
export function createImagePath(fileName: string, bytes: () => Uint8Array = randomBytes): string {
  return `${IMAGES_FOLDER}_${base64Url(bytes())}${fileNameExtension(fileName)}`;
}

/** The formats of images that WebArchi stores, as Archi's file dialog offers them. */
export type ImageFormat = 'png' | 'jpeg' | 'gif' | 'bmp' | 'ico' | 'tiff' | 'svg';

/** The image formats that Archi (SWT) can show, by their first bytes. */
const IMAGE_SIGNATURES: readonly {
  readonly format: ImageFormat;
  readonly bytes: readonly number[];
}[] = [
  { format: 'png', bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  { format: 'jpeg', bytes: [0xff, 0xd8, 0xff] },
  { format: 'gif', bytes: [0x47, 0x49, 0x46, 0x38] },
  { format: 'bmp', bytes: [0x42, 0x4d] },
  { format: 'ico', bytes: [0x00, 0x00, 0x01, 0x00] },
  { format: 'tiff', bytes: [0x49, 0x49, 0x2a, 0x00] },
  { format: 'tiff', bytes: [0x4d, 0x4d, 0x00, 0x2a] },
];

/** The media types of the image formats. */
export const IMAGE_MEDIA_TYPES: Readonly<Record<ImageFormat, string>> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  bmp: 'image/bmp',
  ico: 'image/vnd.microsoft.icon',
  tiff: 'image/tiff',
  svg: 'image/svg+xml',
};

/** What may come before the root element of an XML document: its declaration, comments, a DTD. */
const XML_PROLOG = /^(?:\s+|<\?xml[^>]*\?>|<!--[\s\S]*?-->|<!DOCTYPE[^[>]*(?:\[[\s\S]*?\])?\s*>)*/;
/** The start of an `svg` root element, with or without a prefix. */
const SVG_ROOT = /^<(?:[A-Za-z_][\w.-]*:)?svg[\s/>]/;

/**
 * Whether bytes are an SVG image: UTF-8 text, a byte order mark allowed, whose root element is
 * `svg`. Archi 5.10 reads SVG files through its image library; the text decides here.
 */
function isSvg(bytes: Uint8Array): boolean {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return false;
  }
  const prolog = XML_PROLOG.exec(text)?.[0] ?? '';
  return SVG_ROOT.test(text.slice(prolog.length));
}

/** The format of an image by its first bytes or as SVG text, or `undefined` if it is none. */
export function imageFormat(bytes: Uint8Array): ImageFormat | undefined {
  return (
    IMAGE_SIGNATURES.find((signature) =>
      signature.bytes.every((byte, index) => bytes[index] === byte),
    )?.format ?? (isSvg(bytes) ? 'svg' : undefined)
  );
}

function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
  return left.length === right.length && left.every((byte, index) => byte === right[index]);
}

/**
 * Adds image bytes to the images of a model as Archi does: bytes that are already there keep
 * their path; otherwise they get `imagePath`, or a new path when `imagePath` is in use for other
 * bytes. Throws for bytes that are not an image Archi can show.
 */
export function addImage(
  images: ReadonlyMap<string, Uint8Array>,
  imagePath: string,
  bytes: Uint8Array,
  newPath: (fileName: string) => string = createImagePath,
): { readonly images: ReadonlyMap<string, Uint8Array>; readonly path: string } {
  for (const [path, existing] of images) {
    if (sameBytes(existing, bytes)) {
      return { images, path };
    }
  }
  if (imageFormat(bytes) === undefined) {
    throw new Error('Not a supported image file');
  }
  const path = images.has(imagePath) ? newPath(imagePath) : imagePath;
  return { images: new Map([...images, [path, bytes]]), path };
}

/** A width and a height in pixels. */
export interface ImageSize {
  readonly width: number;
  readonly height: number;
}

/**
 * The size of an image scaled so that neither side is larger than `maxSize`, keeping its
 * proportions; an image that fits keeps its size, and an image without a size has none
 * (`ImageFactory.getScaledSize`, with Java's `float` arithmetic and `Math.round`).
 */
export function scaledSize(width: number, height: number, maxSize: number): ImageSize {
  if (width <= 0 || height <= 0) {
    return { width: 0, height: 0 };
  }
  if (width <= maxSize && height <= maxSize) {
    return { width, height };
  }
  const f = Math.fround;
  const ratio = Math.min(f(maxSize / width), f(maxSize / height));
  // Java's Math.round of a float since Java 7: the nearest integer, a half up, without rounding the
  // sum to a float.
  const round = (value: number) => Math.floor(f(value) + 0.5);
  return { width: round(f(width * ratio)), height: round(f(height * ratio)) };
}

/** The markers of a JPEG frame header (SOF0 to SOF15, without the DHT, JPG, and DAC markers). */
const JPEG_FRAME_MARKERS = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);

const dataViewOf = (bytes: Uint8Array) =>
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

const sized = (width: number, height: number): ImageSize | undefined =>
  Number.isInteger(width) && width > 0 && Number.isInteger(height) && height > 0
    ? { width, height }
    : undefined;

/** The width and height of the IHDR chunk, which follows the signature. */
function pngSize(bytes: Uint8Array): ImageSize | undefined {
  if (bytes.length < 24 || String.fromCharCode(...bytes.subarray(12, 16)) !== 'IHDR') {
    return undefined;
  }
  const data = dataViewOf(bytes);
  return sized(data.getUint32(16), data.getUint32(20));
}

/** The height and width of the first frame header, past the segments before it. */
function jpegSize(bytes: Uint8Array): ImageSize | undefined {
  const data = dataViewOf(bytes);
  let offset = 2;
  while (offset + 9 <= bytes.length) {
    if (bytes[offset] !== 0xff) {
      return undefined;
    }
    const marker = bytes[offset + 1] ?? 0;
    if (marker === 0xff) {
      // A fill byte before a marker.
      offset += 1;
      continue;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      // A marker without a segment.
      offset += 2;
      continue;
    }
    if (JPEG_FRAME_MARKERS.has(marker)) {
      // The segment: its length, the sample precision, the height, and the width.
      return sized(data.getUint16(offset + 7), data.getUint16(offset + 5));
    }
    offset += 2 + data.getUint16(offset + 2);
  }
  return undefined;
}

/** The logical screen size of the header, little-endian. */
function gifSize(bytes: Uint8Array): ImageSize | undefined {
  if (bytes.length < 10) {
    return undefined;
  }
  const data = dataViewOf(bytes);
  return sized(data.getUint16(6, true), data.getUint16(8, true));
}

/**
 * The width and height of the info header (a negative height means a top-down image), or of the
 * 12-byte core header of OS/2, which holds them as 16 bits.
 */
function bmpSize(bytes: Uint8Array): ImageSize | undefined {
  if (bytes.length < 26) {
    return undefined;
  }
  const data = dataViewOf(bytes);
  if (data.getUint32(14, true) === 12) {
    return sized(data.getUint16(18, true), data.getUint16(20, true));
  }
  return sized(data.getInt32(18, true), Math.abs(data.getInt32(22, true)));
}

/** The value of an attribute of the root element's start tag, or nothing. */
function rootAttribute(startTag: string, name: string): string | undefined {
  const match = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(startTag);
  return match === null ? undefined : (match[1] ?? match[2]);
}

/** The CSS absolute units in pixels at 96 dots per inch; a length without a unit is in pixels. */
const CSS_UNITS: Readonly<Record<string, number>> = {
  '': 1,
  px: 1,
  pt: 96 / 72,
  pc: 16,
  in: 96,
  cm: 96 / 2.54,
  mm: 96 / 25.4,
  q: 96 / 25.4 / 4,
};

/**
 * A length in pixels: a number with no unit or an absolute unit. Nothing for a percentage or a
 * relative unit, which a browser resolves against a context that an image has not.
 */
function pixels(value: string | undefined): number | undefined {
  const match = /^\s*([0-9]*\.?[0-9]+)\s*([a-z%]*)\s*$/i.exec(value ?? '');
  if (match === null) {
    return undefined;
  }
  const unit = CSS_UNITS[(match[2] ?? '').toLowerCase()];
  return unit === undefined ? undefined : Number(match[1]) * unit;
}

/**
 * The size of an SVG image as a browser reports it: its root element's width and height in
 * absolute units; one of them with the other from the viewBox's ratio; or, without both, the
 * size of its viewBox. Nothing without either.
 */
function svgSize(bytes: Uint8Array): ImageSize | undefined {
  const text = new TextDecoder('utf-8').decode(bytes);
  const prolog = XML_PROLOG.exec(text)?.[0] ?? '';
  const startTag = /^<(?:[A-Za-z_][\w.-]*:)?svg\b([^>]*)>/.exec(text.slice(prolog.length))?.[1];
  if (startTag === undefined) {
    return undefined;
  }
  const width = pixels(rootAttribute(startTag, 'width'));
  const height = pixels(rootAttribute(startTag, 'height'));
  const viewBox = (rootAttribute(startTag, 'viewBox') ?? '')
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  const [, , boxWidth, boxHeight] = viewBox;
  const box =
    viewBox.length === 4 &&
    boxWidth !== undefined &&
    boxHeight !== undefined &&
    boxWidth > 0 &&
    boxHeight > 0
      ? { width: boxWidth, height: boxHeight }
      : undefined;
  const size =
    width !== undefined && height !== undefined
      ? { width, height }
      : box === undefined
        ? undefined
        : width !== undefined
          ? { width, height: (width * box.height) / box.width }
          : height !== undefined
            ? { width: (height * box.width) / box.height, height }
            : box;
  return size === undefined ? undefined : sized(Math.round(size.width), Math.round(size.height));
}

/**
 * The natural size of an image in pixels, read from its bytes: a PNG, JPEG, GIF, or BMP by its
 * header, and an SVG by its root element's width and height or its viewBox, as a browser reports
 * them. Nothing for the other formats that Archi shows (TIFF, ICO), and for bytes without a size:
 * such an image is not drawn, as the web draws none that it cannot load.
 */
export function imageSize(
  bytes: Uint8Array,
  /** The format of the bytes when the caller knows it already; read from them otherwise. */
  format: ImageFormat | undefined = imageFormat(bytes),
): ImageSize | undefined {
  switch (format) {
    case 'png':
      return pngSize(bytes);
    case 'jpeg':
      return jpegSize(bytes);
    case 'gif':
      return gifSize(bytes);
    case 'bmp':
      return bmpSize(bytes);
    case 'svg':
      return svgSize(bytes);
    default:
      return undefined;
  }
}
