// What a failure of the storage is to the errors of the domains (issue #315): one decision for the
// reader, the editor, the catalog, the import, the templates, and the model store. Only a failure of
// the storage becomes their `StorageUnavailable`; a defect of the app-api's own code stays what it
// is, so that it answers 500 and no advice to try again (#308). failure-answers.test.ts holds the
// answers of the routes.

import { createModel } from '@webarchi/core';
import { memoryHealthyData } from '@webarchi/healthydata-client/testing';
import { modelToTriples } from '@webarchi/model-rdf';
import { describe, expect, it } from 'vitest';

import {
  createHealthyDataClient,
  HealthyDataError,
  type HealthyDataClient,
} from '../src/healthydata/client.ts';
import { createModelCatalog } from '../src/models/catalog.ts';
import { createModelImporter } from '../src/models/import.ts';
import { ModelStoreError, createModelStore } from '../src/models/model-store.ts';
import { createModelEditor } from '../src/models/operations.ts';
import { createModelReader } from '../src/models/reader.ts';
import { ofStorageFailure } from '../src/models/storage-failure.ts';
import { createTemplateService } from '../src/models/templates.ts';

const BASE_IRI = 'https://synarch.nl/id/';
const unused = () => Promise.reject(new Error('unused'));

/** The domains over a client whose reads and writes all fail with an error. */
function domainsOver(error: Error) {
  const client = createHealthyDataClient({
    baseUrl: new URL('http://healthydata.test'),
    timeoutMs: 1000,
    fetch: memoryHealthyData(
      modelToTriples(createModel('Model'), { baseIri: BASE_IRI, modelId: 'm1' }),
    ).fetch,
  });
  const fail = () => Promise.reject(error);
  const failing: HealthyDataClient = {
    ...client,
    triplesWithPredicate: fail,
    triplesOfSubject: fail,
    subjectGraphsOfType: fail,
    subjectGraphsWith: fail,
    subjectGraphsMatching: fail,
    insertAll: fail,
    dryRun: fail,
    commit: fail,
  };
  const store = createModelStore(failing, {
    writeTimeoutMs: 1000,
    maxBodyBytes: 1024 * 1024,
    tripleBudget: 200_000,
  });
  const common = { client: failing, store, baseIri: BASE_IRI, maxUnpackedBytes: 1024 * 1024 };
  const catalog = createModelCatalog(common);
  const editor = createModelEditor({ ...common, rules: unused, viewpoints: unused });
  const templates = createTemplateService({ ...common, catalog, newTemplateId: () => 't1' });
  const importer = createModelImporter({ ...common, newModelId: () => 'm2' });
  const failures: Readonly<Record<string, () => Promise<unknown>>> = {
    'the reader': () => createModelReader(common).model('m1'),
    'the read of an edit': () =>
      editor.apply(
        'm1',
        { operation: { type: 'setPurpose', purpose: 'x', expected: 'v' } },
        { mayCopyFrom: () => Promise.resolve(false) },
      ),
    'the delete of a model': () => editor.deleteModel('m1'),
    'the list of the models': () => catalog.list(),
    'the export of a model': () => catalog.exportFile('m1'),
    'the templates': () => templates.list(),
    'the download of a template': () => templates.exportFile('t1'),
    'a new model': () => importer.createModel(),
    'a change in the store': () =>
      store.change(() => Promise.resolve({ deleteTripleIds: ['1'], insert: [] })),
  };
  return failures;
}

const DOMAINS = Object.keys(domainsOver(new Error('unused')));

describe.each(DOMAINS)('a failure behind %s', (domain) => {
  const failedWith = async (error: Error): Promise<unknown> => {
    try {
      await domainsOver(error)[domain]?.();
    } catch (failure: unknown) {
      return failure;
    }
    return undefined;
  };

  it('is a failure of the storage when Trilibre failed, with that failure as its cause', async () => {
    const failed = new HealthyDataError('Trilibre GET /triples: timeout');
    const failure = await failedWith(failed);

    expect(failure).toMatchObject({
      code: 'StorageUnavailable',
      message: 'Trilibre GET /triples: timeout',
    });
    expect(failure).not.toBeInstanceOf(HealthyDataError);
    // The log names the call and the read that made it by the stack of the cause (#308).
    expect((failure as Error).cause).toBe(failed);
  });

  it('stays the defect that it is when the code of the app-api failed', async () => {
    const defect = new TypeError('Cannot read properties of undefined');

    expect(await failedWith(defect)).toBe(defect);
  });
});

describe('the parts of a failure that a domain takes over', () => {
  const partsOf = (error: unknown) => {
    let parts: unknown;
    const made = new Error('made');
    const result = ofStorageFailure(error, (failure) => {
      parts = failure;
      return made;
    });
    return { parts, made: result === made };
  };

  it('are the reason, the violations, and the cause of an error of the store', () => {
    const cause = new HealthyDataError('refused');
    const violations = [{ message: 'Less than 1 values' }];
    const error = new ModelStoreError(
      'ValidationFailed',
      'The change does not conform',
      violations,
      {
        cause,
      },
    );

    expect(partsOf(error)).toEqual({
      parts: {
        code: 'ValidationFailed',
        message: 'The change does not conform',
        violations,
        cause,
      },
      made: true,
    });
  });

  it("are a failed read, its message, and the error itself of the client's error", () => {
    const error = new HealthyDataError('Trilibre GET /triples: timeout');

    expect(partsOf(error)).toEqual({
      parts: {
        code: 'StorageUnavailable',
        message: 'Trilibre GET /triples: timeout',
        violations: [],
        cause: error,
      },
      made: true,
    });
  });

  it('are none of an error that is no failure of the storage', () => {
    expect(partsOf(new RangeError('x'))).toEqual({ parts: undefined, made: false });
  });
});
