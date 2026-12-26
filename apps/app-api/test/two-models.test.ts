// The queries of a model answer objects of that model only (issue #315): every model of an
// installation is in one storage, and each query names its model (`inModel` of `model-queries.ts`).
// Here are the objects that show an image, the images with an SVG source, the specializations, and
// the properties with a key; the tests of the operations and the read models hold the other queries.

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import { createObject } from '@webarchi/core';
import { beforeAll, describe, expect, it } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import type { Operation } from '../src/models/operations-contract.ts';
import type { ImagesResponse } from '../src/models/read-contract.ts';
import { operate, operationsApp, versionOf, withChildOfView } from './operations-app.ts';

const ARCHI_TESTS = new URL('../../../archi-master/tests/', import.meta.url);
const read = (path: string) => new Uint8Array(readFileSync(new URL(path, ARCHI_TESTS)));
const archisurance = loadArchimateFile(
  read('com.archimatetool.testsupport/testdata/models/Archisurance.archimate'),
).model;
const PNG = read('com.archimatetool.editor.tests/testdata/img/img1.png');
const SVG = new TextEncoder().encode(
  '<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"/>',
);
const VIEW = '16fe3cf9';
const IMAGE_OBJECT = { kind: 'component' as const, id: 'image-object' };
const SHARED_PATH = 'images/_storedStoredStoredStor.png';
const OTHER_SVG = 'images/_othSvgNewSvgNewSvgNewSv.svg';
const NEW_SVG = 'images/_newSvgNewSvgNewSvgNewSv.svg';

const model = () =>
  withChildOfView(
    archisurance,
    VIEW,
    createObject('DiagramModelImage', {
      id: IMAGE_OBJECT.id,
      bounds: createObject('Bounds', { x: 900, y: 300, width: 200, height: 150 }),
    }),
  );

describe('a query of a model answers objects of its own model only', { timeout: 60_000 }, () => {
  let app: AppInstance;
  const ok = async (modelId: string, operation: Operation, dryRun = false) => {
    const response = await operate(app, operation, { modelId, dryRun });
    expect(response.statusCode, response.body).toBe(200);
    return response.json<{ changed: boolean; image?: string }>();
  };

  beforeAll(async () => {
    // Both models hold the image, and only m2 shows it; only m2 holds the SVG and the
    // specialization.
    const images = {
      m1: new Map([[SHARED_PATH, PNG]]),
      m2: new Map([
        [SHARED_PATH, PNG],
        [OTHER_SVG, SVG],
      ]),
    };
    ({ app } = await operationsApp(
      [
        ['m1', model()],
        ['m2', model()],
      ],
      { images, grantedButGone: ['none'] },
    ));
    await ok('m2', {
      type: 'setFormat',
      target: IMAGE_OBJECT,
      formats: { imagePath: SHARED_PATH },
      expected: await versionOf(app, IMAGE_OBJECT, 'm2'),
    });
    await ok('m2', {
      type: 'createProfile',
      id: 'p-other',
      name: 'Only there',
      conceptType: 'BusinessRole',
    });
  }, 60_000);

  it('the use of an image in the list of the images: by the objects of the model', async () => {
    const response = await app.inject({ url: '/api/models/m1/images' });
    expect(response.json<ImagesResponse>().items).toMatchObject([
      { path: SHARED_PATH, used: false },
    ]);
  });

  it('the use of an image that a delete asks for: by the objects of the model', async () => {
    expect(await ok('m1', { type: 'deleteImage', path: SHARED_PATH }, true)).toMatchObject({
      changed: true,
    });
  });

  it('the images with the source of a new SVG: those of the model', async () => {
    const data = Buffer.from(SVG).toString('base64');
    expect(await ok('m1', { type: 'addImage', path: NEW_SVG, data }, true)).toMatchObject({
      changed: true,
      image: NEW_SVG,
    });
  });

  it('the specializations that a new one must differ from: those of the model', async () => {
    const operation: Operation = {
      type: 'createProfile',
      id: 'p-own',
      name: 'Only there',
      conceptType: 'BusinessRole',
    };
    expect(await ok('m1', operation, true)).toMatchObject({ changed: true });
  });

  it('the properties with a key that is renamed: those of the model', async () => {
    for (const modelId of ['m1', 'm2']) {
      const { version } = (await app.inject({ url: `/api/models/${modelId}` })).json<{
        version: string;
      }>();
      await ok(modelId, {
        type: 'addProperty',
        target: { kind: 'model' },
        key: 'Owner',
        value: 'Sales',
        expected: version,
      });
    }
    const keysOf = async (modelId: string) =>
      (await app.inject({ url: `/api/models/${modelId}/property-keys` })).body;

    await ok('m1', {
      type: 'changePropertyKeys',
      renames: [{ key: 'Owner', newKey: 'Responsible' }],
      deletes: [],
    });

    expect(await keysOf('m1')).toContain('Responsible');
    expect(await keysOf('m2')).toContain('Owner');
  });
});
