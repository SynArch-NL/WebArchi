// The HealthyData contract that WebArchi builds on: a snapshot of HealthyData's OpenAPI document
// (`/docs/openapi.json` on `main`) and the TypeScript types generated from it for
// packages/healthydata-client (docs/technology-choices.md, HealthyData client), with
// @hey-api/openapi-ts (scripts/lib/openapi-client.mjs).
//
// HealthyData describes its API in Dutch, and repository content is in English (AGENTS.md), so the
// snapshot keeps the contract and leaves out the prose: descriptions, summaries, and examples. It
// also leaves out the tags that group operations in HealthyData's Swagger UI: they shape no request,
// answer, or generated type, so a renamed tag is no change of the contract. The same holds for the
// name and the version number of the API.

import { format, resolveConfig } from 'prettier';

import { renderClient } from './openapi-client.mjs';

/** The snapshot of the contract, relative to the repository root. */
export const OPENAPI_SNAPSHOT_PATH = 'packages/healthydata-client/openapi/healthydata.openapi.json';

/** The directory whose files are all generated from the snapshot. */
export const OPENAPI_GENERATED_DIR = 'packages/healthydata-client/src/generated';

/** Prose in an OpenAPI document that is no part of the contract. */
const PROSE_KEYS = new Set(['description', 'summary', 'example', 'examples', 'externalDocs']);

/** The keys of a path item that hold an operation (OpenAPI 3, Path Item Object). */
const OPERATION_KEYS = new Set([
  'get',
  'put',
  'post',
  'delete',
  'options',
  'head',
  'patch',
  'trace',
]);

/**
 * The contract of an OpenAPI document without its prose, its title, its version, and its operation
 * tags, with object keys in a fixed order, so that two documents with the same contract are equal
 * as text.
 * @param {unknown} document the OpenAPI document as HealthyData serves it
 * @returns {unknown}
 */
export function contractOf(document) {
  return withoutProse(withoutName(withoutTags(document)));
}

/**
 * A copy of a document without the title and the version in its `info`, which are no part of what a
 * client calls: the name of the API, which changed when HealthyData became Trilibre, and its version
 * number, which goes up with every version of Trilibre, also when no route or schema changes. A
 * property named `title` or `version` in a schema stays.
 * @param {unknown} document
 * @returns {unknown}
 */
function withoutName(document) {
  if (typeof document !== 'object' || document === null || Array.isArray(document)) {
    return document;
  }
  const rest = { .../** @type {Record<string, unknown>} */ (document) };
  if (typeof rest.info === 'object' && rest.info !== null) {
    const info = { .../** @type {Record<string, unknown>} */ (rest.info) };
    delete info.title;
    delete info.version;
    rest.info = info;
  }
  return rest;
}

/**
 * A copy of a document without the document's `tags` list and without the `tags` of its
 * operations. A property named `tags` in a schema stays: only these two places are touched.
 * @param {unknown} document
 * @returns {unknown}
 */
function withoutTags(document) {
  if (typeof document !== 'object' || document === null || Array.isArray(document)) {
    return document;
  }
  const rest = { .../** @type {Record<string, unknown>} */ (document) };
  delete rest.tags;
  const paths = rest.paths;
  if (typeof paths !== 'object' || paths === null || Array.isArray(paths)) {
    return rest;
  }
  /** @type {Record<string, unknown>} */
  const result = {};
  for (const [path, item] of Object.entries(paths)) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      result[path] = item;
      continue;
    }
    result[path] = Object.fromEntries(
      Object.entries(item).map(([key, operation]) => {
        if (
          !OPERATION_KEYS.has(key) ||
          typeof operation !== 'object' ||
          operation === null ||
          Array.isArray(operation)
        ) {
          return [key, operation];
        }
        const kept = { .../** @type {Record<string, unknown>} */ (operation) };
        delete kept.tags;
        return [key, kept];
      }),
    );
  }
  return { ...rest, paths: result };
}

/**
 * A value without its prose, with object keys in a fixed order.
 * @param {unknown} value
 * @param {boolean} [keysAreNames] whether the keys of `value` are property names (the value of
 *   `properties`), so that a property called `description` stays in the contract
 * @returns {unknown}
 */
function withoutProse(value, keysAreNames = false) {
  if (Array.isArray(value)) {
    return value.map((item) => withoutProse(item));
  }
  if (typeof value !== 'object' || value === null) {
    return value;
  }
  /** @type {Record<string, unknown>} */
  const result = {};
  const record = /** @type {Record<string, unknown>} */ (value);
  for (const key of Object.keys(record).sort()) {
    if (!keysAreNames && PROSE_KEYS.has(key)) {
      continue;
    }
    result[key] = withoutProse(record[key], !keysAreNames && key === 'properties');
  }
  return result;
}

/**
 * The snapshot file of a document: its contract as formatted JSON.
 * @param {unknown} document the OpenAPI document as HealthyData serves it
 * @param {string} filePath the absolute path of the snapshot, for the formatting configuration
 * @returns {Promise<string>}
 */
export async function renderSnapshot(document, filePath) {
  const config = (await resolveConfig(filePath)) ?? {};
  return format(JSON.stringify(contractOf(document)), { ...config, filepath: filePath });
}

/**
 * The generated client of the contract in a snapshot: each file of the generated folder, relative
 * to it, with its content.
 * @param {string} snapshot the snapshot file
 * @param {string} folder the absolute path of the generated folder
 * @returns {Promise<Map<string, string>>}
 */
export function renderGeneratedClient(snapshot, folder) {
  return renderClient(JSON.parse(snapshot), folder, [
    'Generated by scripts/generate-healthydata-client.mjs from',
    `${OPENAPI_SNAPSHOT_PATH}, the contract of HealthyData's OpenAPI document. Do not edit.`,
  ]);
}

/**
 * The paths and schemas that two snapshots do not share, and whether they differ at all.
 * @param {string} expected the committed snapshot
 * @param {string} actual the snapshot of the running HealthyData
 * @returns {{ equal: boolean, added: string[], removed: string[], changed: string[] }}
 */
export function compareSnapshots(expected, actual) {
  const before = JSON.parse(expected);
  const after = JSON.parse(actual);
  /** @type {{ added: string[], removed: string[], changed: string[] }} */
  const result = { added: [], removed: [], changed: [] };
  for (const [section, entries] of [
    ['path', [before.paths ?? {}, after.paths ?? {}]],
    ['schema', [before.components?.schemas ?? {}, after.components?.schemas ?? {}]],
  ]) {
    const [old, current] = /** @type {[Record<string, unknown>, Record<string, unknown>]} */ (
      entries
    );
    for (const name of Object.keys(current)) {
      if (!(name in old)) {
        result.added.push(`${section} ${name}`);
      } else if (JSON.stringify(old[name]) !== JSON.stringify(current[name])) {
        result.changed.push(`${section} ${name}`);
      }
    }
    for (const name of Object.keys(old)) {
      if (!(name in current)) {
        result.removed.push(`${section} ${name}`);
      }
    }
  }
  return { equal: expected === actual, ...result };
}
