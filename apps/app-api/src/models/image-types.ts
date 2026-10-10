// The media type of a stored image, for the image route. Archi takes PNG, JPEG, GIF, BMP, TIFF, ICO,
// and SVG files as images and keeps their extension in the path; the bytes decide where they can,
// so that a file with a misleading extension is not served as something else.

const SIGNATURES: readonly (readonly [string, readonly number[]])[] = [
  ['image/png', [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]],
  ['image/jpeg', [0xff, 0xd8, 0xff]],
  ['image/gif', [0x47, 0x49, 0x46, 0x38]],
  ['image/bmp', [0x42, 0x4d]],
  ['image/tiff', [0x49, 0x49, 0x2a, 0x00]],
  ['image/tiff', [0x4d, 0x4d, 0x00, 0x2a]],
  ['image/vnd.microsoft.icon', [0x00, 0x00, 0x01, 0x00]],
];

const SVG_PATH = /\.svg$/i;

/**
 * The media type of an image: by its first bytes; an SVG file, which is text, by its extension;
 * anything else as bytes without a type.
 */
export function imageContentType(path: string, bytes: Uint8Array): string {
  for (const [type, signature] of SIGNATURES) {
    if (signature.every((byte, index) => bytes[index] === byte)) {
      return type;
    }
  }
  return SVG_PATH.test(path) ? 'image/svg+xml' : 'application/octet-stream';
}
