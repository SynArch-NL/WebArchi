import { describe, expect, it, vi } from 'vitest';

import {
  MUTATION_TOKEN_MISSING,
  createHealthyDataClient,
  type TripleInput,
} from '../src/healthydata/client.ts';
import { memoryHealthyData, type MemoryHealthyData } from './memory-healthydata.ts';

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
  const triple = (id: string, subject: string, object: string) => ({
    tripleId: id,
    subject: { rawValue: subject },
    predicate: { rawValue: 'https://example.org/p' },
    object: { rawValue: object },
  });

  it('reads every page of the triples with a predicate', async () => {
    const fetchStub = vi.fn<typeof fetch>((input) => {
      const url = new URL(input instanceof Request ? input.url : input);
      const page =
        url.searchParams.get('cursor') === null
          ? { items: [triple('7', 'https://example.org/a', 'one')], nextCursor: '42' }
          : { items: [triple('8', 'https://example.org/b', 'two')] };
      return Promise.resolve(new Response(JSON.stringify(page), { status: 200 }));
    });
    const client = createHealthyDataClient({
      baseUrl: new URL('http://healthydata.test:3000'),
      timeoutMs: 1000,
      fetch: fetchStub,
    });

    await expect(client.triplesWithPredicate('https://example.org/p')).resolves.toEqual([
      {
        id: '7',
        subject: 'https://example.org/a',
        predicate: 'https://example.org/p',
        object: 'one',
      },
      {
        id: '8',
        subject: 'https://example.org/b',
        predicate: 'https://example.org/p',
        object: 'two',
      },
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
                triples: [triple('7', 'https://example.org/a', 'one')],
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
          {
            id: '7',
            subject: 'https://example.org/a',
            predicate: 'https://example.org/p',
            object: 'one',
          },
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

describe('changing triples (ADR-0014)', () => {
  const S = 'https://example.org/s';
  const NAME = 'http://www.w3.org/2000/01/rdf-schema#label';
  const XSD_STRING = 'http://www.w3.org/2001/XMLSchema#string';
  const named = (value: string) => ({
    subject: S,
    predicate: NAME,
    object: { termType: 'literal' as const, value, datatype: XSD_STRING },
  });
  const nameInput = (value: string): TripleInput => ({
    subject: { termType: 'iri', value: S },
    predicate: { termType: 'iri', value: NAME },
    object: { termType: 'literal', value, datatype: 'xsd:string' },
  });
  const clientOf = (memory: MemoryHealthyData, mutationToken?: string) =>
    createHealthyDataClient({
      baseUrl: new URL('http://healthydata.test:3000'),
      timeoutMs: 1000,
      fetch: memory.fetch,
      ...(mutationToken === undefined ? {} : { mutationToken }),
    });

  it('reads triples with the IDs that a transaction deletes them by', async () => {
    const client = clientOf(memoryHealthyData([named('old')]));
    expect(await client.triplesOfSubject(S)).toEqual([
      { id: '1', subject: S, predicate: NAME, object: 'old' },
    ]);
  });

  it('validates a change in a dry run, and commits it with the hash of the dry run', async () => {
    const memory = memoryHealthyData([named('old')], { mutationToken: 'token' });
    const client = clientOf(memory, 'token');
    const change = { deleteTripleIds: ['1'], insert: [nameInput('new')] };

    const dryRun = await client.dryRun(change);
    expect(dryRun).toMatchObject({
      valid: true,
      violations: [],
      deletedCount: 1,
      insertedCount: 1,
    });
    expect(dryRun.stateHash).toMatch(/^[0-9a-f]{64}$/);
    expect(await client.triplesOfSubject(S)).toMatchObject([{ object: 'old' }]);

    expect(await client.commit(change, dryRun.stateHash)).toEqual({
      deletedCount: 1,
      insertedCount: 1,
    });
    expect(await client.triplesOfSubject(S)).toEqual([
      { id: '2', subject: S, predicate: NAME, object: 'new' },
    ]);
  });

  it('sends the mutation token as a header and the hash only with the commit', async () => {
    const memory = memoryHealthyData([named('old')], { mutationToken: 'token' });
    const seen: Request[] = [];
    const client = createHealthyDataClient({
      baseUrl: new URL('http://healthydata.test:3000'),
      timeoutMs: 1000,
      mutationToken: 'token',
      fetch: (input, init) => {
        const request = input instanceof Request ? input : new Request(input, init);
        seen.push(request.clone());
        return memory.fetch(request);
      },
    });
    const change = { deleteTripleIds: ['1'], insert: [nameInput('new')] };
    await client.commit(change, (await client.dryRun(change)).stateHash);

    expect(seen.map((request) => request.headers.get('x-triple-mutation-token'))).toEqual([
      'token',
      'token',
    ]);
    const [dryRunBody, commitBody] = await Promise.all(
      seen.map((request) => request.json() as Promise<Record<string, unknown>>),
    );
    expect(dryRunBody).toMatchObject({ dryRun: true, deleteTripleIds: ['1'] });
    expect(dryRunBody).not.toHaveProperty('expectedStateHash');
    expect(commitBody).toMatchObject({ dryRun: false });
    expect(commitBody?.expectedStateHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('reports the violations of a dry run that breaks the shapes', async () => {
    const memory = memoryHealthyData([named('old')], {
      mutationToken: 'token',
      validate: () => [{ message: 'Less than 1 values', focusNode: S }],
    });
    const dryRun = await clientOf(memory, 'token').dryRun({ deleteTripleIds: ['1'], insert: [] });
    expect(dryRun).toMatchObject({
      valid: false,
      violations: [{ message: 'Less than 1 values', focusNode: S }],
    });
  });

  it('answers 409 when the touched subject graphs changed after the dry run', async () => {
    const memory: MemoryHealthyData = memoryHealthyData([named('old')], {
      mutationToken: 'token',
      afterDryRun: () => {
        memory.insert([named('concurrent')]);
      },
    });
    const client = clientOf(memory, 'token');
    const change = { deleteTripleIds: ['1'], insert: [nameInput('new')] };
    const { stateHash } = await client.dryRun(change);
    await expect(client.commit(change, stateHash)).rejects.toMatchObject({ status: 409 });
    expect(await client.triplesOfSubject(S)).toHaveLength(2);
  });

  it('answers 409 for a triple to delete that is gone', async () => {
    const memory = memoryHealthyData([named('old')], { mutationToken: 'token' });
    await expect(
      clientOf(memory, 'token').dryRun({ deleteTripleIds: ['7'], insert: [] }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('does not call HealthyData for a change without the mutation token', async () => {
    const memory = memoryHealthyData([named('old')], { mutationToken: 'token' });
    const change = { deleteTripleIds: ['1'], insert: [] };
    await expect(clientOf(memory).dryRun(change)).rejects.toMatchObject({
      name: 'HealthyDataError',
      code: MUTATION_TOKEN_MISSING,
    });
    await expect(clientOf(memory).commit(change, 'hash')).rejects.toMatchObject({
      code: MUTATION_TOKEN_MISSING,
    });
    expect(memory.calls()).toBe(0);
  });

  it('answers 403 for a wrong mutation token', async () => {
    const memory = memoryHealthyData([named('old')], { mutationToken: 'token' });
    await expect(
      clientOf(memory, 'other').dryRun({ deleteTripleIds: ['1'], insert: [] }),
    ).rejects.toMatchObject({ status: 403 });
  });
});
