// What the compose files of the preview and the smoke stack differ in from production's (#319,
// #332): production's file with the names, subnets, and addresses of the other stack put in, both
// as Compose reads them (the merge keys applied), compared value by value. What differs beyond
// that is listed in scripts/lib/compose-parity.test.mjs, path by path, so that a change to
// production's file that the other stacks do not follow, or the reverse, fails there until it is
// followed or listed.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { parse } from 'yaml';

import { REPO_ROOT } from './healthydata.mjs';

/**
 * @typedef {readonly [RegExp, string | ((match: string, ...groups: string[]) => string)]} Replacement
 * @typedef {{ file: string, replacements: readonly Replacement[] }} ComposeStack
 */

/** The subnets of production, by their third number: the database, the CA, the API, the web. */
const PRODUCTION_SUBNETS = ['20', '21', '22', '23'];

/**
 * The replacements that turn production's names and subnets into a stack's.
 * @param {string} stack the stack's word in its names: `preview`, `smoke`
 * @param {string} script the word of its scripts: `pnpm stack:<script>:`
 * @param {readonly string[]} subnets its subnets, as the third number, in production's order
 * @returns {readonly Replacement[]}
 */
function namesOf(stack, script, subnets) {
  return [
    [/webarchi-production/g, `webarchi-${stack}`],
    [/WebArchi production CA/g, `WebArchi ${stack} CA`],
    [/webarchi_session_production/g, `webarchi_session_${stack}`],
    [/WEBARCHI_PRODUCTION_WEB_NAME/g, `WEBARCHI_${stack.toUpperCase()}_WEB_NAME`],
    [/pnpm stack:prod:update/g, `pnpm stack:${script}`],
    [
      /\b10\.231\.(2[0-3])\./g,
      (_match, third) => `10.231.${subnets[PRODUCTION_SUBNETS.indexOf(third)] ?? third}.`,
    ],
  ];
}

/** @type {Readonly<Record<'preview' | 'smoke', ComposeStack>>} */
export const COMPOSE_STACKS = {
  preview: {
    file: 'docker-compose.preview.yml',
    replacements: namesOf('preview', 'preview:update', ['12', '14', '16', '18']),
  },
  smoke: {
    file: 'docker-compose.test.yml',
    replacements: namesOf('smoke', 'test:up', ['11', '13', '15', '17']),
  },
};

/**
 * A compose file of infra/docker as Compose reads it, with the merge keys applied.
 * @param {string} file
 * @returns {unknown}
 */
export function readCompose(file) {
  return parse(readFileSync(join(REPO_ROOT, 'infra/docker', file), 'utf8'), { merge: true });
}

/**
 * Every string of a value with the replacements applied.
 * @param {unknown} value
 * @param {readonly Replacement[]} replacements
 * @returns {unknown}
 */
export function replaced(value, replacements) {
  if (typeof value === 'string') {
    return replacements.reduce(
      (text, [pattern, replacement]) =>
        text.replace(
          pattern,
          /** @type {(match: string, ...groups: string[]) => string} */ (replacement),
        ),
      value,
    );
  }
  if (Array.isArray(value)) {
    return value.map((item) => replaced(item, replacements));
  }
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, replaced(item, replacements)]),
    );
  }
  return value;
}

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
const isMapping = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * The paths of keys (`services.web.ports`) at which two compose values differ: a key that one of
 * them lacks, with all below it, is one path; a list is one value.
 * @param {unknown} expected
 * @param {unknown} actual
 * @param {string} [path]
 * @returns {string[]}
 */
export function differences(expected, actual, path = '') {
  if (isMapping(expected) && isMapping(actual)) {
    return [...new Set([...Object.keys(expected), ...Object.keys(actual)])].flatMap((key) => {
      const below = path === '' ? key : `${path}.${key}`;
      if (!(key in expected) || !(key in actual)) {
        return [below];
      }
      return differences(expected[key], actual[key], below);
    });
  }
  return JSON.stringify(expected) === JSON.stringify(actual) ? [] : [path];
}

/**
 * The paths at which a stack's compose file differs from production's with the stack's names put
 * in.
 * @param {ComposeStack} stack
 * @returns {string[]}
 */
export function differencesFromProduction(stack) {
  return differences(
    replaced(readCompose('docker-compose.production.yml'), stack.replacements),
    readCompose(stack.file),
  ).sort();
}

/**
 * The value of a compose value at a path of keys, or undefined where it has none.
 * @param {unknown} value
 * @param {string} path
 * @returns {unknown}
 */
export function valueAt(value, path) {
  return path
    .split('.')
    .reduce((found, key) => (isMapping(found) && key in found ? found[key] : undefined), value);
}

/**
 * A digest of production's values at the paths of keys at which a stack may differ: a listed path
 * exempts the stack from production's value there, so a change of that value has to be looked at
 * for the stack as well.
 * @param {readonly string[]} paths
 * @returns {string}
 */
export function productionDigest(paths) {
  const production = readCompose('docker-compose.production.yml');
  return createHash('sha256')
    .update(JSON.stringify(paths.map((path) => [path, valueAt(production, path) ?? null])))
    .digest('hex')
    .slice(0, 16);
}
