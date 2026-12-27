// @vitest-environment happy-dom

// Creating in the touch shell while the folders of the model are still being read (#598): a new view
// and a new element go into a top-level folder, whose ID comes with that read. The sheet or the
// picker that asks for them stays open while it waits, and creates once with what was typed; when the
// read fails it says so and keeps what was typed; and closed, or left with the model, it makes nothing.

import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { OperationRequest } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../src/App.tsx';
import { resetShell, switchShell } from '../src/shells/shell.ts';
import { recentTypes } from '../src/touch/newEntries.ts';
import { FakeEventSource } from './fakeEventSource.ts';
import * as fixtures from './fixtures/archisurance.ts';
import { gate } from './gate.ts';
import { useLayoutHeight } from './layoutHeight.ts';
import { readsSettled, renderWithProviders, server, useFixtureServer } from './render.tsx';

const LAYERED = '4056';
const MODEL = fixtures.MODEL_ID;
/** The model's folders of views and of business elements. */
const VIEWS_FOLDER = 'e64e9b49';
const BUSINESS_FOLDER = '8c90fdfa';

const VIEW_WAITS = 'Reading the folders of the model, then creating the view…';
const VIEW_FAILED =
  'The view was not created, as the folders of the model could not be read: The storage is away';
const ELEMENT_WAITS = 'Reading the folders of the model, then creating "Broker" as Business Actor…';
const ELEMENT_FAILED =
  'The element was not created, as the folders of the model could not be read: The storage is away';

useLayoutHeight(2000);
useFixtureServer();

beforeEach(() => {
  window.localStorage.clear();
  window.location.hash = '#/';
  resetShell();
  vi.stubGlobal('EventSource', FakeEventSource);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  resetShell();
});

/** Answers every operation as made, with the version of a view that it created, and keeps it. */
function recordOperations(): OperationRequest['operation'][] {
  const sent: OperationRequest['operation'][] = [];
  server.use(
    http.post('*/api/models/:modelId/operations', async ({ request }) => {
      const { operation } = (await request.json()) as OperationRequest;
      sent.push(operation);
      return HttpResponse.json({
        dryRun: false,
        changed: true,
        valid: true,
        violations: [],
        versions:
          operation.type === 'createView' && operation.id !== undefined
            ? [{ target: { kind: 'view', id: operation.id }, version: 'v-new' }]
            : [],
        inverse: { type: 'delete', targets: [] },
      });
    }),
  );
  return sent;
}

/** Holds the reads of the folders until they are answered, or the first of them fails. */
function holdFolders() {
  const held = gate();
  const read = { count: 0, fails: false };
  server.use(
    http.get(`*/api/models/${MODEL}/tree`, async () => {
      read.count += 1;
      const first = read.count === 1;
      await held.passed;
      return first && read.fails
        ? HttpResponse.json(
            { code: 'StorageUnavailable', message: 'The storage is away' },
            { status: 503 },
          )
        : undefined;
    }),
    http.get('*/api/models/:modelId/search', () =>
      HttpResponse.json(fixtures.searches['types=BusinessActor']),
    ),
  );
  return {
    read,
    answer: held.open,
    fail: () => {
      read.fails = true;
      held.open();
    },
  };
}

/** The model without its top-level folder of a type, as an imported file may lack one. */
function withoutFolder(folderType: string) {
  server.use(
    http.get(`*/api/models/${MODEL}/tree`, () =>
      HttpResponse.json({
        ...fixtures.tree,
        items: fixtures.tree.items.filter((item) => item.folderType !== folderType),
      }),
    ),
  );
}

/** Waits until nothing is read any more, and for what an edit would take to be sent. */
async function settled() {
  await readsSettled();
  await act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, 50);
    });
  });
}

describe('a new view while the folders are read (#598)', () => {
  /** New View asked for with a name and a viewpoint, while the folders are read. */
  async function askForView() {
    window.location.hash = `#/models/${MODEL}`;
    switchShell('touch');
    renderWithProviders(<App />);
    const picker = await screen.findByRole('dialog', { name: 'Views' });
    fireEvent.click(await within(picker).findByRole('button', { name: 'New View' }));
    const sheet = await screen.findByRole('dialog', { name: 'New View' });
    fireEvent.change(within(sheet).getByRole('textbox', { name: 'Name' }), {
      target: { value: 'Landscape' },
    });
    fireEvent.change(within(sheet).getByRole('combobox', { name: 'Viewpoint' }), {
      target: { value: 'layered' },
    });
    const create = within(sheet).getByRole('button', { name: 'Create' });
    fireEvent.click(create);
    expect(within(sheet).getByRole('status').textContent).toBe(VIEW_WAITS);
    return { sheet, create };
  }
  const created = {
    type: 'createView',
    folder: VIEWS_FOLDER,
    viewType: 'ArchimateDiagramModel',
    name: 'Landscape',
  };

  it('creates it once, with its name and viewpoint, when the folders come, also after two taps', async () => {
    const sent = recordOperations();
    const folders = holdFolders();
    const { sheet, create } = await askForView();
    fireEvent.click(create);
    // What was asked for is what is made: the fields wait too.
    expect(within(sheet).getByRole('textbox', { name: 'Name' })).toHaveProperty('readOnly', true);
    expect(within(sheet).getByRole('combobox', { name: 'Viewpoint' })).toHaveProperty(
      'disabled',
      true,
    );
    expect(within(sheet).getByRole('button', { name: 'Sketch View' })).toHaveProperty(
      'disabled',
      true,
    );
    expect(sent).toEqual([]);
    // The read under way, not another one.
    expect(folders.read.count).toBe(1);
    folders.answer();
    await waitFor(() => {
      expect(sent.map(({ type }) => type)).toEqual(['createView', 'setViewpoint']);
    });
    expect(sent[0]).toMatchObject(created);
    expect(sent[1]).toMatchObject({ viewpoint: 'layered', expected: 'v-new' });
    await settled();
    expect(sent).toHaveLength(2);
    expect(screen.queryByRole('dialog', { name: 'New View' })).toBeNull();
  });

  it('says that the folders could not be read, keeps what was typed, and reads them again at Create', async () => {
    const sent = recordOperations();
    const folders = holdFolders();
    const { sheet, create } = await askForView();
    folders.fail();
    expect((await within(sheet).findByRole('alert')).textContent).toBe(VIEW_FAILED);
    expect(within(sheet).queryByRole('status')).toBeNull();
    const name = within(sheet).getByRole('textbox', { name: 'Name' });
    expect(name).toHaveProperty('value', 'Landscape');
    expect(name).toHaveProperty('readOnly', false);
    expect(within(sheet).getByRole('combobox', { name: 'Viewpoint' })).toHaveProperty(
      'value',
      'layered',
    );
    expect(sent).toEqual([]);
    fireEvent.click(create);
    expect(within(sheet).queryByRole('alert')).toBeNull();
    await waitFor(() => {
      expect(sent[0]).toMatchObject(created);
    });
  });

  it('makes nothing when the sheet closes before the folders come, and starts empty again', async () => {
    const sent = recordOperations();
    const folders = holdFolders();
    const { sheet } = await askForView();
    fireEvent.click(within(sheet).getByText('Cancel'));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'New View' })).toBeNull();
    });
    folders.answer();
    await settled();
    expect(sent).toEqual([]);
    const picker = await screen.findByRole('dialog', { name: 'Views' });
    fireEvent.click(await within(picker).findByRole('button', { name: 'New View' }));
    const again = await screen.findByRole('dialog', { name: 'New View' });
    expect(within(again).queryByRole('status')).toBeNull();
    expect(within(again).getByRole('textbox', { name: 'Name' })).toHaveProperty('value', '');
    await settled();
    expect(sent).toEqual([]);
  });

  it('makes nothing when the model is left before the folders come', async () => {
    const sent = recordOperations();
    const folders = holdFolders();
    await askForView();
    act(() => {
      window.location.hash = '#/';
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'New View' })).toBeNull();
    });
    folders.answer();
    await settled();
    expect(sent).toEqual([]);
  });

  it('says in the sheet that the model has no folder for it', async () => {
    const sent = recordOperations();
    withoutFolder('diagrams');
    window.location.hash = `#/models/${MODEL}`;
    switchShell('touch');
    renderWithProviders(<App />);
    const picker = await screen.findByRole('dialog', { name: 'Views' });
    await readsSettled();
    fireEvent.click(await within(picker).findByRole('button', { name: 'New View' }));
    const sheet = await screen.findByRole('dialog', { name: 'New View' });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Create' }));
    expect((await within(sheet).findByRole('alert')).textContent).toBe(
      'The view was not created: the model has no folder for views.',
    );
    await settled();
    expect(sent).toEqual([]);
  });
});

describe('a new element while the folders are read (#598)', () => {
  /** Shows the Layered View to its editor, and answers with its engine's SVG. */
  async function showLayered() {
    window.location.hash = `#/models/${MODEL}/views/${LAYERED}`;
    switchShell('touch');
    renderWithProviders(<App />);
    let svg: SVGSVGElement | null = null;
    await waitFor(() => {
      svg = document.querySelector<SVGSVGElement>(`[data-view="${LAYERED}"] > div > svg`);
      expect(svg).not.toBeNull();
    });
    return svg as unknown as SVGSVGElement;
  }
  /** A right click of the mouse at a point of the window. */
  function rightClick(svg: SVGSVGElement, at: { clientX: number; clientY: number }) {
    act(() => {
      svg.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, button: 2, pointerType: 'mouse', ...at }),
      );
      svg.dispatchEvent(
        new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, ...at }),
      );
    });
  }
  /** The point of the window on Client's figure, through the viewport of the view. */
  function onClient(svg: SVGSVGElement) {
    const figure = [...svg.querySelectorAll(':scope > g > g:first-child > g')].find(
      (node) => node.textContent === 'Client',
    );
    const place = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(figure?.getAttribute('transform') ?? '');
    const viewport = /translate\(([-\d.e]+),([-\d.e]+)\) scale\(([-\d.e]+)\)/.exec(
      svg.querySelector(':scope > g')?.getAttribute('transform') ?? '',
    );
    const scale = Number(viewport?.[3] ?? 1);
    return {
      clientX: (Number(place?.[1] ?? 0) + 20) * scale + Number(viewport?.[1] ?? 0),
      clientY: (Number(place?.[2] ?? 0) + 8) * scale + Number(viewport?.[2] ?? 0),
    };
  }

  /** The three pickers that name a new element, each opened over the Layered View. */
  const PICKERS = [
    {
      picker: 'New Element',
      open: () => {
        fireEvent.click(screen.getByRole('button', { name: 'New Element' }));
        return Promise.resolve();
      },
      then: () => Promise.resolve(),
    },
    {
      picker: 'Add to View',
      open: async (svg: SVGSVGElement) => {
        rightClick(svg, { clientX: 1, clientY: 1 });
        fireEvent.click(await screen.findByRole('menuitem', { name: 'Add…' }));
      },
      then: () => Promise.resolve(),
    },
    {
      picker: 'Connect from Client',
      open: async (svg: SVGSVGElement) => {
        // The entry comes with the rules, once they are read.
        await waitFor(async () => {
          rightClick(svg, onClient(svg));
          const menu = await screen.findByRole('menu', { name: 'Client' });
          fireEvent.click(within(menu).getByRole('menuitem', { name: 'Connect…' }));
        });
      },
      // The relationship to the new element is asked for once the picker made its choice.
      then: async () => {
        const choice = await screen.findByRole('dialog', { name: 'Connect Client to Broker' });
        fireEvent.click(within(choice).getByRole('button', { name: 'Associated to' }));
      },
    },
  ];

  /** The operations in an edit: those of a compound, or the edit itself. */
  const partsOf = (operation: OperationRequest['operation'] | undefined) =>
    operation?.type === 'compound' ? operation.operations : [operation];
  const created = {
    type: 'createElement',
    folder: BUSINESS_FOLDER,
    elementType: 'BusinessActor',
    name: 'Broker',
  };

  describe.each(PICKERS)('in $picker', ({ picker: name, open, then }) => {
    /** The picker with a new business actor, Broker, asked for while the folders are read. */
    async function askForBroker() {
      const svg = await showLayered();
      await open(svg);
      const picker = await screen.findByRole('dialog', { name });
      fireEvent.change(within(picker).getByRole('searchbox'), { target: { value: 'Broker' } });
      const chooseBroker = async () => {
        const all = within(picker).queryByRole('button', { name: 'Show all types' });
        if (all !== null) {
          fireEvent.click(all);
        }
        fireEvent.click(
          await within(picker).findByRole('button', { name: '"Broker" as Business Actor' }),
        );
      };
      await chooseBroker();
      await waitFor(() => {
        expect(within(picker).getByText(ELEMENT_WAITS)).toBeTruthy();
      });
      return { picker, chooseBroker };
    }

    it('creates it once, with its name, when the folders come, also after two taps', async () => {
      const sent = recordOperations();
      const folders = holdFolders();
      const { chooseBroker } = await askForBroker();
      await chooseBroker();
      expect(sent).toEqual([]);
      expect(recentTypes()).toEqual([]);
      folders.answer();
      await then();
      await waitFor(() => {
        expect(sent).toHaveLength(1);
      });
      expect(partsOf(sent[0])[0]).toMatchObject(created);
      expect(recentTypes()).toEqual(['type:BusinessActor']);
      await settled();
      expect(sent).toHaveLength(1);
      expect(screen.queryByRole('dialog', { name })).toBeNull();
    });

    it('says that the folders could not be read, keeps the name, and reads them again at the next choice', async () => {
      const sent = recordOperations();
      const folders = holdFolders();
      const { picker, chooseBroker } = await askForBroker();
      folders.fail();
      expect((await within(picker).findByRole('alert')).textContent).toBe(ELEMENT_FAILED);
      expect(within(picker).queryByText(ELEMENT_WAITS)).toBeNull();
      expect(within(picker).getByRole('searchbox')).toHaveProperty('value', 'Broker');
      expect(sent).toEqual([]);
      expect(recentTypes()).toEqual([]);
      await chooseBroker();
      await then();
      await waitFor(() => {
        expect(partsOf(sent[0])[0]).toMatchObject(created);
      });
    });

    it('makes nothing when the picker closes before the folders come', async () => {
      const sent = recordOperations();
      const folders = holdFolders();
      const { picker } = await askForBroker();
      fireEvent.click(within(picker).getByRole('button', { name: 'Close' }));
      await waitFor(() => {
        expect(screen.queryByRole('dialog', { name })).toBeNull();
      });
      folders.answer();
      await settled();
      expect(sent).toEqual([]);
      expect(recentTypes()).toEqual([]);
    });

    it('makes the type chosen last, when another is chosen while it waits', async () => {
      const sent = recordOperations();
      const folders = holdFolders();
      const { picker } = await askForBroker();
      fireEvent.click(
        await within(picker).findByRole('button', { name: '"Broker" as Business Role' }),
      );
      await within(picker).findByText(
        'Reading the folders of the model, then creating "Broker" as Business Role…',
      );
      folders.answer();
      await then();
      await waitFor(() => {
        expect(sent).toHaveLength(1);
      });
      expect(partsOf(sent[0])[0]).toMatchObject({ ...created, elementType: 'BusinessRole' });
      await settled();
      expect(sent).toHaveLength(1);
    });
  });

  it.each(PICKERS)(
    'says in $picker that the model has no folder for it',
    async ({ picker: name, open }) => {
      const sent = recordOperations();
      withoutFolder('business');
      const svg = await showLayered();
      await readsSettled();
      await open(svg);
      const picker = await screen.findByRole('dialog', { name });
      fireEvent.click(await within(picker).findByRole('button', { name: 'Business Actor' }));
      expect(
        await screen.findByText(
          'The element was not created: the model has no folder for its type.',
        ),
      ).toBeTruthy();
      await settled();
      expect(sent).toEqual([]);
      expect(recentTypes()).toEqual([]);
    },
  );

  it('makes nothing when the model is left before the folders come', async () => {
    const sent = recordOperations();
    const folders = holdFolders();
    await showLayered();
    fireEvent.click(screen.getByRole('button', { name: 'New Element' }));
    const picker = await screen.findByRole('dialog', { name: 'New Element' });
    fireEvent.click(await within(picker).findByRole('button', { name: 'Location' }));
    await within(picker).findByText('Reading the folders of the model, then creating Location…');
    act(() => {
      window.location.hash = '#/';
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'New Element' })).toBeNull();
    });
    folders.answer();
    await settled();
    expect(sent).toEqual([]);
  });

  it('takes the edit before it back at an Undo meanwhile, and is made after it', async () => {
    const sent = recordOperations();
    const folders = holdFolders();
    const svg = await showLayered();
    rightClick(svg, onClient(svg));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete from View' }));
    await waitFor(() => {
      expect(sent.map(({ type }) => type)).toEqual(['delete']);
    });
    fireEvent.click(screen.getByRole('button', { name: 'New Element' }));
    const picker = await screen.findByRole('dialog', { name: 'New Element' });
    fireEvent.click(await within(picker).findByRole('button', { name: 'Location' }));
    await within(picker).findByText('Reading the folders of the model, then creating Location…');
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
    await waitFor(() => {
      // The inverse of the first edit, as `recordOperations` answers it.
      expect(sent.map(({ type }) => type)).toEqual(['delete', 'delete']);
    });
    expect(within(picker).getByText(/then creating Location…$/)).toBeTruthy();
    folders.answer();
    await waitFor(() => {
      expect(sent.map(({ type }) => type)).toEqual(['delete', 'delete', 'createElement']);
    });
  });

  it("creates the view's own object at once, which goes into no folder", async () => {
    const sent = recordOperations();
    const folders = holdFolders();
    const svg = await showLayered();
    rightClick(svg, { clientX: 1, clientY: 1 });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Add…' }));
    const picker = await screen.findByRole('dialog', { name: 'Add to View' });
    fireEvent.click(await within(picker).findByRole('button', { name: 'Note' }));
    await waitFor(() => {
      expect(sent.map(({ type }) => type)).toEqual(['addComponents']);
    });
    folders.answer();
  });
});
