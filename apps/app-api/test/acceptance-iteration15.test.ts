// The acceptance of iteration 15 (workset 9): a model edited with the new operations of the
// iteration (a PNG and an SVG image added, a specialization with an image given to an actor, a
// group and an image object showing images, and property keys renamed and deleted) exports as an
// archive that Archi's checker accepts, with its images byte for byte; that archive imports again,
// and its export gives the same bytes.

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import { compareModels, createObject, visitModel, type ArchimateModel } from '@webarchi/core';
import { describe, expect, it } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import type { Operation, OperationResult } from '../src/models/operations-contract.ts';
import { operate, operationsApp, versionOf, withChildOfView } from './operations-app.ts';

const ARCHISURANCE = new URL(
  '../../../archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  import.meta.url,
);
const archisurance = loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;
const PNG = new Uint8Array(
  readFileSync(
    new URL(
      '../../../archi-master/tests/com.archimatetool.editor.tests/testdata/img/img2.png',
      import.meta.url,
    ),
  ),
);
const SVG = new TextEncoder().encode(
  '<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="16" height="16" fill="#3a7"/></svg>\n',
);
const PNG_PATH = 'images/_acceptancePngAcceptancePn.png';
const SVG_PATH = 'images/_acceptanceSvgAcceptanceSv.svg';
const VIEW = '16fe3cf9';
const GROUP = 'ecc8b6ec';
const IMAGE_OBJECT = 'acceptance-image';

function firstOf(className: string): string {
  let found = '';
  visitModel(archisurance, (object) => {
    if (found === '' && object.eClass === className) {
      found = (object as unknown as { id: string }).id;
    }
  });
  return found;
}

const ACTOR = firstOf('BusinessActor');
const ROLE = firstOf('BusinessRole');

function model(): ArchimateModel {
  return withChildOfView(
    archisurance,
    VIEW,
    createObject('DiagramModelImage', {
      id: IMAGE_OBJECT,
      bounds: createObject('Bounds', { x: 500, y: 300, width: 100, height: 100 }),
    }),
  );
}

async function ok(instance: AppInstance, operation: Operation): Promise<OperationResult> {
  const response = await operate(instance, operation);
  expect(response.statusCode, response.body).toBe(200);
  return response.json<OperationResult>();
}

const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');
const concept = (id: string) => ({ kind: 'concept' as const, id });
const component = (id: string) => ({ kind: 'component' as const, id });

describe('the archive round trip of iteration 15', { timeout: 120_000 }, () => {
  it('exports images, specializations, and changed keys that Archi accepts, and imports them again unchanged', async () => {
    const { app } = await operationsApp([['m1', model()]]);
    await ok(app, { type: 'addImage', path: PNG_PATH, data: base64(PNG) });
    await ok(app, { type: 'addImage', path: SVG_PATH, data: base64(SVG) });
    await ok(app, {
      type: 'createProfile',
      id: 'id-customer',
      name: 'Customer',
      conceptType: 'BusinessActor',
      imagePath: PNG_PATH,
    });
    await ok(app, {
      type: 'setSpecialization',
      target: concept(ACTOR),
      profile: 'id-customer',
      expected: await versionOf(app, concept(ACTOR)),
    });
    await ok(app, {
      type: 'setFormat',
      target: component(GROUP),
      formats: { imagePath: SVG_PATH },
      expected: await versionOf(app, component(GROUP)),
    });
    await ok(app, {
      type: 'setFormat',
      target: component(IMAGE_OBJECT),
      formats: { imagePath: PNG_PATH },
      expected: await versionOf(app, component(IMAGE_OBJECT)),
    });
    await ok(app, {
      type: 'compound',
      operations: [
        {
          type: 'addProperty',
          target: concept(ACTOR),
          key: 'Owner',
          value: 'Sales',
          expected: await versionOf(app, concept(ACTOR)),
        },
        {
          type: 'addProperty',
          target: concept(ROLE),
          key: 'Status',
          value: 'draft',
          expected: await versionOf(app, concept(ROLE)),
        },
      ],
    });
    await ok(app, {
      type: 'changePropertyKeys',
      renames: [{ key: 'Owner', newKey: 'Responsible' }],
      deletes: ['Status'],
    });

    const exported = await app.inject({ url: '/api/models/m1/export' });
    expect(exported.statusCode).toBe(200);
    const bytes = new Uint8Array(exported.rawPayload);
    const file = loadArchimateFile(bytes);
    // Archi's checker accepts it, and the archive holds both images byte for byte.
    expect(file.modelCheck).toEqual([]);
    expect([...file.images.keys()].sort()).toEqual([PNG_PATH, SVG_PATH]);
    expect(file.images.get(PNG_PATH)).toEqual(PNG);
    expect(file.images.get(SVG_PATH)).toEqual(SVG);
    expect(file.model.profiles).toMatchObject([
      { id: 'id-customer', name: 'Customer', conceptType: 'BusinessActor', imagePath: PNG_PATH },
    ]);
    let actor: { profiles?: string[]; properties?: { key: string }[] } | undefined;
    visitModel(file.model, (object) => {
      if ((object as { id?: string }).id === ACTOR) {
        actor = object as typeof actor;
      }
    });
    expect(actor?.profiles).toEqual(['id-customer']);
    expect(actor?.properties?.map((property) => property.key)).toContain('Responsible');

    // The archive imports again, and its export gives the same bytes.
    const imported = await app.inject({
      method: 'POST',
      url: '/api/models/import?fileName=Acceptance.archimate',
      headers: { 'content-type': 'application/octet-stream' },
      payload: Buffer.from(bytes),
    });
    expect(imported.statusCode, imported.body).toBe(201);
    const id = imported.json<{ id: string }>().id;
    const again = await app.inject({ url: `/api/models/${id}/export` });
    const second = loadArchimateFile(new Uint8Array(again.rawPayload));
    expect(compareModels(second.model, file.model)).toEqual([]);
    expect(Buffer.compare(Buffer.from(again.rawPayload), Buffer.from(bytes))).toBe(0);
  });
});
