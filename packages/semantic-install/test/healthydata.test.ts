import { describe, expect, it } from 'vitest';

import {
  ClientCredential,
  HealthyDataClient,
  HealthyDataError,
  parseCliArguments,
} from '../src/index.ts';

const IRI = {
  rawValue: 'https://synarch.nl/ns/archimate#x',
  dataType: 'dtString',
  rdfTermType: 'iri',
};

function clientAnswering(status: number, body: string, seen?: (request: Request) => void) {
  return new HealthyDataClient('http://healthydata.test', {
    fetch: (input) => {
      if (input instanceof Request) {
        seen?.(input);
      }
      return Promise.resolve(new Response(body, { status }));
    },
  });
}

describe('HealthyDataClient of the installation', () => {
  it('reports the HTTP status of an error page that is not JSON', async () => {
    const error: unknown = await clientAnswering(502, '<html>Bad Gateway</html>')
      .capabilities()
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(HealthyDataError);
    expect(error).toMatchObject({ status: 502 });
    expect((error as Error).message).toContain('answered HTTP 502: <html>Bad Gateway</html>');
  });

  it('reports the message of a JSON error', async () => {
    await expect(
      clientAnswering(
        413,
        JSON.stringify({ statusCode: 413, message: 'Body too large' }),
      ).insertBatch([]),
    ).rejects.toThrow('POST /triples/batch answered HTTP 413: Body too large');
  });

  it('rejects a successful answer that is not JSON', async () => {
    await expect(clientAnswering(200, 'OK').capabilities()).rejects.toThrow('without JSON');
  });

  it('reports the violations of a replacement that the shapes refuse', async () => {
    const violation = { message: 'Less than 1 values', focusNode: 'https://example.org/s' };
    const client = new HealthyDataClient('http://healthydata.test', {
      credential: new ClientCredential('webarchi-installer', 'installer-secret'),
      fetch: () =>
        Promise.resolve(
          new Response(
            JSON.stringify({
              dryRun: true,
              expectedStateHash: 'a'.repeat(64),
              deletedCount: 0,
              insertedCount: 0,
              validation: { valid: false, errors: [violation] },
            }),
            { status: 200 },
          ),
        ),
    });
    await expect(client.replace([], [])).rejects.toMatchObject({
      name: 'HealthyDataError',
      status: 400,
      violations: [violation],
    });
  });

  it('sends its client credential with every call, and reports a 401 without showing the secret', async () => {
    const seen: (string | null)[] = [];
    const client = new HealthyDataClient('http://healthydata.test', {
      credential: new ClientCredential('webarchi-installer', 'installer-secret'),
      fetch: (input) => {
        seen.push(input instanceof Request ? input.headers.get('authorization') : null);
        return Promise.resolve(
          new Response(JSON.stringify({ statusCode: 401, message: 'Unauthorized' }), {
            status: 401,
          }),
        );
      },
    });
    const failure = await client.validateDataset().catch((error: unknown) => error);
    expect(seen).toEqual(['Bearer webarchi-installer.installer-secret']);
    expect(failure).toMatchObject({ status: 401 });
    expect((failure as Error).message).toContain(
      'the client credential is missing or not accepted',
    );
    expect(JSON.stringify(failure)).not.toContain('installer-secret');
  });

  it('refuses triples without their RDF term type', async () => {
    const body = JSON.stringify({
      items: [
        {
          tripleId: '1',
          subject: IRI,
          predicate: IRI,
          object: { rawValue: 'https://synarch.nl/ns/archimate#y', dataType: 'dtString' },
        },
      ],
    });
    await expect(
      clientAnswering(200, body).triplesOfSubject('https://synarch.nl/ns/archimate#x'),
    ).rejects.toThrow('without its RDF term type');
  });

  it('reads fixed-shape subjects without metadata, with the object kind of each predicate', async () => {
    const body = JSON.stringify({
      items: [
        {
          triples: [
            {
              tripleId: '7',
              subject: { rawValue: 'https://example.org/rule', dataType: 'dtString' },
              predicate: { rawValue: 'https://example.org/target', dataType: 'dtString' },
              object: { rawValue: 'https://example.org/Actor', dataType: 'dtString' },
            },
            {
              tripleId: '8',
              subject: { rawValue: 'https://example.org/rule', dataType: 'dtString' },
              predicate: { rawValue: 'https://example.org/keys', dataType: 'dtString' },
              object: { rawValue: 'fiotv', dataType: 'dtString' },
            },
          ],
        },
      ],
    });
    let sent: Promise<unknown> | undefined;
    const client = clientAnswering(200, body, (seenRequest) => {
      sent = seenRequest.clone().json();
    });

    const triples = await client.triplesOfSubjectsOfType('https://example.org/Rule', (predicate) =>
      predicate === 'https://example.org/keys'
        ? { termType: 'literal', datatype: 'xsd:string' }
        : { termType: 'iri' },
    );
    const request = await sent;
    // The largest page that HealthyData serves, so that fewer pages follow one another.
    expect(request).toMatchObject({ includeMetadata: false, limit: 1000 });
    expect(triples.map(({ key, objectIri }) => ({ key, objectIri }))).toEqual([
      {
        key: '<https://example.org/rule> <https://example.org/target> <https://example.org/Actor>',
        objectIri: 'https://example.org/Actor',
      },
      {
        key: '<https://example.org/rule> <https://example.org/keys> "fiotv"^^xsd:string',
        objectIri: undefined,
      },
    ]);
  });
});

describe('parseCliArguments', () => {
  const env = { HEALTHYDATA_API_BASE_URL: 'http://healthydata-api:3000' };

  it('reads the command, profile, and environment', () => {
    expect(
      parseCliArguments(['install', '--profile', 'demo'], {
        ...env,
        // HealthyData removed its mutation token; a leftover variable is ignored.
        HEALTHYDATA_MUTATION_TOKEN: 'secret',
      }),
    ).toEqual({
      command: 'install',
      profile: 'demo',
      baseUrl: 'http://healthydata-api:3000',
      credential: undefined,
      clientCertificate: undefined,
      semanticBaseIri: 'https://synarch.nl/id/',
    });
    expect(
      parseCliArguments(['check'], { ...env, WEBARCHI_INSTALL_PROFILE: 'demo' }),
    ).toMatchObject({
      command: 'check',
      profile: 'demo',
    });
  });

  it('reads the base IRI of the demo model as the app-api does', () => {
    expect(
      parseCliArguments(['install'], {
        ...env,
        WEBARCHI_SEMANTIC_BASE_IRI: ' https://example.org/id/ ',
      }),
    ).toMatchObject({ semanticBaseIri: 'https://example.org/id/' });
    expect(
      parseCliArguments(['install'], {
        ...env,
        WEBARCHI_SEMANTIC_BASE_IRI: 'https://example.org/id',
      }),
    ).toEqual({
      error:
        'WEBARCHI_SEMANTIC_BASE_IRI must be an absolute IRI that ends with a slash, got "https://example.org/id"',
    });
  });

  it("reads the installer's client credential, both variables or neither (ADR-0015)", () => {
    const parsed = parseCliArguments(['install'], {
      ...env,
      HEALTHYDATA_INSTALL_CLIENT_ID: 'webarchi-installer',
      HEALTHYDATA_INSTALL_CLIENT_SECRET: ' installer-secret ',
    });
    expect('credential' in parsed && parsed.credential?.authorization()).toBe(
      'Bearer webarchi-installer.installer-secret',
    );
    expect(JSON.stringify(parsed)).not.toContain('installer-secret');
    for (const half of [
      { HEALTHYDATA_INSTALL_CLIENT_ID: 'webarchi-installer' },
      { HEALTHYDATA_INSTALL_CLIENT_SECRET: 'installer-secret' },
    ]) {
      expect(parseCliArguments(['install'], { ...env, ...half })).toEqual({
        error:
          'HEALTHYDATA_INSTALL_CLIENT_ID and HEALTHYDATA_INSTALL_CLIENT_SECRET must be set together, or neither',
      });
    }
    const refused = parseCliArguments(['install'], {
      ...env,
      HEALTHYDATA_INSTALL_CLIENT_ID: 'webarchi-installer',
      HEALTHYDATA_INSTALL_CLIENT_SECRET: 'not a bearer token',
    });
    expect(refused).toMatchObject({
      error: expect.stringMatching(/secret of client webarchi-installer/) as unknown,
    });
    expect(JSON.stringify(refused)).not.toContain('not a bearer token');
  });

  it("reads the installer's client certificate, both files or neither (plan W5)", () => {
    expect(
      parseCliArguments(['install'], {
        ...env,
        HEALTHYDATA_INSTALL_CLIENT_CERT_FILE: ' /certs/tls.crt ',
        HEALTHYDATA_INSTALL_CLIENT_KEY_FILE: '/certs/tls.key',
      }),
    ).toMatchObject({
      clientCertificate: { certFile: '/certs/tls.crt', keyFile: '/certs/tls.key' },
    });
    for (const half of [
      { HEALTHYDATA_INSTALL_CLIENT_CERT_FILE: '/certs/tls.crt' },
      { HEALTHYDATA_INSTALL_CLIENT_KEY_FILE: '/certs/tls.key' },
    ]) {
      expect(parseCliArguments(['install'], { ...env, ...half })).toEqual({
        error:
          'HEALTHYDATA_INSTALL_CLIENT_CERT_FILE and HEALTHYDATA_INSTALL_CLIENT_KEY_FILE must be set together, or neither',
      });
    }
  });

  it('rejects a --profile without a value instead of falling back', () => {
    expect(parseCliArguments(['install', '--profile'], env)).toEqual({
      error: '--profile needs a value',
    });
  });

  it('rejects unknown commands, arguments, and profiles, and a missing HealthyData URL', () => {
    expect(parseCliArguments(['remove'], env)).toEqual({ error: 'Unknown command "remove"' });
    expect(parseCliArguments(['install', '--force'], env)).toEqual({
      error: 'Unknown argument "--force"',
    });
    expect(parseCliArguments(['install', '--profile', 'full'], env)).toEqual({
      error: 'Unknown profile "full"',
    });
    expect(parseCliArguments(['install'], {})).toEqual({
      error: 'HEALTHYDATA_API_BASE_URL must be set',
    });
  });
});
