import { describe, expect, it } from 'vitest';

import {
  HealthyDataClient,
  installProfile,
  isCurrent,
  profileTriples,
  readInstallationState,
  toBatches,
  toTripleInput,
} from '../src/index.ts';
import { FakeHealthyData } from './fake-healthydata.ts';

const TOKEN = 'test-token';
const EXPECTED = profileTriples('empty');

function setup(options: ConstructorParameters<typeof FakeHealthyData>[0] = {}, token?: string) {
  const healthyData = new FakeHealthyData({ mutationToken: TOKEN, ...options });
  const client = new HealthyDataClient('http://healthydata.test/', {
    fetch: healthyData.fetch,
    mutationToken: token,
  });
  return { healthyData, client };
}

function writes(healthyData: FakeHealthyData): string[] {
  return healthyData.requests.filter(
    (request) => request.includes('/triples/batch') || request.includes('/triples/transaction'),
  );
}

describe('installProfile', { timeout: 30_000 }, () => {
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

  it('needs the mutation token to replace stale triples of older assets', async () => {
    const { healthyData, client } = setup();
    healthyData.add(EXPECTED.map(toTripleInput));
    healthyData.add([
      {
        subject: { termType: 'iri', value: 'https://synarch.nl/ns/archimate#Viewpoint-retired' },
        predicate: { termType: 'iri', value: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type' },
        object: { termType: 'iri', value: 'https://synarch.nl/ns/archimate#Viewpoint' },
      },
    ]);

    await expect(installProfile(client, 'empty')).rejects.toThrow(
      '1 installed asset triples are stale',
    );
    expect(writes(healthyData)).toEqual([]);
  });

  it('replaces stale triples and adds missing ones in one transaction', async () => {
    const { healthyData, client } = setup({}, TOKEN);
    // Leave out a label: its subject keeps its type, so the triple is found missing.
    const label = EXPECTED.find((quad) => quad.predicate.value.endsWith('rdf-schema#label'));
    healthyData.add(EXPECTED.filter((quad) => quad !== label).map(toTripleInput));
    healthyData.add([
      {
        subject: { termType: 'iri', value: 'https://synarch.nl/ns/archimate#Viewpoint-retired' },
        predicate: { termType: 'iri', value: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type' },
        object: { termType: 'iri', value: 'https://synarch.nl/ns/archimate#Viewpoint' },
      },
    ]);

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
    expect(state.stale).toEqual([]);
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
