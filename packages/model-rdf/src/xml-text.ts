// The texts that a model file can hold (ADR-0007): an .archimate file is XML 1.0, so a text that
// the mapping stores holds no character outside XML 1.0's, or the export would drop it silently.

import { shownArchiId, type ArchimateModel, type ModelObject } from '@webarchi/core';

import { featurePlan } from './plan.ts';
import { XSD_STRING } from './triples.ts';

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

/** A text of a model that XML 1.0 cannot hold: the object that holds it, and where. */
export interface NonXmlText {
  /** The Archi ID of the nearest object with one around the text, or undefined for the model. */
  readonly objectId: string | undefined;
  /** The feature within that object, such as `name` or `properties[0].value`. */
  readonly field: string;
  /** The first character that XML 1.0 cannot hold, as `U+XXXX`. */
  readonly character: string;
}

/**
 * The first text that the mapping would store of a whole model and that an .archimate file cannot
 * hold (issue #445): the text features of every object that the mapping stores, of the objects
 * that it contains (properties and features included) too. It walks the features of each object's
 * class only, so a value that the mapping ignores is not asked, and the field that it names is
 * made of the metamodel's feature names and list indexes, whatever the model holds. It walks as
 * deep as the model nests, which the reading of a file and the limit of an operation's nesting
 * bound (issue #294).
 */
export function firstNonXmlText(model: ArchimateModel): NonXmlText | undefined {
  const walk = (
    object: ModelObject,
    objectId: string | undefined,
    prefix: string,
  ): NonXmlText | undefined => {
    for (const { feature, mapping } of featurePlan(object.eClass)) {
      const value: unknown = Reflect.get(object, feature.name);
      const field = prefix === '' ? feature.name : `${prefix}.${feature.name}`;
      if (mapping.kind === 'literal' && mapping.datatype === XSD_STRING) {
        const character = typeof value === 'string' ? firstNonXmlCharacter(value) : undefined;
        if (character !== undefined) {
          return { objectId, field, character };
        }
      } else if (mapping.kind === 'contained') {
        const children = Array.isArray(value)
          ? (value as readonly ModelObject[])
          : value === undefined
            ? []
            : [value as ModelObject];
        for (const [index, child] of children.entries()) {
          const { id } = child as { readonly id?: unknown };
          const found =
            typeof id === 'string'
              ? walk(child, id, '')
              : walk(child, objectId, feature.many ? `${field}[${String(index)}]` : field);
          if (found !== undefined) {
            return found;
          }
        }
      }
    }
    return undefined;
  };
  return walk(model, undefined, '');
}

/** The refusal of a {@link NonXmlText}, naming the object, by its shown ID, and the field. */
export function nonXmlTextMessage(text: NonXmlText): string {
  const holder =
    text.objectId === undefined ? 'the model' : `object ${shownArchiId(text.objectId)}`;
  return `The ${text.field} of ${holder} holds the character ${text.character}, which an .archimate file cannot hold`;
}
