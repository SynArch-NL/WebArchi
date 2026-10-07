import { describe, expect, it, vi } from 'vitest';

import { createHealthyDataClient } from '../src/healthydata/client.ts';

function fakeClock(...timestamps: number[]): () => number {
  let index = 0;
  return () => timestamps[Math.min(index++, timestamps.length - 1)] ?? 0;
}

describe('createHealthyDataClient', () => {
  it('reports up and probes /health on the configured base URL', async () => {
    const fetchStub = vi.fn<typeof fetch>(() =>
      Promise.resolve(new Response('{}', { status: 200 })),
    );
    const client = createHealthyDataClient({
      baseUrl: new URL('http://healthydata.test:3000/onedb'),
      timeoutMs: 1000,
      fetch: fetchStub,
      now: fakeClock(10, 22.46),
    });

    await expect(client.probeHealth()).resolves.toEqual({ status: 'up', durationMs: 12.5 });
    expect(fetchStub).toHaveBeenCalledOnce();
    expect(fetchStub.mock.calls[0]?.[0]).toEqual(
      new URL('http://healthydata.test:3000/onedb/health'),
    );
  });

  it('reports down with the HTTP status when HealthyData answers with an error', async () => {
    const client = createHealthyDataClient({
      baseUrl: new URL('http://healthydata.test:3000'),
      timeoutMs: 1000,
      fetch: () => Promise.resolve(new Response('unavailable', { status: 503 })),
      now: fakeClock(0, 5),
    });

    await expect(client.probeHealth()).resolves.toEqual({
      status: 'down',
      durationMs: 5,
      detail: 'HTTP 503',
    });
  });

  it('reports down with the network cause when HealthyData is unreachable', async () => {
    const client = createHealthyDataClient({
      baseUrl: new URL('http://healthydata.test:3000'),
      timeoutMs: 1000,
      fetch: () =>
        Promise.reject(new TypeError('fetch failed', { cause: new Error('connect ECONNREFUSED') })),
      now: fakeClock(0, 1),
    });

    await expect(client.probeHealth()).resolves.toMatchObject({
      status: 'down',
      detail: 'fetch failed: connect ECONNREFUSED',
    });
  });

  it('reports a timeout distinctly', async () => {
    const client = createHealthyDataClient({
      baseUrl: new URL('http://healthydata.test:3000'),
      timeoutMs: 1000,
      fetch: () => Promise.reject(new DOMException('The operation timed out.', 'TimeoutError')),
      now: fakeClock(0, 1000),
    });

    await expect(client.probeHealth()).resolves.toEqual({
      status: 'down',
      durationMs: 1000,
      detail: 'timeout',
    });
  });
});

/** The URL that fetch was called with. */
function calledUrl(call: Parameters<typeof fetch> | undefined): URL {
  const input = call?.[0];
  if (input === undefined) {
    throw new Error('fetch was not called');
  }
  return new URL(input instanceof Request ? input.url : input);
}

describe('reading triples', () => {
  const triple = (subject: string, object: string) => ({
    subject: { rawValue: subject },
    predicate: { rawValue: 'https://example.org/p' },
    object: { rawValue: object },
  });

  it('reads every page of the triples with a predicate', async () => {
    const fetchStub = vi.fn<typeof fetch>((input) => {
      const url = new URL(input instanceof Request ? input.url : input);
      const page =
        url.searchParams.get('cursor') === null
          ? { items: [triple('https://example.org/a', 'one')], nextCursor: '42' }
          : { items: [triple('https://example.org/b', 'two')] };
      return Promise.resolve(new Response(JSON.stringify(page), { status: 200 }));
    });
    const client = createHealthyDataClient({
      baseUrl: new URL('http://healthydata.test:3000'),
      timeoutMs: 1000,
      fetch: fetchStub,
    });

    await expect(client.triplesWithPredicate('https://example.org/p')).resolves.toEqual([
      { subject: 'https://example.org/a', predicate: 'https://example.org/p', object: 'one' },
      { subject: 'https://example.org/b', predicate: 'https://example.org/p', object: 'two' },
    ]);
    const first = calledUrl(fetchStub.mock.calls[0]);
    expect(first.pathname).toBe('/triples');
    expect(first.searchParams.get('predicateValue')).toBe('https://example.org/p');
    expect(first.searchParams.get('includeMetadata')).toBe('false');
    expect(calledUrl(fetchStub.mock.calls[1]).searchParams.get('cursor')).toBe('42');
  });

  it('searches subject graphs by rdf:type', async () => {
    const fetchStub = vi.fn<typeof fetch>(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            items: [
              {
                subject: { rawValue: 'https://example.org/a' },
                triples: [triple('https://example.org/a', 'one')],
              },
            ],
          }),
          { status: 200 },
        ),
      ),
    );
    const client = createHealthyDataClient({
      baseUrl: new URL('http://healthydata.test:3000'),
      timeoutMs: 1000,
      fetch: fetchStub,
    });

    const graphs = await client.subjectGraphsOfType('https://example.org/Type');
    expect(graphs).toEqual([
      {
        subject: 'https://example.org/a',
        triples: [
          { subject: 'https://example.org/a', predicate: 'https://example.org/p', object: 'one' },
        ],
      },
    ]);
    const call = fetchStub.mock.calls[0];
    expect(calledUrl(call).href).toBe('http://healthydata.test:3000/triples/subjects/search');
    const init = call?.[1];
    expect(init?.method).toBe('POST');
    expect(typeof init?.body === 'string' ? JSON.parse(init.body) : undefined).toMatchObject({
      patterns: [{ objects: [{ termType: 'iri', value: 'https://example.org/Type' }] }],
    });
  });

  it('fails with the HTTP status when HealthyData answers with an error', async () => {
    const client = createHealthyDataClient({
      baseUrl: new URL('http://healthydata.test:3000'),
      timeoutMs: 1000,
      fetch: () => Promise.resolve(new Response('{}', { status: 500 })),
    });
    await expect(client.triplesWithPredicate('https://example.org/p')).rejects.toMatchObject({
      name: 'HealthyDataError',
      status: 500,
    });
  });
});
