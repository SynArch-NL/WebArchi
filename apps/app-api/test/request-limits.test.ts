// Every array that a request may hold states how many items it takes at most (#294), and every
// record how many keys (#359): the body, the query, and the path of every route, as the OpenAPI
// document of the app-api describes them from the TypeBox contracts of its routes. An array
// without `maxItems`, or a record without `maxProperties`, would be bounded by the size of the
// request's body alone. The objects of the model that an operation carries are the only objects
// that the contract declares open to any key: they nest as deep as a model file may, and no deeper,
// and the items of the arrays inside them count together against the limit of an operation's items
// (#359). The other objects do not close their keys, so a request may hold keys that the contract
// does not name; the editor bounds every array and object under them by the same limit, and the
// body's limit bounds their total.

import { readFileSync } from 'node:fs';

import { MAX_OBJECT_DEPTH, MAX_XML_DEPTH, loadArchimateFile } from '@webarchi/archimate-io';
import { createObject, visitModel, type ModelObject } from '@webarchi/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import {
  MAX_OPERATION_ITEMS,
  ModelObjectJson,
  SingleOperation,
  refusedOnlyForListLength,
} from '../src/models/operations-contract.ts';
import { operate, operationsApp, versionOf, type OperationsApp } from './operations-app.ts';

const ARCHISURANCE = new URL(
  '../../../archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  import.meta.url,
);
const LAYERED = '4056';

type Schema = Readonly<Record<string, unknown>>;

/**
 * The arrays without `maxItems` in a schema, each by its path; the records without
 * `maxProperties`, by their path with ` (keys)`; and the objects open to any key but those of the
 * model that an operation carries, by their path with ` (open)`. It follows every keyword that
 * holds a schema or schemas, so that each is found wherever the contract nests it.
 */
function unbounded(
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
      unbounded(item, `${path}[${String(index)}]`, resolve, inner),
    );
  }
  const node = schema as Schema;
  const found: string[] = [];
  if (typeof node.$ref === 'string') {
    found.push(...unbounded(resolve(node.$ref), path, resolve, inner));
  }
  const types = Array.isArray(node.type) ? node.type : [node.type];
  if ((types.includes('array') || 'items' in node) && typeof node.maxItems !== 'number') {
    found.push(path);
  }
  // A record, or an object open to any key: its keys are bounded by `maxProperties`. An object of
  // the model that an operation carries is open to any key and holds arrays that no schema
  // describes, which the editor counts together (`operation-size.ts`, issue #359); any other open
  // object would hold arrays without a bound.
  const additional = node.additionalProperties;
  const keyed =
    'patternProperties' in node || (typeof additional === 'object' && additional !== null);
  if (keyed && typeof node.maxProperties !== 'number') {
    found.push(`${path} (keys)`);
  }
  if (additional === true && !isCarriedObject(node)) {
    found.push(`${path} (open)`);
  }
  for (const [keyword, value] of Object.entries(node)) {
    if (['properties', 'patternProperties', '$defs', 'definitions'].includes(keyword)) {
      for (const [name, property] of Object.entries((value ?? {}) as Schema)) {
        found.push(...unbounded(property, `${path}.${name}`, resolve, inner));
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
      found.push(...unbounded(value, path, resolve, inner));
    }
  }
  return [...new Set(found)];
}

/** Whether a schema is that of an object of the model that an operation carries. */
function isCarriedObject(schema: Schema): boolean {
  return JSON.stringify(schema) === JSON.stringify(ModelObjectJson);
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
    expect(unbounded(bounded, 'body')).toEqual([]);
    expect(unbounded({ type: 'array', items: { type: 'string' } }, 'body')).toEqual(['body']);
    expect(
      unbounded(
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
    ).toEqual(['body.nested[1]', 'body.record (keys)', 'body.record.^.*$', 'body.referred']);
  });

  it('finds a record without maxProperties, and an open object, wherever a schema nests it', () => {
    const value = { type: 'integer' };
    expect(
      unbounded(
        {
          type: 'object',
          properties: {
            bounded: { type: 'object', patternProperties: { '^.*$': value }, maxProperties: 3 },
            pattern: { type: 'object', patternProperties: { '^.*$': value } },
            additional: { type: 'object', additionalProperties: value },
            inArray: { type: 'array', maxItems: 3, items: { additionalProperties: value } },
            open: { type: 'object', additionalProperties: true },
            closed: { type: 'object', additionalProperties: false },
            carried: ModelObjectJson,
            carriedInArray: { type: 'array', maxItems: 3, items: ModelObjectJson },
          },
        },
        'body',
      ),
    ).toEqual([
      'body.pattern (keys)',
      'body.additional (keys)',
      'body.inArray (keys)',
      'body.open (open)',
    ]);
  });

  it('gives every array of every request body, query, and path a maxItems, and every record a maxProperties', () => {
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
    const found: string[] = [];
    let bodies = 0;
    for (const [url, methods] of Object.entries(document.paths)) {
      for (const [method, operation] of Object.entries(methods)) {
        const route = `${method.toUpperCase()} ${url}`;
        for (const parameter of operation.parameters ?? []) {
          found.push(...unbounded(parameter.schema, `${route} ${parameter.name}`, resolve));
        }
        for (const [type, content] of Object.entries(operation.requestBody?.content ?? {})) {
          bodies++;
          found.push(...unbounded(content.schema, `${route} ${type} body`, resolve));
        }
      }
    }
    // The document holds the routes: the operations route with its union among them.
    expect(bodies).toBeGreaterThan(10);
    expect(document.paths['/api/models/{modelId}/operations']?.post?.requestBody).toBeDefined();
    expect(found).toEqual([]);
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
    // The operation takes it; the model refuses it, as the view lies three levels deep already, so
    // that the inner groups would lie deeper than an object may (#360): `nested-k` lies k + 3 deep.
    const compound = (object: string) => `{"type":"compound","operations":[${restoreOf(object)}]}`;
    const atLimit = await dryRun(compound(nestedGroups(MAX_XML_DEPTH - 1)));
    expect(atLimit.statusCode, atLimit.body.slice(0, 200)).toBe(400);
    expect(atLimit.json()).toMatchObject({ code: 'NestingTooDeep' });
    expect(atLimit.json<{ message: string }>().message).toMatch(
      new RegExp(
        `^The component nested-${String(MAX_OBJECT_DEPTH - 2)} would lie ${String(MAX_OBJECT_DEPTH + 1)} levels deep in a model file`,
      ),
    );
    const beyond = await dryRun(compound(nestedGroups(MAX_XML_DEPTH)));
    expect(beyond.statusCode).toBe(400);
    expect(beyond.json()).toMatchObject(tooDeep);
    // As deep as the model takes: the innermost group at `MAX_OBJECT_DEPTH`, below the model, its
    // folder Views, and the view.
    const fits = await dryRun(compound(nestedGroups(MAX_OBJECT_DEPTH - 3)));
    expect(fits.statusCode, fits.body.slice(0, 200)).toBe(200);
  }, 60_000);

  it('refuses a record with more keys than it takes, before it reads one', async () => {
    const keys = (count: number) =>
      `{${Array.from({ length: count }, (_, index) => `"c-${String(index)}":0`).join(',')}}`;
    const restore = (count: number) =>
      '{"type":"restore","targets":[{"kind":"concept","id":"r"}],' +
      `"objects":[{"container":{"kind":"folder","id":"f"},"object":{"eClass":"BusinessActor","id":"r"}}],` +
      `"targetPositions":${keys(count)}}`;
    const before = edited.healthyData.calls();

    const refused = await dryRun(restore(MAX_OPERATION_ITEMS + 1));

    expect(refused.statusCode).toBe(400);
    expect(refused.json()).toMatchObject({ code: 'InvalidRequest' });
    expect(refused.json<{ message: string }>().message).toContain(
      `must NOT have more than ${String(MAX_OPERATION_ITEMS)} properties`,
    );
    expect(edited.healthyData.calls()).toBe(before);
    // As many keys as the record takes pass the contract: refused for the folder, which the model lacks.
    const read = await dryRun(restore(MAX_OPERATION_ITEMS));
    expect(read.json<{ code: string }>().code).not.toBe('InvalidRequest');
  }, 60_000);

  it('counts the items of the lists inside the objects that an operation carries together, before it reads one', async () => {
    const zeros = (count: number) => `[${Array.from({ length: count }, () => '0').join(',')}]`;
    // Two carried objects, one with a list of values and one with a list of an object with a list
    // inside it: 50,000 + 1 + the rest. The classes are no classes, which is refused after the size.
    const restore = (rest: number) =>
      '{"type":"restore","targets":[{"kind":"concept","id":"r"}],"objects":[' +
      `{"container":{"kind":"folder","id":"f"},"object":{"eClass":"NoClass","a":${zeros(50_000)}}},` +
      `{"container":{"kind":"folder","id":"f"},"object":{"eClass":"NoClass","b":[{"c":${zeros(rest)}}]}}` +
      '],"targetPositions":{}}';
    const before = edited.healthyData.calls();

    const refused = await dryRun(restore(MAX_OPERATION_ITEMS - 50_000));

    expect(refused.statusCode).toBe(400);
    expect(refused.json()).toMatchObject({
      code: 'InvalidObject',
      message: `The objects of the model that the operation carries hold more than ${String(MAX_OPERATION_ITEMS)} objects and values in their lists; an operation takes at most ${String(MAX_OPERATION_ITEMS)}`,
    });
    expect(edited.healthyData.calls()).toBe(before);
    // As many as an operation takes pass: refused for the class, which no object of the model has.
    const atLimit = await dryRun(restore(MAX_OPERATION_ITEMS - 50_001));
    expect(atLimit.statusCode).toBe(400);
    expect(atLimit.json<{ message: string }>().message).toContain('names no class');
  }, 60_000);

  it('refuses an object inside a carried object with more keys than an operation takes, before it reads one', async () => {
    const keys = (count: number) =>
      `{${Array.from({ length: count }, (_, index) => `"k-${String(index)}":0`).join(',')}}`;
    // The contract does not describe what a carried object holds, so it bounds none of its keys.
    const restore = (count: number) =>
      '{"type":"restore","targets":[{"kind":"concept","id":"r"}],' +
      `"objects":[{"container":{"kind":"folder","id":"f"},"object":{"eClass":"NoClass","x":${keys(count)}}}],` +
      '"targetPositions":{}}';
    const before = edited.healthyData.calls();

    const refused = await dryRun(restore(MAX_OPERATION_ITEMS + 1));

    expect(refused.statusCode).toBe(400);
    expect(refused.json()).toMatchObject({
      code: 'InvalidObject',
      message: `An object of the operation has ${String(MAX_OPERATION_ITEMS + 1)} keys; an operation takes at most ${String(MAX_OPERATION_ITEMS)}`,
    });
    expect(edited.healthyData.calls()).toBe(before);
    // As many keys as an operation takes pass: refused for the class, which no object of the model has.
    const atLimit = await dryRun(restore(MAX_OPERATION_ITEMS));
    expect(atLimit.statusCode).toBe(400);
    expect(atLimit.json<{ message: string }>().message).toContain('names no class');
  }, 60_000);

  it('refuses a delete, a restore, or a duplicate that names a target twice, before it reads one', async () => {
    const view = `{"kind":"view","id":"${LAYERED}"}`;
    const before = edited.healthyData.calls();

    const deleted = await dryRun(
      `{"type":"delete","targets":[{"target":${view},"expected":"v"},{"target":${view},"expected":"v"}]}`,
    );
    const restored = await dryRun(
      `{"type":"restore","targets":[${view},${view}],"objects":[{"container":{"kind":"folder","id":"f"},` +
        `"object":{"eClass":"ArchimateDiagramModel","id":"${LAYERED}"}}],"targetPositions":{}}`,
    );
    const duplicated = await dryRun(
      `{"type":"duplicate","targets":[{"target":${view},"id":"c1"},{"target":${view},"id":"c2"}]}`,
    );

    for (const [refused, what] of [
      [deleted, 'delete'],
      [restored, 'restore'],
      [duplicated, 'duplicate'],
    ] as const) {
      expect(refused.statusCode).toBe(400);
      expect(refused.json()).toMatchObject({
        code: 'InvalidObject',
        message: `The ${what} names view ${LAYERED} twice`,
      });
    }
    expect(edited.healthyData.calls()).toBe(before);
  });
});

/** A connection of Archisurance with `count` bendpoints, as a model file may bring. */
function withBendpoints(count: number) {
  const model = loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;
  let connection: { id: string; bendpoints: ModelObject[] } | undefined;
  visitModel(model, (object) => {
    if (connection === undefined && object.eClass === 'DiagramModelArchimateConnection') {
      connection = object as unknown as { id: string; bendpoints: ModelObject[] };
    }
  });
  if (connection === undefined) {
    throw new Error('Archisurance has no connection');
  }
  connection.bendpoints = Array.from({ length: count }, (_, index) =>
    createObject('DiagramModelBendpoint', { startX: index, startY: 0, endX: index, endY: 0 }),
  );
  return { model, connection: connection.id };
}

/** An inverse of a setBendpoints of one connection with `bendpoints`. */
const bendpointsInverse = (bendpoints: readonly unknown[]) => ({
  type: 'setBendpoints',
  changes: [{ target: { kind: 'component', id: 'c1' }, expected: 'v1', bendpoints }],
});

const bendpoint = (x: number) => ({ startX: x, startY: 0, endX: x, endY: 0 });

/** An inverse of a setBounds of `count` objects, the last with `lastWidth`. */
const boundsInverse = (count: number, lastWidth: number) => ({
  type: 'setBounds',
  changes: Array.from({ length: count }, (_, index) => ({
    target: { kind: 'component', id: `o${String(index)}` },
    expected: 'v1',
    bounds: { x: 0, y: 0, width: index === count - 1 ? lastWidth : 10, height: 10 },
  })),
});

describe('an edit whose inverse the contract refuses (#359)', () => {
  it('is refused as too large when a list of it is longer than the contract takes for it, before anything is written', async () => {
    const { model, connection } = withBendpoints(1001);
    const { app, healthyData } = await operationsApp([['m1', model]]);
    const target = { kind: 'component' as const, id: connection };
    const single = {
      type: 'setBendpoints' as const,
      changes: [{ target, expected: await versionOf(app, target), bendpoints: [] }],
    };
    const before = healthyData.stored().length;

    for (const operation of [single, { type: 'compound' as const, operations: [single] }]) {
      for (const dryRun of [true, false]) {
        const refused = await operate(app, operation, { dryRun });
        expect(refused.statusCode, refused.body.slice(0, 300)).toBe(413);
        expect(refused.json()).toMatchObject({
          code: 'RequestTooLarge',
          message:
            `The ${operation.type} that would undo this edit is larger than an operation may ` +
            'be: a list of it holds more items than the operations contract takes for that list',
        });
      }
    }
    expect(healthyData.stored().length).toBe(before);
    await app.close();
  }, 60_000);

  it('is refused as a stored model that the contract does not take when a value of it is invalid, past the first items of a list too', async () => {
    // A view of twelve objects, the twelfth with a stored width that the contract refuses, as a
    // model file may bring: no list is too long, so the edit is not too large.
    const model = loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;
    let objects: { id: string; bounds: { width: number } }[] | undefined;
    visitModel(model, (object) => {
      const children = (object as { children?: unknown }).children;
      if (
        objects === undefined &&
        object.eClass === 'ArchimateDiagramModel' &&
        Array.isArray(children) &&
        children.length >= 12
      ) {
        objects = (children as { id: string; bounds: { width: number } }[]).slice(0, 12);
      }
    });
    if (objects === undefined) {
      throw new Error('Archisurance has no view of twelve objects');
    }
    const twelfth = objects[11];
    if (twelfth === undefined) {
      throw new Error('the view has no twelfth object');
    }
    twelfth.bounds.width = -5;
    const { app, healthyData } = await operationsApp([['m1', model]]);
    const changes = await Promise.all(
      objects.map(async (object, index) => {
        const target = { kind: 'component' as const, id: object.id };
        return {
          target,
          expected: await versionOf(app, target),
          bounds: { x: 10 * index, y: 10, width: 120, height: 55 },
        };
      }),
    );
    const before = healthyData.stored().length;

    for (const dryRun of [true, false]) {
      const refused = await operate(app, { type: 'setBounds', changes }, { dryRun });
      expect(refused.statusCode, refused.body.slice(0, 300)).toBe(500);
      expect(refused.json()).toMatchObject({ code: 'StoredModelInvalid' });
    }
    expect(healthyData.stored().length).toBe(before);
    await app.close();
  }, 60_000);

  it('counts as too large only an inverse whose every error is a list longer than its own limit', () => {
    const long = Array.from({ length: 1001 }, (_, index) => bendpoint(index));
    expect(refusedOnlyForListLength(bendpointsInverse(long))).toBe(true);
    expect(
      refusedOnlyForListLength({ type: 'compound', operations: [bendpointsInverse(long)] }),
    ).toBe(true);
    // A compound of more operations than it takes, each of which the contract takes.
    expect(
      refusedOnlyForListLength({
        type: 'compound',
        operations: Array.from({ length: 1001 }, () => bendpointsInverse([])),
      }),
    ).toBe(true);

    // Any other error, at any place of any list, also beside a list that is too long.
    expect(refusedOnlyForListLength(boundsInverse(12, -5))).toBe(false);
    expect(refusedOnlyForListLength(boundsInverse(1200, -5))).toBe(false);
    expect(refusedOnlyForListLength(bendpointsInverse([...long, { startX: 0.5 }]))).toBe(false);
    expect(
      refusedOnlyForListLength({
        type: 'compound',
        operations: [bendpointsInverse(long), boundsInverse(12, -5)],
      }),
    ).toBe(false);
    // A value the contract takes, an unknown type, a compound in a compound, and no object.
    expect(refusedOnlyForListLength(boundsInverse(12, 10))).toBe(false);
    expect(refusedOnlyForListLength({ type: 'unknown', changes: long })).toBe(false);
    expect(
      refusedOnlyForListLength({
        type: 'compound',
        operations: [{ type: 'compound', operations: [bendpointsInverse(long)] }],
      }),
    ).toBe(false);
    expect(refusedOnlyForListLength(null)).toBe(false);
    expect(refusedOnlyForListLength(long)).toBe(false);
  });

  it('finds no list with a maxItems inside a union of an operation, so that every maxItems error is the list of the value itself', () => {
    // A union reports the errors of each of its members; a list of a member that the value does
    // not take could then be reported as too long.
    const listsInUnions: string[] = [];
    const walk = (schema: unknown, path: string, inUnion: boolean, seen: Set<unknown>) => {
      if (typeof schema !== 'object' || schema === null || seen.has(schema)) {
        return;
      }
      seen.add(schema);
      const node = schema as Schema;
      if (inUnion && typeof node.maxItems === 'number') {
        listsInUnions.push(path);
      }
      for (const [key, value] of Object.entries(node)) {
        walk(value, `${path}/${key}`, inUnion || Array.isArray(node.anyOf), seen);
      }
    };
    // The walk finds the lists of the operations inside the union of them all.
    walk(SingleOperation, '', false, new Set());
    expect(listsInUnions).toContain('/anyOf/28/properties/changes');
    listsInUnions.length = 0;

    for (const operation of SingleOperation.anyOf) {
      walk(operation, operation.properties.type.const, false, new Set());
    }
    expect(SingleOperation.anyOf).toHaveLength(50);
    expect(listsInUnions).toEqual([]);
  });
});
