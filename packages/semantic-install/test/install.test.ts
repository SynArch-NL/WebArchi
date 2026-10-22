import { DEFAULT_SEMANTIC_BASE_IRI, RDF_TERMS } from '@webarchi/core';
import { modelIri } from '@webarchi/model-rdf';
import { describe, expect, it } from 'vitest';

import {
  ClientCredential,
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
import { FakeHealthyData } from './fake-healthydata.ts';

const TOKEN = 'test-token';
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
const INSTALLER = new ClientCredential('webarchi-installer', 'installer-test-secret');

function setup(
  options: ConstructorParameters<typeof FakeHealthyData>[0] = {},
  token?: string,
  /** The installer's credential; `null` for a client with neither credential nor token. */
  credential: ClientCredential | null = INSTALLER,
) {
  const healthyData = new FakeHealthyData({
    mutationToken: TOKEN,
    credential: 'webarchi-installer.installer-test-secret',
    ...options,
  });
  const client = new HealthyDataClient('http://healthydata.test/', {
    fetch: healthyData.fetch,
    mutationToken: token,
    ...(credential === null ? {} : { credential }),
  });
  return { healthyData, client };
}

function writes(healthyData: FakeHealthyData): string[] {
  return healthyData.requests.filter(
    (request) => request.includes('/triples/batch') || request.includes('/triples/transaction'),
  );
}

describe('installProfile', { timeout: 30_000 }, () => {
  it('fails without writing when HealthyData requires a client credential it was not given', async () => {
    const healthyData = new FakeHealthyData({
      mutationToken: TOKEN,
      credential: 'webarchi-installer.installer-test-secret',
    });
    const client = new HealthyDataClient('http://healthydata.test/', {
      fetch: healthyData.fetch,
      mutationToken: TOKEN,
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

  it('adds missing triples without the mutation token', async () => {
    const { healthyData, client } = setup();
    healthyData.add(EXPECTED.slice(0, 100).map(toTripleInput));

    const result = await installProfile(client, 'empty');
    expect(result).toMatchObject({ outcome: 'installed', inserted: EXPECTED.length - 100 });
    expect(healthyData.triples.size).toBe(EXPECTED.length);
  });

  it('needs the mutation token or a client credential to replace stale triples of older assets', async () => {
    const { healthyData, client } = setup({ credential: undefined }, undefined, null);
    healthyData.add(EXPECTED.map(toTripleInput));
    healthyData.add([RETIRED_VIEWPOINT]);

    await expect(installProfile(client, 'empty')).rejects.toThrow('1 installed triples are stale');
    expect(writes(healthyData)).toEqual([]);
  });

  it('replaces stale triples with the credential alone once HealthyData authorises by it (its phase 1)', async () => {
    const { healthyData, client } = setup({ transactionsByCredential: true });
    healthyData.add(EXPECTED.map(toTripleInput));
    healthyData.add([RETIRED_VIEWPOINT]);

    const result = await installProfile(client, 'empty');
    expect(result).toMatchObject({ outcome: 'updated', deleted: 1 });
    expect(writes(healthyData)).toEqual(['POST /triples/transaction', 'POST /triples/transaction']);
    expect(healthyData.transactionTokens).toEqual([null, null]);
  });

  it('replaces stale triples and adds missing ones in one transaction', async () => {
    const { healthyData, client } = setup({}, TOKEN);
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

  it('adds the demo model to installed assets without the mutation token', async () => {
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

    const withoutToken = setup({ credential: undefined }, undefined, null);
    older(withoutToken.healthyData);
    await expect(installProfile(withoutToken.client, 'demo')).rejects.toThrow(
      '1 installed triples are stale',
    );
    expect(writes(withoutToken.healthyData)).toEqual([]);

    const { healthyData, client } = setup({}, TOKEN);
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
    const { healthyData, client } = setup({}, TOKEN);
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
    const { healthyData, client } = setup({}, TOKEN);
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

  it('removes the demo model when installing the profile empty, and only with the token', async () => {
    const withoutToken = setup({ credential: undefined }, undefined, null);
    await installProfile(withoutToken.client, 'demo');
    await expect(installProfile(withoutToken.client, 'empty')).rejects.toThrow(
      `${DEMO.length} installed triples are stale`,
    );

    const { healthyData, client } = setup({}, TOKEN);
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
