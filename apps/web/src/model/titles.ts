// The titles of the model's objects as both shells show them (ADR-0020), after Archi's labels.

import { DEFAULT_NAMES } from '@webarchi/core';

const TYPE_NAMES: Readonly<Record<string, string | undefined>> = DEFAULT_NAMES;

/** The name of a concept type, as Archi names it, or the type itself. */
export const typeName = (type: string): string => TYPE_NAMES[type] ?? type;

/**
 * Archi's title of a concept: "name (Type)", or the type; a relationship adds its ends, as
 * "name (Type) (source - target)", when they are known.
 */
export function conceptTitle(concept: {
  readonly name: string;
  readonly type: string;
  readonly source?: { readonly label: string } | undefined;
  readonly target?: { readonly label: string } | undefined;
}): string {
  const named =
    concept.name.trim() === ''
      ? typeName(concept.type)
      : `${concept.name} (${typeName(concept.type)})`;
  return concept.source === undefined || concept.target === undefined
    ? named
    : `${named} (${concept.source.label} - ${concept.target.label})`;
}
