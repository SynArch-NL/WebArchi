// Base64 text of the requests and answers: image bytes, thumbnails, and files.

/**
 * Base64 as `Buffer` writes it: characters of the alphabet and at most two `=` at the end, in a
 * length that is a multiple of four (checked beside it). A pattern without a repeated group, as a
 * group repeated once per four characters overflows the stack of the regular expression above
 * about 3 MiB of bytes.
 */
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

/** The bytes of base64 text, or `undefined` when it is not base64. */
export function base64Bytes(text: string): Uint8Array | undefined {
  return text.length % 4 === 0 && BASE64.test(text)
    ? new Uint8Array(Buffer.from(text, 'base64'))
    : undefined;
}

/** Bytes as base64 text. */
export function base64Text(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64');
}
