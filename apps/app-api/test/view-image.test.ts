// A view as an SVG image (GET /api/models/:modelId/views/:viewId/image): the document that the
// app-api draws from the view's read model on the notation, with the model's images as data URLs
// at their natural size, an image the model lacks left out, the file name of the download, the
// reasons of a refusal, SVG as the only format, and the bound of the image (#294): how many
// components and images a drawn view has at most, how many bytes of images its document holds,
// and how many of its image reads run at once. And the strength of an influence in its label (#654),
// in the image and in the preview of a label expression.

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import { createObject, type ArchimateModel } from '@webarchi/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import { CALLS_AT_ONCE } from '../src/healthydata/permits.ts';
import type { Operation, OperationResult } from '../src/models/operations-contract.ts';
import {
  MAX_IMAGE_BYTES,
  MAX_IMAGE_COMPONENTS,
  MAX_IMAGE_IMAGES,
} from '../src/models/view-image.ts';
import { lookUpOwner } from './fixed-owner.ts';
import { operate, operationsApp, versionOf, withChildOfView } from './operations-app.ts';

const ARCHISURANCE = new URL(
  '../../../archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  import.meta.url,
);
const archisurance = loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;
const KITCHEN_SINK = new URL(
  '../../../packages/archimate-io/test/fixtures/kitchen-sink/kitchen-sink.archimate',
  import.meta.url,
);
/** The Layered View of Archisurance, which shows Client and Insurant. */
const LAYERED = '4056';
const PNG_PATH = 'images/_viewImagePngViewImagePn.png';
const MISSING_PATH = 'images/_viewImageGoneViewImageGo.png';
/** A PNG of 3 by 2 pixels: the signature and an IHDR chunk; the route reads no further. */
const PNG = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 3,
  0, 0, 0, 2, 8, 6, 0, 0, 0, 0, 0, 0, 0,
]);

/** Archisurance with an image object in the Layered View, at its image's natural size. */
const withImage = (path: string) =>
  withChildOfView(
    archisurance,
    LAYERED,
    createObject('DiagramModelImage', {
      id: 'image-object',
      imagePath: path,
      bounds: createObject('Bounds', { x: 20, y: 20, width: -1, height: -1 }),
    }),
  );

let app: AppInstance;

beforeAll(async () => {
  ({ app } = await operationsApp(
    [
      ['m1', withImage(PNG_PATH)],
      ['m2', withImage(MISSING_PATH)],
    ],
    { images: { m1: new Map([[PNG_PATH, PNG]]) }, grantedButGone: ['no-such-model'] },
  ));
}, 60_000);

afterAll(async () => {
  await app.close();
});

const image = (modelId: string, viewId: string, query = '') =>
  app.inject({ method: 'GET', url: `/api/models/${modelId}/views/${viewId}/image${query}` });

describe('a view as an SVG image', () => {
  it('draws the view as a standalone SVG document, named after the view', async () => {
    const response = await image('m1', LAYERED);

    expect(response.statusCode, response.body).toBe(200);
    expect(response.headers['content-type']).toBe('image/svg+xml; charset=utf-8');
    expect(response.headers['content-disposition']).toContain('filename="Layered View.svg"');
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    // The document runs nothing on its own, and shows the images it holds as data URLs.
    expect(response.headers['content-security-policy']).toBe(
      "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox",
    );
    expect(response.body.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<svg ')).toBe(true);
    expect(response.body.endsWith('</svg>')).toBe(true);
    expect(response.body).toContain('viewBox="');
    // The names of the elements the view shows are its text.
    expect(response.body).toContain('Client');
    expect(response.body).toContain('Insurant');
    expect(response.headers['server-timing']).toMatch(/healthydata;dur=[\d.]+;desc="\d+ calls"/);
  });

  it('inlines the images that the view shows as data URLs, at their natural size', async () => {
    const response = await image('m1', LAYERED);

    const data = `data:image/png;base64,${Buffer.from(PNG).toString('base64')}`;
    const element = /<image\b[^>]*>/.exec(response.body)?.[0] ?? '';
    expect(element).toContain(`href="${data}"`);
    expect(element).toContain('width="3"');
    expect(element).toContain('height="2"');
  });

  it('leaves out an image that the model lacks, and draws the rest', async () => {
    const response = await image('m2', LAYERED);

    expect(response.statusCode, response.body).toBe(200);
    expect(response.body).not.toContain('<image');
    expect(response.body).toContain('Client');
  });

  it('refuses a view or a model that does not exist', async () => {
    const view = await image('m1', 'no-such-view');
    expect(view.statusCode).toBe(404);
    expect(view.json()).toMatchObject({ code: 'ViewNotFound' });

    const model = await image('no-such-model', LAYERED);
    expect(model.statusCode).toBe(404);
    expect(model.json()).toMatchObject({ code: 'ModelNotFound' });
  });

  it('draws SVG only', async () => {
    expect((await image('m1', LAYERED, '?format=svg')).statusCode).toBe(200);

    const png = await image('m1', LAYERED, '?format=png');
    expect(png.statusCode).toBe(400);
    expect(png.json()).toMatchObject({ code: 'InvalidRequest' });
  });
});

describe('the strength of an influence in the label of its connection (#654)', () => {
  const VIEW = 'id-view-relationships';
  const target = { kind: 'concept', id: 'id-rel-influence' } as const;

  it('follows the name in the image and in the preview of a label expression, as it is set and undone', async () => {
    const file = loadArchimateFile(new Uint8Array(readFileSync(KITCHEN_SINK)));
    const built = await operationsApp([['m1', file.model]]);
    const read = (path: string) =>
      built.app.inject({ url: `/api/models/m1/views/${VIEW}/${path}` });
    const labels = async () =>
      [...(await read('image')).body.matchAll(/>([^<>]*(?:\+\+|strong)[^<>]*)<\/text>/g)].map(
        ([, text]) => text,
      );
    const preview = async (component: string, expression: string) =>
      (
        await read(
          `label-preview?component=${component}&expression=${encodeURIComponent(expression)}`,
        )
      ).json<{ text: string | null }>().text;
    try {
      // The influence has no name: the strength stands alone, behind Archi's space.
      expect(await labels()).toEqual(['&#160;++']);
      expect(await preview('id-rc-influence', 'by ${type}')).toBe('by Influence relation ++');
      expect(await preview('id-rc-influence', '${strength}${strength}')).toBe('++++');
      expect(await preview('id-rc-influence', '')).toBeNull();
      // An expression that gives nothing leaves the strength alone, as in the view.
      expect(await preview('id-rc-influence', '${documentation}')).toBe(' ++');
      expect(await preview('id-rc-influence-plain', '${type}')).toBe('Influence relation');
      expect(await preview('id-rc-access-read', '${type}')).toBe('Access relation');

      const apply = async (operation: Operation) => {
        const response = await operate(built.app, operation);
        expect(response.statusCode, response.body).toBe(200);
        return response.json<OperationResult>();
      };
      const expected = () => versionOf(built.app, target);
      await apply({ type: 'rename', target, name: 'helps', expected: await expected() });
      const strength = 'strong';
      const set = await apply({
        type: 'setStrength',
        target,
        strength,
        expected: await expected(),
      });
      expect(await labels()).toEqual(['helps strong']);
      await apply(set.inverse);
      expect(await labels()).toEqual(['helps ++']);
    } finally {
      await built.app.close();
    }
  });
});

/** A PNG of 3 by 2 pixels of the given length: the route reads its header only. */
function pngOf(length: number, mark: number): Uint8Array {
  const bytes = new Uint8Array(length);
  bytes.set(PNG);
  bytes[PNG.length] = mark & 0xff;
  bytes[PNG.length + 1] = (mark >> 8) & 0xff;
  return bytes;
}

const imagePath = (index: number) => `images/_bound${String(index).padStart(18, '0')}.png`;

const imageObject = (index: number) =>
  createObject('DiagramModelImage', {
    id: `bound-image-${String(index)}`,
    imagePath: imagePath(index),
    bounds: createObject('Bounds', { x: 20 + index, y: 20, width: 30, height: 20 }),
  });

const note = (index: number) =>
  createObject('DiagramModelNote', {
    id: `bound-note-${String(index)}`,
    content: 'A note',
    bounds: createObject('Bounds', { x: 20 + index, y: 20, width: 120, height: 55 }),
  });

/** Archisurance with a group in the Layered View that holds the given objects. */
function withObjects(
  children: readonly ReturnType<typeof note | typeof imageObject>[],
): ArchimateModel {
  return withChildOfView(
    archisurance,
    LAYERED,
    createObject('DiagramModelGroup', {
      id: 'bound-group',
      name: 'Bound',
      bounds: createObject('Bounds', { x: 0, y: 2000, width: 2000, height: 2000 }),
      children: [...children],
    }),
  );
}

const many = <T>(count: number, make: (index: number) => T): T[] =>
  Array.from({ length: count }, (_, index) => make(index));

describe('the bound of a view as an image (#294)', { timeout: 120_000 }, () => {
  it('reads the images of a view a few at a time, as one read does', async () => {
    const count = 60;
    const built = await operationsApp([['m1', withObjects(many(count, imageObject))]], {
      images: { m1: new Map(many(count, (index) => [imagePath(index), pngOf(100, index)])) },
      // Every call takes a moment, so that the calls of the image reads overlap.
      latencyMs: 2,
    });
    try {
      const response = await built.app.inject({ url: `/api/models/m1/views/${LAYERED}/image` });

      expect(response.statusCode, response.body.slice(0, 300)).toBe(200);
      expect(response.body.match(/<image\b/g)).toHaveLength(count);
      // Before, every image was read at once: as many calls open as the view shows images.
      expect(built.healthyData.maxOpen()).toBeLessThanOrEqual(CALLS_AT_ONCE);
    } finally {
      await built.app.close();
    }
  });

  it('refuses a view that shows more images than the bound, before it reads one', async () => {
    const count = MAX_IMAGE_IMAGES + 1;
    // The model holds none of the images: the view names them, which is what counts.
    const built = await operationsApp([['m1', withObjects(many(count, imageObject))]]);
    try {
      await lookUpOwner(built.app);
      const atFirst = built.healthyData.calls();
      await built.app.inject({ url: `/api/models/m1/views/${LAYERED}` });
      const callsOfView = built.healthyData.calls() - atFirst;
      await built.app.inject({ url: '/api/models/m1' });
      const callsOfModel = built.healthyData.calls() - atFirst - callsOfView;
      const before = built.healthyData.calls();
      const response = await built.app.inject({ url: `/api/models/m1/views/${LAYERED}/image` });

      expect(response.statusCode).toBe(422);
      expect(response.json()).toMatchObject({
        statusCode: 422,
        code: 'ViewTooLarge',
        message: 'The view shows 1001 images, more than 1000; it is not drawn as an image',
      });
      // The reads of the view and of the model, and no read of an image.
      expect(built.healthyData.calls() - before).toBe(callsOfView + callsOfModel);
    } finally {
      await built.app.close();
    }
  });

  it('refuses a view that shows more bytes of images than the bound, and reads no more', async () => {
    // Forty images of 2 MiB: the ninth one read passes the bound of 16 MiB, while the reads of
    // eleven more are under way and those of the other twenty still wait.
    const count = 40;
    const size = 2 * 1024 * 1024;
    const passing = Math.floor(MAX_IMAGE_BYTES / size) + 1;
    const built = await operationsApp([['m1', withObjects(many(count, imageObject))]], {
      images: { m1: new Map(many(count, (index) => [imagePath(index), pngOf(size, index)])) },
      // Every call takes a moment, so that reads wait behind the ones under way.
      latencyMs: 2,
    });
    try {
      await built.app.inject({ url: `/api/models/m1/views/${LAYERED}` });
      const callsOfView = built.healthyData.calls();
      await built.app.inject({ url: '/api/models/m1' });
      const callsOfModel = built.healthyData.calls() - callsOfView;
      const before = built.healthyData.calls();
      const response = await built.app.inject({ url: `/api/models/m1/views/${LAYERED}/image` });

      expect(MAX_IMAGE_BYTES).toBe(16 * 1024 * 1024);
      expect(response.statusCode).toBe(422);
      expect(response.json()).toMatchObject({
        code: 'ViewTooLarge',
        message:
          'The view shows more than 16777216 bytes of images, an image counted for every ' +
          'object that shows it; it is not drawn as an image',
      });
      // No image read starts after the refusal: the calls stay as they are at the answer, and
      // the images read are the ones that passed the bound and the ones under way by then, one
      // call each. Without that, the reads that waited would all be made behind the answer.
      const after = built.healthyData.calls();
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(built.healthyData.calls()).toBe(after);
      const imageReads = after - before - callsOfView - callsOfModel;
      expect(imageReads).toBeGreaterThanOrEqual(passing);
      expect(imageReads).toBeLessThanOrEqual(passing + CALLS_AT_ONCE - 1);
      expect(imageReads).toBeLessThan(count);
    } finally {
      await built.app.close();
    }
  });

  it('counts an image for every object that shows it, as the document holds it', async () => {
    // One image of 1 MiB that sixteen image objects show: one read, and the document holds it
    // sixteen times, which is the bound of 16 MiB.
    const uses = 16;
    const size = 1024 * 1024;
    const shared = imagePath(0);
    const showing = (index: number) =>
      createObject('DiagramModelImage', {
        id: `shared-image-${String(index)}`,
        imagePath: shared,
        bounds: createObject('Bounds', { x: 20 + index, y: 20, width: 30, height: 20 }),
      });
    const built = await operationsApp([['m1', withObjects(many(uses, showing))]], {
      images: { m1: new Map([[shared, pngOf(size, 0)]]) },
    });
    try {
      expect(uses * size).toBe(MAX_IMAGE_BYTES);
      const atBound = await built.app.inject({ url: `/api/models/m1/views/${LAYERED}/image` });
      expect(atBound.statusCode, atBound.body.slice(0, 300)).toBe(200);
      expect(atBound.body.match(/<image\b/g)).toHaveLength(uses);
      // The images as base64, four bytes for every three, and the drawing of the view around
      // them: before, the bound counted this image once, and a document grew with every object
      // that showed it.
      const base64 = (MAX_IMAGE_BYTES / 3) * 4;
      expect(atBound.body.length).toBeGreaterThan(base64);
      expect(atBound.body.length).toBeLessThan(base64 + 1024 * 1024);

      const added = await operate(built.app, {
        type: 'addComponents',
        components: [
          {
            container: { kind: 'view', id: LAYERED },
            object: showing(uses) as unknown as Record<string, unknown>,
          },
        ],
      });
      expect(added.statusCode, added.body.slice(0, 300)).toBe(200);
      const before = built.healthyData.calls();
      const beyond = await built.app.inject({ url: `/api/models/m1/views/${LAYERED}/image` });
      expect(beyond.statusCode).toBe(422);
      expect(beyond.json()).toMatchObject({
        statusCode: 422,
        code: 'ViewTooLarge',
        message:
          'The view shows more than 16777216 bytes of images, an image counted for every ' +
          'object that shows it; it is not drawn as an image',
      });
      // The refusal is short, where the document would have been 22 MiB and more.
      expect(beyond.body.length).toBeLessThan(1000);
      expect(built.healthyData.calls()).toBeGreaterThan(before);
    } finally {
      await built.app.close();
    }
  });

  it('draws a view of as many components as the bound, and refuses one more', async () => {
    // The Layered View has 65 components; the group is one more.
    const built = await operationsApp([['m1', withObjects(many(MAX_IMAGE_COMPONENTS - 66, note))]]);
    try {
      const atBound = await built.app.inject({ url: `/api/models/m1/views/${LAYERED}/image` });
      expect(atBound.statusCode, atBound.body.slice(0, 300)).toBe(200);

      const added = await operate(built.app, {
        type: 'addComponents',
        components: [
          {
            container: { kind: 'view', id: LAYERED },
            object: note(MAX_IMAGE_COMPONENTS) as unknown as Record<string, unknown>,
          },
        ],
      });
      expect(added.statusCode, added.body.slice(0, 300)).toBe(200);
      const beyond = await built.app.inject({ url: `/api/models/m1/views/${LAYERED}/image` });
      expect(beyond.statusCode).toBe(422);
      expect(beyond.json()).toMatchObject({
        code: 'ViewTooLarge',
        message:
          'The view has 10001 objects and connections, more than 10000; it is not drawn as an image',
      });
    } finally {
      await built.app.close();
    }
  });
});
