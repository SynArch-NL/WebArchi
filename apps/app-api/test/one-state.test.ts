// The check that a read of several calls saw one state of a model (ADR-0011, ADR-0014), which the
// read models and the read of a whole model share (issue #315). read-check.test.ts holds the calls
// of both; here is what becomes of a read that fails: one that may have seen half of a write is
// repeated, and a failure of the storage ends the read at once.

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
    let runs = 0;
    const read = await readOneState(
      own(1),
      () => Promise.resolve(own(1).reverse()),
      () => {
        runs++;
        return Promise.resolve('answer');
      },
    );

    expect(read).toEqual({
      value: 'answer',
      from: own(1),
      own: own(1).reverse(),
      settled: true,
    });
    // Another order is no write: the read is not repeated for it.
    expect(runs).toBe(1);
  });

  it('runs again after a write, and says that it did not settle when writes keep coming', async () => {
    let state = 1;
    let runs = 0;
    const run = () => Promise.resolve(++runs);

    const once = await readOneState(own(1), () => Promise.resolve(own(2)), run);
    expect(once).toMatchObject({ value: 2, from: own(2), settled: true });

    runs = 0;
    const never = await readOneState(own(1), () => Promise.resolve(own(++state)), run);
    // The answer is of the state that its last run began from, or of a later one.
    expect(never).toMatchObject({
      value: READ_ATTEMPTS,
      from: own(READ_ATTEMPTS),
      own: own(READ_ATTEMPTS + 1),
      settled: false,
    });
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

  it('throws a failure of the storage as it is, without asking the storage again', async () => {
    const failure = new HealthyDataError('Trilibre POST /triples/subjects/search: timeout');
    let runs = 0;
    let checks = 0;

    const read = readOneState(
      own(1),
      () => {
        checks++;
        return Promise.reject(new HealthyDataError('Trilibre GET /triples: timeout'));
      },
      () => {
        runs++;
        return Promise.reject(failure);
      },
    );

    await expect(read).rejects.toBe(failure);
    expect({ runs, checks }).toEqual({ runs: 1, checks: 0 });
  });
});

describe('the read of a whole model, for the export and the validation', () => {
  /** A store whose first search fails, after a write when `written` says so, with its calls. */
  function failingOnce(written: boolean) {
    const healthyData = memoryHealthyData(
      modelToTriples(createModel('Model'), { baseIri: BASE_IRI, modelId: 'm1' }),
    );
    const client = createHealthyDataClient({
      baseUrl: new URL('http://healthydata.test'),
      timeoutMs: 1000,
      fetch: healthyData.fetch,
    });
    const failure = new HealthyDataError('the search failed');
    let searches = 0;
    let ownReads = 0;
    const store = createModelStore(
      {
        ...client,
        triplesOfSubject: (subject) => {
          ownReads++;
          return client.triplesOfSubject(subject);
        },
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
          return Promise.reject(failure);
        },
      },
      { writeTimeoutMs: 1000, maxBodyBytes: 1024 * 1024, tripleBudget: 200_000 },
    );
    return { store, failure, calls: () => ({ ownReads, searches }) };
  }

  it.each([
    ['no write came in between', false],
    ['a write came in between', true],
  ])(
    'fails at once with the storage, whose failure is the cause, when %s',
    async (_what, written) => {
      const { store, failure, calls } = failingOnce(written);

      await expect(store.read(MODEL)).rejects.toMatchObject({
        name: 'ModelStoreError',
        code: 'StorageUnavailable',
        message: 'the search failed',
        cause: failure,
      });
      expect(calls()).toEqual({ ownReads: 1, searches: 1 });
    },
  );
});
