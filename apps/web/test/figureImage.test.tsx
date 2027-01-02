// @vitest-environment happy-dom

// The Figure and Image tabs (iteration 13, workset 7), as Archi's DiagramFigureTypeSection,
// IconVisibleSection, ImageSourceSection, and IconSection edit: the figure of the selected objects
// from its two previews, Show Icon, the image's source, an image chosen from the model's gallery
// or removed, and its position; and the image of an image object on its Main tab. And from
// iteration 15: a new image from a file, dropped on the preview, or of another model, added in the
// edit that shows it, and an unused image deleted in the gallery.

import { focusManager } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { OperationRequest } from '@webarchi/app-api-client';
import { MAX_IMAGE_BYTES } from '@webarchi/core';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, onTestFinished } from 'vitest';

import { editsOver } from '../src/api/changesUnderWay.ts';
import { Notices } from '../src/editing/EditingControls.tsx';
import { ContextMenu } from '../src/menu/ContextMenu.tsx';
import { editLostOptions } from '../src/session/session.ts';
import { PropertiesPanel } from '../src/workbench/properties/PropertiesPanel.tsx';
import {
  useWorkbench,
  WorkbenchProvider,
  type Selected,
} from '../src/workbench/WorkbenchContext.tsx';
import * as fixtures from './fixtures/archisurance.ts';
import * as recorded from './fixtures/operations.ts';
import { gate } from './gate.ts';
import { holdReadLimits } from './readLimits.ts';
import { OWNER, renderWithProviders, server, useFixtureServer } from './render.tsx';
import { endUnderWay } from './underWay.ts';

useFixtureServer();
afterEach(async () => {
  await endUnderWay();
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
          { path: 'images/small.png', bytes: 10, used: true },
          { path: 'images/large.svg', bytes: 900, used: true },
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
  const { client: queries } = renderWithProviders(
    <WorkbenchProvider access={OWNER} modelId={fixtures.MODEL_ID}>
      <Choose selection={chosen} />
      <PropertiesPanel />
      <Notices />
    </WorkbenchProvider>,
  );
  act(() => {
    fireEvent.click(screen.getByRole('button', { name: 'Choose' }));
  });
  fireEvent.click(await screen.findByRole('tab', { name: tab }));
  return queries;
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
    const images = await within(
      await within(gallery).findByRole('listbox', { name: 'My Images' }),
    ).findAllByRole('option');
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

describe('a new image (iteration 15)', () => {
  /** A PNG of one pixel. */
  const PNG = Uint8Array.from(
    atob(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
    ),
    (character) => character.charCodeAt(0),
  );

  /**
   * The operations sent, and the answer of a dry run of addImage: the path of the same bytes when
   * `known` names one, or else the path asked for.
   */
  function uploads(known?: string) {
    const sent: OperationRequest[] = [];
    server.use(
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        const body = (await request.json()) as OperationRequest;
        sent.push(body);
        if (body.dryRun === true && body.operation.type === 'addImage') {
          return HttpResponse.json({
            ...recorded.renameResult,
            dryRun: true,
            changed: known === undefined,
            versions: [],
            image: known ?? body.operation.path,
          });
        }
        return HttpResponse.json(recorded.renameResult);
      }),
      http.get('*/api/models/:modelId/images', ({ params }) =>
        HttpResponse.json({
          items:
            params.modelId === fixtures.MODEL_ID
              ? [
                  { path: 'images/small.png', bytes: 10, used: true },
                  { path: 'images/unused.png', bytes: 20, used: false },
                ]
              : [{ path: 'images/other.png', bytes: PNG.length, used: true }],
        }),
      ),
      http.get('*/api/models/:modelId/image', () =>
        HttpResponse.arrayBuffer(PNG.slice().buffer, { headers: { 'content-type': 'image/png' } }),
      ),
      http.get('*/api/models', () =>
        HttpResponse.json({
          items: [
            ...fixtures.models.items,
            {
              id: 'other-model',
              iri: 'https://synarch.nl/id/model/other-model',
              name: 'Another model',
            },
          ],
        }),
      ),
    );
    return sent;
  }

  const imageFile = (bytes: Uint8Array, name: string) =>
    new File([bytes.slice().buffer], name, { type: 'image/png' });

  it('adds a file from "Open from File..." with the setting of the image, as one edit', async () => {
    const sent = uploads();
    withOwnImage();
    await openTab([client], 'Image');
    fireEvent.click(await screen.findByRole('button', { name: 'Choose an image' }));
    const gallery = await screen.findByRole('dialog', { name: 'My Images' });
    // The open model first, then the library's other models, and "Open from File...".
    const sources = within(gallery).getByRole('listbox', { name: 'Select' });
    const names = within(sources)
      .getAllByRole('option')
      .map((each) => each.textContent);
    await waitFor(() => {
      expect(within(sources).getAllByRole('option')[0]?.textContent).toBe('Archisurance');
    });
    expect(names.at(-1)).toBe('Open from File...');
    fireEvent.change(within(gallery).getByLabelText('Open from File...'), {
      target: { files: [imageFile(PNG, 'Logo.PNG')] },
    });
    // A dry run tells the path; then one compound adds the image and shows it.
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    const [dryRun, edit] = sent;
    expect(dryRun?.dryRun).toBe(true);
    const add = dryRun?.operation as Extract<OperationRequest['operation'], { type: 'addImage' }>;
    expect(add.path).toMatch(/^images\/_[A-Za-z0-9_-]{22}\.png$/);
    expect(atob(add.data).length).toBe(PNG.length);
    expect(edit?.operation).toEqual({
      type: 'compound',
      operations: [add, setFormat('4071', { imagePath: add.path })],
    });
  });

  it('reads the model again when the dry run of addImage meets a conflict, as its notice says (#455)', async () => {
    uploads();
    withOwnImage();
    const sent: OperationRequest[] = [];
    server.use(
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        const body = (await request.json()) as OperationRequest;
        sent.push(body);
        // Another image took the path since the gallery was read.
        return HttpResponse.json(
          {
            ...recorded.conflictError,
            code: 'ObjectExists',
            message: 'The model holds another image under that path',
            conflicts: [],
          },
          { status: 409 },
        );
      }),
    );
    await openTab([client], 'Image');
    const preview = await screen.findByTestId('image-preview');
    // The reads of the open model from now on, but its images' bytes.
    let reads = 0;
    const started = ({ request }: { request: Request }) => {
      const path = new URL(request.url).pathname;
      if (
        request.method === 'GET' &&
        path.includes(`/api/models/${fixtures.MODEL_ID}`) &&
        !path.endsWith('/image')
      ) {
        reads += 1;
      }
    };
    server.events.on('request:start', started);
    onTestFinished(() => {
      server.events.removeListener('request:start', started);
    });
    fireEvent.drop(preview, {
      dataTransfer: { files: [imageFile(PNG, 'copy.png')], types: ['Files'] },
    });
    const notice = await screen.findByRole('alert');
    expect(notice.textContent).toContain(
      'Set Image was not done: The model holds another image under that path. The model has ' +
        'been read again.',
    );
    expect(sent.map((each) => [each.operation.type, each.dryRun])).toEqual([['addImage', true]]);
    await waitFor(() => {
      expect(reads).toBeGreaterThan(0);
    });
  });

  it('shows the image that the model holds already, without adding it again', async () => {
    const sent = uploads('images/small.png');
    withOwnImage();
    await openTab([client], 'Image');
    fireEvent.drop(await screen.findByTestId('image-preview'), {
      dataTransfer: { files: [imageFile(PNG, 'copy.png')], types: ['Files'] },
    });
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    expect(sent[1]?.operation).toEqual(setFormat('4071', { imagePath: 'images/small.png' }));
  });

  it('copies an image of another model of the library', async () => {
    const sent = uploads();
    withOwnImage();
    await openTab([client], 'Image');
    fireEvent.click(await screen.findByRole('button', { name: 'Choose an image' }));
    const gallery = await screen.findByRole('dialog', { name: 'My Images' });
    const sources = within(gallery).getByRole('listbox', { name: 'Select' });
    fireEvent.click(await within(sources).findByRole('option', { name: 'Another model' }));
    fireEvent.doubleClick(await within(gallery).findByRole('option', { name: 'images/other.png' }));
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    expect(sent[1]?.operation.type).toBe('compound');
  });

  // An image is an edit from the choice of the user on: a sign-out waits for what it reads first, and the
  // sign-in screen tells when that fails (#612). Nobody is signed in here, as after a sign-out.
  const CHOICES = [
    {
      of: 'a file',
      choose: (bytes: Promise<ArrayBuffer>) => {
        const file = imageFile(PNG, 'Logo.png');
        Object.defineProperty(file, 'arrayBuffer', { value: () => bytes });
        fireEvent.drop(screen.getByTestId('image-preview'), {
          dataTransfer: { files: [file], types: ['Files'] },
        });
        return Promise.resolve();
      },
    },
    {
      of: 'another model',
      choose: async (bytes: Promise<ArrayBuffer>) => {
        fireEvent.click(await screen.findByRole('button', { name: 'Choose an image' }));
        const gallery = await screen.findByRole('dialog', { name: 'My Images' });
        fireEvent.click(await within(gallery).findByRole('option', { name: 'Another model' }));
        const image = await within(gallery).findByRole('option', { name: 'images/other.png' });
        server.use(
          http.get('*/api/models/other-model/image', async () =>
            bytes.then(
              (all) => HttpResponse.arrayBuffer(all, { headers: { 'content-type': 'image/png' } }),
              () => new HttpResponse(null, { status: 503 }),
            ),
          ),
        );
        fireEvent.doubleClick(image);
      },
    },
  ];

  it.each(CHOICES)('of $of counts as an edit until it is sent (#612)', async ({ choose }) => {
    const sent = uploads();
    withOwnImage();
    const queries = await openTab([client], 'Image');
    await screen.findByTestId('image-preview');
    expect(editsOver()).toBeUndefined();
    const read = gate();
    await choose(read.passed.then(() => PNG.slice().buffer));
    expect(editsOver()).toBeDefined();
    expect(sent).toHaveLength(0);
    const over = editsOver();
    read.open();
    await over;
    // The wait ends with the edit handed over, not with its dry run before it.
    expect(sent.map((each) => each.dryRun === true)).toEqual([true, false]);
    expect(queries.getQueryData(editLostOptions().queryKey)).toBeUndefined();
  });

  it.each(CHOICES)('of $of that cannot be read is told of (#612)', async ({ choose }) => {
    const sent = uploads();
    withOwnImage();
    const queries = await openTab([client], 'Image');
    await screen.findByTestId('image-preview');
    const read = gate();
    await choose(read.passed.then(() => Promise.reject(new Error('It cannot be read'))));
    read.open();
    await waitFor(() => {
      expect(editsOver()).toBeUndefined();
    });
    expect(queries.getQueryData(editLostOptions().queryKey)).toBe(true);
    expect(sent).toHaveLength(0);
  });

  it.each(CHOICES)(
    'of $of has the limit of a read for its bytes, and a longer one for its upload (#567)',
    async ({ choose }) => {
      const sent = uploads();
      withOwnImage();
      await openTab([client], 'Image');
      await screen.findByTestId('image-preview');
      const upload = gate();
      server.use(http.post('*/api/models/:modelId/operations', () => upload.passed));
      const limits = holdReadLimits();
      await choose(Promise.resolve(PNG.slice().buffer));
      await waitFor(() => {
        expect(limits.set).toEqual([10_000, 60_000]);
      });
      upload.open();
      await waitFor(() => {
        expect(sent).toHaveLength(2);
      });
      // Bytes that never come.
      await choose(new Promise(() => undefined));
      await limits.pass(3);
      expect(limits.set.at(-1)).toBe(10_000);
      await waitFor(() => {
        expect(editsOver()).toBeUndefined();
      });
      expect(sent).toHaveLength(2);
    },
  );

  it('deletes an image that no object shows, and only such an image', async () => {
    const sent = uploads();
    withOwnImage();
    await openTab([client], 'Image');
    fireEvent.click(await screen.findByRole('button', { name: 'Choose an image' }));
    const gallery = await screen.findByRole('dialog', { name: 'My Images' });
    const remove = within(gallery).getByRole('button', { name: 'Delete' });
    // The current image is in use.
    expect(remove).toHaveProperty('disabled', true);
    fireEvent.click(
      await within(gallery).findByRole('option', { name: 'images/unused.png (not used)' }),
    );
    expect(remove).toHaveProperty('disabled', false);
    fireEvent.click(remove);
    expect(await lastSent(sent)).toEqual({ type: 'deleteImage', path: 'images/unused.png' });
  });

  it('has the menu of the Magic Connector over the gallery while a Delete waits behind its edit (#644)', async () => {
    uploads();
    withOwnImage();
    const stored = gate();
    server.use(
      http.post('*/api/models/:modelId/operations', async () => {
        await stored.passed;
        return undefined;
      }),
    );
    await openTab([client], 'Image');
    fireEvent.click(await screen.findByRole('button', { name: 'Choose an image' }));
    const gallery = await screen.findByRole('dialog', { name: 'My Images' });
    render(
      <ContextMenu
        label="Magic"
        at={{ x: 0, y: 0 }}
        entries={[{ kind: 'action', id: 'one', label: 'One' }]}
        onChoose={() => undefined}
        onClose={() => undefined}
        asks
      />,
    );
    const menu = () => screen.queryByRole('menu', { name: 'Magic' });
    fireEvent.click(
      await within(gallery).findByRole('option', { name: 'images/unused.png (not used)' }),
    );
    expect(menu()).toBeNull();
    fireEvent.click(within(gallery).getByRole('button', { name: 'Delete' }));
    expect(gallery.contains(menu())).toBe(true);
    expect(menu()).not.toBeNull();
    stored.open();
    await waitFor(() => {
      expect(menu()).toBeNull();
    });
  });

  it('refuses a file above the largest image without reading it, and sends nothing', async () => {
    const sent = uploads();
    withOwnImage();
    await openTab([client], 'Image');
    const large = imageFile(new Uint8Array(MAX_IMAGE_BYTES + 1), 'large.png');
    Object.defineProperty(large, 'arrayBuffer', {
      value: () => Promise.reject(new Error('read')),
    });
    fireEvent.drop(await screen.findByTestId('image-preview'), {
      dataTransfer: { files: [large], types: ['Files'] },
    });
    expect(
      await screen.findByText(new RegExp(`at most ${String(MAX_IMAGE_BYTES)} can be stored`)),
    ).toBeTruthy();
    expect(sent).toHaveLength(0);
  });

  it('chooses nothing in another model shown by Space, as by a click', async () => {
    uploads();
    withOwnImage();
    await openTab([client], 'Image');
    fireEvent.click(await screen.findByRole('button', { name: 'Choose an image' }));
    const gallery = await screen.findByRole('dialog', { name: 'My Images' });
    const sources = within(gallery).getByRole('listbox', { name: 'Select' });
    const other = await within(sources).findByRole('option', { name: 'Another model' });
    expect(within(gallery).getByRole('button', { name: 'OK' })).toHaveProperty('disabled', false);
    fireEvent.keyDown(other, { key: ' ' });
    expect(other.getAttribute('aria-selected')).toBe('true');
    expect(within(gallery).getByRole('button', { name: 'OK' })).toHaveProperty('disabled', true);
  });

  it('reports a file that is no image, and sends nothing', async () => {
    const sent = uploads();
    withOwnImage();
    await openTab([client], 'Image');
    fireEvent.drop(await screen.findByTestId('image-preview'), {
      dataTransfer: {
        files: [imageFile(new TextEncoder().encode('not an image'), 'notes.txt')],
        types: ['Files'],
      },
    });
    // Nothing was sent and nothing is read again, so the notice says neither (#455).
    const notice = await screen.findByText(/Not a supported image file/);
    expect(notice.textContent).toContain('Set Image was not done: Not a supported image file');
    expect(notice.textContent).not.toContain('not known');
    expect(notice.textContent).not.toContain('read again');
    expect(sent).toHaveLength(0);
  });
});
