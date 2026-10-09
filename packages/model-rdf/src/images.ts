// How an image is stored (ADR-0007, decision K): an SVG image as its SVG source, so that it reads
// and compares as code; any other image (PNG, JPEG, GIF, BMP, TIFF, ICO) as its bytes. The export
// must give back the exact bytes of the file, so an SVG is stored as text only when its UTF-8
// encoding gives back those bytes.

/** The TextDecoder and TextEncoder of browsers and Node (no DOM or Node types in this package). */
declare class TextDecoder {
  constructor(label?: string, options?: { fatal?: boolean; ignoreBOM?: boolean });
  decode(input?: Uint8Array): string;
}
declare class TextEncoder {
  encode(input?: string): Uint8Array;
}

const SVG_PATH = /\.svg$/i;

/**
 * The SVG source of an image, or `undefined` when it is stored as bytes: when its path does not
 * end with `.svg`, its bytes are not UTF-8, or it holds U+0000, which PostgreSQL text cannot
 * store. A byte order mark stays part of the text.
 */
export function svgSource(path: string, bytes: Uint8Array): string | undefined {
  if (!SVG_PATH.test(path)) {
    return undefined;
  }
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return undefined;
  }
  if (text.includes('\u0000')) {
    return undefined;
  }
  const encoded = new TextEncoder().encode(text);
  if (encoded.length !== bytes.length || encoded.some((byte, index) => byte !== bytes[index])) {
    return undefined;
  }
  return text;
}

/** The bytes of an SVG image from its stored source. */
export function svgBytes(source: string): Uint8Array {
  return new TextEncoder().encode(source);
}
