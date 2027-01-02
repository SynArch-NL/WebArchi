// @vitest-environment happy-dom

// The views in the touch shell (#174): New View with its viewpoint, a view's properties from its
// sheet in the view picker, and a note and a reference to another view added through the picker.

import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { OperationRequest } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../src/App.tsx';
import { resetShell, switchShell } from '../src/shells/shell.ts';
import { FakeEventSource } from './fakeEventSource.ts';
import * as fixtures from './fixtures/archisurance.ts';
import { gate } from './gate.ts';
import { useLayoutHeight } from './layoutHeight.ts';
import { notices } from './notices.ts';
import { readsSettled, renderWithProviders, server, useFixtureServer } from './render.tsx';

const LAYERED = '4056';
const MODEL = fixtures.MODEL_ID;
/** The model's folder of views. */
const VIEWS_FOLDER = 'e64e9b49';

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

/**
 * Answers every operation as made, with the version of what it created, and keeps it; the create of a view
 * once `create` is there, or not at all when it is refused.
 */
function recordOperations(create = Promise.resolve(true)): OperationRequest[] {
  const sent: OperationRequest[] = [];
  const views = new Set<string>();
  server.use(
    http.get('*/api/models/:modelId/versions', ({ request }) => {
      const ids = new URL(request.url).searchParams.getAll('ids');
      const items = ids
        .filter((id) => views.has(id))
        .map((id) => ({ target: { kind: 'view', id }, version: 'v-new', name: 'Landscape' }));
      return HttpResponse.json({ items, missing: ids.filter((id) => !views.has(id)) });
    }),
    http.post('*/api/models/:modelId/operations', async ({ request }) => {
      const body = (await request.json()) as OperationRequest;
      sent.push(body);
      const operation = body.operation as { type: string; id?: string };
      if (operation.type === 'createView' && operation.id !== undefined) {
        if (!(await create)) {
          // The folder is gone.
          const refusal = { statusCode: 404, code: 'ObjectNotFound', message: 'refused' };
          return HttpResponse.json(refusal, { status: 404 });
        }
        views.add(operation.id);
      }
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

describe('views in the touch shell', () => {
  /** Creates an ArchiMate view with a name and a viewpoint, from the view picker, once `ready` is. */
  const createLandscape = async (ready?: (sheet: HTMLElement) => void | Promise<void>) => {
    window.location.hash = `#/models/${MODEL}`;
    switchShell('touch');
    renderWithProviders(<App />);
    // Without a view, the picker opens.
    const picker = await screen.findByRole('dialog', { name: 'Views' });
    fireEvent.click(await within(picker).findByRole('button', { name: 'New View' }));
    const sheet = await screen.findByRole('dialog', { name: 'New View' });
    fireEvent.change(within(sheet).getByRole('textbox', { name: 'Name' }), {
      target: { value: 'Landscape' },
    });
    fireEvent.change(within(sheet).getByRole('combobox', { name: 'Viewpoint' }), {
      target: { value: 'layered' },
    });
    await ready?.(sheet);
    fireEvent.click(within(sheet).getByRole('button', { name: 'Create' }));
  };

  it('creates an ArchiMate view with its viewpoint from the view picker, as one edit that one Undo takes back (#307)', async () => {
    const sent = recordOperations();
    await createLandscape();
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toEqual({
      type: 'createView',
      id: expect.any(String) as string,
      folder: VIEWS_FOLDER,
      viewType: 'ArchimateDiagramModel',
      name: 'Landscape',
      viewpoint: 'layered',
    });
    const undo = await screen.findByRole('button', { name: /^Undo New ArchiMate View/ });
    await readsSettled();
    fireEvent.click(undo);
    await waitFor(() => {
      expect(sent.map(({ operation }) => operation.type)).toEqual(['createView', 'delete']);
    });
    await readsSettled();
    // Nothing of it is left to take back.
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    await readsSettled();
    expect(sent).toHaveLength(2);
  });

  it('creates a sketch without the viewpoint that was chosen for an ArchiMate view before (#307)', async () => {
    const sent = recordOperations();
    await createLandscape((sheet) => {
      fireEvent.click(within(sheet).getByRole('button', { name: 'Sketch View' }));
    });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    // The app-api refuses a sketch with one.
    expect(sent[0]?.operation).toEqual({
      type: 'createView',
      id: expect.any(String) as string,
      folder: VIEWS_FOLDER,
      viewType: 'SketchModel',
      name: 'Landscape',
    });
  });

  it.each([
    { made: true, sends: ['createView', 'delete'] },
    { made: false, sends: ['createView'] },
  ])(
    'takes a new view with its viewpoint back whole at an Undo before its answer: $made',
    async ({ made, sends }) => {
      const create = gate();
      const sent = recordOperations(create.passed.then(() => made));
      await createLandscape();
      await waitFor(() => {
        expect(sent).toHaveLength(1);
      });
      fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
      create.open();
      await waitFor(() => {
        expect(sent.map(({ operation }) => operation.type)).toEqual(sends);
      });
      await readsSettled();
      expect(sent).toHaveLength(sends.length);
    },
  );

  it('tells once that the user may only read the model by now, when they create a view with a viewpoint (#567)', async () => {
    const sent = recordOperations();
    await createLandscape(async () => {
      const access = { role: 'reader', manage: false };
      server.use(
        http.get(`*/api/models/${MODEL}`, () => HttpResponse.json({ ...fixtures.model, access })),
      );
      act(() => {
        FakeEventSource.opened.at(-1)?.emit('access', {});
      });
      await readsSettled();
    });
    await readsSettled();
    expect(notices()).toEqual(['You may read this model, not change it.']);
    expect(sent).toEqual([]);
  });

  it("edits a view's properties from its sheet in the view picker", async () => {
    const sent = recordOperations();
    window.location.hash = `#/models/${MODEL}`;
    switchShell('touch');
    renderWithProviders(<App />);
    const picker = await screen.findByRole('dialog', { name: 'Views' });
    fireEvent.click(await within(picker).findByRole('button', { name: 'Details of Layered View' }));
    const sheet = await screen.findByRole('dialog', { name: 'Layered View' });
    expect(await within(sheet).findByRole('combobox', { name: 'Viewpoint' })).toHaveProperty(
      'value',
      'layered',
    );
    fireEvent.change(within(sheet).getByRole('combobox', { name: 'Connection Router' }), {
      target: { value: '2' },
    });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toMatchObject({
      type: 'setConnectionRouter',
      target: { kind: 'view', id: LAYERED },
      connectionRouterType: 2,
    });
    // Rename, Duplicate, and Delete from Model are the sheet's.
    expect(within(sheet).getByRole('button', { name: 'Duplicate' })).toBeTruthy();
    expect(within(sheet).getByRole('button', { name: 'Delete from Model' })).toBeTruthy();
  });

  it('opens a view from its sheet in the view picker, which gives way to it', async () => {
    window.location.hash = `#/models/${MODEL}`;
    switchShell('touch');
    renderWithProviders(<App />);
    const picker = await screen.findByRole('dialog', { name: 'Views' });
    fireEvent.click(await within(picker).findByRole('button', { name: 'Details of Layered View' }));
    const sheet = await screen.findByRole('dialog', { name: 'Layered View' });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Open View' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Views' })).toBeNull();
    });
    expect(screen.queryByRole('dialog', { name: 'Layered View' })).toBeNull();
    expect(window.location.hash).toBe(`#/models/${MODEL}/views/${LAYERED}`);
  });

  it("narrows the picker's types to the layer chosen beside the search, and widens them for All", async () => {
    const svg = await showLayered();
    rightClick(svg, { clientX: 1, clientY: 1 });
    const menu = await screen.findByRole('menu', { name: 'The view' });
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Add…' }));
    const picker = await screen.findByRole('dialog', { name: 'Add to View' });
    // No chips: one choice of layer, which lists every layer, Relations, and Views (#227).
    expect(within(picker).queryByRole('group', { name: 'Layers' })).toBeNull();
    const choose = async (layer: string) => {
      fireEvent.click(within(picker).getByRole('button', { name: /Layers/ }));
      const list = await screen.findByRole('listbox');
      fireEvent.click(within(list).getByRole('option', { name: layer }));
      await waitFor(() => {
        expect(screen.queryByRole('listbox')).toBeNull();
      });
    };
    fireEvent.click(within(picker).getByRole('button', { name: /Layers/ }));
    const list = await screen.findByRole('listbox');
    expect(
      within(list)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual([
      'All',
      'Strategy',
      'Business',
      'Application',
      'Technology & Physical',
      'Motivation',
      'Implementation & Migration',
      'Other',
      'Relations',
      'Views',
    ]);
    fireEvent.click(within(list).getByRole('option', { name: 'Business' }));
    await waitFor(() => {
      expect(screen.queryByRole('listbox')).toBeNull();
    });
    // The choice shows the layer chosen with its colour: its entry's mark and name.
    const choice = within(picker).getByRole('button', { name: /Layers/ });
    expect(choice.textContent).toContain('Business');
    expect(choice.querySelector('[class*="layer-business"]')).not.toBeNull();
    fireEvent.change(within(picker).getByRole('searchbox'), { target: { value: 'x' } });
    fireEvent.click(await within(picker).findByRole('button', { name: 'Show all types' }));
    await within(picker).findByRole('button', { name: '"x" as Business Actor' });
    expect(within(picker).queryByRole('button', { name: '"x" as Capability' })).toBeNull();
    // All is every layer again, not a layer of its own: Strategy's types come first in it. The list
    // is virtual, so a type far down it is not drawn here.
    await choose('All');
    fireEvent.click(await within(picker).findByRole('button', { name: 'Show all types' }));
    await within(picker).findByRole('button', { name: '"x" as Capability' });
  });

  it('gives the search field the keys again after a layer chosen by a mouse, not by a finger', async () => {
    const svg = await showLayered();
    rightClick(svg, { clientX: 1, clientY: 1 });
    const menu = await screen.findByRole('menu', { name: 'The view' });
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Add…' }));
    const picker = await screen.findByRole('dialog', { name: 'Add to View' });
    const search = within(picker).getByRole('searchbox');
    const choose = async (layer: string, pointerType: 'mouse' | 'touch') => {
      fireEvent.click(within(picker).getByRole('button', { name: /Layers/ }));
      const option = within(await screen.findByRole('listbox')).getByRole('option', {
        name: layer,
      });
      fireEvent.pointerDown(option, { pointerType });
      fireEvent.click(option);
      await waitFor(() => {
        expect(screen.queryByRole('listbox')).toBeNull();
      });
      // The time in which the field would take the keys back after the list closed. A pause rather
      // than a wait, as the finger's choice checks that the field stays unfocused.
      await new Promise((resolve) => {
        setTimeout(resolve, 10);
      });
    };
    // A finger keeps the list in view, without the screen's keyboard: the field stays unfocused.
    await choose('Business', 'touch');
    expect(document.activeElement).not.toBe(search);
    // A mouse gives the field the keys, which the choice would take for a layer's first letters.
    await choose('Application', 'mouse');
    expect(document.activeElement).toBe(search);
  });

  it('adds a note and a reference to another view through the picker', async () => {
    const sent = recordOperations();
    const svg = await showLayered();
    rightClick(svg, { clientX: 1, clientY: 1 });
    let menu = await screen.findByRole('menu', { name: 'The view' });
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Add…' }));
    let picker = await screen.findByRole('dialog', { name: 'Add to View' });
    fireEvent.click(await within(picker).findByRole('button', { name: 'Note' }));
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(JSON.stringify(sent[0]?.operation)).toContain('"eClass":"DiagramModelNote"');

    rightClick(svg, { clientX: 1, clientY: 1 });
    menu = await screen.findByRole('menu', { name: 'The view' });
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Add…' }));
    picker = await screen.findByRole('dialog', { name: 'Add to View' });
    // The views, chosen in the list of layers beside the search field (#227).
    fireEvent.click(within(picker).getByRole('button', { name: /Layers/ }));
    fireEvent.click(await screen.findByRole('option', { name: 'Views' }));
    // The open view is not offered.
    await within(picker).findByRole('button', { name: /^Actor Cooperation view/ });
    expect(within(picker).queryByRole('button', { name: /^Layered View/ })).toBeNull();
    fireEvent.click(within(picker).getByRole('button', { name: /^Actor Cooperation view/ }));
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    expect(JSON.stringify(sent[1]?.operation)).toContain('"referencedModel":"4165"');
  });
});
