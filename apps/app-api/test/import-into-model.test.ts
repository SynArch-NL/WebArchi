// The import of a model into a stored model (iteration 17): the route POST
// /api/models/:modelId/import with an .archimate file, the operation importModel with Archi's
// status log, its inverse replaceModel, which undoes it exactly and is undone in turn, the dry
// run, and the refusals.

import { readFileSync } from 'node:fs';

import { MAX_XML_DEPTH, loadArchimateFile, serializeArchimateXml } from '@webarchi/archimate-io';
import { ARCHI_MODEL_VERSION, compareModels, type ArchimateModel } from '@webarchi/core';
import { nestedFoldersModel } from '@webarchi/core/testing';
import { strToU8, zipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { modelToTriples, type RdfTriple } from '@webarchi/model-rdf';

import type { Operation } from '../src/models/operations-contract.ts';
import { withDeclaredSize } from './forged-archive.ts';
import {
  BASE_IRI,
  IMPORT_MAX_BYTES,
  expectExactResult,
  operate,
  operationsApp,
  type OperationsApp,
} from './operations-app.ts';

const ARCHI_TESTS = new URL('../../../archi-master/tests/', import.meta.url);
const ARCHISURANCE = new URL(
  'com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  ARCHI_TESTS,
);
const IMPORTER_TEST = new URL(
  'com.archimatetool.modelimporter.tests/testdata/test.archimate',
  ARCHI_TESTS,
);

function load(url: URL): ArchimateModel {
  return {
    ...loadArchimateFile(new Uint8Array(readFileSync(url))).model,
    version: ARCHI_MODEL_VERSION,
  };
}

let context: OperationsApp | undefined;

function app() {
  if (context === undefined) {
    throw new Error('The app was not built; see the beforeAll failure.');
  }
  return context.app;
}

/**
 * Archisurance as a model stored with a text that a model file cannot hold (issue #445): the name
 * of its element 651 holds U+0001, as an earlier version, which asked no text of a whole model,
 * could store it.
 */
function storedWithControlCharacter(modelId: string): RdfTriple[] {
  return modelToTriples(load(ARCHISURANCE), { baseIri: BASE_IRI, modelId }).map((triple) =>
    triple.object.termType === 'literal' && triple.object.value === 'Damage Occured'
      ? { ...triple, object: { ...triple.object, value: 'Damage\u0001Occured' } }
      : triple,
  );
}

beforeAll(async () => {
  context = await operationsApp(
    [
      ['m1', load(ARCHISURANCE)],
      ['m2', load(ARCHISURANCE)],
      ['m3', load(ARCHISURANCE)],
    ],
    { stored: storedWithControlCharacter('m4'), grantedButGone: ['nope'] },
  );
}, 30_000);

afterAll(async () => {
  await context?.app.close();
});

async function importInto(
  modelId: string,
  file: Uint8Array,
  query = '',
  contentType = 'application/octet-stream',
) {
  const response = await app().inject({
    method: 'POST',
    url: `/api/models/${modelId}/import${query}`,
    headers: { 'content-type': contentType },
    payload: Buffer.from(file),
  });
  expectExactResult(response);
  return response;
}

async function exported(modelId: string): Promise<ArchimateModel> {
  const response = await app().inject({ method: 'GET', url: `/api/models/${modelId}/export` });
  expect(response.statusCode).toBe(200);
  return loadArchimateFile(new Uint8Array(response.rawPayload)).model;
}

interface Answer {
  changed: boolean;
  dryRun: boolean;
  inverse: Operation;
  importLog: { level: string; code: string; labels: string[]; objectIds: string[] }[];
  lastChange?: { operation: string };
}

describe('POST /api/models/:modelId/import', { timeout: 60_000 }, () => {
  it("imports Archi's test model with its status log, and undoes and redoes it exactly", async () => {
    const before = await exported('m1');
    const response = await importInto('m1', new Uint8Array(readFileSync(IMPORTER_TEST)));
    expect(response.statusCode).toBe(200);
    const answer = response.json<Answer>();
    expect(answer).toMatchObject({ changed: true, dryRun: false });
    expect(answer.lastChange).toMatchObject({ operation: 'importModel' });
    expect(answer.importLog.map((line) => [line.code, line.labels[0]])).toEqual([
      ['FolderAdded', 'Folder1'],
      ['ElementAdded', 'BA1'],
      ['ElementAdded', 'BR1'],
      ['ElementAdded', 'BR2'],
      ['RelationshipAdded', 'Rel1'],
      ['ViewAdded', 'View 1'],
      ['ViewAdded', 'View 2'],
    ]);
    const after = await exported('m1');
    const business = after.folders.find((folder) => folder.type === 'business');
    expect(business?.folders.map((folder) => folder.name)).toContain('Folder1');

    // The inverse sets the model back as it was.
    expect(answer.inverse.type).toBe('replaceModel');
    const undo = await operate(app(), answer.inverse);
    expect(undo.statusCode).toBe(200);
    expect(compareModels(before, await exported('m1'))).toEqual([]);

    // Its inverse imports it again.
    const redo = await operate(app(), undo.json<Answer>().inverse);
    expect(redo.statusCode).toBe(200);
    expect(compareModels(after, await exported('m1'))).toEqual([]);
  });

  it('gives the status log without writing in a dry run', async () => {
    const before = await exported('m2');
    const written = vi.spyOn(JSON, 'stringify');
    const response = await importInto(
      'm2',
      new Uint8Array(readFileSync(IMPORTER_TEST)),
      '?dryRun=true',
    );
    expect(response.statusCode).toBe(200);
    // Written with JSON.stringify, past the schema's serializer, as the operations route's (#76).
    const answers = written.mock.calls.filter(
      ([value]) => typeof value === 'object' && value !== null && 'importLog' in value,
    );
    written.mockRestore();
    expect(answers).toHaveLength(1);
    expect(response.headers['content-type']).toBe('application/json; charset=utf-8');
    const answer = response.json<Answer>();
    expect(answer).toMatchObject({ dryRun: true, changed: true });
    expect(answer.importLog).toHaveLength(7);
    expect(compareModels(before, await exported('m2'))).toEqual([]);
  });

  it('imports the model into itself: without update nothing changes, with updateAll its name', async () => {
    const own = await app().inject({ method: 'GET', url: '/api/models/m2/export' });
    const file = new Uint8Array(own.rawPayload);
    const quiet = await importInto('m2', file);
    expect(quiet.json<Answer>()).toMatchObject({ changed: false });
    expect(quiet.json<Answer>().importLog.every((line) => line.code.endsWith('NotUpdated'))).toBe(
      true,
    );

    // A file whose model has another name renames the model with updateAll only.
    const renamed = new TextEncoder().encode(
      new TextDecoder().decode(file).replace('name="Archisurance"', 'name="Archisurance 2"'),
    );
    // With update, the views are rebuilt from the file, the same again.
    expect((await importInto('m2', renamed, '?update=true')).json<Answer>().changed).toBe(false);
    const all = await importInto('m2', renamed, '?updateAll=true');
    expect(all.json<Answer>()).toMatchObject({ changed: true });
    expect((await exported('m2')).name).toBe('Archisurance 2');
  });

  it("refuses a file whose result Archi's model checker refuses, changing nothing", async () => {
    const before = await exported('m3');
    // Archisurance with one view under a new ID: the view is added, with objects whose IDs the
    // stored view has already, which Archi's model checker refuses as duplicates.
    const file = readFileSync(ARCHISURANCE, 'utf8');
    // A view that no view reference names, so that the file stays one that Archi opens.
    const viewId = [
      ...file.matchAll(
        /<element xsi:type="archimate:ArchimateDiagramModel" name="[^"]*" id="([^"]+)"/g,
      ),
    ]
      .map((match) => match[1] ?? '')
      .find((id) => file.split(`"${id}"`).length === 2);
    expect(viewId).toBeDefined();
    const copied = file.replace(`id="${viewId ?? ''}"`, 'id="copied-view"');
    const response = await importInto('m3', new TextEncoder().encode(copied));
    expect(response.statusCode).toBe(400);
    const body = response.json<{ code: string; issues: { code: string }[] }>();
    expect(body.code).toBe('ModelCheckFailed');
    expect(body.issues.length).toBeGreaterThan(0);
    expect(compareModels(before, await exported('m3'))).toEqual([]);
  });

  it('refuses an object with the ID of one of another class', async () => {
    const file = readFileSync(ARCHISURANCE, 'utf8');
    // Archisurance's Client (a business actor, 1-1) as a business role in the file.
    const conflicting = file.replace(
      /xsi:type="archimate:BusinessActor"( name="Client"| id="[^"]*" name="Client")/,
      (match) => match.replace('BusinessActor', 'BusinessRole'),
    );
    expect(conflicting).not.toBe(file);
    const response = await importInto('m3', new TextEncoder().encode(conflicting));
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      code: 'ImportConflict',
      issues: [{ code: 'ClassMismatch' }],
    });
  });

  it('refuses a file that is no model, another media type, and an empty body', async () => {
    const invalid = await importInto('m3', new TextEncoder().encode('<not a model/>'));
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json()).toMatchObject({ code: 'InvalidFile' });
    expect(invalid.json<{ issues: unknown[] }>().issues.length).toBeGreaterThan(0);

    // A model file that nests deeper than the readers take (#290).
    const deep = await importInto(
      'm3',
      new TextEncoder().encode(serializeArchimateXml(nestedFoldersModel(MAX_XML_DEPTH - 1))),
    );
    expect(deep.statusCode).toBe(400);
    expect(deep.json()).toMatchObject({
      code: 'InvalidFile',
      // The limit is WebArchi's own, so the answer does not say that Archi cannot open the file.
      message: 'The file nests its elements deeper than 256 levels.',
      issues: [{ code: 'NestingTooDeep' }],
    });

    // An archive that declares more than the limit when unpacked, refused before it is read
    // (#294): through the route, and as the operation with the file in base64.
    const forged = withDeclaredSize(
      zipSync({ 'model.xml': strToU8('not XML') }),
      'model.xml',
      3 * 1024 * 1024 * 1024,
    );
    const tooLarge = {
      code: 'InvalidFile',
      message: `The archive is larger than ${String(IMPORT_MAX_BYTES)} bytes when unpacked.`,
      issues: [{ code: 'ArchiveTooLarge' }],
    };
    const archive = await importInto('m3', forged);
    expect(archive.statusCode).toBe(400);
    expect(archive.json()).toMatchObject(tooLarge);
    const operation = await app().inject({
      method: 'POST',
      url: '/api/models/m3/operations',
      payload: {
        operation: {
          type: 'importModel',
          file: Buffer.from(forged).toString('base64'),
          update: false,
          updateAll: false,
        },
        dryRun: true,
      },
    });
    expect(operation.statusCode, operation.body).toBe(400);
    expect(operation.json()).toMatchObject(tooLarge);

    const text = await importInto('m3', new TextEncoder().encode('x'), '', 'text/plain');
    expect(text.statusCode).toBe(415);
    const empty = await importInto('m3', new Uint8Array());
    expect(empty.statusCode).toBe(400);
    const unknown = await importInto('nope', new Uint8Array(readFileSync(IMPORTER_TEST)));
    expect(unknown.statusCode).toBe(404);
  });

  it('refuses a replaceModel whose content is no model or whose image path is not text', async () => {
    const response = await importInto('m3', new Uint8Array(readFileSync(IMPORTER_TEST)));
    const inverse = response.json<Answer>().inverse as Extract<Operation, { type: 'replaceModel' }>;
    const model = inverse.model;
    const cases: [Operation, string][] = [
      [
        { ...inverse, model: { eClass: 'ArchimateModel', id: model.id, name: 'x' } },
        'InvalidObject',
      ],
      [
        {
          ...inverse,
          model: { ...model, folders: [{ eClass: 'Bogus', id: 'f' }] },
        },
        'InvalidObject',
      ],
      [
        { ...inverse, images: { remove: [], add: [{ path: 'images/\u0001.png', data: 'AAAA' }] } },
        'UnsupportedImage',
      ],
    ];
    for (const [operation, code] of cases) {
      const answer = await operate(app(), operation, { modelId: 'm3' });
      expect(answer.statusCode).toBe(400);
      expect(answer.json()).toMatchObject({ code });
    }
  });

  it('refuses a replaceModel with a text that a model file cannot hold, writing nothing', async () => {
    const response = await importInto('m3', new Uint8Array(readFileSync(IMPORTER_TEST)));
    const inverse = response.json<Answer>().inverse as Extract<Operation, { type: 'replaceModel' }>;
    const before = await exported('m3');
    type Element = Record<string, unknown> & { id: string };
    const changed = (edit: (element: Element) => void) => {
      const model = structuredClone(inverse.model) as unknown as {
        folders: { elements: Element[] }[];
      };
      const element = model.folders.flatMap((folder) => folder.elements)[0];
      if (element === undefined) {
        throw new Error('The model has no element');
      }
      edit(element);
      return { element: element.id, model: model as unknown as Record<string, unknown> };
    };
    const cases: [string, ReturnType<typeof changed>][] = [
      ['name', changed((element) => (element.name = 'a\u0001b'))],
      ['documentation', changed((element) => (element.documentation = 'line\u000b'))],
      [
        'properties[0].value',
        changed(
          (element) => (element.properties = [{ eClass: 'Property', key: 'k', value: '\ud800' }]),
        ),
      ],
      [
        'features[0].name',
        changed(
          (element) => (element.features = [{ eClass: 'Feature', name: '\uffff', value: 'v' }]),
        ),
      ],
    ];
    for (const [field, { element, model }] of cases) {
      const answer = await operate(app(), { ...inverse, model }, { modelId: 'm3' });
      expect(answer.statusCode, answer.body.slice(0, 300)).toBe(400);
      expect(answer.json(), field).toMatchObject({ code: 'InvalidText' });
      expect(answer.json<{ message: string }>().message).toContain(
        `The ${field} of object ${element} holds the character`,
      );
    }
    // The model's own texts too.
    const purpose = await operate(
      app(),
      { ...inverse, model: { ...inverse.model, purpose: 'x\u001f' } },
      { modelId: 'm3' },
    );
    expect(purpose.statusCode).toBe(400);
    expect(purpose.json<{ message: string }>().message).toContain(
      'The purpose of the model holds the character U+001F',
    );
    expect(compareModels(before, await exported('m3'))).toEqual([]);
    // The content as it was is taken.
    expect((await operate(app(), inverse, { modelId: 'm3' })).statusCode).toBe(200);
  });

  it('refuses an XML 1.1 file with a text that a model file cannot hold, writing nothing', async () => {
    const before = await exported('m3');
    // XML 1.1 holds the character as a reference; XML 1.0, which Archi writes, does not.
    const file = readFileSync(IMPORTER_TEST, 'utf8')
      .replace('<?xml version="1.0"', '<?xml version="1.1"')
      .replace('name="BA1"', 'name="BA&#1;1"');
    expect(file).toContain('BA&#1;1');
    const response = await importInto('m3', new TextEncoder().encode(file), '?update=true');
    expect(response.statusCode, response.body.slice(0, 300)).toBe(400);
    expect(response.json()).toMatchObject({
      code: 'InvalidText',
      message:
        'The name of object 5dde26f7-9d5e-4685-aada-5d66ad27bdb0 holds the character U+0001, ' +
        'which an .archimate file cannot hold',
    });
    expect(compareModels(before, await exported('m3'))).toEqual([]);
  });

  it('refuses an import into a model that holds such a text already, writing nothing', async () => {
    // The choice of ADR-0014 (issue #445): a text that the stored model holds is asked too, as
    // white space in an ID is, not exempted as the rules of an address are for a stored ID.
    const before = await app().inject({ method: 'GET', url: '/api/models/m4/export' });
    expect(before.statusCode).toBe(200);
    const message =
      'The name of object 651 holds the character U+0001, which an .archimate file cannot hold';
    const response = await importInto('m4', new Uint8Array(readFileSync(IMPORTER_TEST)));
    expect(response.statusCode, response.body.slice(0, 300)).toBe(400);
    expect(response.json()).toMatchObject({ code: 'InvalidText', message });
    const csv = await operate(
      app(),
      { type: 'importCsv', elements: '"ID","Type","Name","Documentation","Specialization"\n' },
      { modelId: 'm4' },
    );
    expect(csv.statusCode, csv.body.slice(0, 300)).toBe(400);
    expect(csv.json()).toMatchObject({ code: 'InvalidText', message });
    const after = await app().inject({ method: 'GET', url: '/api/models/m4/export' });
    expect(after.body).toBe(before.body);
  });

  it('undoes a replaceModel that gives an image other bytes, back to the bytes it had', async () => {
    const zipped = new URL(
      'com.archimatetool.editor.tests/testdata/models/model_zipped.archimate',
      ARCHI_TESTS,
    );
    const created = await app().inject({ method: 'POST', url: '/api/models', payload: {} });
    const { id } = created.json<{ id: string }>();
    const imported = await importInto(id, new Uint8Array(readFileSync(zipped)));
    expect(imported.statusCode).toBe(200);
    const { expected } = imported.json<Answer>().inverse as Extract<
      Operation,
      { type: 'replaceModel' }
    >;
    const exportedFile = loadArchimateFile(
      new Uint8Array(
        (await app().inject({ method: 'GET', url: `/api/models/${id}/export` })).rawPayload,
      ),
    );
    const [path, original] = [...exportedFile.images][0] ?? ['', new Uint8Array()];
    expect(path).not.toBe('');
    const image = async () =>
      new Uint8Array(
        (
          await app().inject({
            method: 'GET',
            url: `/api/models/${id}/image?path=${encodeURIComponent(path)}`,
          })
        ).rawPayload,
      );
    const changed = await operate(
      app(),
      {
        type: 'replaceModel',
        expected,
        model: exportedFile.model as unknown as Record<string, unknown>,
        images: { remove: [], add: [{ path, data: Buffer.from([1, 2, 3]).toString('base64') }] },
      },
      { modelId: id },
    );
    expect(changed.statusCode).toBe(200);
    expect([...(await image())]).toEqual([1, 2, 3]);
    const undo = await operate(app(), changed.json<Answer>().inverse, { modelId: id });
    expect(undo.statusCode).toBe(200);
    expect(undo.json<Answer>().changed).toBe(true);
    expect(await image()).toEqual(original);
  });

  it('refuses a replaceModel whose model changed since, with 409', async () => {
    const response = await importInto('m3', new Uint8Array(readFileSync(IMPORTER_TEST)));
    const inverse = response.json<Answer>().inverse;
    // Another edit in between: a rename of the model.
    const rename = await operate(
      app(),
      {
        type: 'setPurpose',
        purpose: 'Changed in between',
        expected: await (async () => {
          const versions = await app().inject({ method: 'GET', url: '/api/models/m3' });
          return versions.json<{ version: string }>().version;
        })(),
      },
      { modelId: 'm3' },
    );
    expect(rename.statusCode).toBe(200);
    const undo = await operate(app(), inverse, { modelId: 'm3' });
    expect(undo.statusCode).toBe(409);
    expect(undo.json()).toMatchObject({ code: 'ConflictingChange' });
  });
});
