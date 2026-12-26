// The image operations (iteration 15, workset 3): addImage, as Archi's archive manager loads an
// image file (ArchiveManager.addImageFromFile, addByteContentEntry: bytes kept once, a supported
// format, a path that no other image has), and deleteImage of an image that nothing shows, each the
// inverse of the other; the images read with the use of each image; and Set Image with a new file
// as one compound.

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import { MAX_IMAGE_BYTES, createObject, type ArchimateModel } from '@webarchi/core';
import { describe, expect, it } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import type {
  Operation,
  OperationErrorResponse,
  OperationResult,
} from '../src/models/operations-contract.ts';
import type { ImagesResponse } from '../src/models/read-contract.ts';
import { operate, operationsApp, versionOf, withChildOfView } from './operations-app.ts';

const TEST_DATA = new URL(
  '../../../archi-master/tests/com.archimatetool.editor.tests/testdata/',
  import.meta.url,
);
const ARCHISURANCE = new URL(
  '../../../archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  import.meta.url,
);
const archisurance = loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;
const IMG_1 = new Uint8Array(readFileSync(new URL('img/img1.png', TEST_DATA)));
const IMG_1_COPY = new Uint8Array(readFileSync(new URL('img/img1-copy.png', TEST_DATA)));
const IMG_2 = new Uint8Array(readFileSync(new URL('img/img2.png', TEST_DATA)));
const IMG_3 = new Uint8Array(readFileSync(new URL('img/img3.png', TEST_DATA)));
const SVG = new TextEncoder().encode(
  '<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"/>',
);

const VIEW = '16fe3cf9';
const IMAGE_OBJECT = 'image-object';
const STORED = 'images/_storedStoredStoredStor.png';
const NEW_PNG = 'images/_newPngNewPngNewPngNewPn.png';
const NEW_SVG = 'images/_newSvgNewSvgNewSvgNewSv.svg';

const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');

function testModel(): ArchimateModel {
  return withChildOfView(
    archisurance,
    VIEW,
    createObject('DiagramModelImage', {
      id: IMAGE_OBJECT,
      bounds: createObject('Bounds', { x: 900, y: 300, width: 200, height: 150 }),
    }),
  );
}

async function app(images: ReadonlyMap<string, Uint8Array> = new Map()): Promise<AppInstance> {
  return (
    await operationsApp([['m1', testModel()]], { images: { m1: images }, grantedButGone: ['none'] })
  ).app;
}

async function images(instance: AppInstance): Promise<ImagesResponse['items']> {
  const response = await instance.inject({ url: '/api/models/m1/images' });
  expect(response.statusCode, response.body).toBe(200);
  return response.json<ImagesResponse>().items;
}

async function imageBytes(instance: AppInstance, path: string) {
  return instance.inject({ url: `/api/models/m1/image?path=${encodeURIComponent(path)}` });
}

async function ok(instance: AppInstance, operation: Operation, dryRun?: boolean) {
  const response = await operate(instance, operation, dryRun === undefined ? {} : { dryRun });
  expect(response.statusCode, response.body).toBe(200);
  return response.json<OperationResult>();
}

async function refused(instance: AppInstance, operation: Operation, status: number) {
  const response = await operate(instance, operation);
  expect(response.statusCode, response.body).toBe(status);
  return response.json<OperationErrorResponse>();
}

const addImage = (path: string, bytes: Uint8Array): Operation => ({
  type: 'addImage',
  path,
  data: base64(bytes),
});

async function setImage(instance: AppInstance, path: string | null): Promise<Operation> {
  const target = { kind: 'component' as const, id: IMAGE_OBJECT };
  return {
    type: 'setFormat',
    target,
    formats: { imagePath: path },
    expected: await versionOf(instance, target),
  };
}

describe('addImage (ArchiveManager.addImageFromFile)', { timeout: 30_000 }, () => {
  it('adds an image under its path, which the image route serves, and its inverse deletes it', async () => {
    const instance = await app();
    const result = await ok(instance, addImage(NEW_PNG, IMG_3));
    expect(result).toMatchObject({ changed: true, image: NEW_PNG, versions: [] });
    expect(result.inverse).toEqual({ type: 'deleteImage', path: NEW_PNG });
    expect(result.lastChange?.operation).toBe('addImage');
    const served = await imageBytes(instance, NEW_PNG);
    expect(served.statusCode).toBe(200);
    expect(served.headers['content-type']).toBe('image/png');
    expect(new Uint8Array(served.rawPayload)).toEqual(IMG_3);
    expect(await images(instance)).toEqual([{ path: NEW_PNG, bytes: IMG_3.length, used: false }]);

    const undone = await ok(instance, result.inverse);
    expect(undone.changed).toBe(true);
    expect(undone.inverse).toEqual({ ...addImage(NEW_PNG, IMG_3), restore: true });
    expect((await imageBytes(instance, NEW_PNG)).statusCode).toBe(404);
    // The redo adds it again under the same path.
    await ok(instance, undone.inverse);
    expect(new Uint8Array((await imageBytes(instance, NEW_PNG)).rawPayload)).toEqual(IMG_3);
  });

  it('keeps bytes once: the same bytes under another name change nothing and answer their path', async () => {
    const instance = await app(new Map([[STORED, IMG_1]]));
    // img1-copy.png has the bytes of img1.png (ArchiveManagerTests.testAddImageFromFile).
    const result = await ok(instance, addImage(NEW_PNG, IMG_1_COPY));
    expect(result).toMatchObject({ changed: false, image: STORED });
    expect(result.lastChange).toBeUndefined();
    expect((await images(instance)).map(({ path }) => path)).toEqual([STORED]);
    // A dry run tells the path too.
    expect(await ok(instance, addImage(NEW_PNG, IMG_1), true)).toMatchObject({
      dryRun: true,
      changed: false,
      image: STORED,
    });
    expect(await ok(instance, addImage(NEW_PNG, IMG_2), true)).toMatchObject({
      dryRun: true,
      changed: true,
      valid: true,
      image: NEW_PNG,
    });
    expect((await images(instance)).map(({ path }) => path)).toEqual([STORED]);
  });

  it('stores an SVG image as its text, served as SVG, and finds its bytes again', async () => {
    const instance = await app();
    await ok(instance, addImage(NEW_SVG, SVG));
    const served = await imageBytes(instance, NEW_SVG);
    expect(served.headers['content-type']).toBe('image/svg+xml');
    expect(new Uint8Array(served.rawPayload)).toEqual(SVG);
    expect(await ok(instance, addImage('images/_other.svg', SVG))).toMatchObject({
      changed: false,
      image: NEW_SVG,
    });
  });

  it('refuses a path that another image has, a file that is no image, and one above the largest image', async () => {
    const instance = await app(new Map([[STORED, IMG_3]]));
    expect((await refused(instance, addImage(STORED, IMG_2), 409)).code).toBe('ObjectExists');
    const text = new TextEncoder().encode('<html><body/></html>');
    expect((await refused(instance, addImage(NEW_PNG, text), 400)).code).toBe('UnsupportedImage');
    expect(
      (await refused(instance, { type: 'addImage', path: NEW_PNG, data: 'not base64!' }, 400)).code,
    ).toBe('UnsupportedImage');
    const large = new Uint8Array(MAX_IMAGE_BYTES + 1);
    large.set(IMG_1.slice(0, 8));
    expect((await refused(instance, addImage(NEW_PNG, large), 413)).code).toBe('ImageTooLarge');
    // Far above it too, within the body limit of the route.
    const larger = new Uint8Array(MAX_IMAGE_BYTES + 4 * 1024 * 1024);
    larger.set(IMG_1.slice(0, 8));
    expect((await refused(instance, addImage(NEW_PNG, larger), 413)).code).toBe('ImageTooLarge');
    expect((await refused(instance, addImage('images/a\u0001.png', IMG_2), 400)).code).toBe(
      'InvalidText',
    );
    expect((await images(instance)).map(({ path }) => path)).toEqual([STORED]);
  });

  it('answers 400 for a path outside the images folder, and 404 for a model that is not stored', async () => {
    const instance = await app();
    expect((await refused(instance, addImage('pictures/a.png', IMG_3), 400)).code).toBe(
      'InvalidRequest',
    );
    const response = await operate(instance, addImage(NEW_PNG, IMG_3), { modelId: 'none' });
    expect(response.statusCode).toBe(404);
    expect(response.json<OperationErrorResponse>().code).toBe('ModelNotFound');
  });
});

describe('deleteImage', { timeout: 30_000 }, () => {
  it('deletes an image that nothing shows, and its inverse adds it again', async () => {
    const instance = await app(new Map([[STORED, IMG_2]]));
    const result = await ok(instance, { type: 'deleteImage', path: STORED });
    expect(result.changed).toBe(true);
    expect(result.inverse).toEqual({ ...addImage(STORED, IMG_2), restore: true });
    expect(await images(instance)).toEqual([]);
    await ok(instance, result.inverse);
    expect(await images(instance)).toEqual([{ path: STORED, bytes: IMG_2.length, used: false }]);
  });

  it('puts back an image that an upload refuses, and one whose bytes another path has, under its path', async () => {
    // An imported model may hold a format that an upload is not, and the same bytes twice.
    const webp = new TextEncoder().encode('RIFF    WEBPVP8 ');
    const instance = await app(
      new Map([
        ['images/a.webp', webp],
        [STORED, IMG_2],
        ['images/_copyCopyCopyCopyCopyCopyC.png', IMG_2],
      ]),
    );
    for (const path of ['images/a.webp', STORED]) {
      const result = await ok(instance, { type: 'deleteImage', path });
      const undone = await ok(instance, result.inverse);
      expect(undone.changed, path).toBe(true);
      expect(undone.image, path).toBe(path);
      expect(new Uint8Array((await imageBytes(instance, path)).rawPayload), path).toEqual(
        path === STORED ? IMG_2 : webp,
      );
    }
    expect((await images(instance)).map(({ path }) => path).sort()).toEqual(
      ['images/_copyCopyCopyCopyCopyCopyC.png', STORED, 'images/a.webp'].sort(),
    );
    // A restore keeps the size and the free path.
    const restore: Operation = {
      type: 'addImage',
      path: STORED,
      data: base64(IMG_3),
      restore: true,
    };
    expect((await refused(instance, restore, 409)).code).toBe('ObjectExists');
  });

  it('refuses an image that an object shows, and one that the model does not hold', async () => {
    const instance = await app(new Map([[STORED, IMG_2]]));
    await ok(instance, await setImage(instance, STORED));
    expect(await images(instance)).toEqual([{ path: STORED, bytes: IMG_2.length, used: true }]);
    const inUse = await refused(instance, { type: 'deleteImage', path: STORED }, 400);
    expect(inUse.code).toBe('ImageInUse');
    expect(inUse.message).toContain(IMAGE_OBJECT);
    expect(
      (await refused(instance, { type: 'deleteImage', path: 'images/none.png' }, 404)).code,
    ).toBe('ObjectNotFound');
  });

  it("counts a specialization's image as used", async () => {
    const model: ArchimateModel = {
      ...testModel(),
      profiles: [
        createObject('Profile', {
          id: 'p1',
          name: 'Customer',
          conceptType: 'BusinessActor',
          imagePath: STORED,
        }),
      ],
    };
    const { app: instance } = await operationsApp([['m1', model]], {
      images: { m1: new Map([[STORED, IMG_2]]) },
    });
    expect((await images(instance))[0]?.used).toBe(true);
    expect((await refused(instance, { type: 'deleteImage', path: STORED }, 400)).code).toBe(
      'ImageInUse',
    );
  });
});

describe('Set Image with a new file', { timeout: 30_000 }, () => {
  it('is one compound of addImage and setFormat, whose inverse takes the image away again', async () => {
    const instance = await app();
    const compound: Operation = {
      type: 'compound',
      operations: [
        addImage(NEW_PNG, IMG_3) as Extract<Operation, { type: 'addImage' }>,
        (await setImage(instance, NEW_PNG)) as Extract<Operation, { type: 'setFormat' }>,
      ],
    };
    const result = await ok(instance, compound);
    expect(result.changed).toBe(true);
    expect(result.lastChange?.operation).toBe('compound');
    expect(await images(instance)).toEqual([{ path: NEW_PNG, bytes: IMG_3.length, used: true }]);
    expect(result.inverse).toMatchObject({
      type: 'compound',
      operations: [{ type: 'setFormat' }, { type: 'deleteImage', path: NEW_PNG }],
    });
    await ok(instance, result.inverse);
    expect(await images(instance)).toEqual([]);
    const view = await instance.inject({ url: `/api/models/m1/views/${VIEW}` });
    expect(view.body).not.toContain(NEW_PNG);
  });

  it('shows the image under the path that the model holds when another session stored the same bytes after the dry run', async () => {
    const instance = await app();
    // The dry run tells a new path; then another session stores the same bytes elsewhere.
    const told = await ok(instance, addImage(NEW_PNG, IMG_3), true);
    expect(told.image).toBe(NEW_PNG);
    await ok(instance, addImage(STORED, IMG_3));
    const profileImage = 'images/_profileProfileProfilePro.png';
    const result = await ok(instance, {
      type: 'compound',
      operations: [
        addImage(NEW_PNG, IMG_3) as Extract<Operation, { type: 'addImage' }>,
        (await setImage(instance, NEW_PNG)) as Extract<Operation, { type: 'setFormat' }>,
        addImage(profileImage, IMG_3) as Extract<Operation, { type: 'addImage' }>,
        {
          type: 'createProfile',
          id: 'p-logo',
          name: 'Logo',
          conceptType: 'BusinessActor',
          imagePath: profileImage,
        },
      ],
    });
    expect(result.changed).toBe(true);
    // Both take the path of the stored bytes, and no other image is added.
    expect(await images(instance)).toEqual([{ path: STORED, bytes: IMG_3.length, used: true }]);
    const view = await instance.inject({ url: `/api/models/m1/views/${VIEW}` });
    expect(view.body).toContain(STORED);
    expect(view.body).not.toContain(NEW_PNG);
    const profiles = await instance.inject({ url: '/api/models/m1/profiles' });
    expect(profiles.json<{ items: { id: string; imagePath?: string }[] }>().items).toContainEqual(
      expect.objectContaining({ id: 'p-logo', imagePath: STORED }),
    );
    // The undo takes the edits away and leaves the other session's image.
    await ok(instance, result.inverse);
    expect(await images(instance)).toEqual([{ path: STORED, bytes: IMG_3.length, used: false }]);
  });

  it('takes the image that a dry run found when the model holds its bytes', async () => {
    const instance = await app(new Map([[STORED, IMG_2]]));
    const found = await ok(instance, addImage(NEW_PNG, Uint8Array.from(IMG_2)), true);
    expect(found.image).toBe(STORED);
    await ok(instance, await setImage(instance, found.image ?? null));
    expect(await images(instance)).toEqual([{ path: STORED, bytes: IMG_2.length, used: true }]);
  });

  it('exports the image in the archive only while it is used', async () => {
    const instance = await app();
    await ok(instance, addImage(NEW_PNG, IMG_3));
    const unused = await instance.inject({ url: '/api/models/m1/export' });
    // Plain XML: a model without images in use is no archive (ArchiveManager.saveModel).
    expect(new TextDecoder().decode(unused.rawPayload.subarray(0, 5))).toBe('<?xml');
    await ok(instance, await setImage(instance, NEW_PNG));
    const used = await instance.inject({ url: '/api/models/m1/export' });
    const file = loadArchimateFile(new Uint8Array(used.rawPayload));
    expect([...file.images.keys()]).toEqual([NEW_PNG]);
    expect(file.images.get(NEW_PNG)).toEqual(IMG_3);
  });
});
