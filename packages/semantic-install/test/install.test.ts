import { ACC_TERMS, DEFAULT_SEMANTIC_BASE_IRI, RDF_TERMS, ROLE_IRIS } from '@webarchi/core';
import { modelIri } from '@webarchi/model-rdf';
import { describe, expect, it } from 'vitest';

import type { ClientCertificate } from '@webarchi/healthydata-client';
import {
  DEMO_MODEL_ID,
  HealthyDataClient,
  demoModelTriples,
  installProfile,
  isCurrent,
  profileTriples,
  readInstallationState,
  toBatches,
  toQuads,
  toTripleInput,
  uniqueQuads,
} from '../src/index.ts';
import { FakeHealthyData, fakeCertificate } from './fake-healthydata.ts';

const EXPECTED = profileTriples('empty');
const DEMO = uniqueQuads(toQuads(demoModelTriples(DEFAULT_SEMANTIC_BASE_IRI)));
const DEMO_MODEL = modelIri(DEFAULT_SEMANTIC_BASE_IRI, DEMO_MODEL_ID);
const RDFS_LABEL = 'http://www.w3.org/2000/01/rdf-schema#label';
const RETIRED_VIEWPOINT = {
  subject: { termType: 'iri', value: 'https://synarch.nl/ns/archimate#Viewpoint-retired' },
  predicate: { termType: 'iri', value: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type' },
  object: { termType: 'iri', value: 'https://synarch.nl/ns/archimate#Viewpoint' },
} as const;

/** The installer's client (ADR-0015): every installation below runs with HealthyData requiring it. */
const INSTALLER = fakeCertificate('webarchi-installer');

function setup(
  options: ConstructorParameters<typeof FakeHealthyData>[0] = {},
  /** The installer's client certificate; `null` for a client without one. */
  certificate: ClientCertificate | null = INSTALLER,
) {
  const healthyData = new FakeHealthyData({
    certificateSubject: 'webarchi-installer',
    ...options,
  });
  const client = new HealthyDataClient('http://healthydata.test/', {
    fetch: healthyData.fetch,
    ...(certificate === null ? {} : { clientCertificate: certificate }),
  });
  return { healthyData, client };
}

function writes(healthyData: FakeHealthyData): string[] {
  return healthyData.requests.filter(
    (request) => request.includes('/triples/batch') || request.includes('/triples/transaction'),
  );
}

describe('installProfile', { timeout: 30_000 }, () => {
  it('fails without writing when HealthyData requires a client certificate it was not given', async () => {
    const healthyData = new FakeHealthyData({ certificateSubject: 'webarchi-installer' });
    const client = new HealthyDataClient('http://healthydata.test/', {
      fetch: healthyData.fetch,
    });
    await expect(installProfile(client, 'empty')).rejects.toMatchObject({ status: 401 });
    expect(healthyData.triples.size).toBe(0);
  });

  it('installs every triple of a profile in an empty dataset', async () => {
    const { healthyData, client } = setup();
    const result = await installProfile(client, 'empty');

    expect(result).toEqual({
      outcome: 'installed',
      profile: 'empty',
      triples: EXPECTED.length,
      inserted: EXPECTED.length,
      deleted: 0,
    });
    expect(healthyData.triples.size).toBe(EXPECTED.length);
    expect(writes(healthyData)).toEqual(['POST /triples/batch']);
    expect(healthyData.requests).toContain('POST /validation/dataset');
    expect(isCurrent(await readInstallationState(client, 'empty'))).toBe(true);
  });

  it('changes nothing when the assets are current', async () => {
    const { healthyData, client } = setup();
    await installProfile(client, 'empty');
    healthyData.requests.length = 0;

    const result = await installProfile(client, 'empty');
    expect(result.outcome).toBe('current');
    expect(writes(healthyData)).toEqual([]);
  });

  it('adds missing triples in one batch', async () => {
    const { healthyData, client } = setup();
    healthyData.add(EXPECTED.slice(0, 100).map(toTripleInput));

    const result = await installProfile(client, 'empty');
    expect(result).toMatchObject({ outcome: 'installed', inserted: EXPECTED.length - 100 });
    expect(healthyData.triples.size).toBe(EXPECTED.length);
  });

  it('needs the client certificate to replace stale triples of older assets', async () => {
    const { healthyData, client } = setup({ certificateSubject: undefined }, null);
    healthyData.add(EXPECTED.map(toTripleInput));
    healthyData.add([RETIRED_VIEWPOINT]);

    await expect(installProfile(client, 'empty')).rejects.toThrow('1 installed triples are stale');
    expect(writes(healthyData)).toEqual([]);
  });

  it('replaces stale triples with the certificate, without a token header', async () => {
    const { healthyData, client } = setup();
    healthyData.add(EXPECTED.map(toTripleInput));
    healthyData.add([RETIRED_VIEWPOINT]);

    const result = await installProfile(client, 'empty');
    expect(result).toMatchObject({ outcome: 'updated', deleted: 1 });
    expect(writes(healthyData)).toEqual(['POST /triples/transaction', 'POST /triples/transaction']);
    expect(healthyData.transactionTokens).toEqual([null, null]);
  });

  it('replaces stale triples and adds missing ones in one transaction', async () => {
    const { healthyData, client } = setup();
    // Leave out a label: its subject keeps its type, so the triple is found missing.
    const label = EXPECTED.find((quad) => quad.predicate.value.endsWith('rdf-schema#label'));
    healthyData.add(EXPECTED.filter((quad) => quad !== label).map(toTripleInput));
    healthyData.add([RETIRED_VIEWPOINT]);

    const result = await installProfile(client, 'empty');
    expect(result).toMatchObject({ outcome: 'updated', inserted: 1, deleted: 1 });
    expect(writes(healthyData)).toEqual(['POST /triples/transaction', 'POST /triples/transaction']);
    expect(isCurrent(await readInstallationState(client, 'empty'))).toBe(true);
  });

  it('leaves model data alone', async () => {
    const { healthyData, client } = setup();
    healthyData.add([
      {
        subject: { termType: 'iri', value: 'https://synarch.nl/id/model/m1/value/v1' },
        predicate: { termType: 'iri', value: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type' },
        object: { termType: 'iri', value: 'http://www.w3.org/2004/02/skos/core#Concept' },
      },
    ]);

    const state = await readInstallationState(client, 'empty');
    expect(state.assets.stale).toEqual([]);
    expect(state.demoModel).toBeUndefined();
    await installProfile(client, 'empty');
    expect(healthyData.triples.size).toBe(EXPECTED.length + 1);
  });

  it('requires SHACL Core 1.0 and room for the assets', async () => {
    await expect(installProfile(setup({ profile: 'SHACL Lite' }).client, 'empty')).rejects.toThrow(
      'WebArchi needs "SHACL Core 1.0"',
    );
    await expect(installProfile(setup({ maxDataTriples: 1000 }).client, 'empty')).rejects.toThrow(
      'HealthyData allows 1000 triples',
    );
  });
});

describe('installProfile with the demo model', { timeout: 60_000 }, () => {
  it('installs the assets and then the demo model, each in a batch of its own', async () => {
    const { healthyData, client } = setup();
    const result = await installProfile(client, 'demo');

    expect(result).toEqual({
      outcome: 'installed',
      profile: 'demo',
      triples: EXPECTED.length + DEMO.length,
      inserted: EXPECTED.length + DEMO.length,
      deleted: 0,
    });
    expect(healthyData.triples.size).toBe(EXPECTED.length + DEMO.length);
    expect(writes(healthyData)).toEqual(['POST /triples/batch', 'POST /triples/batch']);
    expect(isCurrent(await readInstallationState(client, 'demo'))).toBe(true);
  });

  it('recognises the installed demo model and writes no second copy', async () => {
    const { healthyData, client } = setup();
    await installProfile(client, 'demo');
    healthyData.requests.length = 0;

    const result = await installProfile(client, 'demo');
    expect(result).toMatchObject({ outcome: 'current', inserted: 0, deleted: 0 });
    expect(writes(healthyData)).toEqual([]);
    expect(healthyData.triples.size).toBe(EXPECTED.length + DEMO.length);
  });

  it('adds the demo model to installed assets in one batch', async () => {
    const { healthyData, client } = setup();
    await installProfile(client, 'empty');
    healthyData.requests.length = 0;

    const result = await installProfile(client, 'demo');
    expect(result).toMatchObject({ outcome: 'installed', inserted: DEMO.length });
    expect(writes(healthyData)).toEqual(['POST /triples/batch']);
  });

  it('keeps a stored demo model as it is, also an older one, and replaces only stale assets', async () => {
    // An older installation: the model had another name, one of its resources a property that
    // the mapping no longer writes, and the assets a viewpoint that no longer exists. The demo
    // model is installed only when it is missing (the user, 2026-10-11), so it stays as stored.
    const label = DEMO.find(
      (quad) => quad.subject.value === DEMO_MODEL && quad.predicate.value === RDFS_LABEL,
    );
    const resource = DEMO.find((quad) => quad.predicate.value === RDF_TERMS.model)?.subject.value;
    expect(label).toBeDefined();
    expect(resource).toBeDefined();
    const older = (healthyData: FakeHealthyData) => {
      healthyData.add(EXPECTED.map(toTripleInput));
      healthyData.add(DEMO.filter((quad) => quad !== label).map(toTripleInput));
      healthyData.add([
        RETIRED_VIEWPOINT,
        {
          subject: { termType: 'iri', value: DEMO_MODEL },
          predicate: { termType: 'iri', value: RDFS_LABEL },
          object: { termType: 'literal', value: 'Archisurance (old)', datatype: 'xsd:string' },
        },
        {
          subject: { termType: 'iri', value: resource ?? '' },
          predicate: { termType: 'iri', value: 'http://www.w3.org/2004/02/skos/core#note' },
          object: { termType: 'literal', value: 'retired', datatype: 'xsd:string' },
        },
      ]);
    };

    const withoutCertificate = setup({ certificateSubject: undefined }, null);
    older(withoutCertificate.healthyData);
    await expect(installProfile(withoutCertificate.client, 'demo')).rejects.toThrow(
      '1 installed triples are stale',
    );
    expect(writes(withoutCertificate.healthyData)).toEqual([]);

    const { healthyData, client } = setup();
    older(healthyData);
    const state = await readInstallationState(client, 'demo');
    expect(state.assets).toMatchObject({ missing: [], stale: [expect.anything()] });
    expect(state.demoModelKept).toBe(true);
    expect(state.demoModel).toMatchObject({ missing: [], stale: [] });

    const result = await installProfile(client, 'demo');
    expect(result).toMatchObject({ outcome: 'updated', inserted: 0, deleted: 1 });
    expect(isCurrent(await readInstallationState(client, 'demo'))).toBe(true);
    // The older demo model is still there, with its name and the property.
    expect(healthyData.triples.size).toBe(EXPECTED.length + DEMO.length + 1);
    expect(
      [...healthyData.triples.values()].some(
        (triple) => triple.object.rawValue === 'Archisurance (old)',
      ),
    ).toBe(true);
  });

  it('keeps an edit of the demo model through a repeated installation', async () => {
    const { healthyData, client } = setup();
    await installProfile(client, 'demo');
    const label = [...healthyData.triples.entries()].find(
      ([, triple]) =>
        triple.subject.rawValue === DEMO_MODEL && triple.predicate.rawValue === RDFS_LABEL,
    );
    expect(label).toBeDefined();
    healthyData.remove(label?.[0] ?? '');
    healthyData.add([
      {
        subject: { termType: 'iri', value: DEMO_MODEL },
        predicate: { termType: 'iri', value: RDFS_LABEL },
        object: { termType: 'literal', value: 'Archisurance, edited', datatype: 'xsd:string' },
      },
    ]);
    const before = writes(healthyData).length;

    const result = await installProfile(client, 'demo');

    expect(result.outcome).toBe('current');
    expect(writes(healthyData)).toHaveLength(before);
    expect(
      [...healthyData.triples.values()].some(
        (triple) => triple.object.rawValue === 'Archisurance, edited',
      ),
    ).toBe(true);
  });

  it('installs the demo model when only remnants of it are stored', async () => {
    // Resources of the demo model without its model resource: no demo model, so the file's is
    // installed and the remnants are replaced.
    const { healthyData, client } = setup();
    healthyData.add(EXPECTED.map(toTripleInput));
    healthyData.add(
      DEMO.filter((quad) => quad.subject.value !== DEMO_MODEL)
        .slice(0, 3)
        .map(toTripleInput),
    );
    healthyData.add([
      {
        subject: { termType: 'iri', value: `${DEMO_MODEL}/concept/remnant` },
        predicate: { termType: 'iri', value: RDF_TERMS.model },
        object: { termType: 'iri', value: DEMO_MODEL },
      },
    ]);
    const state = await readInstallationState(client, 'demo');
    expect(state.demoModelKept).toBeUndefined();
    expect(state.demoModel?.stale).toHaveLength(1);

    const result = await installProfile(client, 'demo');

    expect(result.outcome).toBe('updated');
    expect(isCurrent(await readInstallationState(client, 'demo'))).toBe(true);
    expect(healthyData.triples.size).toBe(EXPECTED.length + DEMO.length);
  });

  it('stores the demo model under the configured base IRI', async () => {
    const { healthyData, client } = setup();
    const semanticBaseIri = 'https://example.org/data/';
    await installProfile(client, 'demo', { semanticBaseIri });

    expect(isCurrent(await readInstallationState(client, 'demo', { semanticBaseIri }))).toBe(true);
    const underDefault = await readInstallationState(client, 'demo');
    expect(underDefault.demoModel?.missing).toHaveLength(DEMO.length);
    expect(
      [...healthyData.triples.values()].some((triple) =>
        triple.subject.rawValue.startsWith(`${semanticBaseIri}model/${DEMO_MODEL_ID}`),
      ),
    ).toBe(true);
  });

  it('removes the demo model when installing the profile empty, and only with the certificate', async () => {
    const withoutCertificate = setup({ certificateSubject: undefined }, null);
    await installProfile(withoutCertificate.client, 'demo');
    await expect(installProfile(withoutCertificate.client, 'empty')).rejects.toThrow(
      `${DEMO.length} installed triples are stale`,
    );

    const { healthyData, client } = setup();
    await installProfile(client, 'demo');
    healthyData.add([
      {
        subject: { termType: 'iri', value: 'https://synarch.nl/id/model/m1' },
        predicate: { termType: 'iri', value: 'http://www.w3.org/2000/01/rdf-schema#label' },
        object: { termType: 'literal', value: 'An imported model', datatype: 'xsd:string' },
      },
    ]);
    healthyData.requests.length = 0;

    const result = await installProfile(client, 'empty');
    expect(result).toMatchObject({ outcome: 'updated', inserted: 0, deleted: DEMO.length });
    expect(writes(healthyData)).toEqual(['POST /triples/transaction', 'POST /triples/transaction']);
    // The assets and the imported model stay.
    expect(healthyData.triples.size).toBe(EXPECTED.length + 1);
    const state = await readInstallationState(client, 'empty');
    expect(isCurrent(state)).toBe(true);
    expect(state.demoModel).toBeUndefined();

    // Installing `demo` again brings it back.
    expect(await installProfile(client, 'demo')).toMatchObject({
      outcome: 'installed',
      inserted: DEMO.length,
    });
  });
});

describe('the grants on the demo model (#327)', { timeout: 60_000 }, () => {
  const USER = `${DEFAULT_SEMANTIC_BASE_IRI}user/0f8fad5b-d9cb-469f-a165-708677289501`;
  const IMPORTED_MODEL = modelIri(DEFAULT_SEMANTIC_BASE_IRI, 'm1');
  const term = (value: string) => ({ termType: 'iri', value }) as const;

  /** A grant as the app-api stores one (its `grantTriples`), on the model, for the user. */
  function grant(id: string, model: string) {
    const subject = term(`${DEFAULT_SEMANTIC_BASE_IRI}access/grant/${id}`);
    return [
      { subject, predicate: term(RDF_TERMS.type), object: term(ACC_TERMS.grantClass) },
      { subject, predicate: term(ACC_TERMS.model), object: term(model) },
      { subject, predicate: term(ACC_TERMS.user), object: term(USER) },
      { subject, predicate: term(ACC_TERMS.role), object: term(ROLE_IRIS.editor) },
      { subject, predicate: term(ACC_TERMS.grantedBy), object: term(USER) },
      {
        subject,
        predicate: term(ACC_TERMS.grantedAt),
        object: {
          termType: 'literal',
          value: '2026-10-30T12:00:00.000Z',
          datatype: 'xsd:dateTime',
        },
      },
    ] as const;
  }
  const DEMO_GRANT = grant('0f8fad5b-d9cb-469f-a165-708677289502', DEMO_MODEL);
  const OTHER_GRANT = grant('0f8fad5b-d9cb-469f-a165-708677289503', IMPORTED_MODEL);

  const grantsOn = (healthyData: FakeHealthyData, model: string) =>
    [...healthyData.triples.values()].filter(
      (triple) => triple.predicate.rawValue === ACC_TERMS.model && triple.object.rawValue === model,
    ).length;

  it('go with the demo model when the profile empty removes it, so that a later demo model has none', async () => {
    const { healthyData, client } = setup();
    await installProfile(client, 'demo');
    healthyData.add([...DEMO_GRANT, ...OTHER_GRANT]);

    // Under `demo` the stored model is kept, with its grants.
    expect(await installProfile(client, 'demo')).toMatchObject({ outcome: 'current', deleted: 0 });
    expect(grantsOn(healthyData, DEMO_MODEL)).toBe(1);

    const result = await installProfile(client, 'empty');
    expect(result).toMatchObject({
      outcome: 'updated',
      inserted: 0,
      deleted: DEMO.length + DEMO_GRANT.length,
    });
    expect(grantsOn(healthyData, DEMO_MODEL)).toBe(0);
    // The grant on another model stays, whole.
    expect(grantsOn(healthyData, IMPORTED_MODEL)).toBe(1);
    expect(healthyData.triples.size).toBe(EXPECTED.length + OTHER_GRANT.length);
    expect(isCurrent(await readInstallationState(client, 'empty'))).toBe(true);

    // The demo model that `demo` installs afterwards is nobody's yet.
    expect(await installProfile(client, 'demo')).toMatchObject({
      outcome: 'installed',
      inserted: DEMO.length,
    });
    expect(grantsOn(healthyData, DEMO_MODEL)).toBe(0);
  });

  it('are removed as remnants when they outlived the demo model, under either profile', async () => {
    // What an installation of `empty` before #327 left: the grants without the model.
    for (const profile of ['empty', 'demo'] as const) {
      const { healthyData, client } = setup();
      await installProfile(client, 'empty');
      healthyData.add([...DEMO_GRANT, ...OTHER_GRANT]);
      const state = await readInstallationState(client, profile);
      expect(state.demoModel?.stale, profile).toHaveLength(DEMO_GRANT.length);
      expect(state.demoModelKept, profile).toBeUndefined();

      const result = await installProfile(client, profile);
      expect(result, profile).toMatchObject({ outcome: 'updated', deleted: DEMO_GRANT.length });
      expect(grantsOn(healthyData, DEMO_MODEL), profile).toBe(0);
      expect(grantsOn(healthyData, IMPORTED_MODEL), profile).toBe(1);
      expect(isCurrent(await readInstallationState(client, profile)), profile).toBe(true);
    }
  });
});

describe('toBatches', () => {
  it('keeps every triple in order and every batch below the size limit', () => {
    const items = EXPECTED.slice(0, 500).map(toTripleInput);
    const batches = toBatches(items, 20_000);
    expect(batches.length).toBeGreaterThan(1);
    expect(batches.flat()).toEqual(items);
    for (const batch of batches) {
      expect(Buffer.byteLength(JSON.stringify(batch))).toBeLessThanOrEqual(20_000);
    }
  });

  it('fits all assets in one batch under the default limit', () => {
    expect(toBatches(EXPECTED.map(toTripleInput))).toHaveLength(1);
  });
});
