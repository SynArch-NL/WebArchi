// The storage of models (ADR-0007): a model written and read back through the client is the same
// model, and every failure of HealthyData gets a reason code.

import { readFileSync } from 'node:fs';

import { imagePathsOf, loadArchimateFile } from '@webarchi/archimate-io';
import { ARCHI_MODEL_VERSION, compareModels } from '@webarchi/core';
import {
  literal,
  modelIri,
  modelToTriples,
  triplesToModel,
  type RdfTriple,
} from '@webarchi/model-rdf';
import { ClientCredential } from '@webarchi/healthydata-client';
import { describe, expect, it, vi } from 'vitest';

import {
  HealthyDataError,
  createHealthyDataClient,
  type HealthyDataClient,
  type TripleInput,
} from '../src/healthydata/client.ts';
import {
  CHANGE_ATTEMPTS,
  ModelStoreError,
  createModelStore,
  toTripleInput,
  type ModelStoreErrorCode,
} from '../src/models/model-store.ts';
import { FAKE_CAPABILITIES, fakeHealthyData } from './fake-healthydata.ts';
import {
  memoryHealthyData,
  type MemoryClient,
  type MemoryHealthyData,
} from './memory-healthydata.ts';

const BASE = 'https://synarch.nl/id/';
const OPTIONS = { writeTimeoutMs: 1000, maxBodyBytes: 64 * 1024 * 1024, tripleBudget: 120_000 };
const PROV_GENERATED = 'http://www.w3.org/ns/prov#generatedAtTime';
const XSD_DATE_TIME = 'http://www.w3.org/2001/XMLSchema#dateTime';

const MODELS: readonly (readonly [string, URL])[] = [
  [
    'Archisurance',
    new URL(
      '../../../archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
      import.meta.url,
    ),
  ],
  [
    'kitchen sink',
    new URL(
      '../../../packages/archimate-io/test/fixtures/kitchen-sink/kitchen-sink.saved.archimate',
      import.meta.url,
    ),
  ],
];

function load(url: URL) {
  const file = loadArchimateFile(new Uint8Array(readFileSync(url)));
  const images = new Map(
    imagePathsOf(file.model).flatMap((path) => {
      const bytes = file.images.get(path);
      return bytes === undefined ? [] : [[path, bytes] as const];
    }),
  );
  return { model: file.model, images };
}

async function codeOf(run: () => Promise<unknown>): Promise<ModelStoreErrorCode | undefined> {
  try {
    await run();
  } catch (error: unknown) {
    if (error instanceof ModelStoreError) {
      return error.code;
    }
    throw error;
  }
  return undefined;
}

/** A client whose writes fail with the given error. */
function failingClient(error: Error): HealthyDataClient {
  return { ...fakeHealthyData(), insertAll: () => Promise.reject(error) };
}

describe('the model store', () => {
  it.each(MODELS)('writes %s and reads it back as the same model', async (_, url) => {
    const { model, images } = load(url);
    const iri = modelIri(BASE, 'm1');
    const triples = modelToTriples(model, { baseIri: BASE, modelId: 'm1', images });
    const healthyData = fakeHealthyData();
    const store = createModelStore(healthyData, OPTIONS);

    await store.write(triples);
    expect(healthyData.stored()).toHaveLength(triples.length);
    const read = await store.read(iri);
    expect(read).toHaveLength(triples.length);
    const stored = triplesToModel(read, iri);
    expect(compareModels({ ...model, version: ARCHI_MODEL_VERSION }, stored.model)).toEqual([]);
    expect([...stored.images.keys()]).toEqual([...images.keys()].sort());
  });

  it('reads only the predicates of the mapping, unless told how to read others', async () => {
    const iri = modelIri(BASE, 'm1');
    const healthyData = fakeHealthyData();
    const store = createModelStore(healthyData, OPTIONS);
    await store.write([
      {
        subject: iri,
        predicate: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type',
        object: { termType: 'iri', value: 'https://synarch.nl/ns/modelling#Model' },
      },
      {
        subject: iri,
        predicate: PROV_GENERATED,
        object: literal('2026-10-09T10:00:00Z', XSD_DATE_TIME),
      },
    ]);
    expect((await store.read(iri)).map((triple) => triple.predicate)).toEqual([
      'http://www.w3.org/1999/02/22-rdf-syntax-ns#type',
    ]);
    const withProvenance = await store.read(iri, (predicate, raw) =>
      predicate === PROV_GENERATED ? literal(raw, XSD_DATE_TIME) : undefined,
    );
    expect(withProvenance.map((triple) => triple.predicate)).toContain(PROV_GENERATED);
    expect(await store.read(modelIri(BASE, 'unknown'))).toEqual([]);
  });

  it('writes XML Schema datatypes as tokens, other datatypes as IRIs', () => {
    const triple = (object: RdfTriple['object']): TripleInput =>
      toTripleInput({
        subject: 'https://example.org/s',
        predicate: 'https://example.org/p',
        object,
      });
    expect(triple(literal('1', 'http://www.w3.org/2001/XMLSchema#int')).object).toEqual({
      termType: 'literal',
      value: '1',
      datatype: 'xsd:int',
    });
    expect(triple(literal('x', 'https://example.org/datatype')).object).toEqual({
      termType: 'literal',
      value: 'x',
      datatype: '<https://example.org/datatype>',
    });
    expect(triple({ termType: 'iri', value: 'https://example.org/o' }).object).toEqual({
      termType: 'iri',
      value: 'https://example.org/o',
    });
  });
});

describe('the reasons why a model is not stored', () => {
  const triples: RdfTriple[] = [
    {
      subject: modelIri(BASE, 'm1'),
      predicate: 'https://synarch.nl/ns/modelling#archiId',
      object: literal('m1', 'http://www.w3.org/2001/XMLSchema#string'),
    },
  ];

  it('refuses a model with more triples than the dataset may hold, without writing', async () => {
    const healthyData = fakeHealthyData([], undefined, { ...FAKE_CAPABILITIES, maxDataTriples: 0 });
    const store = createModelStore(healthyData, OPTIONS);
    expect(await codeOf(() => store.write(triples))).toBe('ModelAboveCapacity');
    expect(healthyData.stored()).toEqual([]);
  });

  it('refuses a model above the capacity budget although HealthyData allows more', async () => {
    const healthyData = fakeHealthyData();
    const store = createModelStore(healthyData, { ...OPTIONS, tripleBudget: triples.length - 1 });
    const error = await store.write(triples).catch((failure: unknown) => failure);
    expect(error).toMatchObject({
      code: 'ModelAboveCapacity',
      message: `The model has ${String(triples.length)} triples; a dataset holds at most ${String(triples.length - 1)} in all`,
    });
    expect(healthyData.stored()).toEqual([]);

    await createModelStore(healthyData, { ...OPTIONS, tripleBudget: triples.length }).write(
      triples,
    );
    expect(healthyData.stored()).toHaveLength(triples.length);
  });

  it.each([
    [new HealthyDataError('too large', { status: 413 }), 'RequestTooLarge'],
    [
      new HealthyDataError('refused', {
        status: 400,
        detail: 'SHACL validation failed',
        violations: [
          {
            code: 'MinCountViolation',
            sourceShape: 'https://synarch.nl/ns/shapes#Identifier-archiId',
          },
        ],
      }),
      'ValidationFailed',
    ],
    [new HealthyDataError('full', { status: 503, code: 'ValidationResourceLimit' }), 'DatasetFull'],
    [new HealthyDataError('slow', { status: 503, code: 'ValidationTimeout' }), 'ValidationTimeout'],
    [
      new HealthyDataError('worker', { status: 503, code: 'ValidationEngineFailure' }),
      'StorageUnavailable',
    ],
    [
      new HealthyDataError('bad input', { status: 400, detail: 'object.value must be a string' }),
      'StorageRejected',
    ],
    [new HealthyDataError('HealthyData triples/batch: timeout'), 'StorageUnavailable'],
    // A refused credential or scope stops the write (ADR-0014, ADR-0015).
    [new HealthyDataError('no credential', { status: 401 }), 'WritesDisabled'],
    [new HealthyDataError('triples:write scope required', { status: 403 }), 'WritesDisabled'],
  ] as const)('maps %s to %s', async (error, code) => {
    const store = createModelStore(failingClient(error), OPTIONS);
    expect(await codeOf(() => store.write(triples))).toBe(code);
  });

  it('keeps the SHACL violations of a refused model', async () => {
    const violation = {
      code: 'MinCountViolation',
      sourceShape: 'https://synarch.nl/ns/shapes#Identifier-archiId',
    };
    const store = createModelStore(
      failingClient(
        new HealthyDataError('refused', {
          status: 400,
          detail: 'SHACL validation failed',
          violations: [violation],
        }),
      ),
      OPTIONS,
    );
    await expect(store.write(triples)).rejects.toMatchObject({ violations: [violation] });
  });
});

describe('changing a model (ADR-0014)', () => {
  const S = 'https://example.org/s';
  const NAME = 'http://www.w3.org/2000/01/rdf-schema#label';
  const XSD_STRING = 'http://www.w3.org/2001/XMLSchema#string';
  const named = (value: string): RdfTriple => ({
    subject: S,
    predicate: NAME,
    object: { termType: 'literal', value, datatype: XSD_STRING },
  });
  const storeOver = (memory: MemoryHealthyData, mutationToken: string | null = 'token') =>
    createModelStore(
      createHealthyDataClient({
        baseUrl: new URL('http://healthydata.test:3000'),
        timeoutMs: 1000,
        fetch: memory.fetch,
        ...(mutationToken === null ? {} : { mutationToken }),
      }),
      OPTIONS,
    );
  /** Renames S to the value, from the name stored when the change is built. */
  const rename = (memory: MemoryHealthyData, value: string) => () =>
    Promise.resolve({
      deleteTripleIds: memory
        .stored()
        .filter((item) => item.triple.subject === S)
        .map((item) => item.id),
      insert: [toTripleInput(named(value))],
    });

  it('writes a change after its dry run', async () => {
    const memory = memoryHealthyData([named('old')], { mutationToken: 'token' });
    expect(await storeOver(memory).change(rename(memory, 'new'))).toEqual({
      deletedCount: 1,
      insertedCount: 1,
    });
    expect(memory.stored().map((item) => item.triple)).toEqual([named('new')]);
  });

  it('builds a change again and retries it when another write touched it in between', async () => {
    let collisions = 1;
    const memory: MemoryHealthyData = memoryHealthyData([named('old')], {
      mutationToken: 'token',
      afterDryRun: () => {
        if (collisions-- > 0) {
          memory.insert([named('concurrent')]);
        }
      },
    });
    const attempts: number[] = [];
    const build = rename(memory, 'new');
    await storeOver(memory).change((attempt) => {
      attempts.push(attempt);
      return build();
    });
    expect(attempts).toEqual([1, 2]);
    expect(memory.stored().map((item) => item.triple)).toEqual([named('new')]);
  });

  it(`gives up with ConflictingChange after ${String(CHANGE_ATTEMPTS)} collisions`, async () => {
    let writes = 0;
    const memory: MemoryHealthyData = memoryHealthyData([named('old')], {
      mutationToken: 'token',
      afterDryRun: () => {
        memory.insert([named(`concurrent ${String(++writes)}`)]);
      },
    });
    const build = vi.fn(rename(memory, 'new'));
    await expect(storeOver(memory).change(build)).rejects.toMatchObject({
      name: 'ModelStoreError',
      code: 'ConflictingChange',
    });
    expect(build).toHaveBeenCalledTimes(CHANGE_ATTEMPTS);
  });

  it('refuses a change that breaks the shapes, with the violations, without writing', async () => {
    const violation = { message: 'Less than 1 values', focusNode: S };
    const memory = memoryHealthyData([named('old')], {
      mutationToken: 'token',
      validate: () => [violation],
    });
    await expect(storeOver(memory).change(rename(memory, 'new'))).rejects.toMatchObject({
      code: 'ValidationFailed',
      violations: [violation],
    });
    expect(memory.stored().map((item) => item.triple)).toEqual([named('old')]);
  });

  it('checks a change without writing it', async () => {
    const memory = memoryHealthyData([named('old')], {
      mutationToken: 'token',
      validate: (triples) => (triples.length === 0 ? [{ message: 'empty' }] : []),
    });
    const store = storeOver(memory);
    expect(await store.check({ deleteTripleIds: ['1'], insert: [] })).toEqual({
      valid: false,
      violations: [{ message: 'empty' }],
    });
    expect(await store.check(await rename(memory, 'new')())).toEqual({
      valid: true,
      violations: [],
    });
    expect(memory.stored().map((item) => item.triple)).toEqual([named('old')]);
  });

  it.each([
    ['without a mutation token', null],
    ['with a token that HealthyData refuses', 'other'],
  ])('answers WritesDisabled %s', async (_case, token) => {
    const memory = memoryHealthyData([named('old')], { mutationToken: 'token' });
    await expect(storeOver(memory, token).change(rename(memory, 'new'))).rejects.toMatchObject({
      code: 'WritesDisabled',
    });
  });

  describe('with client credentials (ADR-0015)', () => {
    const WRITER: MemoryClient = {
      id: 'writer',
      secret: 'writer-secret',
      scopes: ['triples:read', 'triples:write', 'validation:read'],
    };
    const storeWith = (memory: MemoryHealthyData, credential?: ClientCredential) =>
      createModelStore(
        createHealthyDataClient({
          baseUrl: new URL('http://healthydata.test:3000'),
          timeoutMs: 1000,
          fetch: memory.fetch,
          mutationToken: 'token',
          ...(credential === undefined ? {} : { credential }),
        }),
        OPTIONS,
      );

    it('answers WritesDisabled for a change without the credential, and writes nothing', async () => {
      const memory = memoryHealthyData([named('old')], {
        mutationToken: 'token',
        clients: [WRITER],
      });
      const failure = await storeWith(memory)
        .change(rename(memory, 'new'))
        .catch((error: unknown) => error);
      expect(failure).toMatchObject({ code: 'WritesDisabled' });
      expect((failure as Error).message).toContain('HTTP 401');
      expect(memory.stored().map((item) => item.triple)).toEqual([named('old')]);
    });

    it('answers WritesDisabled naming the scope that the credential lacks', async () => {
      const memory = memoryHealthyData([named('old')], {
        mutationToken: 'token',
        clients: [WRITER],
      });
      const store = storeWith(memory, new ClientCredential(WRITER.id, WRITER.secret));
      await expect(store.change(rename(memory, 'new'))).rejects.toMatchObject({
        code: 'WritesDisabled',
        message:
          'HealthyData POST /triples/transaction answered HTTP 403: triples:transaction scope required',
      });
      expect(memory.stored().map((item) => item.triple)).toEqual([named('old')]);
    });

    it('answers StorageUnavailable, not WritesDisabled, when a read is refused', async () => {
      const memory = memoryHealthyData([named('old')], { clients: [WRITER] });
      const failure = await storeWith(memory, new ClientCredential(WRITER.id, 'wrong'))
        .read(S)
        .catch((error: unknown) => error);
      expect(failure).toMatchObject({ code: 'StorageUnavailable' });
      expect((failure as Error).message).toBe(
        'HealthyData GET /triples answered HTTP 401: Unauthorized (the client credential is missing or not accepted)',
      );
    });
  });
});
