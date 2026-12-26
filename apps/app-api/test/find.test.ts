// Find in the model tree through the app-api (iteration 14), with the cases of Archi's
// TreeModelViewerFindReplaceProviderTests (archi-master/tests/com.archimatetool.editor.tests/src/
// com/archimatetool/editor/views/tree/) on its models testFindReplace.archimate and Archisurance.
// Archi's test searches both models in one tree ("All Models"); a workbench of WebArchi holds one
// model, so each model is searched on its own and the counts are those of each model, which add
// up to Archi's. The cases of the matching itself are in packages/core/test/find-replace.test.ts.

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import { describe, expect, it } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import type { FindResponse } from '../src/models/read-contract.ts';
import { operationsApp } from './operations-app.ts';

const TESTS = new URL('../../../archi-master/tests/', import.meta.url);
const load = (path: string) =>
  loadArchimateFile(new Uint8Array(readFileSync(new URL(path, TESTS)))).model;
const FIND_REPLACE = load(
  'com.archimatetool.editor.tests/testdata/models/testFindReplace.archimate',
);
const ARCHISURANCE = load('com.archimatetool.testsupport/testdata/models/Archisurance.archimate');

interface Options {
  readonly matchCase?: boolean;
  readonly wholeWord?: boolean;
  readonly relations?: boolean;
  readonly folders?: boolean;
  readonly backward?: boolean;
  readonly from?: string;
  readonly limit?: number;
}

async function find(
  app: AppInstance,
  modelId: string,
  text: string,
  options: Options = {},
): Promise<FindResponse> {
  const query = new URLSearchParams({ text });
  for (const [name, value] of Object.entries(options)) {
    query.set(name, String(value));
  }
  const response = await app.inject({ url: `/api/models/${modelId}/find?${query.toString()}` });
  expect(response.statusCode, response.body).toBe(200);
  return response.json<FindResponse>();
}

/** The names that Find Next selects one after another, until it finds nothing (no wrapping). */
async function walk(
  app: AppInstance,
  modelId: string,
  text: string,
  options: Options = {},
): Promise<string[]> {
  const names: string[] = [];
  let from = options.from;
  for (let step = 0; step < 50; step++) {
    const { next } = await find(app, modelId, text, {
      ...options,
      ...(from === undefined ? {} : { from }),
    });
    if (next === undefined) {
      return names;
    }
    names.push(next.name);
    from = next.id;
  }
  throw new Error('The walk does not end');
}

const FIND_ME = Array.from({ length: 11 }, (_, index) => `FindMe ${String(index)}`);
const count = async (app: AppInstance, modelId: string, text: string, options: Options = {}) =>
  (await find(app, modelId, text, options)).total;

describe(
  'find in the model tree (Archi TreeModelViewerFindReplaceProviderTests)',
  {
    timeout: 60_000,
  },
  () => {
    it('testFind: the first match is the model itself', async () => {
      const { app } = await operationsApp([['m1', FIND_REPLACE]]);
      const { next } = await find(app, 'm1', 'FindMe');
      expect(next).toMatchObject({ id: 'm1', kind: 'model', name: 'FindMe 0' });
    });

    it('testFindAll: case sensitive or not, with relations', async () => {
      const { app } = await operationsApp([['m1', FIND_REPLACE]]);
      expect(await count(app, 'm1', 'findme', { relations: true })).toBe(11);
      expect(await count(app, 'm1', 'findme', { relations: true, matchCase: true })).toBe(0);
    });

    it('testFindNextElement_Forward_NotFound and _Backward_NotFound', async () => {
      const { app } = await operationsApp([['m1', FIND_REPLACE]]);
      expect(await walk(app, 'm1', 'FindMex', { relations: true })).toEqual([]);
      expect(
        await walk(app, 'm1', 'FindMex', { relations: true, backward: true, from: '2b0cb580' }),
      ).toEqual([]);
      expect(await walk(app, 'm1', 'FindMex', { relations: true, backward: true })).toEqual([]);
    });

    it('testFindNextElement_Forward: FindMe 0 to 10 in the order of the tree, then nothing', async () => {
      const { app } = await operationsApp([['m1', FIND_REPLACE]]);
      expect(await walk(app, 'm1', 'Find', { relations: true, matchCase: true })).toEqual(FIND_ME);
      expect(await walk(app, 'm1', 'findme', { relations: true })).toEqual(FIND_ME);
    });

    it('testFindNextElement_Backward: from "Z View", FindMe 10 to 0', async () => {
      const { app } = await operationsApp([['m1', FIND_REPLACE]]);
      const reversed = [...FIND_ME].reverse();
      expect(
        await walk(app, 'm1', 'Find', {
          relations: true,
          matchCase: true,
          backward: true,
          from: '2b0cb580',
        }),
      ).toEqual(reversed);
      expect(
        await walk(app, 'm1', 'findme', { relations: true, backward: true, from: '2b0cb580' }),
      ).toEqual(reversed);
    });

    it('testFindNextElement_Forward_NotCaseSensitive_2 and _Backward_NotCaseSensitive_2: the directors', async () => {
      const { app } = await operationsApp([['m2', ARCHISURANCE]]);
      expect(await walk(app, 'm2', 'director')).toEqual([
        'Director of Finance',
        'Director of Operations',
        'Director of Sales',
      ]);
      expect(await walk(app, 'm2', 'director', { backward: true, from: '16fe3cf9' })).toEqual([
        'Director of Sales',
        'Director of Operations',
        'Director of Finance',
      ]);
    });

    it('testGetAllMatchingElements: case sensitive and not, with relations', async () => {
      const { app } = await operationsApp([
        ['m1', FIND_REPLACE],
        ['m2', ARCHISURANCE],
      ]);
      const both = async (text: string, options: Options) =>
        (await count(app, 'm1', text, options)) + (await count(app, 'm2', text, options));
      expect(await both('FindMex', { relations: true })).toBe(0);
      expect(await both('Find', { relations: true, matchCase: true })).toBe(11);
      expect(await both('Business Role', { relations: true, matchCase: true })).toBe(1);
      expect(await both('Customer', { relations: true, matchCase: true })).toBe(13);
      expect(await both('findme', { relations: true })).toBe(11);
      expect(await both('business Role', { relations: true })).toBe(1);
      // "customer information" is a relationship of Archisurance.
      expect(await both('customer', { relations: true })).toBe(14);
    });

    it('testGetAllMatchingElements_WholeWord: whole words only, case sensitive or not', async () => {
      const { app } = await operationsApp([
        ['m1', FIND_REPLACE],
        ['m2', ARCHISURANCE],
      ]);
      const both = async (text: string, options: Options) =>
        (await count(app, 'm1', text, options)) + (await count(app, 'm2', text, options));
      const exact = { relations: true, matchCase: true, wholeWord: true };
      expect(await both('FindMe', exact)).toBe(11);
      expect(await both('Business Role', exact)).toBe(1);
      // Business Role, and four views "Business … View" of Archisurance.
      expect(await both('Business', exact)).toBe(5);
      expect(await both('Customer', exact)).toBe(13);
      for (const text of ['Find', 'Business Rol', 'Busines', 'Custom']) {
        expect(await both(text, exact)).toBe(0);
      }
      const loose = { relations: true, wholeWord: true };
      expect(await both('findMe', loose)).toBe(11);
      expect(await both('BusIness rolE', loose)).toBe(1);
      expect(await both('busiNEss', loose)).toBe(5);
      expect(await both('customer', loose)).toBe(14);
      for (const text of ['find', 'busIness rol', 'busines', 'custom']) {
        expect(await both(text, loose)).toBe(0);
      }
    });

    it('finds user folders only with folders, and gives each match the folders above it', async () => {
      const { app } = await operationsApp([['m1', FIND_REPLACE]]);
      expect((await find(app, 'm1', 'f1')).matches).toEqual([]);
      const { matches } = await find(app, 'm1', 'f1', { folders: true });
      expect(matches.map((match) => [match.kind, match.name])).toEqual([['folder', 'f1']]);
      const nested = (await find(app, 'm1', 'FindMe 4')).matches[0];
      expect(nested?.path).toEqual(['0c8b0515', '04081912', '38f66001']);
    });

    it('answers at most the limit, with the count of all matches and the next one', async () => {
      const { app } = await operationsApp([['m1', FIND_REPLACE]]);
      const all = await find(app, 'm1', 'FindMe');
      const limited = await find(app, 'm1', 'FindMe', { limit: 3, from: '' });
      expect(limited.total).toBe(all.total);
      expect(limited.matches).toEqual(all.matches.slice(0, 3));
      expect(limited.next).toBeUndefined();
    });

    it('refuses an empty text and an unknown model', async () => {
      const { app } = await operationsApp([['m1', FIND_REPLACE]], { grantedButGone: ['none'] });
      const empty = await app.inject({ url: '/api/models/m1/find?text=' });
      expect(empty.statusCode).toBe(400);
      const unknown = await app.inject({ url: '/api/models/none/find?text=a' });
      expect(unknown.statusCode).toBe(404);
      expect(unknown.json<{ code: string }>().code).toBe('ModelNotFound');
    });
  },
);
