import { readFileSync } from 'node:fs';
import { inspect } from 'node:util';

import { describe, expect, it, vi } from 'vitest';

import {
  ClientCredential,
  HealthyDataError,
  MAX_PAGE_SIZE,
  allPages,
  createHealthyDataApi,
  credentialProblem,
  isOnBehalfOf,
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

describe('the client credential', () => {
  const SECRET = 'Zm9vYmFyLXNlY3JldC12YWx1ZS0wMTIzNDU2Nzg5YWJj';

  it('is the bearer header HealthyData expects: the ID, a dot, and the secret', () => {
    expect(new ClientCredential('webarchi-app-api', SECRET).authorization()).toBe(
      `Bearer webarchi-app-api.${SECRET}`,
    );
  });

  it('never shows its secret in JSON, inspection, or text', () => {
    const credential = new ClientCredential('webarchi-app-api', SECRET);
    const shown = [
      JSON.stringify({ credential }),
      inspect(credential),
      inspect({ nested: { credential } }, { depth: 5 }),
      String(credential),
      credential.toString(),
    ];
    for (const text of shown) {
      expect(text).toContain('webarchi-app-api');
      expect(text).not.toContain(SECRET);
    }
  });

  it('refuses an ID that HealthyData refuses, and a secret that is no bearer token, without showing the secret', () => {
    expect(credentialProblem('webarchi-app-api', SECRET)).toBeUndefined();
    expect(credentialProblem('a', 'b')).toBeUndefined();
    for (const clientId of ['', 'WebArchi', 'webarchi.app-api', '-webarchi', 'a'.repeat(65)]) {
      expect(() => new ClientCredential(clientId, SECRET)).toThrow(/client ID/);
    }
    // The whole header value given as the ID: the secret after the dot is not shown.
    const problem = credentialProblem(`webarchi-app-api.${SECRET}`, SECRET) ?? '';
    expect(problem).toMatch(/contains a "\."/);
    expect(problem).not.toContain(SECRET);
    expect(problem).not.toContain('webarchi-app-api');
    expect(credentialProblem('WebArchi', SECRET)).toMatch(
      /does not match .* \(8 characters; it is not shown\)/,
    );
    for (const secret of ['', 'with space', 'line\nbreak', 'tab\t', 'é', 'a=b', 'x'.repeat(513)]) {
      let message = '';
      try {
        new ClientCredential('webarchi-app-api', secret);
      } catch (error: unknown) {
        message = (error as Error).message;
      }
      expect(message).toMatch(/secret of client webarchi-app-api/);
      if (secret.length > 1) {
        expect(message).not.toContain(secret);
      }
    }
  });
});

describe('the headers of every call', () => {
  const credential = new ClientCredential('webarchi-smoke', 'not-secret-smoke-value');

  async function headersOf(options: { credential?: ClientCredential; onBehalfOf?: string }) {
    const seen: Request[] = [];
    const api = createHealthyDataApi({
      baseUrl: 'http://healthydata.test:3000',
      fetch: (request) => {
        seen.push(request as Request);
        return Promise.resolve(json({ items: [], limit: 1, status: 'ok' }));
      },
      ...options,
    });
    await api.GET('/health');
    await api.GET('/triples', { params: { query: { limit: 1 } } });
    await api.POST('/triples/subjects/search', { body: { patterns: [] } as never });
    await api.POST('/triples/transaction', {
      params: { header: { 'x-triple-mutation-token': 'token' } },
      body: { deleteTripleIds: [], insert: [], dryRun: true },
    });
    return seen.map((request) => ({
      route: `${request.method} ${new URL(request.url).pathname}`,
      authorization: request.headers.get('authorization'),
      onBehalfOf: request.headers.get('x-on-behalf-of'),
      token: request.headers.get('x-triple-mutation-token'),
    }));
  }

  it('carry the bearer credential and x-on-behalf-of, the health probe included', async () => {
    const calls = await headersOf({ credential, onBehalfOf: 'https://synarch.nl/id/actor/local' });
    expect(calls.map((call) => call.route)).toEqual([
      'GET /health',
      'GET /triples',
      'POST /triples/subjects/search',
      'POST /triples/transaction',
    ]);
    for (const call of calls) {
      expect(call.authorization).toBe('Bearer webarchi-smoke.not-secret-smoke-value');
      expect(call.onBehalfOf).toBe('https://synarch.nl/id/actor/local');
    }
    // The deprecated mutation token is still sent while HealthyData accepts it.
    expect(calls.at(-1)?.token).toBe('token');
  });

  it('carry neither header without a credential or an actor', async () => {
    for (const call of await headersOf({})) {
      expect(call.authorization).toBeNull();
      expect(call.onBehalfOf).toBeNull();
    }
  });

  it('refuse an x-on-behalf-of beyond HealthyData limits before any call', () => {
    expect(isOnBehalfOf('https://synarch.nl/id/actor/local')).toBe(true);
    expect(isOnBehalfOf('a'.repeat(256))).toBe(true);
    for (const value of ['', 'a'.repeat(257), 'line\nbreak', 'https://example.org/actör']) {
      expect(isOnBehalfOf(value)).toBe(false);
      expect(() =>
        createHealthyDataApi({ baseUrl: 'http://healthydata.test', onBehalfOf: value }),
      ).toThrow(/x-on-behalf-of/);
    }
  });

  it('turn a 401 into an error that names the credential and never its secret', async () => {
    const api = createHealthyDataApi({
      baseUrl: 'http://healthydata.test:3000',
      credential,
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
      (signal) => api.GET('/triples', { signal }),
      1000,
    ).catch((failure: unknown) => failure);
    expect(error).toBeInstanceOf(HealthyDataError);
    expect(error).toMatchObject({ status: 401 });
    expect((error as Error).message).toBe(
      'HealthyData GET /triples answered HTTP 401: Unauthorized (the client credential is missing or not accepted)',
    );
    expect(JSON.stringify(error)).not.toContain('not-secret-smoke-value');
  });

  it('keep the message of a 403 that names the missing scope', async () => {
    const api = createHealthyDataApi({
      baseUrl: 'http://healthydata.test:3000',
      credential,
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
          api.POST('/triples/batch', {
            body: { mode: 'all-or-nothing', includeItems: false, items: [] },
            signal,
          }),
        1000,
      ),
    ).rejects.toMatchObject({
      status: 403,
      message: 'HealthyData POST /triples/batch answered HTTP 403: shapes:write scope required',
    });
  });
});
