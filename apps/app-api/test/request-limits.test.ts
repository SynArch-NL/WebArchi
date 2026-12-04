// Every array that a request may hold states how many items it takes at most (#294): the body,
// the query, and the path of every route, as the OpenAPI document of the app-api describes them
// from the TypeBox contracts of its routes. An array without `maxItems` would be bounded by the
// size of the request's body alone. The objects of the model that an operation carries are no
// arrays of the contract: they nest as deep as a model file may, and no deeper.

import { readFileSync } from 'node:fs';

import { MAX_XML_DEPTH, loadArchimateFile } from '@webarchi/archimate-io';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import { MAX_OPERATION_ITEMS } from '../src/models/operations-contract.ts';
import { operationsApp, type OperationsApp } from './operations-app.ts';

const ARCHISURANCE = new URL(
  '../../../archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  import.meta.url,
);
const LAYERED = '4056';

type Schema = Readonly<Record<string, unknown>>;

/**
 * The arrays without `maxItems` in a schema, each by its path. It follows every keyword that
 * holds a schema or schemas, so that an array is found wherever the contract nests it.
 */
function unboundedArrays(
  schema: unknown,
  path: string,
  resolve: (ref: string) => unknown = () => undefined,
  seen: ReadonlySet<unknown> = new Set(),
): string[] {
  if (typeof schema !== 'object' || schema === null || seen.has(schema)) {
    return [];
  }
  const inner = new Set([...seen, schema]);
  if (Array.isArray(schema)) {
    return schema.flatMap((item, index) =>
      unboundedArrays(item, `${path}[${String(index)}]`, resolve, inner),
    );
  }
  const node = schema as Schema;
  const found: string[] = [];
  if (typeof node.$ref === 'string') {
    found.push(...unboundedArrays(resolve(node.$ref), path, resolve, inner));
  }
  const types = Array.isArray(node.type) ? node.type : [node.type];
  if ((types.includes('array') || 'items' in node) && typeof node.maxItems !== 'number') {
    found.push(path);
  }
  for (const [keyword, value] of Object.entries(node)) {
    if (['properties', 'patternProperties', '$defs', 'definitions'].includes(keyword)) {
      for (const [name, property] of Object.entries((value ?? {}) as Schema)) {
        found.push(...unboundedArrays(property, `${path}.${name}`, resolve, inner));
      }
    } else if (
      [
        'items',
        'prefixItems',
        'additionalProperties',
        'anyOf',
        'oneOf',
        'allOf',
        'not',
        'if',
        'then',
        'else',
        'contains',
      ].includes(keyword)
    ) {
      found.push(...unboundedArrays(value, path, resolve, inner));
    }
  }
  return [...new Set(found)];
}

let app: AppInstance;
/** The app over Archisurance, without end users, for the requests themselves. */
let edited: OperationsApp;

beforeAll(async () => {
  // With the end users, so that the session, user, and access routes are among the routes.
  ({ app } = await operationsApp([], { access: {} }));
  await app.ready();
  edited = await operationsApp([
    ['m1', loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model],
  ]);
}, 60_000);

afterAll(async () => {
  await app.close();
  await edited.app.close();
});

/** Posts an operation as a dry run, from its JSON text. */
const dryRun = (operation: string) =>
  edited.app.inject({
    method: 'POST',
    url: '/api/models/m1/operations',
    headers: { 'content-type': 'application/json' },
    payload: `{"dryRun":true,"operation":${operation}}`,
  });

/**
 * A group with groups nested in it, `depth` objects deep with itself, as JSON text: built as text,
 * as a client's own serialiser may refuse to write what it nests this deep.
 */
function nestedGroups(depth: number): string {
  let text = '';
  for (let level = 1; level <= depth; level++) {
    text +=
      `{"eClass":"DiagramModelGroup","id":"nested-${String(level)}","name":"G",` +
      '"bounds":{"eClass":"Bounds","x":1,"y":1,"width":10,"height":10},"children":[';
  }
  return text + ']}'.repeat(depth);
}

const restoreOf = (object: string) =>
  '{"type":"restore","targets":[{"kind":"component","id":"nested-1"}],' +
  `"objects":[{"container":{"kind":"view","id":"${LAYERED}"},"object":${object}}],` +
  '"targetPositions":{}}';

const pasteOf = (object: string) =>
  `{"type":"paste","view":"${LAYERED}","offset":{"x":10,"y":10},"snapshot":{"model":"m1",` +
  `"viewClass":"ArchimateDiagramModel","objects":[${object}],"connections":[],"concepts":[],` +
  '"profiles":[]}}';

interface OpenApiOperation {
  readonly parameters?: readonly { readonly name: string; readonly schema?: unknown }[];
  readonly requestBody?: { readonly content?: Readonly<Record<string, { schema?: unknown }>> };
}

describe('the limits of every request', () => {
  it('finds an array without maxItems wherever a schema nests it', () => {
    const bounded = { type: 'array', maxItems: 3, items: { type: 'string' } };
    expect(unboundedArrays(bounded, 'body')).toEqual([]);
    expect(unboundedArrays({ type: 'array', items: { type: 'string' } }, 'body')).toEqual(['body']);
    expect(
      unboundedArrays(
        {
          type: 'object',
          properties: {
            fine: bounded,
            nested: { anyOf: [{ type: 'null' }, { ...bounded, items: { type: 'array' } }] },
            record: { type: 'object', patternProperties: { '^.*$': { type: 'array' } } },
            referred: { $ref: '#/components/schemas/List' },
          },
        },
        'body',
        (ref) => (ref === '#/components/schemas/List' ? { type: 'array' } : undefined),
      ),
    ).toEqual(['body.nested[1]', 'body.record.^.*$', 'body.referred']);
  });

  it('gives every array of every request body, query, and path a maxItems', () => {
    const document = app.swagger() as unknown as {
      readonly paths: Readonly<Record<string, Readonly<Record<string, OpenApiOperation>>>>;
    };
    const resolve = (ref: string): unknown =>
      ref
        .replace(/^#\//, '')
        .split('/')
        .reduce<unknown>(
          (value, key) =>
            typeof value === 'object' && value !== null ? (value as Schema)[key] : undefined,
          document,
        );
    const unbounded: string[] = [];
    let bodies = 0;
    for (const [url, methods] of Object.entries(document.paths)) {
      for (const [method, operation] of Object.entries(methods)) {
        const route = `${method.toUpperCase()} ${url}`;
        for (const parameter of operation.parameters ?? []) {
          unbounded.push(
            ...unboundedArrays(parameter.schema, `${route} ${parameter.name}`, resolve),
          );
        }
        for (const [type, content] of Object.entries(operation.requestBody?.content ?? {})) {
          bodies++;
          unbounded.push(...unboundedArrays(content.schema, `${route} ${type} body`, resolve));
        }
      }
    }
    // The document holds the routes: the operations route with its union among them.
    expect(bodies).toBeGreaterThan(10);
    expect(document.paths['/api/models/{modelId}/operations']?.post?.requestBody).toBeDefined();
    expect(unbounded).toEqual([]);
  });

  it('refuses an operation that names more objects than its array takes, before it reads one', async () => {
    const move = (count: number) =>
      `{"type":"move","moves":[${Array.from(
        { length: count },
        (_, index) =>
          `{"target":{"kind":"concept","id":"no-${String(index)}"},"expected":"v","folder":"f"}`,
      ).join(',')}]}`;
    const before = edited.healthyData.calls();

    const refused = await dryRun(move(MAX_OPERATION_ITEMS + 1));

    expect(refused.statusCode).toBe(400);
    expect(refused.json()).toMatchObject({ code: 'InvalidRequest' });
    expect(refused.json<{ message: string }>().message).toContain(
      `must NOT have more than ${String(MAX_OPERATION_ITEMS)} items`,
    );
    expect(edited.healthyData.calls()).toBe(before);
    // As many as the array takes pass the contract: refused for the first object, which the model lacks.
    const read = await dryRun(move(MAX_OPERATION_ITEMS));
    expect(read.statusCode).toBe(404);
    expect(read.json()).toMatchObject({ code: 'ObjectNotFound' });
  }, 60_000);

  it('refuses an operation whose objects nest deeper than a model file may, with 400', async () => {
    const tooDeep = {
      statusCode: 400,
      code: 'InvalidObject',
      message: `The operation nests its objects deeper than ${String(MAX_XML_DEPTH)} levels`,
    };
    const before = edited.healthyData.calls();
    // Some thousands of levels, a few hundred kilobytes: this overflowed the stack and answered 500.
    for (const operation of [restoreOf(nestedGroups(5000)), pasteOf(nestedGroups(5000))]) {
      const refused = await dryRun(operation);
      expect(refused.statusCode, refused.body.slice(0, 200)).toBe(400);
      expect(refused.json()).toMatchObject(tooDeep);
    }
    // Arrays alone nest no deeper either.
    const arrays = await dryRun(
      `{"type":"rename","target":{"kind":"model"},"name":"N","expected":"v","more":${'['.repeat(5000)}${']'.repeat(5000)}}`,
    );
    expect(arrays.statusCode, arrays.body.slice(0, 200)).toBe(400);
    expect(arrays.json()).toMatchObject(tooDeep);
    expect(edited.healthyData.calls()).toBe(before);

    // An object of the model nests as deep as a model file may, also in a compound: the group
    // holds 254 groups inside one another, and the innermost its bounds, which makes 256 levels.
    const compound = (object: string) => `{"type":"compound","operations":[${restoreOf(object)}]}`;
    const atLimit = await dryRun(compound(nestedGroups(MAX_XML_DEPTH - 1)));
    expect(atLimit.statusCode, atLimit.body.slice(0, 200)).toBe(200);
    const beyond = await dryRun(compound(nestedGroups(MAX_XML_DEPTH)));
    expect(beyond.statusCode).toBe(400);
    expect(beyond.json()).toMatchObject(tooDeep);
  }, 60_000);
});
