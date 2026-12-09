/** Whether a character may appear in XML 1.0, as an .archimate file must hold every text. */
export function isXmlCharacter(codePoint: number): boolean {
  return (
    codePoint === 0x9 ||
    codePoint === 0xa ||
    codePoint === 0xd ||
    (codePoint >= 0x20 && codePoint <= 0xd7ff) ||
    (codePoint >= 0xe000 && codePoint <= 0xfffd) ||
    (codePoint >= 0x10000 && codePoint <= 0x10ffff)
  );
}

/** The first character of a text that XML 1.0 cannot hold, as `U+XXXX`, if any. */
export function firstNonXmlCharacter(text: string): string | undefined {
  for (const character of text) {
    const codePoint = character.codePointAt(0) ?? 0;
    if (!isXmlCharacter(codePoint)) {
      return `U+${codePoint.toString(16).toUpperCase().padStart(4, '0')}`;
    }
  }
  return undefined;
}

/** A text of a whole model that XML 1.0 cannot hold: the object that holds it, and where. */
export interface NonXmlText {
  /** The ID of the nearest object around the text, or undefined for the model itself. */
  readonly objectId: string | undefined;
  /** The field within that object, such as `name` or `properties[0].value`. */
  readonly field: string;
  /** The first character that XML 1.0 cannot hold, as `U+XXXX`. */
  readonly character: string;
}

/**
 * The first text of a whole model, as JSON, that an .archimate file cannot hold (issue #445):
 * every string, in every object of the model, its features, properties, and bounds included. It
 * walks as deep as the model nests, which the reading of a file and the limit of an operation's
 * nesting bound (issue #294).
 */
export function firstNonXmlText(model: unknown): NonXmlText | undefined {
  function walk(
    value: unknown,
    objectId: string | undefined,
    field: string,
  ): NonXmlText | undefined {
    if (typeof value === 'string') {
      const character = firstNonXmlCharacter(value);
      return character === undefined ? undefined : { objectId, field, character };
    }
    if (Array.isArray(value)) {
      for (const [index, item] of value.entries()) {
        const found = walk(item, objectId, `${field}[${String(index)}]`);
        if (found !== undefined) {
          return found;
        }
      }
      return undefined;
    }
    if (typeof value !== 'object' || value === null) {
      return undefined;
    }
    // An object with an ID of its own is named by it; any other, such as a property or bounds,
    // by the field of its nearest object that holds it.
    const { id } = value as { readonly id?: unknown };
    const own = value !== model && typeof id === 'string';
    for (const [name, item] of Object.entries(value)) {
      const found = own
        ? walk(item, id, name)
        : walk(item, objectId, field === '' ? name : `${field}.${name}`);
      if (found !== undefined) {
        return found;
      }
    }
    return undefined;
  }
  return walk(model, undefined, '');
}
