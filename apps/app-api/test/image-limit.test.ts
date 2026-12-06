// The largest image that a model stores (decision K, ADR-0007; 8 MiB since the user's revision of
// 2026-11-14): addImage and the import of an archive take an image of exactly that size and give
// back its bytes, and refuse one byte more with 413 ImageTooLarge.

import { readFileSync } from 'node:fs';

import { loadArchimateFile, writeArchimateFile } from '@webarchi/archimate-io';
import { MAX_IMAGE_BYTES, createObject, type ArchimateModel } from '@webarchi/core';
import { describe, expect, it } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import { operate, operationsApp, withChildOfView } from './operations-app.ts';

const ARCHISURANCE = new URL(
  '../../../archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  import.meta.url,
);
const archisurance = loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;
const VIEW = '16fe3cf9';
const PATH = 'images/_limitLimitLimitLimitLimit.png';
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** A file of `size` bytes that starts as a PNG file does, so that addImage recognises it. */
function pngOfSize(size: number): Uint8Array {
  const bytes = new Uint8Array(size);
  for (let index = 0; index < size; index++) {
    bytes[index] = (index * 31 + 7) & 0xff;
  }
  bytes.set(PNG_SIGNATURE);
  return bytes;
}

/** Archisurance with an image object on a view that shows the image at {@link PATH}. */
function modelShowingImage(): ArchimateModel {
  return withChildOfView(
    archisurance,
    VIEW,
    createObject('DiagramModelImage', {
      id: 'limit-image',
      bounds: createObject('Bounds', { x: 500, y: 300, width: 100, height: 100 }),
      imagePath: PATH,
    }),
  );
}

function importArchive(app: AppInstance, bytes: Uint8Array) {
  return app.inject({
    method: 'POST',
    url: '/api/models/import?fileName=Large%20image.archimate',
    headers: { 'content-type': 'application/octet-stream' },
    payload: Buffer.from(bytes),
  });
}

const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');

describe('the largest image', { timeout: 120_000 }, () => {
  it('is 8 MiB', () => {
    expect(MAX_IMAGE_BYTES).toBe(8 * 1024 * 1024);
  });

  it('is added by addImage and served unchanged; one byte more is refused', async () => {
    const { app } = await operationsApp([['m1', archisurance]]);
    const largest = pngOfSize(MAX_IMAGE_BYTES);

    const added = await operate(app, { type: 'addImage', path: PATH, data: base64(largest) });
    expect(added.statusCode, added.body).toBe(200);
    const served = await app.inject({
      url: `/api/models/m1/image?path=${encodeURIComponent(PATH)}`,
    });
    expect(served.statusCode).toBe(200);
    expect(Buffer.compare(Buffer.from(served.rawPayload), Buffer.from(largest))).toBe(0);

    const tooLarge = await operate(app, {
      type: 'addImage',
      path: 'images/_limitLimitLimitLimitLarge.png',
      data: base64(pngOfSize(MAX_IMAGE_BYTES + 1)),
    });
    expect(tooLarge.statusCode).toBe(413);
    expect(tooLarge.json<{ code: string }>().code).toBe('ImageTooLarge');
  });

  it('is imported from an archive and exported with the same bytes; one byte more is refused', async () => {
    const { app } = await operationsApp([]);
    const largest = pngOfSize(MAX_IMAGE_BYTES);

    const imported = await importArchive(
      app,
      writeArchimateFile(modelShowingImage(), new Map([[PATH, largest]])),
    );
    expect(imported.statusCode, imported.body).toBe(201);
    const id = imported.json<{ id: string }>().id;
    const exported = await app.inject({ url: `/api/models/${id}/export` });
    expect(exported.statusCode).toBe(200);
    const image = loadArchimateFile(new Uint8Array(exported.rawPayload)).images.get(PATH);
    expect(image).toBeDefined();
    expect(Buffer.compare(Buffer.from(image ?? []), Buffer.from(largest))).toBe(0);

    const tooLarge = await importArchive(
      app,
      writeArchimateFile(modelShowingImage(), new Map([[PATH, pngOfSize(MAX_IMAGE_BYTES + 1)]])),
    );
    expect(tooLarge.statusCode).toBe(413);
    expect(tooLarge.json<{ code: string }>().code).toBe('ImageTooLarge');
  });

  // The route sends the file as base64 in the operation importModel, and the inverse sends the
  // images of the model so; both were refused with 500 above about 3 MiB before.
  it('is imported into a model from a file, and its inverse takes it away again', async () => {
    const { app } = await operationsApp([['m1', archisurance]]);
    const largest = pngOfSize(MAX_IMAGE_BYTES);
    const file = writeArchimateFile(modelShowingImage(), new Map([[PATH, largest]]));

    const imported = await app.inject({
      method: 'POST',
      url: '/api/models/m1/import?update=true',
      headers: { 'content-type': 'application/octet-stream' },
      payload: Buffer.from(file),
    });
    expect(imported.statusCode, imported.body).toBe(200);
    const served = await app.inject({
      url: `/api/models/m1/image?path=${encodeURIComponent(PATH)}`,
    });
    expect(Buffer.compare(Buffer.from(served.rawPayload), Buffer.from(largest))).toBe(0);

    const undone = await operate(
      app,
      imported.json<{ inverse: Parameters<typeof operate>[1] }>().inverse,
    );
    expect(undone.statusCode, undone.body).toBe(200);
    const gone = await app.inject({
      url: `/api/models/m1/image?path=${encodeURIComponent(PATH)}`,
    });
    expect(gone.statusCode).toBe(404);

    const redone = await operate(
      app,
      undone.json<{ inverse: Parameters<typeof operate>[1] }>().inverse,
    );
    expect(redone.statusCode, redone.body).toBe(200);
  });
});
