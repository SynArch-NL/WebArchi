// Texts by key for any shell: a key is the path of a text in the catalogue (`validator.menuLabel`),
// and a text holds its values as `{{name}}`, as i18next interpolates them, so that the web app's
// i18next and a shell without one read the same catalogue. The keys are typed from the catalogue,
// so that a key that is not a text fails the typecheck, as i18next's typed keys do in the web app.

import type { en } from './en.ts';

/** A catalogue: nested objects of texts, keyed as the web app's i18next resources are. */
export interface Catalogue {
  readonly [key: string]: string | Catalogue;
}

/** The dotted keys of the texts of a catalogue: `validator.categories.error`. */
export type CatalogueKeys<T> = {
  [K in keyof T & string]: T[K] extends string
    ? K
    : T[K] extends object
      ? `${K}.${CatalogueKeys<T[K]>}`
      : never;
}[keyof T & string];

/** A key of the English catalogue. */
export type TextKey = CatalogueKeys<typeof en>;

/**
 * A text by its key, with its values filled in; the key itself when the catalogue lacks it. The
 * keys are the catalogue's; `Translate<string>` takes any.
 */
export type Translate<Key extends string = TextKey> = (
  key: Key,
  values?: Readonly<Record<string, string | number>>,
) => string;

/** The text at a dotted key of a catalogue, or nothing. */
export function textOf(catalogue: Catalogue, key: string): string | undefined {
  let current: string | Catalogue | undefined = catalogue;
  for (const part of key.split('.')) {
    if (typeof current !== 'object') {
      return undefined;
    }
    current = current[part];
  }
  return typeof current === 'string' ? current : undefined;
}

/** A text with its `{{name}}` values filled in; a value the text names and the call lacks stays. */
export function interpolate(
  text: string,
  values: Readonly<Record<string, string | number>> = {},
): string {
  return text.replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (whole, name: string) => {
    const value = values[name];
    return value === undefined ? whole : String(value);
  });
}

/** The translate function of a catalogue: the text by key with its values, without escaping. */
export function translator<T extends Catalogue>(catalogue: T): Translate<CatalogueKeys<T>> {
  return (key, values) => {
    const text = textOf(catalogue, key);
    return text === undefined ? key : interpolate(text, values);
  };
}

/** The keys of the texts with a text of their own for one beside them, `<key>One` (#367). */
export type CountedTextKey = {
  [K in TextKey]: `${K}One` extends TextKey ? K : never;
}[TextKey];

/**
 * The key of the text for a count, for the translate function of any shell: `<key>One` for one,
 * and `<key>` for every other number.
 */
export function keyForCount<Key extends CountedTextKey>(
  key: Key,
  count: number,
): Key | `${Key}One` {
  return count === 1 ? `${key}One` : key;
}

/** A value escaped for HTML, as i18next escapes an interpolated value: `& < > " ' /`. */
export function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"'/]/g,
    (character) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '/': '&#x2F;' })[
        character
      ] ?? character,
  );
}
