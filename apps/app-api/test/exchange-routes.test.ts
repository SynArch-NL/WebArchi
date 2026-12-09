// The Open Group Exchange Format at the model routes (iteration 17): an exchange file is imported
// as a new model, recognised by its content or named by format, validated against the XSDs
// first; a stored model is exported as an exchange file with Archi's options, validated before it
// is answered.

import { readFileSync } from 'node:fs';

import { MAX_XML_DEPTH, loadArchimateFile } from '@webarchi/archimate-io';
import { ARCHI_MODEL_VERSION, createModel, createObject } from '@webarchi/core';
import { parseExchangeXml, writeExchangeXml } from '@webarchi/exchange';
import { PROVENANCE, triplesToModel } from '@webarchi/model-rdf';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import { buildApp } from '../src/app.ts';
import { createMetamodelService } from '../src/metamodel/service.ts';
import { createModelCatalog } from '../src/models/catalog.ts';
import { createModelImporter, importFormatOf } from '../src/models/import.ts';
import { createModelStore } from '../src/models/model-store.ts';
import { createModelReader } from '../src/models/reader.ts';
import { memoryClient } from './memory-client.ts';
import { UNUSED_EDITOR, UNUSED_TEMPLATES } from './unused-editor.ts';

const BASE = 'https://synarch.nl/id/';
const NOW = '2026-10-18T10:00:00.000Z';
const ARCHI_TESTS = new URL('../../../archi-master/tests/', import.meta.url);
const ARCHISURANCE = new URL(
  'com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  ARCHI_TESTS,
);
const SAMPLE = new URL(
  'org.opengroup.archimate.xmlexchange.tests/testdata/Sample1.xml',
  ARCHI_TESTS,
);

const healthyData = memoryClient();
const store = createModelStore(healthyData, {
  writeTimeoutMs: 1000,
  maxBodyBytes: 64 * 1024 * 1024,
  tripleBudget: 120_000,
});
let modelIds = 0;
let app: AppInstance | undefined;

function appUnderTest(): AppInstance {
  if (app === undefined) {
    throw new Error('The app was not built; see the beforeAll failure.');
  }
  return app;
}

beforeAll(async () => {
  app = await buildApp({
    config: { logLevel: 'silent', revision: 'test-revision', importMaxBytes: 8 * 1024 * 1024 },
    healthyData,
    metamodel: createMetamodelService(() => Promise.reject(new Error('unused'))),
    models: createModelImporter({
      store,
      baseIri: BASE,
      newModelId: () => `x${String(++modelIds)}`,
      maxUnpackedBytes: 8 * 1024 * 1024,
      now: () => new Date(NOW),
    }),
    catalog: createModelCatalog({ client: healthyData, store, baseIri: BASE }),
    reader: createModelReader({ client: healthyData, baseIri: BASE }),
    editor: UNUSED_EDITOR,
    templates: UNUSED_TEMPLATES,
  });
  await app.ready();
}, 30_000);

afterAll(async () => {
  await app?.close();
});

function postFile(body: Uint8Array | string, query = '') {
  return appUnderTest().inject({
    method: 'POST',
    url: `/api/models/import${query}`,
    headers: { 'content-type': 'application/octet-stream' },
    payload: typeof body === 'string' ? body : Buffer.from(body),
  });
}

function get(url: string) {
  return appUnderTest().inject({ method: 'GET', url });
}

const archisurance = loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;
const archisuranceXml = writeExchangeXml(archisurance, { organizations: true, language: 'en' });

async function importXml(xml: string, query = '?fileName=Archisurance.xml') {
  const response = await postFile(xml, query);
  expect(response.statusCode).toBe(201);
  return response.json<{ id: string; iri: string; [key: string]: unknown }>();
}

describe('POST /api/models/import with an exchange file', () => {
  it('recognises an exchange file by its root, and an .archimate file as before', () => {
    const encoder = new TextEncoder();
    expect(importFormatOf(encoder.encode(archisuranceXml))).toBe('exchange');
    expect(importFormatOf(new Uint8Array(readFileSync(ARCHISURANCE)))).toBe('archimate');
    expect(importFormatOf(new Uint8Array([0x50, 0x4b, 0x03, 0x04]))).toBe('archimate');
    expect(importFormatOf(new Uint8Array([0xff, 0xfe, 0xfd]))).toBe('archimate');
  });

  it('stores the model that Archi reads from the file, with its provenance', async () => {
    const body = await importXml(archisuranceXml);
    expect(body).toMatchObject({
      name: 'Archisurance',
      source: 'Archisurance.xml',
      importedAt: NOW,
      warnings: [],
      compatibilityHandlers: [],
    });
    expect(body.counts).toMatchObject({ views: 17, images: 0 });
    // The default folders and the nested connections get new IDs, which the format does not hold;
    // the rest is what Archi's reader makes of the file.
    const stored = triplesToModel(await store.read(body.iri), body.iri);
    const options = { organizations: true, language: 'en' };
    expect(writeExchangeXml(stored.model, options)).toBe(
      writeExchangeXml(parseExchangeXml(archisuranceXml), options),
    );
    expect(
      healthyData
        .stored()
        .filter((triple) => triple.subject === body.iri && triple.predicate === PROVENANCE.source)
        .map((triple) => triple.object),
    ).toEqual(['Archisurance.xml']);
  });

  it("reads Archi's own sample file", async () => {
    const body = await importXml(readFileSync(SAMPLE, 'utf8'), '?format=exchange');
    expect(body).toMatchObject({ name: 'Test', counts: { elements: 2, relationships: 1 } });
  });

  it('refuses a file that fails the XSDs, naming the problems and their lines', async () => {
    const invalid = readFileSync(SAMPLE, 'utf8').replace(
      'xsi:type="BusinessRole"',
      'xsi:type="Nonsense"',
    );
    const response = await postFile(invalid);
    expect(response.statusCode).toBe(400);
    const body = response.json<{ code: string; issues: { code: string; line?: number }[] }>();
    expect(body.code).toBe('InvalidFile');
    expect(body.issues[0]).toMatchObject({ code: 'SchemaViolation', line: 5 });
  });

  it("refuses a valid file that Archi's importer refuses, with Archi's message", async () => {
    const withoutElements = readFileSync(SAMPLE, 'utf8')
      .replace(/<elements>[\s\S]*<\/elements>/, '')
      .replace(/<relationships>[\s\S]*<\/relationships>/, '');
    const response = await postFile(withoutElements);
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      code: 'InvalidFile',
      issues: [{ code: 'ExchangeError', message: 'No Elements found' }],
    });
  });

  it('refuses an .archimate file named as an exchange file', async () => {
    const response = await postFile(new Uint8Array(readFileSync(ARCHISURANCE)), '?format=exchange');
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ code: 'InvalidFile' });
  });

  it('refuses an unknown format', async () => {
    const response = await postFile(archisuranceXml, '?format=csv');
    expect(response.statusCode).toBe(400);
  });
});

describe('POST /api/models/import with a text that a model file cannot hold (#445)', () => {
  // XML 1.1 holds a control character as a reference; XML 1.0, which Archi writes, does not, so
  // the export would drop it. The new model is refused, naming the object and the field.
  const stored = () => healthyData.stored().length;

  it('refuses an .archimate file in XML 1.1, writing nothing', async () => {
    const before = stored();
    const file = readFileSync(ARCHISURANCE, 'utf8')
      .replace('<?xml version="1.0"', '<?xml version="1.1"')
      .replace('name="Damage Occured" id="651"', 'name="Damage&#1;Occured" id="651"');
    expect(file).toContain('Damage&#1;Occured');
    const response = await postFile(file, '?fileName=Archisurance.archimate');
    expect(response.statusCode, response.body.slice(0, 300)).toBe(400);
    expect(response.json()).toMatchObject({
      code: 'InvalidText',
      message:
        'The name of object 651 holds the character U+0001, which an .archimate file cannot hold',
    });
    expect(stored()).toBe(before);
  });

  it('refuses an exchange file in XML 1.1 at its validation, writing nothing', async () => {
    // The validation against the XSDs, which every exchange file passes before it is read,
    // refuses the reference already, so the check of the mapping stays behind it.
    const before = stored();
    const file = readFileSync(SAMPLE, 'utf8')
      .replace('<?xml version="1.0"', '<?xml version="1.1"')
      .replace('A description of a sales person', 'A description&#2; of a sales person');
    const response = await postFile(file, '?format=exchange');
    expect(response.statusCode, response.body.slice(0, 300)).toBe(400);
    const body = response.json<{ code: string; issues: unknown[] }>();
    expect(body.code).toBe('InvalidFile');
    expect(body.issues).toContainEqual({
      code: 'SchemaViolation',
      message: 'xmlParseCharRef: invalid xmlChar value 2',
      line: 7,
    });
    expect(stored()).toBe(before);
  });
});

describe('POST /api/models/import with an exchange file that nests too deep (#290)', () => {
  it('answers 400 InvalidFile with the problem NestingTooDeep, as for a model file (#360)', async () => {
    const deep = (levels: number) =>
      `<?xml version="1.0" encoding="UTF-8"?><model xmlns="http://www.opengroup.org/xsd/archimate/3.0/" identifier="m"><name>Deep</name>${'<a>'.repeat(levels)}${'</a>'.repeat(levels)}</model>`;
    // One element deeper than the readers take: refused for it before the validation, whose
    // library refuses the same depth in its own words.
    const message = 'The file nests its elements deeper than 256 levels.';
    for (const levels of [MAX_XML_DEPTH, 100_000]) {
      const response = await postFile(deep(levels), '?format=exchange');
      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({
        code: 'InvalidFile',
        message,
        issues: [{ code: 'NestingTooDeep', message }],
      });
    }
    // As deep as the readers take: refused by the validation, for the elements it does not know.
    const atLimit = await postFile(deep(MAX_XML_DEPTH - 1), '?format=exchange');
    expect(atLimit.statusCode).toBe(400);
    expect(atLimit.json()).toMatchObject({
      code: 'InvalidFile',
      issues: [{ code: 'SchemaViolation' }],
    });
  });

  it('answers 400 InvalidFile for what the reader refuses after the validation: a DOCTYPE', async () => {
    // The XSDs do not see a DOCTYPE, so the validation passes and the reader refuses the file;
    // this answered 500 before the reader's error was mapped.
    const sample = readFileSync(SAMPLE, 'utf8');
    const end = sample.indexOf('?>') + 2;
    const response = await postFile(
      `${sample.slice(0, end)}\n<!DOCTYPE model>${sample.slice(end)}`,
      '?format=exchange',
    );
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      code: 'InvalidFile',
      message: 'The file is no Open Exchange file',
      issues: [{ code: 'XmlError', message: 'A DOCTYPE is not allowed.' }],
    });
  });
});

describe('GET /api/models/:modelId/export?format=exchange', () => {
  it('writes the stored model as Archi exports it, named after the model', async () => {
    const { id } = await importXml(
      writeExchangeXml(archisurance),
      '?fileName=Archisurance.archimate',
    );
    const response = await get(`/api/models/${id}/export?format=exchange&language=en`);
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toBe('application/xml');
    expect(response.headers['content-disposition']).toContain('filename="Archisurance.xml"');
    const stored = triplesToModel(await store.read(`${BASE}model/${id}`), `${BASE}model/${id}`);
    expect(response.body).toBe(
      writeExchangeXml(stored.model, { organizations: true, language: 'en' }),
    );
  });

  it('passes on the options: no folders, Dublin Core metadata', async () => {
    const { id } = await importXml(archisuranceXml);
    const response = await get(
      `/api/models/${id}/export?format=exchange&organizations=false&dc.title=Insurance&dc.creator=${encodeURIComponent('A & B')}`,
    );
    expect(response.statusCode).toBe(200);
    expect(response.body).not.toContain('<organizations>');
    expect(response.body).not.toContain('xml:lang');
    expect(response.body).toContain(
      '<dc:title>Insurance</dc:title>\r\n    <dc:creator>A &amp; B</dc:creator>',
    );
  });

  it('refuses a language that is no language code', async () => {
    const { id } = await importXml(archisuranceXml);
    const response = await get(`/api/models/${id}/export?format=exchange&language=e%20n`);
    expect(response.statusCode).toBe(400);
  });

  it('answers 422 with the problems when the file fails the XSDs, and the file without validation', async () => {
    // A default size (-1) is no positive integer, as the XSD requires of a node's width.
    const base = createModel('Sizes');
    const actor = createObject('BusinessActor', { id: 'a', name: 'A' });
    const view = createObject('ArchimateDiagramModel', {
      id: 'v',
      name: 'V',
      children: [
        createObject('DiagramModelArchimateObject', {
          id: 'o',
          archimateElement: 'a',
          bounds: createObject('Bounds', { x: 0, y: 0, width: -1, height: -1 }),
        }),
      ],
    });
    const model = {
      ...base,
      version: ARCHI_MODEL_VERSION,
      folders: base.folders.map((folder) =>
        folder.type === 'business'
          ? { ...folder, elements: [actor] }
          : folder.type === 'diagrams'
            ? { ...folder, elements: [view] }
            : folder,
      ),
    };
    const { serializeArchimateXml } = await import('@webarchi/archimate-io');
    const created = await postFile(serializeArchimateXml(model), '?fileName=sizes.archimate');
    expect(created.statusCode).toBe(201);
    const { id } = created.json<{ id: string }>();

    const refused = await get(`/api/models/${id}/export?format=exchange`);
    expect(refused.statusCode).toBe(422);
    const body = refused.json<{ code: string; issues: { code: string; message: string }[] }>();
    expect(body.code).toBe('ExportInvalid');
    expect(body.issues[0]?.code).toBe('SchemaViolation');
    expect(body.issues[0]?.message).toContain('w');

    const unchecked = await get(`/api/models/${id}/export?format=exchange&validate=false`);
    expect(unchecked.statusCode).toBe(200);
    expect(unchecked.body).toContain('w="-1" h="-1"');
  });

  it('names the .archimate export of a model imported from an exchange file after that file', async () => {
    const { id } = await importXml(archisuranceXml, '?fileName=Insurance.xml');
    const response = await get(`/api/models/${id}/export`);
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-disposition']).toContain('filename="Insurance.archimate"');
  });
});
