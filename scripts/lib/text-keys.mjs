// The keys of the text catalogue (`packages/texts/src/en.ts`, ADR-0013) against the sources that
// use them (#318, #332): a text that no source names is found, and so is a key built from a prefix
// of the catalogue that names no group of it. A use is the key as a string, or a template literal
// that builds keys from a prefix of it (`views.menu.${id}`); a plural of i18next (`_one`, `_other`)
// is used with its key. A text with a count and the one beside it for one, `<key>One`, are used where
// `keyForCount('<key>', count)` chooses between them, also from such a prefix, and nowhere else
// (#367). A key that is built from a prefix outside a template, or through a scope of its own
// (`c('arrows.' + …)`), is not seen; the typed prefix helpers of #318 cover those.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { REPO_ROOT } from './healthydata.mjs';

/**
 * The source folders under a root that may use a text: the web app's and those of the packages. A
 * folder of `packages/` without a `src` folder has no sources, such as the `node_modules` that Git
 * leaves of a package that another branch has.
 * @param {string} root
 */
export function textSourceFolders(root) {
  return [
    'apps/web/src',
    ...readdirSync(join(root, 'packages'))
      .map((name) => `packages/${name}/src`)
      .filter((folder) => existsSync(join(root, folder))),
  ];
}

/** The source folders of this repository that may use a text. */
export const TEXT_SOURCE_FOLDERS = textSourceFolders(REPO_ROOT);

/** The catalogue itself, which names its keys without using them. */
const CATALOGUE_FILE = 'packages/texts/src/en.ts';

/** The suffixes of i18next's plurals. */
const PLURAL = /_(zero|one|two|few|many|other)$/u;

/**
 * The dotted keys of the texts of a catalogue.
 * @param {unknown} catalogue
 * @param {string} [prefix]
 * @returns {string[]}
 */
export function keysOf(catalogue, prefix = '') {
  if (typeof catalogue !== 'object' || catalogue === null) {
    return [];
  }
  return Object.entries(catalogue).flatMap(([key, value]) =>
    typeof value === 'string' ? [`${prefix}${key}`] : keysOf(value, `${prefix}${key}.`),
  );
}

/**
 * What a source text names as a text: the keys that it gives to `keyForCount`, its other strings
 * that could be keys, and the prefixes from which its template literals build keys, those outside
 * `keyForCount` once more on their own.
 * @param {string} text
 * @returns {{ counted: Set<string>, strings: Set<string>, prefixes: Set<string>, uncounted: Set<string> }}
 */
export function namedIn(text) {
  const counted = /\bkeyForCount\(\s*(['"`])([\w.-]+)\1/gu;
  const prefixesIn = (/** @type {string} */ source) =>
    new Set(
      [...source.matchAll(/`([A-Za-z][\w-]*(?:\.[\w-]+)*\.)\$\{/gu)].map(
        ([, prefix = '']) => prefix,
      ),
    );
  return {
    counted: new Set([...text.matchAll(counted)].map(([, , string = '']) => string)),
    strings: new Set(
      [...text.replaceAll(counted, '').matchAll(/(['"`])([A-Za-z][\w.-]*)\1/gu)].map(
        ([, , string = '']) => string,
      ),
    ),
    prefixes: prefixesIn(text),
    uncounted: prefixesIn(text.replaceAll(/\bkeyForCount\(\s*`/gu, '')),
  };
}

/**
 * The keys that no source names, those of a text with a count that a source names without asking
 * for the count, and the prefixes that build keys under a group of the catalogue that it lacks.
 * @param {readonly string[]} keys
 * @param {Iterable<string>} texts
 * @returns {{ unused: string[], withoutCount: string[], prefixesWithoutText: string[] }}
 */
export function judgeKeys(keys, texts) {
  const counted = new Set();
  const strings = new Set();
  const prefixes = new Set();
  const uncounted = new Set();
  for (const text of texts) {
    const named = namedIn(text);
    named.counted.forEach((key) => counted.add(key).add(`${key}One`));
    named.strings.forEach((string) => strings.add(string));
    named.prefixes.forEach((prefix) => prefixes.add(prefix));
    named.uncounted.forEach((prefix) => uncounted.add(prefix));
  }
  const unused = keys
    .filter((key) => {
      const base = key.replace(PLURAL, '');
      return (
        !counted.has(key) &&
        !strings.has(key) &&
        !strings.has(base) &&
        ![...prefixes].some((prefix) => base.startsWith(prefix))
      );
    })
    .sort();
  const withoutCount = keys
    .filter((key) => key.endsWith('One') || keys.includes(`${key}One`))
    .filter((key) => strings.has(key) || [...uncounted].some((prefix) => key.startsWith(prefix)))
    .sort();
  // A prefix counts as one of the catalogue when its first part is a group of it; the scopes of
  // their own (`arrows.`) and the strings that are no keys (`dc.`) are left alone.
  const groups = new Set(keys.map((key) => key.slice(0, key.indexOf('.') + 1)));
  const prefixesWithoutText = [...prefixes]
    .filter((prefix) => groups.has(prefix.slice(0, prefix.indexOf('.') + 1)))
    .filter((prefix) => !keys.some((key) => key.startsWith(prefix)))
    .sort();
  return { unused, withoutCount, prefixesWithoutText };
}

/**
 * The source texts of the folders, the catalogue left out.
 * @returns {string[]}
 */
export function textSources() {
  return TEXT_SOURCE_FOLDERS.flatMap((folder) =>
    readdirSync(join(REPO_ROOT, folder), { recursive: true, encoding: 'utf8' })
      .map((file) => `${folder}/${file.replaceAll('\\', '/')}`)
      .filter((file) => /\.tsx?$/u.test(file) && file !== CATALOGUE_FILE)
      .map((file) => readFileSync(join(REPO_ROOT, file), 'utf8')),
  );
}
