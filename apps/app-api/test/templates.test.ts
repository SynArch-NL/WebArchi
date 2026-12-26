// The template routes (iteration 17): Save As Template with new IDs and the web's thumbnails, the
// list without the models, the thumbnails, the .architemplate download and upload, the name and
// description, the delete, a new model from a stored template or from a file, and the refusals.

import { readFileSync } from 'node:fs';

import {
  MAX_OBJECT_DEPTH,
  MAX_XML_DEPTH,
  loadArchimateFile,
  serializeArchimateXml,
} from '@webarchi/archimate-io';
import {
  ARCHI_MODEL_VERSION,
  RDF_TERMS,
  checkModel,
  visitModel,
  type ArchimateModel,
} from '@webarchi/core';
import { readTemplate, writeTemplate } from '@webarchi/exchange';
import { nestedFoldersModel } from '@webarchi/core/testing';
import {
  TEMPLATE_TERMS,
  XSD_STRING,
  literal,
  modelIri,
  modelToTriples,
  templateToTriples,
  type RdfTriple,
} from '@webarchi/model-rdf';
import { strToU8, zipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { grantGone } from './fixed-owner.ts';
import { withDeclaredSize } from './forged-archive.ts';
import { READ_CHECK_CALLS } from '../src/models/one-state.ts';
import { TEMPLATE_MODEL_CHECK_MESSAGE } from '../src/models/templates.ts';
import { BASE_IRI, IMPORT_MAX_BYTES, operationsApp, type OperationsApp } from './operations-app.ts';

const MODEL = new URL(
  '../../../archi-master/tests/com.archimatetool.editor.tests/testdata/models/model_zipped.archimate',
  import.meta.url,
);
const INSTALLED = new URL(
  '../../../archi-master/com.archimatetool.templates/templates/customizable-report.architemplate',
  import.meta.url,
);
/** A model with problems of Archi's model checker. */
const EDGE_CASES = new URL(
  '../../../packages/archimate-io/test/fixtures/archi-5.5/edge-cases.archimate',
  import.meta.url,
);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

const original = loadArchimateFile(new Uint8Array(readFileSync(MODEL)));

let context: OperationsApp | undefined;

function built(): OperationsApp {
  if (context === undefined) {
    throw new Error('The app was not built; see the beforeAll failure.');
  }
  return context;
}

const app = () => built().app;

beforeAll(async () => {
  context = await operationsApp([['m1', { ...original.model, version: ARCHI_MODEL_VERSION }]], {
    images: { m1: original.images },
    now: () => new Date('2026-10-18T10:00:00.000Z'),
    grantedButGone: ['nothing'],
  });
});

afterAll(async () => {
  await context?.app.close();
});

function idsOf(model: ArchimateModel): string[] {
  const ids: string[] = [];
  visitModel(model, (object) => {
    const { id } = object as { readonly id?: unknown };
    if (typeof id === 'string') {
      ids.push(id);
    }
  });
  return ids;
}

interface Summary {
  id: string;
  name: string;
  description: string;
  modelName: string;
  thumbnails: number[];
  keyThumbnail?: number;
  source?: string;
  createdAt?: string;
}

async function saveAsTemplate(body: Record<string, unknown>) {
  return app().inject({ method: 'POST', url: '/api/templates', payload: body });
}

function postFile(url: string, bytes: Uint8Array) {
  return app().inject({
    method: 'POST',
    url,
    headers: { 'content-type': 'application/octet-stream' },
    payload: Buffer.from(bytes),
  });
}

async function exportedModel(modelId: string) {
  const response = await app().inject({ method: 'GET', url: `/api/models/${modelId}/export` });
  expect(response.statusCode).toBe(200);
  return loadArchimateFile(new Uint8Array(response.rawPayload));
}

describe('Save As Template', () => {
  it("stores a copy with new IDs, the thumbnails, and Archi's key thumbnail", async () => {
    const response = await saveAsTemplate({
      modelId: 'm1',
      name: 'My template',
      description: 'About it',
      thumbnails: [
        { number: 1, png: PNG.toString('base64') },
        { number: 2, png: PNG.toString('base64') },
      ],
    });
    expect(response.statusCode).toBe(201);
    const summary = response.json<Summary>();
    expect(response.headers.location).toBe(`/api/templates/${summary.id}`);
    expect(summary).toMatchObject({
      name: 'My template',
      description: 'About it',
      modelName: original.model.name,
      thumbnails: [1, 2],
      keyThumbnail: 1,
      createdAt: '2026-10-18T10:00:00.000Z',
    });

    // Listed with the templates, not with the models.
    const templates = (await app().inject({ method: 'GET', url: '/api/templates' })).json<{
      items: Summary[];
    }>().items;
    expect(templates.map((item) => item.id)).toContain(summary.id);
    const models = (await app().inject({ method: 'GET', url: '/api/models' })).json<{
      items: { id: string }[];
    }>().items;
    expect(models.map((item) => item.id)).not.toContain(summary.id);
    expect(
      (await app().inject({ method: 'GET', url: `/api/templates/${summary.id}` })).json<Summary>(),
    ).toEqual(summary);

    // The thumbnails as PNG.
    const thumbnail = await app().inject({
      method: 'GET',
      url: `/api/templates/${summary.id}/thumbnails/2`,
    });
    expect(thumbnail.statusCode).toBe(200);
    expect(thumbnail.headers['content-type']).toBe('image/png');
    expect(Buffer.from(thumbnail.rawPayload)).toEqual(PNG);
    const missing = await app().inject({
      method: 'GET',
      url: `/api/templates/${summary.id}/thumbnails/3`,
    });
    expect(missing.statusCode).toBe(404);

    // The copy: the same model with other IDs, and its images.
    const copy = await exportedModel(summary.id);
    expect(copy.modelCheck).toEqual([]);
    const before = idsOf(original.model);
    const after = idsOf(copy.model);
    expect(after).toHaveLength(before.length);
    expect(after.filter((id) => before.includes(id))).toEqual([]);
    expect([...copy.images.keys()].sort()).toEqual([...original.images.keys()].sort());
  });

  it('refuses a template without a name, a thumbnail that is no PNG or comes twice, and an unknown model', async () => {
    const blank = await saveAsTemplate({ modelId: 'm1', name: '  ' });
    expect([blank.statusCode, blank.json<{ code: string }>().code]).toEqual([400, 'InvalidName']);
    expect(blank.json<{ message: string }>().message).toBe('Provide a template name');
    const notPng = await saveAsTemplate({
      modelId: 'm1',
      name: 'T',
      thumbnails: [{ number: 1, png: Buffer.from('GIF89a').toString('base64') }],
    });
    expect(notPng.json<{ code: string }>().code).toBe('InvalidThumbnail');
    const twice = await saveAsTemplate({
      modelId: 'm1',
      name: 'T',
      thumbnails: [
        { number: 1, png: PNG.toString('base64') },
        { number: 1, png: PNG.toString('base64') },
      ],
    });
    expect(twice.json<{ code: string }>().code).toBe('InvalidThumbnail');
    const unknown = await saveAsTemplate({ modelId: 'nothing', name: 'T' });
    expect([unknown.statusCode, unknown.json<{ code: string }>().code]).toEqual([
      404,
      'ModelNotFound',
    ]);
  });

  it('refuses a thumbnail whose base64 lacks its padding, as an image of an operation is refused', async () => {
    const padded = PNG.toString('base64');
    expect(padded).toMatch(/=$/);

    const refused = await saveAsTemplate({
      modelId: 'm1',
      name: 'T',
      thumbnails: [{ number: 2, png: padded.replace(/=+$/, '') }],
    });

    expect(refused.statusCode).toBe(400);
    expect(refused.json<{ code: string; message: string }>()).toMatchObject({
      code: 'InvalidThumbnail',
      message: 'The thumbnail 2 is not base64',
    });
  });
});

describe('template files', () => {
  it('downloads a template as Archi saves it, and adds it again with its IDs', async () => {
    const saved = (
      await saveAsTemplate({
        modelId: 'm1',
        name: 'Round trip',
        description: '',
        thumbnails: [{ number: 1, png: PNG.toString('base64') }],
      })
    ).json<Summary>();
    const download = await app().inject({
      method: 'GET',
      url: `/api/templates/${saved.id}/export`,
    });
    expect(download.statusCode).toBe(200);
    expect(download.headers['content-disposition']).toContain(
      'filename="Round trip.architemplate"',
    );
    const bytes = new Uint8Array(download.rawPayload);
    const file = readTemplate(bytes);
    expect(file.manifest).toEqual({
      name: 'Round trip',
      description: '',
      keyThumbnail: 'Thumbnails/1.png',
    });
    expect([...file.thumbnails.keys()]).toEqual([1]);
    const model = loadArchimateFile(file.modelFile);
    expect(model.modelCheck).toEqual([]);

    const added = await postFile('/api/templates/import?fileName=rt.architemplate', bytes);
    expect(added.statusCode).toBe(201);
    const summary = added.json<Summary>();
    expect(summary).toMatchObject({
      name: 'Round trip',
      description: '',
      thumbnails: [1],
      keyThumbnail: 1,
      source: 'rt.architemplate',
    });
    // A template file keeps its IDs; a new model from it gets new ones.
    expect(idsOf((await exportedModel(summary.id)).model)).toEqual(idsOf(model.model));
  });

  it("adds Archi's installed template", async () => {
    const added = await postFile('/api/templates/import', new Uint8Array(readFileSync(INSTALLED)));
    expect(added.statusCode).toBe(201);
    expect(added.json<Summary>()).toMatchObject({
      name: 'Customizable Report (with tag support)',
      thumbnails: [1, 2],
      keyThumbnail: 1,
    });
  });

  it("refuses a file that is no template, with Archi's message", async () => {
    const missing = await postFile('/api/templates/import', new Uint8Array(readFileSync(MODEL)));
    expect(missing.statusCode).toBe(400);
    expect(missing.json<{ code: string; message: string }>()).toMatchObject({
      code: 'InvalidFile',
      message: 'Template manifest is missing.',
    });
  });

  it('refuses a template whose model Archi would not save, in the words for a template', async () => {
    const file = zipSync({
      'manifest.xml': strToU8('<manifest type="model"><name>T</name></manifest>'),
      'model.archimate': new Uint8Array(readFileSync(EDGE_CASES)),
    });

    const refused = await postFile('/api/templates/import', file);
    // The same file opened as a new model is refused in the words for a model.
    const asModel = await postFile('/api/models/import', file);

    expect(refused.statusCode).toBe(400);
    expect(refused.json()).toMatchObject({
      code: 'ModelCheckFailed',
      message: TEMPLATE_MODEL_CHECK_MESSAGE,
    });
    expect(refused.json<{ issues: unknown[] }>().issues).not.toEqual([]);
    expect(asModel.statusCode).toBe(400);
    expect(asModel.json<{ code: string; message: string }>().code).toBe('ModelCheckFailed');
    expect(asModel.json<{ code: string; message: string }>().message).not.toBe(
      TEMPLATE_MODEL_CHECK_MESSAGE,
    );
  });

  it('refuses a template that declares more than the limit when unpacked, and one whose model does (#294)', async () => {
    const stored = () => context?.healthyData.stored().length;
    const before = stored();
    const manifest = strToU8('<manifest type="model"><name>T</name></manifest>');
    const HUGE = 3 * 1024 * 1024 * 1024;
    // Some hundred bytes that declare 3 GiB: refused before the entry is unpacked or read.
    const outer = await postFile(
      '/api/templates/import',
      withDeclaredSize(
        zipSync({ 'manifest.xml': manifest, 'model.archimate': strToU8('not XML') }),
        'model.archimate',
        HUGE,
      ),
    );
    expect(outer.statusCode).toBe(400);
    expect(outer.json()).toMatchObject({
      code: 'InvalidFile',
      message: `The template is larger than ${String(IMPORT_MAX_BYTES)} bytes when unpacked.`,
      issues: [{ code: 'TemplateTooLarge' }],
    });
    // The model file inside a template may be an archive itself, held to the same limit.
    const inner = withDeclaredSize(zipSync({ 'model.xml': strToU8('not XML') }), 'model.xml', HUGE);
    const nested = await postFile(
      '/api/templates/import',
      zipSync({ 'manifest.xml': manifest, 'model.archimate': inner }),
    );
    expect(nested.statusCode).toBe(400);
    const message = `The archive is larger than ${String(IMPORT_MAX_BYTES)} bytes when unpacked.`;
    expect(nested.json()).toMatchObject({
      code: 'InvalidFile',
      // The limit is WebArchi's own, so the answer does not say that Archi cannot open the file.
      message,
      issues: [{ code: 'ArchiveTooLarge', message }],
    });
    expect(stored()).toBe(before);
  });

  it('refuses a template whose model nests deeper than the readers take (#290)', async () => {
    const installed = readTemplate(new Uint8Array(readFileSync(INSTALLED)));
    const deep = writeTemplate({
      ...installed,
      modelFile: new TextEncoder().encode(
        serializeArchimateXml(nestedFoldersModel(MAX_XML_DEPTH - 1)),
      ),
    });
    const refused = await postFile('/api/templates/import', deep);
    expect(refused.statusCode).toBe(400);
    expect(refused.json()).toMatchObject({
      code: 'InvalidFile',
      // The limit is WebArchi's own, so the answer does not say that Archi cannot open the file.
      message: 'The file nests its elements deeper than 256 levels.',
      issues: [{ code: 'NestingTooDeep' }],
    });
    // The same file opened as a model, which the import of a model takes too.
    const asModel = await postFile('/api/models/import', deep);
    expect(asModel.statusCode).toBe(400);
    expect(asModel.json()).toMatchObject({
      code: 'InvalidFile',
      message: 'The file nests its elements deeper than 256 levels.',
      issues: [{ code: 'NestingTooDeep' }],
    });
  });

  it('refuses a template whose objects lie deeper than an edit may leave them (#360)', async () => {
    const installed = readTemplate(new Uint8Array(readFileSync(INSTALLED)));
    const deep = writeTemplate({
      ...installed,
      modelFile: new TextEncoder().encode(
        serializeArchimateXml(nestedFoldersModel(MAX_OBJECT_DEPTH - 1)),
      ),
    });
    const refused = await postFile('/api/templates/import', deep);
    expect(refused.statusCode).toBe(400);
    expect(refused.json()).toMatchObject({
      code: 'InvalidFile',
      issues: [{ code: 'NestingTooDeep' }],
    });
    expect(refused.json<{ message: string }>().message).toMatch(
      new RegExp(
        `^Object nested-${String(MAX_OBJECT_DEPTH - 1)} lies ${String(MAX_OBJECT_DEPTH + 1)} levels deep in a model file`,
      ),
    );
    // The same file opened as a model, which the import of a model takes too.
    const asModel = await postFile('/api/models/import', deep);
    expect(asModel.statusCode).toBe(400);
    expect(asModel.json()).toMatchObject({
      code: 'InvalidFile',
      issues: [{ code: 'NestingTooDeep' }],
    });
  });
});

describe('a template with a text that a model file cannot hold (#445)', () => {
  it('is refused as a template and as a new model, naming the object and the field', async () => {
    // XML 1.1 holds a control character as a reference; XML 1.0, which Archi writes, does not, so
    // the export would drop it.
    const installed = readTemplate(new Uint8Array(readFileSync(INSTALLED)));
    const xml = new TextDecoder()
      .decode(installed.modelFile)
      .replace('<?xml version="1.0"', '<?xml version="1.1"')
      .replace(/(<element [^>]*?name=")([^"]*)"/, '$1$2&#1;"');
    expect(xml).toContain('&#1;');
    const file = writeTemplate({ ...installed, modelFile: new TextEncoder().encode(xml) });
    const before = await app().inject({ method: 'GET', url: '/api/templates' });
    const message =
      /^The name of object \S+ holds the character U\+0001, which an \.archimate file cannot hold$/;
    const refused = await postFile('/api/templates/import', file);
    expect(refused.statusCode, refused.body.slice(0, 300)).toBe(400);
    expect(refused.json()).toMatchObject({ code: 'InvalidText' });
    expect(refused.json<{ message: string }>().message).toMatch(message);
    const asModel = await postFile('/api/models/import', file);
    expect(asModel.statusCode, asModel.body.slice(0, 300)).toBe(400);
    expect(asModel.json()).toMatchObject({ code: 'InvalidText' });
    expect(asModel.json<{ message: string }>().message).toMatch(message);
    const after = await app().inject({ method: 'GET', url: '/api/templates' });
    expect(after.json()).toEqual(before.json());
  });
  it('is refused by the ID that it is stored under when it is copied with new IDs', async () => {
    // A model and a template as an earlier version, which asked no text of a whole model, could
    // store them: the name of View1 holds U+0001. Save As Template and a new model from the
    // template copy them with new IDs; the refusal names the stored ID, which an edit can find.
    const model = { ...original.model, version: ARCHI_MODEL_VERSION };
    const withControlCharacter = (triples: RdfTriple[]) =>
      triples.map((triple) =>
        triple.object.termType === 'literal' && triple.object.value === 'View1'
          ? { ...triple, object: { ...triple.object, value: 'View\u00011' } }
          : triple,
      );
    const stored = await operationsApp([], {
      stored: [
        ...withControlCharacter(modelToTriples(model, { baseIri: BASE_IRI, modelId: 'm9' })),
        ...withControlCharacter(
          templateToTriples(
            model,
            { baseIri: BASE_IRI, modelId: 't9' },
            { name: 'Stored', description: '' },
          ),
        ),
      ],
    });
    try {
      const message =
        'The name of object id-9e7f2e0dbf484497b1e0f3937033e5cb holds the character U+0001, ' +
        'which an .archimate file cannot hold';
      const saved = await stored.app.inject({
        method: 'POST',
        url: '/api/templates',
        payload: { modelId: 'm9', name: 'Copy' },
      });
      expect(saved.statusCode, saved.body.slice(0, 300)).toBe(400);
      expect(saved.json()).toMatchObject({ code: 'InvalidText', message });
      const created = await stored.app.inject({
        method: 'POST',
        url: '/api/models',
        payload: { templateId: 't9' },
      });
      expect(created.statusCode, created.body.slice(0, 300)).toBe(400);
      expect(created.json()).toMatchObject({ code: 'InvalidText', message });
    } finally {
      await stored.app.close();
    }
  });
});

describe('the name and description, and the delete', () => {
  it("changes them as Archi's template manager does, and deletes the template", async () => {
    const { id } = (
      await saveAsTemplate({ modelId: 'm1', name: 'Before', description: 'D' })
    ).json<Summary>();
    const changed = await app().inject({
      method: 'PATCH',
      url: `/api/templates/${id}`,
      payload: { name: 'After', description: '' },
    });
    expect(changed.statusCode).toBe(200);
    expect(changed.json<Summary>()).toMatchObject({
      name: 'After',
      description: '',
      thumbnails: [],
    });
    expect(changed.json<Summary>().keyThumbnail).toBeUndefined();

    const deleted = await app().inject({ method: 'DELETE', url: `/api/templates/${id}` });
    expect(deleted.statusCode).toBe(204);
    // The owner's grant went with the template; with one that was given meanwhile, it is not found.
    grantGone(built().healthyData, BASE_IRI, id);
    for (const [method, url] of [
      ['GET', `/api/templates/${id}`],
      ['GET', `/api/templates/${id}/export`],
      ['DELETE', `/api/templates/${id}`],
    ] as const) {
      const response = await app().inject({ method, url });
      expect([response.statusCode, response.json<{ code: string }>().code]).toEqual([
        404,
        'TemplateNotFound',
      ]);
    }
    const patch = await app().inject({
      method: 'PATCH',
      url: `/api/templates/${id}`,
      payload: { name: 'X' },
    });
    expect(patch.statusCode).toBe(404);
    // A model is no template.
    const model = await app().inject({ method: 'GET', url: '/api/templates/m1' });
    expect(model.statusCode).toBe(404);
  });
});

describe('a new model from a template', () => {
  it('copies the template\'s model with new IDs and the name "(new) <name>"', async () => {
    const template = (await saveAsTemplate({ modelId: 'm1', name: 'Source' })).json<Summary>();
    const created = await app().inject({
      method: 'POST',
      url: '/api/models',
      payload: { templateId: template.id },
    });
    expect(created.statusCode).toBe(201);
    const { id, name } = created.json<{ id: string; name: string }>();
    expect(name).toBe(`(new) ${original.model.name}`);
    const fromTemplate = await exportedModel(id);
    const templateModel = await exportedModel(template.id);
    expect(checkModel(fromTemplate.model)).toEqual([]);
    expect(
      idsOf(fromTemplate.model).filter((each) => idsOf(templateModel.model).includes(each)),
    ).toEqual([]);
    expect([...fromTemplate.images.keys()].sort()).toEqual([...original.images.keys()].sort());

    const unknown = await app().inject({
      method: 'POST',
      url: '/api/models',
      payload: { templateId: 'nothing' },
    });
    expect([unknown.statusCode, unknown.json<{ code: string }>().code]).toEqual([
      404,
      'TemplateNotFound',
    ]);
  });

  it("opens an .architemplate file as a new model, as Archi's Open... does", async () => {
    const response = await postFile(
      '/api/models/import?fileName=report.architemplate',
      new Uint8Array(readFileSync(INSTALLED)),
    );
    expect(response.statusCode).toBe(201);
    const { id, name } = response.json<{ id: string; name: string }>();
    // The model of Archi's template has no name.
    expect(name).toBe('(new) ');
    const file = readTemplate(new Uint8Array(readFileSync(INSTALLED)));
    const stored = await exportedModel(id);
    const ids = idsOf(loadArchimateFile(file.modelFile).model);
    expect(idsOf(stored.model)).toHaveLength(ids.length);
    expect(idsOf(stored.model).filter((each) => ids.includes(each))).toEqual([]);
    // Listed as a model, not as a template.
    const templates = (await app().inject({ method: 'GET', url: '/api/templates' })).json<{
      items: Summary[];
    }>().items;
    expect(templates.map((item) => item.id)).not.toContain(id);
  });
});

describe('reads', () => {
  it('write nothing', async () => {
    const { id } = (
      await saveAsTemplate({
        modelId: 'm1',
        name: 'Read',
        thumbnails: [{ number: 1, png: PNG.toString('base64') }],
      })
    ).json<Summary>();
    const before = context?.healthyData.stored().length;
    for (const url of [
      '/api/templates',
      `/api/templates/${id}`,
      `/api/templates/${id}/thumbnails/1`,
      `/api/templates/${id}/export`,
    ]) {
      expect((await app().inject({ method: 'GET', url })).statusCode).toBe(200);
    }
    expect(context?.healthyData.stored().length).toBe(before);
  });
});

describe("the read of a template's model (ADR-0011)", () => {
  const TEMPLATE = modelIri(BASE_IRI, 't1');
  let own: OperationsApp;
  /** A write of another client, before the call of a request with this number, from 1. */
  let write: { readonly before: number; readonly run: () => void } | undefined;
  let calls = 0;

  beforeAll(async () => {
    const model = { ...original.model, version: ARCHI_MODEL_VERSION };
    own = await operationsApp([['m1', model]], {
      images: { m1: original.images },
      stored: templateToTriples(
        model,
        { baseIri: BASE_IRI, modelId: 't1', images: original.images },
        { name: 'Stored', description: '' },
      ),
      beforeCall: () => {
        calls += 1;
        if (calls === write?.before) {
          write.run();
        }
        return Promise.resolve();
      },
    });
    // The app looks the owner up, and the owner's role on each ID, at the first request, and keeps
    // both: the calls counted from here on are those of the routes.
    for (const id of ['m1', 't1', 'not-stored']) {
      await own.app.inject({ url: `/api/templates/${id}` });
    }
  });
  afterAll(async () => {
    await own.app.close();
  });

  /** The two routes that read a template's model. */
  const ROUTES = {
    'the download': (id: string) => ({
      method: 'GET' as const,
      url: `/api/templates/${id}/export`,
    }),
    'a new model from it': (id: string) => ({
      method: 'POST' as const,
      url: '/api/models',
      payload: { templateId: id },
    }),
  };

  /** Sends a request, with a write before one of its calls, and counts its calls. */
  async function counted(
    request: ReturnType<(typeof ROUTES)[keyof typeof ROUTES]>,
    during?: NonNullable<typeof write>,
  ) {
    calls = 0;
    write = during;
    try {
      const response = await own.app.inject(request);
      return { response, calls };
    } finally {
      write = undefined;
    }
  }

  it.each(Object.entries(ROUTES))(
    "reads the template's mark first for %s: an ID without one is answered after that call",
    async (_name, route) => {
      const stored = JSON.stringify(own.healthyData.stored());
      for (const id of ['m1', 'not-stored']) {
        const refused = await counted(route(id));
        expect(refused.response.statusCode, id).toBe(404);
        expect(refused.response.json(), id).toMatchObject({
          code: 'TemplateNotFound',
          message: `No template ${id} is stored`,
        });
        expect(refused.calls, id).toBe(1);
      }
      expect(JSON.stringify(own.healthyData.stored())).toBe(stored);
    },
  );

  it('takes the calls of the check and one per page for the download', async () => {
    const download = await counted(ROUTES['the download']('t1'));
    expect(download.response.statusCode).toBe(200);
    // The first read of the check is the one that found the mark; the model fits in one page.
    expect(download.calls).toBe(READ_CHECK_CALLS + 1);
  });

  it("answers the mark of the state that it read, after a write behind the mark's read", async () => {
    const renamed = await counted(ROUTES['the download']('t1'), {
      before: 2,
      run: () => {
        own.healthyData.remove(
          ({ subject, predicate }) => subject === TEMPLATE && predicate === TEMPLATE_TERMS.name,
        );
        own.healthyData.insert([
          {
            subject: TEMPLATE,
            predicate: TEMPLATE_TERMS.name,
            object: literal('Renamed', XSD_STRING),
          },
        ]);
      },
    });
    expect(renamed.response.statusCode).toBe(200);
    expect(renamed.response.headers['content-disposition']).toContain('Renamed.architemplate');
    expect(readTemplate(new Uint8Array(renamed.response.rawPayload)).manifest.name).toBe('Renamed');
    // The page and the own triples once more, as the write came between them.
    expect(renamed.calls).toBe(READ_CHECK_CALLS + 1 + 2);
  });

  it.each(Object.entries(ROUTES))(
    'finds no template for %s when its mark is gone in the state that it read',
    async (_name, route) => {
      const mark = own.healthyData
        .stored()
        .map(({ triple }) => triple)
        .filter(
          ({ subject, predicate, object }) =>
            subject === TEMPLATE &&
            predicate === RDF_TERMS.type &&
            object.value === TEMPLATE_TERMS.templateClass,
        );
      expect(mark).toHaveLength(1);
      const gone = await counted(route('t1'), {
        before: 2,
        run: () => {
          own.healthyData.remove((triple) => mark.includes(triple));
        },
      });
      own.healthyData.insert(mark);
      expect(gone.response.statusCode).toBe(404);
      expect(gone.response.json()).toMatchObject({ code: 'TemplateNotFound' });
      expect(gone.calls).toBe(READ_CHECK_CALLS + 1 + 2);
    },
  );
});

describe('a template edited through the model routes', () => {
  async function stillATemplate(id: string) {
    const listed = (await app().inject({ method: 'GET', url: '/api/templates' })).json<{
      items: Summary[];
    }>().items;
    const template = listed.find((item) => item.id === id);
    expect(template).toBeDefined();
    expect(template?.thumbnails).toEqual([1]);
    const models = (await app().inject({ method: 'GET', url: '/api/models' })).json<{
      items: { id: string }[];
    }>().items;
    expect(models.map((item) => item.id)).not.toContain(id);
  }

  async function version(id: string): Promise<string> {
    return (await app().inject({ method: 'GET', url: `/api/models/${id}` })).json<{
      version: string;
    }>().version;
  }

  async function apply(id: string, operation: Record<string, unknown>) {
    const response = await app().inject({
      method: 'POST',
      url: `/api/models/${id}/operations`,
      payload: { operation },
    });
    expect(response.statusCode).toBe(200);
    return response.json<{ inverse: Record<string, unknown> }>().inverse;
  }

  it('stays a template with its thumbnails through an import, a CSV import, an edit, and their undo', async () => {
    const { id } = (
      await saveAsTemplate({
        modelId: 'm1',
        name: 'Edited',
        thumbnails: [{ number: 1, png: PNG.toString('base64') }],
      })
    ).json<Summary>();
    const exported = await app().inject({ method: 'GET', url: `/api/models/${id}/export` });
    const file = Buffer.from(exported.rawPayload).toString('base64');

    const undoImport = await apply(id, {
      type: 'importModel',
      file,
      update: false,
      updateAll: false,
    });
    await stillATemplate(id);
    await apply(id, undoImport);
    await stillATemplate(id);

    const undoCsv = await apply(id, {
      type: 'importCsv',
      elements:
        '"ID","Type","Name","Documentation","Specialization"\r\n"csv-1","BusinessActor","Added","",""',
    });
    await stillATemplate(id);
    await apply(id, undoCsv);
    await stillATemplate(id);

    const undoPurpose = await apply(id, {
      type: 'setPurpose',
      purpose: 'Changed',
      expected: await version(id),
    });
    await stillATemplate(id);
    await apply(id, undoPurpose);
    await stillATemplate(id);
  });
});
