// @vitest-environment happy-dom

// Creating in the touch shell while the folders of the model are still being read (#598): a new view
// and a new element go into a top-level folder, whose ID comes with that read. The sheet or the
// picker that asks for them stays open while it waits, and creates once with what was typed; when the
// read fails it says so and keeps what was typed; and closed, taken over by another use of the picker,
// or left with its screen, it makes nothing.

import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Query } from '@tanstack/react-query';
import type { OperationRequest } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../src/App.tsx';
import { resetShell, switchShell } from '../src/shells/shell.ts';
import { recentTypes } from '../src/touch/newEntries.ts';
import { failReads } from './failingReads.ts';
import { FakeEventSource } from './fakeEventSource.ts';
import * as fixtures from './fixtures/archisurance.ts';
import { gate } from './gate.ts';
import { useLayoutHeight } from './layoutHeight.ts';
import { readsSettled, renderWithProviders, server, useFixtureServer } from './render.tsx';

const LAYERED = '4056';
const MODEL = fixtures.MODEL_ID;
/** The elements of two figures of the Layered View. */
const CONCEPTS: Readonly<Record<string, string>> = { Client: '1337', Insurant: '1368' };
/** The model's folders of views and of business elements. */
const VIEWS_FOLDER = 'e64e9b49';
const BUSINESS_FOLDER = '8c90fdfa';

const VIEW_WAITS = 'Reading the folders of the model, then creating the view…';
const VIEW_FAILED =
  'The view was not created, as the folders of the model could not be read: The storage is away';
const ELEMENT_WAITS =
  'Reading the folders of the model, then creating "Broker" as Business Actor… Close to cancel.';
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
    http.get('*/api/models/:modelId/versions', ({ request }) => {
      const ids = new URL(request.url).searchParams.getAll('ids');
      const items = ids.map((id) => ({ target: { kind: 'view', id }, version: 'v-new', name: '' }));
      return HttpResponse.json({ items, missing: [] });
    }),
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

const actors = fixtures.searches['types=BusinessActor'];
/** An element of the model that the picker finds for the name typed too. */
const BROKER_DESK = {
  id: 'broker-desk',
  kind: 'element',
  type: 'BusinessActor',
  name: 'Broker Desk',
  label: 'Broker Desk',
  text: 'Broker Desk',
  path: [],
  usedInViews: false,
};

/** Shows another view of the model, which has the content of the Layered View. */
function showOtherView() {
  server.use(
    http.get(`*/api/models/${MODEL}/views/other`, () =>
      HttpResponse.json({
        ...fixtures.views[LAYERED],
        view: { ...fixtures.views[LAYERED]?.view, id: 'other', name: 'Other View' },
      }),
    ),
  );
  act(() => {
    window.location.hash = `#/models/${MODEL}/views/other`;
  });
  return waitFor(() => {
    expect(document.querySelector('[data-view="other"] > div > svg')).not.toBeNull();
  });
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
      HttpResponse.json({ ...actors, matches: [...(actors?.matches ?? []), BROKER_DESK] }),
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

/** Waits for what an edit would take to be sent. */
async function longEnoughToSend() {
  await act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, 50);
    });
  });
}

/** Waits until nothing is read any more, and for what an edit would take to be sent. */
async function settled() {
  await readsSettled();
  await longEnoughToSend();
}

/** The reads of the list of the picker, and not those of the folders that a test holds. */
const VIEWS_READ = { predicate: ({ queryKey }: Query) => queryKey.includes('search') };

describe('a new view while the folders are read (#598)', () => {
  /** The sheet of New View, from the picker of the views. */
  async function openSheet() {
    const picker = await screen.findByRole('dialog', { name: 'Views' });
    fireEvent.click(await within(picker).findByRole('button', { name: 'New View' }));
    return screen.findByRole('dialog', { name: 'New View' });
  }
  /** The sheet with a name typed. */
  async function sheetWithName() {
    window.location.hash = `#/models/${MODEL}`;
    switchShell('touch');
    const { client } = renderWithProviders(<App />);
    const sheet = await openSheet();
    const name = within(sheet).getByRole('textbox', { name: 'Name' });
    fireEvent.change(name, { target: { value: 'Landscape' } });
    return { client, sheet, name };
  }
  /** New View asked for with a name and a viewpoint, while the folders are read. */
  async function askForView() {
    const { client, sheet } = await sheetWithName();
    fireEvent.change(within(sheet).getByRole('combobox', { name: 'Viewpoint' }), {
      target: { value: 'layered' },
    });
    const create = within(sheet).getByRole('button', { name: 'Create' });
    fireEvent.click(create);
    expect(within(sheet).getByRole('status').textContent).toBe(VIEW_WAITS);
    return { client, sheet, create };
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

  it('is asked for by Enter in the name, once, also by a second Enter while it waits', async () => {
    const sent = recordOperations();
    const folders = holdFolders();
    const { sheet, name } = await sheetWithName();
    fireEvent.keyDown(name, { key: 'Enter' });
    expect(within(sheet).getByRole('status').textContent).toBe(VIEW_WAITS);
    fireEvent.keyDown(name, { key: 'Enter' });
    folders.answer();
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]).toMatchObject(created);
    await settled();
    expect(sent).toHaveLength(1);
  });

  it('waits for the views too, when the picker could not read them again (#596)', async () => {
    const sent = recordOperations();
    const folders = holdFolders();
    const { client, sheet } = await askForView();
    const answer = failReads(/\/search\?/);
    await act(() => client.refetchQueries(VIEWS_READ));
    folders.answer();
    await settled();
    expect(within(sheet).getByRole('alert').textContent).toContain('The app-api is starting');
    expect(sent).toEqual([]);
    answer();
    await act(() => client.refetchQueries(VIEWS_READ));
    await waitFor(() => {
      expect(sent[0]).toMatchObject(created);
    });
  });

  it('is not asked for by Enter while the views could not be read again (#596)', async () => {
    const sent = recordOperations();
    const { client, sheet, name } = await sheetWithName();
    const answer = failReads(/\/search\?/);
    await act(() => client.refetchQueries(VIEWS_READ));
    expect((await within(sheet).findByRole('alert')).textContent).toContain('The app-api is');
    fireEvent.keyDown(name, { key: 'Enter' });
    expect(within(sheet).queryByRole('status')).toBeNull();
    // Without the picker, which another view closes, the sheet goes by nothing of it.
    await showOtherView();
    expect(within(sheet).queryByRole('alert')).toBeNull();
    answer();
    await settled();
    expect(sent).toEqual([]);
    fireEvent.keyDown(name, { key: 'Enter' });
    await waitFor(() => {
      expect(sent[0]).toMatchObject(created);
    });
  });

  it('waits on over another view, as it is the model that gets the new one', async () => {
    const sent = recordOperations();
    const folders = holdFolders();
    const { sheet } = await askForView();
    await showOtherView();
    expect(within(sheet).getByRole('status').textContent).toBe(VIEW_WAITS);
    expect(sent).toEqual([]);
    folders.answer();
    await waitFor(() => {
      expect(sent[0]).toMatchObject(created);
    });
  });

  it('says nothing in a sheet opened later of a read that fails after the sheet closed', async () => {
    const sent = recordOperations();
    const folders = holdFolders();
    const { sheet } = await askForView();
    fireEvent.click(within(sheet).getByText('Cancel'));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'New View' })).toBeNull();
    });
    const again = await openSheet();
    folders.fail();
    await settled();
    expect(folders.read.count).toBe(1);
    expect(within(again).queryByRole('alert')).toBeNull();
    expect(within(again).queryByRole('status')).toBeNull();
    expect(sent).toEqual([]);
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
    const again = await openSheet();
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
    await screen.findByRole('dialog', { name: 'Views' });
    await readsSettled();
    const sheet = await openSheet();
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
  /** The point of the window on a figure, through the viewport of the view. */
  function onFigure(svg: SVGSVGElement, label: string) {
    const figure = [...svg.querySelectorAll(':scope > g > g:first-child > g')].find(
      (node) => node.textContent === label,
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

  /** An entry of the menu of a figure, which waits there for the rules until they are read (#575). */
  async function chooseInMenuOf(svg: SVGSVGElement, label: string, entry: string) {
    rightClick(svg, onFigure(svg, label));
    const menu = await screen.findByRole('menu', { name: label });
    const item = within(menu).getByRole('menuitem', { name: entry });
    await waitFor(() => {
      expect(item.getAttribute('aria-disabled')).not.toBe('true');
    });
    fireEvent.click(item);
  }

  /** The three pickers that name a new element, each opened over the Layered View. */
  const PICKERS = [
    {
      picker: 'New Element',
      ofTheView: false,
      open: () => {
        fireEvent.click(screen.getByRole('button', { name: 'New Element' }));
        return Promise.resolve();
      },
      then: () => Promise.resolve(),
    },
    {
      picker: 'Add to View',
      ofTheView: true,
      open: async (svg: SVGSVGElement) => {
        rightClick(svg, { clientX: 1, clientY: 1 });
        fireEvent.click(await screen.findByRole('menuitem', { name: 'Add…' }));
      },
      then: () => Promise.resolve(),
    },
    {
      picker: 'Connect from Client',
      ofTheView: true,
      open: (svg: SVGSVGElement) => chooseInMenuOf(svg, 'Client', 'Connect…'),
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

  /** A new business actor, Broker, asked for in a picker while the folders are read. */
  async function askForBrokerIn(name: string) {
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

  describe.each(PICKERS)('in $picker', ({ picker: name, ofTheView, open, then }) => {
    async function askForBroker() {
      await open(await showLayered());
      return askForBrokerIn(name);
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

    it('takes no other choice and no other name while it waits', async () => {
      const sent = recordOperations();
      const folders = holdFolders();
      const { picker } = await askForBroker();
      expect(within(picker).getByRole('searchbox')).toHaveProperty('readOnly', true);
      // As a second tap may fall on them, when the list moved under it.
      const others = [
        within(picker).getByRole('button', { name: 'Broker Desk, Business Actor' }),
        within(picker).getByRole('button', { name: '"Broker" as Business Role' }),
      ];
      for (const other of others) {
        expect(other.getAttribute('aria-disabled')).toBe('true');
        fireEvent.click(other);
      }
      expect(within(picker).getByText(ELEMENT_WAITS)).toBeTruthy();
      folders.answer();
      await then();
      await waitFor(() => {
        expect(sent).toHaveLength(1);
      });
      expect(partsOf(sent[0])[0]).toMatchObject(created);
      await settled();
      expect(sent).toHaveLength(1);
    });

    it('closes by Escape in the search field while it waits, which gives it up', async () => {
      const sent = recordOperations();
      const folders = holdFolders();
      const { picker } = await askForBroker();
      fireEvent.keyDown(within(picker).getByRole('searchbox'), { key: 'Escape' });
      await waitFor(() => {
        expect(screen.queryByRole('dialog', { name })).toBeNull();
      });
      folders.answer();
      await settled();
      expect(sent).toEqual([]);
    });

    it(
      ofTheView
        ? 'makes nothing when the view that it adds to is left before the folders come'
        : 'waits on over another view, as it is the model that gets the element',
      async () => {
        const sent = recordOperations();
        const folders = holdFolders();
        await askForBroker();
        await showOtherView();
        expect(screen.queryByRole('dialog', { name }) === null).toBe(ofTheView);
        folders.answer();
        await settled();
        expect(sent.map(({ type }) => type)).toEqual(ofTheView ? [] : ['createElement']);
      },
    );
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
    await within(picker).findByText(/then creating Location…/);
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

  /** The Layered View after an edit of it, which took Insurant out. */
  async function showEdited(sent: OperationRequest['operation'][]) {
    const svg = await showLayered();
    await chooseInMenuOf(svg, 'Insurant', 'Delete from View');
    await waitFor(() => {
      expect(sent.map(({ type }) => type)).toEqual(['delete']);
    });
    return svg;
  }

  // The inverse of each edit is a `delete`, as `recordOperations` answers it.
  it.each(PICKERS.filter(({ picker }) => picker !== 'Connect from Client'))(
    'takes the edit before it back at an Undo meanwhile in $picker, and is made after it',
    async (picker) => {
      const sent = recordOperations();
      const folders = holdFolders();
      await picker.open(await showEdited(sent));
      const { picker: dialog } = await askForBrokerIn(picker.picker);
      fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
      await waitFor(() => {
        expect(sent.map(({ type }) => type)).toEqual(['delete', 'delete']);
      });
      expect(within(dialog).getByText(ELEMENT_WAITS)).toBeTruthy();
      folders.answer();
      await waitFor(() => {
        expect(sent).toHaveLength(3);
      });
      expect(partsOf(sent[2])[0]).toMatchObject(created);
      await settled();
      expect(sent).toHaveLength(3);
    },
  );

  it('takes the edit before it back at an Undo meanwhile in New View, and is made after it', async () => {
    const sent = recordOperations();
    const folders = holdFolders();
    await showEdited(sent);
    fireEvent.click(screen.getByRole('button', { name: /Layered View: Choose a View$/ }));
    const picker = await screen.findByRole('dialog', { name: 'Views' });
    fireEvent.click(await within(picker).findByRole('button', { name: 'New View' }));
    const sheet = await screen.findByRole('dialog', { name: 'New View' });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Create' }));
    expect(within(sheet).getByRole('status').textContent).toBe(VIEW_WAITS);
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
    await waitFor(() => {
      expect(sent.map(({ type }) => type)).toEqual(['delete', 'delete']);
    });
    folders.answer();
    await waitFor(() => {
      expect(sent.map(({ type }) => type)).toEqual(['delete', 'delete', 'createView']);
    });
  });

  it('is taken back itself at an Undo meanwhile in the picker of ⊕, which has its place in the order', async () => {
    const [connect] = PICKERS.filter(({ picker }) => picker === 'Connect from Client');
    if (connect === undefined) {
      throw new Error('No picker of ⊕');
    }
    const sent = recordOperations();
    const folders = holdFolders();
    await connect.open(await showEdited(sent));
    await askForBrokerIn(connect.picker);
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
    await longEnoughToSend();
    expect(sent.map(({ type }) => type)).toEqual(['delete']);
    folders.answer();
    await connect.then();
    await waitFor(() => {
      expect(sent.map(({ type }) => type)).toEqual(['delete', 'compound', 'delete']);
    });
    expect(partsOf(sent[1])[0]).toMatchObject(created);
    await settled();
    expect(sent).toHaveLength(3);
  });

  it.each([
    { from: 'Add to View', by: 'Client' },
    { from: 'Connect from Client', by: 'Insurant' },
  ])('is given up in $from when the picker of ⊕ from $by takes it over', async ({ from, by }) => {
    const sent = recordOperations();
    const folders = holdFolders();
    // The relations of the source that takes over come last.
    const relations = gate();
    server.use(
      http.get(`*/api/models/${MODEL}/concepts/:conceptId/relations`, async ({ params }) => {
        if (params.conceptId === CONCEPTS[by]) {
          await relations.passed;
        }
        return HttpResponse.json(fixtures.relations['1337']);
      }),
    );
    const svg = await showLayered();
    await chooseInMenuOf(svg, by, 'Connect…');
    const [asking] = PICKERS.filter(({ picker }) => picker === from);
    await asking?.open(svg);
    const { picker } = await askForBrokerIn(from);
    relations.open();
    const title = `Connect from ${by}`;
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: title })).not.toBeNull();
    });
    expect(within(picker).queryByRole('status')).toBeNull();
    expect(within(picker).getByRole('searchbox')).toHaveProperty('readOnly', false);
    folders.answer();
    await settled();
    // Neither made nor the target of a connection: the picker asks for one.
    expect(screen.getAllByRole('dialog').map((dialog) => dialog.textContent)).toHaveLength(1);
    expect(screen.queryByRole('dialog', { name: title })).not.toBeNull();
    expect(sent).toEqual([]);
    expect(recentTypes()).toEqual([]);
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
