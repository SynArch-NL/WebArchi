import { describe, expect, it, vi } from 'vitest';

import { createHealthyDataClient, type TripleInput } from '../src/healthydata/client.ts';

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
    expect(calledUrl(fetchStub.mock.calls[0]).href).toBe(
      'http://healthydata.test:3000/onedb/health',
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

/** The request that fetch was called with: the typed API passes a Request. */
function calledRequest(call: Parameters<typeof fetch> | undefined): Request {
  const input = call?.[0];
  if (!(input instanceof Request)) {
    throw new Error('fetch was not called with a Request');
  }
  return input;
}

/** The URL that fetch was called with. */
function calledUrl(call: Parameters<typeof fetch> | undefined): URL {
  return new URL(calledRequest(call).url);
}

/** The JSON body that fetch was called with. */
function calledBody(call: Parameters<typeof fetch> | undefined): Promise<unknown> {
  return calledRequest(call).clone().json();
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
    // The largest page that HealthyData serves, so that fewer pages follow one another.
    expect(first.searchParams.get('limit')).toBe('1000');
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
    expect(calledRequest(call).method).toBe('POST');
    expect(await calledBody(call)).toMatchObject({
      patterns: [{ objects: [{ termType: 'iri', value: 'https://example.org/Type' }] }],
      limit: 1000,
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

describe('writing triples', () => {
  const items: TripleInput[] = [
    {
      subject: { termType: 'iri', value: 'https://example.org/a' },
      predicate: { termType: 'iri', value: 'https://example.org/p' },
      object: { termType: 'literal', value: '', datatype: 'xsd:string' },
    },
  ];

  function clientAnswering(response: () => Response, fetchStub = vi.fn<typeof fetch>()) {
    fetchStub.mockImplementation(() => Promise.resolve(response()));
    return {
      fetchStub,
      client: createHealthyDataClient({
        baseUrl: new URL('http://healthydata.test:3000'),
        timeoutMs: 1000,
        fetch: fetchStub,
      }),
    };
  }

  it('writes all or nothing, without returning the items, and resolves to the count', async () => {
    const { client, fetchStub } = clientAnswering(
      () => new Response(JSON.stringify({ total: 1, succeeded: 1, failed: 0, items: [] })),
    );
    await expect(client.insertAll(items)).resolves.toBe(1);
    const call = fetchStub.mock.calls[0];
    expect(calledUrl(call).pathname).toBe('/triples/batch');
    expect(calledRequest(call).method).toBe('POST');
    expect(await calledBody(call)).toEqual({
      mode: 'all-or-nothing',
      includeItems: false,
      items,
    });
  });

  it('refuses a body above the limit without sending it', async () => {
    const { client, fetchStub } = clientAnswering(() => new Response('{}'));
    await expect(client.insertAll(items, { maxBodyBytes: 10 })).rejects.toMatchObject({
      name: 'HealthyDataError',
      status: 413,
    });
    expect(fetchStub).not.toHaveBeenCalled();
  });

  it('passes on the message and the SHACL violations of a refused write', async () => {
    const { client } = clientAnswering(
      () =>
        new Response(
          JSON.stringify({
            statusCode: 400,
            message: 'SHACL validation failed',
            errors: [
              {
                code: 'MinCountViolation',
                focusNode: 'https://example.org/a',
                sourceShape: 'https://synarch.nl/ns/shapes#Contained-container',
                path: 'https://synarch.nl/ns/modelling#container',
                message: 'Less than 1 values',
                details: [],
              },
            ],
          }),
          { status: 400 },
        ),
    );
    await expect(client.insertAll(items)).rejects.toMatchObject({
      status: 400,
      detail: 'SHACL validation failed',
      violations: [
        {
          code: 'MinCountViolation',
          focusNode: 'https://example.org/a',
          sourceShape: 'https://synarch.nl/ns/shapes#Contained-container',
          path: 'https://synarch.nl/ns/modelling#container',
          message: 'Less than 1 values',
        },
      ],
    });
  });

  it('passes on the machine-readable code of a refused write', async () => {
    const { client } = clientAnswering(
      () =>
        new Response(
          JSON.stringify({
            statusCode: 503,
            message: 'SHACL dataset triple limit exceeded',
            code: 'ValidationResourceLimit',
            retryable: false,
          }),
          { status: 503 },
        ),
    );
    await expect(client.insertAll(items)).rejects.toMatchObject({
      status: 503,
      code: 'ValidationResourceLimit',
      detail: 'SHACL dataset triple limit exceeded',
    });
  });

  it('reads the limits of the validation engine', async () => {
    const { client } = clientAnswering(
      () =>
        new Response(
          JSON.stringify({
            engine: 'shacl-engine',
            profile: 'SHACL Core 1.0',
            limits: { mutationTimeoutMs: 30000, auditTimeoutMs: 300000, maxDataTriples: 250000 },
          }),
        ),
    );
    await expect(client.capabilities()).resolves.toEqual({
      profile: 'SHACL Core 1.0',
      maxDataTriples: 250000,
      mutationTimeoutMs: 30000,
    });
  });

  it('reads all triples of a subject, and subject graphs by any predicate', async () => {
    const { client, fetchStub } = clientAnswering(
      () => new Response(JSON.stringify({ items: [] })),
    );
    await expect(client.triplesOfSubject('https://example.org/a')).resolves.toEqual([]);
    const url = calledUrl(fetchStub.mock.calls[0]);
    expect(url.searchParams.get('subjectValue')).toBe('https://example.org/a');
    expect(url.searchParams.get('includeMetadata')).toBe('false');
    await expect(
      client.subjectGraphsWith('https://example.org/p', 'https://example.org/o'),
    ).resolves.toEqual([]);
    expect(await calledBody(fetchStub.mock.calls[1])).toMatchObject({
      patterns: [
        {
          predicate: { termType: 'iri', value: 'https://example.org/p' },
          objects: [{ termType: 'iri', value: 'https://example.org/o' }],
        },
      ],
      includeMetadata: false,
    });
  });
});
