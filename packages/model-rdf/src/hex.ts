// xsd:hexBinary for images (ADR-0007, decision K), without Node's Buffer so that it runs in the
// browser as well.

const DIGITS = '0123456789ABCDEF';

/** The canonical (upper case) hexadecimal form of bytes. */
export function toHex(bytes: Uint8Array): string {
  const characters = new Array<string>(bytes.length);
  for (let index = 0; index < bytes.length; index++) {
    const byte = bytes[index] ?? 0;
    characters[index] = (DIGITS[byte >> 4] ?? '') + (DIGITS[byte & 15] ?? '');
  }
  return characters.join('');
}

/** The bytes of a hexadecimal text in either case, or `undefined` when it is not one. */
export function fromHex(text: string): Uint8Array | undefined {
  if (text.length % 2 !== 0 || !/^[0-9A-Fa-f]*$/.test(text)) {
    return undefined;
  }
  const bytes = new Uint8Array(text.length / 2);
  for (let index = 0; index < bytes.length; index++) {
    bytes[index] = Number.parseInt(text.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}
