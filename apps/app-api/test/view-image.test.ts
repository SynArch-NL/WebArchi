// A view as an SVG image (GET /api/models/:modelId/views/:viewId/image): the document that the
// app-api draws from the view's read model on the notation, with the model's images as data URLs
// at their natural size, an image the model lacks left out, the file name of the download, the
// reasons of a refusal, and SVG as the only format.

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import { createObject } from '@webarchi/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import { operationsApp, withChildOfView } from './operations-app.ts';

const ARCHISURANCE = new URL(
  '../../../archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  import.meta.url,
);
const archisurance = loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;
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
    { images: { m1: new Map([[PNG_PATH, PNG]]) } },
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
