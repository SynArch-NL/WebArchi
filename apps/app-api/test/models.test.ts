// The model routes (ADR-0007): an .archimate file becomes a stored model with its provenance,
// stored models are listed and exported as Archi saves them, and every refusal answers with a
// reason code in the error shape of the app-api.

import { readFileSync } from 'node:fs';

import {
  MAX_OBJECT_DEPTH,
  MAX_XML_DEPTH,
  isZip,
  loadArchimateFile,
  objectTooDeepMessage,
  serializeArchimateXml,
} from '@webarchi/archimate-io';
import {
  ARCHI_MODEL_VERSION,
  DEFAULT_APPEARANCE_DEFAULTS,
  DEFAULT_ARM_SETTINGS,
  compareModels,
  createModel,
  createObject,
  type ArchimateModel,
} from '@webarchi/core';
import { PROVENANCE, modelIri, templateToTriples, triplesToModel } from '@webarchi/model-rdf';
import { nestedFoldersModel, nestedFoldersXml } from '@webarchi/core/testing';
import { strToU8, zipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import { buildApp } from '../src/app.ts';
import { HealthyDataError, type HealthyDataClient } from '../src/healthydata/client.ts';
import { createMetamodelService } from '../src/metamodel/service.ts';
import { createModelCatalog } from '../src/models/catalog.ts';
import { systemActor } from '../src/models/actor.ts';
import { createModelImporter } from '../src/models/import.ts';
import { createModelStore } from '../src/models/model-store.ts';
import { createModelReader } from '../src/models/reader.ts';
import { createTemplateService } from '../src/models/templates.ts';
import { attachment } from '../src/routes/models.ts';
import { memoryClient } from './memory-client.ts';
import { withDeclaredSize } from './forged-archive.ts';
import { UNUSED_EDITOR } from './unused-editor.ts';

const BASE = 'https://synarch.nl/id/';
const NOW = '2026-10-09T10:00:00.000Z';
/**
 * The limit on a file, and on what an archive unpacks to: above the 4.6 MB of the hundred thousand
 * nested folders of #290, which are read as an archive of some kilobytes.
 */
const IMPORT_MAX_BYTES = 8 * 1024 * 1024;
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

const healthyData = memoryClient();
/** A failure that the next writes meet, set by a test. */
let writeFailure: Error | undefined;
let writes = 0;
const client: HealthyDataClient = {
  ...healthyData,
  insertAll: (items, options) => {
    writes++;
    return writeFailure === undefined
      ? healthyData.insertAll(items, options)
      : Promise.reject(writeFailure);
  },
};
const store = createModelStore(client, {
  writeTimeoutMs: 1000,
  maxBodyBytes: 64 * 1024 * 1024,
  tripleBudget: 120_000,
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

const catalog = createModelCatalog({ client, store, baseIri: BASE });

beforeAll(async () => {
  app = await buildApp({
    config: { logLevel: 'silent', revision: 'test-revision', importMaxBytes: IMPORT_MAX_BYTES },
    healthyData: client,
    metamodel: createMetamodelService(() => Promise.reject(new Error('unused'))),
    models: createModelImporter({
      store,
      baseIri: BASE,
      newModelId: () => `m${String(++modelIds)}`,
      maxUnpackedBytes: IMPORT_MAX_BYTES,
      now: () => new Date(NOW),
    }),
    catalog,
    reader: createModelReader({ client, baseIri: BASE }),
    editor: UNUSED_EDITOR,
    templates: createTemplateService({
      client,
      store,
      catalog,
      baseIri: BASE,
      newTemplateId: () => `t${String(++modelIds)}`,
      maxUnpackedBytes: IMPORT_MAX_BYTES,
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
    // Outside a session the system actor imports (ADR-0016).
    expect(storedObjects(body.iri, PROVENANCE.attributedTo)).toEqual([systemActor(BASE)]);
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
      model?: string;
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

  it('refuses a model file that nests deeper than the readers take, also as a small archive (#290)', async () => {
    const before = healthyData.stored().length;
    // The limit is WebArchi's own, so the answer does not say that Archi cannot open the file.
    const message = 'The file nests its elements deeper than 256 levels.';
    const refusal = {
      statusCode: 400,
      code: 'InvalidFile',
      message,
      issues: [{ code: 'NestingTooDeep', message }],
    };
    // One level beyond the limit.
    const plain = await postFile(serializeArchimateXml(nestedFoldersModel(MAX_XML_DEPTH - 1)));
    expect(plain.statusCode).toBe(400);
    expect(errorOf(plain)).toMatchObject(refusal);
    // The file of the issue: a hundred thousand nested folders, some kilobytes as an archive,
    // which kept the app-api busy for most of a minute and then answered 500. Refused for its
    // nesting within the budget of the reading process (5 s, `READ_BUDGET_MS`), which counts from
    // the moment the process is ready: a reading past it is answered `FileReadTimeout`. A clock
    // around the request counted the start of that process too, which a loaded machine stretches
    // (issue #460).
    const archive = zipSync({ 'model.xml': strToU8(nestedFoldersXml(100_000)) }, { level: 9 });
    const archived = await postFile(archive);
    expect(archived.statusCode).toBe(400);
    expect(errorOf(archived)).toMatchObject(refusal);
    // A file that Archi refuses too stays "no model that Archi opens", also when it nests too
    // deep as well.
    const canvas = await postFile(
      `<canvas:model xmlns:canvas="http://www.archimatetool.com/canvas">${'<a>'.repeat(300)}${'</a>'.repeat(300)}</canvas:model>`,
    );
    expect(canvas.statusCode).toBe(400);
    expect(errorOf(canvas)).toMatchObject({
      code: 'InvalidFile',
      message: 'The file is no model that Archi opens',
    });
    expect(healthyData.stored()).toHaveLength(before);
  }, 60_000);

  it('refuses a model file whose objects lie deeper than an edit may leave them (#360)', async () => {
    const before = healthyData.stored().length;
    // The readers take the file: its innermost folder lies a level deeper than an object may.
    // Stored, it could take no part, such as its documentation, with an export in both formats
    // that opens again.
    const tooDeep = nestedFoldersModel(MAX_OBJECT_DEPTH - 1);
    const message = objectTooDeepMessage(
      `Object nested-${String(MAX_OBJECT_DEPTH - 1)}`,
      MAX_OBJECT_DEPTH + 1,
      false,
    );
    expect(message).toMatch(/^Object nested-251 lies 253 levels deep in a model file, deeper /);
    const deep = await postFile(serializeArchimateXml(tooDeep));
    expect(deep.statusCode).toBe(400);
    expect(errorOf(deep)).toMatchObject({
      code: 'InvalidFile',
      message,
      issues: [{ code: 'NestingTooDeep', message }],
    });
    expect(healthyData.stored()).toHaveLength(before);
    // A long ID, which an object may have, is shown shortened, as in the other refusals of an ID
    // from a file.
    let innermost = tooDeep.folders.find((folder) => folder.type === 'other')?.folders[0];
    while (innermost?.folders[0] !== undefined) {
      innermost = innermost.folders[0];
    }
    (innermost as { id: string }).id = `id-${'x'.repeat(150)}`;
    const longId = await postFile(serializeArchimateXml(tooDeep));
    expect(longId.statusCode).toBe(400);
    expect(errorOf(longId).message).toMatch(new RegExp(`^Object id-${'x'.repeat(57)}… lies 253 `));
    // A level higher, it is stored.
    const fits = await postFile(serializeArchimateXml(nestedFoldersModel(MAX_OBJECT_DEPTH - 2)));
    expect(fits.statusCode).toBe(201);
  }, 60_000);

  it('refuses an archive that declares more than the limit when unpacked, before reading it (#294)', async () => {
    const before = healthyData.stored().length;
    // The limit is the app-api's on the file itself, and WebArchi's own: the answer says so.
    const message = `The archive is larger than ${String(IMPORT_MAX_BYTES)} bytes when unpacked.`;
    const refusal = {
      statusCode: 400,
      code: 'InvalidFile',
      message,
      issues: [{ code: 'ArchiveTooLarge', message }],
    };
    // Some hundred bytes that declare 3 GiB and are no XML: refused for the size, so nothing of
    // the entry was unpacked or parsed.
    const forged = withDeclaredSize(
      zipSync({ 'model.xml': strToU8('not XML') }),
      'model.xml',
      3 * 1024 * 1024 * 1024,
    );
    expect(forged.length).toBeLessThan(200);
    const declared = await postFile(forged);
    expect(declared.statusCode).toBe(400);
    expect(errorOf(declared)).toMatchObject(refusal);
    // The same bytes with their true size are read, and are no model.
    const read = await postFile(zipSync({ 'model.xml': strToU8('not XML') }));
    expect(errorOf(read)).toMatchObject({
      code: 'InvalidFile',
      message: 'The file is no model that Archi opens',
      issues: [{ code: 'XmlError' }],
    });
    // A real archive: a model with an image of zeros, one byte more than the limit together.
    const model = strToU8(serializeArchimateXml(createModel('Small')));
    const archive = (imageBytes: number) =>
      zipSync({ 'model.xml': model, 'images/zeros.png': new Uint8Array(imageBytes) }, { level: 9 });
    const tooLarge = archive(IMPORT_MAX_BYTES - model.length + 1);
    expect(tooLarge.length).toBeLessThan(10_000);
    const refused = await postFile(tooLarge);
    expect(refused.statusCode).toBe(400);
    expect(errorOf(refused)).toMatchObject(refusal);
    expect(healthyData.stored()).toHaveLength(before);
    // At the limit it is read.
    const fits = await postFile(archive(IMPORT_MAX_BYTES - model.length));
    expect(fits.statusCode, fits.body).toBe(201);
    // A template is held to the limit too, and so is the model file inside it.
    const manifest = strToU8('<manifest type="model"><name>T</name></manifest>');
    const template = await postFile(
      withDeclaredSize(
        zipSync({ 'manifest.xml': manifest, 'model.archimate': strToU8('not XML') }),
        'model.archimate',
        3 * 1024 * 1024 * 1024,
      ),
    );
    expect(template.statusCode).toBe(400);
    expect(errorOf(template)).toMatchObject({
      code: 'InvalidFile',
      message: `The template is larger than ${String(IMPORT_MAX_BYTES)} bytes when unpacked.`,
      issues: [{ code: 'TemplateTooLarge' }],
    });
    const nested = await postFile(zipSync({ 'manifest.xml': manifest, 'model.archimate': forged }));
    expect(nested.statusCode).toBe(400);
    expect(errorOf(nested)).toMatchObject(refusal);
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
    // The model's name, as Archi's "There was an error in model: <name>" names it.
    expect(errorOf(response).model).toBe(`Probe & <1> "q" 'a' é ☕ 𝄞`);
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
    [
      new HealthyDataError('bad input', { status: 400, detail: 'object.value must be a string' }),
      500,
      'StorageRejected',
    ],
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

describe('stored models', () => {
  async function importFile(url: URL, fileName?: string) {
    const response = await postFile(
      new Uint8Array(readFileSync(url)),
      fileName === undefined ? '' : `?fileName=${fileName}`,
    );
    expect(response.statusCode).toBe(201);
    return response.json<{ id: string; iri: string }>();
  }

  function get(url: string) {
    return appUnderTest().inject({ method: 'GET', url });
  }

  it('lists the models under the base IRI with their provenance', async () => {
    const { id } = await importFile(ARCHISURANCE, 'Archisurance.archimate');
    await healthyData.insertAll([
      {
        subject: { termType: 'iri', value: 'https://example.org/model/elsewhere' },
        predicate: { termType: 'iri', value: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type' },
        object: { termType: 'iri', value: 'https://synarch.nl/ns/modelling#Model' },
      },
    ]);

    const response = await get('/api/models');
    expect(response.statusCode).toBe(200);
    const items = response.json<{ items: { id: string; iri: string }[] }>().items;
    expect(items).toContainEqual({
      id,
      iri: modelIri(BASE, id),
      name: 'Archisurance',
      source: 'Archisurance.archimate',
      importedAt: NOW,
      access: { role: 'owner', manage: true },
    });
    expect(items.every((item) => item.iri.startsWith(BASE))).toBe(true);
  });

  it('answers the location of an import with the model and its properties', async () => {
    const created = await postFile(
      new Uint8Array(readFileSync(ARCHISURANCE)),
      '?fileName=Archisurance.archimate',
    );
    const location = created.headers.location;
    expect(typeof location).toBe('string');

    const response = await get(String(location));
    expect(response.statusCode).toBe(200);
    const { id } = created.json<{ id: string }>();
    const { model } = loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE)));
    const { version, ...details } = response.json<{ version: string }>();
    expect(version).toMatch(/^[0-9a-f]{32}$/);
    expect(details).toEqual({
      access: { role: 'owner', manage: true },
      id,
      iri: modelIri(BASE, id),
      name: 'Archisurance',
      source: 'Archisurance.archimate',
      importedAt: NOW,
      purpose: model.purpose,
      properties: model.properties.map(({ key, value }) => ({ key, value })),
      metadata: [],
      profiles: [],
      // A model without ARM settings or appearance defaults of its own has Archi's.
      arm: DEFAULT_ARM_SETTINGS,
      appearance: DEFAULT_APPEARANCE_DEFAULTS,
    });
  });

  it('exports a model as the file that Archi saves, under its imported name', async () => {
    const { id } = await importFile(ARCHISURANCE, 'Archisurance.archimate');
    const response = await get(`/api/models/${id}/export`);

    expect(response.statusCode).toBe(200);
    // Plain XML as a stream of bytes, which the web's nginx compresses on this route (#264).
    expect(response.headers['content-type']).toBe('application/octet-stream');
    expect(response.headers['content-encoding']).toBeUndefined();
    expect(response.headers['content-disposition']).toBe(
      `attachment; filename="Archisurance.archimate"; filename*=UTF-8''Archisurance.archimate`,
    );
    const exported = new Uint8Array(response.rawPayload);
    expect(isZip(exported)).toBe(false);
    const original = loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;
    expect(
      compareModels(
        { ...original, version: ARCHI_MODEL_VERSION },
        loadArchimateFile(exported).model,
      ),
    ).toEqual([]);
  });

  it('exports a model with images as an archive, named after the model without a file name', async () => {
    const { id } = await importFile(ZIPPED);
    const response = await get(`/api/models/${id}/export`);

    expect(response.statusCode).toBe(200);
    // An archive, compressed already, names the coding identity, which nginx leaves as it is.
    expect(response.headers['content-type']).toBe('application/octet-stream');
    expect(response.headers['content-encoding']).toBe('identity');
    const exported = new Uint8Array(response.rawPayload);
    expect(isZip(exported)).toBe(true);
    const original = loadArchimateFile(new Uint8Array(readFileSync(ZIPPED)));
    const reread = loadArchimateFile(exported);
    expect(
      compareModels({ ...original.model, version: ARCHI_MODEL_VERSION }, reread.model),
    ).toEqual([]);
    expect([...reread.images.keys()].sort()).toEqual([...original.images.keys()].sort());
    expect(response.headers['content-disposition']).toContain(
      `filename="${original.model.name}.archimate"`,
    );
  });

  it('leaves a stored template out of the list, and its thumbnails out of its export', async () => {
    const loaded = loadArchimateFile(new Uint8Array(readFileSync(ZIPPED)));
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    await store.write(
      templateToTriples(
        loaded.model,
        {
          baseIri: BASE,
          modelId: 'template1',
          images: new Map([...loaded.images, ['Thumbnails/1.png', png]]),
        },
        { name: 'A template', description: 'About it', keyThumbnail: 'Thumbnails/1.png' },
      ),
    );
    const listed = (await get('/api/models')).json<{ items: { id: string }[] }>().items;
    expect(listed.map((item) => item.id)).not.toContain('template1');

    const response = await get('/api/models/template1/export');
    expect(response.statusCode).toBe(200);
    const reread = loadArchimateFile(new Uint8Array(response.rawPayload));
    expect(compareModels({ ...loaded.model, version: ARCHI_MODEL_VERSION }, reread.model)).toEqual(
      [],
    );
    expect([...reread.images.keys()].sort()).toEqual([...loaded.images.keys()].sort());
  });

  it('writes nothing while listing or exporting', async () => {
    const { id } = await importFile(ARCHISURANCE);
    const before = { writes, stored: healthyData.stored().length };
    await get('/api/models');
    await get(`/api/models/${id}`);
    await get(`/api/models/${id}/export`);
    expect({ writes, stored: healthyData.stored().length }).toEqual(before);
  });

  it('answers 404 for an unknown model and 400 for an ID that cannot be one', async () => {
    const unknown = await get('/api/models/no-such-model/export');
    expect(unknown.statusCode).toBe(404);
    expect(unknown.json<{ code: string }>().code).toBe('ModelNotFound');
    const unknownSummary = await get('/api/models/no-such-model');
    expect(unknownSummary.statusCode).toBe(404);
    expect(unknownSummary.json<{ code: string }>().code).toBe('ModelNotFound');

    const invalid = await get('/api/models/a%20b/export');
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json<{ code: string }>().code).toBe('InvalidRequest');
  });

  it('answers 500 with a reason when the stored triples do not form a model', async () => {
    const broken = modelIri(BASE, 'broken');
    const term = (value: string) => ({ termType: 'iri' as const, value });
    await healthyData.insertAll([
      {
        subject: term(broken),
        predicate: term('http://www.w3.org/1999/02/22-rdf-syntax-ns#type'),
        object: term('https://synarch.nl/ns/modelling#Model'),
      },
      {
        subject: term(broken),
        predicate: term('https://synarch.nl/ns/modelling#archiId'),
        object: { termType: 'literal', value: 'broken', datatype: 'xsd:string' },
      },
      {
        subject: term(`${broken}/folder/lost`),
        predicate: term('https://synarch.nl/ns/modelling#model'),
        object: term(broken),
      },
    ]);
    const response = await get('/api/models/broken/export');
    expect(response.statusCode).toBe(500);
    expect(response.json<{ code: string }>().code).toBe('StoredModelInvalid');
  });

  it('names a download with an ASCII fallback and the UTF-8 name', () => {
    expect(attachment('Café "x".archimate')).toBe(
      `attachment; filename="Caf_ _x_.archimate"; filename*=UTF-8''Caf%C3%A9%20%22x%22.archimate`,
    );
    // RFC 8187 allows no apostrophe, parenthesis, or asterisk in the UTF-8 name.
    expect(attachment("Bob's model (v2)*.archimate")).toBe(
      `attachment; filename="Bob's model (v2)*.archimate"; filename*=UTF-8''Bob%27s%20model%20%28v2%29%2A.archimate`,
    );
  });
});
