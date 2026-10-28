// Texts by key for any shell: a key is the path of a text in the catalogue (`validator.item`),
// and a text holds its values as `{{name}}`, as i18next interpolates them, so that the web app's
// i18next and a shell without one read the same catalogue.

/** A text by its key, with its values filled in; the key itself when the catalogue lacks it. */
export type Translate = (key: string, values?: Readonly<Record<string, string | number>>) => string;

/** A catalogue: nested objects of texts, keyed as the web app's i18next resources are. */
export interface Catalogue {
  readonly [key: string]: string | Catalogue;
}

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
export function translator(catalogue: Catalogue): Translate {
  return (key, values) => {
    const text = textOf(catalogue, key);
    return text === undefined ? key : interpolate(text, values);
  };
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
