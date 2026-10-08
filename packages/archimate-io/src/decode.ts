// Turns the bytes of an XML file into text: the encoding of a byte order mark, else the one of
// the XML declaration, else UTF-8, as XML parsers detect it. Archi writes UTF-8.

/** The TextDecoder of browsers and Node (no DOM or Node types in this package). */
declare class TextDecoder {
  constructor(label?: string, options?: { fatal?: boolean });
  decode(input?: Uint8Array): string;
}

const BYTE_ORDER_MARKS: readonly {
  readonly bytes: readonly number[];
  readonly encoding: string;
}[] = [
  { bytes: [0xef, 0xbb, 0xbf], encoding: 'utf-8' },
  { bytes: [0xfe, 0xff], encoding: 'utf-16be' },
  { bytes: [0xff, 0xfe], encoding: 'utf-16le' },
];

/** The encoding of the XML declaration in the first bytes, if any. */
function declaredEncoding(bytes: Uint8Array): string | undefined {
  // The declaration is ASCII in every encoding that has no byte order mark.
  const start = String.fromCharCode(...bytes.subarray(0, 200));
  return /^<\?xml\s[^>]*?encoding\s*=\s*["']([A-Za-z][\w.:-]*)["']/.exec(start)?.[1];
}

/** The encoding in which to read an XML file. */
export function xmlEncoding(bytes: Uint8Array): string {
  const mark = BYTE_ORDER_MARKS.find((candidate) =>
    candidate.bytes.every((byte, index) => bytes[index] === byte),
  );
  return mark?.encoding ?? declaredEncoding(bytes)?.toLowerCase() ?? 'utf-8';
}

/**
 * The text of an XML file. Throws an Error with a readable message for an unknown encoding or
 * bytes that are not valid in the encoding.
 */
export function decodeXml(bytes: Uint8Array): string {
  const encoding = xmlEncoding(bytes);
  let decoder: TextDecoder;
  try {
    decoder = new TextDecoder(encoding, { fatal: true });
  } catch {
    throw new Error(`The encoding '${encoding}' is not supported.`);
  }
  try {
    // TextDecoder drops a byte order mark of its own encoding.
    return decoder.decode(bytes);
  } catch {
    throw new Error(`The file is not valid ${encoding} text.`);
  }
}
