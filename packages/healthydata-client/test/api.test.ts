import { readFileSync } from 'node:fs';

import { describe, expect, it, vi } from 'vitest';

import {
  HealthyDataError,
  MAX_PAGE_SIZE,
  allPages,
  createHealthyDataApi,
  isOnBehalfOf,
  send,
  triplesControllerFindTriples,
  triplesControllerCreateTripleBatch,
  healthControllerGetHealth,
  triplesControllerFindSubjectGraphs,
  tripleTransactionControllerExecute,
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
        triplesControllerFindTriples({
          client: api,
          query: { predicateValue: 'https://example.org/p', limit: 100 },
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

  it('takes the slashes at the end off the base URL, and no other, in one pass', async () => {
    const urls: string[] = [];
    const calledAt = async (baseUrl: string) => {
      const api = createHealthyDataApi({
        baseUrl,
        fetch: (request) => {
          urls.push(new Request(request).url);
          return Promise.resolve(json({ items: [] }));
        },
      });
      await send(
        'GET /triples',
        (signal) => triplesControllerFindTriples({ client: api, signal }),
        1000,
      );
    };
    // More of them than the generated client takes off itself, one at each merge of its settings.
    await calledAt('http://healthydata.test:3000////////');
    await calledAt('http://healthydata.test:3000//one//db//');
    expect(urls).toEqual([
      'http://healthydata.test:3000/triples',
      'http://healthydata.test:3000//one//db/triples',
    ]);
    // It takes some milliseconds. The limit is far above that, for a busy machine.
    const started = performance.now();
    createHealthyDataApi({ baseUrl: `http://healthydata.test/${'/'.repeat(160_000)}a` });
    expect(performance.now() - started).toBeLessThan(2_500);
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
        triplesControllerCreateTripleBatch({
          client: api,
          body: { mode: 'all-or-nothing', includeItems: false, items: [] },
          signal,
        }),
      1000,
    ).catch((failure: unknown) => failure);

    expect(error).toBeInstanceOf(HealthyDataError);
    expect(error).toMatchObject({
      message: 'Trilibre POST /triples/batch answered HTTP 400: SHACL validation failed',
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
      send('GET /health', (signal) => healthControllerGetHealth({ client: api, signal }), 1000),
    ).rejects.toMatchObject({
      message: 'Trilibre GET /health answered HTTP 502: <html>Bad Gateway</html>',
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
      send(
        'GET /health',
        (signal) => healthControllerGetHealth({ client: unreachable, signal }),
        1000,
      ),
    ).rejects.toMatchObject({
      message: 'Trilibre GET /health: fetch failed: connect ECONNREFUSED',
      status: undefined,
      detail: 'fetch failed: connect ECONNREFUSED',
    });

    const slow = createHealthyDataApi({
      baseUrl: 'http://healthydata.test:3000',
      fetch: () => Promise.reject(new DOMException('The operation timed out.', 'TimeoutError')),
    });
    await expect(
      send('GET /health', (signal) => healthControllerGetHealth({ client: slow, signal }), 1000),
    ).rejects.toMatchObject({ detail: 'timeout', status: undefined });
  });

  it('fails clearly on a success response that is not JSON', async () => {
    const api = createHealthyDataApi({
      baseUrl: 'http://healthydata.test:3000',
      fetch: () => Promise.resolve(new Response('not json', { status: 200 })),
    });
    await expect(
      send('GET /triples', (signal) => triplesControllerFindTriples({ client: api, signal }), 1000),
    ).rejects.toThrow('Trilibre GET /triples answered without JSON');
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

describe('the headers of every call', () => {
  async function headersOf(options: { onBehalfOf?: string | (() => string | undefined) }) {
    const seen: Request[] = [];
    const api = createHealthyDataApi({
      baseUrl: 'http://healthydata.test:3000',
      fetch: (request) => {
        seen.push(request as Request);
        return Promise.resolve(json({ items: [], limit: 1, status: 'ok' }));
      },
      ...options,
    });
    await healthControllerGetHealth({ client: api });
    await triplesControllerFindTriples({ client: api, query: { limit: 1 } });
    await triplesControllerFindSubjectGraphs({ client: api, body: { patterns: [] } });
    await tripleTransactionControllerExecute({
      client: api,
      body: { deleteTripleIds: [], insert: [], dryRun: true },
    });
    return seen.map((request) => ({
      route: `${request.method} ${new URL(request.url).pathname}`,
      authorization: request.headers.get('authorization'),
      onBehalfOf: request.headers.get('x-on-behalf-of'),
      token: request.headers.get('x-triple-mutation-token'),
    }));
  }

  it('carry x-on-behalf-of and never an Authorization header, the health probe included', async () => {
    const calls = await headersOf({ onBehalfOf: 'https://synarch.nl/id/actor/local' });
    expect(calls.map((call) => call.route)).toEqual([
      'GET /health',
      'GET /triples',
      'POST /triples/subjects/search',
      'POST /triples/transaction',
    ]);
    for (const call of calls) {
      // Since W5d HealthyData authenticates a caller by its client certificate alone.
      expect(call.authorization).toBeNull();
      expect(call.onBehalfOf).toBe('https://synarch.nl/id/actor/local');
    }
    // HealthyData removed the mutation token: the client certificate authorises the transaction.
    expect(calls.at(-1)?.token).toBeNull();
  });

  it('carry neither header without an actor', async () => {
    for (const call of await headersOf({})) {
      expect(call.authorization).toBeNull();
      expect(call.onBehalfOf).toBeNull();
    }
  });

  it('ask a function for the actor at every call, and send no header when it names none', async () => {
    const actors = [
      'https://synarch.nl/id/user/one',
      undefined,
      'https://synarch.nl/id/user/two',
      undefined,
    ];
    let call = 0;
    const calls = await headersOf({ onBehalfOf: () => actors[call++] });
    expect(calls.map((seen) => seen.onBehalfOf)).toEqual([
      'https://synarch.nl/id/user/one',
      null,
      'https://synarch.nl/id/user/two',
      null,
    ]);
  });

  it('refuse an actor beyond Trilibre limits from the function at the call', async () => {
    const api = createHealthyDataApi({
      baseUrl: 'http://healthydata.test:3000',
      fetch: () => Promise.resolve(json({ status: 'ok' })),
      onBehalfOf: () => 'line\nbreak',
    });
    await expect(healthControllerGetHealth({ client: api })).rejects.toThrow(/x-on-behalf-of/);
    await expect(
      send('GET /health', (signal) => healthControllerGetHealth({ client: api, signal }), 1000),
    ).rejects.toThrow(/x-on-behalf-of/);
  });

  it('refuse an x-on-behalf-of beyond Trilibre limits before any call', () => {
    expect(isOnBehalfOf('https://synarch.nl/id/actor/local')).toBe(true);
    expect(isOnBehalfOf('a'.repeat(256))).toBe(true);
    for (const value of ['', 'a'.repeat(257), 'line\nbreak', 'https://example.org/actör']) {
      expect(isOnBehalfOf(value)).toBe(false);
      expect(() =>
        createHealthyDataApi({ baseUrl: 'http://healthydata.test', onBehalfOf: value }),
      ).toThrow(/x-on-behalf-of/);
    }
  });

  it('turn a 401 into an error that names the client certificate', async () => {
    const api = createHealthyDataApi({
      baseUrl: 'http://healthydata.test:3000',
      fetch: () =>
        Promise.resolve(
          new Response(JSON.stringify({ statusCode: 401, message: 'Unauthorized' }), {
            status: 401,
            headers: { 'content-type': 'application/json', 'www-authenticate': 'Bearer' },
          }),
        ),
    });
    const error = await send(
      'GET /triples',
      (signal) => triplesControllerFindTriples({ client: api, signal }),
      1000,
    ).catch((failure: unknown) => failure);
    expect(error).toBeInstanceOf(HealthyDataError);
    expect(error).toMatchObject({ status: 401 });
    expect((error as Error).message).toBe(
      'Trilibre GET /triples answered HTTP 401: Unauthorized (the client certificate is missing or not accepted)',
    );
  });

  it('keep the message of a 403 that names the missing scope', async () => {
    const api = createHealthyDataApi({
      baseUrl: 'http://healthydata.test:3000',
      fetch: () =>
        Promise.resolve(
          json(
            { statusCode: 403, message: 'shapes:write scope required', error: 'Forbidden' },
            403,
          ),
        ),
    });
    await expect(
      send(
        'POST /triples/batch',
        (signal) =>
          triplesControllerCreateTripleBatch({
            client: api,
            body: { mode: 'all-or-nothing', includeItems: false, items: [] },
            signal,
          }),
        1000,
      ),
    ).rejects.toMatchObject({
      status: 403,
      message: 'Trilibre POST /triples/batch answered HTTP 403: shapes:write scope required',
    });
  });
});
