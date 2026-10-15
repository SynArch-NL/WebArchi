// @vitest-environment happy-dom

// The Figure and Image tabs (iteration 13, workset 7), as Archi's DiagramFigureTypeSection,
// IconVisibleSection, ImageSourceSection, and IconSection edit: the figure of the selected objects
// from its two previews, Show Icon, the image's source, an image chosen from the model's gallery
// or removed, and its position; and the image of an image object on its Main tab.

import { focusManager } from '@tanstack/react-query';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { OperationRequest } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';

import { PropertiesPanel } from '../src/workbench/properties/PropertiesPanel.tsx';
import {
  useWorkbench,
  WorkbenchProvider,
  type Selected,
} from '../src/workbench/WorkbenchContext.tsx';
import * as fixtures from './fixtures/archisurance.ts';
import * as recorded from './fixtures/operations.ts';
import { renderWithProviders, server, useFixtureServer } from './render.tsx';

useFixtureServer();
afterEach(() => {
  cleanup();
  focusManager.setFocused(undefined);
});

const LAYERED = '4056';
const versions = fixtures.views[LAYERED]?.versions ?? {};

const client: Selected = {
  id: '1337',
  kind: 'element',
  type: 'BusinessActor',
  label: 'Client',
  component: { viewId: LAYERED, id: '4071' },
};
const insurant: Selected = {
  id: '1368',
  kind: 'element',
  type: 'BusinessRole',
  label: 'Insurant',
  component: { viewId: LAYERED, id: '4072' },
};

/** The operations sent; the model holds two images. */
function routes() {
  const sent: OperationRequest[] = [];
  server.use(
    http.post('*/api/models/:modelId/operations', async ({ request }) => {
      sent.push((await request.json()) as OperationRequest);
      return HttpResponse.json(recorded.renameResult);
    }),
    http.get('*/api/models/:modelId/images', () =>
      HttpResponse.json({
        items: [
          { path: 'images/small.png', bytes: 10 },
          { path: 'images/large.svg', bytes: 900 },
        ],
      }),
    ),
    http.get('*/api/models/:modelId/image', () => new HttpResponse(null, { status: 404 })),
  );
  return sent;
}

/** The Layered View with Client's image its own, and an image object with an image. */
function withOwnImage() {
  const content = structuredClone(fixtures.views[LAYERED]);
  if (content === undefined) {
    throw new Error('No Layered View');
  }
  const visit = (object: Record<string, unknown>) => {
    for (const child of (object.children as Record<string, unknown>[] | undefined) ?? []) {
      if (child.id === '4071') {
        child.features = [{ eClass: 'Feature', name: 'imageSource', value: '1' }];
        child.imagePath = 'images/small.png';
      }
      visit(child);
    }
  };
  visit(content.view);
  (content.view as unknown as { children: Record<string, unknown>[] }).children.push({
    eClass: 'DiagramModelImage',
    id: 'image-1',
    features: [],
    documentation: '',
    imagePath: 'images/large.svg',
    bounds: { eClass: 'Bounds', x: 900, y: 20, width: 200, height: 150 },
  });
  server.use(
    http.get(`*/api/models/:modelId/views/${LAYERED}`, () =>
      HttpResponse.json({ ...content, versions: { ...content.versions, 'image-1': 'v-image' } }),
    ),
  );
}

function Choose({ selection }: { selection: readonly Selected[] }) {
  const { select } = useWorkbench();
  return (
    <button
      type="button"
      onClick={() => {
        select(selection);
      }}
    >
      Choose
    </button>
  );
}

async function openTab(chosen: readonly Selected[], tab: string) {
  renderWithProviders(
    <WorkbenchProvider modelId={fixtures.MODEL_ID}>
      <Choose selection={chosen} />
      <PropertiesPanel />
    </WorkbenchProvider>,
  );
  act(() => {
    fireEvent.click(screen.getByRole('button', { name: 'Choose' }));
  });
  fireEvent.click(await screen.findByRole('tab', { name: tab }));
}

async function lastSent(sent: OperationRequest[], count = 1) {
  await waitFor(() => {
    expect(sent).toHaveLength(count);
  });
  return sent[count - 1]?.operation;
}

const setFormat = (id: string, formats: Record<string, unknown>, expected = versions[id]) => ({
  type: 'setFormat',
  target: { kind: 'component', id },
  formats,
  expected,
});

describe('the Figure tab', () => {
  it('shows the two figures, the object’s chosen, and sets the other as Figure Type', async () => {
    const sent = routes();
    await openTab([client], 'Figure');
    const figures = within(await screen.findByRole('radiogroup', { name: 'Figure Type' }));
    const radios = figures.getAllByRole('radio');
    expect(radios.map((each) => each.getAttribute('aria-checked'))).toEqual(['true', 'false']);
    // Each preview is a drawing of the figure.
    expect(radios[0]?.querySelector('img')?.getAttribute('src')).toMatch(/^data:image\/svg\+xml/);
    fireEvent.click(figures.getByRole('radio', { name: 'The figure of the element type' }));
    expect(await lastSent(sent)).toEqual(setFormat('4071', { figure: 1 }));
  });

  it('shows no figures for objects of different element classes', async () => {
    routes();
    await openTab([client, insurant], 'Figure');
    await waitFor(() => {
      expect(screen.queryByRole('radiogroup', { name: 'Figure Type' })).toBeNull();
    });
  });
});

describe('the Image tab', () => {
  it('sets Show Icon, the source, and the position; the image waits for its own source', async () => {
    const sent = routes();
    await openTab([client], 'Image');
    fireEvent.change(await screen.findByRole('combobox', { name: 'Show Icon' }), {
      target: { value: '2' },
    });
    expect(await lastSent(sent)).toEqual(setFormat('4071', { iconVisible: 2 }));
    // An element's image comes from its specialization: the chooser is disabled.
    expect(screen.getByRole('button', { name: 'Choose an image' })).toHaveProperty(
      'disabled',
      true,
    );
    fireEvent.change(screen.getByRole('combobox', { name: 'Image' }), { target: { value: '1' } });
    expect(await lastSent(sent, 2)).toEqual(setFormat('4071', { imageSource: 1 }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Position' }), {
      target: { value: '9' },
    });
    expect(await lastSent(sent, 3)).toEqual(setFormat('4071', { imagePosition: 9 }));
  });

  it('chooses an image from the model’s gallery, and removes it', async () => {
    const sent = routes();
    withOwnImage();
    await openTab([client], 'Image');
    fireEvent.click(await screen.findByRole('button', { name: 'Choose an image' }));
    const gallery = await screen.findByRole('dialog', { name: 'My Images' });
    const images = await within(gallery).findAllByRole('option');
    // The smallest first, the current image chosen.
    expect(images.map((each) => each.getAttribute('aria-label'))).toEqual([
      'images/small.png',
      'images/large.svg',
    ]);
    expect(images[0]?.getAttribute('aria-selected')).toBe('true');
    fireEvent.click(within(gallery).getByRole('option', { name: 'images/large.svg' }));
    fireEvent.click(within(gallery).getByRole('button', { name: 'OK' }));
    expect(await lastSent(sent)).toEqual(setFormat('4071', { imagePath: 'images/large.svg' }));
    fireEvent.click(screen.getByRole('button', { name: 'Image menu' }));
    fireEvent.click(
      within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Remove Image' }),
    );
    expect(await lastSent(sent, 2)).toEqual(setFormat('4071', { imagePath: null }));
  });

  it('leaves Enter on Cancel to Cancel, and Enter on a thumbnail chooses it', async () => {
    const sent = routes();
    withOwnImage();
    await openTab([client], 'Image');
    fireEvent.click(await screen.findByRole('button', { name: 'Choose an image' }));
    let gallery = await screen.findByRole('dialog', { name: 'My Images' });
    fireEvent.click(await within(gallery).findByRole('option', { name: 'images/large.svg' }));
    // Enter on Cancel is the button's own: nothing is chosen (the click follows natively).
    const cancel = within(gallery).getByRole('button', { name: 'Cancel' });
    const notPrevented = fireEvent.keyDown(cancel, { key: 'Enter' });
    expect(notPrevented).toBe(true);
    fireEvent.click(cancel);
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'My Images' })).toBeNull();
    });
    expect(sent).toHaveLength(0);
    // Enter on a thumbnail chooses that image.
    fireEvent.click(screen.getByRole('button', { name: 'Choose an image' }));
    gallery = await screen.findByRole('dialog', { name: 'My Images' });
    fireEvent.keyDown(await within(gallery).findByRole('option', { name: 'images/large.svg' }), {
      key: 'Enter',
    });
    expect(await lastSent(sent)).toEqual(setFormat('4071', { imagePath: 'images/large.svg' }));
  });

  it('sets the image of an image object on its Main tab', async () => {
    const sent = routes();
    withOwnImage();
    await openTab(
      [
        {
          id: 'image-1',
          kind: 'component',
          type: 'DiagramModelImage',
          label: 'Image',
          component: { viewId: LAYERED, id: 'image-1' },
        },
      ],
      'Main',
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Choose an image' }));
    const gallery = await screen.findByRole('dialog', { name: 'My Images' });
    fireEvent.doubleClick(await within(gallery).findByRole('option', { name: 'images/small.png' }));
    expect(await lastSent(sent)).toEqual(
      setFormat('image-1', { imagePath: 'images/small.png' }, 'v-image'),
    );
  });
});
