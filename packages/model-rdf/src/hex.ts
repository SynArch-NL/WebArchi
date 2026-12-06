// xsd:hexBinary for images (ADR-0007, decision K), without Node's Buffer so that it runs in the
// browser as well. An image of the largest size (8 MiB) is 16 MiB of hexadecimal, so neither
// direction makes a string or an array element per byte.

/** The TextDecoder of browsers and Node (no DOM or Node types in this package). */
declare class TextDecoder {
  constructor(label?: string);
  decode(input?: Uint8Array): string;
}

const DIGITS = '0123456789ABCDEF';

/** The character codes of the two digits of every byte, at twice its value. */
const DIGIT_CODES = Uint8Array.from({ length: 512 }, (_, index) =>
  DIGITS.charCodeAt(index % 2 === 0 ? index >> 5 : (index >> 1) & 15),
);

/** The value of every hexadecimal digit by its character code below 128, in either case; else -1. */
const DIGIT_VALUES = Int8Array.from({ length: 128 }, (_, code) => {
  const digit = String.fromCharCode(code).toUpperCase();
  return digit.length === 1 && DIGITS.includes(digit) ? DIGITS.indexOf(digit) : -1;
});

/** The canonical (upper case) hexadecimal form of bytes. */
export function toHex(bytes: Uint8Array): string {
  const codes = new Uint8Array(bytes.length * 2);
  for (let index = 0; index < bytes.length; index++) {
    const pair = (bytes[index] ?? 0) * 2;
    codes[index * 2] = DIGIT_CODES[pair] ?? 0;
    codes[index * 2 + 1] = DIGIT_CODES[pair + 1] ?? 0;
  }
  // Every code is ASCII, which latin1 decodes one to one.
  return new TextDecoder('latin1').decode(codes);
}

/** The value of the digit at a character code, or -1. */
function digitValue(code: number): number {
  return code < 128 ? (DIGIT_VALUES[code] ?? -1) : -1;
}

/** The bytes of a hexadecimal text in either case, or `undefined` when it is not one. */
export function fromHex(text: string): Uint8Array | undefined {
  if (text.length % 2 !== 0) {
    return undefined;
  }
  const bytes = new Uint8Array(text.length / 2);
  for (let index = 0; index < bytes.length; index++) {
    const high = digitValue(text.charCodeAt(index * 2));
    const low = digitValue(text.charCodeAt(index * 2 + 1));
    if (high < 0 || low < 0) {
      return undefined;
    }
    bytes[index] = (high << 4) | low;
  }
  return bytes;
}
