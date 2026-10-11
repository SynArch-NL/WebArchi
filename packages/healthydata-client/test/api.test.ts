import { readFileSync } from 'node:fs';

import { describe, expect, it, vi } from 'vitest';

import {
  HealthyDataError,
  MAX_PAGE_SIZE,
  allPages,
  createHealthyDataApi,
  send,
} from '../src/index.ts';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('the page size', () => {
  it('is the maximum of the limit in the contract snapshot, for both paged routes', () => {
    const snapshot = JSON.parse(
      readFileSync(new URL('../openapi/healthydata.openapi.json', import.meta.url), 'utf8'),
    ) as {
      components: { schemas: Record<string, { properties: Record<string, { maximum?: number }> }> };
      paths: Record<
        string,
        { get: { parameters: { name: string; schema: { maximum?: number } }[] } }
      >;
    };
    const searchLimit = snapshot.components.schemas.SubjectGraphSearchDto?.properties.limit;
    const queryLimit = snapshot.paths['/triples']?.get.parameters.find(
      (parameter) => parameter.name === 'limit',
    );

    expect(searchLimit?.maximum).toBe(MAX_PAGE_SIZE);
    expect(queryLimit?.schema.maximum).toBe(MAX_PAGE_SIZE);
  });
});

describe('send over the typed API', () => {
  it('calls the path under the base URL, with the query, and resolves to the body', async () => {
    const fetchStub = vi.fn<typeof fetch>(() => Promise.resolve(json({ items: [], limit: 100 })));
    const api = createHealthyDataApi({
      baseUrl: new URL('http://healthydata.test:3000/onedb/'),
      fetch: fetchStub,
    });

    const page = await send<{ items: unknown[] }>(
      'GET /triples',
      (signal) =>
        api.GET('/triples', {
          params: { query: { predicateValue: 'https://example.org/p', limit: 100 } },
          signal,
        }),
      1000,
    );

    expect(page.items).toEqual([]);
    const request = fetchStub.mock.calls[0]?.[0];
    expect(request).toBeInstanceOf(Request);
    const url = new URL((request as Request).url);
    expect(url.pathname).toBe('/onedb/triples');
    expect(url.searchParams.get('predicateValue')).toBe('https://example.org/p');
    expect(url.searchParams.get('limit')).toBe('100');
  });

  it('turns an error status into a HealthyDataError with the message, code, and violations', async () => {
    const api = createHealthyDataApi({
      baseUrl: 'http://healthydata.test:3000',
      fetch: () =>
        Promise.resolve(
          json(
            {
              message: 'SHACL validation failed',
              code: 'ValidationFailed',
              errors: [{ code: 'MinCount', focusNode: 'https://example.org/a', ignored: 1 }],
            },
            400,
          ),
        ),
    });

    const error = await send(
      'POST /triples/batch',
      (signal) =>
        api.POST('/triples/batch', {
          body: { mode: 'all-or-nothing', includeItems: false, items: [] },
          signal,
        }),
      1000,
    ).catch((failure: unknown) => failure);

    expect(error).toBeInstanceOf(HealthyDataError);
    expect(error).toMatchObject({
      message: 'HealthyData POST /triples/batch answered HTTP 400: SHACL validation failed',
      status: 400,
      code: 'ValidationFailed',
      detail: 'SHACL validation failed',
      violations: [{ code: 'MinCount', focusNode: 'https://example.org/a' }],
    });
  });

  it('keeps the start of an error response that is not JSON, such as a proxy page', async () => {
    const api = createHealthyDataApi({
      baseUrl: 'http://healthydata.test:3000',
      fetch: () => Promise.resolve(new Response('<html>Bad Gateway</html>', { status: 502 })),
    });

    await expect(
      send('GET /health', (signal) => api.GET('/health', { signal }), 1000),
    ).rejects.toMatchObject({
      message: 'HealthyData GET /health answered HTTP 502: <html>Bad Gateway</html>',
      status: 502,
    });
  });

  it('reports a network failure with its cause, and a timeout as such, without a status', async () => {
    const unreachable = createHealthyDataApi({
      baseUrl: 'http://healthydata.test:3000',
      fetch: () =>
        Promise.reject(new TypeError('fetch failed', { cause: new Error('connect ECONNREFUSED') })),
    });
    await expect(
      send('GET /health', (signal) => unreachable.GET('/health', { signal }), 1000),
    ).rejects.toMatchObject({
      message: 'HealthyData GET /health: fetch failed: connect ECONNREFUSED',
      status: undefined,
      detail: 'fetch failed: connect ECONNREFUSED',
    });

    const slow = createHealthyDataApi({
      baseUrl: 'http://healthydata.test:3000',
      fetch: () => Promise.reject(new DOMException('The operation timed out.', 'TimeoutError')),
    });
    await expect(
      send('GET /health', (signal) => slow.GET('/health', { signal }), 1000),
    ).rejects.toMatchObject({ detail: 'timeout', status: undefined });
  });

  it('fails clearly on a success response that is not JSON', async () => {
    const api = createHealthyDataApi({
      baseUrl: 'http://healthydata.test:3000',
      fetch: () => Promise.resolve(new Response('not json', { status: 200 })),
    });
    await expect(
      send('GET /triples', (signal) => api.GET('/triples', { signal }), 1000),
    ).rejects.toThrow('HealthyData GET /triples answered without JSON');
  });
});

describe('allPages', () => {
  it('follows the cursor until a page has none', async () => {
    const pages = new Map<string | undefined, { items: number[]; nextCursor?: string }>([
      [undefined, { items: [1, 2], nextCursor: 'b' }],
      ['b', { items: [3], nextCursor: 'c' }],
      ['c', { items: [] }],
    ]);
    const seen: (string | undefined)[] = [];
    const items = await allPages((cursor) => {
      seen.push(cursor);
      return Promise.resolve(pages.get(cursor) ?? { items: [] });
    });
    expect(items).toEqual([1, 2, 3]);
    expect(seen).toEqual([undefined, 'b', 'c']);
  });
});
