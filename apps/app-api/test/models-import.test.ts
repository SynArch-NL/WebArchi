// POST /api/models/import (ADR-0007): an .archimate file becomes a stored model with its
// provenance, and every refusal answers with a reason code in the error shape of the app-api.

import { readFileSync } from 'node:fs';

import { loadArchimateFile, serializeArchimateXml } from '@webarchi/archimate-io';
import {
  ARCHI_MODEL_VERSION,
  compareModels,
  createModel,
  createObject,
  type ArchimateModel,
} from '@webarchi/core';
import { modelIri, triplesToModel } from '@webarchi/model-rdf';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import { buildApp } from '../src/app.ts';
import { HealthyDataError, type HealthyDataClient } from '../src/healthydata/client.ts';
import { createMetamodelService } from '../src/metamodel/service.ts';
import { PROVENANCE, createModelImporter, localActorIri } from '../src/models/import.ts';
import { createModelStore } from '../src/models/model-store.ts';
import { fakeHealthyData } from './fake-healthydata.ts';

const BASE = 'https://synarch.nl/id/';
const NOW = '2026-10-09T10:00:00.000Z';
const IMPORT_MAX_BYTES = 2 * 1024 * 1024;
const ARCHI_TESTS = new URL('../../../archi-master/tests/', import.meta.url);
const FIXTURES = new URL('../../../packages/archimate-io/test/fixtures/', import.meta.url);
const ARCHISURANCE = new URL(
  'com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  ARCHI_TESTS,
);
const ZIPPED = new URL(
  'com.archimatetool.editor.tests/testdata/models/model_zipped.archimate',
  ARCHI_TESTS,
);
const EDGE_CASES = new URL('archi-5.5/edge-cases.archimate', FIXTURES);

const healthyData = fakeHealthyData();
/** A failure that the next writes meet, set by a test. */
let writeFailure: Error | undefined;
const client: HealthyDataClient = {
  ...healthyData,
  insertAll: (items, options) =>
    writeFailure === undefined
      ? healthyData.insertAll(items, options)
      : Promise.reject(writeFailure),
};
const store = createModelStore(client, {
  writeTimeoutMs: 1000,
  maxBodyBytes: 64 * 1024 * 1024,
});
let modelIds = 0;

// One Fastify instance per file (docs/testing.md).
let app: AppInstance | undefined;

function appUnderTest(): AppInstance {
  if (app === undefined) {
    throw new Error('The app was not built; see the beforeAll failure.');
  }
  return app;
}

beforeAll(async () => {
  app = await buildApp({
    config: { logLevel: 'silent', revision: 'test-revision', importMaxBytes: IMPORT_MAX_BYTES },
    healthyData: client,
    metamodel: createMetamodelService(() => Promise.reject(new Error('unused'))),
    models: createModelImporter({
      store,
      baseIri: BASE,
      newModelId: () => `m${String(++modelIds)}`,
      now: () => new Date(NOW),
    }),
  });
  await app.ready();
}, 30_000);

afterAll(async () => {
  await app?.close();
});

function postFile(body: Uint8Array | string, query = '', contentType = 'application/octet-stream') {
  return appUnderTest().inject({
    method: 'POST',
    url: `/api/models/import${query}`,
    headers: { 'content-type': contentType },
    payload: typeof body === 'string' ? body : Buffer.from(body),
  });
}

function storedObjects(subject: string, predicate: string): string[] {
  return healthyData
    .stored()
    .filter((triple) => triple.subject === subject && triple.predicate === predicate)
    .map((triple) => triple.object);
}

describe('POST /api/models/import', () => {
  it('stores a model with its provenance and answers with its ID and counts', async () => {
    const bytes = new Uint8Array(readFileSync(ARCHISURANCE));
    const response = await postFile(bytes, '?fileName=Archisurance.archimate');

    expect(response.statusCode).toBe(201);
    const body = response.json<{
      id: string;
      iri: string;
      counts: Record<string, number>;
      [key: string]: unknown;
    }>();
    expect(response.headers.location).toBe(`/api/models/${body.id}`);
    expect(body).toMatchObject({
      iri: modelIri(BASE, body.id),
      name: 'Archisurance',
      source: 'Archisurance.archimate',
      importedAt: NOW,
      warnings: [],
      compatibilityHandlers: [],
    });
    expect((body.counts.elements ?? 0) + (body.counts.relationships ?? 0)).toBe(296);
    expect(body.counts).toMatchObject({ views: 17, images: 0, triples: 7_082 + 3 });

    // The provenance of the model (ADR-0007).
    expect(storedObjects(body.iri, PROVENANCE.attributedTo)).toEqual([localActorIri(BASE)]);
    expect(storedObjects(body.iri, PROVENANCE.generatedAt)).toEqual([NOW]);
    expect(storedObjects(body.iri, PROVENANCE.source)).toEqual(['Archisurance.archimate']);

    // The stored model is the model of the file.
    const stored = triplesToModel(await store.read(body.iri), body.iri);
    const loaded = loadArchimateFile(bytes).model;
    expect(compareModels({ ...loaded, version: ARCHI_MODEL_VERSION }, stored.model)).toEqual([]);
  });

  it('stores the images that an archive uses, and gives every import a new ID', async () => {
    const first = await postFile(new Uint8Array(readFileSync(ZIPPED)));
    const second = await postFile(new Uint8Array(readFileSync(ZIPPED)));

    expect(first.statusCode).toBe(201);
    expect(first.json<{ counts: { images: number } }>().counts.images).toBe(2);
    expect(first.json<{ source?: string }>().source).toBeUndefined();
    expect(second.json<{ id: string }>().id).not.toBe(first.json<{ id: string }>().id);
  });
});

describe('refused imports', () => {
  function errorOf(response: Awaited<ReturnType<typeof postFile>>) {
    return response.json<{
      statusCode: number;
      code: string;
      message: string;
      method: string;
      path: string;
      timestamp: string;
      issues?: { code: string; message: string }[];
      violations?: { code?: string }[];
    }>();
  }

  it('refuses a file that is no model, with the problems found and nothing stored', async () => {
    const before = healthyData.stored().length;
    const response = await postFile('this is no model');

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)).toMatchObject({
      statusCode: 400,
      code: 'InvalidFile',
      method: 'POST',
      path: '/api/models/import',
    });
    expect(errorOf(response).issues?.length).toBeGreaterThan(0);
    expect(healthyData.stored()).toHaveLength(before);
  });

  it('refuses an empty request', async () => {
    const response = await postFile(new Uint8Array());
    expect(response.statusCode).toBe(400);
    expect(errorOf(response).code).toBe('InvalidFile');
  });

  it("refuses a model with problems of Archi's model checker, with its report", async () => {
    const response = await postFile(new Uint8Array(readFileSync(EDGE_CASES)));

    expect(response.statusCode).toBe(400);
    expect(errorOf(response).code).toBe('ModelCheckFailed');
    expect(errorOf(response).issues?.length).toBeGreaterThan(0);
  });

  it('refuses a model with a value that storage cannot hold', async () => {
    const model: ArchimateModel = createModel('Odd junction');
    const junction = createObject('Junction', { type: 'xor' });
    const withJunction: ArchimateModel = {
      ...model,
      folders: model.folders.map((folder) =>
        folder.type === 'other' ? { ...folder, elements: [junction] } : folder,
      ),
    };
    const response = await postFile(serializeArchimateXml(withJunction));

    expect(response.statusCode).toBe(400);
    expect(errorOf(response).code).toBe('UnknownValue');
  });

  it('refuses a request of another media type or above the size limit', async () => {
    const json = await postFile('{}', '', 'application/json');
    expect(json.statusCode).toBe(415);
    expect(errorOf(json)).toMatchObject({ statusCode: 415, code: 'UnsupportedMediaType' });

    const large = await postFile(new Uint8Array(IMPORT_MAX_BYTES + 1));
    expect(large.statusCode).toBe(413);
    expect(errorOf(large)).toMatchObject({ statusCode: 413, code: 'RequestBodyTooLarge' });

    const longName = await postFile(new Uint8Array([1]), `?fileName=${'a'.repeat(256)}`);
    expect(longName.statusCode).toBe(400);
    expect(errorOf(longName).code).toBe('InvalidRequest');
  });

  it.each([
    [
      new HealthyDataError('full', { status: 503, code: 'ValidationResourceLimit' }),
      507,
      'DatasetFull',
    ],
    [
      new HealthyDataError('slow', { status: 503, code: 'ValidationTimeout' }),
      503,
      'ValidationTimeout',
    ],
    [new HealthyDataError('HealthyData triples/batch: timeout'), 503, 'StorageUnavailable'],
    [new HealthyDataError('too large', { status: 413 }), 413, 'RequestTooLarge'],
  ] as const)('answers a failed write %s with %i %s', async (failure, status, code) => {
    writeFailure = failure;
    try {
      const response = await postFile(new Uint8Array(readFileSync(ARCHISURANCE)));
      expect(response.statusCode).toBe(status);
      expect(errorOf(response).code).toBe(code);
    } finally {
      writeFailure = undefined;
    }
  });

  it("passes on HealthyData's SHACL violations", async () => {
    writeFailure = new HealthyDataError('refused', {
      status: 400,
      detail: 'SHACL validation failed',
      violations: [{ code: 'MinCountViolation', focusNode: 'https://synarch.nl/id/model/m9' }],
    });
    try {
      const response = await postFile(new Uint8Array(readFileSync(ARCHISURANCE)));
      expect(response.statusCode).toBe(400);
      expect(errorOf(response)).toMatchObject({
        code: 'ValidationFailed',
        violations: [{ code: 'MinCountViolation' }],
      });
    } finally {
      writeFailure = undefined;
    }
  });

  it('answers an unknown route in the same error shape', async () => {
    const response = await appUnderTest().inject({ method: 'GET', url: '/api/unknown' });
    expect(response.statusCode).toBe(404);
    expect(errorOf(response)).toMatchObject({ statusCode: 404, code: 'NotFound' });
  });
});
