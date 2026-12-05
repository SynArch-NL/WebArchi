// The installer's verdict (issue #325): `isCurrent` says no for every way in which HealthyData
// differs from a profile. The installation tests only ever asked it about an installation that is
// current, so a verdict that always says yes passed them. The states of the first tests are
// written out by hand; the last ones are read from HealthyData as the installer and the smoke
// suite read them.

import type { Quad } from '@rdfjs/types';
import {
  ALL_SCOPES,
  memoryCertificate,
  memoryHealthyData,
  memoryTriple,
} from '@webarchi/healthydata-client/testing';
import { describe, expect, it } from 'vitest';

import {
  HealthyDataClient,
  installProfile,
  isCurrent,
  profileTriples,
  readInstallationState,
  toTripleInput,
  type InstallationState,
  type PartState,
  type StoredTriple,
} from '../src/index.ts';

const QUAD = {} as Quad;
const STORED = {} as StoredTriple;

const part = (missing: number, stale: number): PartState => ({
  expected: 10,
  installed: 10 - missing + stale,
  missing: Array.from({ length: missing }, () => QUAD),
  stale: Array.from({ length: stale }, () => STORED),
});
const CURRENT = part(0, 0);

describe('the verdict of an installation state', () => {
  const cases: readonly (readonly [string, InstallationState, boolean])[] = [
    [
      'assets with nothing missing or stale',
      { profile: 'empty', assets: CURRENT, demoModel: undefined },
      true,
    ],
    [
      'assets with a triple missing',
      { profile: 'empty', assets: part(1, 0), demoModel: undefined },
      false,
    ],
    [
      'assets with a stale triple',
      { profile: 'empty', assets: part(0, 1), demoModel: undefined },
      false,
    ],
    [
      'assets with a triple missing and a stale one',
      { profile: 'empty', assets: part(1, 1), demoModel: undefined },
      false,
    ],
    [
      'assets and a demo model that are current',
      { profile: 'demo', assets: CURRENT, demoModel: CURRENT },
      true,
    ],
    [
      'current assets and a demo model with a triple missing',
      { profile: 'demo', assets: CURRENT, demoModel: part(1, 0) },
      false,
    ],
    [
      'current assets and a demo model with a stale triple',
      { profile: 'demo', assets: CURRENT, demoModel: part(0, 1) },
      false,
    ],
    [
      'assets with a triple missing and a current demo model',
      { profile: 'demo', assets: part(1, 0), demoModel: CURRENT },
      false,
    ],
    [
      'assets with a stale triple and a current demo model',
      { profile: 'demo', assets: part(0, 1), demoModel: CURRENT },
      false,
    ],
    // The profile `empty` over a stored demo model: all of it is stale.
    [
      'current assets and a demo model that the profile does not have',
      { profile: 'empty', assets: CURRENT, demoModel: part(0, 3) },
      false,
    ],
  ];

  it.each(cases)('%s', (_name, state, expected) => {
    expect(isCurrent(state)).toBe(expected);
  });
});

describe('the verdict of what HealthyData holds', { timeout: 30_000 }, () => {
  const EXPECTED = profileTriples('empty');
  const RETIRED_VIEWPOINT = {
    subject: { termType: 'iri', value: 'https://synarch.nl/ns/archimate#Viewpoint-retired' },
    predicate: { termType: 'iri', value: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type' },
    object: { termType: 'iri', value: 'https://synarch.nl/ns/archimate#Viewpoint' },
  } as const;

  function setup() {
    const healthyData = memoryHealthyData([], {
      clients: [{ id: 'webarchi-installer', scopes: ALL_SCOPES }],
    });
    const client = new HealthyDataClient('http://healthydata.test/', {
      fetch: healthyData.fetch,
      clientCertificate: memoryCertificate('webarchi-installer'),
    });
    return { healthyData, client };
  }

  it('is not current for an empty dataset: every triple of the profile is missing', async () => {
    const { client } = setup();
    for (const profile of ['empty', 'demo'] as const) {
      const state = await readInstallationState(client, profile);
      expect(state.assets.missing).toHaveLength(EXPECTED.length);
      expect(state.assets.stale).toHaveLength(0);
      expect(isCurrent(state), profile).toBe(false);
    }
  });

  it('is not current with one triple of the assets missing', async () => {
    const { healthyData, client } = setup();
    // A label: its subject keeps its type, so the triple is found missing.
    const label = EXPECTED.find((quad) => quad.predicate.value.endsWith('rdf-schema#label'));
    healthyData.insert(
      EXPECTED.filter((quad) => quad !== label)
        .map(toTripleInput)
        .map(memoryTriple),
    );
    const state = await readInstallationState(client, 'empty');
    expect(state.assets.missing).toHaveLength(1);
    expect(state.assets.stale).toHaveLength(0);
    expect(isCurrent(state)).toBe(false);
  });

  it('is not current with one stale triple beside the assets', async () => {
    const { healthyData, client } = setup();
    healthyData.insert(EXPECTED.map(toTripleInput).map(memoryTriple));
    healthyData.insert([memoryTriple(RETIRED_VIEWPOINT)]);
    const state = await readInstallationState(client, 'empty');
    expect(state.assets.missing).toHaveLength(0);
    expect(state.assets.stale).toHaveLength(1);
    expect(isCurrent(state)).toBe(false);
  });

  it('is not current for the profile demo when only the assets are installed', async () => {
    const { client } = setup();
    await installProfile(client, 'empty');
    expect(isCurrent(await readInstallationState(client, 'empty'))).toBe(true);
    const state = await readInstallationState(client, 'demo');
    expect(state.assets.missing).toHaveLength(0);
    expect(state.assets.stale).toHaveLength(0);
    expect(state.demoModel?.missing.length).toBeGreaterThan(0);
    expect(isCurrent(state)).toBe(false);
  });

  it('is not current for the profile empty while the demo model is stored', async () => {
    const { client } = setup();
    await installProfile(client, 'demo');
    expect(isCurrent(await readInstallationState(client, 'demo'))).toBe(true);
    const state = await readInstallationState(client, 'empty');
    expect(state.assets.missing).toHaveLength(0);
    expect(state.assets.stale).toHaveLength(0);
    expect(state.demoModel?.stale.length).toBeGreaterThan(0);
    expect(isCurrent(state)).toBe(false);
  });
});
