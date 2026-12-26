// The check that a read of several calls saw one state of a model (ADR-0011, ADR-0014), which the
// read models and the read of a whole model share (issue #315). read-check.test.ts holds the calls
// of both; here is what the read of a whole model took over from the read models: a read that fails
// after a write came in between is repeated too.

import { createModel, RDF_TERMS } from '@webarchi/core';
import { memoryHealthyData } from '@webarchi/healthydata-client/testing';
import { XSD_STRING, literal, modelIri, modelToTriples } from '@webarchi/model-rdf';
import { describe, expect, it } from 'vitest';

import {
  createHealthyDataClient,
  HealthyDataError,
  type StoredTriple,
} from '../src/healthydata/client.ts';
import { createModelStore } from '../src/models/model-store.ts';
import { READ_ATTEMPTS, readOneState } from '../src/models/one-state.ts';

const BASE_IRI = 'https://synarch.nl/id/';
const MODEL = modelIri(BASE_IRI, 'm1');

/** The model's own triples in a state: a last change with an ID of its own. */
const own = (state: number): StoredTriple[] => [
  { id: 'type', subject: MODEL, predicate: RDF_TERMS.type, object: RDF_TERMS.modelClass },
  {
    id: `change-${String(state)}`,
    subject: MODEL,
    predicate: RDF_TERMS.lastOperation,
    object: 'rename',
  },
];

describe('the read of one state', () => {
  it('answers with the own triples it settled on, in whatever order they came', async () => {
    const read = await readOneState(
      own(1),
      () => Promise.resolve(own(1).reverse()),
      () => Promise.resolve('answer'),
    );

    expect(read).toEqual({ value: 'answer', own: own(1).reverse(), settled: true });
  });

  it('runs again after a write, and says that it did not settle when writes keep coming', async () => {
    let state = 1;
    let runs = 0;
    const run = () => Promise.resolve(++runs);

    const once = await readOneState(own(1), () => Promise.resolve(own(2)), run);
    expect(once).toMatchObject({ value: 2, settled: true });

    runs = 0;
    const never = await readOneState(own(1), () => Promise.resolve(own(++state)), run);
    expect(never).toMatchObject({ value: READ_ATTEMPTS, settled: false });
    expect(runs).toBe(READ_ATTEMPTS);
  });

  it('throws the failure of a read that no write came in between, and not that of one it did', async () => {
    let runs = 0;
    const failing = () =>
      ++runs === 1 ? Promise.reject(new Error('half a model')) : Promise.resolve('whole');

    await expect(readOneState(own(1), () => Promise.resolve(own(1)), failing)).rejects.toThrow(
      'half a model',
    );
    runs = 0;
    const { value } = await readOneState(own(1), () => Promise.resolve(own(2)), failing);
    expect(value).toBe('whole');
  });
});

describe('the read of a whole model, for the export and the validation', () => {
  /** A store whose first search fails, after a write when `written` says so. */
  function failingOnce(written: boolean) {
    const healthyData = memoryHealthyData(
      modelToTriples(createModel('Model'), { baseIri: BASE_IRI, modelId: 'm1' }),
    );
    const client = createHealthyDataClient({
      baseUrl: new URL('http://healthydata.test'),
      timeoutMs: 1000,
      fetch: healthyData.fetch,
    });
    let searches = 0;
    const store = createModelStore(
      {
        ...client,
        subjectGraphsWith: (predicate, object) => {
          if (++searches > 1) {
            return client.subjectGraphsWith(predicate, object);
          }
          if (written) {
            healthyData.insert([
              {
                subject: MODEL,
                predicate: RDF_TERMS.lastOperation,
                object: literal('rename', XSD_STRING),
              },
            ]);
          }
          return Promise.reject(new HealthyDataError('the search failed'));
        },
      },
      { writeTimeoutMs: 1000, maxBodyBytes: 1024 * 1024, tripleBudget: 200_000 },
    );
    return { store, searches: () => searches };
  }

  it('is repeated when it failed after a write came in between, as the read models are', async () => {
    const { store, searches } = failingOnce(true);

    const triples = await store.read(MODEL);

    expect(searches()).toBe(2);
    expect(triples.some(({ subject }) => subject === MODEL)).toBe(true);
    expect(triples.some(({ subject }) => subject !== MODEL)).toBe(true);
  });

  it('fails with the storage when no write did', async () => {
    const { store, searches } = failingOnce(false);

    await expect(store.read(MODEL)).rejects.toMatchObject({
      name: 'ModelStoreError',
      code: 'StorageUnavailable',
      message: 'the search failed',
    });
    expect(searches()).toBe(1);
  });
});
