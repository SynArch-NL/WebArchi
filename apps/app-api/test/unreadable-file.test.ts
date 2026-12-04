// A file or an ID that the readers and the mapping cannot handle is refused with a reason code,
// never answered as a failure of the app-api (issue #326): the IDs that no address, IRI, or file
// can hold, by every way in which an ID comes in; an exchange file that the XML library cannot
// validate; and the text that a model file loses, with its warning. What an ID may hold is
// carried, and reached by its address.

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import { visitModel } from '@webarchi/core';
import { writeTemplate } from '@webarchi/exchange';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { ModelImportResponse } from '../src/models/contract.ts';
import type { Operation, OperationResult } from '../src/models/operations-contract.ts';
import { operate, operationsApp, type OperationsApp } from './operations-app.ts';

const ARCHISURANCE = new URL(
  '../../../archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  import.meta.url,
);
const archisurance = loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;
let businessFolder = '';
let viewsFolder = '';
let anElement = '';
visitModel(archisurance, (object) => {
  const { id, type } = object as { id?: string; type?: string };
  if (object.eClass === 'Folder' && type === 'business') {
    businessFolder = id ?? '';
  }
  if (object.eClass === 'Folder' && type === 'diagrams') {
    viewsFolder = id ?? '';
  }
  if (object.eClass === 'BusinessActor' && anElement === '') {
    anElement = id ?? '';
  }
});

const escapeXml = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');

/** A model file with one element, with the given ID, in the Business folder. */
function modelFile(elementId: string, options: { modelId?: string; text?: string } = {}): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<archimate:model xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:archimate="http://www.archimatetool.com/archimate" name="Unreadable" id="${escapeXml(options.modelId ?? 'model-1')}" version="5.0.0">
  <folder name="Business" id="folder-1" type="business">${options.text ?? ''}
    <element xsi:type="archimate:BusinessActor" name="Actor" id="${escapeXml(elementId)}"/>
  </folder>
</archimate:model>`;
}

/** The IDs that no object may have, with the problem that the answer names. */
const REFUSED_IDS: readonly (readonly [string, string])[] = [
  ['.', 'is a step in a path'],
  ['..', 'is a step in a path'],
  ['a'.repeat(201), 'is longer than 200 characters'],
  ['😀'.repeat(201), 'is longer than 200 characters'],
];

/** IDs that need escaping in an address, an IRI, or XML, and the longest that the contracts take. */
const CARRIED_IDS = [
  'a/b',
  '%2E',
  '%2F..%2F',
  '...',
  '.hidden',
  'é😀',
  '<&">',
  '#?=+:@',
  "!'()*;,",
  'a'.repeat(200),
  '😀'.repeat(200),
];

interface Refusal {
  readonly code: string;
  readonly message: string;
  readonly issues?: readonly { code: string; message: string; objectId?: string }[];
}

let context: OperationsApp | undefined;

function app() {
  if (context === undefined) {
    throw new Error('The app was not built; see the beforeAll failure.');
  }
  return context.app;
}

function importFile(text: string, query = '') {
  return app().inject({
    method: 'POST',
    url: `/api/models/import${query}`,
    headers: { 'content-type': 'application/octet-stream' },
    payload: Buffer.from(text),
  });
}

async function modelCount(): Promise<number> {
  const response = await app().inject({ url: '/api/models' });
  expect(response.statusCode).toBe(200);
  return response.json<{ items: unknown[] }>().items.length;
}

beforeAll(async () => {
  context = await operationsApp([['m1', archisurance]]);
}, 30_000);

afterAll(async () => {
  await context?.app.close();
});

describe('an ID that no address can hold', { timeout: 60_000 }, () => {
  it.each(REFUSED_IDS)('is refused by the import of a model file: %j', async (id, problem) => {
    const before = await modelCount();
    const response = await importFile(modelFile(id));
    expect(response.statusCode, response.body.slice(0, 300)).toBe(400);
    const refusal = response.json<Refusal>();
    expect(refusal.code).toBe('ModelCheckFailed');
    expect(refusal.issues).toHaveLength(1);
    expect(refusal.issues?.[0]).toMatchObject({ code: 'InvalidIdentifier', objectId: id });
    expect(refusal.issues?.[0]?.message).toContain(problem);
    // A long ID is not repeated whole in the sentence.
    expect(refusal.issues?.[0]?.message.length).toBeLessThan(200);
    expect(await modelCount()).toBe(before);
  });

  it('is no problem as the ID of the model itself, which no address holds', async () => {
    for (const modelId of ['.', '..', 'a'.repeat(201)]) {
      const response = await importFile(modelFile('actor-1', { modelId }));
      expect(response.statusCode, response.body.slice(0, 300)).toBe(201);
      const { id } = response.json<ModelImportResponse>();
      const exported = await app().inject({ url: `/api/models/${id}/export` });
      expect(exported.statusCode).toBe(200);
      expect(loadArchimateFile(new Uint8Array(exported.rawPayload)).model.id).toBe(modelId);
    }
  });

  it.each([
    ['createElement', { type: 'createElement', elementType: 'BusinessActor' }],
    ['createFolder', { type: 'createFolder', name: 'F' }],
  ])('is refused as the ID of a new object: %s', async (_name, operation) => {
    for (const [id, problem] of [...REFUSED_IDS.slice(0, 2), ['a b', 'contains white space']]) {
      const response = await operate(app(), {
        ...operation,
        ...(operation.type === 'createFolder' ? { parent: businessFolder } : {}),
        ...(operation.type === 'createElement' ? { folder: businessFolder } : {}),
        id,
      } as Operation);
      expect(response.statusCode, response.body.slice(0, 300)).toBe(400);
      expect(response.json<Refusal>()).toMatchObject({ code: 'InvalidObject' });
      expect(response.json<Refusal>().message).toContain(problem);
    }
  });

  it('is refused as the ID of a new view and of a new specialization', async () => {
    const view = await operate(app(), {
      type: 'createView',
      folder: viewsFolder,
      viewType: 'ArchimateDiagramModel',
      id: '..',
    });
    expect(view.statusCode, view.body.slice(0, 300)).toBe(400);
    expect(view.json<Refusal>().code).toBe('InvalidObject');
    const profile = await operate(app(), {
      type: 'createProfile',
      id: '.',
      name: 'Special',
      conceptType: 'BusinessActor',
    });
    expect(profile.statusCode, profile.body.slice(0, 300)).toBe(400);
    expect(profile.json<Refusal>().code).toBe('InvalidObject');
  });

  it('is refused as the ID of a restored object, in a compound too, which then changes nothing', async () => {
    const created = await operate(app(), {
      type: 'createElement',
      folder: businessFolder,
      elementType: 'BusinessActor',
      id: 'restore-me',
    });
    expect(created.statusCode).toBe(200);
    const deleted = await operate(app(), created.json<OperationResult>().inverse);
    expect(deleted.statusCode).toBe(200);
    const restore = deleted.json<OperationResult>().inverse;
    expect(restore.type).toBe('restore');
    const renamed = JSON.parse(
      JSON.stringify(restore).replaceAll('"restore-me"', '".."'),
    ) as Operation;
    const refused = await operate(app(), renamed);
    expect(refused.statusCode, refused.body.slice(0, 300)).toBe(400);
    expect(refused.json<Refusal>().code).toBe('InvalidObject');

    const compound = await operate(app(), {
      type: 'compound',
      operations: [
        {
          type: 'createElement',
          folder: businessFolder,
          elementType: 'BusinessActor',
          id: 'beside-it',
        },
        renamed,
      ],
    } as Operation);
    expect(compound.statusCode, compound.body.slice(0, 300)).toBe(400);
    const beside = await app().inject({ url: '/api/models/m1/concepts/beside-it' });
    expect(beside.statusCode).toBe(404);
    // The restore as the delete gave it still works.
    expect((await operate(app(), restore)).statusCode).toBe(200);
  });

  it('is refused by the import of CSV files and of another model into a model', async () => {
    const csv = await operate(app(), {
      type: 'importCsv',
      elements:
        '"ID","Type","Name","Documentation","Specialization"\r\n"..","BusinessActor","A","",""\r\n',
    });
    expect(csv.statusCode, csv.body.slice(0, 300)).toBe(400);
    expect(csv.json<Refusal>().code).toBe('ModelCheckFailed');
    expect(csv.json<Refusal>().issues).toEqual([
      expect.objectContaining({ code: 'InvalidIdentifier', objectId: '..' }),
    ]);

    const other = await operate(app(), {
      type: 'importModel',
      file: Buffer.from(modelFile('.')).toString('base64'),
      update: false,
      updateAll: false,
    });
    expect(other.statusCode, other.body.slice(0, 300)).toBe(400);
    // The file itself is one that Archi's checker here refuses, or the model that would result.
    expect(['ModelCheckFailed', 'InvalidFile']).toContain(other.json<Refusal>().code);
    expect(JSON.stringify(other.json())).toContain('InvalidIdentifier');
  });

  it('is refused in the model of a template file', async () => {
    const template = writeTemplate({
      manifest: { name: 'T', description: '' },
      modelFile: new TextEncoder().encode(modelFile('.')),
      thumbnails: new Map(),
    });
    const response = await app().inject({
      method: 'POST',
      url: '/api/templates/import?fileName=t.architemplate',
      headers: { 'content-type': 'application/octet-stream' },
      payload: Buffer.from(template),
    });
    expect(response.statusCode, response.body.slice(0, 300)).toBe(400);
    expect(response.json<Refusal>().code).toBe('ModelCheckFailed');
    expect(response.json<Refusal>().issues?.[0]).toMatchObject({ code: 'InvalidIdentifier' });
  });
});

describe('an ID that needs escaping, or is as long as an ID may be', { timeout: 60_000 }, () => {
  it.each(CARRIED_IDS)(
    'is imported, reached by its address, and exported as it was: %j',
    async (id) => {
      const imported = await importFile(modelFile(id));
      expect(imported.statusCode, imported.body.slice(0, 300)).toBe(201);
      const modelId = imported.json<ModelImportResponse>().id;
      const concept = await app().inject({
        url: `/api/models/${modelId}/concepts/${encodeURIComponent(id)}`,
      });
      expect(concept.statusCode, concept.body.slice(0, 300)).toBe(200);
      const details = concept.json<{ id: string; name: string; version: string }>();
      expect(details).toMatchObject({ id, name: 'Actor' });

      // An operation names it too.
      const renamed = await operate(
        app(),
        {
          type: 'rename',
          target: { kind: 'concept', id },
          name: 'Renamed',
          expected: details.version,
        },
        { modelId },
      );
      expect(renamed.statusCode, renamed.body.slice(0, 300)).toBe(200);

      const exported = await app().inject({ url: `/api/models/${modelId}/export` });
      expect(exported.statusCode).toBe(200);
      const ids: string[] = [];
      visitModel(loadArchimateFile(new Uint8Array(exported.rawPayload)).model, (object) => {
        if (object.eClass === 'BusinessActor') {
          ids.push((object as { id: string }).id);
        }
      });
      expect(ids).toEqual([id]);
    },
  );

  it('is taken as the ID of a new object, and reached by its address', async () => {
    for (const id of ['new/1', '😀'.repeat(200), 'n'.repeat(200)]) {
      const created = await operate(app(), {
        type: 'createElement',
        folder: businessFolder,
        elementType: 'BusinessActor',
        id,
      });
      expect(created.statusCode, created.body.slice(0, 300)).toBe(200);
      const concept = await app().inject({
        url: `/api/models/m1/concepts/${encodeURIComponent(id)}`,
      });
      expect(concept.statusCode, concept.body.slice(0, 300)).toBe(200);
    }
  });
});

describe('an ID with an unpaired surrogate', { timeout: 60_000 }, () => {
  const HALF = 'a\ud800';

  it('is refused as the ID of a new object', async () => {
    const response = await operate(app(), {
      type: 'createElement',
      folder: businessFolder,
      elementType: 'BusinessActor',
      id: HALF,
    });
    expect(response.statusCode).toBe(400);
    expect(response.json<Refusal>().code).toBe('InvalidText');
  });

  it('names no object: an operation that refers to it finds nothing, and does not fail', async () => {
    // The IRI of the object was built with encodeURIComponent, which throws on half a pair: 500.
    const inFolder = await operate(app(), {
      type: 'createElement',
      folder: HALF,
      elementType: 'BusinessActor',
    });
    expect(inFolder.statusCode, inFolder.body.slice(0, 300)).toBe(404);
    expect(inFolder.json<Refusal>().code).toBe('ObjectNotFound');

    const renamed = await operate(app(), {
      type: 'rename',
      target: { kind: 'concept', id: HALF },
      name: 'x',
      expected: 'x',
    });
    expect(renamed.statusCode, renamed.body.slice(0, 300)).toBe(404);

    const related = await operate(app(), {
      type: 'createRelationship',
      relationshipType: 'AssociationRelationship',
      source: anElement,
      target: HALF,
    });
    expect(related.statusCode, related.body.slice(0, 300)).not.toBe(500);
    expect(related.statusCode).toBeGreaterThanOrEqual(400);
  });
});

describe('an exchange file that the XML library cannot validate', () => {
  const exchange = (doctype: string, name: string) =>
    `<?xml version="1.0" encoding="UTF-8"?>${doctype}
<model xmlns="http://www.opengroup.org/xsd/archimate/3.0/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" identifier="id-1">
  <name xml:lang="en">${name}</name>
  <elements>
    <element identifier="id-2" xsi:type="BusinessRole">
      <name xml:lang="en">Role</name>
    </element>
  </elements>
</model>`;

  it('imports without a DOCTYPE', async () => {
    const response = await importFile(exchange('', 'Fine'), '?format=exchange');
    expect(response.statusCode, response.body.slice(0, 300)).toBe(201);
  });

  it.each([
    // The validation refuses what the library cannot validate; a DOCTYPE that it validates past
    // is refused by the reader after it.
    [
      'an entity that the text uses',
      '<!DOCTYPE model [<!ENTITY a "x">]>',
      '&a;',
      'SchemaViolation',
    ],
    [
      'an external entity',
      '<!DOCTYPE model [<!ENTITY a SYSTEM "dc.xsd">]>',
      '&a;',
      'SchemaViolation',
    ],
    ['no entity', '<!DOCTYPE model>', 'Fine', 'XmlError'],
  ])('answers InvalidFile for a DOCTYPE with %s', async (_what, doctype, name, problem) => {
    const before = await modelCount();
    const named = await importFile(exchange(doctype, name), '?format=exchange');
    expect(named.statusCode, named.body.slice(0, 300)).toBe(400);
    expect(named.json<Refusal>().code).toBe('InvalidFile');
    expect(named.json<Refusal>().issues?.map((issue) => issue.code)).toEqual([problem]);
    // Without its format, a file with a DOCTYPE is taken for a model file, whose reader refuses
    // the DOCTYPE itself.
    const recognised = await importFile(exchange(doctype, name));
    expect(recognised.statusCode, recognised.body.slice(0, 300)).toBe(400);
    expect(recognised.json<Refusal>().code).toBe('InvalidFile');
    expect(recognised.json<Refusal>().issues?.length).toBeGreaterThan(0);
    expect(await modelCount()).toBe(before);
  });
});

describe('text directly in the element of an object', () => {
  it('is left out by the import, with a warning', async () => {
    const response = await importFile(modelFile('actor-1', { text: 'lost text' }));
    expect(response.statusCode, response.body.slice(0, 300)).toBe(201);
    expect(response.json<ModelImportResponse>().warnings).toEqual([
      expect.objectContaining({
        code: 'UnexpectedText',
        message: "Text directly in 'folder' is left out.",
      }),
    ]);
  });
});
