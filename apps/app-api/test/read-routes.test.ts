// The read routes through Fastify (ADR-0011): status codes, the shapes of the contract, the
// reasons of a failure, and Server-Timing with the number of HealthyData calls of each request.

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import { createModel } from '@webarchi/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import type {
  ConceptDetails,
  FolderResponse,
  RelationsResponse,
  SearchResponse,
  TreeResponse,
  ViewContent,
} from '../src/models/read-contract.ts';
import { READ_CHECK_CALLS } from '../src/models/reader.ts';
import { lookUpOwner } from './fixed-owner.ts';
import { operationsApp, type OperationsApp } from './operations-app.ts';

const ARCHISURANCE = new URL(
  '../../../archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  import.meta.url,
);

/** The number of HealthyData calls that Server-Timing reports. */
function reportedCalls(header: unknown): number {
  const match = /healthydata;dur=[\d.]+;desc="(\d+) calls", total;dur=[\d.]+/.exec(String(header));
  return match === null ? Number.NaN : Number(match[1]);
}

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 1, 2]);
const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>');

describe('the read routes', () => {
  const model = loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;
  let app: AppInstance;
  let healthyData: OperationsApp['healthyData'];

  beforeAll(async () => {
    ({ app, healthyData } = await operationsApp([['m1', model]], {
      images: {
        m1: new Map([
          ['images/a.png', PNG],
          ['images/b.svg', SVG],
          // A file whose extension says SVG but whose bytes are a PNG.
          ['images/c.svg', PNG],
        ]),
      },
      grantedButGone: ['nope'],
    }));
    await lookUpOwner(app);
  });
  afterAll(async () => {
    await app.close();
  });

  const get = async (url: string, headers: Record<string, string> = {}) => {
    const before = healthyData.calls();
    const response = await app.inject({ method: 'GET', url, headers });
    return { response, calls: healthyData.calls() - before };
  };

  // The first test of the file starts the app, which takes seconds under the load of the full check.
  it(
    'answers the tree and a folder, and reports their calls in Server-Timing',
    { timeout: 30_000 },
    async () => {
      const tree = await get('/api/models/m1/tree');
      expect(tree.response.statusCode).toBe(200);
      const { items } = tree.response.json<TreeResponse>();
      expect(items.map((item) => item.label)).toEqual(model.folders.map((folder) => folder.name));
      expect(reportedCalls(tree.response.headers['server-timing'])).toBe(tree.calls);

      const business = items[1];
      const folder = await get(`/api/models/m1/tree/${business?.id ?? ''}`);
      expect(folder.response.statusCode).toBe(200);
      expect(folder.response.json<FolderResponse>().folder).toMatchObject({ id: business?.id });
      expect(reportedCalls(folder.response.headers['server-timing'])).toBe(folder.calls);
    },
  );

  it('answers a concept with its relations and views, and a view', async () => {
    const elementsOf = (
      folder: (typeof model.folders)[number],
    ): (typeof folder.elements)[number][] => [
      ...folder.elements,
      ...folder.folders.flatMap(elementsOf),
    ];
    const relationship = model.folders
      .flatMap(elementsOf)
      .find((element) => element.eClass === 'AssignmentRelationship');
    expect(relationship).toBeDefined();
    const id = relationship?.id ?? '';
    const concept = await get(`/api/models/m1/concepts/${id}`);
    expect(concept.response.statusCode).toBe(200);
    expect(concept.response.json<ConceptDetails>()).toMatchObject({
      id,
      kind: 'relationship',
      type: 'AssignmentRelationship',
    });
    const source = concept.response.json<ConceptDetails>().source?.id ?? '';
    const relations = await get(`/api/models/m1/concepts/${source}/relations`);
    expect(relations.response.statusCode).toBe(200);
    expect(
      relations.response
        .json<RelationsResponse>()
        .items.some((item) => item.relationship.id === id),
    ).toBe(true);
    const views = await get(`/api/models/m1/concepts/${source}/views`);
    expect(views.response.statusCode).toBe(200);
    const [first] = views.response.json<{ items: { id: string }[] }>().items;
    const view = await get(`/api/models/m1/views/${first?.id ?? ''}`);
    expect(view.response.statusCode).toBe(200);
    const content = view.response.json<ViewContent>();
    expect(content.view).toMatchObject({ eClass: 'ArchimateDiagramModel', id: first?.id });
    expect(Array.isArray(content.view.children)).toBe(true);
    expect(reportedCalls(view.response.headers['server-timing'])).toBe(view.calls);
  });

  it('answers the search, and refuses a search without criteria or with an unknown field', async () => {
    const found = await get('/api/models/m1/search?text=customer&in=name,documentation');
    expect(found.response.statusCode).toBe(200);
    expect(found.response.json<SearchResponse>().matches.length).toBeGreaterThan(0);

    const empty = await get('/api/models/m1/search');
    expect(empty.response.statusCode).toBe(400);
    expect(empty.response.json()).toMatchObject({ code: 'InvalidSearch' });
    expect(empty.calls).toBe(0);

    const unknownField = await get('/api/models/m1/search?text=x&in=colour');
    expect(unknownField.response.json()).toMatchObject({ statusCode: 400, code: 'InvalidSearch' });
    const invalidFlag = await get('/api/models/m1/search?text=x&matchCase=yes');
    expect(invalidFlag.response.json()).toMatchObject({ statusCode: 400, code: 'InvalidRequest' });
  });

  it('limits the search to the matches asked for and counts them all', async () => {
    const limited = await get('/api/models/m1/search?text=a&limit=2');
    expect(limited.response.statusCode).toBe(200);
    const body = limited.response.json<SearchResponse>();
    expect(body.matches).toHaveLength(2);
    expect(body.total).toBeGreaterThan(2);
    for (const limit of ['0', '5001', 'two']) {
      const refused = await get(`/api/models/m1/search?text=a&limit=${limit}`);
      expect(refused.response.json(), limit).toMatchObject({
        statusCode: 400,
        code: 'InvalidRequest',
      });
    }
  });

  it('answers the matches after an offset, and refuses an offset that is no count', async () => {
    const all = (await get('/api/models/m1/search?text=a')).response.json<SearchResponse>();
    const next = await get('/api/models/m1/search?text=a&limit=2&offset=2');
    expect(next.response.statusCode).toBe(200);
    const body = next.response.json<SearchResponse>();
    expect(body.matches).toEqual(all.matches.slice(2, 4));
    expect(body.total).toBe(all.total);
    for (const offset of ['-1', '1000001', '1.5', 'two']) {
      const refused = await get(`/api/models/m1/search?text=a&offset=${offset}`);
      expect(refused.response.json(), offset).toMatchObject({
        statusCode: 400,
        code: 'InvalidRequest',
      });
    }
  });

  it('searches with a regular expression and every folder, and refuses an invalid one', async () => {
    const regex = await get('/api/models/m1/search?text=%5Ecust.*er%24&regex=true&allFolders=true');
    expect(regex.response.statusCode).toBe(200);
    const body = regex.response.json<SearchResponse>();
    expect(body.matches.map((match) => match.name).sort()).toEqual(
      body.matches
        .map((match) => match.name)
        .filter((name) => /^cust.*er$/i.test(name))
        .sort(),
    );
    expect(body.matches.length).toBeGreaterThan(0);
    const folders = (await get('/api/models/m1/tree')).response.json<TreeResponse>().items;
    for (const folder of folders) {
      expect(body.folders.some((each) => each.id === folder.id)).toBe(true);
    }
    const invalid = await get('/api/models/m1/search?text=(x&regex=true');
    expect(invalid.response.json()).toMatchObject({ statusCode: 400, code: 'InvalidSearch' });
  });

  it('answers where an object is in the tree, with its calls', async () => {
    const actor = model.folders
      .flatMap((folder) => folder.folders)
      .flatMap((folder) => folder.elements)
      .find((element) => element.eClass === 'BusinessActor');
    expect(actor).toBeDefined();
    const located = await get(`/api/models/m1/tree-path/${actor?.id ?? ''}`);
    expect(located.response.statusCode).toBe(200);
    const body = located.response.json<{ id: string; kind: string; path: string[] }>();
    expect(body).toMatchObject({ id: actor?.id, kind: 'element' });
    expect(body.path).toHaveLength(2);
    expect(reportedCalls(located.response.headers['server-timing'])).toBe(3 + READ_CHECK_CALLS);
  });

  it('answers the property keys of a model', async () => {
    const keys = await get('/api/models/m1/property-keys');
    expect(keys.response.statusCode).toBe(200);
    // Archisurance has no user properties: one search, one check that the model exists, and the
    // check of the read against the model's last change.
    expect(keys.response.json()).toEqual({ keys: [] });
    expect(keys.calls).toBe(2 + READ_CHECK_CALLS);
    expect(reportedCalls(keys.response.headers['server-timing'])).toBe(2 + READ_CHECK_CALLS);
  });

  it('answers the values of a property key, in the calls of the property keys', async () => {
    const values = await get('/api/models/m1/property-values?key=owner');
    expect(values.response.statusCode).toBe(200);
    expect(values.response.json()).toEqual({ values: [] });
    expect(values.calls).toBe(2 + READ_CHECK_CALLS);
    expect(reportedCalls(values.response.headers['server-timing'])).toBe(2 + READ_CHECK_CALLS);
    const empty = await get('/api/models/m1/property-values?key=');
    expect(empty.response.statusCode).toBe(200);
    const missing = await get('/api/models/m1/property-values');
    expect(missing.response.json()).toMatchObject({ statusCode: 400, code: 'InvalidRequest' });
    expect(missing.calls).toBe(0);
  });

  it('answers the versions and names of a selection as the read models give them, in two calls', async () => {
    const folders = (await get('/api/models/m1/tree')).response.json<TreeResponse>().items;
    const business = folders[1];
    const contents = (
      await get(`/api/models/m1/tree/${business?.id ?? ''}`)
    ).response.json<FolderResponse>();
    const elementsOf = (
      folder: (typeof model.folders)[number],
    ): (typeof folder.elements)[number][] => [
      ...folder.elements,
      ...folder.folders.flatMap(elementsOf),
    ];
    const all = model.folders.flatMap(elementsOf);
    const relationship = all.find((element) => element.eClass === 'AssignmentRelationship');
    const concept = (
      await get(`/api/models/m1/concepts/${relationship?.id ?? ''}`)
    ).response.json<ConceptDetails>();
    const viewId = all.find((element) => element.eClass === 'ArchimateDiagramModel')?.id ?? '';
    const view = (await get(`/api/models/m1/views/${viewId}`)).response.json<ViewContent>();
    // A diagram component has a version of its own, which the view answers with the view.
    const componentId =
      (view.view.children as { id: string }[] | undefined)?.[0]?.id ?? 'no component';
    const ids = [concept.id, 'nope', viewId, contents.folder.id, concept.id, componentId];
    const versions = await get(
      `/api/models/m1/versions?${ids.map((id) => `ids=${encodeURIComponent(id)}`).join('&')}`,
    );
    expect(versions.response.statusCode).toBe(200);
    expect(versions.response.json()).toEqual({
      items: [
        {
          target: { kind: 'concept', id: concept.id },
          version: concept.version,
          name: concept.name,
        },
        {
          target: { kind: 'view', id: viewId },
          version: view.version,
          name: (view.view as { name?: string }).name ?? '',
        },
        {
          target: { kind: 'folder', id: contents.folder.id },
          version: contents.version,
          name: contents.folder.name,
        },
        {
          target: { kind: 'component', id: componentId },
          version: view.versions[componentId],
          // A component that shows a concept has no name of its own.
          name: (view.view.children as { name?: string }[] | undefined)?.[0]?.name ?? '',
        },
      ],
      missing: ['nope'],
    });
    expect(versions.calls).toBe(2 + READ_CHECK_CALLS);
    expect(reportedCalls(versions.response.headers['server-timing'])).toBe(2 + READ_CHECK_CALLS);
    // One ID is a list of one.
    const single = await get(`/api/models/m1/versions?ids=${viewId}`);
    expect(single.response.json()).toEqual({
      items: [
        {
          target: { kind: 'view', id: viewId },
          version: view.version,
          name: (view.view as { name?: string }).name ?? '',
        },
      ],
      missing: [],
    });
  });

  it('refuses a read of versions without IDs or with too many', async () => {
    const many = Array.from({ length: 101 }, (_, index) => `ids=id-${String(index)}`).join('&');
    for (const url of ['/api/models/m1/versions', `/api/models/m1/versions?${many}`]) {
      const { response, calls } = await get(url);
      expect(response.json(), url).toMatchObject({ statusCode: 400, code: 'InvalidRequest' });
      expect(calls, url).toBe(0);
    }
  });

  it('answers an image with its type from its bytes, in one call, to revalidate and never to run', async () => {
    const png = await get('/api/models/m1/image?path=images%2Fa.png');
    expect(png.response.statusCode).toBe(200);
    expect(png.response.headers['content-type']).toBe('image/png');
    expect(new Uint8Array(png.response.rawPayload)).toEqual(PNG);
    expect(png.calls).toBe(1);
    expect(reportedCalls(png.response.headers['server-timing'])).toBe(1);
    expect(png.response.headers['cache-control']).toBe('private, no-cache');
    const etag = png.response.headers.etag;
    expect(etag).toMatch(/^"[\w-]{43}"$/);
    expect(png.response.headers['x-content-type-options']).toBe('nosniff');
    const policy = png.response.headers['content-security-policy'];
    expect(policy).toBe("default-src 'none'; style-src 'unsafe-inline'; sandbox");
    const svg = await get('/api/models/m1/image?path=images%2Fb.svg');
    expect(svg.response.headers['content-type']).toBe('image/svg+xml');
    expect(svg.response.body).toBe('<svg xmlns="http://www.w3.org/2000/svg"/>');
    const misnamed = await get('/api/models/m1/image?path=images%2Fc.svg');
    expect(misnamed.response.headers['content-type']).toBe('image/png');
    // Asked again with its ETag, the same bytes answer 304 without a body; others answer 200.
    const same = await get('/api/models/m1/image?path=images%2Fa.png', {
      'if-none-match': String(etag),
    });
    expect(same.response.statusCode).toBe(304);
    expect(same.response.rawPayload.length).toBe(0);
    expect(same.response.headers.etag).toBe(etag);
    // A browser puts the headers of the 304 in the place of those that it stored with the image, and
    // the web's nginx adds a page's policy to an answer that names none (#303).
    expect(same.response.headers['content-security-policy']).toBe(policy);
    expect(same.response.headers['x-content-type-options']).toBe('nosniff');
    expect(same.response.headers['cache-control']).toBe('private, no-cache');
    const other = await get('/api/models/m1/image?path=images%2Fb.svg', {
      'if-none-match': String(etag),
    });
    expect(other.response.statusCode).toBe(200);
  });

  it('refuses an image request without a path', async () => {
    for (const url of ['/api/models/m1/image', '/api/models/m1/image?path=']) {
      const { response, calls } = await get(url);
      expect(response.statusCode, url).toBe(400);
      expect(calls, url).toBe(0);
    }
  });

  it('answers 404 with the reason for a missing model, folder, concept, or view', async () => {
    for (const [url, code] of [
      ['/api/models/nope', 'ModelNotFound'],
      ['/api/models/nope/property-keys', 'ModelNotFound'],
      ['/api/models/nope/property-values?key=owner', 'ModelNotFound'],
      ['/api/models/nope/versions?ids=a', 'ModelNotFound'],
      ['/api/models/m1/tree-path/nope', 'ObjectNotFound'],
      ['/api/models/nope/tree', 'ModelNotFound'],
      ['/api/models/m1/tree/nope', 'FolderNotFound'],
      ['/api/models/m1/concepts/nope', 'ConceptNotFound'],
      ['/api/models/m1/concepts/nope/relations', 'ConceptNotFound'],
      ['/api/models/m1/concepts/nope/views', 'ConceptNotFound'],
      ['/api/models/m1/views/nope', 'ViewNotFound'],
      ['/api/models/m1/image?path=images%2Fnope.png', 'ImageNotFound'],
      ['/api/models/nope/image?path=images%2Fa.png', 'ModelNotFound'],
    ] as const) {
      const { response } = await get(url);
      expect(response.statusCode, url).toBe(404);
      expect(response.json(), url).toMatchObject({ code, path: url });
    }
  });
});

describe('a read route while Trilibre is unreachable', () => {
  /** The app whose owner is looked up already, and whose Trilibre fails every call after that. */
  async function unreachable(message: string): Promise<OperationsApp> {
    let failing = false;
    const built = await operationsApp([['m1', createModel('Small')]], {
      instead: () => {
        if (failing) {
          throw new TypeError(message);
        }
        return undefined;
      },
    });
    await lookUpOwner(built.app);
    failing = true;
    return built;
  }

  it('answers 503 StorageUnavailable', async () => {
    const { app, handled } = await unreachable('fetch failed');
    const handledBefore = handled.length;
    const response = await app.inject({ method: 'GET', url: '/api/models/m1/tree' });
    // The route fails, and not a hook before it, which would answer its own failure alike.
    expect(handled.slice(handledBefore)).toEqual(['GET /api/models/:modelId/tree']);
    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({ code: 'StorageUnavailable' });
    await app.close();
  });

  it('reports no calls for a route that makes none', async () => {
    const { app } = await unreachable('Trilibre was called');
    const response = await app.inject({ method: 'GET', url: '/api/models/m1/search' });
    expect(reportedCalls(response.headers['server-timing'])).toBe(0);
    await app.close();
  });
});
