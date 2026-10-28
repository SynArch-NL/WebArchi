// The media type of a stored image, for the image route. Archi takes PNG, JPEG, GIF, BMP, TIFF, ICO,
// and SVG files as images and keeps their extension in the path; the bytes decide where they can
// (`imageFormat` of `core`, SVG by its text), so that a file with a misleading extension is not
// served as something else. An SVG file that is not one by its text keeps its type by its path.

import { IMAGE_MEDIA_TYPES, imageFormat, type ImageFormat } from '@webarchi/core';

const SVG_PATH = /\.svg$/i;

/**
 * The media type of an image: by its first bytes or as SVG text; an SVG file by its extension;
 * anything else as bytes without a type.
 */
export function imageContentType(
  path: string,
  bytes: Uint8Array,
  /** The format of the bytes when the caller knows it already; read from them otherwise. */
  format: ImageFormat | undefined = imageFormat(bytes),
): string {
  if (format !== undefined) {
    return IMAGE_MEDIA_TYPES[format];
  }
  return SVG_PATH.test(path) ? 'image/svg+xml' : 'application/octet-stream';
}
