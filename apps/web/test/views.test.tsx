// @vitest-environment happy-dom

import { QueryClient } from '@tanstack/react-query';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type {
  CopySnapshot,
  Operation,
  OperationRequest,
  OperationResult,
} from '@webarchi/app-api-client';
import type * as ConnectionEditsModule from '../src/views/connectionEdits.ts';
import { TREE_DRAG_FORMAT, treeDragModelFormat } from '@webarchi/editing';
import { http, HttpResponse } from 'msw';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import {
  conceptQuery,
  FRESH_FOR_MS,
  IMAGE_LOAD_LIMIT_MS,
  imageUrl,
  newImageVersion,
  relationsQuery,
  READ_LIMIT_MS,
  viewImagesQuery,
} from '../src/api/queries.ts';
import { clearCopy, heldCopy } from '../src/views/clipboard.ts';
import { painterSourceOf, setPainterSource } from '../src/views/formatPainter.ts';
import { EDIT_ANSWER_MEASURE, EDIT_SHOWN_MEASURE } from '../src/views/timeline.ts';
import { imageFileName } from '../src/views/exportView.ts';
import { Workbench } from '../src/workbench/Workbench.tsx';
import { invalidateReads } from '../src/editing/EditingContext.tsx';
import * as fixtures from './fixtures/archisurance.ts';
import * as recorded from './fixtures/operations.ts';
import { readsSettled, renderWithProviders, server, useFixtureServer } from './render.tsx';
import { useLayoutHeight } from './layoutHeight.ts';

const LAYOUT_KEY = 'webarchi.workbench.layout.v1';
const LAYERED = '4056';

// The Magic Connector's questions, each with whether it has ended and with what (#424).
const magicQuestions = vi.hoisted(() => [] as { settled: boolean; choice: string | undefined }[]);
vi.mock('../src/views/connectionEdits.ts', async (load) => {
  const actual = await load<typeof ConnectionEditsModule>();
  return {
    ...actual,
    useConnectionEdits: (input: Parameters<typeof actual.useConnectionEdits>[0]) =>
      actual.useConnectionEdits({
        ...input,
        askChoice: (...args) => {
          const question = { settled: false, choice: undefined as string | undefined };
          magicQuestions.push(question);
          return input.askChoice(...args).then((choice) => {
            question.settled = true;
            question.choice = choice === undefined ? undefined : JSON.stringify(choice);
            return choice;
          });
        },
      }),
  };
});

useLayoutHeight(4000);
useFixtureServer();
beforeEach(() => {
  window.localStorage.clear();
  magicQuestions.length = 0;
});
afterEach(() => {
  cleanup();
});

const row = (title: string) => {
  const found = [...document.querySelectorAll<HTMLElement>('[role="treeitem"]')].find(
    (each) => each.title === title,
  );
  if (found === undefined) {
    throw new Error(`No tree row ${title}`);
  }
  return found;
};
const tabTitles = () =>
  [...document.querySelectorAll('.dv-default-tab-content')].map((tab) => tab.textContent);
const canvas = () => document.querySelector(`[data-view="${LAYERED}"] svg`);
/** The layers of the drawing: objects, connections, feedback, and the selection. */
const layer = (index: number) => [
  ...(canvas()?.firstElementChild?.children[index]?.children ?? []),
];
/** The title of the properties panel; the hints panel has a heading of its own. */
const heading = () =>
  [...document.querySelectorAll('h2')].find((each) => each.closest('article') === null)
    ?.textContent;

/** The tabs of the properties panel. */
const propertyTabs = () =>
  [...document.querySelectorAll('[id^="properties-tab-"]')].map((tab) => tab.textContent);

function openPropertyTab(tab: string) {
  const button = document.getElementById(`properties-tab-${tab}`);
  if (button === null) {
    throw new Error(`No properties tab ${tab}`);
  }
  fireEvent.click(button);
}

async function openLayeredView() {
  return (await renderLayeredView()).client;
}

/** The workbench with the Layered View open, with its unmount. */
async function renderLayeredView(workbench = <Workbench modelId={fixtures.MODEL_ID} />) {
  const rendered = renderWithProviders(workbench);
  await waitFor(() => {
    expect(row('Layered View')).toBeTruthy();
  });
  // A double click in a browser clicks first, which selects.
  fireEvent.click(row('Layered View'));
  fireEvent.doubleClick(row('Layered View'));
  await waitFor(() => {
    expect(layer(0).length).toBeGreaterThan(0);
  });
  return rendered;
}

/**
 * Counts the reads from now on, until the test ends: of the Layered View, and of the model's details,
 * which only a read of the whole model reads again (`invalidateModel`).
 */
function countReads() {
  const count = { view: 0, model: 0 };
  const started = ({ request }: { request: Request }) => {
    const path = new URL(request.url).pathname;
    if (request.method !== 'GET') {
      return;
    }
    if (path.endsWith(`/views/${LAYERED}`)) {
      count.view += 1;
    } else if (path.endsWith(`/api/models/${fixtures.MODEL_ID}`)) {
      count.model += 1;
    }
  };
  server.events.on('request:start', started);
  onTestFinished(() => {
    server.events.removeListener('request:start', started);
  });
  return count;
}

/**
 * The zero-delay timers that the view editor sets from now on, each with whether it has run, until
 * `restore` (#424).
 */
function editorTimers() {
  // Node's timers, which the test environment keeps.
  const real: (
    run: (...args: unknown[]) => void,
    delay?: number,
    ...args: unknown[]
  ) => NodeJS.Timeout = globalThis.setTimeout;
  const set: { ran: boolean }[] = [];
  const spy = vi
    .spyOn(globalThis, 'setTimeout')
    .mockImplementation((run: () => void, delay?: number, ...rest: unknown[]) => {
      if (delay === 0 && new Error().stack?.includes('ViewEditor.tsx') === true) {
        const timer = { ran: false };
        set.push(timer);
        return real(() => {
          timer.ran = true;
          run();
        }, 0);
      }
      return real(run, delay, ...rest);
    });
  return {
    set,
    restore: () => {
      spy.mockRestore();
    },
  };
}

/** A task later, after every zero-delay timer set before. */
const nextTask = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });

/** Presses on the figure with this text; in happy-dom the view is at (0, 0) and not zoomed. */
function pressOn(text: string) {
  const figure = layer(0).find((node) => node.textContent === text);
  const match = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(figure?.getAttribute('transform') ?? '');
  if (match === null) {
    throw new Error(`No figure ${text}`);
  }
  const svg = canvas();
  svg?.dispatchEvent(
    new PointerEvent('pointerdown', {
      bubbles: true,
      button: 0,
      pointerId: 1,
      clientX: Number(match[1]) + 5,
      clientY: Number(match[2]) + 5,
    }),
  );
}

describe('views in the editor area', () => {
  it('opens a view from the tree in a tab, drawn by the own engine', async () => {
    await openLayeredView();
    expect(tabTitles()).toContain('Layered View');
    const view = fixtures.views[LAYERED];
    const count = (nodes: readonly unknown[] | undefined): number =>
      (nodes ?? []).reduce<number>(
        (sum, node) => sum + 1 + count((node as { children?: readonly unknown[] }).children),
        0,
      );
    expect(layer(0)).toHaveLength(count(view?.view.children as readonly unknown[]));
    // A second double click brings the same tab to the front instead of a second one.
    fireEvent.doubleClick(row('Layered View'));
    expect(tabTitles().filter((title) => title === 'Layered View')).toHaveLength(1);
  });

  it('shows the properties of what is pressed, and of the view on the background', async () => {
    await openLayeredView();
    pressOn('Client');
    await waitFor(() => {
      expect(heading()).toBe('Client (Business Actor)');
    });
    expect(layer(3)).toHaveLength(9);
    // The tree is not linked by default: it keeps its selection.
    expect(row('Layered View').getAttribute('aria-selected')).toBe('true');

    for (const type of ['pointerdown', 'pointerup']) {
      canvas()?.dispatchEvent(
        new PointerEvent(type, { bubbles: true, button: 0, clientX: -50, clientY: -50 }),
      );
    }
    await waitFor(() => {
      expect(heading()).toBe('Layered View');
    });
    expect(layer(3)).toHaveLength(0);
  });

  it("shows a figure's own appearance, label, figure, and image beside its concept", async () => {
    await openLayeredView();
    pressOn('Client');
    await waitFor(() => {
      expect(heading()).toBe('Client (Business Actor)');
    });
    expect(propertyTabs()).toEqual([
      'Main',
      'Properties',
      'Analysis',
      'Appearance',
      'Label',
      'Figure',
      'Image',
    ]);
    openPropertyTab('appearance');
    const value = (label: string) => screen.getByLabelText<HTMLInputElement>(label).value;
    const pressed = (group: string) =>
      within(screen.getByRole('group', { name: group }))
        .getAllByRole('button')
        .find((button) => button.getAttribute('aria-pressed') === 'true')?.textContent;
    // The Appearance tab is editable (iteration 13): its controls show the object's formats.
    expect(value('Line Width')).toBe('1');
    expect(screen.getByLabelText('Choose Line Colour')).toHaveProperty('disabled', true);
    expect(pressed('Text Position')).toBe('Top');
    // The Figure and Image tabs are editable (iteration 13): the chosen figure, and the image's
    // source and Show Icon as choices.
    openPropertyTab('figure');
    expect(
      within(screen.getByRole('radiogroup', { name: 'Figure Type' }))
        .getByRole('radio', { name: 'The box with an icon' })
        .getAttribute('aria-checked'),
    ).toBe('true');
    openPropertyTab('image');
    const choice = (name: string) =>
      screen.getByRole<HTMLSelectElement>('combobox', { name }).value;
    expect(choice('Image')).toBe('0');
    expect(choice('Show Icon')).toBe('0');
  });

  it('shows a group with its own name, properties, appearance, and label', async () => {
    await openLayeredView();
    pressOn('External Business Services');
    await waitFor(() => {
      expect(heading()).toBe('External Business Services');
    });
    expect(propertyTabs()).toEqual(['Main', 'Properties', 'Appearance', 'Label', 'Image']);
    const value = (label: string) => screen.getByLabelText<HTMLInputElement>(label).value;
    openPropertyTab('main');
    expect(value('Name:')).toBe('External Business Services');
    openPropertyTab('appearance');
    expect(value('Border')).toBe('0');
    expect(
      within(screen.getByRole('group', { name: 'Text Alignment' }))
        .getByRole('button', { name: 'Left' })
        .getAttribute('aria-pressed'),
    ).toBe('true');
    // The tree has no row for a group: it keeps its selection.
    expect(row('Layered View').getAttribute('aria-selected')).toBe('true');
  });

  it('links the tree and the view with "Link to Editor"', async () => {
    await openLayeredView();
    fireEvent.click(screen.getByRole('button', { name: 'Link to Editor' }));
    pressOn('Client');
    await waitFor(() => {
      expect(row('Client').getAttribute('aria-selected')).toBe('true');
    });
    // A selection in the tree selects the concept's figures in the view.
    fireEvent.doubleClick(row('Processes'));
    await waitFor(() => {
      expect(row('Handle Claim')).toBeTruthy();
    });
    fireEvent.click(row('Handle Claim'));
    await waitFor(() => {
      expect(heading()).toBe('Handle Claim (Business Process)');
    });
    await waitFor(() => {
      expect(layer(3)).toHaveLength(9);
    });
    const selected = layer(3)[0]?.getAttribute('x');
    const handleClaim = layer(0).find((node) => node.textContent === 'Handle Claim');
    expect(handleClaim?.getAttribute('transform')).toBe(
      `translate(${selected ?? ''} ${layer(3)[0]?.getAttribute('y') ?? ''})`,
    );
  });

  it('opens a view from "Used in Views" with the concept selected in it', async () => {
    renderWithProviders(<Workbench modelId={fixtures.MODEL_ID} />);
    await waitFor(() => {
      expect(row('Business')).toBeTruthy();
    });
    fireEvent.doubleClick(row('Business'));
    await waitFor(() => {
      expect(row('Actors')).toBeTruthy();
    });
    fireEvent.doubleClick(row('Actors'));
    await waitFor(() => {
      expect(row('Client')).toBeTruthy();
    });
    fireEvent.click(row('Client'));
    await waitFor(() => {
      expect(heading()).toBe('Client (Business Actor)');
    });
    fireEvent.click(screen.getByRole('tab', { name: 'Analysis' }));
    const views = await screen.findByRole('list', { name: 'Used in Views:' });
    fireEvent.doubleClick(within(views).getByRole('button', { name: 'Layered View' }));
    await waitFor(() => {
      expect(layer(3)).toHaveLength(9);
    });
    expect(tabTitles()).toContain('Layered View');
    // What the view was opened for is not kept with the layout.
    await waitFor(() => {
      expect(window.localStorage.getItem(LAYOUT_KEY)).toContain(`view:${LAYERED}`);
    });
    expect(window.localStorage.getItem(LAYOUT_KEY)).not.toMatch(/"select"|"request"/);
  });

  it('selects the concept again in a view that is open already', async () => {
    await openLayeredView();
    fireEvent.doubleClick(row('Business'));
    await waitFor(() => {
      expect(row('Actors')).toBeTruthy();
    });
    fireEvent.doubleClick(row('Actors'));
    await waitFor(() => {
      expect(row('Client')).toBeTruthy();
    });
    fireEvent.click(row('Client'));
    await waitFor(() => {
      expect(heading()).toBe('Client (Business Actor)');
    });
    // The tree is not linked, so the open view has nothing selected yet.
    expect(layer(3)).toHaveLength(0);
    fireEvent.click(screen.getByRole('tab', { name: 'Analysis' }));
    const openFromAnalysis = async () => {
      const views = await screen.findByRole('list', { name: 'Used in Views:' });
      fireEvent.doubleClick(within(views).getByRole('button', { name: 'Layered View' }));
    };
    await openFromAnalysis();
    await waitFor(() => {
      expect(layer(3)).toHaveLength(9);
    });
    expect(tabTitles().filter((title) => title === 'Layered View')).toHaveLength(1);

    // Each opening selects again, also for the same concept. Showing Client moved the view, so
    // the background is pressed far away from the figures.
    for (const type of ['pointerdown', 'pointerup']) {
      canvas()?.dispatchEvent(
        new PointerEvent(type, { bubbles: true, button: 0, clientX: -1e5, clientY: -1e5 }),
      );
    }
    expect(layer(3)).toHaveLength(0);
    fireEvent.click(row('Client'));
    await waitFor(() => {
      expect(heading()).toBe('Client (Business Actor)');
    });
    fireEvent.click(screen.getByRole('tab', { name: 'Analysis' }));
    await openFromAnalysis();
    await waitFor(() => {
      expect(layer(3)).toHaveLength(9);
    });
  });

  it('shows the active view in the outline, and nothing when it closes', async () => {
    await openLayeredView();
    const outline = await screen.findByRole('img', { name: 'Outline of the active view' });
    expect(outline.querySelectorAll('rect').length).toBeGreaterThan(1);
    const tab = [...document.querySelectorAll('.dv-default-tab')].find(
      (each) => each.textContent === 'Layered View',
    );
    const close = tab?.querySelector('.dv-default-tab-action');
    if (close == null) {
      throw new Error('The view tab has no close action');
    }
    fireEvent.click(close);
    expect(await screen.findByText('The outline shows the view in the editor area.')).toBeTruthy();
  });

  it('is no longer the active view once another tab hides it', async () => {
    await openLayeredView();
    const outline = await screen.findByRole('img', { name: 'Outline of the active view' });
    expect(outline.querySelectorAll('rect').length).toBeGreaterThan(1);
    const welcome = [...document.querySelectorAll<HTMLElement>('.dv-default-tab')].find(
      (each) => each.textContent === 'Views',
    );
    if (welcome === undefined) {
      throw new Error('No tab of the welcome panel');
    }
    fireEvent.pointerDown(welcome);
    fireEvent.mouseDown(welcome);
    fireEvent.click(welcome);
    expect(await screen.findByText('The outline shows the view in the editor area.')).toBeTruthy();
  });

  it('exports the view as an SVG image named after it', async () => {
    const blobs: Blob[] = [];
    const created = vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
      blobs.push(blob as Blob);
      return 'blob:view';
    });
    const saved: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      saved.push(this.download);
    });
    try {
      await openLayeredView();
      fireEvent.click(screen.getByRole('button', { name: 'Export' }));
      const menu = screen.getByRole('group', { name: 'Export View As Image' });
      expect(
        within(menu)
          .getAllByRole('button')
          .map((button) => button.textContent),
      ).toEqual(['SVG image', 'PNG image (100%)', 'PNG image (200%)']);
      fireEvent.click(within(menu).getByRole('button', { name: 'SVG image' }));
      await waitFor(() => {
        expect(saved).toEqual(['Layered View.svg']);
      });
      expect(screen.queryByRole('group', { name: 'Export View As Image' })).toBeNull();
      const text = (await blobs[0]?.text()) ?? '';
      expect(
        text.startsWith(
          '<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg"',
        ),
      ).toBe(true);
      expect(text).toContain('>Client<');
      expect(blobs[0]?.type).toBe('image/svg+xml');
    } finally {
      created.mockRestore();
      click.mockRestore();
    }
  });

  it('loads the images of a view for their natural size, and leaves out those that do not load', async () => {
    class LoadingImage {
      src = '';
      naturalWidth = 0;
      naturalHeight = 0;
      decode(): Promise<void> {
        if (this.src.includes('broken')) {
          return Promise.reject(new Error('not an image'));
        }
        this.naturalWidth = 16;
        this.naturalHeight = 8;
        return Promise.resolve();
      }
    }
    vi.stubGlobal('Image', LoadingImage);
    try {
      const query = viewImagesQuery('m 1', ['images/a.png', 'images/broken.png']);
      const load = query.queryFn as unknown as () => Promise<ReadonlyMap<string, unknown>>;
      expect([...(await load())]).toEqual([
        [
          'images/a.png',
          { href: '/api/models/m%201/image?path=images%2Fa.png', width: 16, height: 8 },
        ],
      ]);
      expect(imageUrl('m 1', 'images/a.png')).toBe('/api/models/m%201/image?path=images%2Fa.png');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('loads the images of a new version from new addresses, so that other bytes under a path show', async () => {
    class LoadingImage {
      src = '';
      naturalWidth = 16;
      naturalHeight = 8;
      decode(): Promise<void> {
        return Promise.resolve();
      }
    }
    vi.stubGlobal('Image', LoadingImage);
    try {
      const query = viewImagesQuery('m 2', ['images/b.png']);
      const load = query.queryFn as unknown as () => Promise<ReadonlyMap<string, { href: string }>>;
      const plain = '/api/models/m%202/image?path=images%2Fb.png';
      expect((await load()).get('images/b.png')?.href).toBe(plain);
      // The same bytes keep their address at every load.
      expect((await load()).get('images/b.png')?.href).toBe(plain);
      // After an edit that can put other bytes under the path, a new version.
      newImageVersion('m 2');
      expect((await load()).get('images/b.png')?.href).toBe(`${plain}&version=1`);
      expect((await load()).get('images/b.png')?.href).toBe(`${plain}&version=1`);
      // The reads of an edit that read the images again give the version (C1).
      invalidateReads(new QueryClient(), 'm 2', {
        kinds: new Set(['images']),
        views: new Set(),
        allViews: false,
        confirmsOnly: false,
      });
      expect((await load()).get('images/b.png')?.href).toBe(`${plain}&version=2`);
      // Reads without the images keep it.
      invalidateReads(new QueryClient(), 'm 2', {
        kinds: new Set(['view']),
        views: new Set(),
        allViews: true,
        confirmsOnly: false,
      });
      expect((await load()).get('images/b.png')?.href).toBe(`${plain}&version=2`);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('draws the view without an image that does not load in time', async () => {
    class StalledImage {
      src = '';
      naturalWidth = 16;
      naturalHeight = 8;
      decode(): Promise<void> {
        // A request that never settles.
        return new Promise(() => undefined);
      }
    }
    vi.stubGlobal('Image', StalledImage);
    vi.useFakeTimers();
    try {
      const query = viewImagesQuery('m', ['images/slow.png']);
      const load = query.queryFn as unknown as () => Promise<ReadonlyMap<string, unknown>>;
      const loaded = load();
      await vi.advanceTimersByTimeAsync(IMAGE_LOAD_LIMIT_MS);
      expect([...(await loaded)]).toEqual([]);
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it('names an image after the view, without what file systems refuse', () => {
    expect(imageFileName('Layered View', 'png')).toBe('Layered View.png');
    expect(imageFileName('a/b\\c:d*e?f"g<h>i|j', 'svg')).toBe('a_b_c_d_e_f_g_h_i_j.svg');
    expect(imageFileName('  ', 'svg')).toBe('view.svg');
  });

  it('reopens the views of this model with the layout, not those of another model', async () => {
    await openLayeredView();
    await waitFor(() => {
      expect(window.localStorage.getItem(LAYOUT_KEY)).toContain(`view:${LAYERED}`);
    });
    const saved = window.localStorage.getItem(LAYOUT_KEY) ?? '';
    cleanup();
    renderWithProviders(<Workbench modelId={fixtures.MODEL_ID} />);
    await waitFor(() => {
      expect(tabTitles()).toContain('Layered View');
    });
    cleanup();

    window.localStorage.setItem(
      LAYOUT_KEY,
      saved.replaceAll(`"modelId":"${fixtures.MODEL_ID}"`, '"modelId":"another-model"'),
    );
    renderWithProviders(<Workbench modelId={fixtures.MODEL_ID} />);
    await screen.findByRole('heading', { level: 1, name: 'Archisurance' });
    // The tree has read its folders, so that no read is under way when the test ends.
    await waitFor(() => {
      expect(row('Layered View')).toBeTruthy();
    });
    expect(tabTitles()).not.toContain('Layered View');
  });
});

/** A click on the figure with this text, with the keys held. */
function clickOn(text: string, init: { ctrlKey?: boolean; shiftKey?: boolean } = {}) {
  const figure = layer(0).find((node) => node.textContent === text);
  const match = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(figure?.getAttribute('transform') ?? '');
  if (match === null) {
    throw new Error(`No figure ${text}`);
  }
  // Well inside the figure: a press at its corner would take its resize handle once selected.
  const at = { clientX: Number(match[1]) + 20, clientY: Number(match[2]) + 20 };
  for (const type of ['pointerdown', 'pointerup']) {
    canvas()?.dispatchEvent(
      new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, ...at, ...init }),
    );
  }
  return at;
}

describe('the selection and the menu of a view', () => {
  it('selects several objects with Ctrl, every object with Ctrl+A, and shows them as a multiple selection', async () => {
    await openLayeredView();
    clickOn('Client');
    await waitFor(() => {
      expect(heading()).toBe('Client (Business Actor)');
    });
    clickOn('External Business Services', { ctrlKey: true });
    await waitFor(() => {
      expect(heading()).toBe('(Multiple Selection)');
    });
    expect(layer(3)).toHaveLength(18);
    // The last selected is the primary selection, with dark handles.
    expect(layer(3).filter((node) => node.getAttribute('data-handle') === 'primary')).toHaveLength(
      8,
    );
    const canvasHost = document.querySelector<HTMLElement>(`[data-view="${LAYERED}"]`);
    if (canvasHost === null) {
      throw new Error('No view');
    }
    fireEvent.keyDown(canvasHost, { key: 'a', ctrlKey: true });
    await waitFor(() => {
      expect(layer(3).length).toBeGreaterThan(18);
    });
    expect(heading()).toBe('(Multiple Selection)');
    // A plain click selects one again.
    clickOn('Client');
    await waitFor(() => {
      expect(heading()).toBe('Client (Business Actor)');
    });
    expect(layer(3)).toHaveLength(9);
  });

  it("opens the menu of the selection with Archi's items, and Select in Model Tree shows the concept", async () => {
    await openLayeredView();
    const at = clickOn('Client');
    await waitFor(() => {
      expect(heading()).toBe('Client (Business Actor)');
    });
    const svg = canvas();
    if (svg === null) {
      throw new Error('No canvas');
    }
    fireEvent.contextMenu(svg, at);
    const menu = await screen.findByRole('menu', { name: 'View menu' });
    const labels = within(menu)
      .getAllByRole('menuitem')
      .map((item) => item.textContent);
    expect(labels).toEqual([
      'UndoCtrl+Z',
      'RedoCtrl+Y',
      'CutCtrl+X',
      'CopyCtrl+C',
      'Copy As Image to ClipboardCtrl+Shift+C',
      'PasteCtrl+V',
      'Paste SpecialCtrl+Shift+V',
      'Delete from ViewDelete',
      'Delete from ModelShift+Delete',
      'RenameF2',
      'Select in Model Tree',
      'Select Objects of Same Type',
      'Generate View For...Ctrl+G',
      'Order▸',
      'Position▸',
      'Connection Router▸',
      'Find/Replace...Ctrl+F',
      'PropertiesAlt+Enter',
    ]);
    const item = (name: RegExp) => within(menu).getByRole('menuitem', { name });
    expect(item(/^Undo/).getAttribute('aria-disabled')).toBe('true');
    expect(item(/^Delete from View/).getAttribute('aria-disabled')).not.toBe('true');
    expect(item(/^Select in Model Tree/).getAttribute('aria-disabled')).not.toBe('true');
    fireEvent.click(item(/^Select in Model Tree/));
    expect(screen.queryByRole('menu', { name: 'View menu' })).toBeNull();

    // A right click on the background selects the view and offers its menu. It comes at the first
    // moment that the tree shows the concept selected, before anything that React runs later: the
    // tree's selection has reached the workbench by then, and does not take the view's back (#478).
    let clicked = false;
    await waitFor(() => {
      if (!clicked) {
        expect(row('Client').getAttribute('aria-selected')).toBe('true');
        clicked = true;
        fireEvent.contextMenu(svg, { clientX: -50, clientY: -50 });
      }
    });
    const background = await screen.findByRole('menu', { name: 'View menu' });
    expect(
      within(background)
        .getAllByRole('menuitem')
        .map((each) => each.textContent),
    ).toEqual([
      'UndoCtrl+Z',
      'RedoCtrl+Y',
      'CutCtrl+X',
      'CopyCtrl+C',
      'Copy As Image to ClipboardCtrl+Shift+C',
      'PasteCtrl+V',
      'Paste SpecialCtrl+Shift+V',
      'Delete from ViewDelete',
      'RenameF2',
      'Select in Model Tree',
      'Position▸',
      'Connection Router▸',
      'Find/Replace...Ctrl+F',
      'PropertiesAlt+Enter',
    ]);
    await waitFor(() => {
      expect(heading()).toBe('Layered View');
    });
  });

  it('keeps the engine with its viewport and selection when the view is read again after an edit', async () => {
    const client = await openLayeredView();
    const svg = canvas();
    // The figures are pressed at 100%; the zoom comes after the selection.
    clickOn('Client');
    await waitFor(() => {
      expect(heading()).toBe('Client (Business Actor)');
    });
    expect(layer(3)).toHaveLength(9);
    fireEvent.click(screen.getByRole('button', { name: 'Zoom In' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Normal (100%)' }).textContent).toBe('150%');
    });
    // An edit marks every read of the model stale (invalidateModel): the view is read again, and
    // the same engine shows it.
    await client.invalidateQueries({ queryKey: ['models', fixtures.MODEL_ID] });
    await waitFor(() => {
      expect(client.isFetching()).toBe(0);
    });
    expect(canvas()).toBe(svg);
    expect(screen.getByRole('button', { name: 'Normal (100%)' }).textContent).toBe('150%');
    expect(layer(3)).toHaveLength(9);
  });
});

interface StoredBounds {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** The component of the Layered View that shows the concept, with its stored bounds and parent. */
function componentShowing(conceptId: string) {
  const view = fixtures.views[LAYERED]?.view as Record<string, unknown> | undefined;
  let found:
    { id: string; bounds: StoredBounds; parentBounds: { x: number; y: number } } | undefined;
  const boundsOf = (child: Record<string, unknown>): StoredBounds => {
    const stored = (child.bounds ?? {}) as Partial<StoredBounds>;
    return {
      x: stored.x ?? 0,
      y: stored.y ?? 0,
      width: stored.width ?? -1,
      height: stored.height ?? -1,
    };
  };
  const visit = (object: Record<string, unknown>, parentBounds: { x: number; y: number }) => {
    for (const child of (object.children as Record<string, unknown>[] | undefined) ?? []) {
      const bounds = boundsOf(child);
      if (child.archimateElement === conceptId) {
        found = { id: child.id as string, bounds, parentBounds };
      }
      visit(child, { x: parentBounds.x + bounds.x, y: parentBounds.y + bounds.y });
    }
  };
  if (view !== undefined) {
    visit(view, { x: 0, y: 0 });
  }
  if (found === undefined) {
    throw new Error(`No component shows ${conceptId}`);
  }
  return found;
}

/** Drags the figure with this text by (dx, dy), from well inside it. */
function dragFigure(text: string, dx: number, dy: number) {
  const figure = layer(0).find((node) => node.textContent === text);
  const match = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(figure?.getAttribute('transform') ?? '');
  if (match === null) {
    throw new Error(`No figure ${text}`);
  }
  const from = { clientX: Number(match[1]) + 20, clientY: Number(match[2]) + 20 };
  const to = { clientX: from.clientX + dx, clientY: from.clientY + dy };
  const svg = canvas();
  svg?.dispatchEvent(
    new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1, ...from }),
  );
  svg?.dispatchEvent(
    new PointerEvent('pointermove', { bubbles: true, button: 0, pointerId: 1, ...to }),
  );
  svg?.dispatchEvent(
    new PointerEvent('pointerup', { bubbles: true, button: 0, pointerId: 1, ...to }),
  );
}

/** Answers the operations route and keeps what it was sent. */
function operationsRoute(answer: (request: OperationRequest) => OperationResult) {
  const sent: OperationRequest[] = [];
  server.use(
    http.post('*/api/models/:modelId/operations', async ({ request }) => {
      const body = (await request.json()) as OperationRequest;
      sent.push(body);
      return HttpResponse.json(answer(body));
    }),
  );
  return sent;
}

const GRID_KEY = 'webarchi.diagram.grid.v1';

describe('moving and resizing in a view', () => {
  it('sends a drag as one Move/Resize with the relative bounds and the versions of the view', async () => {
    // Without snapping, so that the drag lands where the pointer went.
    window.localStorage.setItem(
      GRID_KEY,
      JSON.stringify({ size: 12, snap: false, visible: false, guides: false }),
    );
    await openLayeredView();
    const client = componentShowing('1337');
    const sent = operationsRoute((body) => ({
      dryRun: false,
      changed: true,
      valid: true,
      violations: [],
      versions: [{ target: { kind: 'component', id: client.id }, version: 'moved' }],
      inverse: body.operation,
      lastChange: { by: 'test', at: '2026-10-14T00:00:00.000Z', operation: 'setBounds' },
    }));
    dragFigure('Client', 30, 10);
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toEqual({
      type: 'setBounds',
      changes: [
        {
          target: { kind: 'component', id: client.id },
          expected: fixtures.views[LAYERED]?.versions[client.id],
          bounds: {
            x: client.bounds.x + 30,
            y: client.bounds.y + 10,
            width: client.bounds.width,
            height: client.bounds.height,
          },
        },
      ],
    });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Undo Move/Resize' })).toBeTruthy();
    });
    // The figure stays where the drag left it until the view is read again.
    expect(heading()).toBe('Client (Business Actor)');
  });

  it('times a drag from its release to its answer, and to the read of the view that shows it (D6)', async () => {
    window.localStorage.setItem(
      GRID_KEY,
      JSON.stringify({ size: 12, snap: false, visible: false, guides: false }),
    );
    await openLayeredView();
    const client = componentShowing('1337');
    operationsRoute((body) => ({
      dryRun: false,
      changed: true,
      valid: true,
      violations: [],
      versions: [{ target: { kind: 'component', id: client.id }, version: 'moved' }],
      inverse: body.operation,
      lastChange: { by: 'test', at: '2026-10-14T00:00:00.000Z', operation: 'setBounds' },
    }));
    performance.clearMeasures(EDIT_ANSWER_MEASURE);
    performance.clearMeasures(EDIT_SHOWN_MEASURE);
    dragFigure('Client', 30, 10);
    await waitFor(() => {
      expect(performance.getEntriesByName(EDIT_ANSWER_MEASURE)).toHaveLength(1);
    });
    // The edit marks the reads stale; the view's read after the answer shows the edit.
    await waitFor(() => {
      expect(performance.getEntriesByName(EDIT_SHOWN_MEASURE)).toHaveLength(1);
    });
    const [answered] = performance.getEntriesByName(EDIT_ANSWER_MEASURE);
    const [shown] = performance.getEntriesByName(EDIT_SHOWN_MEASURE);
    expect(shown?.startTime).toBe(answered?.startTime);
    expect(shown?.duration).toBeGreaterThanOrEqual(answered?.duration ?? Number.POSITIVE_INFINITY);
  });

  it('times no drag that changed nothing, and none that was refused (D6)', async () => {
    window.localStorage.setItem(
      GRID_KEY,
      JSON.stringify({ size: 12, snap: false, visible: false, guides: false }),
    );
    const queries = await openLayeredView();
    const sent: OperationRequest[] = [];
    let refuse = false;
    server.use(
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        const body = (await request.json()) as OperationRequest;
        sent.push(body);
        if (refuse) {
          return HttpResponse.json(
            { code: 'ConflictingChange', message: 'changed since it was read' },
            { status: 409 },
          );
        }
        return HttpResponse.json({
          dryRun: false,
          changed: false,
          valid: true,
          violations: [],
          versions: [],
          inverse: body.operation,
          lastChange: { by: 'test', at: '2026-10-14T00:00:00.000Z', operation: 'setBounds' },
        } satisfies OperationResult);
      }),
    );
    performance.clearMeasures(EDIT_ANSWER_MEASURE);
    performance.clearMeasures(EDIT_SHOWN_MEASURE);
    dragFigure('Client', 30, 10);
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    await waitFor(() => {
      expect(queries.isFetching()).toBe(0);
    });
    refuse = true;
    dragFigure('Client', 30, 10);
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    // The refusal reads the model again; nothing of either edit is timed.
    await waitFor(() => {
      expect(queries.isFetching()).toBe(0);
    });
    expect(performance.getEntriesByName(EDIT_ANSWER_MEASURE)).toHaveLength(0);
    expect(performance.getEntriesByName(EDIT_SHOWN_MEASURE)).toHaveLength(0);
  });

  it('moves the selection with the arrow keys as one change once they rest', async () => {
    window.localStorage.setItem(
      GRID_KEY,
      JSON.stringify({ size: 12, snap: false, visible: false, guides: false }),
    );
    await openLayeredView();
    const client = componentShowing('1337');
    const sent = operationsRoute((body) => ({
      dryRun: false,
      changed: true,
      valid: true,
      violations: [],
      versions: [{ target: { kind: 'component', id: client.id }, version: 'moved' }],
      inverse: body.operation,
    }));
    clickOn('Client');
    await waitFor(() => {
      expect(heading()).toBe('Client (Business Actor)');
    });
    const canvasHost = document.querySelector<HTMLElement>(`[data-view="${LAYERED}"]`);
    if (canvasHost === null) {
      throw new Error('No view');
    }
    fireEvent.keyDown(canvasHost, { key: 'ArrowRight' });
    fireEvent.keyDown(canvasHost, { key: 'ArrowRight' });
    fireEvent.keyDown(canvasHost, { key: 'ArrowDown', shiftKey: true });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toMatchObject({
      type: 'setBounds',
      changes: [
        {
          target: { kind: 'component', id: client.id },
          bounds: { x: client.bounds.x + 2, y: client.bounds.y + 12 },
        },
      ],
    });
  });

  it('toggles the grid and snapping from Position ▸, and keeps them for the browser', async () => {
    await openLayeredView();
    const svg = canvas();
    if (svg === null) {
      throw new Error('No canvas');
    }
    expect(svg.getAttribute('data-grid')).toBeNull();
    fireEvent.contextMenu(svg, { clientX: -50, clientY: -50 });
    const menu = await screen.findByRole('menu', { name: 'View menu' });
    fireEvent.click(within(menu).getByRole('menuitem', { name: /^Position/ }));
    const position = await screen.findByRole('menu', { name: 'Position' });
    const gridVisible = within(position).getByRole('menuitemcheckbox', { name: 'Grid Visible' });
    expect(gridVisible.getAttribute('aria-checked')).toBe('false');
    expect(
      within(position)
        .getByRole('menuitemcheckbox', { name: 'Snap to Grid' })
        .getAttribute('aria-checked'),
    ).toBe('true');
    fireEvent.click(gridVisible);
    await waitFor(() => {
      expect(svg.getAttribute('data-grid')).toBe('12');
    });
    expect(JSON.parse(window.localStorage.getItem(GRID_KEY) ?? '{}')).toMatchObject({
      visible: true,
      snap: true,
    });
    fireEvent.contextMenu(svg, { clientX: -50, clientY: -50 });
    fireEvent.click(
      within(await screen.findByRole('menu', { name: 'View menu' })).getByRole('menuitem', {
        name: /^Position/,
      }),
    );
    expect(
      within(await screen.findByRole('menu', { name: 'Position' }))
        .getByRole('menuitemcheckbox', { name: 'Grid Visible' })
        .getAttribute('aria-checked'),
    ).toBe('true');
  });
});

describe('nesting in a view', () => {
  it('sends a drag out of a group onto the background as a reparent to the view', async () => {
    window.localStorage.setItem(
      GRID_KEY,
      JSON.stringify({ size: 12, snap: false, visible: false, guides: false }),
    );
    await openLayeredView();
    const client = componentShowing('1337');
    const sent = operationsRoute((body) => ({
      dryRun: false,
      changed: true,
      valid: true,
      violations: [],
      versions: [{ target: { kind: 'component', id: client.id }, version: 'moved' }],
      inverse: body.operation,
    }));
    // Far below everything of the view: the background.
    dragFigure('Client', 0, 2000);
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toEqual({
      type: 'reparentComponents',
      moves: [
        {
          target: { kind: 'component', id: client.id },
          expected: fixtures.views[LAYERED]?.versions[client.id],
          container: { kind: 'view', id: LAYERED },
          bounds: {
            x: client.parentBounds.x + client.bounds.x,
            y: client.parentBounds.y + client.bounds.y + 2000,
            width: client.bounds.width,
            height: client.bounds.height,
          },
        },
      ],
    });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Undo Move/Resize' })).toBeTruthy();
    });
  });
});

describe('the palette of a view', () => {
  const palette = () => screen.getByRole('complementary', { name: 'Palette' });
  const groupNames = () =>
    within(palette())
      .getAllByRole('group')
      .map((group) => group.getAttribute('aria-label'));
  /** A click on the background of the view, far from every figure, in the create mode. */
  function clickBackground(x: number, y: number, dx = 0, dy = 0) {
    const svg = canvas();
    svg?.dispatchEvent(
      new PointerEvent('pointerdown', {
        bubbles: true,
        button: 0,
        pointerId: 1,
        clientX: x,
        clientY: y,
      }),
    );
    if (dx !== 0 || dy !== 0) {
      svg?.dispatchEvent(
        new PointerEvent('pointermove', {
          bubbles: true,
          button: 0,
          pointerId: 1,
          clientX: x + dx,
          clientY: y + dy,
        }),
      );
    }
    svg?.dispatchEvent(
      new PointerEvent('pointerup', {
        bubbles: true,
        button: 0,
        pointerId: 1,
        clientX: x + dx,
        clientY: y + dy,
      }),
    );
  }
  const businessFolder = fixtures.tree.items.find(
    (item) => item.kind === 'folder' && item.folderType === 'business',
  )?.id;

  it("has Archi's groups in Archi's order, and the tools move there from the toolbar", async () => {
    await openLayeredView();
    expect(groupNames()).toEqual([
      'Tools',
      'Relations',
      'View',
      'Other',
      'Strategy',
      'Business',
      'Application',
      'Technology',
      'Physical',
      'Motivation',
      'Implementation and Migration',
    ]);
    const relations = within(palette()).getByRole('group', { name: 'Relations' });
    expect(
      within(relations)
        .getAllByRole('button')
        .map((b) => b.getAttribute('aria-label')),
    ).toEqual([
      'Magic Connector',
      'Composition relation',
      'Aggregation relation',
      'Assignment relation',
      'Realization relation',
      'Serving relation',
      'Access relation',
      'Influence relation',
      'Triggering relation',
      'Flow relation',
      'Specialization relation',
      'Association relation',
      'Junction',
    ]);
    const view = within(palette()).getByRole('group', { name: 'View' });
    expect(
      within(view)
        .getAllByRole('button')
        .map((b) => b.getAttribute('aria-label')),
    ).toEqual(['Note', 'Group', 'Legend', 'Connection']);
    // Each with Archi's description (ArchimateDiagramEditorPalette).
    expect(within(view).getByRole('button', { name: 'Legend' }).getAttribute('title')).toBe(
      'Legend\nA Legend',
    );
    const business = within(palette()).getByRole('group', { name: 'Business' });
    expect(within(business).getAllByRole('button')[0]?.getAttribute('aria-label')).toBe(
      'Business Actor',
    );
    expect(
      within(palette()).getByRole('button', { name: 'Select' }).getAttribute('aria-pressed'),
    ).toBe('true');
    expect(screen.queryByRole('toolbar', { name: 'View' })?.textContent).not.toContain('Marquee');
  });

  it('draws an association by a click and a click as a compound of createRelationship and addComponents', async () => {
    await openLayeredView();
    const sent = operationsRoute((body) => ({
      dryRun: false,
      changed: true,
      valid: true,
      violations: [],
      versions: [],
      inverse: body.operation,
    }));
    const association = within(palette()).getByRole('button', { name: 'Association relation' });
    fireEvent.click(association);
    expect(association.getAttribute('aria-pressed')).toBe('true');
    // Client (in its group at 20, 20) and Archisurance (in its group at 20, 330).
    clickBackground(435, 83);
    clickBackground(659, 413);
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    const operation = sent[0]?.operation;
    expect(operation).toMatchObject({
      type: 'compound',
      operations: [
        { type: 'createRelationship', relationshipType: 'AssociationRelationship' },
        {
          type: 'addComponents',
          components: [
            {
              container: { kind: 'component', id: '4071' },
              object: {
                eClass: 'DiagramModelArchimateConnection',
                source: '4071',
                target: '4095',
              },
            },
          ],
        },
      ],
    });
    // The new connection shows the new relationship.
    const [create, add] = operation?.type === 'compound' ? operation.operations : [];
    expect(add?.type === 'addComponents' && add.components[0]?.object.archimateRelationship).toBe(
      create?.type === 'createRelationship' ? create.id : undefined,
    );
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Undo Create Connection' })).toBeTruthy();
    });
    expect(
      within(palette()).getByRole('button', { name: 'Select' }).getAttribute('aria-pressed'),
    ).toBe('true');
  });

  /** The Magic Connector drawn from Client to Archisurance, with its menu open (#424). */
  async function openMagicMenu() {
    const rendered = await renderLayeredView();
    const sent = operationsRoute((body) => ({
      dryRun: false,
      changed: true,
      valid: true,
      violations: [],
      versions: [],
      inverse: body.operation,
    }));
    // Neither end has a relationship yet: the menu offers every relationship that the rules allow.
    server.use(
      http.get('*/api/models/:modelId/concepts/:conceptId/relations', () =>
        HttpResponse.json({ items: [] }),
      ),
    );
    fireEvent.click(within(palette()).getByRole('button', { name: 'Magic Connector' }));
    // From Client to Archisurance, as the association above.
    clickBackground(435, 83);
    clickBackground(659, 413);
    const menu = await screen.findByRole('menu', { name: 'Magic Connector' });
    expect(magicQuestions).toEqual([{ settled: false, choice: undefined }]);
    return { ...rendered, sent, menu };
  }

  it("ends the Magic Connector's question when its menu closes, also when the editor goes in the same task (#424)", async () => {
    const { unmount, sent, menu } = await openMagicMenu();
    const timers = editorTimers();
    try {
      fireEvent.keyDown(menu, { key: 'Escape' });
      // The workbench closes in the task in which the menu closed: the question ends with it.
      unmount();
      expect(timers.set).toHaveLength(1);
      await nextTask();
      await nextTask();
      expect(timers.set).toEqual([{ ran: false }]);
    } finally {
      timers.restore();
    }
    expect(magicQuestions).toEqual([{ settled: true, choice: undefined }]);
    expect(sent).toHaveLength(0);
  });

  it("ends the Magic Connector's question with no choice when the editor goes with its menu open (#424)", async () => {
    const { unmount, sent } = await openMagicMenu();
    unmount();
    await nextTask();
    expect(magicQuestions).toEqual([{ settled: true, choice: undefined }]);
    expect(sent).toHaveLength(0);
  });

  it('creates a note at a click with its default size, and returns to the selection tool', async () => {
    window.localStorage.setItem(
      GRID_KEY,
      JSON.stringify({ size: 12, snap: false, visible: false, guides: false }),
    );
    await openLayeredView();
    const sent = operationsRoute((body) => ({
      dryRun: false,
      changed: true,
      valid: true,
      violations: [],
      versions: [],
      inverse: body.operation,
    }));
    const note = within(palette()).getByRole('button', { name: 'Note' });
    fireEvent.click(note);
    expect(note.getAttribute('aria-pressed')).toBe('true');
    clickBackground(1500, 1500);
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toMatchObject({
      type: 'addComponents',
      components: [
        {
          container: { kind: 'view', id: LAYERED },
          object: {
            eClass: 'DiagramModelNote',
            bounds: { x: 1500, y: 1500, width: 185, height: 80 },
          },
        },
      ],
    });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Undo Create Element' })).toBeTruthy();
    });
    expect(note.getAttribute('aria-pressed')).toBe('false');
    expect(
      within(palette()).getByRole('button', { name: 'Select' }).getAttribute('aria-pressed'),
    ).toBe('true');
  });

  it('gives a new object the model’s figure, colours, and size, and a note its left alignment', async () => {
    window.localStorage.setItem(
      GRID_KEY,
      JSON.stringify({ size: 12, snap: false, visible: false, guides: false }),
    );
    // The model's appearance defaults: Business Function as its own figure, in a colour of its own.
    server.use(
      http.get('*/api/models/:modelId', () =>
        HttpResponse.json({
          ...fixtures.model,
          appearance: {
            ...fixtures.model.appearance,
            fillColours: { BusinessFunction: '#abcdef' },
            figures: { BusinessFunction: 1 },
          },
        }),
      ),
    );
    await openLayeredView();
    const sent = operationsRoute((body) => ({
      dryRun: false,
      changed: true,
      valid: true,
      violations: [],
      versions: [],
      inverse: body.operation,
    }));
    fireEvent.click(within(palette()).getByRole('button', { name: 'Business Function' }));
    clickBackground(1500, 1500);
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    // Figure 1 of a function is a square of 55 (AbstractArchimateElementUIProvider).
    expect(sent[0]?.operation).toMatchObject({
      type: 'compound',
      operations: [
        { type: 'createElement', elementType: 'BusinessFunction' },
        {
          type: 'addComponents',
          components: [
            {
              object: {
                type: 1,
                fillColor: '#abcdef',
                bounds: { x: 1500, y: 1500, width: 55, height: 55 },
              },
            },
          ],
        },
      ],
    });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Undo Create Element' })).toBeTruthy();
    });
    fireEvent.click(within(palette()).getByRole('button', { name: 'Note' }));
    clickBackground(1700, 1500);
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    expect(sent[1]?.operation).toMatchObject({
      type: 'addComponents',
      components: [{ object: { eClass: 'DiagramModelNote', textAlignment: 1 } }],
    });
  });

  it('creates a legend named Legend with the default options, 210 by 320', async () => {
    window.localStorage.setItem(
      GRID_KEY,
      JSON.stringify({ size: 12, snap: false, visible: false, guides: false }),
    );
    await openLayeredView();
    const sent = operationsRoute((body) => ({
      dryRun: false,
      changed: true,
      valid: true,
      violations: [],
      versions: [],
      inverse: body.operation,
    }));
    fireEvent.click(within(palette()).getByRole('button', { name: 'Legend' }));
    clickBackground(1500, 1500);
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    // ArchimateDiagramModelFactory and NoteUIProvider.getDefaultSize.
    expect(sent[0]?.operation).toMatchObject({
      type: 'addComponents',
      components: [
        {
          container: { kind: 'view', id: LAYERED },
          object: {
            eClass: 'DiagramModelNote',
            name: 'Legend',
            textAlignment: 1,
            features: [
              {
                eClass: 'Feature',
                name: 'legend',
                value: 'display=15,rows=15,offset=0,color=1,sort=1',
              },
            ],
            bounds: { x: 1500, y: 1500, width: 210, height: 320 },
          },
        },
      ],
    });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Undo Create Element' })).toBeTruthy();
    });
  });

  it('creates an element as a compound of createElement in the folder of its class and addComponents, drawn to size, with the tool kept by Shift', async () => {
    window.localStorage.setItem(
      GRID_KEY,
      JSON.stringify({ size: 12, snap: false, visible: false, guides: false }),
    );
    await openLayeredView();
    const sent = operationsRoute((body) => ({
      dryRun: false,
      changed: true,
      valid: true,
      violations: [],
      versions: [],
      inverse: body.operation,
    }));
    const actor = within(palette()).getByRole('button', { name: 'Business Actor' });
    fireEvent.click(actor, { shiftKey: true });
    clickBackground(1500, 1500, 200, 100);
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    const operation = sent[0]?.operation;
    expect(operation?.type).toBe('compound');
    if (operation?.type !== 'compound') {
      throw new Error('No compound');
    }
    const [created, added] = operation.operations;
    expect(created).toMatchObject({
      type: 'createElement',
      folder: businessFolder,
      elementType: 'BusinessActor',
    });
    expect(added).toMatchObject({
      type: 'addComponents',
      components: [
        {
          container: { kind: 'view', id: LAYERED },
          object: {
            eClass: 'DiagramModelArchimateObject',
            archimateElement: created?.type === 'createElement' ? created.id : '',
            bounds: { x: 1500, y: 1500, width: 200, height: 100 },
          },
        },
      ],
    });
    // Kept on with Shift: the tool stays until Escape.
    expect(actor.getAttribute('aria-pressed')).toBe('true');
    const canvasHost = document.querySelector<HTMLElement>(`[data-view="${LAYERED}"]`);
    if (canvasHost === null) {
      throw new Error('No view');
    }
    fireEvent.keyDown(canvasHost, { key: 'Escape' });
    expect(actor.getAttribute('aria-pressed')).toBe('false');
  });
});

describe('dropping objects of the tree on a view', () => {
  const dragData = (items: { id: string; kind: string; type?: string }[]) => ({
    types: [TREE_DRAG_FORMAT, treeDragModelFormat(fixtures.MODEL_ID)],
    dropEffect: 'move',
    getData: () => JSON.stringify({ modelId: fixtures.MODEL_ID, items }),
  });
  const dropped = (body: OperationRequest | undefined) =>
    (body?.operation as { components: unknown[] } | undefined)?.components ?? [];
  const added = (body: OperationRequest): OperationResult => ({
    dryRun: false,
    changed: true,
    valid: true,
    violations: [],
    versions: [],
    inverse: body.operation,
    lastChange: { by: 'test', at: '2026-10-14T00:00:00.000Z', operation: 'addComponents' },
  });
  /**
   * A drag event with the drag data as given, dispatched as the browser does; testing-library
   * would copy the data into a DataTransfer of its own, read-only. Handed back, to see whether it
   * was taken.
   */
  const dispatchDrag = (
    target: Element,
    type: string,
    dataTransfer: object,
    init: MouseEventInit = {},
  ) => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, ...init });
    Object.defineProperty(event, 'dataTransfer', { value: dataTransfer });
    target.dispatchEvent(event);
    return event;
  };
  const viewHost = () => {
    const host = document.querySelector(`[data-view="${LAYERED}"]`);
    if (host === null) {
      throw new Error('No view');
    }
    return host;
  };
  // Above and left of the view's origin: no object there, so the drop lands in the view itself.
  const OUTSIDE = { clientX: -50, clientY: -50 };

  it('adds a dropped element with its connections as one Add Elements', async () => {
    await openLayeredView();
    const sent = operationsRoute(added);
    // Customer (521) is not in the view; five shown services serve it.
    const dataTransfer = dragData([{ id: '521', kind: 'element', type: 'BusinessRole' }]);
    dispatchDrag(viewHost(), 'dragover', dataTransfer, OUTSIDE);
    dispatchDrag(viewHost(), 'drop', dataTransfer, OUTSIDE);
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    const components = dropped(sent[0]);
    expect(components).toHaveLength(6);
    expect(components[0]).toMatchObject({
      container: { kind: 'view', id: LAYERED },
      object: { eClass: 'DiagramModelArchimateObject', archimateElement: '521' },
    });
    expect(
      components
        .slice(1)
        .map((each) => (each as { object: { archimateRelationship: string } }).object),
    ).toMatchObject(
      ['1293', '1295', '1297', '1282', '1299'].map((archimateRelationship) => ({
        eClass: 'DiagramModelArchimateConnection',
        archimateRelationship,
      })),
    );
    expect(await screen.findByRole('button', { name: 'Undo Add Elements' })).toBeTruthy();
  });

  it('adds the element alone when the drop is a copy, and ignores a drag of another model', async () => {
    await openLayeredView();
    const sent = operationsRoute(added);
    const other = {
      ...dragData([]),
      getData: () =>
        JSON.stringify({ modelId: 'another-model', items: [{ id: '521', kind: 'element' }] }),
    };
    dispatchDrag(viewHost(), 'drop', other, OUTSIDE);
    const dataTransfer = dragData([{ id: '521', kind: 'element', type: 'BusinessRole' }]);
    dispatchDrag(viewHost(), 'drop', dataTransfer, { ...OUTSIDE, ctrlKey: true });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(dropped(sent[0])).toHaveLength(1);
  });

  it("refuses a drag of another model's tree while it is over the view, and takes this model's (#414)", async () => {
    await openLayeredView();
    const sent = operationsRoute(added);
    const items = [{ id: '521', kind: 'element', type: 'BusinessRole' }];
    // A drag from the tree of another model, as its tree starts it: its objects, with its model.
    const other = {
      types: [TREE_DRAG_FORMAT, treeDragModelFormat('another-model')],
      dropEffect: 'move',
      getData: () => JSON.stringify({ modelId: 'another-model', items }),
    };
    // (The dock around the view takes every drag over its panels for its own docking, so whether
    // the dragover was cancelled says nothing about the view: its drop effect does.)
    dispatchDrag(viewHost(), 'dragover', other, OUTSIDE);
    expect(other.dropEffect).toBe('none');
    // A browser that sends the drop all the same adds nothing, as before.
    dispatchDrag(viewHost(), 'drop', other, OUTSIDE);

    // A drag of this model's tree is taken as before: a move, and the drop adds the element.
    const own = { ...dragData(items), dropEffect: 'none' };
    expect(dispatchDrag(viewHost(), 'dragover', own, OUTSIDE).defaultPrevented).toBe(true);
    expect(own.dropEffect).toBe('move');
    dispatchDrag(viewHost(), 'drop', own, { ...OUTSIDE, ctrlKey: true });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(dropped(sent[0])).toMatchObject([{ object: { archimateElement: '521' } }]);
    expect(sent).toHaveLength(1);
  });

  it('starts a drag of the tree with the objects of the model in its data', async () => {
    await openLayeredView();
    const twisty = row('Business').firstElementChild;
    if (twisty === null) {
      throw new Error('The folder has no twisty');
    }
    fireEvent.click(twisty);
    fireEvent.doubleClick(await screen.findByRole('treeitem', { name: 'Actors' }));
    const client = await screen.findByRole('treeitem', { name: 'Client' });
    const data = new Map<string, string>();
    const dataTransfer = {
      get types() {
        return [...data.keys()];
      },
      effectAllowed: 'uninitialized',
      setData: (format: string, value: string) => data.set(format, value),
      getData: (format: string) => data.get(format) ?? '',
      setDragImage: () => undefined,
    };
    dispatchDrag(client, 'dragstart', dataTransfer);
    expect(JSON.parse(data.get(TREE_DRAG_FORMAT) ?? '{}')).toEqual({
      modelId: fixtures.MODEL_ID,
      items: [{ id: '1337', kind: 'element', type: 'BusinessActor' }],
    });
    // The model too, in a type of its own that a view reads while the drag is over it (#414).
    expect([...data.keys()]).toEqual([TREE_DRAG_FORMAT, treeDragModelFormat(fixtures.MODEL_ID)]);
    expect(dataTransfer.effectAllowed).toBe('copyMove');
  });

  describe('while another figure is dragged during a read that the drop or ARM waits for (#511)', () => {
    const CUSTOMER = [{ id: '521', kind: 'element', type: 'BusinessRole' }];
    /** Insurer is assigned to Create Contract, of which the view shows Insurer alone. */
    const ASSIGNMENT = {
      ...fixtures.concepts['1381'],
      id: '774',
      source: {
        id: '514',
        kind: 'element',
        type: 'BusinessRole',
        name: 'Insurer',
        label: 'Insurer',
      },
      target: {
        id: '612',
        kind: 'element',
        type: 'BusinessProcess',
        name: 'Create Contract',
        label: 'Create Contract',
      },
    };

    /**
     * Holds the first read of a concept, or of its relationships, which the Properties panel makes as
     * it shows the concept; every other read answers. What shows the query cancels the read as it
     * leaves, so the read held never answers.
     */
    function heldFirstRead(client: QueryClient, of: 'concept' | 'relations', conceptId: string) {
      const reads = { count: 0 };
      const passed = async (kind: typeof of, id: string) => {
        if (kind === of && id === conceptId) {
          reads.count += 1;
          if (reads.count === 1) {
            await new Promise(() => undefined);
          }
        }
      };
      server.use(
        http.get('*/api/models/:modelId/concepts/:conceptId/relations', async ({ params }) => {
          const id = params.conceptId as string;
          await passed('relations', id);
          return HttpResponse.json(fixtures.relations[id] ?? { items: [] });
        }),
        http.get('*/api/models/:modelId/concepts/:conceptId', async ({ params }) => {
          const id = params.conceptId as string;
          await passed('concept', id);
          return HttpResponse.json(id === ASSIGNMENT.id ? ASSIGNMENT : fixtures.concepts[id]);
        }),
      );
      const query = of === 'concept' ? conceptQuery : relationsQuery;
      const { queryKey } = query(fixtures.MODEL_ID, conceptId);
      const asked = vi.spyOn(client, 'query');
      return {
        /** The panel reads the query. */
        begun: () =>
          waitFor(() => {
            expect(reads.count).toBe(1);
          }),
        /** The drop, or ARM, waits for the panel's read, and then another figure is dragged. */
        dragged: async () => {
          await waitFor(() => {
            expect(asked).toHaveBeenCalledWith(expect.objectContaining({ queryKey }));
          });
          expect(reads.count).toBe(1);
          dragFigure('Handle Claim', 40, 20);
          // The drag selects that figure, so the panel leaves the query, which cancels its read.
          await waitFor(() => {
            expect(client.getQueryCache().find({ queryKey })?.getObserversCount()).toBe(0);
          });
        },
      };
    }

    /**
     * Opens the folders of the path in the model tree and selects its last object. Each is looked for
     * below the one before it, as Relations has a folder Business of its own.
     */
    const selectInTree = async (...path: readonly string[]) => {
      let above: Element | undefined;
      for (const [index, title] of path.entries()) {
        const found = await waitFor(() => {
          const rows = [...document.querySelectorAll('[role="treeitem"]')];
          const below = above === undefined ? rows : rows.slice(rows.indexOf(above) + 1);
          const next = below.find((each) => each.getAttribute('title') === title);
          if (next === undefined) {
            throw new Error(`No tree row ${title}`);
          }
          return next;
        });
        if (index === path.length - 1) {
          fireEvent.click(found);
        } else {
          fireEvent.doubleClick(found);
        }
        above = found;
      }
    };
    /** The Analysis tab, which shows the relationships, stays the one shown for every selection. */
    const showAnalysis = async () => {
      pressOn('Client');
      await waitFor(() => {
        expect(propertyTabs()).toContain('Analysis');
      });
      openPropertyTab('analysis');
    };
    const notices = () =>
      screen
        .queryAllByRole('alert')
        .map((each) => each.textContent)
        .filter((text) => text !== '');
    /** The edits sent so far that add what was dropped, without the drag of the other figure. */
    const adding = (sent: readonly OperationRequest[]) =>
      sent.map((body) => body.operation).filter((operation) => operation.type !== 'setBounds');
    /** The point inside a figure. */
    const inside = (text: string) => {
      const figure = layer(0).find((node) => node.textContent === text);
      const at = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(figure?.getAttribute('transform') ?? '');
      return { clientX: Number(at?.[1]) + 5, clientY: Number(at?.[2]) + 5 };
    };
    /** Takes the relationship that ARM offers first. */
    const chooseInArm = async (between: string) => {
      const dialog = await screen.findByRole('dialog', { name: 'New Relationship' });
      expect(dialog.textContent).toContain(between);
      fireEvent.click(within(dialog).getByRole('button', { name: 'OK' }));
    };

    it('adds a dropped element with its connections, during the read of its relationships', async () => {
      const client = await openLayeredView();
      const sent = operationsRoute(added);
      await showAnalysis();
      const read = heldFirstRead(client, 'relations', '521');
      await selectInTree('Business', 'Actors', 'Customer');
      await read.begun();
      dispatchDrag(viewHost(), 'drop', dragData(CUSTOMER), OUTSIDE);
      await read.dragged();
      await waitFor(() => {
        expect(adding(sent)).toHaveLength(1);
      });
      const [operation] = adding(sent);
      // Customer, and its connections to the five services that the view shows.
      expect(operation?.type === 'addComponents' ? operation.components : []).toHaveLength(6);
      expect(notices()).toEqual([]);
    });

    it('adds a dropped relationship with the end that the view does not show, during the read of it', async () => {
      const client = await openLayeredView();
      const sent = operationsRoute(added);
      const read = heldFirstRead(client, 'concept', ASSIGNMENT.id);
      await selectInTree(
        'Relations',
        'Business',
        'Actors',
        'Assignment relation (Insurer - Create Contract)',
      );
      await read.begun();
      const relationship = { kind: 'relationship', type: 'AssignmentRelationship' };
      dispatchDrag(viewHost(), 'drop', dragData([{ id: ASSIGNMENT.id, ...relationship }]), OUTSIDE);
      await read.dragged();
      await waitFor(() => {
        expect(adding(sent)).toHaveLength(1);
      });
      const [operation] = adding(sent);
      expect(operation?.type === 'addComponents' ? operation.components : []).toMatchObject([
        { object: { archimateElement: ASSIGNMENT.target.id } },
        { object: { archimateRelationship: ASSIGNMENT.id } },
      ]);
      expect(notices()).toEqual([]);
    });

    it('offers ARM for an element dropped into another one, during the read of that element', async () => {
      const client = await openLayeredView();
      const sent = operationsRoute(added);
      const read = heldFirstRead(client, 'concept', '521');
      await selectInTree('Business', 'Actors', 'Customer');
      await read.begun();
      dispatchDrag(viewHost(), 'drop', dragData(CUSTOMER), inside('Client'));
      await read.dragged();
      await chooseInArm("'Client' and 'Customer'");
      await waitFor(() => {
        expect(adding(sent)).toHaveLength(1);
      });
      const [operation] = adding(sent);
      expect(operation?.type === 'compound' ? operation.operations : []).toMatchObject([
        { type: 'addComponents' },
        { type: 'createRelationship', source: '1337', target: '521' },
        { type: 'addComponents' },
      ]);
    });

    it('offers ARM for an element moved into another one, during the read of its relationships', async () => {
      const client = await openLayeredView();
      const sent = operationsRoute(added);
      const read = heldFirstRead(client, 'relations', '1337');
      await showAnalysis();
      await read.begun();
      const from = inside('Client');
      const to = inside('Archisurance');
      dragFigure('Client', to.clientX - from.clientX, to.clientY - from.clientY);
      await read.dragged();
      await chooseInArm("'Archisurance' and 'Client'");
      await waitFor(() => {
        expect(adding(sent)).toHaveLength(1);
      });
      const [operation] = adding(sent);
      expect(operation?.type === 'compound' ? operation.operations : []).toMatchObject([
        { type: 'reparentComponents' },
        { type: 'createRelationship', source: '275', target: '1337' },
        { type: 'addComponents' },
      ]);
    });
  });
});

describe('Generate View For...', () => {
  afterEach(() => {
    window.localStorage.clear();
  });

  it('asks for the name, the viewpoint, and the connections, generates the view, and opens it', async () => {
    await openLayeredView();
    const sent = operationsRoute((body) => ({
      dryRun: false,
      changed: true,
      valid: true,
      violations: [],
      versions: [],
      inverse: body.operation,
      lastChange: { by: 'test', at: '2026-10-16T00:00:00.000Z', operation: body.operation.type },
    }));
    clickOn('Client');
    await waitFor(() => {
      expect(heading()).toBe('Client (Business Actor)');
    });
    const host = document.querySelector<HTMLElement>(`[data-view="${LAYERED}"]`);
    if (host === null) {
      throw new Error('No view');
    }
    fireEvent.keyDown(host, { key: 'g', ctrlKey: true });
    const dialog = await screen.findByRole('dialog', { name: 'Generate View' });
    expect(within(dialog).getByText('Generate View for Elements: Client.')).toBeTruthy();
    const name = within(dialog).getByRole('textbox', { name: 'View Name:' });
    expect((name as HTMLInputElement).value).toBe('Generated View for Client');
    const viewpoint = within(dialog).getByRole('combobox', { name: 'Viewpoint:' });
    const offered = within(viewpoint)
      .getAllByRole('option')
      .map((option) => option.textContent);
    // None first; only viewpoints that allow a business actor.
    expect(offered[0]).toBe('None');
    expect(offered).toContain('Organization');
    expect(offered).not.toContain('Technology');
    fireEvent.change(viewpoint, { target: { value: 'organization' } });
    fireEvent.click(
      within(dialog).getByRole('checkbox', { name: 'Add all available connections' }),
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'OK' }));
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toMatchObject({
      type: 'generateView',
      elements: ['1337'],
      viewpoint: 'organization',
      name: 'Generated View for Client',
      allConnections: true,
    });
    await waitFor(() => {
      expect(tabTitles()).toContain('Generated View for Client');
    });
    // The next dialog starts from the last viewpoint and option.
    expect(JSON.parse(window.localStorage.getItem('webarchi.generateView') ?? '{}')).toEqual({
      viewpoint: 'organization',
      allConnections: true,
    });
  });
});

describe('the select actions of a view', () => {
  /** Opens the view's menu at a point and chooses an item. */
  async function choose(at: { clientX: number; clientY: number }, name: RegExp) {
    const svg = canvas();
    if (svg === null) {
      throw new Error('No canvas');
    }
    fireEvent.contextMenu(svg, at);
    const menu = await screen.findByRole('menu', { name: 'View menu' });
    fireEvent.click(within(menu).getByRole('menuitem', { name }));
  }

  it('selects the concepts of every selected object in the model tree at once (SelectElementInTreeAction)', async () => {
    // Insurant is in the folder of Client; the fixtures have the path of Client only.
    server.use(
      http.get('*/api/models/:modelId/tree-path/1368', () =>
        HttpResponse.json({ id: '1368', kind: 'element', path: ['8c90fdfa', 'fa63373b'] }),
      ),
    );
    await openLayeredView();
    clickOn('Client');
    const at = clickOn('Insurant', { ctrlKey: true });
    await waitFor(() => {
      expect(heading()).toBe('(Multiple Selection)');
    });
    await choose(at, /^Select in Model Tree/);
    await waitFor(() => {
      expect(row('Client').getAttribute('aria-selected')).toBe('true');
    });
    expect(row('Insurant').getAttribute('aria-selected')).toBe('true');

    // From the background, the view itself.
    await choose({ clientX: -50, clientY: -50 }, /^Select in Model Tree/);
    await waitFor(() => {
      expect(row('Layered View').getAttribute('aria-selected')).toBe('true');
    });
    expect(row('Client').getAttribute('aria-selected')).toBe('false');
  });

  it('selects what it finds in the model tree when the place of another cannot be read', async () => {
    // Insurant was deleted elsewhere meanwhile: its tree path answers 404.
    server.use(
      http.get('*/api/models/:modelId/tree-path/1368', () =>
        HttpResponse.json(
          { statusCode: 404, message: 'No object 1368', code: 'ObjectNotFound' },
          { status: 404 },
        ),
      ),
    );
    await openLayeredView();
    clickOn('Client');
    const at = clickOn('Insurant', { ctrlKey: true });
    await waitFor(() => {
      expect(heading()).toBe('(Multiple Selection)');
    });
    await choose(at, /^Select in Model Tree/);
    await waitFor(() => {
      expect(row('Client').getAttribute('aria-selected')).toBe('true');
    });
  });

  it('selects every object of the same class (SelectSameObjectTypeAction)', async () => {
    await openLayeredView();
    const at = clickOn('Client');
    await waitFor(() => {
      expect(heading()).toBe('Client (Business Actor)');
    });
    await choose(at, /^Select Objects of Same Type/);
    // Client and Archisurance, the two business actors of the view, each with its outline and
    // handles.
    await waitFor(() => {
      expect(layer(3)).toHaveLength(18);
    });
  });
});

describe('Quick Add (NewElementHandler)', () => {
  const host = () => {
    const found = document.querySelector<HTMLElement>(`[data-view="${LAYERED}"]`);
    if (found === null) {
      throw new Error('No view');
    }
    return found;
  };
  const done = (body: OperationRequest): OperationResult => ({
    dryRun: false,
    changed: true,
    valid: true,
    violations: [],
    versions: [],
    inverse: body.operation,
    lastChange: { by: 'test', at: '2026-10-16T00:00:00.000Z', operation: body.operation.type },
  });
  /** Moves the pointer to a point of the view and presses Shift+A. */
  async function quickAddAt(at: { clientX: number; clientY: number }) {
    host().dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 1, ...at }));
    fireEvent.keyDown(host(), { key: 'A', shiftKey: true });
    return screen.findByRole('dialog', { name: 'Quick Add New Element' });
  }
  const options = (popup: HTMLElement) =>
    within(popup)
      .getAllByRole('option')
      .map((option) => option.textContent);

  it('filters the entries, and adds the only one left with Enter at the pointer', async () => {
    await openLayeredView();
    const sent = operationsRoute(done);
    const popup = await quickAddAt({ clientX: -40, clientY: -40 });
    // The Layered viewpoint allows every element; Note, Group, and Legend come last.
    const all = options(popup);
    expect(all.slice(0, 2)).toEqual(['Location', 'Grouping']);
    expect(all.slice(-4)).toEqual(['Junction', 'Note', 'Group', 'Legend']);
    const filter = within(popup).getByRole('textbox', { name: 'Filter' });
    expect(document.activeElement).toBe(filter);
    fireEvent.change(filter, { target: { value: 'BuAc' } });
    expect(options(popup)).toEqual(['Business Actor']);
    // The parts that the filter matches are bold.
    expect(
      [...within(popup).getByRole('option').querySelectorAll('b')].map((b) => b.textContent),
    ).toEqual(['Bu', 'Ac']);
    fireEvent.keyDown(filter, { key: 'Enter' });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(screen.queryByRole('dialog', { name: 'Quick Add New Element' })).toBeNull();
    expect(sent[0]?.operation).toMatchObject({
      type: 'compound',
      operations: [
        { type: 'createElement', elementType: 'BusinessActor' },
        {
          type: 'addComponents',
          components: [
            {
              container: { kind: 'view', id: LAYERED },
              object: { eClass: 'DiagramModelArchimateObject', bounds: { x: -40, y: -40 } },
            },
          ],
        },
      ],
    });
  });

  it('moves with the arrows round the list, and adds the chosen entry into the group under the pointer', async () => {
    await openLayeredView();
    const sent = operationsRoute(done);
    const group = componentShowing('1337');
    // Inside the group of External Roles and Actors, beside Client.
    const popup = await quickAddAt({
      clientX: group.parentBounds.x + 10,
      clientY: group.parentBounds.y + 30,
    });
    const filter = within(popup).getByRole('textbox', { name: 'Filter' });
    const list = within(popup).getByRole('listbox');
    const chosen = () =>
      within(popup)
        .getAllByRole('option')
        .find((option) => option.getAttribute('aria-selected') === 'true')?.textContent;
    // Up from the filter is the last entry; up from the first is the filter again.
    fireEvent.keyDown(filter, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(list);
    expect(chosen()).toBe('Legend');
    fireEvent.keyDown(list, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(filter);
    fireEvent.change(filter, { target: { value: 'no' } });
    fireEvent.keyDown(filter, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(list);
    expect(chosen()).toBe(options(popup)[0]);
    const note = options(popup).indexOf('Note');
    for (let step = 0; step < note; step++) {
      fireEvent.keyDown(list, { key: 'ArrowDown' });
    }
    expect(chosen()).toBe('Note');
    fireEvent.keyDown(list, { key: 'Enter' });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toMatchObject({
      type: 'addComponents',
      components: [
        {
          container: { kind: 'component' },
          object: { eClass: 'DiagramModelNote', bounds: { x: 10, y: 30 } },
        },
      ],
    });
  });

  it('closes with Escape, and opens only with the pointer over the view', async () => {
    await openLayeredView();
    const popup = await quickAddAt({ clientX: -40, clientY: -40 });
    fireEvent.keyDown(within(popup).getByRole('textbox', { name: 'Filter' }), { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Quick Add New Element' })).toBeNull();
    // React's onPointerLeave comes from pointerout to an element outside.
    host().dispatchEvent(
      new PointerEvent('pointerout', { bubbles: true, pointerId: 1, relatedTarget: document.body }),
    );
    fireEvent.keyDown(host(), { key: 'A', shiftKey: true });
    expect(screen.queryByRole('dialog', { name: 'Quick Add New Element' })).toBeNull();
  });
});

describe('copying and pasting in a view', () => {
  const canvasHost = () => {
    const host = document.querySelector<HTMLElement>(`[data-view="${LAYERED}"]`);
    if (host === null) {
      throw new Error('No view');
    }
    return host;
  };
  const done = (body: OperationRequest): OperationResult => ({
    dryRun: false,
    changed: true,
    valid: true,
    violations: [],
    versions: [],
    inverse: body.operation,
    lastChange: { by: 'test', at: '2026-10-16T00:00:00.000Z', operation: body.operation.type },
  });
  /** The snapshot route, answering a copy of the component that shows Client. */
  const snapshotRoute = () => {
    const client = componentShowing('1337');
    const snapshot: CopySnapshot = {
      model: fixtures.MODEL_ID,
      viewClass: 'ArchimateDiagramModel',
      objects: [
        {
          eClass: 'DiagramModelArchimateObject',
          id: client.id,
          archimateElement: '1337',
          bounds: { eClass: 'Bounds', ...client.bounds },
        },
      ],
      connections: [],
      concepts: [],
      profiles: [],
    };
    const asked: unknown[] = [];
    server.use(
      http.post(`*/api/models/:modelId/views/${LAYERED}/snapshot`, async ({ request }) => {
        asked.push(await request.json());
        return HttpResponse.json(snapshot);
      }),
    );
    return { client, snapshot, asked };
  };

  afterEach(() => {
    clearCopy();
    window.localStorage.clear();
  });

  it('copies the selection with Ctrl+C, and pastes it with Ctrl+V as one Paste, 10 further on', async () => {
    await openLayeredView();
    const { client, snapshot, asked } = snapshotRoute();
    const sent = operationsRoute((body) => ({ ...done(body), pasted: ['pasted-client'] }));
    clickOn('Client');
    await waitFor(() => {
      expect(heading()).toBe('Client (Business Actor)');
    });
    fireEvent.keyDown(canvasHost(), { key: 'c', ctrlKey: true });
    await waitFor(() => {
      expect(heldCopy()?.snapshot).toEqual(snapshot);
    });
    expect(asked).toEqual([{ components: [client.id] }]);

    fireEvent.keyDown(canvasHost(), { key: 'v', ctrlKey: true });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]).toEqual({
      operation: { type: 'paste', view: LAYERED, snapshot, offset: { x: 10, y: 10 } },
    });
    expect(await screen.findByRole('button', { name: 'Undo Paste' })).toBeTruthy();
    expect(heldCopy()?.offset).toEqual({ x: 10, y: 10 });
  });

  it('cuts with Ctrl+X: a copy, then the selected object leaves the view as one Cut', async () => {
    await openLayeredView();
    const { client, snapshot } = snapshotRoute();
    const sent = operationsRoute(done);
    clickOn('Client');
    await waitFor(() => {
      expect(heading()).toBe('Client (Business Actor)');
    });
    fireEvent.keyDown(canvasHost(), { key: 'x', ctrlKey: true });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(heldCopy()?.snapshot).toEqual(snapshot);
    expect(sent[0]).toEqual({
      operation: {
        type: 'delete',
        targets: [
          {
            target: { kind: 'component', id: client.id },
            expected: fixtures.views[LAYERED]?.versions[client.id],
          },
        ],
      },
    });
    expect(await screen.findByRole('button', { name: 'Undo Cut' })).toBeTruthy();
  });

  it('copies after a move by the keys that still rests, so that the copy holds it', async () => {
    await openLayeredView();
    const { snapshot } = snapshotRoute();
    const log: string[] = [];
    server.use(
      http.post(`*/api/models/:modelId/views/${LAYERED}/snapshot`, () => {
        log.push('snapshot');
        return HttpResponse.json(snapshot);
      }),
    );
    operationsRoute((body) => {
      log.push(body.operation.type);
      return done(body);
    });
    clickOn('Client');
    await waitFor(() => {
      expect(heading()).toBe('Client (Business Actor)');
    });
    fireEvent.keyDown(canvasHost(), { key: 'ArrowRight' });
    fireEvent.keyDown(canvasHost(), { key: 'c', ctrlKey: true });
    await waitFor(() => {
      expect(log).toContain('snapshot');
    });
    // The move is made first, and the snapshot read after it.
    expect(log).toEqual(['setBounds', 'snapshot']);
  });

  /** The snapshot route, which answers a copy of Client only after `release`. */
  const heldSnapshotRoute = () => {
    const { snapshot } = snapshotRoute();
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const asked = { count: 0 };
    server.use(
      http.post(`*/api/models/:modelId/views/${LAYERED}/snapshot`, async () => {
        asked.count += 1;
        await held;
        return HttpResponse.json(snapshot);
      }),
    );
    return {
      asked,
      release: () => {
        release();
      },
    };
  };

  it('sends a cut before a drag made while its copy is read (#498)', async () => {
    await openLayeredView();
    const snapshot = heldSnapshotRoute();
    const sent = operationsRoute(done);
    try {
      clickOn('Client');
      await waitFor(() => {
        expect(heading()).toBe('Client (Business Actor)');
      });
      fireEvent.keyDown(canvasHost(), { key: 'x', ctrlKey: true });
      await waitFor(() => {
        expect(snapshot.asked.count).toBe(1);
      });
      dragFigure('Insurant', 40, 0);
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(sent).toEqual([]);
      snapshot.release();
      await waitFor(() => {
        expect(sent).toHaveLength(2);
      });
      expect(sent.map((each) => each.operation.type)).toEqual(['delete', 'setBounds']);
    } finally {
      snapshot.release();
    }
  });

  it('sends a paste right after a copy before a drag made while the copy is read (#498)', async () => {
    await openLayeredView();
    const snapshot = heldSnapshotRoute();
    const sent = operationsRoute((body) => ({ ...done(body), pasted: [] }));
    try {
      clickOn('Client');
      await waitFor(() => {
        expect(heading()).toBe('Client (Business Actor)');
      });
      fireEvent.keyDown(canvasHost(), { key: 'c', ctrlKey: true });
      await waitFor(() => {
        expect(snapshot.asked.count).toBe(1);
      });
      fireEvent.keyDown(canvasHost(), { key: 'v', ctrlKey: true });
      dragFigure('Insurant', 40, 0);
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(sent).toEqual([]);
      snapshot.release();
      await waitFor(() => {
        expect(sent).toHaveLength(2);
      });
      expect(sent.map((each) => each.operation.type)).toEqual(['paste', 'setBounds']);
    } finally {
      snapshot.release();
    }
  });

  it('asks Paste Special for a reference or a duplicate, and keeps the answer', async () => {
    await openLayeredView();
    snapshotRoute();
    const sent = operationsRoute((body) => ({ ...done(body), pasted: [] }));
    clickOn('Client');
    await waitFor(() => {
      expect(heading()).toBe('Client (Business Actor)');
    });
    fireEvent.keyDown(canvasHost(), { key: 'c', ctrlKey: true });
    await waitFor(() => {
      expect(heldCopy()).toBeDefined();
    });
    fireEvent.keyDown(canvasHost(), { key: 'V', ctrlKey: true, shiftKey: true });
    const dialog = await screen.findByRole('dialog', { name: 'Paste Special' });
    const reference = within(dialog).getByRole('radio', {
      name: 'Always paste a reference to copied element',
    });
    expect((reference as HTMLInputElement).checked).toBe(true);
    fireEvent.click(
      within(dialog).getByRole('radio', { name: 'Always paste a duplicate of copied element' }),
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Paste' }));
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toMatchObject({ type: 'paste', special: 'duplicate' });
    expect(window.localStorage.getItem('webarchi.pasteSpecial')).toBe('duplicate');
  });
});

describe('deleting in a view', () => {
  const canvasHost = () => {
    const host = document.querySelector<HTMLElement>(`[data-view="${LAYERED}"]`);
    if (host === null) {
      throw new Error('No view');
    }
    return host;
  };
  const done = (body: OperationRequest): OperationResult => ({
    dryRun: false,
    changed: true,
    valid: true,
    violations: [],
    versions: [],
    inverse: body.operation,
    lastChange: { by: 'test', at: '2026-10-14T00:00:00.000Z', operation: body.operation.type },
  });

  it('deletes the selection from the view with the Delete key, as one delete with the versions of the view', async () => {
    await openLayeredView();
    const client = componentShowing('1337');
    const sent = operationsRoute(done);
    clickOn('Client');
    await waitFor(() => {
      expect(heading()).toBe('Client (Business Actor)');
    });
    fireEvent.keyDown(canvasHost(), { key: 'Delete' });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]).toEqual({
      operation: {
        type: 'delete',
        targets: [
          {
            target: { kind: 'component', id: client.id },
            expected: fixtures.views[LAYERED]?.versions[client.id],
          },
        ],
      },
    });
    expect(await screen.findByRole('button', { name: 'Undo Delete from View' })).toBeTruthy();
  });

  it('moves the children to the container above before Delete from View (keep children)', async () => {
    await openLayeredView();
    // Customer Information Service (1226) is nested in the group External Business Services.
    const child = componentShowing('1226');
    const group = '4073';
    const sent = operationsRoute(done);
    const at = clickOn('External Business Services');
    await waitFor(() => {
      expect(heading()).toBe('External Business Services');
    });
    fireEvent.contextMenu(canvas() ?? canvasHost(), at);
    const menu = await screen.findByRole('menu', { name: 'View menu' });
    fireEvent.click(within(menu).getByRole('menuitem', { name: /^Delete from View \(keep/ }));
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    const operation = sent[0]?.operation as { type: string; operations: unknown[] };
    expect(operation.type).toBe('compound');
    expect(operation.operations).toHaveLength(2);
    expect(operation.operations[0]).toMatchObject({
      type: 'reparentComponents',
      moves: expect.arrayContaining([
        {
          target: { kind: 'component', id: child.id },
          expected: fixtures.views[LAYERED]?.versions[child.id],
          container: { kind: 'view', id: LAYERED },
          bounds: {
            x: child.bounds.x + child.parentBounds.x,
            y: child.bounds.y + child.parentBounds.y,
            width: child.bounds.width,
            height: child.bounds.height,
          },
        },
      ]) as unknown,
    });
    expect(operation.operations[1]).toEqual({
      type: 'delete',
      targets: [
        {
          target: { kind: 'component', id: group },
          expected: fixtures.views[LAYERED]?.versions[group],
        },
      ],
    });
    expect(
      await screen.findByRole('button', { name: 'Undo Delete from View (keep children)' }),
    ).toBeTruthy();
  });

  it('asks with the impact of the dry run before Delete from Model, and deletes the concept', async () => {
    await openLayeredView();
    const sent = operationsRoute((body) =>
      body.dryRun === true ? recorded.deleteDryRun : { ...recorded.deleteDryRun, dryRun: false },
    );
    server.use(
      http.get('*/api/models/:modelId/versions', ({ request }) => {
        const ids = new URL(request.url).searchParams.getAll('ids');
        return HttpResponse.json({
          items: ids.map((id) => ({ target: { kind: 'concept', id }, version: `v-${id}` })),
          missing: [],
        });
      }),
    );
    clickOn('Client');
    await waitFor(() => {
      expect(heading()).toBe('Client (Business Actor)');
    });
    fireEvent.keyDown(canvasHost(), { key: 'Delete', shiftKey: true });
    const dialog = await screen.findByRole('dialog', { name: 'Delete' });
    expect(dialog.textContent).toContain(
      'Are you sure you want to delete the selected element(s)?',
    );
    expect(dialog.textContent).toContain('Elements and relationships (2)');
    expect(sent).toEqual([
      {
        operation: {
          type: 'delete',
          targets: [{ target: { kind: 'concept', id: '1337' }, expected: 'v-1337' }],
        },
        dryRun: true,
      },
    ]);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Yes' }));
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    expect(sent[1]).toEqual({ operation: sent[0]?.operation });
    expect(await screen.findByRole('button', { name: 'Undo Delete from Model' })).toBeTruthy();
  });
});

// A reconnect asks its dry run which other views it changes before it runs (#449): the dry run
// is moved on over the user's own edits as the edit is, so that only another user's change meets it.
describe('reconnecting in a view', () => {
  // The serving relationship from Claim Registration Service to Insurant, from (140.5, 216.5) to
  // (240.5, 103.5); Client (in its group at 20, 20) is a figure of a business actor beside it.
  const CONNECTION = '4150';
  const pointer = (type: string, x: number, y: number) => {
    canvas()?.dispatchEvent(
      new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, clientX: x, clientY: y }),
    );
  };
  const drag = (from: { x: number; y: number }, to: { x: number; y: number }) => {
    pointer('pointerdown', from.x, from.y);
    pointer('pointermove', (from.x + to.x) / 2, (from.y + to.y) / 2);
    pointer('pointermove', to.x, to.y);
    pointer('pointerup', to.x, to.y);
  };
  /** The points of the connection's line as the view draws it. */
  const pointsOf = (id: string) =>
    (
      layer(1)
        .find((node) => node.getAttribute('data-id') === id)
        ?.querySelector('polyline')
        ?.getAttribute('points') ?? ''
    )
      .split(' ')
      .map((pair) => {
        const [x, y] = pair.split(',').map(Number);
        return { x: x ?? 0, y: y ?? 0 };
      });
  /** The versions that an operation expects of the component, wherever it names them. */
  const expectedOf = (operation: unknown, id: string): string[] => {
    if (Array.isArray(operation)) {
      return operation.flatMap((each) => expectedOf(each, id));
    }
    if (operation === null || typeof operation !== 'object') {
      return [];
    }
    const record = operation as Record<string, unknown>;
    const target = record.target as { kind?: string; id?: string } | undefined;
    const own =
      target?.kind === 'component' && target.id === id && typeof record.expected === 'string'
        ? [record.expected]
        : [];
    return [...own, ...Object.values(record).flatMap((value) => expectedOf(value, id))];
  };
  /**
   * The app-api over the connection's versions: an operation that expects another version than
   * the stored one is refused as a conflict, and an edit stores a new one.
   */
  function versionedRoute(start: string, answerHeld?: Promise<void>) {
    const stored = { version: start };
    const sent: OperationRequest[] = [];
    let serial = 0;
    server.use(
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        const body = (await request.json()) as OperationRequest;
        sent.push(body);
        const expected = expectedOf(body.operation, CONNECTION);
        if (expected.some((version) => version !== stored.version)) {
          return HttpResponse.json(
            {
              ...recorded.conflictError,
              message: `component ${CONNECTION} has changed since it was read`,
              conflicts: [
                {
                  target: { kind: 'component', id: CONNECTION },
                  expected: expected[0],
                  version: stored.version,
                },
              ],
            },
            { status: 409 },
          );
        }
        if (body.dryRun !== true && expected.length > 0) {
          serial += 1;
          stored.version = `own-${String(serial)}`;
        }
        // The answer of an own edit may come after the next gesture.
        if (body.dryRun !== true && answerHeld !== undefined) {
          await answerHeld;
        }
        const result: OperationResult = {
          dryRun: body.dryRun === true,
          changed: true,
          valid: true,
          violations: [],
          versions:
            expected.length === 0
              ? []
              : [{ target: { kind: 'component', id: CONNECTION }, version: stored.version }],
          inverse: body.operation,
          affectedViews: [],
          lastChange: {
            by: 'test',
            at: '2026-12-09T00:00:00.000Z',
            operation: body.operation.type,
          },
        };
        return HttpResponse.json(result);
      }),
    );
    return { sent, stored };
  }
  const read = fixtures.views[LAYERED]?.versions[CONNECTION] ?? '';
  const notices = () => screen.queryAllByRole('alert').map((each) => each.textContent);
  /** Selects the connection, and drags its middle away: a bendpoint, the user's own edit. */
  const bendTheConnection = () => {
    const [source, target] = pointsOf(CONNECTION);
    const middle = {
      x: ((source?.x ?? 0) + (target?.x ?? 0)) / 2,
      y: ((source?.y ?? 0) + (target?.y ?? 0)) / 2,
    };
    pointer('pointerdown', middle.x, middle.y);
    pointer('pointerup', middle.x, middle.y);
    drag(middle, { x: middle.x - 40, y: middle.y });
  };
  /** Drags the target end of the connection, where the view draws it now, onto Client. */
  const reconnectToClient = () => {
    const end = pointsOf(CONNECTION).at(-1);
    if (end === undefined) {
      throw new Error('The connection is not drawn');
    }
    drag(end, { x: 440, y: 90 });
  };

  it('runs the dry run and the edit right after an own edit of the connection, before the read', async () => {
    await openLayeredView();
    let answer: () => void = () => undefined;
    const { sent } = versionedRoute(
      read,
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    bendTheConnection();
    await waitFor(() => {
      expect(sent.map((each) => each.operation.type)).toContain('setBendpoints');
    });
    // At once, before the bendpoint is answered and before the view is read again: the dry run
    // waits for the answer.
    reconnectToClient();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(sent.map((each) => each.operation.type)).toEqual(['setBendpoints']);
    answer();
    await waitFor(() => {
      expect(sent.filter((each) => each.operation.type === 'reconnect')).toHaveLength(2);
    });
    const [dryRun, edit] = sent.filter((each) => each.operation.type === 'reconnect');
    expect(dryRun?.dryRun).toBe(true);
    expect(edit?.dryRun).toBeUndefined();
    // Both expect the version after the own bendpoint, as the view still shows the one read.
    expect(expectedOf(dryRun?.operation, CONNECTION)).toEqual(['own-1']);
    expect(expectedOf(edit?.operation, CONNECTION)).toEqual(['own-1']);
    expect(edit?.operation).toMatchObject({ end: 'target', component: '4071' });
    expect(
      await screen.findByRole('button', { name: 'Undo Change Target Connection' }),
    ).toBeTruthy();
    expect(notices().filter((text) => text.includes('was not done'))).toEqual([]);
  });

  it("still meets another user's change of the connection: no edit, and the conflict shows", async () => {
    await openLayeredView();
    const { sent, stored } = versionedRoute(read);
    // Someone else changed the connection since the view was read.
    stored.version = 'someone-else';
    clickOn('Client');
    const [source, target] = pointsOf(CONNECTION);
    const middle = {
      x: ((source?.x ?? 0) + (target?.x ?? 0)) / 2,
      y: ((source?.y ?? 0) + (target?.y ?? 0)) / 2,
    };
    pointer('pointerdown', middle.x, middle.y);
    pointer('pointerup', middle.x, middle.y);
    reconnectToClient();
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.dryRun).toBe(true);
    expect(expectedOf(sent[0]?.operation, CONNECTION)).toEqual([read]);
    await waitFor(() => {
      expect(notices()).toContainEqual(
        expect.stringContaining(
          'Change Target Connection was not done: what it changes was changed since it was read',
        ),
      );
    });
    expect(sent).toHaveLength(1);
  });

  it('reads the model and the view again when its dry run meets a conflict, as its notice says (#455)', async () => {
    await openLayeredView();
    const { sent, stored } = versionedRoute(read);
    stored.version = 'someone-else';
    const reads = countReads();
    const [source, target] = pointsOf(CONNECTION);
    const middle = {
      x: ((source?.x ?? 0) + (target?.x ?? 0)) / 2,
      y: ((source?.y ?? 0) + (target?.y ?? 0)) / 2,
    };
    pointer('pointerdown', middle.x, middle.y);
    pointer('pointerup', middle.x, middle.y);
    reconnectToClient();
    await waitFor(() => {
      expect(notices()).toContainEqual(
        expect.stringContaining(
          'Change Target Connection was not done: what it changes was changed since it was read, ' +
            'perhaps by someone else. The model has been read again.',
        ),
      );
    });
    expect(sent.map((each) => each.dryRun)).toEqual([true]);
    await waitFor(() => {
      expect(reads.model).toBeGreaterThan(0);
    });
    await waitFor(() => {
      expect(reads.view).toBeGreaterThan(0);
    });
  });

  it('runs the dry run and the edit right after an own format change of the connection, before the read', async () => {
    await openLayeredView();
    let answer: () => void = () => undefined;
    const { sent } = versionedRoute(
      read,
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    // The serving relationship's details, for the properties of its connection, on those of
    // another relationship of Insurant.
    const assignment = fixtures.concepts['1381'];
    server.use(
      http.get('*/api/models/:modelId/concepts/1438', () =>
        HttpResponse.json({
          ...assignment,
          id: '1438',
          type: 'ServingRelationship',
          label: 'Serving relation',
          version: 'v-1438',
          source: {
            id: '1202',
            kind: 'element',
            type: 'BusinessService',
            name: 'Claim Registration Service',
            label: 'Claim Registration Service',
          },
        }),
      ),
    );
    // Selects the connection, and changes its line width in its Appearance tab.
    const [source, target] = pointsOf(CONNECTION);
    const middle = {
      x: ((source?.x ?? 0) + (target?.x ?? 0)) / 2,
      y: ((source?.y ?? 0) + (target?.y ?? 0)) / 2,
    };
    pointer('pointerdown', middle.x, middle.y);
    pointer('pointerup', middle.x, middle.y);
    // The panel shows the connection once its relationship is read.
    await waitFor(() => {
      expect(heading()).toBe('Serving relation (Claim Registration Service - Insurant)');
    });
    openPropertyTab('appearance');
    fireEvent.change(await screen.findByRole('combobox', { name: 'Line Width' }), {
      target: { value: '3' },
    });
    await waitFor(() => {
      expect(sent.map((each) => each.operation.type)).toEqual(['setFormat']);
    });
    // At once, before the format is answered and before the view is read again.
    reconnectToClient();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(sent.map((each) => each.operation.type)).toEqual(['setFormat']);
    answer();
    await waitFor(() => {
      expect(sent.filter((each) => each.operation.type === 'reconnect')).toHaveLength(2);
    });
    const [dryRun, edit] = sent.filter((each) => each.operation.type === 'reconnect');
    expect(dryRun?.dryRun).toBe(true);
    expect(expectedOf(dryRun?.operation, CONNECTION)).toEqual(['own-1']);
    expect(expectedOf(edit?.operation, CONNECTION)).toEqual(['own-1']);
    expect(
      await screen.findByRole('button', { name: 'Undo Change Target Connection' }),
    ).toBeTruthy();
    expect(notices().filter((text) => text.includes('was not done'))).toEqual([]);
  });

  it('drops a reconnect behind a refused own edit: no dry run, and no question (review fix)', async () => {
    await openLayeredView();
    let refuse: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      refuse = resolve;
    });
    const sent: OperationRequest[] = [];
    server.use(
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        const body = (await request.json()) as OperationRequest;
        sent.push(body);
        if (body.operation.type === 'setBendpoints') {
          // Refused once the reconnect after it waits in the view's order.
          await held;
          return HttpResponse.json(
            {
              ...recorded.conflictError,
              message: `component ${CONNECTION} has changed since it was read`,
            },
            { status: 409 },
          );
        }
        // A dry run that names another view would ask Archi's question.
        const result: OperationResult = {
          dryRun: body.dryRun === true,
          changed: true,
          valid: true,
          violations: [],
          versions: [],
          inverse: body.operation,
          affectedViews: ['another-view'],
          lastChange: {
            by: 'test',
            at: '2026-12-09T00:00:00.000Z',
            operation: body.operation.type,
          },
        };
        return HttpResponse.json(result);
      }),
    );
    bendTheConnection();
    await waitFor(() => {
      expect(sent.map((each) => each.operation.type)).toEqual(['setBendpoints']);
    });
    reconnectToClient();
    await new Promise((resolve) => setTimeout(resolve, 100));
    refuse();
    await waitFor(() => {
      expect(notices()).toContainEqual(
        expect.stringContaining('The edit of this view after it was not done either.'),
      );
    });
    await new Promise((resolve) => setTimeout(resolve, 200));
    // Nothing after the refusal: no dry run of the dropped reconnect, and no question for it.
    expect(sent.map((each) => each.operation.type)).toEqual(['setBendpoints']);
    expect(screen.queryByRole('dialog', { name: 'Reconnect' })).toBeNull();
  });

  it("takes its place in the view's order at once: a gesture after it is sent after it", async () => {
    await openLayeredView();
    let answer: () => void = () => undefined;
    const { sent } = versionedRoute(
      read,
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    bendTheConnection();
    await waitFor(() => {
      expect(sent.map((each) => each.operation.type)).toEqual(['setBendpoints']);
    });
    // While the bendpoint is not answered: the reconnect, and then Delete from View of the
    // connection, which waits for the reconnect as the user made them in this order.
    reconnectToClient();
    await new Promise((resolve) => setTimeout(resolve, 50));
    const host = document.querySelector<HTMLElement>(`[data-view="${LAYERED}"]`);
    if (host === null) {
      throw new Error('No view');
    }
    fireEvent.keyDown(host, { key: 'Delete' });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(sent.map((each) => each.operation.type)).toEqual(['setBendpoints']);
    answer();
    await waitFor(() => {
      expect(sent).toHaveLength(4);
    });
    expect(sent.map((each) => [each.operation.type, each.dryRun === true])).toEqual([
      ['setBendpoints', false],
      ['reconnect', true],
      ['reconnect', false],
      ['delete', false],
    ]);
  });
});

// A connection drawn, or the Magic Connector's, reads relationships and may ask the user before its
// edit takes its place in the view's order: a refusal of an edit of the view meanwhile drops it as
// it drops the edits that wait, and closes its question (#457).
describe('a refusal while the question of a connection drawn is open (#457)', () => {
  // The serving relationship from Claim Registration Service to Insurant; Client (1337, in its
  // group at 20, 20) and Archisurance (275, in its group at 20, 330).
  const CONNECTION = '4150';
  const palette = () => screen.getByRole('complementary', { name: 'Palette' });
  const pointer = (type: string, x: number, y: number) => {
    canvas()?.dispatchEvent(
      new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, clientX: x, clientY: y }),
    );
  };
  const click = (x: number, y: number) => {
    pointer('pointerdown', x, y);
    pointer('pointerup', x, y);
  };
  /** Selects the connection, and drags its middle away: a bendpoint, the user's own edit. */
  const bendTheConnection = () => {
    const points = (
      layer(1)
        .find((node) => node.getAttribute('data-id') === CONNECTION)
        ?.querySelector('polyline')
        ?.getAttribute('points') ?? ''
    )
      .split(' ')
      .map((pair) => pair.split(',').map(Number));
    const [source, target] = points;
    const middle = {
      x: ((source?.[0] ?? 0) + (target?.[0] ?? 0)) / 2,
      y: ((source?.[1] ?? 0) + (target?.[1] ?? 0)) / 2,
    };
    click(middle.x, middle.y);
    pointer('pointerdown', middle.x, middle.y);
    pointer('pointermove', middle.x - 20, middle.y);
    pointer('pointermove', middle.x - 40, middle.y);
    pointer('pointerup', middle.x - 40, middle.y);
  };
  const notices = () => screen.queryAllByRole('alert').map((each) => each.textContent);
  /**
   * The app-api that holds the bendpoint until `refuse`, and then refuses it as a conflict; the
   * operations sent, and the reads of the view.
   */
  function heldBendpoint() {
    let refuse: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      refuse = resolve;
    });
    const sent: OperationRequest[] = [];
    server.use(
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        const body = (await request.json()) as OperationRequest;
        sent.push(body);
        if (body.operation.type === 'setBendpoints') {
          await held;
          return HttpResponse.json(
            {
              ...recorded.conflictError,
              message: `component ${CONNECTION} has changed since it was read`,
            },
            { status: 409 },
          );
        }
        const result: OperationResult = {
          dryRun: body.dryRun === true,
          changed: true,
          valid: true,
          violations: [],
          versions: [],
          inverse: body.operation,
        };
        return HttpResponse.json(result);
      }),
    );
    const reads = { count: 0 };
    const count = ({ request }: { request: Request }) => {
      if (request.method === 'GET' && new URL(request.url).pathname.endsWith(`/views/${LAYERED}`)) {
        reads.count += 1;
      }
    };
    server.events.on('request:start', count);
    return {
      sent,
      reads,
      refuse: () => {
        refuse();
      },
      done: () => {
        server.events.removeListener('request:start', count);
      },
    };
  }
  /** Says that the gesture was dropped: nothing sent after the refusal, one message, a read. */
  async function droppedAfterRefusal(held: ReturnType<typeof heldBendpoint>, readsBefore: number) {
    await waitFor(() => {
      expect(notices()).toContainEqual(
        expect.stringContaining('The edit of this view after it was not done either.'),
      );
    });
    // The view is read again: no guard of the gesture holds the reads.
    await waitFor(() => {
      expect(held.reads.count).toBeGreaterThan(readsBefore);
    });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(held.sent.map((each) => each.operation.type)).toEqual(['setBendpoints']);
    // The gesture's place was dropped with the refusal: it holds back no later edit (#498).
    dragFigure('Insurant', 40, 0);
    await waitFor(() => {
      expect(held.sent.map((each) => each.operation.type)).toEqual(['setBendpoints', 'setBounds']);
    });
  }

  it("closes Archi's New Connection question, and writes nothing", async () => {
    await openLayeredView();
    const held = heldBendpoint();
    try {
      // An association exists already between Client and Archisurance: Archi's question asks.
      server.use(
        http.get('*/api/models/:modelId/concepts/:conceptId/relations', ({ params }) =>
          HttpResponse.json({
            items:
              params.conceptId === '1337'
                ? [
                    {
                      relationship: {
                        id: 'existing-association',
                        kind: 'relationship',
                        type: 'AssociationRelationship',
                        name: '',
                        label: 'Association relation',
                        text: 'Association relation (Client - ArchiSurance)',
                        usedInViews: false,
                      },
                      source: {
                        id: '1337',
                        kind: 'element',
                        type: 'BusinessActor',
                        name: 'Client',
                        label: 'Client',
                      },
                      target: {
                        id: '275',
                        kind: 'element',
                        type: 'BusinessActor',
                        name: 'ArchiSurance',
                        label: 'ArchiSurance',
                      },
                      direction: 'outgoing',
                    },
                  ]
                : [],
          }),
        ),
      );
      bendTheConnection();
      await waitFor(() => {
        expect(held.sent.map((each) => each.operation.type)).toEqual(['setBendpoints']);
      });
      // While the bendpoint is not answered: an association from Client to Archisurance.
      fireEvent.click(within(palette()).getByRole('button', { name: 'Association relation' }));
      click(435, 83);
      click(659, 413);
      expect(await screen.findByRole('dialog', { name: 'New Connection' })).toBeTruthy();
      const readsBefore = held.reads.count;
      held.refuse();
      await waitFor(() => {
        expect(screen.queryByRole('dialog', { name: 'New Connection' })).toBeNull();
      });
      await droppedAfterRefusal(held, readsBefore);
    } finally {
      held.done();
    }
  });

  it("closes the Magic Connector's menu, and makes nothing", async () => {
    await openLayeredView();
    const held = heldBendpoint();
    try {
      server.use(
        http.get('*/api/models/:modelId/concepts/:conceptId/relations', () =>
          HttpResponse.json({ items: [] }),
        ),
      );
      bendTheConnection();
      await waitFor(() => {
        expect(held.sent.map((each) => each.operation.type)).toEqual(['setBendpoints']);
      });
      fireEvent.click(within(palette()).getByRole('button', { name: 'Magic Connector' }));
      click(435, 83);
      click(659, 413);
      expect(await screen.findByRole('menu', { name: 'Magic Connector' })).toBeTruthy();
      const readsBefore = held.reads.count;
      held.refuse();
      await waitFor(() => {
        expect(screen.queryByRole('menu', { name: 'Magic Connector' })).toBeNull();
      });
      expect(magicQuestions).toEqual([{ settled: true, choice: undefined }]);
      await droppedAfterRefusal(held, readsBefore);
    } finally {
      held.done();
    }
  });
});

// A connection drawn, or the Magic Connector's, reads relationships and may ask before its edit is
// known; it holds its place in the view's order from the moment it is drawn, so a gesture made
// while it reads is sent after it (#498). So do a cut and a paste, which wait for a copy's read.
describe('a gesture while a connection drawn reads its relationships (#498)', () => {
  const palette = () => screen.getByRole('complementary', { name: 'Palette' });
  const pointer = (type: string, x: number, y: number) => {
    canvas()?.dispatchEvent(
      new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, clientX: x, clientY: y }),
    );
  };
  const click = (x: number, y: number) => {
    pointer('pointerdown', x, y);
    pointer('pointerup', x, y);
  };
  const notices = () => screen.queryAllByRole('alert').map((each) => each.textContent);
  /**
   * The app-api whose relations of a concept are answered, with none, only after
   * `releaseRelations`, and that answers each operation, or refuses those that `refuse` names as a
   * conflict; the operations sent.
   */
  function heldRelations(refuse: (body: OperationRequest) => boolean = () => false) {
    let releaseRelations: () => void = () => undefined;
    const relationsHeld = new Promise<void>((resolve) => {
      releaseRelations = resolve;
    });
    const relationsAsked = { count: 0 };
    const sent: OperationRequest[] = [];
    server.use(
      http.get('*/api/models/:modelId/concepts/:conceptId/relations', async () => {
        relationsAsked.count += 1;
        await relationsHeld;
        return HttpResponse.json({ items: [] });
      }),
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        const body = (await request.json()) as OperationRequest;
        sent.push(body);
        if (refuse(body)) {
          return HttpResponse.json(
            { ...recorded.conflictError, message: 'the view has changed since it was read' },
            { status: 409 },
          );
        }
        const result: OperationResult = {
          dryRun: body.dryRun === true,
          changed: true,
          valid: true,
          violations: [],
          versions: [],
          inverse: body.operation,
        };
        return HttpResponse.json(result);
      }),
    );
    return {
      sent,
      relationsAsked,
      releaseRelations: () => {
        releaseRelations();
      },
    };
  }
  /** Draws a connection of the palette's tool from Client to Archisurance, and drags Insurant. */
  async function drawnThenDragged(tool: string, held: ReturnType<typeof heldRelations>) {
    fireEvent.click(within(palette()).getByRole('button', { name: tool }));
    click(435, 83);
    click(659, 413);
    await waitFor(() => {
      expect(held.relationsAsked.count).toBeGreaterThan(0);
    });
    // The tool was put away when the connection ended: the drag is the selection tool's once the
    // palette shows it (#521). The relationships may be asked for before that.
    await waitFor(() => {
      expect(
        within(palette()).getByRole('button', { name: 'Select' }).getAttribute('aria-pressed'),
      ).toBe('true');
    });
    // While the relationships are read: a drag of another figure.
    dragFigure('Insurant', 40, 0);
    await new Promise((resolve) => setTimeout(resolve, 50));
    // The drag waits behind the connection, which has not handed its edit over yet.
    expect(held.sent).toEqual([]);
    held.releaseRelations();
  }

  it('moves a figure dragged at once when the palette shows the tool put away after a connection (#521)', async () => {
    await openLayeredView();
    const held = heldRelations();
    const select = within(palette()).getByRole('button', { name: 'Select' });
    const transformOf = (text: string) =>
      layer(0)
        .find((node) => node.textContent === text)
        ?.getAttribute('transform');
    const before = transformOf('Insurant');
    let afterDrag: string | null | undefined;
    // The drag comes in the first moment that the palette shows the selection tool again, before
    // any effect after that commit: what the palette shows, the engine does.
    const observer = new MutationObserver(() => {
      if (select.getAttribute('aria-pressed') === 'true' && afterDrag === undefined) {
        dragFigure('Insurant', 40, 0);
        afterDrag = transformOf('Insurant');
      }
    });
    observer.observe(select, { attributes: true, attributeFilter: ['aria-pressed'] });
    try {
      fireEvent.click(within(palette()).getByRole('button', { name: 'Association relation' }));
      click(435, 83);
      click(659, 413);
      await waitFor(() => {
        expect(afterDrag).toBeDefined();
      });
      expect(afterDrag).not.toBe(before);
      held.releaseRelations();
      await waitFor(() => {
        expect(held.sent.map((each) => each.operation.type)).toEqual(['compound', 'setBounds']);
      });
    } finally {
      observer.disconnect();
      held.releaseRelations();
    }
  });

  it('sends the connection before a drag made while it reads', async () => {
    await openLayeredView();
    const held = heldRelations();
    try {
      await drawnThenDragged('Association relation', held);
      await waitFor(() => {
        expect(held.sent).toHaveLength(2);
      });
      expect(held.sent.map((each) => each.operation.type)).toEqual(['compound', 'setBounds']);
    } finally {
      held.releaseRelations();
    }
  });

  it("sends the Magic Connector's choice before a drag made while it reads", async () => {
    await openLayeredView();
    const held = heldRelations();
    try {
      await drawnThenDragged('Magic Connector', held);
      const menu = await screen.findByRole('menu', { name: 'Magic Connector' });
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(held.sent).toEqual([]);
      const [first] = within(menu).getAllByRole('menuitem');
      if (first === undefined) {
        throw new Error('No choice in the menu');
      }
      fireEvent.click(first);
      await waitFor(() => {
        expect(held.sent).toHaveLength(2);
      });
      expect(held.sent.map((each) => each.operation.type)).toEqual(['compound', 'setBounds']);
    } finally {
      held.releaseRelations();
    }
  });

  it("sends a drag made while it reads when the Magic Connector's menu is closed by Escape", async () => {
    await openLayeredView();
    const held = heldRelations();
    try {
      await drawnThenDragged('Magic Connector', held);
      const menu = await screen.findByRole('menu', { name: 'Magic Connector' });
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(held.sent).toEqual([]);
      fireEvent.keyDown(menu, { key: 'Escape' });
      // The gesture gave its place up without an edit: the drag behind it goes on.
      await waitFor(() => {
        expect(held.sent.map((each) => each.operation.type)).toEqual(['setBounds']);
      });
    } finally {
      held.releaseRelations();
    }
  });

  it('drops a drag made while it reads when the connection is refused', async () => {
    await openLayeredView();
    const held = heldRelations((body) => body.operation.type === 'compound');
    try {
      await drawnThenDragged('Association relation', held);
      await waitFor(() => {
        expect(notices()).toContainEqual(
          expect.stringContaining('The edit of this view after it was not done either.'),
        );
      });
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(held.sent.map((each) => each.operation.type)).toEqual(['compound']);
    } finally {
      held.releaseRelations();
    }
  });
});

describe('order and position in a view', () => {
  const canvasHost = () => {
    const host = document.querySelector<HTMLElement>(`[data-view="${LAYERED}"]`);
    if (host === null) {
      throw new Error('No view');
    }
    return host;
  };
  const done = (body: OperationRequest): OperationResult => ({
    dryRun: false,
    changed: true,
    valid: true,
    violations: [],
    versions: [],
    inverse: body.operation,
    lastChange: { by: 'test', at: '2026-10-14T00:00:00.000Z', operation: body.operation.type },
  });
  /** The children of the group External Roles and Actors (4065), in the stored order. */
  const siblingsOfClient = () => {
    const view = fixtures.views[LAYERED]?.view as { children?: Record<string, unknown>[] };
    const group = view.children?.find((child) => child.id === '4065') as
      { children: { id: string }[] } | undefined;
    if (group === undefined) {
      throw new Error('No group 4065');
    }
    return group.children.map((child) => child.id);
  };
  /** Opens a submenu of the view's menu for the selection at a point. */
  const openSubmenu = async (at: { clientX: number; clientY: number }, name: RegExp) => {
    fireEvent.contextMenu(canvas() ?? canvasHost(), at);
    const menu = await screen.findByRole('menu', { name: 'View menu' });
    fireEvent.click(within(menu).getByRole('menuitem', { name }));
    return screen.findByRole('menu', { name: name.source.replace(/\W/g, '') });
  };

  it('sends an object to the back from Order ▸, as the places of every child of its container', async () => {
    await openLayeredView();
    const client = componentShowing('1337');
    const siblings = siblingsOfClient();
    expect(siblings.at(-1)).toBe(client.id);
    const sent = operationsRoute(done);
    const at = clickOn('Client');
    await waitFor(() => {
      expect(heading()).toBe('Client (Business Actor)');
    });
    const order = await openSubmenu(at, /^Order/);
    // Client is the last child: nothing to bring forward.
    expect(
      within(order).getByRole('menuitem', { name: 'Bring to Front' }).getAttribute('aria-disabled'),
    ).toBe('true');
    fireEvent.click(within(order).getByRole('menuitem', { name: 'Send to Back' }));
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toEqual({
      type: 'reorderComponents',
      changes: [client.id, ...siblings.slice(0, -1)].map((id, position) => ({
        target: { kind: 'component', id },
        expected: fixtures.views[LAYERED]?.versions[id],
        position,
      })),
    });
    expect(await screen.findByRole('button', { name: 'Undo Send to Back' })).toBeTruthy();
  });

  it('aligns the selection with the primary selection from Position ▸, as one Move/Resize of the others', async () => {
    await openLayeredView();
    // Handle Claim (556) lies in another group than Client: the new x is relative to its own.
    const handleClaim = componentShowing('556');
    const client = componentShowing('1337');
    const sent = operationsRoute(done);
    clickOn('Handle Claim');
    await waitFor(() => {
      expect(heading()).toBe('Handle Claim (Business Process)');
    });
    const at = clickOn('Client', { ctrlKey: true });
    await waitFor(() => {
      expect(heading()).toBe('(Multiple Selection)');
    });
    const position = await openSubmenu(at, /^Position/);
    fireEvent.click(within(position).getByRole('menuitem', { name: 'Align Left' }));
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toEqual({
      type: 'setBounds',
      changes: [
        {
          target: { kind: 'component', id: handleClaim.id },
          expected: fixtures.views[LAYERED]?.versions[handleClaim.id],
          bounds: {
            x: client.bounds.x + client.parentBounds.x - handleClaim.parentBounds.x,
            y: handleClaim.bounds.y,
            width: handleClaim.bounds.width,
            height: handleClaim.bounds.height,
          },
        },
      ],
    });
    expect(await screen.findByRole('button', { name: 'Undo Align Left' })).toBeTruthy();
  });

  it('sets the default size of the figure with Ctrl+/', async () => {
    await openLayeredView();
    const client = componentShowing('1337');
    expect([client.bounds.width, client.bounds.height]).toEqual([90, 40]);
    const sent = operationsRoute(done);
    clickOn('Client');
    await waitFor(() => {
      expect(heading()).toBe('Client (Business Actor)');
    });
    fireEvent.keyDown(canvasHost(), { key: '/', ctrlKey: true });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toEqual({
      type: 'setBounds',
      changes: [
        {
          target: { kind: 'component', id: client.id },
          expected: fixtures.views[LAYERED]?.versions[client.id],
          bounds: { x: client.bounds.x, y: client.bounds.y, width: 120, height: 55 },
        },
      ],
    });
    expect(await screen.findByRole('button', { name: 'Undo Default Size' })).toBeTruthy();
  });
});

describe('direct editing in a view', () => {
  const canvasHost = () => {
    const host = document.querySelector<HTMLElement>(`[data-view="${LAYERED}"]`);
    if (host === null) {
      throw new Error('No view');
    }
    return host;
  };
  const done = (body: OperationRequest): OperationResult => ({
    dryRun: false,
    changed: true,
    valid: true,
    violations: [],
    versions: [],
    inverse: body.operation,
    lastChange: { by: 'test', at: '2026-10-14T00:00:00.000Z', operation: body.operation.type },
  });
  const versionsRoute = () => {
    server.use(
      http.get('*/api/models/:modelId/versions', ({ request }) => {
        const ids = new URL(request.url).searchParams.getAll('ids');
        return HttpResponse.json({
          items: ids.map((id) => ({ target: { kind: 'concept', id }, version: `v-${id}` })),
          missing: [],
        });
      }),
    );
  };
  /** Clicks on the label of a figure: its first text node, drawn at the figure's place. */
  const clickLabel = (text: string) => {
    const figure = layer(0).find((node) => node.textContent === text);
    const match = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(figure?.getAttribute('transform') ?? '');
    const label = figure?.querySelector('text');
    if (match === null || label === null || label === undefined) {
      throw new Error(`No label of ${text}`);
    }
    const at = {
      clientX: Number(match[1]) + Number(label.getAttribute('x') ?? 0),
      clientY: Number(match[2]) + Number(label.getAttribute('y') ?? 0) - 3,
    };
    for (const type of ['pointerdown', 'pointerup']) {
      canvas()?.dispatchEvent(
        new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, ...at }),
      );
    }
    return at;
  };
  // The editor sits beside the canvas, outside the parts of the page that the queries reach.
  const noEditor = () =>
    document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Label"]');
  const editor = () => {
    const found = noEditor();
    if (found === null) {
      throw new Error('No label editor');
    }
    return found;
  };

  it("edits the name of an element's concept with a click on the label of the selected object, as a rename", async () => {
    await openLayeredView();
    versionsRoute();
    const sent = operationsRoute(done);
    clickOn('Client');
    await waitFor(() => {
      expect(heading()).toBe('Client (Business Actor)');
    });
    expect(noEditor()).toBeNull();
    clickLabel('Client');
    // The engine's events are not React's: the editor appears with the next render.
    await waitFor(() => {
      expect(noEditor()).not.toBeNull();
    });
    expect(editor()).toHaveProperty('value', 'Client');
    fireEvent.change(editor(), { target: { value: 'Client Desk' } });
    fireEvent.keyDown(editor(), { key: 'Enter' });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toEqual({
      type: 'rename',
      target: { kind: 'concept', id: '1337' },
      name: 'Client Desk',
      expected: fixtures.concepts['1337']?.version,
    });
    expect(noEditor()).toBeNull();
    expect(await screen.findByRole('button', { name: 'Undo Rename' })).toBeTruthy();
  });

  it('asks the dry run of Delete from Model after an own rename of the concept, with the version after it (#449)', async () => {
    await openLayeredView();
    const read = fixtures.concepts['1337']?.version ?? '';
    server.use(
      http.get('*/api/models/:modelId/versions', ({ request }) => {
        const ids = new URL(request.url).searchParams.getAll('ids');
        return HttpResponse.json({
          items: ids.map((id) => ({ target: { kind: 'concept', id }, version: read })),
          missing: [],
        });
      }),
    );
    let answer: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    const sent: OperationRequest[] = [];
    server.use(
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        const body = (await request.json()) as OperationRequest;
        sent.push(body);
        if (body.operation.type === 'rename') {
          // The rename is answered after the delete was asked for.
          await held;
          return HttpResponse.json({
            ...done(body),
            versions: [{ target: { kind: 'concept', id: '1337' }, version: 'v-renamed' }],
          });
        }
        return HttpResponse.json(recorded.deleteDryRun);
      }),
    );
    clickOn('Client');
    await waitFor(() => {
      expect(heading()).toBe('Client (Business Actor)');
    });
    clickLabel('Client');
    await waitFor(() => {
      expect(noEditor()).not.toBeNull();
    });
    fireEvent.change(editor(), { target: { value: 'Client Desk' } });
    fireEvent.keyDown(editor(), { key: 'Enter' });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    // Delete from Model before the rename is answered: its dry run waits for the answer.
    fireEvent.keyDown(canvasHost(), { key: 'Delete', shiftKey: true });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(sent).toHaveLength(1);
    answer();
    await screen.findByRole('dialog', { name: 'Delete' });
    expect(sent[1]).toEqual({
      operation: {
        type: 'delete',
        targets: [{ target: { kind: 'concept', id: '1337' }, expected: 'v-renamed' }],
      },
      dryRun: true,
    });
  });

  it('reads the model and the view again when the dry run of Delete from Model meets a conflict, as its notice says (#455)', async () => {
    await openLayeredView();
    const sent: OperationRequest[] = [];
    server.use(
      http.get('*/api/models/:modelId/versions', ({ request }) => {
        const ids = new URL(request.url).searchParams.getAll('ids');
        return HttpResponse.json({
          items: ids.map((id) => ({ target: { kind: 'concept', id }, version: `v-${id}` })),
          missing: [],
        });
      }),
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        sent.push((await request.json()) as OperationRequest);
        return HttpResponse.json(recorded.conflictError, { status: 409 });
      }),
    );
    clickOn('Client');
    await waitFor(() => {
      expect(heading()).toBe('Client (Business Actor)');
    });
    const reads = countReads();
    fireEvent.keyDown(canvasHost(), { key: 'Delete', shiftKey: true });
    await waitFor(() => {
      expect(screen.queryAllByRole('alert').map((each) => each.textContent)).toContainEqual(
        expect.stringContaining(
          'Delete was not done: what it changes was changed since it was read, ' +
            'perhaps by someone else. The model has been read again.',
        ),
      );
    });
    expect(sent.map((each) => each.dryRun)).toEqual([true]);
    expect(screen.queryByRole('dialog', { name: 'Delete' })).toBeNull();
    await waitFor(() => {
      expect(reads.model).toBeGreaterThan(0);
    });
    await waitFor(() => {
      expect(reads.view).toBeGreaterThan(0);
    });
  });

  it('does not overwrite a name that someone changed since the view was read: the commit meets the conflict', async () => {
    await openLayeredView();
    const sent = operationsRoute(done);
    // Someone else renamed Client; the view still shows its old name.
    const client = fixtures.concepts['1337'];
    if (client === undefined) {
      throw new Error('No Client in the fixtures');
    }
    server.use(
      http.get('*/api/models/:modelId/concepts/1337', () =>
        HttpResponse.json({
          ...client,
          name: 'Client Ltd',
          label: 'Client Ltd',
          version: 'theirs',
        }),
      ),
    );
    clickOn('Client');
    await waitFor(() => {
      expect(heading()).not.toBeUndefined();
    });
    clickLabel('Client');
    await waitFor(() => {
      expect(noEditor()).not.toBeNull();
    });
    expect(editor()).toHaveProperty('value', 'Client');
    fireEvent.change(editor(), { target: { value: 'Client Desk' } });
    fireEvent.keyDown(editor(), { key: 'Enter' });
    expect(
      await screen.findByText(
        'Rename was not done: what it changes was changed since it was read, perhaps by someone else. The model has been read again.',
      ),
    ).toBeTruthy();
    expect(sent).toHaveLength(0);
  });

  it('reads the model again when the concept to rename was deleted since the view was read, as its notice says (#455)', async () => {
    await openLayeredView();
    const sent = operationsRoute(done);
    clickOn('Client');
    await waitFor(() => {
      expect(heading()).not.toBeUndefined();
    });
    // Someone else deleted Client; the view still shows it. The editor reads the concept when it
    // opens.
    server.use(
      http.get('*/api/models/:modelId/concepts/1337', () =>
        HttpResponse.json(
          { statusCode: 404, message: 'No concept 1337', code: 'ConceptNotFound' },
          { status: 404 },
        ),
      ),
    );
    clickLabel('Client');
    await waitFor(() => {
      expect(noEditor()).not.toBeNull();
    });
    const reads = countReads();
    fireEvent.change(editor(), { target: { value: 'Client Desk' } });
    fireEvent.keyDown(editor(), { key: 'Enter' });
    expect(
      await screen.findByText(
        'Rename was not done: what it changes no longer exists. The model has been read again.',
      ),
    ).toBeTruthy();
    expect(sent).toHaveLength(0);
    await waitFor(() => {
      expect(reads.model).toBeGreaterThan(0);
    });
  });

  it("edits a group's own name with F2, cancels with Escape, and commits with the version of the view", async () => {
    await openLayeredView();
    const sent = operationsRoute(done);
    clickOn('External Business Services');
    await waitFor(() => {
      expect(heading()).toBe('External Business Services');
    });
    fireEvent.keyDown(canvasHost(), { key: 'F2' });
    expect(editor()).toHaveProperty('value', 'External Business Services');
    fireEvent.change(editor(), { target: { value: 'Services' } });
    fireEvent.keyDown(editor(), { key: 'Escape' });
    expect(noEditor()).toBeNull();
    expect(sent).toHaveLength(0);
    // Again, through the menu's Rename, committed when the editor loses the focus.
    fireEvent.contextMenu(canvas() ?? canvasHost(), clickOn('External Business Services'));
    const menu = await screen.findByRole('menu', { name: 'View menu' });
    fireEvent.click(within(menu).getByRole('menuitem', { name: /^Rename/ }));
    // The editor opens once the menu has closed and given the focus back.
    await waitFor(() => {
      expect(noEditor()).not.toBeNull();
    });
    fireEvent.change(editor(), { target: { value: 'Services' } });
    fireEvent.blur(editor());
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toEqual({
      type: 'rename',
      target: { kind: 'component', id: '4073' },
      name: 'Services',
      expected: fixtures.views[LAYERED]?.versions['4073'],
    });
  });

  it("leaves nothing of the menu's Rename for the next task when the editor goes in the same task (#424)", async () => {
    const { unmount } = await renderLayeredView();
    const sent = operationsRoute(done);
    fireEvent.contextMenu(canvas() ?? canvasHost(), clickOn('External Business Services'));
    const menu = await screen.findByRole('menu', { name: 'View menu' });
    const timers = editorTimers();
    try {
      fireEvent.click(within(menu).getByRole('menuitem', { name: /^Rename/ }));
      // The workbench closes in the task in which the menu chose Rename.
      unmount();
      expect(timers.set).toHaveLength(1);
      await nextTask();
      await nextTask();
      // The rename, which would set the editor's state, never ran.
      expect(timers.set).toEqual([{ ran: false }]);
    } finally {
      timers.restore();
    }
    expect(sent).toHaveLength(0);
  });

  it('renames a group from the Name field of its Main tab, with the version of the view', async () => {
    await openLayeredView();
    const sent = operationsRoute(done);
    clickOn('External Business Services');
    await waitFor(() => {
      expect(heading()).toBe('External Business Services');
    });
    openPropertyTab('main');
    const field = await screen.findByRole('textbox', { name: 'Name:' });
    expect(field).toHaveProperty('value', 'External Business Services');
    fireEvent.change(field, { target: { value: 'Outside Services' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toEqual({
      type: 'rename',
      target: { kind: 'component', id: '4073' },
      name: 'Outside Services',
      expected: fixtures.views[LAYERED]?.versions['4073'],
    });
  });
});

describe('deleting nested containers from a view', () => {
  it('keeps the children of a container inside a deleted container on the view (review fix)', async () => {
    await openLayeredView();
    // The group "Business processes and internal actors / roles" (4082) holds Handle Claim (556),
    // which holds Register (564) and the other steps; both containers selected, keep children.
    const group = '4082';
    const handleClaim = componentShowing('556');
    const register = componentShowing('564');
    const sent = operationsRoute((body) => ({
      dryRun: false,
      changed: true,
      valid: true,
      violations: [],
      versions: [],
      inverse: body.operation,
      lastChange: { by: 'test', at: '2026-10-14T00:00:00.000Z', operation: body.operation.type },
    }));
    clickOn('Business processes and internal actors / roles');
    const at = clickOn('Handle Claim', { ctrlKey: true });
    await waitFor(() => {
      expect(heading()).toBe('(Multiple Selection)');
    });
    fireEvent.contextMenu(canvas() ?? document.body, at);
    const menu = await screen.findByRole('menu', { name: 'View menu' });
    fireEvent.click(within(menu).getByRole('menuitem', { name: /^Delete from View \(keep/ }));
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    const operation = sent[0]?.operation as unknown as {
      operations: [
        {
          moves: {
            target: { id: string };
            container: { kind: string };
            bounds: { x: number; y: number };
          }[];
        },
        { targets: { target: { id: string } }[] },
      ];
    };
    const [reparent, remove] = operation.operations;
    // Every child of both containers goes to the view, Register at its place on the canvas.
    expect(reparent.moves.every((move) => move.container.kind === 'view')).toBe(true);
    expect(reparent.moves.map((move) => move.target.id)).toContain(register.id);
    // Handle Claim is deleted itself: it is not moved first (that would change the version its
    // delete expects, Codex review).
    expect(reparent.moves.map((move) => move.target.id)).not.toContain(handleClaim.id);
    const registerMove = reparent.moves.find((move) => move.target.id === register.id);
    expect(registerMove?.bounds).toMatchObject({
      x: register.bounds.x + register.parentBounds.x,
      y: register.bounds.y + register.parentBounds.y,
    });
    expect(remove.targets.map((each) => each.target.id)).toEqual([group, handleClaim.id]);
  });
});

describe('the view after the Codex review', () => {
  const canvasHost = () => {
    const host = document.querySelector<HTMLElement>(`[data-view="${LAYERED}"]`);
    if (host === null) {
      throw new Error('No view');
    }
    return host;
  };
  const editor = () => {
    const found = document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Label"]');
    if (found === null) {
      throw new Error('No label editor');
    }
    return found;
  };

  it('commits an inline rename at the version read when the editor opened, not at a later one', async () => {
    await openLayeredView();
    // Every read of Client answers a later version, as after someone else's changes.
    let reads = 0;
    const client = fixtures.concepts['1337'];
    if (client === undefined) {
      throw new Error('No Client in the fixtures');
    }
    server.use(
      http.get('*/api/models/:modelId/concepts/1337', () => {
        reads += 1;
        return HttpResponse.json({ ...client, version: `v-1337-${String(reads)}` });
      }),
    );
    const sent = operationsRoute((body) => ({
      dryRun: false,
      changed: true,
      valid: true,
      violations: [],
      versions: [],
      inverse: body.operation,
      lastChange: { by: 'test', at: '2026-10-14T00:00:00.000Z', operation: body.operation.type },
    }));
    clickOn('Client');
    await waitFor(() => {
      expect(heading()).toBe('Client (Business Actor)');
    });
    const before = reads;
    fireEvent.keyDown(canvasHost(), { key: 'F2' });
    await waitFor(() => {
      expect(reads).toBe(before + 1);
    });
    const opened = reads;
    // Someone else's change in between would give a later version; the edit expects the one read
    // when the editor opened.
    fireEvent.change(editor(), { target: { value: 'Buyer' } });
    fireEvent.keyDown(editor(), { key: 'Enter' });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toMatchObject({
      type: 'rename',
      expected: `v-1337-${String(opened)}`,
    });
  });

  it('shows the scene as last read again when a move cannot be saved', async () => {
    window.localStorage.setItem(
      GRID_KEY,
      JSON.stringify({ size: 12, snap: false, visible: false, guides: false }),
    );
    await openLayeredView();
    const before = layer(0)
      .find((node) => node.textContent === 'Client')
      ?.getAttribute('transform');
    const sent: OperationRequest[] = [];
    server.use(
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        sent.push((await request.json()) as OperationRequest);
        return HttpResponse.json(
          { code: 'StorageUnavailable', message: 'Trilibre is not available' },
          { status: 503 },
        );
      }),
    );
    dragFigure('Client', 30, 10);
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect((await screen.findAllByRole('alert')).length).toBeGreaterThan(0);
    // The figure goes back to where the view was read, and nothing is left to undo.
    await waitFor(() => {
      expect(
        layer(0)
          .find((node) => node.textContent === 'Client')
          ?.getAttribute('transform'),
      ).toBe(before);
    });
    expect(screen.queryByRole('button', { name: /^Undo Move/ })).toBeNull();
    // An answer that may follow a stored commit: the outcome is not known, and the model is read
    // again (performance plan, phase B).
    expect(
      (await screen.findAllByRole('alert')).some((alert) =>
        alert.textContent.includes('Whether Move/Resize was done is not known'),
      ),
    ).toBe(true);
  });

  it('a refused move takes the move that waits behind it along, and goes back to where its gesture started', async () => {
    window.localStorage.setItem(
      GRID_KEY,
      JSON.stringify({ size: 12, snap: false, visible: false, guides: false }),
    );
    await openLayeredView();
    const placeOf = () =>
      layer(0)
        .find((node) => node.textContent === 'Client')
        ?.getAttribute('transform');
    const before = placeOf();
    const sent: OperationRequest[] = [];
    let answer: () => void = () => undefined;
    const refusal = new Promise<void>((resolve) => {
      answer = resolve;
    });
    server.use(
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        sent.push((await request.json()) as OperationRequest);
        await refusal;
        return HttpResponse.json(
          { code: 'ConflictingChange', message: 'changed since it was read' },
          { status: 409 },
        );
      }),
    );
    // Drag 1 is under way at the app-api; drag 2 is made on its scene and waits behind it.
    dragFigure('Client', 30, 10);
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    dragFigure('Client', 30, 10);
    expect(placeOf()).not.toBe(before);
    answer();
    // The refusal: one message for it, one for the drag that was dropped, and the figure back
    // where drag 1 started; drag 2 never reaches the app-api.
    await waitFor(() => {
      expect(
        screen
          .getAllByRole('alert')
          .some((alert) => alert.textContent.includes('Move/Resize was not done')),
      ).toBe(true);
    });
    expect(
      screen
        .getAllByRole('alert')
        .some((alert) =>
          alert.textContent.includes('The edit of this view after it was not done either'),
        ),
    ).toBe(true);
    await waitFor(() => {
      expect(placeOf()).toBe(before);
    });
    // A guard that the dropped drag is not sent and offers no Undo after the refusal: a pause and
    // then a look, which a busy machine cannot make fail on correct code.
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(sent).toHaveLength(1);
    expect(screen.queryByRole('button', { name: /^Undo Move/ })).toBeNull();
  });
});

describe('the clip paths of labels in the view and its outline', () => {
  it('gives the view and the outline clip paths of their own, so that a line is clipped by its own route', async () => {
    // The assignment Client - Insurant (1381) with a name, which gives its connection a label.
    const content = fixtures.views[LAYERED];
    if (content === undefined) {
      throw new Error('No Layered View');
    }
    const named = {
      ...content,
      concepts: content.concepts.map((concept) =>
        concept.id === '1381' ? { ...concept, name: 'is assigned', label: 'is assigned' } : concept,
      ),
    };
    server.use(http.get(`*/api/models/:modelId/views/${LAYERED}`, () => HttpResponse.json(named)));
    await openLayeredView();
    const outline = await screen.findByRole('img', { name: 'Outline of the active view' });
    const view = canvas();
    await waitFor(() => {
      expect(view?.querySelectorAll('clipPath').length).toBeGreaterThan(0);
      expect(outline.querySelectorAll('clipPath').length).toBeGreaterThan(0);
    });
    const idsIn = (root: Element | null) =>
      new Set([...(root?.querySelectorAll('clipPath') ?? [])].map((clip) => clip.id));
    const inView = idsIn(view);
    const inOutline = idsIn(outline);
    expect([...inView].filter((id) => inOutline.has(id))).toEqual([]);
    // Every line of the view refers to a clip path of the view itself.
    for (const user of view?.querySelectorAll('[clip-path]') ?? []) {
      const id = /url\(#(.+)\)/.exec(user.getAttribute('clip-path') ?? '')?.[1] ?? '';
      expect(view?.contains(document.getElementById(id))).toBe(true);
    }
  });
});

describe('the in-place editor of a connection without a text (#368)', () => {
  // The assignment from 4071 to 4072 (connection 4140) has no name. The two figures are 40 high
  // and side by side, 60 apart, so its route runs along their middle from the left side of 4071
  // to the right side of 4072. A label at an end sits 14 along the line from that end, its top 4
  // below the line (Archi 5.5's images of the formatting model, iteration 13); the editor, 120 by
  // 20, is centred on the label, which without a text has no width.
  // The connection with the fields given, as the view stores them.
  const withFields = (nodes: readonly unknown[], fields: Record<string, unknown>): unknown[] =>
    nodes.map((node) => {
      const each = node as {
        id?: string;
        children?: unknown[];
        sourceConnections?: unknown[];
      };
      return {
        ...each,
        ...(each.id === '4140' ? fields : {}),
        ...(each.children === undefined ? {} : { children: withFields(each.children, fields) }),
        ...(each.sourceConnections === undefined
          ? {}
          : { sourceConnections: withFields(each.sourceConnections, fields) }),
      };
    });
  /** Where the editor of the connection's name, opened with F2, is, from the source figure. */
  const editorAt = async (textPosition: number, relative?: number) => {
    const content = fixtures.views[LAYERED];
    if (content === undefined) {
      throw new Error('No Layered View');
    }
    const view = content.view as { children?: unknown[] };
    const served = {
      ...content,
      view: {
        ...view,
        children: withFields(view.children ?? [], {
          textPosition,
          features:
            relative === undefined
              ? []
              : [{ name: 'textRelativePosition', value: String(relative) }],
        }),
      },
    };
    server.use(http.get(`*/api/models/:modelId/views/${LAYERED}`, () => HttpResponse.json(served)));
    await openLayeredView();
    const source = layer(0).find((node) => node.getAttribute('data-id') === '4071');
    const match = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(source?.getAttribute('transform') ?? '');
    if (match === null) {
      throw new Error('No figure 4071');
    }
    const figure = { x: Number(match[1]), y: Number(match[2]) };
    // On the line, half way between the two figures.
    const at = { clientX: figure.x - 30, clientY: figure.y + 20 };
    for (const type of ['pointerdown', 'pointerup']) {
      canvas()?.dispatchEvent(
        new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, ...at }),
      );
    }
    await waitFor(() => {
      expect(heading()).toMatch(/Assignment/);
    });
    const host = document.querySelector<HTMLElement>(`[data-view="${LAYERED}"]`);
    if (host === null) {
      throw new Error('No view');
    }
    fireEvent.keyDown(host, { key: 'F2' });
    const field = await waitFor(() => {
      const found = document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Label"]');
      if (found === null) {
        throw new Error('No label editor');
      }
      return found;
    });
    return {
      left: Number.parseFloat(field.style.left) - figure.x,
      top: Number.parseFloat(field.style.top) - figure.y,
    };
  };

  it('opens on the middle of the route for a text in the middle', async () => {
    // Centred on the middle of the line: 30 left of 4071 and 20 below its top.
    expect(await editorAt(1)).toEqual({ left: -30 - 60, top: 20 - 10 });
  });

  it('opens where the label would be at the source', async () => {
    // The line leaves the left side of 4071: the label ends 14 left of it, its top 4 below the line.
    expect(await editorAt(0)).toEqual({ left: -14 - 60, top: 24 });
  });

  it('opens where the label would be at the target', async () => {
    // The line reaches the right side of 4072, 60 left of 4071: the label begins 14 right of it.
    expect(await editorAt(2)).toEqual({ left: -60 + 14 - 60, top: 24 });
  });

  it('opens where the label would be above the middle, by its relative position', async () => {
    // A label above the middle has its bottom 5 above the line; without a text it is one editor
    // high, so the editor is 25 to 5 above the line.
    expect(await editorAt(1, 1)).toEqual({ left: -30 - 60, top: 20 - 25 });
  });

  it('opens where the label would be right of the middle, by its relative position', async () => {
    // A label right of the middle begins 5 right of it.
    expect(await editorAt(1, 16)).toEqual({ left: -30 + 5 - 60, top: 20 - 10 });
  });

  it('reads a stored relative position that is not an integer as the centre, as the scene does', async () => {
    // An imported or edited model may hold any string in the feature. The scene places a label
    // with 1.5 in the centre; read as a number, 1.5 would test as north (above the middle).
    expect(await editorAt(1, 1.5)).toEqual({ left: -30 - 60, top: 20 - 10 });
  });
});

describe('dropping objects of the tree on a zoomed view', () => {
  it('sends whole bounds for a drop on a view that is zoomed in', async () => {
    await openLayeredView();
    const sent = operationsRoute((body) => ({
      dryRun: false,
      changed: true,
      valid: true,
      violations: [],
      versions: [],
      inverse: body.operation,
      lastChange: { by: 'test', at: '2026-10-14T00:00:00.000Z', operation: 'addComponents' },
    }));
    // At 150% a pixel of the window is two thirds of a unit of the model.
    fireEvent.click(screen.getByRole('button', { name: 'Zoom In' }));
    const host = document.querySelector(`[data-view="${LAYERED}"]`);
    if (host === null) {
      throw new Error('No view');
    }
    const event = new MouseEvent('drop', {
      bubbles: true,
      cancelable: true,
      clientX: -50,
      clientY: -50,
    });
    Object.defineProperty(event, 'dataTransfer', {
      value: {
        types: [TREE_DRAG_FORMAT, treeDragModelFormat(fixtures.MODEL_ID)],
        dropEffect: 'move',
        getData: () =>
          JSON.stringify({
            modelId: fixtures.MODEL_ID,
            items: [{ id: '521', kind: 'element', type: 'BusinessRole' }],
          }),
      },
    });
    host.dispatchEvent(event);
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    const object = (
      sent[0]?.operation as unknown as {
        components: { object: { bounds: { x: number; y: number } } }[];
      }
    ).components[0]?.object;
    expect(Number.isInteger(object?.bounds.x)).toBe(true);
    expect(Number.isInteger(object?.bounds.y)).toBe(true);
    expect(object?.bounds).toMatchObject({ x: -33, y: -33 });
  });
});

describe('a read of the view during a gesture', () => {
  it('keeps a drag going when the view is read again, and the move expects the version it started from', async () => {
    window.localStorage.setItem(
      GRID_KEY,
      JSON.stringify({ size: 12, snap: false, visible: false, guides: false }),
    );
    const client = await openLayeredView();
    const component = componentShowing('1337');
    const startVersion = fixtures.views[LAYERED]?.versions[component.id];
    // The next read answers another version of Client, as after someone else's edit.
    const content = fixtures.views[LAYERED];
    if (content === undefined) {
      throw new Error('No Layered View');
    }
    let reads = 0;
    server.use(
      http.get(`*/api/models/:modelId/views/${LAYERED}`, () => {
        reads += 1;
        return HttpResponse.json({
          ...content,
          versions: { ...content.versions, [component.id]: 'changed-by-someone-else' },
        });
      }),
    );
    const sent = operationsRoute((body) => ({
      dryRun: false,
      changed: true,
      valid: true,
      violations: [],
      versions: [],
      inverse: body.operation,
      lastChange: { by: 'test', at: '2026-10-14T00:00:00.000Z', operation: 'setBounds' },
    }));
    const figure = layer(0).find((node) => node.textContent === 'Client');
    const match = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(figure?.getAttribute('transform') ?? '');
    if (match === null) {
      throw new Error('No figure Client');
    }
    const from = { clientX: Number(match[1]) + 20, clientY: Number(match[2]) + 20 };
    const pointer = (type: string, dx: number, dy: number) =>
      canvas()?.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          button: 0,
          pointerId: 1,
          clientX: from.clientX + dx,
          clientY: from.clientY + dy,
        }),
      );
    pointer('pointerdown', 0, 0);
    pointer('pointermove', 10, 5);
    // The view is read again while the pointer is still down.
    await client.invalidateQueries({ queryKey: ['models', fixtures.MODEL_ID, 'views', LAYERED] });
    await waitFor(() => {
      expect(reads).toBeGreaterThan(0);
    });
    pointer('pointermove', 30, 10);
    pointer('pointerup', 30, 10);
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    // The drag was not broken off, and it expects the version of the read it started from, so that
    // the other change meets a conflict instead of being overwritten.
    expect(sent[0]?.operation).toEqual({
      type: 'setBounds',
      changes: [
        {
          target: { kind: 'component', id: component.id },
          expected: startVersion,
          bounds: {
            x: component.bounds.x + 30,
            y: component.bounds.y + 10,
            width: component.bounds.width,
            height: component.bounds.height,
          },
        },
      ],
    });
  });
});

describe('the connection router of a view', () => {
  it('sends Connection Router ▸ Manhattan with the version of the view, and nothing for Manual', async () => {
    await openLayeredView();
    const sent = operationsRoute((body) => ({
      dryRun: false,
      changed: true,
      valid: true,
      violations: [],
      versions: [{ target: { kind: 'view', id: LAYERED }, version: 'routed' }],
      inverse: body.operation,
      lastChange: { by: 'test', at: '2026-10-15T00:00:00.000Z', operation: 'setConnectionRouter' },
    }));
    const svg = canvas();
    if (svg === null) {
      throw new Error('No canvas');
    }
    const openRouter = async () => {
      fireEvent.contextMenu(svg, { clientX: -50, clientY: -50 });
      const menu = await screen.findByRole('menu', { name: 'View menu' });
      fireEvent.click(within(menu).getByRole('menuitem', { name: /^Connection Router/ }));
      return screen.findByRole('menu', { name: 'Connection Router' });
    };
    // Manual is the router it has: choosing it sends nothing.
    const router = await openRouter();
    const manual = within(router).getByRole('menuitemradio', { name: 'Manual' });
    expect(manual.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(manual);
    fireEvent.click(within(await openRouter()).getByRole('menuitemradio', { name: 'Manhattan' }));
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toEqual({
      type: 'setConnectionRouter',
      target: { kind: 'view', id: LAYERED },
      connectionRouterType: 2,
      expected: fixtures.views[LAYERED]?.version,
    });
  });
});

describe('a gesture right after an own edit of the view, before its read (#448)', () => {
  const canvasHost = () => {
    const host = document.querySelector<HTMLElement>(`[data-view="${LAYERED}"]`);
    if (host === null) {
      throw new Error('No view');
    }
    return host;
  };
  const notices = () => screen.queryAllByRole('alert').map((each) => each.textContent);
  /** The connections of the Layered View of each relationship, as stored. */
  const connectionsOf = (() => {
    const found = new Map<string, string[]>();
    const visit = (node: Record<string, unknown>) => {
      for (const each of (node.sourceConnections as Record<string, unknown>[] | undefined) ?? []) {
        const relationship = each.archimateRelationship;
        if (typeof relationship === 'string') {
          found.set(relationship, [...(found.get(relationship) ?? []), each.id as string]);
        }
      }
      for (const child of (node.children as Record<string, unknown>[] | undefined) ?? []) {
        visit(child);
      }
    };
    visit(fixtures.views[LAYERED]?.view as Record<string, unknown>);
    return (relationship: string) => found.get(relationship) ?? [];
  })();
  /** Every version that an operation expects, with its target, wherever it names them. */
  const expectationsOf = (
    operation: unknown,
  ): (Record<string, unknown> & {
    target: { kind: string; id: string };
    expected: string;
  })[] => {
    if (Array.isArray(operation)) {
      return operation.flatMap((each) => expectationsOf(each));
    }
    if (operation === null || typeof operation !== 'object') {
      return [];
    }
    const record = operation as Record<string, unknown>;
    const target = record.target as { kind: string; id: string } | undefined;
    const own =
      target !== undefined && typeof record.expected === 'string'
        ? [{ ...record, target, expected: record.expected }]
        : [];
    return [...own, ...Object.values(record).flatMap((value) => expectationsOf(value))];
  };
  /** The operation with each version that it expects as `versionOf` gives it. */
  const expecting = <T,>(
    operation: T,
    versionOf: (target: { kind: string; id: string }) => string | undefined,
  ): T => {
    if (Array.isArray(operation)) {
      return operation.map((each: unknown) => expecting(each, versionOf)) as T;
    }
    if (operation === null || typeof operation !== 'object') {
      return operation;
    }
    const record = operation as Record<string, unknown>;
    const target = record.target as { kind: string; id: string } | undefined;
    return Object.fromEntries(
      Object.entries(record).map(([key, value]) => [
        key,
        key === 'expected' && target !== undefined
          ? (versionOf(target) ?? value)
          : expecting(value, versionOf),
      ]),
    ) as T;
  };
  /**
   * The app-api over the versions of the view's components and of the concepts: an operation that
   * expects another version than the stored one is refused as a conflict, and an edit stores a new
   * one of each object that it expects, and of the connections of a turned relationship, which it
   * answers with the version they had. The answer of the first edit waits for `release`, so that
   * the next gesture is made before it and before the view is read again. `answers` keeps the
   * status of each answer once it is given, so that a test knows without a clock that no edit met
   * a conflict. `refuse` refuses an edit that is not a dry run as a conflict, and `impact` is what
   * a dry run says that a delete takes along. The inverse of an edit is the same operation with the
   * versions that it produced, so that a test sees which command an Undo undoes; it gives each
   * object the version from before the edit back, as the app-api's versions, which are of the
   * content, do.
   */
  function versionedRoute(
    concepts: Readonly<Record<string, string>> = {},
    {
      holdDryRun = false,
      refuse,
      impact,
      pasted,
    }: {
      readonly holdDryRun?: boolean;
      readonly refuse?: (body: OperationRequest) => boolean;
      readonly impact?: OperationResult['impact'];
      /** The objects that a paste answers that it added. */
      readonly pasted?: readonly string[];
    } = {},
  ) {
    const versions = new Map<string, string>([
      [`view:${LAYERED}`, fixtures.views[LAYERED]?.version ?? ''],
      ...Object.entries(fixtures.views[LAYERED]?.versions ?? {}).map(
        ([id, version]) => [`component:${id}`, version] as const,
      ),
      ...Object.entries(fixtures.concepts).map(
        ([id, concept]) => [`concept:${id}`, concept.version] as const,
      ),
      ...Object.entries(concepts).map(([id, version]) => [`concept:${id}`, version] as const),
    ]);
    const sent: OperationRequest[] = [];
    const answers: { readonly type: string; readonly dryRun: boolean; readonly status: number }[] =
      [];
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let first = true;
    let serial = 0;
    /** The versions before each edit, by the inverse that it answered. */
    const undoes = new Map<string, ReadonlyMap<string, string>>();
    const keyOf = (target: { kind: string; id: string }) => `${target.kind}:${target.id}`;
    server.use(
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        const body = (await request.json()) as OperationRequest;
        sent.push(body);
        const expected = expectationsOf(body.operation);
        const refused = body.dryRun !== true && refuse?.(body) === true;
        const stale = refused
          ? expected[0]
          : expected.find(
              ({ target, expected: version }) => versions.get(keyOf(target)) !== version,
            );
        if (refused || stale !== undefined) {
          // A refused edit is the first held when `refuse` asks for it.
          if (refused && first) {
            first = false;
            await held;
          }
          answers.push({ type: body.operation.type, dryRun: body.dryRun === true, status: 409 });
          return HttpResponse.json(
            {
              ...recorded.conflictError,
              message: 'what it changes has changed since it was read',
              conflicts:
                stale === undefined
                  ? []
                  : [
                      {
                        target: stale.target,
                        expected: stale.expected,
                        version: versions.get(keyOf(stale.target)),
                      },
                    ],
            },
            { status: 409 },
          );
        }
        const answered: OperationResult['versions'][number][] = [];
        const earlier = new Map<string, string>();
        if (body.dryRun === true && holdDryRun && first) {
          first = false;
          await held;
        }
        if (body.dryRun !== true) {
          const undone = undoes.get(JSON.stringify(body.operation));
          const bump = (target: { kind: string; id: string }) => {
            serial += 1;
            const previous = versions.get(keyOf(target));
            const version = undone?.get(keyOf(target)) ?? `own-${String(serial)}`;
            earlier.set(keyOf(target), previous ?? '');
            versions.set(keyOf(target), version);
            return { previous, version };
          };
          for (const { target } of expected) {
            answered.push({ target, version: bump(target).version } as never);
          }
          if (body.operation.type === 'invertRelationships') {
            for (const { target } of body.operation.targets) {
              for (const id of connectionsOf(target.id)) {
                const connection = { kind: 'component', id } as const;
                const { previous, version } = bump(connection);
                answered.push({ target: connection, version, previous } as never);
              }
            }
          }
          if (first) {
            first = false;
            await held;
          }
        }
        const inverse = expecting(body.operation, (target) => versions.get(keyOf(target)));
        undoes.set(JSON.stringify(inverse), earlier);
        const result: OperationResult = {
          dryRun: body.dryRun === true,
          changed: true,
          valid: true,
          violations: [],
          versions: answered,
          inverse,
          affectedViews: [],
          ...(body.dryRun === true && impact !== undefined ? { impact } : {}),
          ...(body.operation.type === 'paste' && pasted !== undefined
            ? { pasted: [...pasted] }
            : {}),
          lastChange: {
            by: 'test',
            at: '2026-12-10T00:00:00.000Z',
            operation: body.operation.type,
          },
        };
        answers.push({ type: body.operation.type, dryRun: body.dryRun === true, status: 200 });
        return HttpResponse.json(result);
      }),
    );
    return {
      sent,
      answers,
      versions,
      release: () => {
        release();
      },
    };
  }
  /** Opens a submenu of the view's menu for the selection at a point. */
  const openSubmenu = async (at: { clientX: number; clientY: number }, name: RegExp) => {
    fireEvent.contextMenu(canvas() ?? canvasHost(), at);
    const menu = await screen.findByRole('menu', { name: 'View menu' });
    fireEvent.click(within(menu).getByRole('menuitem', { name }));
    return screen.findByRole('menu', { name: name.source.replace(/\W/g, '') });
  };
  /** Chooses an entry of the view's menu for the selection at a point. */
  const choose = async (at: { clientX: number; clientY: number }, name: string | RegExp) => {
    fireEvent.contextMenu(canvas() ?? canvasHost(), at);
    const menu = await screen.findByRole('menu', { name: 'View menu' });
    fireEvent.click(within(menu).getByRole('menuitem', { name }));
  };
  /** The place of a component's figure on the canvas as the view draws it now. */
  const drawnAt = (id: string) => {
    const figure = layer(0).find((node) => node.getAttribute('data-id') === id);
    const match = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(figure?.getAttribute('transform') ?? '');
    return match === null ? undefined : { x: Number(match[1]), y: Number(match[2]) };
  };
  /** Clicks a component's figure well inside it, where the view draws it now, with the keys held. */
  const clickComponent = (id: string, init: { ctrlKey?: boolean } = {}) => {
    const place = drawnAt(id);
    if (place === undefined) {
      throw new Error(`No figure ${id}`);
    }
    const at = { clientX: place.x + 20, clientY: place.y + 20 };
    for (const type of ['pointerdown', 'pointerup']) {
      canvas()?.dispatchEvent(
        new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, ...at, ...init }),
      );
    }
    return at;
  };
  /** Drags a component's figure by (dx, dy) from well inside it, where the view draws it now. */
  const dragComponent = (id: string, dx: number, dy: number) => {
    const place = drawnAt(id);
    if (place === undefined) {
      throw new Error(`No figure ${id}`);
    }
    const from = { clientX: place.x + 20, clientY: place.y + 20 };
    const to = { clientX: from.clientX + dx, clientY: from.clientY + dy };
    for (const [type, at] of [
      ['pointerdown', from],
      ['pointermove', to],
      ['pointerup', to],
    ] as const) {
      canvas()?.dispatchEvent(
        new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, ...at }),
      );
    }
  };
  /**
   * Waits until the app-api has answered the edits, and says that none was refused: by the status
   * of each answer, not by a wait for a notice that does not come (#462).
   */
  const allMade = async (
    route: { readonly answers: readonly { dryRun: boolean; status: number }[] },
    count: number,
  ) => {
    await waitFor(() => {
      expect(route.answers.filter((each) => !each.dryRun)).toHaveLength(count);
    });
    expect(route.answers.map((each) => each.status)).not.toContain(409);
    expect(notices().filter((text) => text.includes('was not done'))).toEqual([]);
  };
  beforeEach(() => {
    // Without snapping, so that a drag lands where the pointer went.
    window.localStorage.setItem(
      GRID_KEY,
      JSON.stringify({ size: 12, snap: false, visible: false, guides: false }),
    );
  });

  it("Order ▸ Bring to Front of one object and then of another gives Archi's order", async () => {
    await openLayeredView();
    // The children of External Business Services, in the stored order.
    const first = componentShowing('1226');
    const second = componentShowing('1202');
    const third = componentShowing('1214');
    const route = versionedRoute();
    const { sent, release } = route;
    let at = clickComponent(first.id);
    fireEvent.click(
      within(await openSubmenu(at, /^Order/)).getByRole('menuitem', { name: 'Bring to Front' }),
    );
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    // Before its answer and before the view is read again.
    at = clickComponent(second.id);
    fireEvent.click(
      within(await openSubmenu(at, /^Order/)).getByRole('menuitem', { name: 'Bring to Front' }),
    );
    release();
    await allMade(route, 2);
    const positions = (
      sent[1]?.operation as { changes: { target: { id: string }; position: number }[] }
    ).changes.map(({ target, position }) => [target.id, position]);
    // Archi: C, A, B after A and then B were brought to the front of A, B, C.
    expect(positions).toEqual([
      [third.id, 0],
      [first.id, 1],
      [second.id, 2],
    ]);
  });

  it.each([
    ['Align Left', /^Position/],
    ['Match Size', /^Position/],
  ])('%s, and then a drag of the object it changed', async (entry, submenu) => {
    await openLayeredView();
    const handleClaim = componentShowing('556');
    const client = componentShowing('1337');
    const route = versionedRoute();
    const { sent, release } = route;
    clickOn('Handle Claim');
    const at = clickOn('Client', { ctrlKey: true });
    await waitFor(() => {
      expect(heading()).toBe('(Multiple Selection)');
    });
    fireEvent.click(within(await openSubmenu(at, submenu)).getByRole('menuitem', { name: entry }));
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    const [change] = (sent[0]?.operation as { changes: { bounds: StoredBounds }[] }).changes;
    // The view shows it at once.
    expect(drawnAt(handleClaim.id)).toEqual({
      x: (change?.bounds.x ?? 0) + handleClaim.parentBounds.x,
      y: (change?.bounds.y ?? 0) + handleClaim.parentBounds.y,
    });
    dragComponent(handleClaim.id, 30, 0);
    release();
    await allMade(route, 2);
    // The drag moves the whole selection; Handle Claim stays in its container.
    const moved = expectationsOf(sent[1]?.operation).find(
      ({ target }) => target.id === handleClaim.id,
    ) as { bounds?: StoredBounds } | undefined;
    // Built on the aligned or matched object: the drag keeps what the edit made.
    expect(moved?.bounds).toEqual({ ...change?.bounds, x: (change?.bounds.x ?? 0) + 30 });
    expect(client.bounds.width).toBe(90);
  });

  it('goes back to the scene before an edit that it showed at once when the edit is refused', async () => {
    await openLayeredView();
    const handleClaim = componentShowing('556');
    const before = drawnAt(handleClaim.id);
    // Someone else changed Handle Claim since the view was read.
    const route = versionedRoute();
    const { sent, release } = route;
    server.use(
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        sent.push((await request.json()) as OperationRequest);
        return HttpResponse.json(
          { ...recorded.conflictError, message: 'changed since it was read' },
          { status: 409 },
        );
      }),
    );
    release();
    clickOn('Handle Claim');
    const at = clickOn('Client', { ctrlKey: true });
    await waitFor(() => {
      expect(heading()).toBe('(Multiple Selection)');
    });
    // The read after the refusal does not come back, so the scene shown is the engine's own.
    server.use(
      http.get('*/api/models/:modelId/views/:viewId', () => new Promise<never>(() => undefined)),
    );
    fireEvent.click(
      within(await openSubmenu(at, /^Position/)).getByRole('menuitem', { name: 'Align Left' }),
    );
    await waitFor(() => {
      expect(notices()).toContainEqual(expect.stringContaining('Align Left was not done'));
    });
    expect(drawnAt(handleClaim.id)).toEqual(before);
  });

  it('Default Size, and then a drag of the object', async () => {
    await openLayeredView();
    const client = componentShowing('1337');
    const route = versionedRoute();
    const { sent, release } = route;
    clickOn('Client');
    await waitFor(() => {
      expect(heading()).toBe('Client (Business Actor)');
    });
    fireEvent.keyDown(canvasHost(), { key: '/', ctrlKey: true });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    dragComponent(client.id, 30, 0);
    release();
    await allMade(route, 2);
    expect(sent[1]?.operation).toEqual({
      type: 'setBounds',
      changes: [
        {
          target: { kind: 'component', id: client.id },
          expected: 'own-1',
          bounds: { x: client.bounds.x + 30, y: client.bounds.y, width: 120, height: 55 },
        },
      ],
    });
  });

  it('Delete from View (keep children), and then a drag of a child that it kept', async () => {
    await openLayeredView();
    const child = componentShowing('1226');
    const route = versionedRoute();
    const { sent, release } = route;
    const at = clickOn('External Business Services');
    await waitFor(() => {
      expect(heading()).toBe('External Business Services');
    });
    await choose(at, /^Delete from View \(keep/);
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    // The group is gone at once; the child stays where it was on the canvas.
    expect(drawnAt('4073')).toBeUndefined();
    dragComponent(child.id, 30, 0);
    release();
    await allMade(route, 2);
    // On the view now, not in the group: its place is relative to the view.
    expect(sent[1]?.operation).toEqual({
      type: 'setBounds',
      changes: [
        {
          target: { kind: 'component', id: child.id },
          expected: expect.stringMatching(/^own-/) as unknown,
          bounds: {
            x: child.bounds.x + child.parentBounds.x + 30,
            y: child.bounds.y + child.parentBounds.y,
            width: child.bounds.width,
            height: child.bounds.height,
          },
        },
      ],
    });
  });

  it('Delete from View shows the object gone at once', async () => {
    await openLayeredView();
    const route = versionedRoute();
    const { sent, release } = route;
    clickOn('Client');
    await waitFor(() => {
      expect(heading()).toBe('Client (Business Actor)');
    });
    fireEvent.keyDown(canvasHost(), { key: 'Delete' });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(drawnAt(componentShowing('1337').id)).toBeUndefined();
    release();
    await allMade(route, 1);
  });

  // The serving relationship from Claim Registration Service to Insurant, and the triggering
  // relationship 657 from Register to Accept in Handle Claim.
  const SERVING = '4150';
  const TRIGGERING = '4141';
  const pointer = (type: string, x: number, y: number) => {
    canvas()?.dispatchEvent(
      new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, clientX: x, clientY: y }),
    );
  };
  const drag = (from: { x: number; y: number }, to: { x: number; y: number }) => {
    pointer('pointerdown', from.x, from.y);
    pointer('pointermove', (from.x + to.x) / 2, (from.y + to.y) / 2);
    pointer('pointermove', to.x, to.y);
    pointer('pointerup', to.x, to.y);
  };
  /** The points of a connection's line as the view draws it now. */
  const pointsOf = (id: string) =>
    (
      layer(1)
        .find((node) => node.getAttribute('data-id') === id)
        ?.querySelector('polyline')
        ?.getAttribute('points') ?? ''
    )
      .split(' ')
      .map((pair) => {
        const [x, y] = pair.split(',').map(Number);
        return { x: x ?? 0, y: y ?? 0 };
      });
  /** The middle of the first segment of a connection as drawn now, where it is selected. */
  const middleOf = (id: string) => {
    const [from, to] = pointsOf(id);
    return { x: ((from?.x ?? 0) + (to?.x ?? 0)) / 2, y: ((from?.y ?? 0) + (to?.y ?? 0)) / 2 };
  };
  /** Selects a connection where it is drawn now, and drags the middle of its first segment. */
  const bend = (id: string) => {
    const middle = middleOf(id);
    pointer('pointerdown', middle.x, middle.y);
    pointer('pointerup', middle.x, middle.y);
    drag(middle, { x: middle.x - 40, y: middle.y + 20 });
  };
  const bendpointsSent = (body: OperationRequest | undefined) =>
    (body?.operation as { changes: { expected: string; bendpoints: unknown[] }[] }).changes[0];

  it('Delete Bendpoints, and then a bendpoint dragged on the connection', async () => {
    await openLayeredView();
    const route = versionedRoute();
    const { sent, release } = route;
    // An own bendpoint first, so that the connection has one to delete.
    bend(SERVING);
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    const middle = middleOf(SERVING);
    await choose({ clientX: middle.x, clientY: middle.y }, 'Delete Bendpoints');
    // The connection is straight again at once: two points.
    await waitFor(() => {
      expect(pointsOf(SERVING)).toHaveLength(2);
    });
    bend(SERVING);
    release();
    await allMade(route, 3);
    expect(sent.map((each) => each.operation.type)).toEqual([
      'setBendpoints',
      'setBendpoints',
      'setBendpoints',
    ]);
    // One new bendpoint on the straight connection, not one beside the deleted one.
    expect(bendpointsSent(sent[1])?.bendpoints).toEqual([]);
    expect(bendpointsSent(sent[2])?.bendpoints).toHaveLength(1);
    expect(bendpointsSent(sent[2])?.expected).toMatch(/^own-/);
  });

  it('a reconnect, and then a bendpoint dragged on the reconnected connection', async () => {
    await openLayeredView();
    const route = versionedRoute();
    const { sent, release } = route;
    const [source] = pointsOf(SERVING);
    const middle = middleOf(SERVING);
    pointer('pointerdown', middle.x, middle.y);
    pointer('pointerup', middle.x, middle.y);
    // Its target end, Insurant, dragged onto Client.
    const end = pointsOf(SERVING).at(-1);
    if (end === undefined) {
      throw new Error('The connection is not drawn');
    }
    drag(end, { x: 440, y: 90 });
    await waitFor(() => {
      expect(sent.filter((each) => each.dryRun !== true)).toHaveLength(1);
    });
    // The view shows the new end at once: the line now ends on Client.
    const client = componentShowing('1337');
    const now = pointsOf(SERVING);
    expect(now[0]).toEqual(source);
    const last = now.at(-1);
    const left = client.bounds.x + client.parentBounds.x;
    const top = client.bounds.y + client.parentBounds.y;
    // On its outline, which the line meets half a unit outside.
    expect(last?.x).toBeGreaterThanOrEqual(left - 1);
    expect(last?.x).toBeLessThanOrEqual(left + client.bounds.width + 1);
    expect(last?.y).toBeGreaterThanOrEqual(top - 1);
    expect(last?.y).toBeLessThanOrEqual(top + client.bounds.height + 1);
    bend(SERVING);
    release();
    await allMade(route, 2);
    expect(sent.filter((each) => each.dryRun !== true).map((each) => each.operation.type)).toEqual([
      'reconnect',
      'setBendpoints',
    ]);
    expect(bendpointsSent(sent.at(-1))?.expected).toMatch(/^own-/);
  });

  it('a bendpoint dragged while a reconnect waits for its dry run still meets the reconnect as a conflict', async () => {
    await openLayeredView();
    const route = versionedRoute({}, { holdDryRun: true });
    const { sent, release } = route;
    const read = fixtures.views[LAYERED]?.versions[SERVING];
    const middle = middleOf(SERVING);
    pointer('pointerdown', middle.x, middle.y);
    pointer('pointerup', middle.x, middle.y);
    const end = pointsOf(SERVING).at(-1);
    if (end === undefined) {
      throw new Error('The connection is not drawn');
    }
    drag(end, { x: 440, y: 90 });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    // While the dry run is not answered, on the scene before the reconnect.
    bend(SERVING);
    release();
    await waitFor(() => {
      expect(notices()).toContainEqual(expect.stringContaining('was not done'));
    });
    expect(sent.map((each) => [each.operation.type, each.dryRun === true])).toEqual([
      ['reconnect', true],
      ['reconnect', false],
      ['setBendpoints', false],
    ]);
    // Built on the ends before the reconnect: it is not moved on over it.
    expect(bendpointsSent(sent[2])?.expected).toBe(read);
  });

  it('a bendpoint drag pressed while a reconnect waits for its dry run, and released after it is shown, still meets the reconnect as a conflict', async () => {
    await openLayeredView();
    const route = versionedRoute({}, { holdDryRun: true });
    const { sent, release } = route;
    const read = fixtures.views[LAYERED]?.versions[SERVING];
    const middle = middleOf(SERVING);
    pointer('pointerdown', middle.x, middle.y);
    pointer('pointerup', middle.x, middle.y);
    const end = pointsOf(SERVING).at(-1);
    if (end === undefined) {
      throw new Error('The connection is not drawn');
    }
    drag(end, { x: 440, y: 90 });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    // Pressed on the scene before the reconnect, and moved, while the dry run is not answered.
    pointer('pointerdown', middle.x, middle.y);
    pointer('pointermove', middle.x - 20, middle.y + 10);
    release();
    // The reconnect is handed over, and so shown, while the drag is under way.
    await waitFor(() => {
      expect(route.answers.filter((each) => !each.dryRun)).toHaveLength(1);
    });
    pointer('pointermove', middle.x - 40, middle.y + 20);
    pointer('pointerup', middle.x - 40, middle.y + 20);
    await waitFor(() => {
      expect(notices()).toContainEqual(expect.stringContaining('was not done'));
    });
    expect(route.answers.map((each) => [each.type, each.dryRun, each.status])).toEqual([
      ['reconnect', true, 200],
      ['reconnect', false, 200],
      ['setBendpoints', false, 409],
    ]);
    // Built on the ends before the reconnect: it is not moved on over it.
    expect(bendpointsSent(sent[2])?.expected).toBe(read);
  });

  it('a bendpoint dragged after a reconnect shown while moves by the keys wait to rest, through an Escape, still meets the reconnect as a conflict', async () => {
    await openLayeredView();
    const route = versionedRoute({}, { holdDryRun: true });
    const { sent, release } = route;
    const read = fixtures.views[LAYERED]?.versions[SERVING];
    const middle = middleOf(SERVING);
    pointer('pointerdown', middle.x, middle.y);
    pointer('pointerup', middle.x, middle.y);
    const end = pointsOf(SERVING).at(-1);
    if (end === undefined) {
      throw new Error('The connection is not drawn');
    }
    drag(end, { x: 440, y: 90 });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    // While the dry run is not answered: a move by the keys, and an Escape before the keys rest,
    // which leaves the moves to be reported once they rest.
    clickOn('Client');
    fireEvent.keyDown(canvasHost(), { key: 'ArrowDown' });
    fireEvent.keyDown(canvasHost(), { key: 'Escape' });
    release();
    // The reconnect is handed over, and so shown, while the moves still hold the scene; then
    // the moves are reported.
    await waitFor(() => {
      expect(route.answers.filter((each) => !each.dryRun)).toHaveLength(2);
    });
    bend(SERVING);
    await waitFor(() => {
      expect(notices()).toContainEqual(expect.stringContaining('was not done'));
    });
    expect(route.answers.map((each) => [each.type, each.dryRun, each.status])).toEqual([
      ['reconnect', true, 200],
      ['reconnect', false, 200],
      ['setBounds', false, 200],
      ['setBendpoints', false, 409],
    ]);
    // Built on the ends before the reconnect: it is not moved on over it.
    expect(bendpointsSent(sent[3])?.expected).toBe(read);
  });

  it('a bendpoint drag pressed while a turn reads its relationship, and released after it is shown, still meets the turn as a conflict', async () => {
    // The triggering relationship as the model has it, read once the test lets it through.
    let readAsked = false;
    let letRead: () => void = () => undefined;
    const readHeld = new Promise<void>((resolve) => {
      letRead = resolve;
    });
    server.use(
      http.get('*/api/models/:modelId/concepts/657', async () => {
        readAsked = true;
        await readHeld;
        return HttpResponse.json({
          ...fixtures.concepts['1381'],
          id: '657',
          type: 'TriggeringRelationship',
          name: '',
          label: 'Triggering relation',
          version: 'v-657',
          source: {
            id: '564',
            kind: 'element',
            type: 'BusinessProcess',
            name: 'Register',
            label: 'Register',
          },
          target: {
            id: '572',
            kind: 'element',
            type: 'BusinessProcess',
            name: 'Accept',
            label: 'Accept',
          },
        });
      }),
    );
    await openLayeredView();
    const route = versionedRoute({ '657': 'v-657' });
    const { sent, release } = route;
    const read = fixtures.views[LAYERED]?.versions[TRIGGERING];
    const middle = middleOf(TRIGGERING);
    pointer('pointerdown', middle.x, middle.y);
    pointer('pointerup', middle.x, middle.y);
    await choose({ clientX: middle.x, clientY: middle.y }, 'Invert Connection Direction');
    await waitFor(() => {
      expect(readAsked).toBe(true);
    });
    // Pressed on the scene before the turn, and moved, while its read is not answered.
    pointer('pointerdown', middle.x, middle.y);
    pointer('pointermove', middle.x - 20, middle.y + 10);
    letRead();
    // The turn is handed over, and so shown, while the drag is under way.
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    pointer('pointermove', middle.x - 40, middle.y + 20);
    pointer('pointerup', middle.x - 40, middle.y + 20);
    release();
    await waitFor(() => {
      expect(notices()).toContainEqual(expect.stringContaining('was not done'));
    });
    expect(route.answers.map((each) => [each.type, each.dryRun, each.status])).toEqual([
      ['invertRelationships', false, 200],
      ['setBendpoints', false, 409],
    ]);
    // Built on the ends before the turn: it is not moved on over it.
    expect(bendpointsSent(sent[1])?.expected).toBe(read);
  });

  it('a turn of the relationship, and then a bendpoint dragged on its connection', async () => {
    // The triggering relationship as the model has it, for the turn's read.
    server.use(
      http.get('*/api/models/:modelId/concepts/657', () =>
        HttpResponse.json({
          ...fixtures.concepts['1381'],
          id: '657',
          type: 'TriggeringRelationship',
          name: '',
          label: 'Triggering relation',
          version: 'v-657',
          source: {
            id: '564',
            kind: 'element',
            type: 'BusinessProcess',
            name: 'Register',
            label: 'Register',
          },
          target: {
            id: '572',
            kind: 'element',
            type: 'BusinessProcess',
            name: 'Accept',
            label: 'Accept',
          },
        }),
      ),
    );
    await openLayeredView();
    const route = versionedRoute({ '657': 'v-657' });
    const { sent, release } = route;
    const [from, to] = pointsOf(TRIGGERING);
    const middle = middleOf(TRIGGERING);
    pointer('pointerdown', middle.x, middle.y);
    pointer('pointerup', middle.x, middle.y);
    await choose({ clientX: middle.x, clientY: middle.y }, 'Invert Connection Direction');
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    // The view shows the turn at once: the line runs from Accept to Register.
    await waitFor(() => {
      expect(pointsOf(TRIGGERING)).toEqual([to, from]);
    });
    bend(TRIGGERING);
    release();
    await allMade(route, 2);
    expect(sent.map((each) => each.operation.type)).toEqual([
      'invertRelationships',
      'setBendpoints',
    ]);
    expect(bendpointsSent(sent[1])?.expected).toMatch(/^own-/);
  });

  /** The Layered View as stored with these objects at the default size of their figures (-1). */
  const withDefaultSize = (...ids: string[]) => {
    const content = JSON.parse(JSON.stringify(fixtures.views[LAYERED])) as {
      view: Record<string, unknown>;
    };
    const visit = (node: Record<string, unknown>) => {
      for (const child of (node.children as Record<string, unknown>[] | undefined) ?? []) {
        if (ids.includes(child.id as string)) {
          child.bounds = { ...(child.bounds as object), width: -1, height: -1 };
        }
        visit(child);
      }
    };
    visit(content.view);
    server.use(
      http.get(`*/api/models/:modelId/views/${LAYERED}`, () => HttpResponse.json(content)),
    );
  };

  it('Match Size of an object at its default size, and then a drag of it, keeps the matched size', async () => {
    const handleClaim = componentShowing('556');
    withDefaultSize(handleClaim.id);
    await openLayeredView();
    const route = versionedRoute();
    const { sent, release } = route;
    clickOn('Handle Claim');
    const at = clickOn('Client', { ctrlKey: true });
    await waitFor(() => {
      expect(heading()).toBe('(Multiple Selection)');
    });
    fireEvent.click(
      within(await openSubmenu(at, /^Position/)).getByRole('menuitem', { name: 'Match Size' }),
    );
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    const [change] = (sent[0]?.operation as { changes: { bounds: StoredBounds }[] }).changes;
    expect(change?.bounds).toMatchObject({ width: 90, height: 40 });
    dragComponent(handleClaim.id, 30, 0);
    release();
    await allMade(route, 2);
    const moved = expectationsOf(sent[1]?.operation).find(
      ({ target }) => target.id === handleClaim.id,
    ) as { bounds?: StoredBounds; expected: string } | undefined;
    // Not the default size of the view as read, which would undo the Match Size.
    expect(moved?.bounds).toEqual({ ...change?.bounds, x: (change?.bounds.x ?? 0) + 30 });
    expect(moved?.expected).toMatch(/^own-/);
  });

  it('Match Size of a child at its default size, and then Delete from View (keep children) of its group, keeps the matched size', async () => {
    const child = componentShowing('1226');
    const primary = componentShowing('1202');
    withDefaultSize(child.id);
    await openLayeredView();
    const route = versionedRoute();
    const { sent, release } = route;
    // The concepts of these objects are not among the fixtures, so the properties show no name.
    clickComponent(child.id);
    const at = clickComponent(primary.id, { ctrlKey: true });
    fireEvent.click(
      within(await openSubmenu(at, /^Position/)).getByRole('menuitem', { name: 'Match Size' }),
    );
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    const group = clickOn('External Business Services');
    await waitFor(() => {
      expect(heading()).toBe('External Business Services');
    });
    await choose(group, /^Delete from View \(keep/);
    release();
    await allMade(route, 2);
    const kept = (
      sent[1]?.operation as {
        operations: { type: string; moves?: { target: { id: string }; bounds: StoredBounds }[] }[];
      }
    ).operations[0]?.moves?.find(({ target }) => target.id === child.id);
    expect(kept?.bounds).toMatchObject({
      width: primary.bounds.width,
      height: primary.bounds.height,
    });
  });

  it('Cut shows the object gone at once', async () => {
    await openLayeredView();
    server.use(
      http.post(`*/api/models/:modelId/views/${LAYERED}/snapshot`, () =>
        HttpResponse.json({
          model: fixtures.MODEL_ID,
          viewClass: 'ArchimateDiagramModel',
          objects: [],
          connections: [],
          concepts: [],
          profiles: [],
        }),
      ),
    );
    const route = versionedRoute();
    const { sent, release } = route;
    const client = componentShowing('1337');
    clickOn('Client');
    await waitFor(() => {
      expect(heading()).toBe('Client (Business Actor)');
    });
    fireEvent.keyDown(canvasHost(), { key: 'x', ctrlKey: true });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation.type).toBe('delete');
    // Before its answer and before the view is read again.
    expect(drawnAt(client.id)).toBeUndefined();
    release();
    await allMade(route, 1);
    clearCopy();
  });

  it('Delete from Model shows what it takes along from the view at once', async () => {
    await openLayeredView();
    server.use(
      http.get('*/api/models/:modelId/versions', ({ request }) => {
        const ids = new URL(request.url).searchParams.getAll('ids');
        return HttpResponse.json({
          items: ids.map((id) => ({ target: { kind: 'concept', id }, version: `v-${id}` })),
          missing: [],
        });
      }),
    );
    const route = versionedRoute({ '1337': 'v-1337' }, { impact: recorded.deleteDryRun.impact });
    const { sent, release } = route;
    const client = componentShowing('1337');
    clickOn('Client');
    await waitFor(() => {
      expect(heading()).toBe('Client (Business Actor)');
    });
    fireEvent.keyDown(canvasHost(), { key: 'Delete', shiftKey: true });
    const dialog = await screen.findByRole('dialog', { name: 'Delete' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Yes' }));
    await waitFor(() => {
      expect(sent.filter((each) => each.dryRun !== true)).toHaveLength(1);
    });
    // The object and the connection of its assignment, before the answer and the read.
    expect(drawnAt(client.id)).toBeUndefined();
    expect(layer(1).some((node) => node.getAttribute('data-id') === '4140')).toBe(false);
    release();
    await allMade(route, 1);
  });

  it('Connection Router ▸ Manhattan shows at once, and Manual right after it is sent', async () => {
    await openLayeredView();
    const route = versionedRoute();
    const { sent, release } = route;
    const before = pointsOf(SERVING);
    const openRouter = async () => {
      fireEvent.contextMenu(canvas() ?? canvasHost(), { clientX: -50, clientY: -50 });
      const menu = await screen.findByRole('menu', { name: 'View menu' });
      fireEvent.click(within(menu).getByRole('menuitem', { name: /^Connection Router/ }));
      return screen.findByRole('menu', { name: 'Connection Router' });
    };
    fireEvent.click(within(await openRouter()).getByRole('menuitemradio', { name: 'Manhattan' }));
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    // Routed with Manhattan before the answer: the line is no longer the straight one.
    expect(pointsOf(SERVING)).not.toEqual(before);
    // Manual before the read: the view shows Manhattan, so it is sent.
    fireEvent.click(within(await openRouter()).getByRole('menuitemradio', { name: 'Manual' }));
    release();
    await allMade(route, 2);
    expect(sent[1]?.operation).toMatchObject({
      type: 'setConnectionRouter',
      connectionRouterType: 0,
      expected: expect.stringMatching(/^own-/) as unknown,
    });
  });

  it('an edit shown at once that waits behind a refused edit goes back when it is dropped', async () => {
    await openLayeredView();
    const handleClaim = componentShowing('556');
    const before = drawnAt(handleClaim.id);
    // The rename of the group is refused once its answer is released.
    const route = versionedRoute({}, { refuse: (body) => body.operation.type === 'rename' });
    const { sent, release } = route;
    const group = clickOn('External Business Services');
    await waitFor(() => {
      expect(heading()).toBe('External Business Services');
    });
    fireEvent.keyDown(canvasHost(), { key: 'F2' });
    const editor = document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Label"]');
    if (editor === null) {
      throw new Error('No label editor');
    }
    fireEvent.change(editor, { target: { value: 'Services' } });
    fireEvent.keyDown(editor, { key: 'Enter' });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(group).toBeTruthy();
    // Align Left while the rename waits for its answer: shown at once, not handed over yet.
    clickOn('Handle Claim');
    const at = clickOn('Client', { ctrlKey: true });
    await waitFor(() => {
      expect(heading()).toBe('(Multiple Selection)');
    });
    fireEvent.click(
      within(await openSubmenu(at, /^Position/)).getByRole('menuitem', { name: 'Align Left' }),
    );
    await waitFor(() => {
      expect(drawnAt(handleClaim.id)).not.toEqual(before);
    });
    // The read after the refusal does not come back, so the scene shown is the engine's own.
    server.use(
      http.get('*/api/models/:modelId/views/:viewId', () => new Promise<never>(() => undefined)),
    );
    release();
    await waitFor(() => {
      expect(notices()).toContainEqual(expect.stringContaining('Rename was not done'));
    });
    await waitFor(() => {
      expect(drawnAt(handleClaim.id)).toEqual(before);
    });
    expect(sent.map((each) => each.operation.type)).toEqual(['rename']);
  });

  it('a refused reconnect goes back to the scene before the edits shown while it waited', async () => {
    await openLayeredView();
    const handleClaim = componentShowing('556');
    const before = drawnAt(handleClaim.id);
    const route = versionedRoute(
      {},
      { holdDryRun: true, refuse: (body) => body.operation.type === 'reconnect' },
    );
    const { sent, release } = route;
    const middle = middleOf(SERVING);
    pointer('pointerdown', middle.x, middle.y);
    pointer('pointerup', middle.x, middle.y);
    const end = pointsOf(SERVING).at(-1);
    if (end === undefined) {
      throw new Error('The connection is not drawn');
    }
    drag(end, { x: 440, y: 90 });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    // Align Left while the reconnect waits for its dry run: shown at once, behind it.
    clickOn('Handle Claim');
    const at = clickOn('Client', { ctrlKey: true });
    await waitFor(() => {
      expect(heading()).toBe('(Multiple Selection)');
    });
    fireEvent.click(
      within(await openSubmenu(at, /^Position/)).getByRole('menuitem', { name: 'Align Left' }),
    );
    await waitFor(() => {
      expect(drawnAt(handleClaim.id)).not.toEqual(before);
    });
    server.use(
      http.get('*/api/models/:modelId/views/:viewId', () => new Promise<never>(() => undefined)),
    );
    release();
    await waitFor(() => {
      expect(notices()).toContainEqual(expect.stringContaining('was not done'));
    });
    // Neither the reconnect nor the Align that was dropped with it stays on the screen.
    await waitFor(() => {
      expect(drawnAt(handleClaim.id)).toEqual(before);
    });
    expect(sent.filter((each) => each.dryRun !== true).map((each) => each.operation.type)).toEqual([
      'reconnect',
    ]);
  });

  it('a refused reconnect that was shown during a drag goes back to the scene before the drag', async () => {
    await openLayeredView();
    const handleClaim = componentShowing('556').id;
    const before = drawnAt(handleClaim);
    const route = versionedRoute(
      {},
      { holdDryRun: true, refuse: (body) => body.operation.type === 'reconnect' },
    );
    reconnectServing();
    await waitFor(() => {
      expect(route.sent).toHaveLength(1);
    });
    // The drag began before the reconnect shows, and goes on over it.
    const at = { x: (before?.x ?? 0) + 20, y: (before?.y ?? 0) + 20 };
    pointer('pointerdown', at.x, at.y);
    pointer('pointermove', at.x + 60, at.y + 40);
    await waitFor(() => {
      expect(drawnAt(handleClaim)).not.toEqual(before);
    });
    readsHang();
    route.release();
    await waitFor(() => {
      expect(notices()).toContainEqual(expect.stringContaining('was not done'));
    });
    expect(drawnAt(handleClaim)).toEqual(before);
  });

  it.each([
    ['a new object behind it is refused', true],
    ['the drag ends without a result', false],
  ])(
    'a reconnect that is shown during a drag leaves nothing of the drag on the screen when %s',
    async (_how, refused) => {
      await openLayeredView();
      const handleClaim = componentShowing('556').id;
      const before = drawnAt(handleClaim);
      const line = pointsOf(SERVING);
      const route = versionedRoute(
        {},
        { holdDryRun: true, refuse: (body) => body.operation.type === 'addComponents' },
      );
      reconnectServing();
      await waitFor(() => {
        expect(route.sent).toHaveLength(1);
      });
      if (refused) {
        // It waits for the reconnect. The tool is put away after it.
        createNoteAt(620, 230);
        await nextTask();
      }
      const at = { x: (before?.x ?? 0) + 20, y: (before?.y ?? 0) + 20 };
      pointer('pointerdown', at.x, at.y);
      pointer('pointermove', at.x + 60, at.y + 40);
      await waitFor(() => {
        expect(drawnAt(handleClaim)).not.toEqual(before);
      });
      readsHang();
      route.release();
      if (refused) {
        await waitFor(() => {
          expect(notices()).toContainEqual(expect.stringContaining('was not done'));
        });
      } else {
        await waitFor(() => {
          expect(route.answers.filter(({ dryRun }) => !dryRun)).toHaveLength(1);
        });
        pointer('pointercancel', at.x + 60, at.y + 40);
      }
      expect(drawnAt(handleClaim)).toEqual(before);
      expect(pointsOf(SERVING)).not.toEqual(line);
    },
  );

  it('a turn of a relationship right after an own turn of it reads the ends that the first stored', async () => {
    await openLayeredView();
    const route = versionedRoute({ '657': 'v-657' });
    const { sent, release } = route;
    // The triggering relationship as the model stores it: turned once for each turn answered.
    const register = { id: '564', kind: 'element', type: 'BusinessProcess', name: 'Register' };
    const accept = { id: '572', kind: 'element', type: 'BusinessProcess', name: 'Accept' };
    server.use(
      http.get('*/api/models/:modelId/concepts/657', () => {
        const turns = route.answers.filter(
          (each) => each.type === 'invertRelationships' && !each.dryRun && each.status === 200,
        ).length;
        const [source, target] = turns % 2 === 0 ? [register, accept] : [accept, register];
        return HttpResponse.json({
          ...fixtures.concepts['1381'],
          id: '657',
          type: 'TriggeringRelationship',
          name: '',
          label: 'Triggering relation',
          version: route.versions.get('concept:657'),
          source: { ...source, label: source.name },
          target: { ...target, label: target.name },
        });
      }),
    );
    const [from, to] = pointsOf(TRIGGERING);
    const turn = async () => {
      const middle = middleOf(TRIGGERING);
      pointer('pointerdown', middle.x, middle.y);
      pointer('pointerup', middle.x, middle.y);
      await choose({ clientX: middle.x, clientY: middle.y }, 'Invert Connection Direction');
    };
    await turn();
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    await waitFor(() => {
      expect(pointsOf(TRIGGERING)).toEqual([to, from]);
    });
    // Again, before the first turn is answered and before the view is read again. The answer waits
    // a task more, so that a read of the second turn that does not wait for it would come first and
    // meet the ends before the first turn as a conflict; what passes does not depend on that wait.
    await turn();
    await new Promise((resolve) => setTimeout(resolve, 0));
    release();
    await allMade(route, 2);
    expect(sent.map((each) => each.operation.type)).toEqual([
      'invertRelationships',
      'invertRelationships',
    ]);
    expect(expectationsOf(sent[1]?.operation)[0]?.expected).toMatch(/^own-/);
    // Shown at once again: back from Register to Accept.
    await waitFor(() => {
      expect(pointsOf(TRIGGERING)).toEqual([from, to]);
    });
  });

  /** The reads of the view from now on do not come back, so the scene shown is the engine's own. */
  const readsHang = () => {
    server.use(
      http.get('*/api/models/:modelId/views/:viewId', () => new Promise<never>(() => undefined)),
    );
  };
  /**
   * The reads of the view come back again, as stored without an edit of the test: for a gesture that
   * reads the view itself in its turn, as after an Undo (#603).
   */
  const readsAnswer = () => {
    server.use(
      http.get('*/api/models/:modelId/views/:viewId', ({ params }) =>
        HttpResponse.json(fixtures.views[params.viewId as string]),
      ),
    );
  };
  /** The bounds that an edit sent for a component, with the version it expected. */
  const boundsSent = (body: OperationRequest | undefined, id: string) =>
    expectationsOf(body?.operation).find(({ target }) => target.id === id) as
      { bounds?: StoredBounds; expected: string } | undefined;
  /** Whether the target end of the serving relationship's line is on Client's outline. */
  const servingEndsOnClient = () => {
    const client = componentShowing('1337');
    const last = pointsOf(SERVING).at(-1);
    const left = client.bounds.x + client.parentBounds.x;
    const top = client.bounds.y + client.parentBounds.y;
    return (
      last !== undefined &&
      last.x >= left - 1 &&
      last.x <= left + client.bounds.width + 1 &&
      last.y >= top - 1 &&
      last.y <= top + client.bounds.height + 1
    );
  };
  /** Drags the target end of the serving relationship's line, on Insurant, onto Client. */
  const reconnectServing = () => {
    const middle = middleOf(SERVING);
    pointer('pointerdown', middle.x, middle.y);
    pointer('pointerup', middle.x, middle.y);
    const end = pointsOf(SERVING).at(-1);
    if (end === undefined) {
      throw new Error('The connection is not drawn');
    }
    drag(end, { x: 440, y: 90 });
  };

  it('a read after Match Size of an object at its default size takes the size that it stores', async () => {
    const handleClaim = componentShowing('556');
    withDefaultSize(handleClaim.id);
    await openLayeredView();
    const route = versionedRoute();
    const { sent, release } = route;
    // The read after the Match Size: Handle Claim at its default size again, as after another
    // user's Default Size, and moved, so that the test sees when the read is shown.
    const reread = JSON.parse(JSON.stringify(fixtures.views[LAYERED])) as {
      view: Record<string, unknown>;
      versions: Record<string, string>;
    };
    const visit = (node: Record<string, unknown>) => {
      for (const child of (node.children as Record<string, unknown>[] | undefined) ?? []) {
        if (child.id === handleClaim.id) {
          child.bounds = {
            x: handleClaim.bounds.x + 50,
            y: handleClaim.bounds.y,
            width: -1,
            height: -1,
          };
        }
        visit(child);
      }
    };
    visit(reread.view);
    clickOn('Handle Claim');
    const at = clickOn('Client', { ctrlKey: true });
    await waitFor(() => {
      expect(heading()).toBe('(Multiple Selection)');
    });
    server.use(
      http.get(`*/api/models/:modelId/views/${LAYERED}`, () =>
        HttpResponse.json({
          ...reread,
          versions: Object.fromEntries(
            Object.keys(reread.versions).map((id) => [
              id,
              route.versions.get(`component:${id}`) ?? '',
            ]),
          ),
        }),
      ),
    );
    fireEvent.click(
      within(await openSubmenu(at, /^Position/)).getByRole('menuitem', { name: 'Match Size' }),
    );
    release();
    await allMade(route, 1);
    await waitFor(() => {
      expect(drawnAt(handleClaim.id)).toEqual({
        x: handleClaim.bounds.x + 50 + handleClaim.parentBounds.x,
        y: handleClaim.bounds.y + handleClaim.parentBounds.y,
      });
    });
    dragComponent(handleClaim.id, 30, 0);
    await allMade(route, 2);
    // What the read stores, not the size that the Match Size stored before it.
    expect(boundsSent(sent[1], handleClaim.id)?.bounds).toEqual({
      x: handleClaim.bounds.x + 80,
      y: handleClaim.bounds.y,
      width: -1,
      height: -1,
    });
  });

  it('a drag after a refused Match Size of an object at its default size keeps the default size', async () => {
    const handleClaim = componentShowing('556');
    withDefaultSize(handleClaim.id);
    await openLayeredView();
    let refusedOnce = false;
    const route = versionedRoute(
      {},
      {
        refuse: () => {
          const refuse = !refusedOnce;
          refusedOnce = true;
          return refuse;
        },
      },
    );
    const { sent, release } = route;
    clickOn('Handle Claim');
    const at = clickOn('Client', { ctrlKey: true });
    await waitFor(() => {
      expect(heading()).toBe('(Multiple Selection)');
    });
    fireEvent.click(
      within(await openSubmenu(at, /^Position/)).getByRole('menuitem', { name: 'Match Size' }),
    );
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    readsHang();
    release();
    await waitFor(() => {
      expect(notices()).toContainEqual(expect.stringContaining('was not done'));
    });
    // Before the view is read again, on the scene before the Match Size.
    dragComponent(handleClaim.id, 30, 0);
    await waitFor(() => {
      expect(route.answers).toHaveLength(2);
    });
    expect(route.answers.map((each) => each.status)).toEqual([409, 200]);
    expect(boundsSent(sent[1], handleClaim.id)?.bounds).toEqual({
      x: handleClaim.bounds.x + 30,
      y: handleClaim.bounds.y,
      width: -1,
      height: -1,
    });
  });

  it('a refused Align made while a reconnect waited for its dry run keeps the stored reconnect drawn', async () => {
    await openLayeredView();
    const handleClaim = componentShowing('556');
    const before = drawnAt(handleClaim.id);
    const route = versionedRoute(
      {},
      { holdDryRun: true, refuse: (body) => body.operation.type !== 'reconnect' },
    );
    const { sent, release } = route;
    reconnectServing();
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    // Align Left while the reconnect waits for its dry run: shown at once, behind it.
    clickOn('Handle Claim');
    const at = clickOn('Client', { ctrlKey: true });
    await waitFor(() => {
      expect(heading()).toBe('(Multiple Selection)');
    });
    fireEvent.click(
      within(await openSubmenu(at, /^Position/)).getByRole('menuitem', { name: 'Align Left' }),
    );
    await waitFor(() => {
      expect(drawnAt(handleClaim.id)).not.toEqual(before);
    });
    readsHang();
    release();
    await waitFor(() => {
      expect(route.answers.filter((each) => !each.dryRun)).toHaveLength(2);
    });
    expect(route.answers.map((each) => [each.type, each.dryRun, each.status])).toEqual([
      ['reconnect', true, 200],
      ['reconnect', false, 200],
      ['setBounds', false, 409],
    ]);
    // The Align goes back; the reconnect, which the model stored, stays on the screen.
    await waitFor(() => {
      expect(drawnAt(handleClaim.id)).toEqual(before);
    });
    expect(servingEndsOnClient()).toBe(true);
  });

  it('a drag made while a reconnect waited for its dry run goes back when the reconnect is refused', async () => {
    await openLayeredView();
    const handleClaim = componentShowing('556');
    const before = drawnAt(handleClaim.id);
    const route = versionedRoute(
      {},
      { holdDryRun: true, refuse: (body) => body.operation.type === 'reconnect' },
    );
    const { sent, release } = route;
    reconnectServing();
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    dragComponent(handleClaim.id, 30, 0);
    await waitFor(() => {
      expect(drawnAt(handleClaim.id)).toEqual({ x: (before?.x ?? 0) + 30, y: before?.y });
    });
    readsHang();
    release();
    await waitFor(() => {
      expect(notices()).toContainEqual(expect.stringContaining('was not done'));
    });
    // Neither the reconnect nor the drag that was dropped with it stays on the screen.
    await waitFor(() => {
      expect(drawnAt(handleClaim.id)).toEqual(before);
    });
    expect(servingEndsOnClient()).toBe(false);
    expect(sent.filter((each) => each.dryRun !== true).map((each) => each.operation.type)).toEqual([
      'reconnect',
    ]);
  });

  it('a refused reconnect after a stored drag keeps the drag drawn', async () => {
    await openLayeredView();
    const handleClaim = componentShowing('556');
    const before = drawnAt(handleClaim.id);
    const route = versionedRoute({}, { refuse: (body) => body.operation.type === 'reconnect' });
    const { sent, release } = route;
    readsHang();
    dragComponent(handleClaim.id, 30, 0);
    release();
    await allMade(route, 1);
    // Before the view is read again.
    reconnectServing();
    await waitFor(() => {
      expect(notices()).toContainEqual(expect.stringContaining('was not done'));
    });
    expect(sent.filter((each) => each.dryRun !== true).map((each) => each.operation.type)).toEqual([
      'setBounds',
      'reconnect',
    ]);
    // The reconnect goes back; the drag, which the model stored, stays on the screen.
    await waitFor(() => {
      expect(servingEndsOnClient()).toBe(false);
    });
    expect(drawnAt(handleClaim.id)).toEqual({ x: (before?.x ?? 0) + 30, y: before?.y });
  });

  /**
   * From now on, the view as read holds `object` as the last child of `containerId` (or of the
   * view), with its version, as the app-api stores it once the edit that added it is answered; the
   * route expects that version too (#476). `object` may name the objects at each read, in order.
   */
  const readsWithNew = (
    route: { readonly versions: Map<string, string> },
    containerId: string | undefined,
    object: Record<string, unknown> | (() => readonly Record<string, unknown>[]),
  ) => {
    server.use(
      http.get(`*/api/models/:modelId/views/${LAYERED}`, () =>
        HttpResponse.json(
          withNew(route, containerId, typeof object === 'function' ? object() : [object]),
        ),
      ),
    );
  };
  /**
   * The view as read with `objects` as the last children of `containerId` (`readsWithNew`), added to
   * `content` when it is given (a view as read by an earlier call), else to the view's fixture.
   */
  const withNew = (
    route: { readonly versions: Map<string, string> },
    containerId: string | undefined,
    objects: readonly Record<string, unknown>[],
    content = JSON.parse(JSON.stringify(fixtures.views[LAYERED])) as {
      view: Record<string, unknown>;
      versions: Record<string, string>;
    },
  ) => {
    const find = (node: Record<string, unknown>): Record<string, unknown> | undefined => {
      if (node.id === containerId) {
        return node;
      }
      for (const child of (node.children as Record<string, unknown>[] | undefined) ?? []) {
        const found = find(child);
        if (found !== undefined) {
          return found;
        }
      }
      return undefined;
    };
    const container = containerId === undefined ? content.view : find(content.view);
    if (container === undefined) {
      throw new Error(`No container ${String(containerId)}`);
    }
    container.children = [...((container.children as unknown[] | undefined) ?? []), ...objects];
    for (const object of objects) {
      const id = object.id as string;
      // The version that it was stored with, until an edit changes it.
      const version = route.versions.get(`component:${id}`) ?? 'new-1';
      content.versions = { ...content.versions, [id]: version };
      route.versions.set(`component:${id}`, version);
    }
    return content;
  };
  /** A note of the palette at a point, where the view draws it, in the container there. */
  const createNoteAt = (x: number, y: number) => {
    fireEvent.click(
      within(screen.getByRole('complementary', { name: 'Palette' })).getByRole('button', {
        name: 'Note',
      }),
    );
    for (const type of ['pointerdown', 'pointerup']) {
      canvas()?.dispatchEvent(
        new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, clientX: x, clientY: y }),
      );
    }
  };
  /** The object that an addComponents adds, as it sends it. */
  const addedObject = (body: OperationRequest | undefined) =>
    (body?.operation as { components: { object: Record<string, unknown> }[] }).components[0]
      ?.object ?? {};

  it('Order ▸ Bring to Front right after a new object in the container counts it, as Archi does (#476)', async () => {
    await openLayeredView();
    // The children of External Business Services, in the stored order.
    const first = componentShowing('1226');
    const second = componentShowing('1202');
    const third = componentShowing('1214');
    const route = versionedRoute();
    const { sent, release } = route;
    // A note in the group, where it has room, and its answer held.
    createNoteAt(620, 230);
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    const note = addedObject(sent[0]);
    expect(sent[0]?.operation).toMatchObject({
      type: 'addComponents',
      components: [{ container: { kind: 'component', id: '4073' } }],
    });
    const at = clickComponent(first.id);
    fireEvent.click(
      within(await openSubmenu(at, /^Order/)).getByRole('menuitem', { name: 'Bring to Front' }),
    );
    // It waits for the edit that adds the new object.
    await nextTask();
    expect(sent).toHaveLength(1);
    readsWithNew(route, '4073', note);
    release();
    await allMade(route, 2);
    const positions = (
      sent[1]?.operation as { changes: { target: { id: string }; position: number }[] }
    ).changes.map(({ target, position }) => [target.id, position]);
    // Archi: the note is the last child when the first is brought to the front.
    expect(positions).toEqual([
      [second.id, 0],
      [third.id, 1],
      [note.id, 2],
      [first.id, 3],
    ]);
  });

  it("Order ▸ Bring to Front right after the Magic Connector's new element in the container counts it, as Archi does (#476)", async () => {
    await openLayeredView();
    // The children of External Business Services, in the stored order.
    const first = componentShowing('1226');
    const second = componentShowing('1202');
    const third = componentShowing('1214');
    const route = versionedRoute();
    const { sent, release } = route;
    server.use(
      http.get('*/api/models/:modelId/concepts/:conceptId/relations', () =>
        HttpResponse.json({ items: [] }),
      ),
    );
    // From Client to empty space in the group, and a new Business Object there.
    fireEvent.click(
      within(screen.getByRole('complementary', { name: 'Palette' })).getByRole('button', {
        name: 'Magic Connector',
      }),
    );
    for (const [x, y] of [
      [435, 83],
      [620, 230],
    ] as const) {
      for (const type of ['pointerdown', 'pointerup']) {
        canvas()?.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            button: 0,
            pointerId: 1,
            clientX: x,
            clientY: y,
          }),
        );
      }
    }
    const menu = await screen.findByRole('menu', { name: 'Magic Connector' });
    fireEvent.click(within(menu).getByRole('menuitem', { name: /^Associated to\W*$/ }));
    fireEvent.click(await screen.findByRole('menuitem', { name: /^Business\W*$/ }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Business Object' }));
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    const element = (
      sent[0]?.operation as {
        operations: {
          components?: { container: unknown; object: Record<string, unknown> }[];
        }[];
      }
    ).operations
      .flatMap((each) => each.components ?? [])
      .find(({ object }) => object.eClass === 'DiagramModelArchimateObject');
    expect(element?.container).toEqual({ kind: 'component', id: '4073' });
    const at = clickComponent(first.id);
    fireEvent.click(
      within(await openSubmenu(at, /^Order/)).getByRole('menuitem', { name: 'Bring to Front' }),
    );
    // It waits for the edit that adds the new element.
    await nextTask();
    expect(sent).toHaveLength(1);
    readsWithNew(route, '4073', element?.object ?? {});
    release();
    await allMade(route, 2);
    const positions = (
      sent[1]?.operation as { changes: { target: { id: string }; position: number }[] }
    ).changes.map(({ target, position }) => [target.id, position]);
    // Archi: the new element is the last child when the first is brought to the front.
    expect(positions).toEqual([
      [second.id, 0],
      [third.id, 1],
      [element?.object.id, 2],
      [first.id, 3],
    ]);
  });

  it('Order ▸ Bring to Front right after a paste counts the pasted object, as Archi does (#476)', async () => {
    await openLayeredView();
    onTestFinished(clearCopy);
    const client = componentShowing('1337');
    server.use(
      http.post(`*/api/models/:modelId/views/${LAYERED}/snapshot`, () =>
        HttpResponse.json({
          model: fixtures.MODEL_ID,
          viewClass: 'ArchimateDiagramModel',
          objects: [
            {
              eClass: 'DiagramModelArchimateObject',
              id: client.id,
              archimateElement: '1337',
              bounds: { eClass: 'Bounds', ...client.bounds },
            },
          ],
          connections: [],
          concepts: [],
          profiles: [],
        } satisfies CopySnapshot),
      ),
    );
    const route = versionedRoute();
    const { sent, release } = route;
    clickOn('Client');
    await waitFor(() => {
      expect(heading()).toBe('Client (Business Actor)');
    });
    fireEvent.keyDown(canvasHost(), { key: 'c', ctrlKey: true });
    await waitFor(() => {
      expect(heldCopy()).toBeDefined();
    });
    fireEvent.keyDown(canvasHost(), { key: 'v', ctrlKey: true });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation.type).toBe('paste');
    // The first group of the view, at the back.
    const at = clickOn('External Application Services');
    await waitFor(() => {
      expect(heading()).toBe('External Application Services');
    });
    fireEvent.click(
      within(await openSubmenu(at, /^Order/)).getByRole('menuitem', { name: 'Bring to Front' }),
    );
    await nextTask();
    expect(sent).toHaveLength(1);
    const pasted = {
      eClass: 'DiagramModelArchimateObject',
      id: 'pasted-client',
      archimateElement: '1337',
      bounds: { eClass: 'Bounds', x: 400, y: 1300, width: 90, height: 40 },
    };
    readsWithNew(route, undefined, pasted);
    release();
    await allMade(route, 2);
    const positions = (
      sent[1]?.operation as { changes: { target: { id: string }; position: number }[] }
    ).changes.map(({ target }) => target.id);
    // Archi: the group goes in front of the pasted object too.
    expect(positions.slice(-2)).toEqual([pasted.id, '4096']);
    expect(positions).toHaveLength(8);
  });

  it('Delete from View (keep children) right after a new child takes the new child along, as Archi does (#476)', async () => {
    await openLayeredView();
    const route = versionedRoute();
    const { sent, release } = route;
    createNoteAt(620, 230);
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    const note = addedObject(sent[0]);
    const at = clickOn('External Business Services');
    await waitFor(() => {
      expect(heading()).toBe('External Business Services');
    });
    await choose(at, /^Delete from View \(keep/);
    await nextTask();
    expect(sent).toHaveLength(1);
    readsWithNew(route, '4073', note);
    release();
    await allMade(route, 2);
    const { operations } = sent[1]?.operation as { operations: readonly unknown[] };
    const moves = operations[0] as {
      moves: { target: { id: string }; container: { kind: string } }[];
    };
    const deleted = operations[1] as { targets: { target: { id: string } }[] };
    // Every child goes to the view, the new note among them, and then the group leaves it.
    expect(moves.moves.map((move) => move.target.id)).toEqual([
      componentShowing('1226').id,
      componentShowing('1202').id,
      componentShowing('1214').id,
      note.id,
    ]);
    expect(moves.moves.every((move) => move.container.kind === 'view')).toBe(true);
    expect(deleted.targets.map((each) => each.target.id)).toEqual(['4073']);
  });

  /** Order ▸ Bring to Front of a component, as the view's menu asks for it. */
  const bringToFront = async (id: string) => {
    const at = clickComponent(id);
    fireEvent.click(
      within(await openSubmenu(at, /^Order/)).getByRole('menuitem', { name: 'Bring to Front' }),
    );
  };
  /** The targets of a reorderComponents as sent, in its order. */
  const reorderedIds = (body: OperationRequest | undefined) =>
    (body?.operation as { changes: { target: { id: string }; position: number }[] }).changes.map(
      ({ target, position }) => [target.id, position],
    );

  /** The objects of the view in the order in which it draws them, the last in front. */
  const paintOrder = () => layer(0).map((node) => node.getAttribute('data-id'));
  /** The types of the operations sent, in their order. */
  const types = (sent: readonly OperationRequest[]) => sent.map((body) => body.operation.type);

  it('Order ▸ right after a new object that is refused is not made, and the notice counts it (#476)', async () => {
    await openLayeredView();
    const first = componentShowing('1226');
    const route = versionedRoute({}, { refuse: (body) => body.operation.type === 'addComponents' });
    const { sent, release } = route;
    createNoteAt(620, 230);
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    await bringToFront(first.id);
    await nextTask();
    expect(sent).toHaveLength(1);
    release();
    // Asked for after the refused edit, waiting for its new object: it comes after the refused edit
    // in the view's order, so it is dropped with it.
    await waitFor(() => {
      expect(notices()).toContainEqual(
        expect.stringContaining('The edit of this view after it was not done either.'),
      );
    });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(sent).toHaveLength(1);
  });

  it('Order ▸ waiting for a new object is dropped with it when an edit before both is refused (#476)', async () => {
    await openLayeredView();
    const first = componentShowing('1226');
    // The drag is held and refused; nothing else is.
    const route = versionedRoute({}, { refuse: (body) => body.operation.type !== 'addComponents' });
    const { sent, release } = route;
    dragComponent(first.id, 12, 12);
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    createNoteAt(620, 230);
    await nextTask();
    await bringToFront(componentShowing('1202').id);
    await nextTask();
    release();
    // The note and the Order were asked for on the dragged scene: neither is made.
    await waitFor(() => {
      expect(notices()).toContainEqual(
        expect.stringContaining('The 2 edits of this view after it were not done either.'),
      );
    });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(sent).toHaveLength(1);
  });

  it('Order ▸ does not count a new object asked for after it, which is stored after it, as Archi does (#476, #510)', async () => {
    await openLayeredView();
    const first = componentShowing('1226');
    const second = componentShowing('1202');
    const third = componentShowing('1214');
    const route = versionedRoute();
    const { sent, release } = route;
    createNoteAt(620, 230);
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    await bringToFront(first.id);
    // A second note in the group, asked for after the Order and before the first note is shown.
    createNoteAt(620, 230);
    await nextTask();
    expect(sent).toHaveLength(1);
    readsWithNew(route, '4073', () =>
      sent
        .filter((body) => body.operation.type === 'addComponents')
        .map((body) => addedObject(body)),
    );
    release();
    await allMade(route, 3);
    // Archi: the first is brought in front of the first note, and the second note, added after
    // that, comes in front of it, at the end.
    expect(types(sent)).toEqual(['addComponents', 'reorderComponents', 'addComponents']);
    expect(reorderedIds(sent[1])).toEqual([
      [second.id, 0],
      [third.id, 1],
      [addedObject(sent[0]).id, 2],
      [first.id, 3],
    ]);
  });

  it('Order ▸ right after a paste that waits for its copy counts the pasted object (#476)', async () => {
    await openLayeredView();
    onTestFinished(clearCopy);
    const client = componentShowing('1337');
    let copied: () => void = () => undefined;
    const copyHeld = new Promise<void>((resolve) => {
      copied = resolve;
    });
    server.use(
      http.post(`*/api/models/:modelId/views/${LAYERED}/snapshot`, async () => {
        await copyHeld;
        return HttpResponse.json({
          model: fixtures.MODEL_ID,
          viewClass: 'ArchimateDiagramModel',
          objects: [
            {
              eClass: 'DiagramModelArchimateObject',
              id: client.id,
              archimateElement: '1337',
              bounds: { eClass: 'Bounds', ...client.bounds },
            },
          ],
          connections: [],
          concepts: [],
          profiles: [],
        } satisfies CopySnapshot);
      }),
    );
    const route = versionedRoute();
    const { sent, release } = route;
    clickOn('Client');
    await waitFor(() => {
      expect(heading()).toBe('Client (Business Actor)');
    });
    fireEvent.keyDown(canvasHost(), { key: 'c', ctrlKey: true });
    // The paste waits for the copy, which is still being read.
    fireEvent.keyDown(canvasHost(), { key: 'v', ctrlKey: true });
    const at = clickOn('External Application Services');
    await waitFor(() => {
      expect(heading()).toBe('External Application Services');
    });
    fireEvent.click(
      within(await openSubmenu(at, /^Order/)).getByRole('menuitem', { name: 'Bring to Front' }),
    );
    await nextTask();
    expect(sent).toHaveLength(0);
    copied();
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation.type).toBe('paste');
    const pasted = {
      eClass: 'DiagramModelArchimateObject',
      id: 'pasted-client',
      archimateElement: '1337',
      bounds: { eClass: 'Bounds', x: 400, y: 1300, width: 90, height: 40 },
    };
    readsWithNew(route, undefined, pasted);
    release();
    await allMade(route, 2);
    expect(
      reorderedIds(sent[1])
        .map(([id]) => id)
        .slice(-2),
    ).toEqual([pasted.id, '4096']);
  });

  /**
   * The copy of Client, answered once `held` settles (at once without it), and the object that a
   * paste of it adds, as the view reads it then.
   */
  const copyOfClient = (held?: Promise<void>) => {
    const client = componentShowing('1337');
    server.use(
      http.post(`*/api/models/:modelId/views/${LAYERED}/snapshot`, async () => {
        await held;
        return HttpResponse.json({
          model: fixtures.MODEL_ID,
          viewClass: 'ArchimateDiagramModel',
          objects: [
            {
              eClass: 'DiagramModelArchimateObject',
              id: client.id,
              archimateElement: '1337',
              bounds: { eClass: 'Bounds', ...client.bounds },
            },
          ],
          connections: [],
          concepts: [],
          profiles: [],
        } satisfies CopySnapshot);
      }),
    );
    return {
      eClass: 'DiagramModelArchimateObject',
      id: 'pasted-client',
      archimateElement: '1337',
      bounds: { eClass: 'Bounds', x: 400, y: 1300, width: 90, height: 40 },
    };
  };
  /** Selects Client and copies it. */
  const copyClient = async () => {
    clickOn('Client');
    await waitFor(() => {
      expect(heading()).toBe('Client (Business Actor)');
    });
    fireEvent.keyDown(canvasHost(), { key: 'c', ctrlKey: true });
  };
  /** Order ▸ Bring to Front of the first group of the view, which is at the back. */
  const groupToFront = async () => {
    const at = clickOn('External Application Services');
    await waitFor(() => {
      expect(heading()).toBe('External Application Services');
    });
    fireEvent.click(
      within(await openSubmenu(at, /^Order/)).getByRole('menuitem', { name: 'Bring to Front' }),
    );
  };

  it('a new object asked for after Order ▸ is stored after it, also when both wait behind an earlier paste (#476, #498, #510)', async () => {
    await openLayeredView();
    onTestFinished(clearCopy);
    let copied: () => void = () => undefined;
    const pasted = copyOfClient(
      new Promise<void>((resolve) => {
        copied = resolve;
      }),
    );
    const route = versionedRoute({}, { pasted: [pasted.id] });
    const { sent, release } = route;
    await copyClient();
    // The paste waits for the copy, which is still being read, in its place in the view's order;
    // the Order waits for the paste's objects.
    fireEvent.keyDown(canvasHost(), { key: 'v', ctrlKey: true });
    await groupToFront();
    // A note on the view, asked for after the Order: it waits behind both.
    createNoteAt(800, 300);
    expect(sent).toHaveLength(0);
    copied();
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    readsWithNew(route, undefined, pasted);
    release();
    await allMade(route, 3);
    expect(types(sent)).toEqual(['paste', 'reorderComponents', 'addComponents']);
    // Archi: the group in front of the pasted object, and the note, added after that, in front of
    // the group. Every child of the view that the Order counts gets its place.
    const changes = reorderedIds(sent[1]);
    expect(changes.map(([id]) => id).slice(-2)).toEqual([pasted.id, '4096']);
    expect(changes.map(([, position]) => position)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(sent[2]?.operation).toMatchObject({
      type: 'addComponents',
      components: [{ container: { kind: 'view' } }],
    });
  });

  it('a refusal drops a paste that waits for its copy and an Order that waits for the paste, each counted once (#476, #498)', async () => {
    await openLayeredView();
    onTestFinished(clearCopy);
    let copied: () => void = () => undefined;
    copyOfClient(
      new Promise<void>((resolve) => {
        copied = resolve;
      }),
    );
    // The drag is held and refused; nothing else is.
    const route = versionedRoute(
      {},
      { refuse: (body) => body.operation.type !== 'reorderComponents' },
    );
    const { sent, release } = route;
    dragComponent(componentShowing('1226').id, 12, 12);
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    await copyClient();
    // The paste holds its place behind the drag while the copy is read; the Order waits for it.
    fireEvent.keyDown(canvasHost(), { key: 'v', ctrlKey: true });
    await groupToFront();
    await nextTask();
    release();
    await waitFor(() => {
      expect(notices()).toContainEqual(
        expect.stringContaining('The 2 edits of this view after it were not done either.'),
      );
    });
    copied();
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(sent).toHaveLength(1);
    // The dropped paste adds nothing that a read has to show: an Order asked for now is made.
    await groupToFront();
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    expect(sent[1]?.operation.type).toBe('reorderComponents');
  });

  /** The addComponents sent, in their order. */
  const adds = (sent: readonly OperationRequest[]) =>
    sent.filter((body) => body.operation.type === 'addComponents');
  /** The container that an addComponents adds to, as it sends it. */
  const addedTo = (body: OperationRequest | undefined) =>
    (body?.operation as { components: { container: { kind: string; id?: string } }[] })
      .components[0]?.container.id;

  // The children of External Business Services are stored as 1226, 1202, 1214; the menu offers
  // Bring Forward of an object only while the scene shows one in front of it.
  it.each([
    ['Bring Forward', '1202', ['1226', '1214', '1202', 'note']],
    ['Send Backward', '1214', ['1226', '1214', '1202', 'note']],
    ['Send to Back', '1214', ['1214', '1226', '1202', 'note']],
  ])(
    'Order ▸ %s right after a new object counts it, and the objects asked for after it are stored after it (#476, #510)',
    async (entry, selected, expected) => {
      await openLayeredView();
      const route = versionedRoute();
      const { sent, release } = route;
      createNoteAt(620, 230);
      await waitFor(() => {
        expect(sent).toHaveLength(1);
      });
      const at = clickComponent(componentShowing(selected).id);
      fireEvent.click(
        within(await openSubmenu(at, /^Order/)).getByRole('menuitem', { name: entry }),
      );
      // Two more notes in the group, asked for after the Order and before the first is shown.
      createNoteAt(620, 230);
      await nextTask();
      createNoteAt(620, 230);
      await nextTask();
      expect(sent).toHaveLength(1);
      readsWithNew(route, '4073', () => adds(sent).map((body) => addedObject(body)));
      release();
      await allMade(route, 4);
      expect(types(sent)).toEqual([
        'addComponents',
        'reorderComponents',
        'addComponents',
        'addComponents',
      ]);
      // Archi: the Order among the children that it counts, and the later notes, added after it, in
      // front of them.
      expect(reorderedIds(sent[1])).toEqual(
        expected.map((concept, position) => [
          concept === 'note' ? addedObject(sent[0]).id : componentShowing(concept).id,
          position,
        ]),
      );
    },
  );

  it('Order ▸ of objects in two groups counts the new object of one, and the objects asked for after it in each are stored after it (#476, #510)', async () => {
    await openLayeredView();
    const route = versionedRoute();
    const { sent, release } = route;
    createNoteAt(620, 230);
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    // A child of External Business Services and one of External Application Services.
    clickComponent(componentShowing('1226').id);
    const at = clickComponent(componentShowing('1220').id, { ctrlKey: true });
    fireEvent.click(
      within(await openSubmenu(at, /^Order/)).getByRole('menuitem', { name: 'Bring to Front' }),
    );
    // A note in each group, asked for after the Order and before the first note is shown.
    createNoteAt(620, 230);
    await nextTask();
    createNoteAt(430, 560);
    await nextTask();
    expect(sent).toHaveLength(1);
    server.use(
      http.get(`*/api/models/:modelId/views/${LAYERED}`, () => {
        let content: ReturnType<typeof withNew> | undefined;
        for (const body of adds(sent)) {
          content = withNew(route, addedTo(body), [addedObject(body)], content);
        }
        return HttpResponse.json(content);
      }),
    );
    release();
    await allMade(route, 4);
    expect(types(sent)).toEqual([
      'addComponents',
      'reorderComponents',
      'addComponents',
      'addComponents',
    ]);
    expect(adds(sent).map((body) => addedTo(body))).toEqual(['4073', '4073', '4096']);
    // Archi: each selected object in front of the children of its group that it counts; the later
    // note of each group is added after it, in front of it.
    expect(Object.fromEntries(reorderedIds(sent[1]))).toEqual({
      [componentShowing('1202').id]: 0,
      [componentShowing('1214').id]: 1,
      [addedObject(sent[0]).id as string]: 2,
      [componentShowing('1226').id]: 3,
      [componentShowing('1196').id]: 0,
      [componentShowing('1208').id]: 1,
      [componentShowing('1220').id]: 2,
    });
  });

  it('Order ▸ does not count the objects of a paste asked for after it, which is stored after it (#476, #510)', async () => {
    await openLayeredView();
    onTestFinished(clearCopy);
    const pasted = copyOfClient();
    const route = versionedRoute({}, { pasted: [pasted.id] });
    const { sent, release } = route;
    await copyClient();
    await waitFor(() => {
      expect(heldCopy()).toBeDefined();
    });
    createNoteAt(800, 300);
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    const note = addedObject(sent[0]);
    await groupToFront();
    // A paste asked for after the Order, before the note is shown.
    fireEvent.keyDown(canvasHost(), { key: 'v', ctrlKey: true });
    await nextTask();
    expect(sent).toHaveLength(1);
    readsWithNew(route, undefined, () => (types(sent).includes('paste') ? [note, pasted] : [note]));
    release();
    await allMade(route, 3);
    expect(types(sent)).toEqual(['addComponents', 'reorderComponents', 'paste']);
    // Archi: the group in front of the note, and the object pasted after that in front of the group.
    expect(
      reorderedIds(sent[1])
        .map(([id]) => id)
        .slice(-2),
    ).toEqual([note.id, '4096']);
  });

  /**
   * Drops objects of the model tree on the view, as the browser does: at a point where the view
   * draws it, or outside every object.
   */
  const dropFromTree = (
    items: { id: string; kind: string; type?: string }[],
    at: { readonly x: number; readonly y: number } = { x: -50, y: -50 },
  ) => {
    const host = document.querySelector(`[data-view="${LAYERED}"]`);
    if (host === null) {
      throw new Error('No view');
    }
    const event = new MouseEvent('drop', {
      bubbles: true,
      cancelable: true,
      clientX: at.x,
      clientY: at.y,
    });
    Object.defineProperty(event, 'dataTransfer', {
      value: {
        types: [TREE_DRAG_FORMAT, treeDragModelFormat(fixtures.MODEL_ID)],
        dropEffect: 'move',
        getData: () => JSON.stringify({ modelId: fixtures.MODEL_ID, items }),
      },
    });
    host.dispatchEvent(event);
  };
  /** The operations sent that reorder components. */
  const reorders = (sent: readonly OperationRequest[]) =>
    sent.filter((body) => body.operation.type === 'reorderComponents');

  it('Order ▸ right after a drop of a relationship alone is made after the drop, which adds no object (#476)', async () => {
    await openLayeredView();
    const route = versionedRoute();
    const { sent, release } = route;
    release();
    let relationRead: () => void = () => undefined;
    const relationHeld = new Promise<void>((resolve) => {
      relationRead = resolve;
    });
    server.use(
      http.get('*/api/models/:modelId/concepts/1381', async () => {
        await relationHeld;
        return HttpResponse.json(fixtures.concepts['1381']);
      }),
    );
    dropFromTree([{ id: '1381', kind: 'relationship', type: 'AssignmentRelationship' }]);
    // Asked for while the drop reads its relationship: it waits for the drop.
    await groupToFront();
    await nextTask();
    expect(reorders(sent)).toHaveLength(0);
    relationRead();
    await waitFor(() => {
      expect(reorders(sent)).toHaveLength(1);
    });
    expect(
      reorderedIds(reorders(sent)[0])
        .map(([id]) => id)
        .at(-1),
    ).toBe('4096');
  });

  it('Order ▸ right after a drop asked for while the view takes no change is made, once it takes one (#476)', async () => {
    await openLayeredView();
    const route = versionedRoute();
    const { sent, release } = route;
    release();
    let lost = true;
    let readDone = false;
    let viewRead: () => void = () => undefined;
    const readHeld = new Promise<void>((resolve) => {
      viewRead = resolve;
    });
    server.use(
      // The answer of the first edit is lost: its outcome is not known, and the view takes no
      // change until the read after it is shown.
      http.post('*/api/models/:modelId/operations', () => {
        if (lost) {
          lost = false;
          return HttpResponse.error();
        }
        return undefined;
      }),
      http.get(`*/api/models/:modelId/views/${LAYERED}`, async () => {
        if (!lost) {
          await readHeld;
          readDone = true;
        }
        return undefined;
      }),
    );
    dragComponent(componentShowing('1226').id, 12, 12);
    expect(await screen.findByText(/^Whether Move\/Resize was done is not known/)).toBeTruthy();
    // Customer is not in the view: the drop would add its object, but the view takes no change.
    dropFromTree([{ id: '521', kind: 'element', type: 'BusinessRole' }]);
    expect(await screen.findByText(/^The view is being read again after an edit/)).toBeTruthy();
    viewRead();
    await waitFor(() => {
      expect(readDone).toBe(true);
    });
    await nextTask();
    // Once the view is shown again, the Order waits for nothing: the drop added nothing.
    await groupToFront();
    await waitFor(() => {
      expect(reorders(sent)).toHaveLength(1);
    });
    expect(sent.map((body) => body.operation.type)).not.toContain('addComponents');
  });

  it('Order ▸ asked for while a drop reads the relations of its element counts the dropped object (#476)', async () => {
    await openLayeredView();
    const route = versionedRoute();
    const { sent, release } = route;
    let relationsRead: () => void = () => undefined;
    const relationsHeld = new Promise<void>((resolve) => {
      relationsRead = resolve;
    });
    server.use(
      http.get('*/api/models/:modelId/concepts/521/relations', async () => {
        await relationsHeld;
        return HttpResponse.json(fixtures.relations['521']);
      }),
    );
    // Customer, which is not in the view, with its connections to the objects there.
    dropFromTree([{ id: '521', kind: 'element', type: 'BusinessRole' }]);
    await groupToFront();
    await nextTask();
    expect(sent).toHaveLength(0);
    relationsRead();
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation.type).toBe('addComponents');
    const customer = addedObject(sent[0]);
    readsWithNew(route, undefined, customer);
    release();
    await allMade(route, 2);
    // Archi: the dropped object is the last child of the view when the group is brought to the
    // front.
    expect(
      reorderedIds(sent[1])
        .map(([id]) => id)
        .slice(-2),
    ).toEqual([customer.id, '4096']);
  });

  it('Order ▸ waiting for a new object is not made, with a notice, when the read after it fails (#476)', async () => {
    await openLayeredView();
    const route = versionedRoute();
    const { sent, release } = route;
    const before = paintOrder();
    createNoteAt(620, 230);
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    await bringToFront(componentShowing('1226').id);
    await nextTask();
    server.use(
      http.get(`*/api/models/:modelId/views/${LAYERED}`, () =>
        HttpResponse.json({ code: 'StorageUnavailable', message: 'down' }, { status: 503 }),
      ),
    );
    release();
    await waitFor(() => {
      expect(notices()).toContainEqual(
        expect.stringContaining(
          'Bring to Front was not done: the view could not be read again after the changes before it.',
        ),
      );
    });
    // The screen, which showed it at once, goes back.
    expect(paintOrder()).toEqual(before);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(sent).toHaveLength(1);
  });

  /** Undoes with the control of the workbench, once it names the command that it undoes. */
  const undoOf = async (label: string) => {
    fireEvent.click(await screen.findByRole('button', { name: `Undo ${label}` }));
  };
  /** Undoes with the keys, without a wait for the command that it undoes. */
  const undoByKeys = () => {
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
  };
  /** The line width of the selected object in the Properties. */
  const chooseLineWidth = async (value: string) => {
    openPropertyTab('appearance');
    fireEvent.change(await screen.findByRole('combobox', { name: 'Line Width' }), {
      target: { value },
    });
  };
  /** The line width of a group in the Properties: an edit that goes to the command stack directly. */
  const setLineWidth = async (group: string, value = '3') => {
    clickOn(group);
    await waitFor(() => {
      expect(heading()).toBe(group);
    });
    await chooseLineWidth(value);
  };
  /** Bring to Front of a child of External Business Services, waiting for a new note there. */
  const orderWaiting = async (options: Parameters<typeof versionedRoute>[1] = {}) => {
    const route = versionedRoute({}, options);
    createNoteAt(620, 230);
    await waitFor(() => {
      expect(route.sent).toHaveLength(1);
    });
    readsWithNew(route, '4073', addedObject(route.sent[0]));
    await bringToFront(componentShowing('1226').id);
    return route;
  };
  /** Delete from View (keep children) of External Business Services, waiting for a new note there. */
  const deleteKeepingWaiting = async (options: Parameters<typeof versionedRoute>[1] = {}) => {
    const route = versionedRoute({}, options);
    createNoteAt(620, 230);
    await waitFor(() => {
      expect(route.sent).toHaveLength(1);
    });
    readsWithNew(route, '4073', addedObject(route.sent[0]));
    const at = clickOn('External Business Services');
    await waitFor(() => {
      expect(heading()).toBe('External Business Services');
    });
    await choose(at, /^Delete from View \(keep/);
    return route;
  };
  const viewUnreadable = () =>
    http.get(`*/api/models/:modelId/views/${LAYERED}`, () =>
      HttpResponse.json({ code: 'StorageUnavailable', message: 'down' }, { status: 503 }),
    );

  it('a drag asked for while Order ▸ waits for a new object is stored after it, and Undo undoes the drag first (#510)', async () => {
    await openLayeredView();
    const route = await orderWaiting();
    const { sent, release } = route;
    // Another object, dragged while the Order waits: it shows at its new place at once.
    const dragged = componentShowing('1214').id;
    const before = drawnAt(dragged);
    dragComponent(dragged, 12, 12);
    expect(drawnAt(dragged)).toEqual({ x: (before?.x ?? 0) + 12, y: (before?.y ?? 0) + 12 });
    await nextTask();
    expect(sent).toHaveLength(1);
    release();
    await allMade(route, 3);
    expect(types(sent)).toEqual(['addComponents', 'reorderComponents', 'setBounds']);
    // The view shows the new object once nothing is under way.
    await waitFor(() => {
      expect(drawnAt(addedObject(sent[0]).id as string)).toBeDefined();
    });
    // The command stack holds them in the same order: Undo undoes the drag, then the Order.
    await undoOf('Move/Resize');
    await undoOf('Bring to Front');
    await allMade(route, 5);
    expect(types(sent).slice(3)).toEqual(['setBounds', 'reorderComponents']);
  });

  /** Clicks the palette's tool of a name, and then the points on the canvas with it. */
  const withTool = (name: string | RegExp, ...points: (readonly [number, number])[]) => {
    fireEvent.click(
      within(screen.getByRole('complementary', { name: 'Palette' })).getByRole('button', { name }),
    );
    for (const [x, y] of points) {
      for (const type of ['pointerdown', 'pointerup']) {
        canvas()?.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            button: 0,
            pointerId: 1,
            clientX: x,
            clientY: y,
          }),
        );
      }
    }
  };
  it.each<readonly [string, string, () => void | Promise<void>]>([
    [
      'a move by the keys',
      'setBounds',
      async () => {
        clickOn('Client');
        fireEvent.keyDown(canvasHost(), { key: 'ArrowRight' });
        // The keys rest: the move is asked for.
        await new Promise((resolve) => setTimeout(resolve, 600));
      },
    ],
    [
      'Delete from View',
      'delete',
      () => {
        clickOn('Client');
        fireEvent.keyDown(canvasHost(), { key: 'Delete' });
      },
    ],
    [
      'Default Size',
      'setBounds',
      () => {
        clickOn('External Business Services');
        fireEvent.keyDown(canvasHost(), { key: '/', ctrlKey: true });
      },
    ],
    [
      'a connection drawn',
      'compound',
      () => {
        withTool('Association relation', [435, 83], [659, 413]);
      },
    ],
    [
      'the Format Painter',
      'setFormat',
      () => {
        onTestFinished(() => {
          setPainterSource(undefined);
        });
        setPainterSource(
          painterSourceOf(
            fixtures.MODEL_ID,
            { fillColor: '#123456' },
            { eClass: 'DiagramModelGroup' },
          ),
        );
        withTool(/^Format Painter/, [435, 83]);
      },
    ],
    [
      'a format of the Properties',
      'setFormat',
      () => setLineWidth('External Application Services'),
    ],
  ])(
    '%s asked for while Order ▸ waits for a new object is stored after it (#510)',
    async (_name, type, ask) => {
      await openLayeredView();
      server.use(
        http.get('*/api/models/:modelId/concepts/:conceptId/relations', () =>
          HttpResponse.json({ items: [] }),
        ),
      );
      const route = await orderWaiting();
      await ask();
      await nextTask();
      expect(route.sent).toHaveLength(1);
      route.release();
      await allMade(route, 3);
      expect(types(route.sent)).toEqual(['addComponents', 'reorderComponents', type]);
    },
  );

  it('Undo asked for while Order ▸ waits for a new object undoes the Order, or the edit asked for after it (#510)', async () => {
    await openLayeredView();
    const route = await orderWaiting();
    dragComponent(componentShowing('1214').id, 12, 12);
    undoByKeys();
    undoByKeys();
    await nextTask();
    expect(route.sent).toHaveLength(1);
    route.release();
    await allMade(route, 5);
    expect(types(route.sent)).toEqual([
      'addComponents',
      'reorderComponents',
      'setBounds',
      'setBounds',
      'reorderComponents',
    ]);
    // Only the note is left to undo, and both commands to redo.
    await screen.findByRole('button', { name: 'Undo Create Element' });
    await screen.findByRole('button', { name: 'Redo Bring to Front' });
  });

  it('Undo asked for right after Order ▸ is sent undoes the edit asked for last while it waited (#510)', async () => {
    await openLayeredView();
    const route = await orderWaiting();
    let deleteAsked = false;
    let deleted: () => void = () => undefined;
    const deleteHeld = new Promise<void>((resolve) => {
      deleted = resolve;
    });
    server.use(
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        const body = (await request.clone().json()) as OperationRequest;
        if (body.operation.type === 'delete') {
          deleteAsked = true;
          await deleteHeld;
        }
        return undefined;
      }),
    );
    // A delete, whose answer the drag behind it waits for before it is sent.
    clickOn('Client');
    fireEvent.keyDown(canvasHost(), { key: 'Delete' });
    dragComponent(componentShowing('1214').id, 12, 12);
    route.release();
    await waitFor(() => {
      expect(deleteAsked).toBe(true);
    });
    undoByKeys();
    await nextTask();
    deleted();
    await allMade(route, 5);
    expect(types(route.sent)).toEqual([
      'addComponents',
      'reorderComponents',
      'delete',
      'setBounds',
      'setBounds',
    ]);
  });

  it('Redo asked for while Order ▸ waits redoes nothing: what is asked for before it empties the history to redo, as in Archi (#510)', async () => {
    await openLayeredView();
    onTestFinished(clearCopy);
    let copied: () => void = () => undefined;
    const pasted = copyOfClient(
      new Promise<void>((resolve) => {
        copied = resolve;
      }),
    );
    const route = versionedRoute({}, { pasted: [pasted.id] });
    route.release();
    // A drag undone, which a Redo would bring back until the next edit.
    dragComponent(componentShowing('1226').id, 12, 12);
    await undoOf('Move/Resize');
    await screen.findByRole('button', { name: 'Redo Move/Resize' });
    await copyClient();
    // The paste waits for its copy, and the Order for the paste.
    fireEvent.keyDown(canvasHost(), { key: 'v', ctrlKey: true });
    await groupToFront();
    fireEvent.keyDown(window, { key: 'y', ctrlKey: true });
    await nextTask();
    expect(types(route.sent)).toEqual(['setBounds', 'setBounds']);
    readsWithNew(route, undefined, pasted);
    copied();
    await allMade(route, 4);
    await screen.findByRole('button', { name: 'Undo Bring to Front' });
    expect(types(route.sent)).toEqual(['setBounds', 'setBounds', 'paste', 'reorderComponents']);
    expect(screen.getByRole('button', { name: 'Redo' })).toHaveProperty('disabled', true);
  });

  it('a drag of a child asked for while Delete from View (keep children) waits is built on what the delete leaves (#510)', async () => {
    await openLayeredView();
    const child = componentShowing('1214');
    const before = drawnAt(child.id);
    const route = await deleteKeepingWaiting();
    // The delete shows at once: the group is gone, and its children are where they were.
    expect(drawnAt('4073')).toBeUndefined();
    expect(drawnAt(child.id)).toEqual(before);
    dragComponent(child.id, 12, 12);
    await nextTask();
    expect(route.sent).toHaveLength(1);
    route.release();
    await allMade(route, 3);
    expect(types(route.sent)).toEqual(['addComponents', 'compound', 'setBounds']);
    // The bounds are in the view, where the delete put the child, not in the group.
    expect(route.sent[2]?.operation).toMatchObject({
      changes: [
        {
          target: { id: child.id },
          bounds: { x: (before?.x ?? 0) + 12, y: (before?.y ?? 0) + 12 },
        },
      ],
    });
  });

  it('a second Order ▸ behind one that waits counts what is stored before it, a delete between them too (#510)', async () => {
    await openLayeredView();
    const [first, second, third] = ['1226', '1202', '1214'].map((id) => componentShowing(id).id);
    const route = await orderWaiting();
    const { sent } = route;
    const note = addedObject(sent[0]).id as string;
    // The third child leaves the view, and then the second is brought to the front.
    clickComponent(third ?? '');
    fireEvent.keyDown(canvasHost(), { key: 'Delete' });
    expect(drawnAt(third ?? '')).toBeUndefined();
    await bringToFront(second ?? '');
    await nextTask();
    expect(sent).toHaveLength(1);
    // The view as stored: the Order's places, and without the deleted child, once each is made.
    server.use(
      http.get(`*/api/models/:modelId/views/${LAYERED}`, () => {
        const content = withNew(route, '4073', [addedObject(sent[0])]);
        const group = (content.view.children as Record<string, unknown>[]).find(
          (each) => each.id === '4073',
        );
        const children = group?.children as Record<string, unknown>[];
        const made = types(sent);
        if (made.includes('reorderComponents')) {
          children.push(...children.splice(0, 1));
        }
        if (group !== undefined && made.includes('delete')) {
          group.children = children.filter((each) => each.id !== third);
        }
        return HttpResponse.json(content);
      }),
    );
    route.release();
    await allMade(route, 4);
    expect(types(sent)).toEqual([
      'addComponents',
      'reorderComponents',
      'delete',
      'reorderComponents',
    ]);
    expect(reorderedIds(sent[1])).toEqual([
      [second, 0],
      [third, 1],
      [note, 2],
      [first, 3],
    ]);
    expect(reorderedIds(sent[3])).toEqual([
      [note, 0],
      [first, 1],
      [second, 2],
    ]);
  });

  it('Order ▸ shows at once, and nothing is sent for it when it changes nothing in the view as stored (#510)', async () => {
    await openLayeredView();
    const before = paintOrder();
    const route = await orderWaiting();
    expect(paintOrder()).not.toEqual(before);
    // Someone else brought the object to the front already.
    server.use(
      http.get(`*/api/models/:modelId/views/${LAYERED}`, () => {
        const content = withNew(route, '4073', [addedObject(route.sent[0])]);
        const group = (content.view.children as Record<string, unknown>[]).find(
          (each) => each.id === '4073',
        );
        const children = group?.children as Record<string, unknown>[];
        children.push(...children.splice(0, 1));
        return HttpResponse.json(content);
      }),
    );
    dragComponent(componentShowing('1214').id, 12, 12);
    route.release();
    // The drag behind it is made all the same.
    await allMade(route, 2);
    expect(types(route.sent)).toEqual(['addComponents', 'setBounds']);
  });

  it('a drag behind Order ▸ is made when the view cannot be read for the Order, which is not made (#510)', async () => {
    await openLayeredView();
    const route = await orderWaiting();
    server.use(viewUnreadable());
    const dragged = componentShowing('1214').id;
    const before = drawnAt(dragged);
    dragComponent(dragged, 12, 12);
    await nextTask();
    route.release();
    await waitFor(() => {
      expect(types(route.sent)).toEqual(['addComponents', 'setBounds']);
    });
    expect(notices()).toContainEqual(
      expect.stringContaining('Bring to Front was not done: the view could not be read again'),
    );
    // The screen does not go back to the scene before the Order, which the drag was not in.
    expect(drawnAt(dragged)).toEqual({ x: (before?.x ?? 0) + 12, y: (before?.y ?? 0) + 12 });
    await undoOf('Move/Resize');
  });

  it('Order ▸ is made when the view can be read for it at the second try (#510)', async () => {
    await openLayeredView();
    const route = await orderWaiting();
    let failed = false;
    server.use(
      http.get(`*/api/models/:modelId/views/${LAYERED}`, () => {
        if (failed) {
          return undefined;
        }
        failed = true;
        return HttpResponse.json({ code: 'StorageUnavailable', message: 'down' }, { status: 503 });
      }),
    );
    route.release();
    await allMade(route, 2);
    expect(failed).toBe(true);
    expect(types(route.sent)).toEqual(['addComponents', 'reorderComponents']);
  });

  it('Order ▸ gives up a read of the view that does not answer in time, and what waits behind it goes on (#510)', async () => {
    await openLayeredView();
    const route = await orderWaiting();
    readsHang();
    const limits: number[] = [];
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation((limit) => {
      limits.push(limit);
      const passed = new AbortController();
      setTimeout(() => {
        passed.abort(new DOMException('The read took too long', 'TimeoutError'));
      }, 10);
      return passed.signal;
    });
    onTestFinished(() => {
      timeout.mockRestore();
    });
    dragComponent(componentShowing('1214').id, 12, 12);
    await setLineWidth('External Application Services');
    route.release();
    await waitFor(() => {
      expect(types(route.sent)).toEqual(['addComponents', 'setBounds', 'setFormat']);
    });
    // Each of the two tries has the limit of a read.
    expect(limits).toEqual([READ_LIMIT_MS, READ_LIMIT_MS]);
    expect(notices()).toContainEqual(
      expect.stringContaining('Bring to Front was not done: the view could not be read again'),
    );
  });

  it('a drag behind Delete from View (keep children) is dropped with it when the view cannot be read (#510)', async () => {
    await openLayeredView();
    const child = componentShowing('1214').id;
    const before = drawnAt(child);
    const route = await deleteKeepingWaiting();
    server.use(viewUnreadable());
    dragComponent(child, 12, 12);
    await nextTask();
    route.release();
    await waitFor(() => {
      expect(notices()).toContainEqual(
        expect.stringContaining('The edit of this view after it was not done either.'),
      );
    });
    // The view shows the group again, with the child in it where it was.
    expect(drawnAt('4073')).toBeDefined();
    expect(drawnAt(child)).toEqual(before);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(types(route.sent)).toEqual(['addComponents']);
    // The view takes the next edit, on that scene.
    dragComponent(child, 12, 12);
    await waitFor(() => {
      expect(types(route.sent)).toEqual(['addComponents', 'setBounds']);
    });
  });

  it.each<readonly [string, (id: string) => () => void, boolean]>([
    [
      'a drag',
      (id) => {
        const place = drawnAt(id);
        const from = { clientX: (place?.x ?? 0) + 20, clientY: (place?.y ?? 0) + 20 };
        const to = { clientX: from.clientX + 12, clientY: from.clientY + 12 };
        const send = (type: string, at: { clientX: number; clientY: number }) => {
          canvas()?.dispatchEvent(
            new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, ...at }),
          );
        };
        send('pointerdown', from);
        send('pointermove', to);
        return () => {
          send('pointerup', to);
        };
      },
      false,
    ],
    [
      'a move by the keys',
      (id) => {
        clickComponent(id);
        fireEvent.keyDown(canvasHost(), { key: 'ArrowRight' });
        // Nothing ends it here: it would be reported once the keys rest.
        return () => undefined;
      },
      true,
    ],
  ])(
    '%s under way when the view cannot be read for Delete from View (keep children) ends with it (#510)',
    async (_name, begin, counted) => {
      await openLayeredView();
      const child = componentShowing('1214').id;
      const before = drawnAt(child);
      const route = await deleteKeepingWaiting();
      server.use(viewUnreadable());
      const end = begin(child);
      // Under way: the view draws it where it has come.
      await waitFor(() => {
        expect(drawnAt(child)).not.toEqual(before);
      });
      route.release();
      await waitFor(() => {
        expect(notices()).toContainEqual(
          expect.stringContaining('(keep children) was not done: the view could not be read again'),
        );
      });
      end();
      // The group is back on the screen, with the child in it where it was.
      expect(drawnAt('4073')).toBeDefined();
      expect(drawnAt(child)).toEqual(before);
      // Longer than the rest of the keys: nothing is sent with a place on the scene that is gone.
      await new Promise((resolve) => setTimeout(resolve, 700));
      expect(types(route.sent)).toEqual(['addComponents']);
      expect(
        notices().some((text) => text.includes('The edit of this view after it was not done')),
      ).toBe(counted);
      // The next drag is stored with its place in the group.
      const { bounds } = componentShowing('1214');
      dragComponent(child, 12, 12);
      await waitFor(() => {
        expect(types(route.sent)).toEqual(['addComponents', 'setBounds']);
      });
      expect(boundsSent(route.sent[1], child)?.bounds).toMatchObject({
        x: bounds.x + 12,
        y: bounds.y + 12,
      });
    },
  );

  it('a refused new object drops the Order ▸ that waits for it and a drag behind it, and holds nothing back after it (#510)', async () => {
    await openLayeredView();
    const child = componentShowing('1214').id;
    const before = drawnAt(child);
    const route = await orderWaiting({
      refuse: (body) => body.operation.type === 'addComponents',
    });
    dragComponent(child, 12, 12);
    await nextTask();
    route.release();
    await waitFor(() => {
      expect(notices()).toContainEqual(
        expect.stringContaining('The 2 edits of this view after it were not done either.'),
      );
    });
    await waitFor(() => {
      expect(drawnAt(child)).toEqual(before);
    });
    // Nothing waits any more: the next edit of the view is made, and its Undo.
    dragComponent(child, 12, 12);
    await undoOf('Move/Resize');
    await waitFor(() => {
      expect(types(route.sent)).toEqual(['addComponents', 'setBounds', 'setBounds']);
    });
  });

  /** Closes the tab of the Layered View. */
  const closeView = async () => {
    const close = [...document.querySelectorAll('.dv-default-tab')]
      .find((each) => each.textContent === 'Layered View')
      ?.querySelector('.dv-default-tab-action');
    if (close === null || close === undefined) {
      throw new Error('No tab to close');
    }
    fireEvent.click(close);
    await waitFor(() => {
      expect(canvas()).toBeNull();
    });
  };

  it('Order ▸ that waits for a new object and a drag behind it are stored, in their order, when the view closes (#510)', async () => {
    await openLayeredView();
    const route = await orderWaiting();
    dragComponent(componentShowing('1214').id, 12, 12);
    await closeView();
    expect(route.sent).toHaveLength(1);
    route.release();
    await allMade(route, 3);
    expect(types(route.sent)).toEqual(['addComponents', 'reorderComponents', 'setBounds']);
    await undoOf('Move/Resize');
  });

  /**
   * The relationships of the concept `id` as `items`, answered only once the answer is called; every
   * other concept has none.
   */
  const relationsHeld = (id: string, items: readonly unknown[] = []) => {
    let read: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      read = resolve;
    });
    server.use(
      http.get('*/api/models/:modelId/concepts/:conceptId/relations', async ({ params }) => {
        if (params.conceptId !== id) {
          return HttpResponse.json({ items: [] });
        }
        await held;
        return HttpResponse.json({ items });
      }),
    );
    return () => {
      read();
    };
  };
  /** When a question comes: it would be asked after the view closed, or it is open as it closes. */
  const closings = [
    ['asked for after the view closed', false],
    ['open when the view closes', true],
  ] as const;

  /** Drags a service's object into another service's, for which ARM asks; answers its ID. */
  const nestService = () => {
    const child = componentShowing('1214').id;
    const [from, to] = [drawnAt(child), drawnAt(componentShowing('1202').id)];
    dragComponent(child, (to?.x ?? 0) - (from?.x ?? 0) + 15, (to?.y ?? 0) - (from?.y ?? 0) + 5);
    return child;
  };

  it('asks the question of an edit in a view that Strict Mode mounts twice, as the development server does (#510)', async () => {
    await renderLayeredView(
      <StrictMode>
        <Workbench modelId={fixtures.MODEL_ID} />
      </StrictMode>,
    );
    relationsHeld('')();
    const route = versionedRoute();
    route.release();
    nestService();
    fireEvent.click(
      within(await screen.findByRole('dialog', { name: 'New Relationship' })).getByRole('button', {
        name: 'OK',
      }),
    );
    // With the relationship chosen, in the same edit.
    await allMade(route, 1);
    expect(types(route.sent)).toEqual(['compound']);
  });

  // A question that nobody can answer any more ends with the view, so that neither the edits behind
  // it nor an Undo, a Redo, or a direct edit waits for it for ever.
  it.each(closings)(
    "ARM's question of a nesting behind Order ▸, %s, takes no relationship and holds nothing back (#510)",
    async (_when, open) => {
      await openLayeredView();
      relationsHeld('')();
      const route = await orderWaiting();
      const child = nestService();
      if (open) {
        route.release();
        await screen.findByRole('dialog', { name: 'New Relationship' });
      }
      await closeView();
      undoByKeys();
      route.release();
      await allMade(route, 4);
      expect(types(route.sent)).toEqual([
        'addComponents',
        'reorderComponents',
        // Without a relationship, as with None; and its Undo, which waited behind it.
        'reparentComponents',
        'reparentComponents',
      ]);
      expect(expectationsOf(route.sent[2]?.operation).map(({ target }) => target.id)).toEqual([
        child,
      ]);
    },
  );

  /**
   * Drops a service of the model tree into another service's object, for which ARM asks; answers
   * what lets its relationships be read.
   */
  const dropIntoService = () => {
    const read = relationsHeld('dropped-service');
    server.use(
      http.get('*/api/models/:modelId/concepts/dropped-service', () =>
        HttpResponse.json({
          id: 'dropped-service',
          kind: 'element',
          type: 'BusinessService',
          name: 'Dropped',
          version: 'dropped-1',
          properties: [],
        }),
      ),
    );
    const at = drawnAt(componentShowing('1202').id);
    dropFromTree([{ id: 'dropped-service', kind: 'element', type: 'BusinessService' }], {
      x: (at?.x ?? 0) + 30,
      y: (at?.y ?? 0) + 20,
    });
    return read;
  };

  it('ARM asks for a drop into an object that is deleted while the drop reads, as the drop comes first (#510)', async () => {
    await openLayeredView();
    const route = versionedRoute();
    route.release();
    const read = dropIntoService();
    clickComponent(componentShowing('1202').id);
    fireEvent.keyDown(canvasHost(), { key: 'Delete' });
    await nextTask();
    read();
    const question = await screen.findByRole('dialog', { name: 'New Relationship' });
    expect(route.sent).toHaveLength(0);
    fireEvent.click(within(question).getByRole('button', { name: 'OK' }));
    await allMade(route, 2);
    expect(types(route.sent)).toEqual(['compound', 'delete']);
  });

  it.each(closings)(
    "ARM's question of a drop from the model tree, %s, takes no relationship and holds nothing back (#510)",
    async (_when, open) => {
      await openLayeredView();
      const route = versionedRoute();
      route.release();
      const read = dropIntoService();
      await groupToFront();
      if (open) {
        read();
        await screen.findByRole('dialog', { name: 'New Relationship' });
      }
      expect(route.sent).toHaveLength(0);
      await closeView();
      undoByKeys();
      read();
      await allMade(route, 3);
      expect(types(route.sent)).toEqual([
        'addComponents',
        'reorderComponents',
        'reorderComponents',
      ]);
    },
  );

  const actor = (id: string, name: string) => ({
    id,
    kind: 'element',
    type: 'BusinessActor',
    name,
    label: name,
  });
  /** An association between Client and ArchiSurance, as the relations of Client answer it. */
  const CLIENT_ASSOCIATION = {
    relationship: {
      id: 'existing-association',
      kind: 'relationship',
      type: 'AssociationRelationship',
      name: '',
      label: 'Association relation',
      text: 'Association relation (Client - ArchiSurance)',
      usedInViews: false,
    },
    source: actor('1337', 'Client'),
    target: actor('275', 'ArchiSurance'),
    direction: 'outgoing',
  };

  it.each(
    closings.flatMap(([when, open]) => [
      ["Archi's New Connection question", when, 'Association relation', open] as const,
      ["the Magic Connector's menu", when, 'Magic Connector', open] as const,
    ]),
  )('%s, %s, makes nothing and holds nothing back (#510)', async (_question, _when, tool, open) => {
    await openLayeredView();
    // An association exists already between Client and ArchiSurance, for Archi's question.
    const read = relationsHeld('1337', tool === 'Magic Connector' ? [] : [CLIENT_ASSOCIATION]);
    const route = versionedRoute();
    createNoteAt(620, 230);
    await waitFor(() => {
      expect(route.sent).toHaveLength(1);
    });
    readsWithNew(route, '4073', addedObject(route.sent[0]));
    withTool(tool, [435, 83], [659, 413]);
    await bringToFront(componentShowing('1226').id);
    if (open) {
      read();
      await (tool === 'Magic Connector'
        ? screen.findByRole('menu', { name: 'Magic Connector' })
        : screen.findByRole('dialog', { name: 'New Connection' }));
    }
    await closeView();
    undoByKeys();
    read();
    route.release();
    // The Order behind it, and its Undo.
    await allMade(route, 3);
    expect(types(route.sent)).toEqual(['addComponents', 'reorderComponents', 'reorderComponents']);
    // A menu that nobody can see is not asked for.
    expect(magicQuestions).toEqual(
      open && tool === 'Magic Connector' ? [{ settled: true, choice: undefined }] : [],
    );
  });

  /** The relationships that an edit creates, and those that its connections show, by their type or ID. */
  const relationshipsIn = (body: OperationRequest | undefined) => {
    const operations =
      body?.operation.type === 'compound' ? body.operation.operations : [body?.operation];
    return operations.flatMap((each) =>
      each?.type === 'createRelationship'
        ? [each.relationshipType]
        : each?.type === 'addComponents' && operations.length === 1
          ? each.components.map(({ object }) => object.archimateRelationship)
          : [],
    );
  };

  // The shell shows one question of the connections at a time: a second one that took its place
  // would leave the first, and all that waits behind it, without an answer.
  it("asks Archi's New Connection question of two connections one after the other, and makes both (#510)", async () => {
    await openLayeredView();
    const read = relationsHeld('1337', [CLIENT_ASSOCIATION]);
    const route = versionedRoute();
    route.release();
    // Both are drawn before the relationships of the first are read.
    withTool('Association relation', [435, 83], [659, 413]);
    withTool('Association relation', [435, 83], [659, 413]);
    await nextTask();
    dragComponent(componentShowing('1214').id, 12, 12);
    await nextTask();
    read();
    const question = () => screen.findByRole('dialog', { name: 'New Connection' });
    fireEvent.click(within(await question()).getByRole('button', { name: 'Select' }));
    await nextTask();
    fireEvent.click(within(await question()).getByRole('button', { name: 'New' }));
    await allMade(route, 3);
    expect(types(route.sent)).toEqual(['addComponents', 'compound', 'setBounds']);
    expect(route.sent.flatMap(relationshipsIn)).toEqual([
      'existing-association',
      'AssociationRelationship',
    ]);
    expect(screen.queryByRole('dialog', { name: 'New Connection' })).toBeNull();
  });

  it('asks the questions of two Magic Connectors one after the other, and makes both connections (#510)', async () => {
    await openLayeredView();
    const read = relationsHeld('1337', [CLIENT_ASSOCIATION]);
    const route = versionedRoute();
    route.release();
    withTool('Magic Connector', [435, 83], [659, 413]);
    withTool('Magic Connector', [435, 83], [659, 413]);
    await nextTask();
    read();
    const chooseInMenu = async (name: string) => {
      fireEvent.click(
        within(await screen.findByRole('menu', { name: 'Magic Connector' })).getByRole('menuitem', {
          name,
        }),
      );
      await nextTask();
      await nextTask();
    };
    await chooseInMenu('Associated to');
    // The second menu, and not yet the first one's New Connection question, whose dialog would
    // close the menu at a press in it.
    expect(screen.queryByRole('dialog', { name: 'New Connection' })).toBeNull();
    await chooseInMenu('Serves');
    expect(magicQuestions.map(({ settled, choice }) => [settled, choice !== undefined])).toEqual([
      [true, true],
      [true, true],
    ]);
    fireEvent.click(
      within(await screen.findByRole('dialog', { name: 'New Connection' })).getByRole('button', {
        name: 'Select',
      }),
    );
    await allMade(route, 2);
    expect(route.sent.flatMap(relationshipsIn)).toEqual([
      'existing-association',
      'ServingRelationship',
    ]);
  });

  it('of two formats of one object, asked for while a connection drawn after Order ▸ still waits, the last one is stored last (#510)', async () => {
    await openLayeredView();
    // The relationships of both ends are read when the test lets them.
    relationsHeld('')();
    const [client, archisurance] = ['1337', '275'].map((id) => {
      let read: () => void = () => undefined;
      const held = new Promise<void>((resolve) => {
        read = resolve;
      });
      server.use(
        http.get(`*/api/models/:modelId/concepts/${id}/relations`, async () => {
          await held;
          return HttpResponse.json({ items: [] });
        }),
      );
      return read;
    });
    const route = await orderWaiting();
    withTool('Association relation', [435, 83], [659, 413]);
    await nextTask();
    route.release();
    await allMade(route, 2);
    // The new note is shown, and selected with it.
    await waitFor(() => {
      expect(heading()).toBe('Note');
    });
    // Behind the first connection, once the Order is stored: a second one, whose relationships are
    // read later, and a format behind that.
    withTool('Association relation', [659, 413], [435, 83]);
    await nextTask();
    await setLineWidth('External Application Services');
    client?.();
    await allMade(route, 3);
    fireEvent.change(await screen.findByRole('combobox', { name: 'Line Width' }), {
      target: { value: '2' },
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(route.sent).toHaveLength(3);
    archisurance?.();
    await allMade(route, 6);
    expect(types(route.sent).slice(2)).toEqual(['compound', 'compound', 'setFormat', 'setFormat']);
    expect(route.sent.slice(4).map((body) => JSON.stringify(body.operation))).toEqual([
      expect.stringContaining('"lineWidth":3'),
      expect.stringContaining('"lineWidth":2'),
    ]);
  });

  it.each(closings)(
    "Archi's warning before a reconnect, %s, moves nothing and holds nothing back (#510)",
    async (_when, open) => {
      await openLayeredView();
      const route = await orderWaiting();
      const dryRuns: string[] = [];
      server.use(
        http.post('*/api/models/:modelId/operations', async ({ request }) => {
          const body = (await request.clone().json()) as OperationRequest;
          if (body.dryRun !== true) {
            return undefined;
          }
          dryRuns.push(body.operation.type);
          return HttpResponse.json({
            dryRun: true,
            changed: true,
            valid: true,
            violations: [],
            versions: [],
            inverse: body.operation,
            affectedViews: ['another-view'],
          } satisfies OperationResult);
        }),
      );
      reconnectServing();
      dragComponent(componentShowing('1214').id, 12, 12);
      if (open) {
        route.release();
        await screen.findByRole('dialog', { name: 'Reconnect' });
      }
      await closeView();
      undoByKeys();
      route.release();
      await allMade(route, 4);
      expect(dryRuns).toEqual(['reconnect']);
      expect(types(route.sent)).toEqual([
        'addComponents',
        'reorderComponents',
        // The drag behind the reconnect, and its Undo.
        'setBounds',
        'setBounds',
      ]);
    },
  );

  /** A second view of the model, with one group. */
  const OTHER = '4165';
  const otherHost = () => document.querySelector(`[data-view="${OTHER}"]`);
  /** Shows the tab of an open view. */
  const showTab = async (title: string, shown: () => Element | null) => {
    const tab = [...document.querySelectorAll<HTMLElement>('.dv-default-tab')].find(
      (each) => each.textContent === title,
    );
    if (tab === undefined) {
      throw new Error(`No tab ${title}`);
    }
    fireEvent.pointerDown(tab);
    fireEvent.mouseDown(tab);
    fireEvent.click(tab);
    await waitFor(() => {
      expect(shown()).not.toBeNull();
    });
  };
  const showLayered = () => showTab('Layered View', canvas);
  const showOther = () => showTab('Actor Cooperation view', otherHost);
  const otherContent = {
    ...fixtures.views[LAYERED],
    view: {
      eClass: 'ArchimateDiagramModel',
      id: OTHER,
      name: 'Actor Cooperation view',
      children: [
        {
          eClass: 'DiagramModelGroup',
          id: 'other-group',
          name: 'Other group',
          bounds: { eClass: 'Bounds', x: 40, y: 40, width: 400, height: 140 },
        },
      ],
    },
    concepts: [],
    views: [],
    labels: {},
    versions: { 'other-group': 'other-1' },
  };
  /** Opens the Layered View and the second view, and shows the first; answers the query client. */
  const openBothViews = async () => {
    server.use(
      http.get(`*/api/models/:modelId/views/${OTHER}`, () => HttpResponse.json(otherContent)),
    );
    const client = await openLayeredView();
    fireEvent.click(row('Actor Cooperation view'));
    fireEvent.doubleClick(row('Actor Cooperation view'));
    await waitFor(() => {
      expect(otherHost()?.querySelector('svg')?.textContent).toContain('Other group');
    });
    await showLayered();
    return client;
  };
  /** The app-api of a waiting gesture, which knows the group of the second view too. */
  const knowingOther = (route: ReturnType<typeof versionedRoute>) => {
    route.versions.set('component:other-group', 'other-1');
    return route;
  };
  /** Presses on the group of the second view, moves by (dx, dy), and lets go: a click without. */
  const dragOther = (dx = 0, dy = 0) => {
    for (const [type, x, y] of [
      ['pointerdown', 300, 120],
      ...(dx === 0 && dy === 0 ? [] : [['pointermove', 300 + dx, 120 + dy] as const]),
      ['pointerup', 300 + dx, 120 + dy],
    ] as const) {
      otherHost()
        ?.querySelector('svg')
        ?.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            button: 0,
            pointerId: 1,
            clientX: x,
            clientY: y,
          }),
        );
    }
  };
  /** The line width of the group of the second view, which goes to the command stack directly. */
  const setOtherLineWidth = async () => {
    dragOther();
    await waitFor(() => {
      expect(heading()).toBe('Other group');
    });
    await chooseLineWidth('3');
  };
  /** The types of the operations sent, in their order, with `other` for those in the second view. */
  const typesByView = (sent: readonly OperationRequest[]) =>
    sent.map(({ operation }) =>
      expectationsOf(operation).some(({ target }) => target.id === 'other-group')
        ? `other ${operation.type}`
        : operation.type,
    );

  it('a copy in another open view holds a direct edit asked for before it that waits behind Order ▸ (#510)', async () => {
    onTestFinished(clearCopy);
    let copiedAfter: readonly string[] | undefined;
    const route: { current?: ReturnType<typeof versionedRoute> } = {};
    server.use(
      http.post(`*/api/models/:modelId/views/${OTHER}/snapshot`, () => {
        copiedAfter = types(route.current?.sent ?? []);
        return HttpResponse.json({
          model: fixtures.MODEL_ID,
          viewClass: 'ArchimateDiagramModel',
          objects: [],
          connections: [],
          concepts: [],
          profiles: [],
        } satisfies CopySnapshot);
      }),
    );
    await openBothViews();
    const waiting = knowingOther(await orderWaiting());
    route.current = waiting;
    await showOther();
    await setOtherLineWidth();
    fireEvent.keyDown(otherHost() ?? document.body, { key: 'c', ctrlKey: true });
    await nextTask();
    expect(copiedAfter).toBeUndefined();
    waiting.release();
    await waitFor(() => {
      expect(copiedAfter).toEqual(['addComponents', 'reorderComponents', 'setFormat']);
    });
  });

  /** The gestures of a view that wait, with Undo, Redo, and the direct edits behind them. */
  const waitingGestures: readonly (readonly [
    string,
    /** Starts the gesture; the answer lets it go on. */
    () => Promise<{ route: ReturnType<typeof versionedRoute>; goOn: () => void }>,
    /** What is sent before the edits of the other view, and after them. */
    { before: readonly string[]; after: readonly string[] },
  ])[] = [
    [
      'Order ▸ waits for a new object',
      async () => {
        const route = knowingOther(await orderWaiting());
        return { route, goOn: route.release };
      },
      { before: ['addComponents'], after: ['reorderComponents'] },
    ],
    [
      'a drop from the model tree reads',
      () => {
        const read = relationsHeld('521');
        const route = knowingOther(versionedRoute());
        route.release();
        dropFromTree([{ id: '521', kind: 'element', type: 'BusinessRole' }]);
        return Promise.resolve({ route, goOn: read });
      },
      { before: [], after: ['addComponents'] },
    ],
  ];

  it.each(waitingGestures)(
    'Undo right after a drag in another open view, while %s, undoes the drag, and Redo makes it again (#510)',
    async (_name, start, { before, after }) => {
      await openBothViews();
      const { route, goOn } = await start();
      await showOther();
      dragOther(12, 12);
      await nextTask();
      undoByKeys();
      await nextTask();
      fireEvent.keyDown(window, { key: 'y', ctrlKey: true });
      await nextTask();
      goOn();
      const drags = ['other setBounds', 'other setBounds', 'other setBounds'];
      await allMade(route, before.length + drags.length + after.length);
      expect(typesByView(route.sent)).toEqual([...before, ...drags, ...after]);
    },
  );

  it.each(waitingGestures)(
    'of two Undos after a drag in another open view, while %s, the first undoes the drag at once, and the second waits and undoes the gesture (#566)',
    async (_name, start, { before, after }) => {
      await openBothViews();
      const { route, goOn } = await start();
      await showOther();
      dragOther(12, 12);
      await nextTask();
      undoByKeys();
      undoByKeys();
      const drags = ['other setBounds', 'other setBounds'];
      // The Order waits for a new object whose answer is held, and so do the drags behind that answer.
      const goAtOnce = before.length === 0 ? drags : [];
      await allMade(route, goAtOnce.length);
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(typesByView(route.sent)).toEqual([...before, ...goAtOnce]);
      goOn();
      // The app-api of this test answers an edit as its own inverse.
      await allMade(route, before.length + drags.length + 2 * after.length);
      expect(typesByView(route.sent)).toEqual([...before, ...drags, ...after, ...after]);
    },
  );

  it('Undo behind a drag in another open view that is dropped waits for the gesture that was asked for before that, and undoes it (#566)', async () => {
    await openBothViews();
    const route = knowingOther(versionedRoute());
    route.release();
    // An older edit, which the Undo would undo if it went when its turn in the other view came.
    dragComponent(componentShowing('1226').id, 8, 6);
    await allMade(route, 1);
    const read = relationsHeld('521');
    dropFromTree([{ id: '521', kind: 'element', type: 'BusinessRole' }]);
    await showOther();
    // The router of the other view is refused, and drops the drag that waits for its answer.
    let refuse: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      refuse = resolve;
    });
    let begun = false;
    server.use(
      http.post(
        '*/api/models/:modelId/operations',
        async () => {
          begun = true;
          await held;
          return HttpResponse.json(recorded.conflictError, { status: 409 });
        },
        { once: true },
      ),
    );
    fireEvent.contextMenu(otherHost()?.querySelector('svg') ?? document.body, {
      clientX: 600,
      clientY: 400,
    });
    for (const [menu, role, entry] of [
      ['View menu', 'menuitem', /^Connection Router/],
      ['Connection Router', 'menuitemradio', 'Manhattan'],
    ] as const) {
      fireEvent.click(
        within(await screen.findByRole('menu', { name: menu })).getByRole(role, { name: entry }),
      );
    }
    await waitFor(() => {
      expect(begun).toBe(true);
    });
    dragOther(12, 12);
    undoByKeys();
    refuse();
    await waitFor(() => {
      expect(notices()).toContainEqual(
        expect.stringContaining('The edit of this view after it was not done either.'),
      );
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(typesByView(route.sent)).toEqual(['setBounds']);
    read();
    await waitFor(() => {
      expect(route.answers.map(({ status }) => status)).toEqual([200, 200, 200]);
    });
    expect(typesByView(route.sent)).toEqual(['setBounds', 'addComponents', 'addComponents']);
  });

  it.each([
    ['with nothing after it', []],
    ['with a format in the Properties after it, which goes at once', ['setFormat', 'setFormat']],
  ] as const)(
    'Undo behind a connection drawn that still reads undoes the connection, %s (#566)',
    async (_how, formats) => {
      await openLayeredView();
      const read = relationsHeld('1202');
      const route = versionedRoute();
      route.release();
      // An older edit, which an Undo that did not wait would undo.
      dragComponent(componentShowing('1226').id, 8, 6);
      await allMade(route, 1);
      fireEvent.click(
        within(screen.getByRole('complementary', { name: 'Palette' })).getByRole('button', {
          name: 'Association relation',
        }),
      );
      clickComponent(componentShowing('1202').id);
      clickComponent(componentShowing('1214').id);
      if (formats.length > 0) {
        // Once the tool is put away.
        await nextTask();
        await setLineWidth('External Application Services');
        undoByKeys();
      }
      undoByKeys();
      await allMade(route, 1 + formats.length);
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(types(route.sent)).toEqual(['setBounds', ...formats]);
      read();
      await allMade(route, 3 + formats.length);
      expect(types(route.sent)).toEqual(['setBounds', ...formats, 'compound', 'compound']);
    },
  );

  it.each(waitingGestures)(
    'Undo after a drag in another open view and an edit in the view where %s waits for its turn there (#510)',
    async (_name, start, { before, after }) => {
      await openBothViews();
      const { route, goOn } = await start();
      await showOther();
      dragOther(12, 12);
      await showLayered();
      dragComponent(componentShowing('1214').id, 12, 12);
      await nextTask();
      undoByKeys();
      await nextTask();
      goOn();
      await allMade(route, before.length + after.length + 3);
      // The drag in the first view, and its Undo.
      expect(typesByView(route.sent)).toEqual([
        ...before,
        'other setBounds',
        ...after,
        'setBounds',
        'setBounds',
      ]);
    },
  );

  it('Undo right after a second Order ▸ that waits undoes it, not a drag in another open view before it (#510)', async () => {
    await openBothViews();
    const route = knowingOther(await orderWaiting());
    const second = componentShowing('1202').id;
    await showOther();
    dragOther(12, 12);
    await showLayered();
    await bringToFront(second);
    undoByKeys();
    await nextTask();
    route.release();
    await allMade(route, 5);
    expect(typesByView(route.sent)).toEqual([
      'addComponents',
      'other setBounds',
      'reorderComponents',
      'reorderComponents',
      'reorderComponents',
    ]);
    expect(route.sent.slice(3).map((body) => reorderedIds(body).at(-1)?.[0])).toEqual([
      second,
      second,
    ]);
  });

  it('Undo after a format and then a drag in another open view, while Order ▸ waits, undoes the drag (#510)', async () => {
    await openBothViews();
    const route = knowingOther(await orderWaiting());
    await showOther();
    await setOtherLineWidth();
    dragOther(12, 12);
    await nextTask();
    undoByKeys();
    await nextTask();
    route.release();
    await allMade(route, 5);
    // The format keeps its turn behind the Order.
    expect(typesByView(route.sent)).toEqual([
      'addComponents',
      'other setBounds',
      'other setBounds',
      'reorderComponents',
      'other setFormat',
    ]);
  });

  it('Undo after a drag and then a format in another open view, while Order ▸ waits, undoes the format (#510)', async () => {
    await openBothViews();
    const route = knowingOther(await orderWaiting());
    await showOther();
    dragOther(12, 12);
    await setOtherLineWidth();
    await nextTask();
    undoByKeys();
    await nextTask();
    route.release();
    await allMade(route, 5);
    expect(typesByView(route.sent)).toEqual([
      'addComponents',
      'other setBounds',
      'reorderComponents',
      'other setFormat',
      'other setFormat',
    ]);
  });

  it('of two formats of one object with a drag in another open view between them, while Order ▸ waits, the last one is stored last (#510)', async () => {
    await openBothViews();
    const route = knowingOther(await orderWaiting());
    await setLineWidth('External Application Services', '3');
    await showOther();
    dragOther(12, 12);
    await showLayered();
    // Another object first, so that the Properties show the group anew.
    clickOn('Client');
    await waitFor(() => {
      expect(heading()).toContain('Client');
    });
    await setLineWidth('External Application Services', '2');
    await nextTask();
    route.release();
    await allMade(route, 5);
    expect(typesByView(route.sent)).toEqual([
      'addComponents',
      'other setBounds',
      'reorderComponents',
      'setFormat',
      'setFormat',
    ]);
    expect(route.sent.slice(3).map((body) => JSON.stringify(body.operation))).toEqual([
      expect.stringContaining('"lineWidth":3'),
      expect.stringContaining('"lineWidth":2'),
    ]);
  });

  it('a drag made while a drop from the model tree reads the relations of its element is stored after the drop (#510)', async () => {
    await openLayeredView();
    const route = versionedRoute();
    let relationsRead: () => void = () => undefined;
    const relationsHeld = new Promise<void>((resolve) => {
      relationsRead = resolve;
    });
    server.use(
      http.get('*/api/models/:modelId/concepts/521/relations', async () => {
        await relationsHeld;
        return HttpResponse.json(fixtures.relations['521']);
      }),
    );
    dropFromTree([{ id: '521', kind: 'element', type: 'BusinessRole' }]);
    dragComponent(componentShowing('1214').id, 12, 12);
    await nextTask();
    expect(route.sent).toHaveLength(0);
    relationsRead();
    route.release();
    await allMade(route, 2);
    expect(types(route.sent)).toEqual(['addComponents', 'setBounds']);
  });

  it('Undo of a drag made while a drop from the model tree reads undoes the drag, not the edit before the drop (#510)', async () => {
    await openLayeredView();
    const read = relationsHeld('521');
    const route = versionedRoute();
    route.release();
    const [first, second] = ['1226', '1214'].map((id) => componentShowing(id).id);
    dragComponent(first ?? '', 12, 12);
    await allMade(route, 1);
    dropFromTree([{ id: '521', kind: 'element', type: 'BusinessRole' }]);
    dragComponent(second ?? '', 12, 12);
    await nextTask();
    undoByKeys();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(route.sent).toHaveLength(1);
    read();
    await allMade(route, 4);
    expect(
      route.sent.map((body) => [
        body.operation.type,
        ...expectationsOf(body.operation).map(({ target }) => target.id),
      ]),
    ).toEqual([
      ['setBounds', first],
      ['addComponents'],
      ['setBounds', second],
      ['setBounds', second],
    ]);
  });

  it('a format in the Properties after a drag made while a drop from the model tree reads is stored after both (#510)', async () => {
    await openLayeredView();
    const read = relationsHeld('521');
    const route = versionedRoute();
    route.release();
    dropFromTree([{ id: '521', kind: 'element', type: 'BusinessRole' }]);
    dragComponent(componentShowing('1214').id, 12, 12);
    await setLineWidth('External Application Services');
    await nextTask();
    expect(route.sent).toHaveLength(0);
    read();
    await allMade(route, 3);
    expect(types(route.sent)).toEqual(['addComponents', 'setBounds', 'setFormat']);
  });

  it('a drop in a group that is dragged while the drop reads lands where it was dropped in the group (#510)', async () => {
    await openLayeredView();
    const read = relationsHeld('521');
    const route = versionedRoute();
    route.release();
    const group = drawnAt('4073');
    dropFromTree([{ id: '521', kind: 'element', type: 'BusinessRole' }], { x: 620, y: 230 });
    dragComponent('4073', 40, 30);
    await nextTask();
    expect(route.sent).toHaveLength(0);
    read();
    await allMade(route, 2);
    expect(types(route.sent)).toEqual(['addComponents', 'setBounds']);
    // In the group as the drop met it: it is stored before the drag, which takes it along.
    expect(route.sent[0]?.operation).toMatchObject({
      components: [
        {
          container: { kind: 'component', id: '4073' },
          object: { bounds: { x: 620 - (group?.x ?? 0), y: 230 - (group?.y ?? 0) } },
        },
      ],
    });
  });

  it('Undo behind two Order ▸ that wait in one view undoes the second (#510)', async () => {
    await openLayeredView();
    const [first, second] = ['1226', '1202'].map((id) => componentShowing(id).id);
    const route = await orderWaiting();
    await bringToFront(second ?? '');
    undoByKeys();
    await nextTask();
    expect(route.sent).toHaveLength(1);
    route.release();
    await allMade(route, 4);
    expect(types(route.sent)).toEqual([
      'addComponents',
      'reorderComponents',
      'reorderComponents',
      'reorderComponents',
    ]);
    // What each brought to the front; the last is the inverse of the second.
    expect(route.sent.slice(1).map((body) => reorderedIds(body).at(-1)?.[0])).toEqual([
      first,
      second,
      second,
    ]);
  });

  it('Delete from View (keep children) keeps the default size of a new child, which the view as stored has (#510)', async () => {
    await openLayeredView();
    const route = versionedRoute();
    createNoteAt(620, 230);
    await waitFor(() => {
      expect(route.sent).toHaveLength(1);
    });
    const note = addedObject(route.sent[0]);
    const at = clickOn('External Business Services');
    await waitFor(() => {
      expect(heading()).toBe('External Business Services');
    });
    await choose(at, /^Delete from View \(keep/);
    // Only from now on does a read hold the note, so that no read on the screen has its size.
    readsWithNew(route, '4073', {
      ...note,
      bounds: { ...(note.bounds as Record<string, unknown>), width: -1, height: -1 },
    });
    route.release();
    await allMade(route, 2);
    expect(boundsSent(route.sent[1], note.id as string)?.bounds).toEqual({
      x: 620,
      y: 230,
      width: -1,
      height: -1,
    });
  });

  it('Order ▸ that waited expects the versions of its own read, also of a sibling that someone else changed (#510)', async () => {
    await openLayeredView();
    const route = versionedRoute();
    createNoteAt(620, 230);
    await waitFor(() => {
      expect(route.sent).toHaveLength(1);
    });
    const sibling = componentShowing('1202').id;
    route.versions.set(`component:${sibling}`, 'someone-else');
    await bringToFront(componentShowing('1226').id);
    server.use(
      http.get(`*/api/models/:modelId/views/${LAYERED}`, () => {
        const content = withNew(route, '4073', [addedObject(route.sent[0])]);
        content.versions = { ...content.versions, [sibling]: 'someone-else' };
        return HttpResponse.json(content);
      }),
    );
    route.release();
    await allMade(route, 2);
    expect(
      expectationsOf(route.sent[1]?.operation).find(({ target }) => target.id === sibling)
        ?.expected,
    ).toBe('someone-else');
  });

  describe('right after an Undo of it, before the view has read that (#566)', () => {
    /** Lets go on after a task, so that what does not wait for the Undo would come first. */
    const nextTask = () => new Promise((resolve) => setTimeout(resolve, 0));
    /**
     * Presses Undo, and holds it before the app-api of `route` has it until the answer is called: once
     * the Undo is on its way.
     */
    const undoHeld = async () => {
      let begun = false;
      let store: () => void = () => undefined;
      const held = new Promise<void>((resolve) => {
        store = resolve;
      });
      server.use(
        http.post('*/api/models/:modelId/operations', async () => {
          const first = !begun;
          begun = true;
          if (first) {
            await held;
          }
          // The route has it from here.
          return undefined;
        }),
      );
      undoByKeys();
      await waitFor(() => {
        expect(begun).toBe(true);
      });
      return () => {
        store();
      };
    };
    /** The triggering relationship as the model stores it: turned once for each turn answered. */
    const turnsStored = (route: ReturnType<typeof versionedRoute>) => {
      const ends = ['564', '572'].map((id) => ({
        id,
        kind: 'element',
        type: 'BusinessProcess',
        name: id,
        label: id,
      }));
      server.use(
        http.get('*/api/models/:modelId/concepts/657', () => {
          const turned = route.answers.length % 2 === 1;
          const [source, target] = turned ? [...ends].reverse() : ends;
          return HttpResponse.json({
            ...fixtures.concepts['1381'],
            id: '657',
            type: 'TriggeringRelationship',
            name: '',
            label: 'Triggering relation',
            version: route.versions.get('concept:657'),
            source,
            target,
          });
        }),
      );
    };
    const turn = async () => {
      const middle = middleOf(TRIGGERING);
      pointer('pointerdown', middle.x, middle.y);
      pointer('pointerup', middle.x, middle.y);
      await choose({ clientX: middle.x, clientY: middle.y }, 'Invert Connection Direction');
    };

    it.each([
      ['a turn', TRIGGERING, turn, 'invertRelationships'],
      [
        'a reconnect',
        SERVING,
        () => {
          reconnectServing();
          return Promise.resolve();
        },
        'reconnect',
      ],
    ] as const)(
      'the connection of %s runs as before at once, and a bendpoint dragged on it is stored',
      async (_name, connection, make, type) => {
        await openLayeredView();
        const route = versionedRoute({ '657': 'v-657' });
        route.release();
        turnsStored(route);
        readsHang();
        const line = pointsOf(connection);
        await make();
        await allMade(route, 1);
        await waitFor(() => {
          expect(pointsOf(connection)).not.toEqual(line);
        });
        undoByKeys();
        expect(pointsOf(connection)).toEqual(line);
        bend(connection);
        await allMade(route, 3);
        const made = route.sent.filter(({ dryRun }) => dryRun !== true);
        expect(types(made)).toEqual([type, type, 'setBendpoints']);
      },
    );

    it('a turn while the Undo of a turn is under way reads the ends once the Undo is stored', async () => {
      await openLayeredView();
      const route = versionedRoute({ '657': 'v-657' });
      route.release();
      turnsStored(route);
      readsHang();
      const line = pointsOf(TRIGGERING);
      await turn();
      await allMade(route, 1);
      const goOn = await undoHeld();
      expect(pointsOf(TRIGGERING)).toEqual(line);
      await turn();
      await nextTask();
      goOn();
      await allMade(route, 3);
      expect(types(route.sent)).toEqual(Array(3).fill('invertRelationships'));
      await waitFor(() => {
        expect(pointsOf(TRIGGERING)).toEqual([...line].reverse());
      });
    });

    it('a nesting right after a turn of the relationship between the two adds no connection beside the turned one (#603)', async () => {
      await openLayeredView();
      const route = versionedRoute({ '657': 'v-657' });
      route.release();
      turnsStored(route);
      const [accept, register] = ['564', '572'].map((id) => ({
        id,
        kind: 'element',
        type: 'BusinessProcess',
        name: id,
        label: id,
      }));
      const relationship = {
        ...fixtures.concepts['1381'],
        id: '657',
        type: 'TriggeringRelationship',
      };
      // The turn is stored once it is sent: the relationship, and its connection in the view.
      const turned = () => route.sent.length > 0;
      // The turn reads the ends of the relationship first, so it is not on the scene of the nesting.
      let read: () => void = () => undefined;
      const ends = new Promise<void>((resolve) => {
        read = resolve;
      });
      server.use(
        http.get('*/api/models/:modelId/concepts/657', async () => {
          await ends;
          // The answer that `turnsStored` gives.
          return undefined;
        }),
        // Read by ARM while the turn is under way, and answered once it is stored.
        http.get('*/api/models/:modelId/concepts/:conceptId/relations', async () => {
          while (!turned()) {
            await nextTask();
          }
          return HttpResponse.json({ items: [{ relationship, source: register, target: accept }] });
        }),
        http.get('*/api/models/:modelId/views/:viewId', () => {
          const stored = JSON.stringify(fixtures.views[LAYERED]);
          const now = turned()
            ? stored.replace('"source":"4090","target":"4091"', '"source":"4091","target":"4090"')
            : stored;
          return new HttpResponse(now, { headers: { 'content-type': 'application/json' } });
        }),
      );
      await turn();
      const [from, to] = [drawnAt('4091'), drawnAt('4090')];
      dragComponent('4091', (to?.x ?? 0) - (from?.x ?? 0) + 15, 5);
      read();
      fireEvent.click(
        within(await screen.findByRole('dialog', { name: 'New Relationship' })).getByRole(
          'button',
          {
            name: 'None',
          },
        ),
      );
      await allMade(route, 2);
      expect(types(route.sent)).toEqual(['invertRelationships', 'reparentComponents']);
    });

    /** What is read stays fresh, as in the app, so that a gesture takes it from the cache. */
    const answersStayFresh = (client: QueryClient) => {
      client.setDefaultOptions({ queries: { retry: false, staleTime: FRESH_FOR_MS } });
    };
    /**
     * A relationship that the model has until the second answer, which is that of an Undo. The
     * relationships of its ends are read before that, and stay fresh, as in the app; the answer names
     * the concepts whose relationships are read again once the Undo is stored.
     */
    const relationUntilUndone = async (
      client: QueryClient,
      route: ReturnType<typeof versionedRoute>,
      relation: { readonly id: string; readonly type: string },
      [source, target]: readonly [string, string],
    ): Promise<readonly string[]> => {
      const readAnew: string[] = [];
      const end = (id: string) => ({
        id,
        kind: 'element',
        type: 'BusinessService',
        name: id,
        label: id,
      });
      server.use(
        http.get('*/api/models/:modelId/concepts/:conceptId/relations', ({ params }) => {
          const id = params.conceptId as string;
          const undone = route.answers.length >= 2;
          if (undone) {
            readAnew.push(id);
          }
          return HttpResponse.json({
            items:
              !undone && [source, target].includes(id)
                ? [
                    {
                      relationship: { ...end(relation.id), ...relation, kind: 'relationship' },
                      source: end(source),
                      target: end(target),
                    },
                  ]
                : [],
          });
        }),
      );
      answersStayFresh(client);
      for (const id of [source, target]) {
        await client.query({ ...relationsQuery(fixtures.MODEL_ID, id), staleTime: 0 });
      }
      return readAnew;
    };
    const newRelationship = () => screen.findByRole('dialog', { name: 'New Relationship' });
    /**
     * Nests a service in another one with a new relationship, undoes that, and nests it again while the
     * Undo is under way.
     */
    const nestedAgain = async (options?: Parameters<typeof versionedRoute>[1]) => {
      const client = await openLayeredView();
      relationsHeld('')();
      const route = versionedRoute({}, options);
      route.release();
      readsHang();
      nestService();
      fireEvent.click(within(await newRelationship()).getByRole('button', { name: 'OK' }));
      await allMade(route, 1);
      const composed = { id: 'composed', type: 'CompositionRelationship' };
      await relationUntilUndone(client, route, composed, ['1202', '1214']);
      const goOn = await undoHeld();
      readsAnswer();
      nestService();
      await nextTask();
      return { route, goOn };
    };
    /** The types of the operations of a compound that was sent. */
    const partsOf = (body: OperationRequest | undefined) =>
      body?.operation.type === 'compound' ? body.operation.operations.map(({ type }) => type) : [];

    it('a nesting while the Undo of the first one is under way asks for a relationship again, as the Undo deletes the first', async () => {
      const { route, goOn } = await nestedAgain();
      goOn();
      fireEvent.click(within(await newRelationship()).getByRole('button', { name: 'OK' }));
      await allMade(route, 3);
      expect(partsOf(route.sent[2])).toEqual([
        'reparentComponents',
        'createRelationship',
        'addComponents',
      ]);
    });

    it('a nesting while an Undo is under way that is refused is dropped, and asks nothing', async () => {
      let edits = 0;
      const { route, goOn } = await nestedAgain({
        refuse: () => {
          edits += 1;
          return edits === 2;
        },
      });
      goOn();
      await waitFor(() => {
        expect(notices()).toContainEqual(
          expect.stringContaining('The edit of this view after it was not done either.'),
        );
      });
      // The question would come once the relationships are read.
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(screen.queryByRole('dialog', { name: 'New Relationship' })).toBeNull();
      expect(types(route.sent)).toEqual(['compound', 'compound']);
    });

    /** Draws the Magic Connector from one service to another. */
    const drawMagic = () => {
      fireEvent.click(
        within(screen.getByRole('complementary', { name: 'Palette' })).getByRole('button', {
          name: 'Magic Connector',
        }),
      );
      clickComponent(componentShowing('1202').id);
      clickComponent(componentShowing('1214').id);
    };
    /**
     * The nesting of a service in another one, with a relationship of this type between the two, answered,
     * whose Undo is held on its way: it deletes the relationship.
     */
    const undoOfRelation = async (type: string) => {
      const client = await openLayeredView();
      relationsHeld('')();
      const route = versionedRoute();
      route.release();
      readsHang();
      nestService();
      fireEvent.click(within(await newRelationship()).getByRole('button', { name: 'OK' }));
      await allMade(route, 1);
      const undone = { id: 'undone', type };
      const readAnew = await relationUntilUndone(client, route, undone, ['1202', '1214']);
      return { route, readAnew, goOn: await undoHeld() };
    };

    it('a drop from the model tree while an Undo is under way brings no relationship that the Undo deletes', async () => {
      const { route, goOn } = await undoOfRelation('AssociationRelationship');
      readsAnswer();
      dropFromTree([{ id: '1214', kind: 'element', type: 'BusinessService' }]);
      await nextTask();
      goOn();
      await allMade(route, 3);
      const added = route.sent[2]?.operation as Extract<Operation, { type: 'addComponents' }>;
      expect(added.components.map(({ object }) => object.eClass)).toEqual([
        'DiagramModelArchimateObject',
      ]);
    });

    it('a drop of a relationship while the Undo of its turn is under way connects its ends as the Undo leaves them', async () => {
      const client = await openLayeredView();
      const route = versionedRoute({ '657': 'v-657' });
      route.release();
      turnsStored(route);
      readsHang();
      await turn();
      await allMade(route, 1);
      answersStayFresh(client);
      const read = await client.query({ ...conceptQuery(fixtures.MODEL_ID, '657'), staleTime: 0 });
      expect(read.source?.id).toBe('572');
      const goOn = await undoHeld();
      readsAnswer();
      dropFromTree([{ id: '657', kind: 'relationship', type: 'TriggeringRelationship' }]);
      // It waits for the drop.
      dragComponent(componentShowing('1226').id, 8, 6);
      await nextTask();
      goOn();
      await allMade(route, 3);
      // The view has the connection that way already; one the other way round would be a second one.
      expect(types(route.sent)).toEqual([
        'invertRelationships',
        'invertRelationships',
        'setBounds',
      ]);
    });

    it('a connection drawn while an Undo is under way does not offer the relationship that the Undo deletes', async () => {
      const { route, goOn } = await undoOfRelation('AssociationRelationship');
      fireEvent.click(
        within(screen.getByRole('complementary', { name: 'Palette' })).getByRole('button', {
          name: 'Association relation',
        }),
      );
      clickComponent(componentShowing('1202').id);
      clickComponent(componentShowing('1214').id);
      await nextTask();
      goOn();
      await allMade(route, 3);
      expect(partsOf(route.sent[2])).toEqual(['createRelationship', 'addComponents']);
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it("the Magic Connector's menu opens once an Undo under way is stored, with what the model has then", async () => {
      const { goOn, readAnew } = await undoOfRelation('AssociationRelationship');
      drawMagic();
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(screen.queryByRole('menu', { name: 'Magic Connector' })).toBeNull();
      goOn();
      expect(await screen.findByRole('menu', { name: 'Magic Connector' })).toBeTruthy();
      expect([...readAnew].sort()).toEqual(['1202', '1214']);
    });

    it('once the view has read an Undo, a gesture takes the relationships that are read already', async () => {
      const client = await openLayeredView();
      relationsHeld('')();
      const route = versionedRoute();
      route.release();
      dragComponent(componentShowing('1226').id, 8, 6);
      await allMade(route, 1);
      undoByKeys();
      await allMade(route, 2);
      await readsSettled();
      const readAnew = await relationUntilUndone(client, route, { id: 'none', type: '' }, [
        '1202',
        '1214',
      ]);
      const read = readAnew.length;
      drawMagic();
      expect(await screen.findByRole('menu', { name: 'Magic Connector' })).toBeTruthy();
      expect(readAnew).toHaveLength(read);
    });

    it('a rename in place while the Undo of a turn is under way expects the version that the Undo leaves', async () => {
      await openLayeredView();
      const route = versionedRoute({ '657': 'v-657' });
      route.release();
      turnsStored(route);
      readsHang();
      await turn();
      await allMade(route, 1);
      const goOn = await undoHeld();
      const middle = middleOf(TRIGGERING);
      pointer('pointerdown', middle.x, middle.y);
      pointer('pointerup', middle.x, middle.y);
      fireEvent.keyDown(canvasHost(), { key: 'F2' });
      const editor = screen.getByRole('textbox', { name: 'Label' });
      fireEvent.change(editor, { target: { value: 'Starts' } });
      fireEvent.keyDown(editor, { key: 'Enter' });
      await nextTask();
      goOn();
      await allMade(route, 3);
      expect(types(route.sent)).toEqual(['invertRelationships', 'invertRelationships', 'rename']);
      expect(route.sent[2]?.operation).toMatchObject({ name: 'Starts', expected: 'v-657' });
      expect(route.answers.map(({ status }) => status)).toEqual([200, 200, 200]);
      expect(notices().join('')).toBe('');
    });

    it('Delete from Model while the Undo of a turn is under way expects the version that the Undo leaves', async () => {
      const impact = { concepts: [], views: [], folders: [], components: [] };
      await openLayeredView();
      const route = versionedRoute({ '657': 'v-657' }, { impact });
      route.release();
      turnsStored(route);
      server.use(
        http.get('*/api/models/:modelId/versions', () =>
          HttpResponse.json({
            items: [
              {
                target: { kind: 'concept', id: '657' },
                version: route.versions.get('concept:657'),
              },
            ],
            missing: [],
          }),
        ),
      );
      readsHang();
      await turn();
      await allMade(route, 1);
      const goOn = await undoHeld();
      const middle = middleOf(TRIGGERING);
      await choose({ clientX: middle.x, clientY: middle.y }, /^Delete from Model/);
      await nextTask();
      goOn();
      const dialog = await screen.findByRole('dialog', { name: 'Delete' });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Yes' }));
      await allMade(route, 3);
      expect(expectationsOf(route.sent.at(-1)?.operation)[0]?.expected).toBe('v-657');
    });

    it('with nothing to undo, each open view goes on showing what is read after it', async () => {
      const client = await openBothViews();
      await showOther();
      const moved = { x: 90, y: 70, width: 400, height: 140 };
      const place = () =>
        otherHost()?.querySelector('[data-id="other-group"]')?.getAttribute('transform');
      expect(place()).toContain('translate(40 40)');
      undoByKeys();
      server.use(
        http.get(`*/api/models/:modelId/views/${OTHER}`, () =>
          HttpResponse.json({
            ...otherContent,
            view: {
              ...otherContent.view,
              children: [{ ...otherContent.view.children[0], bounds: { ...moved } }],
            },
            versions: { 'other-group': 'other-2' },
          }),
        ),
      );
      await client.invalidateQueries({ queryKey: ['models', fixtures.MODEL_ID, 'views', OTHER] });
      await waitFor(() => {
        expect(place()).toContain('translate(90 70)');
      });
    });
  });
});
