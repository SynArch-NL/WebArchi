// @vitest-environment happy-dom

// What the drawings of the web hand to the one function that builds their scenes (drawnScene.ts). The
// comparison with Archi's images (#388) calls it with the app-api's answers themselves, so a drawing
// that hands it less than it read, such as no images, would pass there. That is held here, for the
// view of both shells and for the thumbnails of a template.

import { QueryClient } from '@tanstack/react-query';
import { cleanup, waitFor } from '@testing-library/react';
import type { ModelDetails, ViewContent } from '@webarchi/app-api-client';
import { DEFAULT_ARM_SETTINGS } from '@webarchi/core';
import type { Scene, SceneImage, ViewInput } from '@webarchi/notation';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { imageUrl } from '../src/api/queries.ts';
import { EditingProvider } from '../src/editing/EditingContext.tsx';
import { viewScene } from '../src/templates/thumbnails.ts';
import { drawnScene } from '../src/views/drawnScene.ts';
import { useViewScene } from '../src/views/viewScene.ts';
import * as fixtures from './fixtures/archisurance.ts';
import { renderWithProviders, server, useFixtureServer } from './render.tsx';

const MODEL = fixtures.MODEL_ID;
const VIEW = 'every-resource';

const at = (x: number, y: number, width = 200, height = 120) => ({ x, y, width, height });

/** A view that shows all that a scene draws besides the view itself. */
const VIEW_INPUT = {
  id: VIEW,
  eClass: 'ArchimateDiagramModel',
  children: [
    {
      eClass: 'DiagramModelReference',
      id: 'reference',
      referencedModel: 'other',
      bounds: at(0, 0),
    },
    { eClass: 'DiagramModelImage', id: 'image', imagePath: 'images/a.png', bounds: at(0, 200) },
    { eClass: 'DiagramModelNote', id: 'note', content: '${name}', bounds: at(0, 400) },
    {
      eClass: 'DiagramModelNote',
      id: 'legend',
      features: [{ name: 'legend', value: 'display=15,rows=15,offset=0,color=2,sort=1' }],
      bounds: at(0, 600),
    },
    {
      eClass: 'DiagramModelArchimateObject',
      id: 'outer',
      archimateElement: 'actor',
      bounds: at(400, 0, 300, 300),
      sourceConnections: [
        {
          eClass: 'DiagramModelArchimateConnection',
          id: 'nested',
          source: 'outer',
          target: 'inner',
          archimateRelationship: 'composes',
        },
      ],
      children: [
        {
          eClass: 'DiagramModelArchimateObject',
          id: 'inner',
          archimateElement: 'part',
          bounds: at(20, 60),
        },
      ],
    },
  ],
} satisfies ViewInput;
const CONTENT: ViewContent = {
  view: VIEW_INPUT,
  version: 'version',
  versions: {},
  concepts: [
    { id: 'actor', kind: 'element', type: 'BusinessActor', name: 'Client', label: 'Client' },
    { id: 'part', kind: 'element', type: 'BusinessActor', name: 'Part', label: 'Part' },
    { id: 'composes', kind: 'relationship', type: 'CompositionRelationship', name: '', label: '' },
  ],
  views: [
    {
      id: 'other',
      type: 'ArchimateDiagramModel',
      name: 'Another View',
      label: 'Another View',
    },
  ],
  labels: { note: 'The rendered label' },
};
const MODEL_DETAILS: ModelDetails = {
  ...fixtures.model,
  // Archi's defaults hide the nested connection; this model shows it.
  arm: { ...fixtures.model.arm, hiddenRelationsTypes: [] },
  appearance: { ...fixtures.model.appearance, fillColours: { BusinessActor: '#123456' } },
};
const IMAGES: ReadonlyMap<string, SceneImage> = new Map([
  ['images/a.png', { href: imageUrl(MODEL, 'images/a.png'), width: 30, height: 10 }],
]);

useFixtureServer();
beforeEach(() => {
  server.use(
    http.get(`*/api/models/${MODEL}`, () => HttpResponse.json(MODEL_DETAILS)),
    http.get(`*/api/models/${MODEL}/views/${VIEW}`, () => HttpResponse.json(CONTENT)),
  );
  vi.stubGlobal(
    'Image',
    class {
      src = '';
      naturalWidth = 30;
      naturalHeight = 10;
      decode(): Promise<void> {
        return Promise.resolve();
      }
    },
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the scene of a view', () => {
  const expected = drawnScene(CONTENT, MODEL_DETAILS, IMAGES);

  it('differs without any one of what it draws besides the view', () => {
    const { arm, appearance } = MODEL_DETAILS;
    for (const [missing, scene] of Object.entries({
      images: drawnScene(CONTENT, MODEL_DETAILS, new Map()),
      labels: drawnScene({ ...CONTENT, labels: {} }, MODEL_DETAILS, IMAGES),
      views: drawnScene({ ...CONTENT, views: [] }, MODEL_DETAILS, IMAGES),
      arm: drawnScene(CONTENT, { arm: DEFAULT_ARM_SETTINGS, appearance }, IMAGES),
      fillColours: drawnScene(CONTENT, { arm, appearance: {} }, IMAGES),
      concepts: drawnScene(CONTENT, MODEL_DETAILS, IMAGES, new Map()),
    })) {
      expect(scene, missing).not.toEqual(expected);
    }
  });

  it('is built from all that was read, for the view of both shells', async () => {
    let scene: Scene | undefined;
    const Probe = () => {
      ({ scene } = useViewScene(MODEL, VIEW));
      return null;
    };
    renderWithProviders(
      <EditingProvider modelId={MODEL} canEdit>
        <Probe />
      </EditingProvider>,
    );
    await waitFor(() => {
      expect(scene).toBeDefined();
    });
    expect(scene).toEqual(expected);
  });

  it('is built from all that was read, for the thumbnails of a template', async () => {
    expect(await viewScene(new QueryClient(), MODEL, VIEW)).toEqual(expected);
  });
});
