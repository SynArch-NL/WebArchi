// A file or an ID that the readers and the mapping cannot handle is refused with a reason code,
// never answered as a failure of the app-api (issue #326): the IDs that no address, IRI, or file
// can hold, by every way in which an ID comes in; an exchange file that the XML library cannot
// validate; and the text that a model file loses, with its warning. What an ID may hold is
// carried, and reached by its address.

import { readFileSync } from 'node:fs';
import { request } from 'node:http';

import { loadArchimateFile } from '@webarchi/archimate-io';
import { visitModel } from '@webarchi/core';
import { writeTemplate } from '@webarchi/exchange';
import { encodeIriSegment, modelToTriples, type RdfTriple } from '@webarchi/model-rdf';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { ModelImportResponse } from '../src/models/contract.ts';
import type { Operation, OperationResult } from '../src/models/operations-contract.ts';
import {
  BASE_IRI,
  operate,
  operationsApp,
  pastAuthorization,
  versionOf,
  type OperationsApp,
} from './operations-app.ts';

// The warnings of the process from the first import on: the start of the app must give none of a
// deprecation (the last test).
const warnings: Error[] = [];
process.on('warning', (warning) => warnings.push(warning));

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

function built(): OperationsApp {
  if (context === undefined) {
    throw new Error('The app was not built; see the beforeAll failure.');
  }
  return context;
}

const app = () => built().app;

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

/**
 * The IDs of an object in a model that was stored before the rules of issue #326, each with the ID
 * of its model: the import took the first three, and the operations took all but the long one.
 */
const STORED_IDS: readonly (readonly [string, string, string])[] = [
  ['a dot', 'stored-dot', '.'],
  ['two dots', 'stored-dots', '..'],
  ['201 characters', 'stored-long', 'a'.repeat(201)],
  ['white space', 'stored-space', 'a b'],
];
const STORED_FOLDER = 'stored-folder';
const PLACEHOLDER = 'ID-OF-THE-STORED-ACTOR';

/**
 * The triples of a model with one actor with the given ID in a folder of the user, as an earlier
 * version stored them: the mapping of today refuses the ID, so the model is mapped with another
 * ID, which is then replaced in the IRIs and in `mdl:archiId`. The escaping in an IRI is unchanged.
 */
function storedTriples(modelId: string, id: string): RdfTriple[] {
  const file = `<?xml version="1.0" encoding="UTF-8"?>
<archimate:model xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:archimate="http://www.archimatetool.com/archimate" name="Stored" id="stored-model" version="5.0.0">
  <folder name="Business" id="stored-business" type="business">
    <folder name="Kept" id="${STORED_FOLDER}">
      <element xsi:type="archimate:BusinessActor" name="Actor" id="${PLACEHOLDER}"/>
    </folder>
  </folder>
</archimate:model>`;
  const { model } = loadArchimateFile(new TextEncoder().encode(file));
  const inIri = (iri: string) => iri.replaceAll(PLACEHOLDER, encodeIriSegment(id));
  return modelToTriples(model, { baseIri: BASE_IRI, modelId }).map((triple) => ({
    subject: inIri(triple.subject),
    predicate: triple.predicate,
    object:
      triple.object.termType === 'iri'
        ? { ...triple.object, value: inIri(triple.object.value) }
        : {
            ...triple.object,
            value: triple.object.value === PLACEHOLDER ? id : triple.object.value,
          },
  }));
}

/**
 * The IDs of an object of a view in a stored model, each with the ID of its model: the three that
 * only an address refuses, which an inverse puts back.
 */
const STORED_IN_A_VIEW: readonly (readonly [string, string, string])[] = [
  ['a dot', 'stored-view-dot', '.'],
  ['two dots', 'stored-view-dots', '..'],
  ['201 characters', 'stored-view-long', 'a'.repeat(201)],
];
const STORED_VIEW = 'stored-view';

/** A model file with one actor and one view, which shows the actor in an object with the given ID. */
function viewFile(objectId: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<archimate:model xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:archimate="http://www.archimatetool.com/archimate" name="Stored" id="stored-model" version="5.0.0">
  <folder name="Business" id="stored-business" type="business">
    <element xsi:type="archimate:BusinessActor" name="Actor" id="stored-actor"/>
  </folder>
  <folder name="Views" id="stored-views" type="diagrams">
    <element xsi:type="archimate:ArchimateDiagramModel" name="View" id="${STORED_VIEW}">
      <child xsi:type="archimate:DiagramObject" id="${escapeXml(objectId)}" archimateElement="stored-actor">
        <bounds x="10" y="10" width="120" height="55"/>
      </child>
    </element>
  </folder>
</archimate:model>`;
}

/** The triples of the model of `viewFile` with the given ID, stored as `storedTriples` stores. */
function storedViewTriples(modelId: string, id: string): RdfTriple[] {
  const { model } = loadArchimateFile(new TextEncoder().encode(viewFile(PLACEHOLDER)));
  const inIri = (iri: string) => iri.replaceAll(PLACEHOLDER, encodeIriSegment(id));
  return modelToTriples(model, { baseIri: BASE_IRI, modelId }).map((triple) => ({
    subject: inIri(triple.subject),
    predicate: triple.predicate,
    object:
      triple.object.termType === 'iri'
        ? { ...triple.object, value: inIri(triple.object.value) }
        : {
            ...triple.object,
            value: triple.object.value === PLACEHOLDER ? id : triple.object.value,
          },
  }));
}

beforeAll(async () => {
  context = await operationsApp([['m1', archisurance]], {
    stored: [
      ...STORED_IDS.flatMap(([, modelId, id]) => storedTriples(modelId, id)),
      ...STORED_IN_A_VIEW.flatMap(([, modelId, id]) => storedViewTriples(modelId, id)),
    ],
  });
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

  it('is taken as the ID of a restored object, since an inverse puts back what was stored', async () => {
    // The app-api keeps no record of what a delete took away, so it cannot tell the inverse of a
    // delete from a restore that a client wrote: both are taken, as before the rule (ADR-0014).
    // Half of a surrogate pair is refused as every text is.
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
    const withId = (id: string) =>
      JSON.parse(
        JSON.stringify(restore).replaceAll('"restore-me"', JSON.stringify(id)),
      ) as Operation;
    // A longer ID does not come this far: the restore names its object, and the contract takes
    // 200 characters there, as before.
    for (const id of ['.', '..', 'a b']) {
      const restored = await operate(app(), withId(id));
      expect(restored.statusCode, restored.body.slice(0, 300)).toBe(200);
      // Its inverse deletes it again, so the model is left as it was.
      const again = await operate(app(), restored.json<OperationResult>().inverse);
      expect(again.statusCode, again.body.slice(0, 300)).toBe(200);
    }
    // In a compound the restore is exempt and the operation beside it is not.
    const compound = await operate(app(), {
      type: 'compound',
      operations: [
        withId('..'),
        {
          type: 'createElement',
          folder: businessFolder,
          elementType: 'BusinessActor',
          id: '.',
        },
      ],
    } as Operation);
    expect(compound.statusCode, compound.body.slice(0, 300)).toBe(400);
    expect(compound.json<Refusal>().code).toBe('InvalidObject');
    expect(compound.json<Refusal>().message).toContain("'.' is a step in a path");
    const half = await operate(app(), withId('a\ud800'));
    expect(half.statusCode, half.body.slice(0, 300)).toBe(400);
    expect(half.json<Refusal>().code).toBe('InvalidText');
    // The restore as the delete gave it works too.
    expect((await operate(app(), restore)).statusCode).toBe(200);
  });

  it('is taken as the ID of a specialization that says it restores one', async () => {
    // `restore` on createProfile skips the rules of a new specialization for an inverse; this
    // one is no inverse of a delete, but the app-api cannot tell, so it is taken as on a restore.
    const profile = await operate(app(), {
      type: 'createProfile',
      id: '..',
      name: 'Restored',
      conceptType: 'BusinessActor',
      restore: true,
    });
    expect(profile.statusCode, profile.body.slice(0, 300)).toBe(200);
    const removed = await operate(app(), profile.json<OperationResult>().inverse);
    expect(removed.statusCode, removed.body.slice(0, 300)).toBe(200);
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

  it('is refused for an identifier that no object may have, as a model file is', async () => {
    // An identifier of an exchange file is an XML name, so only its length can be refused.
    const long = `id-${'a'.repeat(198)}`;
    const file = exchange('', 'Fine').replace('identifier="id-2"', `identifier="${long}"`);
    expect(file).toContain(long);
    for (const query of ['?format=exchange', '']) {
      const before = await modelCount();
      const response = await importFile(file, query);
      expect(response.statusCode, response.body.slice(0, 300)).toBe(400);
      const refusal = response.json<Refusal>();
      expect(refusal.code).toBe('ModelCheckFailed');
      expect(refusal.issues).toEqual([
        expect.objectContaining({ code: 'InvalidIdentifier', objectId: long }),
      ]);
      expect(refusal.issues?.[0]?.message).toContain('is longer than 200 characters');
      expect(await modelCount()).toBe(before);
    }
    // One character less is imported.
    const fits = await importFile(file.replace(long, long.slice(1)), '?format=exchange');
    expect(fits.statusCode, fits.body.slice(0, 300)).toBe(201);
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

describe('a model stored with an ID that the import refuses', { timeout: 60_000 }, () => {
  // The rule is asked where an ID comes in, not of what is stored (ADR-0007): the model answers
  // as it did before the rule. An ID with white space was refused at the export and at an import
  // into the model before it too, and still is.
  const actorIds = (bytes: Uint8Array) => {
    const ids: string[] = [];
    visitModel(loadArchimateFile(bytes).model, (object) => {
      if (object.eClass === 'BusinessActor') {
        ids.push((object as { id: string }).id);
      }
    });
    return ids;
  };

  it.each(STORED_IDS)('is exported as before: %s', async (_what, modelId, id) => {
    const exported = await app().inject({ url: `/api/models/${modelId}/export` });
    if (id === 'a b') {
      expect(exported.statusCode, exported.body.slice(0, 300)).toBe(500);
      expect(exported.json<Refusal>().code).toBe('StoredModelInvalid');
      return;
    }
    expect(exported.statusCode, exported.body.slice(0, 300)).toBe(200);
    expect(actorIds(new Uint8Array(exported.rawPayload))).toEqual([id]);
    // The file is refused where it comes in again, until `changeId` gives the object a new ID (#372).
    const before = await modelCount();
    const again = await app().inject({
      method: 'POST',
      url: '/api/models/import',
      headers: { 'content-type': 'application/octet-stream' },
      payload: exported.rawPayload,
    });
    expect(again.statusCode, again.body.slice(0, 300)).toBe(400);
    expect(again.json<Refusal>().issues).toEqual([
      expect.objectContaining({ code: 'InvalidIdentifier', objectId: id }),
    ]);
    expect(await modelCount()).toBe(before);
  });

  it.each(STORED_IDS)(
    'takes an import, and its undo, as before: %s',
    async (_what, modelId, id) => {
      const csv = await operate(
        app(),
        {
          type: 'importCsv',
          elements:
            '"ID","Type","Name","Documentation","Specialization"\r\n"csv-1","BusinessRole","R","",""\r\n',
        },
        { modelId },
      );
      const file = await operate(
        app(),
        {
          type: 'importModel',
          file: Buffer.from(modelFile('from-a-file')).toString('base64'),
          update: false,
          updateAll: false,
        },
        { modelId, dryRun: true },
      );
      if (id === 'a b') {
        for (const refused of [csv, file]) {
          expect(refused.statusCode, refused.body.slice(0, 300)).toBe(400);
          expect(refused.json<Refusal>().code).toBe('ModelCheckFailed');
          expect(refused.json<Refusal>().issues).toEqual([
            expect.objectContaining({ code: 'InvalidIdentifier', objectId: id }),
          ]);
        }
        return;
      }
      expect(csv.statusCode, csv.body.slice(0, 300)).toBe(200);
      expect(file.statusCode, file.body.slice(0, 300)).toBe(200);
      const role = await app().inject({ url: `/api/models/${modelId}/concepts/csv-1` });
      expect(role.statusCode).toBe(200);
      // The inverse sets the whole content back, the stored ID with it.
      const undone = await operate(app(), csv.json<OperationResult>().inverse, { modelId });
      expect(undone.statusCode, undone.body.slice(0, 300)).toBe(200);
      expect(
        (await app().inject({ url: `/api/models/${modelId}/concepts/csv-1` })).statusCode,
      ).toBe(404);
      const exported = await app().inject({ url: `/api/models/${modelId}/export` });
      expect(actorIds(new Uint8Array(exported.rawPayload))).toEqual([id]);

      // What the import brings in is asked the rule: an object that the model did not hold.
      const other = id === '.' ? '..' : '.';
      const incoming = await operate(
        app(),
        {
          type: 'importModel',
          file: Buffer.from(modelFile(other)).toString('base64'),
          update: false,
          updateAll: false,
        },
        { modelId },
      );
      expect(incoming.statusCode, incoming.body.slice(0, 300)).toBe(400);
      expect(incoming.json<Refusal>().code).toBe('ModelCheckFailed');
      expect(incoming.json<Refusal>().issues).toEqual([
        expect.objectContaining({ code: 'InvalidIdentifier', objectId: other }),
      ]);
    },
  );

  it.each(STORED_IN_A_VIEW)(
    'has an import that took its object away undone, as before: %s',
    async (_what, modelId, id) => {
      // The file holds the stored view with another object in it, so the import with `update`
      // replaces the view's content and the stored object is gone. The inverse, a `replaceModel`,
      // adds it again: the one import whose undo writes an ID that a new object could not have.
      const view = () => app().inject({ url: `/api/models/${modelId}/views/${STORED_VIEW}` });
      const exportOf = () => app().inject({ url: `/api/models/${modelId}/export` });
      const objectIds = (bytes: Uint8Array) => {
        const ids: string[] = [];
        visitModel(loadArchimateFile(bytes).model, (object) => {
          if (object.eClass === 'DiagramModelArchimateObject') {
            ids.push((object as { id: string }).id);
          }
        });
        return ids;
      };
      const before = (await view()).json<unknown>();
      expect(objectIds(new Uint8Array((await exportOf()).rawPayload))).toEqual([id]);

      const imported = await operate(
        app(),
        {
          type: 'importModel',
          file: Buffer.from(viewFile('object-of-the-file')).toString('base64'),
          update: true,
          updateAll: false,
        },
        { modelId },
      );
      expect(imported.statusCode, imported.body.slice(0, 300)).toBe(200);
      expect(objectIds(new Uint8Array((await exportOf()).rawPayload))).toEqual([
        'object-of-the-file',
      ]);

      const inverse = imported.json<OperationResult>().inverse;
      expect(inverse.type).toBe('replaceModel');
      const undone = await operate(app(), inverse, { modelId });
      expect(undone.statusCode, undone.body.slice(0, 300)).toBe(200);
      expect(objectIds(new Uint8Array((await exportOf()).rawPayload))).toEqual([id]);
      const after = await view();
      expect(after.statusCode).toBe(200);
      expect(after.json<unknown>()).toEqual(before);
    },
  );

  it.each(STORED_IDS)(
    'has the delete of its object undone, as before: %s',
    async (_what, modelId, id) => {
      const folder = { kind: 'folder', id: STORED_FOLDER } as const;
      const tree = () => app().inject({ url: `/api/models/${modelId}/tree/${STORED_FOLDER}` });
      const before = (await tree()).json<unknown>();
      expect(JSON.stringify(before)).toContain(JSON.stringify(id));
      const deleted = await operate(
        app(),
        {
          type: 'delete',
          targets: [{ target: folder, expected: await versionOf(app(), folder, modelId) }],
        },
        { modelId },
      );
      expect(deleted.statusCode, deleted.body.slice(0, 300)).toBe(200);
      expect((await tree()).statusCode).toBe(404);
      const inverse = deleted.json<OperationResult>().inverse;
      expect(inverse.type).toBe('restore');
      const undone = await operate(app(), inverse, { modelId });
      expect(undone.statusCode, undone.body.slice(0, 300)).toBe(200);
      const after = await tree();
      expect(after.statusCode).toBe(200);
      expect(after.json<unknown>()).toEqual(before);
    },
  );
});

describe('a model ID that is a step in a path', () => {
  // The contract's pattern for a model ID takes `.` and `..`; no model has such an ID, so nobody has
  // a role on one: the authorization refuses every route of a model. Behind it, every such route
  // answers that it finds none. The dots are percent-encoded, as a client would otherwise resolve
  // them itself. A request is written as it is, since a client library resolves the dots before it sends them.
  async function statusAndCode(path: string, method = 'GET', body?: string) {
    const address = app().server.address();
    if (address === null || typeof address === 'string') {
      throw new Error('The app does not listen');
    }
    return new Promise<{ status: number | undefined; code: unknown }>((resolve, reject) => {
      const sent = request(
        {
          host: '127.0.0.1',
          port: address.port,
          path,
          method,
          headers: {
            authorization: `Bearer ${built().ownerToken ?? ''}`,
            ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          },
        },
        (response) => {
          let text = '';
          response.setEncoding('utf8');
          response.on('data', (chunk: string) => (text += chunk));
          response.on('end', () => {
            resolve({
              status: response.statusCode,
              code: (JSON.parse(text) as { code?: unknown }).code,
            });
          });
        },
      );
      sent.on('error', reject);
      sent.end(body);
    });
  }

  /** Expects the answer on every kind of route of the model. */
  async function expectOnEveryRoute(modelId: string, status: number, code: string) {
    if (app().server.address() === null) {
      await app().listen({ port: 0, host: '127.0.0.1' });
    }
    for (const path of ['', '/export', '/tree', '/events', '/versions?ids=a', '/validation']) {
      expect(await statusAndCode(`/api/models/${modelId}${path}`), path).toEqual({ status, code });
    }
    const operation = { type: 'createFolder', parent: 'x', name: 'F' };
    expect(
      await statusAndCode(
        `/api/models/${modelId}/operations`,
        'POST',
        JSON.stringify({ operation }),
      ),
    ).toEqual({ status, code });
  }
  const STEPS = ['.', '..', '%2E', '%2e%2E'];

  it.each(STEPS)('is refused on every route of a model: %s', async (modelId) => {
    await expectOnEveryRoute(modelId, 403, 'Forbidden');
  });

  it.each(STEPS)(
    'finds no model on any route of a model, past the authorization: %s',
    async (modelId) => {
      await pastAuthorization(built(), () => expectOnEveryRoute(modelId, 404, 'ModelNotFound'));
    },
  );
});

describe('the start of the app', () => {
  it('gives no warning of a deprecated option of the framework', async () => {
    // The framework warns once in a process, on the turn after the app is built.
    await new Promise((resolve) => setImmediate(resolve));
    expect(
      warnings
        .filter((warning) => /deprecat/i.test(`${warning.name} ${warning.message}`))
        .map((warning) => warning.message),
    ).toEqual([]);
  });
});
